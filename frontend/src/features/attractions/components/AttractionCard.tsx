// كرت معلم واحد: صورة + تصنيف + اسم + تقييم + وصف + سعر
import Badge from '../../../components/ui/Badge/Badge';
import PlaceImage from '../../../components/ui/PlaceImage/PlaceImage';
import Button from '../../../components/ui/Button/Button';
import Card from '../../../components/ui/Card/Card';
import Rating from '../../../components/ui/Rating/Rating';
import { useLanguage } from '../../../hooks/useLanguage';
import type { Attraction } from '../attractions.types';

interface AttractionCardProps {
  attraction: Attraction;
  onViewDetails: (attraction: Attraction) => void;
}

export default function AttractionCard({
  attraction,
  onViewDetails,
}: AttractionCardProps) {
  const { t, pick, lang } = useLanguage();

  const name = pick(
    attraction.name,
    attraction.name_ar ?? attraction.name
  );

  const description = pick(
    attraction.description ?? '',
    attraction.description_ar ?? attraction.description ?? ''
  );

  const imageUrl = attraction.image_url ?? '';

  return (
    <Card className="attraction-card">
      <div className="attraction-card-image">
        <PlaceImage
          src={imageUrl}
          alt={name}
          loading="lazy"
          decoding="async"
        />

        <Badge variant="dark">
          {t(attraction.category)}
        </Badge>
      </div>

      <div className="attraction-card-body">
        <div className="card-top">
          <h3>{name}</h3>

          {attraction.rating !== null && (
            <Rating value={Number(attraction.rating)} />
          )}
        </div>

        <p>{description}</p>

        <div className="attraction-card-meta">
          {attraction.price !== null && (
            <strong>
              {Number(attraction.price) > 0
                ? `${Number(attraction.price)} ${t('sar')}`
                : t('free')}
            </strong>
          )}
        </div>

        <div className="attraction-card-actions">
          <Button
            size="sm"
            onClick={() => onViewDetails(attraction)}
          >
            {t('viewDetails')} {lang === 'ar' ? '←' : '→'}
          </Button>

          {attraction.google_map_url && (
            <Button
              size="sm"
              variant="ghost"
              href={attraction.google_map_url}
            >
              {t('openInMaps')}
            </Button>
          )}
        </div>
      </div>
    </Card>
  );
}
