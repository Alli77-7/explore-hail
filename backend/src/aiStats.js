// متابعة الذكاء الاصطناعي: هل يعمل، وكم مرة استُخدم وفشل. كل المنطق في هذا الملف:
//   recordAiUse           يكتب سطراً في جدول ai_usage بعد كل طلب
//   registerAiStatsRoute  يعطي الأدمن الأرقام
// الخدمات: planner (مخطط الرحلات) و reader (قارئ الحروف الثمودية) و aja (المساعد الذكي، يسجّله ajaChats.js).
// لإضافة خدمة جديدة: سجّلها بنفس recordAiUse باسم جديد، وأضفها في جواب الرابط بجانب الباقي.
// هنا نسجل الأرقام فقط. تفاصيل الطلبات تنحفظ بشكل منفصل: صور القارئ في readerPhotos.js، وطلبات المخطط وخططها في plannerRequests.js، ومحادثات أجا في ajaChats.js.
const { requireAuth, requireAdmin } = require('./auth');

const LATEST = 500;

// عنوان خدمة قراءة الحروف (ai/src/app.py). يستخدمه inscriptions.js أيضاً
const aiServiceUrl = () => (process.env.AI_SERVICE_URL || 'http://127.0.0.1:8000').replace(/\/$/, '');

// عنوان خادم أجا (agent-aja). يستخدمه ajaChats.js أيضاً
const ajaAgentUrl = () => (process.env.AJA_AGENT_URL || 'http://127.0.0.1:8100').replace(/\/$/, '');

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

// failure فارغ يعني أن الطلب نجح؛ وإلا هو الخطأ نفسه أو كلمة السبب مباشرة.
// يرجّع رقم السطر المسجَّل (أو null). فشل التسجيل لا يؤثر على الزائر
async function recordAiUse(db, service, startedAt, failure = null) {
    if (!db) return null;
    try {
        const reason = typeof failure === 'string' ? failure : failure && failureReason(failure);
        const [result] = await db.promise().execute(
            'INSERT INTO ai_usage (service, ok, reason, duration_ms) VALUES (?, ?, ?, ?)',
            [service, failure ? 0 : 1, reason || null, Date.now() - startedAt],
        );
        return result.insertId;
    } catch (recordError) {
        console.error('AI usage record failed:', recordError.message);
        return null;
    }
}

// تفاصيل كل طلب لقائمة الأدمن (للمخطط فقط): has = هل له تفاصيل محفوظة (الصفحة تفتح الصف عند الضغط عليه)،
// preview = بداية كلام الزائر عشان يظهر في الصف نفسه.
// القارئ صوره تظهر في قسمها، وأجا تظهر رسائله داخل محادثاته (ajaChats.js)، فما لهم تفاصيل هنا
const PLANNER_DETAILS = {
    has: 'EXISTS (SELECT 1 FROM planner_requests d WHERE d.usage_id = ai_usage.id)',
    preview: "(SELECT LEFT(JSON_UNQUOTE(JSON_EXTRACT(d.request, '$.request')), 100) FROM planner_requests d WHERE d.usage_id = ai_usage.id)",
};
const NO_DETAILS = { has: '0', preview: 'NULL' };

async function serviceStats(db, service) {
    const [[totals]] = await db.promise().execute(
        'SELECT COUNT(*) AS total, COALESCE(SUM(ok = 0), 0) AS failed FROM ai_usage WHERE service = ?',
        [service],
    );
    const details = service === 'planner' ? PLANNER_DETAILS : NO_DETAILS;
    // الوقت كرقم (ثوانٍ) حتى يعرضه المتصفح بتوقيت المستخدم
    const [recent] = await db.promise().execute(
        `SELECT id, ok, reason, duration_ms AS durationMs, UNIX_TIMESTAMP(created_at) AS time,
                ${details.has} AS hasDetails, ${details.preview} AS preview
         FROM ai_usage WHERE service = ? ORDER BY id DESC LIMIT ${LATEST}`,
        [service],
    );
    return { total: Number(totals.total), failed: Number(totals.failed), recent: recent.map((row) => ({ ...row, hasDetails: Boolean(row.hasDetails) })) };
}

// يسأل خدمة قراءة الحروف إن كانت شغالة والمودل محمّل. السؤال مجاني، فنسأل كل مرة
async function readerHealth() {
    try {
        const response = await fetch(`${aiServiceUrl()}/`, { signal: AbortSignal.timeout(2000) });
        const body = await response.json().catch(() => null);
        return { reachable: response.ok, modelLoaded: response.ok && body?.model_loaded === true };
    } catch {
        return { reachable: false, modelLoaded: false };
    }
}

// يسأل خادم أجا إن كان شغالاً، ويرجّع اسم النموذج وطريقة اتصاله بأدوات المنصة
async function ajaHealth() {
    try {
        const response = await fetch(`${ajaAgentUrl()}/health`, { signal: AbortSignal.timeout(2000) });
        const body = await response.json().catch(() => null);
        return { reachable: response.ok && body?.ok === true, model: body?.model || null, mcp: body?.mcp || null };
    } catch {
        return { reachable: false, model: null, mcp: null };
    }
}

function registerAiStatsRoute(app, { db, requireDatabase }) {
    app.get('/api/admin/ai', requireAuth, requireAdmin, requireDatabase, async (req, res) => {
        try {
            const [planner, reader, readerLive, aja, ajaLive] = await Promise.all([
                serviceStats(db, 'planner'), serviceStats(db, 'reader'), readerHealth(), serviceStats(db, 'aja'), ajaHealth(),
            ]);
            res.json({
                planner: { configured: Boolean(process.env.AI_API_KEY), ...planner },
                reader: { ...readerLive, ...reader },
                aja: { ...ajaLive, ...aja },
            });
        } catch (error) {
            console.error('AI stats failed:', error.message);
            res.status(500).json({ error: 'Failed to load the AI status' });
        }
    });
}

module.exports = { recordAiUse, registerAiStatsRoute, aiServiceUrl, ajaAgentUrl };
