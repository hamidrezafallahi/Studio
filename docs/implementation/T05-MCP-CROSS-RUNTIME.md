# T05.ARCH.2C — cross-runtime acceptance plan
Date: 2026-12-11. Status: ready to start; not executed. This is CI acceptance, not live/staging or release authorization.

## Inputs and boundaries
- Luca PR #4 exact code ee1b9183c133d72f1b189411ec43bff3d61c4562 (73 scoped tests); authoritative .docs/T05-MCP-WORKLOAD-CONTRACT.md. Studio PR #4 exact tested code f37c530bc0c81d21e2b116cdd0ed089481916153 (32 scoped tests, run 48815726345).
- Use official C# ModelContextProtocol.AspNetCore 2.4.1 and TypeScript @modelcontextprotocol/client 2.4.0 with committed frozen lock and release-age policy. Record exact checked-out SHAs and CI versions. Private companion checkout requires explicitly authorized least-privilege read access; do not broaden default token or expose credentials to untrusted PRs. If unavailable, block cross-runtime CI and document the missing authorization.
- Build/run both branches in isolated CI, not master and not a production deploy workflow. Actual C# application transport, OpenIddict and ArticleCapabilityHandler, actual Studio worker and disposable PostgreSQL databases; synthetic dedicated confidential client, RSA keypair, author, tenant, intent and approved revision. No fake article-handler response or real accounts. Keep secrets ephemeral and redacted. Use a CI-only guarded transport fixture for isolated test routing/TLS if needed, outside production composition; no public-IP/allowlist/HTTPS bypass or insecure default in runtime. Verify network policy independently and retain existing security regression tests. No Docker/T04.2 changes in this gate.

## Required assertions
1. Exact HTTPS issuer/resource metadata, client_credentials token with dedicated resource/audience, MCP 2025-11-25 handshake, actual C# tool discovery and structured schema accepted by the TS connector; no anonymous/service mix, no arbitrary tool or REST fallback.
2. Health is read-only. Missing/wrong resource, client, scope, expired or revoked grant, wrong key and disabled flags fail closed. Verify legacy audience/signature cannot cross profiles.
3. Persist immutable approved revision and signed approval through actual Studio worker. Draft and publish with stable separate keys; compare canonical signed bytes with C# verifier. Actual article row, ledger, receipt, URL/identity and approval binding match; publication occurs once.
4. Wrong/expired/mutated approval or changed policy/tenant/destination/revision cannot publish; verify no side effects in actual DB. Preserve migration and public MCP/ordinary blog regression.
5. Interrupt response after actual committed write using isolated fixture. Original operation stays unknown, reconcile only via get_operation_status with original binding; 404 or ambiguous response does not trigger a write resend. Confirm exact matching receipt and one article/publication. Record request counters, DB assertions, redacted logs and CI results.
6. Verify no fallback calls to /api/content/v2 or legacy CMS on the MCP profile; no auto resend on challenge, reconnect or timeout. Retain existing frozen CI, dependency checks and SDK mock tests.

## Exit criteria
Both PRs remain draft. CI green on exact tested code, no skipped required acceptance, evidence committed to progress/work-report. Resolve actual schema/transport incompatibilities without weakening either side. Independent security review, controlled egress/key mounts, isolated staging TLS/Docker, owner-authorized live staging test and ARCH.2D REST retirement remain separate gates. Never merge Luca master as part of this phase (auto-deploys production).
