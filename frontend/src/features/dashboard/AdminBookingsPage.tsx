// تبويب الحجوزات: كل حجوزات المنشآت للعرض، مع إلغاء الحجز الوهمي أو المكرر
// التأكيد وإنهاء الحجز يبقيان في لوحة المنشأة نفسها، لأنها تعرف إن كان عندها مكان
import { useCallback, useEffect, useState } from 'react';
import {
  AdminRequestError,
  cancelBooking,
  getAdminBookings,
  type AdminBooking,
  type BookingStatus,
} from '../../services/admin';
import { useLanguage } from '../../hooks/useLanguage';
import { peoplePhrase } from '../../utils/queueText';
import { AdminNotice, errorText, useAdminSignOut, useNotice, westernDigits } from './adminUi';

const statusNames: Record<BookingStatus, [string, string]> = {
  pending: ['Waiting for reply', 'بانتظار الرد'],
  confirmed: ['Confirmed', 'مؤكد'],
  completed: ['Completed', 'منتهي'],
  cancelled: ['Cancelled', 'ملغي'],
  rejected: ['Rejected', 'مرفوض'],
};
const roomNames: Record<string, [string, string]> = {
  studio: ['Studio', 'استديو'],
  'one-bedroom': ['One bedroom', 'غرفة وصالة'],
  'two-bedroom': ['Two bedrooms', 'غرفتين وصالة'],
};
// «ملغي» في التصفية يشمل المرفوض أيضاً
const filters = ['all', 'pending', 'confirmed', 'completed', 'cancelled'] as const;
const PAGE_SIZE = 30;

const isActive = (booking: AdminBooking) => booking.status === 'pending' || booking.status === 'confirmed';
const isCancelled = (booking: AdminBooking) => booking.status === 'cancelled' || booking.status === 'rejected';
// التاريخ بين علامتي «اتجاه من اليسار» حتى لا تنعكس أجزاؤه وسط النص العربي (2026-12-20 لا 20-12-2026)
const day = (value: string | null) => (value ? `⁦${value.slice(0, 10)}⁩` : '');

