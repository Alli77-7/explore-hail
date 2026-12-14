// تبويب سجل المنصة: من فعل ماذا ومتى. السيرفر يكتب السجل في backend/src/activityLog.js
// لإضافة نوع حدث جديد: أضف اسمه في actionNames
import { useCallback, useEffect, useState } from 'react';
import { AdminRequestError, getActivityLog, type ActivityEntry } from '../../services/admin';
import { useLanguage } from '../../hooks/useLanguage';
import { AdminNotice, useAdminSignOut, useNotice } from './adminUi';

const actionNames: Record<string, [string, string]> = {
  'login.success': ['Signed in', 'تسجيل دخول'], // سطور قديمة؛ الدخول الناجح ما عاد يُسجَّل
  'login.failed': ['Failed sign-in', 'محاولة دخول فاشلة'],
  'place.add': ['Place added', 'إضافة منشأة'],
  'place.account': ['Sign-in account created for a place', 'إنشاء حساب دخول لمنشأة'],
  'place.update': ['Place edited', 'تعديل منشأة'],
  'place.image': ['Place picture changed', 'تغيير صورة منشأة'],
  'place.delete': ['Place deleted', 'حذف منشأة'],
  'attraction.add': ['Attraction added', 'إضافة معلم'],
  'attraction.update': ['Attraction edited', 'تعديل معلم'],
  'attraction.image': ['Attraction picture changed', 'تغيير صورة معلم'],
  'attraction.delete': ['Attraction deleted', 'حذف معلم'],
  'admin.add': ['Admin added', 'إضافة مدير'],
  'admin.password': ['Admin changed their password', 'تغيير كلمة مرور مدير'],
  'admin.delete': ['Admin deleted', 'حذف مدير'],
  // نفس العملية تسجّل تأكيد حجز الفندق ونداء ضيف الطابور في المطعم، فالاسم يشمل الاثنين
  'booking.confirmed': ['Booking confirmed or guest called', 'تأكيد حجز أو نداء ضيف'],
  'booking.completed': ['Booking completed', 'إنهاء حجز'],
  'booking.cancelled': ['Booking cancelled', 'إلغاء حجز'],
  'booking.requeue': ['Guest moved to the back of the line', 'تأخير ضيف لآخر الطابور'],
  'booking.pending': ['Booking set back to waiting', 'إرجاع حجز للانتظار'],
  // أحداث الزوار (تُعرض في فلتر «زائر»)
  'visit.page': ['Opened a page', 'فتح صفحة'],
  'visit.place': ['Opened a place', 'فتح مكان'],
  'visit.booking': ['Booking request', 'طلب حجز'],
  'visit.queue': ['Joined a waiting list', 'انضم لطابور'],
};

// من سوّى الحدث. الافتراضي «الكل» = المدراء والمنشآت (أحداث الزوار كثيرة فلا تظهر إلا بفلتر «زائر»)
const people: { id: Who; en: string; ar: string }[] = [
  { id: 'all', en: 'All', ar: 'الكل' },
  { id: 'admin', en: 'Admins', ar: 'المدراء' },
  { id: 'provider', en: 'Places', ar: 'المنشآت' },
  { id: 'visitor', en: 'Visitors', ar: 'الزوار' },
];

// التصفية: الكلمة قبل النقطة في اسم الحدث
const groups: { id: string; en: string; ar: string }[] = [
  { id: 'all', en: 'All', ar: 'الكل' },
  { id: 'login', en: 'Failed sign-ins', ar: 'دخول فاشل' },
  { id: 'place', en: 'Places', ar: 'المنشآت' },
  { id: 'attraction', en: 'Attractions', ar: 'المعالم' },
  { id: 'booking', en: 'Bookings', ar: 'الحجوزات' },
  { id: 'admin', en: 'Admins', ar: 'المدراء' },
];

type Who = 'all' | 'admin' | 'provider' | 'visitor';

