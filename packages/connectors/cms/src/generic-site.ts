import type { ConnectorContext, ConnectorManifest, ConnectorPort, ConnectionHealth, DiscoveredCapability, PublishInput } from '@studio/contracts';
import { createHash } from 'node:crypto';
import { StudioError } from '@studio/contracts';
import { assertPublicHttpsUrl } from '@studio/security';
import type { CmsConnectorOptions, CmsFetch } from './index.ts';
import { pinnedHttps } from './v2-transport.ts';
import { resourceOnlyMcpFetch } from './mcp-profile.ts';
import { prepareMappedDraftRequest } from './generic-discovery.ts';

export const GENERIC_MCP_PROTOCOL = 'mcp-generic-v1';
type ObjectRow = Record<string, unknown>;
const object = (value: unknown): ObjectRow | null => value && typeof value === 'object' && !Array.isArray(value) ? value as ObjectRow : null;

function connectionConfig(ctx: ConnectorContext) {
  const config = ctx.connection.config;
  if (config['protocol'] !== GENERIC_MCP_PROTOCOL || typeof config['base_url'] !== 'string' ||
      typeof config['client_id'] !== 'string' || !/^[A-Za-z0-9._-]{1,128}$/.test(config['client_id']))
    throw new StudioError('VALIDATION_FAILED');
  const resource = assertPublicHttpsUrl(config['base_url']);
  if (resource.search || resource.hash || resource.pathname === '/' || resource.pathname.includes('//') || resource.href.length > 2048)
    throw new StudioError('VALIDATION_FAILED');
  const scope = config['scope'];
  if (scope !== undefined && (typeof scope !== 'string' || scope.length > 200 || !/^[A-Za-z0-9._: -]*$/.test(scope)))
    throw new StudioError('VALIDATION_FAILED');
  return { resource: resource.href, origin: resource.origin, path: resource.pathname,
    clientId: config['client_id'], scope: typeof scope === 'string' ? scope.trim() : '' };
}

