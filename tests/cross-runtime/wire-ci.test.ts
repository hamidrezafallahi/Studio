// Deliberately outside the default test globs. Run only from the isolated C# CI host.
import assert from 'node:assert/strict';
import { createHash, randomUUID, sign, constants } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { request } from 'node:https';
import { it } from 'node:test';
import { contentRepo } from '@studio/data';
import { hashPassword } from '@studio/security';
import pg from 'pg';
import { hashContentRevision } from '@studio/domain';
import { articleApprovalMessage, articleReceiptHash, CONTENT_MCP_PROFILE, createSdkContentMcpSession, type CmsFetch } from '../../packages/connectors/cms/src/index.ts';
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
  const foreign = env('T05_WIRE_FOREIGN'), catalogTerm = env('T05_WIRE_CATALOG');
  const keyId = env('T05_WIRE_KEY_ID'), keyPath = env('T05_WIRE_KEY'), secret = env('T05_WIRE_SECRET');
  const ca = await readFile(env('T05_WIRE_CERT'));
  const allowedPaths = new Set(['/mcp', '/mcp/service', '/.well-known/oauth-protected-resource/mcp/service',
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
  const rpc = (method: string, access?: string, params?: Row, endpoint = resource) =>
    post(endpoint, JSON.stringify({ jsonrpc: '2.0', id: 1, method, ...(params ? { params } : {}) }), {
      'content-type': 'application/json', accept: 'application/json, text/event-stream',
      'mcp-protocol-version': '2025-11-25', ...(access ? { authorization: 'Bearer ' + access } : {}),
    });
  const catalogList = await rpc('tools/list', undefined, undefined, origin + '/mcp');
  assert.ok(catalogList.ok);
  const publicTools = rpcResult(await catalogList.text(), catalogList.headers.get('content-type') ?? '')['tools'] as Row[];
  const publicInventory = ['compare_products', 'get_article', 'get_faq', 'get_page_metadata', 'get_product_availability',
    'get_product_details', 'get_product_specifications', 'get_store_info', 'list_brands', 'list_categories',
    'list_public_offers', 'list_shipping_methods', 'search_articles', 'search_products'];
  assert.deepEqual(publicTools.map(t => t['name']).sort(), publicInventory);
  const search = await rpc('tools/call', undefined, { name: 'search_products', arguments: { query: catalogTerm, limit: 20 } }, origin + '/mcp');
  assert.ok(search.ok);
  const publicResult = rpcResult(await search.text(), search.headers.get('content-type') ?? '');
  assert.notEqual(publicResult['isError'], true);
  assert.ok(JSON.stringify(publicResult).includes(catalogTerm + '-visible'));
  assert.ok(!JSON.stringify(publicResult).includes(catalogTerm + '-inactive'));
  const publicDenied = await rpc('tools/call', undefined, { name: 'publish_article', arguments: {} }, origin + '/mcp');
  const publicDeniedText = await publicDenied.text();
  assert.ok(!publicDenied.ok || /"isError"\s*:\s*true|"error"\s*:/.test(publicDeniedText));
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
  const foreignResponse = await token(foreign, 'articles.read articles.draft.write articles.publish', resource);
  assert.ok(foreignResponse.ok);
  const foreignToken = String((await foreignResponse.json() as Row)['access_token']);
  const foreignList = await rpc('tools/list', foreignToken);
  assert.ok(foreignList.ok);
  const foreignTools = rpcResult(await foreignList.text(), foreignList.headers.get('content-type') ?? '')['tools'] as Row[];
  assert.deepEqual(foreignTools.map(t => t['name']).sort(), ['content_health','create_article_draft','get_operation_status','publish_article']);
  const workloadTokenPublic = await rpc('tools/list', foreignToken, undefined, origin + '/mcp');
  assert.ok(workloadTokenPublic.ok);
  assert.deepEqual((rpcResult(await workloadTokenPublic.text(), workloadTokenPublic.headers.get('content-type') ?? '')['tools'] as Row[]).map(t => t['name']).sort(), publicInventory);
  console.log('T05 cross-runtime OAuth and actual public catalog isolation PASS');

  let draftRequests = 0, publishRequests = 0, successfulPublishRequests = 0, deniedRequests = 0, operationRequests = 0;
  const remoteDenials = ['tamper', 'expired', 'wrong-key', 'wrong-audience', 'publish-disabled',
    'delegation-disabled', 'service-disabled', 'grant-revoked', 'foreign-client', 'remote-revision', 'public-origin-drift'] as const;
  type Mode = typeof remoteDenials[number] | 'pause' | 'lose';
  let mode: Mode = 'pause';
  const observed = new Set<string>();
  let sameTokenRestored = false;
  let localDenials = 0;
  let tenantIsolation = false;
  let unexpectedConnectorRequests = 0;
  const faultModes = new Set<Mode>(['publish-disabled','delegation-disabled','service-disabled','grant-revoked','public-origin-drift']);
  const keyPem = await readFile(keyPath);
  const bindingFor = (args: { article_id: number; idempotency_key: string }): ArticlePublishBinding => {
    const draft = drafts.get(String(args.article_id));
    assert.ok(draft);
    return { origin, resource, public_url: origin + '/fa/blog/' + draftSlugs.get(String(args.article_id)), client_id: clientId, article_id: String(args.article_id),
      content_id: String(draft['content_id']), revision: Number(draft['revision']),
      intent_id: String(draft['intent_id']), content_hash: String(draft['content_hash']),
      snapshot_hash: String(draft['snapshot_hash']), draft_key: String(draft['draft_key']),
      publish_key: String(args.idempotency_key), draft_version: String(draft['draft_version']), key_id: keyId };
  };
  let hideReceipt = false;
  let contradictReceipt = false;
  let contradictoryReceipts = 0;
  let committedBeforeSend = 0;
  let afterDraft: (() => Promise<void>) | undefined;
  let actualEvidence: Row | undefined;
  const drafts = new Map<string, Row>();
  const draftSlugs = new Map<string, string>();
  let scopeForFixture: { workspaceId: string; brandId: string } | undefined;
  const fetch: CmsFetch = async (raw, init) => {
    if (raw !== resource) {
      // Public endpoint is used only by the explicit independent probes above.
      if (raw === origin + '/mcp' || new URL(raw).origin !== origin ||
          !allowedPaths.has(new URL(raw).pathname)) {
        unexpectedConnectorRequests++;
        throw Error('Unexpected connector path');
      }
      return tls(raw, init);
    }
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
      const args = message.params.arguments.request;
      const bound = bindingFor(args);
      // Verify the exact non-secret commitment in a separate real DB transaction
      // before forwarding the signed request. The test mutation happens afterwards.
      const saved = await h.studio.deps.db.tenant(scopeForFixture!, async tx => {
        const r = await tx.query<{ target: Row; state: string }>('SELECT target,state FROM action_intents WHERE id=$1', [bound.intent_id]);
        return r.rows[0];
      });
      assert.equal(saved?.state, 'executing');
      const originalSource = await h.studio.deps.db.tenant(scopeForFixture!, async tx => {
        const revisions = await contentRepo.listRevisions(tx, bound.content_id);
        return revisions.find(r => r.revision === bound.revision)!.text;
      });
      assert.equal(saved?.target['article_receipt_hash'], articleReceiptHash({
        id: bound.article_id, snapshot_hash: bound.snapshot_hash, draft_version: bound.draft_version,
        external_approval_id: approval.approval_id, url: origin + '/fa/blog/' + JSON.parse(originalSource).slug,
      }));
      committedBeforeSend++;
      if (mode === 'expired') {
        approval.issued_at = Math.floor(Date.now() / 1000) - 100;
        approval.expires_at = approval.issued_at + 90;
        approval.signature = sign('sha256', articleApprovalMessage(bindingFor(args), approval),
          { key: keyPem, padding: constants.RSA_PKCS1_PADDING }).toString('base64');
      }
      if (mode === 'wrong-key') approval.key_id = 'untrusted-key';
      if (mode === 'wrong-audience') {
        const { resource: _resource, ...legacyBinding } = bindingFor(args);
        approval.signature = sign('sha256', articleApprovalMessage(legacyBinding, approval),
          { key: keyPem, padding: constants.RSA_PKCS1_PADDING }).toString('base64');
      }
      const headers = new Headers(init.headers);
      if (faultModes.has(mode)) headers.set('X-T05-Fixture-Fault', mode);
      if (mode === 'foreign-client') {
        headers.set('authorization', 'Bearer ' + foreignToken);
        args.input.client_id = foreign;
        const forbiddenOp = await rpc('tools/call', foreignToken, { name: 'get_operation_status',
          arguments: { request: { operation_key: bindingFor(args).draft_key } } });
        assert.ok(forbiddenOp.ok);
        const opResult = rpcResult(await forbiddenOp.text(), forbiddenOp.headers.get('content-type') ?? '');
        assert.equal(opResult['isError'], true);
        assert.equal((opResult['structuredContent'] as Row)['status_code'], 404);
      }
      if (mode === 'remote-revision') args.input.revision += 1;
      init = { ...init, headers, body: JSON.stringify(message) };
    }
    if (name === 'get_operation_status') operationRequests++;
    const response = await tls(raw, init);
    if (name === 'publish_article' && (mode === 'service-disabled' || mode === 'grant-revoked')) {
      assert.equal(response.status, 403);
      // The persisted permission was restored by the fixture. The exact same token
      // must work again without a new token exchange; expiry cannot explain denial.
      const bearer = new Headers(init.headers).get('authorization')!;
      assert.ok(bearer.startsWith('Bearer '));
      let reuse = await rpc('tools/list', bearer.slice(7));
      for (let attempt = 0; !reuse.ok && attempt < 20; attempt++) {
        await new Promise(resolve => setTimeout(resolve, 50));
        reuse = await rpc('tools/list', bearer.slice(7));
      }
      assert.ok(reuse.ok);
      const tools = rpcResult(await reuse.text(), reuse.headers.get('content-type') ?? '')['tools'] as Row[];
      assert.equal(tools.length, 4);
      if (mode === 'grant-revoked') sameTokenRestored = true;
      observed.add(mode);
      deniedRequests++;
      return response;
    }
    if (!name || !response.ok) return response;
    const body = await response.clone().text();
    const result = rpcResult(body, response.headers.get('content-type') ?? '');
    const envelope = result['structuredContent'] as Row | undefined;
    if (name === 'create_article_draft') {
      assert.equal(envelope?.['status_code'], 201);
      const receipt = envelope!['payload'] as Row;
      drafts.set(String(receipt['id']), receipt);
      draftSlugs.set(String(receipt['id']), String(message.params.arguments.request.input.slug));
      await afterDraft?.();
    }
    if (name === 'publish_article') {
      if (mode !== 'lose') {
        assert.equal(result['isError'], true);
        assert.equal(envelope?.['status_code'], mode === 'foreign-client' ? 404 : mode === 'remote-revision' ? 409 : 403);
        observed.add(mode);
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
          origin, resource, public_url: origin + '/fa/blog/' + draftSlugs.get(String(args.article_id)), client_id: clientId, article_id: String(args.article_id),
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
    if (name === 'get_operation_status' && contradictReceipt && envelope?.['status_code'] === 200) {
      // Preserve actual server status/identity/keys but contradict the exact draft
      // identity in a well-shaped response; must not be recorded as success.
      const payload = envelope['payload'] as Row;
      if (payload['status'] === 'published') {
        contradictoryReceipts++;
        return Response.json({ jsonrpc: '2.0', id: message.id, result: {
          ...result, structuredContent: { ...envelope, payload: { ...payload, id: '2147483647' } },
        } });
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
    scopeForFixture = scope;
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
    // Real second workspace + authenticated outsider, not a forged tenant context.
    const otherWorkspace = randomUUID(), outsiderId = randomUUID();
    const outsiderPassword = 'fixture-' + randomUUID();
    const outsiderEmail = outsiderId + '@example.test';
    const pwHash = await hashPassword(outsiderPassword);
    await h.studio.deps.db.identity(async tx => {
      await tx.query('INSERT INTO users (id, email, display_name, password_hash) VALUES ($1,$2,$3,$4)',
        [outsiderId, outsiderEmail, 'Wire outsider', pwHash]);
      await tx.query('INSERT INTO workspaces (id,name) VALUES ($1,$2)', [otherWorkspace,'Wire outsider']);
      await tx.query("INSERT INTO memberships (workspace_id,user_id,role) VALUES ($1,$2,'owner')", [otherWorkspace,outsiderId]);
    });
    const outsider = h.client();
    await outsider.ok('login', { body: { email: outsiderEmail, password: outsiderPassword } });
    assert.equal(outsider.workspaceId, otherWorkspace);
    const { brand: otherBrand } = await outsider.ok('createBrand', { params: { workspace_id: otherWorkspace },
      body: { name: 'Unrelated tenant', industry_pack_id: 'web-services', is_sample: false } });
    const foreignParams = outsider.brand(otherBrand.id);
    const first = await createIntent();
    assert.equal(first.state, 'awaiting_approval');
    for (const p of [params, foreignParams]) {
      const badRead = await outsider.call('getIntent', { params: { ...p, intent_id: first.id } });
      assert.equal(badRead.status, 404);
      const badApprove = await outsider.call('decideApproval', { params: { ...p, intent_id: first.id },
        body: { decision: 'approved', payload_hash: first.payload_hash } });
      assert.equal(badApprove.status, 404);
    }
    const invisible = await h.studio.deps.db.tenant({ workspaceId: otherWorkspace, brandId: otherBrand.id }, async tx =>
      tx.query('SELECT id FROM content_items WHERE id = $1', [first.content_id]));
    assert.equal(invisible.rows.length, 0);
    tenantIsolation = true;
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
    assert.notEqual((await state(first.id)).state, 'succeeded');
    localDenials++;
    afterDraft = undefined;
    const current = await owner.ok('getPolicy', { params });
    await owner.ok('updatePolicy', { params, body: { expected_revision: current.revision, paused: false } });
    // Five actual TOCTOU changes after remote draft creation. Restore test-only
    // inputs after each worker tick; no production state or policy is bypassed.
    const originalAuthority = env('STUDIO_CONTENT_APPROVAL_AUTHORITIES');
    // Simulate operator membership removal through the disposable schema owner.
    // studio_app deliberately has no DELETE grant on workspace memberships.
    const operatorMembershipChange = async (remove: boolean) => {
      const db = new pg.Client({ connectionString: h.database.ownerUrl });
      await db.connect();
      try {
        const changed = await db.query(remove
          ? 'DELETE FROM memberships WHERE workspace_id=$1 AND user_id=$2'
          : "INSERT INTO memberships (workspace_id,user_id,role) VALUES ($1,$2,'owner')",
          [owner.workspaceId, owner.session!.user.id]);
        assert.equal(changed.rowCount, 1);
      } finally { await db.end(); }
    };
    for (const failure of ['destination','revision','membership','disabled-approver','policy-revision'] as const) {
      const intent = await createIntent();
      await approve(intent);
      const before: number = draftRequests;
      let mutated = false;
      afterDraft = async () => {
        if (failure === 'destination') {
          const mapping = JSON.parse(originalAuthority);
          mapping[conn.id].public_origin = 'https://other-destination.invalid';
          process.env['STUDIO_CONTENT_APPROVAL_AUTHORITIES'] = JSON.stringify(mapping);
        } else if (failure === 'revision') {
          await h.studio.deps.db.tenant(scope, async tx => {
            const item = await contentRepo.getContentItem(tx, intent.content_id);
            assert.ok(item);
            const text = 'changed after approval';
            await contentRepo.insertRevision(tx, { workspace_id: owner.workspaceId, brand_id: brand.id,
              content_id: item.id, revision: 2, text, source_refs: [], claims: [],
              qa_result: { status: 'pass', qa_version: 'fixture', checks: [] },
              hash: hashContentRevision({ text, asset_ids: [], source_refs: [], claims: [] }),
              generator: { kind: 'human', provider: 'fixture', role: null, prompt_version: null }, note: null, created_by: owner.session!.user.id });
            assert.ok(await contentRepo.updateContentState(tx, item.id, item.version,
              { state: item.state, current_revision: 2, qa_status: 'pass' }));
          });
        } else if (failure === 'membership') {
          await operatorMembershipChange(true);
        } else if (failure === 'disabled-approver') {
          await h.studio.deps.db.identity(async tx => {
            const changed = await tx.query("UPDATE users SET status='disabled' WHERE id=$1 AND status='active'", [owner.session!.user.id]);
            assert.equal(changed.rowCount, 1);
            // Membership remains intact: the worker must check account status too.
            const retained = await tx.query('SELECT role FROM memberships WHERE workspace_id=$1 AND user_id=$2', [owner.workspaceId, owner.session!.user.id]);
            assert.equal(retained.rows[0]?.role, 'owner');
          });
        } else {
          const p = await owner.ok('getPolicy', { params });
          await owner.ok('updatePolicy', { params, body: { expected_revision: p.revision, mode: 'draft_only' } });
        }
        mutated = true;
      };
      try { await tick(); }
      finally {
        afterDraft = undefined;
        process.env['STUDIO_CONTENT_APPROVAL_AUTHORITIES'] = originalAuthority;
        if (failure === 'membership' && mutated) await operatorMembershipChange(false);
        if (failure === 'disabled-approver' && mutated) await h.studio.deps.db.identity(async tx => {
          const changed = await tx.query("UPDATE users SET status='active' WHERE id=$1 AND status='disabled'", [owner.session!.user.id]);
          assert.equal(changed.rowCount, 1);
        });
        if (failure === 'policy-revision' && mutated) {
          const p = await owner.ok('getPolicy', { params });
          await owner.ok('updatePolicy', { params, body: { expected_revision: p.revision, mode: 'review_required' } });
        }
      }
      assert.ok(mutated, 'Fixture mutation did not complete: ' + failure);
      assert.equal(draftRequests, before + 1);
      assert.equal(publishRequests, 0, 'Write attempted after ' + failure);
      assert.notEqual((await state(intent.id)).state, 'succeeded');
      localDenials++;
    }
    assert.equal(localDenials, 6);
    for (const failure of remoteDenials) {
      mode = failure;
      const intent = await createIntent();
      await approve(intent);
      await tick();
      assert.notEqual((await state(intent.id)).state, 'succeeded');
      assert.equal(successfulPublishRequests, 0);
    }
    assert.equal(publishRequests, 11);
    assert.equal(deniedRequests, 11);
    assert.deepEqual([...observed].sort(), [...remoteDenials].sort());
    assert.ok(sameTokenRestored);
    mode = 'lose';
    const intent = await createIntent();
    await approve(intent);
    await tick();
    assert.equal(publishRequests, 12);
    assert.equal(successfulPublishRequests, 1);
    assert.equal((await state(intent.id)).state, 'unknown');
    hideReceipt = true;
    await tick();
    assert.equal((await state(intent.id)).state, 'unknown');
    assert.equal(publishRequests, 12);
    hideReceipt = false;
    contradictReceipt = true;
    h.clock.now = new Date(h.clock.now.getTime() + 5 * 60_000);
    await tick();
    assert.equal(contradictoryReceipts, 1);
    assert.equal((await state(intent.id)).state, 'unknown');
    assert.equal(publishRequests, 12);
    contradictReceipt = false;
    h.clock.now = new Date(h.clock.now.getTime() + 5 * 60_000);
    await tick();
    const done = await state(intent.id);
    assert.equal(done.state, 'succeeded');
    assert.equal(done.result?.verification, 'reconciled');
    assert.equal(publishRequests, 12);
    assert.equal(draftRequests, 18);
    assert.ok(operationRequests >= 2);
    assert.ok(actualEvidence);
    assert.equal(unexpectedConnectorRequests, 0);
    assert.equal(committedBeforeSend, 12);
    assert.equal(actualEvidence['intentId'], intent.id);
    // Independent anonymous public readback, not a Studio workload tool or fallback.
    const articleId = Number(actualEvidence['articleId']);
    assert.ok(Number.isSafeInteger(articleId) && articleId > 0);
    const slug = new URL(String(actualEvidence['url'])).pathname.split('/').at(-1);
    assert.ok(slug);
    const article = await rpc('tools/call', undefined, { name: 'get_article', arguments: { articleId, locale: 'fa' } }, origin + '/mcp');
    assert.ok(article.ok);
    const articleResult = rpcResult(await article.text(), article.headers.get('content-type') ?? '');
    assert.notEqual(articleResult['isError'], true);
    assert.ok(JSON.stringify(articleResult).includes(slug));
    assert.ok(JSON.stringify(articleResult).includes('FAQ'));
    console.log('T05 anonymous published article MCP readback PASS');
    await writeFile(env('T05_WIRE_EVIDENCE'), JSON.stringify({ ...actualEvidence, draftRequests, publishRequests,
      successfulPublishRequests, deniedRequests, operationRequests, localDenials, tenantIsolation,
      publicIsolation: true, sameTokenRestored, contradictoryReceipts, committedBeforeSend, observed: [...observed].sort() }), { mode: 0o600, flag: 'wx' });
    console.log('T05 cross-runtime worker PASS: 6 local denials, 11 actual server denials, public/tenant isolation, lost commit response, reconciliation; no REST or repeated publication');
  } finally { await h.close(); }
});
