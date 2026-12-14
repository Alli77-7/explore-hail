// تفاصيل طلب واحد من قائمة طلبات المخطط، تظهر تحت الصف نفسه عند الضغط عليه:
// ما طلبه الزائر، والخطة اللي طلعت له (أو أن الطلب فشل). أما أجا فرسائله تظهر داخل محادثاته (AdminAjaChats.tsx)
// السيرفر: backend/src/plannerRequests.js
import { useEffect, useRef, useState } from 'react';
import { AdminRequestError, deletePlannerRequest, getPlannerRequest, type PlannerRequestDetails } from '../../services/admin';
import { useLanguage } from '../../hooks/useLanguage';
import { errorText } from './adminUi';

type Pair = [string, string]; // [إنجليزي، عربي]

const interestNames: Record<string, Pair> = {
  nature: ['Nature', 'الطبيعة'],
  history: ['History', 'التاريخ'],
  adventure: ['Adventure', 'المغامرة'],
  food: ['Food', 'الأكل'],
};
const paceNames: Record<string, Pair> = {
  relaxed: ['Relaxed pace', 'وتيرة هادئة'],
  balanced: ['Balanced pace', 'وتيرة متوازنة'],
  packed: ['Packed pace', 'وتيرة مزدحمة'],
};

type Props = {
  usageId: number; // رقم سطر الطلب في ai_usage
  onDeleted: () => void; // بعد حذف الطلب: الصفحة تحدّث القائمة
  onDone: (text: string) => void;
  onFail: (text: string) => void;
  onSignedOut: () => void; // انتهت الجلسة
};

export default function AdminPlannerRequest(props: Props) {
  const { pick } = useLanguage();
  const { usageId } = props;
  // الدوال تتغير مع كل رسم للصفحة الأم: نقرأ آخر نسخة منها بدون ما نعيد تحميل التفاصيل
  const latest = useRef(props);
  latest.current = props;

  const [details, setDetails] = useState<PlannerRequestDetails | null>(null);
  const [gone, setGone] = useState(false); // التفاصيل انحذفت (انتهت مدة الاحتفاظ)

  useEffect(() => {
    let cancelled = false;
    getPlannerRequest(usageId)
      .then(setDetails)
      .catch((error) => {
        if (cancelled) return;
        if (error instanceof AdminRequestError && (error.status === 401 || error.status === 403)) return latest.current.onSignedOut();
        if (error instanceof AdminRequestError && error.status === 404) return setGone(true);
        latest.current.onFail(errorText(error, 'Could not open the request'));
      });
    return () => { cancelled = true; };
  }, [usageId]);

  const remove = async () => {
    if (!window.confirm(pick('This request will be deleted for good.\nAre you sure?', 'سيُحذف هذا الطلب نهائيًا.\nهل أنت متأكد؟'))) return;
    try {
      await deletePlannerRequest(usageId);
      latest.current.onDone(pick('Request deleted', 'انحذف الطلب'));
      latest.current.onDeleted();
    } catch (error) {
      latest.current.onFail(errorText(error, pick('Could not delete the request', 'تعذر حذف الطلب')));
    }
  };

  if (gone) {
    return (
      <div className="admin-chat-body">
        <p className="admin-keep-note">{pick('The details of this request were deleted.', 'تفاصيل هذا الطلب انحذفت.')}</p>
      </div>
    );
  }
  if (!details) {
    return <div className="admin-chat-body"><div className="admin-skeleton" /></div>;
  }

  const { request, plan } = details;
  const interests = request.interests.map((id) => pick(...(interestNames[id] ?? [id, id]))).join(pick(', ', '، '));
  const placeName = (place: { name: string; nameAr: string }) => pick(place.name, place.nameAr);

  return (
    <div className="admin-chat-body">
      <div className="admin-bubble is-user">
        <small>{request.feedback ? pick('Visitor asked to change the plan', 'الزائر طلب تعديل الخطة') : pick('Visitor request', 'طلب الزائر')}</small>
        {request.request
          ? <p>{request.request}</p>
          : <p className="admin-detail-muted">{pick('No text: the visitor only chose from the options.', 'بدون نص: الزائر اختار من الخيارات فقط.')}</p>}
        {request.feedback && <p><b>{pick('Change asked for: ', 'التعديل المطلوب: ')}</b>{request.feedback}</p>}
        <p className="admin-detail-muted">
          {pick(`${request.days} days`, `${request.days} أيام`)}
          {interests && <> · {interests}</>}
          {' · '}{request.lang === 'ar' ? 'العربية' : 'English'}
        </p>
      </div>

      {!plan && <p className="admin-keep-note">{pick('No plan came back for this request.', 'ما طلعت خطة لهذا الطلب.')}</p>}
      {plan && (
        <div className="admin-plan">
          <small>{pick('The plan the visitor got', 'الخطة اللي طلعت للزائر')}</small>
          <p>
            <b>{plan.understanding.travelers}</b> · {pick(...(paceNames[plan.understanding.pace] ?? [plan.understanding.pace, plan.understanding.pace]))}
          </p>
          <p>{plan.understanding.summary}</p>
          {plan.insights.length > 0 && (
            <ul className="admin-plan-list">
              {plan.insights.map((insight, index) => (
                <li key={index}><q>{insight.quote}</q> ← {insight.decision}</li>
              ))}
            </ul>
          )}
          {plan.stay && <p><b>{pick('Stay: ', 'الإقامة: ')}</b>{placeName(plan.stay)}. {plan.stay.reason}</p>}
          {plan.days.map((day) => (
            <div key={day.day} className="admin-plan-day">
              <h3>{pick(`Day ${day.day}`, `اليوم ${day.day}`)}{day.theme && <> · {day.theme}</>}</h3>
              <ul className="admin-plan-list">
                {day.activities.map((activity, index) => (
                  <li key={index}>
                    <time dir="ltr">{activity.time}</time> <b>{placeName(activity)}</b>{activity.reason && <> — {activity.reason}</>}
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      )}
      <button type="button" className="admin-link-danger" onClick={remove}>{pick('Delete this request', 'احذف هذا الطلب')}</button>
    </div>
  );
}
