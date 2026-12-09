import { StudioError, type ConnectorContext } from '@studio/contracts';
import { isTestOnlyHostname } from '@studio/security';
import { resolveZernioApiKey, type CredentialEnv } from './credentials.ts';
import { failed, mapHttpError, parseJsonBody, retryAfterHeader } from './errors.ts';
import type { ConnectorResult } from '@studio/contracts';
import { parseAccountsPage } from './accounts.ts';
import {
  ZERNIO_API_ORIGIN,
  type ZernioAccountsPage,
  type ZernioErrorBody,
  type ZernioFetch,
  type ZernioPresignResult,
} from './types.ts';

export interface ZernioClientOptions {
  fetch?: ZernioFetch;
  env?: CredentialEnv;
}

export interface ZernioRequestOk {
  ok: true;
  json: unknown;
  response: Response;
}

export interface ZernioRequestFail {
  ok: false;
  result: ConnectorResult;
  json: unknown;
}

function apiBase(config: Readonly<Record<string, unknown>>): URL {
  const raw = config['api_origin'];
  const origin = typeof raw === 'string' && raw.trim() ? raw.trim().replace(/\/$/, '') : ZERNIO_API_ORIGIN;
  let url: URL;
  try {
    url = new URL(origin.includes('://') ? origin : `https://${origin}`);
  } catch {
    throw new StudioError('VALIDATION_FAILED', { message_fa: 'نشانی API زرنیو نامعتبر است.' });
  }
  if (url.protocol !== 'https:') {
    throw new StudioError('VALIDATION_FAILED', { message_fa: 'نشانی API زرنیو باید HTTPS باشد.' });
  }
  const host = url.hostname.toLowerCase();
  const allowedProd = host === 'zernio.com';
  if (!allowedProd && !isTestOnlyHostname(host)) {
    throw new StudioError('VALIDATION_FAILED', {
      message_fa: 'فقط مبدأ رسمی zernio.com یا دامنهٔ آزمون مجاز است.',
    });
  }
  return url;
}

export function createZernioClient(options: ZernioClientOptions = {}) {
  const transport = options.fetch ?? (globalThis.fetch as ZernioFetch);
  const env = options.env ?? process.env;

  async function request(
    ctx: ConnectorContext,
    method: string,
    path: string,
    body: unknown | undefined,
    extraHeaders: Record<string, string> = {},
  ): Promise<ZernioRequestOk | ZernioRequestFail> {
    const secret = await resolveZernioApiKey(ctx, env);
    if (!secret.ok) return { ok: false, result: failed('AUTH_EXPIRED'), json: null };
    let base: URL;
    try {
      base = apiBase(ctx.connection.config);
    } catch (error) {
      if (error instanceof StudioError) return { ok: false, result: failed('VALIDATION_FAILED'), json: null };
      throw error;
    }
    const url = new URL(`${base.toString().replace(/\/$/, '')}/${path.replace(/^\//, '')}`);
    if (url.protocol !== 'https:') return { ok: false, result: failed('VALIDATION_FAILED'), json: null };
    const headers: Record<string, string> = {
      accept: 'application/json',
      authorization: `Bearer ${secret.key}`,
      ...extraHeaders,
    };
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
      return { ok: false, result: failed('PROVIDER_UNAVAILABLE', 60), json: null };
    }
    if (response.type === 'opaqueredirect' || (response.status >= 300 && response.status < 400)) {
      return { ok: false, result: failed('VALIDATION_FAILED'), json: null };
    }
    const text = await response.text();
    const json = parseJsonBody(text);
    if (json === undefined) return { ok: false, result: failed('UNKNOWN_OUTCOME'), json: null };
    if (!response.ok) {
      return { ok: false, result: mapHttpError(response, (json ?? {}) as ZernioErrorBody), json };
    }
    return { ok: true, json, response };
  }

  return {
    env,
    transport,
    request,

    async listAccounts(ctx: ConnectorContext, query: { platform?: string } = {}): Promise<
      { ok: true; page: ZernioAccountsPage } | ZernioRequestFail
    > {
      const params = new URLSearchParams();
      if (query.platform) params.set('platform', query.platform);
      const suffix = params.size > 0 ? `?${params.toString()}` : '';
      const outcome = await request(ctx, 'GET', `/v1/accounts${suffix}`, undefined);
      if (!outcome.ok) return outcome;
      const parsed = parseAccountsPage(outcome.json);
      if (!parsed.ok) return { ok: false, result: failed('UNKNOWN_OUTCOME'), json: outcome.json };
      return { ok: true, page: parsed.page };
    },

    async presign(
      ctx: ConnectorContext,
      input: { filename: string; contentType: string; size?: number },
    ): Promise<{ ok: true; presign: ZernioPresignResult } | ZernioRequestFail> {
      const outcome = await request(ctx, 'POST', '/v1/media/presign', {
        filename: input.filename,
        contentType: input.contentType,
        ...(typeof input.size === 'number' ? { size: input.size } : {}),
      });
      if (!outcome.ok) return outcome;
      const raw = outcome.json as Record<string, unknown> | null;
      if (
        !raw ||
        typeof raw.uploadUrl !== 'string' ||
        typeof raw.publicUrl !== 'string' ||
        typeof raw.key !== 'string' ||
        typeof raw.expiresIn !== 'number' ||
        !Number.isFinite(raw.expiresIn) ||
        raw.expiresIn <= 0
      ) {
        return { ok: false, result: failed('UNKNOWN_OUTCOME'), json: outcome.json };
      }
      return {
        ok: true,
        presign: {
          upload_url: raw.uploadUrl,
          public_url: raw.publicUrl,
          key: raw.key,
          expires_in: raw.expiresIn,
        },
      };
    },

    async getPost(
      ctx: ConnectorContext,
      postId: string,
    ): Promise<{ ok: true; json: unknown; response: Response } | ZernioRequestFail> {
      return request(ctx, 'GET', `/v1/posts/${encodeURIComponent(postId)}`, undefined);
    },

    async createPost(
      ctx: ConnectorContext,
      body: unknown,
      idempotencyKey: string,
    ): Promise<
      | { ok: true; json: unknown; response: Response; replayed: boolean }
      | { ok: false; result: ConnectorResult; json: unknown }
    > {
      const outcome = await request(ctx, 'POST', '/v1/posts', body, {
        'Idempotency-Key': idempotencyKey.slice(0, 255),
      });
      if (!outcome.ok) {
        return { ok: false, result: outcome.result, json: outcome.json };
      }
      const replayed =
        outcome.response.status === 200 ||
        outcome.response.headers.get('idempotent-replayed')?.toLowerCase() === 'true';
      return { ok: true, json: outcome.json, response: outcome.response, replayed };
    },

    retryAfterHeader,
  };
}

export type ZernioClient = ReturnType<typeof createZernioClient>;
