# وضعیت ساخت

**گزارش کار agentها (الزامی):** قبل از پیاده‌سازی [WORK-REPORT.md](WORK-REPORT.md) را بخوانید؛ پس از هر برش ورودی جدید در بخش Work log همان فایل اضافه کنید (who/when/what/tests/blockers/next). این جدول فقط وضعیت خلاصه است — روایت کامل و برش‌های بعدی در WORK-REPORT.

وضعیت‌ها: not_started / in_progress / blocked_external / passed / failed.
آزمون‌هایی که با محیط fake اجرا شده‌اند با همین برچسب ثبت می‌شوند و گواه اتصال واقعی به هیچ سرویس بیرونی نیستند. skip هرگز pass حساب نمی‌شود.

| مرحله | وضعیت | تاریخ | commit | آزمون | محیط | شواهد و artifact | مانع / محدودیت |
|---|---|---|---|---|---|---|---|
| M0 تثبیت فرض‌ها، نسخه‌ها، قراردادها، مدل تهدید، مسیر رایگان، ثبت قابلیت‌ها | passed | 2026-11-11 | ثبت‌نشده (درخت کاری؛ commit با دستور مالک) | `node scripts/run-tests.ts --unit --only "tests/acceptance/m0-gate.test.ts"` → ۱۲ از ۱۲ موفق، صفر skip | Windows 11 x64، Node 26.4.0، بدون سرویس بیرونی | [M0.md](M0.md)، [evidence/M0/m0-gate.md](evidence/M0/m0-gate.md)، [DEPENDENCIES.md](DEPENDENCIES.md)، [ERD](../architecture/ERD.md)، [مدل تهدید](../architecture/THREAT-MODEL.md)، [ثبت قابلیت‌ها](../product/CAPABILITY-REGISTER.md) | هیچ حساب بیرونی آزموده نشده؛ همهٔ قابلیت‌های بیرونی غیر verified |
| M1 monorepo، ورود مالک، DB، چند برند پویا، چهار pack، UI فارسی، fake connector | passed | 2026-11-14 | fb34af8 | `node scripts/run-tests.ts` → ۱۵۴ از ۱۵۴ موفق، صفر skip؛ `pnpm typecheck` بدون خطا | Windows 11 x64، Node 26.4.0، PostgreSQL توکار، fake | [M1.md](M1.md)، [evidence/M1/full-run.txt](evidence/M1/full-run.txt) | بازبینی مرورگری کامل همهٔ صفحه‌ها و چند بهبود UI به M8 منتقل شد (M1.md) |
| M2 ActionIntent، approvals، budget/funding، outbox، worker، تقویم، pause و retry | passed | 2026-11-14 | (همین commit) | `node scripts/run-tests.ts` → ۱۶۸ از ۱۶۸ موفق (۱۳ آزمون پذیرش M2)، صفر skip؛ `pnpm build` موفق | همان؛ کانکتور fake | [M2.md](M2.md)، [evidence/M2/full-run.txt](evidence/M2/full-run.txt) | adapter واقعی وجود ندارد؛ UI بودجه و قواعد auto_scoped به بعد |
| M3 تولید متن، رندر تصویر/ویدئو، asset versioning و QA | passed | 2026-11-18 | M3.1: 054d3e2؛ M3.2: c25465d؛ M3.3: a2b5f80؛ M3.4: 2974459؛ M3.5: a6ec0ef؛ M3.6: ثبت‌نشده (درخت کاری) | M3.1: `pnpm typecheck` بدون خطا؛ `pnpm test` → ۱۸۶ از ۱۸۶ موفق؛ `pnpm eval:text` روی برند واقعی → کاروسل فارسی با مدل رایگان، QA pass، هزینه ۰. M3.2: `pnpm typecheck` و `pnpm contracts:check` بدون خطا؛ `pnpm test` → ۲۰۹ از ۲۰۹ موفق، صفر skip ([evidence/M3/m3.2-full-run.txt](evidence/M3/m3.2-full-run.txt)). M3.3: `pnpm typecheck` بدون خطا؛ `pnpm test` → ۲۲۳ از ۲۲۳ موفق، صفر skip ([evidence/M3/m3.3-full-run.txt](evidence/M3/m3.3-full-run.txt))؛ رندر نمونهٔ برند واقعی بازبینی چشمی شد. M3.4: `pnpm test` → ۲۳۷ از ۲۳۷ موفق، صفر skip ([evidence/M3/m3.4-full-run.txt](evidence/M3/m3.4-full-run.txt))؛ ریلز نمونه با ffprobe سنجیده و یک فریم آن بازبینی چشمی شد. M3.5: `pnpm test` → ۲۴۳ از ۲۴۳، صفر skip ([evidence/M3/m3.5-full-run.txt](evidence/M3/m3.5-full-run.txt))؛ `pnpm build` موفق؛ بازبینی مرورگری روی نمونهٔ جدا. M3.6: `pnpm test` → ۲۵۵ از ۲۵۵، صفر skip ([evidence/M3/m3-final-run.txt](evidence/M3/m3-final-run.txt))؛ ارزیابی برند واقعی با `pnpm eval:visual` ([m3-gate.md](evidence/M3/m3-gate.md)) | Windows 11، Node 26.4.0، OpenRouter (مدل رایگان واقعی) + آزمون‌های خودکار با fetch ساختگی | ADR-030، `packages/ai/src/openrouter.ts`، ثبت قابلیت `ai/direct/free_api` | M3.1 تولید متن ✔. M3.2 دارایی و نسخه‌بندی ✔ (ADR-031، [M3.md](M3.md)؛ migration 0003 هنوز روی پایگاه دادهٔ محلی مالک اجرا نشده: `pnpm db:migrate`). M3.3 رندر تصویر ✔ (ADR-032؛ Chrome نصب‌شده؛ برای هویت بصری برند واقعی `pnpm brand:import` لازم است). M3.4 ویدئوی ریلز ✔ (ADR-033؛ FFmpeg 9.0). M3.5 داشبورد ✔ (زبانهٔ «تصویر و فایل» و بستهٔ انتشار دستی ZIP؛ ثبت URL به M5). M3.6 پذیرش ✔. محدودیت‌های باز: اجرای تولید متن و رندر درون درخواست HTTP است (ADR-022/032) و با مدل واقعی چند دقیقه طول می‌کشد؛ ثبت URL انتشار دستی به M5؛ migration 0003 و brand:import روی پایگاه دادهٔ مالک اجرا نشده |
| M4 Telegram مالک و مقاله روی API سایت اختصاصی | in_progress (M4.1–M4.3 mock؛ M4.4 نگاشت مسیر mock) | 2026-12-02 | ثبت‌نشده | `pnpm test` → ۲۸۲ از ۲۸۲ موفق، صفر skip | Windows؛ mock HTTP؛ بدون ربات/سایت زنده | [WORK-REPORT.md](WORK-REPORT.md)، [M4.md](M4.md)، ADR-034 | M4.4b HTTPS staging + token در فرم داشبورد (نه چت)؛ OpenAPI اگر JSON فرق دارد؛ رسانه تا سند API نه. اولویت مالک فعلاً M5 است؛ M4 passed نیست |
| M5 Instagram و LinkedIn publishing منتخب | in_progress (M5.4 انتشار mock؛ زنده verified نیست) | 2026-12-09 | ثبت‌نشده | `pnpm typecheck` و `pnpm contracts:check` بدون خطا؛ `pnpm test` → **۳۴۶ از ۳۴۶** موفق، صفر skip؛ `pnpm build` موفق | Windows؛ mock HTTP برای posts/presign/PUT | [M5-PLAN.md](M5-PLAN.md)، [M5.md](M5.md)، ADR-035 | انتشار زنده اینستاگرام هنوز توسط مالک روی محتوای تأییدشده اجرا نشده؛ کاروسل/ویدئو آپلود زنده نشده؛ M5.5 شروع نشده |
| M6 inbox، CRM، WhatsApp و MCP | not_started | — | — | — | — | — | وابسته به M4 |
| M7 سئو، گزارش، ویرگول، بستهٔ تبلیغات و Canva | not_started | — | — | — | — | — | وابسته به M5 و M6 |
| M8 سخت‌سازی، backup/restore، deployment و راهنمای کامل | not_started | — | — | — | — | — | وابسته به M7 |

