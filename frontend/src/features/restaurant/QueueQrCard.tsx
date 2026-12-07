// The restaurant's door sign: a QR code guests scan to join the waiting list on their phone,
// with no app. Staff can print it as a poster or copy the link.
import { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { useLanguage } from '../../hooks/useLanguage';

const escapeHtml = (text: string) => text.replace(/[&<>"']/g, char => `&#${char.charCodeAt(0)};`);

// QR بتصحيح أخطاء عالي (H يتحمل تغطية حتى 30%)، وأيقونة الشعار في نصه تغطي 20% من العرض فقط فيبقى يُقرأ
const brandedQr = async (link: string) => {
  const size = 720;
  const qr = new Image();
  qr.src = await QRCode.toDataURL(link, { width: size, margin: 1, errorCorrectionLevel: 'H', color: { dark: '#1e1b18', light: '#ffffff' } });
  const icon = new Image();
  icon.src = '/brand/app-icon-rounded.svg';
  await Promise.all([qr.decode(), icon.decode()]);
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const g = canvas.getContext('2d');
  if (!g) return qr.src;
  g.drawImage(qr, 0, 0, size, size);
  const logo = size * 0.2;
  const pad = size * 0.02;
  const at = (size - logo) / 2;
  g.fillStyle = '#ffffff';
  g.beginPath();
  g.roundRect(at - pad, at - pad, logo + pad * 2, logo + pad * 2, logo * 0.26);
  g.fill();
  g.drawImage(icon, at, at, logo, logo);
  return canvas.toDataURL('image/png');
};

export default function QueueQrCard({ slug, name, onClose }: { slug: string; name: string; onClose: () => void }) {
  const { lang, pick } = useLanguage();
  const link = `${window.location.origin}/booking?service=${encodeURIComponent(slug)}`;
  const [image, setImage] = useState('');
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    brandedQr(link)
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
    page.document.write(`<!DOCTYPE html><html lang="${lang}" dir="${lang === 'ar' ? 'rtl' : 'ltr'}"><head><meta charset="utf-8"><title>${escapeHtml(name)}</title>
      <style>
        @page { size: A4; margin: 0; }
        body { margin: 0; font-family: Cairo, Tahoma, sans-serif; color: #1e1b18; }
        .sign { box-sizing: border-box; height: 100vh; padding: 48px 40px; display: flex; flex-direction: column; align-items: center; justify-content: center; text-align: center; gap: 18px; }
        .brand { width: auto; height: 84px; margin-bottom: 6px; }
        h1 { margin: 0; font-size: 44px; }
        h2 { margin: 0; font-size: 30px; font-weight: 800; }
        .qr { width: 62%; max-width: 420px; padding: 18px; border: 6px solid #b5532f; border-radius: 28px; }
        ol { margin: 0; padding: 0; list-style: none; display: grid; gap: 10px; font-size: 21px; font-weight: 700; }
        .small { color: #555; font-size: 15px; direction: ltr; }
      </style></head><body><div class="sign">
        <img class="brand" src="${window.location.origin}/brand/logo-horizontal-dark.svg" alt="${pick('Explore Hail', 'استكشف حائل')}">
        <h1>${escapeHtml(name)}</h1>
        <h2>${pick('Scan the code to join the waiting list', 'امسح الرمز وانضم لقائمة الانتظار')}</h2>
        <img class="qr" src="${image}" alt="">
        <ol><li>${pick('1. Scan the code with your phone camera', '١. امسح الرمز بكاميرا جوالك')}</li><li>${pick('2. Enter your number and party size', '٢. اكتب رقمك وعدد الأشخاص')}</li><li>${pick("3. Relax, we'll alert you when it's your turn", '٣. انتظر براحتك، وبننبهك لما يجي دورك')}</li></ol>
        <p>${pick('No app, no sign-up', 'بدون تطبيق وبدون تسجيل')}</p>
        <p class="small">${escapeHtml(link)}</p>
      </div><script>window.onload = () => { window.print(); };</script></body></html>`);
    page.document.close();
  };

  return (
    <section className="queue-qr panel" aria-label={pick('Waiting list QR code', 'رمز QR لقائمة الانتظار')}>
      <div className="queue-qr-code">
        {image ? <img src={image} alt={pick(`QR code for ${name}'s waiting list`, `رمز QR لقائمة انتظار ${name}`)} /> : <span className="queue-qr-loading" />}
      </div>
      <div className="queue-qr-text">
        <strong>{pick('Join-the-queue code', 'رمز الانضمام للطابور')}</strong>
        <p>{pick('Print it and put it at the door or on the tables. Guests scan it with their phone camera, enter their number, see their place right away with no app, and get an alert when you call them.', 'اطبعه وحطه عند الباب أو على الطاولات. الزائر يمسحه بكاميرا جواله، ويكتب رقمه، ويشوف دوره مباشرة بدون تطبيق، ويوصله تنبيه لما تناديه.')}</p>
        <code dir="ltr">{link}</code>
        <div className="queue-qr-actions">
          <button type="button" className="btn btn-primary btn-sm" onClick={print} disabled={!image}>🖨 {pick('Print the sign', 'طباعة اللوحة')}</button>
          <button type="button" className="btn btn-ghost btn-sm" onClick={copy}>{copied ? `✓ ${pick('Copied', 'تم النسخ')}` : pick('Copy link', 'نسخ الرابط')}</button>
          <button type="button" className="btn btn-ghost btn-sm" onClick={onClose}>{pick('Close', 'إغلاق')}</button>
        </div>
      </div>
    </section>
  );
}
