import type {
  ConnectionHealth,
  ConnectorContext,
  ConnectorManifest,
  ConnectorPort,
  ConnectorResult,
  DiscoveredCapability,
  ErrorCode,
  MetricsBatch,
  OperationQuery,
  PublishInput,
} from '@studio/contracts';
import { StudioError } from '@studio/contracts';
import { CONTENT_PROTOCOL, createContentV2 } from './content-v2.ts';
import { CONTENT_MCP_PROFILE, type ContentMcpSessionFactory } from './mcp-profile.ts';
import { createGenericMcpSite, GENERIC_MCP_PROTOCOL } from './generic-site.ts';
export { CONTENT_MCP_PROFILE, MCP_RESOURCE_PATH, articleSiteRoutes, isSignedContentProtocol, type ContentMcpSessionFactory } from './mcp-profile.ts';
export { CONTENT_PROTOCOL, parseSignedArticleText, signedArticleTextReady, signedArticleTextIssue, signedArticleSlug, renderSignedArticleDraft } from './content-v2.ts';
export { suggestArticleTools, articleInputFields, articleOutputFields, operationKeyPrefix, validPublishInputMapping, validStatusMapping, interpretStatusReceipt, suggestArticleFieldRole, renderMappedArticleDraft, prepareMappedDraftRequest, ARTICLE_FIELD_ROLES } from './generic-discovery.ts';
export type { ArticleInputField, ArticleFieldRole } from './generic-discovery.ts';
export { readMcpDeployment } from './deployment-destination.ts';
export { createSdkContentMcpSession } from './mcp-sdk.ts';
export { readArticleAuthority, articleOperationKey, signArticleApproval, articleApprovalMessage, articleReceiptHash, type ArticleAuthority } from './approval.ts';
import { assertPublicHttpsUrl, assertRelativeApiPath, isTestOnlyHostname, joinUrl } from '@studio/security';

/**
 * کانکتور سایت اختصاصی (provider `cms`) — قرارداد studio-article-v1.
 * وردپرس پیاده نشده است (تصمیم مالک 2026-12-01: سایت‌ها API خودشان را دارند).
 * هیچ آزمون حساب واقعی در این بسته نیست؛ fetch تزریقی / mock گواه اتصال زنده نیست.
 */

export const CMS_PROTOCOL = 'studio-article-v1';

export const cmsManifest: ConnectorManifest = {
  provider_id: 'cms',
  title_fa: 'سایت اختصاصی (API مقاله)',
  auth_kind: 'api_key',
  cost_model: 'free',
  docs_url: null,
  checked_at: '2026-12-01',
  is_sample: false,
  implemented: true,
  capabilities: [
    { action: 'site_inspect', title_fa: 'کشف سلامت API سایت', status: 'needs_access', reason_code: 'NO_SITE_CONNECTED', fallback_fa: 'ورود دستی مشخصات سایت' },
    { action: 'draft_write', title_fa: 'ثبت پیش‌نویس مقاله', status: 'needs_access', reason_code: 'NO_SITE_CONNECTED', fallback_fa: 'فایل مقاله برای انتشار دستی' },
    { action: 'article_publish', title_fa: 'انتشار مقاله پس از تأیید استودیو', status: 'needs_access', reason_code: 'NO_SITE_CONNECTED', fallback_fa: 'انتشار دستی مالک از پیش‌نویس' },
    { action: 'article_export', title_fa: 'خروجی مقاله بدون API', status: 'manual_only', reason_code: 'NO_STANDARD_ENDPOINT', fallback_fa: 'فایل HTML/Markdown' },
  ],
};

const DEFAULT_PATHS = {
  inspect: '/studio/v1/health',
  draft: '/studio/v1/articles',
  publish: '/studio/v1/articles/{id}/publish',
  status: '/studio/v1/operations/{key}',
} as const;

export type CmsFetch = (input: string, init: RequestInit) => Promise<Response>;

