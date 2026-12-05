export type UserRole = 'admin' | 'provider' | 'restaurant' | 'hotel';
export type AuthUser = { id: number; fullName: string; role: UserRole; providerId: string | null; providerName: string | null; providerNameEn?: string | null };
// The session itself is an HttpOnly cookie set by the server, which page scripts can't read.
// Only the signed-in user's name and role are kept here, to draw the right pages; the server
// checks the cookie on every request and answers 401 when the session is over.
const USER_KEY = 'exploreHailUser';
const OLD_TOKEN_KEY = 'exploreHailToken';
localStorage.removeItem(OLD_TOKEN_KEY);
export function isAuthenticated() { return Boolean(getCurrentUser()); }
export function getCurrentUser(): AuthUser | null { try { return JSON.parse(localStorage.getItem(USER_KEY) || 'null') as AuthUser | null; } catch { return null; } }
export function getCurrentRole(): UserRole | null { return getCurrentUser()?.role || null; }
// Cafe, tour and car providers (role "provider") share the generic bookings queue with restaurants.
export function homePathForRole(role: UserRole | null) {
  if (role === 'admin') return '/dashboard';
  if (role === 'hotel') return '/hotel-dashboard';
  if (role === 'restaurant') return '/restaurant-queue';
  if (role === 'provider') return '/provider-bookings';
  return '/login';
}
export function getCurrentProviderId() { return getCurrentUser()?.providerId || null; }
// The establishment's name in the page language (Arabic name first in Arabic, English name otherwise).
export function getCurrentProviderName() {
  const user = getCurrentUser();
  const name = document.documentElement.lang === 'ar' ? user?.providerName || user?.providerNameEn : user?.providerNameEn || user?.providerName;
  return name || 'Explore Hail';
}
// Why a sign-in failed, so the page can say what to do about it.
export class SignInError extends Error {
  constructor(public reason: 'invalid' | 'locked' | 'unavailable', public retryAfter?: number) { super(reason); }
}

export async function signIn(username: string, password: string): Promise<UserRole> {
  const response = await fetch('/api/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username, password }) })
    .catch(() => { throw new SignInError('unavailable'); });
  if (!response.ok) {
    const body = await response.json().catch(() => null);
    if (response.status === 401 || response.status === 400) throw new SignInError('invalid');
    if (response.status === 429) throw new SignInError('locked', body?.retryAfter);
    throw new SignInError('unavailable');
  }
  const data = await response.json() as { user: AuthUser };
  localStorage.setItem(USER_KEY, JSON.stringify(data.user));
  return data.user.role;
}
export function signOut() {
  localStorage.removeItem(USER_KEY);
  fetch('/api/auth/logout', { method: 'POST' }).catch(() => undefined);
}
