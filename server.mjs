import http from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import ICAL from 'ical.js';
import { createInquiryHandler } from './lib/inquiry.mjs';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT || 3000);
const HOST = process.env.HOST || '0.0.0.0';
const CACHE_TTL_MS = 60 * 1000;
const FETCH_TIMEOUT_MS = 12_000;
const RANGE_MONTHS = 18;

const feeds = {
    '141': process.env.HP_ICAL_141_URL,
    '136': process.env.HP_ICAL_136_URL
};

const cache = new Map();
const inquiries = createInquiryHandler();

// Public origin used for absolute URLs in sitemap.xml and robots.txt, e.g. https://www.example.de.
// Without it the site is treated as non-public (LAN/dev) and asks crawlers not to index it.
const PUBLIC_SITE_URL = normalizeSiteUrl(process.env.PUBLIC_SITE_URL);

// German pages and their English counterparts under /en/. Each pair is listed in the
// sitemap with hreflang alternates so search engines show the right language.
const PAGE_PAIRS = [
    { de: { path: '/', file: 'index.html' }, en: { path: '/en/', file: 'en/index.html' }, priority: '1.0' },
    { de: { path: '/haeuser', file: 'haeuser.html' }, en: { path: '/en/houses', file: 'en/houses.html' }, priority: '0.9' },
    { de: { path: '/ferienhaus-141', file: 'ferienhaus-141.html' }, en: { path: '/en/holiday-home-141', file: 'en/holiday-home-141.html' }, priority: '0.9' },
    { de: { path: '/ferienhaus-136', file: 'ferienhaus-136.html' }, en: { path: '/en/holiday-home-136', file: 'en/holiday-home-136.html' }, priority: '0.9' },
    { de: { path: '/auszeit', file: 'auszeit.html' }, en: { path: '/en/getaway', file: 'en/getaway.html' }, priority: '0.7' },
    { de: { path: '/faq', file: 'faq.html' }, en: { path: '/en/faq', file: 'en/faq.html' }, priority: '0.6' },
    { de: { path: '/kontakt', file: 'kontakt.html' }, en: { path: '/en/contact', file: 'en/contact.html' }, priority: '0.6' }
];

function normalizeSiteUrl(value) {
    if (!value) return null;
    try {
        const url = new URL(value.trim());
        if (url.protocol !== 'https:' && url.protocol !== 'http:') throw new Error('unsupported protocol');
        return url.origin;
    } catch {
        console.warn('PUBLIC_SITE_URL is not a valid http(s) URL and is ignored.');
        return null;
    }
}

// Security headers for every response. server.mjs is the single place they are set
// (Nginx only proxies), so dev, tests and the Pi behave the same.
// The CSP allows only same-origin scripts, styles, fonts, images and API calls, plus
// the Google Maps iframe that /haeuser loads after the visitor clicks the consent button.
// JSON-LD blocks are data and are not affected by script-src.
const CONTENT_SECURITY_POLICY = [
    "default-src 'self'",
    "script-src 'self'",
    "style-src 'self'",
    "img-src 'self'",
    "font-src 'self'",
    "connect-src 'self'",
    'frame-src https://www.google.com',
    "object-src 'none'",
    "base-uri 'none'",
    "form-action 'self'",
    "frame-ancestors 'self'"
];
// site.js calls a local FastAPI dev server (http://127.0.0.1:8000) when the page itself is
// opened on localhost/127.0.0.1. Allow that origin only for such requests; the public site
// (Funnel host name) and LAN access (Pi IP) keep connect-src 'self'.
const DEV_API_ORIGIN = 'http://127.0.0.1:8000';
const LOCAL_HOSTNAMES = new Set(['localhost', '127.0.0.1']);

function contentSecurityPolicy(hostname) {
    if (!LOCAL_HOSTNAMES.has(hostname)) return CONTENT_SECURITY_POLICY.join('; ');
    return CONTENT_SECURITY_POLICY
        .map((directive) => directive === "connect-src 'self'" ? `${directive} ${DEV_API_ORIGIN}` : directive)
        .join('; ');
}

