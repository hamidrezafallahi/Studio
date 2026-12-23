# گزارش کار پیاده‌سازی (Agent Handoff) — Content Studio

**مالک محصول:** Hamidreza Fallahi (`@hamidrezafalahi.ir`)  
**شناسهٔ محصول:** Content Studio / استودیو محتوای برند — Instagram فقط **یک کانال** است، نه نام کل محصول.  
**وضعیت اتصال زنده:** adapterهای اجرایی: `fake`، `cms` (mock)، تلگرام مالک، `zernio` (M5.1–M5.4: کلید، نگاشت، آپلود زندهٔ یک تصویر توسط مالک، انتشار mock). هیچ انتشار Instagram/LinkedIn/CMS **account_verified** نیست.

---

## ۱. هدف و نحوهٔ استفاده برای agentهای پیاده‌ساز

این فایل **منبع حقیقت برای تحویل کار بین agentها** است (هم‌ردیف با جدول کوتاه [PROGRESS.md](PROGRESS.md) و جزئیات مرحله‌ای [M0.md](M0.md) … [M3.md](M3.md)).

**قبل از هر برش پیاده‌سازی:**

1. [AGENTS.md](../../AGENTS.md)، [README.md](README.md)، این فایل، [PROGRESS.md](PROGRESS.md) و گزارش مرحلهٔ هدف (`M*.md` در صورت وجود) را بخوانید.
2. قواعد سخت [CLAUDE.md](../../CLAUDE.md): بدون انتشار/پیام از این چت، **zero spend**، فقط Canva Free، فقط شواهد واقعی، `.claude/hooks/guard.mjs` را تضعیف نکنید.

**بعد از پایان هر برش:**

1. یک ورودی جدید در بخش **«۸. Work log / Changelog»** (پایین همین فایل) **اضافه** کنید — تاریخچهٔ تکمیل‌شده را **هرگز حذف یا بازنویسی نکنید**.
2. [PROGRESS.md](PROGRESS.md) را برای ردیف مرحله (وضعیت، تاریخ، commit، آزمون، مانع) به‌روز کنید.
3. در صورت بستن دروازهٔ یک milestone، `M<N>.md` و در صورت نیاز `evidence/` را تکمیل کنید.

---

## ۲. پروتکل ثبت کار agent (الزامی — قالب کپی)

```markdown
### YYYY-MM-DD — <agent/tool> — <milestone یا برش، مثلاً M4.1>

- **هدف برش:** …
- **فایل‌های اصلی:** `path/...`، …
- **فرمان‌های آزمون:** `pnpm test` / `node scripts/run-tests.ts` / … → نتیجه (N از N، skip، fail)
- **محیط:** OS، Node، DB، fake vs واقعی
- **نتیجه:** passed | failed | blocked_external | partial
- **شواهد:** `docs/implementation/evidence/...` یا commit `<hash>`
- **مانع‌ها:** …
- **برش پیشنهادی بعدی:** …
```

---

## ۳. هویت محصول و محدودیت‌های سیاست

| موضوع | واقعیت فعلی |
|---|---|
| نام / دامنه | استودیو محتوای چندبرندی؛ بستهٔ blueprint در ریشهٔ مخزن (پس از ADR-029 دیگر پوشهٔ `v2` جدا نیست) |
| کانال‌ها | Instagram، LinkedIn، Telegram (کنترل مالک)، **سایت اختصاصی API** (cms)، وردپرس (فقط README)، ویرگول، واتساپ — اجرای زنده verified نیست؛ کد اجرایی: fake + cms(mock) |
| انتشار | فقط از مسیر سرور: ActionIntent + approval با hash + worker؛ UI/چت/MCP میان‌بر نیست |
| بودجه | `free_only` / draft_only در M2؛ بدون پرداخت یا trial از این مخزن |
| برند نمونهٔ واقعی | `config/brands/hamidreza-falahi/` — import با `pnpm brand:import` |

---

## ۴. کار انجام‌شده (به ترتیب): M0 → M3

### M0 — تثبیت فرض‌ها، نسخه‌ها، قراردادها، threat model، capability register

| | |
|---|---|
| **هدف / دروازه** | هر قابلیت وضعیت و مدرک/عدم‌قطعیت داشته باشد |
| **تاریخ passed** | 2026-11-11 |
| **تحویل** | OpenAPI/JSON Schema از zod (`packages/contracts/`)، ERD، THREAT-MODEL، `config/capability-register.json` (۴۹ ردیف)، industry packs، DEPENDENCIES |
| **آزمون** | `node scripts/run-tests.ts --only "tests/acceptance/m0-gate.test.ts"` → ۱۲/۱۲ |
| **شواهد** | [M0.md](M0.md)، [evidence/M0/m0-gate.md](evidence/M0/m0-gate.md) |
| **شکاف‌های صادقانه** | commit جدول PROGRESS «ثبت‌نشده»؛ صفر قابلیت `verified`؛ Docker/`pg_dump` روی دستگاه ساخت نبود |

### M1 — monorepo، auth مالک، DB، چند برند، packها، UI فارسی، fake connector

| | |
|---|---|
| **هدف / دروازه** | onboarding تا draft و گزارش sample **بدون کلید بیرونی** |
| **تاریخ passed** | 2026-11-14 (commit `fb34af8`) |
| **تحویل** | `0001_core.sql`، Fastify API (`apps/api/`)، داشبورد RTL (`apps/dashboard/`)، orchestration/policy/domain، `packages/connectors/fake`، agents/workflows، `infra/local` |
| **آزمون** | `node scripts/run-tests.ts` → **۱۵۴/۱۵۴**؛ `pnpm typecheck` |
| **شواهد** | [M1.md](M1.md)، [evidence/M1/full-run.txt](evidence/M1/full-run.txt) |
| **شکاف‌ها** | بازبینی مرورگری کامل UI → M8؛ اجرای run داخلی در API (بعداً در M2 به worker منتقل شد) |

**انتقال‌های مرتبط (خارج از جدول milestone ولی مهم برای agent بعدی):**

- 2026-11-15: برند v1 → `config/brands/hamidreza-falahi/` + آزمون‌های brand-import ([PROGRESS.md](PROGRESS.md)).
- 2026-11-15: workspace به ریشهٔ مخزن، tag `v1-final` (ADR-029).

### M2 — ActionIntent، approvals، budget/funding، outbox، worker، تقویم، pause/retry

| | |
|---|---|
| **هدف / دروازه** | double-click و crash پس از ارسال **تکرار انتشار نسازد** |
| **تاریخ passed** | 2026-11-14 (همان دورهٔ M1) |
| **تحویل** | `0002_execution.sql`، `packages/orchestration/src/execution.ts`، `apps/worker/src/main.ts`، UI تأیید/صف (`apps/dashboard/.../approvals`)، `tests/acceptance/m2-execution.test.ts` (۱۳ مورد) |
| **آزمون** | **۱۶۸/۱۶۸**؛ `pnpm build` داشبورد |
| **شواهد** | [M2.md](M2.md)، [evidence/M2/full-run.txt](evidence/M2/full-run.txt) |
| **شکاف‌ها** | adapter واقعی صفر؛ UI سقف بودجه و `auto_scoped` ناقص؛ همهٔ آزمون‌ها با **fake** |

### M3 — تولید متن، دارایی، رندر تصویر/ویدئو، QA، داشبورد دارایی

| | |
|---|---|
| **هدف / دروازه** | خروجی فارسی قابل مشاهده/ویرایش؛ هزینه محدود (مدل `:free` + رندر محلی) |
| **تاریخ بسته** | 2026-11-18 (زیرمرحله‌ها M3.1–M3.6؛ commits در [PROGRESS.md](PROGRESS.md)) |
| **تحویل اصلی** | OpenRouter free (`packages/ai/`, ADR-030)؛ `0003_assets.sql`، `packages/media/` (render + video + zip)؛ workflows `render_visuals`؛ تب «تصویر و فایل»؛ بستهٔ ZIP دستی؛ `tests/acceptance/m3-*.test.ts`؛ دروازه `m3-gate.test.ts` |
| **آزمون نهایی** | **۲۵۵/۲۵۵** ([evidence/M3/m3-final-run.txt](evidence/M3/m3-final-run.txt)، [m3-gate.md](evidence/M3/m3-gate.md)) |
| **شواهد** | [M3.md](M3.md) |
| **شکاف‌های باز (صادقانه)** | `pnpm db:migrate` برای 0003 و `pnpm brand:import` روی DB محلی **مالک ممکن است اجرا نشده باشد**؛ تولید متن/رندر هنوز **درون درخواست HTTP** است (ADR-022/032)، نه job worker؛ ثبت URL انتشار دستی → M5؛ بدون تصویر AI/Canva Pro |

---

## ۵. کار باقی‌مانده: M4 — M8

وضعیت در [PROGRESS.md](PROGRESS.md): M0–M3 **`passed`**؛ M4 **`in_progress`** (M4.1–M4.3 mock؛ M4.4 نگاشت مسیر mock). M5 **`in_progress`** (M5.1–M5.3). M6–M8 **`not_started`**. زیر، **برش‌های پیشنهادی به ترتیب** برای implementer بعدی است؛ وابستگی‌ها طبق [README.md](README.md).

### M4 — Telegram مالک + CMS نمونه در staging

**درورازه:** فرمان از مالک **pairشده** → پیش‌نویس → تأیید → انتشار آزمایشی **مجاز** → لینک واقعی.

**وابستگی:** M2 + M3 (موجود).

**موانع بیرونی:** `NO_BOT_TOKEN`؛ نشانی سایت staging + نوع CMS؛ Application Password وردپرس روی HTTPS (S08).

**محدودیت سیاست:** pair یک‌بارمصرف؛ جداسازی owner/customer (T12 در THREAT-MODEL)؛ webhook dedupe (T13)؛ SSRF روی URL سایت (T14)؛ **انتشار از چت agent ممنوع** — فقط جریان تأیید ثبت‌شده.

**برش‌های پیشنهادی (به ترتیب):**

1. **M4.1 — CMS اختصاصی (انجام‌شده 2026-12-01، بدون سایت زنده):** adapter `cms` + SSRF + آزمون mock؛ وردپرس ساخته نشد (ADR-034).
2. **M4.2 — جفت‌سازی Telegram (انجام‌شده 2026-12-02، mock):** کد pair، vault توکن، polling worker، رد ناشناس/TTL، `/stop` بدون LLM؛ بدون ربات زنده.
3. **M4.3 — فرمان‌های مدیریتی (انجام‌شده 2026-12-02، mock):** `/brand` زمینه، `/status`، `/stop` بدون LLM = `policy.paused`؛ دکمهٔ approve با TTL → `decideApproval`. ربات زنده نیست.
4. **M4.4 — نگاشت مسیر (جزئی 2026-12-02، mock):** فیلدهای مسیر + SSRF مسیر + فرم داشبورد. **مانده:** HTTPS staging زنده + token در فرم (نه چت) + OpenAPI اگر JSON فرق دارد؛ رسانه حدس زده نشد.
5. **M4.5 — دروازهٔ M4:** سناریو end-to-end روی staging (نه production شبکهٔ اجتماعی)؛ `M4.md` + evidence؛ به‌روزرسانی PROGRESS.

**مسیرهای مرجع:** `packages/connectors/cms/README.md`، ADR-034، `packages/connectors/telegram/README.md`.

---

### M5 — Instagram و LinkedIn publishing منتخب

**درورازه:** اثبات هر قابلیت روی حساب **مجاز**؛ بقیه manual/blocked واقعی (نه ادعای «پشتیبانی کامل»).

**وابستگی:** M4.

**موانع:** سیاست `draft_only`؛ سهمیهٔ دو حساب رایگان Zernio. مسیر Zernio برای اتصال صریح انتخاب شده (ADR-035). M5.4 انتشار mock آماده است؛ قابلیت انتشار live-verified نیست.

**برش‌های پیشنهادی:**

1. **M5.1–M5.4 انجام‌شده** (انتشار زنده verified نیست).
2. **M5.5** آشتی کامل وضعیت و پایش.
3. **M5.6** داشبورد صف؛ سپس پذیرش زندهٔ مالک؛ سپس M5.7 لینکدین.

**نکته:** بستهٔ ZIP دستی (`downloadContentPackage`) همین حالا مسیر رسمی پیش از M5 است (ADR-019).

---

### M6 — inbox، CRM، WhatsApp و MCP

**وابستگی:** M4 (جداسازی ورودی‌ها و policy یکسان).

**موانع:** شماره/API واتساپ؛ طراحی MCP بدون دور زدن approval.

**برش‌های پیشنهادی:**

1. مدل دادهٔ inbox/مخاطب (migration) با RLS؛ تفکیک owner vs customer.
2. WhatsApp connector scaffold + manual echo path.
3. MCP tools فقط read + پیشنهاد ActionIntent (نه execute مستقیم).
4. آزمون A25/A06 در THREAT-MODEL.

---

### M7 — سئو، گزارش، ویرگول، بستهٔ تبلیغات، Canva Free

**وابستگی:** M5 + M6.

**محدودیت:** Canva **فقط Free**؛ بدون AI image؛ تبلیغات read-only/ثبت attribution.

**برش‌های پیشنهادی:**

1. workflow سئو + فیلدهای meta روی همان API سایت (بعد از M4.4).
2. گزارش هفتگی واقعی (نه فقط sample) با اتصال analytics در صورت دسترسی.
3. virgool/ads connector README → implementation با blocked_external پیش‌فرض.
4. UI بودجه/ledger (موکول از M2).

---

### M8 — سخت‌سازی، backup/restore، deployment، راهنمای کامل مالک

**وابستگی:** M7.

**برش‌های پیشنهادی:**

1. backup/restore بدون Docker (روش local مالک)؛ retention ۹۰/۳۰/۳۶۵ (تأیید مالک).
2. استقرار server vs local؛ webhook Telegram در production.
3. بازبینی مرورگری **همهٔ صفحات** (موکول از M1).
4. اجرای سناریوهای acceptance کامل + تکمیل `docs/user-guide/`.
5. اجرای migration 0003 و brand:import در چک‌لیست تحویل.

---

## ۶. توصیهٔ واحد برای برش **بعدی**

**M5.4:** انتشار اینستاگرام از Intent/worker با `publishNow`؛ پس از پذیرش آپلود زندهٔ مالک در صورت تمایل.

M4.4b (HTTPS staging + token در فرم) مسدود خارجی می‌ماند و اولویت فعلی مالک نیست.

---

## ۷. فهرست مسیرهای کلیدی (grep-friendly)

| حوزه | مسیر |
|---|---|
| migrations | `packages/data/migrations/0001_core.sql` … `0007_zernio_media.sql` |
| execution / publish | `packages/orchestration/src/execution.ts`، `apps/worker/src/main.ts` |
| media / render | `packages/media/`، `workflows/src/editorial/visual-render.ts` |
| fake + cms + zernio (zernio بدون publish تا M5.4) | `packages/connectors/fake/src/`، `packages/connectors/cms/src/`، `packages/connectors/zernio/src/` |
| telegram (mock؛ ربات زنده نیست) | `packages/connectors/telegram/src/`، `packages/orchestration/src/telegram.ts` |
| wordpress (فقط spec؛ استفاده نمی‌شود) | `packages/connectors/cms/wordpress/README.md` |
| acceptance tests | `tests/acceptance/m0-gate.test.ts` … `m3-gate.test.ts`، `m2-execution.test.ts`، `m4-telegram.test.ts` |
| guard | `.claude/hooks/guard.mjs` |

---

## ۸. Work log / Changelog

_(جدیدترین ورودی در **بالای** این بخش اضافه شود.)_

### 2026-12-23 — Grok 4.7 / Cursor — سقف طول فیلد مقاله در انتشار MCP

- **هدف برش:** خطای گمراه‌کنندهٔ JSON هنگام انتشار مقالهٔ لوکا روشن شود. انتشار از چت انجام نشود.
- **فایل‌های اصلی:** `packages/connectors/cms/src/content-v2.ts`، `packages/orchestration/src/execution.ts`، `apps/dashboard/src/lib/article-json.ts`، `apps/dashboard/src/components/publishing.tsx`، `apps/dashboard/src/app/(app)/b/[brandId]/studio/[contentId]/page.tsx`
- **فرمان‌های آزمون:** typecheck داشبورد و ریشه بدون خطا؛ `content-v2.test.ts` ۸ از ۸؛ `website-article-create.test.ts` ۱ از ۱. صفر skip. محیط mock.
- **محیط:** Windows 11، Node 26.12.1، PostgreSQL محلی Docker برای خواندن نسخهٔ جاری مقاله
- **نتیجه:** partial تا اقدام مالک روی متن مقاله
- **شواهد:** نسخهٔ ۳ مقاله JSON است؛ `translations.en.meta_description` طول ۱۶۷ دارد و سقف ۱۶۰ است. trace `31eaf76b-04c4-4dc6-91d4-fffa11c7466a`
- **مانع‌ها:** مالک باید توضیح متای انگلیسی را حداکثر ۱۶۰ نویسه کند و نسخهٔ تازه ذخیره کند
- **برش پیشنهادی بعدی:** پس از ذخیره، مالک دوباره درخواست انتشار بزند و در تأییدها همان نسخه را تأیید کند. از این چت منتشر نشود.

### 2026-12-23 — Grok 4.7 / Cursor — مقالهٔ سایت لوکا و پیام انتشار MCP

- **هدف برش:** خطای «ورودی نامعتبر است» هنگام انتشار استوری سایت روی اتصال MCP لوکا روشن شود و مالک بتواند روی برند لوکا مقالهٔ سایت بسازد. انتشار از چت انجام نشود.
- **فایل‌های اصلی:** `packages/orchestration/src/execution.ts`، `planning.ts`، `runs.ts`، `packages/connectors/cms/src/content-v2.ts`، `packages/contracts/src/api.ts`، `apps/dashboard/src/components/publishing.tsx`، `apps/dashboard/src/app/(app)/b/[brandId]/studio/page.tsx`، `tests/acceptance/website-article-create.test.ts`
- **فرمان‌های آزمون:** `pnpm typecheck` و `pnpm contracts:check` بدون خطا؛ `packages/connectors/cms/src/content-v2.test.ts` ۸ از ۸؛ `tests/acceptance/website-article-create.test.ts` ۱ از ۱؛ `generic-mcp-draft-intent.test.ts` ۱ از ۱؛ `t05-signed-content.test.ts` ۳ از ۳. صفر skip. محیط mock؛ گواه انتشار زنده نیست.
- **محیط:** Windows 11، Node 26.12.1، PostgreSQL آزمون، CMS ساختگی
- **نتیجه:** partial؛ تصویر Docker بازسازی شد و API/dashboard سالم‌اند. ورود مالک در مرورگر این نشست ممکن نشد. اقدام بعدی با مالک در داشبورد است.
- **شواهد:** لاگ API برای trace `f4bb19fa-002f-4e89-8670-03402881b130`؛ محتوای لوکا `website`+`story` با QA هشدار
- **مانع‌ها:** الگوی هفتهٔ لوکا مقاله ندارد؛ فیلدهای specs/images/stock_price/warranty/contact هنوز خالی‌اند. رمز root که قبلاً در چت آمده باید عوض شود.
- **برش پیشنهادی بعدی:** مالک در استودیو «ساخت مقاله سایت» را بزند، جای خالی را با اطلاعات واقعی پر کند، سپس درخواست انتشار را خودش ثبت و تأیید کند. از این چت منتشر نشود.

### 2026-12-21 — Grok 4.7 / Cursor — Docker `.env`، egress تلگرام، جفت‌سازی زندهٔ مالک

- **هدف برش:** استودیو روی Docker Desktop مالک با secret در `.env` ریشه اجرا شود؛ ذخیرهٔ توکن تلگرام دیگر به‌خاطر شبکهٔ internal شکست نخورد؛ جفت‌سازی زنده و `/brands` روی همان نصب ثبت شود. M4 و T05.2C.3 passed اعلام نمی‌شوند.
- **فایل‌های اصلی:** `.env.example`، `.gitignore`، `infra/docker/compose.yml`، `infra/docker/compose.t05.yml`، `infra/docker/compose.registry.yml`، `infra/docker/scripts/read-secret.mjs`، `entrypoint.mjs`، `bootstrap-db.mjs`، `telegram-egress.mjs`، `telegram-egress.test.mjs`، `packages/orchestration/src/telegram.ts`، `tests/acceptance/m4-telegram.test.ts`، `tests/support/harness.ts`، `infra/docker/README.md`
- **فرمان‌های آزمون:** `node --test infra/docker/scripts/telegram-egress.test.mjs` → ۲ از ۲؛ `node scripts/run-tests.ts --only "tests/acceptance/m4-telegram.test.ts"` → ۸ از ۸، صفر skip. Compose config --quiet موفق. API `/readyz` ۲۰۰. داشبورد `/login` ۲۰۰. از داخل API، `GET https://api.telegram.org/bot0/getMe` با `redirect: error` → ۴۰۴ (رسیدن به Bot API؛ توکن واقعی استفاده نشد). `https://example.com/` از API مسدود ماند. اتصال مستقیم بدون proxy همچنان `EAI_AGAIN`.
- **محیط:** Windows 11، Docker Desktop Linux engine 29.10.2، پروژهٔ `studio-t04`، volumeهای موجود `studio-t04_pgdata` و `studio-t04_assets` بدون `down -v`. Secretها در `.env` gitignored ماندند و در این گزارش نیامدند.
- **نتیجه:** partial. اجرای Docker با `.env` سالم است. مالک وارد داشبورد شد، برند «لوکا» را دید، توکن را از فرم ذخیره کرد، کد جفت‌سازی را در گفتگوی خصوصی فرستاد و گزارش داد `/brands` فهرست را درست برمی‌گرداند. داشبورد پس از بازیابی poll وضعیت را «جفت‌شده» نشان داد. شواهد `/brands` گزارش مالک است، نه لاگ متن پیام. انتشار، پیام انبوه، سایت staging و C.3 انجام نشد.
- **شواهد:** لاگ worker `telegram.processed` پس از جفت‌سازی؛ وضعیت DB پس از بازیابی `paired` با `telegram_user_id`؛ داشبورد «وضعیت: جفت‌شده». آزمون mock جایگزین اتصال زنده نیست؛ این برش فقط همان نصب Docker مالک را پوشش می‌دهد.
- **مانع‌ها:** M4 هنوز به draft → تأیید → انتشار آزمایشی → URL واقعی staging نیاز دارد. T05.2C.3 همچنان به origin/مجوز مالک، اثبات‌های باقی C.2 و JSON ساخت‌یافته وابسته است. OpenRouter/Zernio از این پروکسی تلگرام عبور نمی‌کنند. تغییرات commit نشده‌اند.
- **برش پیشنهادی بعدی:** طبق نقشهٔ M4/T05: پیش از انتشار آزمایشی سایت، origin staging و مجوز مالک برای T05.2C.2 باقی‌مانده سپس T05.2C.3 خواندنی. بدون URL staging، M4 passed نمی‌شود.

