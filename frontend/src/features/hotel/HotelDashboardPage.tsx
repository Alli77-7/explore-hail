import { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { getCurrentProviderId, getCurrentProviderName, signOut } from '../../services/auth';
import { getHotelBookings, updateHotelBookingStatus, type HotelBooking, type HotelBookingStatus } from '../../services/hotelBookings';
import './hotel.css';
import { guestsPhrase, peoplePhrase } from '../../utils/queueText';

// One page for dated booking requests: hotel stays ('hotel') and the date bookings of cafes,
// tours, reserves and trip cars ('service'). Restaurants use the waiting list instead.
export type RequestsKind = 'hotel' | 'service';

const copy = {
  hotel: {
    title: 'لوحة حجوزات الفندق',
    intro: 'متابعة الطلبات وتأكيدها وتسجيل الوصول، مع بحث وفلاتر سريعة.',
    listTitle: 'طلبات الفندق',
    search: 'ابحث بالاسم أو الجوال أو البريد أو نوع الغرفة',
    done: 'تسجيل وصول',
    doneStat: 'تم تسجيل الوصول',
    people: 'إجمالي النزلاء',
    dateFilter: 'تاريخ الوصول',
    logTitle: 'سجل الواصلين',
    logEyebrow: 'سجل الوصول',
    logEmpty: 'لا يوجد سجل وصول حتى الآن.',
    logDone: 'واصل',
    loadError: 'تعذر تحميل حجوزات الفندق من الخادم',
  },
  service: {
    title: 'طلبات الحجز',
    intro: 'طلبات الزوار مع التاريخ وعدد الأشخاص. أكّد الطلب، وبعد الموعد علّمه «تم».',
    listTitle: 'كل الطلبات',
    search: 'ابحث بالاسم أو الجوال أو البريد',
    done: 'تمت الخدمة',
    doneStat: 'تمت الخدمة',
    people: 'إجمالي الأشخاص',
    dateFilter: 'تاريخ الحجز',
    logTitle: 'المواعيد القادمة',
    logEyebrow: 'حسب التاريخ',
    logEmpty: 'ما فيه مواعيد قادمة.',
    logDone: 'تم',
    loadError: 'تعذر تحميل طلبات الحجز من الخادم',
  },
} as const;

const statusLabels = (kind: RequestsKind): Record<HotelBookingStatus, string> => ({
  pending: 'طلب جديد',
  confirmed: 'مؤكد',
  completed: kind === 'hotel' ? 'تم تسجيل الوصول' : 'تمت الخدمة',
  cancelled: 'ملغي',
  rejected: 'مرفوض',
});
const bookingDay = (booking: HotelBooking, kind: RequestsKind) => (kind === 'hotel' ? booking.check_in_date : booking.booking_date?.slice(0, 10)) || null;
const roomLabels: Record<string, string> = { studio: 'استديو', 'one-bedroom': 'غرفة وصالة', 'two-bedroom': 'غرفتين وصالة' };
const roomName = (code: string | null) => (code ? roomLabels[code] || code : 'غرفة');
const isActive = (booking: HotelBooking) => booking.status === 'pending' || booking.status === 'confirmed';

export default function HotelDashboardPage() {
  return <BookingRequestsPage kind="hotel" />;
}

export function BookingRequestsPage({ kind }: { kind: RequestsKind }) {
  const navigate = useNavigate();
  const text = copy[kind];
  const labels = statusLabels(kind);
  const today = new Date().toLocaleDateString('en-CA');
  const [bookings, setBookings] = useState<HotelBooking[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('all');
  const [arrivalDate, setArrivalDate] = useState('');
  const [busyId, setBusyId] = useState<number | null>(null);

  const handleSignOut = useCallback(() => {
    signOut();
    navigate('/login', { replace: true });
  }, [navigate]);

  const refresh = useCallback(async () => {
    try {
      setBookings(await getHotelBookings());
      setError('');
    } catch (loadError) {
      if (loadError instanceof Error && loadError.message === 'SESSION_EXPIRED') return handleSignOut();
      setError(text.loadError);
    } finally {
      setLoading(false);
    }
  }, [handleSignOut, text.loadError]);

  useEffect(() => {
    refresh();
    const timer = window.setInterval(() => { if (!document.hidden) refresh(); }, 30000);
    return () => window.clearInterval(timer);
  }, [refresh]);

  const changeStatus = async (booking: HotelBooking, next: HotelBookingStatus) => {
    if (next === 'cancelled' && !window.confirm(booking.status === 'pending' ? `رفض طلب ${booking.full_name || 'الزائر'}؟` : `إلغاء حجز ${booking.full_name || 'الزائر'}؟`)) return;
    setBusyId(booking.id);
    try {
      await updateHotelBookingStatus(booking.id, next);
      setError('');
    } catch (updateError) {
      if (updateError instanceof Error && updateError.message === 'SESSION_EXPIRED') return handleSignOut();
      setError('تعذر تحديث الحجز، حاول مرة أخرى');
    } finally {
      setBusyId(null);
      refresh();
    }
  };

  const filtered = useMemo(() => bookings.filter(item => {
    const haystack = `${item.full_name} ${item.email} ${item.phone} ${item.room_type || ''} ${kind === 'hotel' ? roomName(item.room_type) : ''}`.toLowerCase();
    return (!search || haystack.includes(search.trim().toLowerCase()))
      && (status === 'all' || item.status === status)
      && (!arrivalDate || bookingDay(item, kind) === arrivalDate);
  }), [bookings, search, status, arrivalDate, kind]);

  // Cancelled or rejected requests are not expected and don't count as guests. Services list
  // only what is still ahead; the hotel keeps its arrivals log.
  const arrivals = useMemo(() => bookings
    .filter(item => bookingDay(item, kind) && (kind === 'hotel' ? isActive(item) || item.status === 'completed' : isActive(item) && String(bookingDay(item, kind)) >= today))
    .sort((a, b) => String(bookingDay(a, kind)).localeCompare(String(bookingDay(b, kind)))), [bookings, kind, today]);
  const partyText = (count: number) => (kind === 'hotel' ? guestsPhrase(count) : peoplePhrase(count, 'ar'));
  const providerSlug = getCurrentProviderId();
  const activeGuests = bookings.filter(item => isActive(item) || item.status === 'completed').reduce((sum, item) => sum + Number(item.num_adults || 0), 0);

  return (
    <section className="hotel-page page-container" dir="rtl" lang="ar">
      <div className="hotel-container">
        <header className="hotel-header">
          <div>
            <p className="hotel-eyebrow">{getCurrentProviderName()} · لوحة المنشأة</p>
            <h1>{text.title}</h1>
            <p>{text.intro}</p>
          </div>
          <button type="button" className="btn btn-ghost btn-sm" onClick={handleSignOut}>تسجيل الخروج</button>
        </header>

        <div className="hotel-stats">
          <article><span>طلبات بانتظار التأكيد</span><strong>{bookings.filter(item => item.status === 'pending').length}</strong></article>
          <article><span>{text.doneStat}</span><strong>{bookings.filter(item => item.status === 'completed').length}</strong></article>
          <article><span>{text.people}</span><strong>{activeGuests}</strong></article>
        </div>

        <section className="hotel-list panel">
          <div className="hotel-list-heading">
            <div><p className="hotel-eyebrow">بحث وفلاتر</p><h2>{text.listTitle}</h2></div>
            <button type="button" className="btn btn-primary btn-sm" onClick={() => navigate(providerSlug ? `/booking?service=${encodeURIComponent(providerSlug)}` : '/booking')}>صفحتك للزوار</button>
          </div>
          <div className="hotel-filters">
            <input className="input" type="search" placeholder={text.search} value={search} onChange={e => setSearch(e.target.value)} />
            <select className="input" value={status} onChange={e => setStatus(e.target.value)}>
              <option value="all">كل الحالات</option>
              {Object.entries(labels).filter(([value]) => value !== 'rejected').map(([value, label]) => <option key={value} value={value}>{label}</option>)}
            </select>
            <input className="input" type="date" value={arrivalDate} onChange={e => setArrivalDate(e.target.value)} title={text.dateFilter} aria-label={text.dateFilter} />
          </div>
          {error && <p className="auth-error" role="alert">{error}</p>}
          <div className="hotel-bookings">
            {loading && <p>جارٍ التحميل...</p>}
            {!loading && filtered.length === 0 && !error && <p>لا توجد نتائج مطابقة.</p>}
            {filtered.map(booking => (
              <article className={`hotel-booking${isActive(booking) ? '' : ' is-closed'}`} key={booking.id}>
                <div className="hotel-booking-number">#{booking.id}</div>
                <div className="hotel-booking-main">
                  <strong>{booking.full_name || 'زائر'}</strong>
                  <span>{[<a key="phone" href={`tel:${booking.phone}`} dir="ltr">{booking.phone}</a>, booking.email, partyText(Number(booking.num_adults))].filter(Boolean).flatMap((part, index) => (index ? [' · ', part] : [part]))}</span>
                  {kind === 'hotel' ? (
                    <>
                      <span>{roomName(booking.room_type)} · {Number(booking.room_price || 0)} ريال / ليلة</span>
                      <span>الوصول: {booking.check_in_date || '—'} · المغادرة: {booking.check_out_date || '—'}</span>
                    </>
                  ) : (
                    <span className="hotel-booking-date">📅 {bookingDay(booking, kind) || 'بدون تاريخ'}{bookingDay(booking, kind) === today ? ' · اليوم' : ''}</span>
                  )}
                  <span>{booking.notes || 'بدون ملاحظات'}</span>
                </div>
                <div className="hotel-booking-action">
                  <span className={`hotel-status ${booking.status}`}>{labels[booking.status] || booking.status}</span>
                  {isActive(booking) && (
                    <div className="hotel-booking-buttons">
                      {booking.status === 'pending' && (
                        <button type="button" className="btn btn-primary btn-sm" disabled={busyId !== null} onClick={() => changeStatus(booking, 'confirmed')}>تأكيد</button>
                      )}
                      <button type="button" className="btn btn-ghost btn-sm" disabled={busyId !== null} onClick={() => changeStatus(booking, 'completed')}>{text.done}</button>
                      <button type="button" className="btn btn-ghost btn-sm hotel-cancel" disabled={busyId !== null} onClick={() => changeStatus(booking, 'cancelled')}>{booking.status === 'pending' ? 'رفض' : 'إلغاء'}</button>
                    </div>
                  )}
                </div>
              </article>
            ))}
          </div>
        </section>

        <section className="hotel-list panel hotel-arrivals">
          <div className="hotel-list-heading">
            <div><p className="hotel-eyebrow">{text.logEyebrow}</p><h2>{text.logTitle}</h2></div>
            <span className="hotel-eyebrow">{arrivals.length} سجل</span>
          </div>
          {arrivals.length === 0 ? <p>{text.logEmpty}</p> : (
            <div className="hotel-arrival-log">
              {arrivals.map(item => (
                <div className="hotel-arrival-row" key={`arrival-${item.id}`}>
                  <strong>{bookingDay(item, kind)}</strong>
                  <span>{[item.full_name || 'زائر', kind === 'hotel' ? roomName(item.room_type) : '', partyText(Number(item.num_adults))].filter(Boolean).join(' · ')}</span>
                  <em>{item.status === 'completed' ? text.logDone : item.status === 'confirmed' ? 'مؤكد' : 'متوقع'}</em>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </section>
  );
}
