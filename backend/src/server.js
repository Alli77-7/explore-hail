const path = require("path");
require("dotenv").config({ path: path.join(__dirname, "../.env") });

const express = require("express");
const cors = require("cors");
const bcrypt = require("bcryptjs");
const fs = require("fs");
const multer = require("multer");
const { randomUUID } = require('node:crypto');
const db = require("./config/database");
const { ensureSchema } = require("./config/ensureSchema");
const { parsePreferences, generatePlan } = require("./planner/aiPlanner");
const seedAttractions = require("./data/attractions.json");
const { getCatalog } = require("./planner/catalog");
const { startGoogleRatingScheduler, syncGoogleRatings, linkGooglePlace, isGoogleMapsUrl } = require("./services/googleRatings");
const { issueToken, setSessionCookie, clearSessionCookie, requireAuth, requireProvider, requireAdmin, verifyPassword, roleOf, useSessionDatabase } = require("./auth");
const { saudiMobile } = require("./phone");
const { createGuestAlerts } = require("./guestAlerts");
const { sendBookingReceivedEmail, sendBookingStatusEmail } = require("./email");
const { createLimiter } = require("./rateLimit");
const { registerInscriptionRoutes } = require("./inscriptions");
const { registerAdminAccountRoutes } = require("./adminAccounts");
const { registerAdminAttractionRoutes } = require("./adminAttractions");
const { recordActivity, registerActivityRoute } = require("./activityLog");
const { recordAiUse, registerAiStatsRoute } = require("./aiStats");
const { registerReaderPhotoRoutes, startPhotoCleanup } = require("./readerPhotos");
const { registerAjaProxy, registerAjaChatRoutes, startAjaCleanup } = require("./ajaChats");
const { saveRequest, registerPlannerRequestRoutes, startPlannerCleanup } = require("./plannerRequests");

const app = express();
useSessionDatabase(db);
app.disable('x-powered-by');
const IS_PRODUCTION = process.env.NODE_ENV === 'production';
// Behind a reverse proxy (nginx, a load balancer) every request would come from the proxy's
// address, so all visitors would share one rate limit. TRUST_PROXY names the proxies whose
// X-Forwarded-For header is believed; the default trusts only a proxy on this same machine.
app.set('trust proxy', process.env.TRUST_PROXY || 'loopback');

// HTTPS only in production: a plain http request is sent to the same address over https, and
// HSTS tells the browser to use https for this site from then on. Behind a proxy that ends TLS,
// req.secure comes from its X-Forwarded-Proto header (see TRUST_PROXY).
// FORCE_HTTPS=false turns this off when the hosting already does it.
if (IS_PRODUCTION && process.env.FORCE_HTTPS !== 'false') {
    app.use((req, res, next) => {
        if (!req.secure) {
            // Prefer the site's own address over the request's Host header, which the sender chooses.
            const site = (process.env.PUBLIC_SITE_URL || '').replace(/\/$/, '');
            const base = site.startsWith('https://') ? site : req.get('host') ? `https://${req.get('host')}` : null;
            if (!base) return res.status(400).json({ error: 'Invalid request' });
            return res.redirect(301, `${base}${req.originalUrl}`);
        }
        res.set('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
        next();
    });
}

const servicesUploadDir = path.join(__dirname, "../uploads/services");
const imageExtensions = { 'image/jpeg': '.jpg', 'image/png': '.png', 'image/webp': '.webp' };
fs.mkdirSync(servicesUploadDir, { recursive: true });
const serviceImageUpload = multer({
    storage: multer.diskStorage({
        destination: servicesUploadDir,
        // The extension comes from the validated MIME type, never from the client file name,
        // so a file like "x.html" can't be stored and served from /uploads.
        // The id is checked to be a number before the upload starts (it ends up in the file name).
        filename: (req, file, callback) => {
            callback(null, `provider-${Number(req.params.id)}-${Date.now()}-${randomUUID().slice(0, 8)}${imageExtensions[file.mimetype]}`);
        },
    }),
    limits: { fileSize: 5 * 1024 * 1024 },
    fileFilter: (req, file, callback) => {
        if (imageExtensions[file.mimetype]) return callback(null, true);
        const error = new Error('Unsupported image type');
        error.code = 'INVALID_IMAGE_TYPE';
        callback(error);
    },
});

function removeUploadedServiceImage(imageUrl) {
    const value = String(imageUrl || '');
    if (!value.startsWith('/uploads/services/') || value.endsWith('/default.svg')) return;
    const filePath = path.join(servicesUploadDir, path.basename(value));
    fs.unlink(filePath, () => {});
}

function normalizePhone(value) {
    const digits = String(value || '').replace(/\D/g, '');
    return digits.length >= 9 ? digits.slice(-9) : digits;
}

const categoryLabels = {
    hotel: { en: 'Hotel', ar: 'فندق' },
    restaurant: { en: 'Restaurant', ar: 'مطعم' },
    cafe: { en: 'Cafe', ar: 'مقهى' },
    tour: { en: 'Tour', ar: 'جولة' },
    cars: { en: 'Trip cars', ar: 'سيارات وتجهيز رحلات' },
};
const providerCategories = Object.keys(categoryLabels);

function slugify(value) {
    return String(value || '').trim().toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 70);
}

async function uniqueProviderSlug(connection, base) {
    let slug = base;
    for (let suffix = 2; ; suffix++) {
        const [existing] = await connection.execute('SELECT id FROM service_providers WHERE slug = ? LIMIT 1', [slug]);
        if (!existing.length) return slug;
        slug = `${base}-${suffix}`;
    }
}

const text = (value) => (typeof value === 'string' ? value.trim() : '');
// An optional text field from a form: missing stays missing (undefined), anything else becomes a trimmed string.
const optionalText = (value, max = 255) => (value === undefined ? undefined : value === null ? '' : String(value).trim().slice(0, max));
const USERNAME_PATTERN = /^[a-z0-9][a-z0-9._-]{2,39}$/;
// Establishment fields from the admin forms, cut to the size of their database columns.
// Anything that isn't text (a number, an object) is dropped instead of reaching a query.
const FIELD_LIMITS = { googleMapsUrl: 500, fullName: 100, businessName: 150, nameAr: 150, category: 20, typeLabel: 100, typeLabelAr: 100, contact: 100, location: 200, locationAr: 200, price: 50, priceAr: 100, description: 1000, descriptionAr: 1000 };
const DESCRIPTION_REQUIRED = { error: 'Description is required in Arabic and English' };
const INVALID_MAPS_URL = { code: 'INVALID_MAPS_URL', error: 'Paste a Google Maps link (https://maps.app.goo.gl/... or https://www.google.com/maps/...)' };
// After an establishment is added or its Google Maps link changes, find it on Google in the
// background (when GOOGLE_MAPS_API_KEY is set), so its rating shows without a manual sync.
function linkInBackground(providerId) {
    if (!process.env.GOOGLE_MAPS_API_KEY) return;
    linkGooglePlace(db, providerId).catch(error => console.error('Google link failed:', error.message));
}
function limitedFields(body) {
    return Object.fromEntries(Object.entries(FIELD_LIMITS).map(([key, max]) => [key, text(body?.[key]).slice(0, max)]));
}

