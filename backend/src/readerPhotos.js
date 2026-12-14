// صور قارئ الحروف: كل صورة قرأها المودل تنحفظ في قاعدة البيانات عشان الأدمن يشوفها
// ويعرف متى غلط المودل. القراءات اللي فشلت (ما لها صورة محفوظة) تنرجع معها من ai_usage عشان تظهر
// في نفس القائمة. كل المنطق في هذا الملف:
//   savePhoto              يحفظ الصورة مع جواب المودل (يستدعيها inscriptions.js بعد كل قراءة ناجحة)
//   registerReaderPhotoRoutes  مسارات الأدمن: عرض، تعليم «خطأ»، حذف، ومدة الاحتفاظ
//   startPhotoCleanup      كل ساعة يحذف الصور الأقدم من مدة الاحتفاظ
// الصور لا يراها إلا الأدمن. الصور المعلَّمة «خطأ» لا تُحذف تلقائياً لأنها تنفع في تدريب المودل.
const { requireAuth, requireAdmin } = require('./auth');
const { MAX_KEEP_DAYS, validKeepDays, getKeepDays, saveKeepDays } = require('./appSettings');

const SETTING_KEEP_DAYS = 'reader_photo_days';
const LATEST = 200;
const CLEAN_EVERY_MS = 60 * 60 * 1000;

// من جواب المودل نحفظ ما يحتاجه الأدمن فقط (بدون رسمة الحرف)
const slimLetter = (letter) => ({
    id: letter.id,
    arabic: letter.arabic,
    nameEn: letter.name_en,
    nameAr: letter.name_ar,
    confidence: letter.confidence,
});
const slimPrediction = (prediction) => ({
    isLetter: Boolean(prediction.is_letter),
    best: slimLetter(prediction.best),
    alternatives: (prediction.alternatives || []).map(slimLetter),
});

// فشل الحفظ لا يؤثر على الزائر: الجواب يوصله في كل الأحوال
async function savePhoto(db, { buffer, mime, prediction, usageId }) {
    if (!db || !prediction?.best) return;
    try {
        await db.promise().execute(
            'INSERT INTO reader_photos (usage_id, image, mime, prediction) VALUES (?, ?, ?, ?)',
            [usageId || null, buffer, mime, JSON.stringify(slimPrediction(prediction))],
        );
    } catch (error) {
        console.error('Reader photo save failed:', error.message);
    }
}

async function deleteExpired(db) {
    const days = await getKeepDays(db, SETTING_KEEP_DAYS);
    const [result] = await db.promise().execute(
        'DELETE FROM reader_photos WHERE wrong = 0 AND created_at < NOW() - INTERVAL ? DAY',
        [days],
    );
    return result.affectedRows;
}

// عند تشغيل السيرفر ثم كل ساعة. unref: المؤقت لا يمنع السيرفر من الإغلاق
function startPhotoCleanup(db) {
    if (!db) return;
    const run = () => deleteExpired(db).catch((error) => console.error('Reader photo cleanup failed:', error.message));
    run();
    setInterval(run, CLEAN_EVERY_MS).unref();
}

const toEntry = (row) => ({
    id: row.id,
    usageId: row.usage_id,
    time: Number(row.time), // بالثواني
    durationMs: row.duration_ms == null ? null : Number(row.duration_ms), // مدة القراءة
    prediction: JSON.parse(row.prediction),
    wrong: Boolean(row.wrong),
    correctLetter: row.correct_letter,
});

