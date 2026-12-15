// زر واحد يبدّل اللغة: AR-EN، واللغة الحالية بالذهبي
import { useLanguage } from '../../../hooks/useLanguage';
import './LanguageSwitcher.css';

export default function LanguageSwitcher() {
  const { lang, setLang, pick } = useLanguage();

  return (
    <button
      type="button"
      className="lang-switcher"
      dir="ltr"
      aria-label={pick('AR-EN: switch to Arabic', 'AR-EN: التبديل إلى الإنجليزية')}
      onClick={() => setLang(lang === 'ar' ? 'en' : 'ar')}
    >
      <span className={lang === 'ar' ? 'active' : undefined}>AR</span>-<span className={lang === 'en' ? 'active' : undefined}>EN</span>
    </button>
  );
}
