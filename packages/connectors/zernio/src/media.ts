/**
 * آپلود رسانه طبق https://docs.zernio.com/guides/media-uploads (بررسی 2026-12-09).
 * POST /v1/media/presign → PUT به uploadUrl بدون Authorization → publicUrl.
 * POST /v1/posts در M5.3 صدا زده نمی‌شود. نشانی امضاشده log نمی‌شود.
 */
import {
  type ConnectorContext,
  type ErrorCode,
  type MediaRef,
  type PreparedMedia,
  type PreparedMediaItem,
  type PrepareMediaInput,
  type ResolvedLocalMedia,
} from '@studio/contracts';
import { assertPublicHttpsUrl, processScrubber } from '@studio/security';
import type { ZernioClient } from './client.ts';
import { failed } from './errors.ts';
import { PRESIGN_MAX_BYTES } from './types.ts';

export { PRESIGN_MAX_BYTES };

/** سقف مستند presign زرنیو: ۵ گیگابایت. سقف اینستاگرام استودیو سخت‌گیرانه‌تر است. */
export const TEMP_MEDIA_TTL_MS = 7 * 24 * 60 * 60 * 1000;
export const PUT_TIMEOUT_MS = 120_000;
export const INSTAGRAM_IMAGE_MAX_BYTES = 20 * 1024 * 1024;
export const INSTAGRAM_VIDEO_MAX_BYTES = 200 * 1024 * 1024;
export const INSTAGRAM_CAROUSEL_MAX = 20;

const ALLOWED_MIME: Record<string, PreparedMediaItem['media_type']> = {
  'image/jpeg': 'image',
  'image/png': 'image',
  'image/webp': 'image',
  'image/gif': 'gif',
  'video/mp4': 'video',
};

export function rejectStorageAuthHeader(headers: Headers): boolean {
  return headers.has('authorization');
}

export function mediaTypeOf(mime: string): PreparedMediaItem['media_type'] | null {
  return ALLOWED_MIME[mime] ?? null;
}

function emptyPrepared(error_code: ErrorCode): PreparedMedia {
  return { ok: false, provider_media_ids: [], items: [], error_code };
}

function uploadSignal(ctx: ConnectorContext): AbortSignal {
  const timeout = AbortSignal.timeout(PUT_TIMEOUT_MS);
  return ctx.signal ? AbortSignal.any([ctx.signal, timeout]) : timeout;
}

export function assertStorageUrl(raw: string): URL {
  const url = assertPublicHttpsUrl(raw);
  if (url.protocol !== 'https:') {
    throw new Error('storage url must be https');
  }
  return url;
}

export function classifyLocal(file: ResolvedLocalMedia): 'skip' | 'reject' | { role: 'media' | 'cover'; media_type: PreparedMediaItem['media_type'] } {
  if (file.kind === 'subtitle' || file.mime === 'application/x-subrip' || file.mime === 'text/vtt') {
    return 'skip';
  }
  if (file.kind === 'font' || file.kind === 'audio') return 'reject';
  const media_type = mediaTypeOf(file.mime);
  if (!media_type) return 'reject';
  const metaRole = file.metadata && file.metadata['role'] === 'cover' ? 'cover' : null;
  const name = file.filename.toLowerCase();
  const role = metaRole ?? (name.includes('reel-cover') || name.includes('cover.') ? 'cover' : 'media');
  return { role, media_type };
}

export function instagramSizeLimit(mediaType: PreparedMediaItem['media_type']): number {
  if (mediaType === 'video') return INSTAGRAM_VIDEO_MAX_BYTES;
  return INSTAGRAM_IMAGE_MAX_BYTES;
}

