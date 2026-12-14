// سجل الزوار: ماذا يفتح الزائر في الموقع، ومتى يحجز أو ينضم لطابور. يُكتب في نفس جدول سجل المنصة activity_log
// (actor_role = 'visitor')، فما له جدول خاص. كل منطقه في هذا الملف:
//   registerVisitorRoutes  POST /api/visit (الموقع يرسل منه فتح الصفحات والأماكن) + مسارات الأدمن (الإحصائيات، مدة الاحتفاظ، الحذف)
//   recordVisitorEvent     يكتبها السيرفر نفسه عند إنشاء حجز أو طابور (server.js)
//   startVisitorCleanup    كل ساعة يحذف أحداث الزوار الأقدم من مدة الاحتفاظ (أحداث الأدمن لا تُحذف)
// كيف يُكتب الحدث في الأعمدة:
//   actor = رقم عشوائي يولده متصفح الزائر، فنفرّق «زائر جديد» من «راجع» بدون ما نعرف مين هو
//   action = visit.page (فتح صفحة) | visit.place (فتح معلم أو مكان) | visit.booking (طلب حجز) | visit.queue (انضمام لطابور مطعم)
//   target / target_ar = اسم الصفحة أو المكان بالإنجليزية والعربية (يُحفظ وقت الحدث)
//   في الحجز والطابور يبدأ الاسم برقم الحجز («#12 · فندق...»)، ومنه نقرأ اسم الزائر وجواله من جدول bookings نفسه
//   (ما نكرر بياناته هنا، وإذا انحذف الحجز اختفى اسمه من السجل)
// عنوان الـIP لا يُحفظ أبداً: نستعمله بالذاكرة فقط لمنع الإغراق (حد للطلبات) وينمسح.
// الذكاء الاصطناعي (المخطط وأجا والقارئ) له سجله في ai_usage، والإحصائيات تقرأ منه.
const { requireAuth, requireAdmin } = require('./auth');
const { createLimiter } = require('./rateLimit');
const { MAX_KEEP_DAYS, validKeepDays, getKeepDays, saveKeepDays } = require('./appSettings');

const SETTING_KEEP_DAYS = 'visitor_log_days';
const DEFAULT_KEEP_DAYS = 90;
const CLEAN_EVERY_MS = 60 * 60 * 1000;
const LATEST = 300;
const TOP = 8;
const RIYADH_OFFSET_HOURS = 3;

// صفحات الزوار فقط (لوحة الأدمن وصفحات الدخول لا تُسجَّل)، بأسمائها
const PAGES = {
    '/': { en: 'Home', ar: 'الرئيسية' },
    '/attractions': { en: 'Attractions', ar: 'المعالم' },
    '/booking': { en: 'Services and booking', ar: 'الخدمات والحجز' },
    '/booking-status': { en: 'Booking status', ar: 'متابعة الحجز' },
    '/translation': { en: 'Letter reader', ar: 'قارئ الحروف' },
    '/trip-planner': { en: 'Trip planner', ar: 'مخطط الرحلات' },
};
const VISITOR_ID = /^[A-Za-z0-9-]{8,40}$/;
const PLACE_TARGET = /^(attraction|service):([\w-]{1,100})$/;
const BOT_AGENT = /bot|crawl|spider|slurp|headless|lighthouse|preview|monitor|curl|wget|python|axios|node-fetch/i;

// الطلبات تُحسب بالذاكرة فقط (حد كل دقيقة للجهاز الواحد)، بدون حفظ الـIP
const visitsPerAddress = createLimiter({ windowMs: 60 * 1000, max: 120 });

// أحداث الزوار فقط من جدول السجل، والوقت بتوقيت الرياض لحساب «اليوم» (القاعدة تحفظ بتوقيت السيرفر)
const VISITOR_EVENTS = `(SELECT actor AS visitor_id, action, target, target_ar, CONVERT_TZ(created_at, 'SYSTEM', '+03:00') AS seen_at
                         FROM activity_log WHERE actor_role = 'visitor') e`;
const riyadhDay = (offsetDays = 0) => {
    const date = new Date(Date.now() + RIYADH_OFFSET_HOURS * 3600 * 1000);
    date.setUTCDate(date.getUTCDate() + offsetDays);
    return date.toISOString().slice(0, 10);
};

// رقم الحجز المكتوب في أول target حدث الحجز والطابور («#12 · ...»). تستعمله صفحة الزوار وسجل المنصة
// للربط بجدول bookings: LEFT JOIN bookings b ON b.id = ${EVENT_BOOKING_ID} (الجدول في الاستعلام اسمه a)
const EVENT_BOOKING_ID = "IF(a.action IN ('visit.booking', 'visit.queue'), CAST(SUBSTRING_INDEX(SUBSTRING(a.target, 2), ' ', 1) AS UNSIGNED), NULL)";

