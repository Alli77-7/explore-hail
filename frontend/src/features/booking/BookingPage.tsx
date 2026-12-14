// صفحة الحجز: قائمة الخدمات (يسار) + نموذج الحجز (يمين)
import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import PageHeader from '../../components/layout/PageHeader/PageHeader';
import Toast from '../../components/ui/Toast/Toast';
import { useLanguage } from '../../hooks/useLanguage';
import { useToast } from '../../hooks/useToast';
import { getServices } from '../../services/services';
import { createBooking } from '../../services/bookings';
import { addHotelBooking } from '../../services/hotelBookings';
import { addRestaurantBooking, BookingRequestError } from '../../services/restaurantQueue';
import { getSavedTickets, saveTicket, type SavedTicket } from '../../services/queueTickets';
import { saveBooking } from '../../services/savedBookings';
import { logVisit } from '../../services/visitorLog';
import { enablePushIfAllowed, keepTicketInAddress, restoreTicketFromAddress } from '../../services/guestAlerts';
import QueueTicket from './components/QueueTicket';
import type { BookingRequest, Service } from './booking.types';
import BookingForm, { type SubmitResult } from './components/BookingForm';
import ServiceCard from './components/ServiceCard';
import ServiceFilters, { type ServiceFilter } from './components/ServiceFilters';
import './booking.css';

