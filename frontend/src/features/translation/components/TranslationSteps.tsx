// خطوات الميزة في مسار واحد: صوّر ← ارفع ← تحليل ← الحرف العربي ← أقرب الحروف
import type { ReactNode } from 'react';
import { useLanguage } from '../../../hooks/useLanguage';
import { useScrollReveal } from '../../../hooks/useScrollReveal';
import type { TranslationKey } from '../../../utils/translations';

const steps: { icon: ReactNode; title: TranslationKey; text: TranslationKey }[] = [
  {
    icon: <><path d="M4 8h3l2-3h6l2 3h3v11H4z" /><circle cx="12" cy="13" r="3.5" /></>,
    title: 'stepCaptureTitle',
    text: 'stepCaptureText',
  },
  {
    icon: <><path d="M12 15V4M8 8l4-4 4 4" /><path d="M4 15v5h16v-5" /></>,
    title: 'stepUploadTitle',
    text: 'stepUploadText',
  },
  {
    icon: <><path d="M4 8V4h4M16 4h4v4M20 16v4h-4M8 20H4v-4" /><path d="M7 12h10" /></>,
    title: 'stepAnalyzeTitle',
    text: 'stepAnalyzeText',
  },
  {
    icon: <path d="m5 12.5 4.5 4.5L19 7.5" />,
    title: 'stepMeaningTitle',
    text: 'stepMeaningText',
  },
  {
    icon: <path d="M4 7h16M4 12h11M4 17h6" />,
    title: 'stepContextTitle',
    text: 'stepContextText',
  },
];

export default function TranslationSteps() {
  const { t } = useLanguage();
  const ref = useScrollReveal<HTMLOListElement>();

  return (
    <ol ref={ref} className="translation-steps reveal">
      {steps.map((step, index) => (
        <li key={step.title}>
          <span className="step-icon" aria-hidden="true">
            <svg viewBox="0 0 24 24">{step.icon}</svg>
            <b>{index + 1}</b>
          </span>
          <div>
            <h3>{t(step.title)}</h3>
            <p>{t(step.text)}</p>
          </div>
        </li>
      ))}
    </ol>
  );
}
