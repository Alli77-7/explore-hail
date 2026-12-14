// تبويب الزوار: كم زائر دخل، وش يفتحون، ومتى يحجزون. السيرفر يكتب السجل في backend/src/visitorLog.js
// الزائر مجهول (رقم عشوائي من متصفحه)، والاسم والجوال يظهران فقط في الحجز والطابور لأن الزائر كتبهما بنفسه.
import { useCallback, useEffect, useState } from 'react';
import {
  AdminRequestError,
  deleteAllVisitorEvents,
  getVisitorStats,
  saveVisitorKeepDays,
  type VisitorEvent,
  type VisitorStats,
} from '../../services/admin';
import { useLanguage } from '../../hooks/useLanguage';
import { AdminNotice, errorText, useAdminSignOut, useNotice } from './adminUi';
import AdminKeepBar from './AdminKeepBar';

const kinds: { id: VisitorEvent['kind'] | 'all'; en: string; ar: string }[] = [
  { id: 'all', en: 'All', ar: 'الكل' },
  { id: 'page', en: 'Pages', ar: 'الصفحات' },
  { id: 'place', en: 'Places', ar: 'الأماكن' },
  { id: 'booking', en: 'Bookings', ar: 'الحجوزات' },
  { id: 'queue', en: 'Waiting lists', ar: 'الطوابير' },
];

const PAGE_SIZE = 50;
// «2026-12-07 14:32» بتوقيت جهاز المستخدم
const stamp = (seconds: number) => {
  const date = new Date(seconds * 1000);
  return `${date.toLocaleDateString('en-CA')} ${date.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}`;
};