/** Standard same-origin OAuth metadata. No site-specific route or server source. */
export function createGenericMcpSite(manifest: ConnectorManifest, options: CmsConnectorOptions): ConnectorPort {
  const transport: CmsFetch = options.fetch ?? pinnedHttps;
  async function json(url: string, init: RequestInit): Promise<ObjectRow> {
    const response = await transport(url, { ...init, redirect: 'error', signal: AbortSignal.any([
      AbortSignal.timeout(10000), ...(init.signal ? [init.signal] : []),
    ]) });
    if (!response.ok || response.status >= 300) throw Error('MCP metadata unavailable');
    const raw = await response.text();
    if (Buffer.byteLength(raw) > 128 * 1024) throw Error('MCP response too large');
    const value = object(JSON.parse(raw));
    if (!value) throw Error('Invalid MCP metadata');
    return value;
  }
  async function withSession<T>(ctx: ConnectorContext,
    run: (session: Awaited<ReturnType<NonNullable<CmsConnectorOptions['mcpSessionFactory']>>>) => Promise<T>): Promise<T> {
    const site = connectionConfig(ctx);
    if (!options.mcpSessionFactory) throw Error('MCP SDK unavailable');
    const protectedUrl = site.origin + '/.well-known/oauth-protected-resource' + site.path;
    const protectedMeta = await json(protectedUrl, { method: 'GET', headers: { accept: 'application/json' }, signal: ctx.signal });
    const issuers = protectedMeta['authorization_servers'];
    if (protectedMeta['resource'] !== site.resource || !Array.isArray(issuers) || issuers.length !== 1 || typeof issuers[0] !== 'string')
      throw Error('Invalid MCP resource metadata');
    const issuer = assertPublicHttpsUrl(issuers[0]);
    if (issuer.origin !== site.origin || issuer.search || issuer.hash) throw Error('MCP issuer origin denied');
    const authorizationUrl = site.origin + '/.well-known/oauth-authorization-server' + issuer.pathname;
    const authorizationMeta = await json(authorizationUrl, { method: 'GET', headers: { accept: 'application/json' }, signal: ctx.signal });
    const tokenEndpoint = authorizationMeta['token_endpoint'];
    if (authorizationMeta['issuer'] !== issuer.href || typeof tokenEndpoint !== 'string' ||
        !Array.isArray(authorizationMeta['grant_types_supported']) ||
        !authorizationMeta['grant_types_supported'].includes('client_credentials')) throw Error('Unsupported MCP authorization');
    const tokenUrl = assertPublicHttpsUrl(tokenEndpoint);
    if (tokenUrl.origin !== site.origin || tokenUrl.search || tokenUrl.hash) throw Error('MCP token origin denied');
    const secret = await ctx.resolveSecret();
    if (!secret) throw Error('MCP credential missing');
    const token = await json(tokenUrl.href, { method: 'POST', headers: { accept: 'application/json', 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ grant_type: 'client_credentials', client_id: site.clientId,
        client_secret: secret, resource: site.resource, ...(site.scope ? { scope: site.scope } : {}) }).toString(), signal: ctx.signal });
    if (token['token_type'] !== 'Bearer' || typeof token['access_token'] !== 'string' ||
        token['access_token'].length > 32768 || !/^[^\s\x00-\x1f\x7f]+$/.test(token['access_token']))
      throw Error('Invalid MCP token');
    const signal = ctx.signal ?? new AbortController().signal;
    const session = await options.mcpSessionFactory({ resource: site.resource,
      fetch: resourceOnlyMcpFetch(site.resource, token['access_token'], transport, signal), signal });
    try {
      return await run(session);
    } finally { await session.close().catch(() => undefined); }
  }
  async function describe(ctx: ConnectorContext) {
    return withSession(ctx, async session => {
      if (!session.describeTools) throw Error('MCP SDK cannot describe tools');
      return session.describeTools();
    });
  }
  async function createArticleDraft(ctx: ConnectorContext, input: PublishInput) {
    if (input.action !== 'draft_write' || !ctx.articleOperation ||
        ctx.articleOperation.intent_id !== input.intent_id ||
        ctx.articleOperation.content_id !== input.content.content_id ||
        ctx.articleOperation.revision !== input.content.revision ||
        ctx.articleOperation.content_hash !== input.content.hash || input.content.media.length)
      throw new StudioError('VALIDATION_FAILED');
    const raw = object(ctx.connection.config['mcp_article_mapping']);
    if (!raw || typeof raw['schema_hash'] !== 'string' || typeof raw['draft_tool'] !== 'string' ||
        !Array.isArray(raw['fields']) || !object(raw['field_roles']) ||
        (!object(raw['receipt_paths']) && typeof raw['draft_receipt_path'] !== 'string'))
      throw new StudioError('VALIDATION_FAILED');
    const receiptPath = raw['draft_receipt_path'] ?? object(raw['receipt_paths'])?.['draft_id'];
    if (typeof receiptPath !== 'string' || !/^[A-Za-z0-9_.-]{1,512}$/.test(receiptPath))
      throw new StudioError('VALIDATION_FAILED');
    const fields = raw['fields'] as Parameters<typeof prepareMappedDraftRequest>[0]['fields'];
    const roles = raw['field_roles'] as Parameters<typeof prepareMappedDraftRequest>[0]['field_roles'];
    return withSession(ctx, async session => {
      if (!session.describeTools || !session.callReviewedTool) throw new StudioError('UNSUPPORTED_CAPABILITY');
      const tools = await session.describeTools();
      if (createHash('sha256').update(JSON.stringify(tools)).digest('hex') !== raw['schema_hash'] ||
          !tools.some(tool => tool.name === raw['draft_tool'])) throw new StudioError('STALE_REVISION');
      const args = prepareMappedDraftRequest({ fields, field_roles: roles }, input.content.text, {
        providerKey: input.idempotency_key, contentId: input.content.content_id,
        revision: input.content.revision, intentId: input.intent_id, contentHash: input.content.hash,
      });
      const result = object(await session.callReviewedTool(raw['draft_tool'] as string, args));
      const output = object(result?.['structuredContent']);
      let value: unknown = output;
      for (const part of receiptPath.split('.')) value = object(value)?.[part];
      const statusCode = output?.['status_code'];
      const responseResource = output?.['resource'];
      if (result?.['isError'] === true ||
          (statusCode !== undefined && (!Number.isInteger(statusCode) || Number(statusCode) < 200 || Number(statusCode) >= 300)) ||
          (responseResource !== undefined && responseResource !== ctx.connection.config['base_url']) ||
          !(typeof value === 'string' && value.trim() && value.length <= 512 ||
            typeof value === 'number' && Number.isSafeInteger(value) && value > 0))
        throw new StudioError('UNKNOWN_OUTCOME');
      return { status: 'succeeded' as const, error_code: null, external_id: String(value), external_url: null,
        provider_request_id: input.idempotency_key, retry_after: null, cost_actual: null, evidence_ref: null };
    });
  }
  const blocked = (ctx: ConnectorContext, ok: boolean): DiscoveredCapability[] => manifest.capabilities.map(c => ({
    action: c.action, status: c.action === 'site_inspect' && ok ? 'verified' : c.action === 'article_export' ? 'manual_only' : 'needs_access',
    reason_code: c.action === 'site_inspect' && ok ? 'MCP_TOOLS_DISCOVERED' : 'ARTICLE_MAPPING_REQUIRED',
    limits: {}, scopes: [], evidence_url: null, verified_at: c.action === 'site_inspect' && ok ? ctx.now().toISOString() : null,
    expires_at: null,
  }));
  return {
    manifest,
    describeMcpTools: describe,
    createArticleDraft,
    async validateConnection(ctx): Promise<ConnectionHealth> {
      const checked_at = ctx.now().toISOString();
      try {
        await describe(ctx);
        return { ok: true, status: 'healthy', error_code: null, checked_at, account_label: new URL(connectionConfig(ctx).resource).hostname, expires_at: null };
      } catch {
        return { ok: false, status: 'not_configured', error_code: 'VALIDATION_FAILED', checked_at, account_label: null, expires_at: null };
      }
    },
    async discoverCapabilities(ctx) { const health = await this.validateConnection(ctx); return blocked(ctx, health.ok); },
    async prepareMedia() { return { ok: false, provider_media_ids: [], items: [], error_code: 'UNSUPPORTED_CAPABILITY' }; },
    async publish() { return { status: 'failed', error_code: 'UNSUPPORTED_CAPABILITY', external_id: null, external_url: null, provider_request_id: null, retry_after: null, cost_actual: null, evidence_ref: null }; },
    async getOperationStatus() { return { status: 'failed', error_code: 'UNSUPPORTED_CAPABILITY', external_id: null, external_url: null, provider_request_id: null, retry_after: null, cost_actual: null, evidence_ref: null }; },
    async fetchMetrics(ctx) { return { source: 'cms', is_sample: false, fetched_at: ctx.now().toISOString(), points: [] }; },
    async listConversations() { return { items: [], next_cursor: null }; },
    async sendReply() { return { status: 'failed', error_code: 'UNSUPPORTED_CAPABILITY', external_id: null, external_url: null, provider_request_id: null, retry_after: null, cost_actual: null, evidence_ref: null }; },
    async revoke() { return { revoked: true }; },
  };
}
