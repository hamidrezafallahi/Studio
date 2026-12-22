# درگاه سایت اختصاصی (API مقاله)

## ثبت سایت MCP تازه (برش خواندنی 2026-12-22)

فرم اتصال گزینهٔ `mcp-generic-v1` دارد: URL کامل HTTPS منبع MCP، Client ID، Client Secret و Scope اختیاری. Secret در Vault موجود ذخیره می‌شود. کانکتور metadata منبع و OAuth را روی همان origin می‌خواند، توکن کوتاه‌مدت می‌گیرد و `tools/list` را از SDK درخواست می‌کند. مقصد عمومی از transport با بررسی DNS/IP و TLS عبور می‌کند. صفحهٔ اتصال schema ابزارها را فقط برای بررسی نشان می‌دهد. این مسیر به سورس یا SSH سایت نیاز ندارد.

فعلاً فقط OAuth `client_credentials` با metadata و token endpoint همان origin پشتیبانی می‌شود. نام کاربری/گذرواژهٔ حساب سایت زمانی در فرم اضافه می‌شود که روش ورودِ اعلام‌شدهٔ خود MCP آن را پشتیبانی کند؛ استودیو آن را حدس نمی‌زند. `draft_write` و `article_publish` برای این پروتکل تا نگاشت مقاله، ذخیرهٔ نسخهٔ schema، تأیید مدیر و پیاده‌سازی رسید عملیات بسته‌اند. کشف ابزار به معنی امکان انتشار نیست. Docker Desktop باید تصویرهای API و Dashboard را با کد تازه بسازد؛ اگر registry در دسترس نباشد، UI در حال اجرا هنوز نسخهٔ قبلی است.

مدیر می‌تواند از فهرست کشف‌شده ابزار ساخت پیش‌نویس و انتشار را انتخاب کند. سرور اثر انگشت همان schema را دوباره می‌سنجد و انتخاب را با نام بازبین و زمان در تنظیم غیرمحرمانهٔ اتصال ثبت می‌کند. این نگاشت فعلاً فقط مدرک بازبینی است؛ قالب فیلدهای مقاله، تولید متن و اجرای ابزارها هنوز به آن متصل نیستند. تغییر schema باید پیش از هر استفادهٔ آینده نگاشت را نامعتبر کند.

برش بعدی: schema فیلدهای ورودی و نقش بازبینی‌شدهٔ هر فیلد نیز ثبت می‌شود. در تولید پیش‌نویس مقالهٔ وب‌سایت، تنها وقتی دقیقاً یک اتصال عمومی فعال با نگاشت وجود دارد، متن تولیدشده به JSON مسیرهای مقاله تبدیل می‌شود؛ فیلد اجباری بی‌نقش یا محدودیت طول نقض‌شده آن را برای اصلاح نگه می‌دارد. هیچ ابزار `create` یا `publish` عمومی فراخوانی نمی‌شود. نگاشت فیلدهای سیستم، اعتبارسنجی معنایی سایت، رسید و worker انتشار هنوز باز هستند.

مالک در ۱۴۰۴-۰۹-۱۰ / 2026-12-01 اعلام کرد سایت‌ها **وردپرس نیستند** و API خودشان را دارند. مسیر پیش‌فرض M4 همین adapter است (`provider_id: cms`)، نه WordPress.

## قرارداد `studio-article-v1`

سایت HTTPS عمومی این مسیرها را پیاده می‌کند (یا معادل را در `config` اتصال نگاشت می‌کند). راز فقط Bearer از vault؛ در log نمی‌آید.

| عمل استودیو | پیش‌فرض | بدنه / پاسخ |
|---|---|---|
| `site_inspect` | `GET /studio/v1/health` | `{ "ok": true, "protocol": "studio-article-v1", "site_label"?: string }` |
| `draft_write` / `article_publish` | `POST /studio/v1/articles` | عنوان، متن، `status`: `draft` یا `published`، `studio_intent_id`، `content_hash`؛ هدر `Idempotency-Key` |
| تکمیل انتشار اگر پاسخ هنوز draft باشد | `POST /studio/v1/articles/{id}/publish` | `{ content_hash }` |
| `getOperationStatus` | `GET /studio/v1/operations/{key}` | همان شکل مقاله: `{ id, url, status }` |

هدرها: `Authorization: Bearer <token>`، `X-Studio-Protocol: studio-article-v1`، `Accept: application/json`.

