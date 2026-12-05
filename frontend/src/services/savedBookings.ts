// Booking requests (hotels, cafes, tours, cars) the guest sent from this device, so the tracking
// page can list them without the guest having to keep the booking number.
export type SavedBooking = { bookingId: number; phone: string; name: string; nameAr: string; savedAt: number };

const KEY = 'exploreHailBookings';
const MAX_AGE_MS = 90 * 24 * 60 * 60 * 1000;

export function getSavedBookings(): SavedBooking[] {
  try {
    const bookings = JSON.parse(localStorage.getItem(KEY) || '[]') as SavedBooking[];
    return Array.isArray(bookings) ? bookings.filter(booking => Date.now() - booking.savedAt < MAX_AGE_MS) : [];
  } catch {
    return [];
  }
}

export function saveBooking(booking: Omit<SavedBooking, 'savedAt'>) {
  const others = getSavedBookings().filter(item => item.bookingId !== booking.bookingId);
  localStorage.setItem(KEY, JSON.stringify([{ ...booking, savedAt: Date.now() }, ...others].slice(0, 20)));
}
