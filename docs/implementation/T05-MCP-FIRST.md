# T05.ARCH.2 — MCP-first content integration
Date: 2026-12-11. Decision: accepted by owner; implementation not started. Supersedes the REST-first integration direction in T05.ARCH / ADR-037 for NEW T05 site article publishing, not the existing security controls or historical evidence. Both companion PR #4 remain draft. No production authorization.

## Target architecture
Studio ActionIntent -> human hash-bound approval -> trusted worker -> typed MCP connector (programmatic client, no LLM in the execution path) -> site-owned protected MCP tools -> existing MediatR Content capabilities -> site DB/audit. Luca keeps the public catalog-only MCP pilot at /mcp separate from a proposed authenticated workload MCP route /mcp/service on the same host/application; exact route/SDK configuration confirmed in T05.ARCH.2A. No publish tool on anonymous transport. Each future site owns its MCP implementation and domain policies; no centralized privileged gateway required. Generic connector is a reusable typed client and approved contract/profile mapping, not unrestricted tool invocation or arbitrary endpoint configuration. MCP discovery is not authorization, verification or permission to execute a write.

Preserve ArticleCapabilityHandler, ArticleValidation, ArticleApprovalAuthority, ArticleIntegrationLink, existing migrations/ledger, strict HTML/quality, ownership, idempotency, external approval audit, and legacy activation denial. Preserve existing site UI/backend APIs, OAuth token/metadata endpoints and public catalog read path. Retire only /api/content/v2 integration REST transport (including temporary admin preview/approval routes after checking consumers and providing any required safe site-admin equivalent). No REST fallback for MCP intents or v1 downgrade. Existing unrelated CMS v1/Zernio/other providers remain untouched.

## Contract proposal (freeze in A)
Reuse content-article-v2 domain payload and receipt schema; distinct explicit MCP transport/profile version (candidate content-article-mcp-v1) to prevent silent transport changes. Strict structured input/output schemas, bounded JSON, explicit tool names; no arbitrary commands, caller-selected client ID, arbitrary media or CRUD.
| Tool | Scope | Semantics |
| --- | --- | --- |
| content_health | articles.read | Protocol/profile, authorized capabilities, author/publish readiness, approval mode/key ID; no write verification |
| create_article_draft | articles.draft.write | Existing validated draft input plus explicit draft idempotency key |
| publish_article | articles.publish | Existing revision/snapshot binding, article ID, explicit publish idempotency key and signed approval |
| get_operation_status | articles.read | Own operation key only; positive matching receipt or unknown/changed |
Client identity comes from validated service token, never tool arguments. Where an existing revision field repeats client_id, derive/check it against authenticated identity. Keys are stable across retries/transport and share ledger; no second publishing engine. Define typed application error envelope (e.g. validation, denial, conflict, not_found, uncertain); distinguish MCP isError, JSON-RPC errors, transport loss and application receipts. Tool success alone is not publication evidence. Missing/mismatched receipts, timeouts, 404/429/5xx after possible dispatch or lost responses remain unknown; reconcile, never blind resend. No SDK automatic re-invocation of side-effecting tools after ambiguous failure; verify auth-refresh retry behavior in tests. No session state used as identity.

## Security / compatibility gates
- Verify pinned official C# and TypeScript SDK versions, Streamable HTTP lifecycle, structured output, per-request authentication and per-tool authorization against real SDKs. Machine-to-machine OAuth client credentials is an explicit supported extension/profile, not universal client compatibility. Implement verified issuer/resource metadata, HTTPS, resource-specific audience validation, short-lived tokens, scopes, current client grant/revocation. Existing identity audience luca-content-api must be reviewed before resource binding; never weaken validation or accept tokens intended for another resource. No token passthrough. Personal user OAuth code+PKCE/consent is a separate later milestone.
- Separate protected route from anonymous catalog; default-off Development/Staging-only feature flag, no implicit tool/assembly discovery. Verify unauthorized initialize/list/call and wrong scope; prevent private data in listings/errors, bound body and rate limits. Readiness is not write proof.
- Preserve exact approved content/revision/destination/authority and human role/policy checks immediately before worker signature, RSA assertion expiry/replay/rotation/revocation marker. Bind MCP resource/profile into trusted destination metadata; review canonical signature audience/version together in both runtimes, no unsigned compatibility fallback. Private key read-only only in worker, OAuth secret in brand Vault, API metadata only; no key/log/prompt exposure. Allowlisted exact resource + issuer + public origins, DNS/TLS pinning, controlled egress, no redirect/private-address/SSRF bypass via discovery. Treat tool descriptions/results as untrusted data, no model-driven arbitrary tools.
- Keep existing REST implementation as temporary non-production migration baseline until MCP equivalent accepted, no new REST integrations. Do not remove historical migrations. Check for actual REST consumers and outstanding intents before removal; drain/reconcile unresolved REST work before explicit migration, never create a new key to hide ambiguity. If persisted config needs change, additive reviewed migration with rollback plan; no assumed schema change.
- Existing ImageSharp high advisory and independent security review remain unresolved production gates. Luca master pushes trigger VPS deployment; build exact feature-branch SHAs in isolated staging, no merge for testing. Coordinate T04.2 backup agent before shared Docker/config edits, preserve its branch and restore safety. No real credentials, production publication, deployment or spending authorized.

