import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createServer, get as httpGet } from 'node:http';
import { setTimeout as delay } from 'node:timers/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
let feedServer;
let appProcess;
let baseUrl;
let validDate;
let checkoutDate;
let stderr = '';

async function listen(server) {
    await new Promise((resolve, reject) => {
        server.once('error', reject);
        server.listen(0, '127.0.0.1', resolve);
    });
    return server.address().port;
}

async function getFreePort() {
    const server = createServer();
    const port = await listen(server);
    await new Promise((resolve) => server.close(resolve));
    return port;
}

async function waitForHealth(url) {
    for (let attempt = 0; attempt < 60; attempt += 1) {
        if (appProcess.exitCode !== null) {
            throw new Error(`API process exited early (code ${appProcess.exitCode}): ${stderr}`);
        }
        try {
            const response = await fetch(url + '/api/health');
            if (response.ok) return;
        } catch {}
        await delay(100);
    }
    throw new Error(`API did not become ready: ${stderr}`);
}

before(async () => {
    const start = new Date();
    start.setUTCDate(start.getUTCDate() + 10);
    validDate = start.toISOString().slice(0, 10).replaceAll('-', '');
    const checkout = new Date(start);
    checkout.setUTCDate(checkout.getUTCDate() + 2);
    checkoutDate = checkout.toISOString().slice(0, 10).replaceAll('-', '');

    const ics = [
        'BEGIN:VCALENDAR',
        'VERSION:2.0',
        'PRODID:-//Ferienhaus Tests//DE',
        'BEGIN:VEVENT',
        'UID:integration-booking@example.test',
        'DTSTAMP:20260101T120000Z',
        `DTSTART;VALUE=DATE:${validDate}`,
        `DTEND;VALUE=DATE:${checkoutDate}`,
        'SUMMARY:Test booking',
        'END:VEVENT',
        'END:VCALENDAR'
    ].join('\r\n') + '\r\n';

    feedServer = createServer((request, response) => {
        response.writeHead(200, { 'Content-Type': 'text/calendar; charset=utf-8' });
        response.end(request.url === '/invalid' ? 'not an ical feed' : ics);
    });
    const feedPort = await listen(feedServer);
    const appPort = await getFreePort();

    baseUrl = `http://127.0.0.1:${appPort}`;
    appProcess = spawn(process.execPath, ['server.mjs'], {
        cwd: ROOT,
        env: {
            ...process.env,
            PORT: String(appPort),
            HP_ICAL_141_URL: `http://127.0.0.1:${feedPort}/valid`,
            HP_ICAL_136_URL: `http://127.0.0.1:${feedPort}/invalid`
        },
        stdio: ['ignore', 'ignore', 'pipe']
    });
    appProcess.stderr.setEncoding('utf8');
    appProcess.stderr.on('data', (chunk) => { stderr += chunk; });
    await waitForHealth(baseUrl);
});

after(async () => {
    if (appProcess && appProcess.exitCode === null) {
        appProcess.kill('SIGTERM');
        await Promise.race([
            new Promise((resolve) => appProcess.once('exit', resolve)),
            delay(2000)
        ]);
    }
    if (feedServer?.listening) {
        await new Promise((resolve) => feedServer.close(resolve));
    }
});

test('health endpoint returns HTTP 200', async () => {
    const response = await fetch(baseUrl + '/api/health');
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { status: 'ok' });
});

test('availability endpoint parses iCalendar and caches the result', async () => {
    const firstResponse = await fetch(baseUrl + '/api/availability?house=141');
    const first = await firstResponse.json();
    assert.equal(firstResponse.status, 200, JSON.stringify(first) + '\\n' + stderr);
    const startIso = `${validDate.slice(0, 4)}-${validDate.slice(4, 6)}-${validDate.slice(6, 8)}`;
    const checkoutIso = `${checkoutDate.slice(0, 4)}-${checkoutDate.slice(4, 6)}-${checkoutDate.slice(6, 8)}`;

    assert.equal(first.house, '141');
    assert.equal(first.bookedDates.includes(startIso), true);
    assert.equal(first.bookedDates.includes(checkoutIso), false);
    assert.equal(first.cached, false);

    const secondResponse = await fetch(baseUrl + '/api/availability?house=141');
    assert.equal(secondResponse.status, 200);
    assert.equal((await secondResponse.json()).cached, true);
});

test('malformed iCalendar feed returns a controlled 502 response', async () => {
    const response = await fetch(baseUrl + '/api/availability?house=136');
    assert.equal(response.status, 502);
    assert.match((await response.json()).error, /valid iCalendar/i);
});

