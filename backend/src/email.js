// Booking emails to guests who gave an address: "we received your request" when they book,
// and the provider's answer (accepted, declined, cancelled) later. Restaurant waiting lists
// use push notifications instead (guestAlerts.js).
//
// EMAIL_PROVIDER in backend/.env picks the service; changing it needs no code change:
//   console    print the email in the server log instead of sending it (development, tests)
//   resend     Resend: RESEND_API_KEY
//   mailgun    Mailgun: MAILGUN_API_KEY, MAILGUN_DOMAIN (MAILGUN_API_URL=https://api.eu.mailgun.net for EU accounts)
//   sendpulse  SendPulse: SENDPULSE_CLIENT_ID, SENDPULSE_CLIENT_SECRET
// Every real provider also needs EMAIL_FROM, an address on a domain verified with it,
// e.g. "Explore Hail <bookings@example.com>".
// Without EMAIL_PROVIDER, Resend is used when RESEND_API_KEY is set, else console.

const PROVIDER = (process.env.EMAIL_PROVIDER || (process.env.RESEND_API_KEY ? 'resend' : 'console')).toLowerCase();
const FROM = process.env.EMAIL_FROM || '';
const SITE_URL = (process.env.PUBLIC_SITE_URL || '').replace(/\/$/, '');

// "Explore Hail <bookings@example.com>" → { name: 'Explore Hail', email: 'bookings@example.com' }
function parseFrom(value) {
    const match = value.match(/^\s*(.*?)\s*<([^>]+)>\s*$/);
    return match ? { name: match[1].replace(/^"|"$/g, ''), email: match[2] } : { name: '', email: value.trim() };
}

async function check(response, name) {
    if (!response.ok) throw new Error(`${name} responded ${response.status}: ${(await response.text()).slice(0, 200)}`);
}

let sendpulseToken = { value: '', expiresAt: 0 };
async function sendpulseAccessToken() {
    if (sendpulseToken.expiresAt > Date.now()) return sendpulseToken.value;
    const response = await fetch('https://api.sendpulse.com/oauth/access_token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ grant_type: 'client_credentials', client_id: process.env.SENDPULSE_CLIENT_ID, client_secret: process.env.SENDPULSE_CLIENT_SECRET }),
    });
    await check(response, 'SendPulse');
    const body = await response.json();
    // Renewed a minute early so a token never runs out between reading and using it.
    sendpulseToken = { value: body.access_token, expiresAt: Date.now() + (Number(body.expires_in || 3600) - 60) * 1000 };
    return sendpulseToken.value;
}

const drivers = {
    async console({ to, subject, text }) {
        console.log(`[email → ${to}] ${subject} | ${text.replace(/\s+/g, ' ')}`);
    },

    async resend({ to, subject, text, html }) {
        const response = await fetch('https://api.resend.com/emails', {
            method: 'POST',
            headers: { Authorization: `Bearer ${process.env.RESEND_API_KEY}`, 'Content-Type': 'application/json' },
            body: JSON.stringify({ from: FROM, to: [to], subject, text, html }),
        });
        await check(response, 'Resend');
    },

    async mailgun({ to, subject, text, html }) {
        const base = (process.env.MAILGUN_API_URL || 'https://api.mailgun.net').replace(/\/$/, '');
        const response = await fetch(`${base}/v3/${process.env.MAILGUN_DOMAIN}/messages`, {
            method: 'POST',
            headers: { Authorization: `Basic ${Buffer.from(`api:${process.env.MAILGUN_API_KEY}`).toString('base64')}` },
            body: new URLSearchParams({ from: FROM, to, subject, text, html }),
        });
        await check(response, 'Mailgun');
    },

    async sendpulse({ to, subject, text, html }) {
        const response = await fetch('https://api.sendpulse.com/smtp/emails', {
            method: 'POST',
            headers: { Authorization: `Bearer ${await sendpulseAccessToken()}`, 'Content-Type': 'application/json' },
            // SendPulse wants the HTML base64-encoded.
            body: JSON.stringify({ email: { subject, text, html: Buffer.from(html).toString('base64'), from: parseFrom(FROM), to: [{ email: to }] } }),
        });
        await check(response, 'SendPulse');
    },
};

if (!drivers[PROVIDER]) throw new Error(`Unknown EMAIL_PROVIDER "${PROVIDER}" (use console, resend, mailgun or sendpulse)`);
if (PROVIDER !== 'console' && !FROM) console.warn(`EMAIL_PROVIDER is "${PROVIDER}" but EMAIL_FROM is empty: booking emails will be refused.`);
if (PROVIDER === 'console' && process.env.NODE_ENV === 'production') {
    console.warn('EMAIL_PROVIDER is "console": booking emails are only printed in the log, not sent.');
}

