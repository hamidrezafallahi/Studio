# T05.2C.1 — Isolated Docker staging (synthetic only)

Date: 2026-12-11. Status: **implemented preparation / Docker CI pending**.
Studio PR #4 feature/t05-signed-content-publish; starting HEAD e1d22a38cf973989c5f95c96a155346c08fb6bb2, base a67e77642383a17a7e1455a7ed656cea10403ae6. Luca PR #4 pinned 954bdc79f9a82420df64babbb9ec9d76dc887c9b, base a9eecf92681e47c5b0abdfac9fb923858067b813. Both were draft/mergeable at preflight. No Luca source modification necessary.

## Purpose and boundaries

Use the existing Studio Dockerfile and T04.1 service definitions (extends) for PostgreSQL 18, bootstrap, migrate and API; use Luca's existing Dockerfile.prod build/runtime targets, with an additional pinned EF CLI layer for migrations. Using a runtime image's Dockerfile is not production deployment or release approval. A fresh PostgreSQL 16 instance owns two separate databases and non-superuser database owners (content and service identity). Both EF contexts use committed migrations; the synthetic role owns its corresponding database, not a production role separation recommendation.

The dedicated Compose project has random names, separate volumes and four internal networks, no published host ports, no host .env, no external networks, no existing data import. The SDK probe is the only service on both Studio app and MCP networks; it has no DB access. Luca exposes TLS only on the private MCP alias. Use a fresh self-signed synthetic TLS cert trusted only by the probe; separate OAuth signing/encryption certs, random DB/JWT/client credentials generated outside checkouts with private parent directory and individual read-only mounts. No approval key or publication credentials generated. The operator CLI provisions exactly articles.read; no draft or publish scope; publish and delegated approval features disabled. Public MCP disabled. Luca's existing full API may run its normal internal Hangfire/backup services against synthetic data, but has no external runtime egress.

Do not reuse Luca's development Compose (host ports, shared .env) or mount existing DB/volume/secrets. Do not start Studio Worker, Telegram poller or dashboard. The probe explicitly calls only read-only SDK health using resourceOnlyMcpFetch and actual TLS/OAuth/metadata; it is a separate synthetic network test seam, not a production connector DNS/private-IP bypass. The real connector and SSRF controls remain unchanged. Production-like Worker connection needs T05.2C.2 controlled egress, approval-key custody, rotation/revocation/drain. No external publication, no fallback.

## Run on a disposable Linux host

Requires local rootful Linux Docker daemon on /var/run/docker.sock, Compose v2 with build additional_contexts and --wait support, BuildKit, Git, Node 26, OpenSSL, timeout, sufficient storage and access to build registries. A trusted clean checkout of each PR is required. Luca must be exactly the pinned commit, not master. No deployment to shared or production Docker hosts. On an isolated runner, from Studio root:

```bash
bash infra/docker/scripts/t05-stage.sh /absolute/path/to/clean/luca-dev
```

The script generates a new namespace/private directory, checks rendered Compose configuration and network topology, builds, runs fresh migrations/bootstrap and read-only provisioning, waits for both API health checks, checks actual Studio migration checksum history through the reviewed 0008 helper and verifies enabled receipt trigger. The read-only probe checks both health endpoints, exact issuer/resource metadata, anonymous denial, ungranted publish scope denial, official SDK tool discovery, and content ledger health with publish disabled. It never requests write tools. A successful result prints T05 DOCKER READ-ONLY PASS and stops its services without removing volumes or keys. Failure after startup attempts stop-only cleanup with bounded timeout; if uncertain, keep resources isolated and inspect exact project/host. It does not claim containment if the stop fails. Build/initialization failure leaves private synthetic files for inspection; never share them or resolved config/logs containing sensitive values. No automated removal of keys or volumes. CI host is disposable; do not upload secret directory as artifact.

This is not a restart/reuse script. Each invocation creates a distinct fresh environment; do not change project names or force an existing volume into this stack. The private certs expire after seven days; this is intentionally a short-lived test, not the key-custody/rotation procedure.

## Backup / acceptance distinction

No change to the tested T04 backup/restore code, original compose.yml, Dockerfile, Schema 0008, migration history, receipt trigger, RLS or ACL. Existing synthetic 80/80 combined test evidence remains historical. This stage checks the live schema checksum and trigger but does not execute a second full backup/restore drill. The new combined project is intentionally NOT an approved capture source: existing backup-staging.mjs requires the reviewed studio-t04 namespace and clean API/Worker shutdown. Do not widen its guard; no worker is created here. For a future authorized drill use the existing reviewed T04 fixture/runbook and separate operational gate, not a manual bypass. Luca database backup/restore not implemented by this slice.

## Validation and handoff

The narrow workflow t05-docker-staging.yml validates syntax and runs the above real Docker smoke on Studio PR #4 only, with pinned Luca source and no owner secrets. Existing CI may also run normally on this PR; do not disable its checks. No Docker or dotnet available in developer chat, no live results claimed before actual CI. Check exact HEAD, job logs and PASS sentinel; if failed, fix only this staging slice. IR-SC01 remains release blocker and every T04.2H gate remains open. Next T05.2C.2 after successful synthetic staging smoke; operational approval and publishing still pending T05.2C.3. No merge, release, deploy, production changes, automatic replay or old REST retirement.