### 2026-12-09 — Cursor Grok 4.6 — اصلاح M5.3: UNSUPPORTED_CAPABILITY روی آپلود زنده

- **هدف برش:** فرمان تأییدشدهٔ مالک `node scripts/probe-zernio-media.ts --confirm-upload --asset-id=01a25a58-e3c6-7cc7-b25a-e871b087d368` دیگر به‌خاطر قابلیت کهنه رد نشود؛ بدون انتشار و بدون ساخت اتصال تازه.
- **علت ریشه:** خشک‌اجرا فقط نگاشت/دارایی را می‌سنجد و `guardConnector` را صدا نمی‌زند. آپلود زنده `prepareMedia` را با `action: media_upload` از مسیر نگهبان می‌برد. نگهبان فقط ردیف‌های `capabilities` همان اتصال را می‌پذیرد که `status === verified` باشند. نگاشت M5.2 (پیش از وجود `media_upload` در کشف) آن ردیف را ننوشته بود؛ probe هم فقط `{ error: "UNSUPPORTED_CAPABILITY" }` چاپ می‌کرد.
- **رفع:** پیش از PUT، `discoverCapabilities` همان اتصال در پایگاه نوشته می‌شود (`refreshCapabilities`). برای حساب نگاشته‌شده `media_upload` verified می‌شود؛ `feed_publish` / `carousel_publish` / `reel_publish` / `story_publish` verified نمی‌شوند. نگهبان دور زده نمی‌شود. پیام خطا وضعیت/reason_code را جدا می‌کند (unsupported در برابر implemented-but-unverified).
- **فایل‌های اصلی:** `packages/orchestration/src/zernio-media.ts`، `packages/orchestration/src/connections.ts`، `packages/connectors/src/index.ts`، `scripts/probe-zernio-media.ts`، `tests/acceptance/m5-zernio-media.test.ts`، `packages/connectors/zernio/src/zernio.contract.test.ts`، `packages/connectors/fake/src/fake.contract.test.ts`
- **فرمان‌های آزمون:** پذیرش `m5-zernio-media.test.ts` → **۹ از ۹**؛ `zernio.contract.test.ts` ۱۲ از ۱۲؛ `media.test.ts` ۱۲ از ۱۲؛ `fake.contract.test.ts` ۱۲ از ۱۲؛ `pnpm typecheck` بدون خطا؛ `pnpm contracts:check` هم‌خوان. آپلود زنده تکرار نشد.
- **محیط:** Windows؛ mock HTTP؛ بدون `POST /v1/posts`؛ پایگاه مالک reset نشد و اتصال بازسازی نشد
- **نتیجه:** passed (کد + mock). آپلود زنده را این agent اجرا نکرد.
- **مانع‌ها:** هیچ؛ M5.4 شروع نشد
- **مهاجرت:** migration تازه نیست. اگر `0007_zernio_media` روی پایگاه محلی قبلاً اجرا شده، `pnpm db:migrate` لازم نیست. اتصال موجود را حذف نکنید.
- **فرمان تأیید مالک:** `node scripts/probe-zernio-media.ts --confirm-upload --asset-id=01a25a58-e3c6-7cc7-b25a-e871b087d368`
- **برش پیشنهادی بعدی:** M5.4 فقط پس از تأیید مالک روی آپلود زنده

### 2026-12-09 — Cursor Grok 4.6 — اصلاح M5.3: خشک‌اجرا دارایی را صفر آیتم برنمی‌گرداند

- **هدف برش:** فرمان مالک `node scripts/probe-zernio-media.ts --asset-id=01a25a58-e3c6-7cc7-b25a-e871b087d368` باید در خشک‌اجرا یک تصویر معتبر بدهد، نه `ok: true` با `item_count: 0`.
- **علت ریشه:** `prepare` وقتی `confirm_upload` نبود بدون خواندن دارایی برمی‌گشت (`items: []`). parser شناسه، isolation برند، و فایل محلی مقصر نبودند؛ دارایی در فضای کاری/برند موجود و خوانا بود.
- **فایل‌های اصلی:** `packages/orchestration/src/zernio-media.ts`، `packages/orchestration/src/assets.ts` (`loadStored` همان مسیر دانلود داشبورد)، `scripts/probe-zernio-media.ts`، `tests/acceptance/m5-zernio-media.test.ts`
- **فرمان‌های آزمون:** `node scripts/run-tests.ts --only "tests/acceptance/m5-zernio-media.test.ts"` → **۷ از ۷** موفق، صفر skip؛ `pnpm typecheck` بدون خطا؛ فرمان مالک (بدون `--confirm-upload`) → `ok: true`، `dry_run: true`، `charge_risk: false`، `item_count: 1`، `posts_called: false`، `public_url` ساختگی `https://dry-run.invalid/not-uploaded`. نقش فایل از نام: `cover`.
- **محیط:** Windows؛ Postgres محلی مالک (بدون reset)؛ بدون PUT/presign زنده و بدون `POST /v1/posts`؛ نگاشت حساب تغییر نکرد
- **نتیجه:** passed (خشک‌اجرا). آپلود زنده اجرا نشد.
- **شواهد:** خروجی probe همان دارایی انتخاب‌شده از داشبورد؛ آزمون‌های mock رگرسیون صفر آیتم، برند دیگر و نوع نامجاز
- **مانع‌ها:** هیچ؛ M5.4 شروع نشد
- **برش پیشنهادی بعدی:** M5.4 انتشار اینستاگرام پس از تأیید مالک

### 2026-12-09 — Cursor Grok 4.6 — M5.4 انتشار اینستاگرام از زرنیو

- **هدف برش:** انتشار تأییدشده از Intent/worker با `POST /v1/posts`؛ بدون معماری موازی؛ بدون انتشار زنده از این چت.
- **فایل‌های اصلی:** `packages/connectors/zernio/src/publishing.ts`، `index.ts`، `client.ts`، `packages/connectors/src/index.ts` (`FIRST_LIVE_AUTHORIZED`)، `packages/orchestration/src/execution.ts`، `zernio-publish.ts`، مسیر `previewZernioPublish`، `scripts/probe-zernio-publish.ts`. migration تازه لازم نبود.
- **فرمان‌های آزمون:** `pnpm typecheck` بدون خطا؛ `pnpm contracts:check` هم‌خوان؛ `pnpm test` → **۳۴۶ از ۳۴۶** موفق، صفر skip؛ `pnpm build` موفق
- **محیط:** Windows؛ HTTP ساختگی برای posts/presign/PUT. **این برش پست اینستاگرام زنده نفرستاد.**
- **نتیجه:** passed (کد + mock). قابلیت‌های `feed_publish` / `carousel_publish` / `reel_publish` / `story_publish` live-verified نیستند.
- **شواهد آپلود زندهٔ M5.3 (مالک):** احراز موفق؛ حساب `hamidrezafalahi.ir`؛ نگاشت فعال؛ resolve و checksum موفق؛ آپلود واقعی یک تصویر؛ `charge_risk: false`؛ `dry_run: false`؛ `item_count: 1`؛ `posts_called: false`؛ انقضا `2026-12-16T13:29:06.006Z`. کاروسل و ویدئو زنده آزموده نشدند.
- **مانع‌ها:** سیاست برند ممکن است `draft_only` باشد؛ اولین انتشار زنده فقط با تأیید صریح مالک روی همان محتوا و مقصد
- **برش پیشنهادی بعدی:** M5.5 آشتی؛ توقف پیش از LinkedIn
- **اقدام مالک (خشک‌اجرا، فارسی):**
  1. سیاست برند را از «فقط پیش‌نویس» به حالت نیازمند تأیید ببرید اگر هنوز `draft_only` است.
  2. محتوا را با تصویر/کاروسل آماده کنید و نسخه را تأیید کنید.
  3. در ریشهٔ پروژه: `node scripts/probe-zernio-publish.ts --content-id=<شناسه-محتوا>`
  4. انتظار: `ok: true`، `dry_run: true`، `posts_called: false`، حساب نگاشته‌شده، نوع محتوا، کپشن، ترتیب رسانه، نتیجهٔ بودجه، payload بدون راز.
  5. این فرمان پست نمی‌سازد و فایل تازه آپلود نمی‌کند. انتشار زنده فقط پس از Intent + تأیید همان نسخه و اجرای worker است و از این چت انجام نمی‌شود.

### 2026-12-09 — Cursor Grok 4.6 — اصلاح probe رسانه برای پروفایل local

- **هدف برش:** `scripts/probe-zernio-media.ts` مثل CLI و API از `resolveDatabaseUrls(config).app` استفاده کند تا در پروفایل local بدون `STUDIO_DATABASE_URL` به Postgres توکار وصل شود.
- **فایل‌های اصلی:** `scripts/probe-zernio-media.ts`، `config/src/config.test.ts`
- **فرمان‌های آزمون:** `node scripts/run-tests.ts --unit --only "config/src/config.test.ts"` → ۸ از ۸ موفق، صفر skip؛ `node scripts/probe-zernio-media.ts` (بدون `--confirm-upload`) → `ok: true`، `dry_run: true`، `posts_called: false`
- **محیط:** Windows؛ پروفایل local با `STUDIO_HOME` خارج از مخزن؛ Postgres توکار روی پورت پیش‌فرض. بدون آپلود و بدون انتشار
- **نتیجه:** passed
- **شواهد:** رگرسیون `نشانی پایگاه داده` در `config.test.ts`؛ خروجی probe فقط وضعیت اتصال است و نشانی/رمز پایگاه را چاپ نمی‌کند
- **مانع‌ها:** هیچ؛ M5.4 شروع نشد
- **برش پیشنهادی بعدی:** M5.4 انتشار اینستاگرام پس از تأیید مالک

### 2026-12-09 — Cursor Grok 4.6 — M5.3 آپلود رسانه زرنیو

- **هدف برش:** آپلود خودکار دارایی محلی به زرنیو با presign و PUT؛ بدون انتشار پست.
- **فایل‌های اصلی:** `packages/connectors/zernio/src/media.ts`، `packages/orchestration/src/zernio-media.ts`، `packages/data/migrations/0007_zernio_media.sql`، مسیر `prepareZernioMedia`، `scripts/probe-zernio-media.ts`
- **فرمان‌های آزمون:** `pnpm typecheck` بدون خطا؛ `pnpm contracts:check` هم‌خوان؛ `pnpm test` → **۳۲۱ از ۳۲۱** موفق، صفر skip؛ `pnpm build` موفق
- **محیط:** Windows؛ HTTP ساختگی برای presign و PUT. **آپلود زنده اجرا نشد.**
- **نتیجه:** passed (کد + mock). انتشار verified نیست.
- **شواهد:** آزمون‌های `media.test.ts` و `tests/acceptance/m5-zernio-media.test.ts` mock هستند و گواه آپلود زنده نیستند
- **مانع‌ها:** پذیرش زنده فقط با `--confirm-upload` مالک؛ `pnpm db:migrate` برای 0007 روی Postgres محلی
- **برش پیشنهادی بعدی:** M5.4 انتشار اینستاگرام؛ توقف پیش از LinkedIn

### 2026-12-09 — Cursor Grok 4.6 — اصلاح M5.1 parser و تکمیل M5.2 نگاشت حساب

- **هدف برش:** رفع گزارش نادرست «حساب اینستاگرام نیست» و پیاده‌سازی کشف/نگاشت صریح حساب روی صفحهٔ اتصال‌ها.
- **علت ریشه:** `GET /v1/accounts` پوشش `accounts` + `hasAnalyticsAccess` دارد؛ شناسه `_id` است نه `id`؛ `profileId` **شیء پروفایل** است (`_id`، `name`). parser قبلی فقط رشته می‌پذیرفت و هر دو حساب معتبر را دور می‌ریخت. `legacy_would_drop: 2`.
- **فایل‌های اصلی:** `packages/connectors/zernio/src/accounts.ts`، `client.ts`، `packages/data/migrations/0006_zernio_account_map.sql`، `packages/orchestration/src/connections.ts`، `packages/contracts/src/api.ts`، `apps/dashboard/.../connections/page.tsx`، `scripts/probe-zernio-accounts.ts`
- **فرمان‌های آزمون:** `pnpm typecheck` بدون خطا؛ `pnpm contracts:check` هم‌خوان؛ `pnpm test` → **۳۰۳ از ۳۰۳** موفق، صفر skip؛ `pnpm build` موفق
- **محیط:** Windows؛ آزمون‌ها mock؛ یک GET خواندنی زنده: HTTP 200، ۲ حساب، ۱ اینستاگرام فعال (`hamidrezafalahi.ir`)، ۱ لینکدین فعال؛ بدون انتشار/آپلود/حذف
- **نتیجه:** passed (M5.1 parser + M5.2). قابلیت‌های انتشار verified نیستند.
- **شواهد:** رگرسیون `accounts.test.ts` شکل زنده را بازتولید می‌کند؛ probe خواندنی `profileId` را object گزارش کرد
- **مانع‌ها:** مالک باید حساب را در داشبورد انتخاب کند؛ `pnpm db:migrate` برای ایندکس 0006 روی Postgres محلی؛ کلید در گزارش نیست
- **برش پیشنهادی بعدی:** M5.3 آپلود رسانه؛ توقف پیش از انتشار

### 2026-12-09 — Cursor Grok 4.6 — M5.1 پی‌ریزی کانکتور Zernio

- **هدف برش:** کانکتور اجرایی Zernio با fetch تزریقی، احراز هویت vault یا ارجاع صریح `ZERNIO_API_KEY`، آزمون خواندنی فهرست حساب؛ بدون انتشار.
- **فایل‌های اصلی:** `docs/implementation/M5-PLAN.md`، `M5.md`، `packages/connectors/zernio/src/*`، ثبت در `packages/orchestration/src/index.ts`، فرم اتصال در `apps/dashboard/.../connections/page.tsx`، ADR-035
- **فرمان‌های آزمون:** `pnpm typecheck` بدون خطا؛ `pnpm contracts:check` هم‌خوان؛ `pnpm test` → **۲۹۳ از ۲۹۳** موفق، صفر skip (قبلاً ۲۸۲ + ۱۱ آزمون zernio)
- **محیط:** Windows، Node، PostgreSQL آزمون توکار، HTTP ساختگی ‎.invalid؛ هیچ `POST /v1/posts` زنده
- **نتیجه:** passed (کد + mock). انتشار و نگاشت حساب verified نیستند.
- **شواهد:** mock؛ حساب زنده آزموده نشد
- **مانع‌ها:** انتخاب صریح حساب اینستاگرام (M5.2)؛ `draft_only`؛ CMS staging همچنان blocked_external
- **برش پیشنهادی بعدی:** M5.2 کشف و نگاشت حساب روی همان صفحهٔ اتصال‌ها
- **اقدام مالک:** در داشبورد برند → اتصال‌ها → افزودن Zernio → منبع «کلید STUDIO_HOME» → افزودن و آزمون. انتظار: وضعیت سالم با متن «هنوز انتخاب نشده». انتشار هنوز کار نمی‌کند.

### 2026-12-02 — Cursor Grok 4.6 — رفع پرش setup→login

- **هدف برش:** صفحهٔ `/setup` بلافاصله به `/login` نرود تا مالک بتواند حساب اول را بسازد.
- **فایل‌های اصلی:** `apps/dashboard/src/app/(auth)/setup/page.tsx`، `apps/dashboard/src/lib/session.tsx`، `packages/data/src/repos/identity.ts`
- **فرمان‌های آزمون:** در این برش suite کامل اجرا نشد (رفع UI/redirect).
- **محیط:** Windows 11، داشبورد محلی `pnpm dev`
- **نتیجه:** partial — redirect خودکار از setup به login حذف شد؛ اگر حساب از قبل در Postgres محلی باشد، بنر + دکمهٔ ورود نشان داده می‌شود. رمز پیش‌فرض وجود ندارد.
- **مانع‌ها:** اگر مالک رمز را به خاطر ندارد باید دادهٔ Postgres محلی را خودش خالی کند؛ از این چت reset نمی‌شود.
- **برش پیشنهادی بعدی:** ساخت حساب مالک در مرورگر؛ سپس M4.4b با token در فرم داشبورد (نه در چت)

### 2026-12-02 — Cursor Grok 4.6 — M4.4 نگاشت مسیر CMS (mock)

- **هدف برش:** بدون سایت زنده، نگاشت `inspect_path`/`draft_path`/`publish_path`/`status_path` را قابل استفاده و امن کردن.
- **فایل‌های اصلی:** `packages/security/src/outbound-url.ts` (`assertRelativeApiPath`)، `packages/connectors/cms/src/`، فرم cms در `apps/dashboard/.../connections/page.tsx`؛ اصلاح مسابقهٔ A03 در `packages/orchestration/src/execution.ts` (unique live در دوبار کلیک همان کلید → replay نه CONFLICT)
- **فرمان‌های آزمون:** `pnpm typecheck` بدون خطا؛ `pnpm test` → **۲۸۲ از ۲۸۲** موفق، صفر skip
- **محیط:** Windows 11، Node 26، HTTP ساختگی ‎.invalid؛ هیچ سایت واقعی صدا زده نشد
- **نتیجه:** passed (نگاشت mock). اتصال staging verified نیست.
- **مانع‌ها:** نشانی/token/OpenAPI staging مالک؛ رسانه حدس زده نشد؛ فرم اتصال در مرورگر بازبینی نشد
- **برش پیشنهادی بعدی:** M4.4b اتصال زنده وقتی مالک HTTPS staging را در داشبورد بسازد

### 2026-12-02 — Cursor Grok 4.6 — M4.3 فرمان تلگرام (mock)

- **هدف برش:** فرمان مالک pairشده بدون LLM؛ زمینهٔ برند الزامی؛ توقف = همان سیاست داشبورد؛ تأیید Intent فقط از مسیر `decideApproval`.
- **فایل‌های اصلی:** `packages/data/migrations/0005_telegram_context.sql`، `packages/orchestration/src/telegram.ts`، `packages/orchestration/src/execution.ts` (`findIntentInWorkspace`)، `packages/contracts/src/api.ts` (TelegramOwnerStatus)، `tests/acceptance/m4-telegram.test.ts`
- **فرمان‌های آزمون:** `pnpm typecheck` بدون خطا؛ `pnpm contracts:generate`؛ `pnpm test` → **۲۷۹ از ۲۷۹** موفق، صفر skip
- **محیط:** Windows 11، Node 26، PostgreSQL توکار، Bot API ساختگی؛ بدون api.telegram.org
- **نتیجه:** passed (کد + mock). تأیید زنده روی قصد انتشار واقعی در این برش ساخته نشد (بدون generate_drafts).
- **مانع‌ها:** توکن ربات زنده؛ نشانی staging برای M4.4؛ کارت تلگرام در مرورگر بازبینی نشد
- **برش پیشنهادی بعدی:** M4.4 نگاشت OpenAPI/مسیر سایت staging وقتی مالک بدهد
- **یادداشت:** `/stop` دیگر همهٔ فضای کاری را هدف نمی‌گیرد؛ بدون `/brand` رد می‌شود. Resume از داشبورد است.

### 2026-12-02 — Cursor Grok 4.6 — M4.2 جفت‌سازی تلگرام (mock)

