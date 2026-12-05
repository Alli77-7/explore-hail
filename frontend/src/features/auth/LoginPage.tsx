import { useState, type FormEvent } from 'react';
import { Navigate, useLocation, useNavigate } from 'react-router-dom';
import { getCurrentRole, homePathForRole, isAuthenticated, signIn, SignInError } from '../../services/auth';

const signInMessage = (error: unknown) => {
  if (!(error instanceof SignInError) || error.reason === 'unavailable') return 'تعذّر الاتصال بالخادم. تأكد من الإنترنت وحاول مرة ثانية.';
  if (error.reason === 'locked') {
    const minutes = Math.max(1, Math.ceil((error.retryAfter ?? 900) / 60));
    return `محاولات خاطئة كثيرة. حاول بعد ${minutes <= 10 && minutes > 2 ? `${minutes} دقائق` : minutes === 1 ? 'دقيقة' : minutes === 2 ? 'دقيقتين' : `${minutes} دقيقة`}.`;
  }
  return 'اسم المستخدم أو كلمة المرور غير صحيحة.';
};
import './auth.css';

export default function LoginPage() {
  const navigate = useNavigate(); const location = useLocation(); const [username, setUsername] = useState(''); const [password, setPassword] = useState(''); const [error, setError] = useState(''); const [loading, setLoading] = useState(false);
  if (isAuthenticated()) return <Navigate to={homePathForRole(getCurrentRole())} replace />;
  const submit = async (event: FormEvent<HTMLFormElement>) => { event.preventDefault(); setError(''); setLoading(true); let role; try { role = await signIn(username.trim(), password); } catch (failure) { setError(signInMessage(failure)); return; } finally { setLoading(false); } const from = (location.state as { from?: string } | null)?.from; navigate(from || homePathForRole(role), { replace: true }); };
  return <section className="auth-page page-container"><div className="auth-card"><p className="auth-eyebrow">Explore Hail</p><h1>تسجيل الدخول</h1><p className="auth-description">سجّل الدخول إلى لوحة منشأتك.</p><form className="auth-form" onSubmit={submit}><label className="field"><span>اسم المستخدم</span><input className="input" value={username} onChange={e => setUsername(e.target.value)} required /></label><label className="field"><span>كلمة المرور</span><input className="input" type="password" value={password} onChange={e => setPassword(e.target.value)} required /></label>{error && <p className="auth-error">{error}</p>}<button className="btn btn-primary btn-full" type="submit" disabled={loading}>{loading ? 'جارٍ الدخول...' : 'دخول'}</button></form><p className="auth-demo-note">نسيت بياناتك؟ تواصل مع إدارة استكشف حائل.</p></div></section>;
}