const escapeHtml = (value) => String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]));

// The tracking page opens with the booking number filled in; the guest adds their phone.
const trackUrl = (bookingId) => (SITE_URL ? `${SITE_URL}/booking-status?id=${bookingId}` : '');

// lines: [label, value] pairs shown under the message, in Arabic.
function compose({ subject, heading, message, lines, bookingId }) {
    const link = trackUrl(bookingId);
    const text = [heading, message, '', ...lines.map(([label, value]) => `${label}: ${value}`), ...(link ? ['', `تابع حالة طلبك: ${link}`] : [])].join('\n');
    const rows = lines.map(([label, value]) => `<tr><td style="padding:4px 0;color:#6b6257">${escapeHtml(label)}</td><td style="padding:4px 12px;font-weight:bold">${escapeHtml(value)}</td></tr>`).join('');
    const html = `<!DOCTYPE html><html lang="ar" dir="rtl"><body style="margin:0;padding:24px;background:#f6f1ea;font-family:Tahoma,Arial,sans-serif;color:#2b241d">
<div style="max-width:520px;margin:0 auto;background:#fff;border-radius:12px;padding:24px">
<p style="margin:0 0 4px;color:#9a6b3f;font-size:13px">استكشف حائل</p>
<h1 style="margin:0 0 12px;font-size:20px">${escapeHtml(heading)}</h1>
<p style="margin:0 0 16px;line-height:1.7">${escapeHtml(message)}</p>
<table style="border-collapse:collapse;font-size:14px">${rows}</table>
${link ? `<p style="margin:20px 0 0"><a href="${escapeHtml(link)}" style="display:inline-block;background:#9a6b3f;color:#fff;text-decoration:none;padding:10px 18px;border-radius:8px">تابع حالة طلبك</a></p>` : ''}
</div></body></html>`;
    return { subject, text, html };
}

function bookingLines(booking) {
    const lines = [['رقم الطلب', `#${booking.id}`], ['المنشأة', booking.placeName]];
    if (booking.checkIn) lines.push(['الوصول', booking.checkIn], ['المغادرة', booking.checkOut]);
    else if (booking.date) lines.push(['التاريخ', booking.date]);
    return lines;
}

// booking: { id, placeName, guestName, date?, checkIn?, checkOut? }
function receivedEmail(booking) {
    return compose({
        subject: `استلمنا طلبك #${booking.id} - ${booking.placeName}`,
        heading: booking.guestName ? `أهلًا ${booking.guestName}، استلمنا طلبك` : 'استلمنا طلبك',
        message: `طلبك وصل إلى ${booking.placeName} وهو الحين قيد المراجعة. بنرسل لك إيميل أول ما يردّون عليه. احتفظ برقم الطلب عشان تتابع حالته.`,
        lines: bookingLines(booking),
        bookingId: booking.id,
    });
}

// status: 'confirmed' | 'rejected' | 'cancelled'
function statusEmail(booking, status) {
    const words = {
        confirmed: ['تم قبول طلبك', `${booking.placeName} أكّد طلبك. نتمنى لك زيارة ممتعة في حائل.`],
        rejected: ['تعذّر قبول طلبك', `نعتذر، ${booking.placeName} ما قدر يقبل طلبك. تقدر تختار مكان ثاني من صفحة الحجز.`],
        cancelled: ['تم إلغاء حجزك', `${booking.placeName} ألغى حجزك. لو عندك سؤال تواصل معهم مباشرة.`],
    }[status];
    return compose({
        subject: `${words[0]} #${booking.id} - ${booking.placeName}`,
        heading: words[0],
        message: words[1],
        lines: bookingLines(booking),
        bookingId: booking.id,
    });
}

// Never throws and never delays the request that triggered it: a failed email is only logged.
function sendInBackground(to, email) {
    if (!to) return;
    drivers[PROVIDER]({ to, ...email }).catch(error => console.error('Email failed:', error.message));
}

const sendBookingReceivedEmail = (to, booking) => sendInBackground(to, receivedEmail(booking));
const sendBookingStatusEmail = (to, booking, status) => sendInBackground(to, statusEmail(booking, status));

module.exports = { sendBookingReceivedEmail, sendBookingStatusEmail, EMAIL_PROVIDER: PROVIDER };
