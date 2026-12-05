// الفوتر أسفل كل الصفحات
import { useLanguage } from '../../../hooks/useLanguage';
import './Footer.css';

export default function Footer() {
  const { t } = useLanguage();

  return (
    <footer className="footer">
      <div>
        <b><span className="footer-mark">⌖</span> {t('brand')}</b>
        <small>{t('footerTagline')}</small>
      </div>
      <nav className="footer-partners" aria-label={t('footerPartnersLabel')}>
        <a
          className="footer-partner"
          href="https://www.vision2030.gov.sa"
          target="_blank"
          rel="noopener noreferrer"
        >
          <img src="/images/partners/vision-2030.svg" alt={t('footerVisionAlt')} height={44} />
        </a>
        <a
          className="footer-partner"
          href="https://sdaia.gov.sa"
          target="_blank"
          rel="noopener noreferrer"
        >
          <img src="/images/partners/year-of-ai-2026.svg" alt={t('footerAiYearAlt')} height={44} />
        </a>
      </nav>
    </footer>
  );
}