export default function AdminBookingsPage() {
  const { lang, pick } = useLanguage();
  const logout = useAdminSignOut();
  const { notice, setNotice, fail, succeed } = useNotice();
  const [bookings, setBookings] = useState<AdminBooking[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<(typeof filters)[number]>('all');
  const [place, setPlace] = useState('all');
  const [shown, setShown] = useState(PAGE_SIZE);
  const [busyId, setBusyId] = useState<number | null>(null);

  const load = useCallback(async () => {
    try {
      setBookings(await getAdminBookings());
    } catch (error) {
      if (error instanceof AdminRequestError && (error.status === 401 || error.status === 403)) {
        logout();
        return;
      }
      setNotice({ kind: 'error', text: pick('Could not load the bookings', 'تعذر تحميل الحجوزات') });
    } finally {
      setLoading(false);
    }
  }, [logout, pick, setNotice]);

  // تحديث تلقائي كل 30 ثانية (مثل لوحات المنشآت) طالما الصفحة ظاهرة
  useEffect(() => {
    load();
    const timer = window.setInterval(() => { if (!document.hidden) load(); }, 30000);
    return () => window.clearInterval(timer);
  }, [load]);

  const placeName = (booking: AdminBooking) => pick(booking.business_name, booking.name_ar || booking.business_name);
  const guestName = (booking: AdminBooking) =>
    booking.full_name || (booking.source === 'walk_in' ? pick('Walk-in guest', 'ضيف حضر مباشرة') : pick('Guest', 'ضيف'));
  const statusName = (status: BookingStatus) => pick(...statusNames[status]);

  // موعد الحجز: إقامة الفندق، أو دور المطعم، أو تاريخ الزيارة
  const whenText = (booking: AdminBooking) => {
    if (booking.check_in_date) {
      const room = roomNames[booking.room_type ?? ''];
      const stay = pick(`${day(booking.check_in_date)} to ${day(booking.check_out_date)}`, `من ${day(booking.check_in_date)} إلى ${day(booking.check_out_date)}`);
      return room ? `${stay} · ${pick(...room)}` : stay;
    }
    if (booking.queue_position !== null) {
      if (!isActive(booking)) return pick('Restaurant waiting list', 'طابور المطعم');
      const ahead = bookings.filter(
        (other) => other.provider_slug === booking.provider_slug && isActive(other) && other.queue_position !== null && other.queue_position < Number(booking.queue_position),
      ).length;
      return pick(`Number ${ahead + 1} in the line`, `رقم ${ahead + 1} في الطابور`);
    }
    return day(booking.booking_date);
  };

  const cancel = async (booking: AdminBooking) => {
    const question = pick(
      `Cancel booking #${booking.id} of ${guestName(booking)} at ${placeName(booking)}?\nThe guest gets no message; they see it under "Track booking".`,
      `إلغاء الحجز #${booking.id} باسم ${guestName(booking)} في ${placeName(booking)}؟\nلا تصل للضيف رسالة، ويرى الإلغاء في «تتبع الحجز».`,
    );
    if (!window.confirm(question)) return;
    setNotice(null);
    setBusyId(booking.id);
    try {
      await cancelBooking(booking.id);
      succeed(pick(`Booking #${booking.id} was cancelled.`, `تم إلغاء الحجز #${booking.id}.`));
    } catch (error) {
      if (error instanceof AdminRequestError && error.status === 401) logout();
      else fail(errorText(error, pick('Could not cancel the booking', 'تعذر إلغاء الحجز')));
    } finally {
      setBusyId(null);
      await load();
    }
  };

  // بحث برقم الحجز (#12) أو الاسم أو الجوال
  const term = westernDigits(search).trim().toLowerCase();
  const matchesSearch = (booking: AdminBooking) => {
    if (!term) return true;
    if (term.startsWith('#')) return String(booking.id) === term.slice(1);
    return `${booking.id} ${booking.full_name ?? ''} ${booking.phone ?? ''}`.toLowerCase().includes(term);
  };
  const filtered = bookings.filter(
    (booking) =>
      (filter === 'all' || booking.status === filter || (filter === 'cancelled' && isCancelled(booking))) &&
      (place === 'all' || booking.provider_slug === place) &&
      matchesSearch(booking),
  );

  // المنشآت التي عليها حجوزات (لقائمة التصفية)، وأكثر 5 طلباً بدون الملغاة
  const places = [...new Map(bookings.map((booking) => [booking.provider_slug, placeName(booking)]))];
  const top = places
    .map(([slug, name]) => ({ slug, name, count: bookings.filter((booking) => booking.provider_slug === slug && !isCancelled(booking)).length }))
    .filter((item) => item.count > 0)
    .sort((a, b) => b.count - a.count)
    .slice(0, 5);
  const countBy = (...statuses: BookingStatus[]) => bookings.filter((booking) => statuses.includes(booking.status)).length;

  return (
    <>
      <header className="dashboard-header">
        <div>
          <p className="dashboard-eyebrow">Explore Hail · {pick('Admin', 'لوحة الإدارة')}</p>
          <h1>{pick('Bookings', 'الحجوزات')}</h1>
          <p>{pick('Every booking in one place. Places confirm their own bookings; you can cancel a fake or repeated one.', 'كل الحجوزات في مكان واحد. التأكيد على المنشأة، ولك إلغاء الحجز الوهمي أو المكرر.')}</p>
        </div>
      </header>

      <div className="dashboard-grid">
        <article className="dashboard-card dashboard-card-primary">
          <span>{pick('All bookings', 'إجمالي الحجوزات')}</span>
          <strong>{bookings.length}</strong>
          <small>{pick('Since the start', 'منذ البداية')}</small>
        </article>
        <article className="dashboard-card">
          <span>{pick('Waiting for reply', 'بانتظار الرد')}</span>
          <strong>{countBy('pending')}</strong>
          <small>{pick('The place has not replied', 'لم ترد المنشأة بعد')}</small>
        </article>
        <article className="dashboard-card">
          <span>{pick('Confirmed', 'المؤكدة')}</span>
          <strong>{countBy('confirmed')}</strong>
          <small>{pick('Accepted and still open', 'مقبولة ولم تنتهِ')}</small>
        </article>
        <article className="dashboard-card">
          <span>{pick('Closed', 'المنتهية والملغاة')}</span>
          <strong>{countBy('completed', 'cancelled', 'rejected')}</strong>
          <small>{pick('No action left', 'لا إجراء عليها')}</small>
        </article>
      </div>

      <AdminNotice notice={notice} onClose={() => setNotice(null)} />

      {top.length > 0 && (
        <section className="dashboard-panel">
          <p className="dashboard-eyebrow">{pick('Without cancelled bookings', 'بدون الحجوزات الملغاة')}</p>
          <h2>{pick('Most requested places', 'الأكثر طلبًا')}</h2>
          <ol className="admin-top">
            {top.map((item) => (
              <li key={item.slug}>
                <span>{item.name}</span>
                <div className="admin-top-bar" aria-hidden="true">
                  <i style={{ width: `${(item.count / top[0].count) * 100}%` }} />
                </div>
                <strong>{item.count}</strong>
              </li>
            ))}
          </ol>
        </section>
      )}

      <section className="dashboard-panel">
        <div className="admin-list-heading">
          <div>
            <p className="dashboard-eyebrow">{pick('Newest first', 'الأحدث أولًا')}</p>
            <h2>
              {pick('All bookings', 'كل الحجوزات')} <span className="admin-count">{filtered.length}</span>
            </h2>
          </div>
          <input className="input admin-search" type="search" placeholder={pick('Name, phone or #number', 'الاسم أو الجوال أو #الرقم')} value={search} onChange={(e) => setSearch(e.target.value)} />
        </div>

        <div className="admin-booking-filters">
          <div className="admin-chips" role="group" aria-label={pick('Filter by status', 'تصفية حسب الحالة')}>
            {filters.map((key) => (
              <button key={key} type="button" className={filter === key ? 'is-active' : ''} onClick={() => setFilter(key)}>
                {key === 'all' ? pick('All', 'الكل') : statusName(key)}
              </button>
            ))}
          </div>
          <select className="input" aria-label={pick('Filter by place', 'تصفية حسب المنشأة')} value={place} onChange={(e) => setPlace(e.target.value)}>
            <option value="all">{pick('All places', 'كل المنشآت')}</option>
            {places.map(([slug, name]) => (
              <option key={slug} value={slug}>{name}</option>
            ))}
          </select>
        </div>

        {loading && (
          <div className="admin-skeletons" aria-label={pick('Loading', 'جارٍ التحميل')}>
            {[0, 1, 2].map((key) => <div key={key} className="admin-skeleton" />)}
          </div>
        )}
        {!loading && filtered.length === 0 && (
          <div className="admin-empty">
            <strong>{bookings.length ? pick('No matching results', 'لا توجد نتائج مطابقة') : pick('No bookings yet', 'لا توجد حجوزات بعد')}</strong>
            <p>{bookings.length ? pick('Try another search or filter.', 'جرّب بحثًا أو تصفية أخرى.') : pick('Bookings made by visitors show up here.', 'تظهر هنا الحجوزات التي يرسلها الزوار.')}</p>
          </div>
        )}

        <div className="admin-rows">
          {filtered.slice(0, shown).map((booking) => (
            <article className="admin-booking-row" key={booking.id}>
              <bdi className="admin-booking-number">#{booking.id}</bdi>
              <div className="admin-provider-info">
                <strong>{guestName(booking)}</strong>
                <span>
                  {placeName(booking)}
                  {booking.phone && <> · <a href={`tel:${booking.phone}`} dir="ltr">{booking.phone}</a></>}
                </span>
                <div className="admin-badges">
                  <span className="admin-badge is-muted">{whenText(booking)}</span>
                  <span className="admin-badge is-muted">{peoplePhrase(Number(booking.num_adults), lang)}</span>
                </div>
                {booking.notes && <p className="admin-booking-notes">{booking.notes}</p>}
              </div>
              <span className={`admin-status is-${booking.status}`}>{statusName(booking.status)}</span>
              <div className="admin-booking-action">
                {isActive(booking) && (
                  <button type="button" className="btn btn-danger btn-sm" onClick={() => cancel(booking)} disabled={busyId !== null}>
                    {busyId === booking.id ? pick('Cancelling...', 'جارٍ الإلغاء...') : pick('Cancel', 'إلغاء')}
                  </button>
                )}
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
