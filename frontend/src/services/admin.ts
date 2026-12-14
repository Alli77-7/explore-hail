
export type AdminProvider = {
  id: number;
  slug: string;
  business_name: string;
  name_ar: string;
  category: string;
  type_label: string;
  type_label_ar: string;
  description: string | null;
  description_ar: string | null;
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
  'Failed to load bookings': 'تعذّر تحميل الحجوزات.',
  'Failed to load the activity log': 'تعذّر تحميل سجل المنصة.',
  'Failed to update booking': 'تعذّر إلغاء الحجز، حاول مرة ثانية.',
  'This booking is no longer active': 'هذا الحجز انتهى أو أُلغي من قبل.',
  'Booking not found': 'الحجز غير موجود، حدّث الصفحة.',
  'Name and description are required in Arabic and English': 'اكتب الاسم والوصف بالعربية والإنجليزية.',
  'Description is required in Arabic and English': 'اكتب وصف المنشأة بالعربية والإنجليزية.',
  'Choose a valid category': 'اختر تصنيفًا صحيحًا.',
  'Price must be zero or more': 'رسوم الدخول لازم تكون صفرًا أو أكثر.',
  'Rating must be between 0 and 5': 'التقييم لازم يكون من 0 إلى 5.',
  'Attraction not found': 'المعلم غير موجود، ربما حُذف. حدّث الصفحة.',
  'Failed to save the attraction': 'تعذّر حفظ المعلم، حاول مرة ثانية.',
  'Failed to delete the attraction': 'تعذّر حذف المعلم، حاول مرة ثانية.',
  'Failed to upload the picture': 'تعذّر رفع الصورة، حاول مرة ثانية.',
  'Password must be 8 to 200 characters': 'كلمة المرور لازم تكون من 8 إلى 200 حرف.',
  'Current password is wrong': 'كلمة المرور الحالية غير صحيحة.',
  'Too many wrong passwords. Try again later.': 'محاولات خاطئة كثيرة، جرّب بعد ربع ساعة.',
  'You cannot delete your own account': 'لا يمكنك حذف حسابك أنت.',
  'Admin account not found': 'حساب المدير غير موجود، ربما حُذف. حدّث الصفحة.',
  'Failed to load admin accounts': 'تعذّر تحميل حسابات الإدارة.',
  'Failed to create admin account': 'تعذّرت إضافة المدير، حاول مرة ثانية.',
  'Failed to change password': 'تعذّر تغيير كلمة المرور، حاول مرة ثانية.',
  'Failed to delete admin account': 'تعذّر حذف المدير، حاول مرة ثانية.',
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
  'Failed to load the photos': 'تعذّر تحميل الصور.',
  'Failed to save the photo': 'تعذّر حفظ التعليم، حاول مرة ثانية.',
  'Failed to delete the photo': 'تعذّر حذف الصورة، حاول مرة ثانية.',
  'Failed to delete the photos': 'تعذّر حذف الصور، حاول مرة ثانية.',
  'Failed to save the setting': 'تعذّر حفظ المدة، حاول مرة ثانية.',
  'Photo not found': 'الصورة غير موجودة، ربما حُذفت. حدّث الصفحة.',
  'Failed to load the chats': 'تعذّر تحميل المحادثات.',
  'Failed to load the chat': 'تعذّر فتح المحادثة.',
  'Failed to delete the chat': 'تعذّر حذف المحادثة، حاول مرة ثانية.',
  'Failed to delete the chats': 'تعذّر حذف المحادثات، حاول مرة ثانية.',
  'Chat not found': 'المحادثة غير موجودة، ربما حُذفت. حدّث الصفحة.',
  'Keep days must be a whole number from 1 to 3650': 'المدة لازم تكون عددًا صحيحًا من 1 إلى 3650 يومًا.',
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

// ───── حسابات الإدارة (backend/src/adminAccounts.js) ─────
export type AdminAccount = { id: number; username: string; fullName: string; isMe: boolean };

// طلب واحد لكل عمليات الحسابات: يرمي AdminRequestError بنص مفهوم إذا فشل
async function accountsRequest<T>(path: string, fallback: string, method = 'GET', payload?: object): Promise<T> {
  const response = await fetch(`/api/admin/accounts${path}`, { method, headers: headers(), body: payload && JSON.stringify(payload) });
  if (!response.ok) throw new AdminRequestError(response.status, await errorMessage(response, fallback));
  return response.json();
}

export const getAdminAccounts = () => accountsRequest<AdminAccount[]>('', 'Failed to load admin accounts');

export const createAdminAccount = (account: { username: string; password: string; fullName: string }) =>
  accountsRequest<AdminAccount>('', 'Failed to create admin account', 'POST', account);

export const changeMyPassword = (currentPassword: string, newPassword: string) =>
  accountsRequest<{ changed: boolean }>('/me/password', 'Failed to change password', 'PATCH', { currentPassword, newPassword });

export const deleteAdminAccount = (id: number) =>
  accountsRequest<{ deleted: boolean }>(`/${id}`, 'Failed to delete admin account', 'DELETE');

// ───── المعالم السياحية (backend/src/adminAttractions.js) ─────
export type AttractionPayload = {
  name: string; nameAr: string; description: string; descriptionAr: string;
  category: string; price: string; rating: string; googleMapsUrl: string;
};

// طلب واحد لكل عمليات المعالم: يرمي AdminRequestError بنص مفهوم إذا فشل
async function attractionsRequest<T>(path: string, fallback: string, options: RequestInit): Promise<T> {
  const response = await fetch(`/api/admin/attractions${path}`, options);
  if (!response.ok) throw new AdminRequestError(response.status, await errorMessage(response, fallback));
  return response.json();
}

export const createAttraction = (attraction: AttractionPayload) =>
  attractionsRequest<{ id: number }>('', 'Failed to save the attraction', { method: 'POST', headers: headers(), body: JSON.stringify(attraction) });

export const updateAttraction = (id: number, attraction: AttractionPayload) =>
  attractionsRequest<{ id: number }>(`/${id}`, 'Failed to save the attraction', { method: 'PATCH', headers: headers(), body: JSON.stringify(attraction) });

export const deleteAttraction = (id: number) =>
  attractionsRequest<{ deleted: boolean }>(`/${id}`, 'Failed to delete the attraction', { method: 'DELETE' });

export const uploadAttractionImage = (id: number, file: File) => {
  const form = new FormData();
  form.append('image', file);
  return attractionsRequest<{ imageUrl: string }>(`/${id}/image`, 'Failed to upload the picture', { method: 'POST', body: form });
};

// ───── الحجوزات (نفس روابط لوحات المنشآت في server.js، والأدمن يرى الكل) ─────
export type BookingStatus = 'pending' | 'confirmed' | 'completed' | 'cancelled' | 'rejected';
export type AdminBooking = {
  id: number; provider_slug: string; business_name: string; name_ar: string | null;
  full_name: string | null; phone: string | null; num_adults: number; status: BookingStatus; notes: string | null;
  booking_date: string | null; check_in_date: string | null; check_out_date: string | null; room_type: string | null;
  queue_position: number | null; source: 'online' | 'walk_in';
};

export async function getAdminBookings(): Promise<AdminBooking[]> {
  const response = await fetch('/api/provider/bookings');
  if (!response.ok) throw new AdminRequestError(response.status, await errorMessage(response, 'Failed to load bookings'));
  return response.json();
}

export async function cancelBooking(id: number) {
  const response = await fetch(`/api/provider/bookings/${id}`, { method: 'PATCH', headers: headers(), body: JSON.stringify({ status: 'cancelled' }) });
  if (!response.ok) throw new AdminRequestError(response.status, await errorMessage(response, 'Failed to update booking'));
  return response.json();
}

// ───── سجل المنصة (backend/src/activityLog.js) ─────
export type ActivityEntry = {
  id: number; actor: string | null; role: 'admin' | 'provider' | null;
  action: string; target: string | null; targetAr: string | null;
  time: number; // بالثواني
};

export async function getActivityLog(): Promise<ActivityEntry[]> {
  const response = await fetch('/api/admin/activity');
  if (!response.ok) throw new AdminRequestError(response.status, await errorMessage(response, 'Failed to load the activity log'));
  return response.json();
}

// ───── الذكاء الاصطناعي (backend/src/aiStats.js) ─────
export type AiRequest = {
  id: number; ok: 0 | 1;
  reason: string | null; // سبب الفشل بكلمة، مثل key أو unreadable
  durationMs: number;
  time: number; // بالثواني
  hasDetails: boolean; // للطلب تفاصيل محفوظة: الصف يفتح عند الضغط عليه
  preview: string | null; // بداية كلام الزائر (سؤاله لأجا أو طلبه للمخطط)
};
export type AiServiceStats = { total: number; failed: number; recent: AiRequest[] };
export type AiStatus = {
  planner: AiServiceStats & { configured: boolean }; // configured: مفتاح المخطط موجود
  reader: AiServiceStats & { reachable: boolean; modelLoaded: boolean }; // فحص مباشر لخدمة قراءة الحروف
  aja: AiServiceStats & { reachable: boolean; model: string | null; mcp: string | null }; // فحص مباشر لخادم أجا
};

export async function getAiStatus(): Promise<AiStatus> {
  const response = await fetch('/api/admin/ai');
  if (!response.ok) throw new AdminRequestError(response.status, await errorMessage(response, 'Failed to load the AI status'));
  return response.json();
}

// ───── صور قارئ الحروف (backend/src/readerPhotos.js) ─────
export type ReaderLetter = { id: string; arabic: string; nameEn: string; nameAr: string; confidence: number };
export type ReaderPhoto = {
  id: number;
  time: number; // بالثواني
  prediction: { isLetter: boolean; best: ReaderLetter; alternatives: ReaderLetter[] };
  wrong: boolean; // علّمها الأدمن «خطأ»
  correctLetter: string | null; // الحرف الصحيح كما كتبه الأدمن
  durationMs: number | null; // مدة القراءة
};
// قراءة فشلت: ما لها صورة محفوظة، وتظهر في نفس القائمة بسببها
export type ReaderFailure = { id: number; reason: string; durationMs: number; time: number };
export type ReaderPhotos = { keepDays: number; total: number; photos: ReaderPhoto[]; failures: ReaderFailure[] };

const readerUrl = '/api/admin/ai/reader';
export const readerPhotoImageUrl = (id: number) => `${readerUrl}/photos/${id}/image`;

async function readerRequest<T>(url: string, init: RequestInit | undefined, fallback: string): Promise<T> {
  const response = await fetch(readerUrl + url, init && { ...init, headers: headers() });
  if (!response.ok) throw new AdminRequestError(response.status, await errorMessage(response, fallback));
  return response.json();
}

export const getReaderPhotos = () => readerRequest<ReaderPhotos>('/photos', undefined, 'Failed to load the photos');

export const markReaderPhoto = (id: number, wrong: boolean, correctLetter = '') =>
  readerRequest<{ wrong: boolean; correctLetter: string | null }>(`/photos/${id}`, { method: 'PATCH', body: JSON.stringify({ wrong, correctLetter }) }, 'Failed to save the photo');

export const deleteReaderPhoto = (id: number) =>
  readerRequest<{ deleted: number }>(`/photos/${id}`, { method: 'DELETE' }, 'Failed to delete the photo');

export const deleteAllReaderPhotos = () =>
  readerRequest<{ deleted: number }>('/photos', { method: 'DELETE' }, 'Failed to delete the photos');

// يحفظ المدة ويحذف فوراً ما فات منها
export const saveReaderKeepDays = (keepDays: number) =>
  readerRequest<{ keepDays: number; deleted: number }>('/settings', { method: 'PUT', body: JSON.stringify({ keepDays }) }, 'Failed to save the setting');

// ───── محادثات أجا (backend/src/ajaChats.js) ─────
export type AjaChat = {
  id: string;
  first: string; // أول رسالة من الزائر
  messages: number;
  time: number; // آخر رسالة، بالثواني
  up: number; // تقييمات 👍
  down: number; // تقييمات 👎
  failed: number; // كم طلب في المحادثة فشل (أجا ما رد)
};
export type AjaChats = { keepDays: number; total: number; chats: AjaChat[] };
export type AjaMessage = {
  id: number; role: 'user' | 'assistant'; content: string; rating: 'up' | 'down' | null; time: number;
  durationMs: number | null; // مدة الرد (على ردّ أجا). فارغة في الرسائل القديمة
  failure: string | null; // سبب فشل الطلب (على سؤال الزائر اللي أجا ما رد عليه)، مثل model_down
};

async function ajaRequest<T>(url: string, init: RequestInit | undefined, fallback: string): Promise<T> {
  const response = await fetch(`/api/admin/ai/aja${url}`, init && { ...init, headers: headers() });
  if (!response.ok) throw new AdminRequestError(response.status, await errorMessage(response, fallback));
  return response.json();
}

export const getAjaChats = () => ajaRequest<AjaChats>('/chats', undefined, 'Failed to load the chats');

export const getAjaChat = (id: string) =>
  ajaRequest<{ messages: AjaMessage[] }>(`/chats/${encodeURIComponent(id)}`, undefined, 'Failed to load the chat').then((result) => result.messages);

export const deleteAjaChat = (id: string) =>
  ajaRequest<{ deleted: number }>(`/chats/${encodeURIComponent(id)}`, { method: 'DELETE' }, 'Failed to delete the chat');

export const deleteAllAjaChats = () => ajaRequest<{ deleted: number }>('/chats', { method: 'DELETE' }, 'Failed to delete the chats');

// يحفظ المدة ويحذف فوراً ما فات منها
export const saveAjaKeepDays = (keepDays: number) =>
  ajaRequest<{ keepDays: number; deleted: number }>('/settings', { method: 'PUT', body: JSON.stringify({ keepDays }) }, 'Failed to save the setting');

// ───── طلبات مخطط الرحلات (backend/src/plannerRequests.js) ─────
export type PlannerRequest = {
  days: number;
  interests: string[];
  request: string; // نص الزائر الحر، وقد يكون فارغ
  lang: 'ar' | 'en';
  feedback: string | null; // ملاحظات الزائر إذا كان الطلب تعديلاً على خطة سابقة
};
type PlannerPlaceName = { name: string; nameAr: string };
export type PlannerPlan = {
  understanding: { travelers: string; tripDays: number; pace: string; interests: string[]; summary: string };
  insights: { quote: string; decision: string }[];
  stay: (PlannerPlaceName & { reason: string }) | null;
  days: { day: number; theme: string; activities: (PlannerPlaceName & { time: string; reason: string })[] }[];
};
export type PlannerRequestDetails = { request: PlannerRequest; plan: PlannerPlan | null }; // plan فارغ إذا فشل الطلب
export type PlannerSettings = { keepDays: number; total: number };

async function plannerRequest<T>(url: string, init: RequestInit | undefined, fallback: string): Promise<T> {
  const response = await fetch(`/api/admin/ai/planner${url}`, init && { ...init, headers: headers() });
  if (!response.ok) throw new AdminRequestError(response.status, await errorMessage(response, fallback));
  return response.json();
}

export const getPlannerRequest = (usageId: number) =>
  plannerRequest<PlannerRequestDetails>(`/requests/${usageId}`, undefined, 'Failed to load the request');

export const deletePlannerRequest = (usageId: number) =>
  plannerRequest<{ deleted: number }>(`/requests/${usageId}`, { method: 'DELETE' }, 'Failed to delete the request');

export const deleteAllPlannerRequests = () =>
  plannerRequest<{ deleted: number }>('/requests', { method: 'DELETE' }, 'Failed to delete the requests');

export const getPlannerSettings = () => plannerRequest<PlannerSettings>('/settings', undefined, 'Failed to load the setting');

// يحفظ المدة ويحذف فوراً ما فات منها
export const savePlannerKeepDays = (keepDays: number) =>
  plannerRequest<{ keepDays: number; deleted: number }>('/settings', { method: 'PUT', body: JSON.stringify({ keepDays }) }, 'Failed to save the setting');
