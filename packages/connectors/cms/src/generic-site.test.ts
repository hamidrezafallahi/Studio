import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { describe, it } from 'node:test';
import type { ConnectorContext, PublishInput } from '@studio/contracts';
import { cmsManifest, type CmsFetch } from './index.ts';
import { createGenericMcpSite } from './generic-site.ts';

const origin = 'https://site.example.invalid';
const resource = origin + '/mcp';
const ctx: ConnectorContext = {
  connection: { id: 'connection', workspace_id: 'workspace', brand_id: 'brand', provider: 'cms',
    external_account_id: null, config: { protocol: 'mcp-generic-v1', base_url: resource, client_id: 'editor', scope: 'articles.read' } },
  resolveSecret: async () => 'fixture-secret', now: () => new Date('2026-12-22T00:00:00.000Z'), trace_id: 'test',
};

describe('generic MCP site discovery', () => {
  it('uses site metadata and Vault credential to list tools, without calling one', async () => {
    const calls: string[] = [];
    const fetch: CmsFetch = async (url, init) => {
      calls.push(url);
      assert.equal(init.redirect, 'error');
      if (url === origin + '/.well-known/oauth-protected-resource/mcp')
        return Response.json({ resource, authorization_servers: [origin + '/identity/'] });
      if (url === origin + '/.well-known/oauth-authorization-server/identity/')
        return Response.json({ issuer: origin + '/identity/', token_endpoint: origin + '/identity/token', grant_types_supported: ['client_credentials'] });
      if (url === origin + '/identity/token') {
        assert.equal(String(init.body), new URLSearchParams({ grant_type: 'client_credentials', client_id: 'editor',
          client_secret: 'fixture-secret', resource, scope: 'articles.read' }).toString());
        return Response.json({ token_type: 'Bearer', access_token: 'fixture-token' });
      }
      throw Error('Unexpected network target');
    };
    const port = createGenericMcpSite(cmsManifest, { fetch, mcpSessionFactory: async ({ resource: target, fetch: guarded }) => {
      assert.equal(target, resource);
      assert.equal(typeof guarded, 'function');
      return { listTools: async () => { throw Error('Wrong discovery path'); },
        describeTools: async () => [{ name: 'write_article', description: null, input_schema: { type: 'object' }, output_schema: null }],
        callTool: async () => { throw Error('No tool call permitted'); }, close: async () => {} };
    } });
    assert.deepEqual((await port.describeMcpTools!(ctx))[0]?.name, 'write_article');
    assert.deepEqual(calls, [origin + '/.well-known/oauth-protected-resource/mcp',
      origin + '/.well-known/oauth-authorization-server/identity/', origin + '/identity/token']);
    assert.equal((await port.discoverCapabilities(ctx)).find(c => c.action === 'article_publish')?.status, 'needs_access');
  });
  it('rejects a token endpoint on another origin before sending the secret', async () => {
    const calls: string[] = [];
    const fetch: CmsFetch = async (url) => {
      calls.push(url);
      if (url.endsWith('/.well-known/oauth-protected-resource/mcp'))
        return Response.json({ resource, authorization_servers: [origin + '/identity/'] });
      return Response.json({ issuer: origin + '/identity/', token_endpoint: 'https://other.example.invalid/token', grant_types_supported: ['client_credentials'] });
    };
    const port = createGenericMcpSite(cmsManifest, { fetch, mcpSessionFactory: async () => { throw Error('No SDK call'); } });
    await assert.rejects(port.describeMcpTools!(ctx));
    assert.equal(calls.length, 2);
  });
  it('creates a draft only for a bound intent, current schema and reviewable receipt', async () => {
    const tools = [{ name: 'create_article_draft', description: null,
      input_schema: { type: 'object', properties: { request: { type: 'object', properties: {
        input: { type: 'object', properties: { title: { type: 'string' } } }, idempotency_key: { type: 'string' },
      } } } }, output_schema: { type: 'object', properties: { draft_id: { type: 'string' } } } }];
    const schema_hash = createHash('sha256').update(JSON.stringify(tools)).digest('hex');
    const operation = { intent_id: '11111111-1111-4111-8111-111111111111', content_id: '22222222-2222-4222-8222-222222222222',
      revision: 1, content_hash: 'a'.repeat(64) };
    const input: PublishInput = { action: 'draft_write', intent_id: operation.intent_id, idempotency_key: 'intent-12345678',
      target: { connection_id: '33333333-3333-4333-8333-333333333333', channel: 'website', format: 'article',
        destination_id: 'site', scheduled_at_utc: '2026-12-22T00:00:00.000Z', timezone: 'UTC' },
      content: { content_id: operation.content_id, revision: 1,
        text: '{"request":{"input":{"title":"مقاله"}}}', hash: operation.content_hash, media: [] } };
    let calls = 0;
    const fetch: CmsFetch = async (url) => {
      if (url === origin + '/.well-known/oauth-protected-resource/mcp')
        return Response.json({ resource, authorization_servers: [origin + '/identity/'] });
      if (url === origin + '/.well-known/oauth-authorization-server/identity/')
        return Response.json({ issuer: origin + '/identity/', token_endpoint: origin + '/identity/token', grant_types_supported: ['client_credentials'] });
      if (url === origin + '/identity/token') return Response.json({ token_type: 'Bearer', access_token: 'fixture-token' });
      throw Error('Unexpected URL');
    };
    const port = createGenericMcpSite(cmsManifest, { fetch, mcpSessionFactory: async () => ({
      listTools: async () => [], describeTools: async () => tools,
      callTool: async () => { throw Error('Wrong method'); },
      callReviewedTool: async (name, args) => { calls++; assert.equal(name, 'create_article_draft');
        assert.deepEqual(args, { request: { input: { title: 'مقاله' }, idempotency_key: 'intent-12345678' } });
        return { structuredContent: { draft_id: 'draft-42' } }; }, close: async () => {},
    }) });
    const bound: ConnectorContext = { ...ctx, articleOperation: operation,
      connection: { ...ctx.connection, config: { ...ctx.connection.config, mcp_article_mapping: {
        draft_tool: 'create_article_draft', schema_hash,
        fields: [
          { path: 'request.input.title', type: 'string', required: true, min_length: null, max_length: null },
          { path: 'request.idempotency_key', type: 'string', required: true, min_length: null, max_length: null },
        ], field_roles: { 'request.input.title': 'title', 'request.idempotency_key': 'operation_key' },
        receipt_paths: { draft_id: 'draft_id' },
      } } } };
    assert.equal((await port.createArticleDraft!(bound, input)).external_id, 'draft-42');
    assert.equal(calls, 1);
    const opaque = { ...bound, connection: { ...bound.connection, config: { ...bound.connection.config,
      mcp_article_mapping: { ...(bound.connection.config['mcp_article_mapping'] as object),
        draft_receipt_path: 'payload.article_id' } } } };
    const opaquePort = createGenericMcpSite(cmsManifest, { fetch, mcpSessionFactory: async () => ({
      listTools: async () => [], describeTools: async () => tools,
      callTool: async () => { throw Error('Wrong method'); },
      callReviewedTool: async () => ({ structuredContent: { status_code: 201, resource, payload: { article_id: 42 } } }),
      close: async () => {},
    }) });
    assert.equal((await opaquePort.createArticleDraft!(opaque, input)).external_id, '42');
    const badPort = createGenericMcpSite(cmsManifest, { fetch, mcpSessionFactory: async () => ({
      listTools: async () => [], describeTools: async () => tools,
      callTool: async () => { throw Error('Wrong method'); },
      callReviewedTool: async () => ({ structuredContent: { status_code: 409, resource, payload: { article_id: 42 } } }),
      close: async () => {},
    }) });
    await assert.rejects(badPort.createArticleDraft!(opaque, input));
    await assert.rejects(port.createArticleDraft!({ ...bound, articleOperation: { ...operation, content_hash: 'b'.repeat(64) } }, input));
    assert.equal(calls, 1);
    await assert.rejects(port.createArticleDraft!({ ...bound, connection: { ...bound.connection,
      config: { ...bound.connection.config, mcp_article_mapping: { ...(bound.connection.config['mcp_article_mapping'] as object), schema_hash: '0'.repeat(64) } } } }, input));
    assert.equal(calls, 1);
  });
});
