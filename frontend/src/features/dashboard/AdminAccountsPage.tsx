// تبويب حسابات الإدارة: قائمة المدراء، إضافة مدير، وتغيير كلمة سري
// طلبات السيرفر في services/admin.ts، والسيرفر نفسه في backend/src/adminAccounts.js
import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  AdminRequestError,
  changeMyPassword,
  createAdminAccount,
  deleteAdminAccount,
  getAdminAccounts,
  type AdminAccount,
} from '../../services/admin';
import { useLanguage } from '../../hooks/useLanguage';
import { AdminNotice, errorText, Field, useAdminSignOut, useNotice } from './adminUi';

const emptyAdmin = { fullName: '', username: '', password: '' };
const emptyPassword = { current: '', next: '', repeat: '' };

export default function AdminAccountsPage() {
  const { pick } = useLanguage();
  const logout = useAdminSignOut();
  const { notice, setNotice, fail, succeed } = useNotice();
  const [accounts, setAccounts] = useState<AdminAccount[]>([]);
  const [loading, setLoading] = useState(true);
  const [adminForm, setAdminForm] = useState(emptyAdmin);
  const [passwordForm, setPasswordForm] = useState(emptyPassword);
  const [showPasswords, setShowPasswords] = useState(false);
  // العملية الجارية الآن، لتعطيل الأزرار حتى تنتهي
  const [busy, setBusy] = useState<'add' | 'password' | number | null>(null);

  const load = useCallback(async () => {
    try {
      setAccounts(await getAdminAccounts());
    } catch (error) {
      // جلسة منتهية: نرجع لصفحة الدخول
      if (error instanceof AdminRequestError && (error.status === 401 || error.status === 403)) {
        logout();
        return;
      }
      setNotice({ kind: 'error', text: pick('Could not load the admin accounts', 'تعذر تحميل حسابات الإدارة') });
    } finally {
      setLoading(false);
    }
  }, [logout, pick, setNotice]);

  useEffect(() => {
    load();
  }, [load]);

  // كل عملية تمر من هنا: تعطيل الأزرار، تنفيذ، ثم عرض الخطأ إن وجد
  const run = async (action: 'add' | 'password' | number, work: () => Promise<void>, fallback: string) => {
    setNotice(null);
    setBusy(action);
    try {
      await work();
    } catch (error) {
      if (error instanceof AdminRequestError && error.status === 401) logout();
      else fail(errorText(error, fallback));
    } finally {
      setBusy(null);
    }
  };

  const addAdmin = (event: FormEvent) => {
    event.preventDefault();
    run('add', async () => {
      const created = await createAdminAccount(adminForm);
      setAdminForm(emptyAdmin);
      succeed(pick(`Admin @${created.username} was added.`, `تمت إضافة المدير @${created.username}.`));
      await load();
    }, pick('Could not add the admin', 'تعذرت إضافة المدير'));
  };

  const savePassword = (event: FormEvent) => {
    event.preventDefault();
    if (passwordForm.next !== passwordForm.repeat) {
      fail(pick('The two new passwords do not match.', 'كلمتا المرور الجديدتان غير متطابقتين.'));
      return;
    }
    run('password', async () => {
      await changeMyPassword(passwordForm.current, passwordForm.next);
      setPasswordForm(emptyPassword);
      succeed(pick('Your password was changed.', 'تم تغيير كلمة المرور.'));
    }, pick('Could not change the password', 'تعذر تغيير كلمة المرور'));
  };

  const removeAdmin = (account: AdminAccount) => {
    const question = pick(
      `Delete the admin account @${account.username}?\nThey will be signed out at once.`,
      `حذف حساب المدير @${account.username}؟\nسيخرج من اللوحة فورًا.`,
    );
    if (!window.confirm(question)) return;
    run(account.id, async () => {
      await deleteAdminAccount(account.id);
      succeed(pick(`@${account.username} was deleted.`, `تم حذف @${account.username}.`));
      await load();
    }, pick('Could not delete the admin', 'تعذر حذف المدير'));
  };

  const passwordType = showPasswords ? 'text' : 'password';
  const passwordRule = pick('(at least 8 characters)', '(8 أحرف على الأقل)');

  return (
    <>
      <header className="dashboard-header">
        <div>
          <p className="dashboard-eyebrow">Explore Hail · {pick('Admin', 'لوحة الإدارة')}</p>
          <h1>{pick('Admin accounts', 'حسابات الإدارة')}</h1>
          <p>{pick('Give each team member their own account, and change your password.', 'أعطِ كل عضو في الفريق حسابه الخاص، وغيّر كلمة مرورك.')}</p>
        </div>
      </header>

      <AdminNotice notice={notice} onClose={() => setNotice(null)} />

      <section className="dashboard-panel">
        <h2>
          {pick('Admins', 'المدراء')} <span className="admin-count">{accounts.length}</span>
        </h2>
        {loading && (
          <div className="admin-skeletons" aria-label={pick('Loading', 'جارٍ التحميل')}>
            <div className="admin-skeleton" />
          </div>
        )}
        <div className="admin-rows">
          {accounts.map((account) => (
            <article className="admin-account-row" key={account.id}>
              <div className="admin-provider-info">
                <strong>{account.fullName}</strong>
                <div className="admin-badges">
                  <span className="admin-badge is-account">@{account.username}</span>
                  {account.isMe && <span className="admin-badge">{pick('You', 'أنت')}</span>}
                </div>
              </div>
              {!account.isMe && (
                <button type="button" className="btn btn-danger btn-sm" onClick={() => removeAdmin(account)} disabled={busy !== null}>
                  {busy === account.id ? pick('Deleting...', 'جارٍ الحذف...') : pick('Delete', 'حذف')}
                </button>
              )}
            </article>
          ))}
        </div>
      </section>

      <div className="admin-account-forms">
        <section className="dashboard-panel">
          <h2>{pick('Add an admin', 'إضافة مدير')}</h2>
          <form onSubmit={addAdmin} className="admin-provider-form">
            <Field label={pick('Name', 'الاسم')} hint={pick('(optional)', '(اختياري)')}>
              <input className="input" value={adminForm.fullName} onChange={(e) => setAdminForm({ ...adminForm, fullName: e.target.value })} />
            </Field>
            <Field label={pick('Username', 'اسم المستخدم')} hint={pick('(English letters)', '(حروف إنجليزية)')} required>
              <input
                className="input"
                dir="ltr"
                autoComplete="off"
                value={adminForm.username}
                onChange={(e) => setAdminForm({ ...adminForm, username: e.target.value.replace(/\s+/g, '') })}
                required
              />
            </Field>
            <Field label={pick('Password', 'كلمة المرور')} hint={passwordRule} required>
              <input
                className="input"
                dir="ltr"
                type={passwordType}
                autoComplete="new-password"
                minLength={8}
                value={adminForm.password}
                onChange={(e) => setAdminForm({ ...adminForm, password: e.target.value })}
                required
              />
            </Field>
            <div className="admin-form-footer">
              <button className="btn btn-primary" type="submit" disabled={busy !== null}>
                {busy === 'add' ? pick('Adding...', 'جارٍ الإضافة...') : pick('Add admin', 'إضافة المدير')}
              </button>
            </div>
          </form>
        </section>

        <section className="dashboard-panel">
          <h2>{pick('Change my password', 'تغيير كلمة مروري')}</h2>
          <form onSubmit={savePassword} className="admin-provider-form">
            <Field label={pick('Current password', 'كلمة المرور الحالية')} required>
              <input
                className="input"
                dir="ltr"
                type={passwordType}
                autoComplete="current-password"
                value={passwordForm.current}
                onChange={(e) => setPasswordForm({ ...passwordForm, current: e.target.value })}
                required
              />
            </Field>
            <Field label={pick('New password', 'كلمة المرور الجديدة')} hint={passwordRule} required>
              <input
                className="input"
                dir="ltr"
                type={passwordType}
                autoComplete="new-password"
                minLength={8}
                value={passwordForm.next}
                onChange={(e) => setPasswordForm({ ...passwordForm, next: e.target.value })}
                required
              />
            </Field>
            <Field label={pick('Repeat the new password', 'أعد كتابة الجديدة')} required>
              <input
                className="input"
                dir="ltr"
                type={passwordType}
                autoComplete="new-password"
                minLength={8}
                value={passwordForm.repeat}
                onChange={(e) => setPasswordForm({ ...passwordForm, repeat: e.target.value })}
                required
              />
            </Field>
            {/* المربع داخل سطر الزر حتى يبقى الكرتان بنفس الارتفاع */}
            <div className="admin-form-footer">
              <label className="admin-show-passwords">
                <input type="checkbox" checked={showPasswords} onChange={(e) => setShowPasswords(e.target.checked)} />
                {pick('Show passwords', 'إظهار كلمات المرور')}
              </label>
              <button className="btn btn-primary" type="submit" disabled={busy !== null}>
                {busy === 'password' ? pick('Saving...', 'جارٍ الحفظ...') : pick('Change password', 'تغيير كلمة المرور')}
              </button>
            </div>
          </form>
        </section>
      </div>
    </>
  );
}
