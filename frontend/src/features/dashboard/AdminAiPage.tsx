// تبويب الذكاء الاصطناعي: هل مخطط الرحلات يعمل، وكم طلباً وصله وفشل. السيرفر يسجلها في backend/src/aiStats.js
// قارئ الحروف يُضاف لاحقاً: قسم ثانٍ بنفس الشكل
import { useCallback, useEffect, useState } from 'react';
import { AdminRequestError, getAiStatus, type AiRequest, type AiStatus } from '../../services/admin';
import { useLanguage } from '../../hooks/useLanguage';
import { AdminNotice, useAdminSignOut, useNotice } from './adminUi';

// أسباب الفشل كما يرسلها السيرفر
const reasonNames: Record<string, [string, string]> = {
  key: ['The service rejected the key', 'مفتاح الخدمة مرفوض'],
  limit: ['Provider usage limit reached', 'تجاوزنا حد الاستخدام عند المزوّد'],
  invalid: ['The answer was not a valid plan', 'الرد لم يكن خطة صالحة'],
  provider: ['Problem at the provider', 'خلل عند مزوّد الخدمة'],
  timeout: ['No answer in time', 'تأخر الرد كثيرًا'],
  network: ['Could not reach the service', 'تعذر الاتصال بالخدمة'],
  other: ['Another error', 'خطأ آخر'],
};

const filters: { id: 'all' | 'ok' | 'failed'; en: string; ar: string }[] = [
  { id: 'all', en: 'All', ar: 'الكل' },
  { id: 'ok', en: 'Succeeded', ar: 'الناجحة' },
  { id: 'failed', en: 'Failed', ar: 'الفاشلة' },
];

const PAGE_SIZE = 50;
const dayOf = (date: Date) => date.toLocaleDateString('en-CA');
// «2026-12-07 14:32» بتوقيت جهاز المستخدم
const stamp = (seconds: number) => {
  const date = new Date(seconds * 1000);
  return `${dayOf(date)} ${date.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}`;
};

