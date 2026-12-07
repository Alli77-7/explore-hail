// كرت النتيجة: الحرف الثمودي ومقابله العربي ونسبة الثقة وأقرب حرفين بعده
import { useEffect } from 'react';
import Badge from '../../../components/ui/Badge/Badge';
import { useLanguage } from '../../../hooks/useLanguage';
import { useScrollReveal } from '../../../hooks/useScrollReveal';
import type { LetterCandidate, LetterErrorCode } from '../../../services/inscriptions';
import type { TranslationState } from '../translation.types';
import LetterShape from './LetterShape';

// تحت هذي النسبة ننبّه الزائر إن النتيجة غير مؤكدة
const LOW_CONFIDENCE = 60;

const formatPercent = (value: number) => `${Math.round(value)}%`;

function errorText(code: LetterErrorCode, retryAfter: number, pick: (en: string, ar: string) => string) {
  const minutes = Math.max(1, Math.ceil(retryAfter / 60));
  switch (code) {
    case 'IMAGE_TOO_LARGE':
      return pick('This file is larger than 40 MB. Choose a smaller photo.', 'حجم الملف أكبر من 40 ميجابايت. اختر صورة أصغر.');
    case 'INVALID_IMAGE_TYPE':
      return pick('This file is not an image. Choose a photo.', 'هذا الملف مو صورة. اختر صورة.');
    case 'UNREADABLE_IMAGE':
      return pick('We could not open this image. Try another photo, or a JPG or PNG copy of it.', 'ما قدرنا نفتح هذي الصورة. جرّب صورة ثانية، أو نسخة JPG أو PNG منها.');
    case 'TOO_MANY_PREDICTIONS':
      return pick(`You have sent many images. Try again in about ${minutes} min.`, `أرسلت صوراً كثيرة. حاول مرة ثانية بعد ${minutes} دقيقة تقريباً.`);
    case 'AI_UNAVAILABLE':
      return pick('Letter recognition is not available right now. Please try later.', 'التعرف على الحروف غير متاح الآن. حاول لاحقاً.');
    default:
      return pick('Something went wrong while reading the letter. Please try again.', 'صار خطأ أثناء قراءة الحرف. حاول مرة ثانية.');
  }
}

function Alternative({ letter }: { letter: LetterCandidate }) {
  const { pick } = useLanguage();
  const isNone = letter.id === 'none';
  return (
    <li className="letter-alt">
      <span className="letter-alt-glyph"><LetterShape shape={letter.shape} /></span>
      <span className="letter-alt-name">
        {isNone ? pick('Not a letter', 'ليس حرفاً') : <><b>{letter.arabic}</b> {pick(letter.name_en, letter.name_ar)}</>}
      </span>
      <span className="letter-alt-score">{formatPercent(letter.confidence)}</span>
    </li>
  );
}

interface TranslationResultProps {
  state: TranslationState;
  letterImage?: string; // المربع اللي انرسل للمودل
  onRecrop?: () => void;
}