## انتقال برند از v1 (2026-11-15)
- برند واقعی «حمیدرضا فلاحی | طراحی سایت» از `v1/` به `config/brands/hamidreza-falahi/brand.json` منتقل شد. ورود با `pnpm brand:import` انجام می‌شود (`packages/orchestration/src/brand-import.ts`، قرارداد `BrandSeed`).
- قاعده‌های نگارشی linter قبلی به `findTypographyIssues` اضافه شد: کشیده، رقم عربی، گیومهٔ لاتین، نیم‌فاصله در هشتگ و واژهٔ اداری.
- آزمون‌های تازه: `packages/orchestration/src/brand-import.test.ts`، `tests/integration/brand-import.test.ts` و یک مورد در `packages/domain/src/domain.test.ts`. نتیجه (اجرا توسط مالک در ترمینال، 2026-11-15): `pnpm typecheck` بدون خطا؛ `pnpm test` → **۱۷۲ از ۱۷۲ موفق**، صفر skip و صفر fail (۱۶۸ قبلی + ۴ تازه). محیط: Windows 11، Node 26.4.0، PostgreSQL توکار، کانکتور fake.
- آنچه منتقل نشد و دلیلش: [config/brands/hamidreza-falahi/README.md](../../config/brands/hamidreza-falahi/README.md).