const envNumber = (name, fallback) => (Number(process.env[name]) > 0 ? Number(process.env[name]) : fallback);
const MINUTE = 60 * 1000;
// Booking requests: 10 per phone and 20 per address in 10 minutes, so a script can't flood a
// provider with requests by changing the phone number each time.
const bookingsPerPhone = createLimiter({ windowMs: 10 * MINUTE, max: 10 });
const bookingsPerAddress = createLimiter({ windowMs: 10 * MINUTE, max: envNumber('BOOKING_IP_LIMIT', 20) });
// Phones are not verified, so anyone can type any number: one device or network may only
// join a few restaurant queues an hour (QUEUE_JOIN_IP_LIMIT, default 6).
const queueJoins = createLimiter({ windowMs: 60 * MINUTE, max: envNumber('QUEUE_JOIN_IP_LIMIT', 6) });
// A booking is found with its number and the phone. Wrong guesses are counted per address, so
// nobody can try booking numbers one after another against a phone they know (or the reverse).
const guestLookupMisses = createLimiter({ windowMs: 15 * MINUTE, max: envNumber('LOOKUP_FAIL_LIMIT', 20) });
// The smart planner calls a paid AI service: a few plans per address an hour.
const planRequests = createLimiter({ windowMs: 60 * MINUTE, max: envNumber('PLAN_IP_LIMIT', 10) });

// Middleware
// Sessions travel in the Authorization header, not cookies, so other sites can't act as a
// signed-in user. Browsers are still only allowed to read the API from the site's own origins:
// CORS_ORIGINS (comma separated) or PUBLIC_SITE_URL; in development any origin works.
const allowedOrigins = (process.env.CORS_ORIGINS || process.env.PUBLIC_SITE_URL || '')
    .split(',').map(origin => origin.trim().replace(/\/$/, '')).filter(Boolean);
app.use(cors({
    origin: (origin, callback) => callback(null, !origin || allowedOrigins.includes(origin) || (process.env.NODE_ENV !== 'production' && !allowedOrigins.length)),
}));
app.use((req, res, next) => {
    res.set({
        'X-Content-Type-Options': 'nosniff',
        'X-Frame-Options': 'DENY',
        'Referrer-Policy': 'strict-origin-when-cross-origin',
        'Cross-Origin-Opener-Policy': 'same-origin',
    });
    if (req.path.startsWith('/api/')) res.set('Cache-Control', 'no-store');
    next();
});
// Requests that change something must come from this site's own pages. SameSite=Strict already
// keeps the session cookie off requests started by other sites; checking Origin is a second lock
// (CSRF). Requests without an Origin header don't come from a browser page on another site.
app.use((req, res, next) => {
    if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();
    const origin = req.get('origin');
    if (!origin) return next();
    let host = null;
    try { host = new URL(origin).host; } catch { /* not a URL */ }
    if (host === req.get('host') || allowedOrigins.includes(origin.replace(/\/$/, ''))) return next();
    res.status(403).json({ error: 'Request blocked' });
});
app.use(express.json({ limit: '100kb' }));
// Writes the platform activity log after successful actions; must come before the routes it watches.
app.use(recordActivity(db));

function requireDatabase(req, res, next) {
    if (!db) return res.status(503).json({ error: 'This feature requires MySQL. Configure DATABASE_MODE=mysql in backend/.env.' });
    next();
}

// Every :id in a route is a positive whole number, or the route answers 404 before doing anything
// (an id like "../x" must never reach a query or a file name).
app.param('id', (req, res, next, value) => {
    if (/^[1-9]\d{0,9}$/.test(String(value))) return next();
    res.status(404).json({ error: 'Not found' });
});

const { alertGuest, register: registerGuestAlerts } = createGuestAlerts(db);
registerGuestAlerts(app, requireDatabase, guestLookupGuard, findGuestBooking, normalizePhone);

// Failed sign-ins per address and username: after LOGIN_FAIL_LIMIT (default 8) in 15 minutes,
// that username is locked for this address until the window passes, so passwords can't be guessed.
// Also, one address may fail 30 times in that window across all usernames (password spraying).
const loginFailures = createLimiter({ windowMs: 15 * MINUTE, max: envNumber('LOGIN_FAIL_LIMIT', 8) });
const loginFailuresPerAddress = createLimiter({ windowMs: 15 * MINUTE, max: 30 });

app.post("/api/auth/login", requireDatabase, async (req, res) => {
    const { username, password } = req.body || {};
    if (typeof username !== 'string' || typeof password !== 'string' || !username.trim() || !password || password.length > 200) {
        return res.status(400).json({ error: "Username and password are required" });
    }
    const attemptKey = `${req.ip}:${username.trim().toLowerCase()}`;
    const lockedKey = loginFailures.blocked(attemptKey) ? attemptKey : loginFailuresPerAddress.blocked(req.ip) ? req.ip : null;
    if (lockedKey) {
        const retryAfter = lockedKey === attemptKey ? loginFailures.retryAfter(attemptKey) : loginFailuresPerAddress.retryAfter(req.ip);
        return res.status(429).json({ code: "TOO_MANY_ATTEMPTS", retryAfter, error: "Too many failed sign-ins. Try again later." });
    }
    try {
        const [rows] = await db.promise().execute(
            `SELECT u.id, u.full_name, u.username, u.password, u.user_type, sp.id AS provider_id,
                    sp.slug AS provider_slug, sp.business_name, sp.name_ar, sp.category AS provider_category
             FROM users u LEFT JOIN service_providers sp ON sp.user_id = u.id
             WHERE u.username = ? LIMIT 1`, [username.trim()],
        );
        const user = rows[0];
        // Tourist rows are made from booking emails and are not logins.
        const canSignIn = user && ['admin', 'provider'].includes(user.user_type);
        if (!(await verifyPassword(password, canSignIn ? user.password : null)) || !canSignIn) {
            loginFailures.record(attemptKey);
            loginFailuresPerAddress.record(req.ip);
            return res.status(401).json({ code: "INVALID_CREDENTIALS", error: "Invalid credentials" });
        }
        loginFailures.reset(attemptKey);
        const role = roleOf(user);
        user.role = role;
        // The session goes only into the HttpOnly cookie; the page gets the user's name and role.
        setSessionCookie(res, issueToken(user));
        res.json({ user: { id: user.id, fullName: user.full_name, role, providerId: user.provider_slug || null, providerName: user.name_ar || user.business_name || null, providerNameEn: user.business_name || null } });
    } catch (error) { console.error("Login failed:", error.message); res.status(500).json({ error: "Login failed" }); }
});

// Signing out clears the session cookie. "me" lets the page check the cookie is still a live session.
app.post("/api/auth/logout", (req, res) => { clearSessionCookie(res); res.json({ signedOut: true }); });
app.get("/api/auth/me", requireAuth, (req, res) => res.json({ role: req.auth.role, providerId: req.auth.providerId }));

// Serve uploaded images/files
// Uploaded files are only ever shown as images: the sandbox policy keeps any script inside one
// (an SVG, say) from running if the file is opened directly.
app.use(
    "/uploads",
    (req, res, next) => { res.set('Content-Security-Policy', "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; sandbox"); next(); },
    express.static(path.join(__dirname, "../uploads"), { dotfiles: 'deny', index: false })
);

// Health check
app.get("/", (req, res) => {
    res.json({
        status: "running",
        service: "Explore Hail Backend"
    });
});

// Get all attractions
app.get("/api/attractions", (req, res) => {
    if (!db) return res.json(seedAttractions);
    db.query("SELECT * FROM attractions", (err, results) => {
        if (err) {
            console.error("Failed to fetch attractions:", err.message);

            return res.status(500).json({
                error: "Failed to fetch attractions"
            });
        }

        res.json(results);
    });
});

