# تصمیم‌های معماری
| شناسه | تصمیم | دلیل و پیامد |
|---|---|---|
| ADR-001 | Modular monolith با worker جدا | نگهداری ساده؛ تفکیک سرویس فقط با گلوگاه واقعی |
| ADR-002 | PostgreSQL برای state، outbox و صف | کاهش زیرساخت؛ ایجاد outbox همراه تغییر دامنه در یک transaction |
| ADR-003 | Policy مستقل از LLM | مدل تصمیم اجرایی نهایی دربارهٔ دسترسی ندارد |
| ADR-004 | قرارداد capability per account | مجوزها میان حساب‌ها و زمان‌ها یکسان نیست |
| ADR-005 | تأیید وابسته به hash و نسخه | محتوای ویرایش‌شده با تأیید قبلی ارسال نشود |
| ADR-006 | WordPress-first؛ CMS port | **superseded 2026-12-01 توسط ADR-034** |
| ADR-007 | manual handoff معتبر | نبود API به معنی ساخت API خیالی یا پنهان‌کردن محدودیت نیست |
| ADR-008 | MCP façade روی همان service layer | جلوگیری از دو هسته و اختلاف مجوز |
| ADR-009 | دارایی‌ها خارج از DB | نسخه و checksum در DB، فایل در storage |
| ADR-010 | رسانهٔ محلی به‌عنوان fallback | وابستگی به Canva یا سرویس پولی مانع تولید اولیه نباشد |

ADR-011: چندبرندی پویا از نسخهٔ اول، بنا بر توضیح مالک؛ چهار industry pack داده‌ای و برند پنجم بدون کدنویسی.
ADR-012: free_only پیش‌فرض، Zernio اختیاری و درخواست پرداخت/شارژ برای هزینهٔ لازم؛ برنامه به واسط پولی وابسته نیست.

هر تغییر: وضعیت proposed/accepted/superseded، تاریخ، گزینه‌های ردشده، اثر migration و شواهد ثبت شود.

## تصمیم‌های مرحلهٔ ساخت (M0 — 2026-11-11)
ADR-001 تا ADR-012 بالا وضعیت accepted دارند و بدون تغییر اجرا می‌شوند. تصمیم‌های زیر در زمان ساخت و با بررسی واقعی دستگاه و registry گرفته شده‌اند.

