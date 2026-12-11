# T05.2C.2 — Key custody and controlled egress

Status: first implementation slice, CI pending. No operational activation.

## Authority and network boundary

Existing MCP profile, server-side ActionIntent, approval-v2 signature, receipt commitment and Vault remain mandatory. Server composition requires both STUDIO_CONTENT_MCP_ORIGINS and STUDIO_CONTENT_MCP_DESTINATIONS. Register an explicit connection (initial probe fails closed until operator policy is added), then provision an exact destination; restart API/worker with the same operator metadata and re-test the connection. Example (placeholders, not actual credentials):

```json
{
  "<connection-uuid>": {
    "workspace_id": "<workspace-uuid>",
    "brand_id": "<brand-uuid>",
    "origin": "https://cms.example.com",
    "client_id": "studio_brand_client",
    "resource": "https://cms.example.com/mcp/service",
    "route": "fixed_private",
    "address": "172.18.0.5"
  }
}
```

For public mode set route to public and omit address. Existing public pinned DNS transport rejects private/loopback/link-local/CGNAT/IPv6/mixed answers; unchanged. Fixed private mode is a separate operator-trusted transport, not a bypass for tenant URLs. It uses only an explicit RFC1918 address, with original HTTPS hostname and connection-specific CA at /run/secrets/studio_mcp_ca_<connection-uuid>.pem; four exact endpoints/methods, bounded response, no DNS, redirects, proxy or fallback. Do not mount broad trust stores or use NODE_TLS_REJECT_UNAUTHORIZED=0. No user-controlled CA/address/URL paths. Host/Docker network policy must separately restrict API/worker to the intended destination IP and port plus required internal DB; no general internet default for this staging slice. Application guard is not a host firewall, nor protection against a compromised deployment operator or arbitrary code execution. No networking change to original Docker compose or production; use a separately owner-approved dedicated network, no published port, no DB/metadata service reachable from the destination network. Real worker network/firewall verification remains open.

## Approval signing key

Use distinct RSA key per dedicated client/connection, separate from OAuth, Vault master and TLS. Generate outside the repo in a NEW private operator directory (0700), with umask 077; openssl genpkey -algorithm RSA -pkeyopt rsa_keygen_bits:3072 -out approval.pem; openssl pkey -in approval.pem -pubout -out approval-public.pem; chmod 0400 approval.pem. Never emit private key to stdout/log or pass it as CLI argument. Mount individual private PEM as read-only /run/secrets/studio_approval_<connection-uuid>.pem **only in worker**, owned by actual worker UID, mode 0400; private host parent mode 0700. Do not use shared 0444 mode for approval keys; rootless Docker UID mapping must be checked. API receives authority metadata but no key mount. Authority map continues to bind connection, exact origin/resource/client/public_origin/key_id/private_key_path. Provision public PEM and matching key ID on Luca via operator configuration; no remote key lookup. Missing key/path/permissions/symlink/oversize fails closed. Never place signing PEM in Vault, UI, DB, image or repo. Node clears temporary PEM buffer, not a guarantee of process-memory erasure. Server key custody Linux only; local tests retain their existing key path behavior. API and worker share existing Vault master for tenant-secret management; no claim of per-process separation of all OAuth credentials.

## Rotation and revocation

Use existing owner connection workflow to seal new OAuth secret in tenant-bound Vault, not plaintext env or model. Prefer new dedicated client ID and connection for rotation to avoid ambiguous old approvals. Stop scheduling and pause affected brand; drain in-flight jobs, reconcile unknown receipts using old identity if available, retain unresolved items for manual review (no replay). Use Luca operator CLI --t05-service-client=rotate or revoke with supported configuration and secret via protected environment; rotate revokes old tokens, revoke clears permissions and revokes tokens while retaining client record. Never use dashboard local revoke alone as proof of remote revoke; revoke both ends, remove operator destination/authority grant, disable publishing, remove worker mount and securely retain/destroy according to custody policy. For approval rotation generate new key and key ID, provision new public key, replace worker mount and authority metadata together while drained; old approval bindings are invalidated by key_id/secret_ref change. Re-test read/health, require new human approval for changed binding, never infer old publication. For TLS/CA rotation drain, replace cert/CA and exact route metadata, restart and verify hostname/TLS; no temporary disable. Existing Vault.rewrap supports multiple KEK versions but runtime currently constructs a single-version Vault; full KEK rotation and original-key restore proof remain separate open operational tasks. No real secret or operational action executed here.

## Evidence and limits

T05.2C.1 passed CI 48872315421 at Studio 9294f77 and Luca 954bdc7. New tests cover deployment binding, private range and request denial, file ownership/mode/symlink/size. Synthetic Docker probe exercises same fixed transport primitive for TLS metadata, reader OAuth and read-only MCP. The probe resolves only the known fixture alias once to simulate the operator-pinned address; runtime route never resolves DNS. No worker signing or Vault-to-worker private-route test yet, no rotation/revoke live test, no production deployment or real publication. Check exact CI before marking this slice verified. T05.2C.2 stays open until applicable remaining staged proof; IR-SC01 and all T04.2H gates stay open. No legacy REST removal before MCP acceptance.


## T05.2C.2 — focused TypeScript compatibility fix (2026-12-11 UTC)
Studio fc3f57ba99fb035bf6db43b387f5f5d8d0a7b7d0, Luca 954bdc79f9a82420df64babbb9ec9d76dc887c9b, PR #4 both draft/mergeable, bases unchanged. [CI 48874735321](https://github.com/hamidrezafallahi/Studio/actions/runs/48874735321) job 150300316422 and [CI 48874735269](https://github.com/hamidrezafallahi/Studio/actions/runs/48874735269) job 150300316034 failed at typecheck, identical TS2353 v2-transport.ts(31,69): autoSelectFamily not in https RequestOptions. No runtime tests reached in either. Backup 48874735284 and security baseline 48874735299 passed; isolated Docker run 48874735278 was in progress at inspection. Remove only redundant autoSelectFamily property, retain family:4 and exact pinned lookup, no redirects/proxy/pooling, TLS validation unchanged. Node net documentation explicitly states autoSelectFamily is ignored when family is not 0 (https://nodejs.org/api/net.html#socketconnectoptions-connectlistener). No type cast, suppression or dependency update. No unrelated manual reruns. New CI pending, T05.2C.2 remains open; worker mount, Vault-to-connector private route and rotation/revoke/network enforcement proof still required. IR-SC01 and T04.2H open. No merge, production or real publish.
