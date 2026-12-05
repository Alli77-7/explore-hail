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

  return (
    <Card
      hoverable={false}
      className={classNames('service-card', isSelected && 'selected', isSelected && 'show')}
      onClick={() => onSelect(service)}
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
        {service.contact && <p dir="ltr" className="service-contact">☎ {service.contact}</p>}
        <div className="service-card-footer">
          <Button size="sm" variant={isSelected ? 'ghost' : 'primary'}>
            {isSelected ? `✓ ${t('selected')}` : `${t('selectService')} ${lang === 'ar' ? '←' : '→'}`}
          </Button>
        </div>
      </div>
    </Card>
  );
}
