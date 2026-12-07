// تذكرة الانتظار: تعرض للزائر كم مجموعة قدامه والوقت المتوقع، وتتحدّث تلقائيًا، وتنبّهه لما يجي دوره
import { useCallback, useEffect, useRef, useState } from 'react';
import { useLanguage } from '../../../hooks/useLanguage';
import type { BookingStatus } from '../../../services/bookingStatus';
import { forgetTicket, getTicketStatus, leaveQueue, type SavedTicket } from '../../../services/queueTickets';
import { alertTurn } from '../../../utils/turnAlert';
import { enablePush, getAlertConfig, pushState, type PushState } from '../../../services/guestAlerts';
import { groupsWord, peoplePhrase, waitPhrase } from '../../../utils/queueText';
import { BrandLockup } from '../../../components/ui/BrandMark/BrandMark';
import './queueTicket.css';

const REFRESH_MS = 15000;
const NEAR_REFRESH_MS = 8000;

type TicketState = 'loading' | 'waiting' | 'next' | 'called' | 'served' | 'cancelled';

function ticketState(status: BookingStatus | null): TicketState {
  if (!status) return 'loading';
  if (status.status === 'confirmed') return 'called';
  if (status.status === 'pending') return status.ahead === 0 ? 'next' : 'waiting';
  return status.status === 'completed' ? 'served' : 'cancelled';
}

