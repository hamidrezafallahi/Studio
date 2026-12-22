import type { CmsFetch } from './index.ts';

export const CONTENT_MCP_PROFILE = 'content-article-mcp-v1';
export const MCP_RESOURCE_PATH = '/mcp/service';
export const MCP_METADATA_PATH = '/.well-known/oauth-protected-resource/mcp/service';
export const MCP_ISSUER_PATH = '/api/service-identity/';
export const MCP_AUTH_METADATA_PATH = '/.well-known/oauth-authorization-server/api/service-identity/';
export type ArticleSite = 'luca' | 'tobe';
export const articleSite = (value: unknown): ArticleSite | null =>
  value === undefined || value === 'luca' ? 'luca' : value === 'tobe' ? 'tobe' : null;
export const articleSiteRoutes = (site: ArticleSite = 'luca') => site === 'tobe'
  ? { issuer: '/api/mcp-identity/', metadata: '/.well-known/oauth-authorization-server/api/mcp-identity/', article: '/articles/' }
  : { issuer: MCP_ISSUER_PATH, metadata: MCP_AUTH_METADATA_PATH, article: '/fa/blog/' };
export const MCP_TOOLS = ['content_health', 'create_article_draft', 'publish_article', 'get_operation_status'] as const;
export type ContentMcpTool = typeof MCP_TOOLS[number];
export const EDUCATION_MCP_READ = ['list_owned_education', 'get_owned_education', 'check_education_duplicate'] as const;
export const EDUCATION_MCP_DRAFT = ['create_grammar_draft', 'create_vocabulary_draft', 'revise_grammar_draft', 'revise_vocabulary_draft'] as const;
export const EDUCATION_MCP_PUBLISH = ['publish_owned_education'] as const;
export const EDUCATION_MCP_TOOLS = [...EDUCATION_MCP_READ, ...EDUCATION_MCP_DRAFT, ...EDUCATION_MCP_PUBLISH] as const;
export type EducationMcpTool = typeof EDUCATION_MCP_TOOLS[number];
export type ContentMcpArguments = Record<string, unknown>;

/** Narrow SDK seam, not a JSON-RPC implementation. Only composition root can supply a factory.
 * It must use the provided bounded resource-only transport, never global fetch or auth retries.
 * No general-purpose tool execution, client sampling, elicitation, or remote schema execution. */
export interface ContentMcpSession {
  listTools(): Promise<readonly string[]>;
  describeTools?(): Promise<readonly import('./generic-discovery.ts').DiscoveredMcpTool[]>;
  callTool(name: ContentMcpTool, args: ContentMcpArguments): Promise<unknown>;
  /** Generic profile only: caller must recheck discovery and selected mapping. */
  callReviewedTool?(name: string, args: ContentMcpArguments): Promise<unknown>;
  close(): Promise<void>;
}
export type ContentMcpSessionFactory = (options: {
  resource: string;
  fetch: CmsFetch;
  signal: AbortSignal;
}) => Promise<ContentMcpSession>;

export function isSignedContentProtocol(value: unknown): boolean {
  return value === 'content-article-v2' || value === CONTENT_MCP_PROFILE;
}

type Row = Record<string, unknown>;
export const mcpObject = (value: unknown): Row | null =>
  value !== null && typeof value === 'object' && !Array.isArray(value) ? value as Row : null;

export function isApprovedMcpMetadata(resource: string, metadata: Row, issuerMetadata: Row, site: ArticleSite = 'luca'): boolean {
  const origin = new URL(resource).origin, issuer = origin + articleSiteRoutes(site).issuer;
  return resource === origin + MCP_RESOURCE_PATH &&
    metadata['resource'] === resource &&
    Array.isArray(metadata['authorization_servers']) &&
    metadata['authorization_servers'].length === 1 && metadata['authorization_servers'][0] === issuer &&
    Array.isArray(metadata['bearer_methods_supported']) && metadata['bearer_methods_supported'].includes('header') &&
    issuerMetadata['issuer'] === issuer && issuerMetadata['token_endpoint'] === issuer + 'token' &&
    Array.isArray(issuerMetadata['grant_types_supported']) && issuerMetadata['grant_types_supported'].includes('client_credentials');
}

/** Validate only structuredContent. Text/tool annotations are untrusted and never treated as receipts. */
export function readMcpEnvelope(value: unknown, clientId: string, resource: string): { status: number; payload: Row } | null {
  const result = mcpObject(value), envelope = mcpObject(result?.['structuredContent']);
  if (!result || !envelope || envelope['profile'] !== CONTENT_MCP_PROFILE ||
      !Number.isInteger(envelope['status_code'])) return null;
  const status = Number(envelope['status_code']), payload = mcpObject(envelope['payload']);
  if (!payload || ![200, 201, 403, 404, 409, 422, 503].includes(status) ||
      (status >= 400 ? result['isError'] !== true : result['isError'] === true)) return null;
  // Adapter-level denials can have null identities. Never accept those as a positive receipt.
  if (envelope['client_id'] !== clientId || envelope['resource'] !== resource) return null;
  return { status, payload };
}

/** Enforce the resource at the actual SDK network boundary. A repeated POST for any
 * side-effecting tool is denied locally even if an SDK attempts auth/reconnect retry.
 * No redirect, metadata fallback, session-resumption GET or alternate origin. */
export function resourceOnlyMcpFetch(resource: string, access: string, transport: CmsFetch,
  signal: AbortSignal, profile: 'article' | 'education' = 'article'): CmsFetch {
  const sent = new Set<string>();
  return async (raw, init) => {
    if (raw !== resource || (init.method ?? 'GET') !== 'POST' || typeof init.body !== 'string' ||
        Buffer.byteLength(init.body) > 1024 * 1024) throw Error('MCP transport policy denied');
    const rpc = mcpObject(JSON.parse(init.body));
    if (!rpc || rpc['jsonrpc'] !== '2.0') throw Error('MCP transport policy denied');
    const method = rpc['method'];
    if (!['initialize', 'notifications/initialized', 'server/discover', 'tools/list', 'tools/call', 'ping', 'notifications/cancelled'].includes(String(method)))
      throw Error('MCP transport policy denied');
    if (method === 'tools/call') {
      const params = mcpObject(rpc['params']), name = params?.['name'];
      const allowed: readonly string[] = profile === 'education' ? EDUCATION_MCP_TOOLS : MCP_TOOLS;
      if (typeof name !== 'string' || !allowed.includes(name)) throw Error('MCP transport policy denied');
      if (profile === 'education' ? !(EDUCATION_MCP_READ as readonly string[]).includes(name) :
          name === 'create_article_draft' || name === 'publish_article') {
        if (sent.has(name)) throw Error('MCP write replay blocked');
        sent.add(name);
      }
    }
    const headers = new Headers(init.headers);
    // SDK-provided headers may not override identity, target, or host.
    for (const name of headers.keys()) {
      if (!['accept','content-type','mcp-protocol-version','authorization','user-agent'].includes(name))
        throw Error('MCP transport header denied');
    }
    headers.set('authorization', 'Bearer ' + access);
    const timeout = AbortSignal.timeout(10000);
    const response = await transport(resource, { method: 'POST', headers, body: init.body,
      redirect: 'error', signal: AbortSignal.any([signal, timeout, ...(init.signal ? [init.signal] : [])]) });
    if (response.status >= 300 && response.status < 400) throw Error('MCP redirect denied');
    if (response.headers.has('mcp-session-id')) throw Error('MCP stateful transport denied');
    return response;
  };
}
