// أجزاء مشتركة بين صفحات لوحة الأدمن: حقل النموذج، رسالة النجاح/الخطأ، وتسجيل الخروج
import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import { signOut } from '../../services/auth';
import { useLanguage } from '../../hooks/useLanguage';

export type Notice = { kind: 'error' | 'success'; text: string } | null;

// نص الخطأ القادم من السيرفر، أو النص البديل إذا ما فيه
export const errorText = (error: unknown, fallback: string) => (error instanceof Error && error.message ? error.message : fallback);

// يحوّل الأرقام العربية (٠-٩) إلى 0-9، للبحث وخانات الأرقام
export const westernDigits = (value: string) => value.replace(/[٠-٩]/g, (digit) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(digit)));

// حقل في نموذج: عنوان، نجمة للإلزامي، وتلميح صغير
export function Field({ label, hint, required, children }: { label: string; hint?: string; required?: boolean; children: ReactNode }) {
  return (
    <label className="field admin-field">
      <span>
        {label}
        {required && <b aria-hidden="true"> *</b>}
        {hint && <small> {hint}</small>}
      </span>
      {children}
    </label>
  );
}

// حالة الرسالة العائمة. رسالة النجاح تختفي وحدها، ورسالة الخطأ تبقى
export function useNotice() {
  const [notice, setNotice] = useState<Notice>(null);

  useEffect(() => {
    if (notice?.kind !== 'success') return;
    const timer = window.setTimeout(() => setNotice(null), 5000);
    return () => window.clearTimeout(timer);
  }, [notice]);

  const fail = (text: string) => setNotice({ kind: 'error', text });
  const succeed = (text: string) => setNotice({ kind: 'success', text });

  return { notice, setNotice, fail, succeed };
}

export function AdminNotice({ notice, onClose }: { notice: Notice; onClose: () => void }) {
  const { pick } = useLanguage();
  if (!notice) return null;
  return (
    <div className={`admin-notice is-${notice.kind}`} role={notice.kind === 'error' ? 'alert' : 'status'}>
      <span aria-hidden="true">{notice.kind === 'error' ? '!' : '✓'}</span>
      <p>{notice.text}</p>
      <button type="button" onClick={onClose} aria-label={pick('Close', 'إغلاق')}>
        ×
      </button>
    </div>
  );
}

// تسجيل الخروج ثم الرجوع لصفحة الدخول (يُستخدم أيضاً عند انتهاء الجلسة)
export function useAdminSignOut() {
  const navigate = useNavigate();
  return useCallback(() => {
    signOut();
    navigate('/login', { replace: true });
  }, [navigate]);
}
