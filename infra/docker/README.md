# T04.1 — Fresh Docker staging (not production)
Linux Docker Engine + Compose v2 recommended; Docker Desktop Linux containers may be tested. No existing data import, public network ingress, provider keys, paid calls or real posts. API and worker have internal-only networks. Dashboard is loopback-only. Do not use a production database. Full provider egress is intentionally disabled until the security/integration gate.

From repository root, create a NEW secret directory outside the checkout; parent must exist. On Linux:
```sh
export STUDIO_SECRETS_DIR="$HOME/studio-t04-secrets"
node infra/docker/scripts/init-secrets.mjs "$STUDIO_SECRETS_DIR"
docker compose -f infra/docker/compose.yml config --quiet
docker compose -f infra/docker/compose.yml build
docker compose -f infra/docker/compose.yml up -d
docker compose -f infra/docker/compose.yml ps -a
```
PowerShell (Node installed, Docker Desktop Linux containers):
```powershell
$env:STUDIO_SECRETS_DIR = Join-Path $HOME 'studio-t04-secrets'
node infra/docker/scripts/init-secrets.mjs $env:STUDIO_SECRETS_DIR
docker compose -f infra/docker/compose.yml config --quiet
docker compose -f infra/docker/compose.yml build
docker compose -f infra/docker/compose.yml up -d
docker compose -f infra/docker/compose.yml ps -a
```
Run secret creation only once. POSIX private directory mode 0700 with read-only files 0444 permits different container UIDs via individual secret mounts; verify host permissions/Windows ACL and do not share the directory. Compose file secrets are bind mounts, not encrypted storage. Keep master_key safe; no real secret in chat/logs/git. If using a remote Docker context, do not assume the host secret path is available.

Open http://localhost:4300 (use that exact hostname for Origin). Create disposable owner and brand only. For a port conflict set STUDIO_DASHBOARD_PORT=4301 before startup. Check migration rerun with `docker compose -f infra/docker/compose.yml run --rm migrate` (expect zero applied on second run); confirm API/worker logs without secrets. Inspect readiness using `docker compose -f infra/docker/compose.yml exec api node -e "fetch('http://127.0.0.1:4310/readyz').then(async r=>{console.log(r.status);if(!r.ok)process.exitCode=1})"`. Stop with `docker compose -f infra/docker/compose.yml down` (no -v). Never use down -v for an existing installation. For persistence acceptance create disposable data before down/up and verify afterward.

Both targets share the source and Node/pnpm versions; Next standalone has monorepo tracing root. Runtime keeps pnpm workspace layout and production deps (including root embedded-postgres package for now; never starts it). Further dependency pruning, digest pinning, Chromium sandbox/FFmpeg real rendering, worker heartbeat, schema-specific readiness, logs, reverse proxy, backups, CI/publish and upgrade procedures remain open. No privileged container or --no-sandbox added. Do not deploy to production or publish images until validation/license review. References: https://hub.docker.com/_/node ; https://hub.docker.com/_/postgres ; https://docs.docker.com/compose/how-tos/use-secrets/ ; https://docs.docker.com/compose/how-tos/startup-order/ ; https://nextjs.org/docs/app/api-reference/config/next-config-js/output .

### Chromium sandbox smoke
The runtime explicitly installs Debian's `chromium-sandbox` alongside `chromium` (the build suppresses recommended packages). After rebuilding runtime, run `docker compose -f infra/docker/compose.yml exec api chromium --headless --disable-gpu --dump-dom about:blank`. Repeat for worker before acceptance. A namespace/permission error after this fix means host/kernel/OCI security policy needs investigation. Do not use `--no-sandbox`, privileged containers, blanket seccomp disabling or CAP_SYS_ADMIN as a workaround. Keep the non-root runtime; test actual Studio rendering separately.

### Slow registry / repeat builds
The install layers copy only workspace manifests and lockfile before installation; source is copied later. BuildKit's `studio-pnpm-v11` store cache is shared (locked) between trusted local builds; project-local virtual store and copied package files keep the final image independent of the cache mount. Docker-only pnpm settings: 300000 ms fetch timeout, four retries, concurrency 4; frozen lockfile and existing security policy unchanged. No registry/TLS bypass. Add a manifest COPY when adding a workspace package. First build after changing the install instruction may still download dependencies. Do not prune the cache or use `--no-cache` for routine retries. If a build fails, do not recreate services: the tag may still reference the old image. Run `docker compose -f infra/docker/compose.yml build api` successfully before `up -d --no-deps api worker`. Reference: https://pnpm.io/docker and https://pnpm.io/settings .

