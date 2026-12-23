import { isIP } from 'node:net';
import type { ConnectionHealth, ConnectorContext, ConnectorManifest, ConnectorPort,
  ConnectorResult, DiscoveredCapability, ErrorCode, PublishInput, OperationQuery } from '@studio/contracts';
import { StudioError } from '@studio/contracts';
import { assertPublicHttpsUrl, isTestOnlyHostname } from '@studio/security';
import type { CmsConnectorOptions } from './index.ts';
import { pinnedHttps } from './v2-transport.ts';
import { readMcpDeployment } from './deployment-destination.ts';
import { readArticleAuthority, articleOperationKey, articleReceiptHash, type ArticleAuthority } from './approval.ts';
import type { ArticlePublishBinding } from '@studio/contracts';
import { CONTENT_MCP_PROFILE, MCP_RESOURCE_PATH, MCP_METADATA_PATH, MCP_TOOLS, articleSiteRoutes, type ArticleSite,
  isApprovedMcpMetadata, readMcpEnvelope, resourceOnlyMcpFetch, type ContentMcpSession,
  type ContentMcpTool } from './mcp-profile.ts';

export const CONTENT_PROTOCOL = 'content-article-v2';
const SCOPES = ['articles.read', 'articles.draft.write'] as const;
const MAX_RESPONSE = 128 * 1024;
type Row = Record<string, unknown>;
const object = (value: unknown): Row | null =>
  value !== null && typeof value === 'object' && !Array.isArray(value) ? value as Row : null;
const hash = (value: unknown): value is string => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);
const identifier = (value: unknown): value is string => typeof value === 'string' && /^[A-Za-z0-9._:-]{1,128}$/.test(value);

function failValidation(): never { throw new StudioError('VALIDATION_FAILED'); }

function result(status: ConnectorResult['status'], error_code: ErrorCode | null = null,
  patch: Partial<ConnectorResult> = {}): ConnectorResult {
  return { status, error_code, external_id: null, external_url: null, provider_request_id: null,
    retry_after: null, cost_actual: null, evidence_ref: null, ...patch };
}
const unknown = () => result('unknown', 'UNKNOWN_OUTCOME');
const failed = (code: ErrorCode) => result('failed', code);

interface Site { articleSite: ArticleSite; origin: string; clientId: string; authority: ArticleAuthority | null; resource?: string; transport?: import('./index.ts').CmsFetch }
interface Probe { site: Site; label: string; draftConfigured: boolean; publishConfigured: boolean; scopes: string[] }
const scopesFor = (site: Site): string[] => site.authority ? [...SCOPES, 'articles.publish'] : [...SCOPES];

function readConfig(ctx: ConnectorContext, options: CmsConnectorOptions, profile: string): Site {
  const config = ctx.connection.config;
  if (config['protocol'] !== profile || typeof config['base_url'] !== 'string' ||
      typeof config['client_id'] !== 'string' || !/^[a-z0-9][a-z0-9._-]{2,63}$/.test(config['client_id']))
    return failValidation();
  // v2 endpoint paths are fixed by the reviewed contract, never user-overridden.
  if (['inspect_path','draft_path','publish_path','status_path','token_url','token_path','mcp_url','mcp_path','resource','issuer','article_site','public_path'].some(k => config[k] !== undefined))
    return failValidation();
  const url = assertPublicHttpsUrl(config['base_url']);
  if (url.pathname !== '/' || url.search || url.hash || isIP(url.hostname.replace(/^\[|\]$/g, ''))) return failValidation();
  if (isTestOnlyHostname(url.hostname) && !options.fetch) return failValidation();
  const mcp = profile === CONTENT_MCP_PROFILE;
  // Missing trusted SDK composition: fail before metadata, secret resolution or network.
  if (mcp && !options.mcpSessionFactory) return failValidation();
  const allowed = mcp ? options.allowedMcpOrigins ?? (process.env['STUDIO_CONTENT_MCP_ORIGINS'] ?? '').split(',').map(s => s.trim())
    : options.allowedV2Origins ?? (process.env['STUDIO_CONTENT_V2_ORIGINS'] ?? '').split(',').map(s => s.trim());
  if (!allowed.includes(url.origin)) return failValidation();
  const resource = mcp ? url.origin + MCP_RESOURCE_PATH : undefined;
  const deployment = mcp ? readMcpDeployment(ctx.connection, url.origin, config['client_id']) : null;
  if (mcp && options.requireMcpDestination && !deployment) return failValidation();
  const articleSite = deployment?.site ?? 'luca';
  const authority = readArticleAuthority(ctx.connection.id, url.origin, config['client_id'], resource);
  if (authority && (authority.article_site ?? 'luca') !== articleSite) return failValidation();
  return { articleSite, origin: url.origin, clientId: config['client_id'], ...(resource ? { resource } : {}),
    ...(deployment && options.requireMcpDestination ? { transport: deployment.transport } : {}), authority };
}