## انتقال workspace به ریشهٔ مخزن (2026-11-15)
- v1 حذف شد (tag ‏`v1-final`) و محتوای پوشهٔ `v2` به ریشهٔ مخزن منتقل شد (ADR-029). `CLAUDE.md` و `.gitignore` با نسخهٔ ریشه ادغام شدند.

## تصمیم‌های باز (منتظر مالک؛ هیچ‌کدام ساخت را متوقف نکرده‌اند)
| موضوع | پیش‌فرض فعلی | زمان نیاز |
|---|---|---|
| محل استقرار نهایی (local یا server) | local ساخته می‌شود؛ server در M8 | پیش از استقرار |
| نشانی سایت و نوع CMS | تصمیم: API اختصاصی نه وردپرس (ADR-034). adapter mock آماده؛ بدون URL زنده | پیش از انتشار آزمایشی M4 |
| token ربات تلگرام و جفت‌سازی مالک | بدون اتصال | M4 |
| استفاده از Zernio و انتخاب دو حساب سهمیهٔ رایگان | تصمیم: مسیر Zernio برای اتصال صریح (ADR-035). مالک باید حساب اینستاگرام را در داشبورد صریحاً ذخیره کند | M5.2 UI |
| سقف بودجه و سیاست auto_scoped | free_only و draft_only (M2 ساخته شد؛ مقدار سقف و قاعده‌ها منتظر مالک) | پیش از M5 |
| تأیید مدت‌های نگهداری داده (۹۰/۳۰/۳۶۵ روز) | همین مقدارها | M8 |
| آزادکردن فضای درایو C دستگاه ساخت | دادهٔ اجرا روی D منتقل شد | هر زمان |

## بازیابی حساب محلی (۲۰۲۶-۱۲-۰۲)
- فرمان تعاملی `infra/local/reset-owner.ts` برای تغییر ایمیل و رمز مالک موجود اضافه شد؛ نشست‌های قبلی باطل و داده‌های کاری حفظ می‌شوند.
- بررسی نوع و نحو موفق بود. اجرای واقعی مسدود ماند: PostgreSQL محلی در `D:\ContentStudio` خاموش است و `pg_ctl` نتوانست آن را از این محیط راه‌اندازی کند.
- تصمیم باز: علت شکست راه‌اندازی PostgreSQL در این محیط بررسی شود؛ تغییر معماری لازم نیست.


