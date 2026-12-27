import { test, expect } from '@playwright/test';

function dateOffset(days) {
    const value = new Date();
    value.setDate(value.getDate() + days);
    const year = value.getFullYear();
    const month = String(value.getMonth() + 1).padStart(2, '0');
    const day = String(value.getDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
}

test.beforeEach(async ({ page }) => {
    const bookedDate = dateOffset(5);

    // Keep the browser suite deterministic and independent from private H&P feeds.
    await page.route('**/api/availability**', async (route) => {
        const house = new URL(route.request().url()).searchParams.get('house');
        if (!['141', '136'].includes(house)) {
            await route.fulfill({ status: 400, json: { error: 'Invalid house' } });
            return;
        }
        await route.fulfill({
            status: 200,
            contentType: 'application/json',
            json: {
                house,
                bookedDates: [bookedDate],
                fetchedAt: new Date().toISOString(),
                rangeMonths: 18,
                cached: false
            }
        });
    });

    // External fonts, stock images and animation CDN are not required for functional tests.
    await page.route('https://**/*', (route) => route.abort());
    // GSAP scroll reveals are not needed for functional checks (self-hosted since the CDN was removed).
    await page.route('**/vendor/*.js', (route) => route.abort());
});

test('homepage renders the landing page and links to both main sections', async ({ page }) => {
    await page.goto('/');
    await expect(page).toHaveTitle(/Ferienhäuser 141 \/ 136/i);
    await expect(page.getByRole('heading', { level: 1 })).toContainText('Rein ins Gefühl');
    await expect(page.locator('.home-house-promo')).toHaveCount(1);
    await expect(page.locator('#nearby-highlights .nearby-card')).toHaveCount(3);
    await expect(page.locator('.dreiwelten-bottom')).toBeVisible();
    await page.goto('/auszeit');
    await expect(page.locator('#dreiwelten')).toBeVisible();
    await expect(page.locator('#idee')).toBeVisible();
    await page.goto('/haeuser');
    await expect(page.locator('.house-card')).toHaveCount(2);
    await page.goto('/kontakt');
    await expect(page.locator('#contactForm')).toBeVisible();
});

test('both detail pages can be opened directly', async ({ page }) => {
    await page.goto('/ferienhaus-141');
    await expect(page.getByRole('heading', { level: 1 })).toContainText('141');
    await expect(page.locator('.detail-booking a[href^="https://etlink.hptouristik.de/"]')).toHaveCount(1);

    await page.goto('/ferienhaus-136');
    await expect(page.getByRole('heading', { level: 1 })).toContainText('136');
    await expect(page.locator('.detail-booking a[href^="https://etlink.hptouristik.de/"]')).toHaveCount(1);
});

test('detail pages open the matching availability calendar', async ({ page }) => {
    for (const house of ['141', '136']) {
        await page.goto(`/ferienhaus-${house}.html`);
        await page.getByRole('link', { name: /Verfügbarkeit prüfen/ }).first().click();

        await expect(page).toHaveURL(new RegExp(`/haeuser\\?haus=${house}#verfuegbarkeit`));
        await expect(page.locator(`[data-calendar-house="${house}"]`)).toHaveClass(/is-targeted/);
        const otherHouse = house === '141' ? '136' : '141';
        await expect(page.locator(`[data-calendar-house="${otherHouse}"]`)).not.toHaveClass(/is-targeted/);
    }
});

test('desktop navigation links to the main sections', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name === 'mobile-chromium', 'The mobile menu has a dedicated test.');
    await page.goto('/');
    const navigation = page.locator('#main-navigation');
    await expect(navigation.getByRole('link', { name: 'Unsere Häuser' })).toHaveAttribute('href', '/haeuser');
    await expect(navigation.getByRole('link', { name: 'Die Auszeit' })).toHaveAttribute('href', '/auszeit');
    await expect(navigation.getByRole('link', { name: 'Kontakt' })).toHaveAttribute('href', '/kontakt');
    await expect(navigation.getByRole('link', { name: 'FAQ & Anreise' })).toHaveAttribute('href', '/faq');
});