// Booking and planner services are managed in the database.
app.get("/api/services", async (req, res) => {
    try {
        const catalog = await getCatalog(db);
        res.json(catalog.services);
    } catch (err) {
        console.error("Failed to fetch services:", err.message);
        res.status(500).json({ error: "Failed to fetch services" });
    }
});

// Booking API: returns the providers shown on the booking page.
app.get("/api/booking", async (req, res) => {
    try {
        const catalog = await getCatalog(db);
        res.json(catalog.services);
    } catch (err) {
        console.error("Failed to fetch booking providers:", err.message);
        res.status(500).json({ error: "Failed to fetch booking providers" });
    }
});

// Refresh stored provider ratings from Google Places (New).
// This is intentionally manual so normal page visits never create Google API charges.
app.post("/api/booking/ratings/sync", requireAuth, requireAdmin, requireDatabase, async (req, res) => {
    try {
        const result = await syncGoogleRatings(db);
        if (result.code === 'NO_GOOGLE_KEY') return res.status(503).json({ code: 'NO_GOOGLE_KEY', error: result.reason });
        res.json(result);
    } catch (err) {
        console.error("Failed to sync Google ratings:", err.message);
        res.status(500).json({ error: "Failed to sync Google ratings" });
    }
});

// A real calendar date in YYYY-MM-DD form (rejects things like 2026-02-31).
function isCalendarDate(value) {
    if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
    const [year, month, day] = value.split("-").map(Number);
    const date = new Date(Date.UTC(year, month - 1, day));
    return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
}

// Today's date in Hail (Asia/Riyadh), so "past date" means the same thing as for the visitor.
function todayInRiyadh() {
    return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Riyadh", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
}

// The active (pending/confirmed) parties ahead of a queue number: how many groups, how many
// people in them, and a rough wait from the restaurant's own minutes-per-group setting.
async function queueAhead(connection, providerId, queuePosition) {
    const [rows] = await connection.execute(
        `SELECT COUNT(b.id) AS ahead, COALESCE(SUM(b.num_adults), 0) AS people, sp.minutes_per_group
         FROM service_providers sp
         LEFT JOIN bookings b ON b.provider_id = sp.id AND b.status IN ('pending', 'confirmed') AND b.queue_position < ?
         WHERE sp.id = ? GROUP BY sp.id`,
        [queuePosition, providerId],
    );
    const ahead = Number(rows[0]?.ahead || 0);
    return { ahead, aheadPeople: Number(rows[0]?.people || 0), waitMinutes: ahead * Number(rows[0]?.minutes_per_group || 10) };
}

const placeName = (provider) => provider.name_ar || provider.business_name;
const SITE_URL = (process.env.PUBLIC_SITE_URL || '').replace(/\/$/, '');

// Tell the parties at the front of a restaurant queue that their turn is close, once each.
// Runs after the queue moves (a guest served, called, removed or sent back).
// bookings.sms_soon_sent marks that this alert went out (the name is from when it was a text).
async function notifyQueueAlmostThere(providerId) {
    const pool = db.promise();
    const [front] = await pool.execute(
        `SELECT b.id, b.phone, b.status, b.sms_soon_sent, sp.business_name, sp.name_ar
         FROM bookings b JOIN service_providers sp ON sp.id = b.provider_id
         WHERE b.provider_id = ? AND b.status IN ('pending', 'confirmed')
         ORDER BY b.queue_position, b.id LIMIT 2`,
        [providerId],
    );
    for (const booking of front) {
        if (booking.status !== 'pending' || booking.sms_soon_sent) continue;
        const [claimed] = await pool.execute('UPDATE bookings SET sms_soon_sent = 1 WHERE id = ? AND sms_soon_sent = 0', [booking.id]);
        if (!claimed.affectedRows) continue;
        alertGuest(booking, {
            title: `دورك قرّب في ${placeName(booking)}`,
            body: 'خلك قريب من المطعم، بننبهك أول ما ينادونك.',
        });
    }
}

async function nextQueuePosition(connection, providerId) {
    const [rows] = await connection.execute(
        `SELECT COALESCE(MAX(queue_position), 0) + 1 AS next_position
         FROM bookings WHERE provider_id = ? AND status IN ('pending', 'confirmed')`,
        [providerId],
    );
    return Number(rows[0]?.next_position || 1);
}

const MAX_RESTAURANT_PARTY = 20;
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
// Nightly room prices come from here, never from the request, so a guest can't send a
// booking that shows the hotel a price of 1 riyal. Keep in step with roomOptions in BookingForm.
const ROOM_PRICES = { studio: 250, 'one-bedroom': 350, 'two-bedroom': 450 };
const MAX_DAYS_AHEAD = 366;
const MAX_NIGHTS = 30;
function addDays(day, count) {
    const date = new Date(`${day}T00:00:00Z`);
    date.setUTCDate(date.getUTCDate() + count);
    return date.toISOString().slice(0, 10);
}

