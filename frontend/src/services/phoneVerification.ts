// Confirms the guest owns their phone with a 4-digit SMS code. The proof (a token) is kept on
// this device, so a returning guest joins the next waiting list without a new code.

export type VerificationErrorCode =
  | 'INVALID_PHONE' | 'RESEND_TOO_SOON' | 'TOO_MANY_CODES' | 'SMS_FAILED'
  | 'WRONG_CODE' | 'CODE_EXPIRED' | 'TOO_MANY_ATTEMPTS' | 'ERROR';

export class VerificationError extends Error {
  constructor(public code: VerificationErrorCode, public detail: { retryAfter?: number; attemptsLeft?: number } = {}) {
    super(code);
  }
}

type StoredProof = { phone: string; token: string; expiresAt: number };
const KEY = 'exploreHailVerifiedPhone';

// 05XXXXXXXX, 5XXXXXXXX, +9665XXXXXXXX, 009665XXXXXXXX (Arabic-Indic digits too) → 5XXXXXXXX, else null.
export function saudiMobile(value: string): string | null {
  const western = value.replace(/[٠-٩]/g, digit => String('٠١٢٣٤٥٦٧٨٩'.indexOf(digit)));
  const match = western.replace(/\D/g, '').match(/^(?:00966|966|0)?(5\d{8})$/);
  return match ? match[1] : null;
}

export const displayPhone = (mobile: string) => `0${mobile.slice(0, 2)} ${mobile.slice(2, 5)} ${mobile.slice(5)}`;

export function getPhoneToken(phone: string): string | null {
  const mobile = saudiMobile(phone);
  try {
    const proof = JSON.parse(localStorage.getItem(KEY) || 'null') as StoredProof | null;
    return proof && proof.phone === mobile && proof.expiresAt > Date.now() ? proof.token : null;
  } catch {
    return null;
  }
}

export function forgetPhoneToken() {
  localStorage.removeItem(KEY);
}

async function post<T>(url: string, body: object): Promise<T> {
  const response = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const data = await response.json().catch(() => null);
  if (!response.ok) throw new VerificationError(data?.code ?? 'ERROR', { retryAfter: data?.retryAfter, attemptsLeft: data?.attemptsLeft });
  return data as T;
}

export const sendVerificationCode = (phone: string) =>
  post<{ resendIn: number; devCode?: string }>('/api/phone/verify/start', { phone });

export async function confirmVerificationCode(phone: string, code: string): Promise<string> {
  const { phoneToken, expiresInDays } = await post<{ phoneToken: string; expiresInDays: number }>('/api/phone/verify/check', { phone, code });
  // Expire a day early so a token never goes stale in the middle of joining.
  const proof: StoredProof = { phone: saudiMobile(phone) ?? '', token: phoneToken, expiresAt: Date.now() + (expiresInDays - 1) * 86400000 };
  localStorage.setItem(KEY, JSON.stringify(proof));
  return phoneToken;
}
