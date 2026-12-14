// محادثات أجا (المساعد الذكي): نمرّر طلبات الشات عبر السيرفر، وبذلك نحفظ كل رسالة وتقييم 👍👎
// في قاعدة البيانات عشان الأدمن يراجع المحادثات. كل المنطق في هذا الملف:
//   registerAjaProxy       /api/aja/*  يمرّر الطلب لخادم أجا (agent-aja) ويسجّل الرسائل وأعطال الخدمة
//   registerAjaChatRoutes  مسارات الأدمن: قائمة المحادثات، فتح محادثة، حذف، ومدة الاحتفاظ
//   startAjaCleanup        كل ساعة يحذف المحادثات القديمة
// ما نحفظ نص الصفحة اللي يشوفها الزائر ولا الملفات المرفقة، فقط الرسائل نفسها.
// المحادثات اللي فيها تقييم 👎 لا تُحذف تلقائياً (عشان تحسين أجا)، تبقى لين يحذفها الأدمن.
const { requireAuth, requireAdmin } = require('./auth');
const { recordAiUse, ajaAgentUrl } = require('./aiStats');
const { MAX_KEEP_DAYS, validKeepDays, getKeepDays, saveKeepDays } = require('./appSettings');

const SETTING_KEEP_DAYS = 'aja_chat_days';
const AGENT_TIMEOUT_MS = 120 * 1000; // أجا قد يستدعي أدوات عدة مرات قبل ما يرد
const LATEST_CHATS = 100;
const CLEAN_EVERY_MS = 60 * 60 * 1000;
const CHAT_ID = /^[A-Za-z0-9-]{1,64}$/; // نفس شكل conversation_id اللي يرسله المتصفح

const unavailable = {
    ar: 'أجا غير متاح الآن، جرّب بعد شوي.',
    en: 'Aja is not available right now. Please try again in a moment.',
};

// ما نمرّر للوكيل إلا ما يحتاجه: الجلسة (كوكي أو Authorization) واللغة
function forwardedHeaders(req, hasBody) {
    const headers = {};
    for (const name of ['cookie', 'authorization', 'accept-language']) {
        if (req.headers[name]) headers[name] = req.headers[name];
    }
    if (hasBody) headers['content-type'] = 'application/json';
    return headers;
}

// سبب فشل الطلب بكلمة قصيرة، والصفحة تترجمها. الأخطاء 4xx (مثل جلسة منتهية) ما تُحسب
function failureOf(status) {
    if (status === 503) return 'model_down'; // نموذج الذكاء الاصطناعي ما رد
    return 'agent_failed';
}

async function saveMessages(db, rows) {
    for (const row of rows) {
        await db.promise().execute(
            'INSERT INTO aja_messages (conversation_id, role, content, reply_id, language, usage_id) VALUES (?, ?, ?, ?, ?, ?)',
            [row.conversationId, row.role, row.content, row.replyId || null, row.language, row.usageId],
        );
    }
}

// بعد ما يرد الوكيل (أو يفشل): نسجّل الاستخدام ونحفظ الرسائل. فشل التسجيل لا يؤثر على الزائر
async function record(db, { path, body, startedAt, status, answer, failure }) {
    if (!db) return;
    try {
        const conversationId = body?.conversation_id;
        const language = body?.language === 'en' ? 'en' : 'ar';
        const validChat = typeof conversationId === 'string' && CHAT_ID.test(conversationId);

        if (path === '/feedback') {
            // 👍👎 تروح للرد نفسه
            if (status === 200 && validChat && typeof body.reply_id === 'string') {
                const rating = body.rating === 'up' || body.rating === 'down' ? body.rating : null;
                await db.promise().execute(
                    "UPDATE aja_messages SET rating = ? WHERE conversation_id = ? AND reply_id = ? AND role = 'assistant'",
                    [rating, conversationId, body.reply_id.slice(0, 40)],
                );
            }
            return;
        }

        // /chat و /confirm: ما نحسب الطلب المرفوض قبل ما يصل لأجا (جلسة منتهية، طلب ناقص)
        if (!failure && status >= 400 && status < 500) return;
        // usageId يربط الرسائل بسطر الإحصاء، عشان الأدمن يفتح الطلب ويشوف سؤاله وردّه
        const usageId = await recordAiUse(db, 'aja', startedAt, failure || (status >= 500 ? failureOf(status) : null));
        if (!validChat) return;

        const rows = [];
        if (path === '/chat' && typeof body.message === 'string') {
            rows.push({ conversationId, role: 'user', content: body.message, language, usageId });
        }
        if (status === 200 && typeof answer?.reply === 'string') {
            rows.push({ conversationId, role: 'assistant', content: answer.reply, replyId: String(answer.reply_id || '').slice(0, 40), language, usageId });
        }
        await saveMessages(db, rows);
    } catch (error) {
        console.error('Aja chat record failed:', error.message);
    }
}

