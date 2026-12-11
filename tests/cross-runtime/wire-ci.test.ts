// Deliberately outside the default test globs. Run only from the isolated C# CI host.
import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { request } from 'node:https';
import { it } from 'node:test';
import { contentRepo } from '@studio/data';
import { hashContentRevision } from '@studio/domain';
import { articleApprovalMessage, CONTENT_MCP_PROFILE, createSdkContentMcpSession, type CmsFetch } from '../../packages/connectors/cms/src/index.ts';
import type { ArticlePublishBinding, SignedArticleApproval } from '@studio/contracts';
import { createHarness, newKey } from '../support/harness.ts';

function env(name: string): string {
  const value = process.env[name];
  assert.ok(value, 'Missing cross-runtime fixture: ' + name);
  return value;
}
type Row = Record<string, unknown>;
const digest = (v: Buffer | string) => createHash('sha256').update(v).digest('hex');
function rpcResult(responseBody: string, type: string): Row {
  if (type.includes('text/event-stream')) {
    // Observe the actual response for evidence/fault placement; forward original bytes.
    for (const line of responseBody.split(/\r?\n/)) {
      if (!line.startsWith('data:')) continue;
      const parsed = JSON.parse(line.slice(5).trim()) as Row;
      if (parsed['result']) return parsed['result'] as Row;
    }
    throw Error('Missing fixture SSE result');
  }
  return (JSON.parse(responseBody) as Row)['result'] as Row;
}

