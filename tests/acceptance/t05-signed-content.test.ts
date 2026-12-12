/** Real disposable Studio DB/worker + injected remote HTTP; never a live site. */
import assert from 'node:assert/strict';
import { generateKeyPairSync, randomUUID, verify, constants } from 'node:crypto';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { it } from 'node:test';
import { contentRepo } from '@studio/data';
import { hashContentRevision } from '@studio/domain';
import { articleApprovalMessage, CONTENT_PROTOCOL, CONTENT_MCP_PROFILE, type CmsFetch, createSdkContentMcpSession } from '../../packages/connectors/cms/src/index.ts';
import type { ArticlePublishBinding, SignedArticleApproval } from '@studio/contracts';
import { createHarness, newKey } from '../support/harness.ts';

for (const { mcp, crash } of [{ mcp: false, crash: false }, { mcp: true, crash: false }, { mcp: true, crash: true }])
it('T05 signed publication (' + (mcp ? 'official MCP SDK + mock HTTP' : 'REST') + (crash ? ', worker crash' : '') + ') requires actual approval, rechecks policy, and reconciles without resending', async () => {
  const origin = 'https://t05.example.invalid', clientId = 'studio-test', keyId = 'fixture-key';
  const resource = origin + '/mcp/service', issuer = origin + '/api/service-identity/';
  const keys = generateKeyPairSync('rsa', { modulusLength: 2048 });
  const dir = await mkdtemp(join(tmpdir(), 't05-approval-test-'));
  const keyPath = join(dir, 'test-private.pem');
  await writeFile(keyPath, keys.privateKey.export({ type: 'pkcs8', format: 'pem' }), { mode: 0o600 });
  const oldOrigins = process.env['STUDIO_CONTENT_V2_ORIGINS'];
  const oldMcpOrigins = process.env['STUDIO_CONTENT_MCP_ORIGINS'];
  const oldAuthorities = process.env['STUDIO_CONTENT_APPROVAL_AUTHORITIES'];
  process.env['STUDIO_CONTENT_V2_ORIGINS'] = origin;
  process.env['STUDIO_CONTENT_MCP_ORIGINS'] = origin;
  delete process.env['STUDIO_CONTENT_APPROVAL_AUTHORITIES'];
  const drafts = new Map<string, Record<string, unknown>>();
  const publications = new Map<string, Record<string, unknown>>();
  let tokenScopes: string[] = [], draftCalls = 0, publishCalls = 0, loseResponse = false, hideReceipt = false, contradictReceipt = false;
  let beforeDraftResponse: (() => Promise<void>) | undefined;
  const fetch: CmsFetch = async (raw, init) => {
    const url = new URL(raw);
    assert.equal(url.origin, origin);
    assert.equal(init.redirect, 'error');
    if (url.pathname === '/api/service-identity/token') {
      const form = new URLSearchParams(String(init.body));
      assert.equal(form.get('client_secret'), 'fixture-secret');
      assert.equal(form.get('client_id'), clientId);
      assert.equal(form.get('resource'), mcp ? resource : null);
      tokenScopes = String(form.get('scope')).split(' ');
      return Response.json({ access_token: 'fixture-token', token_type: 'Bearer', expires_in: 300 });
    }
    assert.equal(new Headers(init.headers).get('authorization'), 'Bearer fixture-token');
    if (url.pathname === '/api/service-identity/me')
      return Response.json({ client_id: clientId, audience: 'luca-content-api', scopes: tokenScopes });
    if (url.pathname === '/api/content/v2/health')
      return Response.json({ ok: true, protocol: CONTENT_PROTOCOL, site_label: 'mock',
        scopes: tokenScopes, draft_configured: true, media_supported: false, approval_mode: 'signed_v1',
        approval_key_id: keyId, publish_enabled: true });
    const key = new Headers(init.headers).get('idempotency-key') ?? '';
    if (url.pathname === '/api/content/v2/articles') {
      draftCalls++;
      const body = JSON.parse(String(init.body));
      assert.equal(body.status, 'draft');
      assert.match(key, /^draft-[a-f0-9]{64}$/);
      if (!drafts.has(key)) drafts.set(key, { id: String(drafts.size + 1), client_id: clientId,
        protocol: CONTENT_PROTOCOL, status: 'draft', draft_key: key, publish_key: null, published_at: null,
        url: null, content_id: body.content_id, revision: body.revision, intent_id: body.intent_id,
        content_hash: body.content_hash, snapshot_hash: 'b'.repeat(64), draft_version: '12345678901234567', slug: body.slug });
      await beforeDraftResponse?.();
      return Response.json(drafts.get(key));
    }
    const match = /^\/api\/content\/v2\/articles\/(\d+)\/publish$/.exec(url.pathname);
    if (match) {
      publishCalls++;
      assert.match(key, /^publish-[a-f0-9]{64}$/);
      const body = JSON.parse(String(init.body)) as Record<string, unknown>;
      const draft = [...drafts.values()].find(d => d['id'] === match[1]);
      assert.ok(draft);
      const approval = body['approval'] as SignedArticleApproval;
      const binding: ArticlePublishBinding = {
        origin, ...(mcp ? { resource, public_url: origin + '/fa/blog/' + String(draft['slug']) } : {}), client_id: clientId, article_id: String(draft['id']), content_id: String(draft['content_id']),
        revision: Number(draft['revision']), intent_id: String(draft['intent_id']), content_hash: String(draft['content_hash']),
        snapshot_hash: String(draft['snapshot_hash']), draft_key: String(draft['draft_key']), publish_key: key,
        draft_version: String(draft['draft_version']), key_id: keyId,
      };
      assert.equal(body['content_hash'], binding.content_hash);
      assert.equal(body['snapshot_hash'], binding.snapshot_hash);
      assert.equal(approval.key_id, keyId);
      assert.ok(approval.expires_at > approval.issued_at && approval.expires_at - approval.issued_at <= 90);
      assert.ok(verify('sha256', articleApprovalMessage(binding, approval),
        { key: keys.publicKey, padding: constants.RSA_PKCS1_PADDING }, Buffer.from(approval.signature, 'base64')));
      assert.equal(verify('sha256', articleApprovalMessage({ ...binding, ...(mcp ? { resource: 'https://other.invalid/mcp/service' } : { origin: 'https://other.invalid' }) }, approval),
        keys.publicKey, Buffer.from(approval.signature, 'base64')), false);
      const receipt = { ...draft, status: 'published', publish_key: key, external_approval_id: approval.approval_id,
        published_at: new Date().toISOString(), url: origin + '/fa/blog/' + String(draft['slug']) };
      publications.set(key, receipt);
      if (loseResponse) throw new Error('test lost response after commit');
      return Response.json(receipt);
    }
    const operation = url.pathname.split('/').pop()!;
    return !hideReceipt && publications.has(operation) ? Response.json(contradictReceipt ? { ...publications.get(operation), external_approval_id: 'wrong-approval' } : publications.get(operation)) : Response.json({}, { status: 404 });
  };
  // The actual SDK uses the narrow HTTP seam; only the fake application inside
  // this test shares the existing REST handler fixture. No remote REST or /me.
  const mcpFetch: CmsFetch = async (raw, init) => {
    const path = new URL(raw).pathname;
    assert.equal(new URL(raw).origin, origin);
    if (path === '/.well-known/oauth-protected-resource/mcp/service')
      return Response.json({ resource, authorization_servers: [issuer], bearer_methods_supported: ['header'] });
    if (path === '/.well-known/oauth-authorization-server/api/service-identity/')
      return Response.json({ issuer, token_endpoint: issuer + 'token', grant_types_supported: ['client_credentials'] });
    if (path === '/api/service-identity/token') return fetch(raw, init);
    assert.equal(path, '/mcp/service');
    assert.equal(init.method, 'POST');
    assert.equal(new Headers(init.headers).get('authorization'), 'Bearer fixture-token');
    const rpc = JSON.parse(String(init.body));
    const reply = (result: unknown) => Response.json({ jsonrpc: '2.0', id: rpc.id, result });
    if (rpc.method === 'initialize') {
      assert.equal(rpc.params.protocolVersion, '2025-11-25');
      return reply({ protocolVersion: '2025-11-25', capabilities: { tools: {} }, serverInfo: { name: 'fixture', version: '1' } });
    }
    if (rpc.method === 'notifications/initialized') return new Response(null, { status: 202 });
    if (rpc.method === 'tools/list') {
      const fields: Record<string, string[]> = {
        content_health: [], create_article_draft: ['idempotency_key', 'input'], get_operation_status: ['operation_key'],
        ...(tokenScopes.includes('articles.publish') ? { publish_article: ['idempotency_key', 'article_id', 'input'] } : {}),
      };
      return reply({ tools: Object.entries(fields).map(([name, keys]) => ({ name,
        inputSchema: { type: 'object', properties: keys.length ? {
          request: { type: 'object', properties: Object.fromEntries(keys.map(k => [k, {}])) },
        } : {} }, outputSchema: { type: 'object', properties: {
          profile: {}, status_code: {}, payload: {}, client_id: {}, resource: {},
        } },
      })) });
    }
    assert.equal(rpc.method, 'tools/call');
    const name = rpc.params.name;
    const request = rpc.params.arguments?.request as Record<string, unknown> | undefined;
    let target: string, method = 'GET', body: unknown;
    const headers = new Headers({ authorization: 'Bearer fixture-token' });
    switch (name) {
      case 'content_health': target = '/api/content/v2/health'; break;
      case 'create_article_draft': target = '/api/content/v2/articles'; method = 'POST'; body = request!['input'];
        headers.set('idempotency-key', String(request!['idempotency_key'])); break;
      case 'publish_article': target = '/api/content/v2/articles/' + String(request!['article_id']) + '/publish';
        method = 'POST'; body = request!['input']; headers.set('idempotency-key', String(request!['idempotency_key'])); break;
      case 'get_operation_status': target = '/api/content/v2/operations/' + String(request!['operation_key']); break;
      default: throw Error('Unexpected tool');
    }
    const response = await fetch(origin + target, { method, headers, redirect: 'error', body: body === undefined ? undefined : JSON.stringify(body) });
    return reply({ content: [], isError: !response.ok, structuredContent: { profile: CONTENT_MCP_PROFILE,
      status_code: response.status, payload: await response.json(), client_id: clientId, resource } });
  };
  let harness: Awaited<ReturnType<typeof createHarness>> | undefined;
  try {
    harness = await createHarness(mcp ? { cmsFetch: mcpFetch, cmsMcpSessionFactory: createSdkContentMcpSession } : { cmsFetch: fetch });
    const h = harness;
    const owner = await h.owner();
    const { brand } = await owner.ok('createBrand', { params: { workspace_id: owner.workspaceId },
      body: { name: 'T05 fixture', industry_pack_id: 'web-services', is_sample: false } });
    const params = owner.brand(brand.id), scope = { workspaceId: owner.workspaceId, brandId: brand.id };
    const policy = await owner.ok('getPolicy', { params });
    await owner.ok('updatePolicy', { params, body: { expected_revision: policy.revision, mode: 'review_required' } });
    const conn = await owner.ok('createConnection', { params, body: { provider: 'cms', secret: 'fixture-secret',
      config: { protocol: mcp ? CONTENT_MCP_PROFILE : CONTENT_PROTOCOL, base_url: origin, client_id: clientId } } });
    assert.equal(conn.capabilities.find(c => c.action === 'article_publish')?.status, 'needs_access');
    process.env['STUDIO_CONTENT_APPROVAL_AUTHORITIES'] = JSON.stringify({ [conn.id]: {
      origin, ...(mcp ? { resource } : {}), public_origin: origin, client_id: clientId, key_id: keyId, private_key_path: keyPath,
    } });
    const tested = await owner.ok('testConnection', { params: { ...params, connection_id: conn.id } });
    assert.equal(tested.capabilities.find(c => c.action === 'article_publish')?.reason_code, 'FIRST_LIVE_AUTHORIZED');
    async function createIntent() {
      const id = await h.studio.deps.db.tenant(scope, async tx => {
        const actor = owner.session!.user.id;
        const item = await contentRepo.insertContentItem(tx, { workspace_id: owner.workspaceId, brand_id: brand.id,
          schedule_entry_id: null, channel: 'website', format: 'article', pillar: 'education', title_fa: 'Fixture',
          state: 'ready_for_review', is_sample: false, scheduled_at_utc: h.clock.now.toISOString(), created_by: actor });
        const text = JSON.stringify({ slug: 'fixture-' + randomUUID(), translations: { fa: { title: 'عنوان',
          intro: '<p>intro</p>', body: '<p>body</p>', conclusion: '<p>end</p>', excerpt: 'excerpt',
          meta_description: 'description', meta_keywords: 'keywords' }, en: null } });
        await contentRepo.insertRevision(tx, { workspace_id: owner.workspaceId, brand_id: brand.id,
          content_id: item.id, revision: 1, text, source_refs: [], claims: [],
          qa_result: { status: 'pass', qa_version: 'fixture', checks: [] },
          hash: hashContentRevision({ text, asset_ids: [], source_refs: [], claims: [] }),
          generator: { kind: 'human', provider: 'fixture', role: null, prompt_version: null }, note: null, created_by: actor });
        await contentRepo.updateContentState(tx, item.id, item.version, { state: 'ready_for_review', current_revision: 1, qa_status: 'pass' });
        return item.id;
      });
      return owner.ok('createPublishIntent', { params: { ...params, content_id: id },
        body: { connection_id: conn.id, idempotency_key: newKey(), scheduled_at_utc: h.clock.now.toISOString() } });
    }
    const approve = (intent: { id: string; payload_hash: string }) => owner.ok('decideApproval', {
      params: { ...params, intent_id: intent.id }, body: { decision: 'approved', payload_hash: intent.payload_hash } });
    const tick = () => h.studio.execution.tick({ worker: 't05-test' });
    const first = await createIntent();
    assert.equal(first.state, 'awaiting_approval');
    await tick();
    assert.equal(draftCalls, 0);
    await approve(first);
    // Pause after the draft POST but before signing. No publish POST allowed.
    beforeDraftResponse = async () => {
      const current = await owner.ok('getPolicy', { params });
      await owner.ok('updatePolicy', { params, body: { expected_revision: current.revision, paused: true } });
    };
    await tick();
    assert.equal(draftCalls, 1);
    assert.equal(publishCalls, 0);
    beforeDraftResponse = undefined;
    const current = await owner.ok('getPolicy', { params });
    await owner.ok('updatePolicy', { params, body: { expected_revision: current.revision, paused: false } });
    const second = await createIntent();
    await approve(second);
    loseResponse = true;
    if (crash) h.faults.afterSend = () => { throw Error('Fixture crash before result persistence'); };
    try {
      const result = await tick();
      if (crash) assert.ok(result.outcomes.some(o => o.outcome === 'crashed'));
    } finally { delete h.faults.afterSend; }
    assert.equal(publishCalls, 1);
    // Inspect durable non-secret commitment from a different transaction; it must
    // survive the simulated process failure, not live solely in connector memory.
    const committed = await h.studio.deps.db.tenant(scope, async tx => {
      const r = await tx.query<{ target: Record<string, unknown> }>('SELECT target FROM action_intents WHERE id=$1', [second.id]);
      return r.rows[0]!.target;
    });
    assert.match(String(committed['article_receipt_hash']), /^[a-f0-9]{64}$/);
    assert.ok(!JSON.stringify(committed).includes('fixture-secret'));
    if (mcp && !crash) {
      // Actual studio_app connection under RLS, not the migration owner.
      const db = h.studio.deps.db;
      await db.tenant(scope, async tx => {
        assert.equal((await tx.query('SELECT current_user AS role')).rows[0]?.role, 'studio_app');
      });
      for (const sql of [
        "UPDATE action_intents SET target=jsonb_set(target,'{article_receipt_hash}',to_jsonb(repeat('0',64))) WHERE id=$1",
        "UPDATE action_intents SET target=target-'article_receipt_hash' WHERE id=$1",
        "UPDATE action_intents SET target=jsonb_set(target,'{content_authority_binding}',to_jsonb(repeat('0',64))) WHERE id=$1",
        "INSERT INTO action_intents SELECT (jsonb_populate_record(NULL::action_intents,to_jsonb(a)||jsonb_build_object('id',uuidv7(),'idempotency_key','fixture-forbidden-insert','provider_key','fixture-forbidden-insert','state','failed'))).* FROM action_intents a WHERE id=$1",
      ]) {
        await assert.rejects(db.tenant(scope, tx => tx.query(sql, [second.id])), /article receipt commitment/);
      }
      // A legacy/uncommitted row remains ordinary, but a non-executing intent
      // cannot be initialized by fabricating a well-shaped commitment.
      await assert.rejects(db.tenant(scope, tx => tx.query(
        "UPDATE action_intents SET target=jsonb_set(target,'{article_receipt_hash}',to_jsonb(repeat('0',64))),version=version+1 WHERE id=$1", [first.id])), /invalid article receipt commitment/);
      const cross = await db.tenant({ workspaceId: randomUUID(), brandId: randomUUID() }, tx => tx.query(
        "UPDATE action_intents SET target=target-'article_receipt_hash' WHERE id=$1", [second.id]));
      assert.equal(cross.rowCount, 0);
      // The following existing crash/reconciliation/state transitions must still
      // pass with the trigger active; never rebuild the commitment from receipt.
    }
    assert.equal((await owner.ok('getIntent', { params: { ...params, intent_id: second.id } })).state, crash ? 'executing' : 'unknown');
    if (crash) {
      // The failed worker lease must expire before another tick may reconcile.
      assert.equal((await tick()).claimed, 0);
      h.clock.now = new Date(h.clock.now.getTime() + 5 * 60_000);
    }
    // A temporary 404 after a committed publication is not proof of absence.
    hideReceipt = true;
    await tick();
    assert.equal((await owner.ok('getIntent', { params: { ...params, intent_id: second.id } })).state, 'unknown');
    assert.equal(publishCalls, 1);
    hideReceipt = false;
    contradictReceipt = true;
    h.clock.now = new Date(h.clock.now.getTime() + 5 * 60_000);
    await tick();
    assert.equal((await owner.ok('getIntent', { params: { ...params, intent_id: second.id } })).state, 'unknown');
    assert.equal(publishCalls, 1);
    contradictReceipt = false;
    h.clock.now = new Date(h.clock.now.getTime() + 5 * 60_000);
    await tick();
    const done = await owner.ok('getIntent', { params: { ...params, intent_id: second.id } });
    assert.equal(done.state, 'succeeded');
    assert.equal(done.result?.verification, 'reconciled');
    assert.equal(publishCalls, 1);
    assert.equal(publications.size, 1);

    if (mcp && !crash) {
      // Real PG lock barriers, not timing-based ordering. The writer holds a
      // separate connection; observe pg_blocking_pids before releasing it.
      const db = h.studio.deps.db;
      const user = owner.session!.user.id;
      const waitBlocked = async (blocker: number, waiter?: number) => {
        const deadline = Date.now() + 5000;
        while (Date.now() < deadline) {
          const q = await db.pool.query<{ blocked: boolean }>(
            'SELECT EXISTS (SELECT 1 FROM pg_stat_activity WHERE datname=current_database() AND ($2::int IS NULL OR pid=$2) AND $1=ANY(pg_blocking_pids(pid))) AS blocked',
            [blocker, waiter ?? null]);
          if (q.rows[0]?.blocked) return;
          await new Promise(resolve => setTimeout(resolve, 20));
        }
        assert.fail('Expected real PostgreSQL lock wait was not observed');
      };
      const target = async (id: string) => db.tenant(scope, async tx =>
        (await tx.query<{target: Record<string, unknown>}>('SELECT target FROM action_intents WHERE id=$1', [id])).rows[0]!.target);
      loseResponse = false;
      const denied = await createIntent(); await approve(denied);
      const writer = await db.pool.connect();
      let pending: ReturnType<typeof tick> | undefined;
      try {
        const pid = Number((await writer.query('SELECT pg_backend_pid() AS pid')).rows[0].pid);
        // Begin revocation only after remote draft is created, and hold it until
        // the signer is demonstrably blocked on the uncommitted user change.
        beforeDraftResponse = async () => {
          await writer.query('BEGIN');
          await writer.query("UPDATE users SET status='disabled' WHERE id=$1", [user]);
        };
        pending = tick(); pending.catch(() => undefined);
        await waitBlocked(pid);
        await writer.query('COMMIT');
        await pending;
        assert.equal(publishCalls, 1);
        assert.equal(Object.hasOwn(await target(denied.id), 'article_receipt_hash'), false);
      } finally {
        beforeDraftResponse = undefined;
        await writer.query('ROLLBACK').catch(() => undefined);
        await pending?.catch(() => undefined);
        await writer.query("UPDATE users SET status='active' WHERE id=$1", [user]);
        writer.release();
      }
      const admitted = await createIntent(); await approve(admitted);
      const later = await db.pool.connect();
      let revocation: Promise<unknown> | undefined;
      try {
        const pid = Number((await later.query('SELECT pg_backend_pid() AS pid')).rows[0].pid);
        h.faults.beforeArticleSign = async id => {
          assert.equal(id, admitted.id);
          const blocker = await db.pool.query<{pid: number}>(
            "SELECT pid FROM pg_stat_activity WHERE datname=current_database() AND state='idle in transaction' AND query LIKE '%FOR SHARE OF m, u%'");
          assert.equal(blocker.rowCount, 1);
          revocation = later.query("UPDATE users SET status='disabled' WHERE id=$1", [user]);
          revocation.catch(() => undefined);
          await waitBlocked(blocker.rows[0]!.pid, pid);
        };
        await tick();
        await revocation;
        assert.equal(publishCalls, 2);
        assert.match(String((await target(admitted.id))['article_receipt_hash']), /^[a-f0-9]{64}$/);
      } finally {
        delete h.faults.beforeArticleSign;
        await revocation?.catch(() => undefined);
        await later.query("UPDATE users SET status='active' WHERE id=$1", [user]);
        later.release();
      }
    }
  } finally {
    if (harness) await harness.close();
    if (oldOrigins === undefined) delete process.env['STUDIO_CONTENT_V2_ORIGINS']; else process.env['STUDIO_CONTENT_V2_ORIGINS'] = oldOrigins;
    if (oldMcpOrigins === undefined) delete process.env['STUDIO_CONTENT_MCP_ORIGINS']; else process.env['STUDIO_CONTENT_MCP_ORIGINS'] = oldMcpOrigins;
    if (oldAuthorities === undefined) delete process.env['STUDIO_CONTENT_APPROVAL_AUTHORITIES']; else process.env['STUDIO_CONTENT_APPROVAL_AUTHORITIES'] = oldAuthorities;
    await rm(dir, { recursive: true, force: true });
  }
});
