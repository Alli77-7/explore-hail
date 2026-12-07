// إدارة المعالم السياحية من لوحة الأدمن: إضافة، تعديل، حذف، وصورة المعلم.
// قراءة المعالم نفسها تتم من GET /api/attractions (العام) في server.js
const path = require('node:path');
const fs = require('node:fs');
const { randomUUID } = require('node:crypto');
const multer = require('multer');
const { requireAuth, requireAdmin } = require('./auth');
const { isGoogleMapsUrl } = require('./services/googleRatings');

const CATEGORIES = ['historical', 'natural', 'cultural', 'adventure'];

// الصور المرفوعة تبدأ بـ attraction- . الصور الأصلية للمشروع في نفس المجلد ولا تُحذف أبداً
const imagesDir = path.join(__dirname, '../uploads/attractions-img');
const UPLOADED_PREFIX = 'attraction-';
const imageExtensions = { 'image/jpeg': '.jpg', 'image/png': '.png', 'image/webp': '.webp' };

const upload = multer({
    storage: multer.diskStorage({
        destination: imagesDir,
        // الامتداد من نوع الملف المقبول وليس من اسمه، حتى لا يُحفظ ملف مثل x.html
        filename: (req, file, callback) => {
            callback(null, `${UPLOADED_PREFIX}${Number(req.params.id)}-${Date.now()}-${randomUUID().slice(0, 8)}${imageExtensions[file.mimetype]}`);
        },
    }),
    limits: { fileSize: 5 * 1024 * 1024 },
    fileFilter: (req, file, callback) => {
        if (imageExtensions[file.mimetype]) return callback(null, true);
        const error = new Error('Unsupported image type');
        error.code = 'INVALID_IMAGE_TYPE';
        callback(error);
    },
});

function removeUploadedImage(imageUrl) {
    const fileName = path.basename(String(imageUrl || ''));
    if (fileName.startsWith(UPLOADED_PREFIX)) fs.unlink(path.join(imagesDir, fileName), () => {});
}

const text = (value, max) => (typeof value === 'string' ? value.trim().slice(0, max) : '');

// رقم بين 0 والحد الأعلى. الفارغ يعني 0، وغير ذلك null (مرفوض)
function numberUpTo(value, max) {
    if (value === undefined || value === null || String(value).trim() === '') return 0;
    const number = Number(value);
    return Number.isFinite(number) && number >= 0 && number <= max ? number : null;
}

// يقرأ بيانات المعلم من الطلب ويتحقق منها: يرجع { values } أو { problem }
function readAttraction(body = {}) {
    const values = {
        name: text(body.name, 150),
        name_ar: text(body.nameAr, 150),
        description: text(body.description, 2000),
        description_ar: text(body.descriptionAr, 2000),
        category: text(body.category, 50),
        price: numberUpTo(body.price, 999999),
        rating: numberUpTo(body.rating, 5),
        google_map_url: text(body.googleMapsUrl, 500) || null,
    };
    if (!values.name || !values.name_ar || !values.description || !values.description_ar) {
        return { problem: 'Name and description are required in Arabic and English' };
    }
    if (!CATEGORIES.includes(values.category)) return { problem: 'Choose a valid category' };
    if (values.price === null) return { problem: 'Price must be zero or more' };
    if (values.rating === null) return { problem: 'Rating must be between 0 and 5' };
    if (values.google_map_url && !isGoogleMapsUrl(values.google_map_url)) {
        return { problem: 'Paste a Google Maps link (https://maps.app.goo.gl/... or https://www.google.com/maps/...)' };
    }
    return { values };
}

function registerAdminAttractionRoutes(app, { db, requireDatabase }) {
    const guard = [requireAuth, requireAdmin, requireDatabase];

    app.post('/api/admin/attractions', ...guard, async (req, res) => {
        const { values, problem } = readAttraction(req.body);
        if (problem) return res.status(400).json({ error: problem });
        try {
            const columns = Object.keys(values);
            const [result] = await db.promise().execute(
                `INSERT INTO attractions (${columns.join(', ')}) VALUES (${columns.map(() => '?').join(', ')})`,
                Object.values(values),
            );
            res.status(201).json({ id: result.insertId });
        } catch (error) {
            console.error('Create attraction failed:', error.message);
            res.status(500).json({ error: 'Failed to save the attraction' });
        }
    });

    app.patch('/api/admin/attractions/:id', ...guard, async (req, res) => {
        const { values, problem } = readAttraction(req.body);
        if (problem) return res.status(400).json({ error: problem });
        try {
            const assignments = Object.keys(values).map(column => `${column} = ?`).join(', ');
            const [result] = await db.promise().execute(
                `UPDATE attractions SET ${assignments} WHERE id = ?`,
                [...Object.values(values), req.params.id],
            );
            if (!result.affectedRows) return res.status(404).json({ error: 'Attraction not found' });
            res.json({ id: Number(req.params.id) });
        } catch (error) {
            console.error('Update attraction failed:', error.message);
            res.status(500).json({ error: 'Failed to save the attraction' });
        }
    });

    app.delete('/api/admin/attractions/:id', ...guard, async (req, res) => {
        try {
            const [rows] = await db.promise().execute('SELECT image_url FROM attractions WHERE id = ?', [req.params.id]);
            if (!rows.length) return res.status(404).json({ error: 'Attraction not found' });
            await db.promise().execute('DELETE FROM attractions WHERE id = ?', [req.params.id]);
            removeUploadedImage(rows[0].image_url);
            res.json({ deleted: true });
        } catch (error) {
            console.error('Delete attraction failed:', error.message);
            res.status(500).json({ error: 'Failed to delete the attraction' });
        }
    });

    app.post('/api/admin/attractions/:id/image', ...guard, (req, res) => {
        upload.single('image')(req, res, async (uploadError) => {
            if (uploadError) {
                const message = uploadError.code === 'LIMIT_FILE_SIZE'
                    ? 'Image must be 5 MB or smaller'
                    : uploadError.code === 'INVALID_IMAGE_TYPE'
                        ? 'Only JPG, PNG, and WEBP images are supported'
                        : 'Image upload failed';
                return res.status(400).json({ error: message });
            }
            if (!req.file) return res.status(400).json({ error: 'An image is required' });
            const imageUrl = `/uploads/attractions-img/${req.file.filename}`;
            try {
                const [rows] = await db.promise().execute('SELECT image_url FROM attractions WHERE id = ?', [req.params.id]);
                if (!rows.length) {
                    removeUploadedImage(imageUrl);
                    return res.status(404).json({ error: 'Attraction not found' });
                }
                await db.promise().execute('UPDATE attractions SET image_url = ? WHERE id = ?', [imageUrl, req.params.id]);
                removeUploadedImage(rows[0].image_url);
                res.json({ imageUrl });
            } catch (error) {
                removeUploadedImage(imageUrl);
                console.error('Attraction image upload failed:', error.message);
                res.status(500).json({ error: 'Failed to upload the picture' });
            }
        });
    });
}

module.exports = { registerAdminAttractionRoutes };
