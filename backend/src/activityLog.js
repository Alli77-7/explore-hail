// سجل المنصة: من فعل ماذا ومتى. كل منطق التسجيل في هذا الملف:
//   recordActivity       يراقب الطلبات، وبعد نجاح العملية يكتب سطراً في جدول activity_log
//   registerActivityRoute يعطي الأدمن آخر الأحداث
// لتسجيل عملية جديدة: أضف سطراً في rules.
// لا نحفظ أبداً كلمات السر. الجدول نفسه يحمل أيضاً أحداث الزوار (actor_role = 'visitor' يكتبها visitorLog.js)،
// وفي حجز الزائر وطابوره نقرأ اسمه وجواله من جدول bookings نفسه (ما نكررها هنا).
const { requireAuth, requireAdmin } = require('./auth');
const { EVENT_BOOKING_ID } = require('./visitorLog');

const LATEST = 500;

// أسماء الشيء الذي تمت عليه العملية، بالإنجليزية والعربية
const names = (en, ar) => ({ en: String(en || ar || '').slice(0, 200), ar: String(ar || en || '').slice(0, 200) });

async function one(db, sql, value) {
    const [rows] = await db.promise().execute(sql, [value]);
    return rows[0];
}

const placeById = async (db, id) => {
    const row = await one(db, 'SELECT business_name, name_ar FROM service_providers WHERE id = ?', id);
    return row && names(row.business_name, row.name_ar);
};
const attractionById = async (db, id) => {
    const row = await one(db, 'SELECT name, name_ar FROM attractions WHERE id = ?', id);
    return row && names(row.name, row.name_ar);
};
const adminById = async (db, id) => {
    const row = await one(db, 'SELECT username FROM users WHERE id = ?', id);
    return row && names(`@${row.username}`);
};
const bookingById = async (db, id) => {
    const row = await one(db, 'SELECT sp.business_name, sp.name_ar FROM bookings b JOIN service_providers sp ON sp.id = b.provider_id WHERE b.id = ?', id);
    return row && names(`#${id} · ${row.business_name}`, `#${id} · ${row.name_ar || row.business_name}`);
};

// صورة المنشأة أو المعلم تُسجَّل فقط عند تغيير صورة موجودة (لا عند رفع أول صورة مع الإضافة)
const changedPicture = (table, find) => async (db, id) => {
    const row = await one(db, `SELECT image_url FROM ${table} WHERE id = ?`, id);
    if (!row?.image_url || row.image_url.endsWith('/default.svg')) return null;
    return find(db, id);
};

// أزرار المنشآت ترسل أسماء مختلفة لنفس الحالة
const bookingStatus = { served: 'completed', 'checked-in': 'completed', next: 'confirmed' };

// كل سطر: العملية، ورابطها، واسم الشيء. before: يُقرأ من قاعدة البيانات قبل التنفيذ (لأنه قد يُحذف)
// الروابط لا تفرّق بين الحروف الكبيرة والصغيرة، مثل Express، حتى لا تمر عملية بلا تسجيل
const rules = [
    { method: 'POST', path: /^\/api\/admin\/services\/?$/i, action: 'place.add', after: (db, req) => names(req.body.businessName, req.body.nameAr) },
    {
        method: 'POST', path: /^\/api\/admin\/providers\/?$/i, action: 'place.account',
        before: (db, id, req) => (req.body.linkProviderId ? placeById(db, Number(req.body.linkProviderId) || 0) : names(req.body.businessName, req.body.nameAr)),
    },
    { method: 'PATCH', path: /^\/api\/admin\/providers\/(\d+)\/?$/i, action: 'place.update', before: placeById },
    { method: 'DELETE', path: /^\/api\/admin\/providers\/(\d+)\/?$/i, action: 'place.delete', before: placeById },
    { method: 'POST', path: /^\/api\/admin\/providers\/(\d+)\/image\/?$/i, action: 'place.image', before: changedPicture('service_providers', placeById) },
    { method: 'POST', path: /^\/api\/admin\/attractions\/?$/i, action: 'attraction.add', after: (db, req) => names(req.body.name, req.body.nameAr) },
    { method: 'PATCH', path: /^\/api\/admin\/attractions\/(\d+)\/?$/i, action: 'attraction.update', before: attractionById },
    { method: 'DELETE', path: /^\/api\/admin\/attractions\/(\d+)\/?$/i, action: 'attraction.delete', before: attractionById },
    { method: 'POST', path: /^\/api\/admin\/attractions\/(\d+)\/image\/?$/i, action: 'attraction.image', before: changedPicture('attractions', attractionById) },
    { method: 'POST', path: /^\/api\/admin\/accounts\/?$/i, action: 'admin.add', after: (db, req) => names(`@${String(req.body.username).trim().toLowerCase()}`) },
    { method: 'PATCH', path: /^\/api\/admin\/accounts\/me\/password\/?$/i, action: 'admin.password' },
    { method: 'DELETE', path: /^\/api\/admin\/accounts\/(\d+)\/?$/i, action: 'admin.delete', before: adminById },
    {
        method: 'PATCH', path: /^\/api\/provider\/bookings\/(\d+)\/?$/i, before: bookingById,
        action: (req) => `booking.${bookingStatus[req.body.status] || req.body.status}`,
    },
];

