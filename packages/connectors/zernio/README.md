# Zernio — مسیر انتشار منتخب (به‌ازای اتصال)

نام صحیح ابزار Zernio و نشانی zernio.com است. از 2026-12-09 مالک این مسیر را برای اتصال‌های **صریحاً پیکربندی‌شده** انتخاب کرده است؛ همهٔ برندها به‌صورت سراسری فعال نمی‌شوند.

REST ارائه‌دهنده route است؛ تمام عملیات از Policy/Billing استودیو می‌گذرد. اتصال مستقیم هارنس به publish خارجی مسیر اجرایی نیست.

هر Brand باید با انتخاب صریح مالک به `accountId` / `profileId` نگاشت شود. اولین حساب فهرست هرگز خودکار انتخاب نمی‌شود.

adapter عملیات publish/status را فقط برای پلتفرم و قابلیت مستند نگاشت می‌کند.

قیمت بررسی‌شده در 2026-12-09: دو حساب متصل رایگان؛ حساب سوم نیاز به روش پرداخت دارد. استودیو حساب تازه در Zernio نمی‌سازد.

`active_route` روی هر حساب ثبت می‌شود. یک پست هم در scheduler داخلی و هم `scheduledFor` ارائه‌دهنده زمان‌بندی نمی‌شود. پیش‌فرض: worker در موعد آپلود می‌کند و `publishNow` می‌فرستد.

Idempotency: هدر `Idempotency-Key` تا ۲۵۵ نویسه؛ نگهداری ۲۴ ساعته (سند 2026-12-09). پاسخ accepted به معنی published نیست.

قطع اتصال استودیو حساب را در Zernio حذف نمی‌کند.

## اسناد بررسی‌شده (2026-12-09)

- https://docs.zernio.com/api-reference — Base `https://zernio.com/api/v1`؛ Bearer
- https://docs.zernio.com/guides/media-uploads
- https://docs.zernio.com/media/get-media-presigned-url
- https://docs.zernio.com/posts/create-post
- https://docs.zernio.com/platforms/instagram/posts
- https://docs.zernio.com/accounts/list-accounts
- https://docs.zernio.com/guides/idempotency
- https://docs.zernio.com/pricing/social

API v1 تا 2027-03-07 پشتیبانی می‌شود. SDK نصب نشده؛ کلاینت `fetch` تزریقی است.

## پاسخ واقعی GET /v1/accounts (خواندنی، 2026-12-09)

پوشش: `accounts` + `hasAnalyticsAccess`. هر حساب: `_id` (بدون `id`)، `platform`، `username`، `isActive`، `profileId` به‌صورت **شیء پروفایل** (`_id`، `name`، …). شناسهٔ حساب `id` فقط سازگار جایگزین است. فهرست خالی با پاسخ ناقص فرق دارد.

## وضعیت ساخت

- M5.1: کلید vault یا ارجاع صریح `ZERNIO_API_KEY`، آزمون `GET /v1/accounts`، بدون انتشار.
- M5.2: کشف حساب در داشبورد اتصال‌ها و نگاشت صریح `external_account_id` + `profile_id`؛ انتشار verified نیست.
- M5.3: `POST /v1/media/presign` سپس PUT به `uploadUrl` بدون هدر Authorization؛ ارجاع `publicUrl` موقت (حدود هفت روز). خشک‌اجرا دارایی را می‌سنجد و PUT نمی‌کند؛ دارایی درخواستی با صفر آیتم خطا است. `POST /v1/posts` صدا زده نمی‌شود. قابلیت `media_upload` پس از نگاشت و کشف تازهٔ همان اتصال verified می‌شود؛ `feed_publish` / `carousel_publish` / `reel_publish` / `story_publish` verified نیستند.
- M5.4: `POST /v1/posts` با `publishNow`، `Idempotency-Key` پایدار Intent، حساب نگاشته‌شده (نه username). نگاشت حساب `FIRST_LIVE_AUTHORIZED` است نه verified. پس از انتشار زندهٔ موفق همان قالب `LIVE_PUBLISH_PROVEN`. خشک‌اجرا: `previewZernioPublish` / `scripts/probe-zernio-publish.ts`.
- M5.5+: آشتی کامل و داشبورد صف.

آزمون mock گواه حساب زنده نیست.

منابع S12 تا S16.
