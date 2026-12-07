// One button that offers the other language: the current one is already on screen.
import { useLanguage } from '../../../hooks/useLanguage';
import './LanguageSwitcher.css';

export default function LanguageSwitcher() {
  const { lang, setLang } = useLanguage();
  const next = lang === 'ar' ? 'en' : 'ar';

  return (
    <button type="button" className="lang-switcher" lang={next} onClick={() => setLang(next)}>
      {next === 'en' ? 'English' : 'العربية'}
    </button>
  );
}
