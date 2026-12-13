import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { randomUUID, generateKeyPairSync, verify, constants } from 'node:crypto';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { ConnectorContext, PublishInput, ArticlePublishBinding, SignedArticleApproval } from '@studio/contracts';
import { createCmsConnector, CONTENT_PROTOCOL, CONTENT_MCP_PROFILE, type CmsFetch,
  type ContentMcpSessionFactory, articleApprovalMessage, articleReceiptHash, readArticleAuthority, signArticleApproval } from './index.ts';
import { MCP_TOOLS, resourceOnlyMcpFetch, readMcpEnvelope, articleSiteRoutes, type ArticleSite } from './mcp-profile.ts';

const origin = 'https://mcp.example.invalid', resource = origin + '/mcp/service', issuer = origin + '/api/service-identity/';
const client = 'studio-mcp-test', now = new Date('2026-12-11T00:00:00Z');
const scopes = ['articles.read', 'articles.draft.write', 'articles.publish'];
function context(config: Record<string, unknown> = {}): ConnectorContext {
  return { connection: { id: randomUUID(), workspace_id: randomUUID(), brand_id: randomUUID(), provider: 'cms',
    external_account_id: null, config: { protocol: CONTENT_MCP_PROFILE, base_url: origin, client_id: client, ...config } },
    resolveSecret: async () => 'fixture-secret', now: () => now, trace_id: 'mcp-fixture' };
}
function input(ctx: ConnectorContext): PublishInput {
  return { action: 'draft_write', intent_id: randomUUID(), idempotency_key: 'intent-' + randomUUID(),
    target: { connection_id: ctx.connection.id, channel: 'website', format: 'article', destination_id: 'site',
      scheduled_at_utc: now.toISOString(), timezone: 'UTC' },
    content: { content_id: randomUUID(), revision: 1, hash: 'a'.repeat(64), media: [],
      text: JSON.stringify({ slug: 'fixture-article', translations: { fa: { title: 'عنوان',
        intro: '<p>intro</p>', body: '<p>body</p>', conclusion: '<p>end</p>', excerpt: 'excerpt',
        meta_description: 'description', meta_keywords: 'keywords' }, en: null } }) } };
}
type Row = Record<string, unknown>;
function fixture(opts: { wrongIssuer?: boolean; wrongClient?: boolean; extraTool?: boolean; loseDraft?: boolean;
  hideReceipt?: boolean; signed?: boolean; losePublish?: boolean; site?: ArticleSite; origin?: string } = {}) {
  const origin = opts.origin ?? 'https://mcp.example.invalid', resource = origin + '/mcp/service';
  const routes = articleSiteRoutes(opts.site), issuer = origin + routes.issuer;
  const calls: string[] = [], tools: string[] = [], records = new Map<string, Row>();
  let closes = 0, tokens = 0;
  const envelope = (payload: Row, status = 200) => ({ isError: status >= 400,
    structuredContent: { profile: CONTENT_MCP_PROFILE, status_code: status, payload,
      client_id: opts.wrongClient ? 'other-client' : client, resource } });
  const granted = opts.signed ? scopes : scopes.slice(0, 2);
  const fetch: CmsFetch = async (raw, init) => {
    const url = new URL(raw);
    assert.equal(url.origin, origin);
    assert.equal(init.redirect, 'error');
    calls.push(url.pathname);
    if (url.pathname === '/.well-known/oauth-protected-resource/mcp/service')
      return Response.json({ resource, authorization_servers: [issuer], bearer_methods_supported: ['header'] });
    if (url.pathname === routes.metadata)
      return Response.json({ issuer: opts.wrongIssuer ? 'https://other.invalid/' : issuer,
        token_endpoint: issuer + 'token', grant_types_supported: ['client_credentials'] });
    if (url.pathname === routes.issuer + 'token') {
      tokens++;
      const form = new URLSearchParams(String(init.body));
      assert.equal(form.get('resource'), resource);
      assert.equal(form.get('client_id'), client);
      assert.equal(form.get('scope'), granted.join(' '));
      return Response.json({ access_token: 'fixture-token', expires_in: 300, token_type: 'Bearer' });
    }
    throw Error('Unexpected non-MCP transport path');
  };
  const factory: ContentMcpSessionFactory = async options => {
    assert.equal(options.resource, resource);
    return {
      async listTools() { return [...MCP_TOOLS.filter(n => opts.signed || n !== 'publish_article'),
        ...(opts.extraTool ? ['arbitrary_tool'] : [])]; },
      async callTool(name, args) {
        tools.push(name);
        if (name === 'content_health') return envelope({ ok: true, protocol: CONTENT_PROTOCOL, site_label: 'fixture',
          scopes: granted, draft_configured: true, publish_enabled: Boolean(opts.signed),
          media_supported: false, approval_mode: opts.site === 'tobe' && !opts.signed ? 'unconfigured' : 'signed_v1', approval_key_id: opts.site === 'tobe' && !opts.signed ? null : 'fixture-key' });
        const request = args['request'] as Row;
        if (name === 'create_article_draft') {
          const key = String(request['idempotency_key']), body = request['input'] as Row;
          assert.match(key, /^draft-[a-f0-9]{64}$/);
          assert.equal(body['status'], 'draft');
          const row = { protocol: CONTENT_PROTOCOL, client_id: client, id: '42', status: 'draft',
            content_id: body['content_id'], revision: body['revision'], intent_id: body['intent_id'],
            content_hash: body['content_hash'], snapshot_hash: 'b'.repeat(64), draft_version: '12345678901234567',
            draft_key: key, publish_key: null, published_at: null, url: null };
          records.set(key, row);
          if (opts.loseDraft) throw Error('Lost after draft commit');
          return envelope(row, 201);
        }
        if (name === 'publish_article') {
          assert.equal(request['article_id'], 42);
          const key = String(request['idempotency_key']), body = request['input'] as Row;
          const approval = body['approval'] as SignedArticleApproval;
          const draft = [...records.values()].find(r => r['status'] === 'draft')!;
          const row = { ...draft, status: 'published', publish_key: key, external_approval_id: approval.approval_id,
            published_at: now.toISOString(), url: origin + routes.article + 'fixture-article' };
          records.set(key, row);
          if (opts.losePublish) throw Error('Lost after publish commit');
          return envelope(row);
        }
        const key = String(request['operation_key']);
        return !opts.hideReceipt && records.has(key) ? envelope(records.get(key)!) : envelope({ error: 'not_found' }, 404);
      },
      async close() { closes++; },
    };
  };
  return { calls, tools, records, closed: () => closes, tokens: () => tokens, port: createCmsConnector({
    fetch, allowedMcpOrigins: [origin], mcpSessionFactory: factory }) };
}