- **هدف برش:** pair مالک با Bot API ساختگی؛ بدون ربات زنده و بدون ارسال از این چت.
- **فایل‌های اصلی:** `packages/data/migrations/0004_telegram.sql`، `packages/data/src/repos/telegram.ts`، `packages/connectors/telegram/src/`، `packages/orchestration/src/telegram.ts`، مسیرهای `telegram*` در `packages/contracts/src/api.ts`، `apps/api/src/app.ts`، `apps/worker/src/main.ts`، کارت داشبورد در `apps/dashboard/src/app/(app)/page.tsx`، `tests/acceptance/m4-telegram.test.ts`، `tests/support/harness.ts` (TelegramMock)
- **فرمان‌های آزمون:** `pnpm typecheck` بدون خطا؛ `pnpm contracts:generate`؛ `pnpm test` → **۲۷۶ از ۲۷۶** موفق، صفر skip
- **محیط:** Windows 11، Node 26، PostgreSQL توکار، `https://telegram.example.invalid` + fetch ساختگی؛ بدون api.telegram.org
- **نتیجه:** passed (کد + mock). pair زنده verified نیست.
- **مانع‌ها:** `NO_BOT_TOKEN` برای ربات مالک؛ فرمان‌های مدیریتی کامل (M4.3)؛ webhook (M8)؛ کارت تلگرام در مرورگر بازبینی نشد
- **برش پیشنهادی بعدی:** M4.3 فرمان‌ها → ActionIntent؛ یا M4.4 وقتی مالک مسیر API سایت را بدهد
- **یادداشت:** توکن در vault با AAD `brand_id=workspace_id`؛ هویت pair با `telegram_user_id` است نه username؛ `/stop` بدون LLM ثبت audit می‌شود ولی هنوز Intent اجرایی نمی‌سازد.

### 2026-12-01 — Cursor Grok 4.6 — M4.1 کانکتور سایت اختصاصی

- **هدف برش:** با تصمیم مالک (سایت‌ها وردپرس نیستند و API دارند) مسیر مقاله را روی `cms` پیاده کردن؛ نه WordPress و نه MCP روی هر سایت.
- **فایل‌های اصلی:** `packages/connectors/cms/src/`، `packages/security/src/outbound-url.ts`، `packages/orchestration/src/index.ts`، `packages/data/src/repos/identity.ts` (ساعت نشست برای آزمون)، داشبورد اتصال cms، ADR-034، `M4.md`
- **فرمان‌های آزمون:** `pnpm typecheck` بدون خطا؛ `pnpm test` → **۲۶۹ از ۲۶۹** موفق، صفر skip (۲۵۵ قبلی + آزمون‌های cms/SSRF)
- **محیط:** Windows 11، Node 26، PostgreSQL توکار، HTTP ساختگی؛ بدون سایت زنده
- **نتیجه:** passed (کد + mock). اتصال واقعی verified نیست.
- **مانع‌ها:** نشانی staging و token/OpenAPI سایت مالک نیست؛ تلگرام شروع نشده؛ فرم اتصال cms در مرورگر بازبینی نشد
- **برش پیشنهادی بعدی:** M4.2 تلگرام mock؛ یا M4.4 وقتی مالک مسیر API واقعی را بدهد
- **یادداشت:** انقضای نشست با `deps.now()` مقایسه می‌شود نه `now()` پستگرس؛ ساعت فریز آزمون (2026-11-11) بعد از ۷ روز تقویم واقعی نشست را مرده نشان می‌داد.

### 2026-12-01 — Cursor implementer agent — حذف STATUS-REPORT

- **هدف برش:** حذف `STATUS-REPORT.md` (اسنپ‌شات یک‌بارهٔ 2026-11-14 با M3 not_started)؛ منبع حقیقت فقط `WORK-REPORT.md` + `PROGRESS.md`.
- **فایل‌ها:** حذف `docs/implementation/STATUS-REPORT.md`؛ به‌روزرسانی این changelog؛ هیچ spec پذیرشی نام این فایل را نمی‌خواهد.
- **آزمون:** اجرا نشد (فقط مستندات).
- **نتیجه:** passed (مستندات).
- **مانع:** —
- **بعدی:** M4.1 طبق بخش ۶.

### 2026-12-01 — Cursor implementer agent — مستندات handoff

- **هدف برش:** ایجاد `WORK-REPORT.md` و همگام‌سازی PROGRESS/README/AGENTS برای agentهای بعدی.
- **فایل‌ها:** `docs/implementation/WORK-REPORT.md` (جدید)، `PROGRESS.md`، `README.md`، `AGENTS.md`.
- **آزمون:** اجرا نشد (فقط مستندات).
- **نتیجه:** passed (مستندات).
- **مانع:** —
- **بعدی:** M4.1 طبق بخش ۶.

### 2026-11-18 — (خلاصهٔ تاریخی) — بستن M3

- **خلاصه:** M3.1–M3.6 passed؛ ۲۵۵ آزمون؛ eval برند واقعی و m3-gate. جزئیات: [M3.md](M3.md)، [evidence/M3/m3-gate.md](evidence/M3/m3-gate.md).
- **مانع باز:** migration 0003 و brand:import روی DB مالک؛ worker برای رندر/متن.

### 2026-11-14 — (خلاصهٔ تاریخی) — بستن M1 و M2

- **خلاصه:** M1 ۱۵۴/۱۵۴؛ M2 ۱۶۸/۱۶۸ با fake و PostgreSQL توکار. [M1.md](M1.md)، [M2.md](M2.md).

### 2026-11-11 — (خلاصهٔ تاریخی) — بستن M0

- **خلاصه:** دروازه ۱۲/۱۲؛ قراردادها و capability register. [M0.md](M0.md).
### 2026-12-02 - Codex - بازیابی ورود محلی

- **Milestone:** ابزار تعمیر حساب مالک موجود، بدون پاک کردن workspace و برندها.
- **فایل‌ها:** `infra/local/reset-owner.ts`، `infra/README.md`، `docs/implementation/PROGRESS.md`، همین گزارش.
- **آزمون:** `node --check infra/local/reset-owner.ts` و `tsc --noEmit -p tsconfig.json` موفق؛ `db:status` توقف پایگاه داده را نشان داد.
- **نتیجه و مانع:** `db:start` با کد ۱ از `pg_ctl` متوقف شد؛ تغییر حساب در DB انجام نشد. هیچ رمز خام یا هش در مخزن و گزارش ثبت نشد.
- **برش بعدی:** راه‌اندازی پایگاه دادهٔ محلی در محیط مالک، اجرای فرمان بازیابی و بررسی ورود.


### 2026-12-11 — ChatGPT / GitHub connector — T03.1 / T03.2 foundation / T03.3 alias
- **هدف:** اصلاح اتصال کلید Zernio، شروع حذف وابستگی حساب به Zernio و پذیرش مدل رسمی openrouter/free.
- **فایل‌ها:** dashboard connections/page.tsx، contracts/src/connector.ts، orchestration/src/connections.ts، ai/src/openrouter.ts و ai.test.ts، ai/README.md، ADR-036، PROGRESS، M5-PLAN، T03-PROVIDER-REFACTOR.
- **آزمون:** اجرا نشد؛ تست واحد alias اضافه شد. Git clone از محیط محاسباتی به دلیل DNS ناموفق؛ GitHub connector برای خواندن و نوشتن کد استفاده شد.
- **نتیجه:** partial / untested؛ بدون انتشار و هزینه. اتصال env قبلی همچنان سازگار است. UI انتخاب حساب و مسیر media/preview هنوز Zernio-specific است. تنظیمات AI در UI، مدل محلی، harness و paid کامل نشده‌اند.
- **برش بعدی:** اجرای typecheck/contract check/تست‌های هدفمند، سپس migration + API/UI مدل و generic publishing lifecycle طبق [طرح T03](T03-PROVIDER-REFACTOR.md).


### 2026-12-11 — ChatGPT / GitHub connector — T04.0 deployment design
- **هدف برش:** بررسی master 6f762ea و طراحی استقرار Linux/Docker مستقل از T03، بدون تغییر کد اجرایی.
- **فایل‌ها:** T04-DOCKER-DEPLOYMENT.md، PROGRESS.md، DECISIONS.md، WORK-REPORT.md.
- **آزمون:** اجرا نشد؛ فقط بررسی سورس و مستندات. هیچ build، migration، فراخوانی مدل/انتشار، یا استقرار Linux انجام نشد.
- **محیط:** GitHub connector، بررسی فایل‌ها و مستندات Docker/Next/PostgreSQL.
- **نتیجه:** partial / design proposed؛ T04 و M8 باز هستند.
- **شواهد:** طرح T04 با baseline commit و gateهای صریح.
- **مانع:** محیط Linux مالک/دامنه/namespace/backup مقصد مشخص نشده؛ T03 هنوز آزموده و کامل نیست؛ سازگاری Chromium sandbox و image tags نیازمند تست واقعی است.
- **برش بعدی:** T04.1 Dockerfile/Compose و bootstrap/migration/secret adapter مستقل، بعد از review طراحی. مستندات مشترک در rebase با T03 حفظ و تلفیق شوند.

### 2026-12-11 — ChatGPT / GitHub connector — T04.1 Docker foundation
- **هدف:** first isolated Docker staging, no provider changes.
- **فایل‌ها:** .dockerignore, infra/docker/Dockerfile, compose.yml, scripts (entrypoint, bootstrap, migrate, init-secrets), README, apps/dashboard/next.config.ts, T04 plan, PROGRESS and this report.
- **آزمون:** Docker not installed in agent environment; git ls-remote failed DNS. No build, typecheck or smoke performed. Static review only; verified official Node tag and PG18 volume documentation.
- **نتیجه:** partial / untested. No live calls, deployment, publish or spend. Two images as design PR; provider egress blocked in staging. No changes to SQL or provider contracts.
- **مانع:** Linux build and real Chromium sandbox, dependency closure, role/migration, secret permissions, asset persistence, worker heartbeat, HTTPS, backup/restore and CI still need evidence.
- **بعدی:** fresh disposable Compose build, ps/logs and smoke; fix defects before merge. No real owner data.

### 2026-12-11 — owner / ChatGPT GitHub connector — T04.1 staging smoke + sandbox dependency
- **هدف:** verify fresh Compose deployment, recreate and media tools; address actual Chromium failure.
- **فایل‌ها:** infra/docker/Dockerfile, infra/docker/README.md, T04 plan, PROGRESS, WORK-REPORT and evidence/T04/staging-smoke.md.
- **آزمون:** owner ran Compose build/up/down/up/ps, migration logs and media CLI smoke at ea8a963. Both images built; bootstrap/migrate 0, PG/API/dashboard healthy at initial startup; worker running, dashboard owner-reported working. Rerun migrations 0, schema 0007. FFmpeg synthetic H.264 MP4 720x1280 verified by FFprobe. Chromium headless failed No usable sandbox. Added explicit Debian chromium-sandbox; fix not yet built/tested.
- **محیط:** Windows PowerShell 5.1, Docker Desktop Linux containers, Docker 29.5.3 / Compose 5.1.4; Debian 12 amd64 runtime. No real credentials/calls/spend.
- **نتیجه:** partial / failed Chromium gate; no master change. No full brand creation, owner-login persistence, actual Studio render, Vault/asset persistence or production Linux host verified.
- **شواهد:** docs/implementation/evidence/T04/staging-smoke.md; official Debian package https://packages.debian.org/bookworm/chromium-sandbox .
- **بعدی:** rebuild runtime, recreate API/worker preserving volumes, retry headless with sandbox intact; if namespace failure, investigate restricted OCI/host policy, not broad privilege grants. Then actual app render/Vault/asset tests.

### 2026-12-11 — owner / ChatGPT GitHub connector — T04.1 rebuild reliability
- Evidence: owner's `docker buildx history logs` showed registry.npmjs.org package download timeout (error 23) at 251.9s; apt stage canceled. Old runtime reused after failed build, so Chromium sandbox fix untested.
- Files: Dockerfile, infra/docker/README.md, T04 plan, PROGRESS, WORK-REPORT, staging smoke evidence.
- Change: manifest-only dependency layer, scoped locked cache, project-local virtual store and copy import, 300s timeout, four retries, concurrency four, apt retries. Existing frozen lockfile/security policy untouched. Reference: https://pnpm.io/docker and https://pnpm.io/settings .
- Result: partial / untested remediation; no Docker available in connector session; owner retest required. No provider changes, publication or spend.
- Next: build runtime successfully, then recreate api/worker and test Chromium without disabling sandbox. If npm still fails, investigate network rather than weakening TLS or supply-chain policy.

### T04.1 — pnpm 11 typed configuration correction (2026-12-11)
Owner rebuild at 8bbfbf8 failed immediately: `Expected concurrency to be a number from 1 and up, got 4 (string)` in pnpm 11.9.0. This is a Dockerfile CLI configuration regression, not another registry timeout. All 22 workspace manifests were recognized. Replace generic --config.* arguments in both install stages with typed camelCase YAML appended only to the container build-stage copy of pnpm-workspace.yaml (networkConcurrency: 4, fetchTimeout: 300000, fetchRetries: 4, enableGlobalVirtualStore: false, packageImportMethod: copy, storeDir: /pnpm/store). Existing repo YAML, lockfile, pnpm version and security policy unchanged; checked no duplicate top-level keys at base revision. See https://pnpm.io/settings . Retest pending; no new runtime image built, no sandbox proof. Do not recreate services until successful build.

### T04.1 — Chromium namespace diagnosis and staged integration (2026-12-11)
- Owner rebuilt runtime at 217561f successfully in 308.6s (manifest list sha256:41f1a9a1827a1734fdb78c5db39725f825f407d66c47567095ed3b15dd7ba0dc). API healthy, worker started after recreate. Both default Chromium tests failed namespace EPERM; `unshare --user --map-root-user true` failed in API. Isolated `docker run --rm --pull=never --network none --user node --security-opt seccomp=<profile> --entrypoint /bin/sh studio-runtime:t04-dev -c "unshare --user --map-root-user true && chromium --headless --disable-gpu --disable-setuid-sandbox --dump-dom about:blank"` succeeded (empty HTML DOM; non-fatal DBus warnings). Profile was Moby 9ee3204f0d0cfa19ca2c6a7b0fcf5a2b353954ae plus clone/setns/unshare allow rule. No real credentials or volumes mounted.
- Vendored that exact profile with license/source notice; API/worker only, no global daemon change. Added no-new-privileges as an additional hardening setting (not part of isolated test), root-owned executable wrapper for Chromium with user namespace sandbox, and synthetic actual HtmlRenderer/CDP smoke. Compose integration, no-new-privileges and actual application render are unverified until owner retests. No T03 source changes. The extra syscalls widen service-level seccomp; production security review and native Linux validation remain blockers, including evaluation of a separate secret-free renderer. No privileged mode, SYS_ADMIN or --no-sandbox.

### T04.1 — successful integrated Chromium render and cached build (2026-12-11)
Owner pulled 4b5be70, Compose config --quiet succeeded, runtime build succeeded in 34.0s (previous 308.6s, ~89% lower; differing source changes, dependency and apt layers CACHED). Manifest list sha256:17e8f187f95f1f151a17465cc1b65028032968950981fb2a2fa483d577c5ff21. Recreated api/worker, API healthy in 13.1s, worker started. Both `exec api node infra/docker/scripts/smoke-render.ts` and corresponding worker command emitted `Studio HTML renderer smoke PASS: PNG 128x96, CDP measurement verified`. The user's accidental execution of the expected output as a PowerShell command is unrelated. Integrated non-root Chromium namespace sandbox, no-new-privileges, and actual HtmlRenderer synthetic CDP smoke pass on Docker Desktop Linux containers. Native Linux host, production security review (service-wide seccomp relaxation), full publishing workflow, worker job processing, DB-backed vault/asset workflows and owner persistence still open. Next: synthetic encrypted shared-volume fixture across recreation using actual Vault class and mounted master key; no real provider credentials. T04 remains open; PR draft.

### 2026-12-11 — ChatGPT / GitHub connector — T05.2A
- CMS protocol dispatch, OAuth/pinned HTTPS, strict draft receipt, connection form and OAuth metadata, mock tests and scoped CI. No schema migration. No T03/T04 branch edits.
- Tests not run locally (Node22, git DNS unavailable); CI pending. Mock is not account evidence. Draft action not wired to worker; publication denied pending signed approval bridge. Next: review CI, then T05.2B and staging. See T05-STUDIO-CONTENT.md.

### T05.2A — CI correction

CI run 48789769156: Node 26.4.0, pnpm 11.9.0, frozen install and supply-chain checks passed. Typecheck failed on TS1294 (three constructor parameter properties incompatible with erasableSyntaxOnly) and TS2353 (autoSelectFamily not in HTTPS RequestOptions). Replaced parameter properties with explicit readonly fields and removed unsupported option; family: 4 and validated socket DNS lookup remain. Rechecked actual Luca audience and receipt fields against a9eecf9. No relaxation of tsconfig, tests, lockfile or security gates. Contract check and tests skipped by first failure; new CI pending.

### T04.1-Integration — 2026-12-11
Owner-approved synchronization of Docker branch d4e22b9 with master 797793b (T03 + merged T05.2A). Merge preserves both parent histories. Three shared documents contain append-only changes; both sets retained. No application source conflict; all master-only files preserved byte-for-byte; Docker-only files preserved except updated integration evidence/docs. Workspace manifests, lockfile and dependency policy unchanged. Previous owner smoke: API wrote synthetic encrypted fixture; down/up recreated all services; worker verified shared volume, mounted master key, decryption and brand binding (`T04 shared volume + Vault encryption VERIFY PASS`). Cleanup not yet confirmed. Prior render and persistence evidence is for pre-integration source, not a pass on the merged revision. Next: owner build both images on merged branch, recreate staging containers, repeat migration/readiness/renderer and verify fixture before cleanup. T05.2A outbound live CMS calls intentionally remain blocked by internal-only staging networks; no live credentials or publication. PR #4 is not included unless merged into master and synced. Production security, backups, native Linux and full workflow remain open. PR #2 stays draft until integration smoke and master freshness check; no master write in this step.

### T04.1-Integration — dashboard pnpm configuration regression (2026-12-11)
Owner pulled 57e4e5f successfully; merged build failed in dashboard build, not in frozen dependency install. History yha170pk8nmixjclje0414tno: 22 workspaces, 91 packages installed (83 reused, 8 downloaded); supply-chain verification passed for 124 entries; pnpm then attempted a second install after source COPY and aborted with ERR_PNPM_ABORTED_REMOVE_MODULES_DIR_NO_TTY. Likely cause: source COPY overwrote Docker-only workspace configuration, changing store/layout settings between install and build. Dockerfile fix 18e8973 restores exact build-stage YAML after source COPY in both targets; mounts same store for dashboard build, sets typed verifyDepsBeforeRun: error to fail closed rather than reinstall, and CI=true for noninteractive build. Package scripts, frozen lockfile and security checks unchanged. Prior dependency layers unchanged for cache reuse. No source changes to T03/T05, no master update. Fix not yet executed in Docker; integrated image build and smoke remain pending. pnpm 11 release notes: https://pnpm.io/blog/releases/11.0 .

### T04.1-Integration — acceptance of staging foundation (2026-12-11)
Owner rebuilt both runtime and dashboard images successfully in 54.8s after the pnpm workspace fix (18e8973; tested branch head 7724699). Runtime manifest list sha256:ebd8aaf007b3893122778472a455b304c1de7b480b48c69d48857daa6cacec34. Compose up succeeded: PostgreSQL/API/dashboard healthy, bootstrap/migrate exited 0, worker running (no worker healthcheck). Migration: 0 applied, schema 0007. Actual HtmlRenderer synthetic smoke PASS in both API and worker (PNG 128x96, CDP measurement verified). Dashboard health confirmed on a second ps -a after startup. Evidence from owner Docker Desktop Linux container console, not independently run by agent. Previous shared-volume/Vault fixture verification passed before integration; cleanup, full DB-backed Vault/asset workflow, authenticated dashboard interaction on integrated revision and real worker job processing not confirmed. Master 797793b unchanged at review, PR #2 clean and zero commits behind. Owner authorized merging staging foundation after dashboard health gate; no production promotion. Only documentation changed after this tested revision. T04.1 integration gate passed for staging; T04 remains open for backup/restore (T04.2), security review of seccomp and native Linux, registry/CI, HTTPS, controlled provider egress and full workflow acceptance. No real credentials, external publish or spend. T05.2B PR #4 is separate.

### 2026-12-11 — ChatGPT/GitHub connector — T05.2B

## T05.2B — signed publication pilot (2026-12-11)
Companion Luca branch feature/t05-delegated-content-approval, initial commit f50c693. Studio uses the existing article_publish ActionIntent, not a bypass or standalone draft action: human approval first, then remote draft and signed publish. Structured JSON is the immutable revision text (manual editing supported; generator-specific structured output/preview UX remains open). Sample brands/items cannot be sent; explicit human approval even auto_scoped, target binding to exact connection/origin/client/key/public origin/secret reference, and current policy revision. Worker rereads approval and current role, revision, pause, active capability, schedule and destination after draft and immediately before issuing signature. No signing endpoint or LLM/tool.
Operator config (not connection form): STUDIO_CONTENT_V2_ORIGINS and STUDIO_CONTENT_APPROVAL_AUTHORITIES JSON keyed by connection UUID, value {origin,public_origin,client_id,key_id,private_key_path}. Metadata may be shared API/worker; private RSA key file mounted read-only only in worker. Per-client key (not OAuth secret), RSA PKCS1 SHA256, 90s max or remaining approval TTL. No secrets in repo, logs, or chat. Luca trust configured separately. On health, signed_v1, correct key id and publish scope allow FIRST_LIVE_AUTHORIZED, never verified by health. Exact receipt checks and distinct draft/publish keys; 404 during reconciliation remains unknown. A crash before publish may require manual recovery rather than blind resend; no automatic retry after uncertain outcome. Existing v1 and Zernio behavior preserved. No new Studio DB migration or public contract schema.
Test: new real PostgreSQL Studio worker acceptance with injected remote HTTP and ephemeral RSA key verifies no dispatch before approval, pause between draft and sign, actual signature, and lost response reconciliation without repeat publish. Scoped CMS tests, typecheck, contract check and this acceptance in CI. Tests not yet run locally, CI pending. No live connection/publish, no production deployment. Structured LLM generation/preview and full staging remain open; key rotation/revocation and independent security review required. T03/T04 branches untouched.

