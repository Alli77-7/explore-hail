// تقييم بالنجمة، مثال: ★ 4.9 — والمنشأة بدون تقييم تظهر "جديد" بدل ★ 0
import { useLanguage } from '../../../hooks/useLanguage';
import './Rating.css';

export default function Rating({ value }: { value: number }) {
  const { lang } = useLanguage();
  const rating = Number(value) || 0;
  if (rating <= 0) {
    const label = lang === 'ar' ? 'جديد' : 'New';
    return <span className="rating rating-new" aria-label={label}>{label}</span>;
  }
  return <span className="rating" aria-label={`Rating ${rating} of 5`}>★ {rating}</span>;
}