class RemoteFailure extends Error {
  readonly code: ErrorCode;
  readonly uncertain: boolean;
  readonly retryAfter: number | null;

  constructor(code: ErrorCode, uncertain = false, retryAfter: number | null = null) {
    super(code); // never include body, URL, token or remote exception text
    this.code = code;
    this.uncertain = uncertain;
    this.retryAfter = retryAfter;
  }
}

function statusError(response: Response, write: boolean, tokenExchange: boolean): RemoteFailure {
  const status = response.status;
  if (status === 429) {
    const raw = Number(response.headers.get('retry-after'));
    // A gateway can rate-limit a response after a write was forwarded. Never assume
    // a write was not committed just because a 429 was observed.
    return new RemoteFailure('RATE_LIMITED', write, Number.isFinite(raw) && raw > 0 ? Math.min(3600, Math.ceil(raw)) : 30);
  }
  if (status >= 500 || (status >= 300 && status < 400))
    return new RemoteFailure('PROVIDER_UNAVAILABLE', write);
  if (status === 401 || (tokenExchange && [400, 403].includes(status))) return new RemoteFailure('AUTH_EXPIRED');
  if (status === 403) return new RemoteFailure('POLICY_DENIED');
  if (status === 404) return new RemoteFailure('NOT_FOUND', write);
  if (status === 409) return new RemoteFailure('CONFLICT', write);
  if ([400, 413, 415, 422].includes(status)) return new RemoteFailure('VALIDATION_FAILED');
  return new RemoteFailure('UNKNOWN_OUTCOME', write);
}

function mapFailure(error: unknown): ConnectorResult {
  if (error instanceof RemoteFailure)
    return error.uncertain ? unknown() : result('failed', error.code, { retry_after: error.retryAfter });
  if (error instanceof StudioError) return failed(error.code);
  return unknown();
}

function strictKeys(value: Row, allowed: readonly string[]): boolean {
  return Object.keys(value).every(k => allowed.includes(k));
}

const fields = { title: 200, intro: 1000, body: 60000, conclusion: 2000, excerpt: 160,
  meta_description: 160, meta_keywords: 250 } as const;

function locale(value: unknown): Row {
  const row = object(value);
  if (!row || !strictKeys(row, Object.keys(fields))) return failValidation();
  for (const [name, max] of Object.entries(fields)) {
    const v = row[name];
    if (typeof v !== 'string' || v.length > max) return failValidation();
  }
  if (!String(row['title']).trim() || !String(row['body']).trim()) return failValidation();
  // Preserve the approved source exactly. The site validates safe HTML and SEO;
  // do not rewrite content or make an inferred translation after approval.
  return row;
}

const ARTICLE_SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const FIELD_LABEL_FA: Record<keyof typeof fields, string> = {
  title: 'عنوان', intro: 'مقدمه', body: 'متن', conclusion: 'جمع‌بندی', excerpt: 'خلاصه',
  meta_description: 'توضیح متا', meta_keywords: 'کلیدواژهٔ متا',
};

