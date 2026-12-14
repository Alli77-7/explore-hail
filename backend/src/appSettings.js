// مدة الاحتفاظ بالبيانات اللي يحفظها النظام (صور القارئ، محادثات أجا). الأدمن يحدّدها من لوحة التحكم
// وتنحفظ في جدول app_settings، سطر لكل إعداد.
const DEFAULT_KEEP_DAYS = 100;
const MAX_KEEP_DAYS = 3650;

const validKeepDays = (days) => Number.isInteger(days) && days >= 1 && days <= MAX_KEEP_DAYS;

async function getKeepDays(db, name, fallback = DEFAULT_KEEP_DAYS) {
    const [rows] = await db.promise().execute('SELECT value FROM app_settings WHERE name = ?', [name]);
    const days = Number(rows[0]?.value);
    return validKeepDays(days) ? days : fallback;
}

async function saveKeepDays(db, name, days) {
    await db.promise().execute(
        'INSERT INTO app_settings (name, value) VALUES (?, ?) ON DUPLICATE KEY UPDATE value = VALUES(value)',
        [name, String(days)],
    );
}

module.exports = { DEFAULT_KEEP_DAYS, MAX_KEEP_DAYS, validKeepDays, getKeepDays, saveKeepDays };
