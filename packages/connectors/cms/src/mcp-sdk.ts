import { Client, StreamableHTTPClientTransport, type Tool } from '@modelcontextprotocol/client';
import { CONTENT_MCP_PROFILE, MCP_TOOLS, mcpObject, type ContentMcpSessionFactory, type ContentMcpTool } from './mcp-profile.ts';
import { inspectMcpTools } from './generic-discovery.ts';

const PROTOCOL_VERSION = '2025-11-25';
const REQUEST_TIMEOUT = 10000;
const REQUEST_KEYS: Record<ContentMcpTool, readonly string[]> = {
  content_health: [],
  create_article_draft: ['idempotency_key', 'input'],
  publish_article: ['idempotency_key', 'article_id', 'input'],
  get_operation_status: ['operation_key'],
};
const ENVELOPE_KEYS = ['profile', 'status_code', 'payload', 'client_id', 'resource'] as const;
const exactKeys = (value: Record<string, unknown> | null, keys: readonly string[]): boolean =>
  !!value && Object.keys(value).length === keys.length && keys.every(k => Object.hasOwn(value, k));

/** Discovery is an untrusted description, never an executable schema. Bound the
 * walk and disallow remote references, resource identifiers and header hints.
 * Local JSON pointers from the C# exporter may be present but are not resolved. */
export function assertSafeSchema(value: unknown): void {
  let nodes = 0;
  function walk(node: unknown, depth: number): void {
    if (++nodes > 4096 || depth > 32) throw Error('MCP schema limits exceeded');
    if (node === null || typeof node !== 'object') return;
    if (Array.isArray(node)) { for (const child of node) walk(child, depth + 1); return; }
    for (const [key, child] of Object.entries(node)) {
      if (['$id', '$dynamicRef', '$recursiveRef', 'x-mcp-header'].includes(key) ||
          (key === '$ref' && (typeof child !== 'string' || !child.startsWith('#/'))))
        throw Error('MCP schema policy denied');
      walk(child, depth + 1);
    }
  }
  walk(value, 0);
}

function checkDiscovery(tool: Tool): ContentMcpTool {
  const name = tool.name as ContentMcpTool;
  if (!MCP_TOOLS.includes(name)) throw Error('Unexpected MCP tool');
  assertSafeSchema(tool.inputSchema);
  assertSafeSchema(tool.outputSchema);
  const schema = mcpObject(tool.inputSchema), output = mcpObject(tool.outputSchema);
  const props = mcpObject(schema?.['properties']) ?? {};
  if (schema?.['type'] !== 'object' ||
      !exactKeys(props, name === 'content_health' ? [] : ['request']) ||
      output?.['type'] !== 'object' || !exactKeys(mcpObject(output['properties']), ENVELOPE_KEYS))
    throw Error('MCP tool schema mismatch');
  if (name !== 'content_health' &&
      !exactKeys(mcpObject(mcpObject(props['request'])?.['properties']), REQUEST_KEYS[name]))
    throw Error('MCP request schema mismatch');
  return name;
}

/** Never hand an advertised schema to the SDK compiler. The local, reference-free
 * envelope schema is deliberately independent of the remote schema; content-v2
 * then checks exact identity, status, domain payload, receipt and approval binding. */
function localTool(name: ContentMcpTool): Tool {
  const keys = REQUEST_KEYS[name];
  const properties = Object.fromEntries(keys.map(key => [key, {
    type: key === 'input' ? 'object' : key === 'article_id' ? 'integer' : 'string',
  }]));
  return {
    name,
    inputSchema: { type: 'object', additionalProperties: false,
      properties: keys.length ? { request: { type: 'object', properties, required: [...keys], additionalProperties: false } } : {},
      required: keys.length ? ['request'] : [] },
    outputSchema: { type: 'object', additionalProperties: false,
      properties: { profile: { const: CONTENT_MCP_PROFILE }, status_code: { type: 'integer', enum: [200, 201, 403, 404, 409, 422, 503] },
        payload: { type: 'object' }, client_id: { type: 'string' }, resource: { type: 'string' } },
      required: [...ENVELOPE_KEYS] },
  };
}