function localeIssue(value: unknown, localeName: 'fa' | 'en'): string | null {
  const row = object(value);
  if (!row || !strictKeys(row, Object.keys(fields)))
    return `نسخهٔ ${localeName} باید دقیقاً فیلدهای title، intro، body، conclusion، excerpt، meta_description و meta_keywords را داشته باشد.`;
  for (const [name, max] of Object.entries(fields) as [keyof typeof fields, number][]) {
    const v = row[name];
    if (typeof v !== 'string') return `فیلد ${FIELD_LABEL_FA[name]} در نسخهٔ ${localeName} باید متن باشد.`;
    if (v.length > max)
      return `فیلد ${FIELD_LABEL_FA[name]} در نسخهٔ ${localeName} برابر ${v.length} نویسه است؛ سقف انتشار ${max} نویسه است.`;
  }
  if (!String(row['title']).trim() || !String(row['body']).trim())
    return `عنوان و متن نسخهٔ ${localeName} نباید خالی باشند.`;
  return null;
}

/** Specific Persian reason when signed article JSON is not publishable; null means ready. */
export function signedArticleTextIssue(text: string): string | null {
  if (text.length > 256000) return 'متن مقاله بیش از حد بلند است.';
  let parsed: unknown;
  try { parsed = JSON.parse(text); } catch {
    return 'انتشار مقاله روی این اتصال به JSON ساخت‌یافته با slug و translations.fa/en نیاز دارد. متن قالبی کافی نیست.';
  }
  const row = object(parsed);
  if (!row || !strictKeys(row, ['slug','translations']) || typeof row['slug'] !== 'string' ||
      row['slug'].length > 200 || !ARTICLE_SLUG.test(row['slug']))
    return 'slug مقاله باید فقط حروف کوچک انگلیسی، عدد و خط تیره باشد.';
  const translations = object(row['translations']);
  if (!translations || !strictKeys(translations, ['fa','en']) || !Object.hasOwn(translations, 'fa') || !Object.hasOwn(translations, 'en'))
    return 'translations باید دقیقاً fa و en داشته باشد؛ en می‌تواند null باشد.';
  const faIssue = localeIssue(translations['fa'], 'fa');
  if (faIssue) return faIssue;
  if (translations['en'] == null) return null;
  return localeIssue(translations['en'], 'en');
}

/** Signed CMS/MCP article text: JSON with slug and translations.fa/en. Template markdown is not enough. */
export function parseSignedArticleText(text: string): { slug: string; translations: { fa: Row; en: Row | null } } {
  if (signedArticleTextIssue(text)) return failValidation();
  const row = JSON.parse(text) as { slug: string; translations: { fa: unknown; en: unknown } };
  return {
    slug: row.slug,
    translations: { fa: locale(row.translations.fa), en: row.translations.en == null ? null : locale(row.translations.en) },
  };
}

export function signedArticleTextReady(text: string): boolean {
  return signedArticleTextIssue(text) === null;
}

export function signedArticleSlug(id: string): string {
  const compact = id.replace(/-/g, '').toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 24);
  return 'studio-' + (compact || 'article');
}

/** Wrap generated or owner markdown into the signed article JSON. Already-valid JSON is left unchanged. */
export function renderSignedArticleDraft(source: { title: string; text: string; slug: string }): string {
  if (signedArticleTextReady(source.text)) return source.text;
  const title = source.title.trim().slice(0, 200) || 'مقاله';
  const body = source.text.trim().slice(0, 60000) || title;
  const slug = ARTICLE_SLUG.test(source.slug) && source.slug.length <= 200 ? source.slug : signedArticleSlug(source.slug);
  return JSON.stringify({
    slug,
    translations: {
      fa: {
        title,
        intro: '',
        body,
        conclusion: '',
        excerpt: title.slice(0, 160),
        meta_description: title.slice(0, 160),
        meta_keywords: '',
      },
      en: null,
    },
  }, null, 2);
}

