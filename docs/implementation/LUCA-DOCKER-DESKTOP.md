# Luca MCP on Docker Desktop (owner pilot)

## Scope of site compatibility

The current CMS connector is **not** a universal MCP publisher. It implements the reviewed `content-article-mcp-v1` article contract: exact `/mcp/service` resource, OAuth metadata/scopes, four known tools, structured receipt, and independent signed human approval. A site that implements this contract can be configured by origin, client credentials, destination binding, and signing authority; a site with different tools or schemas still needs an adapter/profile implementation. The existing `article_site` variants for Luca/Tobe include site-specific issuer and public article routes. Making arbitrary MCP sites usable without code requires a future capability/schema mapping design and cannot be inferred safely from MCP tool discovery alone. Per-site credentials and approval-key provisioning are configuration and trust requirements, not evidence that the connector is generic. Record this limitation before onboarding another site.

The opt-in `infra/docker/compose.luca-local.yml` adds the Luca origin allowlist and direct outbound access for the API and worker. It does not add credentials, publication authority, or a connection binding. Use it only with the local Docker Desktop installation; the server deployment still needs its separate network and key custody gates.

From the Studio root:

```powershell
docker compose --env-file .env -f infra/docker/compose.yml -f infra/docker/compose.luca-local.yml config --quiet
docker compose --env-file .env -f infra/docker/compose.yml -f infra/docker/compose.luca-local.yml up -d --no-build api worker
```

In `http://localhost:4300`, open the intended brand → Connections → CMS → Add connection. Select `MCP مقاله — OAuth سرویس (آزمایشی)`, set base URL to `https://lucaloupe.ir`, client ID to `studio_mcp`, and enter the value of `/opt/luca-prod/.mcp-secrets/studio_mcp.secret` only in the **Client Secret** field. Do not paste it into chat, `.env`, logs, or this document. The create operation seals it in Studio Vault and creates a connection before running its first probe. That first probe can fail because the connection-specific operator destination has not yet been configured; do not create duplicates. Report only the visible status, never the secret.

After creation, the operator must bind the actual connection UUID, workspace UUID, brand UUID, origin, resource, and client ID in `STUDIO_CONTENT_MCP_DESTINATIONS` in gitignored `.env`, using `route: public`, then recreate API and worker with the same Compose files and retest the saved connection. Publication additionally needs a worker-only signing key and matching Luca public key, exact approval authority metadata, Luca publication flags, a structured article revision, human approval, and receipt reconciliation. Do not enable publication on the strength of metadata or a successful health probe alone.

Observed 2026-12-22: Docker API and worker both fetched the protected-resource metadata over HTTPS with HTTP 200 using the opt-in overlay. No OAuth token, MCP tool call, draft, or publication was attempted.

Follow-up 2026-12-22: the owner created `lucaBlogMcpConnector` for the Luca brand. Its initial test returned `VALIDATION_FAILED` because the operator destination map was empty. The exact connection/workspace/brand UUID binding was added to the local gitignored `.env` with `route: public`; API and worker were recreated. Clicking **آزمون دوباره** in the authenticated dashboard succeeded. The card now shows **آزموده روی حساب**, `site_inspect` = `READ_PROBE_SUCCEEDED`, `draft_write` = `DRAFT_INTENT_NOT_WIRED`, and `article_publish` = `DELEGATED_APPROVAL_NOT_READY`. This verifies OAuth-backed read access through the saved Vault secret, not article writes. The `article_export` capability remains manual by design.

## Worker signing key preparation

The opt-in overlay mounts a dedicated `studio-t04_luca_approval` Docker volume read-only at `/run/secrets` in **worker only**. API receives authority metadata later, but never the key volume. The existing Luca approval private key is `/root/studio-luca-approval/approval.pem` on the Luca VPS; this is distinct from `.mcp-secrets/studio_mcp.secret`. Luca already holds the matching public key, with key ID `studio-luca-v1` per the Luca production handoff. The owner must transfer the private PEM to a private local path outside both repositories using their existing secure server access. Do not paste the PEM into chat or put it in `.env`.

Local check on 2026-12-22 found no Windows `sshd` service/process or listener on TCP 22, despite the owner's understanding that SSH Server was enabled. Do not push the key from Linux to this Windows host until the actual listener and reachability are verified. Windows OpenSSH **client** can instead pull the file from the server with `scp`, without opening inbound SSH on Windows. The exact server SSH host/port and user must come from the owner's existing connection configuration; do not guess them.

From PowerShell, after the file is local and its path is known, import it once:

```powershell
./infra/docker/scripts/import-luca-approval.ps1 -SourcePath 'C:\private\approval.pem' -ConnectionId '01a29c63-c3a2-7e4e-abe6-e9b445eeea8e'
```

