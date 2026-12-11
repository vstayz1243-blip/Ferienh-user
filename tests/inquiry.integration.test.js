import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createServer as createHttpServer } from 'node:http';
import { createServer as createTcpServer } from 'node:net';
import { setTimeout as delay } from 'node:timers/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const processes = [];
const mails = [];
let smtpServer;
let baseUrl;
let unconfiguredUrl;

// Minimal SMTP server that records every DATA payload.
function startFakeSmtp() {
    const server = createTcpServer((socket) => {
        socket.setEncoding('utf8');
        let buffer = '';
        let inData = false;
        let data = '';
        socket.write('220 fake.smtp.test ESMTP\r\n');
        socket.on('data', (chunk) => {
            buffer += chunk;
            let index;
            while ((index = buffer.indexOf('\r\n')) !== -1) {
                const line = buffer.slice(0, index);
                buffer = buffer.slice(index + 2);
                if (inData) {
                    if (line === '.') {
                        inData = false;
                        mails.push(data);
                        data = '';
                        socket.write('250 OK queued\r\n');
                    } else {
                        data += line + '\n';
                    }
                    continue;
                }
                const command = line.slice(0, 4).toUpperCase();
                if (command === 'EHLO' || command === 'HELO') socket.write('250-fake.smtp.test\r\n250 8BITMIME\r\n');
                else if (command === 'DATA') { inData = true; socket.write('354 End data with <CR><LF>.<CR><LF>\r\n'); }
                else if (command === 'QUIT') { socket.write('221 Bye\r\n'); socket.end(); }
                else socket.write('250 OK\r\n');
            }
        });
    });
    return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(server)));
}

async function getFreePort() {
    const server = createHttpServer();
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    const { port } = server.address();
    await new Promise((resolve) => server.close(resolve));
    return port;
}

async function startApp(extraEnv) {
    const port = await getFreePort();
    const env = { ...process.env, PORT: String(port), HOST: '127.0.0.1', ...extraEnv };
    for (const key of ['SMTP_HOST', 'INQUIRY_TO', 'INQUIRY_FROM', 'SMTP_USER']) {
        if (!(key in extraEnv)) delete env[key];
    }
    const child = spawn(process.execPath, ['server.mjs'], { cwd: ROOT, env, stdio: ['ignore', 'ignore', 'pipe'] });
    processes.push(child);
    const url = `http://127.0.0.1:${port}`;
    for (let attempt = 0; attempt < 60; attempt += 1) {
        if (child.exitCode !== null) throw new Error(`Server exited early (code ${child.exitCode})`);
        try {
            if ((await fetch(url + '/api/health')).ok) return url;
        } catch {}
        await delay(100);
    }
    throw new Error('Server did not become ready');
}

function futureDate(days) {
    const date = new Date();
    date.setUTCDate(date.getUTCDate() + days);
    return date.toISOString().slice(0, 10);
}

const validInquiry = () => ({
    name: 'Erika Mustermann',
    email: 'erika@example.test',
    house: 'Ferienhaus 141',
    arrival: futureDate(20),
    departure: futureDate(23),
    guests: '4',
    message: 'Wir reisen mit zwei Kindern an.',
    website: ''
});

const post = (url, body, headers = {}) => fetch(url + '/api/inquiry', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...headers },
    body: typeof body === 'string' ? body : JSON.stringify(body)
});

before(async () => {
    smtpServer = await startFakeSmtp();
    baseUrl = await startApp({
        SMTP_HOST: '127.0.0.1',
        SMTP_PORT: String(smtpServer.address().port),
        SMTP_SECURE: 'false',
        SMTP_IGNORE_TLS: 'true',
        INQUIRY_TO: 'gastgeber@example.test',
        INQUIRY_FROM: 'website@example.test'
    });
    unconfiguredUrl = await startApp({});
});

after(async () => {
    await Promise.all(processes.filter((child) => child.exitCode === null).map((child) => {
        child.kill('SIGTERM');
        return Promise.race([new Promise((resolve) => child.once('exit', resolve)), delay(2000)]);
    }));
    await new Promise((resolve) => smtpServer.close(resolve));
});

