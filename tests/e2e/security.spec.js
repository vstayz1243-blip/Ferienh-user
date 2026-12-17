import { test, expect } from '@playwright/test';

test('static responses include baseline security headers', async ({ request }) => {
    const response = await request.get('/');
    expect(response.ok()).toBeTruthy();
    expect(response.headers()['x-content-type-options']).toBe('nosniff');
    expect(response.headers()['referrer-policy']).toBe('strict-origin-when-cross-origin');
    expect(response.headers()['x-frame-options']).toBe('SAMEORIGIN');
    expect(response.headers()['strict-transport-security']).toBe('max-age=31536000');
    const csp = response.headers()['content-security-policy'];
    for (const directive of ["default-src 'self'", "script-src 'self'", "style-src 'self'", "img-src 'self'",
        "font-src 'self'", 'frame-src https://www.google.com', "object-src 'none'", "base-uri 'none'",
        "form-action 'self'", "frame-ancestors 'self'"]) {
        expect(csp).toContain(directive);
    }
    expect(csp).not.toContain('unsafe-inline');
    expect(csp).not.toContain('unsafe-eval');
});

test('environment and hidden repository files are not served', async ({ request }) => {
    for (const path of ['/.env', '/.git/config', '/.github/workflows/tests.yml']) {
        const response = await request.get(path);
        expect([403, 404]).toContain(response.status());
    }
});

test('only public website assets are served from the project directory', async ({ request }) => {
    for (const path of ['/server.mjs', '/README.md', '/package.json', '/package-lock.json', '/script.ts',
        '/playwright.config.js', '/deploy/install-raspberry-pi.sh', '/deploy/ferienhaus.service',
        '/lib/inquiry.mjs', '/backend/', '/tests/e2e/security.spec.js', '/node_modules/ical.js/package.json',
        '/playwright-report/index.html', '/.env.example']) {
        const response = await request.get(path);
        expect([403, 404], path).toContain(response.status());
    }
    for (const path of ['/', '/style.css', '/site.js', '/impressum.html', '/Ferienhaus-Bilder/dreiwelten-card.png',
        '/Ferienhaus-Bilder/04ebb78b-8a0e-4342-8643-5d6bcbdcb89d.JPG']) {
        const response = await request.get(path);
        expect(response.status(), path).toBe(200);
    }
});

test('encoded path traversal cannot read files outside the web root', async ({ request }) => {
    const response = await request.get('/%2e%2e%2f.env');
    expect([400, 403, 404]).toContain(response.status());
});

test('private H&P iCalendar feed URLs are not exposed in public frontend assets', async ({ request }) => {
    for (const path of ['/', '/auszeit', '/haeuser', '/kontakt', '/faq', '/site.js', '/ferienhaus-141.html', '/ferienhaus-136.html']) {
        const response = await request.get(path);
        expect(response.ok()).toBeTruthy();
        const body = await response.text();
        expect(body).not.toMatch(/api2\.hptouristik\.de\/api\/v1\/calendar/i);
    }
});

