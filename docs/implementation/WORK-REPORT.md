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
