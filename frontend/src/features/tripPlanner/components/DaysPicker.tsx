// مدة الرحلة: أي عدد أيام (بالأزرار أو بالكتابة) + اختصارات للمدد الشائعة
import { useState } from 'react';
import { useLanguage } from '../../../hooks/useLanguage';
import { daysPhrase } from '../../../utils/queueText';
import { dayPresets, MAX_TRIP_DAYS } from '../planner.data';

interface DaysPickerProps {
  value: number;
  onChange: (days: number) => void;
}

// نقبل الأرقام العربية "١٢" مثل الإنجليزية "12"، ونتجاهل أي حرف ثاني
function toDigits(text: string) {
  return text.replace(/[٠-٩]/g, digit => String(digit.charCodeAt(0) - 0x0660)).replace(/\D/g, '');
}

const clampDays = (days: number) => Math.min(MAX_TRIP_DAYS, Math.max(1, days));

export default function DaysPicker({ value, onChange }: DaysPickerProps) {
  const { t, lang } = useLanguage();
  // النص أثناء الكتابة (يسمح يكون فاضي لحظياً)، و null يعني نعرض القيمة المعتمدة
  const [draft, setDraft] = useState<string | null>(null);

  const select = (days: number) => {
    setDraft(null);
    onChange(clampDays(days));
  };

  const type = (text: string) => {
    const digits = toDigits(text).slice(0, 2);
    if (!digits || Number(digits) === 0) {
      setDraft(digits);
      return;
    }
    const days = clampDays(Number(digits));
    setDraft(String(days));
    onChange(days);
  };

  return (
    <fieldset className="composer-group">
      <legend>{t('tripDuration')}</legend>

      <div className="days-stepper">
        <button type="button" aria-label={t('fewerDays')} disabled={value <= 1} onClick={() => select(value - 1)}>−</button>
        <label>
          <input
            type="text"
            inputMode="numeric"
            aria-label={t('tripDuration')}
            value={draft ?? String(value)}
            onFocus={event => event.target.select()}
            onClick={event => event.currentTarget.select()}
            onChange={event => type(event.target.value)}
            onBlur={() => setDraft(null)}
          />
          <span>{t(value === 1 || value > 10 ? 'dayUnit' : 'daysUnit')}</span>
        </label>
        <button type="button" aria-label={t('moreDays')} disabled={value >= MAX_TRIP_DAYS} onClick={() => select(value + 1)}>+</button>
      </div>

      <div className="days-presets">
        {dayPresets.map(preset => (
          <button key={preset.days} type="button" aria-pressed={value === preset.days} onClick={() => select(preset.days)}>
            {preset.label ? t(preset.label) : daysPhrase(preset.days, lang)}
          </button>
        ))}
      </div>

      <p className="composer-hint">{t('daysLimitHint')} {t('quickOptionsHint')}</p>
    </fieldset>
  );
}
