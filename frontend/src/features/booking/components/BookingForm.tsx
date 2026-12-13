// نموذج الحجز. للمطاعم: نموذج قصير (جوال + عدد الأشخاص + ملاحظات) يضيفك لقائمة الانتظار.
// لباقي الخدمات: الاسم والجوال والتاريخ، والبريد اختياري (يوصله عليه تأكيد الطلب ورد المنشأة).
import { useState, type ChangeEvent, type FormEvent } from 'react';
import Badge from '../../../components/ui/Badge/Badge';
import Button from '../../../components/ui/Button/Button';
import { useLanguage } from '../../../hooks/useLanguage';
import { useScrollReveal } from '../../../hooks/useScrollReveal';
import { classNames } from '../../../utils/helpers';
import { saudiMobile } from '../../../utils/phone';
import type { BookingRequest, Service } from '../booking.types';
import { nightsPhrase, peoplePhrase } from '../../../utils/queueText';
import type { Language } from '../../../types';

type FormFields = { fullName: string; email: string; phone: string; date: string; checkIn: string; checkOut: string; guests: string; notes: string; roomType: string; roomPrice: number };

const emptyForm: FormFields = { fullName: '', email: '', phone: '', date: '', checkIn: '', checkOut: '', guests: '1', notes: '', roomType: 'studio', roomPrice: 250 };

const roomOptions = [
  { value: 'studio', labelKey: 'roomStudio', price: 250 },
  { value: 'one-bedroom', labelKey: 'roomOneBedroom', price: 350 },
  { value: 'two-bedroom', labelKey: 'roomTwoBedroom', price: 450 },
] as const;

const MAX_PARTY = 20;
// Same limits as the server: up to 4 guests and 30 nights per hotel request.
const MAX_HOTEL_GUESTS = 4;
const MAX_NIGHTS = 30;

// "الخميس 12 ديسمبر" / "Thursday 12 December" for a YYYY-MM-DD date.
function dayLabel(isoDate: string, lang: Language) {
  const [year, month, day] = isoDate.split('-').map(Number);
  return new Date(year, month - 1, day).toLocaleDateString(lang === 'ar' ? 'ar-SA-u-ca-gregory-nu-latn' : 'en-GB', { weekday: 'long', day: 'numeric', month: 'long' });
}

function nightsBetween(checkIn: string, checkOut: string) {
  if (!checkIn || !checkOut) return 0;
  const [a, b] = [checkIn, checkOut].map(value => { const [y, m, d] = value.split('-').map(Number); return Date.UTC(y, m - 1, d); });
  return Math.max(0, Math.round((b - a) / 86400000));
}

