# تشغيل الموقع على جهاز دائم الاشتغال (explorehail.com)

دليل لعلي (صاحب الجهاز) ولزياد (صاحب حساب كلود فلير).

**الفكرة:** الجهاز يشغّل الموقع كامل بـ Docker، وكلود فلير يوصّل الدومين `explorehail.com` به عن طريق «نفق».
ما نفتح أي منفذ في الراوتر، وعنوان البيت ما يظهر لأحد.

```
زائر ──► كلود فلير ──► نفق (cloudflared) ──► web (Caddy) ──► الباك اند، قاعدة البيانات، أجا، قارئ الحروف
                          كلها حاويات داخل الجهاز
```

> **تنبيه مهم:** الموقع ما يشتغل إلا والجهاز شغّال ومتصل بالإنترنت. لو انطفأ أو نام أو طلع منه النت، الموقع يوقف.

---

## الجزء ١: تجهيز الجهاز (علي)

### المتطلبات

- معالج x86 عادي (Intel أو AMD). **ما يشتغل على جهاز ARM** مثل بعض اللابتوبات الجديدة.
- رام: 8 جيجا أو أكثر (الموقع ياخذ حوالي 1 جيجا، والباقي لويندوز و Docker).
- مساحة فاضية: 15 جيجا على الأقل.
- كيبل شبكة (Ethernet) أحسن من الواي فاي.
- حساب ويندوز واحد يبقى مسجّل الدخول طول الوقت (التفاصيل تحت).

### ١. البرامج

1. **Git**: https://git-scm.com/download/win (اترك الخيارات الافتراضية).
2. **Docker Desktop**: https://www.docker.com/products/docker-desktop/ ثم أعد تشغيل الجهاز إذا طلب.
   - لو طلع خطأ عن «virtualization» يعني التقنية مقفلة من البايوس، وتحتاج تفعّلها (اسمها غالبًا Intel VT-x أو AMD-V أو SVM).
3. افتح Docker Desktop ثم **Settings ثم General** وفعّل **Start Docker Desktop when you sign in to your computer**.

### ٢. الجهاز ما ينام ولا ينطفي

1. **Settings ثم System ثم Power**: خل «Screen and sleep» على **Never** وهو موصول بالكهرباء.
2. **البايوس**: دوّر على خيار اسمه مثل **Restore on AC Power Loss** أو **After Power Loss** وخله **Power On**.
   هذا يخلي الجهاز يشتغل لحاله لو انقطعت الكهرباء ورجعت. الاسم يختلف حسب الشركة.
3. **تسجيل الدخول التلقائي:** Docker Desktop ما يشتغل إلا بعد ما يسجَّل دخول المستخدم. فلو الجهاز انطفى وشغّل
   لحاله ووقف عند شاشة كلمة السر، الموقع يبقى واقف.
   - اضغط زر ويندوز + R، اكتب `netplwiz`، شيل علامة «Users must enter a user name and password»، ثم OK.
   - لو الخيار ما يظهر: **Settings ثم Accounts ثم Sign-in options**، وأطفئ «For improved security, only allow Windows Hello sign-in».
   - ملاحظة: يعني أي أحد عنده الجهاز ماديًا يدخل عليه بدون كلمة سر. لا تحط الجهاز في مكان مفتوح.
4. **تحديثات ويندوز:** تعيد تشغيل الجهاز أحيانًا. حدد «Active hours» من **Windows Update ثم Advanced options** عشان ما تصير وقت الذروة.
   مع تسجيل الدخول التلقائي يرجع الموقع لحاله بعد كل إعادة تشغيل.

### ٣. نزّل المشروع وجهّز الإعدادات

افتح **Git Bash** (من قائمة ابدأ) أو PowerShell:

```bash
git clone https://github.com/Alli77-7/explore-hail.git
cd explore-hail
cp .env.example .env
notepad .env
```

عبّي هذه القيم **من زياد** (يرسلها لك بشكل خاص، مو في قروب، ولا ترفعها على GitHub أبدًا):

| القيمة | معناها |
|--------|--------|
| `DB_PASSWORD` | كلمة سر قاعدة البيانات |
| `JWT_SECRET` | مفتاح جلسات الدخول. لو تغيّر ينسحب الجميع من حساباتهم |
| `GROQ_API_KEY` | مفتاح الذكاء الاصطناعي (أجا والمخطط) |
| `SEED_ADMIN_PASSWORD` وباقي `SEED_*` | كلمات سر حسابات الدخول (المشرف ومزودي الخدمة) |

> ملف `.env` يبقى على جهازك فقط. هو مكتوب في `.gitignore` فما ينرفع، لكن انتبه ما ترسله ولا تصوّره.

### ٤. شغّل الموقع

```bash
docker compose up -d --build
```

أول مرة تاخذ وقت طويل (قد يصل لنصف ساعة) لأنه ينزّل ويبني كل شي، منها مكتبة PyTorch الكبيرة. المرات الجاية أسرع بكثير.

لما يخلص:

```bash
docker compose ps
```

كل الخدمات لازم تكون `running`، والباك اند وقاعدة البيانات `healthy`. بعدها أنشئ بيانات البداية (المعالم والخدمات وحسابات الدخول):

```bash
docker compose run --rm backend npm run seed
```

آمن لو انعاد: ما يغيّر كلمات سر الحسابات ولا يعبي إلا الجداول الفاضية.

### ٥. جرّب على نفس الجهاز