function registerAjaProxy(app, { db }) {
    app.use('/api/aja', async (req, res) => {
        const body = req.body && Object.keys(req.body).length ? req.body : undefined;
        const startedAt = Date.now();
        let upstream;
        let text;
        try {
            upstream = await fetch(`${ajaAgentUrl()}${req.url}`, {
                method: req.method,
                headers: forwardedHeaders(req, Boolean(body)),
                body: body && JSON.stringify(body),
                signal: AbortSignal.timeout(AGENT_TIMEOUT_MS),
            });
            text = await upstream.text();
        } catch (error) {
            const timedOut = error.name === 'TimeoutError';
            console.error('Aja agent unreachable:', error.message);
            if (req.method === 'POST' && ['/chat', '/confirm'].includes(req.path)) {
                await record(db, { path: req.path, body, startedAt, status: 503, failure: timedOut ? 'timeout' : 'agent_down' });
            }
            const language = body?.language === 'en' ? 'en' : 'ar';
            return res.status(503).json({ detail: unavailable[language] });
        }

        let answer = null;
        try { answer = JSON.parse(text); } catch { /* not JSON */ }
        if (req.method === 'POST' && ['/chat', '/confirm', '/feedback'].includes(req.path)) {
            await record(db, { path: req.path, body, startedAt, status: upstream.status, answer });
        }
        res.status(upstream.status).type(upstream.headers.get('content-type') || 'application/json').send(text);
    });
}

// ───── الأدمن ─────
async function deleteExpired(db) {
    const days = await getKeepDays(db, SETTING_KEEP_DAYS);
    // المحادثة تنحذف كلها لما يمر على آخر رسالة فيها أكثر من المدة، ما عدا اللي فيها 👎
    const [result] = await db.promise().execute(
        `DELETE FROM aja_messages WHERE conversation_id IN (
             SELECT old.conversation_id FROM (
                 SELECT conversation_id FROM aja_messages GROUP BY conversation_id
                 HAVING MAX(created_at) < NOW() - INTERVAL ? DAY AND COALESCE(SUM(rating = 'down'), 0) = 0
             ) old
         )`,
        [days],
    );
    return result.affectedRows;
}

// عند تشغيل السيرفر ثم كل ساعة. unref: المؤقت لا يمنع السيرفر من الإغلاق
function startAjaCleanup(db) {
    if (!db) return;
    const run = () => deleteExpired(db).catch((error) => console.error('Aja chat cleanup failed:', error.message));
    run();
    setInterval(run, CLEAN_EVERY_MS).unref();
}

