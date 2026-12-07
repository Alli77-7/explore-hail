import type { LetterErrorCode, LetterPrediction } from '../../services/inscriptions';

// حالة التحليل: idle = ما فيه صورة مرفوعة، opening = نفتح الصورة في المتصفح، cropping = الزائر يحدد مربع الحرف، analyzing = جاري التحليل، done = النتيجة جاهزة، error = فشل
export type AnalysisStatus = 'idle' | 'opening' | 'cropping' | 'analyzing' | 'done' | 'error';

export interface TranslationState {
  imageUrl: string;
  imageName: string;
  status: AnalysisStatus;
  prediction: LetterPrediction | null;
  error: LetterErrorCode | null;
  retryAfter: number; // ثواني، لما يوصل الزائر للحد
}
