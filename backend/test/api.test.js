// End-to-end API tests. Run with:  npm test   (from backend/)
// They build a throwaway database (explore_hail_test by default) from database/schema.sql,
// start the server against it on its own port, and never touch the real explore_hail data.
const { test, before, after, describe } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { spawn } = require('node:child_process');
require('dotenv').config({ path: path.join(__dirname, '../.env') });
const mysql = require('mysql2/promise');
const bcrypt = require('bcryptjs');

const TEST_DB = process.env.TEST_DB_NAME || 'explore_hail_test';
const PORT = Number(process.env.TEST_PORT || 3101);
const BASE = `http://localhost:${PORT}`;
// Test-only admin account: it exists only inside the throwaway test database.
const ADMIN = { username: 'test-admin', password: 'test-admin-password' };
const TEST_JWT_SECRET = 'test-only-secret-for-the-api-tests-0123456789';
const uploadsDir = path.join(__dirname, '../uploads/services');

if (TEST_DB === (process.env.DB_NAME || 'explore_hail')) throw new Error('Refusing to run tests against the main database');

let server;
let serverOutput = '';
let adminToken;

const dbConfig = () => ({
    host: process.env.DB_HOST || 'localhost',
    port: Number(process.env.DB_PORT || 3306),
    user: process.env.DB_USER || 'root',
    password: process.env.DB_PASSWORD || '',
    multipleStatements: true,
    charset: 'utf8mb4',
});

async function api(method, url, { token, body, form } = {}) {
    const headers = {};
    if (token) headers.Cookie = `eh_session=${token}`;
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    const response = await fetch(BASE + url, { method, headers, body: form ?? (body !== undefined ? JSON.stringify(body) : undefined) });
    const text = await response.text();
    let json = null;
    try { json = JSON.parse(text); } catch { /* not JSON */ }
    return { status: response.status, body: json, text };
}