// Create a booking request and persist it in the database.
// Restaurants work as a waitlist: only a phone number and party size are required, and the
// response says how many parties are ahead. Other services also need a name and a date.
app.post(["/api/bookings", "/api/booking"], async (req, res) => {
    const { serviceId, fullName, email, phone, date, checkIn, checkOut, roomType, guests, notes } = req.body || {};
    const partySize = guests === "4+" ? 4 : Number(guests);
    const today = todayInRiyadh();
    const lastDay = addDays(today, MAX_DAYS_AHEAD);
    const validDate = isCalendarDate(date) && date >= today && date <= lastDay;
    const hasStay = Boolean(checkIn || checkOut);
    const validStay = !hasStay || (isCalendarDate(checkIn) && isCalendarDate(checkOut) && checkIn >= today && checkIn <= lastDay && checkOut > checkIn && checkOut <= addDays(checkIn, MAX_NIGHTS));
    const name = typeof fullName === "string" ? fullName.trim().slice(0, 100) : "";
    const normalizedEmail = typeof email === "string" ? email.trim().toLowerCase().slice(0, 254) : "";

    if (typeof serviceId !== "string" || !serviceId || serviceId.length > 100 || (normalizedEmail && !EMAIL_PATTERN.test(normalizedEmail)) || typeof phone !== "string" || !phone.trim() || phone.length > 30 || !validStay || !Number.isInteger(partySize) || partySize < 1 || partySize > MAX_RESTAURANT_PARTY || (notes !== undefined && typeof notes !== "string")) {
        return res.status(400).json({ error: "Invalid booking details" });
    }
    if (bookingsPerAddress.hit(req.ip) || bookingsPerPhone.hit(`${req.ip}:${normalizePhone(phone)}`)) {
        return res.status(429).json({ code: "TOO_MANY_BOOKINGS", error: "Too many booking attempts. Please try again later." });
    }
    if (!db) return res.status(503).json({ error: 'Bookings require MySQL. Configure DATABASE_MODE=mysql in backend/.env.' });

    const normalizedPhone = normalizePhone(phone);
    if (normalizedPhone.length < 9) return res.status(400).json({ error: "A valid phone number is required" });

    let connection;
    try {
        connection = await db.promise().getConnection();
        await connection.beginTransaction();
        // Locking the provider row serialises bookings per provider, so two requests can't
        // both pass the duplicate check or receive the same queue number.
        const [providers] = await connection.execute(
            "SELECT id, category, queue_open, business_name, name_ar FROM service_providers WHERE slug = ? LIMIT 1 FOR UPDATE",
            [serviceId]
        );
        const provider = providers[0];
        const fail = async (status, body) => { await connection.rollback(); return res.status(status).json(body); };
        if (!provider) return fail(404, { error: "Service not found" });
        // Cafes are walk-in places: listed on the site and in trip plans, but not booked.
        if (provider.category === "cafe") return fail(400, { code: "NOT_BOOKABLE", error: "This place takes no bookings" });
        const isHotel = provider.category === "hotel";
        const isRestaurant = provider.category === "restaurant";
        if (!isRestaurant && !name) return fail(400, { error: "Name is required" });
        if (!isRestaurant && partySize > 4) return fail(400, { error: "Invalid booking details" });
        if (isRestaurant && !provider.queue_open) return fail(409, { code: "QUEUE_CLOSED", error: "There is no waiting list right now; walk straight in" });
        if (isRestaurant && !saudiMobile(phone)) return fail(400, { code: "INVALID_PHONE", error: "Enter a Saudi mobile number (05XXXXXXXX)" });
        if (isRestaurant && queueJoins.blocked(req.ip)) {
            return fail(429, { code: "TOO_MANY_JOINS", error: "Too many waiting lists joined from this device. Please try again later." });
        }
        if (isHotel && (!hasStay || !Object.hasOwn(ROOM_PRICES, roomType))) return fail(400, { error: "Hotel stay details are required" });
        if (!isHotel && hasStay) return fail(400, { error: "Stay dates only apply to hotels" });
        if (!isHotel && !isRestaurant && !validDate) return fail(400, { error: "A booking date is required" });

        const [activeBookings] = await connection.execute(
            `SELECT id, phone FROM bookings WHERE provider_id = ? AND status IN ('pending', 'confirmed') AND phone IS NOT NULL`,
            [provider.id],
        );
        const existing = activeBookings.find((booking) => normalizePhone(booking.phone) === normalizedPhone);
        if (existing) {
            return fail(409, { code: "ACTIVE_BOOKING_EXISTS", bookingId: existing.id, error: "An active booking already exists for this phone number" });
        }

        const queuePosition = isRestaurant ? await nextQueuePosition(connection, provider.id) : null;

        // An email is optional. When given, the booking is attached to that tourist account.
        let touristId = null;
        let emailTo = null;
        if (normalizedEmail) {
            const [tourists] = await connection.execute('SELECT id, user_type FROM users WHERE email = ? LIMIT 1', [normalizedEmail]);
            // A staff or admin address is never attached to a guest booking. The booking still goes
            // through, with the same answer as any other, so the form can't be used to find out
            // which addresses belong to staff accounts.
            const staffEmail = tourists[0] && tourists[0].user_type !== 'tourist';
            touristId = staffEmail ? null : tourists[0]?.id ?? null;
            emailTo = staffEmail ? null : normalizedEmail;
            if (!touristId && !staffEmail) {
                const passwordHash = await bcrypt.hash(randomUUID(), 10);
                const [tourist] = await connection.execute(
                    "INSERT INTO users (full_name, email, password, user_type) VALUES (?, ?, ?, 'tourist')",
                    [name || normalizedEmail, normalizedEmail, passwordHash],
                );
                touristId = tourist.insertId;
            }
        }

        const [bookingResult] = await connection.execute(
            `INSERT INTO bookings
             (tourist_id, guest_name, provider_id, booking_date, check_in_date, check_out_date, room_type, room_price, status, total_price, phone, num_adults, num_children, notes, queue_position, source)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'pending', 0, ?, ?, 0, ?, ?, 'online')`,
            [touristId, name || null, provider.id, isHotel ? `${checkIn} 00:00:00` : validDate ? `${date} 00:00:00` : null, isHotel ? checkIn : null, isHotel ? checkOut : null, isHotel ? roomType : null, isHotel ? ROOM_PRICES[roomType] : null, phone.trim().slice(0, 20), partySize, String(notes || "").trim().slice(0, 2000), queuePosition]
        );
        const place = isRestaurant ? await queueAhead(connection, provider.id, queuePosition) : null;
        await connection.commit();
        if (isRestaurant) queueJoins.record(req.ip);
        // Waiting lists are followed live on the ticket; other requests get a receipt by email.
        if (!isRestaurant && emailTo) {
            sendBookingReceivedEmail(emailTo, {
                id: bookingResult.insertId, placeName: placeName(provider), guestName: name,
                date: isHotel ? null : date, checkIn: isHotel ? checkIn : null, checkOut: isHotel ? checkOut : null,
            });
        }
        res.status(201).json({ bookingId: bookingResult.insertId, status: "pending", queuePosition: place ? place.ahead + 1 : null, ahead: place?.ahead ?? null, aheadPeople: place?.aheadPeople ?? null, waitMinutes: place?.waitMinutes ?? null });
    } catch (err) {
        if (connection) await connection.rollback().catch(() => {});
        console.error("Failed to create booking:", err.message);
        res.status(500).json({ error: "Failed to create booking" });
    } finally {
        connection?.release();
    }
});

async function findGuestBooking(bookingId, phone, ip) {
    const [rows] = await db.promise().execute(
        `SELECT b.id, b.phone, b.status, b.queue_position, b.booking_date, b.num_adults,
                b.check_in_date, b.check_out_date, b.room_type, b.room_price,
                b.created_at, b.provider_id, sp.slug, sp.business_name, sp.name_ar, sp.category, sp.queue_open,
                TIMESTAMPDIFF(SECOND, b.called_at, CURRENT_TIMESTAMP) AS called_seconds_ago
         FROM bookings b JOIN service_providers sp ON sp.id = b.provider_id
         WHERE b.id = ? LIMIT 1`,
        [bookingId],
    );
    const booking = rows[0];
    const found = booking && normalizePhone(booking.phone) === phone ? booking : null;
    if (!found && ip) guestLookupMisses.record(ip);
    return found;
}

// Put in front of every route that finds a booking by number + phone (see guestLookupMisses).
function guestLookupGuard(req, res, next) {
    if (!guestLookupMisses.blocked(req.ip)) return next();
    res.status(429).json({ code: 'TOO_MANY_LOOKUPS', retryAfter: guestLookupMisses.retryAfter(req.ip), error: 'Too many wrong booking numbers. Try again later.' });
}

// A guest checks their booking with the booking number and phone. For a restaurant queue
// it reports the live place in line and how many parties are ahead.
app.get('/api/bookings/lookup', requireDatabase, guestLookupGuard, async (req, res) => {
    const bookingId = Number(req.query.bookingId);
    const phone = normalizePhone(req.query.phone);
    if (!Number.isInteger(bookingId) || bookingId < 1 || phone.length < 9) {
        return res.status(400).json({ error: 'Booking number and valid phone number are required' });
    }
    try {
        const booking = await findGuestBooking(bookingId, phone, req.ip);
        if (!booking) return res.status(404).json({ error: 'Booking not found' });
        booking.ahead = null;
        booking.ahead_people = null;
        booking.wait_minutes = null;
        if (booking.queue_position && ['pending', 'confirmed'].includes(booking.status)) {
            const place = await queueAhead(db.promise(), booking.provider_id, booking.queue_position);
            booking.ahead = place.ahead;
            booking.ahead_people = place.aheadPeople;
            booking.wait_minutes = place.waitMinutes;
            booking.queue_position = place.ahead + 1;
        }
        booking.queue_open = Boolean(booking.queue_open);
        delete booking.phone;
        delete booking.provider_id;
        res.json(booking);
    } catch (error) {
        console.error('Booking lookup failed:', error.message);
        res.status(500).json({ error: 'Failed to lookup booking' });
    }
});