## T03 provider refactor (2026-12-11)
- **in_progress** — [T03-PROVIDER-REFACTOR.md](T03-PROVIDER-REFACTOR.md). First slice: Zernio direct vault input, optional generic account discovery port, OpenRouter free-router alias. Tests not run in GitHub connector session; pending local validation. M3 historical results unchanged; M3 model settings/paid/local/harness extension and M5 provider-neutral execution remain open. No live publish/spend.


## T04 Linux/Docker deployment (2026-12-11)
- **in_progress — design proposed only**; see [T04-DOCKER-DEPLOYMENT.md](T04-DOCKER-DEPLOYMENT.md). Baseline master 6f762ea; no Docker build, Linux smoke, migration, image publication or live call yet. Advances deployment portions of M8 without marking M8 complete. Independent infra first, final local/Codex/provider validation after T03. Next: T04.1 implementation on independent branch; no production promotion without tests and owner approval.

## T04.1 Docker foundation (2026-12-11)
- **in_progress / untested** — initial two-image Dockerfile, Compose fresh staging, role bootstrap, one-shot migration, external secret files, shared asset volume, API health check and standalone dashboard. See [T04 design](T04-DOCKER-DEPLOYMENT.md) and [staging instructions](../../infra/docker/README.md). No Docker available in agent environment; no Linux build or smoke evidence. M8 remains open; T03 unchanged. Next: isolated build and smoke, fix failures before merge.

### T04.1 staging evidence (2026-12-11)
- Owner Windows PowerShell / Docker Desktop Linux engine 29.5.3, Compose 5.1.4: both images built in 492.3s; initial startup healthy PG/API/dashboard, bootstrap and migrate exit 0, worker running. Dashboard works per owner; full brand creation and owner-login persistence not confirmed. Down/up succeeded without removing volumes; migration log `0 applied; schema 0007`. Debian 12 amd64: Chromium 156.0.8078.129, FFmpeg/FFprobe 5.1.9; synthetic 50-frame H.264 MP4 at 720x1280 generated and probed successfully. Chromium non-root headless smoke failed `No usable sandbox!`; explicit chromium-sandbox dependency added; retest pending. See [evidence](evidence/T04/staging-smoke.md). T04 remains in_progress; no production Linux host, real Studio render, vault/asset persistence or live providers verified.

### T04.1 — npm timeout and BuildKit caching (2026-12-11)
Owner's rebuild at e5871ab failed in `pnpm install --prod --frozen-lockfile`: registry.npmjs.org tarball fetches for embedded-postgres/linux-x64, next, next/swc-linux-x64-gnu timed out (error 23; 251.9s); concurrent apt stage fetched 276 MB then was canceled. Subsequent up reused old runtime image; Chromium still failed, so sandbox fix was not actually tested. Dockerfile now copies workspace manifests/lockfile before dependency installs, uses a scoped locked BuildKit pnpm cache, explicit project-local virtual store/copy import, Docker-only 300s fetch timeout/4 retries/concurrency 4, apt retries. No registry change, TLS disable, lockfile or T03 changes. Initial cache population and retest pending. Do not recreate containers after failed build.

### T04.1 — pnpm 11 typed configuration correction (2026-12-11)
Owner rebuild at 8bbfbf8 failed immediately: `Expected concurrency to be a number from 1 and up, got 4 (string)` in pnpm 11.9.0. This is a Dockerfile CLI configuration regression, not another registry timeout. All 22 workspace manifests were recognized. Replace generic --config.* arguments in both install stages with typed camelCase YAML appended only to the container build-stage copy of pnpm-workspace.yaml (networkConcurrency: 4, fetchTimeout: 300000, fetchRetries: 4, enableGlobalVirtualStore: false, packageImportMethod: copy, storeDir: /pnpm/store). Existing repo YAML, lockfile, pnpm version and security policy unchanged; checked no duplicate top-level keys at base revision. See https://pnpm.io/settings . Retest pending; no new runtime image built, no sandbox proof. Do not recreate services until successful build.

