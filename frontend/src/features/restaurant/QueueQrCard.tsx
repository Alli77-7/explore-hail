// The restaurant's door sign: a QR code guests scan to join the waiting list on their phone,
// with no app. Staff can print it as a poster or copy the link.
import { useEffect, useState } from 'react';
import QRCode from 'qrcode';

const escapeHtml = (text: string) => text.replace(/[&<>"']/g, char => `&#${char.charCodeAt(0)};`);

export default function QueueQrCard({ slug, name, onClose }: { slug: string; name: string; onClose: () => void }) {
  const link = `${window.location.origin}/booking?service=${encodeURIComponent(slug)}`;
  const [image, setImage] = useState('');
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    QRCode.toDataURL(link, { width: 720, margin: 1, errorCorrectionLevel: 'M', color: { dark: '#101827', light: '#ffffff' } })
      .then(setImage)
      .catch(() => setImage(''));
  }, [link]);

  const copy = async () => {
    await navigator.clipboard?.writeText(link).catch(() => undefined);
    setCopied(true);
    window.setTimeout(() => setCopied(false), 2000);
  };

  // A clean A4 page with only the sign on it.
  const print = () => {
    const page = window.open('', '_blank', 'width=720,height=960');
    if (!page) return;
    page.document.write(`<!DOCTYPE html><html lang="ar" dir="rtl"><head><meta charset="utf-8"><title>${escapeHtml(name)}</title>
      <style>
        @page { size: A4; margin: 0; }
        body { margin: 0; font-family: Cairo, Tahoma, sans-serif; color: #101827; }
        .sign { box-sizing: border-box; height: 100vh; padding: 48px 40px; display: flex; flex-direction: column; align-items: center; justify-content: center; text-align: center; gap: 18px; }
        .eyebrow { padding: 6px 16px; border-radius: 99px; background: #101827; color: #f2c76d; font-weight: 800; letter-spacing: .5px; }
        h1 { margin: 0; font-size: 44px; }
        h2 { margin: 0; font-size: 30px; font-weight: 800; }
        img { width: 62%; max-width: 420px; padding: 18px; border: 6px solid #d7a642; border-radius: 28px; }
        ol { margin: 0; padding: 0; list-style: none; display: grid; gap: 10px; font-size: 21px; font-weight: 700; }
        .small { color: #555; font-size: 15px; direction: ltr; }
      </style></head><body><div class="sign">
        <span class="eyebrow">استكشف حائل</span>
        <h1>${escapeHtml(name)}</h1>
        <h2>امسح الرمز وانضم لقائمة الانتظار</h2>
        <img src="${image}" alt="">
        <ol><li>١. امسح الرمز بكاميرا جوالك</li><li>٢. اكتب رقمك وعدد الأشخاص</li><li>٣. انتظر براحتك، وبننبهك لما يجي دورك</li></ol>
        <p>بدون تطبيق وبدون تسجيل</p>
        <p class="small">${escapeHtml(link)}</p>
      </div><script>window.onload = () => { window.print(); };</script></body></html>`);
    page.document.close();
  };

  return (
    <section className="queue-qr panel" aria-label="رمز QR لقائمة الانتظار">
      <div className="queue-qr-code">
        {image ? <img src={image} alt={`رمز QR لقائمة انتظار ${name}`} /> : <span className="queue-qr-loading" />}
      </div>
      <div className="queue-qr-text">
        <strong>رمز الانضمام للطابور</strong>
        <p>اطبعه وحطه عند الباب أو على الطاولات. الزائر يمسحه بكاميرا جواله، ويكتب رقمه، ويشوف دوره مباشرة بدون تطبيق، ويوصله تنبيه لما تناديه.</p>
        <code dir="ltr">{link}</code>
        <div className="queue-qr-actions">
          <button type="button" className="btn btn-primary btn-sm" onClick={print} disabled={!image}>🖨 طباعة اللوحة</button>
          <button type="button" className="btn btn-ghost btn-sm" onClick={copy}>{copied ? '✓ تم النسخ' : 'نسخ الرابط'}</button>
          <button type="button" className="btn btn-ghost btn-sm" onClick={onClose}>إغلاق</button>
        </div>
      </div>
    </section>
  );
}
