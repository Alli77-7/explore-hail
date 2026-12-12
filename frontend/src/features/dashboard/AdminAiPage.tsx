// تبويب الذكاء الاصطناعي: هل مخطط الرحلات وقارئ الحروف وأجا يعملون، وكم طلباً وصلهم وفشل.
// السيرفر يسجل الطلبات ويفحص الخدمة في backend/src/aiStats.js
// صور القارئ وعلامات «خطأ» في AdminReaderPhotos.tsx، ومحادثات أجا في AdminAjaChats.tsx
// لإضافة خدمة جديدة: أضفها في AiStatus (services/admin.ts) ثم في labels و statusOf هنا
import { useCallback, useEffect, useState } from 'react';
import { AdminRequestError, getAiStatus, type AiRequest, type AiStatus } from '../../services/admin';
import { useLanguage } from '../../hooks/useLanguage';
import { AdminNotice, useAdminSignOut, useNotice } from './adminUi';
import AdminAjaChats from './AdminAjaChats';
import AdminReaderPhotos from './AdminReaderPhotos';

type ServiceId = 'planner' | 'reader' | 'aja';
type State = 'ok' | 'bad' | 'idle'; // لون النقطة: أخضر، أحمر، رمادي
type Pair = [string, string]; // [إنجليزي، عربي]

// أسباب الفشل كما يرسلها السيرفر
const reasonNames: Record<string, Pair> = {
  key: ['The service rejected the key', 'مفتاح الخدمة مرفوض'],
  limit: ['Provider usage limit reached', 'تجاوزنا حد الاستخدام عند المزوّد'],
  invalid: ['The answer was not a valid plan', 'الرد لم يكن خطة صالحة'],
  provider: ['Problem at the provider', 'خلل عند مزوّد الخدمة'],
  timeout: ['No answer in time', 'تأخر الرد كثيرًا'],
  network: ['Could not reach the service', 'تعذر الاتصال بالخدمة'],
  unavailable: ['The letter service was not running', 'خدمة قراءة الحروف لم تكن شغالة'],
  failed: ['The letter service failed', 'فشلت خدمة قراءة الحروف'],
  unreadable: ['The photo could not be read', 'الصورة لم تنقرأ'],
  model_down: ['The AI model did not answer', 'نموذج الذكاء الاصطناعي ما رد'],
  agent_down: ['Aja\'s service was not running', 'خادم أجا ما كان شغالًا'],
  agent_failed: ['Aja failed to answer', 'أجا ما قدر يرد'],
  other: ['Another error', 'خطأ آخر'],
};

