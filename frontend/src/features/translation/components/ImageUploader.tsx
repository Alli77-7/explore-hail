// مربع رفع صورة النقش (ضغط أو سحب وإفلات) مع معاينة الصورة
import { useState, type ChangeEvent } from 'react';
import Badge from '../../../components/ui/Badge/Badge';
import { useLanguage } from '../../../hooks/useLanguage';
import { useScrollReveal } from '../../../hooks/useScrollReveal';
import { classNames } from '../../../utils/helpers';

interface ImageUploaderProps {
  imageUrl: string;
  imageName: string;
  onUpload: (file: File) => void;
  opening?: boolean; // الصورة المختارة قاعدة تنفتح في المتصفح
}

export default function ImageUploader({ imageUrl, imageName, onUpload, opening = false }: ImageUploaderProps) {
  const { t, pick } = useLanguage();
  const ref = useScrollReveal<HTMLDivElement>();
  const [dragging, setDragging] = useState(false);

  const handleChange = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    // نفرّغ الاختيار، عشان لو اختار نفس الصورة مرة ثانية تنرسل من جديد
    event.target.value = '';
    if (file) onUpload(file);
  };

  return (
    <div
      ref={ref}
      className={classNames('upload-box', 'reveal', dragging && 'dragging')}
      onDragEnter={() => setDragging(true)}
      onDragLeave={() => setDragging(false)}
      onDrop={() => setDragging(false)}
    >
      {/* الـ input شفاف ويغطي المربع كامل، فأي ضغطة أو سحب صورة يفتح الاختيار */}
      <input type="file" accept="image/*" onChange={handleChange} aria-label={t('uploadTitle')} />

      <div className="upload-icon">⌑</div>
      <Badge>{t('yourInscription')}</Badge>
      <h3>{t('uploadTitle')}</h3>
      <p>{t('uploadText')}</p>
      <span className="upload-btn">{t('chooseImage')}</span>
      {opening ? (
        <div className="upload-opening" role="status">
          <span className="upload-spinner" aria-hidden="true" />
          {pick('Opening the photo…', 'جاري فتح الصورة…')}
        </div>
      ) : (
        <img src={imageUrl} alt={imageName} />
      )}
    </div>
  );
}
