# T04.3 registry candidate CI evidence
Date: 2026-12-11. No push, no credentials, no deployment.

## A baseline candidate — Bookworm
PR #6, exact code head 13701e296ea4bae8bf9ce6b0953f81858257086f, CI [48856693233](https://github.com/hamidrezafallahi/Studio/actions/runs/48856693233), checkout merge SHA 8cfa6479800e2dc9444fbbd6fa43730e2e91d276. Contract job 150236259629 5/5, zero fail/skip. Both images successfully built, non-root/file checks and media tool version checks passed; SBOM, vuln and secret scan ran. Secret scan exit succeeded for both, not proof of no secrets. Vulnerability gate failed intentionally (no exception, no push).
Node base node@sha256:4a5807762790d6e489c993634938788d597859e636be4c5219f4f3690119ba2f; Debian 12.15. Downloaded evidence ZIPs and inspected vulnerability JSON/SBOM, artifact IDs 16560536720 (dashboard), 16561790544 (runtime).
| Target | Findings total | High | Critical | High/Critical with fixed version | Unique High/Critical advisory IDs | SBOM components |
|---|---:|---:|---:|---:|---:|---:|
| Dashboard | 291 | 46 | 1 | 38 | 33 | 247 |
| Runtime | 2886 | 626 | 19 | 30 | 166 | 622 |

Dashboard 25 OS findings and 22 npm-bundled tar findings (usr/local/lib/node_modules/npm/node_modules/tar/package.json). Runtime 623 OS findings and same 22 npm tar; nine FFmpeg-related packages each reported 48 findings (432 occurrences), Chromium family 57 occurrences, other Debian libraries. Counts are package/advisory occurrences, not unique vulnerabilities or proof of exploitability. Unfixed reports remain blocking under current strict policy; no ignore rules. Full evidence retained in CI artifacts for 14 days; not copied into git. No actual daemon app or provider calls, no T05 changes.

## A-R1 comparative candidate — Trixie
Debian official announcement https://www.debian.org/News/2026/20260712 recommends moving from Bookworm to current stable Trixie; Node official image tag node:26.15.0-trixie-slim verified at https://hub.docker.com/_/node/tags?name=slim&page=1 . Compare via existing NODE_IMAGE build arg, no change to default Dockerfile or Compose. Resolve one base digest and use both matrix jobs. Strengthen scanner result identity/OS binding. Additional real synthetic runtime renderer and H264 encode checks in isolated containers, no sandbox weakening. Preserve all vulnerability/secret gates. This is a comparative build, not approval of a new base or release. New CI pending.
