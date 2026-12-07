// شكل الحرف الثمودي كما في لوحة هيئة تطوير منطقة حائل (حروف جبة)، مرسوم بخطوط بدل الخط الطباعي
import type { LetterShapeData } from '../../../services/inscriptions';

export default function LetterShape({ shape }: { shape: LetterShapeData | null }) {
  if (!shape) return <span aria-hidden="true">–</span>;
  return (
    <svg className="letter-shape" viewBox="-12 -12 124 124" aria-hidden="true" focusable="false">
      {shape.lines && (
        <path d={shape.lines} fill="none" stroke="currentColor" strokeWidth="9" strokeLinecap="round" strokeLinejoin="round" />
      )}
      {shape.dots.map(([x, y, r]) => <circle key={`${x}-${y}`} cx={x} cy={y} r={r} fill="currentColor" />)}
    </svg>
  );
}
