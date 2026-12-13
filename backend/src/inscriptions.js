// Thamudic letter recognition: the visitor's photo goes to the Python AI service (ai/src/app.py)
// and its answer comes back. The photo is never written to disk: a successful reading is kept in the
// database (readerPhotos.js) so the admin can see the photo and check the answer.
const multer = require('multer');
const { recordAiUse, aiServiceUrl } = require('./aiStats');
const { savePhoto } = require('./readerPhotos');

const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
const IMAGE_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/bmp']);
const AI_TIMEOUT_MS = 20 * 1000;

const upload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: MAX_IMAGE_BYTES, files: 1 },
    fileFilter: (req, file, callback) => {
        if (IMAGE_TYPES.has(file.mimetype)) return callback(null, true);
        const error = new Error('Unsupported image type');
        error.code = 'INVALID_IMAGE_TYPE';
        callback(error);
    },
});

function registerInscriptionRoutes(app, { db, createLimiter, envNumber }) {
    // Each prediction keeps the AI service's processor busy: a fair number per address
    // (INSCRIPTION_IP_LIMIT, default 30 in 10 minutes).
    const predictions = createLimiter({ windowMs: 10 * 60 * 1000, max: envNumber('INSCRIPTION_IP_LIMIT', 30) });

    app.post('/api/inscriptions/predict', (req, res) => {
        if (predictions.hit(req.ip)) {
            return res.status(429).json({ code: 'TOO_MANY_PREDICTIONS', retryAfter: predictions.retryAfter(req.ip), error: 'Too many images. Try again later.' });
        }
        upload.single('image')(req, res, async (uploadError) => {
            if (uploadError) {
                if (uploadError.code === 'LIMIT_FILE_SIZE') return res.status(413).json({ code: 'IMAGE_TOO_LARGE', error: 'Image must be 5 MB or smaller' });
                if (uploadError.code === 'INVALID_IMAGE_TYPE') return res.status(400).json({ code: 'INVALID_IMAGE_TYPE', error: 'Only JPG, PNG, WEBP and BMP images are supported' });
                return res.status(400).json({ code: 'UPLOAD_FAILED', error: 'Image upload failed' });
            }
            if (!req.file) return res.status(400).json({ code: 'IMAGE_REQUIRED', error: 'An image is required' });

            const form = new FormData();
            form.append('file', new Blob([req.file.buffer], { type: req.file.mimetype }), 'upload');
            // The admin's AI tab counts every reading that reaches the AI service.
            const startedAt = Date.now();
            let response;
            try {
                response = await fetch(`${aiServiceUrl()}/predict`, { method: 'POST', body: form, signal: AbortSignal.timeout(AI_TIMEOUT_MS) });
            } catch (error) {
                console.error('Inscription AI service unreachable:', error.message);
                await recordAiUse(db, 'reader', startedAt, 'unavailable');
                return res.status(503).json({ code: 'AI_UNAVAILABLE', error: 'Letter recognition is not available right now' });
            }

            let body = null;
            try { body = await response.json(); } catch { /* not JSON */ }
            if (response.ok && body?.prediction) {
                const usageId = await recordAiUse(db, 'reader', startedAt);
                await savePhoto(db, { buffer: req.file.buffer, mime: req.file.mimetype, prediction: body.prediction, usageId });
                return res.json({ prediction: body.prediction });
            }
            if ([400, 413, 422].includes(response.status)) {
                await recordAiUse(db, 'reader', startedAt, 'unreadable');
                return res.status(400).json({ code: 'UNREADABLE_IMAGE', error: 'Could not read this image' });
            }
            console.error('Inscription AI service answered', response.status);
            const unavailable = response.status === 503;
            await recordAiUse(db, 'reader', startedAt, unavailable ? 'unavailable' : 'failed');
            return res.status(unavailable ? 503 : 502).json({
                code: unavailable ? 'AI_UNAVAILABLE' : 'AI_FAILED',
                error: unavailable ? 'Letter recognition is not available right now' : 'Letter recognition failed',
            });
        });
    });
}

module.exports = { registerInscriptionRoutes };
