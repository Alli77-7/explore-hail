// يرسل صورة حرف ثمودي للباك إند (POST /api/inscriptions/predict) ويرجّع نتيجة المودل
// شكل الحرف في مربع 100 × 100: مسار SVG للخطوط، والنقاط [x, y, نصف القطر]
export interface LetterShapeData {
  lines: string;
  dots: [number, number, number][];
}

export interface LetterCandidate {
  id: string;
  shape: LetterShapeData | null; // null = "ليس حرفاً"
  arabic: string;
  translit: string;
  name_en: string;
  name_ar: string;
  confidence: number; // %
}

export interface LetterPrediction {
  is_letter: boolean;
  best: LetterCandidate;
  alternatives: LetterCandidate[];
}

export const MAX_LETTER_IMAGE_BYTES = 5 * 1024 * 1024;
export const LETTER_IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/bmp'];

export type LetterErrorCode =
  | 'IMAGE_TOO_LARGE'
  | 'INVALID_IMAGE_TYPE'
  | 'UNREADABLE_IMAGE'
  | 'TOO_MANY_PREDICTIONS'
  | 'AI_UNAVAILABLE'
  | 'FAILED';

export class LetterError extends Error {
  constructor(public code: LetterErrorCode, public retryAfter = 0) {
    super(code);
  }
}

export async function predictLetter(file: File): Promise<LetterPrediction> {
  // نفس فحوصات الباك إند، عشان الزائر يعرف المشكلة بدون ما يرفع الصورة
  if (!LETTER_IMAGE_TYPES.includes(file.type)) throw new LetterError('INVALID_IMAGE_TYPE');
  if (file.size > MAX_LETTER_IMAGE_BYTES) throw new LetterError('IMAGE_TOO_LARGE');

  const form = new FormData();
  form.append('image', file);

  let response: Response;
  try {
    response = await fetch('/api/inscriptions/predict', { method: 'POST', body: form });
  } catch {
    throw new LetterError('AI_UNAVAILABLE');
  }

  const body = await response.json().catch(() => null);
  if (response.ok && body?.prediction) return body.prediction as LetterPrediction;

  const known: LetterErrorCode[] = ['IMAGE_TOO_LARGE', 'INVALID_IMAGE_TYPE', 'UNREADABLE_IMAGE', 'TOO_MANY_PREDICTIONS', 'AI_UNAVAILABLE'];
  const code = known.includes(body?.code) ? (body.code as LetterErrorCode) : 'FAILED';
  throw new LetterError(code, Number(body?.retryAfter) || 0);
}