### 2026-12-11 — T05.2B / T04.1 synchronization
Merged master 00731ea into T05.2B branch; three documentation overlaps resolved by preserving full T04 master text and appending T05 additions. All Docker/Next configuration files preserved byte-for-byte; no production deployment. Previous T05 CI run 48793576542 passed 20 tests; post-sync CI and security review pending. Base compose intentionally has no external API/worker egress or approval-key mount. Staging integration requires reviewed opt-in egress and worker-only key mount; not enabled here.

## T05.2B — post-T04.1 synchronization and security review (2026-12-11)
Merged master 00731ea as second parent of 53c3b52. All 16 nonoverlapping master changes, including every Docker/config file and T04-specific evidence, verified by identical Git blob SHA; three shared docs merged by retaining full master contents then appending T05-only additions. Twelve nonoverlapping T05 files verified unchanged. Post-sync run 48798284819 passed frozen install, typecheck, contracts check, 19 CMS tests and 1 disposable PostgreSQL worker acceptance (20/20, zero skip). No Docker rebuild/run claimed. Base compose intentionally isolates API/worker from external egress; no key mounted and no signing enablement added. T05.2C requires reviewed opt-in egress for site probe/token and publication only, exact allowed origins, separate private RSA key mounted read-only exclusively to trusted worker, key ownership/permissions checked with container UID, API sees only metadata, no secrets in logs/image or build context. Preserve T04 security posture; do not attach unrestricted public network to worker or share signing key with API.
Security source review: explicit human approval even auto_scoped; worker rereads current policy, role, content hash/revision, destination and capability before signing; connection-bound authority metadata from deployment config, Vault OAuth separate from signing key; scoped token, pin checked public IPv4 DNS/TLS, no redirects; distinct draft/publish keys and ambiguous 404 never resend; receipt reconciliation verifies destination/identity/revision. Remaining boundaries: trusted site must honor receipt contract; independent .NET/Node live wire test and key rotation/revocation test pending; short signed in-flight window cannot be recalled by pause after signing; actual key isolation, controlled egress, live TLS and production hardening unverified. Luca review found legacy activation bypass T05-SR-01; fix pushed to Luca branch 9317f90, new CI pending; existing ImageSharp advisory tracked there. Independent security reviewer unavailable in current chat; keep both PRs draft. No production changes, no live publication; no T03/T04 branch edits. T05 remains open.

### T05.2B-R — follow-up security hardening (2026-12-11)
Reviewed signed approval and reconciliation source; v2 write 404/429 now unknown, no auto-resend on NOT_FOUND for bound/current v2, no reconciliation of unbound v2 destination. Added scoped regression cases. Companion Luca delegated-mode revocation marker and master deployment risk recorded in T05-STUDIO-CONTENT.md. No Docker execution, independent reviewer, production changes, or merge; CI pending. T04.2 branch untouched.


### T05.ARCH.2 — owner-approved MCP-first direction (2026-12-11)
Agent: ChatGPT via GitHub connector, architecture documentation only. Baseline 5d55f04; companion Luca fb4a044. Read AGENTS, CLAUDE, implementation README, T05 docs, decisions/progress and work-report context. Files: T05-MCP-FIRST.md, T05-STUDIO-CONTENT.md, DECISIONS.md, PROGRESS.md, this report. Prior CI 48803669377 passed 20 CMS + 1 PostgreSQL worker test, typecheck/contracts; no new runtime tests for docs-only slice. Actual SDK compatibility, real MCP C#/TS wire, independent review, staging, controlled egress/key mounts and REST retirement all pending. T04.2 branch untouched. Next: Luca contract and protected MCP implementation (A), then Studio typed connector (B). Both PR #4 remain draft.


### T05.ARCH.2B.1 (2026-12-11)
ChatGPT via GitHub connector, Studio baseline c30a3ac; companion Luca ee1b918 CI 73/73. Added typed MCP session seam, fixed metadata/resource, OAuth scope/identity envelope checks, signed resource and intent binding, strict transport boundary, mock tests and scoped CI. No SDK or lockfile change: local Node22.16/pnpm absent/npm DNS EAI_AGAIN, latest v2.5.0 below 7-day release age; review eligible SDK version and actual lockfile before runtime composition. Runtime factory absent, profile fails closed, no dashboard exposure. No real network or publication, Docker or T04.2 changes. CI pending. Next ARCH.2B.2 SDK/runtime/UI + PostgreSQL worker acceptance; ARCH.2C cross-runtime.


### T05.ARCH.2B.2 — dependency preflight (2026-12-11)
ChatGPT via GitHub connector. Baseline Studio 53a6bc1 / Luca ee1b918; Studio CI 48811270885 successful. Read project AGENTS, connector README, dependency policy, architecture and frozen contract, latest progress/work-report sections. Local execution blocked by Node22.16/no pnpm and DNS. Candidate 2.4.0 age-eligible, 2.5.0 Dec 8 age-ineligible; bundled validator hardening and package import evidence need review. Files: .github/workflows/t05-mcp-sdk-preflight.yml and T05 documentation only. Preflight generates real candidate lock in isolated PR CI, retains existing policy, checks frozen install with scripts disabled, ESM import, audit, licenses; CI not yet verified. No SDK runtime/UI/lock promotion, no T04.2/Docker/production/merge. Next review artifact and pinned SDK before activating factory and dashboard. Project agents not runtime-executable in chat.


### T05.ARCH.2B.2 — SDK composition (2026-12-11)
ChatGPT via GitHub connector. Candidate preflight passed, artifact 16537913141 downloaded and SHA-256 checked, exact three blobs verified against CI diff. Added catalog/CMS dependency and generated lock, mcp-sdk.ts and mcp-sdk.test.ts, composition root and dashboard profile, SDK wire-backed real Studio PG worker acceptance, scoped workflow tests and dependency docs. Retired one-off generation workflow (evidence in run/history). Source reviewed official SDK v2.4.0 client/transport; no automatic auth/step-up/reconnect or remote schema compile, local GET 405 and resource-only guarded POST; local envelope validation plus existing domain/security controls. Scoped CI pending. No new DB migration, Docker, T04.2, live publication, production or merge. Local Node/pnpm/DNS limitation remains; no specialist agents executable here. Next: review CI, fix failures, then ARCH.2C actual C#/TS protocol and DB tests.


