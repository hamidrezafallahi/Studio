import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { randomUUID } from 'node:crypto';
import type { ConnectorContext, PublishInput } from '@studio/contracts';
import { ConnectorResult } from '@studio/contracts';
import { guardConnector } from '@studio/connectors';
import { CONTENT_PROTOCOL, createCmsConnector, renderSignedArticleDraft, signedArticleSlug, signedArticleTextIssue, signedArticleTextReady, type CmsFetch } from './index.ts';
import { isPublicV4 } from './v2-transport.ts';

const ORIGIN = 'https://content.example.invalid';
const NOW = new Date('2026-12-11T00:00:00Z');
const CLIENT = 'studio-test';
const scopes = ['articles.read', 'articles.draft.write'];
function ctx(config: Record<string, unknown> = {}, secret: string | null = 'fixture-secret'): ConnectorContext {
  return { connection: { id: randomUUID(), workspace_id: randomUUID(), brand_id: randomUUID(), provider: 'cms',
    external_account_id: null, config: { protocol: CONTENT_PROTOCOL, base_url: ORIGIN, client_id: CLIENT, ...config } },
    resolveSecret: async () => secret, now: () => NOW, trace_id: 'test-v2' };
}
function input(context: ConnectorContext): PublishInput {
  const fa = { title: 'عنوان', intro: '<p>intro</p>', body: '<p>body</p>', conclusion: '<p>end</p>',
    excerpt: 'excerpt', meta_description: 'description', meta_keywords: 'keywords' };
  return { action: 'draft_write', intent_id: randomUUID(), idempotency_key: 'intent-' + randomUUID(),
    target: { connection_id: context.connection.id, channel: 'website', format: 'article', destination_id: 'site',
      scheduled_at_utc: NOW.toISOString(), timezone: 'UTC' },
    content: { content_id: randomUUID(), revision: 1, text: JSON.stringify({ slug: 'fixture-article',
      translations: { fa, en: null } }), hash: 'a'.repeat(64), media: [] } };
}
function fixture(opts: { wrongClient?: boolean; protocol?: string; rejectToken?: boolean; downOnWrite?: boolean;
  changed?: boolean; publishReceipt?: boolean; noAuthor?: boolean; redirect?: boolean; writeStatus?: number } = {}) {
  const calls: string[] = [];
  const records = new Map<string, Record<string, unknown>>();
  let tokens = 0;
  const fetch: CmsFetch = async (raw, init) => {
    const url = new URL(raw);
    assert.equal(url.origin, ORIGIN);
    assert.equal(init.redirect, 'error');
    calls.push((init.method ?? 'GET') + ' ' + url.pathname);
    if (url.pathname === '/api/service-identity/token') {
      tokens++;
      const form = new URLSearchParams(String(init.body));
      assert.equal(form.get('grant_type'), 'client_credentials');
      assert.equal(form.get('client_id'), CLIENT);
      assert.equal(form.get('client_secret'), 'fixture-secret');
      assert.equal(form.get('scope'), scopes.join(' '));
      assert.equal(new Headers(init.headers).get('authorization'), null);
      if (opts.redirect) return new Response(null, { status: 302, headers: { location: 'https://elsewhere.invalid' } });
      if (opts.rejectToken) return Response.json({}, { status: 400 });
      return Response.json({ access_token: 'fixture-token-' + tokens, token_type: 'Bearer', expires_in: 300 });
    }
    assert.equal(new Headers(init.headers).get('authorization'), 'Bearer fixture-token-' + tokens);
    if (url.pathname === '/api/service-identity/me')
      return Response.json({ client_id: opts.wrongClient ? 'other-client' : CLIENT, audience: 'luca-content-api', scopes });
    if (url.pathname === '/api/content/v2/health')
      return Response.json({ ok: true, protocol: opts.protocol ?? CONTENT_PROTOCOL, site_label: 'Luca fixture',
        scopes, draft_configured: !opts.noAuthor, media_supported: false, approval_mode: 'site_admin', publish_enabled: false });
    if (url.pathname === '/api/content/v2/articles') {
      const key = new Headers(init.headers).get('idempotency-key')!;
      assert.match(key, /^draft-[a-f0-9]{64}$/);
      const body = JSON.parse(String(init.body));
      assert.equal(body.status, 'draft');
      assert.equal(body.protocol, CONTENT_PROTOCOL);
      assert.equal(body.studio_intent_id, undefined);
      if (!records.has(key)) records.set(key, { protocol: CONTENT_PROTOCOL, id: '42', status: 'draft', client_id: CLIENT,
        content_id: body.content_id, revision: body.revision, intent_id: body.intent_id, content_hash: body.content_hash,
        snapshot_hash: 'b'.repeat(64), draft_key: key, publish_key: null, published_at: null, url: null });
      if (opts.downOnWrite) throw Error('fixture connection lost after commit');
      if (opts.writeStatus) return Response.json({}, { status: opts.writeStatus });
      return Response.json({ ...records.get(key), ...(opts.publishReceipt ? { status: 'published' } : {}),
        ...(opts.changed ? { content_hash: 'c'.repeat(64) } : {}) }, { status: 201 });
    }
    const key = url.pathname.split('/').pop()!;
    return records.has(key) ? Response.json(records.get(key)) : Response.json({}, { status: 404 });
  };
  return { calls, records, port: createCmsConnector({ fetch, allowedV2Origins: [ORIGIN] }) };
}
describe('content-article-v2 (mock only)', () => {
  it('uses explicit OAuth and never verifies write capabilities on health', async () => {
    const { port, calls } = fixture();
    const context = ctx();
    assert.equal((await port.validateConnection(context)).ok, true);
    const capabilities = await port.discoverCapabilities(context);
    assert.equal(capabilities.find(c => c.action === 'site_inspect')?.status, 'verified');
    assert.equal(capabilities.find(c => c.action === 'draft_write')?.reason_code, 'DRAFT_INTENT_NOT_WIRED');
    assert.equal(capabilities.find(c => c.action === 'article_publish')?.status, 'needs_access');
    assert.equal(calls.some(c => c.includes('/articles')), false);
    const guarded = guardConnector(port, async () => capabilities);
    await assert.rejects(guarded.publish(context, input(context)));
  });
  it('rejects unknown protocol, identity mismatch, denied secret, redirects and missing allowlist', async () => {
    for (const opts of [{ wrongClient: true }, { protocol: 'studio-article-v1' }, { rejectToken: true }, { redirect: true }])
      assert.equal((await fixture(opts).port.validateConnection(ctx())).ok, false);
    for (const config of [{ protocol: 'typo' }, { base_url: 'https://other.invalid' }, { token_path: '/override' },
      { base_url: 'https://127.0.0.1' }, { base_url: ORIGIN + '/path' }]) {
      const { port, calls } = fixture();
      assert.equal((await port.validateConnection(ctx(config))).ok, false);
      assert.equal(calls.length, 0);
    }
    const { port, calls } = fixture();
    assert.equal((await port.validateConnection(ctx({}, null))).ok, false);
    assert.equal(calls.length, 0);
  });
  it('requests a fresh token and stable draft key; receipt is never publication', async () => {
    const { port, records } = fixture();
    const context = ctx(), payload = input(context);
    const first = await port.publish(context, payload);
    assert.equal(ConnectorResult.safeParse(first).success, true);
    assert.equal(first.status, 'succeeded');
    assert.equal(first.external_url, null);
    assert.equal((await port.publish(context, payload)).external_id, first.external_id);
    assert.equal(records.size, 1);
    const reconciled = await port.getOperationStatus(context, { action: 'draft_write', idempotency_key: payload.idempotency_key });
    assert.equal(reconciled.status, 'succeeded');
  });
  it('blocks article_publish, plain text, media and unconfigured author', async () => {
    const { port, calls } = fixture();
    const context = ctx(), payload = input(context);
    assert.equal((await port.publish(context, { ...payload, action: 'article_publish' })).error_code, 'UNSUPPORTED_CAPABILITY');
    assert.equal((await port.publish(context, { ...payload, content: { ...payload.content, text: 'plain text' } })).error_code, 'VALIDATION_FAILED');
    assert.equal((await port.publish(context, { ...payload, expected_media_count: 1 })).error_code, 'VALIDATION_FAILED');
    assert.equal(calls.length, 0);
    const denied = fixture({ noAuthor: true });
    assert.equal((await denied.port.publish(context, payload)).error_code, 'POLICY_DENIED');
    assert.equal(denied.calls.some(c => c.includes('/articles')), false);
  });
  it('ambiguous writes and changed receipts remain unknown, no blind resubmission', async () => {
    const context = ctx(), payload = input(context);
    for (const opts of [{ downOnWrite: true }, { changed: true }, { publishReceipt: true }]) {
      const { port, calls } = fixture(opts);
      assert.equal((await port.publish(context, payload)).status, 'unknown');
      assert.equal(calls.filter(c => c === 'POST /api/content/v2/articles').length, 1);
    }
    assert.equal((await fixture().port.getOperationStatus(context, { action: 'draft_write', idempotency_key: payload.idempotency_key })).status, 'unknown');
  });
  it('treats ambiguous gateway write statuses as unknown even when the draft was committed', async () => {
    for (const writeStatus of [404, 429]) {
      const { port, records, calls } = fixture({ writeStatus });
      const context = ctx(), payload = input(context);
      assert.equal((await port.publish(context, payload)).status, 'unknown');
      assert.equal(records.size, 1);
      assert.equal(calls.filter(c => c === 'POST /api/content/v2/articles').length, 1);
      assert.equal((await port.getOperationStatus(context, { action: 'draft_write', idempotency_key: payload.idempotency_key })).status, 'succeeded');
    }
  });
  it('accepts only signed article JSON and wraps template markdown', () => {
    const wrapped = renderSignedArticleDraft({ title: 'عنوان', text: 'عنوان: متن قالبی', slug: signedArticleSlug('01a2a1e2-a411-72aa-ae92-b8249a013fa2') });
    assert.equal(signedArticleTextReady('عنوان: متن قالبی'), false);
    assert.equal(signedArticleTextReady(wrapped), true);
    assert.equal(JSON.parse(wrapped).slug.startsWith('studio-'), true);
    assert.equal(renderSignedArticleDraft({ title: 'عنوان', text: wrapped, slug: 'ignored' }), wrapped);
    const over = JSON.parse(wrapped) as { translations: { fa: { meta_description: string }; en: null } };
    over.translations.fa.meta_description = 'ا'.repeat(161);
    assert.match(signedArticleTextIssue(JSON.stringify(over)) ?? '', /توضیح متا.*۱۶۱|توضیح متا.*161/);
  });
  it('rejects non-public IP destinations for the actual socket lookup', () => {
    for (const address of ['127.0.0.1','10.0.0.1','169.254.169.254','100.64.0.1','192.168.1.1','192.0.2.1','::1','::ffff:127.0.0.1'])
      assert.equal(isPublicV4(address), false, address);
    assert.equal(isPublicV4('8.8.8.8'), true);
  });
});