export default function QueueTicket({ ticket, onClose }: { ticket: SavedTicket; onClose?: () => void }) {
  const { t, pick, lang } = useLanguage();
  const [status, setStatus] = useState<BookingStatus | null>(null);
  const [failed, setFailed] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const [push, setPush] = useState<PushState>(() => pushState(ticket));
  const [pushBusy, setPushBusy] = useState(false);
  const [pushFailed, setPushFailed] = useState(false);
  const [showInstallHelp, setShowInstallHelp] = useState(false);
  const [smsOn, setSmsOn] = useState(false);
  const previousState = useRef<TicketState>('loading');

  const placeName = pick(ticket.name, ticket.nameAr);
  const state = ticketState(status);
  const active = state === 'loading' || state === 'waiting' || state === 'next' || state === 'called';

  const refresh = useCallback(async () => {
    try {
      setStatus(await getTicketStatus(ticket));
      setFailed(false);
    } catch (error) {
      // The booking is gone (e.g. removed long ago): drop the ticket instead of showing an error.
      if (error instanceof Error && error.message === 'Booking not found') {
        forgetTicket(ticket.bookingId);
        return;
      }
      setFailed(true);
    }
  }, [ticket]);

  useEffect(() => { getAlertConfig().then(config => setSmsOn(config.sms)); }, []);

  // A push arrived while the page is open: show the new place at once.
  useEffect(() => {
    if (!('serviceWorker' in navigator)) return;
    const onMessage = (event: MessageEvent) => { if (event.data?.type === 'queue-update') refresh(); };
    navigator.serviceWorker.addEventListener('message', onMessage);
    return () => navigator.serviceWorker.removeEventListener('message', onMessage);
  }, [refresh]);

  // Check more often once the guest is near the front.
  useEffect(() => {
    refresh();
    if (!active) return;
    const timer = window.setInterval(() => { if (!document.hidden || state === 'next') refresh(); }, state === 'next' || state === 'called' ? NEAR_REFRESH_MS : REFRESH_MS);
    const onVisible = () => { if (!document.hidden) refresh(); };
    document.addEventListener('visibilitychange', onVisible);
    return () => { window.clearInterval(timer); document.removeEventListener('visibilitychange', onVisible); };
  }, [refresh, active, state]);

  // Alert once when the guest becomes next, and again when they are called.
  useEffect(() => {
    const before = previousState.current;
    previousState.current = state;
    if (before === 'loading' || before === state) return;
    if (state === 'next' && before === 'waiting') alertTurn(t('ticketAlertNext').replace('{name}', placeName));
    if (state === 'called') alertTurn(t('ticketAlertCalled').replace('{name}', placeName));
  }, [state, placeName, t]);

  const close = () => {
    forgetTicket(ticket.bookingId);
    onClose?.();
  };

  const leave = async () => {
    if (!window.confirm(t('ticketLeaveConfirm'))) return;
    setLeaving(true);
    try {
      await leaveQueue(ticket);
      await refresh();
    } catch {
      setFailed(true);
    } finally {
      setLeaving(false);
    }
  };

  const enableAlerts = async () => {
    setPushBusy(true);
    setPushFailed(false);
    try {
      setPush(await enablePush(ticket));
    } catch {
      setPushFailed(true);
    } finally {
      setPushBusy(false);
    }
  };

  const ahead = status?.ahead ?? 0;
  const startAhead = Math.max(ticket.initialAhead ?? ahead, ahead, 1);
  const progress = state === 'waiting' ? Math.round(((startAhead - ahead) / startAhead) * 80) + 10
    : state === 'next' ? 92
    : state === 'called' || state === 'served' ? 100 : 0;

  return (
    <section className={`queue-ticket is-${state}`} aria-live="polite">
      <BrandLockup className="queue-ticket-brand" label={t('brand')} />
      <header className="queue-ticket-head">
        <div>
          <small>{t(active ? 'ticketTitle' : 'ticketDone')}</small>
          <h3>{placeName}</h3>
        </div>
        {active && <span className="queue-ticket-live"><i aria-hidden="true" />{t('ticketLive')}</span>}
      </header>

      <div className="queue-ticket-body">
        {state === 'loading' && <span className="queue-ticket-spinner" aria-hidden="true" />}
        {state === 'waiting' && status && (
          <>
            <span className="queue-ticket-label">{t('ticketAheadLabel')}</span>
            <strong className="queue-ticket-count">{ahead}</strong>
            <span className="queue-ticket-groups">{groupsWord(ahead, lang)}</span>
            {status.ahead_people != null && (
              <span className="queue-ticket-sub">{t('ticketPeopleAhead').replace('{people}', peoplePhrase(status.ahead_people, lang))}</span>
            )}
            {status.wait_minutes != null && (
              <span className="queue-ticket-wait">⏱ {t('ticketWait').replace('{minutes}', waitPhrase(status.wait_minutes, lang))}</span>
            )}
          </>
        )}
        {state === 'next' && (
          <>
            <strong className="queue-ticket-message">{t('ticketYouAreNext')}</strong>
            <span className="queue-ticket-sub">{t('ticketNextHint')}</span>
          </>
        )}
        {state === 'called' && (
          <>
            <strong className="queue-ticket-message">{t('ticketCalled')}</strong>
            <span className="queue-ticket-sub">{t('ticketCalledHint').replace('{id}', String(ticket.bookingId))}</span>
          </>
        )}
        {state === 'served' && <strong className="queue-ticket-message">{t('ticketServed')}</strong>}
        {state === 'cancelled' && <strong className="queue-ticket-message">{t('ticketCancelled')}</strong>}
      </div>

      {active && state !== 'loading' && (
        <div className="queue-ticket-progress" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={progress}>
          <span style={{ width: `${progress}%` }} />
        </div>
      )}

      <dl className="queue-ticket-meta">
        <div><dt>{t('ticketNumber')}</dt><dd>#{ticket.bookingId}</dd></div>
        {status && <div><dt>{t('ticketParty')}</dt><dd>{status.num_adults}</dd></div>}
      </dl>

      {(state === 'waiting' || state === 'next') && (
        <div className="queue-ticket-alerts">
          {push === 'on' && <p className="queue-ticket-notify-on">🔔 {t('pushOn')}</p>}
          {push === 'off' && (
            <button type="button" className="queue-ticket-push" onClick={enableAlerts} disabled={pushBusy}>
              <span className="queue-ticket-push-icon" aria-hidden="true">🔔</span>
              <span><strong>{t('pushCta')}</strong><small>{t('pushCtaHint')}</small></span>
            </button>
          )}
          {push === 'ios-install' && (
            <div className="queue-ticket-install">
              <button type="button" className="queue-ticket-push" onClick={() => setShowInstallHelp(open => !open)} aria-expanded={showInstallHelp}>
                <span className="queue-ticket-push-icon" aria-hidden="true">🔔</span>
                <span><strong>{t('iosInstallShow')}</strong><small>{t('pushUnsupported')}</small></span>
              </button>
              {showInstallHelp && (
                <div className="queue-ticket-install-help">
                  <strong>{t('iosInstallTitle')}</strong>
                  <ol>
                    <li><span className="ios-share-icon" aria-hidden="true">⬆</span>{t('iosInstallStep1')}</li>
                    <li><span aria-hidden="true">＋</span>{t('iosInstallStep2')}</li>
                    <li><span aria-hidden="true">🔔</span>{t('iosInstallStep3')}</li>
                  </ol>
                </div>
              )}
            </div>
          )}
          {push === 'denied' && <p className="queue-ticket-alert-note">{t('pushDenied')}</p>}
          {push === 'unsupported' && <p className="queue-ticket-alert-note">{t('pushUnsupported')}</p>}
          {pushFailed && <p className="queue-ticket-alert-note">{t('pushFailed')}</p>}
          {smsOn && <p className="queue-ticket-alert-note">✉ {t('ticketSmsNote')}</p>}
        </div>
      )}
      {failed && <p className="queue-ticket-error">{t('ticketUnavailable')}</p>}

      <footer className="queue-ticket-actions">
        {active && status && (
          <button type="button" className="btn btn-ghost btn-sm queue-ticket-leave" onClick={leave} disabled={leaving}>{t('ticketLeave')}</button>
        )}
        {(!active || onClose) && <button type="button" className="btn btn-ghost btn-sm" onClick={active ? onClose : close}>{t('ticketClose')}</button>}
      </footer>
    </section>
  );
}