| شناسه | وضعیت | تصمیم | گزینه‌های ردشده | اثر migration | شواهد |
|---|---|---|---|---|---|
| ADR-013 | accepted | پوشهٔ `v2` ریشهٔ pnpm workspace است. Node 26 LTS، TypeScript 7 فقط برای type-check، اجرای مستقیم فایل‌های `.ts` با type-stripping بومی Node، آزمون با `node:test`. بسته‌های داخلی مستقیماً `src/index.ts` را export می‌کنند و مرحلهٔ build ندارند. | tsx/ts-node، vitest، build جدا برای هر بسته | ندارد | `pnpm typecheck`، `pnpm test`، DEPENDENCIES.md |
| ADR-014 | accepted | قرارداد code-first: schemaهای zod در `packages/contracts` منبع واحدند؛ JSON Schema و OpenAPI 3.1 از همان‌ها تولید می‌شود و API همان جدول مسیر را ثبت می‌کند. آزمون M0 ناهم‌خوانی فایل تولیدی با منبع را رد می‌کند. | OpenAPI دست‌نویس؛ تولید از decorator | ندارد | `pnpm contracts:check` |
| ADR-015 | accepted (اجرا در M2) | صف پایدار روی جدول‌های خود استودیو (`outbox_events`، `jobs`، lease با `FOR UPDATE SKIP LOCKED`) ساخته می‌شود. | pg-boss 12.38.2: بررسی شد و سالم است، اما retry خودکار و schema جدای آن با قاعدهٔ «بدون retry کور برای side effect نامعلوم» و جدول‌های سند داده هم‌راستا نیست. پشت port صف قابل جایگزینی می‌ماند. | جدول‌های صف در migration مرحلهٔ M2 | — |
| ADR-016 | accepted | پروفایل local بدون Docker: PostgreSQL 18.6 از باینری `embedded-postgres` با `pg_ctl` مستقل از API و worker اجرا می‌شود. پروفایل server به هر PostgreSQL 18 با `STUDIO_DATABASE_URL` وصل می‌شود. | نصب PostgreSQL با installer (نیاز به دسترسی مدیر و فضای زیاد)، PGlite (تک‌اتصالی)، Docker Desktop (نصب نیست و مجوز آن برای هر استفاده رایگان نیست) | ندارد | `pnpm db:start`، infra/README.md |
| ADR-017 | accepted | جداسازی در خود پایگاه داده: نقش برنامه `studio_app` (غیرمالک، بدون BYPASSRLS) و نقش migration `studio_migrator`. هر تراکنش `app.workspace_id` و در مسیرهای برند `app.brand_id` را تنظیم می‌کند و RLS بر پایهٔ آن‌ها فیلتر می‌کند؛ FK مرکب جلوی ارجاع بین برندها را می‌گیرد. جدول‌های هویت RLS ندارند. | فقط فیلتر در کد برنامه | `0001_core.sql` | tests/integration/isolation.test.ts |
| ADR-018 | accepted | دادهٔ اجرا خارج از مخزن در `STUDIO_HOME` است: کلید اصلی vault، رمزهای محلی پایگاه داده، دادهٔ PostgreSQL و دارایی‌ها. پیش‌فرض ویندوز `%LOCALAPPDATA%\ContentStudio`؛ با `STUDIO_HOME` در `.env.local` قابل تغییر است. | نگهداری داخل پوشهٔ پروژه (خطر commit یا zip شدن کلید همراه پروژه) | ندارد | packages/security/src/vault.ts |
| ADR-019 | accepted | مسیر رایگان پیش‌فرض: انتشار با API رسمی مستقیم فقط پس از اثبات روی حساب؛ تا آن زمان export دستی مسیر دائمی است. Zernio مسیر اختیاری به‌ازای هر حساب (سهمیهٔ رایگان دو حساب برای کل مالک). Postiz تا زمانی که مسیر مستقیم مسدود نشده ارزیابی نصب نمی‌شود. Canva اختیاری. رسانه با قالب محلی. | وابستگی هسته به واسط پولی | ندارد | config/capability-register.json |
| ADR-020 | accepted | تولید بدون هزینه در M1 با provider «قالبی» محلی و deterministic انجام می‌شود که فقط از دادهٔ ثبت‌شدهٔ برند استفاده می‌کند و جای خالی اطلاعات را علامت می‌زند. همان رابط درگاه مدل در M3 مدل محلی و در M6 هارنس را می‌پذیرد. fallback پولی خودکار وجود ندارد. | فراخوانی API پولی؛ ساخت متن با اطلاعات حدسی | ندارد | packages/ai، agents |
| ADR-021 | accepted | سرویس‌های کاربردی (use case) در `packages/orchestration` هستند و `packages/domain` خالص می‌ماند (ماشین حالت، هش، زمان، آمادگی برند). داشبورد، و بعداً MCP و پیام‌رسان، همه از همین سرویس‌ها و همین PolicyEngine عبور می‌کنند. | منطق در route handler | ندارد | — |
| ADR-022 | accepted (موقت تا M2) | در M1 اجرای run در همان فرایند API و بلافاصله پس از ثبت پایدار انجام می‌شود (تولید قالبی چند میلی‌ثانیه طول می‌کشد). وضعیت هر گام در پایگاه داده ثبت می‌شود. در M2 همان executor از طریق outbox و worker جدا صدا زده می‌شود. | ساخت کامل worker در M1 (خارج از دامنهٔ M1 در نقشهٔ اجرا) | ندارد | docs/implementation/M1.md |
| ADR-023 | accepted | داشبورد فقط با مبدأ خودش حرف می‌زند: Next مسیر `/api/*` را به API پروکسی می‌کند. مرورگر هیچ رازی نگه نمی‌دارد و کوکی نشست HttpOnly است. | CORS مستقیم مرورگر به API | ندارد | apps/dashboard/next.config.ts |

