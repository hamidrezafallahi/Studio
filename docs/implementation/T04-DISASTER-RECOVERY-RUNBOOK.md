# T04.2G Disaster Recovery Runbook — authoritative, isolated Linux staging only

Date: 2026-12-11. Branch infra/t04.2-backup-restore, draft PR #5. This runbook supersedes earlier T04.2B–F CLI examples. Historical CI evidence remains in evidence/T04/backup-restore-ci.md and git history. No production authorization. No cutover/activation procedure exists here.

## 1. Acceptance states and boundaries

- BACKUP_COMPLETED means capture finished and the encrypted bundle has its durable COMPLETE marker. Capture verifies structure, referenced asset bytes, database fence, and quiescence. It is not proof of restoration, original key recovery, or absence of duplicate external actions.
- RECOVERY_IN_PROGRESS means an isolated recovery namespace may exist; do not attach Studio.
- RESTORE_VERIFIED means structural recovery checks passed: trusted inventory, both streaming checks, reviewed migration schema/ACL/ownership/roles/RLS, scoped asset references and extracted file hashes/lengths. The recovery output explicitly states operational_acceptance:false, vault_key_check:NOT_PERFORMED and publication_reconciliation:NOT_PERFORMED. Recovery stays quarantined.
- QUARANTINED_FAILED / QUARANTINE_STOP_FAILED mean failure. Stop verification may be incomplete; do not assume successful containment. QUARANTINED_STOPPED records stop-only incident handling without deleting volumes. The private journal preserves structural verification separately from stop state.
- Independent re-review, owner authorization and native Linux acceptance remain mandatory. No automatic replay, application resume, publication, worker or Telegram poller. No production data or keys in CI.

## 2. Linux acceptance — first synthetic drill

Confirm exact reviewed commit, clean checkout, Linux local Docker Engine, no DOCKER_HOST/DOCKER_CONTEXT override, Node 26.4.0 and native age/age-keygen (tested 1.2.1), known PostgreSQL 18 image available locally, adequate host and Docker volume space. CI pins ubuntu-26.04, action commit SHAs, age=1.2.1-1build1 and the PostgreSQL digest in the integration script. Hosted runner image/kernel/apt mirror can still change; unavailable pins fail closed. Owner mode does not pull/tag images; install/pull only with separate authorization. Full Windows drill is optional and operational scripts intentionally require Linux; prior Windows smoke 9/10 (symlink fixture EPERM).

From trusted reviewed checkout, with independent review and explicit owner approval for the synthetic drill:

    node --test infra/docker/scripts/backup-manifest.test.mjs infra/docker/scripts/backup-encrypted.test.mjs infra/docker/scripts/backup-verify.test.mjs infra/docker/scripts/backup-remediation.test.mjs
    STUDIO_T04_DISPOSABLE_DRILL=1 node --test infra/docker/scripts/backup-capture.integration.mjs

Only new random disposable namespaces, synthetic keys/data and no app processes. Owner mode retains its generated volumes; stops only test-owned containers; cleans only synthetic temporary workspace. CI may remove uniquely created CI-only artifacts. No Compose up/down/rebuild, volume prune or changes to existing studio-t04. Record test output, timing, namespace names, exact commit, OS/Docker/age versions and image digests; never log secret material. If failed, preserve quarantine and stop acceptance.

## 3. Operational Gate OG-01 — exclusive maintenance and scope

Actual data backup requires separate owner authorization and independent review. Explicitly stop ingress/dashboard, API, worker/Telegram poller, migrations, other scripts and operators; drain and reconcile in-flight effects. Keep DB running. Do not start writers or allow concurrent Docker/host administrators until capture returns and fence is released. Confirm source is reviewed schema 0007, expected project studio-t04, ordinary local Docker volumes (no bind/driver options), expected image IDs and actual runtime commit. Retain independently verified registry digest/image archive, release/migration checksums and dependency provenance. Source commit in capture is operator-declared, not automatic attestation.

Tool checks stopped clean services/lifecycle, mounts and other DB sessions/prepared transactions; it holds transaction SHARE locks on all discovered public/app tables plus an advisory transaction lock and passes its exported snapshot to pg_dump. It verifies all known schema 0007 DB asset references and their exact content-addressed paths, hashes and sizes, and compares a second raw archive scan before COMPLETE. This is a strong DB write fence under the reviewed schema and exclusive maintenance; it is not a host filesystem snapshot, admission firewall, or protection against a hostile Docker administrator, same-UID process, privileged DDL or direct host writes. Stop if that operational exclusivity cannot be assured. Later migration schemas require independent review of the reference contract before use. Orphan assets counted, never automatically deleted.

