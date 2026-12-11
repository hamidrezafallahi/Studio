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
