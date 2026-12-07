-- Platform activity log (the server also creates it on start: backend/src/config/ensureSchema.js)
USE explore_hail;

CREATE TABLE IF NOT EXISTS activity_log (
    id INT AUTO_INCREMENT PRIMARY KEY,
    actor VARCHAR(80) NULL,
    actor_role VARCHAR(20) NULL,
    action VARCHAR(40) NOT NULL,
    target VARCHAR(200) NULL,
    target_ar VARCHAR(200) NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);