async function addEntry(db, { actor = null, role = null, action, target = null }) {
    await db.promise().execute(
        'INSERT INTO activity_log (actor, actor_role, action, target, target_ar) VALUES (?, ?, ?, ?, ?)',
        [actor, role, action, target?.en ?? null, target?.ar ?? null],
    );
}

// الدخول الفاشل فقط (إنذار لمن يخمّن كلمات المرور). الدخول الناجح لا يُسجَّل.
// اسم المستخدم يُحفظ فقط إذا كان لحساب موجود:
// من يكتب كلمة سره في خانة الاسم بالغلط لا تُحفظ عندنا
async function recordFailedSignIn(db, req) {
    const account = await one(db, "SELECT username, user_type FROM users WHERE username = ? AND user_type IN ('admin', 'provider')", String(req.body?.username || '').trim());
    await addEntry(db, {
        actor: account?.username ?? null,
        role: account?.user_type ?? null,
        action: 'login.failed',
    });
}

// وسيط (middleware) يوضع قبل الروابط: لا يغيّر أي شيء في الطلب، يراقب النتيجة فقط
function recordActivity(db) {
    const report = (error) => console.error('Activity log failed:', error.message);

    return async (req, res, next) => {
        if (!db || req.method === 'GET') return next();

        if (req.method === 'POST' && /^\/api\/auth\/login\/?$/i.test(req.path)) {
            res.on('finish', () => { if (res.statusCode === 401) recordFailedSignIn(db, req).catch(report); });
            return next();
        }

        const rule = rules.find((item) => item.method === req.method && item.path.test(req.path));
        if (!rule) return next();

        let target = null;
        try {
            if (rule.before) target = await rule.before(db, Number(req.path.match(rule.path)[1]), req);
        } catch (error) { report(error); }

        res.on('finish', async () => {
            // العمليات المرفوضة أو الفاشلة لا تُسجَّل
            if (res.statusCode >= 300 || !req.auth) return;
            // قاعدة تقرأ قبل التنفيذ ولم تجد شيئاً: لا يوجد ما يُسجَّل (مثل أول صورة)
            if (rule.before && !target) return;
            try {
                const user = await one(db, 'SELECT username FROM users WHERE id = ?', req.auth.sub);
                await addEntry(db, {
                    actor: user?.username ?? null,
                    role: req.auth.role === 'admin' ? 'admin' : 'provider',
                    action: typeof rule.action === 'function' ? rule.action(req) : rule.action,
                    target: rule.after ? rule.after(db, req) : target,
                });
            } catch (error) { report(error); }
        });
        next();
    };
}

function registerActivityRoute(app, { db, requireDatabase }) {
    app.get('/api/admin/activity', requireAuth, requireAdmin, requireDatabase, async (req, res) => {
        try {
            // الوقت كرقم (ثوانٍ) حتى يعرضه المتصفح بتوقيت المستخدم أياً كان توقيت السيرفر
            // الافتراضي أحداث الأدمن والمنشآت، وأحداث الزوار كثيرة فلا تُعرض إلا بطلبها (?role=visitor) حتى ما تغطي عليها
            const who = req.query.role === 'visitor' ? "a.actor_role = 'visitor'" : "(a.actor_role IS NULL OR a.actor_role <> 'visitor')";
            const [rows] = await db.promise().query(
                `SELECT a.id, a.actor, a.actor_role AS role, a.action, a.target, a.target_ar AS targetAr,
                        b.guest_name AS name, b.phone, UNIX_TIMESTAMP(a.created_at) AS time
                 FROM activity_log a LEFT JOIN bookings b ON b.id = ${EVENT_BOOKING_ID}
                 WHERE ${who} ORDER BY a.id DESC LIMIT ${LATEST}`,
            );
            res.json(rows);
        } catch (error) {
            console.error('Activity list failed:', error.message);
            res.status(500).json({ error: 'Failed to load the activity log' });
        }
    });
}

module.exports = { recordActivity, registerActivityRoute };
