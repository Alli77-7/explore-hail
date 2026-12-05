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
import QueueQrCard from './QueueQrCard';
import './restaurant.css';

// The API returns newest first; a queue is served first-come, first-served.
const byQueueOrder = (a: RestaurantBooking, b: RestaurantBooking) =>
  (a.queue_position ?? Number.MAX_SAFE_INTEGER) - (b.queue_position ?? Number.MAX_SAFE_INTEGER) ||
  String(a.created_at).localeCompare(String(b.created_at)) ||
  a.id - b.id;

const emptyWalkIn = { name: '', phone: '', guests: 2, notes: '' };
// No name given: the last digits of the phone are easier to call out than a booking number.
const guestName = (booking: RestaurantBooking) => {
  if (booking.full_name) return booking.full_name;
  const digits = (booking.phone || '').replace(/\D/g, '');
  return digits.length >= 4 ? `ضيف ••${digits.slice(-4)}` : `ضيف #${booking.id}`;
};

const LATE_AFTER_MINUTES = 5;
const minutesLabel = (minutes: number) => (minutes < 1 ? 'الآن' : minutes === 1 ? 'قبل دقيقة' : minutes === 2 ? 'قبل دقيقتين' : minutes <= 10 ? `قبل ${minutes} دقائق` : `قبل ${minutes} دقيقة`);

