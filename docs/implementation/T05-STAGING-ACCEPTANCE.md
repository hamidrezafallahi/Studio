# T05.2C.3 — Owner-authorized staging acceptance

Date: 2026-12-21. Status: **started / fail-closed preparation**. C.3 is **not passed**.

C.3 is the first owner-authorized dashboard/worker/MCP staging run: read discovery, draft after human approval, signed publish, public staging URL, receipt, no duplicate, no production. This slice prepares that run and refuses to start it without owner staging origin, credentials, Linux Docker, remaining C.2 proofs, and explicit publish authorization.

## What this is not

- Not C.1 synthetic Docker. `compose.t05.yml` stays read-only, publication disabled, no Studio worker/dashboard, host `luca-t05.example.invalid`. The real connector rejects `.invalid` / `.test` hosts.
- Not production. Production origins must be listed in `STUDIO_T05_C3_PRODUCTION_ORIGINS` and are rejected if used as the staging target.
- Not T05.2D. Generated website articles are Persian markdown (`عنوان: …`). MCP publish accepts only structured JSON `{slug, translations.fa/en}`.
- Not a live publish from this chat. No credentials, keys, or tokens belong in the repo, logs, or conversation.

## Remaining blockers before any staging write

1. T05.2C.2 remaining proofs: worker-only approval-key mount, Vault-backed connection/worker transport, host-level controlled egress.
2. Owner Linux Docker host. This Windows agent environment has no Docker.
3. Owner staging origin, dedicated OAuth client, Vault secret, approval public key on the staging site, and worker-only PEM mount.
4. Explicit owner authorization: `STUDIO_T05_C3_OWNER_AUTHORIZED=read` first; publish also needs `STUDIO_T05_C3_PUBLISH_AUTHORIZED=1`.
5. Structured article JSON saved as the approved content revision.

## Preflight

From Studio root, on the owner Linux staging host, after operator env is set outside the checkout:

```bash
node infra/docker/scripts/t05-c3-preflight.mjs
```

The command prints only fixed codes. Exit 0 means local operator config is complete **and** C.2 proofs were injected; the current CLI never injects those proofs, so it stays blocked until C.2 evidence exists. Default empty environment prints `T05 C3 PREFLIGHT BLOCKED`.

Required operator values (placeholders only):

| Variable | Purpose |
| --- | --- |
| `STUDIO_T05_C3_OWNER_AUTHORIZED` | `read` or `publish` |
| `STUDIO_T05_C3_PUBLISH_AUTHORIZED` | `1` only for an owner-authorized staging publish |
| `STUDIO_T05_C3_STAGING_ORIGIN` | Exact HTTPS staging origin |
| `STUDIO_T05_C3_PRODUCTION_ORIGINS` | Comma-separated production origins that must never be targeted |
| `STUDIO_T05_C3_CONNECTION_ID` / `WORKSPACE_ID` / `BRAND_ID` / `CLIENT_ID` | Exact connection binding |
| `STUDIO_CONTENT_MCP_ORIGINS` | Must include the staging origin |
| `STUDIO_CONTENT_MCP_DESTINATIONS` | Operator destination map for that connection |
| `STUDIO_CONTENT_APPROVAL_AUTHORITIES` | Publish only; worker path `/run/secrets/studio_approval_<uuid>.pem` |
| `STUDIO_T05_C3_ARTICLE_JSON` | Publish only; exact approved JSON revision |

Do not put client secrets, PEMs, or Vault material in these variables.

## Owner acceptance sequence (after preflight can pass)

1. Read discovery: dashboard connection probe / `content_health` on the staging origin. Health is not publish proof.
2. Save a structured article JSON revision in the dashboard. Human-approve that exact hash.
3. Worker creates a draft, then signed publish. Confirm one public staging URL and one receipt.
4. Repeat the same intent/key: no second publication.
5. Confirm production origin was unused and publishing on the production site stayed off.

Stop on unknown receipts. Reconcile; never blind-resend.

## CI

T05 Docker, cross-runtime, content-v2 and C.3 preflight workflows now run on `master` (and pull requests to `master`). They are no longer gated on closed PR #4. Historical security-baseline reproduction is `workflow_dispatch` only. Passing preflight CI is not C.3 acceptance.

Next after this preparation: owner C.2 remaining proofs on Linux Docker, then owner-authorized C.3 read, then a separately authorized staging publish. T05.ARCH.2D, T05.2D and T05.3 stay pending. IR-SC01 and T04.2H stay open.
