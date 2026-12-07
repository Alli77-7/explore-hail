// Brings an existing database up to date with the columns this version of the server needs.
// Each column is probed with a zero-row SELECT (no information_schema / SHOW COLUMNS, which
// need server temp files), so running it again changes nothing.
// The same changes are in database/migrations/20261204_restaurant_waitlist.sql for manual use.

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
        // Same upgrade as database/allow_public_services.sql: establishments without a login.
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
    if (!(await hasColumn(db, 'phone_verifications', 'id'))) {
        await run(PHONE_VERIFICATIONS_TABLE, 'added phone_verifications table');
    }
    if (!(await hasColumn(db, 'activity_log', 'id'))) {
        await run(ACTIVITY_LOG_TABLE, 'added activity_log table');
    }
    if (!(await hasColumn(db, 'ai_usage', 'id'))) {
        await run(AI_USAGE_TABLE, 'added ai_usage table');
    }
}

const PHONE_VERIFICATIONS_TABLE = `CREATE TABLE IF NOT EXISTS phone_verifications (
    id INT AUTO_INCREMENT PRIMARY KEY,
    phone CHAR(9) NOT NULL,
    code_hash CHAR(64) NOT NULL,
    expires_at BIGINT NOT NULL,
    attempts TINYINT UNSIGNED NOT NULL DEFAULT 0,
    created_at BIGINT NOT NULL,
    INDEX idx_phone_verifications_phone (phone, created_at)
)`;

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

module.exports = { ensureSchema };