test('FAQ page answers expand and topic links jump to sections', async ({ page }) => {
    await page.goto('/faq');
    await expect(page).toHaveTitle(/FAQ & Anreise/);
    await expect(page.locator('#main-navigation a[aria-current="page"]')).toHaveAttribute('href', '/faq');

    for (const id of ['aufenthalt', 'ausstattung', 'buchung', 'anreise']) {
        await expect(page.locator(`.faq-jump a[href="#${id}"]`)).toHaveCount(1);
        await expect(page.locator(`#${id}`)).toHaveCount(1);
    }

    const item = page.locator('.faq-item').filter({ hasText: 'Wie kann ich buchen?' });
    const answer = item.locator('.faq-answer');
    await expect(answer).toBeHidden();
    await item.locator('summary').click();
    await expect(answer).toBeVisible();
    await expect(answer).toContainText('H&P Touristik');
    await expect(answer.getByRole('link', { name: /Belegungskalendern/ })).toHaveAttribute('href', '/haeuser#verfuegbarkeit');
    await item.locator('summary').click();
    await expect(answer).toBeHidden();

    const arrivalLinks = page.locator('#anreise .arrival-links a');
    await expect(arrivalLinks).toHaveCount(2);
    for (const link of await arrivalLinks.all()) {
        await expect(link).toHaveAttribute('href', /^https:\/\/www\.google\.com\/maps\/search\/\?api=1&query=47\.99\d+,8\.6\d+$/);
        await expect(link).toHaveAttribute('rel', /noopener/);
    }
    await expect(page.locator('.faq-cta a[href="/kontakt"]')).toBeVisible();
});

test('mobile navigation opens and closes after selecting a section', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'mobile-chromium', 'Only the mobile project has a collapsible navigation.');
    await page.goto('/');
    const toggle = page.locator('.menu-toggle');
    const navigation = page.locator('#main-navigation');

    await toggle.click();
    await expect(toggle).toHaveAttribute('aria-expanded', 'true');
    await expect(navigation).toHaveClass(/is-open/);

    await navigation.getByRole('link', { name: 'Unsere Häuser' }).click();
    await expect(toggle).toHaveAttribute('aria-expanded', 'false');
    await expect(navigation).not.toHaveClass(/is-open/);
    await expect(page).toHaveURL(/\/haeuser$/);
});

test('calendar loads availability for both houses', async ({ page }) => {
    await page.goto('/haeuser');
    for (const house of ['141', '136']) {
        const calendar = page.locator(`[data-calendar-house="${house}"]`);
        await expect(calendar.locator('[data-calendar-status]')).toContainText('Live-Daten von H&P geladen');
        // In the last days of a month the booked day is on the next calendar page.
        if (dateOffset(5).slice(0, 7) !== dateOffset(0).slice(0, 7)) await calendar.locator('[data-calendar-next]').click();
        await expect(calendar.locator('.calendar-day.is-booked')).toHaveCount(1);
        await expect(calendar.locator('.calendar-day.is-unknown')).toHaveCount(0);
    }
});

test('calendar month navigation moves forward and backward', async ({ page }) => {
    await page.goto('/haeuser');
    const calendar = page.locator('[data-calendar-house="141"]');
    const month = calendar.locator('[data-calendar-month]');
    const initialMonth = await month.innerText();

    await calendar.locator('[data-calendar-next]').click();
    await expect(month).not.toHaveText(initialMonth);

    await calendar.locator('[data-calendar-prev]').click();
    await expect(month).toHaveText(initialMonth);
});

test('calendar displays a controlled error when the API is unavailable', async ({ page }) => {
    await page.unroute('**/api/availability**');
    await page.route('**/api/availability**', (route) =>
        route.fulfill({ status: 503, contentType: 'application/json', json: { error: 'Feed unavailable' } })
    );

    await page.goto('/haeuser');
    const status = page.locator('[data-calendar-house="141"] [data-calendar-status]');
    await expect(status).toContainText('Live-Daten aktuell nicht erreichbar');
    await expect(status).toHaveAttribute('data-state', 'error');
    await expect(page.locator('[data-calendar-house="141"] .calendar-day.is-unknown').first()).toBeVisible();
});

