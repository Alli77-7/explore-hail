import type { Attraction } from '../attractions/attractions.types';
import { getAttractions } from '../../services/attractions';
import { getServices } from '../../services/services';
import type { Service } from '../booking/booking.types';
import { interestCategories } from './planner.data';
import type {
  PlanActivity,
  PlanDay,
  TripPreferences,
} from './planner.types';

type ResolvedPlace = Omit<PlanActivity, 'time' | 'reason'>;

export function resolvePlace(
  placeId: string,
  attractions: Attraction[],
  services: Service[] = []
): ResolvedPlace | null {
  if (placeId === 'local-lunch') {
    return {
      kind: 'lunch',
      title: 'Local lunch',
      titleAr: 'غداء محلي',
    };
  }

  if (placeId === 'free-time') {
    return {
      kind: 'rest',
      title: 'Free time to rest',
      titleAr: 'وقت حر للراحة',
    };
  }

  const attraction = attractions.find(
    place => String(place.id) === placeId || place.slug === placeId
  );

  if (attraction) {
    return {
      kind: 'attraction',
      title: attraction.name,
      titleAr: attraction.name_ar ?? attraction.name,
      image: attraction.image_url
        ? attraction.image_url
        : undefined,
      mapsUrl: attraction.google_map_url ?? undefined,
    };
  }

  const service = services.find(
    item => item.id === placeId
  );

  if (
    service &&
    (service.type === 'restaurant' || service.type === 'cafe')
  ) {
    return {
      kind: service.type,
      title: service.name,
      titleAr: service.nameAr,
      image: service.image,
    };
  }

  return null;
}

// نقدّم بداية القائمة، عشان "غيّر الخطة" يطلع ترتيب أماكن مختلف
function rotate<T>(items: T[], steps: number): T[] {
  if (items.length === 0) return items;
  const start = steps % items.length;
  return [...items.slice(start), ...items.slice(0, start)];
}

export async function buildItinerary({
  interests,
  days,
}: TripPreferences, variant = 0): Promise<PlanDay[]> {
  const [attractions, services] = await Promise.all([getAttractions(), getServices()]);
  if (attractions.length === 0) return [];

  const categories = interests.flatMap(
    interest => interestCategories[interest]
  );

  let places = attractions.filter(
    place => categories.includes(place.category)
  );

  if (places.length < 2) {
    places = attractions;
  }

  places = rotate(places, variant * 3);

  const restaurants = rotate(services.filter(
    service => service.type === 'restaurant'
  ), variant);

  const cafes = rotate(services.filter(
    service => service.type === 'cafe'
  ), variant);

  const lovesFood = interests.includes('food');

  const plan: PlanDay[] = [];

  for (let day = 1; day <= days; day++) {
    const index = day - 1;

    const ids: string[] = [
      String(places[(index * 2) % places.length].id),

      lovesFood && restaurants.length > 0
        ? restaurants[index % restaurants.length].id
        : 'local-lunch',

      String(
        places[(index * 2 + 1) % places.length].id
      ),

      cafes.length > 0 ? cafes[index % cafes.length].id : 'free-time',
    ];

    const times = [
      '09:00',
      '13:00',
      '17:00',
      '20:00',
    ];

    plan.push({
      day,
      activities: ids.flatMap((id, i) => {
        const place = resolvePlace(
          id,
          attractions,
          services
        );

        return place
          ? [{ ...place, placeId: id, time: times[i] }]
          : [];
      }),
    });
  }

  return plan;
}
