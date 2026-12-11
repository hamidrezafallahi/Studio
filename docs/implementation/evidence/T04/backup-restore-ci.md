# T04.2 CI evidence — 2026-12-11
All runs verified against exact PR branch head via GitHub Actions, no production or owner device execution.
| Slice | Commit | Run | Result |
|---|---|---|---|
| A manifest | 8cfe49a | [48801969572](https://github.com/hamidrezafallahi/Studio/actions/runs/48801969572) | success |
| B.1 encryption | 94e648a | [48803481768](https://github.com/hamidrezafallahi/Studio/actions/runs/48803481768) | success |
| B.2 PG18 capture | f2f42c1 | [48803937708](https://github.com/hamidrezafallahi/Studio/actions/runs/48803937708) | success |
| C.1 initial | 03ea58b | [48804649648](https://github.com/hamidrezafallahi/Studio/actions/runs/48804649648) | 12 pass/2 fail: standard USTAR NUL+space octal padding; capture success |
| C.1 fix | 001d912 | [48804761712](https://github.com/hamidrezafallahi/Studio/actions/runs/48804761712) | success |
| C.2 restore | 59520cb | [48805405452](https://github.com/hamidrezafallahi/Studio/actions/runs/48805405452) | success |
| D full schema | 61c4264 | [48806077294](https://github.com/hamidrezafallahi/Studio/actions/runs/48806077294) | 14 focused + 1 integration pass, 0 fail/skip |
D logs: job 150056665952 14/14; job 150056665332 1/1, full Studio PG18 schema, Vault, Assets, quiescence gates and isolated restore/job safety (34549.047895ms). Actual Node 26, age, PostgreSQL 18 container, synthetic SQL fixtures, no provider or owner secrets. Source real migrations 0001–0007; isolated target NOLOGIN roles, network none, no worker/API/Telegram, preserved jobs/outbox/receipt and poll offset. Actual off-host/Windows/native and real data restore still unverified. E owner-drill changes require fresh CI. No production or PR merge.
