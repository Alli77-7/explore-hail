// Tells waiting guests their turn is near or has come, on every channel they have:
//  - Web Push: a notification on the phone even with the page closed (no app, no SMS costs).
//    The guest allows it on their ticket; each device's subscription is stored per booking.
//  - SMS, when a real SMS provider is set up (SMS_PROVIDER in backend/.env).
// PUSH_DRIVER=console prints push messages instead of sending them (used by the tests).
const fs = require('fs');
const path = require('path');
const webpush = require('web-push');
const { sendSmsInBackground, smsEnabled } = require('./services/sms');
const { saudiMobile } = require('./phoneVerification');

const PUSH_DRIVER = (process.env.PUSH_DRIVER || 'webpush').toLowerCase();
const MAX_DEVICES_PER_BOOKING = 5;

// The VAPID key pair identifies this server to the browsers' push services. Set it in .env for
// production; otherwise one is made on first start and kept in backend/.vapid.json, because a
// new pair would silently cut off every device that already subscribed.
function vapidKeys() {
    if (process.env.VAPID_PUBLIC_KEY && process.env.VAPID_PRIVATE_KEY) {
        return { publicKey: process.env.VAPID_PUBLIC_KEY, privateKey: process.env.VAPID_PRIVATE_KEY };
    }
    const file = path.join(__dirname, '../.vapid.json');
    try {
        return JSON.parse(fs.readFileSync(file, 'utf8'));
    } catch {
        const keys = webpush.generateVAPIDKeys();
        fs.writeFileSync(file, JSON.stringify(keys, null, 2));
        console.log('Web Push: created a key pair in backend/.vapid.json (copy it to VAPID_PUBLIC_KEY / VAPID_PRIVATE_KEY for production).');
        return keys;
    }
}

const keys = vapidKeys();
const siteUrl = (process.env.PUBLIC_SITE_URL || '').replace(/\/$/, '');
// Push services want a way to reach whoever runs the server: a mailto: or an https URL.
const subject = process.env.VAPID_SUBJECT || (siteUrl.startsWith('https://') ? siteUrl : 'mailto:alerts@explorehail.sa');
webpush.setVapidDetails(subject, keys.publicKey, keys.privateKey);

const PHONE_VERIFICATION = (process.env.PHONE_VERIFICATION || 'off').toLowerCase() === 'sms';

function validSubscription(subscription) {
    const endpoint = subscription?.endpoint;
    const { p256dh, auth } = subscription?.keys || {};
    if (typeof endpoint !== 'string' || endpoint.length > 500 || typeof p256dh !== 'string' || typeof auth !== 'string') return null;
    if (p256dh.length > 200 || auth.length > 100) return null;
    try {
        if (new URL(endpoint).protocol !== 'https:') return null;
    } catch {
        return null;
    }
    return { endpoint, p256dh, auth };
}

function createGuestAlerts(db) {
    const pool = () => db.promise();

    async function pushToBooking(bookingId, message) {
        const [subscriptions] = await pool().execute('SELECT id, endpoint, p256dh, auth FROM push_subscriptions WHERE booking_id = ?', [bookingId]);
        const payload = JSON.stringify({ ...message, url: '/booking' });
        await Promise.all(subscriptions.map(async (row) => {
            if (PUSH_DRIVER === 'console') {
                console.log(`[push → booking #${bookingId}] ${message.title} | ${message.body}`);
                return;
            }
            try {
                // A short TTL: "your turn" is useless if it arrives an hour late.
                await webpush.sendNotification({ endpoint: row.endpoint, keys: { p256dh: row.p256dh, auth: row.auth } }, payload, { TTL: 600, urgency: 'high' });
            } catch (error) {
                // 404/410: the guest turned notifications off or the browser dropped the subscription.
                if (error.statusCode === 404 || error.statusCode === 410) {
                    await pool().execute('DELETE FROM push_subscriptions WHERE id = ?', [row.id]);
                } else {
                    console.error(`Push to booking #${bookingId} failed:`, error.statusCode || '', error.message);
                }
            }
        }));
    }

    // booking: { id, phone }. Never throws: an alert failing must not break the queue.
    function alertGuest(booking, { title, body, sms }) {
        const phone = saudiMobile(booking.phone || '');
        if (phone && sms) sendSmsInBackground(phone, sms);
        pushToBooking(booking.id, { title, body, tag: `queue-${booking.id}` }).catch(error => console.error('Push failed:', error.message));
    }

    function register(app, requireDatabase, guestLookupGuard, findGuestBooking, normalizePhone) {
        // What the booking page needs to know before a guest joins.
        app.get('/api/guest-alerts/config', (req, res) => {
            res.json({ phoneVerification: PHONE_VERIFICATION, sms: smsEnabled, pushKey: keys.publicKey });
        });

        // A guest's device asks to be notified about this booking (proved with booking number + phone).
        app.post('/api/bookings/:id/push', requireDatabase, guestLookupGuard, async (req, res) => {
            const bookingId = Number(req.params.id);
            const phone = normalizePhone(req.body?.phone);
            const subscription = validSubscription(req.body?.subscription);
            if (!Number.isInteger(bookingId) || bookingId < 1 || phone.length < 9 || !subscription) {
                return res.status(400).json({ error: 'Booking number, phone and a push subscription are required' });
            }
            try {
                const booking = await findGuestBooking(bookingId, phone, req.ip);
                if (!booking) return res.status(404).json({ error: 'Booking not found' });
                if (!['pending', 'confirmed'].includes(booking.status)) return res.status(409).json({ error: 'This booking is no longer active' });
                const [existing] = await pool().execute('SELECT id FROM push_subscriptions WHERE booking_id = ? AND endpoint = ?', [bookingId, subscription.endpoint]);
                if (existing[0]) {
                    await pool().execute('UPDATE push_subscriptions SET p256dh = ?, auth = ? WHERE id = ?', [subscription.p256dh, subscription.auth, existing[0].id]);
                } else {
                    const [count] = await pool().execute('SELECT COUNT(*) AS total FROM push_subscriptions WHERE booking_id = ?', [bookingId]);
                    if (Number(count[0].total) >= MAX_DEVICES_PER_BOOKING) return res.status(429).json({ error: 'Too many devices for this booking' });
                    await pool().execute('INSERT INTO push_subscriptions (booking_id, endpoint, p256dh, auth) VALUES (?, ?, ?, ?)', [bookingId, subscription.endpoint, subscription.p256dh, subscription.auth]);
                }
                res.status(201).json({ subscribed: true });
            } catch (error) {
                console.error('Push subscribe failed:', error.message);
                res.status(500).json({ error: 'Failed to turn on notifications' });
            }
        });
    }

    return { alertGuest, register };
}

module.exports = { createGuestAlerts, PHONE_VERIFICATION };