const PAGE_SIZE = 50;
const groupOf = (entry: ActivityEntry) => entry.action.split('.')[0];
const isDanger = (entry: ActivityEntry) => entry.action === 'login.failed' || entry.action.endsWith('.delete') || entry.action === 'booking.cancelled';
// «2026-12-07 14:32» بتوقيت جهاز المستخدم
const stamp = (seconds: number) => {
  const date = new Date(seconds * 1000);
  return `${date.toLocaleDateString('en-CA')} ${date.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}`;
};

export default function AdminLogPage() {
  const { pick } = useLanguage();
  const logout = useAdminSignOut();
  const { notice, setNotice } = useNotice();
  const [entries, setEntries] = useState<ActivityEntry[]>([]); // المدراء والمنشآت
  const [visitorEntries, setVisitorEntries] = useState<ActivityEntry[]>([]);
  const [who, setWho] = useState<Who>('all');
  const [loading, setLoading] = useState(true);
  const [group, setGroup] = useState('all');
  const [search, setSearch] = useState('');
  const [shown, setShown] = useState(PAGE_SIZE);

  const load = useCallback(async () => {
    try {
      const [staff, visitors] = await Promise.all([getActivityLog(), who === 'visitor' ? getActivityLog('visitor') : []]);
      setEntries(staff);
      setVisitorEntries(visitors);
    } catch (error) {
      if (error instanceof AdminRequestError && (error.status === 401 || error.status === 403)) {
        logout();
        return;
      }
      setNotice({ kind: 'error', text: pick('Could not load the activity log', 'تعذر تحميل سجل المنصة') });
    } finally {
      setLoading(false);
    }
  }, [logout, pick, setNotice, who]);

  // تحديث تلقائي كل 30 ثانية طالما الصفحة ظاهرة
  useEffect(() => {
    load();
    const timer = window.setInterval(() => { if (!document.hidden) load(); }, 30000);
    return () => window.clearInterval(timer);
  }, [load]);

  const actionName = (entry: ActivityEntry) => (actionNames[entry.action] ? pick(...actionNames[entry.action]) : entry.action);
  const targetName = (entry: ActivityEntry) => (entry.target ? pick(entry.target, entry.targetAr || entry.target) : '');
  const actorName = (entry: ActivityEntry) =>
    entry.role === 'visitor' ? `#${(entry.actor ?? '').slice(0, 6)}` : entry.actor ? `@${entry.actor}` : pick('Unknown username', 'اسم مستخدم غير موجود');
  const roleName = (entry: ActivityEntry) =>
    entry.role === 'admin' ? pick('Admin', 'مدير') : entry.role === 'provider' ? pick('Place', 'منشأة') : entry.role === 'visitor' ? pick('Visitor', 'زائر') : '';

  const term = search.trim().toLowerCase();
  const listed = who === 'visitor' ? visitorEntries : entries.filter((entry) => who === 'all' || entry.role === who);
  const filtered = listed.filter(
    (entry) =>
      (who === 'visitor' || group === 'all' || groupOf(entry) === group) &&
      `${entry.actor ?? ''} ${entry.target ?? ''} ${entry.targetAr ?? ''} ${entry.name ?? ''} ${entry.phone ?? ''}`.toLowerCase().includes(term),
  );

  const today = new Date().toLocaleDateString('en-CA');
  const todays = entries.filter((entry) => new Date(entry.time * 1000).toLocaleDateString('en-CA') === today);
  const countToday = (test: (entry: ActivityEntry) => boolean) => todays.filter(test).length;

  return (
    <>
      <header className="dashboard-header">
        <div>
          <p className="dashboard-eyebrow">Explore Hail · {pick('Admin', 'لوحة الإدارة')}</p>
          <h1>{pick('Activity log', 'سجل المنصة')}</h1>
          <p>{pick('Who did what and when. Passwords are never recorded. Visitor events show when you pick "Visitors".', 'من فعل ماذا ومتى. لا تُسجَّل كلمات المرور. أحداث الزوار تظهر عند اختيار «الزوار».')}</p>
        </div>
      </header>

      <div className="dashboard-grid">
        <article className="dashboard-card dashboard-card-primary">
          <span>{pick('Events today', 'أحداث اليوم')}</span>
          <strong>{todays.length}</strong>
          <small>{pick('Everything recorded', 'كل ما سُجِّل')}</small>
        </article>
        <article className="dashboard-card">
          <span>{pick('Bookings handled today', 'حجوزات معالجة اليوم')}</span>
          <strong>{countToday((entry) => groupOf(entry) === 'booking')}</strong>
          <small>{pick('Confirmed, completed, cancelled', 'تأكيد وإنهاء وإلغاء')}</small>
        </article>
        <article className="dashboard-card">
          <span>{pick('Failed sign-ins', 'محاولات فاشلة')}</span>
          <strong>{countToday((entry) => entry.action === 'login.failed')}</strong>
          <small>{pick('Today', 'اليوم')}</small>
        </article>
        <article className="dashboard-card">
          <span>{pick('Changes today', 'تغييرات اليوم')}</span>
          <strong>{countToday((entry) => !['login', 'booking'].includes(groupOf(entry)))}</strong>
          <small>{pick('Places, attractions, admins', 'المنشآت والمعالم والمدراء')}</small>
        </article>
      </div>

      <AdminNotice notice={notice} onClose={() => setNotice(null)} />

      <section className="dashboard-panel">
        <div className="admin-list-heading">
          <div>
            <p className="dashboard-eyebrow">{pick('Latest 500 events', 'آخر 500 حدث')}</p>
            <h2>
              {pick('Events', 'الأحداث')} <span className="admin-count">{filtered.length}</span>
            </h2>
          </div>
          <input className="input admin-search" type="search" placeholder={pick('Username or name...', 'اسم المستخدم أو الاسم...')} value={search} onChange={(e) => setSearch(e.target.value)} />
        </div>

        <div className="admin-chips" role="group" aria-label={pick('Filter by who did it', 'تصفية حسب من سوّاه')}>
          {people.map((item) => (
            <button key={item.id} type="button" className={who === item.id ? 'is-active' : ''} onClick={() => { setWho(item.id); setShown(PAGE_SIZE); }}>
              {pick(item.en, item.ar)}
            </button>
          ))}
        </div>
        {who !== 'visitor' && (
          <div className="admin-chips" role="group" aria-label={pick('Filter by type', 'تصفية حسب النوع')}>
            {groups.map((item) => (
              <button key={item.id} type="button" className={group === item.id ? 'is-active' : ''} onClick={() => setGroup(item.id)}>
                {pick(item.en, item.ar)}
              </button>
            ))}
          </div>
        )}

        {loading && (
          <div className="admin-skeletons" aria-label={pick('Loading', 'جارٍ التحميل')}>
            {[0, 1, 2].map((key) => <div key={key} className="admin-skeleton" />)}
          </div>
        )}
        {!loading && filtered.length === 0 && (
          <div className="admin-empty">
            <strong>{entries.length ? pick('No matching results', 'لا توجد نتائج مطابقة') : pick('Nothing recorded yet', 'لا توجد أحداث بعد')}</strong>
            <p>{entries.length ? pick('Try another search or type.', 'جرّب بحثًا أو نوعًا آخر.') : pick('Actions made from now on show up here.', 'تظهر هنا العمليات من الآن فصاعدًا.')}</p>
          </div>
        )}

        <div className="admin-rows">
          {filtered.slice(0, shown).map((entry) => (
            <article className="admin-log-row" key={entry.id}>
              <time dir="ltr" dateTime={new Date(entry.time * 1000).toISOString()}>{stamp(entry.time)}</time>
              <div className="admin-provider-info">
                <strong className={isDanger(entry) ? 'is-danger' : ''}>{actionName(entry)}</strong>
                {targetName(entry) && <span><bdi>{targetName(entry)}</bdi></span>}
                {(entry.name || entry.phone) && (
                  <span>
                    {entry.name && <bdi>{entry.name}</bdi>}
                    {entry.name && entry.phone && ' · '}
                    {entry.phone && <bdi dir="ltr">{entry.phone}</bdi>}
                  </span>
                )}
              </div>
              <div className="admin-log-actor">
                <bdi>{actorName(entry)}</bdi>
                <small>{roleName(entry)}</small>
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
