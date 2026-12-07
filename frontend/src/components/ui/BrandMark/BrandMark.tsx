// شعار استكشف حائل: ملفات SVG الأصلية من التصميم في public/brand (لا تعدّلها هنا، صدّرها من جديد).
// الشعار الأفقي الأبيض (الكتابة العربية والإنجليزية + الرمز) للخلفيات الداكنة: الناف بار، الفوتر، صورة الدخول، ملف الخطة.
import './BrandMark.css';

type LockupProps = { className?: string; label: string };

export function BrandLockup({ className, label }: LockupProps) {
  return (
    <img
      className={className ? `brand-lockup ${className}` : 'brand-lockup'}
      src="/brand/logo-horizontal-light.svg"
      alt={label}
      width={485}
      height={135}
    />
  );
}
