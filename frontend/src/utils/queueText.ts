// Counted phrases ("2 groups", "شخصين", "15 دقيقة", "3 أيام"), with Arabic number agreement.
import type { Language } from '../types';

export function groupsWord(count: number, lang: Language) {
  if (lang === 'en') return count === 1 ? 'group' : 'groups';
  if (count === 1) return 'مجموعة';
  if (count === 2) return 'مجموعتين';
  return count <= 10 ? 'مجموعات' : 'مجموعة';
}

export function peoplePhrase(count: number, lang: Language) {
  if (lang === 'en') return `${count} ${count === 1 ? 'person' : 'people'}`;
  if (count === 1) return 'شخص واحد';
  if (count === 2) return 'شخصين';
  return count <= 10 ? `${count} أشخاص` : `${count} شخص`;
}

// Rounded up to 5 minutes: an estimate shouldn't look more precise than it is.
export function waitPhrase(minutes: number, lang: Language) {
  const rounded = Math.max(5, Math.ceil(minutes / 5) * 5);
  if (lang === 'en') return `${rounded} min`;
  return rounded <= 10 ? `${rounded} دقائق` : `${rounded} دقيقة`;
}

export function daysPhrase(count: number, lang: Language) {
  if (lang === 'en') return `${count} ${count === 1 ? 'day' : 'days'}`;
  if (count === 1) return 'يوم واحد';
  if (count === 2) return 'يومين';
  return count <= 10 ? `${count} أيام` : `${count} يوم`;
}

// Hotel guests on the staff pages.
export function guestsPhrase(count: number, lang: Language) {
  if (lang === 'en') return `${count} ${count === 1 ? 'guest' : 'guests'}`;
  if (count === 1) return 'نزيل واحد';
  if (count === 2) return 'نزيلين';
  return count <= 10 ? `${count} نزلاء` : `${count} نزيل`;
}

export function nightsPhrase(count: number, lang: Language) {
  if (lang === 'en') return `${count} ${count === 1 ? 'night' : 'nights'}`;
  if (count === 1) return 'ليلة واحدة';
  if (count === 2) return 'ليلتين';
  return count <= 10 ? `${count} ليالٍ` : `${count} ليلة`;
}
