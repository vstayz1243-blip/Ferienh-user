import { test, expect } from '@playwright/test';

function dateOffset(days) {
    const value = new Date();
    value.setDate(value.getDate() + days);
    return [value.getFullYear(), String(value.getMonth() + 1).padStart(2, '0'), String(value.getDate()).padStart(2, '0')].join('-');
}

async function clickCalendarDate(calendar, key) {
    const day = calendar.locator(`[data-date="${key}"]`);
    for (let attempt = 0; attempt < 3 && await day.count() === 0; attempt += 1) {
        await calendar.locator('[data-calendar-next]').click();
    }
    await day.click();
}

async function openMenuIfMobile(page, testInfo) {
    if (testInfo.project.name === 'mobile-chromium') await page.locator('.menu-toggle').click();
}

test.beforeEach(async ({ page }) => {
    await page.route('**/api/availability**', (route) => {
        const house = new URL(route.request().url()).searchParams.get('house');
        return route.fulfill({ status: 200, json: { house, bookedDates: [dateOffset(5)], fetchedAt: new Date().toISOString() } });
    });
    await page.route('https://**/*', (route) => route.abort());
    await page.route('**/vendor/*.js', (route) => route.abort());
});

test('English pages are served with English navigation', async ({ page }) => {
    for (const [path, heading] of [['/en/', /Leave everyday life/], ['/en/houses', /Two houses/], ['/en/getaway', /DreiWelten Card/],
        ['/en/holiday-home-141', /Holiday home/], ['/en/holiday-home-136', /Holiday home/], ['/en/faq', /Questions/], ['/en/contact', /Ready for the/]]) {
        const response = await page.goto(path);
        expect(response.status()).toBe(200);
        await expect(page.locator('html')).toHaveAttribute('lang', 'en');
        await expect(page.locator('main h1, main h2').first()).toHaveText(heading);
        await expect(page.locator('#main-navigation a[href="/en/houses"]').first()).toBeAttached();
    }
});

test('language switch moves between the German and English version of a page', async ({ page }, testInfo) => {
    await page.goto('/haeuser');
    await openMenuIfMobile(page, testInfo);
    await page.locator('#main-navigation .lang-switch').click();
    await expect(page).toHaveURL(/\/en\/houses$/);
    await expect(page.locator('html')).toHaveAttribute('lang', 'en');

    await openMenuIfMobile(page, testInfo);
    await page.locator('#main-navigation .lang-switch').click();
    await expect(page).toHaveURL(/\/haeuser$/);
    await expect(page.locator('html')).toHaveAttribute('lang', 'de');
});

test('English calendar uses English texts and links to the English contact form', async ({ page }) => {
    const arrivalDate = dateOffset(1);
    const departureDate = dateOffset(3);
    await page.goto('/en/houses');
    const calendar = page.locator('[data-calendar-house="141"]');
    await expect(calendar.locator('[data-calendar-status]')).toContainText('Live data from H&P loaded');

    await clickCalendarDate(calendar, arrivalDate);
    await expect(calendar.locator('[data-calendar-selection-text]')).toContainText('Now choose your departure day');
    await clickCalendarDate(calendar, departureDate);
    await expect(calendar.locator('[data-calendar-selection-text]')).toContainText('2 nights');

    const inquiry = calendar.locator('[data-calendar-inquiry]');
    await expect(inquiry).toHaveAttribute('href', `/en/contact?haus=141&anreise=${arrivalDate}&abreise=${departureDate}`);
    await inquiry.click();
    await expect(page.locator('#house')).toHaveValue('Ferienhaus 141');
    await expect(page.locator('#stayDuration')).toHaveText('2 nights');
});

test('English contact form sends lang=en and shows English messages', async ({ page }) => {
    let payload;
    await page.route('**/api/inquiry', async (route) => {
        payload = route.request().postDataJSON();
        if (payload.email === 'wrong@example.test') {
            await route.fulfill({ status: 400, json: { error: 'Bitte gib eine gültige E-Mail-Adresse an.', field: 'email' } });
        } else {
            await route.fulfill({ status: 200, json: { accepted: true } });
        }
    });
    await page.goto('/en/contact');
    await expect(page.locator('#stayDuration')).toHaveText('Please choose arrival and departure');
    await page.locator('#name').fill('Jane Doe');
    await page.locator('#email').fill('wrong@example.test');
    await page.locator('#arrival').fill(dateOffset(20));
    await page.locator('#departure').fill(dateOffset(23));
    await page.getByRole('button', { name: /Send enquiry/ }).click();
    await expect(page.locator('#formMessage')).toHaveText('Please enter a valid e-mail address.');
    await expect(page.locator('#email')).toBeFocused();

    await page.locator('#email').fill('jane@example.test');
    await page.getByRole('button', { name: /Send enquiry/ }).click();
    await expect(page.locator('#formMessage')).toContainText('Thank you!', { timeout: 15_000 });
    expect(payload).toMatchObject({ name: 'Jane Doe', email: 'jane@example.test', lang: 'en', house: 'Noch offen' });
});