export default function AdminVisitorsPage() {
  const { pick } = useLanguage();
  const logout = useAdminSignOut();
  const { notice, setNotice } = useNotice();
  const [stats, setStats] = useState<VisitorStats | null>(null);
  const [kind, setKind] = useState<VisitorEvent['kind'] | 'all'>('all');
  const [shown, setShown] = useState(PAGE_SIZE);

  const handle = useCallback((error: unknown, fallback: string) => {
    if (error instanceof AdminRequestError && (error.status === 401 || error.status === 403)) return logout();
    setNotice({ kind: 'error', text: errorText(error, fallback) });
  }, [logout, setNotice]);

  const load = useCallback(async () => {
    try {
      setStats(await getVisitorStats());
    } catch (error) {
      handle(error, pick('Could not load the visitor log', 'تعذر تحميل سجل الزوار'));
    }
  }, [handle, pick]);

  // تحديث تلقائي كل 30 ثانية طالما الصفحة ظاهرة
  useEffect(() => {
    load();
    const timer = window.setInterval(() => { if (!document.hidden) load(); }, 30000);
    return () => window.clearInterval(timer);
  }, [load]);

  const saveDays = async (days: number) => {
    try {
      const { deleted } = await saveVisitorKeepDays(days);
      setNotice({
        kind: 'success',
        text: deleted
          ? pick(`Saved. ${deleted} old events were deleted.`, `انحفظت المدة، وانحذف ${deleted} من الأحداث القديمة.`)
          : pick('Saved the keeping time.', 'انحفظت المدة.'),
      });
      load();
    } catch (error) {
      handle(error, pick('Could not save', 'تعذر الحفظ'));
    }
  };

  const removeAll = async () => {
    if (!stats?.total) return;
    if (!window.confirm(pick(`All ${stats.total} recorded events will be deleted for good.\nAre you sure?`, `ستُحذف كل الأحداث المسجّلة (${stats.total}) نهائيًا.\nهل أنت متأكد؟`))) return;
    try {
      await deleteAllVisitorEvents();
      setNotice({ kind: 'success', text: pick('Visitor log cleared', 'انمسح سجل الزوار') });
      load();
    } catch (error) {
      handle(error, pick('Could not delete the log', 'تعذر حذف السجل'));
    }
  };

  const nameOf = (item: { target: string; targetAr: string }) => pick(item.target, item.targetAr);
  const describe = (event: VisitorEvent) => {
    switch (event.kind) {
      case 'page': return pick(`Opened ${nameOf(event)}`, `فتح صفحة ${nameOf(event)}`);
      case 'place': return pick('Opened ', 'فتح ') + nameOf(event);
      case 'booking': return pick('Booking request at ', 'طلب حجز في ') + nameOf(event);
      default: return pick('Joined the waiting list at ', 'انضم لطابور ') + nameOf(event);
    }
  };

  const filtered = (stats?.latest ?? []).filter((event) => kind === 'all' || event.kind === kind);
  const busiest = Math.max(1, ...(stats?.daily ?? []).map((day) => day.visitors));
  const topPlace = Math.max(1, ...(stats?.topPlaces ?? []).map((row) => row.count));
  const topPage = Math.max(1, ...(stats?.topPages ?? []).map((row) => row.count));

  return (
    <>
      <header className="dashboard-header">
        <div>
          <p className="dashboard-eyebrow">Explore Hail · {pick('Admin', 'لوحة الإدارة')}</p>
          <h1>{pick('Visitors', 'الزوار')}</h1>
          <p>{pick('What visitors open on the site and when they book. A visitor is a random number kept in their browser. Names and phone numbers appear only in bookings and waiting lists, where the visitor typed them.', 'وش يفتح الزوار في الموقع ومتى يحجزون. الزائر رقم عشوائي محفوظ في متصفحه. الاسم والجوال يظهران فقط في الحجز والطابور لأن الزائر كتبهما بنفسه.')}</p>
        </div>
      </header>

      <div className="dashboard-grid">
        <article className="dashboard-card dashboard-card-primary">
          <span>{pick('Visitors today', 'زوار اليوم')}</span>
          <strong>{stats?.visitors.today ?? '–'}</strong>
          <small>{pick('Different browsers', 'متصفحات مختلفة')}</small>
        </article>
        <article className="dashboard-card">
          <span>{pick('This week', 'هذا الأسبوع')}</span>
          <strong>{stats?.visitors.week ?? '–'}</strong>
          <small>{pick(`${stats?.visitors.month ?? 0} in 30 days`, `${stats?.visitors.month ?? 0} في 30 يوم`)}</small>
        </article>
        <article className="dashboard-card">
          <span>{pick('New today', 'جدد اليوم')}</span>
          <strong>{stats?.newToday ?? '–'}</strong>
          <small>{pick(`${stats?.returningToday ?? 0} returning`, `${stats?.returningToday ?? 0} راجعين`)}</small>
        </article>
        <article className="dashboard-card">
          <span>{pick('Bookings today', 'حجوزات اليوم')}</span>
          <strong>{stats?.bookingsToday ?? '–'}</strong>
          <small>{pick('Requests and waiting lists', 'طلبات حجز وطوابير')}</small>
        </article>
      </div>

      <AdminNotice notice={notice} onClose={() => setNotice(null)} />

      {stats && (
        <section className="dashboard-panel">
          <div className="admin-list-heading">
            <div>
              <p className="dashboard-eyebrow">{pick('Last 30 days', 'آخر 30 يوم')}</p>
              <h2>{pick('Visitors per day', 'الزوار كل يوم')}</h2>
            </div>
          </div>
          <div className="admin-bars" dir="ltr" role="img" aria-label={pick('Visitors per day for the last 30 days', 'عدد الزوار كل يوم في آخر 30 يوم')}>
            {stats.daily.map((day) => (
              <span key={day.day} className="admin-bar" title={`${day.day}: ${day.visitors}`}>
                <i style={{ height: `${Math.max(day.visitors ? 6 : 2, (day.visitors / busiest) * 100)}%` }} />
              </span>
            ))}
          </div>
          <div className="admin-bars-axis" dir="ltr">
            <span>{stats.daily[0].day}</span>
            <span>{stats.daily[stats.daily.length - 1].day}</span>
          </div>
        </section>
      )}

      {stats && (
        <div className="admin-visitor-columns">
          <section className="dashboard-panel">
            <p className="dashboard-eyebrow">{pick('Last 30 days', 'آخر 30 يوم')}</p>
            <h2>{pick('Most opened places', 'أكثر الأماكن فتحًا')}</h2>
            {stats.topPlaces.length === 0 && <p className="admin-detail-muted">{pick('No place has been opened yet.', 'ما انفتح أي مكان بعد.')}</p>}
            <ol className="admin-rank">
              {stats.topPlaces.map((row) => (
                <li key={row.target}>
                  <span><bdi>{nameOf(row)}</bdi></span>
                  <strong>{row.count}</strong>
                  <i style={{ width: `${(row.count / topPlace) * 100}%` }} />
                </li>
              ))}
            </ol>
          </section>

          <section className="dashboard-panel">
            <p className="dashboard-eyebrow">{pick('Last 30 days', 'آخر 30 يوم')}</p>
            <h2>{pick('Most opened pages', 'أكثر الصفحات فتحًا')}</h2>
            {stats.topPages.length === 0 && <p className="admin-detail-muted">{pick('No page has been opened yet.', 'ما انفتحت أي صفحة بعد.')}</p>}
            <ol className="admin-rank">
              {stats.topPages.map((row) => (
                <li key={row.target}>
                  <span>{nameOf(row)}</span>
                  <strong>{row.count}</strong>
                  <i style={{ width: `${(row.count / topPage) * 100}%` }} />
                </li>
              ))}
            </ol>
          </section>

          <section className="dashboard-panel">
            <p className="dashboard-eyebrow">{pick('Last 30 days', 'آخر 30 يوم')}</p>
            <h2>{pick('Smart tools used', 'الأدوات الذكية المستخدمة')}</h2>
            <dl className="admin-tool-counts">
              <div><dt>{pick('Trip planner', 'مخطط الرحلات')}</dt><dd>{stats.features.planner}</dd></div>
              <div><dt>{pick('Aja', 'أجا')}</dt><dd>{stats.features.aja}</dd></div>
              <div><dt>{pick('Letter reader', 'قارئ الحروف')}</dt><dd>{stats.features.reader}</dd></div>
            </dl>
          </section>
        </div>
      )}

      <section className="dashboard-panel">
        <div className="admin-list-heading">
          <div>
            <p className="dashboard-eyebrow">{pick(`Latest ${stats?.latest.length ?? 0} events`, `آخر ${stats?.latest.length ?? 0} حدث`)}</p>
            <h2>
              {pick('Events', 'الأحداث')} <span className="admin-count">{filtered.length}</span>
            </h2>
          </div>
        </div>

        <AdminKeepBar
          keepDays={stats?.keepDays ?? 90}
          hasItems={Boolean(stats?.total)}
          deleteAllLabel={['Delete all events', 'احذف كل الأحداث']}
          note={['Older events are deleted automatically. The IP address is never saved.', 'الأحداث الأقدم من المدة تنحذف تلقائيًا. عنوان الـIP لا يُحفظ أبدًا.']}
          onSave={saveDays}
          onDeleteAll={removeAll}
          onFail={(text) => setNotice({ kind: 'error', text })}
        />

        <div className="admin-chips" role="group" aria-label={pick('Filter by type', 'تصفية حسب النوع')}>
          {kinds.map((item) => (
            <button key={item.id} type="button" className={kind === item.id ? 'is-active' : ''} onClick={() => { setKind(item.id); setShown(PAGE_SIZE); }}>
              {pick(item.en, item.ar)}
            </button>
          ))}
        </div>

        {stats && filtered.length === 0 && (
          <div className="admin-empty">
            <strong>{pick('Nothing recorded yet', 'لا توجد أحداث بعد')}</strong>
            <p>{pick('Pages and places visitors open from now on show up here.', 'تظهر هنا الصفحات والأماكن اللي يفتحها الزوار من الآن فصاعدًا.')}</p>
          </div>
        )}

        <div className="admin-rows">
          {filtered.slice(0, shown).map((event) => (
            <article className="admin-log-row" key={event.id}>
              <time dir="ltr" dateTime={new Date(event.time * 1000).toISOString()}>{stamp(event.time)}</time>
              <div className="admin-provider-info">
                <strong><bdi>{describe(event)}</bdi></strong>
                {(event.name || event.phone) && (
                  <span>
                    {event.name && <bdi>{event.name}</bdi>}
                    {event.name && event.phone && ' · '}
                    {event.phone && <bdi dir="ltr">{event.phone}</bdi>}
                  </span>
                )}
              </div>
              <div className="admin-log-actor">
                <bdi dir="ltr">{event.visitor ? `#${event.visitor}` : pick('Unknown visitor', 'زائر غير معروف')}</bdi>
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
