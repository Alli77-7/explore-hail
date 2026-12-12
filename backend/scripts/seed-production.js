const bcrypt = require('bcryptjs');
const crypto = require('node:crypto');
const fs = require('fs');
const path = require('path');
const db = require('../src/config/database');
const attractions = require('../src/data/attractions.json');
const services = require('../src/data/services.json');

// Passwords are never written here. A new account gets SEED_<USERNAME>_PASSWORD from the
// environment (e.g. SEED_ADMIN_PASSWORD), or a random one printed once. An account that
// already exists keeps its password: running the seed again must not reset it.
const accounts = [
    ['flox', 'مطعم Flox', 'flox'],
    ['roga', 'مطعم Roga Roko', 'roga-roko'],
    ['hotel', 'فندق جولدن توليب حائل', 'golden-tulip'],
    ['millennium', 'فندق ميلينيوم حائل', 'millennium'],
];

function passwordFor(username) {
    const fromEnv = process.env[`SEED_${username.toUpperCase()}_PASSWORD`];
    if (fromEnv && fromEnv.length >= 8) return { password: fromEnv, generated: false };
    return { password: crypto.randomBytes(12).toString('base64url'), generated: true };
}

// Creates the login if it doesn't exist; an existing one only gets its name and role updated.
async function ensureAccount(connection, { username, fullName, userType }) {
    const [existing] = await connection.query('SELECT id FROM users WHERE username = ? LIMIT 1', [username]);
    if (existing[0]) {
        await connection.query('UPDATE users SET full_name = ?, user_type = ? WHERE id = ?', [fullName, userType, existing[0].id]);
        return;
    }
    const { password, generated } = passwordFor(username);
    await connection.query(
        `INSERT INTO users (full_name, email, username, password, user_type) VALUES (?, ?, ?, ?, ?)`,
        [fullName, `${username}@explore-hail.local`, username, await bcrypt.hash(password, 12), userType],
    );
    console.log(generated ? `Created ${username} with password: ${password}  (shown once, save it now)` : `Created ${username} with the password from SEED_${username.toUpperCase()}_PASSWORD`);
}

const serviceTranslations = [
    ['golden-tulip', 'فندق جولدن توليب حائل', 'فندق', 'طريق الملك عبدالعزيز، حائل'],
    ['millennium', 'فندق ميلينيوم حائل', 'فندق فاخر', 'حائل، المملكة العربية السعودية'],
    ['roga-roko', 'مطعم روغو روكا الإيطالي', 'مطعم إيطالي', 'حائل، المملكة العربية السعودية'],
    ['flox', 'مطعم فلوكس', 'مطعم راقٍ', 'حائل، المملكة العربية السعودية'],
    ['rumlah', 'محمية رملة', 'محمية وتجربة سياحية', 'منطقة حائل، المملكة العربية السعودية'],
    ['geisha', 'جيشا كافيه', 'كافيه', 'حائل، المملكة العربية السعودية'],
    ['sakura', 'ساكورا كافيه', 'كافيه', 'حائل، المملكة العربية السعودية'],
    ['peacock', 'الطاووس كافيه', 'كافيه', 'حائل، المملكة العربية السعودية'],
    ['eveness', 'إيفينس كافيه', 'كافيه عصري', 'حائل، المملكة العربية السعودية'],
    ['al-tone', 'التون كافيه', 'كافيه', 'حائل، المملكة العربية السعودية'],
    ['trip-cars', 'سيارات وتجهيز الرحلات', 'سيارات وتجهيز رحلات', 'حائل، المملكة العربية السعودية'],
];

// A new database starts empty. The catalog comes from the same JSON files the demo mode uses, so
// every developer and the deployed site start with the same places. A table that already has rows
// is left alone: places added, edited or deleted from the admin dashboard are never touched.
async function seedCatalog(connection) {
    const [[attractionCount]] = await connection.query('SELECT COUNT(*) AS total FROM attractions');
    if (Number(attractionCount.total) === 0) {
        for (const item of attractions) {
            await connection.query(
                `INSERT INTO attractions (name, name_ar, description, description_ar, google_map_url, category, rating, price, image_url, has_inscriptions)
                 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
                [item.name, item.name_ar, item.description, item.description_ar, item.google_map_url, item.category, item.rating, item.price, item.image_url, item.has_inscriptions ? 1 : 0],
            );
        }
        console.log(`Attraction catalog seeded (${attractions.length})`);
    }

    const [[serviceCount]] = await connection.query('SELECT COUNT(*) AS total FROM service_providers');
    if (Number(serviceCount.total) === 0) {
        for (const item of services) {
            await connection.query(
                `INSERT INTO service_providers (slug, business_name, name_ar, category, type_label, type_label_ar, description, contact_info, rating, price_range, price_range_ar, location, location_ar, image_url)
                 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
                [item.id, item.name, item.nameAr, item.type, item.typeLabel, item.typeLabelAr, item.description, item.contact, item.rating, item.price, item.priceAr, item.location, item.locationAr, item.image],
            );
        }
        console.log(`Services seeded (${services.length})`);
    }
}

(async () => {
    const connection = db.promise();
    // Places first: the accounts below are linked to them by slug.
    await seedCatalog(connection);
    // Migrate the original demo usernames to the production usernames.
    await connection.query("UPDATE users SET username='admin', email='admin@explore-hail.local' WHERE username='flox' AND user_type='admin'");
    await connection.query("UPDATE users SET username='flox', email='flox@explore-hail.local' WHERE username='restaurant' AND user_type='provider'");
    await ensureAccount(connection, { username: 'admin', fullName: 'Explore Hail Admin', userType: 'admin' });
    for (const [username, fullName, slug] of accounts) {
        await ensureAccount(connection, { username, fullName, userType: 'provider' });
        await connection.query(
            `UPDATE service_providers sp JOIN users u ON u.username = ? SET sp.user_id = u.id WHERE sp.slug = ?`,
            [username, slug],
        );
    }

    const attractionImageMigration = fs.readFileSync(
        path.join(__dirname, '../../database/migrate_attraction_images.sql'),
        'utf8',
    );
    for (const statement of attractionImageMigration.split(';').map(item => item.trim()).filter(Boolean)) {
        if (!/^USE\s+/i.test(statement)) await connection.query(statement);
    }

    for (const [slug, nameAr, typeLabelAr, locationAr] of serviceTranslations) {
        await connection.query(
            'UPDATE service_providers SET name_ar = ?, type_label_ar = ?, location_ar = ? WHERE slug = ?',
            [nameAr, typeLabelAr, locationAr, slug],
        );
    }

    console.log('Production provider accounts seeded');
    process.exit(0);
})().catch(error => { console.error(error); process.exit(1); });