test('unknown house is rejected with HTTP 400', async () => {
    const response = await fetch(baseUrl + '/api/availability?house=999');
    assert.equal(response.status, 400);
});

test('unsupported API method is rejected with HTTP 405', async () => {
    const response = await fetch(baseUrl + '/api/availability?house=141', { method: 'POST' });
    assert.equal(response.status, 405);
});

test('website pages and frontend assets are served successfully', async () => {
    const paths = [
        '/',
        '/faq',
        '/ferienhaus-141.html',
        '/ferienhaus-136.html',
        '/impressum.html',
        '/datenschutz.html',
        '/bildnachweise.html',
        '/site.js',
        '/style.css'
    ];

    for (const path of paths) {
        const response = await fetch(baseUrl + path);
        assert.equal(response.status, 200, `Expected ${path} to be served`);
        if (path === '/') assert.match(await response.text(), /Ferienhaus/i);
    }
});

// fetch() does not allow overriding the Host header, so use node:http for that.
function getWithHost(url, host) {
    return new Promise((resolve, reject) => {
        httpGet(url, { headers: { Host: host } }, (response) => {
            response.resume();
            response.on('end', () => resolve(response));
        }).on('error', reject);
    });
}

const EXPECTED_CSP = "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self'; font-src 'self'; "
    + "connect-src 'self'; frame-src https://www.google.com; object-src 'none'; base-uri 'none'; "
    + "form-action 'self'; frame-ancestors 'self'";

test('every response carries the security headers exactly once', async () => {
    for (const path of ['/', '/haeuser', '/en/houses', '/style.css', '/site.js', '/robots.txt', '/does-not-exist',
        '/api/health', '/api/availability?house=999']) {
        // A public host name (as behind Tailscale Funnel / Nginx) gets the strict policy.
        const response = await getWithHost(baseUrl + path, 'raspitest.example.ts.net');
        const { headers, rawHeaders } = response;
        assert.equal(headers['content-security-policy'], EXPECTED_CSP, path);
        assert.equal(headers['strict-transport-security'], 'max-age=31536000', path);
        assert.equal(headers['x-content-type-options'], 'nosniff', path);
        assert.equal(headers['referrer-policy'], 'strict-origin-when-cross-origin', path);
        assert.equal(headers['x-frame-options'], 'SAMEORIGIN', path);
        assert.equal(headers['permissions-policy'], 'camera=(), microphone=(), geolocation=()', path);
        // No header may be sent twice.
        const names = rawHeaders.filter((_, index) => index % 2 === 0).map((name) => name.toLowerCase());
        assert.equal(new Set(names).size, names.length, `${path}: duplicate headers ${names}`);
    }
});

test('CSP permits the local FastAPI dev server only when the site is opened on localhost', async () => {
    for (const host of ['127.0.0.1:3000', 'localhost:3000']) {
        const local = await getWithHost(baseUrl + '/', host);
        assert.match(local.headers['content-security-policy'], /connect-src 'self' http:\/\/127\.0\.0\.1:8000;/, host);
    }
    for (const host of ['192.168.1.20', 'raspitest.example.ts.net', 'localhost.evil.example']) {
        const remote = await getWithHost(baseUrl + '/', host);
        assert.equal(remote.headers['content-security-policy'], EXPECTED_CSP, host);
    }
});

test('HTML pages contain no inline scripts, event handlers or style attributes', async () => {
    const { readdir, readFile } = await import('node:fs/promises');
    const files = [
        ...(await readdir(ROOT)).filter((name) => name.endsWith('.html')),
        ...(await readdir(path.join(ROOT, 'en'))).filter((name) => name.endsWith('.html')).map((name) => `en/${name}`)
    ];
    assert.ok(files.length > 10);
    for (const file of files) {
        const html = await readFile(path.join(ROOT, file), 'utf8');
        for (const [, attributes, body] of html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)) {
            if (/type="application\/ld\+json"/i.test(attributes)) continue;
            assert.match(attributes, /\bsrc=/, `${file}: inline <script> would be blocked by the CSP`);
            assert.equal(body.trim(), '', `${file}: script with src must not have inline content`);
        }
        assert.doesNotMatch(html, /<[^>]+\son[a-z]+\s*=/i, `${file}: inline event handler`);
        assert.doesNotMatch(html, /<[^>]+\sstyle\s*=/i, `${file}: style attribute`);
        assert.doesNotMatch(html, /<style\b/i, `${file}: inline <style> block`);
    }
});
