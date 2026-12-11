import nodemailer from 'nodemailer';

export const HOUSES = ['Noch offen', 'Ferienhaus 141', 'Ferienhaus 136'];
const BOOKING_URLS = {
    'Ferienhaus 141': 'https://etlink.hptouristik.de/?id=1828ce058f3e46a6b617ef0608db5af8',
    'Ferienhaus 136': 'https://etlink.hptouristik.de/?id=62e926f3435840d9977847435863ebc0'
};
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
// Deliberately simple: one @, no whitespace or angle brackets, a dot in the domain.
const EMAIL = /^[^\s@<>()[\],;:"]+@[^\s@<>()[\],;:"]+\.[^\s@<>()[\],;:"]{2,}$/;
const MAX_BODY_BYTES = 10 * 1024;
const RATE_LIMIT = { windowMs: 60 * 60 * 1000, max: 5 };

export class InquiryError extends Error {
    constructor(statusCode, message, field) {
        super(message);
        this.statusCode = statusCode;
        this.field = field;
    }
}

export function readMailConfig(env = process.env) {
    const host = env.SMTP_HOST?.trim();
    const to = env.INQUIRY_TO?.trim();
    const from = env.INQUIRY_FROM?.trim() || env.SMTP_USER?.trim();
    if (!host || !to || !from) return null;
    const port = Number(env.SMTP_PORT || 587);
    return {
        transport: {
            host,
            port,
            secure: env.SMTP_SECURE ? env.SMTP_SECURE === 'true' : port === 465,
            auth: env.SMTP_USER ? { user: env.SMTP_USER, pass: env.SMTP_PASS || '' } : undefined,
            connectionTimeout: 10_000,
            greetingTimeout: 10_000,
            socketTimeout: 15_000,
            // Only for local tests against a fake SMTP server.
            ignoreTLS: env.SMTP_IGNORE_TLS === 'true'
        },
        to,
        from
    };
}

const isValidDate = (value) => {
    if (!ISO_DATE.test(value)) return false;
    const date = new Date(value + 'T00:00:00Z');
    return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
};
const cleanLine = (value) => String(value ?? '').replace(/[\r\n\t]+/g, ' ').trim();
const formatDate = (value) => value.split('-').reverse().join('.');

export function validateInquiry(input, now = new Date()) {
    if (!input || typeof input !== 'object' || Array.isArray(input)) {
        throw new InquiryError(400, 'Ungültige Anfrage.');
    }
    const name = cleanLine(input.name);
    const email = cleanLine(input.email);
    const house = cleanLine(input.house);
    const arrival = cleanLine(input.arrival);
    const departure = cleanLine(input.departure);
    const guests = Number(input.guests);
    const message = String(input.message ?? '').replace(/\r\n?/g, '\n').trim();
    // Enquiries from the English pages carry lang=en so the reply can be written in English.
    const lang = input.lang === 'en' ? 'en' : 'de';

    if (!name || name.length > 100) throw new InquiryError(400, 'Bitte gib deinen Namen an (höchstens 100 Zeichen).', 'name');
    if (email.length > 254 || !EMAIL.test(email)) throw new InquiryError(400, 'Bitte gib eine gültige E-Mail-Adresse an.', 'email');
    if (!HOUSES.includes(house)) throw new InquiryError(400, 'Bitte wähle ein Haus aus.', 'house');
    if (!isValidDate(arrival)) throw new InquiryError(400, 'Bitte wähle ein gültiges Anreisedatum.', 'arrival');
    if (!isValidDate(departure) || departure <= arrival) {
        throw new InquiryError(400, 'Die Abreise muss mindestens einen Tag nach der Anreise liegen.', 'departure');
    }
    // One day of tolerance for visitors in time zones ahead of the server.
    const yesterday = new Date(now.getTime() - 86400000).toISOString().slice(0, 10);
    if (arrival < yesterday) throw new InquiryError(400, 'Die Anreise darf nicht in der Vergangenheit liegen.', 'arrival');
    if (!Number.isInteger(guests) || guests < 1 || guests > 12) throw new InquiryError(400, 'Bitte gib zwischen 1 und 12 Personen an.', 'guests');
    if (message.length > 2000) throw new InquiryError(400, 'Die Nachricht darf höchstens 2000 Zeichen lang sein.', 'message');

    const nights = Math.round((new Date(departure + 'T00:00:00Z') - new Date(arrival + 'T00:00:00Z')) / 86400000);
    return { name, email, house, arrival, departure, guests, message, nights, lang };
}

export function buildInquiryMail(inquiry, config) {
    const { name, email, house, arrival, departure, guests, message, nights, lang } = inquiry;
    const bookingUrl = BOOKING_URLS[house] || 'https://www.hptouristik.de/schwarzwald/bad-duerrheim/feriendorf-oefingen/';
    return {
        from: { name: 'Website Ferienhäuser 141 / 136', address: config.from },
        to: config.to,
        replyTo: { name, address: email },
        subject: `${lang === 'en' ? '[EN] ' : ''}Buchungsanfrage – ${house} – ${formatDate(arrival)} bis ${formatDate(departure)}`,
        text: [
            'Neue Anfrage über die Website:',
            ...(lang === 'en' ? ['Sprache: Englisch – der Gast hat die englische Seite genutzt, bitte auf Englisch antworten.'] : []),
            '',
            `Name: ${name}`,
            `E-Mail: ${email}`,
            `Haus: ${house}`,
            `Anreise: ${formatDate(arrival)}`,
            `Abreise: ${formatDate(departure)}`,
            `Aufenthaltsdauer: ${nights} ${nights === 1 ? 'Nacht' : 'Nächte'}`,
            `Personen: ${guests}`,
            '',
            `Verfügbarkeit bei H&P: ${bookingUrl}`,
            '',
            'Nachricht:',
            message || 'Keine zusätzliche Nachricht',
            '',
            '–',
            'Antworte direkt auf diese E-Mail, um dem Gast zu schreiben.'
        ].join('\n')
    };
}

export function createRateLimiter({ windowMs, max } = RATE_LIMIT) {
    const hits = new Map();
    return (key, now = Date.now()) => {
        const recent = (hits.get(key) || []).filter((time) => now - time < windowMs);
        if (recent.length >= max) {
            hits.set(key, recent);
            return false;
        }
        recent.push(now);
        hits.set(key, recent);
        if (hits.size > 5000) {
            for (const [entryKey, times] of hits) {
                if (!times.some((time) => now - time < windowMs)) hits.delete(entryKey);
            }
        }
        return true;
    };
}

export async function readJsonBody(request) {
    const type = String(request.headers['content-type'] || '').split(';')[0].trim().toLowerCase();
    if (type !== 'application/json') throw new InquiryError(415, 'Bitte sende die Anfrage als JSON.');
    let size = 0;
    const chunks = [];
    for await (const chunk of request) {
        size += chunk.length;
        if (size > MAX_BODY_BYTES) throw new InquiryError(413, 'Die Anfrage ist zu groß.');
        chunks.push(chunk);
    }
    try {
        return JSON.parse(Buffer.concat(chunks).toString('utf8'));
    } catch {
        throw new InquiryError(400, 'Ungültige Anfrage.');
    }
}

export function createInquiryHandler(env = process.env) {
    const config = readMailConfig(env);
    const allow = createRateLimiter();
    const transporter = config ? nodemailer.createTransport(config.transport) : null;

    return {
        configured: Boolean(config),
        async handle(request) {
            if (!config) throw new InquiryError(503, 'Der direkte Versand ist nicht eingerichtet.');

            // Same-origin only: browsers always send Origin on cross-site POSTs.
            const origin = request.headers.origin;
            if (origin) {
                let originHost;
                try { originHost = new URL(origin).host; } catch {}
                if (originHost !== request.headers.host) throw new InquiryError(403, 'Anfrage von fremder Herkunft abgelehnt.');
            }

            const body = await readJsonBody(request);
            // Honeypot: real visitors never see or fill this field.
            if (body && typeof body === 'object' && String(body.website ?? '').trim() !== '') return { accepted: true };

            const inquiry = validateInquiry(body);

            // Behind Nginx the client address arrives in X-Real-IP; only trust it from the local proxy.
            const remote = request.socket.remoteAddress || '';
            const isLocalProxy = ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(remote);
            const clientIp = (isLocalProxy && request.headers['x-real-ip']) || remote;
            if (!allow(clientIp)) throw new InquiryError(429, 'Zu viele Anfragen. Bitte versuche es später erneut.');

            try {
                await transporter.sendMail(buildInquiryMail(inquiry, config));
            } catch (cause) {
                const error = new InquiryError(502, 'Die Anfrage konnte gerade nicht versendet werden.');
                error.cause = cause;
                throw error;
            }
            return { accepted: true };
        }
    };
}
