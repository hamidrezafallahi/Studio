# M5 — برنامهٔ انتشار از مسیر Zernio

وضعیت مرحله: **in_progress** (M5.4 کد+mock کامل؛ انتشار زنده verified نیست). دروازهٔ کامل M5 هنوز بسته نیست.

تاریخ بررسی سند رسمی Zernio: **2026-12-09**.

## تصمیم مالک (توالی، نه جعل وابستگی)

مالک مسیر Zernio را برای اتصال‌های **صریحاً پیکربندی‌شده** انتخاب کرده است. این تصمیم فرض قبلی «Zernio پیش‌فرض خاموش است» را فقط برای همان اتصال‌ها جایگزین می‌کند؛ همهٔ برندها به‌صورت سراسری به انتشار خودکار نمی‌روند.

M4 کامل نیست (CMS staging زنده verified نیست). اولویت مالک انتشار اینستاگرام از Zernio است؛ M4.4b/M4.5 به‌عنوان `blocked_external` ثبت می‌ماند و وضعیت M4 جعل نمی‌شود.

## معماری فعلی (قابل استفاده مجدد)

| جزء | مسیر | نقش در M5 |
|---|---|---|
| ConnectorPort + registry + guard | `packages/connectors/src/index.ts` | adapter اجرایی `zernio` ثبت می‌شود؛ نگهبان capability از DB |
| CMS به‌عنوان الگوی HTTP | `packages/connectors/cms/` | fetch تزریقی، نگاشت خطا، بدون SDK اضافه |
| اتصال و vault | `packages/orchestration/src/connections.ts` | راز `secret://vault/…`؛ scrubber |
| اجرای پایدار | `packages/orchestration/src/execution.ts` + `apps/worker` | ActionIntent، hash تأیید، `provider_key`، unknown بدون retry کور (ADR-025) |
| دارایی | `packages/media/` + `0003_assets.sql` | checksum، isolation برند، فایل در STUDIO_HOME |
| ZIP دستی | داشبورد دارایی / ADR-019 | fallback دائمی |
| سیاست | `draft_only`، pause، بودجه `free_only` | بدون دور زدن برای دموی زنده |

انتشار فقط از Intent → worker؛ عامل کدنویسی محتوا را روی حساب واقعی منتشر نمی‌کند.

## قرارداد مستند Zernio (2026-12-09)

منابع خوانده‌شده:

- https://docs.zernio.com/ (شاخص؛ OpenAPI YAML)
- https://docs.zernio.com/api-reference — Base `https://zernio.com/api/v1`؛ `Authorization: Bearer`
- https://docs.zernio.com/guides/media-uploads — `POST /v1/media/presign` سپس PUT بدون Authorization سپس `POST /v1/posts` با `publicUrl`
- https://docs.zernio.com/media/get-media-presigned-url
- https://docs.zernio.com/posts/create-post — `publishNow`؛ `platformPostUrl` فقط پس از انتشار فوری
- https://docs.zernio.com/platforms/instagram/posts — feed تصویر، carousel تا ۲۰، Reel = ویدئوی تکی، Story با `contentType: "story"` (چند رسانه → فقط اولی)
- https://docs.zernio.com/accounts/list-accounts — `GET /v1/accounts` (فقط خواندن)
- https://docs.zernio.com/guides/idempotency.md — هدر `Idempotency-Key` تا ۲۵۵ نویسه؛ نگهداری **۲۴ ساعت**؛ retry همان کلید؛ `409` محتوا تکراری
- https://docs.zernio.com/pricing/social.md — **۲ حساب متصل رایگان**؛ حساب سوم نیاز به کارت؛ پست نامحدود در سقف نرخ

API v1 تا **2027-03-07** پشتیبانی می‌شود؛ ویژگی‌های تازه فقط در v2. این برش روی v1 می‌ماند چون راهنمای media/posts مالک همان را مشخص کرده است. مهاجرت v2 کار جداست.

SDK رسمی `@zernio/node` نصب نمی‌شود (وابستگی تازه و حداقل ۷ روز سن catalog). کلاینت با `fetch` تزریقی، هم‌سبک CMS.