## تصمیم‌های مرحلهٔ M2 (2026-11-14)
| شناسه | وضعیت | تصمیم | گزینه‌های ردشده | اثر migration | شواهد |
|---|---|---|---|---|---|
| ADR-024 | accepted | worker نقش برنامه (`studio_app`) را بدون BYPASSRLS نگه می‌دارد. فقط چهار تابع `SECURITY DEFINER` روی جدول‌های صف (`dispatch_outbox`، `claim_jobs`، `finish_job`، `heartbeat_job`) از مرز workspace عبور می‌کنند و جز شناسه و زمینهٔ کار چیزی برنمی‌گردانند؛ اجرای خود کار در تراکنش محدود به همان workspace/brand و زیر RLS است. نقش برنامه روی `jobs` فقط SELECT دارد. | نقش جدای worker با BYPASSRLS؛ فهرست‌کردن workspaceها و پرس‌وجوی جدا برای هر کدام | `0002_execution.sql` | tests/acceptance/m2-execution.test.ts |
| ADR-025 | accepted | وضعیت `executing` پیش از تماس بیرونی commit می‌شود. کار با lease منقضی یا قصد در `executing`/`unknown` هرگز دوباره ارسال نمی‌شود؛ ابتدا `getOperationStatus` با همان کلید پایدار (`provider_key`) پرسیده می‌شود. «یافت نشد» اثبات عدم ثبت است و فقط در این حالت ارسال دوباره با همان کلید مجاز است. ماشین حالت action برای این منظور `executing→reserved`، `unknown→reserved`، `failed→authorized/awaiting_approval` (فقط با فرمان صریح) و `authorized→failed/manual_required` را می‌پذیرد. | retry خودکار صف (pg-boss) | `0002_execution.sql` | A05 در m2-execution.test.ts |
| ADR-026 | accepted | تأیید به payload_hash نسخهٔ محتوا بسته است و immutable است. ویرایش متن یا تغییر زمان آیتم تقویم، قصدهای ارسال‌نشده را `denied` (REVISION_CHANGED) می‌کند. زمان‌بندی دوباره (retry پس از انقضا) تغییر تقویم حساب می‌شود و تأیید تازه می‌خواهد مگر سیاست اجازهٔ خودکار بدهد. تأیید ثبت‌شده با تغییر نسخهٔ سیاست (مثلاً توقف و ادامه) باطل نمی‌شود؛ خود سیاست پیش از هر ارسال دوباره ارزیابی می‌شود. | بستن تأیید به نسخهٔ سیاست | ندارد | A04، A14 |
| ADR-027 | accepted | مسیر دستی (`manual_required`) حتی در حالت `draft_only` ساخته می‌شود، چون انتشار را خود مالک انجام می‌دهد؛ نتیجه با `verification = owner_reported` ثبت می‌شود و هرگز «تأیید ارائه‌دهنده» نمایش داده نمی‌شود. | رد مسیر دستی در draft_only | ندارد | A12 |
| ADR-028 | accepted | کار عقب‌مانده‌تر از ۲ ساعت پس از زمان برنامه‌ریزی‌شده (`PUBLISH_GRACE_MS`) منتشر نمی‌شود (SCHEDULE_EXPIRED) و محتوا به «تأییدشده» برمی‌گردد تا مالک زمان تازه تعیین کند. | انتشار همهٔ عقب‌مانده‌ها پس از روشن‌شدن دستگاه | ندارد | A14 |
| ADR-029 | accepted | پس از حذف v1 (2026-11-15)، workspace از پوشهٔ `v2` به ریشهٔ مخزن منتقل شد و ADR-013 در همین بخش جایگزین می‌شود: ریشهٔ مخزن ریشهٔ pnpm workspace است. مسیرهای داخلی نسبی بودند و تغییری نکردند؛ دادهٔ اجرا بیرون از مخزن (STUDIO_HOME) است. | نگه‌داشتن زیرپوشهٔ `v2` | ندارد | `pnpm typecheck`، `pnpm test` پس از انتقال |
| ADR-030 | accepted | تولید متن M3 به‌تصمیم مالک (2026-11-15) با مدل‌های رایگان OpenRouter (حالت `free_api`، هزینه‌مدل `free_quota`) انجام می‌شود، نه Ollama. سه لایهٔ صفر هزینه: فقط شناسه‌های «:free»، توقف کامل با هزینهٔ گزارش‌شدهٔ غیرصفر، و سقف خرج صفر روی خود کلید. کلید در `STUDIO_HOME/.env` بیرون از مخزن. مدل فقط بخش متنی را می‌سازد و منبع‌ها را کد از دادهٔ برند می‌سازد؛ QA و تأیید انسانی تغییری نکرده‌اند. برنامهٔ هفته و QA قطعی (قالبی) می‌مانند. | Ollama محلی (بدون GPU، کند)؛ API پولی با سقف | ندارد | `packages/ai/src/ai.test.ts`، `pnpm eval:text` |
| ADR-031 | accepted | دارایی‌ها (M3.2، 2026-11-17): هر ردیف `assets` immutable است و ویرایش = ردیف تازه با `parent_asset_id` و `version` (بدون جدول جدای asset_versions). فایل بیرون از DB در `STUDIO_HOME/assets/<workspace>/<brand>/<sha256>` با نوشتن اتمی و بررسی checksum هنگام خواندن. نوع فایل فقط از magic bytes؛ SVG/HTML پذیرفته نمی‌شود. ترتیب `asset_ids` در هش نسخهٔ محتوا حفظ می‌شود (پیش‌تر مرتب می‌شد؛ برای نسخه‌های موجود که همه دارایی خالی داشتند هش تغییری نمی‌کند). دانلود فقط با نشست و RLS برند؛ URL امضاشده به زمانی موکول شد که کانکتور بیرونی به آن نیاز داشته باشد (M5). | جدول asset_versions جدا؛ ذخیره در PostgreSQL (bytea)؛ URL امضاشده از همین حالا | ندارد | `tests/acceptance/m3-assets.test.ts`، `packages/media/src/media.test.ts` |
| ADR-032 | accepted | رندر تصویر (M3.3، 2026-11-17، با تأیید مالک): قالب HTML/CSS → PNG با Chrome/Edge نصب‌شده در حالت headless از طریق پروتکل DevTools و WebSocket داخلی Node؛ بدون بستهٔ npm و بدون دانلود Chromium. صفحهٔ رندر شبکه ندارد (مسدودسازی URL و host-resolver) و اسکریپت صفحه اجرا نمی‌شود؛ متن escape می‌شود. قالب «دفترچهٔ مهندسی» از هویت بصری v1 و فیلد اختیاری `profile.visual` (پالت، نشانی صفحه، برچسب ستون‌ها)؛ بدون آن قالب خنثی. فونت Vazirmatn v33.003 (OFL) در `config/fonts`. ساخت تصویر run تازهٔ `render_visuals` است و طبق ADR-022 درون‌فرایندی اجرا می‌شود (نه worker)، چون side effect بیرونی ندارد. تصویر تازه نسخهٔ تازهٔ محتواست و تأیید قبلی را باطل می‌کند. QA بصری (سرریز، ناحیهٔ امن، حداقل فونت، کنتراست) در همان مرورگر سنجیده می‌شود. | Playwright/Puppeteer (وابستگی و دانلود Chromium روی درایو پر)؛ resvg/satori (شکل‌دهی و شکست خط فارسی ضعیف)؛ اجرای رندر در worker | استقرار server در M8 به نصب Chromium روی سرور نیاز دارد | `tests/acceptance/m3-render.test.ts`، `packages/media/src/render/render.test.ts` |
| ADR-033 | accepted | ویدئوی ریلز (M3.4، 2026-11-17): اسکریپت ریلز (قلاب، بخش‌ها، جمع‌بندی) به فریم‌های 1080×1920 با همان قالب رندر تبدیل و با FFmpeg محلی به MP4 (H.264 yuv420p، ۳۰fps، گذار محو ۰٫۴ ثانیه) ساخته می‌شود. مدت هر فریم از طول متن (۲٫۶ کلمه در ثانیه، ۲٫۵ تا ۸ ثانیه). ترک صدای AAC خالی برای سازگاری؛ موسیقی پیش‌فرض گذاشته نمی‌شود (مجوز). زیرنویس SRT و VTT جدا و هم‌زمان با فریم‌ها؛ «زیرنویس سوخته» همان متن روی فریم است. خروجی bitexact و بدون فراداده، پس رندر دوباره همان checksum را می‌دهد. QA فنی از خود فایل با ffprobe. ویدئو و صدای upload‌شده با ffprobe سنجیده می‌شوند (مدت واقعی؛ فایل خراب رد). بدون FFmpeg ریلز با UNSUPPORTED_CAPABILITY رد می‌شود و بقیهٔ قالب‌ها ادامه می‌دهند. | کتابخانهٔ npm ویدئو؛ زیرنویس با libass روی ویدئو (تکرار متن روی فریم)؛ موسیقی رایگان پیش‌فرض | اضافه‌کردن صدا یا موسیقی فعلاً در اپ اینستاگرام یا با upload مالک در مرحلهٔ بعد | `tests/acceptance/m3-video.test.ts`، `packages/media/src/video.test.ts` |

