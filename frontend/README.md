# الواجهة (Frontend)

موقع Explore Hail مبني بـ **React + Vite + TypeScript**. يجيب بياناته (المعالم، الخدمات، الحجوزات) من الباك اند عن طريق `/api`.

## التشغيل

من مجلد المشروع الرئيسي: `npm run dev` يشغّل الواجهة والباك اند مع بعض (انظر [README](../README.md)).
داخل هذا المجلد بس:

```bash
npm run dev      # http://localhost:5173
npm run build    # فحص TypeScript وبناء نسخة النشر في dist
```

## هيكل `src/`

```text
main.tsx            نقطة البداية
app/                App (التصميم العام)، router (الروابط)، providers (اللغة + الثيم)
components/layout/  Navbar، Footer، PageHeader، BackToTop
components/ui/      Button، Badge، Card، Modal، Toast، Rating، PlaceImage ...
features/           كل صفحة في مجلد: الصفحة + components + الأنواع + css
contexts/ hooks/    اللغة (عربي/إنجليزي) والثيم (ليلي/نهاري)
services/           طلبات الـ API لكل ميزة
utils/              translations.ts (نصوص الواجهة) وأدوات صغيرة
styles/             variables.css (الألوان) و globals و animations و responsive
assets/images/      صور ثابتة تستوردها الواجهة (الخلفية، صور القوائم، مثال النقش)
```

| الصفحة | المسار | المجلد |
|---|---|---|
| الرئيسية | `/` | `features/home` |
| المعالم | `/attractions` | `features/attractions` |
| الخدمات والحجز | `/booking` | `features/booking` |
| متابعة الحجز | `/booking-status` | `features/bookingStatus` |
| قراءة النقوش | `/translation` | `features/translation` |
| مخطط الرحلات | `/trip-planner` | `features/tripPlanner` |
| تسجيل الدخول | `/login` | `features/auth` |
| لوحة المشرف | `/dashboard/...` | `features/dashboard` |
| طابور المطعم / لوحة الفندق | `/restaurant-queue`، `/hotel-dashboard` | `features/restaurant`، `features/hotel` |
| أجا (المساعد) | في كل الصفحات | `features/aja` + `agent-aja/screen` |

## وين البيانات؟

- **المعالم والخدمات:** في قاعدة البيانات، وتتعدّل من لوحة المشرف. بيانات البداية في `backend/src/data/` وصورها في `backend/uploads/`.
- **نصوص الواجهة بالعربي والإنجليزي:** `src/utils/translations.ts`.
- **الشعارات والأيقونات:** `public/brand/`.

## اللغة والثيم

- داخل أي مكوّن: `const { t, pick } = useLanguage();`
  - `t('heroTitle')` نص من ملف الترجمات.
  - `pick(item.name, item.nameAr)` يختار حسب اللغة.
- الثيم يحط `data-theme="dark"` على `<html>`، والألوان كلها من `styles/variables.css`.

## الصور

مصادر صور المعالم وحقوقها في `backend/uploads/attractions-img/ATTRIBUTIONS.md`.