const clip = (value, length) => (value ? String(value).slice(0, length) : null);

async function saveEvent(db, { visitor, action, place }) {
    try {
        await db.promise().execute(
            "INSERT INTO activity_log (actor, actor_role, action, target, target_ar) VALUES (?, 'visitor', ?, ?, ?)",
            [visitor, action, clip(place.en, 200), clip(place.ar, 200)],
        );
    } catch (error) {
        // فشل التسجيل لا يؤثر على الزائر
        console.error('Visitor event save failed:', error.message);
    }
}

const visitorOf = (req) => {
    const value = req.get('x-visitor-id');
    return VISITOR_ID.test(value || '') ? value : null;
};

// اسم المكان من معرّفه: attraction:<رقم> أو service:<slug>. null إذا ما وجدناه (حدث لمكان غير موجود لا يُسجَّل)
async function placeName(db, target) {
    const [, type, value] = target.match(PLACE_TARGET) || [];
    if (!type) return null;
    const [rows] = type === 'attraction'
        ? await db.promise().execute('SELECT name AS en, name_ar AS ar FROM attractions WHERE id = ?', [value])
        : await db.promise().execute('SELECT business_name AS en, name_ar AS ar FROM service_providers WHERE slug = ?', [value]);
    return rows[0] ? { en: rows[0].en, ar: rows[0].ar || rows[0].en } : null;
}

// حجز أو طابور جديد: السيرفر يسجله بنفسه بعد نجاح الحفظ. kind: booking أو queue
async function recordVisitorEvent(db, req, { kind, slug, bookingId }) {
    if (!db || BOT_AGENT.test(req.get('user-agent') || '')) return;
    try {
        const place = await placeName(db, `service:${slug}`);
        if (place) {
            await saveEvent(db, { visitor: visitorOf(req), action: `visit.${kind}`, place: { en: `#${bookingId} · ${place.en}`, ar: `#${bookingId} · ${place.ar}` } });
        }
    } catch (error) {
        console.error('Visitor event save failed:', error.message);
    }
}

async function deleteExpired(db) {
    const days = await getKeepDays(db, SETTING_KEEP_DAYS, DEFAULT_KEEP_DAYS);
    const [result] = await db.promise().execute(
        "DELETE FROM activity_log WHERE actor_role = 'visitor' AND created_at < NOW() - INTERVAL ? DAY",
        [days],
    );
    return result.affectedRows;
}

// عند تشغيل السيرفر ثم كل ساعة. unref: المؤقت لا يمنع السيرفر من الإغلاق
function startVisitorCleanup(db) {
    if (!db) return;
    const run = () => deleteExpired(db).catch((error) => console.error('Visitor log cleanup failed:', error.message));
    run();
    setInterval(run, CLEAN_EVERY_MS).unref();
}

