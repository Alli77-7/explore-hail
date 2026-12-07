// خطوة القص: الزائر يسحب المربع على الحرف ويكبّره من الزاوية، عشان الحرف يعبّي الصورة اللي يشوفها المودل.
// يقدر يقرّب الصورة (×2 و ×4) عشان يحدد حرف صغير بدقة على شاشة الجوال.
import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import { useLanguage } from '../../../hooks/useLanguage';
import type { CropBox } from '../photo';

interface LetterCropperProps {
  imageUrl: string;
  width: number;
  height: number;
  initialBox: CropBox;
  onConfirm: (box: CropBox) => void;
  onCancel: () => void;
}

// الجزء الظاهر من الصورة، بنقاط الصورة، وبنفس نسبة عرضها لطولها
interface View {
  x: number;
  y: number;
  w: number;
  h: number;
}

const ZOOMS = [1, 2, 4];

interface Drag {
  mode: 'move' | 'resize';
  pointerX: number;
  pointerY: number;
  start: CropBox;
  scale: number; // نقاط الصورة لكل بكسل على الشاشة
}

export default function LetterCropper({ imageUrl, width, height, initialBox, onConfirm, onCancel }: LetterCropperProps) {
  const { pick } = useLanguage();
  const panel = useRef<HTMLDivElement>(null);
  const stage = useRef<HTMLDivElement>(null);
  const drag = useRef<Drag | null>(null);
  const [box, setBox] = useState(initialBox);
  const [zoom, setZoom] = useState(0); // رقم في ZOOMS
  const [view, setView] = useState<View>({ x: 0, y: 0, w: width, h: height });

  const shortSide = Math.min(width, height);
  const minSize = Math.max(16, Math.round(shortSide * 0.05));
  const step = Math.max(2, Math.round(shortSide * 0.02));

  // على الجوال نجيب أداة القص قدام الزائر
  useEffect(() => {
    panel.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }, []);

  // المربع يبقى داخل الجزء الظاهر من الصورة
  const clampIn = (next: CropBox, area: View): CropBox => {
    const size = Math.min(Math.max(next.size, minSize), area.w, area.h);
    return {
      size,
      x: Math.min(Math.max(next.x, area.x), area.x + area.w - size),
      y: Math.min(Math.max(next.y, area.y), area.y + area.h - size),
    };
  };
  const clamp = (next: CropBox) => clampIn(next, view);

  // التكبير والتصغير من النص، عشان المربع يبقى على نفس الحرف
  const resizeAround = (current: CropBox, size: number) => {
    const fitted = Math.min(Math.max(size, minSize), view.w, view.h);
    return clamp({ size: fitted, x: current.x + (current.size - fitted) / 2, y: current.y + (current.size - fitted) / 2 });
  };

  // تقريب الصورة حول المربع: المربع يبقى في النص، ويصغر لو كان أكبر من الجزء الظاهر
  const changeZoom = (level: number) => {
    const factor = ZOOMS[level];
    const w = width / factor;
    const h = height / factor;
    const cx = box.x + box.size / 2;
    const cy = box.y + box.size / 2;
    const next = {
      w,
      h,
      x: Math.min(Math.max(cx - w / 2, 0), width - w),
      y: Math.min(Math.max(cy - h / 2, 0), height - h),
    };
    const size = Math.min(box.size, Math.min(w, h) * 0.8);
    setZoom(level);
    setView(next);
    setBox(clampIn({ size, x: cx - size / 2, y: cy - size / 2 }, next));
  };

  const begin = (event: PointerEvent<HTMLElement>, mode: Drag['mode']) => {
    const element = stage.current;
    if (!element || (event.pointerType === 'mouse' && event.button !== 0)) return;
    event.preventDefault();
    event.stopPropagation();
    const rect = element.getBoundingClientRect();
    const scale = view.w / rect.width;
    let start = box;
    // ضغطة على الصورة خارج المربع: ننقل المربع لمكان الضغطة ونكمل السحب منه
    if (event.currentTarget === element) {
      start = clamp({
        ...box,
        x: view.x + (event.clientX - rect.left) * scale - box.size / 2,
        y: view.y + (event.clientY - rect.top) * scale - box.size / 2,
      });
      setBox(start);
    }
    drag.current = { mode, pointerX: event.clientX, pointerY: event.clientY, start, scale };
    element.setPointerCapture(event.pointerId);
  };

  const move = (event: PointerEvent<HTMLDivElement>) => {
    const current = drag.current;
    if (!current) return;
    const dx = (event.clientX - current.pointerX) * current.scale;
    const dy = (event.clientY - current.pointerY) * current.scale;
    const { start } = current;
    if (current.mode === 'move') {
      setBox(clamp({ ...start, x: start.x + dx, y: start.y + dy }));
    } else {
      // الزاوية تحت يمين، والزاوية المقابلة ثابتة
      const room = Math.min(view.x + view.w - start.x, view.y + view.h - start.y);
      const size = Math.min(Math.max(start.size + Math.max(dx, dy), minSize), room);
      setBox({ ...start, size });
    }
  };

  const end = () => {
    drag.current = null;
  };

  const handleKey = (event: KeyboardEvent<HTMLDivElement>) => {
    const moves: Record<string, [number, number]> = {
      ArrowLeft: [-step, 0],
      ArrowRight: [step, 0],
      ArrowUp: [0, -step],
      ArrowDown: [0, step],
    };
    if (moves[event.key]) {
      const [dx, dy] = moves[event.key];
      setBox(current => clamp({ ...current, x: current.x + dx, y: current.y + dy }));
    } else if (event.key === '+' || event.key === '=') {
      setBox(current => resizeAround(current, current.size + step * 2));
    } else if (event.key === '-') {
      setBox(current => resizeAround(current, current.size - step * 2));
    } else if (event.key === 'Enter') {
      onConfirm(box);
    } else {
      return;
    }
    event.preventDefault();
  };

  const percent = (value: number, total: number) => `${(value / total) * 100}%`;
  const ratio = width / height;

  return (
    <div ref={panel} className="crop-panel">
      <h3>{pick('Put the square on the letter', 'حط المربع على الحرف')}</h3>
      <p>
        {pick(
          'Drag the square onto one letter, then pull its corner so the letter fills most of the square with a little rock around it.',
          'اسحب المربع على حرف واحد، واسحب زاويته عشان الحرف يعبّي أغلب المربع مع شوي من الصخر حوله.',
        )}
      </p>

      <div
        ref={stage}
        className="crop-stage"
        // نفس نسبة الصورة، وما تطول أكثر من الشاشة
        style={{ aspectRatio: `${width} / ${height}`, width: `min(100%, calc(min(60vh, 520px) * ${ratio}))` }}
        onPointerDown={event => begin(event, 'move')}
        onPointerMove={move}
        onPointerUp={end}
        onPointerCancel={end}
      >
        <img
          src={imageUrl}
          alt={pick('Your photo', 'صورتك')}
          draggable={false}
          style={{
            left: percent(-view.x, view.w),
            top: percent(-view.y, view.h),
            width: percent(width, view.w),
            height: percent(height, view.h),
          }}
        />
        <div
          className="crop-box"
          role="slider"
          tabIndex={0}
          aria-label={pick(
            'Letter square. Arrow keys move it, plus and minus resize it, Enter reads the letter.',
            'مربع الحرف. الأسهم تحركه، و + و − تغيّر حجمه، و Enter يقرأ الحرف.',
          )}
          aria-valuenow={Math.round((box.size / shortSide) * 100)}
          aria-valuemin={Math.round((minSize / shortSide) * 100)}
          aria-valuemax={100}
          style={{
            left: percent(box.x - view.x, view.w),
            top: percent(box.y - view.y, view.h),
            width: percent(box.size, view.w),
            height: percent(box.size, view.h),
          }}
          onPointerDown={event => begin(event, 'move')}
          onKeyDown={handleKey}
        >
          <span className="crop-handle" onPointerDown={event => begin(event, 'resize')} />
        </div>
      </div>

      <div className="crop-size">
        <button type="button" onClick={() => changeZoom(zoom + 1)} disabled={zoom === ZOOMS.length - 1}>
          ⊕ <span>{pick('Zoom in', 'قرّب الصورة')}</span>
        </button>
        <button type="button" onClick={() => changeZoom(zoom - 1)} disabled={zoom === 0}>
          ⊖ <span>{pick('Zoom out', 'بعّد الصورة')}</span>
        </button>
      </div>
      <p className="crop-zoom-note" aria-live="polite">
        {zoom > 0
          ? pick(`Photo zoomed ×${ZOOMS[zoom]}`, `الصورة مقرّبة ×${ZOOMS[zoom]}`)
          : pick('Letter small in the photo? Zoom in first.', 'الحرف صغير في الصورة؟ قرّبها أول.')}
      </p>

      <div className="crop-size">
        <button type="button" onClick={() => setBox(current => resizeAround(current, current.size / 1.2))}>
          − <span>{pick('Smaller', 'أصغر')}</span>
        </button>
        <button type="button" onClick={() => setBox(current => resizeAround(current, current.size * 1.2))}>
          + <span>{pick('Bigger', 'أكبر')}</span>
        </button>
      </div>

      <div className="crop-actions">
        <button type="button" className="upload-btn" onClick={() => onConfirm(box)}>
          {pick('Read this letter', 'اقرأ هذا الحرف')}
        </button>
        <button type="button" className="crop-cancel" onClick={onCancel}>
          {pick('Choose another photo', 'اختر صورة ثانية')}
        </button>
      </div>
    </div>
  );
}