async function clickCalendarDate(calendar, key) {
    const day = calendar.locator(`[data-date="${key}"]`);
    for (let attempt = 0; attempt < 3 && await day.count() === 0; attempt += 1) {
        // The calendar may already show a later month than the requested day.
        const firstShown = await calendar.locator('[data-date]').first().getAttribute('data-date');
        await calendar.locator(key < firstShown ? '[data-calendar-prev]' : '[data-calendar-next]').click();
    }
    await day.click();
}

test('calendar date selection prefills the contact form', async ({ page }) => {
    const arrivalDate = dateOffset(1);
    const departureDate = dateOffset(3);
    await page.goto('/haeuser');
    const calendar = page.locator('[data-calendar-house="136"]');
    await expect(calendar.locator('[data-calendar-status]')).toContainText('Live-Daten von H&P geladen');

    const inquiry = calendar.locator('[data-calendar-inquiry]');
    await expect(inquiry).toBeHidden();

    await clickCalendarDate(calendar, arrivalDate);
    await expect(calendar.locator(`[data-date="${arrivalDate}"]`)).toHaveAttribute('aria-pressed', 'true');
    await expect(calendar.locator('[data-calendar-selection-text]')).toContainText('Wähle jetzt deinen Abreisetag');

    await clickCalendarDate(calendar, departureDate);
    await expect(calendar.locator('[data-calendar-selection-text]')).toContainText('2 Nächte');
    await expect(inquiry).toHaveAttribute('href', `/kontakt?haus=136&anreise=${arrivalDate}&abreise=${departureDate}`);

    await inquiry.click();
    await expect(page).toHaveURL(/\/kontakt\?/);
    await expect(page.locator('#house')).toHaveValue('Ferienhaus 136');
    await expect(page.locator('#arrival')).toHaveValue(arrivalDate);
    await expect(page.locator('#departure')).toHaveValue(departureDate);
    await expect(page.locator('#stayDuration')).toHaveText('2 Übernachtungen');
});

test('calendar selection respects booked nights', async ({ page }) => {
    const bookedDate = dateOffset(5);
    await page.goto('/haeuser');
    const calendar = page.locator('[data-calendar-house="141"]');
    await expect(calendar.locator('[data-calendar-status]')).toContainText('Live-Daten von H&P geladen');

    // A booked day cannot start a stay.
    await expect(calendar.locator(`[data-date="${bookedDate}"]`)).toHaveCount(0);

    // ...but it can be the departure day when all nights before it are free.
    await clickCalendarDate(calendar, dateOffset(2));
    await clickCalendarDate(calendar, bookedDate);
    await expect(calendar.locator('[data-calendar-selection-text]')).toContainText('3 Nächte');

    // A stay across the booked night restarts the selection at the clicked day.
    await calendar.locator('[data-calendar-reset]').click();
    await expect(calendar.locator('[data-calendar-inquiry]')).toBeHidden();
    await clickCalendarDate(calendar, dateOffset(4));
    await clickCalendarDate(calendar, dateOffset(7));
    await expect(calendar.locator('[data-calendar-selection-text]')).toContainText('belegt');
    await expect(calendar.locator(`[data-date="${dateOffset(7)}"]`)).toHaveAttribute('aria-pressed', 'true');
    await expect(calendar.locator('[data-calendar-inquiry]')).toBeHidden();
});

test('contact form ignores invalid date parameters', async ({ page }) => {
    await page.goto('/kontakt?haus=141&anreise=2000-01-01&abreise=2000-01-05');
    await expect(page.locator('#house')).toHaveValue('Ferienhaus 141');
    await expect(page.locator('#arrival')).toHaveValue('');
    await expect(page.locator('#departure')).toHaveValue('');

    await page.goto(`/kontakt?anreise=${dateOffset(4)}&abreise=${dateOffset(2)}`);
    await expect(page.locator('#arrival')).toHaveValue('');
});