export interface CmsConnectorOptions {
  /** فقط آزمون: جایگزین fetch سراسری. گواه شبکهٔ واقعی نیست. */
  fetch?: CmsFetch;
  /** Explicit operator allowlist; production defaults to STUDIO_CONTENT_V2_ORIGINS. */
  allowedV2Origins?: readonly string[];
  /** MCP has its own explicit operator allowlist. No REST fallback. */
  allowedMcpOrigins?: readonly string[];
  /** Server composition requires exact operator-owned tenant/connection route. */
  requireMcpDestination?: boolean;
  /** Internal SDK composition seam; provided by the runtime, or a test-only injected session. */
  mcpSessionFactory?: ContentMcpSessionFactory;
}

interface SiteConfig {
  base: URL;
  inspectPath: string;
  draftPath: string;
  publishPath: string;
  statusPath: string;
}

function str(config: Readonly<Record<string, unknown>>, key: string, fallback: string): string {
  const value = config[key];
  return typeof value === 'string' && value.trim() ? value.trim() : fallback;
}

function readSiteConfig(ctx: ConnectorContext): SiteConfig {
  const raw = ctx.connection.config['base_url'];
  if (typeof raw !== 'string' || !raw.trim()) {
    throw new StudioError('VALIDATION_FAILED', {
      message_fa: 'نشانی پایهٔ HTTPS سایت (base_url) در تنظیم اتصال لازم است.',
    });
  }
  const base = assertPublicHttpsUrl(raw.trim());
  return {
    base,
    inspectPath: assertRelativeApiPath(str(ctx.connection.config, 'inspect_path', DEFAULT_PATHS.inspect)),
    draftPath: assertRelativeApiPath(str(ctx.connection.config, 'draft_path', DEFAULT_PATHS.draft)),
    publishPath: assertRelativeApiPath(str(ctx.connection.config, 'publish_path', DEFAULT_PATHS.publish)),
    statusPath: assertRelativeApiPath(str(ctx.connection.config, 'status_path', DEFAULT_PATHS.status)),
  };
}

function fillPath(template: string, vars: Record<string, string>): string {
  return template.replace(/\{([a-z]+)\}/gi, (_, name: string) => encodeURIComponent(vars[name] ?? ''));
}

function result(partial: Partial<ConnectorResult> & Pick<ConnectorResult, 'status'>): ConnectorResult {
  return {
    external_id: null,
    external_url: null,
    provider_request_id: null,
    retry_after: null,
    error_code: null,
    cost_actual: null,
    evidence_ref: null,
    ...partial,
  };
}

const failed = (error_code: ErrorCode, retry_after: number | null = null): ConnectorResult =>
  result({ status: 'failed', error_code, retry_after });

function titleFrom(text: string): string {
  const line = text.split(/\r?\n/).map((item) => item.trim()).find(Boolean) ?? 'بدون عنوان';
  return line.slice(0, 200);
}

function retryAfter(response: Response): number | null {
  const raw = response.headers.get('retry-after');
  if (!raw) return null;
  const seconds = Number(raw);
  return Number.isFinite(seconds) ? Math.max(1, Math.round(seconds)) : 30;
}

function mapHttpError(response: Response): ConnectorResult {
  if (response.status === 401 || response.status === 403) return failed('AUTH_EXPIRED');
  if (response.status === 402) return failed('QUOTA_EXHAUSTED');
  if (response.status === 404) return failed('NOT_FOUND');
  if (response.status === 429) return failed('RATE_LIMITED', retryAfter(response) ?? 30);
  if (response.status >= 500) return failed('PROVIDER_UNAVAILABLE', 60);
  return failed('UNKNOWN_OUTCOME');
}

interface ArticlePayload {
  id?: unknown;
  url?: unknown;
  status?: unknown;
  protocol?: unknown;
}

function asArticle(body: unknown): { id: string; url: string | null; status: string } | null {
  if (!body || typeof body !== 'object') return null;
  const row = body as ArticlePayload;
  if (typeof row.id !== 'string' || row.id.length === 0) return null;
  return {
    id: row.id,
    url: typeof row.url === 'string' ? row.url : null,
    status: typeof row.status === 'string' ? row.status : 'unknown',
  };
}