/** Official TS SDK, constrained to the already authenticated and pinned resource
 * fetch supplied by content-v2. No SDK OAuth provider, discovery/refresh, general
 * network, remote schema compiler input, session resumption or write retry. */
export const createSdkContentMcpSession: ContentMcpSessionFactory = async ({ resource, fetch, signal }) => {
  const client = new Client({ name: 'studio-content', version: '0.1.0' }, {
    capabilities: {}, enforceStrictCapabilities: true,
    // Pin the MCP wire revision exercised by the C# SDK in ARCH.2A.
    // "legacy" is SDK terminology for this MCP handshake, NOT a REST fallback.
    versionNegotiation: { mode: 'legacy' }, supportedProtocolVersions: [PROTOCOL_VERSION],
    inputRequired: { autoFulfill: false }, listMaxPages: 1,
  });
  const transport = new StreamableHTTPClientTransport(new URL(resource), {
    requestInit: { redirect: 'error' }, onInsufficientScope: 'throw', maxStepUpRetries: 0,
    reconnectionOptions: { initialReconnectionDelay: 1000, maxReconnectionDelay: 1000,
      reconnectionDelayGrowFactor: 1, maxRetries: 0 },
    fetch: async (input, init) => {
      const raw = typeof input === 'string' ? input : input instanceof URL ? input.href : '';
      if (raw !== resource || signal.aborted) throw Error('MCP transport policy denied');
      // The SDK starts an optional GET SSE listener after initialized. This is
      // stateless/request-only: answer locally, never open any GET or resume stream.
      if (init?.method === 'GET' && init.body == null)
        return new Response(null, { status: 405, headers: { allow: 'POST' } });
      if (init?.method !== 'POST') throw Error('MCP transport policy denied');
      return fetch(raw, init);
    },
  });
  // Do not log SDK errors containing remote bodies/headers or secrets. Request
  // failures still reject and are classified by content-v2; the optional GET is local.
  client.onerror = () => {};
  const requestOptions = { signal, timeout: REQUEST_TIMEOUT };
  let discovered = new Set<ContentMcpTool>();
  let genericDiscovered = new Set<string>();
  let closed = false;
  try {
    await client.connect(transport, requestOptions);
    if (client.getNegotiatedProtocolVersion() !== PROTOCOL_VERSION || transport.sessionId !== undefined)
      throw Error('MCP protocol policy denied');
  } catch (error) {
    await client.close().catch(() => undefined);
    throw error;
  }
  return {
    async describeTools() {
      if (closed) throw Error('MCP session closed');
      const page = await client.listTools(undefined, requestOptions);
      if (page.nextCursor) throw Error('MCP discovery pagination denied');
      const tools = inspectMcpTools(page.tools);
      genericDiscovered = new Set(tools.map(tool => tool.name));
      return tools;
    },
    async listTools() {
      if (closed) throw Error('MCP session closed');
      discovered = new Set();
      const page = await client.listTools(undefined, requestOptions);
      if (page.nextCursor || page.tools.length > MCP_TOOLS.length) throw Error('MCP discovery policy denied');
      const names = page.tools.map(checkDiscovery);
      if (new Set(names).size !== names.length) throw Error('Duplicate MCP tools');
      discovered = new Set(names);
      return names;
    },
    async callTool(name, args) {
      if (closed || !MCP_TOOLS.includes(name) || !discovered.has(name)) throw Error('MCP tool policy denied');
      const keys = REQUEST_KEYS[name];
      if (!exactKeys(args, keys.length ? ['request'] : []) ||
          (keys.length && !exactKeys(mcpObject(args['request']), keys))) throw Error('MCP argument policy denied');
      return client.callTool({ name, arguments: args }, { ...requestOptions, toolDefinition: localTool(name) });
    },
    async callReviewedTool(name, args) {
      if (closed || !genericDiscovered.has(name) || !/^[a-zA-Z0-9_.-]{1,128}$/.test(name))
        throw Error('MCP generic tool policy denied');
      return client.callTool({ name, arguments: args }, requestOptions);
    },
    async close() {
      closed = true;
      discovered.clear();
      genericDiscovered.clear();
      await client.close();
    },
  };
};
