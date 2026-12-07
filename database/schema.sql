CREATE DATABASE IF NOT EXISTS explore_hail
  CHARACTER SET utf8mb4
  COLLATE utf8mb4_unicode_ci;

USE explore_hail;

CREATE TABLE users (
    id INT AUTO_INCREMENT PRIMARY KEY,
    full_name VARCHAR(100) NOT NULL,
    email VARCHAR(150) NOT NULL UNIQUE,
    username VARCHAR(80) NULL UNIQUE,
    password VARCHAR(255) NOT NULL,
    user_type ENUM('tourist', 'provider', 'admin') NOT NULL DEFAULT 'tourist',
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE attractions (
    id INT AUTO_INCREMENT PRIMARY KEY,
    name VARCHAR(150) NOT NULL,
    name_ar VARCHAR(150),
    description TEXT,
    description_ar TEXT,
    google_map_url VARCHAR(500),
    category VARCHAR(50),
    rating DECIMAL(2, 1) DEFAULT 0.0,
    price DECIMAL(8, 2) DEFAULT 0.00,
    image_url VARCHAR(500),
    has_inscriptions BOOLEAN DEFAULT FALSE,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE inscriptions (
    id INT AUTO_INCREMENT PRIMARY KEY,
    attraction_id INT NOT NULL,
    inscription_type VARCHAR(50),
    image_url VARCHAR(500),
    original_script_desc TEXT,
    translated_text TEXT,
    accuracy_score DECIMAL(5, 2),
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (attraction_id) REFERENCES attractions(id)
        ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE TABLE service_providers (
    id INT AUTO_INCREMENT PRIMARY KEY,
    user_id INT NULL,
    slug VARCHAR(80) UNIQUE,
    business_name VARCHAR(150) NOT NULL,
    name_ar VARCHAR(150),
    category VARCHAR(50),
    type_label VARCHAR(100),
    type_label_ar VARCHAR(100),
    description TEXT,
    contact_info VARCHAR(100),
    rating DECIMAL(2, 1) DEFAULT 0.0,
    price_range VARCHAR(50),
    price_range_ar VARCHAR(100),
    location VARCHAR(200),
    location_ar VARCHAR(200),
    image_url VARCHAR(500),
    google_place_id VARCHAR(120),
    google_maps_url VARCHAR(500),
    google_rating_count INT,
    google_rating_updated_at DATETIME,
    queue_open TINYINT(1) NOT NULL DEFAULT 0,
    minutes_per_group TINYINT UNSIGNED NOT NULL DEFAULT 10,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (user_id) REFERENCES users(id)
        ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE TABLE bookings (
    id INT AUTO_INCREMENT PRIMARY KEY,
    tourist_id INT NULL,
    guest_name VARCHAR(100) NULL,
    provider_id INT NOT NULL,
    booking_date DATETIME NULL,
    check_in_date DATE NULL,
    check_out_date DATE NULL,
    room_type VARCHAR(80),
    room_price DECIMAL(10, 2),
    queue_position INT,
    -- جديد — يخزن قرار مقدم الخدمة عند رفض الحجز.
    status ENUM('pending', 'confirmed', 'rejected', 'cancelled', 'completed') NOT NULL DEFAULT 'pending',
    total_price DECIMAL(10, 2) NOT NULL,
    phone VARCHAR(20),
    num_adults INT DEFAULT 1,
    num_children INT DEFAULT 0,
    notes TEXT,
    source ENUM('online', 'walk_in') NOT NULL DEFAULT 'online',
    called_at TIMESTAMP NULL DEFAULT NULL,
    sms_soon_sent TINYINT(1) NOT NULL DEFAULT 0,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (tourist_id) REFERENCES users(id)
        ON DELETE CASCADE ON UPDATE CASCADE,
    FOREIGN KEY (provider_id) REFERENCES service_providers(id)
        ON DELETE CASCADE ON UPDATE CASCADE
);

-- SMS codes that confirm a guest owns the phone number they join a restaurant queue with.
CREATE TABLE phone_verifications (
    id INT AUTO_INCREMENT PRIMARY KEY,
    phone CHAR(9) NOT NULL,
    code_hash CHAR(64) NOT NULL,
    expires_at BIGINT NOT NULL,
    attempts TINYINT UNSIGNED NOT NULL DEFAULT 0,
    created_at BIGINT NOT NULL,
    INDEX idx_phone_verifications_phone (phone, created_at)
);

-- Devices that asked for a notification when a waiting guest's turn comes (Web Push).
CREATE TABLE push_subscriptions (
    id INT AUTO_INCREMENT PRIMARY KEY,
    booking_id INT NOT NULL,
    endpoint VARCHAR(500) NOT NULL,
    p256dh VARCHAR(200) NOT NULL,
    auth VARCHAR(100) NOT NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    INDEX idx_push_subscriptions_booking (booking_id),
    FOREIGN KEY (booking_id) REFERENCES bookings(id) ON DELETE CASCADE
);

-- Platform activity log: who did what and when (backend/src/activityLog.js).
CREATE TABLE activity_log (
    id INT AUTO_INCREMENT PRIMARY KEY,
    actor VARCHAR(80) NULL,
    actor_role VARCHAR(20) NULL,
    action VARCHAR(40) NOT NULL,
    target VARCHAR(200) NULL,
    target_ar VARCHAR(200) NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- How often the AI features are used and fail (backend/src/aiStats.js).
CREATE TABLE ai_usage (
    id INT AUTO_INCREMENT PRIMARY KEY,
    service VARCHAR(20) NOT NULL,
    ok TINYINT(1) NOT NULL,
    reason VARCHAR(20) NULL,
    duration_ms INT UNSIGNED NOT NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    INDEX idx_ai_usage_service (service, id)
);
