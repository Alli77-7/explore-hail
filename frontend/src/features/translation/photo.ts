// تجهيز صورة الزائر في المتصفح قبل الرفع: نفتحها ونصغّرها، والزائر يحدد مربع الحرف، ونرسل المربع فقط.
// كذا صور الجوال الكبيرة (50 ميجابكسل) ما تنرفض بحد 5 ميجابايت، والحرف يعبّي الصورة اللي يشوفها المودل.

// أكبر ملف نقبل نفتحه في المتصفح (الصورة نفسها ما تنرفع كاملة)
export const MAX_PHOTO_BYTES = 40 * 1024 * 1024;
// أطول ضلع للنسخة اللي نعرضها للقص: تكفي لحرف صغير في الصورة وتخفف الذاكرة على الجوال
const MAX_SIDE = 2000;
// حجم المربع اللي ينرسل للمودل (المودل نفسه يشتغل على 160)
const OUTPUT_SIDE = 384;

export interface CropBox {
  x: number;
  y: number;
  size: number; // كلها بنقاط الصورة المصغّرة
}

export interface Photo {
  canvas: HTMLCanvasElement;
  url: string;
  width: number;
  height: number;
}

type Decoded = ImageBitmap | HTMLImageElement;

async function decode(file: File): Promise<Decoded> {
  if ('createImageBitmap' in window) {
    try {
      // from-image: صورة الجوال تنعدل حسب اتجاه التصوير المحفوظ فيها
      return await createImageBitmap(file, { imageOrientation: 'from-image' });
    } catch {
      // بعض المتصفحات تفتح صيغ (مثل HEIC في سفاري) عن طريق <img> فقط
    }
  }
  const url = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    return image;
  } finally {
    URL.revokeObjectURL(url);
  }
}

function toBlob(canvas: HTMLCanvasElement, quality: number) {
  return new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(blob => (blob ? resolve(blob) : reject(new Error('toBlob failed'))), 'image/jpeg', quality);
  });
}

export async function loadPhoto(file: File): Promise<Photo> {
  const source = await decode(file);
  const sourceWidth = source instanceof HTMLImageElement ? source.naturalWidth : source.width;
  const sourceHeight = source instanceof HTMLImageElement ? source.naturalHeight : source.height;
  if (!sourceWidth || !sourceHeight) throw new Error('empty image');

  const scale = Math.min(1, MAX_SIDE / Math.max(sourceWidth, sourceHeight));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(sourceWidth * scale));
  canvas.height = Math.max(1, Math.round(sourceHeight * scale));
  const context = canvas.getContext('2d');
  if (!context) throw new Error('no canvas');
  context.drawImage(source, 0, 0, canvas.width, canvas.height);
  if ('close' in source) source.close();

  const blob = await toBlob(canvas, 0.9);
  return { canvas, url: URL.createObjectURL(blob), width: canvas.width, height: canvas.height };
}

// المربع اللي يطلع أول ما تنفتح الصورة: في النص وبحجم 60% من أقصر ضلع
export function startBox(photo: Photo): CropBox {
  const size = Math.round(Math.min(photo.width, photo.height) * 0.6);
  return { x: Math.round((photo.width - size) / 2), y: Math.round((photo.height - size) / 2), size };
}

export async function cropPhoto(photo: Photo, box: CropBox): Promise<File> {
  const side = Math.min(OUTPUT_SIDE, Math.round(box.size));
  const canvas = document.createElement('canvas');
  canvas.width = side;
  canvas.height = side;
  const context = canvas.getContext('2d');
  if (!context) throw new Error('no canvas');
  context.imageSmoothingQuality = 'high';
  context.drawImage(photo.canvas, box.x, box.y, box.size, box.size, 0, 0, side, side);
  const blob = await toBlob(canvas, 0.92);
  return new File([blob], 'letter.jpg', { type: 'image/jpeg' });
}
