# T04.1 — owner-reported staging smoke, 2026-12-11

Tested source: ea8a9634f3b8813c837e4d633cf860965f1b0c06. Evidence transcribed from owner PowerShell output in chat, not independently executed by ChatGPT. Windows PowerShell 5.1; Docker 29.5.3 (d1c06ef), Compose v5.1.4, engine OSType linux. Disposable project studio-t04; no live provider credentials.

| Check | Observed result |
|---|---|
| Compose config --quiet | no output/error |
| Compose build | both studio-runtime:t04-dev and studio-dashboard:t04-dev Built, 492.3s |
| Initial up -d / ps -a | PG/API/dashboard healthy; bootstrap/migrate exited 0; worker Up (no dedicated healthcheck); dashboard host bind 127.0.0.1:4300 only |
| Dashboard | owner reports working; full brand creation deferred |
| down then up -d | all six containers recreated; no volume deletion; bootstrap/migrate exited 0; PG/API healthy, dashboard starting at 2s, worker Up |
| logs migrate | Migration complete: 0 applied; schema 0007 |
| chromium --version | Chromium 156.0.8078.129 built on Debian GNU/Linux 12 (bookworm) |
| ffmpeg / ffprobe -version | 5.1.9-0+deb12u1 amd64; libx264 enabled |
| Chromium headless | FAIL: No usable sandbox! Debian suggests chromium-sandbox; host namespace restrictions also possible |
| FFmpeg synthetic video | PASS: 50 frames, H.264, yuv420p, 720x1280, 25 fps, 2s input |
| FFprobe | PASS: codec_name h264, width 720, height 1280 |

Commands (prefix `docker compose -f infra/docker/compose.yml`):
- `exec api chromium --headless --disable-gpu --dump-dom about:blank`
- `exec api ffmpeg -y -f lavfi -i color=c=blue:s=720x1280:d=2 -c:v libx264 -pix_fmt yuv420p /tmp/studio-t04-smoke.mp4`
- `exec api ffprobe -v error -show_entries stream=codec_name,width,height -of json /tmp/studio-t04-smoke.mp4`

Not verified: owner-login persistence, full brand creation, asset and vault persistence, actual Studio render, worker heartbeat/processing, native Linux host, backup/restore, production/HTTPS/CI. No external publication. Remediation adds chromium-sandbox explicitly; not yet tested. No sandbox bypass. See https://packages.debian.org/bookworm/chromium-sandbox .

### T04.1 — npm timeout and BuildKit caching (2026-12-11)
Owner's rebuild at e5871ab failed in `pnpm install --prod --frozen-lockfile`: registry.npmjs.org tarball fetches for embedded-postgres/linux-x64, next, next/swc-linux-x64-gnu timed out (error 23; 251.9s); concurrent apt stage fetched 276 MB then was canceled. Subsequent up reused old runtime image; Chromium still failed, so sandbox fix was not actually tested. Dockerfile now copies workspace manifests/lockfile before dependency installs, uses a scoped locked BuildKit pnpm cache, explicit project-local virtual store/copy import, Docker-only 300s fetch timeout/4 retries/concurrency 4, apt retries. No registry change, TLS disable, lockfile or T03 changes. Initial cache population and retest pending. Do not recreate containers after failed build.

### T04.1 — pnpm 11 typed configuration correction (2026-12-11)
Owner rebuild at 8bbfbf8 failed immediately: `Expected concurrency to be a number from 1 and up, got 4 (string)` in pnpm 11.9.0. This is a Dockerfile CLI configuration regression, not another registry timeout. All 22 workspace manifests were recognized. Replace generic --config.* arguments in both install stages with typed camelCase YAML appended only to the container build-stage copy of pnpm-workspace.yaml (networkConcurrency: 4, fetchTimeout: 300000, fetchRetries: 4, enableGlobalVirtualStore: false, packageImportMethod: copy, storeDir: /pnpm/store). Existing repo YAML, lockfile, pnpm version and security policy unchanged; checked no duplicate top-level keys at base revision. See https://pnpm.io/settings . Retest pending; no new runtime image built, no sandbox proof. Do not recreate services until successful build.