test('API errors do not return stack traces', async ({ request }) => {
    const response = await request.get('/api/availability?house=999');
    expect(response.status()).toBe(400);
    const body = await response.text();
    expect(body).not.toMatch(/at\s+\w+\s*\(|node_modules|Error:\s/);
});

test('contact form treats user input as a value rather than executable markup', async ({ page }) => {
    // Keep this security test independent from scroll-triggered reveal animations.
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto('/kontakt');

    const contactForm = page.locator('#contactForm');
    await expect(contactForm).toHaveCount(1);
    await contactForm.scrollIntoViewIfNeeded();
    await expect(contactForm).toBeVisible();

    const nameField = contactForm.locator('#name');
    await expect(nameField).toBeVisible();

    const payload = '<img src=x onerror=alert(1)>';
    const dialogs = [];
    page.on('dialog', async (dialog) => {
        dialogs.push(dialog.message());
        await dialog.dismiss();
    });

    await nameField.fill(payload);

    await expect(nameField).toHaveValue(payload);
    await expect(page.locator('img[src="x"]')).toHaveCount(0);
    expect(dialogs).toEqual([]);
});

test('pages load no third-party resources before the visitor opts in', async ({ page }) => {
    const external = [];
    page.on('request', (request) => {
        const url = new URL(request.url());
        if (url.protocol === 'data:' || ['127.0.0.1', 'localhost'].includes(url.hostname)) return;
        external.push(url.href);
    });
    await page.route('**/api/availability**', (route) => route.fulfill({ status: 200, json: { house: '141', bookedDates: [] } }));
    for (const path of ['/', '/haeuser', '/auszeit', '/faq', '/kontakt', '/ferienhaus-141.html', '/ferienhaus-136.html', '/datenschutz.html',
        '/en/', '/en/houses', '/en/getaway', '/en/faq', '/en/contact', '/en/holiday-home-141', '/en/holiday-home-136']) {
        await page.goto(path, { waitUntil: 'networkidle' });
    }
    expect(external).toEqual([]);
});

test('self-hosted fonts and scripts are served', async ({ request }) => {
    for (const [path, type] of [['/fonts/roboto-latin-400-normal.woff2', 'font/woff2'], ['/vendor/gsap.min.js', 'text/javascript'], ['/vendor/ScrollTrigger.min.js', 'text/javascript'], ['/favicon.ico', 'image/x-icon'], ['/favicon.svg', 'image/svg+xml'], ['/apple-touch-icon.png', 'image/png']]) {
        const response = await request.get(path);
        expect(response.status(), path).toBe(200);
        expect(response.headers()['content-type'], path).toContain(type);
    }
    expect((await request.get('/fonts/OFL.txt')).status()).toBe(404);
});

test('Content-Security-Policy causes no violations across the interactive features', async ({ page }) => {
    test.setTimeout(120_000);
    // GSAP reveals keep sections hidden (autoAlpha) until they are scrolled into view.
    const reveal = async (locator) => {
        await locator.evaluate((element) => element.scrollIntoView({ block: 'center' }));
        await expect(locator).toBeVisible();
        return locator;
    };
    const violations = [];
    // Report violations from inside the page as console errors, in addition to Chromium's own messages.
    await page.addInitScript(() => {
        document.addEventListener('securitypolicyviolation', (event) => {
            console.error(`CSP violation: ${event.violatedDirective} blocked ${event.blockedURI || 'inline'} (${event.sourceFile}:${event.lineNumber})`);
        });
    });
    page.on('console', (message) => {
        if (/Content Security Policy|CSP violation/i.test(message.text())) violations.push(`${page.url()}: ${message.text()}`);
    });
    page.on('pageerror', (error) => {
        if (/Content Security Policy/i.test(error.message)) violations.push(`${page.url()}: ${error.message}`);
    });
    await page.route('**/api/availability**', (route) => route.fulfill({
        status: 200,
        json: { house: new URL(route.request().url()).searchParams.get('house'), bookedDates: [], fetchedAt: new Date().toISOString() }
    }));
    // Routes registered later take precedence: block everything external, then allow the map stand-in.
    await page.route('https://**/*', (route) => route.abort());
    // Stand in for the Google Maps embed so the test needs no internet access. The CSP check
    // (frame-src) happens in the browser before this route is consulted.
    await page.route('https://www.google.com/maps**', (route) =>
        route.fulfill({ status: 200, contentType: 'text/html', body: '<!doctype html><title>Map</title><p>Map</p>' }));

    // Every page with GSAP + ScrollTrigger running (vendor scripts are not blocked here) and scrolled through.
    for (const path of ['/', '/auszeit', '/haeuser', '/faq', '/kontakt', '/ferienhaus-141.html', '/ferienhaus-136.html',
        '/impressum.html', '/datenschutz.html', '/bildnachweise.html', '/en/', '/en/houses', '/en/getaway', '/en/faq',
        '/en/contact', '/en/holiday-home-141', '/en/holiday-home-136']) {
        await page.goto(path, { waitUntil: 'networkidle' });
        await page.evaluate(async () => {
            for (let y = 0; y < document.body.scrollHeight; y += 600) {
                window.scrollTo(0, y);
                await new Promise((resolve) => setTimeout(resolve, 30));
            }
        });
    }

    // Houses page: calendars, gallery, lightbox and the click-to-load map.
    await page.goto('/haeuser');
    const calendar = page.locator('[data-calendar-house="141"]');
    await expect(calendar.locator('[data-calendar-status]')).toContainText('Live-Daten von H&P geladen');
    await (await reveal(calendar.locator('[data-calendar-next]'))).click();
    await (await reveal(calendar.locator('button.calendar-day').first())).click();

    const gallery = page.locator('.house-gallery').first();
    await reveal(gallery);
    await gallery.locator('.gallery-arrow-next').click({ force: true });
    await expect(gallery.locator('[data-gallery-image]').nth(1)).toHaveClass(/is-active/);
    await gallery.locator('[data-gallery-image].is-active').click();
    const lightbox = page.locator('#galleryLightbox');
    await expect(lightbox).toBeVisible();
    await lightbox.getByRole('button', { name: 'Bildansicht schließen' }).click();

    await (await reveal(page.locator('.map-consent .map-consent-button'))).click();
    const map = page.locator('.location-map iframe');
    await expect(map).toHaveAttribute('src', /^https:\/\/www\.google\.com\/maps/);
    await expect(page.frameLocator('.location-map iframe').locator('p')).toHaveText('Map');

    // Contact form: client-side validation and the server's validation answer.
    await page.goto('/kontakt');
    await (await reveal(page.locator('#email'))).fill('not-an-email');
    await (await reveal(page.locator('#contactForm [type="submit"]'))).click();
    expect(await page.locator('#email').evaluate((element) => element.checkValidity())).toBe(false);

    expect(violations).toEqual([]);
});
