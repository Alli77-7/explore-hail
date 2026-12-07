// زر ↑ يظهر بعد النزول في الصفحة ويرجّعك للأعلى، ويرتفع فوق الفوتر حتى لا يغطي شعاراته
import { useEffect, useState } from 'react';
import { useLanguage } from '../../../hooks/useLanguage';
import { classNames } from '../../../utils/helpers';
import './BackToTop.css';

export default function BackToTop() {
  const { t } = useLanguage();
  const [visible, setVisible] = useState(false);
  const [lift, setLift] = useState(0); // ارتفاع الجزء الظاهر من الفوتر

  useEffect(() => {
    // Stay out of the way of forms: while a form reaches the bottom of the screen, where the
    // button sits, it could cover a field or the submit button; and while typing.
    const overForm = (footerShown: number) => Array.from(document.querySelectorAll<HTMLElement>('form')).some(form => {
      const box = form.getBoundingClientRect();
      return box.height > 0 && box.bottom > window.innerHeight - 90 - footerShown && box.top < window.innerHeight;
    });
    const typing = () => document.activeElement instanceof HTMLElement && document.activeElement.matches('input, textarea, select');
    const update = () => {
      const footer = document.querySelector('.footer');
      const footerShown = footer ? Math.max(0, window.innerHeight - footer.getBoundingClientRect().top) : 0;
      setLift(footerShown);
      setVisible(window.scrollY > 600 && !overForm(footerShown) && !typing());
    };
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
      style={{ marginBottom: lift }}
      aria-label={t('backToTop')}
      onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })}
    >
      ↑
    </button>
  );
}
