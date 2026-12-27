import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, writeFileSync, chmodSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { startFakeSmtp } from './helpers/fake-smtp.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SCRIPT = path.join(ROOT, 'deploy', 'notify-backup-failure.mjs');
const mails = [];
let smtp;
let bin;

before(async () => {
    smtp = await startFakeSmtp(mails);
    bin = mkdtempSync(path.join(tmpdir(), 'notify-bin-'));
    const journalctl = path.join(bin, 'journalctl');
    writeFileSync(journalctl, '#!/bin/sh\necho "[backup] FEHLER: Unterspannung erkannt (get_throttled=0x50005)."\n');
    chmodSync(journalctl, 0o755);
});

after(async () => {
    await new Promise((resolve) => smtp.close(resolve));
    rmSync(bin, { recursive: true, force: true });
});

async function run(env) {
    return new Promise((resolve) => {
        const child = spawn(process.execPath, [SCRIPT, 'ferienhaus-backup.service'], {
            env: { PATH: `${bin}:${process.env.PATH}`, ...env }
        });
        let stdout = '';
        let stderr = '';
        child.stdout.on('data', (chunk) => { stdout += chunk; });
        child.stderr.on('data', (chunk) => { stderr += chunk; });
        child.on('exit', (status) => resolve({ status, stdout, stderr }));
    });
}

const smtpEnv = () => ({
    SMTP_HOST: '127.0.0.1',
    SMTP_PORT: String(smtp.address().port),
    SMTP_IGNORE_TLS: 'true',
    INQUIRY_TO: 'owner@example.test',
    INQUIRY_FROM: 'pi@example.test'
});

test('sends a warning mail with the last log lines', async () => {
    mails.length = 0;
    const result = await run(smtpEnv());
    assert.equal(result.status, 0, result.stderr);
    assert.equal(mails.length, 1);
    assert.match(mails[0], /^To: owner@example\.test$/m);
    assert.match(mails[0], /^Subject: \[.+\] Backup fehlgeschlagen$/m);
    // Quoted-printable wraps long lines; where depends on the host name in the text.
    const body = mails[0].replace(/=\n/g, '');
    assert.match(body, /Unterspannung erkannt/);
});

test('ALERT_TO overrides the recipient', async () => {
    mails.length = 0;
    const result = await run({ ...smtpEnv(), ALERT_TO: 'alerts@example.test' });
    assert.equal(result.status, 0, result.stderr);
    assert.match(mails[0], /^To: alerts@example\.test$/m);
});

test('fails clearly without SMTP settings', async () => {
    mails.length = 0;
    const result = await run({});
    assert.equal(result.status, 1);
    assert.match(result.stderr, /SMTP ist nicht konfiguriert/);
    assert.equal(mails.length, 0);
});
