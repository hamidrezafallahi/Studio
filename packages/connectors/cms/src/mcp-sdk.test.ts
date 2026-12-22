import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { createSdkContentMcpSession } from './mcp-sdk.ts';
import { CONTENT_MCP_PROFILE, MCP_TOOLS, resourceOnlyMcpFetch } from './mcp-profile.ts';
import type { CmsFetch } from './index.ts';

const resource = 'https://sdk.example.invalid/mcp/service';
const clientId = 'studio-sdk-fixture';
const fields: Record<string, string[]> = {
  content_health: [], create_article_draft: ['idempotency_key', 'input'],
  publish_article: ['idempotency_key', 'article_id', 'input'], get_operation_status: ['operation_key'],
};
function shape(name: string) {
  const keys = fields[name] ?? [];
  return { name, inputSchema: { type: 'object', properties: keys.length ? {
    request: { type: 'object', properties: Object.fromEntries(keys.map(k => [k, {}])) },
  } : {} }, outputSchema: { type: 'object', properties: {
    profile: {}, status_code: {}, payload: {}, client_id: {}, resource: {},
  } } };
}
function fixture(opts: { status?: number; lose?: boolean; badSchema?: boolean; badReceipt?: boolean; extraTool?: boolean } = {}) {
  const calls: string[] = [];
  const abort = new AbortController();
  const remote: CmsFetch = async (raw, init) => {
    assert.equal(raw, resource);
    assert.equal(init.method, 'POST');
    assert.equal(init.redirect, 'error');
    assert.equal(new Headers(init.headers).get('authorization'), 'Bearer fixture-token');
    const rpc = JSON.parse(String(init.body));
    calls.push(rpc.method === 'tools/call' ? rpc.params.name : rpc.method);
    const response = (result: unknown) => Response.json({ jsonrpc: '2.0', id: rpc.id, result });
    switch (rpc.method) {
      case 'initialize':
        assert.equal(rpc.params.protocolVersion, '2025-11-25');
        return response({ protocolVersion: '2025-11-25', capabilities: { tools: {} }, serverInfo: { name: 'fixture', version: '1' } });
      case 'notifications/initialized': return new Response(null, { status: 202 });
      case 'tools/list': {
        const tools = [...MCP_TOOLS.map(shape), ...(opts.extraTool ? [shape('arbitrary_tool')] : [])];
        if (opts.badSchema) tools[0]!.outputSchema.properties.payload = { $ref: 'https://untrusted.invalid/schema' };
        return response({ tools });
      }
      case 'tools/call': {
        if (rpc.params.name === 'publish_article') {
          if (opts.lose) throw Error('response lost after dispatch');
          if (opts.status) return Response.json({ error: 'fixture' }, { status: opts.status,
            headers: opts.status === 401 || opts.status === 403 ?
              { 'www-authenticate': 'Bearer error="insufficient_scope", resource_metadata="https://untrusted.invalid/metadata"' } : {} });
        }
        return response({ content: [{ type: 'text', text: 'not a receipt' }], isError: false,
          structuredContent: { profile: CONTENT_MCP_PROFILE, status_code: 200,
            payload: opts.badReceipt ? 'not an object' : { ok: true }, client_id: clientId, resource } });
      }
      default: throw Error('Unexpected wire method');
    }
  };
  return { calls, abort, open: () => createSdkContentMcpSession({
    resource, signal: abort.signal, fetch: resourceOnlyMcpFetch(resource, 'fixture-token', remote, abort.signal),
  }) };
}
const publishArgs = { request: { idempotency_key: 'publish-fixture', article_id: 1, input: {} } };

describe('T05 official TS SDK over guarded mock HTTP (not C# or live proof)', () => {
  it('describes an extra tool without calling or authorizing it', async () => {
    const f = fixture({ extraTool: true }), session = await f.open();
    try {
      const tools = await session.describeTools!();
      assert.equal(tools.at(-1)?.name, 'arbitrary_tool');
      assert.deepEqual(f.calls, ['initialize', 'notifications/initialized', 'tools/list']);
      await assert.rejects(session.callTool('arbitrary_tool' as 'content_health', {}));
    } finally { await session.close(); }
  });
  it('initializes, lists only typed tools, and makes a structured tool call; no remote GET', async () => {
    const f = fixture(), session = await f.open();
    try {
      assert.deepEqual(await session.listTools(), [...MCP_TOOLS]);
      const result = await session.callTool('content_health', {}) as { structuredContent: { profile: string } };
      assert.equal(result.structuredContent.profile, CONTENT_MCP_PROFILE);
      await assert.rejects(session.callTool('publish_article', { arbitrary: true }));
      assert.deepEqual(f.calls, ['initialize', 'notifications/initialized', 'tools/list', 'content_health']);
    } finally { await session.close(); }
  });

  it('rejects unknown tools and external schema references before calling any tool', async () => {
    for (const opts of [{ extraTool: true }, { badSchema: true }]) {
      const f = fixture(opts), session = await f.open();
      try {
        await assert.rejects(session.listTools());
        await assert.rejects(session.callTool('content_health', {}));
        assert.deepEqual(f.calls, ['initialize', 'notifications/initialized', 'tools/list']);
      } finally { await session.close(); }
    }
  });

  it('validates structured result against the local envelope, not the permissive advertised schema or text', async () => {
    const f = fixture({ badReceipt: true }), session = await f.open();
    try {
      await session.listTools();
      await assert.rejects(session.callTool('content_health', {}));
      assert.equal(f.calls.filter(c => c === 'content_health').length, 1);
    } finally { await session.close(); }
  });

  it('never sends publication twice after auth challenge, ambiguous status or lost response', async () => {
    for (const opts of [401, 403, 404, 429, 500].map(status => ({ status }))) {
      const f = fixture(opts), session = await f.open();
      try {
        await session.listTools();
        await assert.rejects(session.callTool('publish_article', publishArgs));
        await assert.rejects(session.callTool('publish_article', publishArgs));
        assert.equal(f.calls.filter(c => c === 'publish_article').length, 1);
      } finally { await session.close(); }
    }
    const f = fixture({ lose: true }), session = await f.open();
    try {
      await session.listTools();
      await assert.rejects(session.callTool('publish_article', publishArgs));
      await assert.rejects(session.callTool('publish_article', publishArgs));
      assert.equal(f.calls.filter(c => c === 'publish_article').length, 1);
    } finally { await session.close(); }
  });
});
