// إعدادات مخطط الرحلات
import type { TranslationKey } from '../../utils/translations';
import type { AttractionCategory } from '../attractions/attractions.types';
import type { Interest, TripPace } from './planner.types';

// خيارات الاهتمامات في النموذج
export const interestOptions: { id: Interest; label: TranslationKey }[] = [
  { id: 'nature', label: 'interestNature' },
  { id: 'history', label: 'interestHistory' },
  { id: 'adventure', label: 'interestAdventure' },
  { id: 'food', label: 'interestFood' },
];

// أقصى مدة للرحلة (نفس حد السيرفر MAX_DAYS في aiPlanner.js)
export const MAX_TRIP_DAYS = 21;

// اختصارات المدة (لو كتب المستخدم مدة في طلبه، طلبه هو اللي يمشي)
export const dayPresets: { days: number; label?: TranslationKey }[] = [
  { days: 2 },
  { days: 3 },
  { days: 7, label: 'oneWeek' },
  { days: 14, label: 'twoWeeks' },
];

// أمثلة يضغط عليها المستخدم عشان يعرف وش يكتب
export const requestExamples: { label: TranslationKey; text: TranslationKey }[] = [
  { label: 'requestExample1Label', text: 'requestExample1' },
  { label: 'requestExample2Label', text: 'requestExample2' },
  { label: 'requestExample3Label', text: 'requestExample3' },
];

// أسباب جاهزة لتغيير الخطة (يختار أكثر من واحد)
export const feedbackOptions: TranslationKey[] = ['fbRelaxed', 'fbNature', 'fbHistory', 'fbFood', 'fbDifferent'];

export const paceLabels: Record<TripPace, TranslationKey> = {
  relaxed: 'paceRelaxed',
  balanced: 'paceBalanced',
  packed: 'pacePacked',
};

// كل اهتمام وش يقابله من تصنيفات المعالم
export const interestCategories: Record<Interest, AttractionCategory[]> = {
  nature: ['natural'],
  history: ['historical', 'cultural'],
  adventure: ['adventure'],
  food: [],
};

// الجهات المقترحة نأخذها من بيانات الحجز نفسها (بدون تكرار البيانات)
export const recommendedPartnerIds = ['millennium', 'flox', 'rumlah'];
