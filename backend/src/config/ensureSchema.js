// Brings an existing database up to date with the columns this version of the server needs.
// Each column is probed with a zero-row SELECT (no information_schema / SHOW COLUMNS, which
// need server temp files), so running it again changes nothing.
// The same changes are in database/migrations/ (for example 20261204_restaurant_waitlist.sql) for manual use.

async function hasColumn(db, table, column) {
    try {
        await db.query(`SELECT \`${column}\` FROM \`${table}\` LIMIT 0`);
        return true;
    } catch (error) {
        if (error.code === 'ER_BAD_FIELD_ERROR' || error.code === 'ER_NO_SUCH_TABLE') return false;
        throw error;
    }
}

async function ensureSchema(pool) {
    const db = pool.promise();
    const run = async (sql, note) => {
        await db.query(sql);
        console.log(`Database updated: ${note}`);
    };

    if (!(await hasColumn(db, 'service_providers', 'queue_open'))) {
        await run('ALTER TABLE service_providers ADD COLUMN queue_open TINYINT(1) NOT NULL DEFAULT 0', 'added service_providers.queue_open');
        // Establishments can appear in the catalog before they have a login.
        await run('ALTER TABLE service_providers MODIFY user_id INT NULL', 'service_providers.user_id is now optional');
    }
    if (!(await hasColumn(db, 'bookings', 'guest_name'))) {
        await run('ALTER TABLE bookings ADD COLUMN guest_name VARCHAR(100) NULL AFTER tourist_id', 'added bookings.guest_name');
        // Guests may book without an email, so a booking no longer needs a tourist account.
        await run('ALTER TABLE bookings MODIFY tourist_id INT NULL', 'bookings.tourist_id is now optional');
    }
    if (!(await hasColumn(db, 'bookings', 'source'))) {
        await run("ALTER TABLE bookings ADD COLUMN source ENUM('online', 'walk_in') NOT NULL DEFAULT 'online'", 'added bookings.source');
    }
    if (!(await hasColumn(db, 'service_providers', 'minutes_per_group'))) {
        await run('ALTER TABLE service_providers ADD COLUMN minutes_per_group TINYINT UNSIGNED NOT NULL DEFAULT 10', 'added service_providers.minutes_per_group');
    }
    if (!(await hasColumn(db, 'bookings', 'called_at'))) {
        await run('ALTER TABLE bookings ADD COLUMN called_at TIMESTAMP NULL DEFAULT NULL', 'added bookings.called_at');
    }
    if (!(await hasColumn(db, 'bookings', 'sms_soon_sent'))) {
        await run('ALTER TABLE bookings ADD COLUMN sms_soon_sent TINYINT(1) NOT NULL DEFAULT 0', 'added bookings.sms_soon_sent');
    }
    if (!(await hasColumn(db, 'activity_log', 'id'))) {
        await run(ACTIVITY_LOG_TABLE, 'added activity_log table');
    }
    if (!(await hasColumn(db, 'ai_usage', 'id'))) {
        await run(AI_USAGE_TABLE, 'added ai_usage table');
    }
    if (!(await hasColumn(db, 'app_settings', 'name'))) {
        await run(APP_SETTINGS_TABLE, 'added app_settings table');
    }
    if (!(await hasColumn(db, 'reader_photos', 'id'))) {
        await run(READER_PHOTOS_TABLE, 'added reader_photos table');
    }
    if (!(await hasColumn(db, 'aja_messages', 'id'))) {
        await run(AJA_MESSAGES_TABLE, 'added aja_messages table');
    }
    if (!(await hasColumn(db, 'aja_messages', 'usage_id'))) {
        await run('ALTER TABLE aja_messages ADD COLUMN usage_id INT NULL, ADD INDEX idx_aja_messages_usage (usage_id)', 'added aja_messages.usage_id');
    }
    if (!(await hasColumn(db, 'service_providers', 'description_ar'))) {
        await run('ALTER TABLE service_providers ADD COLUMN description_ar TEXT NULL AFTER description', 'added service_providers.description_ar');
    }
    if (!(await hasColumn(db, 'planner_requests', 'id'))) {
        await run(PLANNER_REQUESTS_TABLE, 'added planner_requests table');
    }
}

