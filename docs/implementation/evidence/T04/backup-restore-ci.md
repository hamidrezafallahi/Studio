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

### Final E CI evidence — 2026-12-11
Run [48806885068](https://github.com/hamidrezafallahi/Studio/actions/runs/48806885068) succeeded at exact tested code revision 2151ed20434cec84ae4ed7a526eaaab1c4bb31a5. Verified both job logs: 14/14 focused (150059545965) + 1/1 full PG18 integration (150059545202), 0 failed/skipped. Synthetic capture 1583ms, restore 2273ms, integration overall 24594.330914ms; not actual owner/production RPO or RTO. Final documentation-only commit records evidence, no source code changes. Owner Windows explicit drill mode not yet exercised; native server/real data recovery, custody/inventory, retention acceptance and independent security review remain open. No merge or cutover authorized.

### T04.2F verified security hardening evidence — 2026-12-11
Run [48810633313](https://github.com/hamidrezafallahi/Studio/actions/runs/48810633313) completed successfully at exact tested code revision be95727f92d5575b2772e66880a7f267a081e6e7. Logs verified: manifest job 150072740649 17/17 passed, capture job 150072739947 1/1 passed, 0 failed/skipped. Includes unsafe capture path, prepared transaction, replaced same-recipient ciphertext on import, no disk identity copy, high-bit TAR number, unprivileged import and failed target quarantine, full schema/Vault/asset/job safety. Synthetic capture 1984ms, restore 2608ms, full integration 35197.408594ms; not real RPO/RTO. Prior F run 48810176783 failed one test due missing readdir import (16/17 focused, integration passed); corrected, no gates weakened. This is first self-review and CI evidence, not independent review approval. Production, original Compose/worker/network/signing/T05 unchanged. Windows full acceptance optional; target Linux host acceptance, independent review, authenticated off-host inventory/key custody, retention approval and future cutover reconciliation remain open. No merge or deployment.
