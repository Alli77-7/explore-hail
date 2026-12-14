// طلبات مخطط الرحلات: نحفظ ما طلبه الزائر والخطة اللي طلعت له، عشان الأدمن يراجعها ويحسّن المخطط.
// كل منطق هذا في الملف:
//   saveRequest                  يحفظ الطلب والخطة (يستدعيها مسار /api/plan بعد كل طلب)
//   registerPlannerRequestRoutes مسارات الأدمن: فتح طلب، حذف، ومدة الاحتفاظ
//   startPlannerCleanup          كل ساعة يحذف الطلبات الأقدم من مدة الاحتفاظ
// الطلب مرتبط بسطر الإحصاء في ai_usage عن طريق usage_id (نفس طريقة صور القارئ).
// نحفظ ما كتبه الزائر عن رحلته فقط، لا اسمه ولا عنوانه.
const { requireAuth, requireAdmin } = require('./auth');
const { getCatalog } = require('./planner/catalog');
const { MAX_KEEP_DAYS, validKeepDays, getKeepDays, saveKeepDays } = require('./appSettings');

const SETTING_KEEP_DAYS = 'planner_request_days';
const CLEAN_EVERY_MS = 60 * 60 * 1000;

// أسماء البلوكات اللي ما هي مكان في الكتالوج
const SPECIAL_PLACES = {
    'local-lunch': { name: 'Local lunch', nameAr: 'غداء محلي' },
    'free-time': { name: 'Free time to rest', nameAr: 'وقت حر للراحة' },
};

// فشل الحفظ لا يؤثر على الزائر: الخطة توصله في كل الأحوال
async function saveRequest(db, { usageId, preferences, plan }) {
    if (!db || !usageId) return;
    try {
        const request = {
            days: preferences.days,
            interests: preferences.interests,
            request: preferences.request,
            lang: preferences.lang,
            feedback: preferences.revision?.feedback || null,
        };
        await db.promise().execute(
            'INSERT INTO planner_requests (usage_id, request, plan) VALUES (?, ?, ?)',
            [usageId, JSON.stringify(request), plan ? JSON.stringify(plan) : null],
        );
    } catch (error) {
        console.error('Planner request save failed:', error.message);
    }
}

async function deleteExpired(db) {
    const days = await getKeepDays(db, SETTING_KEEP_DAYS);
    const [result] = await db.promise().execute(
        'DELETE FROM planner_requests WHERE created_at < NOW() - INTERVAL ? DAY',
        [days],
    );
    return result.affectedRows;
}

// عند تشغيل السيرفر ثم كل ساعة. unref: المؤقت لا يمنع السيرفر من الإغلاق
function startPlannerCleanup(db) {
    if (!db) return;
    const run = () => deleteExpired(db).catch((error) => console.error('Planner request cleanup failed:', error.message));
    run();
    setInterval(run, CLEAN_EVERY_MS).unref();
}

// الخطة المحفوظة فيها أرقام الأماكن فقط. نحولها لأسماء وقت العرض (مكان انحذف بعدين يظهر رقمه)
function describePlan(plan, catalog) {
    const places = new Map();
    for (const place of [...catalog.attractions, ...catalog.services]) {
        places.set(String(place.id), { name: place.name, nameAr: place.nameAr || place.name });
    }
    const nameOf = (id) => SPECIAL_PLACES[id] || places.get(String(id)) || { name: String(id), nameAr: String(id) };

    return {
        understanding: plan.understanding,
        insights: plan.insights,
        stay: plan.stay && { ...nameOf(plan.stay.hotelId), reason: plan.stay.reason },
        days: plan.days.map((day) => ({
            day: day.day,
            theme: day.theme,
            activities: day.activities.map((activity) => ({ time: activity.time, ...nameOf(activity.placeId), reason: activity.reason })),
        })),
    };
}

function registerPlannerRequestRoutes(app, { db, requireDatabase }) {
    const admin = [requireAuth, requireAdmin, requireDatabase];
    const query = (sql, params = []) => db.promise().execute(sql, params);
    const fail = (res, message) => (error) => {
        console.error(`${message}:`, error.message);
        res.status(500).json({ error: message });
    };
    // رقم الطلب في المسار: رقم صحيح، وإلا 404 قبل ما نلمس القاعدة
    app.param('usage', (req, res, next, value) => (/^\d{1,10}$/.test(String(value)) ? next() : res.status(404).json({ error: 'Request not found' })));

    // مدة الاحتفاظ وعدد الطلبات المحفوظة (للشريط اللي فوق القائمة)
    app.get('/api/admin/ai/planner/settings', ...admin, async (req, res) => {
        try {
            const [[count]] = await query('SELECT COUNT(*) AS total FROM planner_requests');
            res.json({ keepDays: await getKeepDays(db, SETTING_KEEP_DAYS), total: Number(count.total) });
        } catch (error) {
            fail(res, 'Failed to load the setting')(error);
        }
    });

    app.get('/api/admin/ai/planner/requests/:usage', ...admin, async (req, res) => {
        try {
            const [rows] = await query('SELECT request, plan FROM planner_requests WHERE usage_id = ?', [req.params.usage]);
            if (!rows[0]) return res.status(404).json({ error: 'Request not found' });
            const plan = rows[0].plan ? JSON.parse(rows[0].plan) : null;
            res.json({
                request: JSON.parse(rows[0].request),
                plan: plan && describePlan(plan, await getCatalog(db)),
            });
        } catch (error) {
            fail(res, 'Failed to load the request')(error);
        }
    });

    app.delete('/api/admin/ai/planner/requests/:usage', ...admin, async (req, res) => {
        try {
            const [result] = await query('DELETE FROM planner_requests WHERE usage_id = ?', [req.params.usage]);
            if (!result.affectedRows) return res.status(404).json({ error: 'Request not found' });
            res.json({ deleted: 1 });
        } catch (error) {
            fail(res, 'Failed to delete the request')(error);
        }
    });

    app.delete('/api/admin/ai/planner/requests', ...admin, async (req, res) => {
        try {
            const [result] = await query('DELETE FROM planner_requests');
            res.json({ deleted: result.affectedRows });
        } catch (error) {
            fail(res, 'Failed to delete the requests')(error);
        }
    });

    // مدة الاحتفاظ بالأيام، والحذف يصير فوراً بالمدة الجديدة
    app.put('/api/admin/ai/planner/settings', ...admin, async (req, res) => {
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
}

module.exports = { saveRequest, registerPlannerRequestRoutes, startPlannerCleanup };
