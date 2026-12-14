// شريط مدة الاحتفاظ بطلبات المخطط وزر «احذف الكل»، يظهر فوق قائمة طلبات المخطط.
// السيرفر: backend/src/plannerRequests.js
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AdminRequestError,
  deleteAllPlannerRequests,
  getPlannerSettings,
  savePlannerKeepDays,
  type PlannerSettings,
} from '../../services/admin';
import { useLanguage } from '../../hooks/useLanguage';
import { errorText } from './adminUi';
import AdminKeepBar from './AdminKeepBar';

type Props = {
  version: number; // يزيد لما تتغير القائمة (مثلاً حُذف طلب)، فنقرأ العدد من جديد
  onChanged: () => void; // بعد حفظ المدة أو الحذف: الصفحة تحدّث القائمة
  onDone: (text: string) => void;
  onFail: (text: string) => void;
  onSignedOut: () => void; // انتهت الجلسة
};

export default function AdminPlannerKeep(props: Props) {
  const { pick } = useLanguage();
  // الدوال تتغير مع كل رسم للصفحة الأم: نقرأ آخر نسخة منها بدون ما نعيد التحميل
  const latest = useRef(props);
  latest.current = props;
  const [settings, setSettings] = useState<PlannerSettings | null>(null);

  const handle = useCallback((error: unknown, fallback: string) => {
    if (error instanceof AdminRequestError && (error.status === 401 || error.status === 403)) return latest.current.onSignedOut();
    latest.current.onFail(errorText(error, fallback));
  }, []);

  const load = useCallback(async () => {
    try {
      setSettings(await getPlannerSettings());
    } catch (error) {
      handle(error, pick('Could not load the setting', 'تعذر تحميل الإعداد'));
    }
  }, [handle, pick]);

  useEffect(() => { load(); }, [load, props.version]);

  const saveDays = async (value: number) => {
    try {
      const { deleted } = await savePlannerKeepDays(value);
      props.onDone(deleted
        ? pick(`Saved. ${deleted} old requests were deleted.`, `انحفظت المدة، وانحذف ${deleted} من الطلبات القديمة.`)
        : pick('Saved the keeping time.', 'انحفظت المدة.'));
      props.onChanged();
    } catch (error) {
      handle(error, pick('Could not save', 'تعذر الحفظ'));
    }
  };

  const removeAll = async () => {
    if (!settings?.total) return;
    if (!window.confirm(pick(`All ${settings.total} saved requests will be deleted for good.\nAre you sure?`, `ستُحذف كل الطلبات المحفوظة (${settings.total}) نهائيًا.\nهل أنت متأكد؟`))) return;
    try {
      await deleteAllPlannerRequests();
      props.onDone(pick('All requests deleted', 'انحذفت كل الطلبات'));
      props.onChanged();
    } catch (error) {
      handle(error, pick('Could not delete the requests', 'تعذر حذف الطلبات'));
    }
  };

  return (
    <AdminKeepBar
      keepDays={settings?.keepDays ?? 100}
      hasItems={Boolean(settings?.total)}
      deleteAllLabel={['Delete all requests', 'احذف كل الطلبات']}
      note={['Older requests are deleted automatically. Only the details go: the counts stay.', 'الطلبات الأقدم من المدة تنحذف تلقائيًا. تنحذف التفاصيل فقط، والأرقام تبقى.']}
      onSave={saveDays}
      onDeleteAll={removeAll}
      onFail={props.onFail}
    />
  );
}