// A guest leaves the queue (or cancels a request) using the same booking number + phone check.
app.post('/api/bookings/:id/cancel', requireDatabase, guestLookupGuard, async (req, res) => {
    const bookingId = Number(req.params.id);
    const phone = normalizePhone(req.body?.phone);
    if (!Number.isInteger(bookingId) || bookingId < 1 || phone.length < 9) {
        return res.status(400).json({ error: 'Booking number and valid phone number are required' });
    }
    try {
        const booking = await findGuestBooking(bookingId, phone, req.ip);
        if (!booking) return res.status(404).json({ error: 'Booking not found' });
        if (!['pending', 'confirmed'].includes(booking.status)) return res.status(409).json({ error: 'This booking is no longer active' });
        await db.promise().execute("UPDATE bookings SET status = 'cancelled' WHERE id = ?", [bookingId]);
        res.json({ status: 'cancelled' });
        if (booking.category === 'restaurant') notifyQueueAlmostThere(booking.provider_id).catch(error => console.error('Queue alert failed:', error.message));
    } catch (error) {
        console.error('Guest cancel failed:', error.message);
        res.status(500).json({ error: 'Failed to cancel booking' });
    }
});

app.get('/api/admin/providers', requireAuth, requireAdmin, requireDatabase, async (req, res) => {
    try {
        const [rows] = await db.promise().execute(
            `SELECT sp.id, sp.slug, sp.business_name, sp.name_ar, sp.category, sp.type_label,
                    sp.type_label_ar, sp.description, sp.description_ar, sp.contact_info, sp.location, sp.location_ar, sp.rating,
                    sp.price_range, sp.price_range_ar, sp.image_url, sp.google_place_id, sp.google_maps_url, sp.google_rating_count, u.id AS user_id, u.username, u.email,
                    u.full_name, u.user_type
             FROM service_providers sp LEFT JOIN users u ON u.id = sp.user_id ORDER BY sp.id DESC`,
        );
        res.json(rows);
    } catch (error) { console.error('Admin providers failed:', error.message); res.status(500).json({ error: 'Failed to load providers' }); }
});

// The establishment's own login: a user with a username that no other establishment shares.
// Imported demo establishments all point at one placeholder user without a username. That user
// is not a login, and must never be renamed or deleted through one of them: deleting it would
// cascade to every establishment that shares it.
async function ownLoginUserId(connection, providerId) {
    const [rows] = await connection.execute(
        `SELECT u.id FROM service_providers sp JOIN users u ON u.id = sp.user_id
         WHERE sp.id = ? AND u.username IS NOT NULL
           AND NOT EXISTS (SELECT 1 FROM service_providers other WHERE other.user_id = u.id AND other.id <> sp.id)`,
        [providerId],
    );
    return rows[0]?.id ?? null;
}

app.post('/api/admin/providers', requireAuth, requireAdmin, requireDatabase, async (req, res) => {
    const { username, password, linkProviderId } = req.body || {};
    const { fullName, businessName, nameAr, category, typeLabel, typeLabelAr, contact, location, locationAr, price, priceAr, googleMapsUrl, description, descriptionAr } = limitedFields(req.body);
    const normalizedUsername = text(username).toLowerCase();
    const linkId = linkProviderId ? Number(linkProviderId) : null;
    if (!normalizedUsername || typeof password !== 'string' || password.length < 8 || password.length > 200) {
        return res.status(400).json({ error: 'Username and password (8+ characters) are required' });
    }
    if (!USERNAME_PATTERN.test(normalizedUsername)) {
        return res.status(400).json({ code: 'INVALID_USERNAME', error: 'Username must be 3-40 English letters, numbers, dot, dash or underscore' });
    }
    if (linkId !== null && (!Number.isInteger(linkId) || linkId < 1)) {
        return res.status(400).json({ error: 'Invalid establishment to link' });
    }
    if (linkId === null && (!text(businessName) || !providerCategories.includes(category))) {
        return res.status(400).json({ error: 'Business name and valid category are required' });
    }
    if (linkId === null && (!description || !descriptionAr)) return res.status(400).json(DESCRIPTION_REQUIRED);
    if (googleMapsUrl && !isGoogleMapsUrl(googleMapsUrl)) return res.status(400).json(INVALID_MAPS_URL);
    let connection;
    try {
        connection = await db.promise().getConnection();
        await connection.beginTransaction();

        // When linking, the account is attached to an existing public establishment
        // in the same transaction instead of creating a throwaway provider row.
        let target = null;
        if (linkId !== null) {
            const [rows] = await connection.execute('SELECT id, slug, business_name, user_id FROM service_providers WHERE id = ? FOR UPDATE', [linkId]);
            target = rows[0];
            if (!target) { await connection.rollback(); return res.status(404).json({ error: 'Establishment not found' }); }
            if (await ownLoginUserId(connection, target.id)) { await connection.rollback(); return res.status(409).json({ code: 'HAS_ACCOUNT', error: 'Establishment already has an account' }); }
        }

        const hash = await bcrypt.hash(password, 12);
        const [userResult] = await connection.execute(
            `INSERT INTO users (full_name, email, username, password, user_type) VALUES (?, ?, ?, ?, 'provider')`,
            [text(fullName) || text(businessName) || target?.business_name || normalizedUsername, `${normalizedUsername}@explore-hail.local`, normalizedUsername, hash],
        );

        if (target) {
            await connection.execute('UPDATE service_providers SET user_id = ? WHERE id = ?', [userResult.insertId, target.id]);
            await connection.commit();
            return res.status(201).json({ id: target.id, slug: target.slug, linked: true });
        }

        const slug = await uniqueProviderSlug(connection, slugify(normalizedUsername) || `provider-${userResult.insertId}`);
        const labels = categoryLabels[category];
        const [providerResult] = await connection.execute(
            `INSERT INTO service_providers
             (user_id, slug, business_name, name_ar, category, type_label, type_label_ar, description, description_ar,
              contact_info, rating, price_range, price_range_ar, location, location_ar, image_url, google_maps_url)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?, '/uploads/services/default.svg', ?)`,
            [userResult.insertId, slug, text(businessName), text(nameAr) || text(businessName), category, text(typeLabel) || labels.en, text(typeLabelAr) || labels.ar, description, descriptionAr, text(contact), text(price), text(priceAr) || text(price), text(location) || 'Hail, Saudi Arabia', text(locationAr) || 'حائل، المملكة العربية السعودية', googleMapsUrl || null],
        );
        await connection.commit();
        res.status(201).json({ id: providerResult.insertId, slug, linked: false });
        linkInBackground(providerResult.insertId);
    } catch (error) {
        if (connection) await connection.rollback().catch(() => {});
        const duplicate = error.code === 'ER_DUP_ENTRY';
        if (!duplicate) console.error('Provider account creation failed:', error.message);
        res.status(duplicate ? 409 : 500).json({ code: duplicate ? 'USERNAME_TAKEN' : undefined, error: duplicate ? 'Username already exists' : 'Failed to create provider' });
    } finally { connection?.release(); }
});

