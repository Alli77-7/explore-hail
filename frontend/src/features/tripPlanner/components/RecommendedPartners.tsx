// الجهات المقترحة (فندق + مطعم + محمية) من بيانات الحجز
import { Link } from 'react-router-dom';
import { useEffect, useState } from 'react';
import { useLanguage } from '../../../hooks/useLanguage';
import { useScrollReveal } from '../../../hooks/useScrollReveal';
import { recommendedPartnerIds } from '../planner.data';
import { getServices } from '../../../services/services';
import type { Service } from '../../booking/booking.types';
import PlaceImage from '../../../components/ui/PlaceImage/PlaceImage';

export default function RecommendedPartners() {
  const { t, pick } = useLanguage();
  const ref = useScrollReveal<HTMLElement>();
  const [services, setServices] = useState<Service[]>([]);

  useEffect(() => {
    getServices().then(setServices).catch(error => console.error(error));
  }, []);
  const recommendedPartners = services.filter(service => recommendedPartnerIds.includes(service.id));

  return (
    <aside ref={ref} className="partner-card reveal">
      <h2>{t('tripPartners')}</h2>
      <p className="text-soft">{t('tripPartnersText')}</p>

      <div className="partner-list">
        {recommendedPartners.map(partner => (
          <Link key={partner.id} to={`/booking?service=${encodeURIComponent(partner.id)}`} className="partner-item">
            <PlaceImage src={partner.image} alt="" loading="lazy" />
            <div>
              <h3>{pick(partner.name, partner.nameAr)}</h3>
              <span>{pick(partner.typeLabel, partner.typeLabelAr)}</span>
            </div>
          </Link>
        ))}
      </div>
    </aside>
  );
}