**pnpm 11 configuration:** the Docker-only settings above are now appended as typed YAML to the build-stage copy of `pnpm-workspace.yaml`, not supplied as generic `--config.*` CLI flags (which produced a string concurrency error). The repository workspace configuration and lockfile stay untouched. Both targets use the same typed settings; after source COPY, both targets restore the same Docker-only workspace configuration used at install. Dashboard build mounts the same store and uses verifyDepsBeforeRun: error to reject stale dependencies rather than trigger an implicit install; CI=true makes the build noninteractive. Retry validation is pending.

### User namespace sandbox integration (staging)
The tested Moby-derived profile is in seccomp/chromium.json (source and licensing in seccomp/README.md). API and worker alone use it, with no-new-privileges, and STUDIO_BROWSER_PATH selects a root-owned wrapper passing --disable-setuid-sandbox (not --no-sandbox). Rebuild runtime and recreate API/worker only after successful build. Validate with `docker compose -f infra/docker/compose.yml exec api node infra/docker/scripts/smoke-render.ts` and repeat for worker. Expected: `Studio HTML renderer smoke PASS: PNG 128x96, CDP measurement verified`. This is a real synthetic HTML/PNG CDP test, not a full workflow or publication. The additional hardening setting and Compose profile integration have not yet been exercised. Keep staging isolated, no real secrets. Production requires threat review for the widened syscall policy and native Linux test. If the host still denies user namespaces, diagnose policy instead of disabling it globally.

### Confirmed integrated rendering (2026-12-11)
Owner ran the actual synthetic HTML renderer smoke successfully in both API and worker at 4b5be70, with the custom seccomp profile and no-new-privileges in place. Cached runtime build took 34 seconds. This is staging evidence only; see docs/implementation/evidence/T04/staging-smoke.md.

### Shared volume / master-key smoke (no rebuild)
Use `infra/docker/scripts/smoke-persistence.mjs` as stdin to `node --input-type=module - write` in API, then recreate containers with down/up (never -v), use stdin with `node --input-type=module - verify` in worker, then `cleanup` in worker. PowerShell: `Get-Content -Raw infra/docker/scripts/smoke-persistence.mjs | docker compose -f infra/docker/compose.yml exec -T api node --input-type=module - write`. For verify and cleanup replace api with worker and write with the relevant mode. Linux: use `< infra/docker/scripts/smoke-persistence.mjs` instead of PowerShell pipeline. No app DB rows or real secrets written; fixture uses the actual Vault encryption class and read-only mounted key to encrypt a fixed public test string into the shared assets volume. File creation is exclusive; verify checks ciphertext, decryption, binding authentication and asset bytes, then cleanup only removes test-owned fixture after verification. Not equivalent to DB-backed Vault repository or actual asset workflow acceptance. No image build needed to run from stdin.

### T04.1-Integration — dashboard pnpm configuration regression (2026-12-11)
Owner pulled 57e4e5f successfully; merged build failed in dashboard build, not in frozen dependency install. History yha170pk8nmixjclje0414tno: 22 workspaces, 91 packages installed (83 reused, 8 downloaded); supply-chain verification passed for 124 entries; pnpm then attempted a second install after source COPY and aborted with ERR_PNPM_ABORTED_REMOVE_MODULES_DIR_NO_TTY. Likely cause: source COPY overwrote Docker-only workspace configuration, changing store/layout settings between install and build. Dockerfile fix 18e8973 restores exact build-stage YAML after source COPY in both targets; mounts same store for dashboard build, sets typed verifyDepsBeforeRun: error to fail closed rather than reinstall, and CI=true for noninteractive build. Package scripts, frozen lockfile and security checks unchanged. Prior dependency layers unchanged for cache reuse. No source changes to T03/T05, no master update. Fix not yet executed in Docker; integrated image build and smoke remain pending. pnpm 11 release notes: https://pnpm.io/blog/releases/11.0 .

### T04.1-Integration — acceptance of staging foundation (2026-12-11)
Owner rebuilt both runtime and dashboard images successfully in 54.8s after the pnpm workspace fix (18e8973; tested branch head 7724699). Runtime manifest list sha256:ebd8aaf007b3893122778472a455b304c1de7b480b48c69d48857daa6cacec34. Compose up succeeded: PostgreSQL/API/dashboard healthy, bootstrap/migrate exited 0, worker running (no worker healthcheck). Migration: 0 applied, schema 0007. Actual HtmlRenderer synthetic smoke PASS in both API and worker (PNG 128x96, CDP measurement verified). Dashboard health confirmed on a second ps -a after startup. Evidence from owner Docker Desktop Linux container console, not independently run by agent. Previous shared-volume/Vault fixture verification passed before integration; cleanup, full DB-backed Vault/asset workflow, authenticated dashboard interaction on integrated revision and real worker job processing not confirmed. Master 797793b unchanged at review, PR #2 clean and zero commits behind. Owner authorized merging staging foundation after dashboard health gate; no production promotion. Only documentation changed after this tested revision. T04.1 integration gate passed for staging; T04 remains open for backup/restore (T04.2), security review of seccomp and native Linux, registry/CI, HTTPS, controlled provider egress and full workflow acceptance. No real credentials, external publish or spend. T05.2B PR #4 is separate.


