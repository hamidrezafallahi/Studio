import {
  StudioError,
  type ConnectionHealth,
  type ConnectorContext,
  type ConnectorPort,
  type ConnectorResult,
  type ConversationsQuery,
  type MetricsBatch,
  type OperationQuery,
  type PrepareMediaInput,
  type PublishInput,
} from '@studio/contracts';
import { createZernioClient, type ZernioClientOptions } from './client.ts';
import { resolveZernioApiKey } from './credentials.ts';
import { failed, providerRequestId } from './errors.ts';
import { zernioManifest } from './manifest.ts';
import { bindPrepareMedia } from './media.ts';
import {
  buildInstagramPost,
  connectorResultFromPost,
  existingPostIdFromConflict,
  parseZernioPost,
  preparedFromPublish,
  unknownPostResult,
  PUBLISH_ACTIONS,
} from './publishing.ts';
import type { ZernioListedAccount } from './types.ts';

export { zernioManifest, ZERNIO_DOCS, ZERNIO_DOCS_CHECKED_AT } from './manifest.ts';
export { ZERNIO_API_ORIGIN, ZERNIO_ENV_KEY, PRESIGN_MAX_BYTES } from './types.ts';
export type { ZernioAccountsPage, ZernioFetch, ZernioListedAccount } from './types.ts';
export type { ZernioClientOptions } from './client.ts';
export { asListedAccount, parseAccountsPage } from './accounts.ts';
export {
  INSTAGRAM_CAROUSEL_MAX,
  INSTAGRAM_IMAGE_MAX_BYTES,
  INSTAGRAM_VIDEO_MAX_BYTES,
  TEMP_MEDIA_TTL_MS,
  classifyLocal,
} from './media.ts';
export {
  STUDIO_PUBLISH_NOW,
  buildInstagramPost,
  sanitizePostBody,
  parseZernioPost,
  connectorResultFromPost,
} from './publishing.ts';

export interface ZernioConnector extends ConnectorPort {
  listAccounts(ctx: ConnectorContext, query?: { platform?: string }): Promise<readonly ZernioListedAccount[]>;
}

export function isZernioConnector(port: ConnectorPort): port is ZernioConnector {
  return port.manifest.provider_id === 'zernio' && typeof (port as ZernioConnector).listAccounts === 'function';
}

function health(
  ctx: ConnectorContext,
  partial: Omit<ConnectionHealth, 'checked_at'> & Partial<Pick<ConnectionHealth, 'checked_at'>>,
): ConnectionHealth {
  return { checked_at: ctx.now().toISOString(), ...partial };
}

function labelFor(ctx: ConnectorContext, accounts: readonly ZernioListedAccount[]): string | null {
  const mapped = ctx.connection.external_account_id;
  if (mapped) {
    const match = accounts.find((item) => item.id === mapped);
    if (!match) return 'حساب نگاشته‌شده در فهرست کلید نیست';
    return (match.username ?? match.display_name ?? match.id).slice(0, 200);
  }
  const instagram = accounts.filter((item) => item.platform === 'instagram');
  if (instagram.length === 0) return 'کلید معتبر است؛ حساب اینستاگرام در فهرست نیست';
  return `کلید معتبر؛ ${instagram.length} حساب اینستاگرام — هنوز انتخاب نشده`;
}

function liveVerifiedActions(config: Readonly<Record<string, unknown>>): Record<string, string> {
  const raw = config['live_verified_actions'];
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const out: Record<string, string> = {};
  for (const [action, at] of Object.entries(raw as Record<string, unknown>)) {
    if (typeof at === 'string' && at.trim()) out[action] = at.trim();
  }
  return out;
}

function capabilityList(ctx: ConnectorContext, mapped: boolean, listed: boolean) {
  const verifiedAt = ctx.now().toISOString();
  const proven = liveVerifiedActions(ctx.connection.config);
  return zernioManifest.capabilities.map((capability) => {
    if (capability.action === 'trial_reel_publish' || capability.status === 'manual_only') {
      return {
        action: capability.action,
        status: capability.status,
        reason_code: capability.reason_code,
        limits: {},
        scopes: [] as string[],
        evidence_url: null,
        verified_at: null,
        expires_at: null,
      };
    }
    if (capability.action === 'account_route' && listed) {
      return {
        action: capability.action,
        status: 'unverified' as const,
        reason_code: mapped ? 'KEY_VALID_ACCOUNT_MAPPED' : 'KEY_VALID_ACCOUNT_UNMAPPED',
        limits: {},
        scopes: [] as string[],
        evidence_url: null,
        verified_at: verifiedAt,
        expires_at: null,
      };
    }
    if (capability.action === 'media_upload') {
      return {
        action: capability.action,
        status: mapped ? ('verified' as const) : ('needs_access' as const),
        reason_code: mapped ? 'TEMP_MEDIA_UPLOAD_READY' : 'ACCOUNT_NOT_MAPPED',
        limits: {},
        scopes: [] as string[],
        evidence_url: null,
        verified_at: mapped ? verifiedAt : null,
        expires_at: null,
      };
    }
    if ((PUBLISH_ACTIONS as readonly string[]).includes(capability.action)) {
      const liveAt = proven[capability.action];
      if (mapped && liveAt) {
        return {
          action: capability.action,
          status: 'verified' as const,
          reason_code: 'LIVE_PUBLISH_PROVEN',
          limits: {},
          scopes: [] as string[],
          evidence_url: null,
          verified_at: liveAt,
          expires_at: null,
        };
      }
      return {
        action: capability.action,
        status: 'needs_access' as const,
        reason_code: mapped ? 'FIRST_LIVE_AUTHORIZED' : 'ACCOUNT_NOT_MAPPED',
        limits: {},
        scopes: [] as string[],
        evidence_url: null,
        verified_at: null,
        expires_at: null,
      };
    }
    return {
      action: capability.action,
      status: capability.status,
      reason_code: mapped ? 'ACCOUNT_MAPPED_PUBLISH_UNVERIFIED' : capability.reason_code,
      limits: {},
      scopes: [] as string[],
      evidence_url: null,
      verified_at: null,
      expires_at: null,
    };
  });
}

