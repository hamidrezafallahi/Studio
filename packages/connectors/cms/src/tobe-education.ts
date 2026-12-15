import type { ConnectorContext } from '@studio/contracts';
import { Client, StreamableHTTPClientTransport, type Tool } from '@modelcontextprotocol/client';
import { assertPublicHttpsUrl } from '@studio/security';
import { readMcpDeployment } from './deployment-destination.ts';
import { EDUCATION_MCP_READ, EDUCATION_MCP_DRAFT, EDUCATION_MCP_PUBLISH, EDUCATION_MCP_TOOLS,
  MCP_RESOURCE_PATH, MCP_METADATA_PATH, articleSiteRoutes, isApprovedMcpMetadata, mcpObject,
  resourceOnlyMcpFetch, type EducationMcpTool } from './mcp-profile.ts';
import { assertSafeSchema } from './mcp-sdk.ts';
import type { CmsFetch } from './index.ts';

export interface EducationApproval { keyId: string; approvalId: string; approverId: string; issuedAt: number; expiresAt: number; signature: string }
type Kind = 'grammar' | 'vocabulary';
type Grammar = { title: string; slug: string; summary: string; level: string; body: string; languageId?: number; relatedCourseId?: number;
  practice?: { prompt: string; options: string[]; correctIndex: number; explanation?: string }[] };
type Vocabulary = { word: string; meaning: string; ipa?: string; example?: string; level?: string; partOfSpeech?: string; languageId?: number };
export type EducationOperation =
  | { tool: 'create_grammar_draft'; input: Grammar }
  | { tool: 'create_vocabulary_draft'; input: Vocabulary }
  | { tool: 'revise_grammar_draft'; request: { id: number; expectedSnapshot: string; input: Grammar } }
  | { tool: 'revise_vocabulary_draft'; request: { id: number; expectedSnapshot: string; input: Vocabulary } }
  | { tool: 'list_owned_education'; request: { kind: Kind; afterId?: number; limit?: number; query?: string; languageId?: number } }
  | { tool: 'get_owned_education'; request: { kind: Kind; id: number } }
  | { tool: 'check_education_duplicate'; request: { kind: Kind; key: string; languageId: number } }
  | { tool: 'publish_owned_education'; request: { kind: Kind; id: number; expectedSnapshot: string; approval: EducationApproval } };
type Row = Record<string, unknown>;
const PROFILE = 'content-education-v1';
const schemaKeys = ['profile', 'status_code', 'payload', 'client_id', 'resource'];
const exact = (row: Row | null, keys: readonly string[]) => !!row &&
  Object.keys(row).length === keys.length && keys.every(k => Object.hasOwn(row,k));
const has = (names: readonly string[], name: string) => names.includes(name);
const rootArg = (name: EducationMcpTool) => name.startsWith('create_') ? 'input' : 'request';
const statuses = [200, 201, 403, 404, 409, 422, 503];
export const educationApprovalMessage = (resource: string, client: string, kind: Kind, id: number,
  snapshot: string, approval: EducationApproval): Buffer => Buffer.from([
  'content-education-approval-v1', resource, client, kind, String(id), snapshot, approval.keyId,
  approval.approvalId, approval.approverId, String(approval.issuedAt), String(approval.expiresAt),
].join('\n'), 'utf8');

/** Explicit server-side education connector. The operator owns the destination and OAuth grant.
 * It never generates approval signatures, broadens the article profile or retries writes.
 * A caller may reconcile an uncertain operation using the owned snapshot/duplicate tools.
 */