test('gallery changes slides with its controls', async ({ page }) => {
    await page.goto('/haeuser');
    const gallery = page.locator('.house-gallery').first();
    const slides = gallery.locator('[data-gallery-image]');
    await expect(slides.first()).toHaveClass(/is-active/);

    await gallery.locator('.gallery-arrow-next').click({ force: true });
    await expect(slides.nth(1)).toHaveClass(/is-active/);

    await gallery.locator('.gallery-arrow-prev').click({ force: true });
    await expect(slides.first()).toHaveClass(/is-active/);
});

test('gallery automatically advances after five seconds', async ({ page }) => {
    await page.clock.install();
    await page.goto('/haeuser');
    const slides = page.locator('.house-gallery').first().locator('[data-gallery-image]');

    await expect(slides.nth(0)).toHaveClass(/is-active/);
    await page.clock.fastForward(5000);
    await expect(slides.nth(1)).toHaveClass(/is-active/);
});

test('gallery opens and closes the lightbox', async ({ page }) => {
    await page.goto('/haeuser');
    await page.locator('.house-gallery [data-gallery-image]').first().click();

    const lightbox = page.locator('#galleryLightbox');
    await expect(lightbox).toBeVisible();
    await expect(lightbox.locator('img')).toHaveAttribute('src', /Ferienhaus-Bilder\//);

    await lightbox.getByRole('button', { name: 'Bildansicht schließen' }).click();
    await expect(lightbox).not.toBeVisible();
});

test('reduced-motion preference disables gallery autoplay', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.clock.install();
    await page.goto('/haeuser');
    const slides = page.locator('.house-gallery').first().locator('[data-gallery-image]');

    await page.clock.fastForward(10_000);
    await expect(slides.first()).toHaveClass(/is-active/);
    await expect(slides.nth(1)).not.toHaveClass(/is-active/);
});

test('house selection updates the H&P booking destination', async ({ page }) => {
    await page.goto('/kontakt');
    const house = page.locator('#house');
    const bookingLink = page.locator('#checkAvailabilityLink');

    await house.selectOption('Ferienhaus 136');
    await expect(bookingLink).toHaveAttribute('href', /62e926f3435840d9977847435863ebc0/);

    await house.selectOption('Ferienhaus 141');
    await expect(bookingLink).toHaveAttribute('href', /1828ce058f3e46a6b617ef0608db5af8/);
});

test('contact form calculates the stay duration', async ({ page }) => {
    await page.goto('/kontakt');
    await page.locator('#arrival').fill('2027-06-10');
    await page.locator('#departure').fill('2027-06-13');

    await expect(page.locator('#stayDuration')).toHaveText('3 Übernachtungen');
    await expect(page.locator('#stayNights')).toHaveText('3');
});

test('departure cannot be on or before arrival', async ({ page }) => {
    await page.goto('/kontakt');
    const arrival = page.locator('#arrival');
    const departure = page.locator('#departure');

    await arrival.fill('2027-06-10');
    await departure.fill('2027-06-10');
    await arrival.dispatchEvent('change');

    await expect(departure).toHaveValue('');
});

test('contact form rejects an invalid email address', async ({ page }) => {
    await page.goto('/kontakt');
    const email = page.locator('#email');
    await email.fill('not-an-email');

    const isValid = await email.evaluate((element) => element.checkValidity());
    expect(isValid).toBe(false);
});

async function fillInquiry(page) {
    await page.goto('/kontakt');
    await page.locator('#name').fill('Erika Mustermann');
    await page.locator('#email').fill('erika@example.test');
    await page.locator('#arrival').fill(dateOffset(20));
    await page.locator('#departure').fill(dateOffset(23));
    await page.locator('#house').selectOption('Ferienhaus 136');
}