it('T05 actual Luca TLS/OAuth/MCP + Studio PostgreSQL worker: deny invalid approvals, publish once, reconcile only', async () => {
  assert.equal(process.env['CI'], 'true');
  const origin = env('T05_WIRE_ORIGIN');
  assert.equal(origin, 'https://t05-wire.example.invalid:18443');
  const resource = origin + '/mcp/service', issuer = origin + '/api/service-identity/';
  const clientId = env('T05_WIRE_CLIENT'), reader = env('T05_WIRE_READER'), legacy = env('T05_WIRE_LEGACY');
  const keyId = env('T05_WIRE_KEY_ID'), keyPath = env('T05_WIRE_KEY'), secret = env('T05_WIRE_SECRET');
  const ca = await readFile(env('T05_WIRE_CERT'));
  const allowedPaths = new Set(['/mcp/service', '/.well-known/oauth-protected-resource/mcp/service',
    '/.well-known/oauth-authorization-server/api/service-identity/', '/api/service-identity/token']);
  // Test-only TLS route: fixed synthetic hostname -> loopback. Normal application
  // public DNS/IP policy is NOT changed; certificate and hostname are still verified.
  const tls: CmsFetch = (raw, init) => new Promise((resolve, reject) => {
    const url = new URL(raw);
    assert.equal(url.origin, origin);
    assert.ok(allowedPaths.has(url.pathname));
    assert.equal(url.search + url.hash + url.username + url.password, '');
    assert.equal(init.redirect, 'error');
    assert.ok(init.method === 'GET' || init.method === 'POST');
    const headers = Object.fromEntries(new Headers(init.headers).entries());
    const body = typeof init.body === 'string' ? init.body : undefined;
    if (body !== undefined) headers['content-length'] = String(Buffer.byteLength(body));
    const req = request(url, {
      method: init.method, headers, ca, rejectUnauthorized: true, agent: false, family: 4,
      lookup: (_hostname, _options, callback) => callback(null, '127.0.0.1', 4),
      signal: AbortSignal.any([AbortSignal.timeout(10000), ...(init.signal ? [init.signal] : [])]),
    }, res => {
      const chunks: Buffer[] = []; let size = 0;
      res.on('data', (chunk: Buffer) => {
        size += chunk.length;
        if (size > 128 * 1024) { res.destroy(Error('Fixture response too large')); return; }
        chunks.push(chunk);
      });
      res.on('error', reject);
      res.on('aborted', () => reject(Error('Fixture response aborted')));
      res.on('end', () => {
        const status = res.statusCode ?? 502, responseHeaders = new Headers();
        for (const [k,v] of Object.entries(res.headers)) {
          if (Array.isArray(v)) for (const item of v) responseHeaders.append(k, item);
          else if (v !== undefined) responseHeaders.set(k, v);
        }
        if (status >= 300 && status < 400) { reject(Error('Fixture redirect denied')); return; }
        resolve(new Response([204,205,304].includes(status) ? null : Buffer.concat(chunks).toString('utf8'),
          { status, headers: responseHeaders }));
      });
    });
    req.on('error', reject); req.end(body);
  });
  const post = (url: string, body: string, headers: Record<string, string>) =>
    tls(url, { method: 'POST', body, headers, redirect: 'error' });
  const token = (client: string, scopes: string, target?: string) =>
    post(issuer + 'token', new URLSearchParams({ grant_type: 'client_credentials', client_id: client,
      client_secret: secret, scope: scopes, ...(target ? { resource: target } : {}) }).toString(),
      { 'content-type': 'application/x-www-form-urlencoded', accept: 'application/json' });
  const rpc = (method: string, access?: string, params?: Row) =>
    post(resource, JSON.stringify({ jsonrpc: '2.0', id: 1, method, ...(params ? { params } : {}) }), {
      'content-type': 'application/json', accept: 'application/json, text/event-stream',
      'mcp-protocol-version': '2025-11-25', ...(access ? { authorization: 'Bearer ' + access } : {}),
    });
  assert.equal((await rpc('tools/list')).status, 401);
  assert.equal((await token(clientId, 'articles.read')).ok, false);
  assert.equal((await token(clientId, 'articles.read', origin + '/wrong')).ok, false);
  assert.equal((await token(legacy, 'articles.read', resource)).ok, false);
  assert.equal((await token(reader, 'articles.read articles.publish', resource)).ok, false);
  const old = await token(legacy, 'articles.read');
  assert.ok(old.ok);
  assert.equal((await rpc('tools/list', String((await old.json() as Row)['access_token']))).status, 403);
  const read = await token(reader, 'articles.read', resource);
  assert.ok(read.ok);
  const readToken = String((await read.json() as Row)['access_token']);
  const readList = await rpc('tools/list', readToken);
  assert.ok(readList.ok);
  const listed = rpcResult(await readList.text(), readList.headers.get('content-type') ?? '')['tools'] as Row[];
  assert.deepEqual(listed.map(t => t['name']).sort(), ['content_health', 'get_operation_status']);
  const forbidden = await rpc('tools/call', readToken, { name: 'publish_article', arguments: {} });
  const forbiddenText = await forbidden.text();
  assert.ok(!forbidden.ok || forbiddenText.includes('"isError":true') || forbiddenText.includes('"error"'));
  console.log('T05 cross-runtime OAuth isolation PASS');

  let draftRequests = 0, publishRequests = 0, successfulPublishRequests = 0, deniedRequests = 0, operationRequests = 0;
  let mode: 'pause' | 'tamper' | 'expired' | 'wrong-key' | 'lose' = 'pause';
  let hideReceipt = false;
  let afterDraft: (() => Promise<void>) | undefined;
  let actualEvidence: Row | undefined;
  const drafts = new Map<string, Row>();
  const fetch: CmsFetch = async (raw, init) => {
    if (raw !== resource) return tls(raw, init);
    assert.equal(init.method, 'POST');
    const message = JSON.parse(String(init.body));
    const method = message.method;
    const name = method === 'tools/call' ? message.params.name : '';
    if (name === 'create_article_draft') draftRequests++;
    if (name === 'publish_article') {
      publishRequests++;
      const approval = message.params.arguments.request.input.approval as SignedArticleApproval;
      // Negative tests alter one signed field in the isolated test seam only.
      // No application code is changed, and the actual server must deny the request.
      if (mode === 'tamper') approval.signature = Buffer.alloc(256).toString('base64');
      if (mode === 'expired') approval.expires_at = Math.floor(Date.now() / 1000) - 1;
      if (mode === 'wrong-key') approval.key_id = 'untrusted-key';
      init = { ...init, body: JSON.stringify(message) };
    }
    if (name === 'get_operation_status') operationRequests++;
    const response = await tls(raw, init);
    if (!name || !response.ok) return response;
    const body = await response.clone().text();
    const result = rpcResult(body, response.headers.get('content-type') ?? '');
    const envelope = result['structuredContent'] as Row | undefined;
    if (name === 'create_article_draft') {
      assert.equal(envelope?.['status_code'], 201);
      const receipt = envelope!['payload'] as Row;
      drafts.set(String(receipt['id']), receipt);
      await afterDraft?.();
    }
    if (name === 'publish_article') {
      if (mode !== 'lose') {
        assert.equal(result['isError'], true);
        assert.equal(envelope?.['status_code'], 403);
        deniedRequests++;
      } else {
        assert.notEqual(result['isError'], true);
        assert.equal(envelope?.['status_code'], 200);
        const receipt = envelope!['payload'] as Row;
        assert.equal(receipt['status'], 'published');
        successfulPublishRequests++;
        const args = message.params.arguments.request;
        const approval = args.input.approval as SignedArticleApproval;
        const draft = drafts.get(String(args.article_id))!;
        assert.ok(draft);
        const binding: ArticlePublishBinding = {
          origin, resource, client_id: clientId, article_id: String(args.article_id),
          content_id: String(draft['content_id']), revision: Number(draft['revision']),
          intent_id: String(draft['intent_id']), content_hash: String(draft['content_hash']),
          snapshot_hash: String(draft['snapshot_hash']), draft_key: String(draft['draft_key']),
          publish_key: String(args.idempotency_key), draft_version: String(draft['draft_version']), key_id: keyId,
        };
        actualEvidence = { articleId: binding.article_id, contentId: binding.content_id, intentId: binding.intent_id,
          contentHash: binding.content_hash, snapshotHash: binding.snapshot_hash, draftKey: binding.draft_key,
          publishKey: binding.publish_key, draftVersion: binding.draft_version,
          approvalId: approval.approval_id, approverId: approval.approver_id, policyRevision: approval.policy_revision,
          issuedAt: approval.issued_at, expiresAt: approval.expires_at, url: receipt['url'],
          signatureHash: digest(Buffer.from(approval.signature, 'base64')),
          canonicalHash: digest(articleApprovalMessage(binding, approval)) };
        // At this point the actual C# handler returned its committed receipt.
        throw Error('Isolated response loss after actual commit');
      }
    }
    if (name === 'get_operation_status' && hideReceipt) {
      // Simulate transient HTTP 404 after receiving the real operation reply.
      // No fake publication receipt is returned, and the original key was used.
      return Response.json({}, { status: 404 });
    }
    return response;
  };
  process.env['STUDIO_CONTENT_MCP_ORIGINS'] = origin;
  delete process.env['STUDIO_CONTENT_V2_ORIGINS'];
  delete process.env['STUDIO_CONTENT_APPROVAL_AUTHORITIES'];
  const h = await createHarness({ now: new Date().toISOString(), cmsFetch: fetch,
    cmsMcpSessionFactory: createSdkContentMcpSession });
  try {
    const owner = await h.owner();
    const { brand } = await owner.ok('createBrand', { params: { workspace_id: owner.workspaceId },
      body: { name: 'Cross runtime fixture', industry_pack_id: 'web-services', is_sample: false } });
    const params = owner.brand(brand.id), scope = { workspaceId: owner.workspaceId, brandId: brand.id };
    const policy = await owner.ok('getPolicy', { params });
    await owner.ok('updatePolicy', { params, body: { expected_revision: policy.revision, mode: 'review_required' } });
    const conn = await owner.ok('createConnection', { params, body: { provider: 'cms', secret,
      config: { protocol: CONTENT_MCP_PROFILE, base_url: origin, client_id: clientId } } });
    assert.equal(conn.capabilities.find(c => c.action === 'article_publish')?.status, 'needs_access');
    process.env['STUDIO_CONTENT_APPROVAL_AUTHORITIES'] = JSON.stringify({ [conn.id]: {
      origin, resource, public_origin: origin, client_id: clientId, key_id: keyId, private_key_path: keyPath,
    } });
    const tested = await owner.ok('testConnection', { params: { ...params, connection_id: conn.id } });
    assert.equal(tested.capabilities.find(c => c.action === 'article_publish')?.reason_code, 'FIRST_LIVE_AUTHORIZED');
    console.log('T05 cross-runtime actual schema and health PASS');
    assert.equal(draftRequests + publishRequests, 0);
    async function createIntent() {
      h.clock.now = new Date();
      const id = await h.studio.deps.db.tenant(scope, async tx => {
        const actor = owner.session!.user.id;
        const item = await contentRepo.insertContentItem(tx, { workspace_id: owner.workspaceId, brand_id: brand.id,
          schedule_entry_id: null, channel: 'website', format: 'article', pillar: 'education', title_fa: 'Fixture',
          state: 'ready_for_review', is_sample: false, scheduled_at_utc: h.clock.now.toISOString(), created_by: actor });
        // Same quality boundaries as Luca's real ArticleIntegrationPostgresTests.
        const text = JSON.stringify({ slug: 'wire-' + randomUUID(), translations: { fa: { title: 'عنوان آزمایشی',
          intro: 'i'.repeat(90), body: '<h2>FAQ</h2><p>' + 'b'.repeat(600) + '</p><p><a href="/products/example">link</a></p>',
          conclusion: 'c'.repeat(70), excerpt: 'excerpt', meta_description: 'd'.repeat(90), meta_keywords: 'a,b,c' }, en: null } });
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
    const tick = () => h.studio.execution.tick({ worker: 'wire-ci' });
    const state = (id: string) => owner.ok('getIntent', { params: { ...params, intent_id: id } });
    const first = await createIntent();
    assert.equal(first.state, 'awaiting_approval');
    await tick();
    assert.equal(draftRequests, 0);
    await approve(first);
    afterDraft = async () => {
      const current = await owner.ok('getPolicy', { params });
      await owner.ok('updatePolicy', { params, body: { expected_revision: current.revision, paused: true } });
    };
    await tick();
    assert.equal(draftRequests, 1);
    assert.equal(publishRequests, 0);
    afterDraft = undefined;
    const current = await owner.ok('getPolicy', { params });
    await owner.ok('updatePolicy', { params, body: { expected_revision: current.revision, paused: false } });
    for (const failure of ['tamper', 'expired', 'wrong-key'] as const) {
      mode = failure;
      const intent = await createIntent();
      await approve(intent);
      await tick();
      assert.notEqual((await state(intent.id)).state, 'succeeded');
      assert.equal(successfulPublishRequests, 0);
    }
    assert.equal(publishRequests, 3);
    assert.equal(deniedRequests, 3);
    mode = 'lose';
    const intent = await createIntent();
    await approve(intent);
    await tick();
    assert.equal(publishRequests, 4);
    assert.equal(successfulPublishRequests, 1);
    assert.equal((await state(intent.id)).state, 'unknown');
    hideReceipt = true;
    await tick();
    assert.equal((await state(intent.id)).state, 'unknown');
    assert.equal(publishRequests, 4);
    hideReceipt = false;
    h.clock.now = new Date(h.clock.now.getTime() + 5 * 60_000);
    await tick();
    const done = await state(intent.id);
    assert.equal(done.state, 'succeeded');
    assert.equal(done.result?.verification, 'reconciled');
    assert.equal(publishRequests, 4);
    assert.equal(draftRequests, 5);
    assert.ok(operationRequests >= 2);
    assert.ok(actualEvidence);
    assert.equal(actualEvidence['intentId'], intent.id);
    await writeFile(env('T05_WIRE_EVIDENCE'), JSON.stringify({ ...actualEvidence, draftRequests, publishRequests,
      successfulPublishRequests, deniedRequests, operationRequests }), { mode: 0o600, flag: 'wx' });
    console.log('T05 cross-runtime worker PASS: approval, pause, 3 server denials, lost commit response, reconciliation; no REST or repeated publication');
  } finally { await h.close(); }
});
