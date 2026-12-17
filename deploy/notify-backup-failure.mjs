// Sends an e-mail when the Pi backup fails. systemd starts this through
// OnFailure= in ferienhaus-backup.service; the SMTP settings come from the
// website's .env (the same ones the contact form uses).
//
// Usage: node --env-file=/opt/ferienhaus/.env deploy/notify-backup-failure.mjs <unit>
import { execFileSync } from 'node:child_process';
import { hostname } from 'node:os';
import nodemailer from 'nodemailer';
import { readMailConfig } from '../lib/inquiry.mjs';

const unit = process.argv[2] || 'ferienhaus-backup.service';
const config = readMailConfig(process.env);
if (!config) {
    console.error('SMTP ist nicht konfiguriert (SMTP_HOST, INQUIRY_TO, Absender). Keine Warn-Mail gesendet.');
    process.exit(1);
}

let log;
try {
    log = execFileSync('journalctl', ['-u', unit, '-n', '40', '--no-pager', '-o', 'short-iso'], { encoding: 'utf8' });
} catch (error) {
    log = `Log konnte nicht gelesen werden: ${error.message}`;
}

const host = hostname();
const to = process.env.ALERT_TO?.trim() || config.to;
await nodemailer.createTransport(config.transport).sendMail({
    from: config.from,
    to,
    subject: `[${host}] Backup fehlgeschlagen`,
    text: [
        `Das Backup auf ${host} ist fehlgeschlagen (${unit}).`,
        '',
        'Häufige Ursachen: Unterspannung, Backup-Platte nicht eingehängt, Paperless läuft nicht.',
        'Details: sudo journalctl -u ' + unit + ' -n 50 --no-pager',
        '',
        'Letzte Log-Zeilen:',
        log.trim()
    ].join('\n')
});
console.log(`Warn-Mail an ${to} gesendet.`);