app.post('/api/admin/services', requireAuth, requireAdmin, requireDatabase, async (req, res) => {
    const { businessName, nameAr, category, typeLabel, typeLabelAr, contact, location, locationAr, price, priceAr, googleMapsUrl, description, descriptionAr } = limitedFields(req.body);
    if (!text(businessName) || !text(nameAr) || !providerCategories.includes(category)) {
        return res.status(400).json({ error: 'Business name, Arabic name, and valid category are required' });
    }
    if (!description || !descriptionAr) return res.status(400).json(DESCRIPTION_REQUIRED);
    if (googleMapsUrl && !isGoogleMapsUrl(googleMapsUrl)) return res.status(400).json(INVALID_MAPS_URL);
    try {
        const connection = db.promise();
        const slug = await uniqueProviderSlug(connection, slugify(businessName) || `establishment-${Date.now()}`);
        const labels = categoryLabels[category];
        const [result] = await connection.execute(
            `INSERT INTO service_providers
             (user_id, slug, business_name, name_ar, category, type_label, type_label_ar, description, description_ar,
              contact_info, rating, price_range, price_range_ar, location, location_ar, image_url, google_maps_url)
             VALUES (NULL, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?, '/uploads/services/default.svg', ?)`,
            [slug, text(businessName), text(nameAr), category, text(typeLabel) || labels.en, text(typeLabelAr) || labels.ar, description, descriptionAr, text(contact), text(price), text(priceAr) || text(price), text(location), text(locationAr) || text(location), googleMapsUrl || null],
        );
        res.status(201).json({ id: result.insertId, slug, hasAccount: false });
        linkInBackground(result.insertId);
    } catch (error) {
        console.error('Public service creation failed:', error.message);
        res.status(500).json({ error: error.code === 'ER_DUP_ENTRY' ? 'An establishment with this name already exists' : 'Failed to create service' });
    }
});

app.patch('/api/admin/providers/:id', requireAuth, requireAdmin, requireDatabase, async (req, res) => {
    const body = req.body || {};
    const { category, password } = body;
    if (!text(body.businessName) || !text(body.nameAr) || !providerCategories.includes(category)) {
        return res.status(400).json({ error: 'Business name, Arabic name, and valid category are required' });
    }
    if (password && (typeof password !== 'string' || password.length < 8 || password.length > 200)) {
        return res.status(400).json({ error: 'Password must be at least 8 characters' });
    }
    const mapsUrl = optionalText(body.googleMapsUrl, 500);
    if (mapsUrl && !isGoogleMapsUrl(mapsUrl)) return res.status(400).json(INVALID_MAPS_URL);
    // The descriptions can be left out of an edit (kept as they are), but not sent blank.
    if ([body.description, body.descriptionAr].some(value => value !== undefined && !text(value))) return res.status(400).json(DESCRIPTION_REQUIRED);
    // Only fields sent in the request are changed, so editing the name never wipes the
    // contact number, location, or price that the form didn't include.
    const columns = {
        business_name: text(body.businessName).slice(0, 150),
        name_ar: text(body.nameAr).slice(0, 150),
        category,
        contact_info: optionalText(body.contact, 100),
        location: optionalText(body.location, 200),
        location_ar: optionalText(body.locationAr, 200),
        price_range: optionalText(body.price, 50),
        price_range_ar: optionalText(body.priceAr, 100),
        type_label: optionalText(body.typeLabel, 100),
        type_label_ar: optionalText(body.typeLabelAr, 100),
        description: optionalText(body.description, 1000),
        description_ar: optionalText(body.descriptionAr, 1000),
    };
    let connection;
    try {
        connection = await db.promise().getConnection();
        await connection.beginTransaction();
        const [rows] = await connection.execute('SELECT id, category, user_id, location, location_ar, price_range, price_range_ar, google_maps_url FROM service_providers WHERE id = ? FOR UPDATE', [req.params.id]);
        const current = rows[0];
        if (!current) { await connection.rollback(); return res.status(404).json({ error: 'Provider not found' }); }
        // Arabic copies that only mirrored the English value follow it; real translations are kept.
        const mirrors = (arabic, english) => !arabic || arabic === english;
        if (columns.location_ar === undefined && body.location !== undefined && mirrors(current.location_ar, current.location)) columns.location_ar = columns.location;
        if (columns.price_range_ar === undefined && body.price !== undefined && mirrors(current.price_range_ar, current.price_range)) columns.price_range_ar = columns.price_range;
        // A new category resets the default labels unless custom labels were sent.
        if (category !== current.category) {
            columns.type_label = columns.type_label || categoryLabels[category].en;
            columns.type_label_ar = columns.type_label_ar || categoryLabels[category].ar;
        }
        // A new Google Maps link means a new place: forget the old one and find the new one.
        const mapsChanged = mapsUrl !== undefined && mapsUrl !== (current.google_maps_url || '');
        if (mapsChanged) {
            columns.google_maps_url = mapsUrl || null;
            columns.google_place_id = null;
        }
        const updates = Object.entries(columns).filter(([, value]) => value !== undefined);
        await connection.execute(
            `UPDATE service_providers SET ${updates.map(([column]) => `${column} = ?`).join(', ')} WHERE id = ?`,
            [...updates.map(([, value]) => (typeof value === 'string' ? value.trim() : value)), current.id],
        );
        const loginId = await ownLoginUserId(connection, current.id);
        if (loginId) {
            if (text(body.fullName)) await connection.execute('UPDATE users SET full_name = ? WHERE id = ?', [text(body.fullName), loginId]);
            if (password) await connection.execute('UPDATE users SET password = ? WHERE id = ?', [await bcrypt.hash(password, 12), loginId]);
        }
        await connection.commit();
        res.json({ updated: true });
        if (mapsChanged && mapsUrl) linkInBackground(current.id);
    } catch (error) {
        if (connection) await connection.rollback().catch(() => {});
        console.error('Provider update failed:', error.message);
        res.status(500).json({ error: 'Failed to update provider' });
    } finally { connection?.release(); }
});

app.delete('/api/admin/providers/:id', requireAuth, requireAdmin, requireDatabase, async (req, res) => {
    let connection;
    try {
        connection = await db.promise().getConnection();
        await connection.beginTransaction();
        const [rows] = await connection.execute('SELECT user_id, image_url FROM service_providers WHERE id = ? FOR UPDATE', [req.params.id]);
        if (!rows.length) {
            await connection.rollback();
            return res.status(404).json({ error: 'Provider not found' });
        }
        // Bookings are removed by ON DELETE CASCADE; the establishment's own login goes with it,
        // but a user shared with other establishments stays (see ownLoginUserId).
        const loginId = await ownLoginUserId(connection, req.params.id);
        await connection.execute('DELETE FROM service_providers WHERE id = ?', [req.params.id]);
        if (loginId) await connection.execute("DELETE FROM users WHERE id = ? AND user_type = 'provider'", [loginId]);
        await connection.commit();
        removeUploadedServiceImage(rows[0].image_url);
        res.json({ deleted: true });
    } catch (error) {
        if (connection) await connection.rollback().catch(() => {});
        console.error('Provider delete failed:', error.message);
        res.status(500).json({ error: 'Failed to delete provider' });
    } finally {
        connection?.release();
    }
});

app.post('/api/admin/providers/:id/image', requireAuth, requireAdmin, requireDatabase, (req, res) => {
    serviceImageUpload.single('image')(req, res, async (uploadError) => {
        if (uploadError) {
            const message = uploadError.code === 'LIMIT_FILE_SIZE'
                ? 'Image must be 5 MB or smaller'
                : uploadError.code === 'INVALID_IMAGE_TYPE'
                    ? 'Only JPG, PNG, and WEBP images are supported'
                    : 'Image upload failed';
            return res.status(400).json({ error: message });
        }
        if (!req.file) return res.status(400).json({ error: 'An image is required' });
        try {
            const imageUrl = `/uploads/services/${req.file.filename}`;
            const [previousRows] = await db.promise().execute('SELECT image_url FROM service_providers WHERE id = ?', [req.params.id]);
            const [result] = await db.promise().execute(
                'UPDATE service_providers SET image_url = ? WHERE id = ?',
                [imageUrl, req.params.id],
            );
            if (!result.affectedRows) {
                fs.unlink(req.file.path, () => {});
                return res.status(404).json({ error: 'Provider not found' });
            }
            if (previousRows[0]?.image_url !== imageUrl) removeUploadedServiceImage(previousRows[0]?.image_url);
            res.json({ imageUrl });
        } catch (error) {
            if (req.file?.path) fs.unlink(req.file.path, () => {});
            console.error('Provider image upload failed:', error.message);
            res.status(500).json({ error: 'Failed to save provider image' });
        }
    });
});