ADR-022 (به‌روزرسانی M2): اجرای run‌های داخلی بی‌هزینه و بدون side effect (برنامهٔ هفته، پیش‌نویس، سنجهٔ نمونه) همچنان درون‌فرایندی می‌ماند تا تجربهٔ داشبورد هم‌زمان بماند؛ هر side effect بیرونی فقط از مسیر ActionIntent → outbox → worker اجرا می‌شود.

## تصمیم مالک — مسیر مقاله (2026-12-01)

| شناسه | وضعیت | تصمیم | گزینه‌های ردشده | اثر migration | شواهد |
|---|---|---|---|---|---|
| ADR-034 | accepted | انتشار مقاله روی **سایت‌های اختصاصی با API HTTPS** است، نه وردپرس. Adapter اجرایی `packages/connectors/cms` با قرارداد `studio-article-v1` و نگاشت مسیر در config اتصال. وردپرس فقط README اختیاری می‌ماند. MCP روی هر سایت لازم نیست. | WordPress-first (ADR-006)؛ MCP جدا روی هر سایت مشتری | ندارد | آزمون mock `packages/connectors/cms/src/cms.contract.test.ts`؛ هیچ حساب واقعی verified نیست |

## تصمیم مالک — مسیر Zernio (2026-12-09)

| شناسه | وضعیت | تصمیم | گزینه‌های ردشده | اثر migration | شواهد |
|---|---|---|---|---|---|
| ADR-035 | accepted | Zernio مسیر انتشار منتخب است **فقط برای اتصال‌هایی که مالک صریحاً می‌سازد**. کلید از vault همان اتصال یا ارجاع صریح `credential_source=env` + `env_key=ZERNIO_API_KEY` خوانده می‌شود؛ fallback خاموش به محیط ممنوع است. زمان‌بندی با worker استودیو است نه `scheduledFor` زرنیو. API v1 مستند (پشتیبانی تا 2027-03-07)؛ بدون SDK npm. ZIP دستی می‌ماند. M4 CMS زنده همچنان مسدود خارجی است و passed جعل نمی‌شود. نگاشت حساب قابلیت انتشار را verified نمی‌کند؛ reason ‏`FIRST_LIVE_AUTHORIZED` اجازهٔ اولین Intent تأییدشده را می‌دهد و فقط پس از انتشار زندهٔ موفق همان قالب `LIVE_PUBLISH_PROVEN` می‌شود. | خاموش‌ماندن سراسری Zernio (ADR-012/019 برای هسته همچنان درست است)؛ فعال‌سازی همهٔ برندها؛ Meta OAuth مستقیم در این برش؛ علامت verified پیش از انتشار زنده | ندارد | [M5-PLAN.md](../implementation/M5-PLAN.md)، docs.zernio.com خوانده‌شده 2026-12-09 |