افتح http://localhost:8080 . لازم يطلع الموقع. جرّب تسجيل دخول `admin` بكلمة `SEED_ADMIN_PASSWORD`.
هذا الرابط يشتغل على هذا الجهاز فقط (مقصود).

---

## الجزء ٢: ربط الدومين (زياد، من حساب كلود فلير)

الأسماء في لوحة كلود فلير تتغير أحيانًا. لو اختلف شي، المعنى نفسه ([شرح كلود فلير الرسمي](https://developers.cloudflare.com/tunnel/setup/)).

1. ادخل https://dash.cloudflare.com ثم **Zero Trust** (أول مرة يطلب اسم لفريقك وخطة، اختر **Free**).
2. **Networks ثم Connectors ثم Cloudflare Tunnels ثم Create a tunnel ثم Cloudflared** (في نسخ أقدم من اللوحة يكون المسار Networks ثم Tunnels). سمّه `explore-hail`.
3. في صفحة التثبيت انسخ **الرمز (token)**: النص الطويل بعد `--token` في الأمر اللي يعرضه. **لا تشغّل الأمر ولا تثبّت شي**، يكفي الرمز.
4. اضغط Next وأضف **Public hostname**:
   - Domain: `explorehail.com` (والـSubdomain فاضي)
   - Service Type: `HTTP`
   - URL: `web:8080`
5. أرسل الرمز لعلي **بشكل خاص**. من معه الرمز يقدر يشغّل النفق، فعامله مثل كلمة سر.
   لو انكشف: احذف النفق وأنشئ غيره.

---

## الجزء ٣: تشغيل النفق (علي)

بعد ما يوصلك الرمز من زياد، افتح `.env` وأضف:

```
COMPOSE_PROFILES=tunnel
TUNNEL_TOKEN=الرمز-اللي-أرسله-زياد
PUBLIC_SITE_URL=https://explorehail.com
```

ثم:

```bash
docker compose up -d
docker compose logs cloudflared
```

في السجل لازم تشوف `Registered tunnel connection`. بعدها افتح https://explorehail.com **من جوالك على بيانات الجوال (مو واي فاي البيت)**.
وجرّب تسجيل الدخول، لأن الدخول يرفض الطلبات لو `PUBLIC_SITE_URL` ما طابق العنوان بالضبط.

---

## الاستخدام اليومي

| أريد | الأمر (من مجلد المشروع) |
|------|--------------------------|
| أشوف حالة الخدمات | `docker compose ps` |
| أشوف سجل خدمة | `docker compose logs -f backend` (أو `web`، `aja`، `ai`، `cloudflared`) |
| أحدّث الموقع بعد تغييرات جديدة | `git pull` ثم `docker compose up -d --build` |
| أعيد تشغيل خدمة | `docker compose restart backend` |
| أوقف كل شي | `docker compose down` (البيانات تبقى) |

**لا تشغّل أبدًا** `docker compose down -v`: يحذف قاعدة البيانات والصور المرفوعة.

---

## النسخ الاحتياطي

```bash
bash scripts/backup.sh
```

يحفظ في مجلد `backups/` ملفين: قاعدة البيانات، والصور المرفوعة. ويحتفظ بآخر 14 نسخة. جرّبناه واستعادته.

**تشغيل تلقائي كل يوم (ويندوز):**
1. افتح **Task Scheduler ثم Create Basic Task**، اجعله Daily، والإجراء **Start a program**.
2. Program: `C:\Program Files\Git\bin\bash.exe`
3. Arguments: `-c "cd /c/المسار/إلى/explore-hail && bash scripts/backup.sh"` (غيّر المسار لمكان المشروع، وحط `/c/` بدل `C:\`).

**مهم:** النسخ على نفس القرص ما تحميك لو القرص خرب أو الجهاز انسرق. انسخ مجلد `backups/` كل فترة إلى فلاشة أو تخزين سحابي.

**الاستعادة** (يحل محل البيانات الحالية):

```bash
# قاعدة البيانات
gzip -dc backups/ملف-db.sql.gz | docker compose exec -T db sh -c 'MYSQL_PWD="$MYSQL_PASSWORD" mysql -u explore explore_hail'
# الصور المرفوعة
docker compose exec -T backend sh -c 'tar xzf - -C /app' < backups/ملف-uploads.tar.gz
```

---

## لو صار خلل

| المشكلة | وش تسوي |
|---------|---------|
| الموقع ما يفتح من الإنترنت لكن يفتح على `localhost:8080` | `docker compose logs cloudflared`. غالبًا الرمز غلط أو النت قاطع. تأكد أن `COMPOSE_PROFILES=tunnel` موجود في `.env` |
| الموقع واقف بعد إعادة تشغيل الجهاز | افتح Docker Desktop وتأكد أنه شغّال. إن تأخر، راجع تسجيل الدخول التلقائي (الجزء ١، خطوة ٢) |
| تسجيل الدخول يفشل على الدومين فقط | تأكد من `PUBLIC_SITE_URL=https://explorehail.com` بدون `/` في الآخر، ثم `docker compose up -d` |
| خدمة `ai` تعيد تشغيل نفسها | الرام ناقصة. بقية الموقع يشتغل بدونها وقارئ الحروف فقط يتوقف |
| `docker compose` يقول أنه ما لقى متغير | ملف `.env` ناقص قيمة مطلوبة (`DB_PASSWORD` أو `JWT_SECRET`) |

لا تفتح منفذ 8080 للشبكة (لا تغيّر `WEB_BIND`). الموقع مضبوط يقرأ عنوان الزائر من كلود فلير، وفتحه يسمح لأي أحد يتلاعب بحدود المحاولات.