function setSecurityHeaders(response, hostname) {
    response.setHeader('Content-Security-Policy', contentSecurityPolicy(hostname));
    // Browsers only honour HSTS over HTTPS (Tailscale Funnel); plain-HTTP LAN access is unaffected.
    // No includeSubDomains/preload: ts.net is a shared domain.
    response.setHeader('Strict-Transport-Security', 'max-age=31536000');
    response.setHeader('X-Content-Type-Options', 'nosniff');
    response.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    response.setHeader('X-Frame-Options', 'SAMEORIGIN');
    response.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
}

// Only these files are served from the project directory. Everything else
// (server code, deploy scripts, tests, README, node_modules, …) answers 404.
const PUBLIC_ASSET_PATTERNS = [
    /^\/(en\/)?[a-z0-9-]+\.html$/i,
    /^\/(style\.css|site\.js|favicon\.(ico|svg)|apple-touch-icon\.png)$/,
    /^\/Ferienhaus-Bilder\/[A-Za-z0-9._-]+\.(jpe?g|png|webp|svg)$/i,
    /^\/fonts\/[a-z0-9-]+\.woff2$/,
    /^\/vendor\/(gsap|ScrollTrigger)\.min\.js$/
];

function isPublicAsset(pathname) {
    return PUBLIC_ASSET_PATTERNS.some((pattern) => pattern.test(pathname));
}

const mimeTypes = {
    '.html': 'text/html; charset=utf-8',
    '.css': 'text/css; charset=utf-8',
    '.js': 'text/javascript; charset=utf-8',
    '.json': 'application/json; charset=utf-8',
    '.svg': 'image/svg+xml',
    '.png': 'image/png',
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.webp': 'image/webp',
    '.ico': 'image/x-icon',
    '.woff2': 'font/woff2'
};

function sendJson(response, statusCode, payload) {
    response.writeHead(statusCode, {
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'no-store'
    });
    response.end(JSON.stringify(payload));
}

function dateKey(time) {
    return [
        String(time.year).padStart(4, '0'),
        String(time.month).padStart(2, '0'),
        String(time.day).padStart(2, '0')
    ].join('-');
}

function addEventDays(bookedDates, start, end, rangeStart, rangeEnd) {
    if (!start || !end) return;

    // Treat the calendar end date as the checkout boundary (exclusive).
    // A same-day timed event still occupies its start date.
    const cursor = new Date(Date.UTC(start.year, start.month - 1, start.day));
    const endBoundary = new Date(Date.UTC(end.year, end.month - 1, end.day));
    const sameCalendarDay = start.year === end.year && start.month === end.month && start.day === end.day;
    if (sameCalendarDay && !end.isDate) endBoundary.setUTCDate(endBoundary.getUTCDate() + 1);

    const lowerBound = new Date(Date.UTC(rangeStart.year, rangeStart.month - 1, rangeStart.day));
    const upperBound = new Date(Date.UTC(rangeEnd.year, rangeEnd.month - 1, rangeEnd.day));

    while (cursor < endBoundary) {
        if (cursor >= lowerBound && cursor < upperBound) {
            bookedDates.add(cursor.toISOString().slice(0, 10));
        }
        cursor.setUTCDate(cursor.getUTCDate() + 1);
    }
}

function isCancelled(event) {
    const status = event.component.getFirstPropertyValue('status');
    return String(status || '').toUpperCase() === 'CANCELLED';
}

function collectEventDates(event, rangeStart, rangeEnd, bookedDates) {
    if (isCancelled(event)) return;

    if (event.isRecurring()) {
        // Expand from the original DTSTART. Starting the iterator at rangeStart
        // would change the recurrence anchor and can shift weekly/monthly rules.
        const iterator = event.iterator();
        let occurrence;
        let safetyCounter = 0;

        while ((occurrence = iterator.next()) && safetyCounter < 100000) {
            safetyCounter += 1;
            if (occurrence.compare(rangeEnd) >= 0) break;
            if (occurrence.compare(rangeStart) < 0) continue;

            const details = event.getOccurrenceDetails(occurrence);
            if (!isCancelled(details.item)) {
                addEventDays(bookedDates, details.startDate, details.endDate, rangeStart, rangeEnd);
            }
        }
        return;
    }

    addEventDays(bookedDates, event.startDate, event.endDate, rangeStart, rangeEnd);
}