### T04.1 — Chromium namespace diagnosis and staged integration (2026-12-11)
- Owner rebuilt runtime at 217561f successfully in 308.6s (manifest list sha256:41f1a9a1827a1734fdb78c5db39725f825f407d66c47567095ed3b15dd7ba0dc). API healthy, worker started after recreate. Both default Chromium tests failed namespace EPERM; `unshare --user --map-root-user true` failed in API. Isolated `docker run --rm --pull=never --network none --user node --security-opt seccomp=<profile> --entrypoint /bin/sh studio-runtime:t04-dev -c "unshare --user --map-root-user true && chromium --headless --disable-gpu --disable-setuid-sandbox --dump-dom about:blank"` succeeded (empty HTML DOM; non-fatal DBus warnings). Profile was Moby 9ee3204f0d0cfa19ca2c6a7b0fcf5a2b353954ae plus clone/setns/unshare allow rule. No real credentials or volumes mounted.
- Vendored that exact profile with license/source notice; API/worker only, no global daemon change. Added no-new-privileges as an additional hardening setting (not part of isolated test), root-owned executable wrapper for Chromium with user namespace sandbox, and synthetic actual HtmlRenderer/CDP smoke. Compose integration, no-new-privileges and actual application render are unverified until owner retests. No T03 source changes. The extra syscalls widen service-level seccomp; production security review and native Linux validation remain blockers, including evaluation of a separate secret-free renderer. No privileged mode, SYS_ADMIN or --no-sandbox.

### T04.1 — successful integrated Chromium render and cached build (2026-12-11)
Owner pulled 4b5be70, Compose config --quiet succeeded, runtime build succeeded in 34.0s (previous 308.6s, ~89% lower; differing source changes, dependency and apt layers CACHED). Manifest list sha256:17e8f187f95f1f151a17465cc1b65028032968950981fb2a2fa483d577c5ff21. Recreated api/worker, API healthy in 13.1s, worker started. Both `exec api node infra/docker/scripts/smoke-render.ts` and corresponding worker command emitted `Studio HTML renderer smoke PASS: PNG 128x96, CDP measurement verified`. The user's accidental execution of the expected output as a PowerShell command is unrelated. Integrated non-root Chromium namespace sandbox, no-new-privileges, and actual HtmlRenderer synthetic CDP smoke pass on Docker Desktop Linux containers. Native Linux host, production security review (service-wide seccomp relaxation), full publishing workflow, worker job processing, DB-backed vault/asset workflows and owner persistence still open. Next: synthetic encrypted shared-volume fixture across recreation using actual Vault class and mounted master key; no real provider credentials. T04 remains open; PR draft.

### T04.1-Integration — 2026-12-11
Owner-approved synchronization of Docker branch d4e22b9 with master 797793b (T03 + merged T05.2A). Merge preserves both parent histories. Three shared documents contain append-only changes; both sets retained. No application source conflict; all master-only files preserved byte-for-byte; Docker-only files preserved except updated integration evidence/docs. Workspace manifests, lockfile and dependency policy unchanged. Previous owner smoke: API wrote synthetic encrypted fixture; down/up recreated all services; worker verified shared volume, mounted master key, decryption and brand binding (`T04 shared volume + Vault encryption VERIFY PASS`). Cleanup not yet confirmed. Prior render and persistence evidence is for pre-integration source, not a pass on the merged revision. Next: owner build both images on merged branch, recreate staging containers, repeat migration/readiness/renderer and verify fixture before cleanup. T05.2A outbound live CMS calls intentionally remain blocked by internal-only staging networks; no live credentials or publication. PR #4 is not included unless merged into master and synced. Production security, backups, native Linux and full workflow remain open. PR #2 stays draft until integration smoke and master freshness check; no master write in this step.
