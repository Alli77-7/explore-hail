import { getToken } from './auth';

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
  email: string;
  full_name: string | null;
  price_range: string;
  price_range_ar: string;
  image_url: string;
};

const headers = () => ({ Authorization: `Bearer ${getToken() || ''}`, 'Content-Type': 'application/json' });

async function errorMessage(response: Response, fallback: string) {
  const raw = await response.text();
  try { return JSON.parse(raw)?.error || fallback; }
  catch { return raw.includes('<!DOCTYPE') ? 'تعذر الوصول إلى خادم المنصة. أعد المحاولة بعد لحظات.' : fallback; }
}

export async function getAdminProviders(): Promise<AdminProvider[]> {
  const response = await fetch('/api/admin/providers', { headers: headers() });
  if (!response.ok) throw new Error('Failed to load providers');
  return response.json();
}

export async function createAdminProvider(payload: Record<string, string>) {
  const response = await fetch('/api/admin/providers', { method: 'POST', headers: headers(), body: JSON.stringify(payload) });
  if (!response.ok) throw new Error(await errorMessage(response, 'Failed to create provider'));
  return response.json();
}

export async function linkAdminProviderAccount(sourceProviderId: number, targetProviderId: number) {
  const response = await fetch(`/api/admin/providers/${sourceProviderId}/link-to/${targetProviderId}`, { method: 'POST', headers: headers() });
  if (!response.ok) throw new Error(await errorMessage(response, 'Failed to link provider account'));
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
    headers: { Authorization: `Bearer ${getToken() || ''}` },
    body: (() => { const data = new FormData(); data.append('image', file); return data; })(),
  });
  const body = await response.json().catch(() => null);
  if (!response.ok) throw new Error(body?.error ?? 'Failed to upload provider image');
  return body;
}

export async function syncAdminRatings(): Promise<{ synced: number; skipped?: boolean; reason?: string; errors?: Array<{ provider: string; error: string }> }> {
  const response = await fetch('/api/booking/ratings/sync', { method: 'POST', headers: headers() });
  const body = await response.json().catch(() => null);
  if (!response.ok) throw new Error(body?.error || 'Failed to sync ratings');
  return body;
}