## اجزای قابل استفاده

- `guardConnector` / `requireCapability`: انتشار تا capability ‏`verified` روی **همان اتصال** اجرا نمی‌شود.
- فهرست حساب ≠ verified بودن `feed_publish`. کشف حساب، انتشار را اثبات نمی‌کند.
- `provider_key` پایدار Intent همان Idempotency-Key منطقی است (طول و ماندگاری ۲۴ ساعتهٔ Zernio در M5.5 کنترل می‌شود).
- زمان‌بندی فقط worker استودیو؛ `scheduledFor` Zernio استفاده نمی‌شود تا پست دو بار زمان‌بندی نشود.

## تغییرات لازم به‌ازای فاز

### M5.1 — پی‌ریزی کانکتور (انجام‌شده؛ اصلاح parser 2026-12-09)

- بستهٔ `@studio/connector-zernio`، ثبت در `createStudioFromConfig`
- احراز هویت: vault **یا** ارجاع صریح `credential_source=env` + `env_key=ZERNIO_API_KEY` (بدون fallback خاموش)
- آزمون اتصال با `GET /v1/accounts`؛ بدون انتخاب خودکار حساب
- پاسخ واقعی: پوشش `accounts` + `hasAnalyticsAccess`؛ شناسه `_id` (بدون `id`)؛ `profileId` شیء پروفایل
- علت باگ: parser فقط `profileId` رشته را می‌پذیرفت و حساب‌های معتبر را دور می‌ریخت
- `publish` هنوز side effect ندارد؛ `prepareMedia` از M5.3 presign+PUT می‌کند بدون `POST /v1/posts`

### M5.2 — کشف حساب و نگاشت برند (انجام‌شده)

- فهرست پروفایل/حساب اینستاگرام (و لینکدین) در صفحهٔ اتصال‌ها؛ انتخاب صریح مالک
- ذخیرهٔ `external_account_id` + `profile_id` در config اتصال بدون حذف اتصال
- عضویت حساب روی سرور در سطح فضای کاری؛ برند دیگر همان حساب را برنداشت
- قطع نگاشت بدون `DELETE` حساب در Zernio
- capability: doc_supported ≠ mapped ≠ verified انتشار

### M5.3 — آپلود رسانه (انجام‌شده 2026-12-09)

- `POST /v1/media/presign` با filename/contentType/size سپس PUT به `uploadUrl` بدون Authorization
- پاسخ PUT خالی پذیرفته می‌شود؛ JSON از ذخیره لازم نیست
- resolve فقط از AssetStore مستأجر (همان isolation دانلود داشبورد)؛ checksum و sniff؛ زیرنویس آپلود نمی‌شود
- خشک‌اجرا دارایی را می‌سنجد و PUT نمی‌کند؛ دارایی درخواستی با صفر آیتم خطا است
- جدول `zernio_media_uploads` (migration 0007) برای جلوگیری از آپلود تکراری و قفل همزمان
- رسانهٔ موقت هفت‌روزه؛ URL امضاشده ذخیره و log نمی‌شود
- قابلیت اتصال `media_upload` پس از نگاشت (و کشف تازهٔ همان اتصال) verified است؛ قابلیت‌های انتشار verified نیستند
- آپلود زنده پیش از `prepareMedia` کشف قابلیت را در پایگاه می‌نویسد تا ردیف کهنهٔ M5.2 مانع نشود؛ نگهبان دور زده نمی‌شود
- آزمون‌ها mock هستند؛ آپلود زنده فقط با فرمان صریح مالک
- پذیرش زندهٔ مالک (2026-12-09): احراز موفق؛ حساب `hamidrezafalahi.ir`؛ نگاشت فعال؛ resolve محلی و checksum موفق؛ آپلود واقعی یک تصویر؛ `charge_risk: false`؛ `dry_run: false`؛ `item_count: 1`؛ `posts_called: false`؛ انقضای موقت `2026-12-16T13:29:06.006Z`. کاروسل و ویدئو زنده آزموده نشدند.

### M5.4 — انتشار اینستاگرام (انجام‌شده 2026-12-09؛ mock)