### T04.1 — Chromium namespace diagnosis and staged integration (2026-12-11)
- Owner rebuilt runtime at 217561f successfully in 308.6s (manifest list sha256:41f1a9a1827a1734fdb78c5db39725f825f407d66c47567095ed3b15dd7ba0dc). API healthy, worker started after recreate. Both default Chromium tests failed namespace EPERM; `unshare --user --map-root-user true` failed in API. Isolated `docker run --rm --pull=never --network none --user node --security-opt seccomp=<profile> --entrypoint /bin/sh studio-runtime:t04-dev -c "unshare --user --map-root-user true && chromium --headless --disable-gpu --disable-setuid-sandbox --dump-dom about:blank"` succeeded (empty HTML DOM; non-fatal DBus warnings). Profile was Moby 9ee3204f0d0cfa19ca2c6a7b0fcf5a2b353954ae plus clone/setns/unshare allow rule. No real credentials or volumes mounted.
- Vendored that exact profile with license/source notice; API/worker only, no global daemon change. Added no-new-privileges as an additional hardening setting (not part of isolated test), root-owned executable wrapper for Chromium with user namespace sandbox, and synthetic actual HtmlRenderer/CDP smoke. Compose integration, no-new-privileges and actual application render are unverified until owner retests. No T03 source changes. The extra syscalls widen service-level seccomp; production security review and native Linux validation remain blockers, including evaluation of a separate secret-free renderer. No privileged mode, SYS_ADMIN or --no-sandbox.

### T04.1 — successful integrated Chromium render and cached build (2026-12-11)
Owner pulled 4b5be70, Compose config --quiet succeeded, runtime build succeeded in 34.0s (previous 308.6s, ~89% lower; differing source changes, dependency and apt layers CACHED). Manifest list sha256:17e8f187f95f1f151a17465cc1b65028032968950981fb2a2fa483d577c5ff21. Recreated api/worker, API healthy in 13.1s, worker started. Both `exec api node infra/docker/scripts/smoke-render.ts` and corresponding worker command emitted `Studio HTML renderer smoke PASS: PNG 128x96, CDP measurement verified`. The user's accidental execution of the expected output as a PowerShell command is unrelated. Integrated non-root Chromium namespace sandbox, no-new-privileges, and actual HtmlRenderer synthetic CDP smoke pass on Docker Desktop Linux containers. Native Linux host, production security review (service-wide seccomp relaxation), full publishing workflow, worker job processing, DB-backed vault/asset workflows and owner persistence still open. Next: synthetic encrypted shared-volume fixture across recreation using actual Vault class and mounted master key; no real provider credentials. T04 remains open; PR draft.

## T05.2A (2026-12-11)
- **in_progress** — [T05-STUDIO-CONTENT.md](T05-STUDIO-CONTENT.md). Explicit v2 OAuth CMS read probe and draft transport, no write capability exposed; CI pending. M4 live gate remains open.

### T04.1-Integration — 2026-12-11
Owner-approved synchronization of Docker branch d4e22b9 with master 797793b (T03 + merged T05.2A). Merge preserves both parent histories. Three shared documents contain append-only changes; both sets retained. No application source conflict; all master-only files preserved byte-for-byte; Docker-only files preserved except updated integration evidence/docs. Workspace manifests, lockfile and dependency policy unchanged. Previous owner smoke: API wrote synthetic encrypted fixture; down/up recreated all services; worker verified shared volume, mounted master key, decryption and brand binding (`T04 shared volume + Vault encryption VERIFY PASS`). Cleanup not yet confirmed. Prior render and persistence evidence is for pre-integration source, not a pass on the merged revision. Next: owner build both images on merged branch, recreate staging containers, repeat migration/readiness/renderer and verify fixture before cleanup. T05.2A outbound live CMS calls intentionally remain blocked by internal-only staging networks; no live credentials or publication. PR #4 is not included unless merged into master and synced. Production security, backups, native Linux and full workflow remain open. PR #2 stays draft until integration smoke and master freshness check; no master write in this step.