## 4. Operational Gate OG-02 — approved Recipient, inventory and key custody

Owner/security custodian approves an exact native age public recipient and SHA-256 of its exact UTF-8 bytes with no newline, e.g. printf '%s' "$AGE_RECIPIENT" | sha256sum. Record the approved fingerprint through a separate authenticated channel, non-secret custody ID, approving person/date, permitted source and rotation/revocation policy. Never derive the trusted fingerprint from an untrusted bundle. Keep native age private identity in independent offline custody; backup host only needs the public recipient. Recovery key access requires explicit authorization and operator-owned private identity file, no group/other access or links. age-keygen -y derives the recipient from the loaded key; it must match the independent approved fingerprint. No second plaintext identity file, argv or env key contents; best-effort buffer zeroization, not secure erase. Protect host/process, swap/core dumps and access to private key.

Keep original Vault master_key separately, exact bytes, independently protected; never regenerate or print it. Preserve matching secure references for provider/env credentials and deployment configuration, not key values. T05 signing keys outside scope; coordinate owner. Test key retrieval/revocation, loss recovery and rotation before acceptance. Keep old authorized key versions while corresponding backups are retained; re-encryption/retirement only after verified migration and owner approval.

Use separate private operator-owned directories mode 0700 or tighter outside checkout and Studio secrets for encrypted backups and recovery workspace. Independent access-controlled/off-host inventory is separate from bundle and workspace. Actual authenticated owner approval and trusted digest distribution are operational requirements; bare SHA-256 or age public-key encryption does not authenticate the sender.

## 5. Capture and trusted inventory — only after OG-01/02 authorization

Current command signature (placeholders, not a command to run now):

    node infra/docker/scripts/backup-staging.mjs PROJECT BACKUP_ROOT AGE_RECIPIENT APPROVED_RECIPIENT_SHA256 CUSTODY_ID SOURCE_COMMIT --maintenance-confirmed

The script does not stop or start Studio. It validates recipient fingerprint, checks source and space, holds fence, encrypts DB/assets/manifest directly with age and writes COMPLETE only after checks. No plaintext dump at rest. Defaults: 8 GiB per plaintext payload; ciphertext limit adds 32 MiB; 256 MiB filesystem reserve; conservative source estimate (DB + apparent assets + 128 MiB overhead), 15-minute operation/stream deadline, bounded Docker commands. Asset row query has 1 MiB output cap and at most 20,000 rows, USTAR entry cap 200,000. Fail closed if larger; do not change limits ad hoc. Storage/quota/inode/WAL/index headroom and concurrent disk consumption still need owner sizing; capacity check is not disk reservation.

Output JSON status BACKUP_COMPLETED, directory, inventory_candidate and inventory_candidate_sha256. Candidate is not an approval. Review candidate record in trusted administrative process, preserve version, backup_id, manifest_sha256, source_commit, schema_version, recipient_sha256, custody_id, state and exact file_bytes for all four bundle files. Store record JSON and canonical digest separately in authenticated inventory (canonical field order defined in backup-trust.mjs, digest of UTF-8 compact JSON; do not use raw pretty-file SHA). Preserve image/release inventory, timestamps, RPO, copy locations and owner approval separately. Record the approved inventory digest independently; encrypted off-host copy and independent key custody required. Never trust a pin delivered only with received backup. No automatic deletion.

## 6. Recovery — only on separate approved Linux recovery host

Verify trusted inventory record, approved recipient fingerprint and exact local captured PostgreSQL image ID with independent release/image digest provenance; no mutable tag fallback. Use private workspace and original native age identity from custody. Check adequate snapshot space (all encrypted file sizes + reserve) and Docker target volume headroom (2 x captured DB size plus 2 x asset archive size, plus reserve on each filesystem). Actual RPO/RTO and available space are owner gates.

    node infra/docker/scripts/backup-restore-disposable.mjs BUNDLE IDENTITY WORKSPACE_ROOT TRUSTED_INVENTORY INVENTORY_SHA256 APPROVED_RECIPIENT_SHA256 --disposable-only