function parseCalendar(icsText) {
    const parsed = ICAL.parse(icsText);
    const calendar = new ICAL.Component(parsed);
    const components = calendar.getAllSubcomponents('vevent');
    const events = components.map((component) => new ICAL.Event(component));
    const masters = events.filter((event) => !event.isRecurrenceException());
    const exceptions = events.filter((event) => event.isRecurrenceException());
    const now = new Date();
    const start = new Date(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()));
    const end = new Date(Date.UTC(now.getFullYear(), now.getMonth() + RANGE_MONTHS, now.getDate()));
    const rangeStart = ICAL.Time.fromJSDate(start, true);
    const rangeEnd = ICAL.Time.fromJSDate(end, true);
    const bookedDates = new Set();

    // Attach RECURRENCE-ID exceptions to their master events so moved and
    // cancelled occurrences are handled by ICAL.js during expansion.
    for (const exception of exceptions) {
        const master = masters.find((event) => event.uid === exception.uid && event.isRecurring());
        if (master) {
            try {
                master.relateException(exception);
            } catch (error) {
                console.warn('Skipping an invalid iCal recurrence exception:', error.message);
            }
        }
    }

    for (const event of masters) {
        try {
            collectEventDates(event, rangeStart, rangeEnd, bookedDates);
        } catch (error) {
            // Ignore malformed individual events, but keep valid events from the feed.
            console.warn('Skipping an invalid iCal event:', error.message);
        }
    }

    return [...bookedDates].sort();
}

async function getAvailability(house) {
    const cached = cache.get(house);
    if (cached && Date.now() - cached.cachedAt < CACHE_TTL_MS) {
        return { ...cached.payload, cached: true };
    }

    const feedUrl = feeds[house];
    if (!feedUrl) {
        const error = new Error(`The iCal feed for house ${house} is not configured on the server.`);
        error.statusCode = 503;
        throw error;
    }

    let response;
    try {
        response = await fetch(feedUrl, {
            headers: { Accept: 'text/calendar, text/plain;q=0.9, */*;q=0.1' },
            signal: AbortSignal.timeout(FETCH_TIMEOUT_MS)
        });
    } catch (cause) {
        const error = new Error('The H&P calendar feed could not be reached.');
        error.statusCode = 502;
        error.cause = cause;
        throw error;
    }

    if (!response.ok) {
        const error = new Error(`H&P returned HTTP ${response.status} for the calendar feed.`);
        error.statusCode = 502;
        throw error;
    }

    const icsText = await response.text();
    if (!icsText.includes('BEGIN:VCALENDAR')) {
        const error = new Error('The response from H&P is not a valid iCalendar feed.');
        error.statusCode = 502;
        throw error;
    }

    let bookedDates;
    try {
        bookedDates = parseCalendar(icsText);
    } catch (cause) {
        const error = new Error('The H&P calendar feed could not be parsed.');
        error.statusCode = 502;
        error.cause = cause;
        throw error;
    }

    const payload = {
        house,
        bookedDates,
        fetchedAt: new Date().toISOString(),
        rangeMonths: RANGE_MONTHS
    };
    cache.set(house, { payload, cachedAt: Date.now() });
    return { ...payload, cached: false };
}

async function handleInquiry(request, response) {
    if (request.method !== 'POST') {
        response.setHeader('Allow', 'POST');
        sendJson(response, 405, { error: 'Method not allowed.' });
        return;
    }
    try {
        sendJson(response, 200, await inquiries.handle(request));
    } catch (error) {
        const statusCode = error.statusCode || 500;
        if (statusCode >= 500) console.error('Inquiry error:', error.message, error.cause?.message || '');
        sendJson(response, statusCode, {
            error: statusCode === 500 ? 'Interner Fehler.' : error.message,
            ...(error.field ? { field: error.field } : {})
        });
    }
}

