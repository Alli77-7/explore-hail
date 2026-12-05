// صفحة مخطط الرحلات: الطلب على جنب، وجنبه مباشرة الخطة (كيف فهم الـ AI ← الأيام ← الجهات المقترحة)
import { useCallback, useEffect, useState } from 'react';
import PageHeader from '../../components/layout/PageHeader/PageHeader';
import Toast from '../../components/ui/Toast/Toast';
import { useLanguage } from '../../hooks/useLanguage';
import { useToast } from '../../hooks/useToast';
import PlanActions from './components/PlanActions';
import PlanDocument from './components/PlanDocument';
import PlanReading from './components/PlanReading';
import RecommendedPartners from './components/RecommendedPartners';
import TripComposer from './components/TripComposer';
import TripTimeline from './components/TripTimeline';
import { fetchSmartPlan } from './planner.api';
import type { PlanDay, SmartPlan, TripPreferences } from './planner.types';
import { buildItinerary } from './planner.utils';
import './tripPlanner.css';

export default function TripPlannerPage() {
  const { t, lang } = useLanguage();
  const { toast, showToast } = useToast();
  const [preferences, setPreferences] = useState<TripPreferences>({ request: '', interests: ['nature', 'history'], days: 2 });
  const [smartPlan, setSmartPlan] = useState<SmartPlan | null>(null);
  const [planVersion, setPlanVersion] = useState(0);
  const [loading, setLoading] = useState(false);
  const [smartFailed, setSmartFailed] = useState(false);
  const [fallbackPlan, setFallbackPlan] = useState<PlanDay[]>([]);
  const [variant, setVariant] = useState(0); // ترتيب الخطة السريعة، يزيد مع كل "غيّرها"
  const [previous, setPrevious] = useState<{ smartPlan: SmartPlan | null; variant: number } | null>(null);
  const [exporting, setExporting] = useState(false);
  const finishExport = useCallback(() => setExporting(false), []);
  const days = smartPlan ? smartPlan.days : fallbackPlan;

  // The local plan only depends on days and interests; depending on the whole object
  // re-fetched the catalog on every keystroke in the free-text request box.
  const interestsKey = preferences.interests.join(',');
  useEffect(() => {
    let active = true;
    buildItinerary({ request: '', days: preferences.days, interests: interestsKey ? interestsKey.split(',') as TripPreferences['interests'] : [] }, variant)
      .then(plan => { if (active) setFallbackPlan(plan); })
      .catch(error => console.error('Failed to build local itinerary:', error));
    return () => { active = false; };
  }, [preferences.days, interestsKey, variant]);

  // بعد الإنشاء نطلع المستخدم لأول الخطة
  const scrollToResults = () => {
    requestAnimationFrame(() =>
      document.getElementById('planner-results')?.scrollIntoView({ behavior: 'smooth', block: 'start' }),
    );
  };

  const handleGenerate = async () => {
    setLoading(true);
    try {
      setSmartPlan(await fetchSmartPlan(preferences, lang));
      setPrevious(null);
      setSmartFailed(false);
      setPlanVersion(version => version + 1);
      showToast(t('planUpdated'));
      scrollToResults();
    } catch (error) {
      // لو الموديل أو الباك إند ما اشتغل نكمل بالخطة الأساسية
      console.error(error);
      setSmartPlan(null);
      setSmartFailed(true);
      showToast(t('planFallback'), 'error');
      scrollToResults();
    } finally {
      setLoading(false);
    }
  };

  // تغيير الخطة: بدون ملاحظات على الخطة السريعة نبدل ترتيبها فوراً، وغير كذا نرجع للـ AI
  const handleRevise = async (feedback: string) => {
    const snapshot = { smartPlan, variant };
    const reshuffle = () => {
      setPrevious(snapshot);
      setSmartPlan(null);
      setVariant(current => current + 1);
      setPlanVersion(version => version + 1);
    };

    if (!feedback && !smartPlan) {
      reshuffle();
      showToast(t('planChanged'));
      return;
    }

    setLoading(true);
    try {
      const revised = await fetchSmartPlan(
        { ...preferences, request: smartPlan?.request ?? preferences.request, days: days.length },
        lang,
        {
          feedback: feedback || t('fbDifferent'),
          previous: days.map(day => day.activities.flatMap(activity => activity.placeId ?? [])),
        },
      );
      setPrevious(snapshot);
      setSmartPlan(revised);
      setSmartFailed(false);
      setPlanVersion(version => version + 1);
      showToast(t('planChanged'));
      scrollToResults();
    } catch (error) {
      console.error(error);
      if (smartPlan) {
        showToast(t('changeFailed'), 'error');
      } else {
        reshuffle();
        showToast(t('changeFallback'), 'error');
      }
    } finally {
      setLoading(false);
    }
  };

  const handleUndo = () => {
    if (!previous) return;
    setSmartPlan(previous.smartPlan);
    setVariant(previous.variant);
    setPrevious(null);
    setPlanVersion(version => version + 1);
  };

  return (
    <div className="container page-container">
      <PageHeader compact eyebrow={t('plannerEyebrow')} title={t('plannerTitle')} text={t('plannerTextSmart')} />

      <div className="planner">
        <TripComposer preferences={preferences} onChange={setPreferences} onGenerate={handleGenerate} loading={loading} />

        <div id="planner-results" className="planner-results" aria-busy={loading}>
          {smartPlan && <PlanReading plan={smartPlan} />}
          {days.length > 0 && (
            <PlanActions
              busy={loading}
              exporting={exporting}
              canUndo={previous !== null}
              onExport={() => setExporting(true)}
              onUndo={handleUndo}
              onRevise={handleRevise}
            />
          )}
          <TripTimeline
            key={planVersion}
            plan={days}
            note={smartPlan ? undefined : t(smartFailed ? 'planFallback' : 'basePlanNote')}
          />
          <RecommendedPartners />
        </div>
      </div>

      {exporting && <PlanDocument days={days} smartPlan={smartPlan} preferences={preferences} onDone={finishExport} />}

      <Toast toast={toast} />
    </div>
  );
}
