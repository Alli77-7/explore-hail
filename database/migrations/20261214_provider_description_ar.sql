-- Arabic description of an establishment (the server also adds it on start: backend/src/config/ensureSchema.js)
USE explore_hail;

ALTER TABLE service_providers ADD COLUMN description_ar TEXT NULL AFTER description;
