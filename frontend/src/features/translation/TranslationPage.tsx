// صفحة ترجمة النقوش الثمودية: الزائر يرفع صورة حرف واحد، والمودل (ResNet-18) يتعرف عليه
import { useEffect, useRef, useState } from 'react';
import PageHeader from '../../components/layout/PageHeader/PageHeader';
import { useLanguage } from '../../hooks/useLanguage';
import { LetterError, predictLetter } from '../../services/inscriptions';
import sampleInscription from '../../assets/images/translation/sample-inscription.jpg';
import ImageUploader from './components/ImageUploader';
import TranslationResult from './components/TranslationResult';
import TranslationSteps from './components/TranslationSteps';
import type { TranslationState } from './translation.types';
import './translation.css';

const EMPTY: TranslationState = {
  imageUrl: sampleInscription,
  imageName: 'Sample Thamudic inscription',
  status: 'idle',
  prediction: null,
  error: null,
  retryAfter: 0,
};

export default function TranslationPage() {
  const { t } = useLanguage();
  const [state, setState] = useState<TranslationState>(EMPTY);
  // رقم آخر طلب: لو رفع الزائر صورة ثانية قبل ما ترجع الأولى، نتجاهل نتيجة الأولى
  const latestRequest = useRef(0);
  const imageUrl = useRef('');

  // نحرر رابط آخر صورة من الذاكرة لما يطلع الزائر من الصفحة
  useEffect(() => () => {
    if (imageUrl.current) URL.revokeObjectURL(imageUrl.current);
  }, []);

  const handleUpload = async (file: File) => {
    if (imageUrl.current) URL.revokeObjectURL(imageUrl.current);
    imageUrl.current = URL.createObjectURL(file);
    const request = ++latestRequest.current;
    setState({ ...EMPTY, imageUrl: imageUrl.current, imageName: file.name, status: 'analyzing' });

    try {
      const prediction = await predictLetter(file);
      if (request !== latestRequest.current) return;
      setState(current => ({ ...current, status: 'done', prediction }));
    } catch (error) {
      if (request !== latestRequest.current) return;
      const failure = error instanceof LetterError ? error : new LetterError('FAILED');
      setState(current => ({ ...current, status: 'error', error: failure.code, retryAfter: failure.retryAfter }));
    }
  };

  return (
    <div className="container page-container translation-page">
      <PageHeader eyebrow={t('translationEyebrow')} title={t('translationTitle')} text={t('translationText')} />

      <TranslationSteps />

      <div className="translation-layout">
        <ImageUploader imageUrl={state.imageUrl} imageName={state.imageName} onUpload={handleUpload} />
        <TranslationResult state={state} />
      </div>
    </div>
  );
}
