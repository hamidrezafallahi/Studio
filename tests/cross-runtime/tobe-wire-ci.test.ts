// Explicit CI-only acceptance against real Tobe Kestrel, OAuth, SDK and migrated PostgreSQL.
import assert from 'node:assert/strict';
import { randomUUID, sign, constants } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { request } from 'node:https';
import { it } from 'node:test';
import { contentRepo } from '@studio/data';
import { hashContentRevision } from '@studio/domain';
import { articleApprovalMessage, articleReceiptHash, CONTENT_MCP_PROFILE, createSdkContentMcpSession, callTobeEducation, educationApprovalMessage, type CmsFetch } from '../../packages/connectors/cms/src/index.ts';
import type { ArticlePublishBinding, SignedArticleApproval } from '@studio/contracts';
import { createHarness, newKey } from '../support/harness.ts';

type Row = Record<string, unknown>;
function env(name: string): string {
  const value = process.env[name];
  assert.ok(value, 'Missing isolated fixture setting: ' + name);
  return value;
}
function rpcResult(responseBody: string, type: string): Row {
  if (type.includes('text/event-stream')) {
    for (const line of responseBody.split(/\r?\n/)) {
      if (!line.startsWith('data:')) continue;
      const parsed = JSON.parse(line.slice(5).trim()) as Row;
      if (parsed['result']) return parsed['result'] as Row;
    }
    throw Error('Missing fixture SSE result');
  }
  return (JSON.parse(responseBody) as Row)['result'] as Row;
}
function publicPayload(result: Row): Row {
  if (result['structuredContent']) return result['structuredContent'] as Row;
  const blocks = result['content'] as Row[];
  const block = blocks.find(b => b['type'] === 'text');
  assert.ok(block);
  return JSON.parse(String(block['text'])) as Row;
}
it('B-MCP-07C actual Studio worker and Tobe wire: signed publication, reconciliation, owned lifecycle', async () => {
  assert.equal(process.env['CI'], 'true');
  const origin = env('TOBE_WIRE_ORIGIN');
  assert.equal(origin, 'https://tobe-wire.example.com:18443');
  const resource = origin + '/mcp/service', issuer = origin + '/api/mcp-identity/';
  const clientId = env('TOBE_WIRE_CLIENT'), reader = env('TOBE_WIRE_READER'), lifecycle = env('TOBE_WIRE_LIFECYCLE');
  const secret = env('TOBE_WIRE_SECRET'), keyId = env('TOBE_WIRE_KEY_ID'), keyPath = env('TOBE_WIRE_KEY');
  const ca = await readFile(env('TOBE_WIRE_CERT'));
  const allowedPaths = new Set(['/mcp', '/mcp/service', '/.well-known/oauth-protected-resource/mcp/service',
    '/.well-known/oauth-authorization-server/api/mcp-identity/', '/api/mcp-identity/token']);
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

  const post = (url: string, body: string, headers: Record<string,string>) =>
    tls(url, { method: 'POST', body, headers, redirect: 'error' });
  const token = (client: string, scopes: string, target?: string) =>
    post(issuer + 'token', new URLSearchParams({ grant_type: 'client_credentials', client_id: client,
      client_secret: secret, scope: scopes, ...(target ? { resource: target } : {}) }).toString(),
      { 'content-type': 'application/x-www-form-urlencoded', accept: 'application/json' });
  async function rpc(method: string, access?: string, params?: Row, endpoint = resource) {
    return post(endpoint, JSON.stringify({ jsonrpc: '2.0', id: 1, method, ...(params ? { params } : {}) }), {
      'content-type': 'application/json', accept: 'application/json, text/event-stream',
      'mcp-protocol-version': '2025-11-25', ...(access ? { authorization: 'Bearer ' + access } : {}) });
  }
  async function call(name: string, args: Row, access?: string, endpoint = resource): Promise<Row> {
    const res = await rpc('tools/call', access, { name, arguments: args }, endpoint);
    assert.ok(res.ok, 'Expected isolated MCP response: ' + res.status);
    return rpcResult(await res.text(), res.headers.get('content-type') ?? '');
  }
  async function owned(name: string, args: Row, access: string, expected: number, client: string): Promise<Row> {
    const result = await call(name, args, access);
    const envelope = result['structuredContent'] as Row;
    assert.ok(envelope);
    assert.equal(envelope['profile'], CONTENT_MCP_PROFILE);
    assert.equal(envelope['client_id'], client);
    assert.equal(envelope['resource'], resource);
    assert.equal(envelope['status_code'], expected);
    assert.equal(result['isError'] === true, expected >= 400);
    return envelope['payload'] as Row;
  }
  async function publicArticle(slug: string): Promise<Row> {
    return publicPayload(await call('get_article', { slug, locale: 'fa' }, undefined, origin + '/mcp'));
  }
  async function list(access?: string, endpoint = resource): Promise<string[]> {
    const res = await rpc('tools/list', access, undefined, endpoint);
    assert.ok(res.ok);
    return ((rpcResult(await res.text(), res.headers.get('content-type') ?? '')['tools']) as Row[]).map(t => String(t['name'])).sort();
  }
  assert.equal((await rpc('tools/list')).status, 401);
  assert.equal((await token(clientId, 'articles.read')).ok, false);
  assert.equal((await token(clientId, 'articles.read', origin + '/mcp/user')).ok, false);
  assert.equal((await token(reader, 'articles.read articles.publish', resource)).ok, false);
  const read = await token(reader, 'articles.read', resource);
  assert.ok(read.ok);
  const readToken = String((await read.json() as Row)['access_token']);
  assert.deepEqual(await list(readToken), ['content_health','get_operation_status']);
  const names = await list(undefined, origin + '/mcp');
  assert.ok(names.includes('get_article') && !names.includes('publish_article') && !names.includes('create_owned_article_revision'));
  assert.equal((await rpc('tools/list', readToken, undefined, origin + '/mcp')).status, 403);

  let draftRequests = 0, publishRequests = 0, operationRequests = 0;
  let committedBeforeSend = false, lost = false, draftHidden = false;
  let receipt: Row | undefined, scope: { workspaceId: string; brandId: string } | undefined;
  let slug = '';
  const fetch: CmsFetch = async (raw, init) => {
    if (raw !== resource) return tls(raw, init);
    const message = JSON.parse(String(init.body)) as Row;
    const params = message['params'] as Row | undefined;
    const name = message['method'] === 'tools/call' ? params?.['name'] : '';
    if (name === 'create_article_draft') draftRequests++;
    if (name === 'publish_article') {
      publishRequests++;
      assert.ok(scope);
      assert.ok(receipt);
      const args = (params!['arguments'] as Row)['request'] as Row;
      const input = args['input'] as Row;
      const approval = input['approval'] as Row;
      const expected = articleReceiptHash({ id: String(args['article_id']), snapshot_hash: input['snapshot_hash'],
        draft_version: approval['draft_version'], external_approval_id: approval['approval_id'], url: origin + '/articles/' + slug });
      const saved = await h.studio.deps.db.tenant(scope, tx => tx.query<{ target: Row }>(
        'SELECT target FROM action_intents WHERE id=$1', [receipt!['intent_id']]));
      assert.equal(saved.rows[0]?.target['article_receipt_hash'], expected);
      committedBeforeSend = true;
    }
    if (name === 'get_operation_status') operationRequests++;
    const response = await tls(raw, init);
    if (name === 'create_article_draft' || name === 'publish_article') {
      const result = rpcResult(await response.clone().text(), response.headers.get('content-type') ?? '');
      const envelope = result['structuredContent'] as Row;
      assert.ok(envelope);
      if (name === 'create_article_draft') {
        assert.equal(envelope['status_code'], 201);
        receipt = envelope['payload'] as Row;
        assert.equal(receipt['status'], 'draft');
        assert.equal((await publicArticle(slug))['ok'], false);
        draftHidden = true;
      } else {
        assert.equal(envelope['status_code'], 200);
        receipt = envelope['payload'] as Row;
        assert.equal(receipt['status'], 'published');
        // Real remote commit happened; lose its reply, never manufacture a success.
        lost = true;
        throw Error('Synthetic loss after real publication');
      }
    }
    return response;
  };
  process.env['STUDIO_CONTENT_MCP_ORIGINS'] = origin;
  delete process.env['STUDIO_CONTENT_MCP_DESTINATIONS'];
  delete process.env['STUDIO_CONTENT_APPROVAL_AUTHORITIES'];
  const h = await createHarness({ now: new Date().toISOString(), cmsFetch: fetch,
    cmsMcpSessionFactory: createSdkContentMcpSession });
  let workerId = '';
  try {
    const owner = await h.owner();
    const { brand } = await owner.ok('createBrand', { params: { workspace_id: owner.workspaceId },
      body: { name: 'Tobe wire fixture', industry_pack_id: 'web-services', is_sample: false } });
    const params = owner.brand(brand.id);
    scope = { workspaceId: owner.workspaceId, brandId: brand.id };
    const policy = await owner.ok('getPolicy', { params });
    await owner.ok('updatePolicy', { params, body: { expected_revision: policy.revision, mode: 'review_required' } });
    const conn = await owner.ok('createConnection', { params, body: { provider: 'cms', secret,
      config: { protocol: CONTENT_MCP_PROFILE, base_url: origin, client_id: clientId } } });
    process.env['STUDIO_CONTENT_MCP_DESTINATIONS'] = JSON.stringify({ [conn.id]: {
      workspace_id: owner.workspaceId, brand_id: brand.id, origin, resource, client_id: clientId, route: 'public', article_site: 'tobe' } });
    process.env['STUDIO_CONTENT_APPROVAL_AUTHORITIES'] = JSON.stringify({ [conn.id]: {
      origin, resource, public_origin: origin, client_id: clientId, key_id: keyId, private_key_path: keyPath, article_site: 'tobe' } });
    const tested = await owner.ok('testConnection', { params: { ...params, connection_id: conn.id } });
    assert.equal(tested.capabilities.find(c => c.action === 'article_publish')?.reason_code, 'FIRST_LIVE_AUTHORIZED');
    assert.equal(draftRequests + publishRequests, 0);
    h.clock.now = new Date();
    slug = 'tobe-wire-' + randomUUID();
    const contentId = await h.studio.deps.db.tenant(scope, async tx => {
      const actor = owner.session!.user.id;
      const item = await contentRepo.insertContentItem(tx, { workspace_id: owner.workspaceId, brand_id: brand.id,
        schedule_entry_id: null, channel: 'website', format: 'article', pillar: 'education', title_fa: 'Fixture',
        state: 'ready_for_review', is_sample: false, scheduled_at_utc: h.clock.now.toISOString(), created_by: actor });
      const text = JSON.stringify({ slug, translations: { fa: { title: 'Tobe wire fixture',
        intro: '<p>Introduction</p>', body: '<h2>Fixture heading</h2><p>Fixture body</p>',
        conclusion: '<p>Conclusion</p>', excerpt: 'excerpt', meta_description: 'description', meta_keywords: 'education' }, en: null } });
      await contentRepo.insertRevision(tx, { workspace_id: owner.workspaceId, brand_id: brand.id,
        content_id: item.id, revision: 1, text, source_refs: [], claims: [],
        qa_result: { status: 'pass', qa_version: 'fixture', checks: [] },
        hash: hashContentRevision({ text, asset_ids: [], source_refs: [], claims: [] }),
        generator: { kind: 'human', provider: 'fixture', role: null, prompt_version: null }, note: null, created_by: actor });
      await contentRepo.updateContentState(tx, item.id, item.version, { state: 'ready_for_review', current_revision: 1, qa_status: 'pass' });
      return item.id;
    });
    const intent = await owner.ok('createPublishIntent', { params: { ...params, content_id: contentId },
      body: { connection_id: conn.id, idempotency_key: newKey(), scheduled_at_utc: h.clock.now.toISOString() } });
    assert.equal(intent.state, 'awaiting_approval');
    const tick = () => h.studio.execution.tick({ worker: 'tobe-wire-ci' });
    const state = () => owner.ok('getIntent', { params: { ...params, intent_id: intent.id } });
    await tick();
    assert.equal(draftRequests + publishRequests, 0);
    await owner.ok('decideApproval', { params: { ...params, intent_id: intent.id }, body: { decision: 'approved', payload_hash: intent.payload_hash } });
    await tick();
    assert.ok(lost && committedBeforeSend && draftHidden);
    assert.equal((await state()).state, 'unknown');
    h.clock.now = new Date(h.clock.now.getTime() + 5 * 60_000);
    await tick();
    const done = await state();
    assert.equal(done.state, 'succeeded');
    assert.equal(done.result?.verification, 'reconciled');
    assert.equal(done.result?.external_url, origin + '/articles/' + slug);
    assert.equal(draftRequests, 1);
    assert.equal(publishRequests, 1);
    assert.ok(operationRequests >= 1);
    assert.equal((await publicArticle(slug))['ok'], true);
    assert.ok(receipt);
    workerId = String(receipt['id']);
    const foreign = await owned('get_operation_status', { request: { operation_key: receipt['publish_key'] } }, readToken, 404, reader);
    assert.equal(foreign['error'], 'not_found');
  } finally { await h.close(); }

  // Distinct explicitly opted-in workload. This is a protocol/crypto acceptance,
  // not a claim that Studio's production worker can orchestrate revision approval.
  const scopes = 'articles.read articles.draft.write articles.publish';
  const lifeResponse = await token(lifecycle, scopes, resource);
  assert.ok(lifeResponse.ok);
  const access = String((await lifeResponse.json() as Row)['access_token']);
  assert.deepEqual(await list(access), ['content_health','create_article_draft','create_owned_article_revision',
    'get_operation_status','get_owned_article_status','preview_owned_article_publication','publish_article','publish_owned_article_revision']);
  const key = await readFile(keyPath);
  const series = randomUUID(), publicSlug = 'lifecycle-' + randomUUID(), staging = publicSlug + '-v2';
  const draftInput = (revision: number, slug: string, title: string) => ({
    protocol: 'content-article-v2', status: 'draft', slug, content_id: series, revision, intent_id: randomUUID(),
    content_hash: String(revision).repeat(64), translations: { fa: { title, intro: '<p>Intro</p>',
      body: '<p>Body</p>', conclusion: '<p>Conclusion</p>', excerpt: 'Excerpt', meta_description: 'Description', meta_keywords: 'test' }, en: null } });
  const initial = draftInput(1, publicSlug, 'Original wire article');
  const first = await owned('create_article_draft', { request: { idempotency_key: 'draft-' + randomUUID(), input: initial } }, access, 201, lifecycle);
  const binding = (draft: Row, publishKey: string): ArticlePublishBinding => ({
    origin, resource, public_url: origin + '/articles/' + publicSlug, client_id: lifecycle,
    article_id: String(draft['id']), content_id: String(draft['content_id']), revision: Number(draft['revision']),
    intent_id: String(draft['intent_id']), content_hash: String(draft['content_hash']), snapshot_hash: String(draft['snapshot_hash']),
    draft_key: String(draft['draft_key']), publish_key: publishKey, draft_version: String(draft['draft_version']), key_id: keyId });
  const signApproval = (b: ArticlePublishBinding, plan?: Row): SignedArticleApproval => {
    const issued = Math.floor(Date.now()/1000);
    const a = { key_id: keyId, approval_id: randomUUID(), approver_id: 'fixture-human', policy_revision: 1,
      draft_version: b.draft_version, issued_at: issued, expires_at: issued + 90 };
    const original = articleApprovalMessage(b, a);
    const message = plan ? Buffer.from(['content-lifecycle-approval-v1', original.toString('utf8'),
      String(plan['replaced_article_id'] ?? 'none'), String(plan['live_revision'] ?? 'none'),
      String(plan['live_snapshot_hash'] ?? 'none'), String(plan['live_version'] ?? 'none')].join('\n')) : original;
    return { ...a, signature: sign('sha256', message, { key, padding: constants.RSA_PKCS1_PADDING }).toString('base64') };
  };
  const publishInput = (b: ArticlePublishBinding, approval: SignedArticleApproval) => ({
    client_id: lifecycle, revision: b.revision, intent_id: b.intent_id, content_hash: b.content_hash,
    snapshot_hash: b.snapshot_hash, approval });
  const firstBinding = binding(first, 'publish-' + randomUUID());
  try {
    await owned('publish_article', { request: { idempotency_key: firstBinding.publish_key,
      article_id: Number(first['id']), input: publishInput(firstBinding, signApproval(firstBinding)) } }, access, 200, lifecycle);
    const next = draftInput(2, staging, 'Revised wire article');
    const second = await owned('create_owned_article_revision', { request: { idempotency_key: 'revision-' + randomUUID(),
      base_article_id: Number(first['id']), base_revision: 1, base_snapshot_hash: first['snapshot_hash'], input: next } }, access, 201, lifecycle);
    assert.equal((await publicArticle(staging))['ok'], false);
    assert.equal(((await publicArticle(publicSlug))['data'] as Row)['title'], 'Original wire article');
    const plan = await owned('preview_owned_article_publication', { request: { article_id: Number(second['id']) } }, access, 200, lifecycle);
    assert.equal(plan['destination'], origin + '/articles/' + publicSlug);
    assert.equal(plan['replaced_article_id'], Number(first['id']));
    const b = binding(second, 'replace-' + randomUUID());
    const req = { idempotency_key: b.publish_key, article_id: Number(second['id']), replaced_article_id: plan['replaced_article_id'],
      live_snapshot_hash: plan['live_snapshot_hash'], live_version: plan['live_version'], input: publishInput(b, signApproval(b)) };
    await owned('publish_owned_article_revision', { request: req }, access, 403, lifecycle);
    assert.equal(((await publicArticle(publicSlug))['data'] as Row)['title'], 'Original wire article');
    const approved = { ...req, input: publishInput(b, signApproval(b, plan)) };
    await owned('publish_owned_article_revision', { request: { ...approved, live_version: '1' } }, access, 409, lifecycle);
    const replaced = await owned('publish_owned_article_revision', { request: approved }, access, 200, lifecycle);
    assert.equal(replaced['url'], origin + '/articles/' + publicSlug);
    await owned('publish_owned_article_revision', { request: approved }, access, 200, lifecycle);
    assert.equal(((await publicArticle(publicSlug))['data'] as Row)['title'], 'Revised wire article');
    const retired = await owned('get_operation_status', { request: { operation_key: firstBinding.publish_key } }, access, 200, lifecycle);
    assert.equal(retired['status'], 'superseded');
    assert.equal(retired['url'], null);
    // Real Studio connector, distinct education-only OAuth client and signed publication.
    const education = env('TOBE_WIRE_EDUCATION'), educationConnection = randomUUID(), ws = randomUUID(), brand = randomUUID();
    process.env['STUDIO_CONTENT_MCP_ORIGINS'] = origin;
    process.env['STUDIO_CONTENT_MCP_DESTINATIONS'] = JSON.stringify({ [educationConnection]: {
      workspace_id: ws, brand_id: brand, origin, resource, client_id: education, route: 'public', article_site: 'tobe' } });
    const ctx = { connection: { id: educationConnection, workspace_id: ws, brand_id: brand, provider: 'cms',
      external_account_id: null, config: { protocol: 'content-education-v1', base_url: origin, client_id: education } },
      resolveSecret: async () => secret, now: () => new Date(), trace_id: randomUUID() };
    const eduSlug = 'wire-education-' + randomUUID();
    const draft = { title: 'Wire grammar', slug: eduSlug, summary: 'Wire summary', level: 'A1', body: 'Grammar text',
      languageId: 1, practice: [{ prompt: 'Choose', options: ['One', 'Two'], correctIndex: 0 }] };
    const created = await callTobeEducation(ctx, { tool: 'create_grammar_draft', input: draft }, { fetch: tls });
    assert.equal(created.status, 201);
    const eduId = Number(created.payload['id']);
    const revised = await callTobeEducation(ctx, { tool: 'revise_grammar_draft', request: {
      id: eduId, expectedSnapshot: String(created.payload['snapshot_hash']), input: { ...draft, body: 'Revised grammar text' } } }, { fetch: tls });
    assert.equal(revised.status, 200);
    const snapshot = String(revised.payload['snapshot_hash']), now = Math.floor(Date.now()/1000);
    const approval = { keyId, approvalId: 'education-' + randomUUID(), approverId: 'fixture-owner',
      issuedAt: now, expiresAt: now + 300, signature: '' };
    approval.signature = sign('sha256', educationApprovalMessage(resource, education, 'grammar', eduId, snapshot, approval),
      { key, padding: constants.RSA_PKCS1_PADDING }).toString('base64');
    const publication = { tool: 'publish_owned_education' as const, request: { kind: 'grammar' as const, id: eduId,
      expectedSnapshot: snapshot, approval } };
    const publishedEducation = await callTobeEducation(ctx, publication, { fetch: tls });
    assert.equal(publishedEducation.status, 200);
    assert.equal(publishedEducation.payload['status'], 'published');
    assert.equal((await callTobeEducation(ctx, publication, { fetch: tls })).status, 200);
    const vocab = await callTobeEducation(ctx, { tool: 'create_vocabulary_draft',
      input: { word: 'wire' + randomUUID(), meaning: 'Fixture meaning', level: 'A1', languageId: 1 } }, { fetch: tls });
    assert.equal(vocab.status, 201);
    assert.equal((await callTobeEducation(ctx, { tool: 'get_owned_education', request: { kind: 'vocabulary', id: Number(vocab.payload['id']) } }, { fetch: tls })).payload['status'], 'draft');
    await writeFile(env('TOBE_WIRE_EVIDENCE'), JSON.stringify({ workerId, firstId: String(first['id']), secondId: String(second['id']),
      publicSlug, workerSlug: slug, draftRequests, publishRequests, operationRequests, committedBeforeSend, draftHidden, lost,
      lifecyclePublished: true, educationPublished: true }));
  } finally { key.fill(0); }
  console.log('B_MCP_07C_TOBE_STUDIO_WIRE_COMPLETE');
});
