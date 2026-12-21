# T04.3 private registry publication (owner only)
No PR or merge automatically publishes. The offline contract workflow uses synthetic inputs and no registry credentials. This tool runs only on a trusted isolated unprivileged Linux release machine, not on the destination server, not from an unreviewed PR. The owner selects the private Docker Hub namespace and repository named studio, reviews distribution licensing, confirms exclusive writer or tag immutability, and supplies independently authenticated hashes of exact private risk approvals, request, and separate short-lived publication authorization. Do not commit any authorization, token, or credentials. A hash/approved_by field is not an identity signature; the owner-controlled runner and independent authenticated channel are the trust boundary.

Prepare private directories (mode 0700), private files (0600), absolute canonical paths. Retain the exact OCI tar and corresponding evidence from CI 48873476926 per role before expiration. Verify API ZIP hashes and descriptor pins from trusted logs. Node 26, Docker Engine 29 local containerd store (manifest IDs), verified Trivy 0.77.0 and trusted Skopeo are prerequisites. This is not a build workflow. Request schema is documented in docs/implementation/T04.3-REGISTRY.md; use actual tested checkout SHA rather than later docs-only PR SHA. Fresh scan uses a new private DB cache and no custom ignore file, reruns secret scan, fails on changed/new/fixed/unreviewed High/Critical findings. No application containers are started. For vendor advisories and controls, owner must confirm fresh review within 24h and prior approval still valid.

Run offline first (no Docker Hub access):
    node scripts/registry/registry-publish.mjs --check /private/request.json REQUEST_SHA256

Only after separately authorized publication, owner configures private Docker Hub repo and read/write PAT (no delete; never send token to chat), logs in interactively via skopeo login --authfile /private/auth.json docker.io and restricts file mode. Do not enable release if repository visibility, licensing, or exclusive writer/tag immutability is unverified. Authorization document (schema, not an actual authorization):
    format: 1
    request_sha256: exact approved request SHA-256
    approved_by: authenticated owner identity
    approved_at, expires_at, vendor_reviewed_at: UTC YYYY-MM-DDTHH:MM:SSZ; max 24h
    scope: PRIVATE_REGISTRY_ONLY_NO_DEPLOY
    private_repository_confirmed: true
    exclusive_writer_or_immutable_tags_confirmed: true
    license_review_confirmed: true
    isolated_runner_confirmed: true

    node scripts/registry/registry-publish.mjs --execute /private/request.json REQUEST_SHA256 /private/publication-authorization.json AUTHORIZATION_SHA256 /private/auth.json /private/new-release.json

No real approval is included. Preflight requires both approved candidates, exact OCI bytes and matching raw manifests, fresh vulnerability/secret scan, verified official PostgreSQL 18 amd64 digest, and valid independent publication authorization before writing any remote image. Existing tags with different digest abort; same digest can resume. Tag listing is not atomic; owner must enforce exclusive writer or immutable tags. Skopeo copy preserves digests, verifies remote by tag and digest; if a partial upload fails no release inventory is generated, no automatic delete. Never reuse inventory output path. Both verified remote images required. Independently approve inventory hash before pull/rollback; deployment remains a separate T04.2H/T04.4/T04.5 gate. Tool does not claim cryptographic signature/provenance, actual remote publication or successful pull. Fresh scan temporary files removed, private candidate archives retained. On error do not blindly retry; inspect on private runner.