// Devices that asked for a notification when a waiting guest's turn comes (Web Push).
const PUSH_SUBSCRIPTIONS_TABLE = `CREATE TABLE IF NOT EXISTS push_subscriptions (
    id INT AUTO_INCREMENT PRIMARY KEY,
    booking_id INT NOT NULL,
    endpoint VARCHAR(500) NOT NULL,
    p256dh VARCHAR(200) NOT NULL,
    auth VARCHAR(100) NOT NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    INDEX idx_push_subscriptions_booking (booking_id),
    FOREIGN KEY (booking_id) REFERENCES bookings(id) ON DELETE CASCADE
)`;

// Platform activity log: who did what and when (written by activityLog.js).
const ACTIVITY_LOG_TABLE = `CREATE TABLE IF NOT EXISTS activity_log (
    id INT AUTO_INCREMENT PRIMARY KEY,
    actor VARCHAR(80) NULL,
    actor_role VARCHAR(20) NULL,
    action VARCHAR(40) NOT NULL,
    target VARCHAR(200) NULL,
    target_ar VARCHAR(200) NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
)`;

// How often the AI features are used and fail (written by aiStats.js). No visitor input is stored.
const AI_USAGE_TABLE = `CREATE TABLE IF NOT EXISTS ai_usage (
    id INT AUTO_INCREMENT PRIMARY KEY,
    service VARCHAR(20) NOT NULL,
    ok TINYINT(1) NOT NULL,
    reason VARCHAR(20) NULL,
    duration_ms INT UNSIGNED NOT NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    INDEX idx_ai_usage_service (service, id)
)`;

// Settings the admin changes from the dashboard, one row each (e.g. how long reader photos are kept).
const APP_SETTINGS_TABLE = `CREATE TABLE IF NOT EXISTS app_settings (
    name VARCHAR(60) PRIMARY KEY,
    value VARCHAR(200) NOT NULL
)`;

// Photos the letter reader looked at, with its answer, for the admin to check (written by readerPhotos.js).
// usage_id is the matching ai_usage row; wrong/correct_letter are the admin's marks.
const READER_PHOTOS_TABLE = `CREATE TABLE IF NOT EXISTS reader_photos (
    id INT AUTO_INCREMENT PRIMARY KEY,
    usage_id INT NULL,
    image MEDIUMBLOB NOT NULL,
    mime VARCHAR(30) NOT NULL,
    prediction TEXT NOT NULL,
    wrong TINYINT(1) NOT NULL DEFAULT 0,
    correct_letter VARCHAR(40) NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    INDEX idx_reader_photos_created (created_at)
)`;

// What visitors and Aja (the assistant) said to each other, for the admin to review (written by ajaChats.js).
// rating is the visitor's thumbs up/down on an assistant reply; usage_id is the matching ai_usage row.
const AJA_MESSAGES_TABLE = `CREATE TABLE IF NOT EXISTS aja_messages (
    id INT AUTO_INCREMENT PRIMARY KEY,
    conversation_id VARCHAR(64) NOT NULL,
    role ENUM('user', 'assistant') NOT NULL,
    content TEXT NOT NULL,
    reply_id VARCHAR(40) NULL,
    language CHAR(2) NOT NULL DEFAULT 'ar',
    rating ENUM('up', 'down') NULL,
    usage_id INT NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    INDEX idx_aja_messages_chat (conversation_id, id),
    INDEX idx_aja_messages_reply (reply_id),
    INDEX idx_aja_messages_usage (usage_id)
)`;

// What a visitor asked the trip planner and the plan it got back, for the admin to review (written by plannerRequests.js).
// request is the visitor's JSON (days, interests, free text, language, revision feedback); plan is NULL when the request failed.
const PLANNER_REQUESTS_TABLE = `CREATE TABLE IF NOT EXISTS planner_requests (
    id INT AUTO_INCREMENT PRIMARY KEY,
    usage_id INT NOT NULL,
    request TEXT NOT NULL,
    plan MEDIUMTEXT NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    UNIQUE INDEX idx_planner_requests_usage (usage_id),
    INDEX idx_planner_requests_created (created_at)
)`;

module.exports = { ensureSchema };