async function handleApi(request, response, url) {
    if (url.pathname === '/api/inquiry') {
        await handleInquiry(request, response);
        return;
    }

    if (request.method !== 'GET') {
        sendJson(response, 405, { error: 'Method not allowed.' });
        return;
    }

    if (url.pathname === '/api/health') {
        sendJson(response, 200, { status: 'ok' });
        return;
    }

    if (url.pathname !== '/api/availability') {
        sendJson(response, 404, { error: 'API route not found.' });
        return;
    }

    const house = url.searchParams.get('house');
    if (!['141', '136'].includes(house)) {
        sendJson(response, 400, { error: 'Please provide house=141 or house=136.' });
        return;
    }

    try {
        sendJson(response, 200, await getAvailability(house));
    } catch (error) {
        console.error(`Availability API error for house ${house}:`, error.message, error.cause?.stack || '');
        sendJson(response, error.statusCode || 500, { error: error.message });
    }
}

function sendText(request, response, statusCode, contentType, body) {
    response.writeHead(statusCode, {
        'Content-Type': contentType,
        'Cache-Control': 'public, max-age=3600'
    });
    if (request.method === 'HEAD') response.end();
    else response.end(body);
}

function buildRobotsTxt() {
    if (!PUBLIC_SITE_URL) {
        return 'User-agent: *\nDisallow: /\n';
    }
    return [
        'User-agent: *',
        'Allow: /',
        'Disallow: /api/',
        '',
        `Sitemap: ${PUBLIC_SITE_URL}/sitemap.xml`,
        ''
    ].join('\n');
}

async function buildSitemapXml() {
    const lastmodOf = async (file) => {
        try {
            const { mtime } = await stat(path.join(ROOT, file));
            return `\n    <lastmod>${mtime.toISOString().slice(0, 10)}</lastmod>`;
        } catch {
            return '';
        }
    };
    const entries = [];
    for (const pair of PAGE_PAIRS) {
        const alternates = ['de', 'en'].map((lang) =>
            `\n    <xhtml:link rel="alternate" hreflang="${lang}" href="${PUBLIC_SITE_URL}${pair[lang].path}"/>`).join('')
            + `\n    <xhtml:link rel="alternate" hreflang="x-default" href="${PUBLIC_SITE_URL}${pair.de.path}"/>`;
        for (const lang of ['de', 'en']) {
            const { path: urlPath, file } = pair[lang];
            entries.push(`  <url>\n    <loc>${PUBLIC_SITE_URL}${urlPath}</loc>${await lastmodOf(file)}${alternates}\n    <priority>${pair.priority}</priority>\n  </url>`);
        }
    }
    return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">\n${entries.join('\n')}\n</urlset>\n`;
}

// Short, canonical URL of each page -> file that holds it.
const ROUTE_FILES = {
    '/': '/index.html',
    '/auszeit': '/auszeit.html',
    '/haeuser': '/haeuser.html',
    '/kontakt': '/kontakt.html',
    '/faq': '/faq.html',
    '/ferienhaus-141': '/ferienhaus-141.html',
    '/ferienhaus-136': '/ferienhaus-136.html',
    '/impressum': '/impressum.html',
    '/datenschutz': '/datenschutz.html',
    '/bildnachweise': '/bildnachweise.html',
    '/en/': '/en/index.html',
    '/en/getaway': '/en/getaway.html',
    '/en/houses': '/en/houses.html',
    '/en/holiday-home-141': '/en/holiday-home-141.html',
    '/en/holiday-home-136': '/en/holiday-home-136.html',
    '/en/faq': '/en/faq.html',
    '/en/contact': '/en/contact.html'
};

// Every other address of a page (its file name, /en without slash) answers with a
// permanent redirect to the short URL, so search engines see one URL per page.
const REDIRECTS = new Map([
    ...Object.entries(ROUTE_FILES).map(([route, file]) => [file, route]),
    ['/en', '/en/']
]);

// Language alternates per short URL, from PAGE_PAIRS.
const ALTERNATES = new Map();
for (const pair of PAGE_PAIRS) {
    for (const lang of ['de', 'en']) ALTERNATES.set(pair[lang].path, pair);
}

