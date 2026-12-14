// سجل الزوار (الجهة الأمامية): الموقع يرسل للسيرفر أي صفحة أو مكان يفتحه الزائر.
// الزائر يُعرف برقم عشوائي يولده المتصفح ويحفظه عنده (لا حساب ولا بيانات شخصية).
// السيرفر يقرر ما يُحفظ (backend/src/visitorLog.js)، وفشل الإرسال لا يظهر للزائر أبداً.
const VISITOR_KEY = 'exploreHailVisitor';

function visitorId(): string | null {
  try {
    let id = localStorage.getItem(VISITOR_KEY);
    if (!id) {
      id = crypto.randomUUID();
      localStorage.setItem(VISITOR_KEY, id);
    }
    return id;
  } catch {
    return null; // التخزين ممنوع في المتصفح: لا نسجل
  }
}

// تُضاف لطلبات الحجز حتى يسجل السيرفر الحجز باسم نفس الزائر
export function visitorHeaders(): Record<string, string> {
  const id = visitorId();
  return id ? { 'X-Visitor-Id': id } : {};
}

// آخر حدث أُرسل: نفس الحدث مرتين خلال ثانيتين (مثلاً رسم الصفحة مرتين في وضع التطوير) يُحسب مرة واحدة
let last = { key: '', at: 0 };

// kind: page (target = مسار الصفحة) أو place (target = attraction:<رقم> أو service:<معرّف>)
export function logVisit(kind: 'page' | 'place', target: string): void {
  const visitor = visitorId();
  const key = `${kind} ${target}`;
  if (!visitor || (key === last.key && Date.now() - last.at < 2000)) return;
  last = { key, at: Date.now() };
  fetch('/api/visit', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ visitor, kind, target }),
    keepalive: true,
  }).catch(() => {});
}