function createLegacyCmsConnector(options: CmsConnectorOptions = {}): ConnectorPort {
  const transport = options.fetch ?? (globalThis.fetch as CmsFetch);

  const request = async (
    ctx: ConnectorContext,
    site: SiteConfig,
    method: string,
    path: string,
    body: unknown | undefined,
    idempotencyKey: string | null,
  ): Promise<{ ok: true; json: unknown; response: Response } | { ok: false; result: ConnectorResult }> => {
    const token = await ctx.resolveSecret();
    if (!token) {
      return { ok: false, result: failed('AUTH_EXPIRED') };
    }
    const url = joinUrl(site.base, path);
    if (url.origin !== site.base.origin) {
      return {
        ok: false,
        result: result({
          status: 'failed',
          error_code: 'VALIDATION_FAILED',
        }),
      };
    }
    if (!isTestOnlyHostname(url.hostname) && options.fetch === undefined) {
      // fetch واقعی: redirect را دنبال نکن (SSRF از طریق 3xx).
    }
    const headers: Record<string, string> = {
      accept: 'application/json',
      authorization: `Bearer ${token}`,
      'x-studio-protocol': CMS_PROTOCOL,
    };
    if (idempotencyKey) headers['idempotency-key'] = idempotencyKey;
    if (body !== undefined) headers['content-type'] = 'application/json';
    let response: Response;
    try {
      response = await transport(url.toString(), {
        method,
        headers,
        body: body === undefined ? undefined : JSON.stringify(body),
        redirect: 'error',
        signal: ctx.signal,
      });
    } catch {
      return { ok: false, result: failed('PROVIDER_UNAVAILABLE', 60) };
    }
    if (response.type === 'opaqueredirect' || (response.status >= 300 && response.status < 400)) {
      return { ok: false, result: failed('VALIDATION_FAILED') };
    }
    if (!response.ok) return { ok: false, result: mapHttpError(response) };
    let json: unknown = null;
    const text = await response.text();
    if (text.trim()) {
      try {
        json = JSON.parse(text) as unknown;
      } catch {
        return { ok: false, result: failed('UNKNOWN_OUTCOME') };
      }
    }
    return { ok: true, json, response };
  };

  const capabilityList = (ctx: ConnectorContext, healthy: boolean): DiscoveredCapability[] => {
    const verifiedAt = ctx.now().toISOString();
    return cmsManifest.capabilities.map((capability) => {
      const usable = healthy && capability.status === 'needs_access';
      return {
        action: capability.action,
        status: usable ? 'verified' : capability.status,
        reason_code: usable ? 'CONNECTION_HEALTHY' : capability.reason_code,
        limits: {},
        scopes: [],
        evidence_url: null,
        verified_at: usable ? verifiedAt : null,
        expires_at: null,
      };
    });
  };

  async function validateConnection(ctx: ConnectorContext): Promise<ConnectionHealth> {
      const checked_at = ctx.now().toISOString();
      let site: SiteConfig;
      try {
        site = readSiteConfig(ctx);
      } catch (error) {
        if (error instanceof StudioError) {
          return {
            ok: false,
            status: 'not_configured',
            error_code: 'VALIDATION_FAILED',
            checked_at,
            account_label: null,
            expires_at: null,
          };
        }
        throw error;
      }
      const token = await ctx.resolveSecret();
      if (!token) {
        return {
          ok: false,
          status: 'not_configured',
          error_code: 'AUTH_EXPIRED',
          checked_at,
          account_label: null,
          expires_at: null,
        };
      }
      const outcome = await request(ctx, site, 'GET', site.inspectPath, undefined, null);
      if (!outcome.ok) {
        const code = outcome.result.error_code;
        return {
          ok: false,
          status: code === 'AUTH_EXPIRED' ? 'auth_expired' : code === 'PROVIDER_UNAVAILABLE' ? 'unreachable' : 'degraded',
          error_code: code,
          checked_at,
          account_label: null,
          expires_at: null,
        };
      }
      const body = outcome.json as { ok?: unknown; protocol?: unknown; site_label?: unknown } | null;
      if (!body || body.ok !== true) {
        return {
          ok: false,
          status: 'degraded',
          error_code: 'UNKNOWN_OUTCOME',
          checked_at,
          account_label: null,
          expires_at: null,
        };
      }
      const label = typeof body.site_label === 'string' ? body.site_label.slice(0, 200) : site.base.hostname;
      return { ok: true, status: 'healthy', error_code: null, checked_at, account_label: label, expires_at: null };
  }

  return {
    manifest: cmsManifest,

    async discoverCapabilities(ctx) {
      try {
        const health = await validateConnection(ctx);
        return capabilityList(ctx, health.ok);
      } catch (error) {
        if (error instanceof StudioError && error.code === 'VALIDATION_FAILED') {
          return capabilityList(ctx, false);
        }
        throw error;
      }
    },

    validateConnection,

    async prepareMedia() {
      return { ok: true, provider_media_ids: [], items: [], error_code: null };
    },

    async publish(ctx, input: PublishInput) {
      if (input.action === 'article_export' || input.action === 'site_inspect') {
        return failed('UNSUPPORTED_CAPABILITY');
      }
      if (input.action !== 'draft_write' && input.action !== 'article_publish' && input.action !== 'publish') {
        return failed('UNSUPPORTED_CAPABILITY');
      }
      let site: SiteConfig;
      try {
        site = readSiteConfig(ctx);
      } catch (error) {
        if (error instanceof StudioError) return failed('VALIDATION_FAILED');
        throw error;
      }
      const wantPublish = input.action === 'article_publish' || input.action === 'publish';
      const draft = await request(
        ctx,
        site,
        'POST',
        site.draftPath,
        {
          protocol: CMS_PROTOCOL,
          title: titleFrom(input.content.text),
          body: input.content.text,
          status: wantPublish ? 'published' : 'draft',
          studio_intent_id: input.intent_id,
          content_hash: input.content.hash,
          content_id: input.content.content_id,
          revision: input.content.revision,
        },
        input.idempotency_key,
      );
      if (!draft.ok) {
        return draft.result.status === 'failed' && draft.result.error_code === 'PROVIDER_UNAVAILABLE'
          ? result({ status: 'unknown', error_code: 'UNKNOWN_OUTCOME' })
          : draft.result;
      }
      const article = asArticle(draft.json);
      if (!article) return failed('UNKNOWN_OUTCOME');
      if (wantPublish && article.status !== 'published' && article.id) {
        const published = await request(
          ctx,
          site,
          'POST',
          fillPath(site.publishPath, { id: article.id }),
          { content_hash: input.content.hash, protocol: CMS_PROTOCOL },
          input.idempotency_key,
        );
        if (!published.ok) {
          return published.result.status === 'failed' && published.result.error_code === 'PROVIDER_UNAVAILABLE'
            ? result({ status: 'unknown', error_code: 'UNKNOWN_OUTCOME', external_id: article.id })
            : published.result;
        }
        const live = asArticle(published.json) ?? article;
        return result({
          status: 'succeeded',
          external_id: live.id,
          external_url: live.url,
          cost_actual: { amount_minor: 0, currency: 'IRR' },
          evidence_ref: `cms://${CMS_PROTOCOL}/${live.id}`,
        });
      }
      return result({
        status: 'succeeded',
        external_id: article.id,
        external_url: article.url,
        cost_actual: { amount_minor: 0, currency: 'IRR' },
        evidence_ref: `cms://${CMS_PROTOCOL}/${article.id}`,
      });
    },

    async getOperationStatus(ctx, input: OperationQuery) {
      let site: SiteConfig;
      try {
        site = readSiteConfig(ctx);
      } catch (error) {
        if (error instanceof StudioError) return failed('VALIDATION_FAILED');
        throw error;
      }
      const key = input.idempotency_key ?? input.external_id;
      if (!key) return failed('NOT_FOUND');
      const outcome = await request(ctx, site, 'GET', fillPath(site.statusPath, { key, id: key }), undefined, null);
      if (!outcome.ok) return outcome.result;
      const article = asArticle(outcome.json);
      if (!article) return failed('NOT_FOUND');
      return result({
        status: 'succeeded',
        external_id: article.id,
        external_url: article.url,
        evidence_ref: `cms://${CMS_PROTOCOL}/${article.id}`,
      });
    },

    async fetchMetrics(ctx): Promise<MetricsBatch> {
      return { source: 'cms', is_sample: false, fetched_at: ctx.now().toISOString(), points: [] };
    },

    async listConversations() {
      return { items: [], next_cursor: null };
    },

    async sendReply() {
      return failed('UNSUPPORTED_CAPABILITY');
    },

    async revoke() {
      return { revoked: true };
    },
  };
}