function draftBody(input: PublishInput): Row {
  if (!identifier(input.content.content_id) ||
      !identifier(input.intent_id) || !hash(input.content.hash) ||
      !Number.isSafeInteger(input.content.revision) || input.content.revision < 1 ||
      input.content.media.length || input.prepared_media?.length || input.expected_media_count)
    return failValidation();
  const parsed = parseSignedArticleText(input.content.text);
  return {
    protocol: CONTENT_PROTOCOL, status: 'draft', slug: parsed.slug,
    content_id: input.content.content_id, revision: input.content.revision,
    intent_id: input.intent_id, content_hash: input.content.hash,
    translations: parsed.translations,
  };
}

function draftKey(ctx: ConnectorContext, raw: string): string {
  if (typeof raw !== 'string' || raw.length < 8 || raw.length > 128) return failValidation();
  return articleOperationKey(ctx.connection.id, raw, 'draft');
}

function draftReceipt(row: Row, site: Site, key: string, expected?: Row): ConnectorResult {
  if (row['protocol'] !== CONTENT_PROTOCOL || row['status'] !== 'draft' ||
      row['client_id'] !== site.clientId || row['draft_key'] !== key ||
      typeof row['id'] !== 'string' || !/^[1-9][0-9]{0,9}$/.test(row['id']) ||
      row['url'] !== null || row['publish_key'] !== null || row['published_at'] !== null ||
      !hash(row['snapshot_hash']) || !hash(row['content_hash']) || !identifier(row['content_id']) ||
      !identifier(row['intent_id']) || !Number.isSafeInteger(row['revision']) || Number(row['revision']) < 1)
    return unknown();
  if (expected && ['content_id','revision','intent_id','content_hash'].some(k => row[k] !== expected[k])) return unknown();
  // This is a draft receipt, not a publication receipt. No public URL.
  return result('succeeded', null, { external_id: row['id'],
    cost_actual: { amount_minor: 0, currency: 'IRR' }, evidence_ref: 'cms://content-article-v2/draft/' + row['id'] });
}

function publishedReceipt(row: Row, site: Site, draft: string, key: string, expected: Row): ConnectorResult {
  if (!site.authority || row['protocol'] !== CONTENT_PROTOCOL || row['status'] !== 'published' ||
      row['client_id'] !== site.clientId || row['draft_key'] !== draft || row['publish_key'] !== key ||
      typeof row['id'] !== 'string' || !/^[1-9][0-9]{0,9}$/.test(row['id']) ||
      !hash(row['snapshot_hash']) || !identifier(row['external_approval_id']) ||
      typeof row['draft_version'] !== 'string' || !/^\d{1,20}$/.test(row['draft_version']) ||
      typeof row['published_at'] !== 'string' || !Number.isFinite(Date.parse(row['published_at'])) ||
      typeof row['url'] !== 'string' || row['url'].length > 2048 ||
      Object.entries(expected).some(([k, value]) => row[k] !== value)) return unknown();
  try {
    const url = assertPublicHttpsUrl(row['url']);
    if (url.origin !== site.authority.public_origin || url.search || url.hash ||
        !url.pathname.startsWith(articleSiteRoutes(site.articleSite).article) ||
        !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(url.pathname.slice(articleSiteRoutes(site.articleSite).article.length))) return unknown();
  } catch { return unknown(); }
  return result('succeeded', null, { external_id: row['id'], external_url: row['url'],
    cost_actual: { amount_minor: 0, currency: 'IRR' }, evidence_ref: 'cms://content-article-v2/published/' + row['id'] });
}