// نصوص كل خدمة
const labels: Record<ServiceId, { name: Pair; today: Pair; list: Pair; done: Pair; empty: Pair }> = {
  planner: {
    name: ['Trip planner', 'مخطط الرحلات'],
    today: ['Plans asked for', 'خطط طلبها الزوار'],
    list: ['Planner requests', 'طلبات المخطط'],
    done: ['Plan delivered', 'وصلت الخطة'],
    empty: ['Plans asked for from now on show up here.', 'تظهر هنا الخطط المطلوبة من الآن فصاعدًا.'],
  },
  reader: {
    name: ['Letter reader', 'قارئ الحروف'],
    today: ['Photos visitors sent', 'صور أرسلها الزوار'],
    list: ['Letter readings', 'قراءات الحروف'],
    done: ['Photo read', 'انقرأت الصورة'],
    empty: ['Photos sent from now on show up here.', 'تظهر هنا الصور المرسلة من الآن فصاعدًا.'],
  },
  aja: {
    name: ['Aja', 'أجا'],
    today: ['Messages visitors sent', 'رسائل أرسلها الزوار'],
    list: ['Aja requests', 'طلبات أجا'],
    done: ['Aja answered', 'أجا رد'],
    empty: ['Messages sent to Aja from now on show up here.', 'تظهر هنا الرسائل المرسلة لأجا من الآن فصاعدًا.'],
  },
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
  const { notice, setNotice, fail, succeed } = useNotice();
  const [data, setData] = useState<AiStatus | null>(null);
  const [loading, setLoading] = useState(true);
  const [service, setService] = useState<ServiceId>('planner');
  const [filter, setFilter] = useState<(typeof filters)[number]['id']>('all');
  const [shown, setShown] = useState(PAGE_SIZE);

  const load = useCallback(async () => {
    try {
      setData(await getAiStatus());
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

  const reasonName = (item: AiRequest) => pick(...(reasonNames[item.reason ?? 'other'] ?? reasonNames.other));

  // الحالة: المخطط من آخر طلب حقيقي (لا نرسل طلباً تجريبياً حتى لا نستهلك من حد المزوّد)،
  // وقارئ الحروف من فحص مباشر لأن سؤاله مجاني
  const statusOf = (id: ServiceId): { state: State; title: string; note: string } => {
    if (!data) return { state: 'idle', title: '—', note: '' };
    if (id === 'aja') {
      const { reachable, model } = data.aja;
      if (!reachable) return { state: 'bad', title: pick('Stopped', 'متوقف'), note: pick('The service does not answer', 'الخادم لا يرد') };
      return { state: 'ok', title: pick('Working', 'يعمل'), note: model ? `${pick('Model', 'النموذج')}: ${model}` : pick('Answers right now', 'يرد الآن') };
    }
    if (id === 'reader') {
      const { reachable, modelLoaded } = data.reader;
      if (!reachable) return { state: 'bad', title: pick('Stopped', 'متوقفة'), note: pick('The service does not answer', 'الخدمة لا ترد') };
      if (!modelLoaded) return { state: 'bad', title: pick('No model', 'بدون مودل'), note: pick('The service runs but the model is not loaded', 'الخدمة تعمل لكن المودل غير محمّل') };
      return { state: 'ok', title: pick('Working', 'تعمل'), note: pick('Answers right now', 'ترد الآن') };
    }
    const { configured, recent } = data.planner;
    if (!configured) return { state: 'bad', title: pick('No key', 'المفتاح ناقص'), note: pick('Add AI_API_KEY to backend/.env', 'أضف AI_API_KEY في backend/.env') };
    if (!recent[0]) return { state: 'idle', title: pick('Not used yet', 'لم يُجرَّب'), note: pick('No requests so far', 'لا توجد طلبات بعد') };
    if (recent[0].ok) return { state: 'ok', title: pick('Working', 'يعمل'), note: pick('Judging by the last request', 'حسب آخر طلب') };
    return { state: 'bad', title: pick('Failing', 'متعطل'), note: reasonName(recent[0]) };
  };

  const chooseService = (id: ServiceId) => {
    setService(id);
    setFilter('all');
    setShown(PAGE_SIZE);
  };

  const text = labels[service];
  const stats = data?.[service];
  const requests = stats?.recent ?? [];
  const filtered = requests.filter((item) => filter === 'all' || (filter === 'ok') === Boolean(item.ok));
  const today = dayOf(new Date());
  const todays = requests.filter((item) => dayOf(new Date(item.time * 1000)) === today);
  const { title, note } = statusOf(service);

  return (
    <>
      <header className="dashboard-header">
        <div>
          <p className="dashboard-eyebrow">Explore Hail · {pick('Admin', 'لوحة الإدارة')}</p>
          <h1>{pick('AI', 'الذكاء الاصطناعي')}</h1>
          <p>{pick('Whether the trip planner, the letter reader and Aja are working and how often they are used. The reader keeps the photos it looked at and Aja keeps its chats, so you can check them. What visitors write to the planner is never saved.', 'هل مخطط الرحلات وقارئ الحروف وأجا يعملون، وكم مرة استُخدموا. القارئ يحفظ الصور اللي قرأها وأجا يحفظ محادثاته عشان تراجعها هنا، أما ما يكتبه الزائر في المخطط فلا يُحفظ.')}</p>
        </div>
      </header>

      <div className="admin-chips admin-service-switch" role="group" aria-label={pick('Choose a service', 'اختر الخدمة')}>
        {(Object.keys(labels) as ServiceId[]).map((id) => (
          <button key={id} type="button" className={service === id ? 'is-active' : ''} onClick={() => chooseService(id)}>
            <span className={`admin-dot is-${statusOf(id).state}`} aria-hidden="true" />
            {pick(...labels[id].name)}
          </button>
        ))}
      </div>

      <div className="dashboard-grid">
        <article className="dashboard-card dashboard-card-primary">
          <span>{pick(...text.name)}</span>
          <strong>{title}</strong>
          <small>{note}</small>
        </article>
        <article className="dashboard-card">
          <span>{pick('Requests today', 'طلبات اليوم')}</span>
          <strong>{todays.length}</strong>
          <small>{pick(...text.today)}</small>
        </article>
        <article className="dashboard-card">
          <span>{pick('All requests', 'كل الطلبات')}</span>
          <strong>{stats?.total ?? 0}</strong>
          <small>{pick('Since counting started', 'منذ بدأ العدّ')}</small>
        </article>
        <article className="dashboard-card">
          <span>{pick('Failed requests', 'الطلبات الفاشلة')}</span>
          <strong>{stats?.failed ?? 0}</strong>
          <small>
            {pick('Today', 'اليوم')}: {todays.filter((item) => !item.ok).length}
          </small>
        </article>
      </div>

      <AdminNotice notice={notice} onClose={() => setNotice(null)} />

      {/* صور القارئ فوق قائمة الطلبات: هي اللي يراجعها الأدمن */}
      {service === 'reader' && <AdminReaderPhotos onDone={succeed} onFail={fail} onSignedOut={logout} />}
      {service === 'aja' && <AdminAjaChats onDone={succeed} onFail={fail} onSignedOut={logout} />}

      <section className="dashboard-panel">
        <div className="admin-list-heading">
          <div>
            <p className="dashboard-eyebrow">{pick('Latest 500 requests', 'آخر 500 طلب')}</p>
            <h2>
              {pick(...text.list)} <span className="admin-count">{filtered.length}</span>
            </h2>
          </div>
        </div>

        <div className="admin-chips" role="group" aria-label={pick('Filter by result', 'تصفية حسب النتيجة')}>
          {filters.map((item) => (
            <button key={item.id} type="button" className={filter === item.id ? 'is-active' : ''} onClick={() => { setFilter(item.id); setShown(PAGE_SIZE); }}>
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
            <p>{requests.length ? pick('Try another filter.', 'جرّب تصفية أخرى.') : pick(...text.empty)}</p>
          </div>
        )}

        <div className="admin-rows">
          {filtered.slice(0, shown).map((item) => (
            <article className="admin-log-row" key={item.id}>
              <time dir="ltr" dateTime={new Date(item.time * 1000).toISOString()}>{stamp(item.time)}</time>
              <div className="admin-provider-info">
                <strong className={item.ok ? '' : 'is-danger'}>{item.ok ? pick(...text.done) : pick('Request failed', 'فشل الطلب')}</strong>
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
