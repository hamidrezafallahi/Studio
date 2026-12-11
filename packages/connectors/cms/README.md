# درگاه سایت اختصاصی (API مقاله)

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
