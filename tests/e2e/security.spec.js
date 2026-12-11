import { test, expect } from '@playwright/test';

test('static responses include baseline security headers', async ({ request }) => {
    const response = await request.get('/');
    expect(response.ok()).toBeTruthy();
    expect(response.headers()['x-content-type-options']).toBe('nosniff');
    expect(response.headers()['referrer-policy']).toBe('strict-origin-when-cross-origin');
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