test('a valid inquiry is delivered by e-mail with the guest as Reply-To', async () => {
    const response = await post(baseUrl, validInquiry());
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { accepted: true });

    assert.equal(mails.length, 1);
    const mail = mails[0];
    assert.match(mail, /^To: gastgeber@example\.test$/m);
    assert.match(mail, /^Reply-To: .*erika@example\.test/m);
    assert.match(mail, /^Subject: .*Buchungsanfrage/m);
    assert.match(mail, /Erika Mustermann/);
    assert.match(mail, /Personen: 4/);
    assert.match(mail, /3 N=C3=A4chte|3 Nächte/);
});

test('invalid fields are rejected with the offending field name', async () => {
    const cases = [
        [{ email: 'keine-adresse' }, 'email'],
        [{ name: '   ' }, 'name'],
        [{ house: 'Ferienhaus 999' }, 'house'],
        [{ arrival: '2020-01-01', departure: '2020-01-03' }, 'arrival'],
        [{ departure: futureDate(20) }, 'departure'],
        [{ arrival: '2026-02-30' }, 'arrival'],
        [{ guests: '0' }, 'guests'],
        [{ message: 'x'.repeat(2001) }, 'message']
    ];
    for (const [override, field] of cases) {
        const response = await post(baseUrl, { ...validInquiry(), ...override });
        assert.equal(response.status, 400, JSON.stringify(override));
        assert.equal((await response.json()).field, field);
    }
    assert.equal(mails.length, 1, 'rejected inquiries must not send mail');
});

test('header injection in the name is neutralised', async () => {
    const response = await post(baseUrl, { ...validInquiry(), name: 'Eve\r\nBcc: victim@example.test' });
    assert.equal(response.status, 200);
    const mail = mails.at(-1);
    assert.doesNotMatch(mail, /^Bcc:/mi);
});

test('honeypot submissions are accepted silently without sending mail', async () => {
    const before = mails.length;
    const response = await post(baseUrl, { ...validInquiry(), website: 'https://spam.example' });
    assert.equal(response.status, 200);
    assert.equal(mails.length, before);
});

test('non-JSON, oversized, cross-origin and GET requests are rejected', async () => {
    const form = await fetch(baseUrl + '/api/inquiry', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: 'name=x'
    });
    assert.equal(form.status, 415);

    assert.equal((await post(baseUrl, '{not json')).status, 400);
    assert.equal((await post(baseUrl, { ...validInquiry(), padding: 'x'.repeat(11 * 1024) })).status, 413);
    assert.equal((await post(baseUrl, validInquiry(), { Origin: 'https://evil.example' })).status, 403);

    const get = await fetch(baseUrl + '/api/inquiry');
    assert.equal(get.status, 405);
    assert.equal(get.headers.get('allow'), 'POST');
});

test('each client is limited to five delivered inquiries per hour', async () => {
    // Two inquiries were already delivered by the earlier tests.
    for (let i = 0; i < 3; i += 1) {
        assert.equal((await post(baseUrl, validInquiry())).status, 200);
    }
    const limited = await post(baseUrl, validInquiry());
    assert.equal(limited.status, 429);
    assert.match((await limited.json()).error, /Zu viele Anfragen/);
});

test('without SMTP configuration the endpoint reports 503 so the form can fall back', async () => {
    const response = await post(unconfiguredUrl, validInquiry());
    assert.equal(response.status, 503);
});

test('enquiries from the English pages are marked so the reply can be in English', async () => {
    const { validateInquiry, buildInquiryMail } = await import('../lib/inquiry.mjs');
    const config = { from: 'website@example.test', to: 'gastgeber@example.test' };

    const english = validateInquiry({ ...validInquiry(), lang: 'en' });
    assert.equal(english.lang, 'en');
    const englishMail = buildInquiryMail(english, config);
    assert.match(englishMail.subject, /^\[EN\] Buchungsanfrage/);
    assert.match(englishMail.text, /Sprache: Englisch/);

    const german = validateInquiry({ ...validInquiry(), lang: 'fr' });
    assert.equal(german.lang, 'de');
    const germanMail = buildInquiryMail(german, config);
    assert.doesNotMatch(germanMail.subject, /\[EN\]/);
    assert.doesNotMatch(germanMail.text, /Sprache:/);
});
