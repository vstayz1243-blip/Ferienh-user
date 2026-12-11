import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { setTimeout as delay } from 'node:timers/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const processes = [];

async function getFreePort() {
    const server = createServer();
    await new Promise((resolve, reject) => {
        server.once('error', reject);
        server.listen(0, '127.0.0.1', resolve);
    });
    const { port } = server.address();
    await new Promise((resolve) => server.close(resolve));
    return port;
}

async function startServer(extraEnv) {
    const port = await getFreePort();
    const env = { ...process.env, PORT: String(port), ...extraEnv };
    if (extraEnv.PUBLIC_SITE_URL === undefined) delete env.PUBLIC_SITE_URL;
    const child = spawn(process.execPath, ['server.mjs'], { cwd: ROOT, env, stdio: ['ignore', 'ignore', 'pipe'] });
    processes.push(child);
    const baseUrl = `http://127.0.0.1:${port}`;
    for (let attempt = 0; attempt < 60; attempt += 1) {
        if (child.exitCode !== null) throw new Error(`Server exited early (code ${child.exitCode})`);
        try {
            if ((await fetch(baseUrl + '/api/health')).ok) return baseUrl;
        } catch {}
        await delay(100);
    }
    throw new Error('Server did not become ready');
}

after(async () => {
    await Promise.all(processes.filter((child) => child.exitCode === null).map((child) => {
        child.kill('SIGTERM');
        return Promise.race([new Promise((resolve) => child.once('exit', resolve)), delay(2000)]);
    }));
});

test('without PUBLIC_SITE_URL robots.txt blocks indexing and sitemap.xml is disabled', async () => {
    const baseUrl = await startServer({ PUBLIC_SITE_URL: undefined });

    const robots = await fetch(baseUrl + '/robots.txt');
    assert.equal(robots.status, 200);
    assert.match(robots.headers.get('content-type'), /text\/plain/);
    assert.equal(await robots.text(), 'User-agent: *\nDisallow: /\n');

    const sitemap = await fetch(baseUrl + '/sitemap.xml');
    assert.equal(sitemap.status, 404);
});

test('with PUBLIC_SITE_URL robots.txt allows indexing and sitemap.xml lists public pages', async () => {
    const baseUrl = await startServer({ PUBLIC_SITE_URL: 'https://ferienhaus.example.test/some/path' });

    const robotsText = await (await fetch(baseUrl + '/robots.txt')).text();
    assert.match(robotsText, /^Allow: \/$/m);
    assert.match(robotsText, /^Disallow: \/api\/$/m);
    assert.match(robotsText, /^Sitemap: https:\/\/ferienhaus\.example\.test\/sitemap\.xml$/m);

    const sitemap = await fetch(baseUrl + '/sitemap.xml');
    assert.equal(sitemap.status, 200);
    assert.match(sitemap.headers.get('content-type'), /application\/xml/);
    const xml = await sitemap.text();
    const locations = [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map((match) => match[1]);
    assert.deepEqual(locations, [
        'https://ferienhaus.example.test/',
        'https://ferienhaus.example.test/en/',
        'https://ferienhaus.example.test/haeuser',
        'https://ferienhaus.example.test/en/houses',
        'https://ferienhaus.example.test/ferienhaus-141.html',
        'https://ferienhaus.example.test/en/holiday-home-141',
        'https://ferienhaus.example.test/ferienhaus-136.html',
        'https://ferienhaus.example.test/en/holiday-home-136',
        'https://ferienhaus.example.test/auszeit',
        'https://ferienhaus.example.test/en/getaway',
        'https://ferienhaus.example.test/faq',
        'https://ferienhaus.example.test/en/faq',
        'https://ferienhaus.example.test/kontakt',
        'https://ferienhaus.example.test/en/contact'
    ]);
    assert.match(xml, /<lastmod>\d{4}-\d{2}-\d{2}<\/lastmod>/);
    assert.match(xml, /xmlns:xhtml="http:\/\/www\.w3\.org\/1999\/xhtml"/);
    // Every page names both language versions and German as default.
    const urlBlocks = xml.split('<url>').slice(1);
    assert.equal(urlBlocks.length, 14);
    for (const block of urlBlocks) {
        assert.match(block, /hreflang="de" href="https:\/\/ferienhaus\.example\.test\//);
        assert.match(block, /hreflang="en" href="https:\/\/ferienhaus\.example\.test\/en\//);
        assert.match(block, /hreflang="x-default"/);
    }

    for (const location of locations) {
        const response = await fetch(baseUrl + new URL(location).pathname);
        assert.equal(response.status, 200, `Sitemap entry ${location} must be served`);
        const html = await response.text();
        const expectedLang = new URL(location).pathname.startsWith('/en/') ? 'en' : 'de';
        assert.match(html, new RegExp(`<html lang="${expectedLang}">`), `${location} must declare lang="${expectedLang}"`);
    }
});

test('English pages link back to their German counterparts and vice versa', async () => {
    const pairs = [
        ['index.html', 'en/index.html', '/', '/en/'],
        ['haeuser.html', 'en/houses.html', '/haeuser', '/en/houses'],
        ['ferienhaus-141.html', 'en/holiday-home-141.html', '/ferienhaus-141.html', '/en/holiday-home-141'],
        ['ferienhaus-136.html', 'en/holiday-home-136.html', '/ferienhaus-136.html', '/en/holiday-home-136'],
        ['auszeit.html', 'en/getaway.html', '/auszeit', '/en/getaway'],
        ['faq.html', 'en/faq.html', '/faq', '/en/faq'],
        ['kontakt.html', 'en/contact.html', '/kontakt', '/en/contact']
    ];
    for (const [deFile, enFile, dePath, enPath] of pairs) {
        const de = await readFile(path.join(ROOT, deFile), 'utf8');
        const en = await readFile(path.join(ROOT, enFile), 'utf8');
        assert.ok(de.includes(`class="lang-switch" href="${enPath}"`), `${deFile} must switch to ${enPath}`);
        assert.ok(en.includes(`class="lang-switch" href="${dePath}"`), `${enFile} must switch to ${dePath}`);
        // English pages use root-relative asset paths so they work below /en/.
        assert.doesNotMatch(en, /(src|href)="\.\//, `${enFile} must not use ./ paths`);
    }
    const enDetail = JSON.parse((await readFile(path.join(ROOT, 'en/holiday-home-141.html'), 'utf8'))
        .match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/)[1]);
    assert.equal(enDetail['@type'], 'VacationRental');
    assert.equal(enDetail.containsPlace.numberOfBedrooms, 3);
});

test('house detail pages contain valid VacationRental structured data', async () => {
    for (const [house, bedrooms] of [['141', 3], ['136', 2]]) {
        const html = await readFile(path.join(ROOT, `ferienhaus-${house}.html`), 'utf8');
        const match = html.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/);
        assert.ok(match, `ferienhaus-${house}.html needs JSON-LD`);
        const data = JSON.parse(match[1]);
        assert.equal(data['@type'], 'VacationRental');
        assert.match(data.name, new RegExp(house));
        assert.equal(data.containsPlace.numberOfBedrooms, bedrooms);
        assert.equal(typeof data.geo.latitude, 'number');
        for (const image of data.image) {
            await readFile(path.join(ROOT, image));
        }
    }
});