## Owner decision — provider-neutral Studio (2026-12-11)

ADR-036 (accepted direction; implementation in progress): Zernio is one publishing adapter; provider selection is explicit per connection/account/action, never an implicit fallback after unknown side effects. New Zernio dashboard connections accept the API key directly in the existing vault; legacy explicit env references remain compatible. Model gateway must support local, harness-assisted and free/paid cloud providers with owner-managed settings. ADR-030's free-only default remains; its OpenRouter-only/env-only implementation is superseded as the target architecture, not yet as runtime behavior. Paid inference requires explicit cost policy and authorization; no live charge authorized here. ADR-035 remains applicable to the Zernio adapter. Rejected: arbitrary endpoint/command execution, copying login tokens, hard-coded provider UI, automatic paid fallback. Future additive DB migrations and regenerated contracts required; no migration in first slice. See [T03 provider refactor](../implementation/T03-PROVIDER-REFACTOR.md).


## T04 — deployment proposal (2026-12-11)
T04-D01–D08 are proposed deployment decisions, not accepted implementation or changes to ADR-036. Two Studio images (dashboard + shared runtime), independent API/worker/migrator containers, PostgreSQL 18, persistent assets, external KEK, one poller, private network/HTTPS, explicit release/backup gates. No SQL migration or provider changes in design. See [T04 deployment design](../implementation/T04-DOCKER-DEPLOYMENT.md) for alternatives, evidence and consequences. Allocate permanent ADR identifiers after review to avoid concurrent T03 numbering conflicts.