### T05.ARCH.2B.2 — CI gate passed (2026-12-11)
Implementation f37c530bc0c81d21e2b116cdd0ed089481916153; [CI run 48815726345](https://github.com/hamidrezafallahi/Studio/actions/runs/48815726345), job 150090774048: frozen install, typecheck, contracts check, 30 connector tests and 2 actual Studio PostgreSQL worker acceptance tests passed; 32/32, zero failed/cancelled/skipped. Official TS SDK on guarded mock HTTP, not actual Luca wire; the REST test is an independent legacy regression, not fallback. Dashboard selection typechecked; browser interaction and independent security review not yet performed. ARCH.2B.2 scoped implementation/CI gate passed; ARCH.2C ready to start but not passed. See [cross-runtime acceptance plan](T05-MCP-CROSS-RUNTIME.md). No merge, production, Docker, external publish or T04.2 changes.


### ARCH.2C.1 — first cross-runtime CI implementation (2026-12-11)
Both companion PRs are public and remain draft. No extra GitHub token required. Studio PR #4 owns a test-only Kestrel fixture copied only into Luca Application.Tests in the runner, pinned to ee1b918; no Luca source or production host changes. Real OpenIddict/SDK/MediatR/ArticleCapabilityHandler, committed migrations, separate disposable Luca content and identity DBs and actual Studio test cluster. Fixed CI-only TLS routing to 127.0.0.1 with trusted ephemeral cert and original hostname verification; actual application transport unchanged. No credentials outside synthetic fixture. Node worker uses actual approval, pause, tampered/expired/wrong-key attempts, lost successful response, simulated temporary 404 followed by real receipt; C# asserts persisted ledger, active blog count and canonical signature digest. OAuth negative scope/resource cases and schema discovery use actual wire. Workflow requires one passed test and evidence, no skip. Initial CI pending. Remaining acceptance includes additional revocation/disabled flag/tenant/destination mutations across runtimes and independent review; existing baseline tests continue covering their component-level controls. No production, master, merge, or T04.2 changes.


### ARCH.2C.1 — real C#/TypeScript wire gate passed (2026-12-11)
Tested Studio head 95aaf7ec75d10ce1ed02c6649a4d5df4ea6d6f5f, pinned Luca ee1b9183c133d72f1b189411ec43bff3d61c4562. [Cross-runtime run 48818349597](https://github.com/hamidrezafallahi/Studio/actions/runs/48818349597), job 150100088235, success; TRX required exactly 1 test passed (no skip), plus evidence counters. Actual Luca Kestrel HTTPS, official C# MCP SDK, OpenIddict, real ArticleCapabilityHandler via MediatR, committed migrations/model-drift checks on separate disposable PostgreSQL content/identity databases, actual TypeScript SDK and Studio PostgreSQL worker. CI-only exact loopback routing uses ephemeral TLS certificate with hostname verification; not a claim of production DNS/egress or full deployed API startup. Synthetic credentials/key, no real accounts. Logs: "T05 cross-runtime DB PASS: 5 drafts, 1 active article, 1 published ledger, identical canonical SHA-256"; "Cross-runtime acceptance: 1/1 passed; 5 draft requests, 4 publish attempts, 1 actual publication". Assertions cover OAuth no token/wrong or absent resource/legacy token/reader-only scope; actual discovery/schema and read health; no draft before human approval; pause before signing; actual C# 403 on tampered signature, expired assertion, wrong key ID; valid signed publication; intentional post-commit response loss and simulated transient 404 then actual receipt reconciliation without another write; matching DB ledger/active count, signature hash and canonical SHA-256 across runtimes. No REST request allowed by test transport. [Regression run 48818349715](https://github.com/hamidrezafallahi/Studio/actions/runs/48818349715), job 150100088921: 30 connector + 2 Studio PG acceptance tests passed, zero failed/cancelled/skipped, frozen install/typecheck/contracts passed. Prior attempts 48817537233 (orphaned Luca gitlink checkout) / 48817536894 (HeadersInit not in Node-only TS config) corrected by 7db5be7 and 086994c; 48817815709 built and migrated but fixture DI validation failed because MediatR assembly scanning registered unrelated commerce handlers; 95aaf7e restricts fixture registration to actual ArticleCapabilityHandler without disabling DI validation. No application source changes in this slice. Both PRs remain draft; Luca branch/master, Studio master, Docker and T04.2 untouched. Project agents are not independently executable in this chat; direct connector/CI work.
Status: ARCH.2C.1 passed; overall ARCH.2C remains in_progress pending additional negative cross-runtime coverage for current grant revocation and disabled flags, wrong audience signature, tenant/destination/revision mutation and public catalog isolation, plus review. Component-level Luca baseline covers several of these but does not substitute for combined wire evidence. Next ARCH.2C.2: extend fixture against real server, retain existing CI and supply-chain gates; do not merge or enter production/staging acceptance yet. Independent security review and actual deployed TLS/egress/key isolation remain later gates; existing Luca ImageSharp advisory unchanged.


### ARCH.2C.2 — negative cross-runtime security acceptance passed (2026-12-11)
Exact tested Studio 7dfb058fb554ca73f458f6eb7d14cf680ae86f1f; pinned Luca ee1b9183c133d72f1b189411ec43bff3d61c4562. [Cross-runtime CI 48824340047](https://github.com/hamidrezafallahi/Studio/actions/runs/48824340047), job 150121354464, success, TRX exactly one passed/no skip; logs: "T05 cross-runtime DB PASS: 16 drafts, 1 active article, 1 published ledger, identical canonical SHA-256; 4 actual server fault transitions"; "Cross-runtime acceptance: 1/1 passed; 16 draft requests, 11 publish attempts, 10 denied, 1 actual publication; 5 local denials". Real Kestrel HTTPS/official C# and TS SDKs/OpenIddict/MediatR/ArticleCapabilityHandler and disposable PostgreSQL remain unchanged. Actual catalog handler now seeded with visible and inactive products; public tool list only search_products, real query excludes inactive, public endpoint cannot publish even when a workload token is supplied (token-bearing discovery remains catalog-only). Read-only and wrong-resource/legacy token tests retained. Real separate Studio workspace, authenticated outsider, foreign scope RLS query and approval/read denials. Actual second MCP client with full scopes cannot obtain another client's draft receipt or publish its article. Five local denials after real draft: pause, changed public destination binding, new immutable content revision, removed approver workspace membership, changed policy revision. Ten observed server denials: tampered signature, correctly signed expired assertion, unknown key, correctly signed legacy-origin audience, publish disabled, delegated approval disabled, service disabled, removed persisted resource grant after token issuance, wrong client, mismatched revision. Four enumerated server fault transitions are limited to the CI-only Kestrel fixture on loopback; no control endpoint or production code change. Exact same bearer works again after test-only grant restoration, demonstrating current permission rejection rather than token expiry; this is a temporary grant-removal test, not a claim of full provisioning CLI revoke-token cross-runtime coverage. Membership removal uses disposable schema owner only (studio_app deliberately lacks DELETE on memberships); ACL/RLS unchanged. Negative assertions counted outside connector catch, all unpublished ledger rows inactive with no publish/approval fields. Actual committed publication response lost; transient 404 simulated after real response, positive reconciliation only, same canonical digest and receipt; zero unexpected connector paths; no REST fallback or duplicate publication. Separate public/foreign probes do not count as worker publish attempts. [Regression CI 48824340049](https://github.com/hamidrezafallahi/Studio/actions/runs/48824340049), job 150121354892: 30 connector and 2 actual Studio PG worker tests passed, zero failed/cancelled/skipped, frozen install/typecheck/contracts passed; Luca compiled, both committed migrations/model-drift checks passed in cross-runtime gate. Initial e94863b run 48824045559/48824045521 failed TS7022 (fixture counter inference); e66e464 uses disposable DB operator for removal without changing ACL and counts unexpected connector paths; 7dfb058 explicitly types counter and passes both workflows. No dependency, migration, production runtime, Docker, master, merge or PR #5 change. Both companion PRs remain draft.
Gate status: ARCH.2C.2 scoped acceptance passed. Overall ARCH.2C is still NOT release-approved. Next ARCH.2C-R independent security review of both PRs and exact CI evidence. Independent specialist runtime unavailable in this chat; do not describe self-review as independent. Review candidate CR-R01 (source observation, not an observed false publication): content-v2.ts publishedReceipt checks shape and exact supplied expected fields; immediate response binds id/snapshot_hash/draft_version/external_approval_id, whereas execution.ts articleOperation supplies only intent_id/content_id/revision/content_hash for reconciliation. The original operation key, authority and client/resource are still checked, and the actual C# receipt/ledger passed; however a contradictory but well-shaped receipt for the same key has not been tested for all draft/approval fields or exact slug. Independently assess need to persist a non-secret immutable pre-dispatch binding, compare exact receipt during reconciliation, cover altered receipt/crash/retry and old-intent migration safety, without enabling automatic resend. Keep this as explicit review item before staging. Existing ImageSharp advisory, deployed TLS/egress, stable key custody, owner-authorized staging publication, REST retirement and dashboard browser verification remain separate gates. Never merge Luca master (auto deploys production).


### T05.ARCH.2C-R — developer security remediation verified (2026-12-11)
See [T05-MCP-SECURITY-REVIEW.md](T05-MCP-SECURITY-REVIEW.md) for CR-R01 exact durable pre-dispatch receipt commitment and CR-R02 active human approver recheck, review boundaries, evidence and independent handoff. Exact tested Studio 5574ab555e0fdf7d38cb7358c77a5026dcf66dd8, Luca ee1b9183c133d72f1b189411ec43bff3d61c4562 unchanged. CI 48826629994 passed 30 connector + 3 Studio real PG worker tests, frozen/typecheck/contracts; CI 48826629878 passed 1 actual C#/TS TLS/PG cross-runtime acceptance, 17 drafts, 11 publish attempts, 10 server denials, 6 local denials, exactly 1 actual publication and canonical hash match, 11 durable commitments before sends, 1 contradictory receipt rejected. No schema/dependency change; old intents missing evidence cannot be auto-proven, committed intents cannot be blindly retried. Independent security reviewer unavailable in developer chat; next T05.ARCH.2C-R-I separate reviewer, no release authorization. No production/master/merge/Docker/T04.2 changes. Existing ImageSharp and deployment gates remain.

## T05.ARCH.2C-R-I — independent source review (2026-12-11)
Status: **REQUEST CHANGES / review gate blocked**. See [T05-MCP-SECURITY-REVIEW.md](T05-MCP-SECURITY-REVIEW.md) for independent source findings IR-01 (approval TOCTOU), IR-02 (public destination not bound before site write), IR-03 (DB write-once residual risk), IR-SC01 (existing ImageSharp release blocker). Exact reviewed Studio cfbf67840b1cebacb08d53f77beec9405f56e4bf, tested 5574ab555e0fdf7d38cb7358c77a5026dcf66dd8; Luca ee1b9183c133d72f1b189411ec43bff3d61c4562. Prior CI 48826629994 (33 tests), 48826629878 (1 real wire), Luca 48808430236 (59), 48808430211 (14), 48808430146 frontend independently verified; no new tests run. Source findings not reproduced in new runtime tests. Docs-only reviewer session, no executable specialist subagents, no code/migration/dependency/Docker/PR #5/master/production changes. Next T05.ARCH.2C-R-FIX then independent R-FINAL; T05.2C.1 blocked pending approval. Both PRs remain draft.


### T05.ARCH.2C-R-FIX — IR-01 initial implementation (2026-12-11)
Scope: existing Studio PR #4 only. Source review confirms IR-01 authorization race. Lock intent, brand, connection, content, capability, active user/workspace membership and applicable brand membership before local signature; parent locks fence new immutable policy/revision/approval rows via existing FKs. Local authorization linearizes at durable receipt-commit transaction commit; no remote I/O or distributed revocation claim. Fresh issuance clock after key read, clamp to intent and approval expiry, recheck time/capability before commitment. Add deterministic real PG lock-wait regression for disable-wins and authorization-wins, using separate connections and pg_blocking_pids, test-only fault seam. CI NOT VERIFIED; regression reproduction on baseline not yet executed. IR-02, IR-03, ImageSharp and real cross-runtime final validation remain open. No merge/deploy, T04.2/PR #5 or production changes. Direct implementation via connector; project specialist runtime unavailable.


### T05.ARCH.2C-R-FIX — IR-02 signed destination (2026-12-11)
Luca companion implementation 954bdc79f9a82420df64babbb9ec9d76dc887c9b pinned in cross-runtime CI. Dedicated MCP uses canonical content-approval-v2: previous field order with v2 version and exact public URL appended, no terminal LF. No new transport DTO; legacy REST canonical v1 preserved, no fallback on MCP. Worker checks connector-derived URL against approved revision slug and authority before signing; remote derives the same URL from configured public origin and stored slug at both signature checks. Cross-runtime negative injects public-origin drift only on isolated server request; expected 18 drafts, 12 publish attempts, 11 server denials, 6 local denials, one actual synthetic publication, 12 pre-dispatch commitments. No observed test results yet for this revision. IR-03 and dependency gate open.


### T05.ARCH.2C-R-FIX — IR-03 scoped DB defense (2026-12-11)
Add forward migration 0008_article_receipt_write_once: invoker-rights trigger rejects marker-bearing insert, invalid initialization (must append exactly one valid SHA-256 field to a bound executing non-sample article target with version increment), and later target/marker rewrite or removal. No backfill, grant change, RLS change, prior migration modification or broad ACL rewrite. Ordinary state/result transitions remain permitted. Test direct SQL with actual studio_app and RLS (rewrite/remove/destination change, insert marker, non-executing initialization, cross-tenant update) and existing successful worker/reconciliation. Does not stop a compromised app from fabricating a valid first commitment or manipulating other domain records; trusted worker remains authorization boundary. CI pending. IMPORTANT integration dependency: T04.2 PR #5 explicitly supports schema 0007 only. Do not modify that PR; a separately coordinated review of T04 backup/restore schema 0008 compatibility is required before applying this migration on any operational environment. No live migration, merge, or deploy.


### T05.ARCH.2C-R-FIX — baseline reproduction and upgrade gate (2026-12-11)
Fixed exact Studio 7b4b61848b641e3727ba0a2fb618354c55917df6: regression run 48832260462 passed 30 connector + 3 actual PG worker tests, and real wire run 48832260446 passed 1/1 against Luca 954bdc79f9a82420df64babbb9ec9d76dc887c9b (18 drafts, 12 publish attempts, 11 server denials, 6 local denials, one synthetic publication, canonical hash match, 12 commitments before sends). Luca 48831743848 59/59, 48831743875 14/14, 48831743825 frontend success, migration guards unchanged. New targeted baseline workflow checks out pinned OLD refs in disposable CI, patches ONLY test fixtures to deterministically exercise old race/destination drift, then applies 0008 to actual populated old Studio schema. Expected old vulnerable behavior is evidence, not acceptable new behavior. No baseline branch modification, no application source change in this slice. Baseline CI pending. ImageSharp NU1903 still present; official fixed versions 3.2.0/4.1.1 require a valid build-time license key. Owner eligibility/credential or approved replacement required; no ignore/suppression or unlicensed upgrade. No staging, merge, production or T04.2 changes.


## T05.ARCH.2C-R-FIX — verified developer handoff to T05.ARCH.2C-R-FINAL (2026-12-11)
Status: IR-01 and IR-02 reproduced on pinned baseline and remediated with targeted regression evidence; IR-03 scoped DB hardening implemented and upgrade verified. **Developer remediation complete for these findings, independent review pending; NOT merge/deploy/production approval.** IR-SC01 remains open and release-blocking.
- Studio tested ref: 611abd8462a2dc26434bf444daeae9c0015d2416; Luca tested/head: 954bdc79f9a82420df64babbb9ec9d76dc887c9b. Runtime implementation commits: Studio 5f57331992a7e0d1297444762fcc69e1fde1b039, fa6c1ff61c61615cd6fa59657c06ffc48cfc6a24, 7b4b61848b641e3727ba0a2fb618354c55917df6; Luca 954bdc79f9a82420df64babbb9ec9d76dc887c9b. Studio 611abd8462a2dc26434bf444daeae9c0015d2416 adds only reproduction fixtures/workflow and documentation. Both PRs #4 draft, no merge. This final evidence append is docs-only.
- IR-01 real PostgreSQL concurrent connections and observed lock waits: old baseline 4619b0565ca9035681f17b2207a28667ba249547 permits mock send after a real committed revocation before old signer; fixed worker tests verify disable-wins and authorization-wins, fresh clock/expiry and receipt commitment before dispatch. Local linearization is durable transaction commit; no claim of atomic distributed revocation after commit. No network I/O in locked transaction; possible contention/deadlock fails closed, no blind resend.
- IR-02 old Luca ee1b9183c133d72f1b189411ec43bff3d61c4562 accepts changed public origin and commits publication in disposable DB. Fixed dedicated MCP canonical content-approval-v2 signs exact URL, legacy REST v1 is unchanged (not a fallback). Real TLS wire test denies public origin drift before site publication, validates matching canonical hash and actual ledger state.
- IR-03 migration 0008_article_receipt_write_once adds a limited invoker-rights trigger. Actual studio_app negative SQL cases and cross-tenant RLS tested; existing marker/target immutable, invalid marker initialization/insert denied, normal state/result transitions work. Populated 0007 upgrade retained old and committed rows, removal denied. No backfill, RLS/grant weakening, or prior migration edits. Does not protect all fields or prevent a fully compromised app from fabricating a valid initial marker. Operational integration gate: T04.2 backup/restore supports 0007 only; separately coordinate reviewed 0008 compatibility BEFORE applying 0008 outside disposable CI. PR #5 untouched.

### Final CI evidence (job logs inspected)
- Studio targeted: [48833191439](https://github.com/hamidrezafallahi/Studio/actions/runs/48833191439), job 150152826685, merge checkout 9ed2c81 of exact 611abd8462a2dc26434bf444daeae9c0015d2416 into 00731ea: frozen install, typecheck/contracts passed, 30/30 connector + 3/3 real PG worker, zero failed/skipped.
- Studio actual TLS C#/TS/PG: [48833191613](https://github.com/hamidrezafallahi/Studio/actions/runs/48833191613), job 150152828017, exact Studio and Luca refs above, committed migrations/model drift checks pass, 1/1 no skip; 18 drafts, 12 publish attempts, 11 server denials, 6 local denials, 1 active article/1 published ledger in disposable DB, same canonical SHA-256, 5 actual server fault transitions. Workflow verifies 12 commitments before sends and contradiction rejection. No live publication.
- Baseline proof: [48833191650](https://github.com/hamidrezafallahi/Studio/actions/runs/48833191650), both jobs successful. Studio job 150152828286 prints IR01 BASELINE REPRODUCED and IR03 UPGRADE PASS; Luca job 150152827708 prints IR02 BASELINE REPRODUCED (2/2 tests). Fixtures only patched in temporary pinned baseline checkout, runtime source unchanged. Positive reproduction denotes old vulnerable behavior, not acceptance of it. Actual populated schema migration 0007 -> 0008 verified.
- Luca [48831743848](https://github.com/hamidrezafallahi/luca-dev/actions/runs/48831743848) job 150147694546 59/59 article/content tests; [48831743875](https://github.com/hamidrezafallahi/luca-dev/actions/runs/48831743875) job 150147693893 14/14 identity; [48831743825](https://github.com/hamidrezafallahi/luca-dev/actions/runs/48831743825) frontend success; both migration/model drift checks green. 107/107 targeted fixed-code tests across separate runs (baseline proof additional, not included); no failures/skips in counted suites. No full independent re-review performed.

### IR-SC01 legal/technical dependency path (open)
NU1903 for SixLabors.ImageSharp 3.1.11 persists in Luca and cross-runtime build logs; GHSA-v76p-62qx-wwq2 / CVE-2026-106118 high. Vendor advisory https://github.com/SixLabors/ImageSharp/security/advisories/GHSA-v76p-62qx-wwq2 lists 3.2.0 and 4.1.1 as minimum fixed versions for this CVE (verify latest supported patched release and full audit before choosing). UploaderService restricts decoder configuration to JPEG/PNG/WebP; this narrows TIFF exposure but is not a dependency fix or comprehensive reachability proof. Existing suppressions not expanded or changed; review separately. Vendor https://docs-v3.sixlabors.com/articles/imagesharp/index.html and https://licensing.sixlabors.com/ describe build-time licensing and Community eligibility (including qualifying businesses under USD 1M annual gross revenue). Owner must verify actual eligibility/terms; if not eligible, obtain commercial license or approve vetted replacement. Do not infer eligibility or circumvent licensing. If licensed, use appropriately scoped key with approved build secret handling (never paste into repo/chat/log; review Docker/CI build configuration separately), test compatible patched release with Release builds, full transitive NuGet audit, JPEG/PNG/WebP valid/malformed/oversized inputs and decoder allowlist regressions. Alternative SkiaSharp/Magick.NET requires license/native runtime and CVE audit plus equivalent processing/decoder tests; not approved or implemented here. No dependency upgrade or suppression; release remains blocked.

### R-FINAL instructions / remaining gates
Independent reviewer: compare original reviewed refs to exact tested refs and final docs-only HEAD; inspect lock ordering, linearization, expiry, failure paths and deterministic tests; exact signed URL and dual-runtime canonical encoding, reject drift/v1 MCP downgrade; trigger scope and upgrade, tenant isolation, receipt commitment, idempotency/reconciliation, shared handlers and no REST fallback. Verify CI logs (including baseline sentinels and real wire). Decide APPROVE or REQUEST CHANGES for scoped code independently. No staging until independent gate accepted and other required gates satisfied. Explicitly track IR-SC01, 0008/T04 compatibility, pending signed intents/reconciliation, worker credential/egress and owner-authorized staging acceptance, REST retirement separately. No production authorization. No code change to T04.2/PR #5, master, deployment, Docker or real publication. Project specialist runtime unavailable; developer implementation and verification via connector, not independent review.

## T05.ARCH.2C-R-FINAL — final scoped security re-review (2026-12-11)
Status: **APPROVE (scoped code security gate only)** for IR-01/02/03, exact reviewed/tested Studio 222fdb5f56e324603c341698ce4e3c5b8d8937c7, Luca 954bdc79f9a82420df64babbb9ec9d76dc887c9b. Existing CI 48833868690 (33), 48833868659 (baseline reproduction and populated upgrade), 48833868713 (real wire 1), Luca 48831743848 (59), 48831743875 (14), 48831743825 (frontend) verified; 107/107 fixed-code tests, zero fail/skip, no new tests. Read [full final review](T05-MCP-SECURITY-REVIEW.md). Reviewer source-only pass, no runtime changes or specialist attestation. IR-SC01 remains release blocker. PR #5 already merged by owner at a67e77642383a17a7e1455a7ed656cea10403ae6; T05 tested against old base 00731ea, backup/restore still explicitly 0007-only at new master. Next proposed T05.T04-INTEGRATION coordination slice: integrate latest Studio master into T05 development, review/validate explicit 0008 backup/restore contract, combined T04/T05 targeted CI and review before T05.2C.1 operational migration. No bypass of recovery gates; no PR #5/master mutation. Operational acceptance, key custody/egress/TLS/revoke, real staging approval, REST retirement and production readiness remain open. Both PR #4 draft; no merge/deploy/publish.

<!-- T04.2 history integrated from master a67e776; original entries preserved below. -->
### 2026-12-11 — ChatGPT / GitHub connector — T04.2A
- **هدف برش:** versioned inner backup manifest, integrity checks, separate restore design.
- **فایل‌های اصلی:** `infra/docker/scripts/backup-manifest.mjs`, `backup-manifest.test.mjs`, `.github/workflows/t04-backup.yml`, `docs/implementation/T04-BACKUP-RESTORE.md` and append-only shared docs.
- **فرمان آزمون:** `node --test infra/docker/scripts/backup-manifest.test.mjs` — pending CI; no local pass claimed.
- **محیط:** connector writes; chat sandbox Node 22.16, no Docker; CI Node 26.4; synthetic fixtures only.
- **نتیجه:** partial. Base 00731ea, branch `infra/t04.2-backup-restore`; commit is the Git revision containing this entry. Draft PR to be opened; no merge.
- **مانع:** actual PostgreSQL/assets capture, encryption/key custody, retention and isolated restore not yet implemented; no Docker evidence.
- **برش بعدی:** focused CI then T04.2B guarded backup workflow, no T05 branch or production changes.


### 2026-12-11 — ChatGPT / GitHub connector — T04.2B.1
- **هدف:** encrypted streaming backup and staging-only quiescence checks.
- **فایل‌ها:** `infra/docker/scripts/backup-encrypted.mjs`, `backup-staging.mjs`, `backup-encrypted.test.mjs`, `.github/workflows/t04-backup.yml`, append-only docs.
- **آزمون:** previous CI 48801969572 success at 8cfe49a verified; new Node 26.4 + age synthetic tests pending. No Docker/age available in chat sandbox; no real dump/restore run here.
- **نتیجه:** partial / in_progress. Branch infra/t04.2-backup-restore, draft PR #5. Commit is revision containing this entry. No merges or source service mutations.
- **مانع:** exclusive maintenance requires operator coordination, sender authenticity/provenance and power-loss/Windows ACL review; actual PG18/assets capture and restore, key escrow and retention approval still pending.
- **بعدی:** check focused CI then disposable capture integration and isolated restore; worker/Telegram disabled, no T05 changes.


### 2026-12-11 — ChatGPT / GitHub connector — T04.2B.2
- **هدف:** actual PG18/Assets encrypted capture acceptance and negative source guards.
- **فایل‌ها:** `backup-capture.integration.mjs`, `.github/workflows/t04-backup.yml`, append-only docs.
- **آزمون:** B.1 CI 48803481768 success (verified job and head); B.2 command `node --test infra/docker/scripts/backup-capture.integration.mjs` pending in GitHub Actions. Synthetic DB and asset, no Studio worker. No local Docker.
- **نتیجه:** partial. Commit is revision containing this entry; PR #5 draft, same branch only. No master/production/T05 writes.
- **مانع:** restore and DB-backed Vault/job safety not yet proven; operational retention/key custody pending.
- **بعدی:** verify capture CI, then isolated restore implementation.


### 2026-12-11 — ChatGPT / GitHub connector — T04.2C.1
- **هدف:** verify encrypted recovery input before any DB or asset mutation.
- **فایل‌ها:** `backup-verify.mjs`, `backup-ustar.mjs`, `backup-verify.test.mjs`, T04 CI and append-only docs.
- **آزمون:** B.2 run 48803937708 success, verified both jobs at f2f42c1. C.1 synthetic age/USTAR tests pending. No local Docker.
- **نتیجه:** partial; PR #5 draft; commit is revision containing this entry. No master/production/T05 writes.
- **مانع:** actual restore, DB-backed Vault/job safety, trusted inventory/key custody/owner-side acceptance pending.
- **بعدی:** verify C.1 CI then C.2 isolated restoration, no app execution.

- C.1 follow-up: source review corrected standard USTAR NUL+space octal checksum parsing; focused CI to verify new head. No other changes.


### 2026-12-11 — ChatGPT / GitHub connector — T04.2C.2
- **هدف:** actual isolated PG18 and Assets restore after authenticated bundle verification.
- **فایل‌ها:** `backup-restore-disposable.mjs`, `backup-capture.integration.mjs`, append-only docs.
- **آزمون:** C.1 run 48804649648 12 pass/2 fail (USTAR checksum padding), fix 001d912, 48804761712 success. New capture+restore integration CI pending; no local Docker.
- **نتیجه:** partial; recovery only, roles NOLOGIN, no worker/API/Telegram/egress, distinct volumes. PR #5 draft; no T05/master/production writes.
- **مانع:** DB-backed Vault, asset reference validation, actual Studio migrations/roles and job safety, key custody/off-host/Windows drill pending.
- **بعدی:** validate C.2 CI then synthetic real schema and Vault/job-safety gates.


### 2026-12-11 — ChatGPT / GitHub connector — T04.2D
- **هدف:** actual Studio DB schema, Vault and asset recovery plus job/Telegram quarantine proof.
- **فایل‌ها:** `backup-studio-fixture.integration.mjs`, `backup-capture.integration.mjs`, append-only docs.
- **آزمون:** C.2 run 48805405452 success at 59520cb; D full schema test pending in CI; no local Docker.
- **نتیجه:** partial / in_progress. Same PR #5, same branch; no app/network/signing/T05 changes. Synthetic SQL fixture and real Vault/AssetStore classes, no owner key or actual publication.
- **مانع:** D CI, DR runbook, independent security review, owner-side Windows/native drill, off-host inventory/key custody/retention, reconciliation before future cutover.
- **بعدی:** validate D, fix any failure, write runbook and report acceptance limits.


### 2026-12-11 — ChatGPT / GitHub connector — T04.2E
- **هدف:** DR runbook, explicit non-destructive owner synthetic drill, evidence and PG volume guard.
- **فایل‌ها:** `backup-capture.integration.mjs`, `backup-studio-fixture.integration.mjs`, `backup-staging.mjs`, `T04-DISASTER-RECOVERY-RUNBOOK.md`, `evidence/T04/backup-restore-ci.md`, shared docs.
- **آزمون:** D CI 48806077294 success at 61c4264: logs 14+1 pass, 0 fail/skip, integration 34.549s. E CI pending; no owner commands executed.
- **نتیجه:** partial / in_progress; branch infra/t04.2-backup-restore, PR #5 draft. Commit is revision containing this entry. No master/production/T05 writes.
- **مانع:** final CI, owner-side Windows/native drill and evidence, independent security review, inventory/retention/key custody; real data restore and cutover are separate authorization gates.
- **بعدی:** validate E CI, then owner preflight step-by-step. No merge or deploy.

### 2026-12-11 — ChatGPT / GitHub connector — T04.2E CI closure
- **هدف:** record exact tested revision and final evidence.
- **فایل‌ها:** documentation only (progress, work report, T04 plan, evidence).
- **آزمون:** run 48806885068, code SHA 2151ed2, 15/15, 0 fail/skip; capture 1583ms, restore 2273ms (synthetic only). Both job logs verified. No rerun required for unchanged code; latest evidence-only revision does not itself claim a new CI run.
- **نتیجه:** implementation and synthetic CI complete, T04.2 in_progress; PR #5 draft, no merge. Owner Windows drill, independent security review, real data/off-host recovery, key custody and retention approval still pending.
- **بعدی:** owner local preflight and synthetic test, no existing volume or key changes, no app activation.

### 2026-12-11 — ChatGPT / GitHub connector — T04.2F
- **هدف:** summarize handoff and review backup/restore security at ea18892.
- **تغییرات:** backup-private-root, backup-payload, capture/verify/restore scripts and focused regressions; append-only docs. See T04-BACKUP-RESTORE.md F01–F04.
- **آزمون:** owner Windows Node 22.19.0 + age 1.2.1, 9/10, symlink EPERM during fixture; Linux prior 15/15. New CI pending.
- **نتیجه:** partial self-review, not independent security sign-off. Linux deployment is destination; Windows full drill optional. No T05/master/production writes, no owner data.
- **بعدی:** validate targeted CI, independent review, then registry and Linux deployment acceptance; no merge without owner.

- F follow-up: 48810176783 capture succeeded, focused 16/17 due missing readdir import. Corrected fixture, use in-memory age identity, reject high-bit USTAR numeric fields; integration negatives prepared transactions and unprivileged restore of postgres-owned object. Fresh CI pending.

### 2026-12-11 — T04.2F security regression closure
- Verified run 48810633313 on be95727: 17 focused + 1 full integration passed, no failed/skipped. Capture 1984ms, restore 2608ms synthetic. Earlier failed fixture import corrected. This follow-up documentation only; no new CI claimed on docs SHA. First self-review complete, independent reviewer and native Linux/operational acceptance pending; PR #5 remains draft. Next: independent review before any merge or T04.3 registry implementation. No production, T05, existing volumes or owner keys touched.

### T04.2G.1 — SR-03/04/05 initial remediation
Independent review result REQUEST CHANGES (owner-supplied findings; no review content in GitHub discussion). Linux-only operational restore: stable directory/file descriptors, O_NOFOLLOW/O_NONBLOCK, fstat before/after, bounded copies, age identity from memory and ciphertext from inherited descriptor. Approved recipient SHA-256 from independently authenticated owner custody; candidate inventory has explicit BACKUP_COMPLETED state, canonical digest and custody reference; restore requires independently obtained inventory pin and approved recipient fingerprint (not authenticity by hash alone). New staging defaults 8 GiB per payload, 256 MiB filesystem reserve, 15 minute stream deadline, signal propagation; capacity and Docker-side cleanup further work pending. CLI changes breaking old experimental commands; do not run operational commands until final runbook and independent review. Synthetic tests only; CI pending. SR01/02/06/07/08/09/10 open. No merge or T05 changes.

### T04.2G.2 — SR-01/02 initial remediation
Add PostgreSQL transaction-held SHARE locks on reviewed public/app tables, advisory transaction lock, exported snapshot for pg_dump, backend health check, existing lifecycle/session/prepared checks (exclude only exact fence PID), second streaming archive SHA comparison before COMPLETE. Cross-check all schema 0007 assets rows, scoped content_revisions.asset_ids, parent references, Zernio asset ID/version/checksum; compare content-addressed paths, byte counts and SHA256 during capture and separately re-read restored assets volume. Orphans counted not removed. Explicit schema 0007 gate; bounded row count/SQL output; no host filesystem snapshot or malicious admin guarantee. Recipient fingerprint and custody ID now bound inside encrypted manifest and independent inventory. Synthetic integration regressions added for missing/same-size corrupt files; CI pending. Further SR05/06/07/08/09/10 work remains.

### T04.2G.3 — SR05/06/07/08/09/10 remediation
G.1 CI 48815669673 failed due inventory regex escaping, fixed G.2. G.2 CI 48816186619 manifest succeeded, integration failed interactive psql SELECT terminators; fixed. Add source DB/assets capacity estimates, bound database_bytes in manifest, conservative Docker volume capacity gate; inspect actual restored schema and DB ACL against fresh isolated reference database created solely from locally reviewed checksum-matching migrations; check incoming/outgoing role memberships and no unexpected login. Add durable private recovery journal before Docker resources, explicit RESTORE_VERIFIED only after schema/asset/role/isolation gates, stop-only crash quarantine with label/name/network verification, fail state if stop cannot be verified; no volume deletion. Remove temporary disposable password file after init. Add regression tests stable FD, capacity, asset metadata, journal, live fence DML/competing lock and malicious ACL/RLS restore. CI path coverage expanded and action SHAs/package version pinned; runner/image digest still needs follow-up. Pending validation; no claim independent approval or real data acceptance.

### T04.2G.4 — final hardening before independent re-review
G.3 CI 48817073159 passed 24 focused + 1 integration, 0 failed/skipped. Strengthen manifest digest binding to the same inherited descriptor used by age; pin private encrypted snapshot directory; inventory exact ciphertext file sizes and marker, preflight aggregate space, reject wrong approved native identity. Linux operational commands fail closed on other platforms. Source ordinary local volume driver checks, exact tagged PG backup/fence backend cleanup, recovery local volume/asset UID/GID/mode checks, cancellable readiness, durable stop journal retaining prior structural verification. Explicit scope of RESTORE_VERIFIED: structural/schema/ACL/role/referenced asset integrity only, NOT original Vault key decryption, cutover or provider reconciliation. Pin runner ubuntu-26.04 (official actions/runner-images README confirms label), exact actions, Node 26.4.0, age package 1.2.1-1build1, postgres RepoDigest observed in G.3 CI postgres@sha256:64c8b0d31e4ab6ea665e8426ea406a94bf52de3c05b3a4a8bf713704eefa9328. Runner/kernel and apt mirror updates remain possible; fail closed if pinned inputs unavailable. Add cancellation, wrong identity, inventory size/completion and journal regressions; new CI pending.

### T04.2G.5 — final acceptance contract
Add direct semantic recovery negative (pinned encrypted synthetic bundle missing referenced asset), dangling JSON reference capture negative, bounded archive rescans, static narrow CI/runbook regression, authoritative Linux DR runbook, decisions and README supersession. Independent re-review and native Linux operational acceptance remain open. No merge, T05, existing data or production changes; new CI pending.

### 2026-12-11 — ChatGPT/GitHub — T04.2G remediation handoff
Baseline 07ab614; five remediation commits f6e2ae4, 5f638c2, e62b578, a63fb7c, ad6120c. Scope: SR-01–10 only, all modifications in backup scripts/tests, targeted CI and docs. First two CI attempts failed fixture/implementation regex and psql terminator; fixed, no weakened gates. Final run 48818519606 exact ad6120c: 29 focused + 1 real full integration passed, no skips/failures, synthetic capture 5317ms/restore 5332ms/integration 80592ms. Full finding matrix and limitations in evidence/T04/backup-restore-ci.md; authoritative DR runbook updated. Evidence-only commit after tested SHA. Owner Windows drill optional, operational scripts Linux-only; independent review and Linux/actual data/custody/reconciliation remain open. No merge, T05, production, original Compose or secrets changed. Stop before T04.3; next independent reviewer.

### T04.2G-R1 — targeted remediation in progress
Baseline 2355507; owner-reported re-review closes SR01/02/03/04/06/08/09/10 code scope, operational gates unchanged. Shared Docker runner passes global signal to all main commands and streams, waits for close after AbortError, separate bounded cleanup; uncertain daemon lifecycle outcomes fail closed, namespace label/name cross-check and re-enumeration, explicit journal write errors. Envelope/inventory/marker v2 only; v1 experimental bundles rejected, recapture rather than rewrite. Fault injection and CI pending; no deployment/merge.

### T04.2G-R1 fault-injection slice
Preserve primary capture error with uncertainty, durable stop intent, sticky uncertainty from crash/failed lifecycle RPC, explicit journal failure. Add subprocess abort/timeout/close tests, simulated daemon create/start timeout/nonzero, delayed resources, stop lost response, namespace mismatch, real filesystem journal fault, and legacy format rejection. Include only targeted backup CI; retain synthetic volumes too (ephemeral CI runner storage). CI pending.

### T04.2G-R1 — additional targeted verification
Persist pending failure cleanup before stop, preserve explicit transient journal error, wait for tagged PostgreSQL backend termination, separate actual Stop timeout/nonzero child from daemon response, real synthetic Docker exec cancellation regression. Prior R1.1 CI 48824321318 failed capture error diagnostic (not weakened gate); fixed in f0d5f4c. R1.2 focused 41/41 in run 48824686289; final CI pending. No new unrelated scope.

### 2026-12-11 — ChatGPT/GitHub — T04.2G-R1 handoff
Baseline 2355507; scope only RR-01/02/03. Commits 0442da2, f0d5f4c, 6780ac7. Changed backup Docker/format helpers, staging/restore/fence/schema/crypto/trust/journal/verification, focused tests and integration/CI, DR runbook and reports. First CI 48824321318 failed diagnostic assertion; repaired without bypass. Second 48824686289 passed 42/42. Exact final code 6780ac723d0fbd36731e758283a292bbd7c78411, CI 48825153469 44 focused + 1 full integration passed; real isolated PG Docker exec cancellation and cleanup, simulated lifecycle daemon faults and real filesystem journal fault, strict v1 rejection. Evidence contains exact job IDs and residual limitations. No explicit volume deletion, no T05/production/owner secrets/worker/Telegram/publication or merge. Final independent re-review and native Linux/operational gates remain open. Evidence-only follow-up after exact tested code.

### 2026-12-11 — ChatGPT/GitHub — T04.2 Security Sign-off and Merge Readiness

## T04.2 — Security sign-off and merge readiness (2026-12-11)

Owner supplied Final Independent Security Re-review: Code Security Approval APPROVE; SR-01–10 accepted within reviewed code scope; RR-01/02/03 resolved; no merge blocker identified by reviewer; Operational Acceptance PENDING; Production Readiness NOT APPROVED. Scope is reviewed HEAD 33b9bfee91431543fae4ad81487226f86b19a9c2, exact tested code 6780ac723d0fbd36731e758283a292bbd7c78411. GitHub review submissions and review threads were empty at inspection; this records the owner-reported independent review, not a GitHub APPROVE review submission by this agent. No R2 absent a new documented finding.

Verified GitHub evidence: [CI 48825153469](https://github.com/hamidrezafallahi/Studio/actions/runs/48825153469) completed success on tested code, 44 focused + 1 integration, 45/45, zero fail/skip. Compare tested code to reviewed HEAD: exactly one docs-only commit (PROGRESS, WORK-REPORT, DR Runbook, CI Evidence). Additional [CI 48825668367](https://github.com/hamidrezafallahi/Studio/actions/runs/48825668367) completed success on reviewed HEAD itself; job 150126087967 44/44 and job 150126089161 1/1, no fail/skip, live Docker cancellation evidence confirmed in logs. No new test run claimed for this sign-off documentation commit.

Master at CI and current master: 00731ead840a567d3b9b9366ad4f9dca90f77572. Reviewed branch 22 commits ahead, 0 behind, merge base equals master; PR #5 Open/Draft/unmerged, mergeable=true, mergeable_state=clean, no reported conflict. Base unchanged, no new integration validation required specifically due to base movement at this snapshot. Both check-runs manifest and capture succeeded on tested and reviewed SHAs. Combined legacy status list empty. Branch metadata protected=false, protection.enabled=false, required_status_checks enforcement off, contexts/checks empty; visible repository rulesets list empty. Full branch protection endpoint returned 403 (integration lacks access), effective branch rules endpoint unavailable to connector. Therefore no mandatory check visible, but do not claim exhaustive policy verification; owner must confirm effective rules/required reviews/checks in GitHub before authorizing merge. Existing T04 CI and all owner gates remain mandatory project acceptance criteria regardless of GitHub enforcement.

Decision: code security signed off in reviewed scope; conditional merge readiness, not merge authorization. PR stays Draft. Before any ready/merge action re-check exact head/base, docs-only delta, current required checks/policies, and obtain explicit owner permission. If base or executable scope changes, require integration validation and targeted security review as appropriate. No automatic merge, deployment, R2 or T05 changes. T04.2H plan prepared at [T04.2H-LINUX-ACCEPTANCE.md](T04.2H-LINUX-ACCEPTANCE.md); not executed. All operational gates remain pending (maintenance, key custody, authenticated independent off-host inventory, provenance, native Linux drill, capacity/retention/RPO/RTO, separate real-data/Vault drill, uncertainty handling, post-backup effects/Telegram reconciliation before future cutover). No owner secrets used, no worker/poller/API/real publication activated, no volume deletion.

Documentation-only scope: PROGRESS, WORK-REPORT, CI Evidence, DR Runbook and new H acceptance plan; no executable code or workflow changes. Next: owner policy/merge authorization and separately approved H.1 preflight. No new unrelated testing.

## T05.T04-INTEGRATION — schema 0008 compatibility (2026-12-11)
Developer integration complete, independent scoped review pending. Studio master a67e776 merged into T05 feature only at 365d985; tested combined code 71dfee52248fd74f2eaf56b4e612b1259b43747b, Luca pinned 954bdc79f9a82420df64babbb9ec9d76dc887c9b. Both histories retained; three append-only docs conflicts resolved, zero unexpected blob differences. Exact reviewed schema 0008 required on combined checkout; old 0007 restore requires matching prior approved checkout, no automatic migration. Added capture/restore migration checksum, active trigger and commitment structural checks; actual PG18 encrypted recovery verifies committed/uncommitted Unknown intents, immutable target, idempotency, scoped RLS, existing Vault/assets/ACL and quarantine. New CI 48858817199 46/46 T04, 48858817226 33/33 T05, 48858817152 baseline proof success, 48858817160 1/1 real wire: 80/80 fixed-code targeted tests, 0 fail/skip. Full evidence in T05-MCP-SECURITY-REVIEW.md and evidence/T04/backup-restore-ci.md. IR-SC01 ImageSharp open; T04.2H and operational gates pending; next T05.T04-INTEGRATION-R, then T05.2C.1 only when gates satisfied. PR #4 remains draft; no master/PR #5 mutation, deploy, real publish or independent sign-off.

## T05.T04-INTEGRATION-R — scoped technical review (2026-12-11)
Technical APPROVE for seven-file integration code/evidence at a795672fdde0339a0f0351f1bcf8b158ed2c61c3; **independent reviewer gate remains OPEN** because the same conversation's agent implemented the preceding integration. Separate source review pass only, no specialist or new tests. Verified both-parent merge and 429 Git entries, three preserved append-only doc conflicts, no unexpected blob/mode changes; exact executable 71dfee5 and nine docs-only follow-up files. Latest exact HEAD CI 48859489917 (46/46), 48859489992 (33/33), 48859490186 (baseline proof), 48859490087 (1/1 real wire), all success; 80/80, zero fail/skip. No new blocking code finding. Source receipt catalog check narrow, full schema/ACL/RLS comparison on restore; structural recovery not provider reconciliation. See T05-MCP-SECURITY-REVIEW.md. IR-SC01 and all T04.2H operational gates open. Distinct reviewer confirmation required before independent gate closure and any T05.2C.1 operational migration. Both PR #4 draft; no merge/deploy/publish, master/closed PR #5/Luca mutation.


## T05.T04-INTEGRATION-R — independent scoped integration sign-off (2026-12-11)
Decision: **APPROVE — scoped integration code security; independent review complete.** This is a separate ChatGPT review session from the integration implementer, with no executable changes or test executions by this reviewer; not an external specialist or platform-wide attestation. Reviewed Studio PR #4 HEAD c5cd21977040a407385c47a88cfb71182ff8c276, executable 71dfee52248fd74f2eaf56b4e612b1259b43747b, merge 365d985ce236f9a002ebc6e82926aba01fb1af19, base a67e77642383a17a7e1455a7ed656cea10403ae6; Luca PR #4 unchanged at 954bdc79f9a82420df64babbb9ec9d76dc887c9b / base a9eecf92681e47c5b0abdfac9fb923858067b813. Both PRs open/draft/mergeable/unmerged. Compared executable to reviewed HEAD: two commits, nine documentation files only. No new blocking integration finding. Previous technical self-review is superseded for the independent review gate only.

Existing CI independently checked via GitHub run metadata and six actual job logs: 48859489917 (150246203714 45/45, 150246202864 1/1; actual PG18 T05 DR 0008 PASS sentinel), 48859489992 (150246202155 30/30 + 3/3), 48859490186 (150246203107 IR01 baseline reproduction and populated IR03 upgrade, 150246202678 IR02 baseline reproduction), 48859490087 (150246202437 1/1 actual TLS C#/TS/PG, 18 drafts, one active article and published ledger, canonical SHA equality and five fault transitions). All four runs successful on a795672fdde0339a0f0351f1bcf8b158ed2c61c3; PR merge checkout 94c000d into exact a67e776 for T04/regression, exact Studio and Luca refs in wire. 80/80 fixed-code targeted tests, 0 failed/skipped; baseline separately, not additional fixed-code totals. No rerun requested.

IR-SC01 remains an OPEN release blocker (ImageSharp 3.1.11, NU1903, GHSA-v76p-62qx-wwq2 observed in baseline/wire). All T04.2H operational gates remain OPEN, including Linux acceptance, maintenance exclusivity, real-data backup/restore and original Vault key, independent authenticated off-host inventory/key custody, retention/capacity/RPO/RTO, image provenance, external/Telegram reconciliation and uncertainty handling. Next T05.2C.1 isolated Docker staging preparation; execution of operational migrations/activation requires applicable gates and owner authorization. T05.2C.2 keys/egress, T05.2C.3 owner staging acceptance, T05.ARCH.2D legacy REST retirement, T05.2D structured generation and T05.3 multi-site integration remain pending. No merge, production deployment, real publication, master/closed PR #5/Luca mutation, automatic replay or bypass authorized. No new remediation stage absent a concrete finding.

Documentation-only closure: T05-MCP-SECURITY-REVIEW.md, PROGRESS.md, WORK-REPORT.md. No runtime, migration, workflow or dependency modifications; no formal GitHub PR approval or merge authorization.


## T05.2C.1 — isolated Docker staging preparation (2026-12-11)
Implemented fresh synthetic Compose and read-only actual TLS/OAuth/MCP SDK smoke preparation; **Docker execution/CI pending**, not staging acceptance. Starting Studio e1d22a38cf973989c5f95c96a155346c08fb6bb2, executable prior 71dfee52248fd74f2eaf56b4e612b1259b43747b, Luca pinned 954bdc79f9a82420df64babbb9ec9d76dc887c9b; both PR #4 draft. Reused Studio T04 Dockerfile and services via extends and Luca existing Dockerfile.prod build/runtime targets; additional EF CLI layer pinned 10.0.16. Separate PG18 Studio and PG16 Luca content/identity databases, four private networks, fresh project-scoped volumes, no published ports, no host .env, no existing data or owner secrets. Synthetic per-run TLS/OAuth certs and reader scope, publication disabled, no Studio worker/dashboard/Telegram. Actual migration checksum/trigger check and official SDK metadata/health probe prepared, not a bypass of production connector SSRF/egress. New standalone Compose and scripts only; no runtime app, migration, dependency or existing backup/restore changes. No full prior audit rerun, no new test execution claimed; local Docker/dotnet unavailable; narrow CI pending. See [T05-DOCKER-STAGING.md](T05-DOCKER-STAGING.md). IR-SC01 and all T04.2H gates open. Full worker network route, custody/rotation/revoke/drain T05.2C.2; owner-controlled staging acceptance T05.2C.3; REST retirement T05.ARCH.2D; structured generation T05.2D; Roshak/2blanguage T05.3 pending. No master/closed PR #5/Luca mutation, merge, production or real publication.

Agent/tool: ChatGPT via GitHub connector, direct implementation; no runtime specialist invoked. Changed files: compose.t05.yml, t05-migrate.Dockerfile, t05-stage.sh, t05-luca-db-init.sh, t05-luca-entry.sh, t05-mcp-probe.mjs, t05-verify-compose.mjs, t05-docker-staging.yml and documentation (runbook, Docker README, decisions, progress, report). No local Docker/dotnet executable. Syntax/Compose config/build/start/migrate/probe planned as one focused CI job, no CI success claimed here.


## T05.2C.1 — first Docker CI failure and targeted fix (2026-12-11)
Actual run [48865347938](https://github.com/hamidrezafallahi/Studio/actions/runs/48865347938), job 150267005545, exact Studio 7eb3886b1e8c972e25bb774bbba555098111cbaf and pinned Luca 954bdc79f9a82420df64babbb9ec9d76dc887c9b: script syntax, Compose topology (four internal networks, isolated project volumes, no ports, no worker, publication disabled), and all four Docker image builds succeeded. Compose v5.1.3 rejected startup and stop because service luca-migrate references service:luca-build in additional_contexts, but build-only profile was disabled for runtime commands. No successful container startup, migrations, API health or MCP probe evidenced. Stop not confirmed in failed job. Fix only t05-stage.sh: use a consistent Compose model with build-only and probe profiles for all commands, including cleanup; explicit up targets api and luca-api, --no-build, and verify no build-only/probe container was created before explicit one-shot probe. No change to network/credential/SSRF/approval/backup policies, Dockerfiles, application or migration SQL. Follow-up focused CI required; no new tests executed locally. T05.2C.1 remains open until actual migrations, health and MCP sentinel pass; T05.2C.2 not started. IR-SC01 and all T04.2H gates remain open. No merge/deploy/publish, Luca/master/closed PR #5 mutation. Remaining roadmap unchanged: T05.2C.2 keys/egress, T05.2C.3 owner staging acceptance, T05.ARCH.2D REST retirement, T05.2D structured generation, T05.3 multi-site integration.

Agent/tool: ChatGPT via GitHub connector, direct targeted fix; no specialist runtime or local Docker test execution. Four changed files: t05-stage.sh, T05-DOCKER-STAGING.md, PROGRESS.md, WORK-REPORT.md.


## T05.2C.1 — retry evidence and synthetic secret permissions fix (2026-12-11)
Run 48866343825 attempt 1 failed on Docker Hub postgres:18 token HTTP 504 after four builds; no source change, only failed job retried. Attempt 2 [job 150275442987](https://github.com/hamidrezafallahi/Studio/actions/runs/48866343825/job/150275442987), Studio d7ac5c76c75f2844d0b34bcb8be1639106bafea9, pinned Luca unchanged: builds and image pulls succeeded, four networks/five volumes created, both PostgreSQL healthy, Luca migration exited successfully (provision started), Studio bootstrap exit 1, all created services stopped. No API readiness/MCP acceptance. Exact bootstrap exception unavailable in job log. Source analysis identifies a concrete permissions defect: caller umask 077 masks init-secrets.mjs requested 0444 to 0400, unreadable by different non-root UID in Compose bind mounts. Reproduced locally with Node writeFileSync mode 0444 under umask 077 (stat 400; explicit chmod gives 444). Fix only synthetic t05-stage.sh: explicitly chmod four newly generated Studio secret files 0444 inside existing 0700 private directories, as already done for Luca synthetic files; run bounded read-only format/readability preflight in actual bootstrap image UID before startup, no secret values logged. No change to common init-secrets, shared Docker, migration, SSRF, approvals, backup guard or Luca. Actual Docker retry pending; root cause of historical exit not proven by log. Prior four separate workflows on d7ac5c7 succeeded; no manual rerun requested. T05.2C.1 remains open, T05.2C.2 not started. IR-SC01 and all T04.2H gates open. Remaining roadmap T05.2C.2, T05.2C.3, T05.ARCH.2D, T05.2D, T05.3 unchanged. No merge, production, real publication, master/Luca/closed PR #5 mutation.

Agent/tool: ChatGPT via GitHub connector, direct targeted fix. Local Node permission-mode reproduction only, Docker unavailable locally. Four changed files: t05-stage.sh and three progress/runbook documents. No new audit or unrelated manual tests.


## T05.2C.1 — successful Docker boot/migrations; OAuth probe blocked (2026-12-11)
Run [48869456689](https://github.com/hamidrezafallahi/Studio/actions/runs/48869456689), job 150281697277, Studio c7be9836103032c58748df82481f9385a89d1180 and pinned Luca 954bdc79f9a82420df64babbb9ec9d76dc887c9b: four image builds, Studio bootstrap secret readability, PostgreSQL health, Studio bootstrap/migrate, Luca EF migrations/provision, both API health checks, actual Studio reviewed schema 0008 migration history, receipt-trigger assertion passed (probe subsequently started). Probe reported only `T05 Docker probe failed at OAuth`; previous readiness, metadata and anonymous denial checks therefore passed. Cleanup stopped all created services. Four other workflows succeeded on same SHA. Root cause of OAuth failure not established: no HTTP status or standard error code was emitted. Reviewed fixed probe, Luca provision/identity/approval configuration and successful Development cross-runtime token fixture; do not infer a Staging certificate or server defect from generic failure. Change only synthetic probe: split mount/reader exchange/token-shape/excess-scope stages, explicit form encoding matching existing wire fixture, positive reader exchange before denial, fixed status and allowlisted OAuth error codes only, require actual scope denial (not a generic non-2xx or server error), no access/refresh tokens in denied response. Never output raw errors, payload, tokens, credentials or certificate keys. No SSRF, resource allowlist, TLS, grants, application code or Docker topology change. No further unrelated manual test or audit. Actual CI required; T05.2C.1 open, T05.2C.2 not started. IR-SC01 and all T04.2H gates open. Remaining roadmap T05.2C.2, T05.2C.3, T05.ARCH.2D, T05.2D, T05.3 unchanged. No merge, production, real publication, Luca/master/closed PR #5 mutation.

Agent/tool: ChatGPT via GitHub connector, direct targeted probe diagnostics and stricter acceptance assertion. No local Docker execution; next focused CI pending. Four changed files: t05-mcp-probe.mjs, T05-DOCKER-STAGING.md, PROGRESS.md, WORK-REPORT.md.


## T05.2C.1 — shell-safe synthetic reader identity (2026-12-11)
Run [48870680484](https://github.com/hamidrezafallahi/Studio/actions/runs/48870680484), job 150286002528, exact Studio 0a64de1a9283ddb7357b71fb7fb8e86ab151fdb4 and pinned Luca 954bdc79f9a82420df64babbb9ec9d76dc887c9b: builds, both DBs, bootstrap/migrations, provisioning, API health, reviewed schema history/receipt trigger, metadata and anonymous denial succeeded; positive reader exchange returned HTTP 400 invalid_request; all services stopped. Other four workflows succeeded. Concrete defect found in synthetic Compose: marker environment names contained `t05-stage-reader` (hyphen). Local `/bin/sh` (dash) reproduction with env shows the hyphenated key is discarded while the underscore key survives. Luca provisioning uses IsMcpClient to decide whether to persist the resource permission; losing the marker can create a legacy reader without the exact MCP grant, consistent with OpenIddict 7.10.1 ValidateResourcePermissions returning invalid_request. Prior wire fixture uses direct in-memory configuration, not shell environment names. Fix synthetic ID consistently to `t05_stage_reader` in compose, entrypoint and probe; add fail-closed checks for both marker values before migration/provision/serve; emit only fixed public OpenIddict error ID if any. This is a new disposable namespace, not migration of an existing client or grant. No change to Luca application, SSRF, TLS, scope/resource authorization, approvals, backup guard or topology. Local shell reproduction confirmed; Docker CI confirmation of causal chain and full read-only probe pending. T05.2C.1 remains open, T05.2C.2 not started. IR-SC01 and all T04.2H gates open. Remaining roadmap T05.2C.2, T05.2C.3, T05.ARCH.2D, T05.2D, T05.3 unchanged. No merge, production, real publication, Luca/master/closed PR #5 mutation.

Agent/tool: ChatGPT via GitHub connector, direct targeted fix. Local shell environment reproduction only, no local Docker execution. Six changed files: compose.t05.yml, t05-luca-entry.sh, t05-mcp-probe.mjs and three staging/progress/report documents. No unrelated manual tests.


## T05.2C.1 — completed synthetic Docker staging (2026-12-11)
Exact Studio 9294f77c62197d57b8a7446b58db3af459ed5b70, Luca 954bdc79f9a82420df64babbb9ec9d76dc887c9b, both PR #4 draft/mergeable, bases unchanged. [CI 48872315421](https://github.com/hamidrezafallahi/Studio/actions/runs/48872315421), job 150291794048 actual success: four images built, topology/secret mount, both PG healthy, EF migrations/provision and Studio bootstrap/migrations, reviewed 0008 history, receipt trigger, both APIs healthy, reader HTTP 200, excess scope HTTP 400 invalid_request ID2051, exact SDK discovery/ledger health, read-only PASS sentinel, clean stop. All five workflows on this SHA succeeded (other runs 48872315683, 48872315393, 48872315411, 48872315552). This closes T05.2C.1 only; no worker or write, no operational acceptance, no production approval.


## T05.2C.2 — deployment key custody and controlled MCP routing (implementation / CI pending)
Reuse tenant-scoped encrypted Vault credentials, fresh OAuth tokens, existing signed approval/receipt logic and pinned public transport. Server composition requires deployment-owned map per exact connection UUID, workspace/brand UUID, origin, resource and client, in addition to existing origin allowlist. Public mode retains original public-only socket lookup; separate fixed_private mode only exact four MCP/OAuth endpoints, RFC1918 fixed address, connection-derived CA file, original hostname TLS verification, bounded requests, no DNS/redirect/public fallback. Tenant cannot choose address/CA/route. Existing public SSRF guard unchanged; no generic private-network option. Linux server approval authority requires connection-derived file path, worker-owned regular 0400 key, no symlink, bounded descriptor read, zero temporary PEM. Existing local/test signature behavior preserved. Operator mount/host network isolation, Vault/remote credential rotation and revocation/drain procedure in T05-KEY-EGRESS.md; do not activate any real account. New focused unit tests and existing isolated synthetic probe use fixed transport for metadata/OAuth/authenticated MCP, no worker or writes. CI pending, no local Docker or full typecheck claimed. T05.2C.2 not closed: actual worker-only mount and Vault-to-connector private route/rotation/revocation staging proof and deployment egress enforcement remain pending. No new dependency/schema or Luca changes; no production/merge/publication. IR-SC01 and all T04.2H gates open. Remaining roadmap T05.2C.3 owner staging acceptance, T05.ARCH.2D REST retirement, T05.2D structured generation, T05.3 multi-site integration.

Agent/tool: ChatGPT via GitHub connector, direct implementation. No specialist runtime or local Docker; targeted tests prepared, CI pending. Changed transport/policy/key/connector composition, existing probe, focused workflow and runbooks.


## T05.2C.2 — focused TypeScript compatibility fix (2026-12-11 UTC)
Studio fc3f57ba99fb035bf6db43b387f5f5d8d0a7b7d0, Luca 954bdc79f9a82420df64babbb9ec9d76dc887c9b, PR #4 both draft/mergeable, bases unchanged. [CI 48874735321](https://github.com/hamidrezafallahi/Studio/actions/runs/48874735321) job 150300316422 and [CI 48874735269](https://github.com/hamidrezafallahi/Studio/actions/runs/48874735269) job 150300316034 failed at typecheck, identical TS2353 v2-transport.ts(31,69): autoSelectFamily not in https RequestOptions. No runtime tests reached in either. Backup 48874735284 and security baseline 48874735299 passed; isolated Docker run 48874735278 was in progress at inspection. Remove only redundant autoSelectFamily property, retain family:4 and exact pinned lookup, no redirects/proxy/pooling, TLS validation unchanged. Node net documentation explicitly states autoSelectFamily is ignored when family is not 0 (https://nodejs.org/api/net.html#socketconnectoptions-connectlistener). No type cast, suppression or dependency update. No unrelated manual reruns. New CI pending, T05.2C.2 remains open; worker mount, Vault-to-connector private route and rotation/revoke/network enforcement proof still required. IR-SC01 and T04.2H open. No merge, production or real publish.


## T05.2C.2 — CI gate passed; synthetic OAuth lifecycle evidence added (2026-12-11 UTC)
At Studio 7d3b9f6283081343b9540d7116c40aacf6a0e8e2 and Luca 954bdc79f9a82420df64babbb9ec9d76dc887c9b, both PR #4 draft/mergeable, bases unchanged. All five workflows succeeded: [48875351299](https://github.com/hamidrezafallahi/Studio/actions/runs/48875351299) job 150302458723 (typecheck and focused tests including Linux restricted key file), [48875351304](https://github.com/hamidrezafallahi/Studio/actions/runs/48875351304) job 150302458842 actual cross-runtime DB sentinel 18 drafts, 1 active article, 1 ledger and equal canonical SHA-256, five fault transitions, [48875351325](https://github.com/hamidrezafallahi/Studio/actions/runs/48875351325) job 150302458561 actual Docker fixed-route TLS, reviewed 0008 history, reader HTTP 200, scope denial HTTP 400 ID2051, SDK read-only PASS and clean stop. Backup 48875351310, baseline 48875351297 green. Next scoped increment: same fresh Docker synthetic reader, separate random replacement secret mounted only to provisioning/probe, existing Luca CLI rotate/revoke via explicit fixed commands; verify persisted token statuses are revoked using aggregate read-only SQL, replacement succeeds read-only, old credential invalid_client, after revoke both fail, permissions cleared. No raw tokens/credential logs, no new network, worker, publication or actual accounts. This extends the existing isolated staging CI rather than creating duplicate workflows. These new lifecycle checks are implemented but not yet CI verified. Persisted token revocation check does not itself prove old bearer rejection on the wire. Remaining T05.2C.2: real worker-only key mount, actual Vault-backed connection/Worker transport, on-wire old bearer and approval key/CA rotation acceptance, host-level controlled egress. T05.2C.3 not started, IR-SC01 and T04.2H open. No merge, production, real publish, Luca or master mutation.

## T03.3.1 — explicit model selection foundation (2026-12-12)
Owner reprioritized product functionality: Docker registry, Linux operational acceptance and deployment deferred to the final phase; existing security and release gates are NOT waived. Branch feature/t03.3-model-settings from a67e776; PR #4 and #6 remain untouched. Added internal secret-free selection validation and explicit template or one free OpenRouter model session; injected scoped secret resolver, no implicit fallback, reject unverified/nonzero cost and mismatched concrete model, redirect rejection, seven focused mock test cases. This is not a public API, persisted model settings, real Vault integration, or live verification. Legacy gateway callers remain unchanged. No migration to avoid collision with T05 0008; next reserve additive schema after integration, then workspace-scoped storage, Vault, owner-only API, generated contracts, dashboard and shared run resolution. Ollama, paid/custom endpoints and Codex remain unimplemented; zero spend and no external action. Local container has Node 22.16 and no pnpm, repository requires Node 26.4/pnpm 11.9; tests not executed locally. CI verification required; T03.3 remains in_progress.

- Agent/tool: ChatGPT / GitHub connector. Files: packages/ai/src/{selected-model.ts,selected-model.test.ts,index.ts,openrouter.ts}, packages/ai/README.md, T03 provider plan, PROGRESS and WORK-REPORT. Test command: `node --test packages/ai/src/ai.test.ts packages/ai/src/selected-model.test.ts`; typecheck and contracts:check required. Result: partial, not verified. No live model call, secrets, Docker build, merge or deployment.

## T04.3A — registry candidate foundation (2026-12-11)
PR #5 merged after owner approval at a67e776; CI 48828730340 45/45, no fail/skip. T04.2H remains pending, no production readiness. Independent T04.3 branch from that master. Added no-push build/scan/SBOM CI for both existing Docker targets, strict release inventory validation, pull-only Compose overlay (config only, normal worker behavior unchanged), and focused tests. Linux amd64 initial candidate assumption; actual destination architecture, registry namespace/visibility, scoped credentials, license review, verified immutable release workflow, pull/rollback and independent review remain gates. No actual publication, secrets, service startup or deployment. CI pending. See T04.3-REGISTRY.md. Next B only after candidate results and owner registry decisions.


### T04.3A-R1 — initial CI failure and comparative candidate
CI 48856693233: contract 5/5; both builds and basic smoke succeeded; security gate failed dashboard 47 and runtime 645 high/critical package/advisory occurrences. Downloaded and inspected both evidence artifacts, see evidence/T04/registry-ci.md. Do not waive. Try supported Debian 13 via existing build arg only; shared base resolution, stronger image/scan identity, isolated renderer/H264 compatibility. No Dockerfile default, Compose base, runtime, T05 or production changes; no push. New CI pending. Docker Personal private repo limit may require separate owner decision before B (one private repository with two tagged images versus two repositories or other registry); no registry decision assumed.


### T04.3A-R2 — final filesystem hardening (2026-12-11)
R1 exact head a48d39c, CI 48857640365: 6/6 contract, both builds/basic smoke/secret scans, runtime real HTML render and H264 encode pass; HIGH/CRITICAL gate fails Dashboard 71 (49 OS + 22 npm tar), Runtime 108 (86 OS + 22 npm tar), versus 47/645 in R1 baseline Bookworm. Retrieved artifacts 16560997049 and 16562665742, inspected actual JSON: both images report 25 fixed-version occurrences (22 npm bundled tar, libc6 and libc-bin -> 2.41-12+deb13u6, libzstd1 -> 1.5.7+dfsg-1+deb13u1); 46 Dashboard and 83 Runtime occurrences have no reported fix in that snapshot. Runtime major remaining OS families util-linux, libxml2, libcjson, libexpat, CUPS/SQLite. Counts are not unique CVEs and scanner metadata is not proof of exploitability. R2 creates shared final-base with apt security upgrades and removes unused npm/npx/corepack/yarn from merged final filesystem, retains dpkg metadata and GNU backup helpers, frozen build dependency policy unchanged. Lower inherited layers can still contain removed package bytes; no claim smaller compressed image or secret erasure. No app dependency pruning or schema/worker/network changes. Pin R1 Trixie candidate digest in CI, keep original Bookworm default for local Compose until independent approval, verify UID/GID, absent tools, backup helper availability, standalone dashboard HTTP login on isolated loopback and existing actual rendering/encode. Expanded triage summary includes fixed/unfixed counts, no severity exemption. No API/worker/Telegram or external calls, no registry push. CI pending. T04.2H remains open. If unfixed findings remain, document and stop release; no ignore rules or risk acceptance by agent.


### T04.3A-R2 result
Exact tested head 9e2b7c4. Registry CI 48858900969 completed failure intentionally on remaining High/Critical findings; contract 7/7, both builds, secret scans, dashboard HTTP login and runtime render/encode passed. Backup CI 48858901134 passed 45/45, zero fail/skip. R2 eliminated 25 reported fixable occurrences per image; Dashboard 46 HIGH, Runtime 80 HIGH + 3 CRITICAL, no reported fixes in current scan. Full details, three critical identifiers, image sizes (increased, not reduced), evidence artifact IDs and limits in evidence/T04/registry-ci.md. Registry acceptance BLOCKED; next targeted vendor applicability/dependency triage, no weakening gates or automatic risk acceptance. PR #6 Draft; no merge/push/deploy/T05 or owner secrets. T04.2H remains open. This follow-up docs only.


## T04.3A-R3 — vendor triage and clean-base evaluation (2026-12-11)

R2 tested 9e2b7c4, documentation baseline 9125f3c65834a7f2081de6c8d9c194a7411e62d7, master a67e77642383a17a7e1455a7ed656cea10403ae6. Actual R2 artifacts reviewed: dashboard 46 High/11 IDs, runtime 83 High/Critical/41 IDs, no reported fixed version. Debian Security Tracker checked 2026-12-11:
- https://security-tracker.debian.org/tracker/CVE-2026-115490 and https://security-tracker.debian.org/tracker/CVE-2026-116375: source mbedtls, Trixie 3.6.6-0.1~deb13u1 vulnerable, no-dsa (Minor issue). Upstream 3.6.8 advisory/release referenced, not a confirmed Debian binary fix. Findings reported against binary libmbedcrypto16; TLS advisory applicability to the particular installed crypto library, actual call paths and configuration needs deeper review; not automatically exploitable and not automatically exempt.
- https://security-tracker.debian.org/tracker/CVE-2026-6653: Trixie libxml2 2.12.7+dfsg+really2.9.14-2.1+deb13u3 vulnerable, no-dsa (Minor issue); fixed in development releases, no stable fix listed. Do not mix sid/Forky libraries into stable.
- https://packages.debian.org/trixie/libavformat61 and https://packages.debian.org/trixie/librist4 establish FFmpeg -> libavformat61 -> librist4 -> libmbedcrypto16, and libavformat61 -> libxml2. Installed linkage and APT simulation added to CI to validate these edges. Library presence/linkage is not proof of exploitability. No manually patched/custom unsigned binary, no forced dependency removal, no scanner exclusions or risk acceptance.
- R2 dashboard residual: util-linux family 36 occurrences of four advisory IDs, sqlite3 3, ncurses 3, systemd family 2, ACL and perl-base 1 each. Runtime adds media/system libraries. Full actual scan artifacts remain authoritative. A comprehensive per-CVE vendor applicability/VEX decision is not yet complete; independent review remains required.

Minimal candidate uses official Debian Trixie slim resolved once to digest, builds from the already pinned official Node base and copies only the Node executable and license into a fresh Debian final stage; adds required Node runtime libraries, CA, uid/gid 1000 and retains GNU tools, dpkg metadata and existing Debian media packages. Existing local default final-base and Bookworm default unchanged; CI alone selects minimal-final-base. Unlike R2 rm, the final image does not inherit the npm-containing Node base layers. No promise of zero CVEs; Debian essential packages and media dependencies remain. Exact candidate Node hash comparison, dependency/source package/essential/priority inventory, linkage and read-only APT simulation, existing nonroot, login, renderer, H264, backup helper and scan gates. No running API/worker/Telegram, external provider, actual purge, registry push or owner secrets. CI pending. T04.2H remains open. If strict scan remains blocked, stop publication and present evidence-based alternatives; no endless rebuilds solely to chase zero. Native Linux, independent review, provenance/license and registry owner decision remain gates.

R3 source verification: official Node 26 Trixie slim Dockerfile (https://github.com/nodejs/docker-node/blob/main/26/trixie-slim/Dockerfile) extracts the signed Node distribution directly into /usr/local. Correct clean-stage license COPY to /usr/local/LICENSE from that distribution; preserve it in /usr/local/share/doc/node/LICENSE. No security gate changed. CI for corrected candidate pending.


### T04.3A-R3 result
Exact tested head ff77799ac555ff6ba2dd878a6227d24bc51d360e. Registry CI 48860770771 failed intentionally on unchanged strict vulnerability gate; 7/7 contract, both builds, exact Node SHA, linkage, APT read-only simulation, isolated login/render/H264 and secret/SBOM passed. Backup CI 48860770870 passed 45/45, zero fail/skip. Clean final base reduced local size to 97.2 MB dashboard and 562.8 MB runtime but leaves the same 46 and 83 High/Critical occurrences. Official Debian tracker confirms three Critical source advisories vulnerable/no-dsa Minor on stable; actual APT simulation proves forced library removal breaks required media packages. Full reachability not established. See evidence/T04/registry-ci.md. Registry acceptance BLOCKED; next independent residual vulnerability/risk review, not another blind rebuild. No automatic exception, publication, merge, production/T05 or owner secrets. T04.2H stays open. Docs-only follow-up.


### T04.3A-SR — 2026-12-12
Residual review of existing R3 artifacts and Debian/upstream advisories completed at triage level; strict release gate remains BLOCKED. 129 package/advisory occurrences, 41 distinct IDs across images; no stable fixes identified. Two TLS findings have strong package-separation evidence but image-level binary/symbol proof remains missing; libxml2 conservatively AFFECTED. No further identical builds, no waiver, no push/deploy, no T05. See [registry evidence](evidence/T04/registry-ci.md#t043a-sr--residual-review-2026-12-12) for grouped IDs and bounded owner decision. Next: owner decision on exception design vs strict wait, then a single retained immutable OCI candidate and focused evidence; B publication and all T04.2H gates remain closed/open respectively. No tests rerun for docs-only changes.


### T04.3A-SR / B / C — controlled candidate and offline release preparation (2026-12-12)
Owner authorized implementation only, not acceptance/push/merge/deployment. Candidate CI retains exact tested single-platform OCI archive after smoke and mandatory secret scan, verifies config identity by round-trip, records manifest and evidence hashes and native library symbols; unchanged strict gate remains last and fails on residual High/Critical. Offline release evaluator requires independently pinned candidate and owner approval files, per-CVE exact target/package/version/severity/manifest scope, evidence, controls, max 30 days, rejects fixable/new/unreviewed findings. No active approval. Format 2 inventory supports one private Docker Hub repo with distinct digest-only role references; format 1 retained. Offline plan creates tags/inventory but never publishes. CI pending; no full backup rerun requested. Actual candidate results, license review, owner-approved risk files, registry namespace/visibility/token, publication approval and real pull/rollback remain gates. All T04.2H open; no T05 or production changes.


### T04.3 retained OCI transport correction (2026-12-12)
Run 48872499004: base and contract passed, both images built, smoke, runtime native evidence and media, SBOM/vulnerability/secret scan passed. Both failed the retain step before archive upload/strict gate. Downloaded evidence ZIPs 16568715444 and 16567802742; SHA-256 verified against GitHub. Engine 29.4.2 reports manifest IDs (matching Buildx containerimage.digest and Trivy ImageID); OCI conversion manifests had distinct config IDs. Prior comparison incorrectly required config ID == manifest ID and round-trip ID unchanged after manifest conversion. Fix: direct Buildx single-platform OCI output, verify raw manifest SHA from index, Docker load exact archive and tag by tested manifest digest, retain unchanged archive after smoke/secret gate. No Dockerfile, app or gate change. Runtime evidence reports no mbedtls_ssl_ dynamic symbols in extracted crypto/XML/avformat library reports; libxml2 parser symbols present. Not proof of full static/dlopen reachability; no risk approval. No OCI bytes retained from failed run; one replacement candidate run is necessary. No registry push or deployment; all T04.2H open.


### T04.3 — retained immutable candidate result (2026-12-12)
Run 48873476926 completed: base and contract passed; both direct OCI builds, smoke, SBOM, secret scan, archive identity and upload passed; runtime native symbols/media passed. Both image jobs fail solely at unchanged strict vulnerability gate (dashboard 46 High, runtime 80 High + 3 Critical; no fix reported). Candidate/evidence artifact IDs and exact manifest pins in evidence/T04/registry-ci.md. No further rebuild needed for these retained bytes; retain private archives before 2026-12-25 UTC expiry. Next: scoped per-CVE owner decision on reviewed evidence, fresh advisory check, verify actual archive bytes, then separately authorized registry publication. No acceptance, merge, push or deployment; T04.2H remains open. Backup run 48873476997 succeeded automatically, not manually rerun. No T05 changes.


### T04.3 Final Risk Acceptance / B (2026-12-12)
Retained CI 48873476926 candidates unchanged. Added owner-operated private-registry publisher in scripts/registry (outside build context/registry and backup workflow path filters); offline-only contract CI. Requires separate owner-authenticated short-lived authorization pin, independently approved per-CVE risk files, exact archive/manifest verification, fresh strict-scope vulnerability and mandatory secret scans, official PostgreSQL 18 amd64 identity, private repository/license/exclusive writer confirmation, preserve-digests copy and remote tag+digest verification. No automatic publish, no credentials used, no new build requested, no approval activated. No real registry integration test; owner runner prerequisites and actual archives still need verification. See risk proposal and scripts/registry/README.md. T04.2H open; no T05 changes.


## T05.2C.3 — fail-closed staging acceptance preparation (2026-12-21)
Owner asked to start T05.2C.3 on master-only `6e9e5c7`. C.3 acceptance itself cannot run here: Windows agent, no Docker, no owner staging origin/credentials/authorization, remaining C.2 proofs open (worker-only key mount, Vault-backed worker route, host egress). Implemented fail-closed preparation only: `infra/docker/scripts/t05-c3-preflight.mjs` prints codes and never secrets; runbook `docs/implementation/T05-STAGING-ACCEPTANCE.md`; dashboard article editor warns that MCP publish needs `{slug, translations.fa/en}` JSON because copywriter output is Persian markdown; T05 CI no longer gated on closed PR #4. C.1 `compose.t05.yml` unchanged and still rejects real-connector `.invalid` hosts. No publish, no production, no Luca mutation.

- Agent/tool: Grok 4.7 / Cursor.
- Tests: `node --test infra/docker/scripts/t05-c3-preflight.test.mjs` → 6/6 passed, zero skip; empty CLI `node infra/docker/scripts/t05-c3-preflight.mjs` → exit 2, `T05 C3 PREFLIGHT BLOCKED`; `pnpm typecheck` passed. Environment: Windows 11, Node 26.4.0, no Docker. Local dashboard login page loaded at `http://localhost:4300/login`; article editor banner not exercised because owner credentials were not used. Starting local `pnpm dev` applied pending migration `0008_article_receipt_write_once` on the owner's local cluster.
- Result: partial / blocked_external. C.3 not passed.
- Next: owner Linux Docker C.2 remaining proofs, then owner-authorized C.3 read discovery, then separately authorized staging publish with structured JSON, receipt and no duplicate.

## Luca MCP Docker Desktop pilot — 2026-12-22
Agent/tool: Codex. Owner authorized a test article on lucaloupe.ir and confirmed the existing `studio_mcp.secret` file on the Luca VPS without disclosing its value. Added an opt-in local Compose overlay and runbook. Tests: Compose config passed; API/worker recreated and healthy; both fetched Luca protected-resource metadata over HTTPS with HTTP 200. Initial probe failed via Telegram-only proxy (403); local overlay adds `lucaloupe.ir` to NO_PROXY and direct egress, after which both reads succeeded. No credential or article write was performed. Blockers: owner must enter existing secret in Studio UI, then exact connection/workspace/brand binding must be configured; signing custody, Luca publish flags, approval and receipt checks remain. Next: register the connection once, bind destination, retest read-only, then prepare signed publish.

Follow-up: Owner saved `studio_mcp` secret through dashboard. Agent read only non-secret connection metadata from local PostgreSQL and wrote exact public destination binding to gitignored `.env`; no secret was printed. Compose config passed, API/worker recreated healthy. Agent clicked dashboard retest; UI now reports successful authenticated Luca probe and `READ_PROBE_SUCCEEDED` for `site_inspect`. Draft and publish stay blocked (`DRAFT_INTENT_NOT_WIRED`, `DELEGATED_APPROVAL_NOT_READY`). No article write. Next: worker-only signing key, authority map, Luca publish/delegated flags, structured article and approval.

Next slice: Added worker-only read-only Docker named volume for signing PEM, API authority metadata environment without key mount, and one-shot PowerShell importer for a local PEM outside the checkout. Compose config passed, API healthy, worker running. Importer exercised with a dummy PEM header in a disposable volume; worker UID 1000 and mode 0400 verified. Disposable volume removed; no real PEM, no authority activation, no Luca flag change, no article write. A combined fixture-generation/cleanup shell command and a separate dummy-file cleanup command were rejected by automatic command review; the Docker volume was removed, and the harmless temporary dummy header file may remain in the OS temp directory. Next owner step: securely transfer existing `/root/studio-luca-approval/approval.pem` to a private local path outside repositories and report only that path. Agent then imports/verifies it, configures authority map, coordinates Luca flags, and runs approved article/receipt acceptance.

Owner challenged the assumption of generic MCP compatibility. Inspection confirmed the connector is contract-specific (`content-article-mcp-v1`) with Luca/Tobe route variants; documented limitation and future mapping need. Read-only Windows check showed no sshd service/process/listener on TCP 22 (localhost connect failed), despite owner's statement that SSH Server is enabled. No inbound SSH setting changed and no key copied. Safer next transfer is Windows OpenSSH client pulling from the owner's known Linux SSH endpoint; exact host/user/port remain user-specific. No implementation or publication claim beyond previous slice.
# 2026-12-22 — generic MCP discovery slice

Agent: Codex. Milestone: آغاز حذف وابستگی اتصال سایت به سورس/سرور مقصد. Files: `packages/connectors/cms/src/generic-discovery.ts`, آزمون آن، `docs/architecture/GENERIC-MCP-SITES.md`, `DECISIONS.md`, `PROGRESS.md`. Test: `node --test packages/connectors/cms/src/generic-discovery.test.ts` (2/2 pass). Result: پذیرش محدود schema و رد نام تکراری/ارجاع خارجی؛ بدون فراخوانی ابزار. Blocker: API/UI کشف و ثبت نگاشت هنوز وجود ندارد. Next: API خواندنی discovery با احراز هویت اعلام‌شده توسط سرور، سپس نگاشت نسخه‌دار مقاله و فرم ثبت سایت.
# 2026-12-22 — MCP mapping suggestion slice

Agent: Codex. Milestone: پیشنهاد اولیهٔ نگاشت مقاله بر اساس schema کشف‌شده، بدون اجرای ابزار. Files: `packages/connectors/cms/src/generic-discovery.ts`, آزمون، `PROGRESS.md`, `WORK-REPORT.md`. Tests: `node --test packages/connectors/cms/src/generic-discovery.test.ts` (3/3 pass), `pnpm typecheck` (pass). Result: ابزارهای مبهم `unknown` می‌مانند و همهٔ پیشنهادها `requires_review` دارند. Blocker: مسیر شبکه/API، metadata احراز هویت، ذخیرهٔ نگاشت و UI هنوز پیاده نشده‌اند. Next: اتصال کشف خواندنی به API با مقصد محدود، سپس فرم ثبت سایت و تأیید نگاشت.

# 2026-12-22 — generic MCP registration and read discovery

Agent: Codex. Milestone: form/API read-only vertical slice. Files: CMS generic-site connector, SDK description method, contracts/API route, orchestration connection service, dashboard connections form/card, generated OpenAPI, CMS README, architecture/progress/report. Tests: `pnpm typecheck` pass; `pnpm contracts:check` pass; scoped generic/SDK tests 10/10; `pnpm test:unit` 234 pass, 1 pre-existing skip, 0 fail. Docker build attempted and blocked at Docker Hub registry HEAD for `docker/dockerfile:1` with HTTP 403; running Docker images remain old. Result: same-origin OAuth client_credentials metadata, Vault secret, guarded `tools/list`, schema display; no remote write. Limitations: arbitrary site auth methods, versioned article mapping, generation/publish worker remain open. Next: resolve image build access, verify UI against saved MCP account, then persist reviewed mapping and adapt generator/worker.

# 2026-12-22 — reviewed MCP tool mapping

Agent: Codex. Milestone: owner-reviewed draft/publish tool selection. Files: API contract and OpenAPI, connection service, dashboard card, CMS README, architecture/progress/report. Tests: `pnpm typecheck`, `pnpm contracts:check`, scoped CMS tests 10/10 pass. Result: owner route rechecks schema hash and selected candidate tool names, saves reviewer/time/hash/tool names in existing tenant-scoped connection config, and audits selection. No worker invocation or article field mapping. Docker build still blocked by Docker Hub 403; local running UI remains old. Next: image build and live read validation, then field mapping/generation and guarded worker publication.

# 2026-12-22 — local Docker fallback and observed live read

Agent: Codex. Milestone: activate and inspect local build. Files: `infra/docker/Dockerfile.local-runtime`, `Dockerfile.local-dashboard`, `compose.local-rebuild.yml`, `scripts/rebuild-local-mcp.ps1`, progress/report. Standard Compose build failed at Docker Hub frontend 403; removing frontend syntax exposed inaccessible `auth.docker.io`. Host `pnpm build` passed. Derived local images from pre-existing `t04-dev` images, keeping Linux Next dependencies because Windows standalone symlinks were invalid in the first derived dashboard attempt. Second dashboard image and API were recreated healthy; `http://127.0.0.1:4300/login` returned 200. Authenticated browser showed four real Luca MCP tool names after clicking read-only discovery. No article write or new generic account test. Next: schema field mapping and generation/worker use, with separate reviewed execution contract.

# 2026-12-22 — MCP field inventory and structured draft rendering

Agent: Codex. Milestone: connect reviewed field roles to local website draft generation. Files: `generic-discovery.ts` and tests, `connections.ts`, `runs.ts`, contracts/OpenAPI, dashboard connection UI, local Docker runtime/overlay/rebuild script, CMS README and architecture/progress/report. Tests: focused renderer/schema tests 5/5, full unit 236 pass/1 skip/0 fail, typecheck and contract check pass. Rebuilt local API/worker/dashboard healthy; read-only Luca MCP discovery remains visible. Result: deterministic JSON projection for uniquely mapped active generic MCP connection; missing required fields or length violations force revision. No generic remote draft/publish call, no live new-site account, no end-to-end generation acceptance. Next: add connection target to article content, verify schema at execution, implement draft receipt/reconciliation and approval-bound publish using selected tools.

Follow-up: English locale fields default to unmapped so a Persian draft is not silently reused as translation. Focused test 6/6 pass and typecheck pass; runtime image rebuilt and API/worker recreated healthy.

## 2026-12-22 — generic MCP execution boundary

Agent/tool: Codex, local CLI and Docker Desktop. Milestone: bind generated article revision to reviewed MCP mapping and close unsafe generic publish/reconcile paths. Files: `packages/orchestration/src/runs.ts`, `execution.ts`, `packages/contracts/src/api.ts`, generated OpenAPI, local runtime Dockerfile, progress/report. Tests: typecheck pass; contracts check pass; unit 237 pass, 1 skip, 0 fail; local rebuild succeeded and API healthy. Result: generic MCP write goes to manual review even if capability state becomes inconsistent; reconciliation cannot mark success or resend from `NOT_FOUND`. No remote article write. Remaining: reviewed result schema and receipt/idempotency/reconciliation contract, then guarded tool execution and end-to-end acceptance. Next: implement these in Studio; owner reviews an actual draft and intended destination when ready.

## 2026-12-22 — reviewed MCP receipt paths

Agent/tool: Codex, CLI and Docker Desktop. Milestone: expose advertised output fields and persist owner-selected draft ID, published ID and URL paths against the current tool schema hash. Files: generic discovery/index/test, connection service, API contract/OpenAPI, dashboard connection form, progress/report/architecture docs. Tests: typecheck and contracts check passed; unit 238 pass, 1 skip, 0 fail; local rebuild completed with healthy API. Result: receipt path selection is reviewable and server-validated, including source tool and string field type. No generic remote write. Remaining: publish-tool input binding, operation idempotency/status semantics, live receipt acceptance and worker integration. Next: implement those in Studio before allowing a reviewed article to publish.

## 2026-12-22 — MCP publish input binding

Agent/tool: Codex and local CLI/Docker Desktop. Milestone: owner review of publish-tool draft ID and optional idempotency-key input paths. Files: generic discovery/index/test, connection service, execution binding, API contract/OpenAPI, dashboard connection form, progress/report/architecture docs. Tests: typecheck pass, contract check pass, 239 unit pass, 1 skip, 0 fail. Server re-reads tool schema and rejects non-string paths, duplicate roles, and any other unmapped required publish field. Generic worker writes remain blocked. Next: review status/reconciliation tool and output semantics, then test live receipts before guarded execution.

## 2026-12-22 — MCP operation status mapping

Agent/tool: Codex, CLI and Docker Desktop. Milestone: owner-reviewed operation lookup tool and schema-bound input/status/article ID/URL paths. Files: generic discovery/index/test, connection service, execution binding, API contract/OpenAPI, dashboard connection form, progress/report/architecture docs. Tests: 240 unit pass, 1 skip, 0 fail; typecheck and contract check pass. Result: third tool and its fields can be reviewed and stored; server rejects wrong field types, duplicate output paths and unmapped required lookup inputs. Generic worker remains write-disabled. Remaining: map actual status values, validate live read response and idempotency behavior, then guarded draft/publish execution through ActionIntent. No remote write in this slice.

## 2026-12-22 — conservative generic MCP status interpretation

Agent/tool: Codex, CLI and Docker Desktop. Milestone: review exact success status literal and implement fail-closed status receipt interpretation. Files: generic discovery/index/test, connection service, API contract/OpenAPI, dashboard form, progress/report/architecture docs. Tests: 241 unit pass, 1 skip, 0 fail; typecheck and contract check pass. Result: only exact success with nonempty article ID and same-origin HTTPS URL counts; all other outcomes remain unknown and cannot justify resend. No generic MCP operation key exists yet from an approved write, and the generic connector only supports discovery, so no live status response or idempotency behavior was tested. No remote write. Next: build an explicit reviewed execution contract and acceptance path for draft creation, receipt and reconciliation before enabling generic publication.

## 2026-12-22 — generic MCP draft adapter, before worker wiring

Agent/tool: Codex, local CLI and Docker Desktop. Milestone: keep system operation key out of generated article JSON and add a separate guarded draft-write adapter. Files: CMS generic discovery/index/profile/SDK/site and tests, connector port and guard, connection mapping, API contract/OpenAPI, dashboard role selection, progress/report/architecture docs. Tests: 243 unit pass, 1 skip, 0 fail; typecheck, contracts check and diff check pass. Mock adapter acceptance confirms stable intent key insertion, exact current schema hash, bound intent/revision/content hash, and draft ID receipt. This mock is not live site evidence. Generic `draft_write` capability remains needs_access, and no independent draft ActionIntent/worker route exists, so no remote write was executed. Next: create separate draft intent and worker state handling that records draft receipt without marking content published, then accept a live reviewed draft and reconcile before enabling publish.

## 2026-12-22 — independent generic MCP draft ActionIntent

Agent/tool: Codex, CLI, Docker Desktop. Milestone: API/UI intent creation, human approval, separate worker draft state path and receipt recording. Files: `packages/orchestration/src/execution.ts`, API contract/OpenAPI/route, dashboard publishing component, execution repo and migration 0009, local Docker image/overlay/rebuild script, backup schema gates/tests, new acceptance test and documentation. Tests: typecheck and contracts check passed; unit 243 pass/1 skip/0 fail; existing acceptance 133/133 pass; new focused real-PostgreSQL acceptance 1/1 pass; Linux backup remediation tests 7/7 pass; local database reports schema 0009, API healthy and Dashboard HTTP 200. Result: draft intent has its own stable key, revision/mapping binding and owner approval. Worker can record a draft ID without a publication row or published content state; unknown results never resend. Current generic `draft_write` capability remains needs_access because no live write acceptance exists, so local worker moves approved intents to manual review without calling a write tool. No live article draft or publish. Remaining: controlled first live draft probe, verify remote receipt/idempotency and status semantics, then mark capability verified and enable worker dispatch. Full backup capture/restore integration on schema 0009 was not run in this environment; backup gate unit tests passed in Linux.

## 2026-12-22 — Luca generic MCP discovery and input binding

Agent/tool: Codex, local CLI and Docker Desktop. Milestone: reuse encrypted OAuth credential through owner API/Vault, discover the full-scope generic Luca tools, support schema constants and trusted system fields for draft input, and derive a stable idempotency key prefix from an anchored schema pattern. Files: connection service, generic discovery/site adapter and tests, execution binding, API contract/OpenAPI, dashboard mapping roles, local-only pilot helper, progress/report/architecture docs. Verification: typecheck and contracts check passed; unit 245 pass/1 skip/0 fail. Full-scope generic connection active; no live write. Luca output schema advertises an opaque payload, so draft ID receipt mapping and live acceptance remain open. Generic draft capability stays needs_access. Next: reviewed opaque receipt path and controlled draft acceptance; publication remains gated.

## 2026-12-22 — Reviewed opaque MCP draft receipt path

Agent/tool: Codex, local CLI and Docker Desktop. Milestone: owner-reviewed draft receipt path beneath an advertised opaque output root, bound to current schema and ActionIntent, with runtime result checks. Files: connection review service, execution binding, CMS generic adapter/test, API contract/OpenAPI, dashboard connection UI, docs. Verification: typecheck and contracts check passed; 245 unit pass/1 skip/0 fail including synthetic numeric receipt and non-2xx rejection. No live write; generic draft capability remains needs_access. Next: confirm actual Luca receipt path from MCP evidence, review mapping, then controlled approved draft acceptance.

## 2026-12-23 — Restore local Docker and confirm Luca draft receipt path

Agent/tool: Grok 4.7 / Cursor, Docker Desktop. Milestone: bring the current Studio source back onto the owner's local Docker install, then confirm the Luca draft receipt path from MCP contract evidence before any write.

What was found:
- Running containers belonged to the 2026-12-11 `Studio-Docker-Test` stack, schema 0007, owner and brand present, **zero connections**, empty Vault, no Telegram bot.
- Root `.env` was missing. Existing `studio-t04` volumes and `C:\Users\DELL\studio-t04-secrets` were reused. Secrets were copied into gitignored `.env` and never printed.
- Host Node 22 / missing pnpm were bypassed with Node 26.12.1 and Corepack pnpm 11.9.0. Full image rebuild succeeded; Docker Hub was reachable.

What was done:
- Rebuilt `studio-runtime:t04-dev` and `studio-dashboard:t04-dev` from current source.
- Recreated Compose with `compose.yml` + `compose.luca-local.yml` without deleting volumes.
- Applied migrations 0008 and 0009. API healthy, dashboard login HTTP 200, worker running.
- Luca public protected-resource metadata still advertises `https://lucaloupe.ir/mcp/service` and scopes `articles.read articles.draft.write articles.publish`.
- Contract evidence for the draft receipt: MCP envelope `structuredContent.payload`, and Luca discovery text says the article ID is the receipt's string `id` field. Dedicated Studio adapter already reads `payload.id`. The dashboard hint that suggested `payload.article_id` was wrong for this site and was corrected. Mapping status now treats `draft_receipt_path` as a recorded receipt path.
- No live `tools/list`, no draft, no publish. Generic `draft_write` stays `needs_access`.

Files: dashboard connections page, `.env` (gitignored, not committed), WORK-REPORT, PROGRESS, LUCA-DOCKER-DESKTOP, GENERIC-MCP-SITES.

Tests: `pnpm typecheck` passed; dashboard production build passed; migrate `2 applied; schema 0009`; `readyz` 200; login page 200. Full unit/acceptance suite not rerun.

Blocker: owner must log in and recreate the Luca `mcp-generic-v1` connection in the dashboard, entering the client secret only in the form. After that the agent can bind destination UUIDs, re-read live tool schemas, save mapping with `draft_receipt_path=payload.id`, and prepare a human-approved draft. Publication stays gated.

Next: owner login + recreate Luca generic MCP connection.

## 2026-12-23 — Docker owner password recovery

Owner could not sign in. The existing `infra/local/reset-owner.ts` only supports the embedded local database, not this Docker install. Added interactive `infra/docker/scripts/reset-owner.ts` and `reset-owner.ps1`. The script reads the current owner email, asks twice for a new password on a TTY, stores only the argon2 hash, clears lockout and revokes sessions. Password is never accepted on the command line. Non-interactive execution fails closed. Account email remains `hamidreza.lipar@gmail.com`. Next: owner runs the recovery script, signs in, then recreates the Luca MCP connection.

## 2026-12-23 — Dedicated Luca MCP read probe

Agent/tool: Grok 4.7 / Cursor, Docker Desktop. Milestone: finish the owner-created dedicated MCP connection and run the live read probe.

What was found:
- Owner signed in, created brand `لوکا`, and saved connection `luca mcp server` as `content-article-mcp-v1` with client `studio_mcp`. Vault held the secret. Card rows matched fail-closed defaults: `NO_SITE_CONNECTED`, `DRAFT_NOT_CONFIGURED`, `DELEGATED_APPROVAL_NOT_READY`, `NO_STANDARD_ENDPOINT`.
- Stored `base_url` was `https://lucaloupe.ir/mcp/service`. Dedicated connector accepts origin only. Operator destination map was `{}`.
- A complete local Luca source checkout was not required.

What was done:
- Normalized the saved dedicated `base_url` to `https://lucaloupe.ir`.
- Bound the exact connection/workspace/brand UUIDs, origin, resource, client ID and `route: public` in gitignored `.env`.
- Recreated API and worker with `compose.yml` + `compose.luca-local.yml`.
- Live read retest succeeded: connection `active`, health account `Luca`, `site_inspect` `verified` / `READ_PROBE_SUCCEEDED`. `draft_write` is `DRAFT_INTENT_NOT_WIRED`. `article_publish` remains `DELEGATED_APPROVAL_NOT_READY`. `article_export` remains manual.
- No draft, no publish, no secret printed. Worker approval volume is still empty.

Files: gitignored `.env`, connection config row, WORK-REPORT, PROGRESS, LUCA-DOCKER-DESKTOP.

Tests: live OAuth + MCP `content_health` through the saved Vault secret. API `readyz` 200. Full unit suite not rerun.

Blocker: owner must copy the existing Luca `approval.pem` to a private local path outside both repos. Do not paste the PEM into chat.

Next: import the worker-only approval key, then configure matching authority metadata. Publication stays gated.

## 2026-12-23 — Luca approval key custody

Agent/tool: Grok 4.7 / Cursor, Docker Desktop, owner-authorized SSH. Milestone: transfer the existing approval key and bind Studio authority metadata without publishing.

What was done:
- Connected to the Luca VPS with the existing local SSH key. The remote file `/root/studio-luca-approval/approval.pem` was present, mode 0400, size 2484.
- Copied it to `C:\Users\DELL\studio-luca-approval\approval.pem` outside both repositories. Contents were not printed. Local ACL was restricted to the current user.
- Imported the key into worker-only volume `studio-t04_luca_approval` as `/run/secrets/studio_approval_01a2a1e7-1713-7501-95c5-158c4d78f1cf.pem`, UID 1000, mode 0400. API has no key mount.
- Bound `STUDIO_CONTENT_APPROVAL_AUTHORITIES` for the current connection with origin/resource/public origin, client `studio_mcp`, key ID `studio-luca-v1`.
- Read-only check on the VPS: `PublishEnabled=true`, `DelegatedApprovalEnabled=true`, required delegated client `studio_mcp`, key ID `studio-luca-v1`. No Luca flag was changed.
- Recreated API/worker. Live retest: connection `active`, `site_inspect` `READ_PROBE_SUCCEEDED`, `article_publish` `FIRST_LIVE_AUTHORIZED`. No draft or publish.

Files: gitignored `.env`, local key path outside the repo, WORK-REPORT, PROGRESS, LUCA-DOCKER-DESKTOP.

Tests: live MCP health probe after authority bind. Full unit suite not rerun.

Blocker: a root password was pasted into chat and must be rotated by the owner. It was not used for this transfer.

Next: prepare one human-approved structured test article and receipt check. Do not publish from chat.
