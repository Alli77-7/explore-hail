-- Restaurant waitlist: restaurants open/close their queue, staff add walk-in guests,
-- and guests may book with just a phone number (no email / account needed).
-- The backend applies these automatically on start (backend/src/config/ensureSchema.js);
-- this file is for applying them by hand. Skip any line whose column already exists.
USE explore_hail;

ALTER TABLE service_providers ADD COLUMN queue_open TINYINT(1) NOT NULL DEFAULT 0;
ALTER TABLE service_providers MODIFY user_id INT NULL;
ALTER TABLE bookings ADD COLUMN guest_name VARCHAR(100) NULL AFTER tourist_id;
ALTER TABLE bookings ADD COLUMN source ENUM('online', 'walk_in') NOT NULL DEFAULT 'online';
ALTER TABLE bookings MODIFY tourist_id INT NULL;

-- Wait estimates, call time, SMS alerts and phone verification.
ALTER TABLE service_providers ADD COLUMN minutes_per_group TINYINT UNSIGNED NOT NULL DEFAULT 10;
ALTER TABLE bookings ADD COLUMN called_at TIMESTAMP NULL DEFAULT NULL;
ALTER TABLE bookings ADD COLUMN sms_soon_sent TINYINT(1) NOT NULL DEFAULT 0;
CREATE TABLE IF NOT EXISTS phone_verifications (
    id INT AUTO_INCREMENT PRIMARY KEY,
    phone CHAR(9) NOT NULL,
    code_hash CHAR(64) NOT NULL,
    expires_at BIGINT NOT NULL,
    attempts TINYINT UNSIGNED NOT NULL DEFAULT 0,
    created_at BIGINT NOT NULL,
    INDEX idx_phone_verifications_phone (phone, created_at)
);

-- Web Push notifications for waiting guests.
CREATE TABLE IF NOT EXISTS push_subscriptions (
    id INT AUTO_INCREMENT PRIMARY KEY,
    booking_id INT NOT NULL,
    endpoint VARCHAR(500) NOT NULL,
    p256dh VARCHAR(200) NOT NULL,
    auth VARCHAR(100) NOT NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    INDEX idx_push_subscriptions_booking (booking_id),
    FOREIGN KEY (booking_id) REFERENCES bookings(id) ON DELETE CASCADE
);