export default function AdminAiPage() {
  const { pick } = useLanguage();
  const logout = useAdminSignOut();
  const { notice, setNotice } = useNotice();
  const [planner, setPlanner] = useState<AiStatus['planner'] | null>(null);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState<(typeof filters)[number]['id']>('all');
  const [shown, setShown] = useState(PAGE_SIZE);

  const load = useCallback(async () => {
    try {
      setPlanner((await getAiStatus()).planner);
    } catch (error) {
      if (error instanceof AdminRequestError && (error.status === 401 || error.status === 403)) {
        logout();
        return;
      }
      setNotice({ kind: 'error', text: pick('Could not load the AI status', 'تعذر تحميل حالة الذكاء الاصطناعي') });
    } finally {
      setLoading(false);
    }
  }, [logout, pick, setNotice]);

  // تحديث تلقائي كل 30 ثانية طالما الصفحة ظاهرة
  useEffect(() => {
    load();
    const timer = window.setInterval(() => { if (!document.hidden) load(); }, 30000);
    return () => window.clearInterval(timer);
  }, [load]);

  const requests = planner?.recent ?? [];
  const filtered = requests.filter((item) => filter === 'all' || (filter === 'ok') === Boolean(item.ok));
  const today = dayOf(new Date());
  const todays = requests.filter((item) => dayOf(new Date(item.time * 1000)) === today);
  const reasonName = (item: AiRequest) => pick(...(reasonNames[item.reason ?? 'other'] ?? reasonNames.other));

  // الحالة من آخر طلب حقيقي: لا نرسل طلباً تجريبياً حتى لا نستهلك من حد المزوّد
  const status = (): { title: string; note: string } => {
    if (!planner) return { title: '—', note: '' };
    if (!planner.configured) return { title: pick('No key', 'المفتاح ناقص'), note: pick('Add AI_API_KEY to backend/.env', 'أضف AI_API_KEY في backend/.env') };
    const last = planner.recent[0];
    if (!last) return { title: pick('Not used yet', 'لم يُجرَّب'), note: pick('No requests so far', 'لا توجد طلبات بعد') };
    if (last.ok) return { title: pick('Working', 'يعمل'), note: pick('Judging by the last request', 'حسب آخر طلب') };
    return { title: pick('Failing', 'متعطل'), note: reasonName(last) };
  };
  const { title, note } = status();

  return (
    <>
      <header className="dashboard-header">
        <div>
          <p className="dashboard-eyebrow">Explore Hail · {pick('Admin', 'لوحة الإدارة')}</p>
          <h1>{pick('AI', 'الذكاء الاصطناعي')}</h1>
          <p>{pick('Whether the trip planner is working and how often it is used. What visitors write is never saved.', 'هل مخطط الرحلات يعمل، وكم مرة استُخدم. لا يُحفظ ما يكتبه الزائر.')}</p>
        </div>
      </header>

      <div className="dashboard-grid">
        <article className="dashboard-card dashboard-card-primary">
          <span>{pick('Trip planner', 'مخطط الرحلات')}</span>
          <strong>{title}</strong>
          <small>{note}</small>
        </article>
        <article className="dashboard-card">
          <span>{pick('Requests today', 'طلبات اليوم')}</span>
          <strong>{todays.length}</strong>
          <small>{pick('Plans asked for', 'خطط طلبها الزوار')}</small>
        </article>
        <article className="dashboard-card">
          <span>{pick('All requests', 'كل الطلبات')}</span>
          <strong>{planner?.total ?? 0}</strong>
          <small>{pick('Since counting started', 'منذ بدأ العدّ')}</small>
        </article>
        <article className="dashboard-card">
          <span>{pick('Failed requests', 'الطلبات الفاشلة')}</span>
          <strong>{planner?.failed ?? 0}</strong>
          <small>
            {pick('Today', 'اليوم')}: {todays.filter((item) => !item.ok).length}
          </small>
        </article>
      </div>

      <AdminNotice notice={notice} onClose={() => setNotice(null)} />

      <section className="dashboard-panel">
        <div className="admin-list-heading">
          <div>
            <p className="dashboard-eyebrow">{pick('Latest 500 requests', 'آخر 500 طلب')}</p>
            <h2>
              {pick('Planner requests', 'طلبات المخطط')} <span className="admin-count">{filtered.length}</span>
            </h2>
          </div>
        </div>

        <div className="admin-chips" role="group" aria-label={pick('Filter by result', 'تصفية حسب النتيجة')}>
          {filters.map((item) => (
            <button key={item.id} type="button" className={filter === item.id ? 'is-active' : ''} onClick={() => setFilter(item.id)}>
              {pick(item.en, item.ar)}
            </button>
          ))}
        </div>

        {loading && (
          <div className="admin-skeletons" aria-label={pick('Loading', 'جارٍ التحميل')}>
            {[0, 1, 2].map((key) => <div key={key} className="admin-skeleton" />)}
          </div>
        )}
        {!loading && filtered.length === 0 && (
          <div className="admin-empty">
            <strong>{requests.length ? pick('No matching results', 'لا توجد نتائج مطابقة') : pick('No requests yet', 'لا توجد طلبات بعد')}</strong>
            <p>{requests.length ? pick('Try another filter.', 'جرّب تصفية أخرى.') : pick('Plans asked for from now on show up here.', 'تظهر هنا الخطط المطلوبة من الآن فصاعدًا.')}</p>
          </div>
        )}

        <div className="admin-rows">
          {filtered.slice(0, shown).map((item) => (
            <article className="admin-log-row" key={item.id}>
              <time dir="ltr" dateTime={new Date(item.time * 1000).toISOString()}>{stamp(item.time)}</time>
              <div className="admin-provider-info">
                <strong className={item.ok ? '' : 'is-danger'}>{item.ok ? pick('Plan delivered', 'وصلت الخطة') : pick('Request failed', 'فشل الطلب')}</strong>
                {!item.ok && <span>{reasonName(item)}</span>}
              </div>
              <div className="admin-log-actor">
                <bdi>{(item.durationMs / 1000).toFixed(1)} {pick('s', 'ث')}</bdi>
                <small>{pick('Response time', 'مدة الرد')}</small>
              </div>
            </article>
          ))}
        </div>
        {filtered.length > shown && (
          <button type="button" className="btn btn-ghost btn-sm admin-more" onClick={() => setShown((value) => value + PAGE_SIZE)}>
            {pick('Show more', 'عرض المزيد')}
          </button>
        )}
      </section>
    </>
  );
}
