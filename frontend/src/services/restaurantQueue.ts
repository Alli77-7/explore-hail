import type { BookingRequest, Service } from '../features/booking/booking.types';
import { visitorHeaders } from './visitorLog';
export type RestaurantQueueStatus = 'pending' | 'confirmed' | 'completed' | 'cancelled' | 'rejected';
export type BookingSubmissionResponse = { bookingId: number; status: RestaurantQueueStatus; queuePosition: number | null; ahead: number | null; aheadPeople: number | null; waitMinutes: number | null };
export class BookingRequestError extends Error {
  constructor(public code: string, message: string, public bookingId?: number) { super(message); }
}
export type RestaurantBooking = { id: number; provider_slug: string; business_name: string; full_name: string; email: string; phone: string; num_adults: number; notes: string; status: RestaurantQueueStatus; queue_position: number | null; source?: 'online' | 'walk_in'; created_at: string; called_seconds_ago?: number | null; has_push?: number | boolean };
export type QueueState = { open: boolean; waiting: number; minutesPerGroup: number };
const headers = (): Record<string, string> => ({});
export async function getRestaurantBookings(): Promise<RestaurantBooking[]> { const response = await fetch('/api/provider/bookings', { headers: headers() }); if (!response.ok) throw new Error(response.status === 401 ? 'SESSION_EXPIRED' : 'Failed to load restaurant queue'); return response.json(); }
export async function addRestaurantBooking(request: BookingRequest, _restaurant: Service): Promise<BookingSubmissionResponse> { const response = await fetch('/api/bookings', { method: 'POST', headers: { 'Content-Type': 'application/json', ...visitorHeaders() }, body: JSON.stringify(request) }); const body = await response.json().catch(() => null); if (!response.ok) throw new BookingRequestError(body?.code ?? 'ERROR', body?.error ?? 'Failed to send booking', body?.bookingId); return body; }
export async function updateRestaurantBookingStatus(id: number, status: 'served' | 'next' | 'requeue' | RestaurantQueueStatus) { const apiStatus = status === 'served' ? 'completed' : status === 'next' ? 'confirmed' : status; const response = await fetch(`/api/provider/bookings/${id}`, { method: 'PATCH', headers: { ...headers(), 'Content-Type': 'application/json' }, body: JSON.stringify({ status: apiStatus }) }); if (!response.ok) throw new Error(response.status === 401 ? 'SESSION_EXPIRED' : 'Failed to update queue'); return response.json(); }

async function queueRequest<T>(url: string, init: RequestInit = {}): Promise<T> {
  const response = await fetch(url, { ...init, headers: { ...headers(), 'Content-Type': 'application/json' } });
  const body = await response.json().catch(() => null);
  if (!response.ok) throw new Error(response.status === 401 ? 'SESSION_EXPIRED' : body?.error ?? 'Request failed');
  return body as T;
}
export const getQueueState = () => queueRequest<QueueState>('/api/provider/queue');
export const setQueueOpen = (open: boolean) => queueRequest<QueueState>('/api/provider/queue', { method: 'PATCH', body: JSON.stringify({ open }) });
export const setMinutesPerGroup = (minutesPerGroup: number) => queueRequest<QueueState>('/api/provider/queue', { method: 'PATCH', body: JSON.stringify({ minutesPerGroup }) });
export const addWalkIn = (walkIn: { name: string; phone: string; guests: number; notes: string }) =>
  queueRequest<{ bookingId: number; queuePosition: number }>('/api/provider/queue/walk-in', { method: 'POST', body: JSON.stringify(walkIn) });