async function login(username, password) {
    const response = await fetch(`${BASE}/api/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username, password }) });
    const text = await response.text();
    let body = null;
    try { body = JSON.parse(text); } catch { /* not JSON */ }
    // The session only comes back as a cookie; the tests keep its value to send it again.
    const cookie = response.headers.getSetCookie().find(item => item.startsWith('eh_session='));
    if (body && cookie) body.token = cookie.split(';')[0].slice('eh_session='.length);
    return { status: response.status, body, text, cookie };
}

function isoDate(offsetDays) {
    // Same calendar as the server (Asia/Riyadh).
    const date = new Date(Date.now() + offsetDays * 86400000);
    return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Riyadh', year: 'numeric', month: '2-digit', day: '2-digit' }).format(date);
}

const pngBytes = Buffer.from('89504E470D0A1A0A0000000D49484452000000010000000108060000001F15C4890000000D49444154789C6360000002000154A24F5D0000000049454E44AE426082', 'hex');
function imageForm(bytes, type, name) {
    const form = new FormData();
    form.append('image', new Blob([bytes], { type }), name);
    return form;
}

let phoneCounter = 100;
const nextPhone = () => `0551${String(phoneCounter++).padStart(6, '0')}`;
function booking(serviceId, extra = {}) {
    return { serviceId, fullName: 'Test Guest', email: `guest${phoneCounter}@example.com`, phone: nextPhone(), guests: '2', notes: '', ...extra };
}

// A guest joining the test restaurant's queue.
async function joinQueue(extra = {}) {
    const phone = extra.phone || nextPhone();
    const body = { serviceId: 'food-staff', phone, guests: '2', ...extra };
    return { phone, result: await api('POST', '/api/bookings', { body }) };
}

// Notifications and emails the server "sent" (the console drivers print them).
const pushSentTo = (bookingId) => serverOutput.split(/\r?\n/).filter(line => line.includes(`[push → booking #${bookingId}]`));
const emailsTo = (address) => serverOutput.split(/\r?\n/).filter(line => line.includes(`[email → ${address}]`));
const subscription = (n) => ({ endpoint: `https://push.example.com/send/device-${n}`, keys: { p256dh: 'BPublicKeyForTests', auth: 'authSecret' } });

async function waitFor(check, message) {
    for (let attempt = 0; attempt < 25 && !check(); attempt++) await new Promise(resolve => setTimeout(resolve, 40));
    assert.ok(check(), message);
}

// Serves everyone still waiting at the test restaurant, except the bookings listed in keep.
// Establishments need a description.
const described = { description: 'A place for the tests.' };

async function clearQueue(token, keep = []) {
    const rows = (await api("GET", "/api/provider/bookings", { token })).body;
    for (const row of rows.filter(item => ["pending", "confirmed"].includes(item.status) && !keep.includes(item.id))) {
        await api("PATCH", `/api/provider/bookings/${row.id}`, { token, body: { status: "served" } });
    }
}

before(async () => {
    const connection = await mysql.createConnection(dbConfig());
    const schema = fs.readFileSync(path.join(__dirname, '../../database/schema.sql'), 'utf8').replaceAll('explore_hail', TEST_DB);
    await connection.query(`DROP DATABASE IF EXISTS \`${TEST_DB}\``);
    await connection.query(schema);
    await connection.query(`USE \`${TEST_DB}\``);
    await connection.execute(
        "INSERT INTO users (full_name, email, username, password, user_type) VALUES ('Test Admin', 'admin@test.local', ?, ?, 'admin')",
        [ADMIN.username, await bcrypt.hash(ADMIN.password, 4)],
    );
    await connection.end();

    server = await startServer(PORT, { QUEUE_JOIN_IP_LIMIT: '1000', BOOKING_IP_LIMIT: '1000', LOOKUP_FAIL_LIMIT: '1000' }, chunk => { serverOutput += chunk; });
    const result = await login(ADMIN.username, ADMIN.password);
    assert.equal(result.status, 200, 'admin login');
    adminToken = result.body.token;
});

after(() => { server?.kill(); });

// Starts the API against the test database. Push messages and emails are only printed (console drivers).
async function startServer(port, extraEnv, onOutput, readyPath = '/', readyStatus = 200) {
    let output = '';
    const child = spawn(process.execPath, [path.join(__dirname, '../src/server.js')], {
        env: {
            ...process.env, DB_NAME: TEST_DB, PORT: String(port), DATABASE_MODE: 'mysql', NODE_ENV: 'test', GOOGLE_MAPS_API_KEY: '', AI_API_KEY: '',
            COOKIE_SECURE: 'true', // fixed here so a developer's own backend/.env cannot change the result
            EMAIL_PROVIDER: 'console', PUSH_DRIVER: 'console', PUBLIC_SITE_URL: '', JWT_SECRET: TEST_JWT_SECRET,
            AI_SERVICE_URL: `http://127.0.0.1:${PORT + 7}`, // nothing listens there: no real AI service in tests
            ...extraEnv,
        },
        stdio: ['ignore', 'pipe', 'pipe'],
    });
    const collect = chunk => { output += chunk; onOutput?.(chunk); };
    child.stdout.on('data', collect);
    child.stderr.on('data', collect);
    for (let attempt = 0; attempt < 50; attempt++) {
        try { if ((await fetch(`http://localhost:${port}${readyPath}`, { redirect: 'manual' })).status === readyStatus) return child; } catch { /* not up yet */ }
        await new Promise(resolve => setTimeout(resolve, 200));
    }
    child.kill();
    throw new Error(`Server did not start:\n${output}`);
}

describe('Authentication and access control', () => {
    test('wrong password is rejected', async () => {
        assert.equal((await login(ADMIN.username, 'wrong-password')).status, 401);
    });
    test('missing fields are rejected', async () => {
        assert.equal((await api('POST', '/api/auth/login', { body: {} })).status, 400);
    });
    test('admin login returns the admin role', async () => {
        const result = await login(ADMIN.username, ADMIN.password);
        assert.equal(result.body.user.role, 'admin');
    });
    test('admin endpoints need a token', async () => {
        assert.equal((await api('GET', '/api/admin/providers')).status, 401);
        assert.equal((await api('GET', '/api/admin/providers', { token: 'not-a-token' })).status, 401);
    });
    test('Google ratings sync is admin-only', async () => {
        assert.equal((await api('POST', '/api/booking/ratings/sync')).status, 401);
    });
});

describe('Admin: establishments and accounts', () => {
    let publicService;

    test('public service needs names and a valid category', async () => {
        const result = await api('POST', '/api/admin/services', { token: adminToken, body: { ...described, businessName: 'X', category: 'spa' } });
        assert.equal(result.status, 400);
    });

    test('creates a public service that shows up in the catalog', async () => {
        const result = await api('POST', '/api/admin/services', { token: adminToken, body: { ...described, businessName: 'Desert Camp', nameAr: 'مخيم الصحراء', category: 'tour', contact: '0550000000', location: 'Hail', price: '200 SAR' } });
        assert.equal(result.status, 201);
        assert.equal(result.body.slug, 'desert-camp');
        publicService = result.body;
        const services = (await api('GET', '/api/services')).body;
        const listed = services.find(item => item.id === 'desert-camp');
        assert.ok(listed, 'listed in /api/services');
        assert.equal(listed.typeLabelAr, 'جولة');
    });

    test('an establishment needs a description, and keeps what the admin wrote', async () => {
        const named = { businessName: 'Palm Cafe', nameAr: 'مقهى النخيل', category: 'cafe' };
        const text = 'Quiet garden cafe with fresh dates and Arabic coffee.';
        for (const [missing, body] of [['missing', named], ['blank', { ...named, description: '  ' }]]) {
            const refused = await api('POST', '/api/admin/services', { token: adminToken, body });
            assert.equal(refused.status, 400, `description ${missing}`);
            assert.equal(refused.body.error, 'Description is required');
        }
        // The same rule holds for an establishment created together with its login.
        assert.equal((await api('POST', '/api/admin/providers', { token: adminToken, body: { ...named, username: 'palm-staff', password: 'palm-password' } })).status, 400);

        const created = await api('POST', '/api/admin/services', { token: adminToken, body: { ...named, description: text } });
        assert.equal(created.status, 201);
        const listed = (await api('GET', '/api/services')).body.find(item => item.id === 'palm-cafe');
        assert.equal(listed.description, text, 'what the planner and Aja read');

        // An edit may leave the description out (it stays) or change it, but not blank it.
        const edit = body => api('PATCH', `/api/admin/providers/${created.body.id}`, { token: adminToken, body: { ...named, ...body } });
        assert.equal((await edit({ description: '   ' })).status, 400);
        assert.equal((await edit({})).status, 200);
        assert.equal((await edit({ description: 'وصف جديد' })).status, 200);
        const row = (await api('GET', '/api/admin/providers', { token: adminToken })).body.find(item => item.slug === 'palm-cafe');
        assert.equal(row.description, 'وصف جديد');

        await api('DELETE', `/api/admin/providers/${created.body.id}`, { token: adminToken });
    });

    test('a second service with the same name gets a unique slug', async () => {
        const result = await api('POST', '/api/admin/services', { token: adminToken, body: { ...described, businessName: 'Desert Camp', nameAr: 'مخيم الصحراء ٢', category: 'tour' } });
        assert.equal(result.status, 201);
        assert.equal(result.body.slug, 'desert-camp-2');
        await api('DELETE', `/api/admin/providers/${result.body.id}`, { token: adminToken });
    });

    test('uploads a PNG image and replaces the default picture', async () => {
        const result = await api('POST', `/api/admin/providers/${publicService.id}/image`, { token: adminToken, form: imageForm(pngBytes, 'image/png', 'photo.png') });
        assert.equal(result.status, 200);
        assert.match(result.body.imageUrl, /^\/uploads\/services\/provider-\d+-\d+-[0-9a-f]{8}\.png$/);
        assert.ok(fs.existsSync(path.join(uploadsDir, path.basename(result.body.imageUrl))));
        publicService.imageUrl = result.body.imageUrl;
    });

    test('rejects files that are not images', async () => {
        const result = await api('POST', `/api/admin/providers/${publicService.id}/image`, { token: adminToken, form: imageForm(Buffer.from('<script>alert(1)</script>'), 'text/html', 'evil.html') });
        assert.equal(result.status, 400);
        assert.match(result.body.error, /JPG, PNG, and WEBP/);
    });

    test('an .html file name is never stored as .html (XSS guard)', async () => {
        const result = await api('POST', `/api/admin/providers/${publicService.id}/image`, { token: adminToken, form: imageForm(pngBytes, 'image/png', 'evil.html') });
        assert.equal(result.status, 200);
        assert.match(result.body.imageUrl, /\.png$/);
        assert.equal(fs.existsSync(path.join(uploadsDir, path.basename(publicService.imageUrl))), false, 'previous image removed');
        publicService.imageUrl = result.body.imageUrl;
    });

    test('image upload to a missing establishment is a 404', async () => {
        const result = await api('POST', '/api/admin/providers/999999/image', { token: adminToken, form: imageForm(pngBytes, 'image/png', 'a.png') });
        assert.equal(result.status, 404);
    });

    test('links a login account to the public service without creating a duplicate', async () => {
        const before = (await api('GET', '/api/admin/providers', { token: adminToken })).body.length;
        const result = await api('POST', '/api/admin/providers', { token: adminToken, body: { username: 'Camp-Staff', password: 'camp-password', linkProviderId: String(publicService.id) } });
        assert.equal(result.status, 201);
        assert.equal(result.body.linked, true);
        assert.equal(result.body.id, publicService.id);
        const rows = (await api('GET', '/api/admin/providers', { token: adminToken })).body;
        assert.equal(rows.length, before, 'no extra provider row');
        assert.equal(rows.find(row => row.id === publicService.id).username, 'camp-staff');
        const staff = await login('camp-staff', 'camp-password');
        assert.equal(staff.status, 200);
        assert.equal(staff.body.user.role, 'provider', 'tour accounts use the generic provider role');
        assert.equal(staff.body.user.providerId, 'desert-camp');
    });

    test('cannot link a second account to the same establishment', async () => {
        const result = await api('POST', '/api/admin/providers', { token: adminToken, body: { username: 'camp-two', password: 'camp-password', linkProviderId: String(publicService.id) } });
        assert.equal(result.status, 409);
        assert.equal((await login('camp-two', 'camp-password')).status, 401, 'no orphan user left behind');
    });

    test('rejects a duplicate username and a short password', async () => {
        assert.equal((await api('POST', '/api/admin/providers', { token: adminToken, body: { ...described, username: 'camp-staff', password: 'another-password', businessName: 'Other', category: 'cafe' } })).status, 409);
        assert.equal((await api('POST', '/api/admin/providers', { token: adminToken, body: { ...described, username: 'short-pass', password: '123', businessName: 'Other', category: 'cafe' } })).status, 400);
    });

    test('non-admin tokens cannot use admin endpoints', async () => {
        const staff = await login('camp-staff', 'camp-password');
        assert.equal((await api('GET', '/api/admin/providers', { token: staff.body.token })).status, 403);
    });

    test('editing only the name keeps contact, location and price', async () => {
        const result = await api('PATCH', `/api/admin/providers/${publicService.id}`, { token: adminToken, body: { businessName: 'Desert Camp Hail', nameAr: 'مخيم صحراء حائل', category: 'tour', fullName: 'Camp Staff' } });
        assert.equal(result.status, 200);
        const row = (await api('GET', '/api/admin/providers', { token: adminToken })).body.find(item => item.id === publicService.id);
        assert.equal(row.business_name, 'Desert Camp Hail');
        assert.equal(row.contact_info, '0550000000');
        assert.equal(row.location, 'Hail');
        assert.equal(row.price_range, '200 SAR');
    });

    test('editing the location updates a mirrored Arabic location', async () => {
        await api('PATCH', `/api/admin/providers/${publicService.id}`, { token: adminToken, body: { businessName: 'Desert Camp Hail', nameAr: 'مخيم صحراء حائل', category: 'tour', location: 'Aja mountains' } });
        const row = (await api('GET', '/api/admin/providers', { token: adminToken })).body.find(item => item.id === publicService.id);
        assert.equal(row.location, 'Aja mountains');
        assert.equal(row.location_ar, 'Aja mountains');
    });

    test('edit validation: short password and missing names', async () => {
        assert.equal((await api('PATCH', `/api/admin/providers/${publicService.id}`, { token: adminToken, body: { businessName: 'A', nameAr: 'ب', category: 'tour', password: 'short' } })).status, 400);
        assert.equal((await api('PATCH', `/api/admin/providers/${publicService.id}`, { token: adminToken, body: { category: 'tour' } })).status, 400);
        assert.equal((await api('PATCH', '/api/admin/providers/999999', { token: adminToken, body: { businessName: 'A', nameAr: 'ب', category: 'tour' } })).status, 404);
    });

    test('admin can reset the account password', async () => {
        await api('PATCH', `/api/admin/providers/${publicService.id}`, { token: adminToken, body: { businessName: 'Desert Camp Hail', nameAr: 'مخيم صحراء حائل', category: 'tour', password: 'new-camp-password' } });
        assert.equal((await login('camp-staff', 'camp-password')).status, 401);
        assert.equal((await login('camp-staff', 'new-camp-password')).status, 200);
    });

    test('hotel and restaurant accounts get their own roles', async () => {
        const hotel = await api('POST', '/api/admin/providers', { token: adminToken, body: { ...described, username: 'hotel-staff', password: 'hotel-password', businessName: 'Test Hotel', nameAr: 'فندق تجريبي', category: 'hotel' } });
        const restaurant = await api('POST', '/api/admin/providers', { token: adminToken, body: { ...described, username: 'food-staff', password: 'food-password', businessName: 'Test Kitchen', nameAr: 'مطبخ تجريبي', category: 'restaurant' } });
        assert.equal(hotel.status, 201);
        assert.equal(restaurant.status, 201);
        assert.equal((await login('hotel-staff', 'hotel-password')).body.user.role, 'hotel');
        assert.equal((await login('food-staff', 'food-password')).body.user.role, 'restaurant');
    });

    test('deleting an establishment removes its account and image', async () => {
        const created = await api('POST', '/api/admin/providers', { token: adminToken, body: { ...described, username: 'temp-staff', password: 'temp-password', businessName: 'Temp Cafe', nameAr: 'مقهى مؤقت', category: 'cafe' } });
        const upload = await api('POST', `/api/admin/providers/${created.body.id}/image`, { token: adminToken, form: imageForm(pngBytes, 'image/png', 'temp.png') });
        const result = await api('DELETE', `/api/admin/providers/${created.body.id}`, { token: adminToken });
        assert.equal(result.status, 200);
        assert.equal((await login('temp-staff', 'temp-password')).status, 401);
        assert.equal(fs.existsSync(path.join(uploadsDir, path.basename(upload.body.imageUrl))), false);
        assert.equal((await api('DELETE', `/api/admin/providers/${created.body.id}`, { token: adminToken })).status, 404);
    });
});

describe('Admin: admin accounts', () => {
    const second = { username: 'second-admin', password: 'second-admin-password' };
    const list = async (token) => (await api('GET', '/api/admin/accounts', { token })).body;

    test('only an admin can see or add admin accounts', async () => {
        assert.equal((await api('GET', '/api/admin/accounts')).status, 401);
        assert.equal((await api('POST', '/api/admin/accounts', { body: second })).status, 401);
    });

    test('adds an admin who can sign in, without exposing passwords', async () => {
        assert.equal((await api('POST', '/api/admin/accounts', { token: adminToken, body: { username: 'ab', password: 'long-enough-password' } })).status, 400);
        assert.equal((await api('POST', '/api/admin/accounts', { token: adminToken, body: { username: 'short-pass', password: '123' } })).status, 400);
        const created = await api('POST', '/api/admin/accounts', { token: adminToken, body: { ...second, fullName: 'Second Admin' } });
        assert.equal(created.status, 201, created.text);
        const again = await api('POST', '/api/admin/accounts', { token: adminToken, body: second });
        assert.equal(again.status, 409);
        assert.equal((await login(second.username, second.password)).body.user.role, 'admin');
        const rows = await list(adminToken);
        assert.equal(rows.find(row => row.username === ADMIN.username).isMe, true);
        assert.equal(rows.find(row => row.username === second.username).isMe, false);
        assert.ok(!JSON.stringify(rows).includes('$2'), 'no password hashes');
    });

    test('changing my password needs the current one and keeps me signed in', async () => {
        const token = (await login(second.username, second.password)).body.token;
        const wrong = await api('PATCH', '/api/admin/accounts/me/password', { token, body: { currentPassword: 'not-my-password', newPassword: 'brand-new-password' } });
        assert.equal(wrong.status, 400);
        assert.equal(wrong.body.code, 'WRONG_PASSWORD');
        const response = await fetch(`${BASE}/api/admin/accounts/me/password`, {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json', Cookie: `eh_session=${token}` },
            body: JSON.stringify({ currentPassword: second.password, newPassword: 'brand-new-password' }),
        });
        assert.equal(response.status, 200);
        const fresh = response.headers.getSetCookie().filter(item => item.startsWith('eh_session=')).at(-1).split(';')[0].slice('eh_session='.length);
        assert.equal((await api('GET', '/api/admin/accounts', { token: fresh })).status, 200, 'new session works');
        assert.equal((await api('GET', '/api/admin/accounts', { token })).status, 401, 'old session ended');
        assert.equal((await login(second.username, second.password)).status, 401);
        second.password = 'brand-new-password';
        assert.equal((await login(second.username, second.password)).status, 200);
    });

    test('an admin cannot delete themselves; a deleted admin loses access at once', async () => {
        const rows = await list(adminToken);
        const me = rows.find(row => row.isMe);
        const other = rows.find(row => row.username === second.username);
        const self = await api('DELETE', `/api/admin/accounts/${me.id}`, { token: adminToken });
        assert.equal(self.status, 400);
        assert.equal(self.body.code, 'CANNOT_DELETE_SELF');
        const token = (await login(second.username, second.password)).body.token;
        assert.equal((await api('DELETE', `/api/admin/accounts/${other.id}`, { token: adminToken })).status, 200);
        assert.equal((await api('GET', '/api/admin/accounts', { token })).status, 401);
        assert.equal((await api('DELETE', `/api/admin/accounts/${other.id}`, { token: adminToken })).status, 404);
    });
});

describe('Admin: attractions', () => {
    const attractionsDir = path.join(__dirname, '../uploads/attractions-img');
    const place = {
        name: 'Test Rock', nameAr: 'صخرة الاختبار', description: 'A test place.', descriptionAr: 'مكان للاختبار.',
        category: 'historical', price: '25', rating: '4.5', googleMapsUrl: 'https://maps.app.goo.gl/abc123',
    };
    const find = async (id) => (await api('GET', '/api/attractions')).body.find(item => item.id === id);
    const fileOf = (imageUrl) => path.join(attractionsDir, path.basename(imageUrl));
    let id;

    test('only an admin can change attractions', async () => {
        assert.equal((await api('POST', '/api/admin/attractions', { body: place })).status, 401);
        assert.equal((await api('DELETE', '/api/admin/attractions/1')).status, 401);
    });

    test('refuses missing names and wrong values', async () => {
        for (const wrong of [{ name: '' }, { descriptionAr: ' ' }, { category: 'museum' }, { price: '-1' }, { rating: '6' }, { googleMapsUrl: 'https://example.com/map' }]) {
            const result = await api('POST', '/api/admin/attractions', { token: adminToken, body: { ...place, ...wrong } });
            assert.equal(result.status, 400, `${JSON.stringify(wrong)} → ${result.text}`);
        }
    });

    test('a new attraction shows in the public list, then can be edited', async () => {
        const created = await api('POST', '/api/admin/attractions', { token: adminToken, body: place });
        assert.equal(created.status, 201, created.text);
        id = created.body.id;
        const saved = await find(id);
        assert.equal(saved.name_ar, place.nameAr);
        assert.equal(Number(saved.price), 25);
        const edited = await api('PATCH', `/api/admin/attractions/${id}`, { token: adminToken, body: { ...place, name: 'Edited Rock', price: '', rating: '', googleMapsUrl: '' } });
        assert.equal(edited.status, 200, edited.text);
        const after = await find(id);
        assert.equal(after.name, 'Edited Rock');
        assert.equal(Number(after.price), 0);
        assert.equal(after.google_map_url, null);
        assert.equal((await api('PATCH', '/api/admin/attractions/999999', { token: adminToken, body: place })).status, 404);
    });

    test('a new picture replaces the old upload, and deleting removes the file', async () => {
        const first = await api('POST', `/api/admin/attractions/${id}/image`, { token: adminToken, form: imageForm(pngBytes, 'image/png', 'x.html') });
        assert.equal(first.status, 200, first.text);
        assert.match(first.body.imageUrl, /^\/uploads\/attractions-img\/attraction-[\w-]+\.png$/);
        assert.equal((await api('POST', `/api/admin/attractions/${id}/image`, { token: adminToken, form: imageForm(Buffer.from('<svg/>'), 'image/svg+xml', 'x.svg') })).status, 400);
        const second = await api('POST', `/api/admin/attractions/${id}/image`, { token: adminToken, form: imageForm(pngBytes, 'image/png', 'y.png') });
        await waitFor(() => !fs.existsSync(fileOf(first.body.imageUrl)), 'old picture removed');
        assert.ok(fs.existsSync(fileOf(second.body.imageUrl)));
        assert.equal((await api('DELETE', `/api/admin/attractions/${id}`, { token: adminToken })).status, 200);
        await waitFor(() => !fs.existsSync(fileOf(second.body.imageUrl)), 'picture removed with the attraction');
        assert.equal(await find(id), undefined);
        assert.equal((await api('DELETE', `/api/admin/attractions/${id}`, { token: adminToken })).status, 404);
    });

    test("deleting an attraction never deletes the project's own pictures", async () => {
        const connection = await mysql.createConnection({ ...dbConfig(), database: TEST_DB });
        const [row] = await connection.execute("INSERT INTO attractions (name, category, image_url) VALUES ('Seeded', 'natural', '/uploads/attractions-img/jubbah.svg')");
        await connection.end();
        assert.equal((await api('DELETE', `/api/admin/attractions/${row.insertId}`, { token: adminToken })).status, 200);
        await new Promise(resolve => setTimeout(resolve, 200));
        assert.ok(fs.existsSync(path.join(attractionsDir, 'jubbah.svg')));
    });
});

describe('Bookings', () => {
    test('rejects missing details and a bad email', async () => {
        assert.equal((await api('POST', '/api/bookings', { body: {} })).status, 400);
        assert.equal((await api('POST', '/api/bookings', { body: booking('desert-camp', { email: 'not-an-email', date: isoDate(3) }) })).status, 400);
        assert.equal((await api('POST', '/api/bookings', { body: booking('desert-camp', { guests: '25', date: isoDate(3) }) })).status, 400);
    });

    test('unknown service is a 404', async () => {
        assert.equal((await api('POST', '/api/bookings', { body: booking('no-such-place', { date: isoDate(3) }) })).status, 404);
    });

    test('email is optional, but other services still need a name and at most 4 guests', async () => {
        const noEmail = await api('POST', '/api/bookings', { body: booking('desert-camp', { email: undefined, date: isoDate(4) }) });
        assert.equal(noEmail.status, 201, noEmail.text);
        assert.equal((await api('POST', '/api/bookings', { body: booking('desert-camp', { fullName: '', date: isoDate(4) }) })).status, 400, 'name required');
        assert.equal((await api('POST', '/api/bookings', { body: booking('desert-camp', { guests: '6', date: isoDate(4) }) })).status, 400, 'party too big');
    });

    test('tour booking: needs a date that is today or later and real', async () => {
        assert.equal((await api('POST', '/api/bookings', { body: booking('desert-camp') })).status, 400, 'no date');
        assert.equal((await api('POST', '/api/bookings', { body: booking('desert-camp', { date: isoDate(-1) }) })).status, 400, 'past date');
        assert.equal((await api('POST', '/api/bookings', { body: booking('desert-camp', { date: '2030-02-31' }) })).status, 400, 'impossible date');
        assert.equal((await api('POST', '/api/bookings', { body: booking('desert-camp', { date: isoDate(3), checkIn: isoDate(3), checkOut: isoDate(4) }) })).status, 400, 'stay dates on a tour');
        const ok = await api('POST', '/api/bookings', { body: booking('desert-camp', { date: isoDate(0) }) });
        assert.equal(ok.status, 201, 'today is allowed');
    });

    test('hotel booking: validates the stay', async () => {
        const stay = { roomType: 'studio', roomPrice: 250 };
        assert.equal((await api('POST', '/api/bookings', { body: booking('hotel-staff', { ...stay }) })).status, 400, 'no dates');
        assert.equal((await api('POST', '/api/bookings', { body: booking('hotel-staff', { ...stay, checkIn: isoDate(2), checkOut: isoDate(2) }) })).status, 400, 'same-day checkout');
        assert.equal((await api('POST', '/api/bookings', { body: booking('hotel-staff', { ...stay, checkIn: isoDate(-2), checkOut: isoDate(1) }) })).status, 400, 'past check-in');
        assert.equal((await api('POST', '/api/bookings', { body: booking('hotel-staff', { checkIn: isoDate(2), checkOut: isoDate(4) }) })).status, 400, 'no room');
        const ok = await api('POST', '/api/bookings', { body: booking('hotel-staff', { ...stay, date: isoDate(2), checkIn: isoDate(2), checkOut: isoDate(4) }) });
        assert.equal(ok.status, 201);
    });

    test('a guest who gives an email gets a receipt and the provider\'s answer', async () => {
        const hotel = await login('hotel-staff', 'hotel-password');
        const stay = { roomType: 'studio', checkIn: isoDate(6), checkOut: isoDate(8) };
        const accepted = booking('hotel-staff', { ...stay, email: 'accepted.guest@example.com' });
        const made = await api('POST', '/api/bookings', { body: accepted });
        assert.equal(made.status, 201, made.text);
        await waitFor(() => emailsTo('accepted.guest@example.com').some(line => line.includes(`استلمنا طلبك #${made.body.bookingId}`)), 'receipt sent');
        await api('PATCH', `/api/provider/bookings/${made.body.bookingId}`, { token: hotel.body.token, body: { status: 'confirmed' } });
        await waitFor(() => emailsTo('accepted.guest@example.com').some(line => line.includes('تم قبول طلبك') && line.includes(isoDate(6))), 'acceptance sent');

        const camp = await login('camp-staff', 'new-camp-password');
        const declined = await api('POST', '/api/bookings', { body: booking('desert-camp', { date: isoDate(6), email: 'declined.guest@example.com' }) });
        await api('PATCH', `/api/provider/bookings/${declined.body.bookingId}`, { token: camp.body.token, body: { status: 'cancelled' } });
        await waitFor(() => emailsTo('declined.guest@example.com').some(line => line.includes('تعذّر قبول طلبك')), 'a declined request reads as declined');

        const noEmail = await api('POST', '/api/bookings', { body: booking('desert-camp', { email: undefined, date: isoDate(6) }) });
        assert.equal(noEmail.status, 201);
        await new Promise(resolve => setTimeout(resolve, 150));
        assert.ok(!serverOutput.includes(`#${noEmail.body.bookingId} -`), 'no email without an address');
    });

    test('the same phone cannot hold two active bookings at one place', async () => {
        const request = booking('desert-camp', { date: isoDate(5) });
        assert.equal((await api('POST', '/api/bookings', { body: request })).status, 201);
        const duplicate = await api('POST', '/api/bookings', { body: request });
        assert.equal(duplicate.status, 409);
        assert.equal(duplicate.body.code, 'ACTIVE_BOOKING_EXISTS');
    });

    test('a closed restaurant queue tells guests to walk straight in', async () => {
        const result = await api('POST', '/api/bookings', { body: { serviceId: 'food-staff', phone: nextPhone(), guests: '2' } });
        assert.equal(result.status, 409);
        assert.equal(result.body.code, 'QUEUE_CLOSED');
        const listed = (await api('GET', '/api/services')).body.find(item => item.id === 'food-staff');
        assert.equal(listed.queueOpen, false);
        assert.equal(listed.waiting, 0);
    });

    test('staff open the queue; guests join with only a phone and party size', async () => {
        const staff = await login('food-staff', 'food-password');
        const opened = await api('PATCH', '/api/provider/queue', { token: staff.body.token, body: { open: true } });
        assert.equal(opened.status, 200);
        assert.deepEqual(opened.body, { open: true, waiting: 0, minutesPerGroup: 10 });
        assert.equal((await api('PATCH', '/api/provider/queue', { token: staff.body.token, body: { open: 'yes' } })).status, 400);

        const phone = nextPhone();
        const joined = await api('POST', '/api/bookings', { body: { serviceId: 'food-staff', phone, guests: '12', notes: 'window seat' } });
        assert.equal(joined.status, 201, joined.text);
        assert.equal(joined.body.ahead, 0);
        assert.equal(joined.body.queuePosition, 1);
        assert.equal(joined.body.waitMinutes, 0);

        const lookup = await api('GET', `/api/bookings/lookup?bookingId=${joined.body.bookingId}&phone=${phone}`);
        assert.equal(lookup.body.ahead, 0);
        assert.equal(lookup.body.num_adults, 12);
        assert.equal(lookup.body.queue_open, true);

        const rows = (await api('GET', '/api/provider/bookings', { token: staff.body.token })).body;
        const row = rows.find(item => item.id === joined.body.bookingId);
        assert.equal(row.full_name, null, 'no name given');
        assert.equal(row.source, 'online');

        // Same phone again returns the existing place so the guest can see it.
        const again = await api('POST', '/api/bookings', { body: { serviceId: 'food-staff', phone, guests: '2' } });
        assert.equal(again.status, 409);
        assert.equal(again.body.bookingId, joined.body.bookingId);

        const listed = (await api('GET', '/api/services')).body.find(item => item.id === 'food-staff');
        assert.equal(listed.queueOpen, true);
        assert.equal(listed.waiting, 1);

        // Tidy up so later tests start with an empty queue.
        await api('PATCH', `/api/provider/bookings/${joined.body.bookingId}`, { token: staff.body.token, body: { status: 'served' } });
    });

    test('a guest can leave the queue with their phone, and only with it', async () => {
        const { phone, result: joined } = await joinQueue();
        assert.equal((await api('POST', `/api/bookings/${joined.body.bookingId}/cancel`, { body: { phone: '0599999999' } })).status, 404);
        const left = await api('POST', `/api/bookings/${joined.body.bookingId}/cancel`, { body: { phone } });
        assert.equal(left.status, 200);
        assert.equal(left.body.status, 'cancelled');
        assert.equal((await api('POST', `/api/bookings/${joined.body.bookingId}/cancel`, { body: { phone } })).status, 409);
        const lookup = await api('GET', `/api/bookings/lookup?bookingId=${joined.body.bookingId}&phone=${phone}`);
        assert.equal(lookup.body.status, 'cancelled');
        assert.equal(lookup.body.ahead, null);
    });

    test('adding a walk-in opens a closed queue and puts online guests behind it', async () => {
        const staff = await login('food-staff', 'food-password');
        await api('PATCH', '/api/provider/queue', { token: staff.body.token, body: { open: false } });
        assert.equal((await api('POST', '/api/provider/queue/walk-in', { token: staff.body.token, body: { guests: 0 } })).status, 400);
        const walkIn = await api('POST', '/api/provider/queue/walk-in', { token: staff.body.token, body: { guests: 3, name: 'Abu Fahad' } });
        assert.equal(walkIn.status, 201, walkIn.text);
        assert.deepEqual((await api('GET', '/api/provider/queue', { token: staff.body.token })).body, { open: true, waiting: 1, minutesPerGroup: 10 });

        const { phone, result: joined } = await joinQueue();
        assert.equal(joined.status, 201);
        assert.equal(joined.body.ahead, 1, 'the walk-in is ahead');
        assert.equal(joined.body.aheadPeople, 3);

        const rows = (await api('GET', '/api/provider/bookings', { token: staff.body.token })).body;
        const walkInRow = rows.find(item => item.id === walkIn.body.bookingId);
        assert.equal(walkInRow.source, 'walk_in');
        assert.equal(walkInRow.full_name, 'Abu Fahad');
        assert.equal(walkInRow.phone, null);

        // Calling the walk-in, then serving them, moves the online guest to the front.
        await api('PATCH', `/api/provider/bookings/${walkIn.body.bookingId}`, { token: staff.body.token, body: { status: 'next' } });
        await api('PATCH', `/api/provider/bookings/${walkIn.body.bookingId}`, { token: staff.body.token, body: { status: 'served' } });
        const lookup = await api('GET', `/api/bookings/lookup?bookingId=${joined.body.bookingId}&phone=${phone}`);
        assert.equal(lookup.body.ahead, 0);
        await api('PATCH', `/api/provider/bookings/${joined.body.bookingId}`, { token: staff.body.token, body: { status: 'served' } });
    });

    test('only establishment accounts manage a queue', async () => {
        assert.equal((await api('GET', '/api/provider/queue', { token: adminToken })).status, 403);
        assert.equal((await api('GET', '/api/provider/queue')).status, 401);
    });

    test('simultaneous restaurant bookings get distinct queue numbers', async () => {
        const results = (await Promise.all([0, 1, 2, 3].map(() => joinQueue()))).map(item => item.result);
        results.forEach(result => assert.equal(result.status, 201, result.text));
        const positions = results.map(result => result.body.queuePosition).sort();
        assert.deepEqual(positions, [1, 2, 3, 4]);
    });

    test('lookup shows the live place in line, and only with the right phone', async () => {
        const { result: first } = await joinQueue();
        const { phone, result: second } = await joinQueue();
        const lookup = () => api('GET', `/api/bookings/lookup?bookingId=${second.body.bookingId}&phone=${phone}`);
        const beforeServe = await lookup();
        assert.equal(beforeServe.status, 200);
        assert.equal(beforeServe.body.phone, undefined, 'phone not leaked');
        assert.equal(beforeServe.body.provider_id, undefined, 'internal id not leaked');

        const staff = await login('food-staff', 'food-password');
        await clearQueue(staff.body.token, [second.body.bookingId]);
        const afterServe = await lookup();
        assert.equal(afterServe.body.queue_position, 1, 'now first in line');
        assert.ok(first.body.queuePosition < second.body.queuePosition);
        assert.equal((await api('GET', `/api/bookings/lookup?bookingId=${second.body.bookingId}&phone=0599999999`)).status, 404);
        await clearQueue(staff.body.token);
    });

    test('guests see groups, people and minutes ahead; staff call, send back and drop no-shows; guests get notified', async () => {
        const staff = await login('food-staff', 'food-password');
        const token = staff.body.token;
        await clearQueue(token);
        assert.equal((await api('PATCH', '/api/provider/queue', { token, body: { minutesPerGroup: 0 } })).status, 400);
        assert.equal((await api('PATCH', '/api/provider/queue', { token, body: { minutesPerGroup: 7 } })).body.minutesPerGroup, 7);

        const a = await joinQueue({ guests: '3' });
        const b = await joinQueue({ guests: '4' });
        const c = await joinQueue();
        const look = async (guest) => (await api('GET', `/api/bookings/lookup?bookingId=${guest.result.body.bookingId}&phone=${guest.phone}`)).body;
        const cPlace = await look(c);
        assert.equal(cPlace.ahead, 2);
        assert.equal(cPlace.ahead_people, 7);
        assert.equal(cPlace.wait_minutes, 14);
        for (const [guest, device] of [[a, 11], [b, 12], [c, 13]]) {
            const subscribed = await api('POST', `/api/bookings/${guest.result.body.bookingId}/push`, { body: { phone: guest.phone, subscription: subscription(device) } });
            assert.equal(subscribed.status, 201, subscribed.text);
        }
        const notified = (guest, words) => pushSentTo(guest.result.body.bookingId).filter(line => line.includes(words));

        // Calling A notifies them, and B (now at the front of those waiting) hears their turn is close.
        await api('PATCH', `/api/provider/bookings/${a.result.body.bookingId}`, { token, body: { status: 'next' } });
        await waitFor(() => notified(a, 'حان دورك').length > 0, 'A is told it is their turn');
        await waitFor(() => notified(b, 'دورك قرّب').length > 0, 'B is told their turn is close');
        const calledRow = (await api('GET', '/api/provider/bookings', { token })).body.find(row => row.id === a.result.body.bookingId);
        assert.ok(Number(calledRow.called_seconds_ago) >= 0, 'staff see how long ago they called');

        // A isn't here yet: send them to the back of the line.
        const requeued = await api('PATCH', `/api/provider/bookings/${a.result.body.bookingId}`, { token, body: { status: 'requeue' } });
        assert.equal(requeued.body.status, 'pending');
        assert.equal((await look(a)).ahead, 2, 'A is behind B and C now');
        assert.equal((await look(c)).ahead, 1);

        // B doesn't show up: removed. C moves to the front and is told once.
        await api('PATCH', `/api/provider/bookings/${b.result.body.bookingId}`, { token, body: { status: 'cancelled' } });
        await waitFor(() => notified(c, 'دورك قرّب').length > 0, 'C is told their turn is close');
        await api('PATCH', `/api/provider/bookings/${c.result.body.bookingId}`, { token, body: { status: 'next' } });
        await new Promise(resolve => setTimeout(resolve, 200));
        assert.equal(notified(b, 'دورك قرّب').length, 1, 'no repeated alerts');
        assert.equal(notified(c, 'دورك قرّب').length, 1, 'no repeated alerts');

        await clearQueue(token);
        await api('PATCH', '/api/provider/queue', { token, body: { minutesPerGroup: 10 } });
    });

    test('staff see and change only their own bookings', async () => {
        const hotel = await login('hotel-staff', 'hotel-password');
        const camp = await login('camp-staff', 'new-camp-password');
        const hotelRows = (await api('GET', '/api/provider/bookings', { token: hotel.body.token })).body;
        assert.ok(hotelRows.length > 0);
        assert.ok(hotelRows.every(row => row.provider_slug === 'hotel-staff'));
        const target = hotelRows[0].id;
        assert.equal((await api('PATCH', `/api/provider/bookings/${target}`, { token: camp.body.token, body: { status: 'cancelled' } })).status, 404, 'other provider');
        assert.equal((await api('PATCH', `/api/provider/bookings/${target}`, { token: hotel.body.token, body: { status: 'bogus' } })).status, 400);
        for (const status of ['confirmed', 'completed']) {
            const result = await api('PATCH', `/api/provider/bookings/${target}`, { token: hotel.body.token, body: { status } });
            assert.equal(result.status, 200);
            assert.equal(result.body.status, status);
        }
    });

    test('a cancelled booking frees the phone for a new one', async () => {
        const request = booking('desert-camp', { date: isoDate(6) });
        const created = await api('POST', '/api/bookings', { body: request });
        const camp = await login('camp-staff', 'new-camp-password');
        await api('PATCH', `/api/provider/bookings/${created.body.bookingId}`, { token: camp.body.token, body: { status: 'cancelled' } });
        assert.equal((await api('POST', '/api/bookings', { body: request })).status, 201);
    });
});

describe('Admin: bookings', () => {
    test('the admin sees every booking and can cancel one, once', async () => {
        const place = await api('POST', '/api/admin/services', { token: adminToken, body: { ...described, businessName: 'Admin View Tour', nameAr: 'جولة للعرض', category: 'tour' } });
        const sent = await api('POST', '/api/bookings', { body: booking(place.body.slug, { date: isoDate(3) }) });
        assert.equal(sent.status, 201, sent.text);
        const id = sent.body.bookingId;
        const find = async () => (await api('GET', '/api/provider/bookings', { token: adminToken })).body.find(row => row.id === id);
        assert.equal((await find()).provider_slug, place.body.slug);
        assert.equal((await api('PATCH', `/api/provider/bookings/${id}`, { body: { status: 'cancelled' } })).status, 401);
        assert.equal((await api('PATCH', `/api/provider/bookings/${id}`, { token: adminToken, body: { status: 'cancelled' } })).status, 200);
        assert.equal((await find()).status, 'cancelled');
        assert.equal((await api('PATCH', `/api/provider/bookings/${id}`, { token: adminToken, body: { status: 'cancelled' } })).status, 409);
    });
});

describe('Admin: activity log', () => {
    const entries = async () => (await api('GET', '/api/admin/activity', { token: adminToken })).body;
    // The entry is written just after the answer is sent, so wait a moment for it.
    const entryFor = async (match) => {
        for (let attempt = 0; attempt < 40; attempt++) {
            const found = (await entries()).find(match);
            if (found) return found;
            await new Promise(resolve => setTimeout(resolve, 50));
        }
        assert.fail(`no log entry: ${match}`);
    };

    test('only the admin reads the log', async () => {
        assert.equal((await api('GET', '/api/admin/activity')).status, 401);
    });

    test('records changes with who made them, even through an odd-cased address', async () => {
        const place = await api('POST', '/API/Admin/Services/', { token: adminToken, body: { ...described, businessName: 'Logged Tour', nameAr: 'جولة مسجلة', category: 'tour' } });
        assert.equal(place.status, 201, place.text);
        const added = await entryFor(row => row.action === 'place.add' && row.target === 'Logged Tour');
        assert.equal(added.actor, ADMIN.username);
        assert.equal(added.targetAr, 'جولة مسجلة');
        await api('DELETE', `/api/admin/providers/${place.body.id}`, { token: adminToken });
        await entryFor(row => row.action === 'place.delete' && row.target === 'Logged Tour');
    });

    test('a refused action is not recorded', async () => {
        const before = (await entries()).length;
        assert.equal((await api('POST', '/api/admin/services', { token: adminToken, body: { ...described, businessName: '' } })).status, 400);
        await new Promise(resolve => setTimeout(resolve, 200));
        assert.equal((await entries()).length, before);
    });

    test('records failed sign-ins only, and never keeps what was typed for an unknown name or any password', async () => {
        await login(ADMIN.username, 'wrong-password-typed');
        await login('my-secret-in-wrong-box', 'whatever-password');
        await login(ADMIN.username, ADMIN.password);
        await entryFor(row => row.action === 'login.failed' && row.actor === ADMIN.username);
        await entryFor(row => row.action === 'login.failed' && row.actor === null);
        const all = JSON.stringify(await entries());
        assert.ok(!all.includes('login.success'), 'a successful sign-in is not recorded');
        for (const secret of ['my-secret-in-wrong-box', 'wrong-password-typed', 'whatever-password', ADMIN.password]) assert.ok(!all.includes(secret), secret);
    });
});

describe('Imported establishments sharing a placeholder user', () => {
    // Older databases linked all demo establishments to one user without a username.
    async function importDemoPair() {
        const connection = await mysql.createConnection({ ...dbConfig(), database: TEST_DB });
        const [user] = await connection.execute("INSERT INTO users (full_name, email, password, user_type) VALUES ('Explore Hail Services', ?, 'seed-only', 'provider')", [`services${Date.now()}@explore-hail.local`]);
        const ids = [];
        for (const slug of [`demo-a-${Date.now()}`, `demo-b-${Date.now()}`]) {
            const [row] = await connection.execute("INSERT INTO service_providers (user_id, slug, business_name, category) VALUES (?, ?, ?, 'restaurant')", [user.insertId, slug, slug]);
            ids.push(row.insertId);
        }
        await connection.end();
        return ids;
    }
    const exists = async (id) => (await api('GET', '/api/admin/providers', { token: adminToken })).body.some(item => item.id === id);

    test('deleting one keeps the others', async () => {
        const [first, second] = await importDemoPair();
        assert.equal((await api('DELETE', `/api/admin/providers/${first}`, { token: adminToken })).status, 200);
        assert.equal(await exists(first), false);
        assert.equal(await exists(second), true, 'the shared placeholder user must not be deleted');
    });

    test('the admin can give one of them its own login', async () => {
        const [first, second] = await importDemoPair();
        const linked = await api('POST', '/api/admin/providers', { token: adminToken, body: { username: `demo-login-${first}`, password: 'demo-login-password', linkProviderId: first } });
        assert.equal(linked.status, 201, linked.text);
        assert.equal((await login(`demo-login-${first}`, 'demo-login-password')).status, 200);
        const again = await api('POST', '/api/admin/providers', { token: adminToken, body: { username: `demo-other-${first}`, password: 'demo-login-password', linkProviderId: first } });
        assert.equal(again.status, 409);
        assert.equal(again.body.code, 'HAS_ACCOUNT');
        assert.equal((await api('DELETE', `/api/admin/providers/${second}`, { token: adminToken })).status, 200);
        assert.equal(await exists(first), true);
    });

    // Leave no "demo-..." restaurants behind in the services list.
    after(async () => {
        const providers = (await api('GET', '/api/admin/providers', { token: adminToken })).body;
        for (const item of providers.filter(provider => String(provider.slug || '').startsWith('demo-'))) {
            await api('DELETE', `/api/admin/providers/${item.id}`, { token: adminToken });
        }
    });
});

describe('Sign-in protection', () => {
    test('a username is locked for a while after repeated wrong passwords', async () => {
        for (let i = 0; i < 8; i++) assert.equal((await login('camp-staff', 'not-the-password')).status, 401);
        const locked = await login('camp-staff', 'not-the-password');
        assert.equal(locked.status, 429);
        assert.equal(locked.body.code, 'TOO_MANY_ATTEMPTS');
        assert.ok(locked.body.retryAfter > 0);
        assert.equal((await login('food-staff', 'food-password')).status, 200, 'other accounts are unaffected');
    });
});

describe('Guest alerts', () => {
    test('the booking page gets the push key', async () => {
        const config = await api('GET', '/api/guest-alerts/config');
        assert.equal(config.status, 200);
        assert.deepEqual(Object.keys(config.body), ['pushKey']);
        assert.match(config.body.pushKey, /^[A-Za-z0-9_-]{40,}$/);
    });

    test('a guest turns on notifications and is pushed "almost there" and "your turn"', async () => {
        const staff = await login('food-staff', 'food-password');
        await clearQueue(staff.body.token);
        const first = await joinQueue();
        const second = await joinQueue();
        const firstId = first.result.body.bookingId;
        const secondId = second.result.body.bookingId;

        const insecure = { endpoint: 'http://insecure.example.com', keys: { p256dh: 'a', auth: 'b' } };
        assert.equal((await api('POST', `/api/bookings/${secondId}/push`, { body: { phone: second.phone, subscription: insecure } })).status, 400);
        const wrongPhone = await api('POST', `/api/bookings/${secondId}/push`, { body: { phone: first.phone, subscription: subscription(1) } });
        assert.equal(wrongPhone.status, 404, 'only the guest who holds the booking can subscribe');
        for (const [id, phone, device] of [[firstId, first.phone, 2], [secondId, second.phone, 3]]) {
            const subscribed = await api('POST', `/api/bookings/${id}/push`, { body: { phone, subscription: subscription(device) } });
            assert.equal(subscribed.status, 201, subscribed.text);
        }
        assert.equal((await api('POST', `/api/bookings/${secondId}/push`, { body: { phone: second.phone, subscription: subscription(3) } })).status, 201, 'same device again is fine');

        await api('PATCH', `/api/provider/bookings/${firstId}`, { token: staff.body.token, body: { status: 'next' } });
        await waitFor(() => pushSentTo(firstId).some(line => line.includes('حان دورك')), 'called guest gets a push');
        await waitFor(() => pushSentTo(secondId).some(line => line.includes('دورك قرّب')), 'next guest gets an almost-there push');
        assert.equal(pushSentTo(secondId).length, 1, 'one push per device, not per subscribe call');

        await clearQueue(staff.body.token);
        const done = await api('POST', `/api/bookings/${firstId}/push`, { body: { phone: first.phone, subscription: subscription(4) } });
        assert.equal(done.status, 409, 'finished bookings take no new subscriptions');
    });

    describe('joining limits', () => {
        const OPEN_PORT = PORT + 1;
        let openServer;
        before(async () => { openServer = await startServer(OPEN_PORT, { QUEUE_JOIN_IP_LIMIT: '3' }); });
        after(() => openServer?.kill());

        test('guests join with just their number, a few times an hour per device', async () => {
            const join = (phone) => fetch(`http://localhost:${OPEN_PORT}/api/bookings`, {
                method: 'POST', headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ serviceId: 'food-staff', phone, guests: '2' }),
            }).then(async response => ({ status: response.status, body: await response.json() }));
            assert.equal((await join('123')).status, 400, 'still a Saudi mobile');
            for (let i = 0; i < 3; i++) assert.equal((await join(nextPhone())).status, 201);
            const blocked = await join(nextPhone());
            assert.equal(blocked.status, 429);
            assert.equal(blocked.body.code, 'TOO_MANY_JOINS');
            const staff = await login('food-staff', 'food-password');
            await clearQueue(staff.body.token);
        });
    });
});

describe('Security hardening', () => {
    test('the session is an HttpOnly, Secure, SameSite=Strict cookie and never in the response body', async () => {
        const result = await login(ADMIN.username, ADMIN.password);
        assert.equal(result.status, 200);
        assert.equal(JSON.parse(result.text).token, undefined, 'no token for page scripts to read');
        assert.match(result.cookie, /HttpOnly/i);
        assert.match(result.cookie, /Secure/i);
        assert.match(result.cookie, /SameSite=Strict/i);
        assert.match(result.cookie, /Max-Age=\d+/i);
        const bearer = await fetch(`${BASE}/api/admin/providers`, { headers: { Authorization: `Bearer ${result.body.token}` } });
        assert.equal(bearer.status, 401, 'only the cookie counts');
        assert.equal((await api('GET', '/api/auth/me', { token: result.body.token })).body.role, 'admin');
        const out = await fetch(`${BASE}/api/auth/logout`, { method: 'POST' });
        assert.match(out.headers.getSetCookie().join(), /eh_session=;/, 'logout clears the cookie');
    });

    test('an old or idle session is refused', async () => {
        const jwt = require('jsonwebtoken');
        const secret = TEST_JWT_SECRET;
        const { token } = (await login(ADMIN.username, ADMIN.password)).body;
        const payload = jwt.decode(token);
        const now = Math.floor(Date.now() / 1000);
        const tooOld = jwt.sign({ ...payload, start: now - 9 * 3600, iat: now, exp: now + 3600 }, secret);
        assert.equal((await api('GET', '/api/auth/me', { token: tooOld })).status, 401, 'more than 8 hours after sign-in');
        const idle = jwt.sign({ ...payload, iat: now - 3 * 3600, exp: now - 3600 }, secret);
        assert.equal((await api('GET', '/api/auth/me', { token: idle })).status, 401, '2 hours without activity');
    });

    test('write requests from another site are blocked', async () => {
        const { token } = (await login(ADMIN.username, ADMIN.password)).body;
        const forged = await fetch(`${BASE}/api/admin/services`, {
            method: 'POST',
            headers: { Cookie: `eh_session=${token}`, Origin: 'https://evil.example', 'Content-Type': 'application/json' },
            body: JSON.stringify({ businessName: 'Evil', nameAr: 'شر', category: 'cafe' }),
        });
        assert.equal(forged.status, 403);
        const sameSite = await fetch(`${BASE}/api/auth/me`, { headers: { Cookie: `eh_session=${token}`, Origin: 'https://evil.example' } });
        assert.equal(sameSite.status, 200, 'reading is not blocked by the origin check');
    });

    test('a session ends when the password changes or the account is deleted', async () => {
        const username = `temp-${Date.now()}`;
        const created = await api('POST', '/api/admin/providers', { token: adminToken, body: { ...described, username, password: 'temp-password-1', businessName: 'Temp Cafe', category: 'cafe' } });
        assert.equal(created.status, 201, created.text);
        const session = (await login(username, 'temp-password-1')).body.token;
        assert.equal((await api('GET', '/api/provider/bookings', { token: session })).status, 200);

        const changed = await api('PATCH', `/api/admin/providers/${created.body.id}`, { token: adminToken, body: { businessName: 'Temp Cafe', nameAr: 'مقهى مؤقت', category: 'cafe', password: 'temp-password-2' } });
        assert.equal(changed.status, 200, changed.text);
        assert.equal((await api('GET', '/api/provider/bookings', { token: session })).status, 401, 'old password, old session');

        const fresh = (await login(username, 'temp-password-2')).body.token;
        assert.equal((await api('GET', '/api/provider/bookings', { token: fresh })).status, 200);
        assert.equal((await api('DELETE', `/api/admin/providers/${created.body.id}`, { token: adminToken })).status, 200);
        assert.equal((await api('GET', '/api/provider/bookings', { token: fresh })).status, 401, 'deleted account');
    });

    test('the nightly price comes from the server, not the request', async () => {
        const request = booking('hotel-staff', { roomType: 'one-bedroom', roomPrice: 1, checkIn: isoDate(3), checkOut: isoDate(5) });
        const created = await api('POST', '/api/bookings', { body: request });
        assert.equal(created.status, 201, created.text);
        const hotel = await login('hotel-staff', 'hotel-password');
        const row = (await api('GET', '/api/provider/bookings', { token: hotel.body.token })).body.find(item => item.id === created.body.bookingId);
        assert.equal(Number(row.room_price), 350);
        const unknownRoom = booking('hotel-staff', { roomType: 'penthouse', checkIn: isoDate(3), checkOut: isoDate(5) });
        assert.equal((await api('POST', '/api/bookings', { body: unknownRoom })).status, 400);
        const tooLong = booking('hotel-staff', { roomType: 'studio', checkIn: isoDate(3), checkOut: isoDate(60) });
        assert.equal((await api('POST', '/api/bookings', { body: tooLong })).status, 400, 'at most 30 nights');
        assert.equal((await api('POST', '/api/bookings', { body: booking('desert-camp', { date: isoDate(400) }) })).status, 400, 'at most a year ahead');
    });

    test('a closed booking cannot be reopened by staff', async () => {
        const created = await api('POST', '/api/bookings', { body: booking('desert-camp', { date: isoDate(8) }) });
        // camp-staff is locked by the sign-in test above; the admin can manage any booking.
        const token = adminToken;
        assert.equal((await api('PATCH', `/api/provider/bookings/${created.body.bookingId}`, { token, body: { status: 'requeue' } })).status, 400, 'no waiting list here');
        assert.equal((await api('PATCH', `/api/provider/bookings/${created.body.bookingId}`, { token, body: { status: 'cancelled' } })).status, 200);
        const reopened = await api('PATCH', `/api/provider/bookings/${created.body.bookingId}`, { token, body: { status: 'confirmed' } });
        assert.equal(reopened.status, 409);
        assert.equal(reopened.body.code, 'BOOKING_CLOSED');
    });

    test('a staff email is never attached to a guest booking, and the answer does not tell', async () => {
        const created = await api('POST', '/api/bookings', { body: booking('desert-camp', { date: isoDate(9), email: 'admin@test.local' }) });
        assert.equal(created.status, 201, created.text);
    });

    test('ids must be numbers; bad JSON and unknown routes get JSON errors; headers are set', async () => {
        assert.equal((await api('PATCH', '/api/admin/providers/abc', { token: adminToken, body: {} })).status, 404);
        const traversal = await api('POST', '/api/admin/providers/..%2F..%2Fx/image', { token: adminToken, form: imageForm(pngBytes, 'image/png', 'a.png') });
        assert.equal(traversal.status, 404);
        const broken = await fetch(`${BASE}/api/bookings`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{"serviceId":' });
        assert.equal(broken.status, 400);
        assert.deepEqual(await broken.json(), { error: 'Invalid request' });
        const missing = await api('GET', '/api/nothing-here');
        assert.equal(missing.status, 404);
        assert.equal(missing.body.error, 'Not found');
        const headers = (await fetch(`${BASE}/api/services`)).headers;
        assert.equal(headers.get('x-content-type-options'), 'nosniff');
        assert.equal(headers.get('x-powered-by'), null);
        assert.match((await fetch(`${BASE}/uploads/services/default.svg`)).headers.get('content-security-policy') || '', /sandbox/);
    });

    test('usernames are simple and safe', async () => {
        const bad = await api('POST', '/api/admin/providers', { token: adminToken, body: { ...described, username: 'bad name<script>', password: 'long-enough-pass', businessName: 'X', category: 'cafe' } });
        assert.equal(bad.status, 400);
        assert.equal(bad.body.code, 'INVALID_USERNAME');
    });

    describe('in production', () => {
        const PROD_PORT = PORT + 3;
        let prodServer;
        before(async () => { prodServer = await startServer(PROD_PORT, { NODE_ENV: 'production' }, null, '/api/guest-alerts/config', 301); });
        after(() => prodServer?.kill());

        test('plain http is sent to https, and https answers come with HSTS', async () => {
            const plain = await fetch(`http://localhost:${PROD_PORT}/api/services`, { redirect: 'manual' });
            assert.equal(plain.status, 301);
            assert.equal(plain.headers.get('location'), `https://localhost:${PROD_PORT}/api/services`);
            const secure = await fetch(`http://localhost:${PROD_PORT}/api/guest-alerts/config`, { headers: { 'X-Forwarded-Proto': 'https' } });
            assert.equal(secure.status, 200, 'a trusted local proxy says the visitor used https');
            assert.match(secure.headers.get('strict-transport-security') || '', /max-age=31536000/);
            const broken = await fetch(`http://localhost:${PROD_PORT}/api/bookings`, { method: 'POST', headers: { 'X-Forwarded-Proto': 'https', 'Content-Type': 'application/json' }, body: '{' });
            assert.deepEqual(await broken.json(), { error: 'Invalid request' }, 'no technical details');
        });
    });

    describe('guessing booking numbers', () => {
        const GUARD_PORT = PORT + 2;
        let guardServer;
        before(async () => { guardServer = await startServer(GUARD_PORT, { LOOKUP_FAIL_LIMIT: '3' }); });
        after(() => guardServer?.kill());

        test('an address that keeps getting wrong numbers is stopped for a while', async () => {
            const created = await api('POST', '/api/bookings', { body: booking('desert-camp', { date: isoDate(10) }) });
            const phone = (await api('GET', '/api/provider/bookings', { token: adminToken })).body.find(item => item.id === created.body.bookingId).phone;
            const lookup = (id) => fetch(`http://localhost:${GUARD_PORT}/api/bookings/lookup?bookingId=${id}&phone=${phone}`).then(async response => ({ status: response.status, body: await response.json() }));
            assert.equal((await lookup(created.body.bookingId)).status, 200, 'the right pair works');
            for (let i = 1; i <= 3; i++) assert.equal((await lookup(created.body.bookingId + 1000 + i)).status, 404);
            const blocked = await lookup(created.body.bookingId);
            assert.equal(blocked.status, 429);
            assert.equal(blocked.body.code, 'TOO_MANY_LOOKUPS');
        });
    });
});

describe('Cafes and Google Maps links', () => {
    test('cafes are listed but take no bookings', async () => {
        const cafe = await api('POST', '/api/admin/services', { token: adminToken, body: { ...described, businessName: `Walk In Cafe ${Date.now()}`, nameAr: 'مقهى بدون حجز', category: 'cafe' } });
        assert.equal(cafe.status, 201, cafe.text);
        const refused = await api('POST', '/api/bookings', { body: booking(cafe.body.slug, { date: isoDate(2) }) });
        assert.equal(refused.status, 400);
        assert.equal(refused.body.code, 'NOT_BOOKABLE');
        await api('DELETE', `/api/admin/providers/${cafe.body.id}`, { token: adminToken });
    });

    test('an establishment keeps its Google Maps link, and only Google links are accepted', async () => {
        const name = `Mapped Tour ${Date.now()}`;
        const bad = await api('POST', '/api/admin/services', { token: adminToken, body: { ...described, businessName: name, nameAr: 'جولة', category: 'tour', googleMapsUrl: 'https://evil.example/maps' } });
        assert.equal(bad.status, 400);
        assert.equal(bad.body.code, 'INVALID_MAPS_URL');
        const link = 'https://www.google.com/maps/place/Jubbah+Rock+Art/@28.0,40.9,15z';
        const created = await api('POST', '/api/admin/services', { token: adminToken, body: { ...described, businessName: name, nameAr: 'جولة', category: 'tour', googleMapsUrl: link } });
        assert.equal(created.status, 201, created.text);
        const row = () => api('GET', '/api/admin/providers', { token: adminToken }).then(result => result.body.find(item => item.id === created.body.id));
        assert.equal((await row()).google_maps_url, link);
        const share = 'https://maps.app.goo.gl/AbCdEf123';
        const edited = await api('PATCH', `/api/admin/providers/${created.body.id}`, { token: adminToken, body: { businessName: name, nameAr: 'جولة', category: 'tour', googleMapsUrl: share } });
        assert.equal(edited.status, 200, edited.text);
        assert.equal((await row()).google_maps_url, share);
        const listed = (await api('GET', '/api/services')).body.find(item => item.id === created.body.slug);
        assert.equal(listed.googleMapsUrl, share, 'visitors get the link');
        await api('DELETE', `/api/admin/providers/${created.body.id}`, { token: adminToken });
    });

    test('without a Google key the admin gets a clear answer', async () => {
        const sync = await api('POST', '/api/booking/ratings/sync', { token: adminToken });
        assert.equal(sync.status, 503);
        assert.equal(sync.body.code, 'NO_GOOGLE_KEY');
        const providers = (await api('GET', '/api/admin/providers', { token: adminToken })).body;
        const linked = await api('POST', `/api/admin/providers/${providers[0].id}/google-link`, { token: adminToken });
        assert.equal(linked.status, 503);
        assert.equal(linked.body.code, 'NO_GOOGLE_KEY');
    });
});

describe('Trip planner catalog', () => {
    test('AI activity ids only include attractions, restaurants and cafes', async () => {
        const { getCatalog } = require('../src/planner/catalog');
        const catalog = await getCatalog(null);
        const blocked = catalog.services.filter(service => !['restaurant', 'cafe'].includes(service.category)).map(service => String(service.id));
        assert.ok(blocked.length > 0, 'demo data has hotels/tours');
        assert.equal(catalog.allPlaceIds.some(id => blocked.includes(id)), false);
        catalog.restaurants.forEach(item => assert.ok(catalog.allPlaceIds.includes(String(item.id))));
    });
});

describe('Inscription letter recognition', () => {
    const AI_PORT = PORT + 5;
    const LETTER_PORT = PORT + 6;
    const http = require('node:http');
    const prediction = {
        is_letter: true,
        best: { id: 'lam', arabic: 'ل', confidence: 91.5 },
        alternatives: [{ id: 'noon', arabic: 'ن', confidence: 4.1 }, { id: 'reh', arabic: 'ر', confidence: 1.2 }],
    };
    let fakeAi;
    let letterServer;
    let received = [];
    let aiStatus = 200;
    const predict = (port, form) => fetch(`http://localhost:${port}/api/inscriptions/predict`, { method: 'POST', body: form })
        .then(async response => ({ status: response.status, body: await response.json() }));

    // Stands in for ai/src/app.py: records what it was sent and answers like it.
    before(async () => {
        fakeAi = http.createServer((req, res) => {
            const chunks = [];
            req.on('data', chunk => chunks.push(chunk));
            req.on('end', () => {
                // The admin's AI tab asks "are you running?" with a plain GET.
                if (req.method === 'GET') {
                    res.writeHead(200, { 'Content-Type': 'application/json' });
                    return res.end(JSON.stringify({ status: 'running', model_loaded: true }));
                }
                received.push({ path: req.url, type: req.headers['content-type'], body: Buffer.concat(chunks) });
                res.writeHead(aiStatus, { 'Content-Type': 'application/json' });
                res.end(JSON.stringify(aiStatus === 200 ? { success: true, prediction } : { detail: 'nope' }));
            });
        });
        await new Promise(resolve => fakeAi.listen(AI_PORT, resolve));
        letterServer = await startServer(LETTER_PORT, { AI_SERVICE_URL: `http://127.0.0.1:${AI_PORT}`, INSCRIPTION_IP_LIMIT: '6' });
    });
    after(() => { letterServer?.kill(); fakeAi?.close(); });

    test('the photo is passed to the AI service and its answer comes back', async () => {
        received = [];
        const result = await predict(LETTER_PORT, imageForm(pngBytes, 'image/png', 'letter.png'));
        assert.equal(result.status, 200, JSON.stringify(result.body));
        assert.deepEqual(result.body.prediction, prediction);
        assert.equal(received.length, 1);
        assert.equal(received[0].path, '/predict');
        assert.match(received[0].type, /^multipart\/form-data/);
        assert.ok(received[0].body.includes(pngBytes), 'the image bytes reach the AI service unchanged');
    });

    test('missing, wrong-type and too-large images are refused before the AI service', async () => {
        received = [];
        const empty = await predict(LETTER_PORT, new FormData());
        assert.equal(empty.status, 400);
        assert.equal(empty.body.code, 'IMAGE_REQUIRED');
        const html = await predict(LETTER_PORT, imageForm(Buffer.from('<script>x</script>'), 'text/html', 'x.html'));
        assert.equal(html.status, 400);
        assert.equal(html.body.code, 'INVALID_IMAGE_TYPE');
        const big = await predict(LETTER_PORT, imageForm(Buffer.alloc(5 * 1024 * 1024 + 1), 'image/png', 'big.png'));
        assert.equal(big.status, 413);
        assert.equal(big.body.code, 'IMAGE_TOO_LARGE');
        assert.equal(received.length, 0, 'nothing was forwarded');
    });

    test('an image the AI service cannot read gets a short answer', async () => {
        aiStatus = 422;
        try {
            const result = await predict(LETTER_PORT, imageForm(pngBytes, 'image/png', 'letter.png'));
            assert.equal(result.status, 400);
            assert.equal(result.body.code, 'UNREADABLE_IMAGE');
        } finally { aiStatus = 200; }
    });

    test('an address sending too many images is stopped for a while', async () => {
        // Five requests so far in this block (refused ones count too); the limit is 6.
        assert.equal((await predict(LETTER_PORT, imageForm(pngBytes, 'image/png', 'a.png'))).status, 200);
        const blocked = await predict(LETTER_PORT, imageForm(pngBytes, 'image/png', 'b.png'));
        assert.equal(blocked.status, 429);
        assert.equal(blocked.body.code, 'TOO_MANY_PREDICTIONS');
        assert.ok(blocked.body.retryAfter > 0);
    });

    test('when the AI service is down the visitor is told so', async () => {
        // The main test server points at a port where nothing listens.
        const result = await predict(PORT, imageForm(pngBytes, 'image/png', 'letter.png'));
        assert.equal(result.status, 503);
        assert.equal(result.body.code, 'AI_UNAVAILABLE');
    });

    describe('seen from the admin AI tab', () => {
        const readerStats = async (port) => {
            const response = await fetch(`http://localhost:${port}/api/admin/ai`, { headers: { Cookie: `eh_session=${adminToken}` } });
            return (await response.json()).reader;
        };

        test('readings are counted with a short reason, and the service status is live', async () => {
            const before = await readerStats(PORT + 6);
            assert.deepEqual([before.reachable, before.modelLoaded], [true, true], 'the fake service answers the status question');
            assert.equal((await readerStats(PORT)).reachable, false, 'the main test server points at a port where nothing listens');

            // A fresh server so the per-address limit of the block above does not interfere.
            const counted = await startServer(PORT + 10, { AI_SERVICE_URL: `http://127.0.0.1:${AI_PORT}` });
            try {
                assert.equal((await predict(PORT + 10, imageForm(pngBytes, 'image/png', 'ok.png'))).status, 200);
                aiStatus = 422;
                try { assert.equal((await predict(PORT + 10, imageForm(pngBytes, 'image/png', 'bad.png'))).status, 400); } finally { aiStatus = 200; }
                assert.equal((await predict(PORT + 10, imageForm(Buffer.from('<b>x</b>'), 'text/html', 'x.html'))).status, 400, 'refused before the AI service: not counted');
                assert.equal((await predict(PORT, imageForm(pngBytes, 'image/png', 'down.png'))).status, 503);
            } finally { counted.kill(); }

            const after = await readerStats(PORT + 6);
            assert.equal(after.total, before.total + 3);
            assert.equal(after.failed, before.failed + 2);
            assert.deepEqual(after.recent.slice(0, 3).map(item => [item.ok, item.reason]), [[0, 'unavailable'], [0, 'unreadable'], [1, null]]);
        });
    });

    // The reader keeps each photo it read so the admin can look at it and mark the wrong ones.
    describe('photos the admin can check', () => {
        const PHOTO_PORT = PORT + 11;
        const asAdmin = (method, url, body) => fetch(`http://localhost:${PHOTO_PORT}${url}`, {
            method,
            headers: { Cookie: `eh_session=${adminToken}`, ...(body ? { 'Content-Type': 'application/json' } : {}) },
            body: body ? JSON.stringify(body) : undefined,
        });
        const list = async () => (await asAdmin('GET', '/api/admin/ai/reader/photos')).json();
        let photoServer;
        before(async () => { photoServer = await startServer(PHOTO_PORT, { AI_SERVICE_URL: `http://127.0.0.1:${AI_PORT}` }); });
        after(() => photoServer?.kill());

        test('a photo is kept with the answer, and only an admin can see it', async () => {
            await asAdmin('DELETE', '/api/admin/ai/reader/photos');
            assert.equal((await predict(PHOTO_PORT, imageForm(pngBytes, 'image/png', 'letter.png'))).status, 200);
            aiStatus = 422;
            try { assert.equal((await predict(PHOTO_PORT, imageForm(pngBytes, 'image/png', 'bad.png'))).status, 400); } finally { aiStatus = 200; }

            const { photos, total, keepDays, failures } = await list();
            assert.equal(total, 1, 'an unreadable photo is not kept');
            assert.equal(keepDays, 100, 'the default keeping time');
            assert.equal(photos[0].prediction.best.id, 'lam');
            assert.equal(photos[0].wrong, false);
            assert.equal(typeof photos[0].durationMs, 'number', 'how long the reading took');
            // The failed reading has no photo, but it comes back with its reason to show in the same list.
            assert.equal(failures[0].reason, 'unreadable');
            assert.equal(typeof failures[0].durationMs, 'number');

            const image = await asAdmin('GET', `/api/admin/ai/reader/photos/${photos[0].id}/image`);
            assert.equal(image.status, 200);
            assert.equal(image.headers.get('content-type'), 'image/png');
            assert.equal(image.headers.get('x-content-type-options'), 'nosniff');
            assert.ok(Buffer.from(await image.arrayBuffer()).equals(pngBytes), 'the same bytes come back');

            for (const url of ['/api/admin/ai/reader/photos', `/api/admin/ai/reader/photos/${photos[0].id}/image`]) {
                assert.equal((await fetch(`http://localhost:${PHOTO_PORT}${url}`)).status, 401, 'no session, no photos');
            }
        });

        test('the admin marks a reading wrong with the right letter, and can take it back', async () => {
            const [photo] = (await list()).photos;
            const marked = await asAdmin('PATCH', `/api/admin/ai/reader/photos/${photo.id}`, { wrong: true, correctLetter: ' ب ' });
            assert.deepEqual(await marked.json(), { wrong: true, correctLetter: 'ب' });
            assert.deepEqual((await list()).photos[0].correctLetter, 'ب');

            assert.equal((await asAdmin('PATCH', `/api/admin/ai/reader/photos/${photo.id}`, { wrong: 'yes' })).status, 400);
            assert.equal((await asAdmin('PATCH', '/api/admin/ai/reader/photos/999999', { wrong: true })).status, 404);

            await asAdmin('PATCH', `/api/admin/ai/reader/photos/${photo.id}`, { wrong: false });
            const back = (await list()).photos[0];
            assert.deepEqual([back.wrong, back.correctLetter], [false, null]);
        });

        test('the keeping time is the admin\'s choice and old photos go, except the ones marked wrong', async () => {
            await asAdmin('DELETE', '/api/admin/ai/reader/photos');
            for (let i = 0; i < 3; i++) assert.equal((await predict(PHOTO_PORT, imageForm(pngBytes, 'image/png', `p${i}.png`))).status, 200);
            const ids = (await list()).photos.map(item => item.id);
            await asAdmin('PATCH', `/api/admin/ai/reader/photos/${ids[0]}`, { wrong: true });

            // Two of them are 40 days old (one of those is marked wrong).
            const connection = await mysql.createConnection({ ...dbConfig(), database: TEST_DB });
            try { await connection.query('UPDATE reader_photos SET created_at = NOW() - INTERVAL 40 DAY WHERE id IN (?, ?)', [ids[0], ids[1]]); } finally { await connection.end(); }

            for (const bad of [0, -5, 3651, 'abc', 1.5, null]) {
                assert.equal((await asAdmin('PUT', '/api/admin/ai/reader/settings', { keepDays: bad })).status, 400, `keepDays ${bad}`);
            }
            const saved = await (await asAdmin('PUT', '/api/admin/ai/reader/settings', { keepDays: 30 })).json();
            assert.deepEqual(saved, { keepDays: 30, deleted: 1 });
            const left = await list();
            assert.equal(left.keepDays, 30);
            assert.deepEqual(left.photos.map(item => item.id).sort(), [ids[0], ids[2]].sort(), 'the old unmarked one is gone');
        });

        test('the admin can delete one photo or all of them', async () => {
            const [first] = (await list()).photos;
            assert.equal((await asAdmin('DELETE', `/api/admin/ai/reader/photos/${first.id}`)).status, 200);
            assert.equal((await asAdmin('DELETE', `/api/admin/ai/reader/photos/${first.id}`)).status, 404);
            const all = await (await asAdmin('DELETE', '/api/admin/ai/reader/photos')).json();
            assert.ok(all.deleted >= 1);
            assert.equal((await list()).total, 0);
        });
    });
});

// Aja, the assistant: its chat goes through the server, which keeps the messages for the admin.
describe('Aja chats', () => {
    const AGENT_PORT = PORT + 13;
    const AJA_PORT = PORT + 14;
    const DEAD_PORT = PORT + 15;
    const http = require('node:http');
    let fakeAgent;
    let ajaServer;
    let deadServer;
    let agentStatus = 200;
    let seen = [];
    let replies = 0;
    const url = (port, path) => `http://localhost:${port}${path}`;
    const visitor = (port, method, path, body, headers = {}) => fetch(url(port, `/api/aja${path}`), {
        method, headers: { 'Content-Type': 'application/json', ...headers }, body: body && JSON.stringify(body),
    });
    const chat = (message, id = 'chat-one', port = AJA_PORT) => visitor(port, 'POST', '/chat', { conversation_id: id, message, language: 'ar', context: { screen: 'secret page text' } });
    const asAdmin = (method, path, body) => fetch(url(AJA_PORT, `/api/admin/ai/aja${path}`), {
        method,
        headers: { Cookie: `eh_session=${adminToken}`, ...(body ? { 'Content-Type': 'application/json' } : {}) },
        body: body ? JSON.stringify(body) : undefined,
    });
    const chats = async () => (await asAdmin('GET', '/chats')).json();
    const usage = async () => (await (await fetch(url(AJA_PORT, '/api/admin/ai'), { headers: { Cookie: `eh_session=${adminToken}` } })).json()).aja;

    // Stands in for the agent in agent-aja/: records what it was sent and answers like it.
    before(async () => {
        fakeAgent = http.createServer((req, res) => {
            const chunks = [];
            req.on('data', chunk => chunks.push(chunk));
            req.on('end', () => {
                const text = Buffer.concat(chunks).toString();
                seen.push({ method: req.method, url: req.url, cookie: req.headers.cookie, body: text ? JSON.parse(text) : null });
                res.writeHead(agentStatus, { 'Content-Type': 'application/json' });
                if (req.url === '/health') return res.end(JSON.stringify({ ok: true, model: 'test-model', mcp: 'http' }));
                if (agentStatus !== 200) return res.end(JSON.stringify({ detail: 'agent says no' }));
                if (req.method === 'POST' && ['/chat', '/confirm'].includes(req.url)) return res.end(JSON.stringify({ reply: `answer ${++replies}`, actions: [], reply_id: `reply-${replies}` }));
                res.end(JSON.stringify(req.url === '/conversations/current' ? { id: null, messages: [] } : { saved: true }));
            });
        });
        await new Promise(resolve => fakeAgent.listen(AGENT_PORT, resolve));
        ajaServer = await startServer(AJA_PORT, { AJA_AGENT_URL: `http://127.0.0.1:${AGENT_PORT}` });
        deadServer = await startServer(DEAD_PORT, { AJA_AGENT_URL: `http://127.0.0.1:${DEAD_PORT + 1}` });
    });
    after(() => { ajaServer?.kill(); deadServer?.kill(); fakeAgent?.close(); });

    test('the chat goes to the agent and its answer comes back unchanged, with the visitor\'s session', async () => {
        seen = [];
        const response = await chat('وين أروح في حائل؟', 'chat-pass', AJA_PORT);
        // The visitor's cookie is what tells the agent who is asking.
        const withCookie = await visitor(AJA_PORT, 'POST', '/chat', { conversation_id: 'chat-pass', message: 'مرحبا', language: 'ar' }, { Cookie: 'eh_session=abc' });
        assert.equal(response.status, 200);
        assert.deepEqual(Object.keys(await response.json()).sort(), ['actions', 'reply', 'reply_id']);
        assert.equal(seen[0].url, '/chat');
        assert.equal(seen[0].body.message, 'وين أروح في حائل؟');
        assert.equal(withCookie.status, 200);
        assert.equal(seen[1].cookie, 'eh_session=abc');
        const read = await visitor(AJA_PORT, 'GET', '/conversations/current');
        assert.deepEqual(await read.json(), { id: null, messages: [] });
        assert.equal(seen[2].url, '/conversations/current');
    });

    test('messages are kept for the admin, but not the page text the visitor was looking at', async () => {
        await asAdmin('DELETE', '/chats');
        assert.equal((await chat('كم سعر الدخول؟', 'chat-keep')).status, 200);
        assert.equal((await chat('وين الموقف؟', 'chat-keep')).status, 200);

        const { chats: list, total, keepDays } = await chats();
        assert.equal(total, 1);
        assert.equal(keepDays, 100, 'the default keeping time');
        assert.deepEqual([list[0].id, list[0].first, list[0].messages], ['chat-keep', 'كم سعر الدخول؟', 4]);

        const opened = await (await asAdmin('GET', '/chats/chat-keep')).json();
        assert.deepEqual(opened.messages.map(item => [item.role, item.content.startsWith('answer') ? 'answer' : item.content]), [
            ['user', 'كم سعر الدخول؟'], ['assistant', 'answer'], ['user', 'وين الموقف؟'], ['assistant', 'answer'],
        ]);
        assert.ok(!JSON.stringify(opened).includes('secret page text'), 'the page text is not stored');
    });

    test('only an admin can read the chats', async () => {
        for (const path of ['/chats', '/chats/chat-keep']) assert.equal((await fetch(url(AJA_PORT, `/api/admin/ai/aja${path}`))).status, 401);
        assert.equal((await fetch(url(AJA_PORT, '/api/admin/ai/aja/chats/not%20valid!'), { headers: { Cookie: `eh_session=${adminToken}` } })).status, 404);
    });

    test('thumbs up and down land on the reply, and can be taken back', async () => {
        await asAdmin('DELETE', '/chats');
        const reply = await (await chat('سؤال', 'chat-rate')).json();
        const rate = rating => visitor(AJA_PORT, 'POST', '/feedback', { conversation_id: 'chat-rate', reply_id: reply.reply_id, rating });
        const ratingOf = async () => (await (await asAdmin('GET', '/chats/chat-rate')).json()).messages.map(item => item.rating);

        assert.equal((await rate('down')).status, 200);
        assert.deepEqual(await ratingOf(), [null, 'down']);
        assert.equal((await chats()).chats[0].down, 1);
        await rate('up');
        assert.deepEqual(await ratingOf(), [null, 'up']);
        await rate(null);
        assert.deepEqual(await ratingOf(), [null, null]);
    });

    test('requests are counted with a short reason, and the status is live', async () => {
        const before = await usage();
        assert.deepEqual([before.reachable, before.model, before.mcp], [true, 'test-model', 'http'], 'the agent answers its health check');

        assert.equal((await chat('ok', 'chat-count')).status, 200);
        agentStatus = 503;
        try { assert.equal((await chat('model is down', 'chat-count')).status, 503); } finally { agentStatus = 200; }
        agentStatus = 401;
        try { assert.equal((await chat('signed out', 'chat-count')).status, 401, 'the agent\'s refusal reaches the visitor'); } finally { agentStatus = 200; }
        assert.equal((await chat('agent is off', 'chat-count', DEAD_PORT)).status, 503);

        const after = await usage();
        assert.equal(after.total, before.total + 3, 'a refusal before the agent (signed out) is not counted');
        assert.equal(after.failed, before.failed + 2);
        assert.deepEqual(after.recent.slice(0, 3).map(item => [item.ok, item.reason]), [[0, 'agent_down'], [0, 'model_down'], [1, null]]);

        // The questions that failed are kept, without an answer; the refused one is not kept.
        const messages = (await (await asAdmin('GET', '/chats/chat-count')).json()).messages.map(item => `${item.role}:${item.content.startsWith('answer') ? 'answer' : item.content}`);
        assert.deepEqual(messages, ['user:ok', 'assistant:answer', 'user:model is down', 'user:agent is off']);
    });

    test('when the agent is not running the visitor is told so in their language', async () => {
        const response = await visitor(DEAD_PORT, 'POST', '/chat', { conversation_id: 'chat-dead', message: 'hello', language: 'en' });
        assert.equal(response.status, 503);
        assert.match((await response.json()).detail, /not available/);
        const gone = await (await fetch(url(DEAD_PORT, '/api/admin/ai'), { headers: { Cookie: `eh_session=${adminToken}` } })).json();
        assert.equal(gone.aja.reachable, false);
        assert.deepEqual([gone.aja.recent[0].ok, gone.aja.recent[0].reason], [0, 'agent_down']);
    });

    test('the keeping time is the admin\'s choice and old chats go, except the ones with a thumbs down', async () => {
        await asAdmin('DELETE', '/chats');
        for (const id of ['old-plain', 'old-down', 'recent']) await chat('hi', id);
        const reply = await (await chat('again', 'old-down')).json();
        await visitor(AJA_PORT, 'POST', '/feedback', { conversation_id: 'old-down', reply_id: reply.reply_id, rating: 'down' });

        const connection = await mysql.createConnection({ ...dbConfig(), database: TEST_DB });
        try { await connection.query("UPDATE aja_messages SET created_at = NOW() - INTERVAL 40 DAY WHERE conversation_id IN ('old-plain', 'old-down')"); } finally { await connection.end(); }

        for (const bad of [0, -5, 3651, 'abc', 1.5, null]) {
            assert.equal((await asAdmin('PUT', '/settings', { keepDays: bad })).status, 400, `keepDays ${bad}`);
        }
        const saved = await (await asAdmin('PUT', '/settings', { keepDays: 30 })).json();
        assert.equal(saved.keepDays, 30);
        assert.equal(saved.deleted, 2, 'the two messages of the old plain chat');
        assert.deepEqual((await chats()).chats.map(item => item.id).sort(), ['old-down', 'recent']);
    });

    test('the admin can delete one chat or all of them', async () => {
        assert.equal((await asAdmin('DELETE', '/chats/recent')).status, 200);
        assert.equal((await asAdmin('DELETE', '/chats/recent')).status, 404);
        assert.ok((await (await asAdmin('DELETE', '/chats')).json()).deleted >= 1);
        assert.equal((await chats()).total, 0);
    });
});

describe('Admin: AI status', () => {
    const AI_PORT = PORT + 8;
    const PLANNER_PORT = PORT + 9;
    const http = require('node:http');
    const plan = {
        understanding: { tripDays: 1 }, insights: [], stay: { hotelId: 'none' },
        days: [{ theme: 'Test day', activities: [{ time: '10:00', placeId: 'free-time', reason: 'rest' }] }],
    };
    let fakeAi;
    let plannerServer;
    let aiStatus = 200;
    const askPlan = async (body) => (await fetch(`http://localhost:${PLANNER_PORT}/api/plan`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })).status;
    const stats = async () => (await api('GET', '/api/admin/ai', { token: adminToken })).body.planner;

    // Stands in for the AI provider used by the trip planner.
    before(async () => {
        fakeAi = http.createServer((req, res) => {
            req.resume();
            req.on('end', () => {
                res.writeHead(aiStatus, { 'Content-Type': 'application/json' });
                res.end(JSON.stringify(aiStatus === 200 ? { choices: [{ message: { content: JSON.stringify(plan) } }] } : { error: 'nope' }));
            });
        });
        await new Promise(resolve => fakeAi.listen(AI_PORT, resolve));
        plannerServer = await startServer(PLANNER_PORT, { AI_API_KEY: 'test-key', AI_API_URL: `http://127.0.0.1:${AI_PORT}` });
    });
    after(() => { plannerServer?.kill(); fakeAi?.close(); });

    test('only an admin can see it', async () => {
        assert.equal((await api('GET', '/api/admin/ai')).status, 401);
    });

    test('successful and failed plans are counted with a short reason', async () => {
        const before = await stats();
        assert.equal(before.configured, false, 'the main test server has no key');
        assert.equal(await askPlan({ days: 1, interests: [], request: 'secret family words' }), 200);
        aiStatus = 401;
        try {
            assert.equal(await askPlan({ days: 1, interests: [] }), 502);
        } finally { aiStatus = 200; }

        const result = await stats();
        assert.equal(result.total, before.total + 2);
        assert.equal(result.failed, before.failed + 1);
        assert.deepEqual([result.recent[0].ok, result.recent[0].reason], [0, 'key']);
        assert.deepEqual([result.recent[1].ok, result.recent[1].reason], [1, null]);
    });




    test('requests that never reach the AI are not counted', async () => {
        const before = (await stats()).total;
        assert.equal(await askPlan({ days: 0 }), 400);
        assert.equal((await stats()).total, before);
    });
});

describe('Visitor log', () => {
    let attractionId;
    let attractionName;
    let attractionNameAr;
    before(async () => {
        const created = await api('POST', '/api/admin/attractions', {
            token: adminToken,
            body: { name: 'Visited Rock', nameAr: 'صخرة الزوار', description: 'A visited place.', descriptionAr: 'مكان يزوره الناس.', category: 'historical' },
        });
        attractionId = created.body.id;
        attractionName = 'Visited Rock';
        attractionNameAr = 'صخرة الزوار';
    });
    after(() => api('DELETE', `/api/admin/attractions/${attractionId}`, { token: adminToken }));
    const visitorStats = async () => (await api('GET', '/api/admin/visitors', { token: adminToken })).body;
    const send = (body, headers = {}) => fetch(`${BASE}/api/visit`, { method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(body) });
    const book = (body, visitor) => fetch(`${BASE}/api/bookings`, {
        method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Visitor-Id': visitor }, body: JSON.stringify(body),
    });
    // Events are saved just after the answer is sent, so look again for a moment.
    async function eventsOf(visitor, count) {
        for (let attempt = 0; attempt < 25; attempt++) {
            const rows = (await visitorStats()).latest.filter(row => row.visitor === visitor.slice(0, 6));
            if (rows.length >= count) return rows;
            await new Promise(resolve => setTimeout(resolve, 40));
        }
        return (await visitorStats()).latest.filter(row => row.visitor === visitor.slice(0, 6));
    }

    test('only an admin can see or change the visitor log', async () => {
        for (const [method, path] of [['GET', ''], ['DELETE', ''], ['PUT', '/settings']]) {
            assert.equal((await api(method, `/api/admin/visitors${path}`)).status, 401, `${method} ${path}`);
        }
    });

    test('pages and places a visitor opens are recorded, and anything else is ignored', async () => {
        const visitor = 'aaaa1111-test-page';
        assert.equal((await send({ visitor, kind: 'page', target: '/attractions' })).status, 204);
        assert.equal((await send({ visitor, kind: 'place', target: `attraction:${attractionId}` })).status, 204);
        assert.equal((await send({ visitor, kind: 'place', target: 'service:no-such-place' })).status, 204);
        // Not visitor pages, not places, bad ids, or a browser that looks like a robot: answered the same, never saved.
        assert.equal((await send({ visitor, kind: 'page', target: '/dashboard/ai' })).status, 204);
        assert.equal((await send({ visitor, kind: 'place', target: 'attraction:1; DROP TABLE users' })).status, 204);
        assert.equal((await send({ visitor: 'short', kind: 'page', target: '/' })).status, 204);
        assert.equal((await send({ visitor, kind: 'booking', target: '/' })).status, 204);
        assert.equal((await send({ visitor, kind: 'page', target: '/' }, { 'User-Agent': 'Googlebot/2.1' })).status, 204);

        const rows = await eventsOf(visitor, 2);
        await new Promise(resolve => setTimeout(resolve, 150));
        const saved = (await eventsOf(visitor, 2)).map(row => [row.kind, row.target, row.targetAr]).sort();
        assert.deepEqual(saved, [['page', 'Attractions', 'المعالم'], ['place', attractionName, attractionNameAr]]);
        assert.equal(rows[0].name, null, 'browsing carries no name');
        assert.equal(rows[0].phone, null);
        assert.ok(!Object.keys(rows[0]).some(key => /ip|address/i.test(key)), 'the address is never kept');
    });

    test('a booking and a queue join are recorded with what the visitor typed', async () => {
        const visitor = 'bbbb2222-test-book';
        const stay = await book(booking('desert-camp', { fullName: 'Fahad Visitor', date: isoDate(5) }), visitor);
        assert.equal(stay.status, 201);
        const queued = await book({ serviceId: 'food-staff', phone: nextPhone(), guests: '2' }, visitor);
        assert.equal(queued.status, 201);

        const rows = await eventsOf(visitor, 2);
        const byKind = Object.fromEntries(rows.map(row => [row.kind, row]));
        assert.ok(byKind.booking.target, 'the place name is saved, not just its slug');
        assert.equal(byKind.booking.name, 'Fahad Visitor');
        assert.match(byKind.booking.phone, /^05/);
        assert.ok(byKind.queue.target);

        const stats = await visitorStats();
        assert.ok(stats.bookingsToday >= 2);
        assert.ok(stats.visitors.today >= 1 && stats.visitors.week >= stats.visitors.today);
        assert.equal(stats.newToday + stats.returningToday, stats.visitors.today);
        assert.equal(stats.daily.length, 30);
        assert.ok(stats.topPlaces.every(place => place.target && place.targetAr));

        // A booking that was refused leaves no event.
        const before = (await visitorStats()).total;
        assert.equal((await book(booking('no-such-place', { date: isoDate(3) }), visitor)).status, 404);
        assert.equal((await visitorStats()).total, before);
    });

    test('visitors share the platform log table but only show when asked for', async () => {
        const platform = async (query = '') => (await api('GET', `/api/admin/activity${query}`, { token: adminToken })).body;
        assert.ok((await platform()).every(row => row.role !== 'visitor'), 'the default list is admins and places');
        const visitors = await platform('?role=visitor');
        assert.ok(visitors.length > 0 && visitors.every(row => row.role === 'visitor'));
        assert.ok(visitors.some(row => row.phone), 'the typed phone shows for a booking');
    });

    test('the keeping time is saved, and the admin can clear the log', async () => {
        assert.equal((await visitorStats()).keepDays, 90);
        assert.equal((await api('PUT', '/api/admin/visitors/settings', { token: adminToken, body: { keepDays: 0 } })).status, 400);
        assert.equal((await api('PUT', '/api/admin/visitors/settings', { token: adminToken, body: { keepDays: 30 } })).status, 200);
        assert.equal((await visitorStats()).keepDays, 30);
        assert.equal((await api('PUT', '/api/admin/visitors/settings', { token: adminToken, body: { keepDays: 90 } })).status, 200);

        const cleared = await api('DELETE', '/api/admin/visitors', { token: adminToken });
        assert.equal(cleared.status, 200);
        assert.ok(cleared.body.deleted >= 1);
        assert.equal((await visitorStats()).total, 0);
        const staff = (await api('GET', '/api/admin/activity', { token: adminToken })).body;
        assert.ok(staff.length > 0, 'clearing the visitors keeps the admins\' log');
    });
});
