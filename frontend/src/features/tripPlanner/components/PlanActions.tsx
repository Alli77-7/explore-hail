// أزرار الخطة: تنزيلها PDF، أو تغييرها لو ما عجبت المستخدم
import { useState } from 'react';
import { useLanguage } from '../../../hooks/useLanguage';
import { feedbackOptions } from '../planner.data';
import type { TranslationKey } from '../../../utils/translations';

const MAX_FEEDBACK_LENGTH = 300; // نفس حد السيرفر

interface PlanActionsProps {
  busy: boolean;
  exporting: boolean;
  canUndo: boolean;
  onExport: () => void;
  onUndo: () => void;
  onRevise: (feedback: string) => Promise<void>;
}

export default function PlanActions({ busy, exporting, canUndo, onExport, onUndo, onRevise }: PlanActionsProps) {
  const { t } = useLanguage();
  const [open, setOpen] = useState(false);
  const [chosen, setChosen] = useState<TranslationKey[]>([]);
  const [text, setText] = useState('');

  const toggle = (option: TranslationKey) =>
    setChosen(current => current.includes(option) ? current.filter(item => item !== option) : [...current, option]);

  const apply = async () => {
    const feedback = [...chosen.map(option => t(option)), text.trim()].filter(Boolean).join('. ');
    await onRevise(feedback.slice(0, MAX_FEEDBACK_LENGTH));
    setOpen(false);
    setChosen([]);
    setText('');
  };

  return (
    <section className="plan-actions" aria-labelledby="plan-actions-title">
      <div className="plan-actions-bar">
        <div>
          <h2 id="plan-actions-title">{t('planActionsTitle')}</h2>
          <p>{exporting ? t('pdfHint') : t('planActionsText')}</p>
        </div>

        <div className="plan-actions-buttons">
          {canUndo && (
            <button type="button" className="plan-button plan-button-quiet" onClick={onUndo} disabled={busy}>
              {t('previousPlan')}
            </button>
          )}
          <button type="button" className="plan-button" aria-expanded={open} onClick={() => setOpen(!open)} disabled={busy}>
            {t('changePlan')}
          </button>
          <button type="button" className="plan-button plan-button-primary" onClick={onExport} disabled={busy || exporting}>
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M12 3v12m0 0 5-5m-5 5-5-5M4 21h16" />
            </svg>
            {exporting ? t('preparingPdf') : t('downloadPdf')}
          </button>
        </div>
      </div>

      {open && (
        <div className="revise">
          <h3>{t('changePlanTitle')}</h3>
          <div className="revise-chips">
            {feedbackOptions.map(option => (
              <button key={option} type="button" aria-pressed={chosen.includes(option)} onClick={() => toggle(option)}>
                {t(option)}
              </button>
            ))}
          </div>
          <textarea
            className="input"
            dir={text ? 'auto' : undefined}
            maxLength={MAX_FEEDBACK_LENGTH}
            placeholder={t('changePlanPlaceholder')}
            aria-label={t('changePlanTitle')}
            value={text}
            onChange={event => setText(event.target.value)}
          />
          <div className="plan-actions-buttons">
            <button type="button" className="plan-button plan-button-primary" onClick={apply} disabled={busy} aria-busy={busy}>
              {busy ? t('changingPlan') : t('applyChanges')}
            </button>
            <button type="button" className="plan-button plan-button-quiet" onClick={() => setOpen(false)} disabled={busy}>
              {t('cancelChange')}
            </button>
          </div>
        </div>
      )}
    </section>
  );
}
