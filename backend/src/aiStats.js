// متابعة الذكاء الاصطناعي: هل يعمل، وكم مرة استُخدم وفشل. كل المنطق في هذا الملف:
//   recordAiUse           يكتب سطراً في جدول ai_usage بعد كل طلب
//   registerAiStatsRoute  يعطي الأدمن الأرقام
// الآن لمخطط الرحلات فقط (service = 'planner'). لإضافة قارئ الحروف لاحقاً:
// سجّله بنفس recordAiUse باسم خدمة جديد، وأضفه في جواب الرابط بجانب planner.
// لا نحفظ أبداً ما كتبه الزائر ولا تفاصيل رحلته.
const { requireAuth, requireAdmin } = require('./auth');

const LATEST = 500;

// سبب الفشل بكلمة قصيرة، والصفحة تترجمها
function failureReason(error) {
    if (error.status === 401 || error.status === 403) return 'key'; // المفتاح مرفوض
    if (error.status === 429) return 'limit'; // تجاوزنا حد المزوّد
    if (error.status === 400) return 'invalid'; // الرد لم يطابق القالب
    if (error.status) return 'provider'; // خلل عند المزوّد
    if (error.name === 'TimeoutError') return 'timeout';
    if (error.message === 'fetch failed') return 'network';
    if (error.name === 'SyntaxError' || error.message === 'AI returned an invalid plan') return 'invalid';
    return 'other';
}

// error فارغ يعني أن الطلب نجح. فشل التسجيل لا يؤثر على الزائر
async function recordAiUse(db, service, startedAt, error = null) {
    if (!db) return;
    try {
        await db.promise().execute(
            'INSERT INTO ai_usage (service, ok, reason, duration_ms) VALUES (?, ?, ?, ?)',
            [service, error ? 0 : 1, error ? failureReason(error) : null, Date.now() - startedAt],
        );
    } catch (recordError) {
        console.error('AI usage record failed:', recordError.message);
    }
}

async function serviceStats(db, service) {
    const [[totals]] = await db.promise().execute(
        'SELECT COUNT(*) AS total, COALESCE(SUM(ok = 0), 0) AS failed FROM ai_usage WHERE service = ?',
        [service],
    );
    // الوقت كرقم (ثوانٍ) حتى يعرضه المتصفح بتوقيت المستخدم
    const [recent] = await db.promise().execute(
        `SELECT id, ok, reason, duration_ms AS durationMs, UNIX_TIMESTAMP(created_at) AS time
         FROM ai_usage WHERE service = ? ORDER BY id DESC LIMIT ${LATEST}`,
        [service],
    );
    return { total: Number(totals.total), failed: Number(totals.failed), recent };
}

function registerAiStatsRoute(app, { db, requireDatabase }) {
    app.get('/api/admin/ai', requireAuth, requireAdmin, requireDatabase, async (req, res) => {
        try {
            res.json({
                planner: { configured: Boolean(process.env.AI_API_KEY), ...(await serviceStats(db, 'planner')) },
            });
        } catch (error) {
            console.error('AI stats failed:', error.message);
            res.status(500).json({ error: 'Failed to load the AI status' });
        }
    });
}

module.exports = { recordAiUse, registerAiStatsRoute };
