// كرت النتيجة: الحرف الثمودي ومقابله العربي ونسبة الثقة وأقرب حرفين بعده
import Badge from '../../../components/ui/Badge/Badge';
import { useLanguage } from '../../../hooks/useLanguage';
import { useScrollReveal } from '../../../hooks/useScrollReveal';
import type { LetterCandidate, LetterErrorCode } from '../../../services/inscriptions';
import type { TranslationState } from '../translation.types';

// تحت هذي النسبة ننبّه الزائر إن النتيجة غير مؤكدة
const LOW_CONFIDENCE = 60;

const formatPercent = (value: number) => `${Math.round(value)}%`;

function errorText(code: LetterErrorCode, retryAfter: number, pick: (en: string, ar: string) => string) {
  const minutes = Math.max(1, Math.ceil(retryAfter / 60));
  switch (code) {
    case 'IMAGE_TOO_LARGE':
      return pick('The image is larger than 5 MB. Choose a smaller photo.', 'حجم الصورة أكبر من 5 ميجابايت. اختر صورة أصغر.');
    case 'INVALID_IMAGE_TYPE':
      return pick('Only JPG, PNG, WEBP and BMP images are supported.', 'الصيغ المدعومة: JPG و PNG و WEBP و BMP فقط.');
    case 'UNREADABLE_IMAGE':
      return pick('We could not read this image. Try another photo.', 'ما قدرنا نقرأ هذي الصورة. جرّب صورة ثانية.');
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
      <span className="letter-alt-glyph thamudic" aria-hidden="true">{letter.glyph || '–'}</span>
      <span className="letter-alt-name">
        {isNone ? pick('Not a letter', 'ليس حرفاً') : <><b>{letter.arabic}</b> {pick(letter.name_en, letter.name_ar)}</>}
      </span>
      <span className="letter-alt-score">{formatPercent(letter.confidence)}</span>
    </li>
  );
}

export default function TranslationResult({ state }: { state: TranslationState }) {
  const { t, pick } = useLanguage();
  const ref = useScrollReveal<HTMLDivElement>();
  const { status, prediction } = state;
  const isAnalyzing = status === 'analyzing';
  const best = prediction?.best;
  const lowConfidence = Boolean(best && best.confidence < LOW_CONFIDENCE);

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
              'Upload a close photo of a single letter from a Thamudic inscription. The model shows the matching Arabic letter, how sure it is, and the two closest letters.',
              'ارفع صورة قريبة لحرف واحد من نقش ثمودي، ويعرض لك المودل الحرف العربي المقابل ونسبة ثقته وأقرب حرفين له.',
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

      {status === 'done' && prediction && best && (
        <>
          {prediction.is_letter ? (
            <div className="letter-match">
              <span className="letter-glyph thamudic" aria-hidden="true">{best.glyph}</span>
              <span className="letter-equals" aria-hidden="true">=</span>
              <span className="letter-arabic" lang="ar">{best.arabic}</span>
              <div className="letter-caption">
                <h2>{pick(`${best.name_en} (${best.arabic})`, `${best.name_ar} (${best.arabic})`)}</h2>
                <small>
                  {pick('Transliteration', 'النقحرة')}: <b>{best.translit}</b> · {best.codepoint}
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

      <p className="result-note">
        {pick(
          'Reads one letter only; reading whole inscriptions comes later. The model learned mostly from generated letter images, so treat the result as a guide, not a scholarly reading.',
          'يقرأ حرفاً واحداً فقط، وقراءة النقش كامل مرحلة لاحقة. المودل تعلّم غالباً من صور حروف مولّدة، فالنتيجة للاسترشاد وليست قراءة علمية موثّقة.',
        )}
      </p>
    </div>
  );
}