// Find one establishment on Google Maps now and store its rating ("Link to Google Maps").
app.post('/api/admin/providers/:id/google-link', requireAuth, requireAdmin, requireDatabase, async (req, res) => {
    try {
        const result = await linkGooglePlace(db, Number(req.params.id));
        if (result.linked) return res.json(result);
        const answers = {
            NO_GOOGLE_KEY: [503, 'GOOGLE_MAPS_API_KEY is not configured'],
            NOT_FOUND: [404, 'Provider not found'],
            PLACE_NOT_FOUND: [404, 'Google Maps found no place for this establishment'],
        };
        const [status, error] = answers[result.reason] || [502, 'Google Maps could not be reached'];
        res.status(status).json({ code: result.reason, error });
    } catch (error) {
        console.error('Google link failed:', error.message);
        res.status(500).json({ error: 'Failed to link Google Maps' });
    }
});

function requireOwnProvider(req, res, next) {
    if (!req.auth.providerId) return res.status(403).json({ error: 'Only establishment accounts manage a queue' });
    next();
}

async function queueState(slug) {
    const [rows] = await db.promise().execute(
        `SELECT sp.id, sp.queue_open, sp.minutes_per_group,
                (SELECT COUNT(*) FROM bookings b WHERE b.provider_id = sp.id AND b.status IN ('pending', 'confirmed')) AS waiting
         FROM service_providers sp WHERE sp.slug = ? LIMIT 1`,
        [slug],
    );
    return rows[0] ? { open: Boolean(rows[0].queue_open), waiting: Number(rows[0].waiting), minutesPerGroup: Number(rows[0].minutes_per_group) } : null;
}

app.get('/api/provider/queue', requireAuth, requireProvider, requireDatabase, requireOwnProvider, async (req, res) => {
    try {
        const state = await queueState(req.auth.providerId);
        if (!state) return res.status(404).json({ error: 'Establishment not found' });
        res.json(state);
    } catch (error) { console.error('Queue state failed:', error.message); res.status(500).json({ error: 'Failed to load queue' }); }
});

// Open or close the online waiting list (closed means "no wait — walk straight in"), and set
// the average minutes a group takes, which guests see as their estimated wait.
app.patch('/api/provider/queue', requireAuth, requireProvider, requireDatabase, requireOwnProvider, async (req, res) => {
    const { open, minutesPerGroup } = req.body || {};
    const validMinutes = Number.isInteger(minutesPerGroup) && minutesPerGroup >= 1 && minutesPerGroup <= 90;
    if ((open !== undefined && typeof open !== 'boolean') || (minutesPerGroup !== undefined && !validMinutes) || (open === undefined && minutesPerGroup === undefined)) {
        return res.status(400).json({ error: 'Send open (true/false) and/or minutesPerGroup (1-90)' });
    }
    try {
        if (open !== undefined) await db.promise().execute('UPDATE service_providers SET queue_open = ? WHERE slug = ?', [open ? 1 : 0, req.auth.providerId]);
        if (validMinutes) await db.promise().execute('UPDATE service_providers SET minutes_per_group = ? WHERE slug = ?', [minutesPerGroup, req.auth.providerId]);
        res.json(await queueState(req.auth.providerId));
    } catch (error) { console.error('Queue toggle failed:', error.message); res.status(500).json({ error: 'Failed to update queue' }); }
});

// Staff add a party that is waiting at the door. This also opens the queue, since
// from that moment there is a wait for anyone joining online.
app.post('/api/provider/queue/walk-in', requireAuth, requireProvider, requireDatabase, requireOwnProvider, async (req, res) => {
    const partySize = Number(req.body?.guests);
    const name = text(req.body?.name).slice(0, 100);
    const phone = text(req.body?.phone).slice(0, 20);
    if (!Number.isInteger(partySize) || partySize < 1 || partySize > MAX_RESTAURANT_PARTY) return res.status(400).json({ error: 'Party size must be between 1 and 20' });
    if (phone && normalizePhone(phone).length < 9) return res.status(400).json({ error: 'Invalid phone number' });
    let connection;
    try {
        connection = await db.promise().getConnection();
        await connection.beginTransaction();
        const [providers] = await connection.execute('SELECT id FROM service_providers WHERE slug = ? FOR UPDATE', [req.auth.providerId]);
        if (!providers[0]) { await connection.rollback(); return res.status(404).json({ error: 'Establishment not found' }); }
        const providerId = providers[0].id;
        const queuePosition = await nextQueuePosition(connection, providerId);
        const [result] = await connection.execute(
            `INSERT INTO bookings (tourist_id, guest_name, provider_id, status, total_price, phone, num_adults, num_children, notes, queue_position, source)
             VALUES (NULL, ?, ?, 'pending', 0, ?, ?, 0, ?, ?, 'walk_in')`,
            [name || null, providerId, phone || null, partySize, text(req.body?.notes).slice(0, 2000), queuePosition],
        );
        await connection.execute('UPDATE service_providers SET queue_open = 1 WHERE id = ?', [providerId]);
        await connection.commit();
        res.status(201).json({ bookingId: result.insertId, queuePosition: (await queueState(req.auth.providerId)).waiting });
    } catch (error) {
        if (connection) await connection.rollback().catch(() => {});
        console.error('Walk-in failed:', error.message);
        res.status(500).json({ error: 'Failed to add walk-in' });
    } finally { connection?.release(); }
});

app.get("/api/provider/bookings", requireAuth, requireProvider, requireDatabase, async (req, res) => {
    try {
        const providerId = req.auth.role === 'admin' ? null : req.auth.providerId;
        const [rows] = await db.promise().execute(
            `SELECT b.id, sp.slug AS provider_slug, sp.business_name, sp.name_ar,
                    COALESCE(NULLIF(b.guest_name, ''), u.full_name) AS full_name, u.email, b.phone, b.num_adults, b.booking_date,
                    b.check_in_date, b.check_out_date, b.room_type, b.room_price,
                    b.status, b.notes, b.queue_position, b.source, b.created_at,
                    TIMESTAMPDIFF(SECOND, b.called_at, CURRENT_TIMESTAMP) AS called_seconds_ago,
                    EXISTS (SELECT 1 FROM push_subscriptions ps WHERE ps.booking_id = b.id) AS has_push
             FROM bookings b LEFT JOIN users u ON u.id = b.tourist_id
             JOIN service_providers sp ON sp.id = b.provider_id
             WHERE (? IS NULL OR sp.slug = ?)
             ORDER BY b.created_at DESC`, [providerId, providerId],
        );
        res.json(rows);
    } catch (error) { console.error('Provider bookings failed:', error.message); res.status(500).json({ error: 'Failed to load bookings' }); }
});

