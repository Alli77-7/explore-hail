// لوحة الطلب: الكتابة الحرة ثم الاختيارات السريعة ثم زر الإنشاء، بترتيب واحد من فوق لتحت
import Button from '../../../components/ui/Button/Button';
import { useLanguage } from '../../../hooks/useLanguage';
import { interestOptions, requestExamples } from '../planner.data';
import type { Interest, TripPreferences } from '../planner.types';
import DaysPicker from './DaysPicker';

const MAX_REQUEST_LENGTH = 800;

interface TripComposerProps {
  preferences: TripPreferences;
  onChange: (preferences: TripPreferences) => void;
  onGenerate: () => void;
  loading: boolean;
}

export default function TripComposer({ preferences, onChange, onGenerate, loading }: TripComposerProps) {
  const { t } = useLanguage();

  // إضافة الاهتمام إذا مو موجود، وحذفه إذا موجود
  const toggleInterest = (interest: Interest) => {
    const interests = preferences.interests.includes(interest)
      ? preferences.interests.filter(item => item !== interest)
      : [...preferences.interests, interest];
    onChange({ ...preferences, interests });
  };

  return (
    <form
      className="composer"
      onSubmit={event => {
        event.preventDefault();
        onGenerate();
      }}
    >
      <div>
        <label className="composer-label" htmlFor="trip-request">{t('requestLabel')}</label>
        <p className="composer-hint">{t('requestHint')}</p>

        <textarea
          id="trip-request"
          className="composer-input"
          dir={preferences.request ? 'auto' : undefined}
          rows={4}
          maxLength={MAX_REQUEST_LENGTH}
          placeholder={t('requestPlaceholder')}
          value={preferences.request}
          onChange={event => onChange({ ...preferences, request: event.target.value })}
        />

        <div className="composer-examples">
          <span>{t('requestExamplesLabel')}</span>
          {requestExamples.map(example => (
            <button
              key={example.text}
              type="button"
              className="composer-example"
              title={t(example.text)}
              onClick={() => onChange({ ...preferences, request: t(example.text) })}
            >
              {t(example.label)}
            </button>
          ))}
        </div>
      </div>

      <fieldset className="composer-group">
        <legend>{t('interests')}</legend>
        <div className="composer-interests">
          {interestOptions.map(option => (
            <label key={option.id} className="composer-chip">
              <input
                type="checkbox"
                checked={preferences.interests.includes(option.id)}
                onChange={() => toggleInterest(option.id)}
              />
              <span>{t(option.label)}</span>
            </label>
          ))}
        </div>
      </fieldset>

      <DaysPicker value={preferences.days} onChange={days => onChange({ ...preferences, days })} />

      <Button type="submit" fullWidth disabled={loading} aria-busy={loading}>
        {loading ? t('planGenerating') : t('generatePlan')}
      </Button>
    </form>
  );
}