export async function callTobeEducation(ctx: ConnectorContext, op: EducationOperation,
  options: { fetch?: CmsFetch } = {}): Promise<{ status: number; payload: Row }> {
  const cfg = ctx.connection.config;
  if (ctx.connection.provider !== 'cms' || cfg['protocol'] !== PROFILE ||
      typeof cfg['base_url'] !== 'string' || typeof cfg['client_id'] !== 'string' ||
      !/^workload-[a-z0-9][a-z0-9._-]{0,54}$/.test(cfg['client_id']) ||
      !exact(mcpObject(cfg), ['protocol','base_url','client_id']) || !has(EDUCATION_MCP_TOOLS, op.tool))
    throw Error('Education destination denied');
  const url = assertPublicHttpsUrl(cfg['base_url']);
  const origin = url.origin, clientId = cfg['client_id'], resource = origin + MCP_RESOURCE_PATH;
  if (url.pathname !== '/' || url.search || url.hash ||
      !(process.env['STUDIO_CONTENT_MCP_ORIGINS'] ?? '').split(',').map(s => s.trim()).includes(origin))
    throw Error('Education origin denied');
  const destination = readMcpDeployment(ctx.connection, origin, clientId);
  if (!destination || destination.site !== 'tobe') throw Error('Education deployment denied');
  const transport = options.fetch ?? destination.transport;
  const signal = ctx.signal ?? new AbortController().signal;
  const route = articleSiteRoutes('tobe');
  const draft = has(EDUCATION_MCP_DRAFT, op.tool), publishing = has(EDUCATION_MCP_PUBLISH, op.tool);
  const scope = ['education.read', ...(draft ? ['education.draft.write'] : []), ...(publishing ? ['education.publish'] : [])];
  const allowed: readonly string[] = [...EDUCATION_MCP_READ, ...(draft ? EDUCATION_MCP_DRAFT : []), ...(publishing ? EDUCATION_MCP_PUBLISH : [])];
  const wire = async (path: string, init: RequestInit): Promise<Row> => {
    const response = await transport(origin + path, { ...init, redirect: 'error',
      signal: AbortSignal.any([signal, AbortSignal.timeout(10000)]) });
    if (!response.ok) throw Error('Education admission denied');
    const raw = await response.text();
    if (Buffer.byteLength(raw) > 128 * 1024) throw Error('Education response limit');
    const row = mcpObject(JSON.parse(raw)); if (!row) throw Error('Education response invalid'); return row;
  };
  const metadata = await wire(MCP_METADATA_PATH, { method: 'GET', headers: { accept: 'application/json' } });
  const issuer = await wire(route.metadata, { method: 'GET', headers: { accept: 'application/json' } });
  if (!isApprovedMcpMetadata(resource, metadata, issuer, 'tobe') ||
      !Array.isArray(metadata['scopes_supported']) || !scope.every(s => (metadata['scopes_supported'] as unknown[]).includes(s)))
    throw Error('Education metadata denied');
  const secret = await ctx.resolveSecret();
  if (!secret) throw Error('Education credential unavailable');
  const token = await wire(route.issuer + 'token', { method: 'POST', headers: { accept: 'application/json', 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'client_credentials', client_id: clientId, client_secret: secret, resource, scope: scope.join(' ') }).toString() });
  const access = token['access_token'];
  if (typeof access !== 'string' || !access || access.length > 32768 || /[\s\x00-\x1f\x7f]/.test(access) ||
      String(token['token_type']).toLowerCase() !== 'bearer' || !Number.isSafeInteger(token['expires_in']) ||
      Number(token['expires_in']) < 1 || Number(token['expires_in']) > 300 || token['refresh_token'] !== undefined)
    throw Error('Education token invalid');
  const bounded = resourceOnlyMcpFetch(resource, access, transport, signal, 'education');
  const sdk = new Client({ name: 'studio-education', version: '0.1.0' }, { capabilities: {}, enforceStrictCapabilities: true,
    versionNegotiation: { mode: 'legacy' }, supportedProtocolVersions: ['2025-11-25'], inputRequired: { autoFulfill: false }, listMaxPages: 1 });
  sdk.onerror = () => {};
  const session = new StreamableHTTPClientTransport(new URL(resource), {
    requestInit: { redirect: 'error' }, onInsufficientScope: 'throw', maxStepUpRetries: 0,
    reconnectionOptions: { initialReconnectionDelay: 1000, maxReconnectionDelay: 1000, reconnectionDelayGrowFactor: 1, maxRetries: 0 },
    fetch: async (input, init) => {
      const raw = typeof input === 'string' ? input : input instanceof URL ? input.href : '';
      if (raw !== resource || signal.aborted) throw Error('Education transport denied');
      if (init?.method === 'GET' && init.body == null) return new Response(null, { status: 405, headers: { allow: 'POST' } });
      if (init?.method !== 'POST') throw Error('Education transport denied');
      return bounded(raw, init);
    },
  });
  const requestOptions = { signal, timeout: 10000 };
  let dispatched = false;
  try {
    await sdk.connect(session, requestOptions);
    if (sdk.getNegotiatedProtocolVersion() !== '2025-11-25' || session.sessionId !== undefined) throw Error('Education protocol denied');
    const page = await sdk.listTools(undefined, requestOptions);
    if (page.nextCursor || page.tools.length !== allowed.length ||
        new Set(page.tools.map(t => t.name)).size !== allowed.length || page.tools.some(t => !allowed.includes(t.name)))
      throw Error('Education discovery denied');
    for (const t of page.tools) {
      assertSafeSchema(t.inputSchema); assertSafeSchema(t.outputSchema);
      if (!exact(mcpObject(t.inputSchema.properties), [rootArg(t.name as EducationMcpTool)]) ||
          !exact(mcpObject(t.outputSchema?.properties), schemaKeys)) throw Error('Education schema denied');
    }
    const root = rootArg(op.tool);
    const argument = 'input' in op ? op.input : op.request;
    if (!mcpObject(argument)) throw Error('Education argument invalid');
    const definition: Tool = { name: op.tool, inputSchema: { type: 'object', additionalProperties: false,
      properties: { [root]: { type: 'object' } }, required: [root] },
      outputSchema: { type: 'object', additionalProperties: false, properties: {
        profile: { const: PROFILE }, status_code: { type: 'integer', enum: statuses },
        payload: { type: 'object' }, client_id: { type: 'string' }, resource: { type: 'string' },
      }, required: schemaKeys } };
    dispatched = true;
    const result = await sdk.callTool({ name: op.tool, arguments: { [root]: argument } }, { ...requestOptions, toolDefinition: definition });
    const row = mcpObject(result.structuredContent), payload = mcpObject(row?.['payload']);
    if (!exact(row, schemaKeys) || !payload || row!['profile'] !== PROFILE || row!['client_id'] !== clientId || row!['resource'] !== resource ||
        !statuses.includes(Number(row!['status_code'])) || (result.isError === true) !== (Number(row!['status_code']) >= 400))
      throw Error('Education receipt invalid');
    const status = Number(row!['status_code']);
    if (status < 400 && op.tool !== 'list_owned_education' && op.tool !== 'check_education_duplicate' &&
        (!Number.isSafeInteger(payload['id']) || Number(payload['id']) <= 0 ||
          typeof payload['snapshot_hash'] !== 'string' || !/^[a-f0-9]{64}$/.test(payload['snapshot_hash']) ||
          !['draft','published'].includes(String(payload['status'])))) throw Error('Education receipt invalid');
    if (status < 400 && op.tool === 'publish_owned_education' &&
        (payload['id'] !== op.request.id || payload['kind'] !== op.request.kind || payload['status'] !== 'published'))
      throw Error('Education publication receipt invalid');
    return { status, payload };
  } catch {
    throw Error(dispatched && (draft || publishing) ? 'Education operation uncertain; reconcile by snapshot before retry' : 'Education operation denied');
  } finally { await sdk.close().catch(() => undefined); }
}