## T04.2 backup/restore (in progress)

**Current authoritative T04.2G procedure:** [DR Runbook](../../docs/implementation/T04-DISASTER-RECOVERY-RUNBOOK.md). Historical B–F notes below are retained for audit only; do not execute old commands. Operational backup/restore is Linux-only; use current approved recipient/inventory command signatures, independent review and owner gates. BACKUP_COMPLETED is not RESTORE_VERIFIED or production acceptance.
See [T04.2 plan and gates](../../docs/implementation/T04-BACKUP-RESTORE.md). `scripts/backup-manifest.mjs` is an internal integrity helper, **not** a runnable backup/restore command. Do not create real plaintext backup artifacts with this slice. Focused synthetic tests: `node --test infra/docker/scripts/backup-manifest.test.mjs`. Actual encrypted backups and disposable restore not yet available; never remove existing volumes or regenerate the master key.


### T04.2B.1 encrypted staging capture — experimental, not owner-run yet
(superseded capture CLI; see current DR runbook) requires an existing private backup directory outside repo/secrets, native age CLI and local Docker. Recipient is public; do not pass identity or Vault master key. The script does not stop or restart containers; clean exclusive maintenance is a prerequisite. It refuses running writers and other DB sessions. Output only contains encrypted payloads, encrypted manifest and completion marker. Do not run against existing owner data until disposable integration passes. Never use incomplete output or activate worker in a restore. See [T04.2 plan](../../docs/implementation/T04-BACKUP-RESTORE.md).


### T04.2C.1 recovery input verification
Record SHA-256 of `manifest.json.age` in a separately trusted access-controlled inventory at backup time (e.g. PowerShell Get-FileHash -Algorithm SHA256); do not trust a hash provided with a received bundle. Recovery requires that pin, the expected source commit/schema and offline native age identity in separate private custody. `backup-verify.mjs` verifies an encrypted snapshot and strict USTAR without writing plaintext; not a restore command yet. Never start worker/poller in recovery.

### T04.2C.2 disposable restore (experimental until CI acceptance)
(superseded restore CLI; see current DR runbook) verifies all data before creating a fresh random recovery namespace. Requires private external workspace, separately trusted inventory pin and exact local captured PostgreSQL image. It never uses source Compose; no public port, network none, Studio roles NOLOGIN, no Worker/Telegram/API. The returned PostgreSQL container is quarantined for inspection; never attach app or enable roles. Failed targets are isolated/stopped where possible and retained, never overwrite source. No existing volume deletion. Windows ACL/owner drill pending; do not run against owner data yet.

### T04.2E owner disposable drill
See [DR runbook](../../docs/implementation/T04-DISASTER-RECOVERY-RUNBOOK.md) and [CI evidence](../../docs/implementation/evidence/T04/backup-restore-ci.md). Explicit local drill uses synthetic data in new source and recovery namespaces; it requires existing local postgres:18, age, Node 26 and local Docker. It does not pull or remove volumes in owner mode, and stops only its own containers. Do not run until final CI and owner preflight. Existing studio-t04 remains untouched. No app resume or cutover.

### T04.2F review
Linux backup/recovery workspace requires operator ownership and no group/other permissions. Capture validates strict USTAR/PGDMP before COMPLETE. Recovery validates both passes and uses an isolated non-superuser temporary import role (removed before acceptance). Owner Windows smoke 9/10, symlink fixture EPERM; full Windows drill optional for Linux deployment. Review gates remain open.


## T04.3A — registry candidate foundation (2026-12-11)
PR #5 merged after owner approval at a67e776; CI 48828730340 45/45, no fail/skip. T04.2H remains pending, no production readiness. Independent T04.3 branch from that master. Added no-push build/scan/SBOM CI for both existing Docker targets, strict release inventory validation, pull-only Compose overlay (config only, normal worker behavior unchanged), and focused tests. Linux amd64 initial candidate assumption; actual destination architecture, registry namespace/visibility, scoped credentials, license review, verified immutable release workflow, pull/rollback and independent review remain gates. No actual publication, secrets, service startup or deployment. CI pending. See T04.3-REGISTRY.md. Next B only after candidate results and owner registry decisions.