- مسیر موجود: Intent → تأیید hash-bound → worker → `prepareMedia` (بازیابی آپلود موقت) → `POST /v1/posts`
- قالب‌ها: تصویر تکی، کاروسل (اسلاید cover حذف نمی‌شود)، استوری (`contentType: story`؛ چندفریم رد)، ریلز (ویدئو + thumbnail مستند)
- `Idempotency-Key` = `provider_key` پایدار Intent؛ timeout → unknown بدون POST دوباره؛ `409 idempotency_conflict` قابل retry
- نگاشت حساب: `FIRST_LIVE_AUTHORIZED` (قابل اجرا، نه live-verified). پس از انتشار زندهٔ موفق همان قالب: `LIVE_PUBLISH_PROVEN`
- خشک‌اجرا: `previewZernioPublish` و `node scripts/probe-zernio-publish.ts --content-id=...`؛ `posts_called: false`
- آزمون‌ها mock هستند. انتشار زنده فقط با تأیید صریح مالک روی همان محتوا و مقصد.

### M5.5 — یکتایی و آشتی

کلید پایدار، نگاشت وضعیت provider، unknown بدون ارسال دوباره، URL فقط وقتی واقعاً برگشته.

### M5.6 — داشبورد

مقصد Zernio، حساب دقیق، صف، ZIP دستی، ثبت URL دستی در صورت نبود.

### M5.7 — LinkedIn

پس از پایداری اینستاگرام. اگر حساب لینکدین وصل نیست: `blocked_external`.

## وابستگی فازها

```
M5.1 → M5.2 → M5.3 → M5.4 → M5.5 → M5.6 → (پذیرش زندهٔ مالک) → M5.7
M4.4b موازی و مسدود خارجی
M6 پس از هویت/انتشار مرتبط
```

## معیار پذیرش M5.1

- استودیو با یا بدون `ZERNIO_API_KEY` بالا می‌آید
- نبود کلید بقیهٔ ارائه‌دهنده‌ها را خراب نمی‌کند
- خطای auth با `AUTH_EXPIRED` / `not_configured`
- fetch ساختگی؛ هیچ انتشار خارجی در آزمون
- کلید در RuntimeConfig، پاسخ API، یا log نیست

## ریسک‌ها

- نگهبان capability تا verified اجازهٔ publish نمی‌دهد؛ تأیید حساب جدا از اولین انتشار لازم است (M5.2)
- سهمیهٔ ۲ حساب؛ اتصال حساب سوم هزینه دارد — استودیو حساب تازه در Zernio نمی‌سازد
- Idempotency ۲۴ ساعته vs Intent طولانی‌مدت
- Presign یک‌ساعته؛ media هفت‌روزه
- استوری چندفریم در API یک آیتم است

## موانع خارجی

- انتخاب صریح حساب اینستاگرام در داشبورد توسط مالک (پس از M5.2)
- سیاست برند ممکن است `draft_only` باشد؛ مالک باید انتشار تأییدشده را برای همان برند روشن کند
- پذیرش زنده فقط با تأیید مالک روی محتوای واقعی

## غیرهدف‌ها

- بازنویسی execution/worker/vault
- Meta OAuth مستقیم یا حساب پولی تازه
- نصب SDK Zernio
- Webhook عمومی (M8)
- ادعای استیکر/نظرسنجی/موسیقی مگر سند فعلی
- علامت passed برای M4 یا verified برای قابلیت‌های انتشار
- Job کردن رندر/تولید متن در همین برش (بدهی جدا)

## M4 باقی‌مانده (صادقانه)

- تلگرام pair زنده در محیط مالک گزارش شده؛ آزمون مخزن mock است
- CMS staging + token در فرم: `blocked_external`
- کنترل مکالمه‌ای تلگرام پس از انتشار پایدار اینستاگرام


## 2026-12-11 — T03 owner architecture update
Zernio remains an adapter, not the only publishing route. Continue M5.5 after the provider-neutral foundation described in [T03-PROVIDER-REFACTOR.md](T03-PROVIDER-REFACTOR.md). The first slice changes new dashboard connections to direct vault keys; legacy explicit env references remain supported. No live verification changed.