The importer uses a network-isolated one-shot container, refuses an existing key, sets UID 1000 and mode 0400, and does not print the PEM. The path shown is a placeholder; do not create that path inside the checkout. Keep the original secure server copy and backup. Import alone does not activate signing or publish. The operator must next configure the exact `STUDIO_CONTENT_APPROVAL_AUTHORITIES` map for API and worker, enable Luca publish/delegated flags together, retest `content_health`, and run an approved structured article through the worker with receipt reconciliation.

Observed local preparation: Compose config passed, API healthy and worker running with the empty worker-only volume. The importer was exercised against a disposable volume with a dummy PEM header, verifying worker UID 1000 and mode 0400. That fixture was not a signing or publication test. The disposable Docker volume was removed; the local temporary dummy file contains no private key material.

2026-12-22 local source-only update: Docker Hub was unavailable, so API and Dashboard were derived from already present local images with `infra/docker/scripts/rebuild-local-mcp.ps1` and `compose.local-rebuild.yml`. The script builds Dashboard on the Windows host, copies only the compiled Next output into the Linux image, and retains Linux dependencies from the base image. It does not update worker or deploy to Luca. This fallback is valid for this source-only slice with unchanged dependencies. The authenticated UI successfully listed four tools from the saved Luca MCP connection. Generic new-site registration and reviewed mapping were not exercised on a live new account.

## ساخت پیش‌نویس با MCP عمومی (schema 0009)

در صفحهٔ مقاله، «درخواست ساخت پیش‌نویس در سایت» فقط برای اتصال `mcp-generic-v1` دیده می‌شود. ابتدا نگاشت ابزار، فیلد `operation_key` و مسیر شناسهٔ خروجی را در اتصال ثبت کنید؛ سپس قصد را بسازید و در «تأییدها و صف» تأیید کنید. اجرای فعلی تا آزمون زندهٔ قابلیت `draft_write` به بررسی دستی می‌رود و هیچ ابزار نوشتنی را فراخوانی نمی‌کند. از «ثبت انتشار دستی» برای این قصد استفاده نکنید؛ سرور آن را رد می‌کند. اسکریپت `rebuild-local-mcp.ps1` تصویر محلی را می‌سازد، migration 0009 را اعمال می‌کند و API/worker/dashboard را بازآفرینی می‌کند. رسید موفقِ ساخت پیش‌نویس، انتشار مقاله نیست.

## وضعیت 2026-12-23

استک `studio-t04` با سورس فعلی، overlay لوکا و schema 0009 دوباره بالا است. حساب مالک و برند حفظ شده‌اند. مالک برند `لوکا` و اتصال اختصاصی `content-article-mcp-v1` را ساخت. secret در Vault است و در گزارش نیامده.

آزمون اول `VALIDATION_FAILED` بود چون `base_url` برابر resource کامل `https://lucaloupe.ir/mcp/service` ذخیره شده بود و نقشهٔ مقصد اپراتور خالی بود. برای این پروفایل فقط مبدأ `https://lucaloupe.ir` معتبر است. مبدأ اصلاح شد، UUIDهای اتصال/workspace/brand در `.env` محلی با `route: public` بسته شد، و API/worker با overlay لوکا بازآفرینی شدند. آزمون خواندنی زنده موفق شد: اتصال `active`، سلامت `Luca`، `site_inspect` = `READ_PROBE_SUCCEEDED`. `draft_write` = `DRAFT_INTENT_NOT_WIRED` و `article_publish` = `DELEGATED_APPROVAL_NOT_READY`. هیچ پیش‌نویس یا انتشاری انجام نشد. پروژهٔ کامل سورس لوکا برای این گام لازم نیست.

پیگیری همان روز: با کلید SSH موجود دستگاه، `approval.pem` از `/root/studio-luca-approval/approval.pem` به `C:\Users\DELL\studio-luca-approval\approval.pem` کپی شد. محتوا نمایش داده نشد. فایل در حجم worker وارد شد؛ API کلید را ندارد. نقشهٔ `STUDIO_CONTENT_APPROVAL_AUTHORITIES` با `key_id=studio-luca-v1` تنظیم شد. روی سرور، `PublishEnabled` و `DelegatedApprovalEnabled` از قبل true بودند و تغییری داده نشد. آزمون دوباره: `article_publish` = `FIRST_LIVE_AUTHORIZED`. هیچ پیش‌نویس یا انتشار زنده‌ای انجام نشد.

انتشار `f4bb19fa` روی برند لوکا به‌خاطر استوری سایت بود، نه مقاله. اتصال MCP فقط `website`+`article` با JSON ساخت‌یافته را می‌پذیرد. الگوی هفتهٔ لوکا استوری سایت دارد و بازسازی هفته به‌خاطر پیش‌نویس‌ها بسته است. در استودیو دکمهٔ «ساخت مقاله سایت» مقالهٔ JSON را از فیلدهای واقعی برند می‌سازد و جای خالی را علامت می‌زند. انتشار همچنان فقط با تأیید مالک در داشبورد انجام می‌شود.