export default function BookingPage() {
  const { t, pick } = useLanguage();
  const { toast, showToast } = useToast();
  const [searchParams, setSearchParams] = useSearchParams();
  const requestedCategory = searchParams.get('category');
  // The restaurant's QR code at the door links to /booking?service=<id> and opens its waiting list.
  const requestedService = searchParams.get('service');
  const initialFilter: ServiceFilter = ['hotel', 'restaurant', 'tour', 'cafe', 'cars'].includes(requestedCategory ?? '')
    ? requestedCategory as ServiceFilter
    : 'all';
  const [filter, setFilter] = useState<ServiceFilter>(initialFilter);
  const [ratingFilter, setRatingFilter] = useState(0);
  const [selectedService, setSelectedService] = useState<Service | null>(null);
  const [services, setServices] = useState<Service[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const [tickets, setTickets] = useState<SavedTicket[]>(getSavedTickets);
  const [hiddenTickets, setHiddenTickets] = useState<number[]>([]);

  // Opened from the iPhone Home Screen: bring the ticket over from the address.
  useEffect(() => { restoreTicketFromAddress(); }, []);

  // Visitor log: a place whose booking form the visitor opened.
  useEffect(() => { if (selectedService) logVisit('place', `service:${selectedService.id}`); }, [selectedService]);

  useEffect(() => { keepTicketInAddress(tickets[0] ?? null); }, [tickets]);

  useEffect(() => {
    const sync = () => setTickets(getSavedTickets());
    window.addEventListener('explorehail:tickets', sync);
    window.addEventListener('storage', sync);
    return () => { window.removeEventListener('explorehail:tickets', sync); window.removeEventListener('storage', sync); };
  }, []);

  // Keep the "waiting" counts on restaurant cards fresh while the page is open.
  useEffect(() => {
    const timer = window.setInterval(() => {
      if (document.hidden) return;
      getServices().then(setServices).catch(() => undefined);
    }, 30000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);
    getServices()
      .then(data => { if (active) setServices(data); })
      .catch(loadError => {
        console.error(loadError);
        if (active) setError('load-failed');
      })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [reloadKey]);

  useEffect(() => {
    setFilter(initialFilter);
  }, [requestedCategory]);

  useEffect(() => {
    if (!requestedService || selectedService) return;
    const service = services.find(item => item.id === requestedService);
    if (!service) return;
    setFilter(service.type as ServiceFilter);
    handleSelect(service);
  }, [requestedService, services]);

  const handleFilterChange = (nextFilter: ServiceFilter) => {
    setFilter(nextFilter);
    if (selectedService && nextFilter !== 'all' && selectedService.type !== nextFilter) {
      setSelectedService(null);
    }
    const nextParams = new URLSearchParams(searchParams);
    if (nextFilter === 'all') nextParams.delete('category');
    else nextParams.set('category', nextFilter);
    setSearchParams(nextParams, { replace: true });
  };

  const visibleServices = services
    .filter(service => (filter === 'all' || service.type === filter) && service.rating >= ratingFilter)
    .sort((a, b) => b.rating - a.rating);

  const handleSelect = (service: Service) => {
    // Cafes are listed for visitors to find, but take no bookings.
    if (service.type === 'cafe') return;
    setSelectedService(service);
    // The form only appears once a service is chosen: bring it into view (on phones it sits
    // under the list). Two frames, so it has been drawn before scrolling to it.
    requestAnimationFrame(() => requestAnimationFrame(() => {
      document.getElementById('booking-form')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }));
  };

  const handleSubmit = async (request: BookingRequest): Promise<SubmitResult> => {
    const service = services.find(item => item.id === request.serviceId);
    if (!service) return false;
    try {
    if (service.type === 'hotel') {
      const booking = await addHotelBooking(request, service);
      saveBooking({ bookingId: booking.bookingId, phone: request.phone, name: service.name, nameAr: service.nameAr });
      showToast(t('hotelBookingSent').replace('{name}', pick(service.name, service.nameAr)).replace('{id}', String(booking.bookingId)));
      setSelectedService(null);
      return true;
    }
    if (service.type === 'restaurant') {
      const keepTicket = (bookingId: number, initialAhead?: number | null) => {
        const ticket = { bookingId, phone: request.phone, name: service.name, nameAr: service.nameAr, initialAhead: initialAhead ?? undefined };
        saveTicket(ticket);
        enablePushIfAllowed({ ...ticket, savedAt: Date.now() });
        setHiddenTickets(current => current.filter(id => id !== bookingId));
        setSelectedService(null); // the ticket above now shows the place in line
        requestAnimationFrame(() => document.getElementById('queue-tickets')?.scrollIntoView({ behavior: 'smooth', block: 'start' }));
      };
      try {
        const booking = await addRestaurantBooking(request, service);
        keepTicket(booking.bookingId, booking.ahead);
        getServices().then(setServices).catch(() => undefined);
        return true;
      } catch (queueError) {
        // Already in this queue from this phone: show that place instead of an error.
        if (queueError instanceof BookingRequestError && queueError.code === 'ACTIVE_BOOKING_EXISTS' && queueError.bookingId) {
          keepTicket(queueError.bookingId);
          showToast(t('alreadyInQueue'));
          return true;
        }
        if (queueError instanceof BookingRequestError && queueError.code === 'INVALID_PHONE') {
          showToast(t('invalidSaudiPhone'), 'error');
          return false;
        }
        if (queueError instanceof BookingRequestError && (queueError.code === 'TOO_MANY_JOINS' || queueError.code === 'TOO_MANY_BOOKINGS')) {
          showToast(t(queueError.code === 'TOO_MANY_JOINS' ? 'tooManyJoins' : 'tooManyBookings'), 'error');
          return false;
        }
        if (queueError instanceof BookingRequestError && queueError.code === 'QUEUE_CLOSED') {
          showToast(t('queueClosedError'), 'error');
          getServices().then(setServices).catch(() => undefined);
          return false;
        }
        throw queueError;
      }
    }
      const created = await createBooking(request);
      saveBooking({ bookingId: created.bookingId, phone: request.phone, name: service.name, nameAr: service.nameAr });
      showToast(t('hotelBookingSent').replace('{name}', pick(service.name, service.nameAr)).replace('{id}', String(created.bookingId)));
      setSelectedService(null);
      return true;
    } catch (error) {
      console.error(error);
      const code = error instanceof Error ? error.message : '';
      const message = code === 'ACTIVE_BOOKING_EXISTS' ? t('activeBookingExists')
        : code === 'TOO_MANY_BOOKINGS' ? t('tooManyBookings')
        : t('bookingFailed');
      showToast(message, 'error');
      return false;
    }
  };

  return (
    <div className="container page-container">
      <PageHeader eyebrow={t('bookingEyebrow')} title={t('bookingTitle')} text={t('bookingText')} />

      {tickets.some(ticket => !hiddenTickets.includes(ticket.bookingId)) && (
        <section id="queue-tickets" className="queue-tickets">
          <h2>{t('yourTickets')}</h2>
          <div className="queue-tickets-grid">
            {tickets.filter(ticket => !hiddenTickets.includes(ticket.bookingId)).map(ticket => (
              <QueueTicket key={ticket.bookingId} ticket={ticket} onClose={() => setHiddenTickets(current => [...current, ticket.bookingId])} />
            ))}
          </div>
        </section>
      )}

      <div className={`booking-layout${selectedService ? ' has-form' : ''}`}>
        <section>
          <div className="booking-subheading">
            <h2>{t('providersTitle')}</h2>
            <p className="text-soft">{t('providersText')}</p>
          </div>

          <ServiceFilters active={filter} onChange={handleFilterChange} rating={ratingFilter} onRatingChange={setRatingFilter} />

          <div className="service-list">
            {loading && <p className="text-soft">{t('servicesLoading')}</p>}
            {!loading && error && <div className="booking-load-error"><p className="auth-error">{t('servicesLoadFailed')}</p><button type="button" className="btn btn-secondary btn-sm" onClick={() => setReloadKey(value => value + 1)}>{t('retry')}</button></div>}
            {!loading && !error && visibleServices.length === 0 && <p className="text-soft">{t('servicesEmpty')}</p>}
            {!loading && !error && visibleServices.map(service => (
              <ServiceCard
                key={service.id}
                service={service}
                isSelected={selectedService?.id === service.id}
                onSelect={handleSelect}
              />
            ))}
          </div>
        </section>

        {/* "Your request" shows only after a service is chosen. */}
        {selectedService && (
          <BookingForm
            selectedService={selectedService}
            onSubmit={handleSubmit}
            onMissingService={() => showToast(t('chooseServiceFirst'), 'error')}
            onInvalid={message => showToast(message, 'error')}
            onClose={() => setSelectedService(null)}
          />
        )}
      </div>

      <Toast toast={toast} />
    </div>
  );
}