## T05.2A — site-owned capabilities (2026-12-11)
ADR-037 (implementation pending verification): CMS supports explicit content-article-v2 with OAuth client credentials alongside legacy v1. Studio is a consumer of site-owned REST business capabilities, not the owner of their architecture. MCP is optional for personal agents; no duplicate publishing business logic or arbitrary remote command dispatch. v2 connection health proves read only, publication requires independently trusted approval assertion; operator origin allowlist and DNS-pinned HTTPS. See [T05-STUDIO-CONTENT](../implementation/T05-STUDIO-CONTENT.md).

ADR-038: explicit human approval plus per-client independent signature for the content v2 publish pilot. Operator-provisioned connection/destination binding, no model signing capability, no downgrade to site-admin or v1. See T05-STUDIO-CONTENT.md.


## T05.ARCH.2 — MCP-first (owner-approved, 2026-12-11)
Decision T05-ADR-MCP-FIRST supersedes ADR-037 only for new T05 site article integration: use a reusable typed MCP client/profile, not a bespoke REST adapter for each new site. ADR-038 security and all ActionIntent gates remain binding. Preserve historical CMS v1 and Zernio. Retire Luca content REST only after equivalent MCP acceptance and consumer audit. See [T05-MCP-FIRST](../implementation/T05-MCP-FIRST.md). Implementation not started; no dependency or deployment changes.


T05.ARCH.2B.1: explicit MCP profile uses the same durable CMS article path and typed SDK seam, with resource-bound signing and intent hash; SDK composition remains disabled until approved dependency/lockfile and tests. No arbitrary tools or REST fallback. See [T05-MCP-CONNECTOR](../implementation/T05-MCP-CONNECTOR.md).

<!-- T04.2 history integrated from master a67e776; original entries preserved below. -->
## T04.2 — backup/restore (2026-12-11)
Proposed T04-D08 refinement: cold quiesced logical PostgreSQL + assets backup, authenticated encrypted data bundle, separately held Vault key and credentials, isolated restore with worker disabled and reconciliation before resume. Inner manifest v1 implemented as first slice; not proof of operational backup. Reject live overwrite, uncoordinated online snapshots and automatic replay. No schema migration. See [T04.2](../implementation/T04-BACKUP-RESTORE.md).


