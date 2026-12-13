import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { getCurrentProviderId, getCurrentProviderName, signOut } from '../../services/auth';
import {
  addWalkIn,
  getQueueState,
  getRestaurantBookings,
  setMinutesPerGroup,
  setQueueOpen,
  updateRestaurantBookingStatus,
  type QueueState,
  type RestaurantBooking,
} from '../../services/restaurantQueue';
import { peoplePhrase } from '../../utils/queueText';
import { useLanguage } from '../../hooks/useLanguage';
import QueueQrCard from './QueueQrCard';
import './restaurant.css';

// The API returns newest first; a queue is served first-come, first-served.
const byQueueOrder = (a: RestaurantBooking, b: RestaurantBooking) =>
  (a.queue_position ?? Number.MAX_SAFE_INTEGER) - (b.queue_position ?? Number.MAX_SAFE_INTEGER) ||
  String(a.created_at).localeCompare(String(b.created_at)) ||
  a.id - b.id;

const emptyWalkIn = { name: '', phone: '', guests: 2, notes: '' };
// No name given: the last digits of the phone are easier to call out than a booking number.
type Pick = (en: string, ar: string) => string;
const guestName = (booking: RestaurantBooking, pick: Pick) => {
  if (booking.full_name) return booking.full_name;
  const digits = (booking.phone || '').replace(/\D/g, '');
  const guest = pick('Guest', 'ضيف');
  return digits.length >= 4 ? `${guest} ••${digits.slice(-4)}` : `${guest} #${booking.id}`;
};

const LATE_AFTER_MINUTES = 5;
const minutesLabel = (minutes: number, pick: Pick) => (minutes < 1 ? pick('just now', 'الآن')
  : pick(`${minutes} min ago`, minutes === 1 ? 'قبل دقيقة' : minutes === 2 ? 'قبل دقيقتين' : minutes <= 10 ? `قبل ${minutes} دقائق` : `قبل ${minutes} دقيقة`));