export default function RestaurantQueuePage() {
  const navigate = useNavigate();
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
      handleError(loadError, 'تعذر تحميل الطابور من الخادم');
    } finally {
      setLoading(false);
    }
  }, [handleError]);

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
      handleError(updateError, 'تعذر تحديث الحجز، حاول مرة أخرى');
    } finally {
      setBusyId(null);
      refresh();
    }
  };

  const toggleQueue = async () => {
    if (!state) return;
    if (state.open && queue.length > 0 && !window.confirm('إيقاف استقبال الانتظار من الموقع؟ المنتظرين الحاليين يبقون في الطابور.')) return;
    setToggling(true);
    try {
      setState(await setQueueOpen(!state.open));
      setError('');
    } catch (toggleError) {
      handleError(toggleError, 'تعذر تغيير حالة الطابور');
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
      handleError(walkInError, walkInError instanceof Error && walkInError.message !== 'Request failed' ? walkInError.message : 'تعذر إضافة المنتظر');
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
      handleError(saveError, 'تعذر حفظ متوسط الوقت');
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
    <section className="restaurant-page page-container" dir="rtl" lang="ar">
      <div className="restaurant-container">
        <header className="restaurant-header">
          <div>
            <p className="restaurant-eyebrow">{getCurrentProviderName()} · لوحة المنشأة</p>
            <h1>قائمة الانتظار</h1>
            <p>رتّب المنتظرين، ونادِ التالي، وتحكّم متى يقدر الزوار ينضمون من الموقع.</p>
          </div>
          <div className="restaurant-header-actions">
            {providerSlug && <button type="button" className="btn btn-ghost btn-sm" onClick={() => setShowQr(open => !open)} aria-expanded={showQr}>▦ رمز QR للطابور</button>}
            <button type="button" className="btn btn-ghost btn-sm" onClick={handleSignOut}>تسجيل الخروج</button>
          </div>
        </header>

        {showQr && providerSlug && <QueueQrCard slug={providerSlug} name={getCurrentProviderName()} onClose={() => setShowQr(false)} />}

        <section className={`queue-control panel ${isOpen ? 'is-open' : 'is-closed'}`}>
          <div className="queue-control-text">
            <strong>{isOpen ? 'قائمة الانتظار مفتوحة' : 'بدون انتظار'}</strong>
            <span>
              {isOpen
                ? 'الزوار يقدرون ينضمون من الموقع ويشوفون كم شخص قدامهم.'
                : 'يظهر للزوار أن المطعم بدون انتظار ويتفضلون مباشرة. إضافة شخص منتظر تفتح القائمة تلقائيًا.'}
            </span>
          </div>
          <div className="queue-pace" aria-label="متوسط وقت المجموعة">
            <span>متوسط وقت المجموعة</span>
            <div className="walk-in-party">
              <button type="button" onClick={() => changeMinutes(minutesPerGroup - 1)} disabled={!state || minutesPerGroup <= 1}>−</button>
              <output>{minutesPerGroup} د</output>
              <button type="button" onClick={() => changeMinutes(minutesPerGroup + 1)} disabled={!state || minutesPerGroup >= 90}>+</button>
            </div>
            <small>يحسب منه وقت الانتظار اللي يشوفه الزوار</small>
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
            {isOpen ? 'مفتوحة' : 'مغلقة'}
          </button>
        </section>

        <div className="restaurant-overview">
          <article className="restaurant-now panel">
            <div className="queue-live"><span /> Live queue</div>
            <p>العميل التالي</p>
            {current ? (
              <>
                <strong>{guestName(current)}</strong>
                <span>#{current.id} · {peoplePhrase(Number(current.num_adults), 'ar')}{current.source === 'walk_in' ? ' · حضوري' : ''}</span>
                {current.status === 'confirmed' && (
                  <span className={`queue-called-note ${(currentCalled ?? 0) >= LATE_AFTER_MINUTES ? 'is-late' : ''}`}>
                    تم النداء {minutesLabel(currentCalled ?? 0)}{current.has_push ? ' · وصله إشعار' : current.phone ? ' · ما فعّل التنبيه، اتصل عليه' : ''}
                  </span>
                )}
                <div className="restaurant-now-actions">
                  {current.status === 'pending' ? (
                    <>
                      <button type="button" className="btn btn-primary btn-sm" disabled={busyId !== null} onClick={() => changeStatus(current, 'next')}>
                        {busyId === current.id ? 'جارٍ النداء...' : '📣 نداء العميل'}
                      </button>
                      <button type="button" className="btn btn-glass btn-sm" disabled={busyId !== null} onClick={() => changeStatus(current, 'served')}>تمت الخدمة مباشرة</button>
                    </>
                  ) : (
                    <>
                      <button type="button" className="btn btn-primary btn-sm" disabled={busyId !== null} onClick={() => changeStatus(current, 'served')}>
                        {busyId === current.id ? 'جارٍ التحديث...' : '✓ حضر'}
                      </button>
                      <button type="button" className="btn btn-glass btn-sm" disabled={busyId !== null} onClick={() => changeStatus(current, 'requeue')}>تأجيل لآخر الطابور</button>
                      {current.phone && <a className="btn btn-glass btn-sm" href={`tel:${current.phone}`}>📞 اتصال</a>}
                      <button type="button" className="btn btn-glass btn-sm restaurant-no-show" disabled={busyId !== null} onClick={() => changeStatus(current, 'cancelled', `${guestName(current)} ما حضر؟ بيتم حذفه من الطابور.`)}>ما حضر</button>
                    </>
                  )}
                </div>
              </>
            ) : (
              <strong>{loading ? 'جارٍ التحميل...' : 'لا أحد في الانتظار'}</strong>
            )}
          </article>
          <div className="restaurant-metrics">
            <article className="restaurant-metric"><span>في الانتظار</span><strong>{queue.length}</strong></article>
            <article className="restaurant-metric"><span>إجمالي الأشخاص</span><strong>{guests}</strong></article>
            <article className="restaurant-metric"><span>انتظار أي شخص جديد</span><strong>{queue.length ? `~${queue.length * minutesPerGroup} د` : 'بدون'}</strong></article>
          </div>
        </div>

        <section className="restaurant-list panel">
          <div className="restaurant-list-heading">
            <div>
              <p className="restaurant-eyebrow">{queue.length} في الطابور</p>
              <h2>المنتظرون</h2>
            </div>
            <button type="button" className="btn btn-primary btn-sm" onClick={() => setShowWalkIn(value => !value)} aria-expanded={showWalkIn}>
              {showWalkIn ? 'إغلاق' : '+ إضافة شخص منتظر'}
            </button>
          </div>

          {showWalkIn && (
            <form className="walk-in-form" onSubmit={submitWalkIn}>
              <label className="field">
                <span>عدد الأشخاص</span>
                <div className="walk-in-party">
                  <button type="button" onClick={() => setWalkIn(value => ({ ...value, guests: Math.max(1, value.guests - 1) }))} disabled={walkIn.guests <= 1}>−</button>
                  <output>{walkIn.guests}</output>
                  <button type="button" onClick={() => setWalkIn(value => ({ ...value, guests: Math.min(20, value.guests + 1) }))} disabled={walkIn.guests >= 20}>+</button>
                </div>
              </label>
              <label className="field">
                <span>الاسم <small>(اختياري)</small></span>
                <input className="input" value={walkIn.name} onChange={e => setWalkIn(value => ({ ...value, name: e.target.value }))} placeholder="للمناداة" />
              </label>
              <label className="field">
                <span>الجوال <small>(اختياري)</small></span>
                <input className="input" type="tel" dir="ltr" value={walkIn.phone} onChange={e => setWalkIn(value => ({ ...value, phone: e.target.value }))} placeholder="05X XXX XXXX" />
              </label>
              <label className="field">
                <span>ملاحظات <small>(اختياري)</small></span>
                <input className="input" value={walkIn.notes} onChange={e => setWalkIn(value => ({ ...value, notes: e.target.value }))} placeholder="مثال: جلسة خارجية" />
              </label>
              <button type="submit" className="btn btn-primary" disabled={addingWalkIn}>{addingWalkIn ? 'جارٍ الإضافة...' : 'إضافة للطابور'}</button>
            </form>
          )}

          {error && <p className="auth-error" role="alert">{error}</p>}
          <div className="queue-list">
            {!loading && queue.length === 0 && !error && <p>لا أحد في الانتظار حاليًا.</p>}
            {queue.map((booking, index) => (
              <article key={booking.id} className={`queue-card ${index === 0 ? 'is-next' : ''}`}>
                <div className="queue-position">{index + 1}</div>
                <div className="queue-main">
                  <div className="queue-customer">
                    <strong>{guestName(booking)}</strong>
                    <span>#{booking.id}</span>
                    <span className={`queue-source ${booking.source === 'walk_in' ? 'is-walk-in' : ''}`}>{booking.source === 'walk_in' ? 'حضوري' : 'من الموقع'}</span>
                  </div>
                  {booking.notes && <p>{booking.notes}</p>}
                  <div className="queue-details">
                    {booking.phone && <a className="queue-phone" href={`tel:${booking.phone}`} dir="ltr" title="اتصال">☎ {booking.phone}</a>}
                    {booking.source !== 'walk_in' && <span className={booking.has_push ? 'queue-push-on' : 'queue-push-off'}>{booking.has_push ? '🔔 التنبيه مفعّل' : '🔕 بدون تنبيه'}</span>}
                    <span>♟ {peoplePhrase(Number(booking.num_adults), 'ar')}</span>
                  </div>
                </div>
                <div className="queue-actions">
                  <span className={`queue-status ${booking.status === 'confirmed' || index === 0 ? 'next' : 'waiting'}`}>
                    {booking.status === 'confirmed' ? `تم النداء ${minutesLabel(calledMinutes(booking) ?? 0)}` : index === 0 ? 'التالي' : `بعد ~${index * minutesPerGroup} د`}
                  </span>
                  {booking.status === 'pending'
                    ? <button type="button" className="btn btn-ghost btn-sm" disabled={busyId !== null} onClick={() => changeStatus(booking, 'next')}>نداء</button>
                    : <button type="button" className="btn btn-ghost btn-sm" disabled={busyId !== null} onClick={() => changeStatus(booking, 'requeue')}>تأجيل</button>}
                  <button type="button" className="btn btn-ghost btn-sm" disabled={busyId !== null} onClick={() => changeStatus(booking, 'served')}>تمت الخدمة</button>
                  <button type="button" className="btn btn-ghost btn-sm queue-cancel" disabled={busyId !== null} onClick={() => changeStatus(booking, 'cancelled', `إلغاء دور ${guestName(booking)}؟`)}>إلغاء</button>
                </div>
              </article>
            ))}
          </div>
        </section>
      </div>
    </section>
  );
}