export default function TranslationResult({ state, letterImage, onRecrop }: TranslationResultProps) {
  const { t, pick } = useLanguage();
  const ref = useScrollReveal<HTMLDivElement>();
  const { status, prediction } = state;
  const isAnalyzing = status === 'analyzing';
  const best = prediction?.best;
  const lowConfidence = Boolean(best && best.confidence < LOW_CONFIDENCE);

  // على الجوال الكرت تحت الصورة: أول ما يبدأ التحليل ننزل له، عشان الزائر يشوف النتيجة بدون ما يدوّرها
  useEffect(() => {
    if (status !== 'analyzing' || !window.matchMedia('(max-width: 900px)').matches) return;
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    ref.current?.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'start' });
  }, [status, ref]);

  return (
    <div ref={ref} className="result-card reveal" aria-live="polite" aria-busy={isAnalyzing}>
      <div className="result-header">
        <span className="result-scan">{t('aiAnalysis')}</span>
        <b className={isAnalyzing ? 'analyzing' : ''}>
          {isAnalyzing ? t('analyzing') : best ? formatPercent(best.confidence) : '—'}
        </b>
      </div>

      <Badge>{pick('One letter at a time', 'حرف واحد في كل مرة')}</Badge>

      {status === 'idle' && (
        <div className="letter-empty">
          <h2>{pick('Which Thamudic letter is this?', 'وش هذا الحرف الثمودي؟')}</h2>
          <p>
            {pick(
              'Upload a photo of a Thamudic inscription and mark one letter. The model shows the matching Arabic letter, how sure it is, and the two closest letters. It knows the 27 letters of the Jubbah chart (ظ is not on it).',
              'ارفع صورة نقش ثمودي وحدد حرفاً واحداً، ويعرض لك المودل الحرف العربي المقابل ونسبة ثقته وأقرب حرفين له. يعرف الـ 27 حرفاً في لوحة حروف جبة (الظاء ليست فيها).',
            )}
          </p>
        </div>
      )}

      {status === 'opening' && (
        <div className="letter-empty loading">
          <h2>{pick('Opening the photo…', 'جاري فتح الصورة…')}</h2>
        </div>
      )}

      {status === 'cropping' && (
        <div className="letter-empty">
          <h2>{pick('Mark the letter', 'حدد الحرف')}</h2>
          <p>
            {pick(
              'Put the square on one letter, then press "Read this letter". A tight square gives the model the clearest view: a letter that fills only a small part of the square is often read wrong.',
              'حط المربع على حرف واحد، واضغط «اقرأ هذا الحرف». كل ما كان المربع أقرب على الحرف كانت القراءة أدق، والحرف الصغير داخل المربع كثير يغلط فيه المودل.',
            )}
          </p>
        </div>
      )}

      {isAnalyzing && (
        <div className="letter-empty loading">
          <h2>{pick('Reading the letter…', 'جاري قراءة الحرف…')}</h2>
        </div>
      )}

      {status === 'error' && state.error && (
        <div className="letter-warning" role="alert">{errorText(state.error, state.retryAfter, pick)}</div>
      )}

      {letterImage && (status === 'analyzing' || status === 'done' || status === 'error') && (
        <figure className="letter-sent">
          <img src={letterImage} alt="" />
          <figcaption>
            {pick(
              'What the model read. If the letter is small in this square, move or resize the square and try again.',
              'هذا اللي قرأه المودل. إذا الحرف صغير داخل المربع، عدّل المربع وجرّب مرة ثانية.',
            )}
          </figcaption>
        </figure>
      )}

      {status === 'done' && prediction && best && (
        <>
          {prediction.is_letter ? (
            <div className="letter-match">
              <span className="letter-glyph"><LetterShape shape={best.shape} /></span>
              <span className="letter-equals" aria-hidden="true">=</span>
              <span className="letter-arabic" lang="ar">{best.arabic}</span>
              <div className="letter-caption">
                <h2>{pick(`${best.name_en} (${best.arabic})`, `${best.name_ar} (${best.arabic})`)}</h2>
                <small>
                  {pick('Transliteration', 'النقحرة')}: <b>{best.translit}</b>
                </small>
              </div>
            </div>
          ) : (
            <div className="letter-empty">
              <h2>{pick('No Thamudic letter found', 'ما لقينا حرفاً ثمودياً')}</h2>
              <p>{pick('Try a closer photo of one letter on the rock.', 'جرّب صورة أقرب لحرف واحد على الصخر.')}</p>
            </div>
          )}

          <div className="confidence-bar" aria-hidden="true">
            <span style={{ width: `${Math.min(100, best.confidence)}%` }} className={lowConfidence ? 'low' : ''} />
          </div>
          <p className="confidence-label">
            {pick('Model confidence', 'ثقة المودل')}: <b>{formatPercent(best.confidence)}</b>
          </p>

          {lowConfidence && (
            <div className="letter-warning" role="alert">
              {pick(
                'Low confidence: the model is not sure. Check the closest letters below, or try a clearer photo of one letter.',
                'الثقة منخفضة: المودل غير متأكد. شف أقرب الحروف تحت، أو جرّب صورة أوضح لحرف واحد.',
              )}
            </div>
          )}

          <div className="result-box">
            <small>{pick('Closest next letters', 'أقرب حرفين بعده')}</small>
            <ul className="letter-alts">
              {prediction.alternatives.map(letter => <Alternative key={letter.id} letter={letter} />)}
            </ul>
          </div>
        </>
      )}

      {onRecrop && (status === 'done' || status === 'error') && (
        <button type="button" className="crop-again" onClick={onRecrop}>
          {pick('Move or resize the square and try again', 'عدّل المربع وجرّب مرة ثانية')}
        </button>
      )}

      <p className="result-note">
        {pick(
          'Reads one letter only; reading whole inscriptions comes later. The model learned from generated images of the Jubbah letter forms (Hail Region Development Authority chart), so treat the result as a guide, not a scholarly reading.',
          'يقرأ حرفاً واحداً فقط، وقراءة النقش كامل مرحلة لاحقة. المودل تعلّم من صور مولّدة لأشكال حروف جبة (لوحة هيئة تطوير منطقة حائل)، فالنتيجة للاسترشاد وليست قراءة علمية موثّقة.',
        )}
      </p>
    </div>
  );
}