export default function RestaurantQueuePage() {
  const navigate = useNavigate();
  const { lang, pick } = useLanguage();
  const [queue, setQueue] = useState<RestaurantBooking[]>([]);
  const [state, setState] = useState<QueueState | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [busyId, setBusyId] = useState<number | null>(null);
  const [toggling, setToggling] = useState(false);
  const [walkIn, setWalkIn] = useState(emptyWalkIn);
  const [showWalkIn, setShowWalkIn] = useState(false);
  const [addingWalkIn, setAddingWalkIn] = useState(false);
  const [loadedAt, setLoadedAt] = useState(Date.now());
  const [now, setNow] = useState(Date.now());
  const [showQr, setShowQr] = useState(false);
  const providerSlug = getCurrentProviderId();

  // Keeps "called N minutes ago" moving between refreshes.
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 20000);
    return () => window.clearInterval(timer);
  }, []);

  const handleSignOut = useCallback(() => {
    signOut();
    navigate('/login', { replace: true });
  }, [navigate]);

  const handleError = useCallback((failure: unknown, message: string) => {
    if (failure instanceof Error && failure.message === 'SESSION_EXPIRED') return handleSignOut();
    setError(message);
  }, [handleSignOut]);

  const refresh = useCallback(async () => {
    try {
      const [rows, queueState] = await Promise.all([getRestaurantBookings(), getQueueState()]);
      setQueue(rows.filter(item => item.status === 'pending' || item.status === 'confirmed').sort(byQueueOrder));
      setState(queueState);
      setLoadedAt(Date.now());
      setNow(Date.now());
      setError('');
    } catch (loadError) {
      handleError(loadError, pick('Could not load the queue from the server', 'تعذر تحميل الطابور من الخادم'));
    } finally {
      setLoading(false);
    }
  }, [handleError, pick]);

  useEffect(() => {
    refresh();
    const timer = window.setInterval(() => { if (!document.hidden) refresh(); }, 15000);
    return () => window.clearInterval(timer);
  }, [refresh]);

  const changeStatus = async (booking: RestaurantBooking, status: 'served' | 'next' | 'cancelled' | 'requeue', confirmText?: string) => {
    if (confirmText && !window.confirm(confirmText)) return;
    setBusyId(booking.id);
    try {
      await updateRestaurantBookingStatus(booking.id, status);
      setError('');
    } catch (updateError) {
      handleError(updateError, pick('Could not update the booking. Try again.', 'تعذر تحديث الحجز، حاول مرة أخرى'));
    } finally {
      setBusyId(null);
      refresh();
    }
  };

  const toggleQueue = async () => {
    if (!state) return;
    if (state.open && queue.length > 0 && !window.confirm(pick('Stop taking waitlist sign-ups from the site? People already waiting stay in the queue.', 'إيقاف استقبال الانتظار من الموقع؟ المنتظرين الحاليين يبقون في الطابور.'))) return;
    setToggling(true);
    try {
      setState(await setQueueOpen(!state.open));
      setError('');
    } catch (toggleError) {
      handleError(toggleError, pick('Could not change the queue status', 'تعذر تغيير حالة الطابور'));
    } finally {
      setToggling(false);
    }
  };

  const submitWalkIn = async (event: FormEvent) => {
    event.preventDefault();
    setAddingWalkIn(true);
    try {
      await addWalkIn({ ...walkIn, name: walkIn.name.trim(), phone: walkIn.phone.trim(), notes: walkIn.notes.trim() });
      setWalkIn(emptyWalkIn);
      setShowWalkIn(false);
      setError('');
      await refresh();
    } catch (walkInError) {
      handleError(walkInError, walkInError instanceof Error && walkInError.message !== 'Request failed' ? walkInError.message : pick('Could not add the guest', 'تعذر إضافة المنتظر'));
    } finally {
      setAddingWalkIn(false);
    }
  };

  const changeMinutes = async (minutes: number) => {
    if (!state || minutes < 1 || minutes > 90) return;
    setState({ ...state, minutesPerGroup: minutes });
    try {
      setState(await setMinutesPerGroup(minutes));
    } catch (saveError) {
      handleError(saveError, pick('Could not save the average time', 'تعذر حفظ متوسط الوقت'));
    }
  };

  const calledMinutes = (booking: RestaurantBooking) =>
    booking.called_seconds_ago == null ? null : Math.floor((Number(booking.called_seconds_ago) + (now - loadedAt) / 1000) / 60);

  const current = queue[0];
  const guests = useMemo(() => queue.reduce((sum, item) => sum + Number(item.num_adults || 0), 0), [queue]);
  const isOpen = state?.open ?? false;
  const minutesPerGroup = state?.minutesPerGroup ?? 10;
  const currentCalled = current ? calledMinutes(current) : null;

  return (
    <section className="restaurant-page page-container" dir={lang === 'ar' ? 'rtl' : 'ltr'} lang={lang}>
      <div className="restaurant-container">
        <header className="restaurant-header">
          <div>
            <p className="restaurant-eyebrow">{getCurrentProviderName()} · {pick('Dashboard', 'لوحة المنشأة')}</p>
            <h1>{pick('Waiting list', 'قائمة الانتظار')}</h1>
            <p>{pick('Order the waiting guests, call the next one, and choose when visitors can join from the site.', 'رتّب المنتظرين، ونادِ التالي، وتحكّم متى يقدر الزوار ينضمون من الموقع.')}</p>
          </div>
          <div className="restaurant-header-actions">
            {providerSlug && <button type="button" className="btn btn-ghost btn-sm" onClick={() => setShowQr(open => !open)} aria-expanded={showQr}>▦ {pick('Queue QR code', 'رمز QR للطابور')}</button>}
            <button type="button" className="btn btn-ghost btn-sm" onClick={handleSignOut}>{pick('Sign out', 'تسجيل الخروج')}</button>
          </div>
        </header>

        {showQr && providerSlug && <QueueQrCard slug={providerSlug} name={getCurrentProviderName()} onClose={() => setShowQr(false)} />}

        <section className={`queue-control panel ${isOpen ? 'is-open' : 'is-closed'}`}>
          <div className="queue-control-text">
            <strong>{isOpen ? pick('Waiting list is open', 'قائمة الانتظار مفتوحة') : pick('No waiting', 'بدون انتظار')}</strong>
            <span>
              {isOpen
                ? pick('Visitors can join from the site and see how many are ahead of them.', 'الزوار يقدرون ينضمون من الموقع ويشوفون كم شخص قدامهم.')
                : pick('Visitors see there is no wait and can walk right in. Adding a waiting guest opens the list automatically.', 'يظهر للزوار أن المطعم بدون انتظار ويتفضلون مباشرة. إضافة شخص منتظر تفتح القائمة تلقائيًا.')}
            </span>
          </div>
          <div className="queue-pace" aria-label={pick('Average time per group', 'متوسط وقت المجموعة')}>
            <span>{pick('Average time per group', 'متوسط وقت المجموعة')}</span>
            <div className="walk-in-party">
              <button type="button" onClick={() => changeMinutes(minutesPerGroup - 1)} disabled={!state || minutesPerGroup <= 1}>−</button>
              <output>{minutesPerGroup} {pick('min', 'د')}</output>
              <button type="button" onClick={() => changeMinutes(minutesPerGroup + 1)} disabled={!state || minutesPerGroup >= 90}>+</button>
            </div>
            <small>{pick('Used for the wait time visitors see', 'يحسب منه وقت الانتظار اللي يشوفه الزوار')}</small>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={isOpen}
            className="queue-switch"
            onClick={toggleQueue}
            disabled={!state || toggling}
          >
            <span className="queue-switch-track"><span className="queue-switch-thumb" /></span>
            {isOpen ? pick('Open', 'مفتوحة') : pick('Closed', 'مغلقة')}
          </button>
        </section>

        <div className="restaurant-overview">
          <article className="restaurant-now panel">
            <div className="queue-live"><span /> Live queue</div>
            <p>{pick('Next guest', 'العميل التالي')}</p>
            {current ? (
              <>
                <strong>{guestName(current, pick)}</strong>
                <span>#{current.id} · {peoplePhrase(Number(current.num_adults), lang)}{current.source === 'walk_in' ? ` · ${pick('walk-in', 'حضوري')}` : ''}</span>
                {current.status === 'confirmed' && (
                  <span className={`queue-called-note ${(currentCalled ?? 0) >= LATE_AFTER_MINUTES ? 'is-late' : ''}`}>
                    {pick('Called', 'تم النداء')} {minutesLabel(currentCalled ?? 0, pick)}{current.has_push ? ` · ${pick('notification sent', 'وصله إشعار')}` : current.phone ? ` · ${pick('alerts are off, give them a call', 'ما فعّل التنبيه، اتصل عليه')}` : ''}
                  </span>
                )}
                <div className="restaurant-now-actions">
                  {current.status === 'pending' ? (
                    <>
                      <button type="button" className="btn btn-primary btn-sm" disabled={busyId !== null} onClick={() => changeStatus(current, 'next')}>
                        {busyId === current.id ? pick('Calling...', 'جارٍ النداء...') : `📣 ${pick('Call guest', 'نداء العميل')}`}
                      </button>
                      <button type="button" className="btn btn-glass btn-sm" disabled={busyId !== null} onClick={() => changeStatus(current, 'served')}>{pick('Seated right away', 'تمت الخدمة مباشرة')}</button>
                    </>
                  ) : (
                    <>
                      <button type="button" className="btn btn-primary btn-sm" disabled={busyId !== null} onClick={() => changeStatus(current, 'served')}>
                        {busyId === current.id ? pick('Updating...', 'جارٍ التحديث...') : `✓ ${pick('Arrived', 'حضر')}`}
                      </button>
                      <button type="button" className="btn btn-glass btn-sm" disabled={busyId !== null} onClick={() => changeStatus(current, 'requeue')}>{pick('Move to the end', 'تأجيل لآخر الطابور')}</button>
                      <button type="button" className="btn btn-glass btn-sm restaurant-no-show" disabled={busyId !== null} onClick={() => changeStatus(current, 'cancelled', pick(`${guestName(current, pick)} didn't show up? They will be removed from the queue.`, `${guestName(current, pick)} ما حضر؟ بيتم حذفه من الطابور.`))}>{pick('No-show', 'ما حضر')}</button>
                    </>
                  )}
                  {current.phone && <a className="btn btn-glass btn-sm" href={`tel:${current.phone}`}>📞 {pick('Call the guest', 'اتصال بالزبون')}</a>}
                </div>
              </>
            ) : (
              <strong>{loading ? pick('Loading...', 'جارٍ التحميل...') : pick('Nobody is waiting', 'لا أحد في الانتظار')}</strong>
            )}
          </article>
          <div className="restaurant-metrics">
            <article className="restaurant-metric"><span>{pick('Waiting', 'في الانتظار')}</span><strong>{queue.length}</strong></article>
            <article className="restaurant-metric"><span>{pick('Total people', 'إجمالي الأشخاص')}</span><strong>{guests}</strong></article>
            <article className="restaurant-metric"><span>{pick('Wait for someone new', 'انتظار أي شخص جديد')}</span><strong>{queue.length ? `~${queue.length * minutesPerGroup} ${pick('min', 'د')}` : pick('None', 'بدون')}</strong></article>
          </div>
        </div>

        <section className="restaurant-list panel">
          <div className="restaurant-list-heading">
            <div>
              <p className="restaurant-eyebrow">{queue.length} {pick('in the queue', 'في الطابور')}</p>
              <h2>{pick('Waiting guests', 'المنتظرون')}</h2>
            </div>
            <button type="button" className="btn btn-primary btn-sm" onClick={() => setShowWalkIn(value => !value)} aria-expanded={showWalkIn}>
              {showWalkIn ? pick('Close', 'إغلاق') : `+ ${pick('Add a waiting guest', 'إضافة شخص منتظر')}`}
            </button>
          </div>

          {showWalkIn && (
            <form className="walk-in-form" onSubmit={submitWalkIn}>
              <label className="field">
                <span>{pick('Party size', 'عدد الأشخاص')}</span>
                <div className="walk-in-party">
                  <button type="button" onClick={() => setWalkIn(value => ({ ...value, guests: Math.max(1, value.guests - 1) }))} disabled={walkIn.guests <= 1}>−</button>
                  <output>{walkIn.guests}</output>
                  <button type="button" onClick={() => setWalkIn(value => ({ ...value, guests: Math.min(20, value.guests + 1) }))} disabled={walkIn.guests >= 20}>+</button>
                </div>
              </label>
              <label className="field">
                <span>{pick('Name', 'الاسم')} <small>({pick('optional', 'اختياري')})</small></span>
                <input className="input" value={walkIn.name} onChange={e => setWalkIn(value => ({ ...value, name: e.target.value }))} placeholder={pick('To call them by', 'للمناداة')} />
              </label>
              <label className="field">
                <span>{pick('Phone', 'الجوال')} <small>({pick('optional', 'اختياري')})</small></span>
                <input className="input" type="tel" dir="ltr" value={walkIn.phone} onChange={e => setWalkIn(value => ({ ...value, phone: e.target.value }))} placeholder="05X XXX XXXX" />
              </label>
              <label className="field">
                <span>{pick('Notes', 'ملاحظات')} <small>({pick('optional', 'اختياري')})</small></span>
                <input className="input" value={walkIn.notes} onChange={e => setWalkIn(value => ({ ...value, notes: e.target.value }))} placeholder={pick('e.g. outdoor seating', 'مثال: جلسة خارجية')} />
              </label>
              <button type="submit" className="btn btn-primary" disabled={addingWalkIn}>{addingWalkIn ? pick('Adding...', 'جارٍ الإضافة...') : pick('Add to queue', 'إضافة للطابور')}</button>
            </form>
          )}

          {error && <p className="auth-error" role="alert">{error}</p>}
          <div className="queue-list">
            {!loading && queue.length === 0 && !error && <p>{pick('Nobody is waiting right now.', 'لا أحد في الانتظار حاليًا.')}</p>}
            {queue.map((booking, index) => (
              <article key={booking.id} className={`queue-card ${index === 0 ? 'is-next' : ''}`}>
                <div className="queue-position">{index + 1}</div>
                <div className="queue-main">
                  <div className="queue-customer">
                    <strong>{guestName(booking, pick)}</strong>
                    <span>#{booking.id}</span>
                    <span className={`queue-source ${booking.source === 'walk_in' ? 'is-walk-in' : ''}`}>{booking.source === 'walk_in' ? pick('Walk-in', 'حضوري') : pick('From the site', 'من الموقع')}</span>
                  </div>
                  {booking.notes && <p>{booking.notes}</p>}
                  <div className="queue-details">
                    {booking.phone && <a className="queue-phone" href={`tel:${booking.phone}`} dir="ltr" title={pick('Call', 'اتصال')}>☎ {booking.phone}</a>}
                    {booking.source !== 'walk_in' && <span className={booking.has_push ? 'queue-push-on' : 'queue-push-off'}>{booking.has_push ? `🔔 ${pick('Alerts on', 'التنبيه مفعّل')}` : `🔕 ${pick('No alerts', 'بدون تنبيه')}`}</span>}
                    <span>♟ {peoplePhrase(Number(booking.num_adults), lang)}</span>
                  </div>
                </div>
                <div className="queue-actions">
                  <span className={`queue-status ${booking.status === 'confirmed' || index === 0 ? 'next' : 'waiting'}`}>
                    {booking.status === 'confirmed' ? `${pick('Called', 'تم النداء')} ${minutesLabel(calledMinutes(booking) ?? 0, pick)}` : index === 0 ? pick('Next', 'التالي') : pick(`in ~${index * minutesPerGroup} min`, `بعد ~${index * minutesPerGroup} د`)}
                  </span>
                  {booking.status === 'pending'
                    ? <button type="button" className="btn btn-ghost btn-sm" disabled={busyId !== null} onClick={() => changeStatus(booking, 'next')}>{pick('Call', 'نداء')}</button>
                    : <button type="button" className="btn btn-ghost btn-sm" disabled={busyId !== null} onClick={() => changeStatus(booking, 'requeue')}>{pick('Postpone', 'تأجيل')}</button>}
                  <button type="button" className="btn btn-ghost btn-sm" disabled={busyId !== null} onClick={() => changeStatus(booking, 'served')}>{pick('Seated', 'تمت الخدمة')}</button>
                  <button type="button" className="btn btn-ghost btn-sm queue-cancel" disabled={busyId !== null} onClick={() => changeStatus(booking, 'cancelled', pick(`Cancel ${guestName(booking, pick)}'s place?`, `إلغاء دور ${guestName(booking, pick)}؟`))}>{pick('Cancel', 'إلغاء')}</button>
                </div>
              </article>
            ))}
          </div>
        </section>
      </div>
    </section>
  );
}
