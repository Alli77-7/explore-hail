// تسميات مشتركة بين جدول الصفحة ومستند الـ PDF
import type { TranslationKey } from '../../utils/translations';
import type { ActivityKind } from './planner.types';

export const kindLabels: Record<ActivityKind, TranslationKey> = {
  attraction: 'kindAttraction',
  restaurant: 'kindRestaurant',
  cafe: 'kindCafe',
  lunch: 'kindLunch',
  rest: 'kindRest',
};

// وقت اليوم: يحدد لون النقطة والكلمة اللي تحت الساعة
export function daypart(time: string): { id: string; label: TranslationKey } {
  const hour = Number(time.slice(0, 2));
  if (hour < 12) return { id: 'morning', label: 'daypartMorning' };
  if (hour < 16) return { id: 'noon', label: 'daypartNoon' };
  if (hour < 19) return { id: 'sunset', label: 'daypartSunset' };
  return { id: 'night', label: 'daypartNight' };
}