function registerAjaChatRoutes(app, { db, requireDatabase }) {
    const admin = [requireAuth, requireAdmin, requireDatabase];
    const query = (sql, params = []) => db.promise().execute(sql, params);
    const fail = (res, message) => (error) => {
        console.error(`${message}:`, error.message);
        res.status(500).json({ error: message });
    };
    // مسار المحادثة: نفس شكل المعرّف، وإلا 404 قبل ما نلمس القاعدة
    app.param('chat', (req, res, next, value) => (CHAT_ID.test(String(value)) ? next() : res.status(404).json({ error: 'Chat not found' })));

    app.get('/api/admin/ai/aja/chats', ...admin, async (req, res) => {
        try {
            const [rows] = await query(
                `SELECT m.conversation_id AS id, COUNT(*) AS messages,
                        MAX(UNIX_TIMESTAMP(m.created_at)) AS time,
                        COALESCE(SUM(m.rating = 'down'), 0) AS down,
                        COALESCE(SUM(m.rating = 'up'), 0) AS up,
                        COUNT(DISTINCT CASE WHEN u.ok = 0 THEN m.usage_id END) AS failed,
                        (SELECT f.content FROM aja_messages f WHERE f.conversation_id = m.conversation_id AND f.role = 'user' ORDER BY f.id LIMIT 1) AS first
                 FROM aja_messages m LEFT JOIN ai_usage u ON u.id = m.usage_id
                 GROUP BY m.conversation_id ORDER BY MAX(m.id) DESC LIMIT ${LATEST_CHATS}`,
            );
            const [[count]] = await query('SELECT COUNT(DISTINCT conversation_id) AS total FROM aja_messages');
            res.json({
                keepDays: await getKeepDays(db, SETTING_KEEP_DAYS),
                total: Number(count.total),
                chats: rows.map((row) => ({
                    id: row.id, first: (row.first || '').slice(0, 120), messages: Number(row.messages),
                    time: Number(row.time), down: Number(row.down), up: Number(row.up), failed: Number(row.failed),
                })),
            });
        } catch (error) {
            fail(res, 'Failed to load the chats')(error);
        }
    });

    app.get('/api/admin/ai/aja/chats/:chat', ...admin, async (req, res) => {
        try {
            // من سطر الإحصاء (ai_usage): مدة الرد تحت ردّ أجا، وسبب الفشل تحت السؤال اللي ما انجاب عليه.
            // الرسائل القديمة قبل ما نربطها بالإحصاء ما فيها هذي المعلومات
            const [rows] = await query(
                `SELECT m.id, m.role, m.content, m.rating, UNIX_TIMESTAMP(m.created_at) AS time,
                        u.ok AS usageOk, u.reason AS usageReason, u.duration_ms AS durationMs
                 FROM aja_messages m LEFT JOIN ai_usage u ON u.id = m.usage_id
                 WHERE m.conversation_id = ? ORDER BY m.id`,
                [req.params.chat],
            );
            if (!rows.length) return res.status(404).json({ error: 'Chat not found' });
            res.json({
                messages: rows.map((row) => ({
                    id: row.id, role: row.role, content: row.content, rating: row.rating, time: Number(row.time),
                    durationMs: row.role === 'assistant' && row.durationMs != null ? Number(row.durationMs) : null,
                    failure: row.role === 'user' && row.usageOk === 0 ? row.usageReason || 'other' : null,
                })),
            });
        } catch (error) {
            fail(res, 'Failed to load the chat')(error);
        }
    });

    app.delete('/api/admin/ai/aja/chats/:chat', ...admin, async (req, res) => {
        try {
            const [result] = await query('DELETE FROM aja_messages WHERE conversation_id = ?', [req.params.chat]);
            if (!result.affectedRows) return res.status(404).json({ error: 'Chat not found' });
            res.json({ deleted: result.affectedRows });
        } catch (error) {
            fail(res, 'Failed to delete the chat')(error);
        }
    });

    // «احذف الكل»: حتى اللي فيها 👎
    app.delete('/api/admin/ai/aja/chats', ...admin, async (req, res) => {
        try {
            const [result] = await query('DELETE FROM aja_messages');
            res.json({ deleted: result.affectedRows });
        } catch (error) {
            fail(res, 'Failed to delete the chats')(error);
        }
    });

    // مدة الاحتفاظ بالأيام، والحذف يصير فوراً بالمدة الجديدة
    app.put('/api/admin/ai/aja/settings', ...admin, async (req, res) => {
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

module.exports = { registerAjaProxy, registerAjaChatRoutes, startAjaCleanup };
