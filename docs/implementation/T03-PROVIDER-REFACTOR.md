# T03 — Provider refactor (2026-12-11)

Status: in_progress. Owner decision: Studio is provider-neutral; Zernio remains a supported adapter, not the product. Existing M0–M3 evidence remains historical; M4/M5 live gates remain open. No external publication or spend in this refactor.

## T03.1 — Credentials and settings UX
- [x] New Zernio connections use pasted API key, existing encrypted brand vault, explicit account mapping; no env selector/path; label optional. Existing explicit env connections remain readable for backwards compatibility.
- [ ] Add owner-level AI provider settings (not brand social connections), encrypted credentials, rotation/revoke/test; never return secret values. Migrate explicit legacy env settings only with owner action; deployment env may remain an operator bootstrap option.
- [ ] Verify UI, cancel/reset, empty key rejection, tenant isolation, existing Zernio mapping and revoke. No live post.

## T03.2 — Provider-neutral publishing (reopens M5 foundations before M5.5)
- [x] Introduce optional account discovery on ConnectorPort; generic connection service dispatches by method instead of Zernio type predicate.
- [ ] Add capability descriptors for account selection, platform/channel, media formats, scheduling and auth form; provider catalog drives UI. Move provider-specific metadata and validation into adapter. Profile IDs may not exist for all providers; evolve schema additively and regenerate contracts.
- [ ] Audit `packages/orchestration/src/execution.ts` (Zernio-specific media preparation and successful-publish verification), `zernio-media.ts`, `zernio-publish.ts`, `apps/api/src/app.ts`, contracts/api/openapi, dashboard connection and publishing routes. Implement generic preparation/preview and reconciliation hooks; retain old routes as compatibility wrappers where necessary.
- [ ] Keep provider + destination account bound to intent/approval; switching provider invalidates pending approval. Never switch on unknown outcome. Reuse existing migrations 0006/0007 and media checksum/expiry; additive migration for generic temporary media where needed.
- [ ] Prove adapter neutrality with fake second publishing adapter and tests; implement Postiz or direct adapter only after official contract, credentials, cost/permissions verified. Instagram/LinkedIn are channels, not provider IDs. Zernio remains first live path and ZIP manual fallback stays.
- [ ] Continue existing M5.5 reconciliation/LinkedIn gate; no fake capability verification.

## T03.3 — Model provider configuration (reopens M3.1)
- [x] Accept documented OpenRouter free router `openrouter/free` without enabling paid models. Source: https://openrouter.ai/openrouter/free/ checked 2026-12-11.
- [ ] Design additive workspace-scoped model connections, selected model IDs and role preferences; secret reference in vault; preserve RLS. Use migrations after 0007, repository, owner-only API + generated OpenAPI + Persian dashboard UI. Runtime settings per run; snapshot chosen provider/model and budget; API, Telegram and worker share resolution. Legacy ModelGateway remains fallback only when explicitly selected; do not silently produce template if selected provider fails.
- [ ] Implement local runner (Ollama native or compatible API) model discovery + health + generation. Local endpoint is host of API/worker, not browser; explicit allowlist for loopback/private trusted targets and Docker host/remote runner; reject redirects, metadata endpoints, arbitrary SSRF, DNS rebinding; no credentials on untrusted hosts. Mock + local opt-in proof.
- [ ] Implement cloud HTTP OpenRouter catalog, explicit free/paid model selection; optional OpenAI-compatible endpoints only with supported adapter and trusted URL policy. Keep default free_only; paid model cannot be used until explicit spending authorization, bounded quote/reservation, max tokens and actual cost/reconciliation. No paid calls in tests. Unknown cost fails closed in free-only unless trusted zero-cost evidence.
- [ ] Implement harness-assisted Codex using supported official integration (Codex SDK/exec/app-server or authorized sign-in integration). Official integration overview: https://developers.openai.com/blog/codex-as-a-platform ; sign-in example: https://developers.openai.com/cookbook/articles/sign-in-with-chatgpt (checked 2026-12-11). Verify usage/eligibility and content workflow before activation. Do not copy auth.json, scrape session or treat subscription as API key. Isolated runner, bounded output, no shell interpolation, no write/network/publish tools, timeouts and cancellation. If host unavailable: explicit waiting/error. Docker server must not assume desktop session available.
- [ ] Validate JSON schema/one repair, model identity, fallback policy, cost limits, redaction, tenant isolation, worker resolution, local/cloud/harness mocks and owner-approved live no-cost probes.

## Gates / handoff
Read AGENTS, CLAUDE, WORK-REPORT, PROGRESS, relevant READMEs and ADRs before each slice. Update report and status each time; regenerate contracts if schemas change. Run targeted tests first (ai, connector contract, m5 relevant acceptance); typecheck and contracts:check; build when UI changed. Run full suite before merge if shared changes warrant it. No unrelated agents or blanket security suite for UI-only slice. Evidence must distinguish mock vs live; tests were not run in this GitHub connector session. M6–M8 remain future phases; M8 deployment must include persistent vault, worker and optional separate local runner.

## Current handoff
Branch refactor/t03-provider-foundations, based on master 00c49c8. This first slice is untested; no live calls. Next: review diff, run checks locally, then implement AI settings migration/API/UI and generalize publishing preview/media. Do not mark T03 complete or merge until tests pass.