Inventory file is private regular file and its canonical digest and recipient fingerprint are supplied from separately authenticated owner approval. Linux O_NOFOLLOW/O_NONBLOCK, directory descriptors and stable file descriptors with fstat checks; manifest hash is checked on the same descriptor inherited by age. Encrypted snapshot is private and bounded; no plaintext DB dump or identity copy. Trusted pin still required; malicious same-UID/host admin outside threat boundary. Both decrypt passes verify hashes/lengths and structure.

Creates random fresh volumes/namespace and durable private recovery journal before Docker resources. PG network none, no ports, restart no; app and migrator NOLOGIN. Temporary non-superuser import role, dropped before acceptance, only schema owner privileges; admin password temporary and removed after init. Reference schema built from reviewed local migration checksums in an isolated temporary database, schema-only dump compared (ownership, ACL, RLS policy, functions, constraints and triggers), database ACL and role/membership verified. All current schema asset rows, content_revisions.asset_ids, parent refs and Zernio ID/version/checksum checked; restored volume re-read for hash, size, UID/GID, mode and links. Orphans reported, not deleted. If success, RESTORE_VERIFIED is structural only; journal/return status remain quarantined. No app, Worker, API, dashboard, Telegram, egress or cutover. Never enable roles or attach Studio.

## 7. Crash / failure / incident handling

SIGINT/SIGTERM cancellation propagates to capture/import streams and bounded operations; normal failures remove own incomplete output and stop only labelled recovery resources, retain all volumes/journal. Source fence rollback on session end and idle transaction timeout (16 minutes); exact tagged backup/fence backend cleanup best effort. A hard kill or host loss can leave incomplete ciphertext directories, orphan read-only labelled capture helper, session or recovery resources and temporary password path. Incomplete backup without COMPLETE is never eligible; even COMPLETE requires trusted inventory. Do not delete unknown directories/volumes or restart app. Confirm no capture/recovery process active; inspect Docker labels, source session activity and exact fence backend identity with authorized operator. If needed, stop only own studio.capture.id helper and terminate only exact verified backup/fence backend; never terminate arbitrary sessions. If state uncertain, remain in maintenance and escalate.

For interrupted recovery, after confirming no live recovery process and verifying private journal and namespace, use explicit stop-only command:

    node infra/docker/scripts/backup-restore-disposable.mjs --stop-interrupted WORKSPACE_ROOT RECOVERY_PROJECT

It checks journal, exact recovery label/name, network none and restart policy, stops those containers only, verifies none running, records stop state, retains volumes. If unexpected resources or stop fails, manual incident gate; never infer containment from a failed check. Inspect stale project-specific disposable password files/private encrypted snapshots with authorized operator; clean only confirmed test/recovery-owned files after stop. Do not delete volume, source key or production data. Do not rerun or resume same target; start a new approved disposable recovery.

## 8. Owner real-data acceptance and future cutover — separate authorization

After synthetic Linux test and independent reviewer approval, separately authorize a private real-data drill. Retrieve original Vault master key under custody to verify representative authorized Vault record offline, never expose plaintext. Confirm every supported reference and migration checksum, image provenance and capacity; record privacy-preserving evidence and measured RPO/RTO. Structural RESTORE_VERIFIED is not operational acceptance. Retain quarantine and roles NOLOGIN.

A restored backup may predate external publication or message. Restored idempotency records alone cannot prove absence of duplicate effects. Before any separately approved production cutover, reconcile each pending/unknown/possibly dispatched action and post-backup side effect against authoritative destination receipts; compare approval/policy/revision freshness, expired leases, external IDs and provider keys; quarantine ambiguous records and revoke/reissue approvals where appropriate. Reconcile Telegram update offsets/seen updates, revoke or re-pair token as needed; one active poller only. Review T05 signing/egress with its owner; no bypass of approval or direct destination write. Establish new runtime secrets and verify source no longer runs; only separately reviewed explicit owner-approved release procedure may resume. No automatic replay.

## 9. Retention and metrics — proposal, not enabled

Proposed 7 daily, 4 weekly, 6 monthly, >=1 off-host encrypted copy; retain last successful restore-tested backup and matching key versions. No automatic deletion. Owner approves retention, storage cost, availability, custody/rotation/revocation, target RPO/RTO. Measure capture start/end, latest consistent timestamp and gap since last verified backup, restore start/end plus verification/reconciliation/cutover time. CI timings are synthetic only. No PR merge, Docker Hub release or production deployment authorized by this task.
