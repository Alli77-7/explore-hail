// Confirms a guest owns the phone number they type, with a 4-digit code sent by SMS.
//   POST /api/phone/verify/start  { phone }        → sends the code
//   POST /api/phone/verify/check  { phone, code }  → { phoneToken } used when joining a queue
const crypto = require('node:crypto');
const { issuePhoneToken, PHONE_TOKEN_DAYS } = require('./auth');
const { sendSms, isDevelopmentSms } = require('./services/sms');

const CODE_TTL_MS = 5 * 60 * 1000;
const RESEND_AFTER_MS = 60 * 1000;
const MAX_CODES_PER_HOUR = 5;
const MAX_ATTEMPTS = 5;
const HOUR_MS = 60 * 60 * 1000;
const CODES_PER_IP_PER_HOUR = Number(process.env.PHONE_VERIFY_IP_LIMIT || 15);

// Accepts 05XXXXXXXX, 5XXXXXXXX, 9665XXXXXXXX and +966 / 00966 forms; returns 5XXXXXXXX or null.
function saudiMobile(value) {
    const match = String(value || '').replace(/\D/g, '').match(/^(?:00966|966|0)?(5\d{8})$/);
    return match ? match[1] : null;
}

const hashCode = (phone, code) => crypto.createHash('sha256').update(`${phone}:${code}`).digest('hex');

const ipRequests = new Map();
function ipLimited(ip) {
    const now = Date.now();
    const recent = (ipRequests.get(ip) || []).filter(time => now - time < HOUR_MS);
    recent.push(now);
    ipRequests.set(ip, recent);
    return recent.length > CODES_PER_IP_PER_HOUR;
}
setInterval(() => {
    const cutoff = Date.now() - HOUR_MS;
    for (const [ip, times] of ipRequests) if (!times.some(time => time > cutoff)) ipRequests.delete(ip);
}, HOUR_MS).unref();

function registerPhoneVerification(app, db, requireDatabase) {
    app.post('/api/phone/verify/start', requireDatabase, async (req, res) => {
        const phone = saudiMobile(req.body?.phone);
        if (!phone) return res.status(400).json({ code: 'INVALID_PHONE', error: 'Enter a Saudi mobile number (05XXXXXXXX)' });
        if (ipLimited(req.ip)) return res.status(429).json({ code: 'TOO_MANY_CODES', error: 'Too many codes requested. Try again later.' });
        const now = Date.now();
        try {
            const pool = db.promise();
            await pool.execute('DELETE FROM phone_verifications WHERE created_at < ?', [now - 24 * HOUR_MS]);
            const [recent] = await pool.execute(
                'SELECT created_at FROM phone_verifications WHERE phone = ? AND created_at > ? ORDER BY created_at DESC',
                [phone, now - HOUR_MS],
            );
            const lastSent = recent[0] ? Number(recent[0].created_at) : 0;
            if (now - lastSent < RESEND_AFTER_MS) {
                return res.status(429).json({ code: 'RESEND_TOO_SOON', retryAfter: Math.ceil((RESEND_AFTER_MS - (now - lastSent)) / 1000), error: 'Wait before asking for another code' });
            }
            if (recent.length >= MAX_CODES_PER_HOUR) return res.status(429).json({ code: 'TOO_MANY_CODES', error: 'Too many codes for this number. Try again later.' });

            const code = String(crypto.randomInt(0, 10000)).padStart(4, '0');
            await pool.execute(
                'INSERT INTO phone_verifications (phone, code_hash, expires_at, attempts, created_at) VALUES (?, ?, ?, 0, ?)',
                [phone, hashCode(phone, code), now + CODE_TTL_MS, now],
            );
            await sendSms(phone, `رمز التحقق في استكشف حائل: ${code}\nلا تشاركه مع أحد.`);
            res.json({
                sent: true,
                expiresIn: CODE_TTL_MS / 1000,
                resendIn: RESEND_AFTER_MS / 1000,
                // With no SMS provider set up (development), the code is shown so the flow can be tried.
                ...(isDevelopmentSms ? { devCode: code } : {}),
            });
        } catch (error) {
            console.error('Sending verification code failed:', error.message);
            res.status(502).json({ code: 'SMS_FAILED', error: 'Could not send the code. Try again.' });
        }
    });

    app.post('/api/phone/verify/check', requireDatabase, async (req, res) => {
        const phone = saudiMobile(req.body?.phone);
        const code = String(req.body?.code || '').replace(/\D/g, '');
        if (!phone || code.length !== 4) return res.status(400).json({ code: 'WRONG_CODE', error: 'Enter the 4-digit code' });
        try {
            const pool = db.promise();
            const [rows] = await pool.execute(
                'SELECT id, code_hash, attempts FROM phone_verifications WHERE phone = ? AND expires_at > ? ORDER BY created_at DESC LIMIT 1',
                [phone, Date.now()],
            );
            const pending = rows[0];
            if (!pending) return res.status(400).json({ code: 'CODE_EXPIRED', error: 'The code expired. Ask for a new one.' });
            // The try is counted before the code is compared, in one atomic update, so many
            // guesses sent at the same moment can't all slip in under the limit.
            const [claimed] = await pool.execute('UPDATE phone_verifications SET attempts = attempts + 1 WHERE id = ? AND attempts < ?', [pending.id, MAX_ATTEMPTS]);
            if (!claimed.affectedRows) return res.status(429).json({ code: 'TOO_MANY_ATTEMPTS', error: 'Too many wrong tries. Ask for a new code.' });

            const matches = crypto.timingSafeEqual(Buffer.from(pending.code_hash, 'hex'), Buffer.from(hashCode(phone, code), 'hex'));
            if (!matches) {
                return res.status(400).json({ code: 'WRONG_CODE', attemptsLeft: MAX_ATTEMPTS - pending.attempts - 1, error: 'Wrong code' });
            }
            await pool.execute('DELETE FROM phone_verifications WHERE phone = ?', [phone]);
            res.json({ phoneToken: issuePhoneToken(phone), expiresInDays: PHONE_TOKEN_DAYS });
        } catch (error) {
            console.error('Checking verification code failed:', error.message);
            res.status(500).json({ error: 'Could not check the code' });
        }
    });
}

module.exports = { registerPhoneVerification, saudiMobile };
