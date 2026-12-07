// صفحة ترجمة النقوش الثمودية: الزائر يرفع صورة، يحط المربع على حرف واحد، والمودل (ResNet-18) يتعرف عليه
import { useEffect, useRef, useState } from 'react';
import PageHeader from '../../components/layout/PageHeader/PageHeader';
import { useLanguage } from '../../hooks/useLanguage';
import { LetterError, predictLetter } from '../../services/inscriptions';
import sampleInscription from '../../assets/images/translation/sample-inscription.jpg';
import ImageUploader from './components/ImageUploader';
import LetterCropper from './components/LetterCropper';
import TranslationResult from './components/TranslationResult';
import TranslationSteps from './components/TranslationSteps';
import { MAX_PHOTO_BYTES, cropPhoto, loadPhoto, startBox, type CropBox, type Photo } from './photo';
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
  // الصورة المفتوحة ومكان المربع، عشان الزائر يقدر يرجع يعدّل المربع بعد النتيجة
  const [photo, setPhoto] = useState<Photo | null>(null);
  const [box, setBox] = useState<CropBox | null>(null);
  // رقم آخر طلب: لو رفع الزائر صورة ثانية قبل ما ترجع الأولى، نتجاهل نتيجة الأولى
  const latestRequest = useRef(0);
  // روابط الصور اللي سويناها في المتصفح، نحررها من الذاكرة لما ما نحتاجها
  const photoUrl = useRef('');
  const cropUrl = useRef('');

  const release = (url: { current: string }) => {
    if (url.current) URL.revokeObjectURL(url.current);
    url.current = '';
  };

  useEffect(() => () => {
    release(photoUrl);
    release(cropUrl);
  }, []);

  const fail = (error: unknown) => {
    const failure = error instanceof LetterError ? error : new LetterError('FAILED');
    setState(current => ({ ...current, status: 'error', error: failure.code, retryAfter: failure.retryAfter }));
  };

  const handleUpload = async (file: File) => {
    const request = ++latestRequest.current;
    release(photoUrl);
    release(cropUrl);
    setPhoto(null);
    setBox(null);
    setState({ ...EMPTY, imageName: file.name, status: 'opening' });

    // الصورة ما تنرفع كاملة، فحجمها ما يهم إلا لو كانت ضخمة تثقل الجوال
    if (file.type && !file.type.startsWith('image/')) return fail(new LetterError('INVALID_IMAGE_TYPE'));
    if (file.size > MAX_PHOTO_BYTES) return fail(new LetterError('IMAGE_TOO_LARGE'));

    try {
      const opened = await loadPhoto(file);
      if (request !== latestRequest.current) return URL.revokeObjectURL(opened.url);
      photoUrl.current = opened.url;
      setPhoto(opened);
      setBox(startBox(opened));
      setState(current => ({ ...current, status: 'cropping', imageUrl: opened.url }));
    } catch {
      if (request === latestRequest.current) fail(new LetterError('UNREADABLE_IMAGE'));
    }
  };

  const handleCrop = async (chosen: CropBox) => {
    if (!photo) return;
    const request = ++latestRequest.current;
    setBox(chosen);
    try {
      const letter = await cropPhoto(photo, chosen);
      if (request !== latestRequest.current) return;
      release(cropUrl);
      cropUrl.current = URL.createObjectURL(letter);
      // المعاينة تعرض المربع اللي انرسل، يعني نفس اللي شافه المودل
      setState(current => ({ ...current, status: 'analyzing', imageUrl: cropUrl.current, prediction: null, error: null }));

      const prediction = await predictLetter(letter);
      if (request !== latestRequest.current) return;
      setState(current => ({ ...current, status: 'done', prediction }));
    } catch (error) {
      if (request === latestRequest.current) fail(error);
    }
  };

  const handleRecrop = () => {
    if (!photo) return;
    ++latestRequest.current;
    setState(current => ({ ...current, status: 'cropping', imageUrl: photo.url, prediction: null, error: null }));
  };

  const handleCancel = () => {
    ++latestRequest.current;
    release(photoUrl);
    release(cropUrl);
    setPhoto(null);
    setBox(null);
    setState(EMPTY);
  };

  return (
    <div className="container page-container translation-page">
      <PageHeader eyebrow={t('translationEyebrow')} title={t('translationTitle')} text={t('translationText')} />

      <TranslationSteps />

      <div className="translation-layout">
        {state.status === 'cropping' && photo && box ? (
          <LetterCropper
            key={photo.url}
            imageUrl={photo.url}
            width={photo.width}
            height={photo.height}
            initialBox={box}
            onConfirm={handleCrop}
            onCancel={handleCancel}
          />
        ) : (
          <ImageUploader
            imageUrl={state.imageUrl}
            imageName={state.imageName}
            onUpload={handleUpload}
            opening={state.status === 'opening'}
          />
        )}
        <TranslationResult
          state={state}
          letterImage={photo ? state.imageUrl : undefined}
          onRecrop={photo ? handleRecrop : undefined}
        />
      </div>
    </div>
  );
}
