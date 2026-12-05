// "Your turn" notifications for waiting-list guests, with no app and no SMS: the browser's own
// Web Push. The guest allows notifications once; each ticket is then registered with the server,
// which pushes "almost there" and "your turn" even when the page is closed.
// iPhones only allow this for a site added to the Home Screen (iOS 16.4+), and that copy of the
// site has its own storage, so the ticket travels to it in the address (#t=…, never sent to a server).
import { lookupBooking } from './bookingStatus';
import { saveTicket, type SavedTicket } from './queueTickets';

export type AlertConfig = { phoneVerification: boolean; sms: boolean; pushKey: string | null };
export type PushState = 'on' | 'off' | 'denied' | 'ios-install' | 'unsupported';

let configRequest: Promise<AlertConfig> | null = null;
export function getAlertConfig(): Promise<AlertConfig> {
  configRequest ??= fetch('/api/guest-alerts/config')
    .then(response => (response.ok ? response.json() : Promise.reject(new Error('config'))))
    .catch(() => {
      configRequest = null;
      return { phoneVerification: false, sms: false, pushKey: null };
    });
  return configRequest;
}

const isIos = () => /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
export const isStandalone = () => window.matchMedia('(display-mode: standalone)').matches || (navigator as Navigator & { standalone?: boolean }).standalone === true;
const pushAvailable = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;

export function registerServiceWorker() {
  if ('serviceWorker' in navigator && window.isSecureContext) {
    navigator.serviceWorker.register('/sw.js').catch(error => console.warn('Service worker not registered:', error));
  }
}

const SUBSCRIBED_KEY = 'exploreHailPushTickets';
const subscribedTickets = (): number[] => {
  try { return JSON.parse(localStorage.getItem(SUBSCRIBED_KEY) || '[]'); } catch { return []; }
};
const markSubscribed = (bookingId: number) =>
  localStorage.setItem(SUBSCRIBED_KEY, JSON.stringify([bookingId, ...subscribedTickets().filter(id => id !== bookingId)].slice(0, 20)));

export function pushState(ticket: SavedTicket): PushState {
  if (!pushAvailable()) return isIos() && !isStandalone() ? 'ios-install' : 'unsupported';
  if (Notification.permission === 'denied') return 'denied';
  return Notification.permission === 'granted' && subscribedTickets().includes(ticket.bookingId) ? 'on' : 'off';
}

function keyBytes(base64: string) {
  const padded = (base64 + '='.repeat((4 - (base64.length % 4)) % 4)).replace(/-/g, '+').replace(/_/g, '/');
  return Uint8Array.from(atob(padded), char => char.charCodeAt(0));
}

// Asks for permission when needed (call it from a tap), then registers this device for the ticket.
export async function enablePush(ticket: SavedTicket): Promise<PushState> {
  if (!pushAvailable()) return pushState(ticket);
  const { pushKey } = await getAlertConfig();
  if (!pushKey) return 'unsupported';
  const permission = Notification.permission === 'default' ? await Notification.requestPermission() : Notification.permission;
  if (permission !== 'granted') return permission === 'denied' ? 'denied' : 'off';

  const registration = await navigator.serviceWorker.register('/sw.js').then(() => navigator.serviceWorker.ready);
  const subscription = await registration.pushManager.getSubscription()
    ?? await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(pushKey) });
  const response = await fetch(`/api/bookings/${ticket.bookingId}/push`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ phone: ticket.phone, subscription: subscription.toJSON() }),
  });
  if (!response.ok) throw new Error('subscribe failed');
  markSubscribed(ticket.bookingId);
  return 'on';
}

// A guest who already allowed notifications gets them for every new ticket without asking again.
export async function enablePushIfAllowed(ticket: SavedTicket) {
  if (pushAvailable() && Notification.permission === 'granted') await enablePush(ticket).catch(() => undefined);
}

// Keeps the active ticket in the address on iPhone, so "Add to Home Screen" carries it along.
export function keepTicketInAddress(ticket: SavedTicket | null) {
  if (!isIos() || isStandalone()) return;
  const hash = ticket ? `#t=${ticket.bookingId}.${ticket.phone.replace(/\D/g, '')}` : '';
  if (window.location.hash !== hash) history.replaceState(history.state, '', `${window.location.pathname}${window.location.search}${hash}`);
}

// Opening the site from the Home Screen: pick the ticket up from the address and keep it here.
export async function restoreTicketFromAddress() {
  const match = window.location.hash.match(/^#t=(\d+)\.(\d{9,12})$/);
  if (!match) return;
  const [, bookingId, phone] = match;
  history.replaceState(history.state, '', `${window.location.pathname}${window.location.search}`);
  try {
    const status = await lookupBooking(bookingId, phone);
    if (status.status === 'pending' || status.status === 'confirmed') {
      saveTicket({ bookingId: Number(bookingId), phone, name: status.business_name, nameAr: status.name_ar || status.business_name });
    }
  } catch {
    // The ticket ended or the link was wrong: nothing to restore.
  }
}