export function createContentV2(manifest: ConnectorManifest, options: CmsConnectorOptions, profile = CONTENT_PROTOCOL): ConnectorPort {
  const transport = options.fetch ?? pinnedHttps;

  async function wire(ctx: ConnectorContext, site: Site, path: string, init: RequestInit,
    write = false, tokenExchange = false): Promise<Row> {
    const signal = AbortSignal.timeout(10000);
    try {
      const response = await (site.transport ?? transport)(site.origin + path, { ...init, redirect: 'error',
        signal: ctx.signal ? AbortSignal.any([ctx.signal, signal]) : signal });
      if (!response.ok) throw statusError(response, write, tokenExchange);
      // pinnedHttps caps bytes before creating Response; this also caps injected responses.
      const raw = await response.text();
      if (Buffer.byteLength(raw) > MAX_RESPONSE) throw new RemoteFailure('UNKNOWN_OUTCOME', write);
      let row: Row | null;
      try { row = object(JSON.parse(raw)); } catch { throw new RemoteFailure('UNKNOWN_OUTCOME', write); }
      if (!row) throw new RemoteFailure('UNKNOWN_OUTCOME', write);
      return row;
    } catch (error) {
      if (error instanceof RemoteFailure) throw error;
      throw new RemoteFailure('PROVIDER_UNAVAILABLE', write, write ? null : 60);
    }
  }

  async function token(ctx: ConnectorContext, site: Site): Promise<string> {
    if (site.resource) {
      const metadata = await wire(ctx, site, MCP_METADATA_PATH, { method: 'GET', headers: { accept: 'application/json' } });
      const issuer = await wire(ctx, site, articleSiteRoutes(site.articleSite).metadata, { method: 'GET', headers: { accept: 'application/json' } });
      if (!isApprovedMcpMetadata(site.resource, metadata, issuer, site.articleSite)) throw new RemoteFailure('VALIDATION_FAILED');
    }
    const secret = await ctx.resolveSecret();
    if (!secret) throw new RemoteFailure('AUTH_EXPIRED');
    // Fresh token per operation: no stored access/refresh tokens, no cross-tenant cache.
    const response = await wire(ctx, site, articleSiteRoutes(site.articleSite).issuer + 'token', {
      method: 'POST', headers: { accept: 'application/json', 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ grant_type: 'client_credentials', client_id: site.clientId,
        client_secret: secret, scope: scopesFor(site).join(' '), ...(site.resource ? { resource: site.resource } : {}) }).toString(),
    }, false, true);
    if (typeof response['access_token'] !== 'string' || !response['access_token'] ||
        response['access_token'].length > 32768 || /[\s\x00-\x1f\x7f]/.test(response['access_token']) ||
        typeof response['token_type'] !== 'string' || response['token_type'].toLowerCase() !== 'bearer' ||
        !Number.isSafeInteger(response['expires_in']) || Number(response['expires_in']) < 1 ||
        Number(response['expires_in']) > 300 || response['refresh_token'] !== undefined)
      throw new RemoteFailure('AUTH_EXPIRED');
    return response['access_token'];
  }

  function get(ctx: ConnectorContext, site: Site, path: string, access: string): Promise<Row> {
    return wire(ctx, site, path, { method: 'GET', headers: { accept: 'application/json', authorization: 'Bearer ' + access } });
  }

  async function openMcp(ctx: ConnectorContext, site: Site, access: string): Promise<ContentMcpSession | undefined> {
    if (!site.resource) return undefined;
    const signal = ctx.signal ?? new AbortController().signal;
    const session = await options.mcpSessionFactory!({ resource: site.resource,
      fetch: resourceOnlyMcpFetch(site.resource, access, site.transport ?? transport, signal), signal });
    try {
      const names = await session.listTools();
      const expected = site.authority ? MCP_TOOLS : MCP_TOOLS.filter(n => n !== 'publish_article');
      if (names.length !== expected.length || new Set(names).size !== names.length || !expected.every(n => names.includes(n)))
        throw new RemoteFailure('VALIDATION_FAILED');
      return session;
    } catch (error) { await session.close().catch(() => undefined); throw error; }
  }
  async function callMcp(site: Site, session: ContentMcpSession, name: ContentMcpTool, args: Row, write = false): Promise<Row> {
    let envelope: ReturnType<typeof readMcpEnvelope>;
    try { envelope = readMcpEnvelope(await session.callTool(name, args), site.clientId, site.resource!); }
    catch { throw new RemoteFailure('UNKNOWN_OUTCOME', write); }
    if (!envelope) throw new RemoteFailure('UNKNOWN_OUTCOME', write);
    if (envelope.status >= 400) {
      const code: ErrorCode = envelope.status === 403 ? 'POLICY_DENIED' : envelope.status === 404 ? 'NOT_FOUND'
        : envelope.status === 409 ? 'CONFLICT' : envelope.status === 422 ? 'VALIDATION_FAILED' : 'PROVIDER_UNAVAILABLE';
      // Any write failure after dispatch remains conservative until a matching receipt is available.
      throw new RemoteFailure(code, write);
    }
    return envelope.payload;
  }
  async function probe(ctx: ConnectorContext, site: Site, access: string, session?: ContentMcpSession): Promise<Probe> {
    const requiredScopes = scopesFor(site);
    if (!site.resource) {
      const me = await get(ctx, site, '/api/service-identity/me', access);
      if (me['client_id'] !== site.clientId || me['audience'] !== 'luca-content-api' ||
          !Array.isArray(me['scopes']) || !requiredScopes.every(s => (me['scopes'] as unknown[]).includes(s)) ||
          (me['scopes'] as unknown[]).some(s => !requiredScopes.includes(String(s))))
        throw new RemoteFailure('AUTH_EXPIRED');
    }
    const health = site.resource ? await callMcp(site, session!, 'content_health', {}) : await get(ctx, site, '/api/content/v2/health', access);
    const draftOnlyTobe = site.articleSite === 'tobe' && !site.authority && health['approval_mode'] === 'unconfigured' && health['publish_enabled'] === false;
    if (health['ok'] !== true || health['protocol'] !== CONTENT_PROTOCOL ||
        !Array.isArray(health['scopes']) || !requiredScopes.every(s => (health['scopes'] as unknown[]).includes(s)) ||
        (site.resource && ((health['scopes'] as unknown[]).some(s => !requiredScopes.includes(String(s))) || (health['approval_mode'] !== 'signed_v1' && !draftOnlyTobe))) ||
        health['media_supported'] !== false || (!['site_admin', 'signed_v1'].includes(String(health['approval_mode'])) && !draftOnlyTobe))
      throw new RemoteFailure('VALIDATION_FAILED');
    return { site, label: typeof health['site_label'] === 'string' ? health['site_label'].slice(0,200) : new URL(site.origin).hostname,
      draftConfigured: health['draft_configured'] === true,
      publishConfigured: site.authority !== null && health['approval_mode'] === 'signed_v1' &&
        health['approval_key_id'] === site.authority.key_id && health['publish_enabled'] === true && health['draft_configured'] === true,
      scopes: requiredScopes };
  }

  async function inspect(ctx: ConnectorContext): Promise<Probe> {
    const site = readConfig(ctx, options, profile);
    const access = await token(ctx, site), session = await openMcp(ctx, site, access);
    try { return await probe(ctx, site, access, session); }
    finally { await session?.close().catch(() => undefined); }
  }

  return {
    manifest,
    async describeMcpTools(ctx) {
      const site = readConfig(ctx, options, profile);
      if (!site.resource) return failValidation();
      const access = await token(ctx, site);
      const signal = ctx.signal ?? new AbortController().signal;
      const session = await options.mcpSessionFactory!({ resource: site.resource,
        fetch: resourceOnlyMcpFetch(site.resource, access, site.transport ?? transport, signal), signal });
      try {
        if (!session.describeTools) return failValidation();
        return await session.describeTools();
      } finally { await session.close().catch(() => undefined); }
    },
    async validateConnection(ctx): Promise<ConnectionHealth> {
      const checked_at = ctx.now().toISOString();
      try {
        const p = await inspect(ctx);
        return { ok: true, status: 'healthy', error_code: null, checked_at, account_label: p.label, expires_at: null };
      } catch (error) {
        const code = error instanceof StudioError ? error.code : error instanceof RemoteFailure ? error.code : 'PROVIDER_UNAVAILABLE';
        return { ok: false, status: code === 'AUTH_EXPIRED' ? 'auth_expired' : code === 'VALIDATION_FAILED' ? 'not_configured'
          : code === 'PROVIDER_UNAVAILABLE' ? 'unreachable' : 'degraded', error_code: code,
          checked_at, account_label: null, expires_at: null };
      }
    },
    async discoverCapabilities(ctx): Promise<DiscoveredCapability[]> {
      let p: Probe | null = null;
      try { p = await inspect(ctx); } catch { /* no evidence; fail closed */ }
      return manifest.capabilities.map(c => {
        const read = c.action === 'site_inspect' && p !== null;
        return { action: c.action, status: read ? 'verified' : c.action === 'article_export' ? 'manual_only' : 'needs_access',
          reason_code: read ? 'READ_PROBE_SUCCEEDED' : c.action === 'article_publish' ? (p?.publishConfigured ? 'FIRST_LIVE_AUTHORIZED' : 'DELEGATED_APPROVAL_NOT_READY')
            : c.action === 'draft_write' ? (p?.draftConfigured ? 'DRAFT_INTENT_NOT_WIRED' : 'DRAFT_NOT_CONFIGURED')
            : c.reason_code,
          limits: {}, scopes: p?.scopes ?? [], evidence_url: null,
          verified_at: read ? ctx.now().toISOString() : null, expires_at: null };
      });
    },
    async prepareMedia(_ctx, input) {
      return input.media.length ? { ok: false, provider_media_ids: [], items: [], error_code: 'UNSUPPORTED_CAPABILITY' }
        : { ok: true, provider_media_ids: [], items: [], error_code: null };
    },
    async publish(ctx, input) {
      const wantsPublish = input.action === 'article_publish';
      if (input.action !== 'draft_write' && !wantsPublish) return failed('UNSUPPORTED_CAPABILITY');
      if (wantsPublish && !ctx.authorizeArticlePublish) return failed('UNSUPPORTED_CAPABILITY');
      let session: ContentMcpSession | undefined;
      try {
        const site = readConfig(ctx, options, profile);
        if (input.target.channel !== 'website' || input.target.format !== 'article' ||
            input.target.connection_id !== ctx.connection.id) return failed('VALIDATION_FAILED');
        const body = draftBody(input), key = draftKey(ctx, input.idempotency_key);
        const access = await token(ctx, site);
        session = await openMcp(ctx, site, access);
        const p = await probe(ctx, site, access, session);
        if (!p.draftConfigured || (wantsPublish && !p.publishConfigured)) return failed('POLICY_DENIED');
        const row = site.resource ? await callMcp(site, session!, 'create_article_draft', { request: { idempotency_key: key, input: body } }, true)
          : await wire(ctx, site, '/api/content/v2/articles', { method: 'POST',
          headers: { accept: 'application/json', authorization: 'Bearer ' + access,
            'content-type': 'application/json', 'idempotency-key': key },
          body: JSON.stringify(body) }, true);
        const draft = draftReceipt(row, site, key, body);
        if (!wantsPublish || draft.status !== 'succeeded') return draft;
        if (!site.authority || !draft.external_id || typeof row['draft_version'] !== 'string' ||
            !/^\d{1,20}$/.test(row['draft_version'])) return unknown();
        const publishKey = articleOperationKey(ctx.connection.id, input.idempotency_key, 'publish');
        const binding: ArticlePublishBinding = {
          origin: site.origin, ...(site.resource ? { resource: site.resource, public_url: site.authority.public_origin + articleSiteRoutes(site.articleSite).article + String(body['slug']) } : {}), client_id: site.clientId, article_id: draft.external_id,
          content_id: input.content.content_id, revision: input.content.revision, intent_id: input.intent_id,
          content_hash: input.content.hash, snapshot_hash: String(row['snapshot_hash']), draft_key: key,
          publish_key: publishKey, draft_version: row['draft_version'], key_id: site.authority.key_id,
        };
        const approval = await ctx.authorizeArticlePublish!(binding);
        if (!approval) return failed('POLICY_DENIED');
        const articleId = Number(binding.article_id);
        if (!Number.isSafeInteger(articleId) || articleId < 1 || articleId > 2147483647) return unknown();
        const revision = { client_id: binding.client_id, revision: binding.revision, intent_id: binding.intent_id,
          content_hash: binding.content_hash, snapshot_hash: binding.snapshot_hash, approval };
        const published = site.resource ? await callMcp(site, session!, 'publish_article',
          { request: { idempotency_key: publishKey, article_id: articleId, input: revision } }, true)
          : await wire(ctx, site, '/api/content/v2/articles/' + binding.article_id + '/publish', {
          method: 'POST', headers: { accept: 'application/json', authorization: 'Bearer ' + access,
            'content-type': 'application/json', 'idempotency-key': publishKey },
          body: JSON.stringify(revision),
        }, true);
        return publishedReceipt(published, site, key, publishKey, {
          id: binding.article_id, content_id: binding.content_id, revision: binding.revision,
          intent_id: binding.intent_id, content_hash: binding.content_hash, snapshot_hash: binding.snapshot_hash,
          draft_version: binding.draft_version, external_approval_id: approval.approval_id,
          url: site.authority.public_origin + articleSiteRoutes(site.articleSite).article + String(body['slug']),
        });
      } catch (error) { return mapFailure(error); }
      finally { await session?.close().catch(() => undefined); }
    },
    async getOperationStatus(ctx, input: OperationQuery) {
      const wantsPublish = input.action === 'article_publish';
      if (input.action !== 'draft_write' && !wantsPublish) return failed('UNSUPPORTED_CAPABILITY');
      // No positive receipt without the pre-dispatch commitment. Old or pre-sign
      // crashes remain unknown/manual; never infer or recreate evidence from a remote reply.
      if (wantsPublish && (!ctx.articleOperation || !hash(ctx.articleReceiptHash))) return unknown();
      let session: ContentMcpSession | undefined;
      try {
        const site = readConfig(ctx, options, profile);
        if (!input.idempotency_key) return failed('VALIDATION_FAILED');
        const key = draftKey(ctx, input.idempotency_key);
        const access = await token(ctx, site);
        session = await openMcp(ctx, site, access);
        await probe(ctx, site, access, session);
        const operationKey = wantsPublish ? articleOperationKey(ctx.connection.id, input.idempotency_key, 'publish') : key;
        const row = site.resource ? await callMcp(site, session!, 'get_operation_status', { request: { operation_key: operationKey } })
          : await get(ctx, site, '/api/content/v2/operations/' + operationKey, access);
        if (wantsPublish && articleReceiptHash(row) !== ctx.articleReceiptHash) return unknown();
        const receipt = wantsPublish
          ? publishedReceipt(row, site, key, operationKey, { ...ctx.articleOperation })
          : draftReceipt(row, site, key);
        return input.external_id && receipt.external_id !== input.external_id ? unknown() : receipt;
      } catch (error) {
        // A 404 may race an in-flight commit. Never turn it into a blind resend.
        if (error instanceof RemoteFailure && error.code === 'NOT_FOUND') return unknown();
        return mapFailure(error);
      } finally { await session?.close().catch(() => undefined); }
    },
    async fetchMetrics(ctx) { return { source: 'cms', is_sample: false, fetched_at: ctx.now().toISOString(), points: [] }; },
    async listConversations() { return { items: [], next_cursor: null }; },
    async sendReply() { return failed('UNSUPPORTED_CAPABILITY'); },
    // Local vault revoke is handled by the connection service. Remote operator revoke is separate.
    async revoke() { return { revoked: true }; },
  };
}