### T04.1-Integration — dashboard pnpm configuration regression (2026-12-11)
Owner pulled 57e4e5f successfully; merged build failed in dashboard build, not in frozen dependency install. History yha170pk8nmixjclje0414tno: 22 workspaces, 91 packages installed (83 reused, 8 downloaded); supply-chain verification passed for 124 entries; pnpm then attempted a second install after source COPY and aborted with ERR_PNPM_ABORTED_REMOVE_MODULES_DIR_NO_TTY. Likely cause: source COPY overwrote Docker-only workspace configuration, changing store/layout settings between install and build. Dockerfile fix 18e8973 restores exact build-stage YAML after source COPY in both targets; mounts same store for dashboard build, sets typed verifyDepsBeforeRun: error to fail closed rather than reinstall, and CI=true for noninteractive build. Package scripts, frozen lockfile and security checks unchanged. Prior dependency layers unchanged for cache reuse. No source changes to T03/T05, no master update. Fix not yet executed in Docker; integrated image build and smoke remain pending. pnpm 11 release notes: https://pnpm.io/blog/releases/11.0 .

### T04.1-Integration — acceptance of staging foundation (2026-12-11)
Owner rebuilt both runtime and dashboard images successfully in 54.8s after the pnpm workspace fix (18e8973; tested branch head 7724699). Runtime manifest list sha256:ebd8aaf007b3893122778472a455b304c1de7b480b48c69d48857daa6cacec34. Compose up succeeded: PostgreSQL/API/dashboard healthy, bootstrap/migrate exited 0, worker running (no worker healthcheck). Migration: 0 applied, schema 0007. Actual HtmlRenderer synthetic smoke PASS in both API and worker (PNG 128x96, CDP measurement verified). Dashboard health confirmed on a second ps -a after startup. Evidence from owner Docker Desktop Linux container console, not independently run by agent. Previous shared-volume/Vault fixture verification passed before integration; cleanup, full DB-backed Vault/asset workflow, authenticated dashboard interaction on integrated revision and real worker job processing not confirmed. Master 797793b unchanged at review, PR #2 clean and zero commits behind. Owner authorized merging staging foundation after dashboard health gate; no production promotion. Only documentation changed after this tested revision. T04.1 integration gate passed for staging; T04 remains open for backup/restore (T04.2), security review of seccomp and native Linux, registry/CI, HTTPS, controlled provider egress and full workflow acceptance. No real credentials, external publish or spend. T05.2B PR #4 is separate.


### T04.2A — 2026-12-11
- **in_progress** — [T04-BACKUP-RESTORE.md](T04-BACKUP-RESTORE.md). Branch from master 00731ea. Manifest helper and focused synthetic tests; CI pending. Actual backup, encryption, retention, isolated restore and DB-backed Vault/job safety not implemented or tested. No T05 or production changes.


