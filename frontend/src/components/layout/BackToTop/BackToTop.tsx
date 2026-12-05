// زر ↑ يظهر بعد النزول في الصفحة ويرجّعك للأعلى
import { useEffect, useState } from 'react';
import { useLanguage } from '../../../hooks/useLanguage';
import { classNames } from '../../../utils/helpers';
import './BackToTop.css';

export default function BackToTop() {
  const { t } = useLanguage();
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    // Stay out of the way of forms: while a form reaches the bottom of the screen, where the
    // button sits, it could cover a field or the submit button; and while typing.
    const overForm = () => Array.from(document.querySelectorAll<HTMLElement>('form')).some(form => {
      const box = form.getBoundingClientRect();
      return box.height > 0 && box.bottom > window.innerHeight - 90 && box.top < window.innerHeight;
    });
    const typing = () => document.activeElement instanceof HTMLElement && document.activeElement.matches('input, textarea, select');
    const update = () => setVisible(window.scrollY > 600 && !overForm() && !typing());
    window.addEventListener('scroll', update, { passive: true });
    window.addEventListener('resize', update);
    document.addEventListener('focusin', update);
    document.addEventListener('focusout', update);
    return () => {
      window.removeEventListener('scroll', update);
      window.removeEventListener('resize', update);
      document.removeEventListener('focusin', update);
      document.removeEventListener('focusout', update);
    };
  }, []);

  return (
    <button
      type="button"
      className={classNames('back-to-top', visible && 'show')}
      aria-label={t('backToTop')}
      onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })}
    >
      ↑
    </button>
  );
}