describe('T05 typed MCP profile (injected session, not SDK/live proof)', () => {
  it('is disabled without SDK composition before any secret or network access', async () => {
    let calls = 0;
    const port = createCmsConnector({ allowedMcpOrigins: [origin], fetch: async () => { calls++; throw Error('unexpected'); } });
    const ctx = { ...context(), resolveSecret: async () => { calls++; return 'fixture-secret'; } };
    assert.equal((await port.validateConnection(ctx)).ok, false);
    assert.equal((await port.publish(ctx, input(ctx))).error_code, 'VALIDATION_FAILED');
    assert.equal(calls, 0);
  });
  it('validates metadata before credentials, exact profile and discovery; never falls back to REST', async () => {
    const bad = fixture({ wrongIssuer: true });
    assert.equal((await bad.port.validateConnection(context())).ok, false);
    assert.equal(bad.tokens(), 0);
    for (const opt of [{ wrongClient: true }, { extraTool: true }]) {
      const f = fixture(opt);
      assert.equal((await f.port.validateConnection(context())).ok, false);
      assert.equal(f.closed(), 1);
      assert.equal(f.tools.some(t => t.includes('draft') || t === 'publish_article'), false);
      assert.equal(f.calls.some(p => p.startsWith('/api/content/') || p.endsWith('/me')), false);
    }
    const good = fixture(), ctx = context();
    const health = await good.port.validateConnection(ctx);
    assert.equal(health.ok, true);
    const cap = await good.port.discoverCapabilities(ctx);
    assert.equal(cap.find(c => c.action === 'site_inspect')?.status, 'verified');
    assert.equal(cap.find(c => c.action === 'article_publish')?.status, 'needs_access');
    assert.equal((await good.port.validateConnection(context({ mcp_url: origin + '/other' }))).ok, false);
    assert.equal(good.closed(), 2);
  });
  it('uses the operator-bound Tobe issuer and exact signed public article route without Luca fallback', async () => {
    const origin = 'https://tobe.example.com', resource = origin + '/mcp/service';
    const ctx = context({ base_url: origin });
    const oldDest = process.env['STUDIO_CONTENT_MCP_DESTINATIONS'], oldAuth = process.env['STUDIO_CONTENT_APPROVAL_AUTHORITIES'];
    const dir = await mkdtemp(join(tmpdir(), 'studio-tobe-key-')), path = join(dir, 'fixture.pem');
    const keyPair = generateKeyPairSync('rsa', { modulusLength: 2048 });
    try {
      await writeFile(path, keyPair.privateKey.export({ type: 'pkcs8', format: 'pem' }), { mode: 0o600 });
      const grant = { workspace_id: ctx.connection.workspace_id, brand_id: ctx.connection.brand_id,
        origin, resource, client_id: client, route: 'public', article_site: 'tobe' };
      process.env['STUDIO_CONTENT_MCP_DESTINATIONS'] = JSON.stringify({ [ctx.connection.id]: grant });
      const auth = { origin, resource, public_origin: origin, client_id: client, key_id: 'fixture-key',
        private_key_path: path, article_site: 'tobe' };
      process.env['STUDIO_CONTENT_APPROVAL_AUTHORITIES'] = JSON.stringify({ [ctx.connection.id]: auth });
      const authority = readArticleAuthority(ctx.connection.id, origin, client, resource)!;
      const f = fixture({ origin, site: 'tobe', signed: true });
      const approved: ConnectorContext = { ...ctx, authorizeArticlePublish: async binding => {
        assert.equal(binding.public_url, origin + '/articles/fixture-article');
        const approval = { id: 'fixture-approval', approver_id: 'fixture-owner', policy_revision: 1,
          expires_at: new Date(now.getTime() + 60000) };
        assert.equal(await signArticleApproval(authority, { ...binding, public_url: origin + '/fa/blog/fixture-article' }, approval, now), null);
        const signed = await signArticleApproval(authority, binding, approval, now);
        assert.ok(signed);
        assert.ok(verify('sha256', articleApprovalMessage(binding, signed),
          { key: keyPair.publicKey, padding: constants.RSA_PKCS1_PADDING }, Buffer.from(signed.signature, 'base64')));
        return signed;
      } };
      const result = await f.port.publish(approved, { ...input(ctx), action: 'article_publish' });
      assert.equal(result.status, 'succeeded');
      assert.equal(result.external_url, origin + '/articles/fixture-article');
      assert.ok(f.calls.includes('/api/mcp-identity/token'));
      assert.ok(!f.calls.some(p => p.includes('service-identity')));
      process.env['STUDIO_CONTENT_APPROVAL_AUTHORITIES'] = JSON.stringify({ [ctx.connection.id]: { ...auth, article_site: 'luca' } });
      const before = f.tokens();
      assert.equal((await f.port.validateConnection(ctx)).ok, false);
      assert.equal(f.tokens(), before);
      delete process.env['STUDIO_CONTENT_APPROVAL_AUTHORITIES'];
      const draftOnly = fixture({ origin, site: 'tobe' });
      assert.equal((await draftOnly.port.validateConnection(ctx)).ok, true);
      assert.equal((await draftOnly.port.publish(ctx, input(ctx))).status, 'succeeded');
      assert.equal((await draftOnly.port.publish(ctx, { ...input(ctx), action: 'article_publish' })).error_code, 'UNSUPPORTED_CAPABILITY');
      assert.equal((await f.port.validateConnection({ ...ctx, connection: { ...ctx.connection, config: {
        ...ctx.connection.config, article_site: 'tobe' } } })).ok, false);
    } finally {
      if (oldDest === undefined) delete process.env['STUDIO_CONTENT_MCP_DESTINATIONS'];
      else process.env['STUDIO_CONTENT_MCP_DESTINATIONS'] = oldDest;
      if (oldAuth === undefined) delete process.env['STUDIO_CONTENT_APPROVAL_AUTHORITIES'];
      else process.env['STUDIO_CONTENT_APPROVAL_AUTHORITIES'] = oldAuth;
      await rm(dir, { recursive: true, force: true });
    }
  });
  it('unknown draft response reconciles only with matching structured receipt; no write replay', async () => {
    const f = fixture({ loseDraft: true }), ctx = context(), article = input(ctx);
    assert.equal((await f.port.publish(ctx, article)).status, 'unknown');
    assert.equal(f.tools.filter(t => t === 'create_article_draft').length, 1);
    assert.equal((await f.port.getOperationStatus(ctx, { action: 'draft_write', idempotency_key: article.idempotency_key })).status, 'succeeded');
    assert.equal(f.tools.filter(t => t === 'create_article_draft').length, 1);
    const missing = fixture({ hideReceipt: true });
    assert.equal((await missing.port.getOperationStatus(ctx, { action: 'draft_write', idempotency_key: article.idempotency_key })).status, 'unknown');
  });
  it('binds RSA to the exact MCP resource and reconciles lost publication without resend', async () => {
    const keyPair = generateKeyPairSync('rsa', { modulusLength: 2048 });
    const dir = await mkdtemp(join(tmpdir(), 'studio-mcp-key-')), path = join(dir, 'fixture.pem');
    const old = process.env['STUDIO_CONTENT_APPROVAL_AUTHORITIES'];
    try {
      await writeFile(path, keyPair.privateKey.export({ type: 'pkcs8', format: 'pem' }), { mode: 0o600 });
      const ctx = context();
      process.env['STUDIO_CONTENT_APPROVAL_AUTHORITIES'] = JSON.stringify({ [ctx.connection.id]: {
        origin, resource, public_origin: origin, client_id: client, key_id: 'fixture-key', private_key_path: path } });
      assert.equal(readArticleAuthority(ctx.connection.id, origin, client), null);
      const authority = readArticleAuthority(ctx.connection.id, origin, client, resource)!;
      assert.ok(authority);
      const article = { ...input(ctx), action: 'article_publish' as const };
      let signed: ArticlePublishBinding | undefined;
      const approved: ConnectorContext = { ...ctx,
        authorizeArticlePublish: async binding => {
          assert.equal(binding.resource, resource);
          assert.equal(binding.public_url, origin + '/fa/blog/fixture-article');
          const approval = await signArticleApproval(authority, binding,
            { id: 'fixture-approval', approver_id: 'fixture-owner', policy_revision: 1,
              expires_at: new Date(now.getTime() + 60000) }, now);
          assert.ok(approval);
          const { resource: _removed, ...restBinding } = binding;
          assert.equal(verify('sha256', articleApprovalMessage(restBinding, approval),
            { key: keyPair.publicKey, padding: constants.RSA_PKCS1_PADDING }, Buffer.from(approval.signature, 'base64')), false);
          assert.equal(verify('sha256', articleApprovalMessage(binding, approval),
            { key: keyPair.publicKey, padding: constants.RSA_PKCS1_PADDING }, Buffer.from(approval.signature, 'base64')), true);
          assert.equal(verify('sha256', articleApprovalMessage({ ...binding, public_url: 'https://other.invalid/fa/blog/fixture-article' }, approval),
            { key: keyPair.publicKey, padding: constants.RSA_PKCS1_PADDING }, Buffer.from(approval.signature, 'base64')), false);
          signed = binding;
          return approval;
        } };
      const f = fixture({ signed: true, losePublish: true });
      assert.equal((await f.port.publish(ctx, article)).error_code, 'UNSUPPORTED_CAPABILITY');
      assert.equal(f.tools.length, 0);
      assert.equal((await f.port.publish(approved, article)).status, 'unknown');
      assert.ok(signed);
      const base = { ...ctx, articleOperation: { intent_id: article.intent_id,
        content_id: article.content.content_id, revision: article.content.revision, content_hash: article.content.hash } };
      const query = { action: 'article_publish' as const, idempotency_key: article.idempotency_key };
      const receiptHash = articleReceiptHash({ id: signed.article_id, snapshot_hash: signed.snapshot_hash,
        draft_version: signed.draft_version, external_approval_id: 'fixture-approval', url: origin + '/fa/blog/fixture-article' });
      const operation = { ...base, articleReceiptHash: receiptHash };
      assert.equal((await f.port.getOperationStatus(base, query)).status, 'unknown');
      const original = f.records.get(signed.publish_key)!;
      for (const [field, value] of Object.entries({ id: '43', snapshot_hash: 'c'.repeat(64), draft_version: '999',
        external_approval_id: 'other-approval', url: origin + '/fa/blog/other-article' })) {
        f.records.set(signed.publish_key, { ...original, [field]: value });
        assert.equal((await f.port.getOperationStatus(operation, query)).status, 'unknown', field);
      }
      f.records.set(signed.publish_key, original);
      const status = await f.port.getOperationStatus(operation, query);
      assert.equal(status.status, 'succeeded');
      assert.equal(f.tools.filter(t => t === 'publish_article').length, 1);
    } finally {
      if (old === undefined) delete process.env['STUDIO_CONTENT_APPROVAL_AUTHORITIES']; else process.env['STUDIO_CONTENT_APPROVAL_AUTHORITIES'] = old;
      await rm(dir, { recursive: true, force: true });
    }
  });
  it('network boundary denies alternate destinations, unapproved methods, headers and duplicate write dispatch', async () => {
    let calls = 0;
    const fetch = resourceOnlyMcpFetch(resource, 'fixture-token', async (raw, init) => {
      calls++;
      assert.equal(raw, resource);
      assert.equal(new Headers(init.headers).get('authorization'), 'Bearer fixture-token');
      assert.equal(init.redirect, 'error');
      return Response.json({});
    }, new AbortController().signal);
    const body = JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call',
      params: { name: 'publish_article', arguments: {} } });
    const init = { method: 'POST', body };
    await assert.rejects(fetch(origin + '/wrong', init));
    await assert.rejects(fetch(resource, { method: 'GET' }));
    await assert.rejects(fetch(resource, { ...init, body: JSON.stringify({ jsonrpc: '2.0', method: 'tools/call', params: { name: 'arbitrary_tool' } }) }));
    // Header denial must not lead to a network request.
    const read = JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/list' });
    await assert.rejects(fetch(resource, { method: 'POST', body: read, headers: { host: 'other.invalid' } }));
    await fetch(resource, init);
    await assert.rejects(fetch(resource, init));
    assert.equal(calls, 1);
  });
  it('never accepts text-only, wrong-resource or contradictory structured receipts', () => {
    const valid = { isError: false, structuredContent: { profile: CONTENT_MCP_PROFILE, status_code: 200,
      payload: { ok: true }, client_id: client, resource } };
    assert.ok(readMcpEnvelope(valid, client, resource));
    assert.equal(readMcpEnvelope({ content: [{ type: 'text', text: JSON.stringify(valid) }] }, client, resource), null);
    assert.equal(readMcpEnvelope(valid, client, origin + '/other'), null);
    assert.equal(readMcpEnvelope({ ...valid, isError: true }, client, resource), null);
  });
});