تنظیم اتصال (فقط رشته/عدد/بولی طبق API): `base_url` (الزامی، HTTPS عمومی)، اختیاری `inspect_path`، `draft_path`، `publish_path`، `status_path`.

مسیرها باید نسبی باشند (`/…`)، بدون `//` و بدون scheme. فقط جانشین `{id}` و `{key}` مجاز است. فرم داشبورد همین فیلدها را می‌گیرد.

اگر API سایت شکل دیگری دارد، فقط همین مسیرها را نگاشت کنید؛ قرارداد فیلد JSON را حدس نزنید. رسانهٔ مقاله تا OpenAPI مالک ثبت نشود ساخته نمی‌شود. تا آزمون حساب، `account_evidence` ‏`not_run` است.

## امنیت

URL با محافظ SSRF (`assertPublicHttpsUrl`): فقط https، بدون credential، بدون لوکال/IP خصوصی. `fetch` با `redirect: error`. دامنهٔ `.invalid` فقط آزمون.

port کانکتور: همان `ConnectorPort`؛ انتشار فقط پس از ActionIntent و تأیید نسخه.

## وردپرس

`packages/connectors/cms/wordpress/README.md` فقط سند اختیاری است؛ adapter اجرایی ندارد.

پذیرش این برش: آزمون mock (happy، auth، quota، rate limit، unknown، SSRF). اتصال زنده و لینک واقعی روی staging مالک هنوز انجام نشده است.

## Content API v2 (T05.2A)
Select protocol content-article-v2, HTTPS base_url (origin only), client_id and client secret through existing vault. Operator configures STUDIO_CONTENT_V2_ORIGINS (comma-separated exact HTTPS origins); no custom paths or secret in config. OAuth obtains a fresh token each operation. Health verifies only read; draft adapter is not yet exposed by worker/guard, article_publish denied. No v1 fallback. See [T05.2](../../../docs/implementation/T05-STUDIO-CONTENT.md) for staging gate, exact contract and limitations.

## T05.2B — signed publication pilot (2026-12-11)
Companion Luca branch feature/t05-delegated-content-approval, initial commit f50c693. Studio uses the existing article_publish ActionIntent, not a bypass or standalone draft action: human approval first, then remote draft and signed publish. Structured JSON is the immutable revision text (manual editing supported; generator-specific structured output/preview UX remains open). Sample brands/items cannot be sent; explicit human approval even auto_scoped, target binding to exact connection/origin/client/key/public origin/secret reference, and current policy revision. Worker rereads approval and current role, revision, pause, active capability, schedule and destination after draft and immediately before issuing signature. No signing endpoint or LLM/tool.
Operator config (not connection form): STUDIO_CONTENT_V2_ORIGINS and STUDIO_CONTENT_APPROVAL_AUTHORITIES JSON keyed by connection UUID, value {origin,public_origin,client_id,key_id,private_key_path}. Metadata may be shared API/worker; private RSA key file mounted read-only only in worker. Per-client key (not OAuth secret), RSA PKCS1 SHA256, 90s max or remaining approval TTL. No secrets in repo, logs, or chat. Luca trust configured separately. On health, signed_v1, correct key id and publish scope allow FIRST_LIVE_AUTHORIZED, never verified by health. Exact receipt checks and distinct draft/publish keys; 404 during reconciliation remains unknown. A crash before publish may require manual recovery rather than blind resend; no automatic retry after uncertain outcome. Existing v1 and Zernio behavior preserved. No new Studio DB migration or public contract schema.
Test: new real PostgreSQL Studio worker acceptance with injected remote HTTP and ephemeral RSA key verifies no dispatch before approval, pause between draft and sign, actual signature, and lost response reconciliation without repeat publish. Scoped CMS tests, typecheck, contract check and this acceptance in CI. Tests not yet run locally, CI pending. No live connection/publish, no production deployment. Structured LLM generation/preview and full staging remain open; key rotation/revocation and independent security review required. T03/T04 branches untouched.


## MCP article profile (T05.ARCH.2B.2)
Select content-article-mcp-v1, operator-allowlisted HTTPS origin (STUDIO_CONTENT_MCP_ORIGINS), dedicated OAuth client ID and Vault secret; no custom MCP paths. Exact /mcp/service resource is bound to the token and signed approval authority. Official pinned SDK uses guarded stateless POST only, no automatic publication retry or REST fallback. Health is not live publication evidence. Worker-only signing/key and current approval checks are mandatory. See [SDK evidence](../../../docs/implementation/T05-MCP-CONNECTOR.md). Actual C#/TS wire and staging gates remain open.