/** Explicit protocol selection. Existing v1 connections are not silently migrated. */
export function createCmsConnector(options: CmsConnectorOptions = {}): ConnectorPort {
  const legacy = createLegacyCmsConnector(options);
  const v2 = createContentV2(cmsManifest, options);
  const mcp = createContentV2(cmsManifest, options, CONTENT_MCP_PROFILE);
  const generic = createGenericMcpSite(cmsManifest, options);
  function select(ctx: ConnectorContext): ConnectorPort {
    const protocol = ctx.connection.config['protocol'];
    if (protocol === CONTENT_PROTOCOL) return v2;
    if (protocol === CONTENT_MCP_PROFILE) return mcp;
    if (protocol === GENERIC_MCP_PROTOCOL) return generic;
    if (protocol === undefined || protocol === CMS_PROTOCOL) return legacy;
    throw new StudioError('VALIDATION_FAILED', { message_fa: 'نسخهٔ قرارداد CMS پشتیبانی نمی‌شود.' });
  }
  return {
    ...legacy,
    async validateConnection(ctx) {
      try { return await select(ctx).validateConnection(ctx); }
      catch (error) {
        if (!(error instanceof StudioError) || error.code !== 'VALIDATION_FAILED') throw error;
        return { ok: false, status: 'not_configured', error_code: 'VALIDATION_FAILED',
          checked_at: ctx.now().toISOString(), account_label: null, expires_at: null };
      }
    },
    async discoverCapabilities(ctx) {
      const protocol = ctx.connection.config['protocol'];
      if (protocol !== undefined && protocol !== CMS_PROTOCOL && protocol !== CONTENT_PROTOCOL && protocol !== CONTENT_MCP_PROFILE && protocol !== GENERIC_MCP_PROTOCOL) {
        return cmsManifest.capabilities.map(c => ({
          action: c.action, status: 'unsupported', reason_code: 'UNSUPPORTED_PROTOCOL',
          limits: {}, scopes: [], evidence_url: null, verified_at: null, expires_at: null,
        }));
      }
      return select(ctx).discoverCapabilities(ctx);
    },
    prepareMedia: (ctx, input) => select(ctx).prepareMedia(ctx, input),
    describeMcpTools: (ctx) => {
      const port = select(ctx);
      if (!port.describeMcpTools) throw new StudioError('UNSUPPORTED_CAPABILITY');
      return port.describeMcpTools(ctx);
    },
    createArticleDraft: (ctx, input) => {
      const port = select(ctx);
      if (!port.createArticleDraft) throw new StudioError('UNSUPPORTED_CAPABILITY');
      return port.createArticleDraft(ctx, input);
    },
    publish: (ctx, input) => select(ctx).publish(ctx, input),
    getOperationStatus: (ctx, input) => select(ctx).getOperationStatus(ctx, input),
    fetchMetrics: (ctx, input) => select(ctx).fetchMetrics(ctx, input),
    listConversations: (ctx, input) => select(ctx).listConversations(ctx, input),
    sendReply: (ctx, input) => select(ctx).sendReply(ctx, input),
    revoke: (ctx) => select(ctx).revoke(ctx),
  };
}

export { callTobeEducation, educationApprovalMessage, type EducationOperation, type EducationApproval } from './tobe-education.ts';
