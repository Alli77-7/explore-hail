import { useState, type FormEvent } from 'react';
import { Navigate, useLocation, useNavigate } from 'react-router-dom';
import { useLanguage } from '../../hooks/useLanguage';
import { getCurrentRole, homePathForRole, isAuthenticated, signIn, SignInError } from '../../services/auth';
import heroImage from '../../assets/images/branding/hail-hero.jpg';
import { BrandLockup } from '../../components/ui/BrandMark/BrandMark';
import './auth.css';

type Pick = (en: string, ar: string) => string;

const signInMessage = (error: unknown, pick: Pick) => {
  if (!(error instanceof SignInError) || error.reason === 'unavailable') {
    return pick('Could not reach the server. Check your connection and try again.', 'تعذّر الاتصال بالخادم. تأكد من الإنترنت وحاول مرة ثانية.');
  }
  if (error.reason === 'locked') {
    const minutes = Math.max(1, Math.ceil((error.retryAfter ?? 900) / 60));
    const arabicMinutes = minutes <= 10 && minutes > 2 ? `${minutes} دقائق` : minutes === 1 ? 'دقيقة' : minutes === 2 ? 'دقيقتين' : `${minutes} دقيقة`;
    return pick(`Too many wrong attempts. Try again in ${minutes} minute${minutes === 1 ? '' : 's'}.`, `محاولات خاطئة كثيرة. حاول بعد ${arabicMinutes}.`);
  }
  return pick('Wrong username or password.', 'اسم المستخدم أو كلمة المرور غير صحيحة.');
};

export default function LoginPage() {
  const { pick, t } = useLanguage();
  const navigate = useNavigate();
  const location = useLocation();
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  if (isAuthenticated()) return <Navigate to={homePathForRole(getCurrentRole())} replace />;

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError('');
    setLoading(true);
    let role;
    try { role = await signIn(username.trim(), password); }
    catch (failure) { setError(signInMessage(failure, pick)); return; }
    finally { setLoading(false); }
    const from = (location.state as { from?: string } | null)?.from;
    navigate(from || homePathForRole(role), { replace: true });
  };

  return (
    <section className="auth-page page-container">
      <div className="auth-card">
        <div className="auth-form-side">
          <h1>{pick('Sign in', 'تسجيل الدخول')}</h1>
          <p className="auth-description">{pick('For establishments and platform admins.', 'للمنشآت وإدارة المنصة.')}</p>

          <form className="auth-form" onSubmit={submit}>
            <label className="field">
              <span>{pick('Username', 'اسم المستخدم')}</span>
              <input className="input" value={username} onChange={e => setUsername(e.target.value)} autoComplete="username" autoCapitalize="none" spellCheck={false} required />
            </label>
            <div className="field">
              <span><label htmlFor="login-password">{pick('Password', 'كلمة المرور')}</label></span>
              <div className="auth-password">
                <input id="login-password" className="input" type={showPassword ? 'text' : 'password'} value={password} onChange={e => setPassword(e.target.value)} autoComplete="current-password" autoCapitalize="none" spellCheck={false} required />
                <button type="button" aria-pressed={showPassword} onClick={() => setShowPassword(value => !value)}>
                  {showPassword ? pick('Hide', 'إخفاء') : pick('Show', 'إظهار')}
                </button>
              </div>
            </div>
            {error && <p className="auth-error" role="alert">{error}</p>}
            <button className="btn btn-primary btn-full" type="submit" disabled={loading}>{loading ? pick('Signing in...', 'جارٍ الدخول...') : pick('Sign in', 'دخول')}</button>
          </form>

          <p className="auth-help">{pick('Forgot your details? Contact the Explore Hail team.', 'نسيت بياناتك؟ تواصل مع إدارة استكشف حائل.')}</p>
        </div>

        <div className="auth-photo">
          <img className="auth-photo-bg" src={heroImage} alt="" />
          <small className="auth-credit" dir="ltr">© Duhim Alduhim</small>
          <BrandLockup className="auth-logo" label={t('brand')} />
          <p>{t('footerTagline')}</p>
        </div>
      </div>
    </section>
  );
}