## Ordered work
| Phase | Deliverable | Gate |
| --- | --- | --- |
| T05.ARCH.2 | Owner decision + roadmap/handoff (this document) | Both PRs link same architecture |
| T05.ARCH.2A | Freeze shared MCP contract and implement Luca protected workload MCP tools over existing handlers | SDK wire tests, missing/wrong audience/scope, cross-client ownership, approval tamper/expiry/replay, concurrent writes; legacy public MCP and ordinary blogs regression; migration gates retained |
| T05.ARCH.2B | Studio reusable MCP connector/profile, dashboard explicit connection, worker uses typed tools only | Frozen dependency/lockfile policy; typecheck/contracts; real DB worker mock and SDK tests including no auto resend, policy/tenant/destination changes, revocation; no legacy fallback |
| T05.ARCH.2C | Cross-runtime C# server <-> TS client in isolated CI with disposable PG, actual MCP protocol and synthetic keys | Valid approval publishes once; invalid approval denied; lost response reconciled; signed byte compatibility; no live claim |
| T05.2C.1 | Isolated branch-built Docker staging (Luca + Studio, separate DBs/volumes/secrets) | Config validation, distinct project/network, no production data, no default active real jobs |
| T05.2C.2 | Controlled egress and worker-only key mount | Explicit issuer/resource host rules, TLS/DNS, no broad outbound, key readable only where required; backup/restore coordination |
| T05.2C.3 | Owner-authorized staging acceptance via dashboard/worker/MCP | Read discovery, draft after human approval, signed publish, public staging URL, receipt & no duplicate, no production |
| T05.ARCH.2D | Retire /api/content/v2 REST adapter and Studio REST v2 path for Luca integration | Inventory consumers/admin functions, drain ambiguous intents, MCP-only staging rerun, disabled/absent legacy routes, ordinary site APIs and unrelated CMS v1 unchanged |
| T05.2D | Structured LLM article editor/preview | Immutable approval revision and QA; no model signing |
| T05.3 | Roshak + 2bLanguage site-specific MCP profiles | Inspect actual schemas/identity, adapt mapping; independent staging per site |
| T05.4+ | Delegated human MCP and commerce | Separate consent, authorization, payment and release gates |

Merge only after independent security review, current CI, MCP-only staging and owner-approved safe release/deployment procedure. T04.2 remains independent. Phase labels preserve historical work; not a claim that implementation has occurred.

## Reference / compatibility research
Official TypeScript machine auth: https://ts.sdk.modelcontextprotocol.io/v2/clients/machine-auth ; server resource auth: https://ts.sdk.modelcontextprotocol.io/v2/serving/authorization ; C# transports: https://csharp.sdk.modelcontextprotocol.io/v2/concepts/transports/transports.html (reviewed 2026-12-11). These docs establish design feasibility, not tested pinned SDK compatibility. Verify package versions and actual wire behavior in A/B.

## Repository handoff
This repo owns the generic connector, worker, dashboard, T05 acceptance and T05-specific Docker override. Baseline 5d55f04: run 48803669377 21/21 targeted tests and typecheck/contracts passed, mock HTTP only. Companion Luca baseline fb4a044. Next after Luca contract freeze: T05.ARCH.2B.


### ARCH.2B.2 implementation status
Official TypeScript SDK and generated lock are on PR #4, explicit MCP connection selection and SDK wire/mock tests added; see [T05-MCP-CONNECTOR.md](T05-MCP-CONNECTOR.md). CI pending, cross-runtime ARCH.2C and all staging/release gates remain open. No REST fallback for MCP, no merge.


### T05.ARCH.2B.2 — CI gate passed (2026-12-11)
Implementation f37c530bc0c81d21e2b116cdd0ed089481916153; [CI run 48815726345](https://github.com/hamidrezafallahi/Studio/actions/runs/48815726345), job 150090774048: frozen install, typecheck, contracts check, 30 connector tests and 2 actual Studio PostgreSQL worker acceptance tests passed; 32/32, zero failed/cancelled/skipped. Official TS SDK on guarded mock HTTP, not actual Luca wire; the REST test is an independent legacy regression, not fallback. Dashboard selection typechecked; browser interaction and independent security review not yet performed. ARCH.2B.2 scoped implementation/CI gate passed; ARCH.2C ready to start but not passed. See [cross-runtime acceptance plan](T05-MCP-CROSS-RUNTIME.md). No merge, production, Docker, external publish or T04.2 changes.


### T05.2C.3 — fail-closed preparation started (2026-12-21)
Master-only development. C.3 owner staging acceptance is started as preparation only: fail-closed preflight, runbook, dashboard hint for structured article JSON, and T05 CI retargeted from closed PR #4 to `master`. C.3 is not passed. No staging origin, credentials, Linux Docker acceptance, remaining C.2 worker-key/egress proofs, or owner publish authorization are present in this environment. See [T05-STAGING-ACCEPTANCE.md](T05-STAGING-ACCEPTANCE.md). No production publish.