// Local calendar date (YYYY-MM-DD); toISOString() would use UTC and can be off by a day.
function localISODate(offsetDays = 0) {
  const date = new Date();
  date.setDate(date.getDate() + offsetDays);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

function addDays(isoDate: string, days: number) {
  const [year, month, day] = isoDate.split('-').map(Number);
  const date = new Date(year, month - 1, day + days);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

// true when the request went through (the form is cleared).
export type SubmitResult = boolean;

interface BookingFormProps {
  selectedService: Service | null;
  onSubmit: (request: BookingRequest) => Promise<SubmitResult>;
  onMissingService: () => void;
  onInvalid: (message: string) => void;
  onClose?: () => void;
}

export default function BookingForm({ selectedService, onSubmit, onMissingService, onInvalid, onClose }: BookingFormProps) {
  const { t, pick, lang } = useLanguage();
  const ref = useScrollReveal<HTMLFormElement>();
  const [form, setForm] = useState<FormFields>(emptyForm);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const isRestaurant = selectedService?.type === 'restaurant';
  const isHotel = selectedService?.type === 'hotel';
  const queueClosed = isRestaurant && selectedService?.queueOpen === false;
  const partySize = Number(form.guests) || 1;

  // دالة واحدة تحدّث أي حقل حسب اسمه (name)
  const handleChange = (event: ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => {
    setForm(current => ({ ...current, [event.target.name]: event.target.value }));
  };
  // A new arrival date moves the departure along when it would no longer be after it.
  const changeArrival = (event: ChangeEvent<HTMLInputElement>) => {
    const checkIn = event.target.value;
    setForm(current => ({ ...current, checkIn, checkOut: checkIn && (!current.checkOut || current.checkOut <= checkIn || current.checkOut > addDays(checkIn, MAX_NIGHTS)) ? addDays(checkIn, 1) : current.checkOut }));
  };
  const nights = nightsBetween(form.checkIn, form.checkOut);
  const setParty = (size: number) => setForm(current => ({ ...current, guests: String(Math.min(MAX_PARTY, Math.max(1, size))) }));

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    if (isSubmitting) return;
    if (!selectedService) {
      onMissingService();
      return;
    }
    if (queueClosed) {
      onInvalid(t('queueClosedError'));
      return;
    }
    if (isRestaurant) {
      if (!saudiMobile(form.phone)) {
        onInvalid(t('invalidSaudiPhone'));
        return;
      }
      setIsSubmitting(true);
      try {
        const joined = await onSubmit({
          serviceId: selectedService.id,
          fullName: form.fullName.trim(),
          phone: form.phone.trim(),
          guests: String(partySize),
          notes: form.notes,
          date: '',
        });
        if (joined) setForm(emptyForm);
      } finally {
        setIsSubmitting(false);
      }
      return;
    }
    const today = localISODate();
    const datesValid = isHotel
      ? form.checkIn >= today && form.checkOut > form.checkIn
      : form.date >= today;
    if (!datesValid) {
      onInvalid(t('invalidBookingDates'));
      return;
    }
    setIsSubmitting(true);
    try {
      // Only send the fields that belong to this kind of service: leftover hotel dates
      // from a previous selection would otherwise fail validation or be stored on a tour.
      const submitted = await onSubmit({
        serviceId: selectedService.id,
        fullName: form.fullName.trim(),
        email: form.email.trim() || undefined,
        phone: form.phone.trim(),
        guests: form.guests,
        notes: form.notes,
        date: isHotel ? form.checkIn : form.date,
        checkIn: isHotel ? form.checkIn : undefined,
        checkOut: isHotel ? form.checkOut : undefined,
        roomType: isHotel ? form.roomType : undefined,
        roomPrice: isHotel ? form.roomPrice : undefined,
      });
      if (submitted) setForm(emptyForm);
    } finally {
      setIsSubmitting(false);
    }
  };

  const phoneField = (
    <label className="field">
      <span>{t('phone')}</span>
      <input className="input" type="tel" inputMode="tel" autoComplete="tel" dir="ltr" name="phone" value={form.phone} onChange={handleChange} placeholder="05X XXX XXXX" required />
    </label>
  );
  const notesField = (
    <label className="field">
      <span>{t('notes')}</span>
      <textarea className="input" name="notes" value={form.notes} onChange={handleChange} placeholder={t('notesPlaceholder')} />
    </label>
  );

  return (
    <form ref={ref} id="booking-form" className="booking-form panel reveal" onSubmit={handleSubmit}>
      <div className="booking-form-head">
        <div>
          <Badge>{t('yourRequest')}</Badge>
          <h2>{t('bookingDetails')}</h2>
        </div>
        {onClose && <button type="button" className="booking-form-close" onClick={onClose} aria-label={t('close')} title={t('close')}>✕</button>}
      </div>

      <div className={classNames('selected-service-box', selectedService && 'filled')}>
        <small>{t('selectedService')}</small>
        <strong>
          {selectedService ? `✓ ${pick(selectedService.name, selectedService.nameAr)}` : t('chooseService')}
        </strong>
      </div>

      {isRestaurant ? (
        queueClosed ? (
          <div className="booking-queue-closed" role="status">
            <strong>{t('queueClosedTitle')}</strong>
            <p>{t('queueClosedText')}</p>
          </div>
        ) : (
          <>
            <p className="booking-quick-note">{t('restaurantQuickNote')}</p>
            {phoneField}
            <div className="field">
              <span>{t('partySize')}</span>
              <div className="party-stepper" role="group" aria-label={t('partySize')}>
                <button type="button" onClick={() => setParty(partySize - 1)} disabled={partySize <= 1} aria-label="-">−</button>
                <output aria-live="polite">{partySize === 1 ? t('partyPerson') : t('partyPeople').replace('{count}', String(partySize))}</output>
                <button type="button" onClick={() => setParty(partySize + 1)} disabled={partySize >= MAX_PARTY} aria-label="+">+</button>
              </div>
            </div>
            <label className="field">
              <span>{t('nameOptional')}</span>
              <input className="input" name="fullName" autoComplete="name" value={form.fullName} onChange={handleChange} placeholder={t('fullNamePlaceholder')} />
            </label>
            {notesField}
          </>
        )
      ) : (
        <>
          <label className="field">
            <span>{t('fullName')}</span>
            <input className="input" name="fullName" autoComplete="name" value={form.fullName} onChange={handleChange} placeholder={t('fullNamePlaceholder')} required />
          </label>
          {phoneField}
          <label className="field">
            <span>{t('emailOptional')}</span>
            <input className="input" type="email" autoComplete="email" dir="ltr" name="email" value={form.email} onChange={handleChange} placeholder="name@example.com" />
          </label>

          {isHotel ? (
            <div className="stay-picker">
              <div className="stay-dates">
                <label className={classNames('stay-date', form.checkIn && 'is-set')}>
                  <small>{t('stayArrival')}</small>
                  <strong>{form.checkIn ? dayLabel(form.checkIn, lang) : t('stayPickDate')}</strong>
                  <input type="date" name="checkIn" value={form.checkIn} onChange={changeArrival} min={localISODate()} required aria-label={t('checkIn')} />
                </label>
                <span className={classNames('stay-nights', nights > 0 && 'is-set')} aria-live="polite">{nights > 0 ? nightsPhrase(nights, lang) : '⟷'}</span>
                <label className={classNames('stay-date', form.checkOut && 'is-set')}>
                  <small>{t('stayDeparture')}</small>
                  <strong>{form.checkOut ? dayLabel(form.checkOut, lang) : t('stayPickDate')}</strong>
                  <input type="date" name="checkOut" value={form.checkOut} onChange={handleChange} min={form.checkIn ? addDays(form.checkIn, 1) : localISODate(1)} max={form.checkIn ? addDays(form.checkIn, MAX_NIGHTS) : undefined} required aria-label={t('checkOut')} />
                </label>
              </div>

              <fieldset className="room-options">
                <legend>{t('roomType')}</legend>
                {roomOptions.map(option => (
                  <label key={option.value} className={classNames('room-option', form.roomType === option.value && 'is-selected')}>
                    <input type="radio" name="roomType" value={option.value} checked={form.roomType === option.value} onChange={() => setForm(current => ({ ...current, roomType: option.value, roomPrice: option.price }))} />
                    <span className="room-option-name">{t(option.labelKey)}</span>
                    <span className="room-option-price"><b>{option.price}</b> {t('perNight')}</span>
                  </label>
                ))}
              </fieldset>

              <div className="field">
                <span>{t('guests')}</span>
                <div className="party-stepper" role="group" aria-label={t('guests')}>
                  <button type="button" onClick={() => setForm(current => ({ ...current, guests: String(Math.max(1, partySize - 1)) }))} disabled={partySize <= 1} aria-label="-">−</button>
                  <output aria-live="polite">{peoplePhrase(partySize, lang)}</output>
                  <button type="button" onClick={() => setForm(current => ({ ...current, guests: String(Math.min(MAX_HOTEL_GUESTS, partySize + 1)) }))} disabled={partySize >= MAX_HOTEL_GUESTS} aria-label="+">+</button>
                </div>
              </div>

              <div className={classNames('stay-summary', nights > 0 && 'is-ready')}>
                {nights > 0 ? <>
                  <span>{nightsPhrase(nights, lang)} × {form.roomPrice} {t('currencySar')}</span>
                  <strong>{t('stayTotal')}: {nights * form.roomPrice} {t('currencySar')}</strong>
                  <small>{t('stayTotalNote')}</small>
                </> : <span>{t('stayPickDates')}</span>}
              </div>
            </div>
          ) : (
            <div className="form-row">
              <label className="field">
                <span>{t('date')}</span>
                <input className="input" type="date" name="date" value={form.date} onChange={handleChange} min={localISODate()} required />
              </label>
              <label className="field">
                <span>{t('guests')}</span>
                <select className="input" name="guests" value={Number(form.guests) > 4 ? '4+' : form.guests} onChange={handleChange}>
                  <option value="1">{t('guests1')}</option>
                  <option value="2">{t('guests2')}</option>
                  <option value="3">{t('guests3')}</option>
                  <option value="4+">{t('guests4')}</option>
                </select>
              </label>
            </div>
          )}
          {notesField}
        </>
      )}

      {!queueClosed && (
        <Button type="submit" fullWidth disabled={isSubmitting} aria-busy={isSubmitting}>
          {isRestaurant
            ? (isSubmitting ? t('joiningQueue') : t('joinQueue'))
            : (isSubmitting ? t('sendingBooking') : t('sendBooking'))}
        </Button>
      )}
    </form>
  );
}
