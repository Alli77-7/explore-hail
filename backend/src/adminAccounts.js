// حسابات الإدارة: عرض المدراء، إضافة مدير، تغيير كلمة سري، وحذف مدير.
// كل الروابط هنا للأدمن فقط: requireAuth (مسجل دخول) ثم requireAdmin (صلاحيته أدمن).
const bcrypt = require('bcryptjs');
const { requireAuth, requireAdmin, issueToken, setSessionCookie, verifyPassword } = require('./auth');

const isValidPassword = (value) => typeof value === 'string' && value.length >= 8 && value.length <= 200;
const PASSWORD_RULE = { code: 'INVALID_PASSWORD', error: 'Password must be 8 to 200 characters' };

function registerAdminAccountRoutes(app, { db, requireDatabase, createLimiter, usernamePattern }) {
    const guard = [requireAuth, requireAdmin, requireDatabase];
    // من يكتب كلمة السر الحالية غلط 8 مرات ينتظر ربع ساعة، حتى لا تُخمَّن من جلسة مفتوحة
    const wrongPasswords = createLimiter({ windowMs: 15 * 60 * 1000, max: 8 });

    // قائمة المدراء (بدون كلمات السر)
    app.get('/api/admin/accounts', ...guard, async (req, res) => {
        try {
            const [rows] = await db.promise().execute(
                `SELECT id, username, full_name FROM users
                 WHERE user_type = 'admin' AND username IS NOT NULL ORDER BY id`,
            );
            res.json(rows.map(row => ({
                id: row.id,
                username: row.username,
                fullName: row.full_name,
                isMe: row.id === Number(req.auth.sub),
            })));
        } catch (error) {
            console.error('Admin accounts failed:', error.message);
            res.status(500).json({ error: 'Failed to load admin accounts' });
        }
    });

    // إضافة مدير جديد
    app.post('/api/admin/accounts', ...guard, async (req, res) => {
        const { username, password, fullName } = req.body || {};
        const name = typeof username === 'string' ? username.trim().toLowerCase() : '';
        if (!usernamePattern.test(name)) {
            return res.status(400).json({ code: 'INVALID_USERNAME', error: 'Username must be 3-40 English letters, numbers, dot, dash or underscore' });
        }
        if (!isValidPassword(password)) return res.status(400).json(PASSWORD_RULE);

        const displayName = (typeof fullName === 'string' && fullName.trim().slice(0, 100)) || name;
        try {
            // تُحفظ كلمة السر مشفرة، ولا تُحفظ كما كُتبت أبداً
            const hash = await bcrypt.hash(password, 12);
            const [result] = await db.promise().execute(
                `INSERT INTO users (full_name, email, username, password, user_type) VALUES (?, ?, ?, ?, 'admin')`,
                [displayName, `${name}@explore-hail.local`, name, hash],
            );
            res.status(201).json({ id: result.insertId, username: name, fullName: displayName, isMe: false });
        } catch (error) {
            if (error.code === 'ER_DUP_ENTRY') return res.status(409).json({ code: 'USERNAME_TAKEN', error: 'Username already exists' });
            console.error('Create admin failed:', error.message);
            res.status(500).json({ error: 'Failed to create admin account' });
        }
    });

    // تغيير كلمة سري أنا (لازم أكتب الحالية)
    app.patch('/api/admin/accounts/me/password', ...guard, async (req, res) => {
        const { currentPassword, newPassword } = req.body || {};
        const myId = Number(req.auth.sub);
        if (wrongPasswords.blocked(myId)) {
            return res.status(429).json({ code: 'TOO_MANY_ATTEMPTS', retryAfter: wrongPasswords.retryAfter(myId), error: 'Too many wrong passwords. Try again later.' });
        }
        if (!isValidPassword(newPassword)) return res.status(400).json(PASSWORD_RULE);

        try {
            const [rows] = await db.promise().execute('SELECT password FROM users WHERE id = ?', [myId]);
            if (typeof currentPassword !== 'string' || !(await verifyPassword(currentPassword, rows[0]?.password))) {
                wrongPasswords.record(myId);
                // 400 وليس 401: الواجهة تعتبر 401 انتهاء الجلسة وتطلع المستخدم
                return res.status(400).json({ code: 'WRONG_PASSWORD', error: 'Current password is wrong' });
            }
            const hash = await bcrypt.hash(newPassword, 12);
            await db.promise().execute('UPDATE users SET password = ? WHERE id = ?', [hash, myId]);
            wrongPasswords.reset(myId);
            // تغيير كلمة السر ينهي كل الجلسات القديمة، فنعطي هذا المتصفح جلسة جديدة حتى لا يطلع
            setSessionCookie(res, issueToken({ id: myId, role: 'admin', provider_slug: req.auth.providerId, password: hash }, req.auth.start));
            res.json({ changed: true });
        } catch (error) {
            console.error('Change password failed:', error.message);
            res.status(500).json({ error: 'Failed to change password' });
        }
    });

    // حذف مدير آخر. ما أقدر أحذف نفسي، فيبقى دائماً مدير واحد على الأقل.
    app.delete('/api/admin/accounts/:id', ...guard, async (req, res) => {
        const targetId = Number(req.params.id);
        const myId = Number(req.auth.sub);
        if (targetId === myId) return res.status(400).json({ code: 'CANNOT_DELETE_SELF', error: 'You cannot delete your own account' });

        let connection;
        try {
            connection = await db.promise().getConnection();
            await connection.beginTransaction();
            // نقفل صفوف المدراء حتى لا يحذف مديران بعضهما في نفس اللحظة ويصير العدد صفر
            const [admins] = await connection.execute(
                `SELECT id FROM users WHERE user_type = 'admin' AND username IS NOT NULL FOR UPDATE`,
            );
            const ids = admins.map(admin => admin.id);
            if (!ids.includes(myId) || !ids.includes(targetId)) {
                await connection.rollback();
                return res.status(404).json({ error: 'Admin account not found' });
            }
            // لو كان هذا الحساب مربوطاً بمنشأة نفك الربط أولاً، وإلا انحذفت المنشأة وحجوزاتها معه
            await connection.execute('UPDATE service_providers SET user_id = NULL WHERE user_id = ?', [targetId]);
            await connection.execute('DELETE FROM users WHERE id = ?', [targetId]);
            await connection.commit();
            res.json({ deleted: true });
        } catch (error) {
            await connection?.rollback().catch(() => {});
            console.error('Delete admin failed:', error.message);
            res.status(500).json({ error: 'Failed to delete admin account' });
        } finally {
            connection?.release();
        }
    });
}

module.exports = { registerAdminAccountRoutes };
