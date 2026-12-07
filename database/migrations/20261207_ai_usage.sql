-- AI usage counters (the server also creates it on start: backend/src/config/ensureSchema.js)
USE explore_hail;

CREATE TABLE IF NOT EXISTS ai_usage (
    id INT AUTO_INCREMENT PRIMARY KEY,
    service VARCHAR(20) NOT NULL,
    ok TINYINT(1) NOT NULL,
    reason VARCHAR(20) NULL,
    duration_ms INT UNSIGNED NOT NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    INDEX idx_ai_usage_service (service, id)
);