test('contact form sends the inquiry directly to the server', async ({ page }) => {
    let payload;
    await page.route('**/api/inquiry', async (route) => {
        payload = route.request().postDataJSON();
        await route.fulfill({ status: 200, json: { accepted: true } });
    });
    await fillInquiry(page);
    await page.getByRole('button', { name: /Anfrage senden/ }).click();

    const message = page.locator('#formMessage');
    await expect(message).toContainText('Vielen Dank');
    await expect(message).toHaveAttribute('data-state', 'success');
    expect(payload).toMatchObject({
        name: 'Erika Mustermann',
        email: 'erika@example.test',
        house: 'Ferienhaus 136',
        arrival: dateOffset(20),
        departure: dateOffset(23),
        guests: '2',
        website: ''
    });
    await expect(page.locator('#name')).toHaveValue('');
    await expect(page.locator('#stayDuration')).toHaveText('Bitte wähle An- und Abreise');
});

test('contact form shows server validation errors and focuses the field', async ({ page }) => {
    await page.route('**/api/inquiry', (route) =>
        route.fulfill({ status: 400, json: { error: 'Bitte gib eine gültige E-Mail-Adresse an.', field: 'email' } })
    );
    await fillInquiry(page);
    await page.getByRole('button', { name: /Anfrage senden/ }).click();

    await expect(page.locator('#formMessage')).toHaveText('Bitte gib eine gültige E-Mail-Adresse an.');
    await expect(page.locator('#email')).toBeFocused();
    await expect(page.locator('#name')).toHaveValue('Erika Mustermann');
});

test('contact form falls back to the e-mail program when direct delivery is unavailable', async ({ page }) => {
    await page.route('**/api/inquiry', (route) =>
        route.fulfill({ status: 503, json: { error: 'Der direkte Versand ist nicht eingerichtet.' } })
    );
    await fillInquiry(page);
    // Headless Chromium has no mail handler, so the mailto: navigation leaves the page in place.
    await page.getByRole('button', { name: /Anfrage senden/ }).click();

    await expect(page.locator('#formMessage')).toContainText('E-Mail-Programm wird geöffnet');
    await expect(page.locator('#name')).toHaveValue('Erika Mustermann');
});

test('house detail inquiry preselects the requested house', async ({ page }) => {
    await page.goto('/ferienhaus-136');
    await page.getByRole('link', { name: /Aufenthalt anfragen/ }).click();
    await expect(page).toHaveURL(/\/kontakt$/);
    await expect(page.locator('#house')).toHaveValue('Ferienhaus 136');
});

test('page has SEO metadata and meaningful image alternative text', async ({ page }) => {
    await page.goto('/');
    await expect(page.locator('meta[name="description"]')).toHaveAttribute('content', /Ferienhäuser/);
    await expect(page.locator('meta[property="og:title"]')).toHaveAttribute('content', /Ferienhaus/);

    const imagesWithoutAlt = await page.locator('img').evaluateAll((images) =>
        images.filter((image) => !image.hasAttribute('alt')).length
    );
    expect(imagesWithoutAlt).toBe(0);
});

test('layout does not overflow horizontally on desktop or mobile', async ({ page }) => {
    await page.goto('/');
    const dimensions = await page.evaluate(() => ({
        viewport: document.documentElement.clientWidth,
        content: document.documentElement.scrollWidth
    }));
    expect(dimensions.content).toBeLessThanOrEqual(dimensions.viewport + 1);
});

test('Google Maps on the houses page only loads after the visitor clicks', async ({ page }) => {
    await page.goto('/haeuser');
    const placeholder = page.locator('.map-consent');
    await expect(placeholder).toBeVisible();
    await expect(page.locator('.location-map iframe')).toHaveCount(0);
    await placeholder.getByRole('button', { name: 'Karte laden' }).click();
    await expect(page.locator('.map-consent')).toHaveCount(0);
    await expect(page.locator('.location-map iframe')).toHaveAttribute('src', /google\.com\/maps/);
});