T04-D08 proposed refinement (T04.2B.1): use native age X25519 recipient encryption with streamed payloads; encrypted manifest/provenance, completion marker, independent offline identity, no plaintext host dump. Guard local quiesced staging only; require externally exclusive maintenance. Public recipient does not authenticate sender; production storage/inventory and key escrow remain gates. No SQL or deployment service changes.


## T04.2G — reviewed recovery security boundaries (2026-12-11)
- Linux-only operations, schema 0007 explicit reference contract; later migrations require review. Transaction-held SHARE/advisory locks + exported snapshot + two archive scans protect capture under exclusive operator maintenance, not hostile administrator/direct filesystem writer.
- Approved recipient fingerprint + independently authenticated inventory canonical SHA and key-custody ID; no age sender-authentication claim. Private stable descriptors, bounded encrypted snapshots, no extra plaintext key file.
- Restore structural verification compares locally reviewed migrations/ACL/RLS/roles and every supported asset reference against extracted bytes. Durable quarantine journal, stop-only incident recovery, no resume/cutover. Original Vault key verification, external action reconciliation and real data Linux acceptance remain separate owner gates. No T05 or production changes.

## T05.T04-INTEGRATION — schema 0008 compatibility (2026-12-11)
The combined T05 checkout explicitly supports schema 0008, with exact reviewed local migration checksums and retained 0007 asset reference semantics (0008 only adds the commitment function/trigger). Old 0007 bundles require the matching previously approved checkout. No automatic migration or version override during recovery. Missing receipt commitments remain unknown/manual; never infer or recreate evidence from backups or destination response. Restore remains quarantined, with full reference schema/ACL/RLS/role checks and no activation. Scoped combined independent review and T04.2H operational gates remain pending. See T05-MCP-SECURITY-REVIEW.md.


## T05.2C.1 — isolated synthetic staging boundary (2026-12-11)
Reuse existing Docker build/service definitions in a separate fresh project. Synthetic read-only MCP probe on internal network only; real connector destination policy unchanged. No operational activation until key/egress/owner gates. No broadened backup namespace or real data restore. See T05-DOCKER-STAGING.md.


## T05.2C.2 — deployment key custody and controlled MCP routing (implementation / CI pending)
Reuse tenant-scoped encrypted Vault credentials, fresh OAuth tokens, existing signed approval/receipt logic and pinned public transport. Server composition requires deployment-owned map per exact connection UUID, workspace/brand UUID, origin, resource and client, in addition to existing origin allowlist. Public mode retains original public-only socket lookup; separate fixed_private mode only exact four MCP/OAuth endpoints, RFC1918 fixed address, connection-derived CA file, original hostname TLS verification, bounded requests, no DNS/redirect/public fallback. Tenant cannot choose address/CA/route. Existing public SSRF guard unchanged; no generic private-network option. Linux server approval authority requires connection-derived file path, worker-owned regular 0400 key, no symlink, bounded descriptor read, zero temporary PEM. Existing local/test signature behavior preserved. Operator mount/host network isolation, Vault/remote credential rotation and revocation/drain procedure in T05-KEY-EGRESS.md; do not activate any real account. New focused unit tests and existing isolated synthetic probe use fixed transport for metadata/OAuth/authenticated MCP, no worker or writes. CI pending, no local Docker or full typecheck claimed. T05.2C.2 not closed: actual worker-only mount and Vault-to-connector private route/rotation/revocation staging proof and deployment egress enforcement remain pending. No new dependency/schema or Luca changes; no production/merge/publication. IR-SC01 and all T04.2H gates open. Remaining roadmap T05.2C.3 owner staging acceptance, T05.ARCH.2D REST retirement, T05.2D structured generation, T05.3 multi-site integration.
