// Waitlist tickets the guest holds, kept on this device so they never need to type a
// booking number to see their place in line.
import { lookupBooking, type BookingStatus } from './bookingStatus';

// initialAhead: groups ahead when joining, so the ticket can show progress through the line.
export type SavedTicket = { bookingId: number; phone: string; name: string; nameAr: string; savedAt: number; initialAhead?: number };

const KEY = 'exploreHailTickets';
const MAX_AGE_MS = 24 * 60 * 60 * 1000;

export function getSavedTickets(): SavedTicket[] {
  try {
    const tickets = JSON.parse(localStorage.getItem(KEY) || '[]') as SavedTicket[];
    // A waitlist ticket is only meaningful the same day.
    return Array.isArray(tickets) ? tickets.filter(ticket => Date.now() - ticket.savedAt < MAX_AGE_MS) : [];
  } catch {
    return [];
  }
}

export function saveTicket(ticket: Omit<SavedTicket, 'savedAt'>) {
  const others = getSavedTickets().filter(item => item.bookingId !== ticket.bookingId);
  localStorage.setItem(KEY, JSON.stringify([{ ...ticket, savedAt: Date.now() }, ...others].slice(0, 10)));
  window.dispatchEvent(new Event('explorehail:tickets'));
}

export function forgetTicket(bookingId: number) {
  localStorage.setItem(KEY, JSON.stringify(getSavedTickets().filter(item => item.bookingId !== bookingId)));
  window.dispatchEvent(new Event('explorehail:tickets'));
}

export function getTicketStatus(ticket: SavedTicket): Promise<BookingStatus> {
  return lookupBooking(String(ticket.bookingId), ticket.phone);
}

export async function leaveQueue(ticket: SavedTicket) {
  const response = await fetch(`/api/bookings/${ticket.bookingId}/cancel`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ phone: ticket.phone }),
  });
  const body = await response.json().catch(() => null);
  if (!response.ok) throw new Error(body?.error ?? 'Failed to leave the queue');
  return body;
}