async function putFile(
  transport: (input: string, init: RequestInit) => Promise<Response>,
  ctx: ConnectorContext,
  uploadUrl: string,
  contentType: string,
  bytes: Uint8Array,
): Promise<{ ok: true } | { ok: false; error_code: ErrorCode }> {
  const headers = new Headers({ 'content-type': contentType });
  if (rejectStorageAuthHeader(headers)) return { ok: false, error_code: 'VALIDATION_FAILED' };
  let response: Response;
  try {
    response = await transport(uploadUrl, {
      method: 'PUT',
      headers,
      body: Buffer.from(bytes),
      redirect: 'error',
      signal: uploadSignal(ctx),
    });
  } catch {
    return { ok: false, error_code: 'PROVIDER_UNAVAILABLE' };
  }
  if (response.type === 'opaqueredirect' || (response.status >= 300 && response.status < 400)) {
    return { ok: false, error_code: 'VALIDATION_FAILED' };
  }
  const sentAuth = new Headers(headers).has('authorization');
  if (sentAuth) return { ok: false, error_code: 'VALIDATION_FAILED' };
  if (response.status === 401 || response.status === 403) return { ok: false, error_code: 'VALIDATION_FAILED' };
  if (response.status === 429) return { ok: false, error_code: 'RATE_LIMITED' };
  if (response.status >= 500) return { ok: false, error_code: 'PROVIDER_UNAVAILABLE' };
  if (response.status < 200 || response.status >= 300) return { ok: false, error_code: 'UNKNOWN_OUTCOME' };
  await response.arrayBuffer().catch(() => undefined);
  return { ok: true };
}

export async function prepareZernioMedia(
  client: ZernioClient,
  ctx: ConnectorContext,
  input: PrepareMediaInput,
): Promise<PreparedMedia> {
  if (!ctx.readMedia) return emptyPrepared('INVALID_MEDIA');
  if (input.media.length === 0) return emptyPrepared('INVALID_MEDIA');
  if (input.media.length > INSTAGRAM_CAROUSEL_MAX) return emptyPrepared('INVALID_MEDIA');

  const items: PreparedMediaItem[] = [];
  const now = ctx.now();

  for (const ref of input.media) {
    const local = await ctx.readMedia(ref);
    if (!local) return emptyPrepared('NOT_FOUND');
    const classified = classifyLocal(local);
    if (classified === 'skip') continue;
    if (classified === 'reject') return emptyPrepared('INVALID_MEDIA');
    if (local.bytes.byteLength === 0 || local.bytes.byteLength > PRESIGN_MAX_BYTES) {
      return emptyPrepared('INVALID_MEDIA');
    }
    if (local.bytes.byteLength > instagramSizeLimit(classified.media_type)) {
      return emptyPrepared('INVALID_MEDIA');
    }
    if (local.mime !== ref.mime) return emptyPrepared('INVALID_MEDIA');

    const presigned = await client.presign(ctx, {
      filename: local.filename,
      contentType: local.mime,
      size: local.bytes.byteLength,
    });
    if (!presigned.ok) {
      return emptyPrepared(presigned.result.error_code ?? 'UNKNOWN_OUTCOME');
    }

    processScrubber.register(presigned.presign.upload_url);
    let uploadUrl: URL;
    let publicUrl: URL;
    try {
      uploadUrl = assertStorageUrl(presigned.presign.upload_url);
      publicUrl = assertStorageUrl(presigned.presign.public_url);
    } catch {
      return emptyPrepared('VALIDATION_FAILED');
    }
    const deadline = now.getTime() + presigned.presign.expires_in * 1000;
    if (ctx.now().getTime() >= deadline) return emptyPrepared('VALIDATION_FAILED');

    const put = await putFile(client.transport, ctx, uploadUrl.toString(), local.mime, local.bytes);
    if (!put.ok) return emptyPrepared(put.error_code);

    items.push({
      asset_id: ref.asset_id,
      checksum: ref.checksum,
      provider_key: presigned.presign.key.slice(0, 512),
      public_url: publicUrl.toString(),
      media_type: classified.media_type,
      role: classified.role,
      expires_at: new Date(now.getTime() + TEMP_MEDIA_TTL_MS).toISOString(),
    });
  }

  if (items.length === 0) return emptyPrepared('INVALID_MEDIA');
  return {
    ok: true,
    provider_media_ids: items.map((item) => item.provider_key),
    items,
    error_code: null,
  };
}

export function bindPrepareMedia(client: ZernioClient) {
  return (ctx: ConnectorContext, input: PrepareMediaInput) => prepareZernioMedia(client, ctx, input);
}

export type { MediaRef };