export function createZernioConnector(options: ZernioClientOptions = {}): ZernioConnector {
  const client = createZernioClient(options);
  const prepare = bindPrepareMedia(client);

  async function validateConnection(ctx: ConnectorContext): Promise<ConnectionHealth> {
    const secret = await resolveZernioApiKey(ctx, client.env);
    if (!secret.ok) {
      return health(ctx, {
        ok: false,
        status: 'not_configured',
        error_code: secret.reason === 'invalid_source' ? 'VALIDATION_FAILED' : 'AUTH_EXPIRED',
        account_label: null,
        expires_at: null,
      });
    }
    const listed = await client.listAccounts(ctx);
    if (!listed.ok) {
      const code = listed.result.error_code;
      return health(ctx, {
        ok: false,
        status: code === 'AUTH_EXPIRED' ? 'auth_expired' : code === 'PROVIDER_UNAVAILABLE' ? 'unreachable' : 'degraded',
        error_code: code,
        account_label: null,
        expires_at: null,
      });
    }
    const mapped = ctx.connection.external_account_id;
    if (mapped && !listed.page.accounts.some((item) => item.id === mapped)) {
      return health(ctx, {
        ok: false,
        status: 'degraded',
        error_code: 'NOT_FOUND',
        account_label: labelFor(ctx, listed.page.accounts),
        expires_at: null,
      });
    }
    return health(ctx, {
      ok: true,
      status: 'healthy',
      error_code: null,
      account_label: labelFor(ctx, listed.page.accounts),
      expires_at: null,
    });
  }

  async function loadPost(
    ctx: ConnectorContext,
    postId: string,
    providerRequestIdValue: string | null,
  ): Promise<ConnectorResult> {
    let fetched: Awaited<ReturnType<typeof client.getPost>>;
    try {
      fetched = await client.getPost(ctx, postId);
    } catch {
      return unknownPostResult(providerRequestIdValue);
    }
    if (!fetched.ok) {
      if (fetched.result.error_code === 'PROVIDER_UNAVAILABLE') {
        return unknownPostResult(fetched.result.provider_request_id ?? providerRequestIdValue);
      }
      return fetched.result;
    }
    const parsed = parseZernioPost(fetched.json);
    if (!parsed) return unknownPostResult(providerRequestId(fetched.response, null) ?? providerRequestIdValue);
    return connectorResultFromPost(parsed, providerRequestId(fetched.response, null) ?? providerRequestIdValue);
  }

  return {
    manifest: zernioManifest,

    async listAccounts(ctx, query = {}) {
      const listed = await client.listAccounts(ctx, query);
      if (!listed.ok) {
        const code = listed.result.error_code ?? 'UNKNOWN_OUTCOME';
        throw new StudioError(code, {
          message_fa:
            code === 'AUTH_EXPIRED'
              ? 'کلید زرنیو نامعتبر یا منقضی است.'
              : code === 'UNKNOWN_OUTCOME'
                ? 'پاسخ فهرست حساب زرنیو ناقص است؛ با فهرست خالی یکی نیست.'
                : 'فهرست حساب زرنیو خوانده نشد.',
        });
      }
      return listed.page.accounts;
    },

    async discoverCapabilities(ctx) {
      const connection = await validateConnection(ctx);
      const mapped = Boolean(ctx.connection.external_account_id) && connection.ok;
      return capabilityList(ctx, mapped, connection.ok);
    },

    validateConnection,

    async prepareMedia(ctx: ConnectorContext, input: PrepareMediaInput) {
      return prepare(ctx, input);
    },

    async publish(ctx: ConnectorContext, input: PublishInput) {
      const mapped = ctx.connection.external_account_id;
      if (!mapped) return failed('VALIDATION_FAILED');
      const prepared = preparedFromPublish(input);
      const built = buildInstagramPost({
        action: input.action,
        format: input.target.format,
        caption: input.content.text,
        accountId: mapped,
        items: prepared,
        expectedCount: input.expected_media_count ?? prepared.length,
        now: ctx.now(),
      });
      if (!built.ok) return failed(built.error_code);

      let created: Awaited<ReturnType<typeof client.createPost>>;
      try {
        created = await client.createPost(ctx, built.body, input.idempotency_key);
      } catch {
        return unknownPostResult();
      }
      if (!created.ok) {
        const code = created.result.error_code;
        if (code === 'PROVIDER_UNAVAILABLE' || code === 'UNKNOWN_OUTCOME') {
          return unknownPostResult(created.result.provider_request_id);
        }
        if (code === 'CONFLICT') {
          const existing = existingPostIdFromConflict(created.json);
          if (existing) return loadPost(ctx, existing, created.result.provider_request_id);
        }
        return created.result;
      }
      const parsed = parseZernioPost(created.json);
      if (!parsed) return unknownPostResult(providerRequestId(created.response, null));
      return connectorResultFromPost(parsed, providerRequestId(created.response, null));
    },

    async getOperationStatus(ctx: ConnectorContext, input: OperationQuery) {
      if (!input.external_id) return unknownPostResult();
      return loadPost(ctx, input.external_id, null);
    },

    async fetchMetrics(ctx): Promise<MetricsBatch> {
      return { source: 'zernio', is_sample: false, fetched_at: ctx.now().toISOString(), points: [] };
    },

    async listConversations(_ctx: ConnectorContext, _input: ConversationsQuery) {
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