function registerReaderPhotoRoutes(app, { db, requireDatabase }) {
    const admin = [requireAuth, requireAdmin, requireDatabase];
    const query = (sql, params = []) => db.promise().execute(sql, params);
    const fail = (res, message) => (error) => {
        console.error(`${message}:`, error.message);
        res.status(500).json({ error: message });
    };

    app.get('/api/admin/ai/reader/photos', ...admin, async (req, res) => {
        try {
            const [rows] = await query(
                `SELECT p.id, p.usage_id, p.prediction, p.wrong, p.correct_letter, UNIX_TIMESTAMP(p.created_at) AS time, u.duration_ms
                 FROM reader_photos p LEFT JOIN ai_usage u ON u.id = p.usage_id ORDER BY p.id DESC LIMIT ${LATEST}`,
            );
            const [[count]] = await query('SELECT COUNT(*) AS total FROM reader_photos');
            // قراءات فشلت (الصورة ما انقرأت أو الخدمة كانت واقفة): ما لها صورة، فتظهر مع الباقي بسببها
            const [failures] = await query(
                `SELECT id, reason, duration_ms AS durationMs, UNIX_TIMESTAMP(created_at) AS time
                 FROM ai_usage WHERE service = 'reader' AND ok = 0 ORDER BY id DESC LIMIT ${LATEST}`,
            );
            res.json({
                keepDays: await getKeepDays(db, SETTING_KEEP_DAYS), total: Number(count.total), photos: rows.map(toEntry),
                failures: failures.map((row) => ({ id: row.id, reason: row.reason || 'other', durationMs: Number(row.durationMs), time: Number(row.time) })),
            });
        } catch (error) {
            fail(res, 'Failed to load the photos')(error);
        }
    });

    // الصورة نفسها: للأدمن فقط، وتُعرض داخل الصفحة ولا تُنفَّذ كصفحة
    app.get('/api/admin/ai/reader/photos/:id/image', ...admin, async (req, res) => {
        try {
            const [rows] = await query('SELECT image, mime FROM reader_photos WHERE id = ?', [req.params.id]);
            if (!rows[0]) return res.status(404).json({ error: 'Photo not found' });
            res.set({
                'Content-Type': rows[0].mime,
                'Cache-Control': 'private, max-age=3600',
                'X-Content-Type-Options': 'nosniff',
                'Content-Security-Policy': "default-src 'none'; sandbox",
            });
            res.send(rows[0].image);
        } catch (error) {
            fail(res, 'Failed to load the photo')(error);
        }
    });

    // «هذي القراءة خطأ» مع الحرف الصحيح (اختياري)
    app.patch('/api/admin/ai/reader/photos/:id', ...admin, async (req, res) => {
        const { wrong, correctLetter } = req.body || {};
        const letter = typeof correctLetter === 'string' ? correctLetter.trim().slice(0, 40) : '';
        if (typeof wrong !== 'boolean') return res.status(400).json({ error: 'Say whether the reading is wrong' });
        try {
            // إذا رجعناها «صحيحة» نمسح الحرف الصحيح المكتوب
            const [result] = await query('UPDATE reader_photos SET wrong = ?, correct_letter = ? WHERE id = ?', [wrong ? 1 : 0, wrong && letter ? letter : null, req.params.id]);
            if (!result.affectedRows) return res.status(404).json({ error: 'Photo not found' });
            res.json({ wrong, correctLetter: wrong && letter ? letter : null });
        } catch (error) {
            fail(res, 'Failed to save the photo')(error);
        }
    });

    app.delete('/api/admin/ai/reader/photos/:id', ...admin, async (req, res) => {
        try {
            const [result] = await query('DELETE FROM reader_photos WHERE id = ?', [req.params.id]);
            if (!result.affectedRows) return res.status(404).json({ error: 'Photo not found' });
            res.json({ deleted: 1 });
        } catch (error) {
            fail(res, 'Failed to delete the photo')(error);
        }
    });

    // «احذف الكل»: حتى المعلَّمة خطأ
    app.delete('/api/admin/ai/reader/photos', ...admin, async (req, res) => {
        try {
            const [result] = await query('DELETE FROM reader_photos');
            res.json({ deleted: result.affectedRows });
        } catch (error) {
            fail(res, 'Failed to delete the photos')(error);
        }
    });

    // مدة الاحتفاظ بالأيام، والحذف يصير فوراً بالمدة الجديدة
    app.put('/api/admin/ai/reader/settings', ...admin, async (req, res) => {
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

module.exports = { savePhoto, registerReaderPhotoRoutes, startPhotoCleanup };
