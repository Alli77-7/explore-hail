// كرت مقدم خدمة. الضغط على الكرت أو الزر يختار الخدمة
import Button from '../../../components/ui/Button/Button';
import Card from '../../../components/ui/Card/Card';
import Rating from '../../../components/ui/Rating/Rating';
import { useLanguage } from '../../../hooks/useLanguage';
import { classNames } from '../../../utils/helpers';
import type { Service } from '../booking.types';
import PlaceImage from '../../../components/ui/PlaceImage/PlaceImage';

interface ServiceCardProps {
  service: Service;
  isSelected: boolean;
  onSelect: (service: Service) => void;
}

export default function ServiceCard({ service, isSelected, onSelect }: ServiceCardProps) {
  const { t, pick, lang } = useLanguage();
  const name = pick(service.name, service.nameAr);
  // Cafes are walk-in places: shown here so visitors find them, without a booking button.
  const bookable = service.type !== 'cafe';

  return (
    <Card
      hoverable={false}
      className={classNames('service-card', isSelected && 'selected', isSelected && 'show', !bookable && 'is-walk-in')}
      onClick={bookable ? () => onSelect(service) : undefined}
    >
      <PlaceImage src={service.image} alt={name} loading="lazy" decoding="async" />
      <div>
        <div className="card-top">
          <h3>{name}</h3>
          <div className="service-rating"><Rating value={service.rating} />{service.googleRatingCount ? <small>({service.googleRatingCount})</small> : null}</div>
        </div>
        <p>{pick(service.typeLabel, service.typeLabelAr)}</p>
        {service.type === 'restaurant' && service.queueOpen !== undefined && (
          <span className={classNames('service-queue', service.queueOpen && (service.waiting ?? 0) > 0 ? 'is-open' : 'is-free')}>
            {!service.queueOpen ? t('queueNoWait') : (service.waiting ?? 0) > 0 ? t('queueWaiting').replace('{count}', String(service.waiting)) : t('queueOpenEmpty')}
          </span>
        )}
        {pick(service.location, service.locationAr) && <p>⌖ {pick(service.location, service.locationAr)}</p>}
        {service.googleMapsUrl && <a className="service-map-link" href={service.googleMapsUrl} target="_blank" rel="noopener noreferrer" onClick={event => event.stopPropagation()}>📍 {t('openInMaps')}</a>}
        {/* Only hotels show a phone number; other places are booked or joined through the site. */}
        {service.type === 'hotel' && service.contact && <a href={`tel:${service.contact}`} dir="ltr" className="service-contact" onClick={event => event.stopPropagation()}>☎ {service.contact}</a>}
        <div className="service-card-footer">
          {bookable ? (
            <Button size="sm" variant={isSelected ? 'ghost' : 'primary'}>
              {isSelected ? `✓ ${t('selected')}` : `${t('selectService')} ${lang === 'ar' ? '←' : '→'}`}
            </Button>
          ) : (
            <span className="service-walk-in">{t('walkInNoBooking')}</span>
          )}
        </div>
      </div>
    </Card>
  );
}