// Staff move a booking along. For a restaurant queue: 'confirmed' calls the guest (push),
// 'completed' marks them served, 'cancelled' removes them (also used for no-shows), and
// 'requeue' sends a guest who isn't here yet to the back of the line.
app.patch("/api/provider/bookings/:id", requireAuth, requireProvider, requireDatabase, async (req, res) => {
    const requestedStatus = String(req.body?.status || '');
    const status = { served: 'completed', 'checked-in': 'completed', next: 'confirmed' }[requestedStatus] || requestedStatus;
    if (!['pending', 'confirmed', 'cancelled', 'completed', 'requeue'].includes(status)) return res.status(400).json({ error: 'Invalid status' });
    const bookingId = Number(req.params.id);
    if (!Number.isInteger(bookingId) || bookingId < 1) return res.status(404).json({ error: 'Booking not found' });
    const providerSlug = req.auth.role === 'admin' ? null : req.auth.providerId;
    let connection;
    try {
        connection = await db.promise().getConnection();
        await connection.beginTransaction();
        const [rows] = await connection.execute(
            `SELECT b.id, b.status, b.phone, b.provider_id, b.guest_name, b.booking_date, b.check_in_date, b.check_out_date,
                    sp.category, sp.business_name, sp.name_ar, u.email
             FROM bookings b JOIN service_providers sp ON sp.id = b.provider_id
             LEFT JOIN users u ON u.id = b.tourist_id
             WHERE b.id = ? AND (? IS NULL OR sp.slug = ?) FOR UPDATE`,
            [bookingId, providerSlug, providerSlug],
        );
        const booking = rows[0];
        if (!booking) { await connection.rollback(); return res.status(404).json({ error: 'Booking not found' }); }
        // A served, cancelled or rejected booking is closed: bringing it back would put the guest
        // in the line again with their old number, ahead of everyone who joined since.
        if (!['pending', 'confirmed'].includes(booking.status)) {
            await connection.rollback();
            return res.status(409).json({ code: 'BOOKING_CLOSED', error: 'This booking is no longer active' });
        }
        if (status === 'requeue' && booking.category !== 'restaurant') {
            await connection.rollback();
            return res.status(400).json({ error: 'Only a waiting list can send a guest to the back' });
        }

        if (status === 'requeue') {
            await connection.execute('SELECT id FROM service_providers WHERE id = ? FOR UPDATE', [booking.provider_id]);
            const position = await nextQueuePosition(connection, booking.provider_id);
            await connection.execute("UPDATE bookings SET status = 'pending', queue_position = ?, called_at = NULL, sms_soon_sent = 0 WHERE id = ?", [position, bookingId]);
        } else if (status === 'confirmed' && booking.status !== 'confirmed') {
            await connection.execute("UPDATE bookings SET status = 'confirmed', called_at = CURRENT_TIMESTAMP WHERE id = ?", [bookingId]);
        } else {
            await connection.execute('UPDATE bookings SET status = ? WHERE id = ?', [status, bookingId]);
        }
        await connection.commit();
        res.json({ status: status === 'requeue' ? 'pending' : status });

        if (booking.category === 'restaurant') {
            if (status === 'confirmed' && booking.status === 'pending') {
                alertGuest(booking, {
                    title: `حان دورك في ${placeName(booking)}! 🎉`,
                    body: `تفضّل للاستقبال وقل لهم رقم طلبك #${booking.id}.`,
                });
            }
            notifyQueueAlmostThere(booking.provider_id).catch(error => console.error('Queue alert failed:', error.message));
        } else if (booking.email && (status === 'confirmed' || status === 'cancelled') && booking.status !== status) {
            // Declining a request that was never accepted reads as "rejected", not "cancelled".
            const answer = status === 'cancelled' && booking.status === 'pending' ? 'rejected' : status;
            sendBookingStatusEmail(booking.email, {
                id: booking.id, placeName: placeName(booking), guestName: booking.guest_name,
                date: booking.booking_date ? String(booking.booking_date).slice(0, 10) : null,
                checkIn: booking.check_in_date ? String(booking.check_in_date).slice(0, 10) : null,
                checkOut: booking.check_out_date ? String(booking.check_out_date).slice(0, 10) : null,
            }, answer);
        }
    } catch (error) {
        if (connection) await connection.rollback().catch(() => {});
        console.error('Booking status update failed:', error.message);
        res.status(500).json({ error: 'Failed to update booking' });
    } finally { connection?.release(); }
});

// Admin accounts: list, add, change my password, delete (adminAccounts.js)
registerAdminAccountRoutes(app, { db, requireDatabase, createLimiter, usernamePattern: USERNAME_PATTERN });

// Admin: add, edit and delete tourist attractions (adminAttractions.js)
registerAdminAttractionRoutes(app, { db, requireDatabase });

// Admin: the latest platform activity (activityLog.js)
registerActivityRoute(app, { db, requireDatabase });

// Admin: whether the AI features work and how often they are used (aiStats.js)
registerAiStatsRoute(app, { db, requireDatabase });

// Admin: the photos the letter reader looked at (readerPhotos.js)
registerReaderPhotoRoutes(app, { db, requireDatabase });

// Admin: what visitors asked the trip planner and the plans they got (plannerRequests.js)
registerPlannerRequestRoutes(app, { db, requireDatabase });

// Aja, the assistant: its chat goes through here so the messages are kept for the admin (ajaChats.js)
registerAjaProxy(app, { db });
registerAjaChatRoutes(app, { db, requireDatabase });

// Thamudic letter recognition (the Python AI service in ai/)
registerInscriptionRoutes(app, { db, createLimiter, envNumber });

// Smart trip plan (LLM)
app.post("/api/plan", async (req, res) => {
    if (planRequests.blocked(req.ip)) {
        return res.status(429).json({ code: "TOO_MANY_PLANS", retryAfter: planRequests.retryAfter(req.ip), error: "Too many smart plans. Use the local itinerary for now." });
    }
    const preferences = parsePreferences(req.body);

    if (!preferences) {
        return res.status(400).json({
            error: "Invalid trip preferences"
        });
    }

    if (!process.env.AI_API_KEY) {
        return res.status(503).json({ error: "Smart planner is not configured. Use the local itinerary." });
    }

    planRequests.record(req.ip);
    const startedAt = Date.now();
    try {
        const plan = await generatePlan(preferences, db);
        const usageId = await recordAiUse(db, 'planner', startedAt);
        await saveRequest(db, { usageId, preferences, plan });
        res.json(plan);
    } catch (err) {
        console.error("Failed to generate plan:", err.message);
        const usageId = await recordAiUse(db, 'planner', startedAt, err);
        await saveRequest(db, { usageId, preferences, plan: null });

        res.status(502).json({
            error: "Failed to generate plan"
        });
    }
});

// Anything that reached no route, and errors such as a broken JSON body, get a short JSON answer
// instead of Express's HTML page (which shows a stack trace outside production).
app.use('/api', (req, res) => res.status(404).json({ error: 'Not found' }));
// eslint-disable-next-line no-unused-vars
app.use((error, req, res, next) => {
    const status = Number(error.status || error.statusCode) || 500;
    if (status >= 500) console.error('Request failed:', error.message);
    res.status(status).json({ error: status === 413 ? 'Request too large' : status < 500 ? 'Invalid request' : 'Something went wrong' });
});

// Server
const PORT = Number(process.env.PORT || 3000);

async function start() {
    if (db) {
        try { await ensureSchema(db); }
        catch (error) { console.error('Database schema check failed:', error.message); }
    }
    app.listen(PORT, () => {
        console.log(`Server running on http://localhost:${PORT}`);
        if (db) startGoogleRatingScheduler(db);
        startPhotoCleanup(db);
        startAjaCleanup(db);
        startPlannerCleanup(db);
    });
}

start();