// كل أرقام صفحة «الزوار» في طلب واحد
async function buildStats(db) {
    const query = async (sql, params = []) => (await db.promise().query(sql, params))[0];
    const today = riyadhDay();
    const weekStart = riyadhDay(-6);
    const monthStart = riyadhDay(-29);
    const since = (day) => `${day} 00:00:00`;

    const [counts] = await query(
        `SELECT COUNT(DISTINCT IF(seen_at >= ?, visitor_id, NULL)) AS today,
                COUNT(DISTINCT IF(seen_at >= ?, visitor_id, NULL)) AS week,
                COUNT(DISTINCT visitor_id) AS month,
                COALESCE(SUM(seen_at >= ? AND action IN ('visit.booking', 'visit.queue')), 0) AS bookingsToday
         FROM ${VISITOR_EVENTS} WHERE seen_at >= ?`,
        [since(today), since(weekStart), since(today), since(monthStart)],
    );
    const [fresh] = await query(
        `SELECT COUNT(*) AS total FROM (
             SELECT actor, MIN(CONVERT_TZ(created_at, 'SYSTEM', '+03:00')) AS first_seen FROM activity_log
             WHERE actor_role = 'visitor' AND actor IS NOT NULL GROUP BY actor HAVING first_seen >= ?
         ) t`,
        [since(today)],
    );
    const dayRows = await query(
        `SELECT DATE_FORMAT(seen_at, '%Y-%m-%d') AS day, COUNT(DISTINCT visitor_id) AS visitors, COALESCE(SUM(action = 'visit.page'), 0) AS views
         FROM ${VISITOR_EVENTS} WHERE seen_at >= ? GROUP BY day`,
        [since(monthStart)],
    );
    const byDay = new Map(dayRows.map((row) => [row.day, row]));
    const daily = Array.from({ length: 30 }, (_, index) => {
        const day = riyadhDay(index - 29);
        const row = byDay.get(day);
        return { day, visitors: Number(row?.visitors || 0), views: Number(row?.views || 0) };
    });

    const topOf = (action) => query(
        `SELECT target, target_ar AS targetAr, COUNT(*) AS count FROM ${VISITOR_EVENTS}
         WHERE action = ? AND seen_at >= ? GROUP BY target, target_ar ORDER BY count DESC, target LIMIT ${TOP}`,
        [action, since(monthStart)],
    );
    const [pages, places, aiRows, latest, [saved]] = await Promise.all([
        topOf('visit.page'),
        topOf('visit.place'),
        query('SELECT service, COUNT(*) AS count FROM ai_usage WHERE created_at >= NOW() - INTERVAL 30 DAY GROUP BY service'),
        query(
            `SELECT a.id, SUBSTRING(a.action, 7) AS kind, a.target, a.target_ar AS targetAr, b.guest_name AS name, b.phone,
                    LEFT(a.actor, 6) AS visitor, UNIX_TIMESTAMP(a.created_at) AS time
             FROM activity_log a LEFT JOIN bookings b ON b.id = ${EVENT_BOOKING_ID}
             WHERE a.actor_role = 'visitor' ORDER BY a.id DESC LIMIT ${LATEST}`,
        ),
        query("SELECT COUNT(*) AS total FROM activity_log WHERE actor_role = 'visitor'"),
    ]);
    const ai = Object.fromEntries(aiRows.map((row) => [row.service, Number(row.count)]));
    const ranked = (rows) => rows.map((row) => ({ ...row, count: Number(row.count) }));

    const visitorsToday = Number(counts.today);
    const newToday = Math.min(Number(fresh.total), visitorsToday);
    return {
        visitors: { today: visitorsToday, week: Number(counts.week), month: Number(counts.month) },
        newToday,
        returningToday: visitorsToday - newToday,
        bookingsToday: Number(counts.bookingsToday),
        daily,
        topPages: ranked(pages),
        topPlaces: ranked(places),
        features: { planner: ai.planner || 0, aja: ai.aja || 0, reader: ai.reader || 0 },
        latest,
        total: Number(saved.total),
        keepDays: await getKeepDays(db, SETTING_KEEP_DAYS, DEFAULT_KEEP_DAYS),
    };
}

function registerVisitorRoutes(app, { db, requireDatabase }) {
    const admin = [requireAuth, requireAdmin, requireDatabase];
    const fail = (res, message) => (error) => {
        console.error(`${message}:`, error.message);
        res.status(500).json({ error: message });
    };

    // الموقع يرسل هنا فتح صفحة أو مكان. دائماً 204: الزائر ما يحتاج جواباً، وما نكشف له ما رُفض
    app.post('/api/visit', async (req, res) => {
        res.status(204).end();
        const { visitor, kind, target } = req.body || {};
        const valid = VISITOR_ID.test(typeof visitor === 'string' ? visitor : '')
            && ((kind === 'page' && Object.hasOwn(PAGES, target)) || (kind === 'place' && typeof target === 'string' && PLACE_TARGET.test(target)));
        if (!db || !valid || BOT_AGENT.test(req.get('user-agent') || '') || visitsPerAddress.hit(req.ip)) return;
        try {
            const place = kind === 'page' ? PAGES[target] : await placeName(db, target);
            if (place) await saveEvent(db, { visitor, action: `visit.${kind}`, place });
        } catch (error) {
            console.error('Visitor event save failed:', error.message);
        }
    });

    app.get('/api/admin/visitors', ...admin, async (req, res) => {
        try {
            res.json(await buildStats(db));
        } catch (error) {
            fail(res, 'Failed to load the visitor log')(error);
        }
    });

    // مدة الاحتفاظ بالأيام، والحذف يصير فوراً بالمدة الجديدة
    app.put('/api/admin/visitors/settings', ...admin, async (req, res) => {
        const days = req.body?.keepDays;
        if (!validKeepDays(days)) {
            return res.status(400).json({ error: `Keep days must be a whole number from 1 to ${MAX_KEEP_DAYS}` });
        }
        try {
            await saveKeepDays(db, SETTING_KEEP_DAYS, days);
            res.json({ keepDays: days, deleted: await deleteExpired(db) });
        } catch (error) {
            fail(res, 'Failed to save the setting')(error);
        }
    });

    // يحذف أحداث الزوار فقط، وسجل الأدمن والمنشآت يبقى
    app.delete('/api/admin/visitors', ...admin, async (req, res) => {
        try {
            const [result] = await db.promise().execute("DELETE FROM activity_log WHERE actor_role = 'visitor'");
            res.json({ deleted: result.affectedRows });
        } catch (error) {
            fail(res, 'Failed to delete the visitor log')(error);
        }
    });
}

module.exports = { registerVisitorRoutes, recordVisitorEvent, startVisitorCleanup, EVENT_BOOKING_ID };
