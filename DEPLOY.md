# نشر Explore Hail على سيرفر ودومين

الإعداد هذا يشغّل الموقع كامل على سيرفر واحد (VPS) عن طريق Docker:

| الخدمة | وش تسوي | مفتوحة للإنترنت؟ |
|---|---|---|
| `web` | Caddy: يعرض الواجهة (React)، يحوّل `/api` و`/uploads` للباك إند، ويجيب شهادة HTTPS تلقائيًا | نعم (80 و443) |
| `backend` | Node.js / Express | لا |
| `ai` | خدمة التعرف على الحروف الثمودية (FastAPI + PyTorch) | لا |
| `db` | MySQL 8.4 | لا |

الملفات: `docker-compose.yml`، `deploy/Caddyfile`، `backend/Dockerfile`، `frontend/Dockerfile`، `ai/Dockerfile`، `.env.production.example`.

---

## 1) السيرفر المطلوب

- **أقل شي:** 2 vCPU و**4GB رام** و40GB تخزين، بنظام Ubuntu 24.04. موديل PyTorch وMySQL مع بعض يحتاجون تقريبًا 1.5 إلى 2GB رام.
- **أمثلة:**
  - Hetzner CX22: حوالي 5 يورو بالشهر، وهو أرخص خيار، بس سيرفراته في أوروبا.
  - Oracle Cloud (جدة أو الرياض)، أو Google Cloud (الدمام): أقرب للسعودية، والبيانات تبقى داخل المملكة.
- نفس الملفات تشتغل على أي VPS فيه Docker.

## 2) الدومين (DNS)

من لوحة الدومين (Cloudflare أو Namecheap أو غيرها) أضف سجلين:

| النوع | الاسم | القيمة |
|---|---|---|
| A | `@` | عنوان IP حق السيرفر |
| A | `www` | عنوان IP حق السيرفر |

> لو الدومين في Cloudflare: خلّ السحابة **رمادية (DNS only)** وقت الإعداد الأول عشان يطلع Caddy الشهادة. بعدها تقدر تشغّلها وتختار SSL mode = **Full (strict)**.

## 3) تجهيز السيرفر (مرة وحدة)

```bash
# Docker
curl -fsSL https://get.docker.com | sh

# الجدار الناري: SSH و HTTP و HTTPS فقط
ufw allow OpenSSH && ufw allow 80 && ufw allow 443 && ufw --force enable
```

## 4) سحب المشروع وتعبئة الأسرار

```bash
git clone https://github.com/<حسابك>/explore-hail.git
cd explore-hail
cp .env.production.example .env
nano .env
```

عبّي في `.env`:

| المتغير | إلزامي؟ | من وين تجيبه |
|---|---|---|
| `DOMAIN` | ✅ | الدومين حقك بدون `https://` وبدون `www` |
| `MYSQL_ROOT_PASSWORD`, `MYSQL_PASSWORD` | ✅ | `openssl rand -base64 32` |
| `JWT_SECRET` | ✅ | `openssl rand -base64 48` |
| `SEED_ADMIN_PASSWORD` وباقي `SEED_*` | يفضَّل | كلمات مرور الحسابات (8 أحرف أو أكثر). لو تركتها فاضية تنطبع كلمة عشوائية مرة وحدة |
| `EMAIL_PROVIDER` + المفتاح حقه | لإيميلات الحجز | Resend أو Mailgun أو SendPulse، و`EMAIL_FROM` لازم يكون على دومين موثّق عندهم |
| `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` | للإشعارات | `npx web-push generate-vapid-keys` (شغّلها مرة وحدة على جهازك) |
| `AI_API_KEY` | اختياري | للمخطط الذكي (Groq) |
| `GOOGLE_MAPS_API_KEY` | اختياري | تقييمات Google |

باقي المتغيرات (`NODE_ENV` و`DB_*` و`AI_SERVICE_URL` و`TRUST_PROXY` و`PUBLIC_SITE_URL` و`CORS_ORIGINS`) يضبطها `docker-compose.yml` بنفسه.

> 🔒 ملف `.env` ممنوع من Git عن طريق `.gitignore`، فلا تنسخه لأي مكان ثاني. الملف اللي ينرفع للمستودع هو `.env.production.example` بس، وهو بدون قيم.

## 5) التشغيل

```bash
docker compose up -d --build
docker compose logs -f        # راقب لين يطلع: Server running و Model loaded
```

- أول تشغيل ينشئ قاعدة البيانات من `database/schema.sql` ويحمّل المعالم من `database/update_seed_data.sql`.
- Caddy يطلع شهادة HTTPS خلال دقيقة تقريبًا.

## 6) إنشاء الحسابات (مرة وحدة)

```bash
docker compose exec backend npm run seed
```

لو ما عبّيت كلمات المرور في `SEED_*`، احفظ الكلمات اللي تنطبع الحين لأنها ما تنعرض مرة ثانية.

## 7) تأكد إن كل شي شغّال

- افتح `https://yourdomain.com` وتأكد إن القفل 🔒 ظاهر.
- افتح `https://yourdomain.com/api/attractions` ولازم يرجّع JSON.
- جرّب صفحة الترجمة الثمودية، وسجّل دخول بحساب `admin`.

---

## التحديث بعد أي تعديل

```bash
git pull
docker compose up -d --build
```

الصور المرفوعة (volume اسمه `uploads`) وقاعدة البيانات (`db-data`) ما تنمسح مع إعادة البناء.

## النسخ الاحتياطي

```bash
# قاعدة البيانات
docker compose exec db sh -c 'mysqldump -uroot -p"$MYSQL_ROOT_PASSWORD" explore_hail' > backup-$(date +%F).sql
```

انسخ الملف خارج السيرفر. ويفضَّل كمان تفعّل الـ snapshots من لوحة مزوّد السيرفر.

## ملاحظات

- **أوامر `docker compose down -v` تمسح قاعدة البيانات والصور.** لا تستخدم `-v` إلا إذا تبي تبدأ من الصفر.
- الترحيلات (migrations) الجديدة يطبّقها الباك إند تلقائيًا عند التشغيل عن طريق `ensureSchema`.
- **على Railway بدل VPS:** نفس ملفات `backend/Dockerfile` و`ai/Dockerfile` تشتغل هناك. أنشئ خدمة لكل مجلد، وأضف MySQL من Railway، وحط المتغيرات في لوحتهم، واضبط `TRUST_PROXY=1` و`AI_SERVICE_URL` على العنوان الداخلي لخدمة ai. الواجهة تحتاج تكون على نفس الدومين مع الباك إند لأنها تطلب `/api` بمسار نسبي.
