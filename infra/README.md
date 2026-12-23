# استقرار محلی و سروری
سازنده دو پروفایل local و server با راهنمای واقعی و فایل‌های تنظیمات نمونهٔ بدون راز بسازد.
local: Docker Compose یا روش معادل روی Windows؛ dashboard/API/worker/PostgreSQL و storage محلی سازگار. هزینه/مجوز runtime میزبان بررسی شود؛ Docker Desktop را برای هر نوع استفاده همیشه رایگان فرض نکنید.
server: Linux و همان اجزا، HTTPS reverse proxy، healthchecks، persistent volumes، restart policy و backup خارج همان ماشین.
MVP sizing صرفاً نقطهٔ آزمایش: ۲–۴ CPU و ۴–۸GB RAM بدون مدل/رندر سنگین؛ FFmpeg و مدل محلی worker جدا و benchmark لازم دارند.
network: DB/storage admin خصوصی؛ فقط dashboard احرازشده و webhook مشخص اینترنتی. هیچ public database یا port مدل محلی.
deploy: migration backup → سازگاری نسخه → deploy API/worker → smoke test → rollback در صورت شکست.
local به server: توقف scheduler، backup، انتقال encrypted، restore و validation، تغییر callbackهای OAuth/webhook، فقط یک scheduler فعال، سپس resume.
پذیرش: restart و upgrade داده را نگه دارد؛ local offline صادقانه نشان داده شود؛ setup script کلید را چاپ نکند.

## بازیابی حساب مالک در محیط محلی

ابتدا `pnpm dev` یا `pnpm db:start` را اجرا کنید. سپس در ترمینال تعاملی
`node infra/local/reset-owner.ts owner@example.com` را اجرا کنید و رمز را دو بار وارد کنید.
رمز نمایش داده نمی‌شود و در فایل یا آرگومان فرمان ذخیره نمی‌شود. فرمان فقط برای مالک یکتای
پایگاه داده محلی کار می‌کند؛ ایمیل و هش رمز او را تغییر می‌دهد، قفل ورود را پاک می‌کند
و نشست‌های قبلی را باطل می‌کند. برندها و داده‌های کاری حذف نمی‌شوند.

برای نصب Docker Desktop همین کار با `./infra/docker/scripts/reset-owner.ps1` انجام می‌شود.
رمز را فقط در همان ترمینال وارد کنید؛ در گفتگو یا فایل ننویسید.