// With PUBLIC_SITE_URL set, pages get a canonical link, hreflang alternates and og:url,
// and relative URLs in og:image and JSON-LD become absolute.
function addAbsoluteUrls(html, routePath) {
    const absolute = (urlPath) => PUBLIC_SITE_URL + urlPath;
    const tags = [
        `<link rel="canonical" href="${absolute(routePath)}">`,
        `<meta property="og:url" content="${absolute(routePath)}">`
    ];
    const pair = ALTERNATES.get(routePath);
    if (pair) {
        for (const lang of ['de', 'en']) {
            tags.push(`<link rel="alternate" hreflang="${lang}" href="${absolute(pair[lang].path)}">`);
        }
        tags.push(`<link rel="alternate" hreflang="x-default" href="${absolute(pair.de.path)}">`);
    }
    return html
        .replace(/(<meta property="og:image" content=")\//g, `$1${PUBLIC_SITE_URL}/`)
        .replace(/(<script type="application\/ld\+json">)([\s\S]*?)(<\/script>)/g,
            (match, open, json, close) => open + json.replace(/"\//g, `"${PUBLIC_SITE_URL}/`) + close)
        .replace('</head>', `    ${tags.join('\n    ')}\n</head>`);
}

async function serveStatic(request, response, url) {
    if (request.method !== 'GET' && request.method !== 'HEAD') {
        response.writeHead(405, { Allow: 'GET, HEAD' });
        response.end();
        return;
    }

    let pathname;
    try {
        pathname = decodeURIComponent(url.pathname);
    } catch {
        response.writeHead(400);
        response.end('Bad request');
        return;
    }

    if (pathname === '/robots.txt') {
        sendText(request, response, 200, 'text/plain; charset=utf-8', buildRobotsTxt());
        return;
    }

    if (pathname === '/sitemap.xml') {
        if (!PUBLIC_SITE_URL) {
            sendText(request, response, 404, 'text/plain; charset=utf-8', 'Not found');
            return;
        }
        sendText(request, response, 200, 'application/xml; charset=utf-8', await buildSitemapXml());
        return;
    }

    const redirectTo = REDIRECTS.get(pathname);
    if (redirectTo) {
        response.writeHead(301, { Location: redirectTo + url.search, 'Cache-Control': 'public, max-age=3600' });
        response.end();
        return;
    }

    const routePath = pathname;
    pathname = ROUTE_FILES[pathname] || pathname;
    const filePath = path.resolve(ROOT, `.${pathname}`);
    if (!filePath.startsWith(ROOT + path.sep) || pathname.split('/').some((part) => part.startsWith('.'))) {
        response.writeHead(403);
        response.end('Forbidden');
        return;
    }

    if (!isPublicAsset(pathname)) {
        response.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
        response.end('Not found');
        return;
    }

    try {
        let content = await readFile(filePath);
        const contentType = mimeTypes[path.extname(filePath).toLowerCase()] || 'application/octet-stream';
        if (PUBLIC_SITE_URL && ROUTE_FILES[routePath]) {
            content = addAbsoluteUrls(content.toString('utf8'), routePath);
        }
        response.writeHead(200, { 'Content-Type': contentType });
        if (request.method === 'HEAD') response.end();
        else response.end(content);
    } catch {
        response.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
        response.end('Not found');
    }
}

const server = http.createServer(async (request, response) => {
    const url = new URL(request.url, `http://${request.headers.host || 'localhost'}`);
    setSecurityHeaders(response, url.hostname);
    if (url.pathname.startsWith('/api/')) {
        await handleApi(request, response, url);
        return;
    }
    await serveStatic(request, response, url);
});

server.listen(PORT, HOST, () => {
    console.log(`Ferienhaus website running at http://${HOST}:${PORT}`);
    for (const house of ['141', '136']) {
        console.log(`H&P iCal feed for house ${house}: ${feeds[house] ? 'configured' : 'NOT configured'}`);
    }
    console.log(PUBLIC_SITE_URL
        ? `Search engine indexing enabled for ${PUBLIC_SITE_URL}`
        : 'PUBLIC_SITE_URL not set: robots.txt blocks indexing, sitemap.xml disabled');
    console.log(`Inquiry e-mail delivery: ${inquiries.configured ? 'configured' : 'NOT configured (form falls back to the visitor\'s e-mail program)'}`);
});
