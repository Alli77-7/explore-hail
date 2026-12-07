// الجدول: شريط الأيام فوق، وتفاصيل اليوم المختار تحته
// (لو الرحلة 20 يوم ما نعرض قائمة طويلة، المستخدم يتنقل بين الأيام)
import { useState } from 'react';
import { useLanguage } from '../../../hooks/useLanguage';
import { daypart, kindLabels } from '../planner.labels';
import type { PlanDay } from '../planner.types';
import StopIcon from './StopIcon';

interface TripTimelineProps {
  plan: PlanDay[];
  note?: string;
}

export default function TripTimeline({ plan, note }: TripTimelineProps) {
  const { t, pick } = useLanguage();
  const [selected, setSelected] = useState(0);
  // A photo that fails to load shows the stop's icon instead of a broken picture.
  const [failedImages, setFailedImages] = useState<Set<string>>(() => new Set());
  const current = Math.min(selected, plan.length - 1);
  const day = plan[current];

  if (!day) return null;

  return (
    <section id="trip-timeline" className="itinerary" aria-labelledby="itinerary-title">
      <header className="itinerary-header">
        <h2 id="itinerary-title">{t('yourJourney')}</h2>
        {note && <p>{note}</p>}
      </header>

      {plan.length > 1 && (
        <div className="day-strip" role="tablist" aria-label={t('chooseDay')}>
          {plan.map((item, index) => (
            <button
              key={item.day}
              type="button"
              role="tab"
              aria-selected={index === current}
              className="day-tab"
              onClick={() => setSelected(index)}
            >
              <b>{t('day')} {item.day}</b>
              {item.theme && <span>{item.theme}</span>}
            </button>
          ))}
        </div>
      )}

      <div className="day-detail" role="tabpanel">
        <h3 className="day-heading">{day.theme ?? `${t('day')} ${day.day}`}</h3>

        <ol className="day-line">
          {day.activities.map(activity => {
            const part = daypart(activity.time);
            return (
              <li key={`${activity.time}-${activity.title}`} className={`stop stop-${part.id}`}>
                <div className="stop-when">
                  <time>{activity.time}</time>
                  <span>{t(part.label)}</span>
                </div>

                <div className="stop-card">
                  {activity.image && !failedImages.has(activity.image) ? (
                    <img
                      src={activity.image}
                      alt=""
                      loading="lazy"
                      className="stop-image"
                      onError={() => setFailedImages(previous => new Set(previous).add(activity.image!))}
                    />
                  ) : (
                    <span className={`stop-image stop-image-${activity.kind}`} aria-hidden="true">
                      <StopIcon kind={activity.kind} />
                    </span>
                  )}
                  <div className="stop-text">
                    <span className="stop-kind">{t(kindLabels[activity.kind])}</span>
                    <h4>{pick(activity.title, activity.titleAr)}</h4>
                    {activity.reason && <p>{activity.reason}</p>}
                    {activity.mapsUrl && (
                      <a href={activity.mapsUrl} target="_blank" rel="noopener noreferrer" className="stop-map">
                        {t('openMap')}
                      </a>
                    )}
                  </div>
                </div>
              </li>
            );
          })}
        </ol>

        {current < plan.length - 1 && (
          <button type="button" className="day-next" onClick={() => setSelected(current + 1)}>
            {t('nextDay')} ({t('day')} {plan[current + 1].day})
          </button>
        )}
      </div>
    </section>
  );
}
