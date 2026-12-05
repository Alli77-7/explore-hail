const crypto = require('node:crypto');
const jwt = require('jsonwebtoken');
const bcrypt = require('bcryptjs');

const DEFAULT_SECRET = 'change-this-secret-before-production';
const JWT_SECRET = process.env.JWT_SECRET || DEFAULT_SECRET;
// With the public default secret anyone could sign an admin token, so refuse to run that way in production.
if (process.env.NODE_ENV === 'production' && JWT_SECRET === DEFAULT_SECRET) {
    throw new Error('JWT_SECRET must be set in production');
}
if (process.env.NODE_ENV === 'production' && JWT_SECRET.length < 32) {
    console.warn('JWT_SECRET is short: use a random value of 32+ characters so sessions cannot be forged.');
}

// A short fingerprint of the stored password hash. It goes into the session token, so changing
// a password (or deleting the account) ends every session that was opened with the old one.
const passwordStamp = (hash) => crypto.createHash('sha256').update(String(hash || '')).digest('base64url').slice(0, 16);

// Sessions live in a cookie the page's JavaScript can't read (HttpOnly), that only travels over
// https (Secure) and never with requests started by another site (SameSite=Strict).
// A session ends 8 hours after sign-in at the latest, or after 2 hours without any activity.
const SESSION_COOKIE = 'eh_session';
const SESSION_MAX_SECONDS = 8 * 60 * 60;
const SESSION_IDLE_SECONDS = 2 * 60 * 60;
const SESSION_REFRESH_AFTER_SECONDS = 5 * 60;
// Secure by default. COOKIE_SECURE=false is only for a plain-http test setup that isn't localhost
// (browsers already accept Secure cookies from http://localhost).
const COOKIE_SECURE = process.env.COOKIE_SECURE !== 'false';

function issueToken(user, startedAt = Math.floor(Date.now() / 1000)) {
    const now = Math.floor(Date.now() / 1000);
    const expiresAt = Math.min(now + SESSION_IDLE_SECONDS, startedAt + SESSION_MAX_SECONDS);
    return jwt.sign(
        { sub: user.id, role: user.role || user.user_type, providerId: user.provider_slug || null, pv: passwordStamp(user.password), start: startedAt, exp: expiresAt },
        JWT_SECRET,
        { algorithm: 'HS256' },
    );
}

function setSessionCookie(res, token) {
    const { exp } = jwt.decode(token);
    res.cookie(SESSION_COOKIE, token, {
        httpOnly: true, secure: COOKIE_SECURE, sameSite: 'strict', path: '/',
        maxAge: Math.max(0, exp * 1000 - Date.now()),
    });
}

function clearSessionCookie(res) {
    res.clearCookie(SESSION_COOKIE, { httpOnly: true, secure: COOKIE_SECURE, sameSite: 'strict', path: '/' });
}

function readCookie(req, name) {
    for (const part of String(req.headers.cookie || '').split(';')) {
        const index = part.indexOf('=');
        if (index > 0 && part.slice(0, index).trim() === name) {
            try { return decodeURIComponent(part.slice(index + 1).trim()); } catch { return null; }
        }
    }
    return null;
}

// The database pool is set by the server; sessions are checked against it on every request.
let sessionDb = null;
function useSessionDatabase(db) { sessionDb = db; }

// A session is valid while the user still exists with the same password, and still has the role
// and establishment the token names. So a deleted account, a changed password, or an
// establishment given to someone else stops working at once, not 8 hours later.
async function requireAuth(req, res, next) {
    const token = readCookie(req, SESSION_COOKIE);
    const expired = () => { clearSessionCookie(res); return res.status(401).json({ error: 'Invalid or expired session' }); };
    if (!token) return res.status(401).json({ error: 'Authentication required' });
    let payload;
    try { payload = jwt.verify(token, JWT_SECRET, { algorithms: ['HS256'] }); }
    catch { return expired(); }
    const now = Math.floor(Date.now() / 1000);
    if (payload.purpose === 'phone' || !payload.sub || !payload.start || now - payload.start > SESSION_MAX_SECONDS) return expired();
    if (!sessionDb) return res.status(503).json({ error: 'This feature requires MySQL. Configure DATABASE_MODE=mysql in backend/.env.' });
    try {
        const [rows] = await sessionDb.promise().execute(
            `SELECT u.password, u.user_type, sp.slug AS provider_slug, sp.category AS provider_category
             FROM users u LEFT JOIN service_providers sp ON sp.user_id = u.id
             WHERE u.id = ? AND u.username IS NOT NULL LIMIT 1`,
            [payload.sub],
        );
        const user = rows[0];
        if (!user || passwordStamp(user.password) !== payload.pv || roleOf(user) !== payload.role || (user.provider_slug || null) !== payload.providerId) {
            return expired();
        }
        // Activity keeps the session alive (up to the 8-hour limit): renew the cookie now and then.
        if (now - payload.iat > SESSION_REFRESH_AFTER_SECONDS) {
            setSessionCookie(res, issueToken({ id: payload.sub, role: payload.role, provider_slug: payload.providerId, password: user.password }, payload.start));
        }
        req.auth = payload;
        next();
    } catch (error) {
        console.error('Session check failed:', error.message);
        res.status(500).json({ error: 'Could not check the session' });
    }
}

function roleOf(user) {
    if (user.user_type === 'admin') return 'admin';
    if (user.provider_category === 'restaurant') return 'restaurant';
    if (user.provider_category === 'hotel') return 'hotel';
    return 'provider';
}

function requireProvider(req, res, next) {
    if (!req.auth || !['provider', 'restaurant', 'hotel', 'admin'].includes(req.auth.role)) return res.status(403).json({ error: 'Provider access required' });
    next();
}

function requireAdmin(req, res, next) {
    if (!req.auth || req.auth.role !== 'admin') return res.status(403).json({ error: 'Admin access required' });
    next();
}

// A guest who confirmed their phone with an SMS code gets this token, so they are not asked
// again on this device for a while. It proves the phone only; it grants no account access.
const PHONE_TOKEN_DAYS = 30;
function issuePhoneToken(phone) {
    return jwt.sign({ phone, purpose: 'phone' }, JWT_SECRET, { expiresIn: `${PHONE_TOKEN_DAYS}d`, algorithm: 'HS256' });
}

function verifiedPhone(token) {
    if (typeof token !== 'string' || !token) return null;
    try {
        const payload = jwt.verify(token, JWT_SECRET, { algorithms: ['HS256'] });
        return payload.purpose === 'phone' ? payload.phone : null;
    } catch { return null; }
}

// Comparing against this when the username doesn't exist makes a wrong username take as long
// as a wrong password, so response times don't reveal which usernames exist.
const DUMMY_HASH = bcrypt.hashSync('no-such-user-placeholder', 12);
async function verifyPassword(password, hash) {
    return bcrypt.compare(String(password), hash || DUMMY_HASH);
}

module.exports = { issuePhoneToken, verifiedPhone, PHONE_TOKEN_DAYS, issueToken, setSessionCookie, clearSessionCookie, requireAuth, requireProvider, requireAdmin, verifyPassword, roleOf, useSessionDatabase };
