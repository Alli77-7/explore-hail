import { useEffect, useState, type FormEvent } from 'react';
import { useSearchParams } from 'react-router-dom';
import PageHeader from '../../components/layout/PageHeader/PageHeader';
import { useLanguage } from '../../hooks/useLanguage';
import { lookupBooking, type BookingStatus } from '../../services/bookingStatus';
import { getSavedTickets, type SavedTicket } from '../../services/queueTickets';
import { getSavedBookings } from '../../services/savedBookings';
import QueueTicket from '../booking/components/QueueTicket';
import './bookingStatus.css';

const statusLabels: Record<BookingStatus['status'], { ar: string; en: string }> = {
  pending: { ar: 'قيد المراجعة', en: 'Pending' },
  confirmed: { ar: 'مؤكد', en: 'Confirmed' },
  completed: { ar: 'مكتمل', en: 'Completed' },
  cancelled: { ar: 'ملغي', en: 'Cancelled' },
  rejected: { ar: 'مرفوض', en: 'Rejected' },
};

export default function BookingStatusPage() {
  const { lang } = useLanguage();
  // The link in a booking email opens this page with the number filled in (?id=123); the phone
  // is never put in the link, the guest types it.
  const [searchParams] = useSearchParams();
  const [bookingId, setBookingId] = useState(() => (/^\d{1,10}$/.test(searchParams.get('id') ?? '') ? searchParams.get('id')! : ''));
  const [phone, setPhone] = useState('');
  const [booking, setBooking] = useState<BookingStatus | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [tickets, setTickets] = useState<SavedTicket[]>(getSavedTickets);
  const [savedBookings] = useState(getSavedBookings);

  useEffect(() => {
    const sync = () => setTickets(getSavedTickets());
    window.addEventListener('explorehail:tickets', sync);
    return () => window.removeEventListener('explorehail:tickets', sync);
  }, []);

  const find = async (id: string, phoneNumber: string) => {
    setError(''); setBooking(null); setLoading(true);
    try { setBooking(await lookupBooking(id, phoneNumber)); }
    catch (lookupError) {
      const tooMany = lookupError instanceof Error && lookupError.message === 'TOO_MANY_LOOKUPS';
      setError(tooMany
        ? (lang === 'ar' ? 'محاولات كثيرة بأرقام غير صحيحة. انتظر ربع ساعة وجرّب مرة ثانية.' : 'Too many tries with wrong details. Wait 15 minutes and try again.')
        : (lang === 'ar' ? 'لم يتم العثور على حجز بهذه البيانات.' : 'No booking was found with these details.'));
    }
    finally { setLoading(false); }
  };

  const submit = (event: FormEvent) => {
    event.preventDefault();
    find(bookingId, phone);
  };

  // One tap on a booking made from this device fills the form and shows its status.
  const openSaved = (id: number, phoneNumber: string) => {
    setBookingId(String(id));
    setPhone(phoneNumber);
    find(String(id), phoneNumber);
  };

  const isArabic = lang === 'ar';
  const statusText = booking ? (statusLabels[booking.status]?.[isArabic ? 'ar' : 'en'] ?? booking.status) : '';
  return <main className="container page-container booking-status-page">
    <PageHeader eyebrow={isArabic ? 'متابعة' : 'Track'} title={isArabic ? 'تتبع حالة الحجز' : 'Track your booking'} text={isArabic ? 'أدخل رقم الطلب ورقم الجوال لمعرفة آخر حالة لحجزك.' : 'Enter your booking number and phone number to see the latest status.'} />
    {tickets.length > 0 && (
      <section className="queue-tickets">
        <h2>{isArabic ? 'أدوارك الحالية' : 'Your waiting lists'}</h2>
        <div className="queue-tickets-grid">
          {tickets.map(ticket => <QueueTicket key={ticket.bookingId} ticket={ticket} />)}
        </div>
      </section>
    )}
    {savedBookings.length > 0 && (
      <section className="saved-bookings">
        <h2>{isArabic ? 'طلباتك من هذا الجهاز' : 'Requests from this device'}</h2>
        <div className="saved-bookings-list">
          {savedBookings.map(item => (
            <button key={item.bookingId} type="button" className={`saved-booking ${booking?.id === item.bookingId ? 'is-active' : ''}`} onClick={() => openSaved(item.bookingId, item.phone)}>
              <strong>{isArabic ? item.nameAr : item.name}</strong>
              <span>#{item.bookingId}</span>
            </button>
          ))}
        </div>
      </section>
    )}
    <section className="booking-status-card panel">
      <form className="booking-status-form" onSubmit={submit}>
        <label className="field"><span>{isArabic ? 'رقم الطلب' : 'Booking number'}</span><input className="input" inputMode="numeric" value={bookingId} onChange={event => setBookingId(event.target.value)} required /></label>
        <label className="field"><span>{isArabic ? 'رقم الجوال' : 'Phone number'}</span><input className="input" type="tel" placeholder="+966 5X XXX XXXX" value={phone} onChange={event => setPhone(event.target.value)} required /></label>
        {error && <p className="auth-error">{error}</p>}
        <button className="btn btn-primary" type="submit" disabled={loading}>{loading ? (isArabic ? 'جاري البحث...' : 'Searching...') : (isArabic ? 'عرض حالة الحجز' : 'View booking status')}</button>
      </form>
      {booking && <div className="booking-status-result"><div className="booking-status-result-head"><div><small>{isArabic ? 'المنشأة' : 'Provider'}</small><h2>{isArabic ? booking.name_ar : booking.business_name}</h2></div><strong className={`booking-status-badge ${booking.status}`}>{statusText}</strong></div><div className="booking-status-details"><span>{isArabic ? 'رقم الطلب' : 'Booking number'} <b>#{booking.id}</b></span>{booking.queue_position ? <span>{isArabic ? 'ترتيبك في الانتظار' : 'Your place in line'} <b>#{booking.queue_position}</b></span> : null}{!booking.check_in_date && booking.booking_date && <span>{isArabic ? 'التاريخ' : 'Date'} <b>{booking.booking_date.slice(0, 10)}</b></span>}{booking.check_in_date && <span>{isArabic ? 'الوصول' : 'Check-in'} <b>{booking.check_in_date}</b></span>}{booking.check_out_date && <span>{isArabic ? 'المغادرة' : 'Check-out'} <b>{booking.check_out_date}</b></span>}</div></div>}
    </section>
  </main>;
}
