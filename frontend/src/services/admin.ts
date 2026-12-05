
export type AdminProvider = {
  id: number;
  slug: string;
  business_name: string;
  name_ar: string;
  category: string;
  type_label: string;
  type_label_ar: string;
  contact_info: string;
  location: string;
  location_ar: string;
  username: string | null;
  email: string | null;
  full_name: string | null;
  price_range: string;
  price_range_ar: string;
  image_url: string;
  google_place_id: string | null;
  google_maps_url: string | null;
  google_rating_count: number | null;
};

const headers = () => ({ 'Content-Type': 'application/json' });

export class AdminRequestError extends Error {
  constructor(public status: number, message: string) { super(message); }
}

// The API answers in English; the admin page shows Arabic when the site is in Arabic.
const arabicErrors: Record<string, string> = {
  'Establishment already has an account': 'هذه المنشأة لها حساب دخول بالفعل.',
  'Username must be 3-40 English letters, numbers, dot, dash or underscore': 'اسم المستخدم من 3 إلى 40 حرفًا: حروف إنجليزية صغيرة أو أرقام أو . - _ فقط، بدون مسافات.',
  'GOOGLE_MAPS_API_KEY is not configured': 'مفتاح قوقل ماب غير مضبوط في السيرفر. أضف GOOGLE_MAPS_API_KEY في ملف backend/.env ثم أعد تشغيل السيرفر.',
  'Google Maps found no place for this establishment': 'ما لقينا المنشأة في قوقل ماب. ألصق رابطها من قوقل ماب في «تعديل» ثم اضغط «اربط» مرة ثانية.',
  'Google Maps could not be reached': 'تعذر الوصول لقوقل ماب الحين، جرّب بعد شوي.',
  'Failed to link Google Maps': 'تعذر الربط بقوقل ماب، حاول مرة ثانية.',
  'Paste a Google Maps link (https://maps.app.goo.gl/... or https://www.google.com/maps/...)': 'الرابط لازم يكون من قوقل ماب، مثل https://maps.app.goo.gl/... (من زر «مشاركة» في قوقل ماب).',
  'Username already exists': 'اسم المستخدم مستخدم من قبل، اختر اسمًا آخر.',
  'Username and password (8+ characters) are required': 'اكتب اسم المستخدم وكلمة مرور من 8 أحرف على الأقل.',
  'Password must be at least 8 characters': 'كلمة المرور لازم تكون 8 أحرف على الأقل.',
  'Business name and valid category are required': 'اكتب اسم المنشأة واختر نوعها.',
  'Business name, Arabic name, and valid category are required': 'اكتب اسم المنشأة بالعربية والإنجليزية واختر نوعها.',
  'Invalid establishment to link': 'المنشأة المختارة غير صالحة للربط.',
  'Establishment not found': 'المنشأة غير موجودة، ربما حُذفت. حدّث الصفحة.',
  'Provider not found': 'المنشأة غير موجودة، ربما حُذفت. حدّث الصفحة.',
  'An image is required': 'اختر صورة أولًا.',
  'Image must be 5 MB or smaller': 'حجم الصورة لازم يكون 5 ميجابايت أو أقل.',
  'Only JPG, PNG, and WEBP images are supported': 'الصور المقبولة: JPG أو PNG أو WEBP.',
  'Failed to save provider image': 'تعذّر حفظ الصورة، حاول مرة ثانية.',
  'Failed to create provider': 'تعذّر إنشاء المنشأة، حاول مرة ثانية.',
  'Failed to create service': 'تعذّر إضافة المنشأة، حاول مرة ثانية.',
  'Failed to update provider': 'تعذّر حفظ التعديلات، حاول مرة ثانية.',
  'Failed to delete provider': 'تعذّر حذف المنشأة، حاول مرة ثانية.',
  'Failed to load providers': 'تعذّر تحميل المنشآت.',
  'Failed to upload provider image': 'تعذّر رفع الصورة، حاول مرة ثانية.',
};
// A few server messages read better reworded for the person using the page.
const friendlyEnglish: Record<string, string> = {
  'GOOGLE_MAPS_API_KEY is not configured': 'The Google Maps key is not set on the server. Add GOOGLE_MAPS_API_KEY to backend/.env and restart the server.',
  'Google Maps found no place for this establishment': 'Google Maps could not find this place. Paste its Google Maps link under "Edit", then press "Link" again.',
};
const pageIsArabic = () => document.documentElement.lang === 'ar';
const inArabic = (message: string) => (pageIsArabic() ? arabicErrors[message] : friendlyEnglish[message]) ?? message;

async function errorMessage(response: Response, fallback: string) {
  const raw = await response.text();
  try { return inArabic(JSON.parse(raw)?.error || fallback); }
  catch { return raw.includes('<!DOCTYPE') ? (pageIsArabic() ? 'تعذر الوصول إلى خادم المنصة. أعد المحاولة بعد لحظات.' : 'Could not reach the server. Try again in a moment.') : inArabic(fallback); }
}

export async function getAdminProviders(): Promise<AdminProvider[]> {
  const response = await fetch('/api/admin/providers', { headers: headers() });
  if (!response.ok) throw new AdminRequestError(response.status, await errorMessage(response, 'Failed to load providers'));
  return response.json();
}

export async function createAdminProvider(payload: Record<string, string>) {
  const response = await fetch('/api/admin/providers', { method: 'POST', headers: headers(), body: JSON.stringify(payload) });
  if (!response.ok) throw new Error(await errorMessage(response, 'Failed to create provider'));
  return response.json();
}

export async function createAdminService(payload: Record<string, string>) {
  const response = await fetch('/api/admin/services', { method: 'POST', headers: headers(), body: JSON.stringify(payload) });
  if (!response.ok) throw new Error(await errorMessage(response, 'Failed to create service'));
  return response.json();
}

export async function updateAdminProvider(providerId: number, payload: Record<string, string>) {
  const response = await fetch(`/api/admin/providers/${providerId}`, {
    method: 'PATCH',
    headers: headers(),
    body: JSON.stringify(payload),
  });
  if (!response.ok) throw new Error(await errorMessage(response, 'Failed to update provider'));
  return response.json();
}

export async function deleteAdminProvider(providerId: number) {
  const response = await fetch(`/api/admin/providers/${providerId}`, {
    method: 'DELETE',
    headers: headers(),
  });
  if (!response.ok) throw new Error(await errorMessage(response, 'Failed to delete provider'));
  return response.json();
}

export async function uploadProviderImage(providerId: number, file: File): Promise<{ imageUrl: string }> {
  const response = await fetch(`/api/admin/providers/${providerId}/image`, {
    method: 'POST',
    body: (() => { const data = new FormData(); data.append('image', file); return data; })(),
  });
  const body = await response.json().catch(() => null);
  if (!response.ok) throw new Error(inArabic(body?.error ?? 'Failed to upload provider image'));
  return body;
}

export async function linkProviderToGoogle(providerId: number): Promise<{ linked: boolean; rating: number | null; count: number | null }> {
  const response = await fetch(`/api/admin/providers/${providerId}/google-link`, { method: 'POST', headers: headers() });
  if (!response.ok) throw new Error(await errorMessage(response, 'Failed to link Google Maps'));
  return response.json();
}

export async function syncAdminRatings(): Promise<{ synced: number; skipped?: boolean; reason?: string; errors?: Array<{ provider: string; error: string }> }> {
  const response = await fetch('/api/booking/ratings/sync', { method: 'POST', headers: headers() });
  const body = await response.json().catch(() => null);
  if (!response.ok) throw new Error(inArabic(body?.error || 'Failed to sync ratings'));
  return body;
}
