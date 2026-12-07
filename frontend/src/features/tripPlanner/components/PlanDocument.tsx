// نسخة الطباعة من الخطة (A4): تنرسم خارج الصفحة، ننتظر صورها، ونفتح نافذة "حفظ كـ PDF"
// ما تحتاج مكتبة PDF: المتصفح يطلع العربي والصور بجودة كاملة
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import QRCode from 'qrcode';
import heroImage from '../../../assets/images/branding/hail-hero.jpg';
import { BrandLockup } from '../../../components/ui/BrandMark/BrandMark';
import { useLanguage } from '../../../hooks/useLanguage';
import { daysPhrase } from '../../../utils/queueText';
import { interestOptions, paceLabels } from '../planner.data';
import type { PlanDay, SmartPlan, TripPreferences } from '../planner.types';
import { daypart, kindLabels } from '../planner.labels';
import StopIcon from './StopIcon';
import PlaceImage from '../../../components/ui/PlaceImage/PlaceImage';
import './PlanDocument.css';

interface PlanDocumentProps {
  days: PlanDay[];
  smartPlan: SmartPlan | null;
  preferences: TripPreferences;
  onDone: () => void;
}

// ننتظر الصور تجهز (والصورة اللي ما تحمل ما توقف الطباعة)
function imagesReady(root: HTMLElement) {
  return Promise.all(
    Array.from(root.querySelectorAll('img')).map(image => image.decode().catch(() => undefined)),
  );
}

export default function PlanDocument({ days, smartPlan, preferences, onDone }: PlanDocumentProps) {
  const { t, pick, lang } = useLanguage();
  const ref = useRef<HTMLDivElement>(null);
  const [codes, setCodes] = useState<Record<string, string> | null>(null);

  const interests = smartPlan?.understanding.interests ?? preferences.interests;
  const facts = [
    smartPlan?.understanding.travelers,
    daysPhrase(days.length, lang),
    smartPlan ? t(paceLabels[smartPlan.understanding.pace]) : undefined,
    ...interestOptions.filter(option => interests.includes(option.id)).map(option => t(option.label)),
  ].filter(Boolean);

  // 1) رموز QR للمواقع، عشان تنفع النسخة المطبوعة على الورق
  useEffect(() => {
    let active = true;
    const urls = [...new Set(days.flatMap(day => day.activities.map(activity => activity.mapsUrl)))]
      .filter((url): url is string => Boolean(url));
    Promise.all(urls.map(async url => [url, await QRCode.toDataURL(url, { margin: 0, width: 220 })] as const))
      .then(entries => { if (active) setCodes(Object.fromEntries(entries)); })
      .catch(error => { console.error(error); if (active) setCodes({}); });
    return () => { active = false; };
  }, [days]);

  // 2) بعد ما يجهز كل شي نطبع، وبعد إغلاق النافذة نشيل النسخة
  useEffect(() => {
    if (!codes || !ref.current) return;
    let active = true;
    const pageTitle = document.title;
    const finish = () => onDone();

    Promise.all([imagesReady(ref.current), document.fonts.ready]).then(() => {
      if (!active) return;
      document.title = t('pdfTitle'); // يصير اسم الملف المقترح
      window.addEventListener('afterprint', finish, { once: true });
      window.print();
    });

    return () => {
      active = false;
      document.title = pageTitle;
      window.removeEventListener('afterprint', finish);
    };
  }, [codes, onDone, t]);

  useEffect(() => {
    document.body.classList.add('printing-plan');
    return () => document.body.classList.remove('printing-plan');
  }, []);

  const renderDay = (day: PlanDay, index: number) => (
    <section key={day.day} className={index === 0 ? 'pd-day pd-day-first' : 'pd-day'}>
      <header>
        <b>{day.day}</b>
        <div>
          <span>{t('day')} {day.day}</span>
          {day.theme && <h2 dir="auto">{day.theme}</h2>}
        </div>
      </header>

      <ol>
        {day.activities.map(activity => {
          const part = daypart(activity.time);
          const code = activity.mapsUrl ? codes?.[activity.mapsUrl] : undefined;
          return (
            <li key={`${activity.time}-${activity.title}`} className={`pd-stop pd-${part.id}`}>
              <div className="pd-when">
                <time>{activity.time}</time>
                <span>{t(part.label)}</span>
              </div>
              {activity.image ? (
                <PlaceImage src={activity.image} alt="" className="pd-image" />
              ) : (
                <span className="pd-image pd-image-empty"><StopIcon kind={activity.kind} /></span>
              )}
              <div className="pd-text">
                <span>{t(kindLabels[activity.kind])}</span>
                <h3>{pick(activity.title, activity.titleAr)}</h3>
                {activity.reason && <p dir="auto">{activity.reason}</p>}
              </div>
              {activity.mapsUrl && code && (
                <a className="pd-map" href={activity.mapsUrl}>
                  <img src={code} alt="" />
                  <span>{t('pdfScan')}</span>
                </a>
              )}
            </li>
          );
        })}
      </ol>
    </section>
  );

  return createPortal(
    <div ref={ref} className={days.length === 1 ? 'plan-print pd-single' : 'plan-print'} dir={lang === 'ar' ? 'rtl' : 'ltr'}>
      {/* هوامش الصفحة صفر عشان ما يطبع المتصفح رابط وتاريخ فوق الورقة، ونعوضها بمسافات الجدول */}
      <style>{'@page { size: A4; margin: 0; }'}</style>
      <table className="pd-sheet">
        <thead><tr><td className="pd-gap" /></tr></thead>
        <tfoot><tr><td className="pd-gap" /></tr></tfoot>
        <tbody>
          <tr>
            <td className="pd-content">
              <header className="pd-cover">
                <img src={heroImage} alt="" />
                <div className="pd-cover-text">
                  <BrandLockup className="pd-brand" label={t('brand')} />
                  <h1>{t('pdfTitle')}</h1>
                  <ul>{facts.map(fact => <li key={fact}>{fact}</li>)}</ul>
                </div>
              </header>

              {smartPlan?.understanding.summary && <p className="pd-summary" dir="auto">{smartPlan.understanding.summary}</p>}

              {smartPlan?.stay && (
                <section className="pd-stay">
                  <PlaceImage src={smartPlan.stay.image} alt="" />
                  <div>
                    <span>{t('stayTitle')}</span>
                    <h2>{pick(smartPlan.stay.title, smartPlan.stay.titleAr)}</h2>
                    <p dir="auto">{smartPlan.stay.reason}</p>
                  </div>
                </section>
              )}

              {days.slice(0, -1).map(renderDay)}

              {/* آخر يوم مع الختام في قطعة وحدة، عشان ما يطلع الختام لحاله في صفحة */}
              <div className={days.length > 1 ? 'pd-ending' : undefined}>
                {days.slice(-1).map(day => renderDay(day, days.length - 1))}

                <footer className="pd-footer">
                  <div>
                    <BrandLockup className="pd-footer-logo" label={t('brand')} />
                    <span>{t('pdfCreated')}: {new Date().toLocaleDateString(lang === 'ar' ? 'ar-SA-u-ca-gregory' : 'en-GB')}</span>
                  </div>
                  <div className="pd-logos">
                    <img src="/images/partners/vision-2030.svg" alt="" />
                    <img src="/images/partners/year-of-ai-2026.svg" alt="" />
                  </div>
                </footer>
              </div>
            </td>
          </tr>
        </tbody>
      </table>
    </div>,
    document.body,
  );
}