### T04.2B.1 — 2026-12-11
- T04.2A passed: [run 48801969572](https://github.com/hamidrezafallahi/Studio/actions/runs/48801969572), commit 8cfe49a. **in_progress** T04.2B: age streaming bundle writer, local staging capture guard and focused tests added. New CI pending; actual Docker capture, encryption acceptance, retention approval and restore pending. No worker/network/T05 changes.


### T04.2B.2 — 2026-12-11
- B.1 manifest/encryption CI passed: [48803481768](https://github.com/hamidrezafallahi/Studio/actions/runs/48803481768), 94e648a. B.2 real disposable PG18/assets capture job added, CI pending. No owner environment commands; T04.2 remains in_progress.


### T04.2C.1 — 2026-12-11
- B.2 disposable PG18/assets capture CI passed [48803937708](https://github.com/hamidrezafallahi/Studio/actions/runs/48803937708) at f2f42c1. C.1 trusted inventory pin, authenticated bundle verification, strict USTAR validator and negative tests added. CI pending. No actual restore, worker or poller startup.


### T04.2C.2 — 2026-12-11
- C.1 first CI 48804649648 failed 2 USTAR tests; fixed in 001d912; [48804761712](https://github.com/hamidrezafallahi/Studio/actions/runs/48804761712) both jobs success. C.2 disposable restore implementation and integration test added; CI pending. No owner data, no app startup, no live cutover.


### T04.2D — 2026-12-11
- C.2 restore CI passed [48805405452](https://github.com/hamidrezafallahi/Studio/actions/runs/48805405452) at 59520cb. D real migrations, DB-backed Vault/asset and recovered job/Telegram quarantine tests added; CI pending. No real credentials or publishing.


### T04.2E — 2026-12-11
- D [48806077294](https://github.com/hamidrezafallahi/Studio/actions/runs/48806077294) passed at 61c4264: 15/15 tests, 0 failed/skipped (full real PG18 schema + Vault/asset/quarantine). E runbook and explicit owner disposable drill added; final CI pending. Owner Windows drill, independent review, retention/key custody and off-host gates pending; T04.2 remains in_progress.

- E final CI [48806885068](https://github.com/hamidrezafallahi/Studio/actions/runs/48806885068) **passed** at 2151ed2 (15/15, no fail/skip). Implementation/CI complete for synthetic environment; T04.2 remains in_progress pending owner-side drill and review/operational gates. Evidence-only follow-up, no code changes.


### T04.2F — 2026-12-11
Windows smoke 9/10 (symlink fixture EPERM; Linux CI passed). Linux target chosen; full Windows test optional. First security self-review F01–F04: capture validation, import hash binding/private workspace/identity, least-privilege restore and stronger quiescence checks. Targeted CI pending. Independent review remains required; no merge or T05 changes.

- T04.2F first security review fixes passed [48810633313](https://github.com/hamidrezafallahi/Studio/actions/runs/48810633313) at be95727, 18/18, 0 failed/skipped. Windows full test optional (Linux target). Independent security review and Linux host/operational acceptance remain open. Evidence-only follow-up; no code change or merge.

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

- T04.2G remediation implemented and CI verified at ad6120c (48818519606, 30/30, 0 failures/skips). SR-01–10 code/docs regressions; independent re-review remains OPEN, native Linux and operational owner gates remain OPEN. Stop at T04.2G; PR #5 Draft, no merge. See authoritative DR runbook and evidence/T04/backup-restore-ci.md. Evidence-only follow-up; no code change.

### T04.2G-R1 — targeted remediation in progress
Baseline 2355507; owner-reported re-review closes SR01/02/03/04/06/08/09/10 code scope, operational gates unchanged. Shared Docker runner passes global signal to all main commands and streams, waits for close after AbortError, separate bounded cleanup; uncertain daemon lifecycle outcomes fail closed, namespace label/name cross-check and re-enumeration, explicit journal write errors. Envelope/inventory/marker v2 only; v1 experimental bundles rejected, recapture rather than rewrite. Fault injection and CI pending; no deployment/merge.

### T04.2G-R1 fault-injection slice
Preserve primary capture error with uncertainty, durable stop intent, sticky uncertainty from crash/failed lifecycle RPC, explicit journal failure. Add subprocess abort/timeout/close tests, simulated daemon create/start timeout/nonzero, delayed resources, stop lost response, namespace mismatch, real filesystem journal fault, and legacy format rejection. Include only targeted backup CI; retain synthetic volumes too (ephemeral CI runner storage). CI pending.

### T04.2G-R1 — additional targeted verification
Persist pending failure cleanup before stop, preserve explicit transient journal error, wait for tagged PostgreSQL backend termination, separate actual Stop timeout/nonzero child from daemon response, real synthetic Docker exec cancellation regression. Prior R1.1 CI 48824321318 failed capture error diagnostic (not weakened gate); fixed in f0d5f4c. R1.2 focused 41/41 in run 48824686289; final CI pending. No new unrelated scope.

- T04.2G-R1 code remediation and targeted CI verified at 6780ac7 (48825153469, 45/45, 0 failed/skipped). RR-01/02/03 implemented; Final Independent Security Re-review OPEN. Existing operational gates unchanged; v2 envelope/inventory/marker mandatory; uncertain daemon outcomes require manual handling. PR #5 Draft, no merge. Stop before T04.3. See DR Runbook and CI Evidence.
