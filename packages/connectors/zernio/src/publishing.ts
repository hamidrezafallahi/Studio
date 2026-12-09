/**
 * ساخت و تفسیر POST /v1/posts برای اینستاگرام طبق اسناد 2026-12-09:
 * https://docs.zernio.com/platforms/instagram/posts
 * https://docs.zernio.com/posts/create-post
 * https://docs.zernio.com/guides/idempotency
 *
 * زمان‌بندی با worker استودیو است؛ scheduledFor زرنیو فرستاده نمی‌شود.
 */
import type {
  ConnectorResult,
  ContentFormat,
  ErrorCode,
  PreparedMediaItem,
  PublishInput,
} from '@studio/contracts';
import { failed, result } from './errors.ts';
import { INSTAGRAM_CAROUSEL_MAX } from './media.ts';

export const STUDIO_PUBLISH_NOW = true;
export const INSTAGRAM_CAPTION_MAX = 2200;
export const INSTAGRAM_CAROUSEL_MIN = 2;
export const REEL_MAX_DURATION_MS = 15 * 60 * 1000;
export const STORY_VIDEO_MAX_DURATION_MS = 60 * 1000;
export const CAROUSEL_VIDEO_MAX_DURATION_MS = 90 * 1000;
export const FEED_ASPECT_MIN = 0.5625;
export const FEED_ASPECT_MAX = 1.91;
export const INSTAGRAM_IMAGE_TYPES = new Set(['image/jpeg', 'image/png']);
export const INSTAGRAM_VIDEO_TYPES = new Set(['video/mp4']);

export const PUBLISH_ACTIONS = ['feed_publish', 'carousel_publish', 'reel_publish', 'story_publish'] as const;
export type InstagramPublishAction = (typeof PUBLISH_ACTIONS)[number];

export interface ZernioMediaItemPayload {
  readonly type: 'image' | 'video';
  readonly url: string;
  readonly altText?: string;
  readonly instagramThumbnail?: string;
}

export interface ZernioPlatformPayload {
  readonly platform: 'instagram';
  readonly accountId: string;
  readonly platformSpecificData?: {
    readonly contentType?: 'story';
    readonly shareToFeed?: boolean;
    readonly instagramThumbnail?: string;
    readonly reelCover?: string;
  };
}

export interface ZernioPostBody {
  readonly content: string;
  readonly mediaItems: readonly ZernioMediaItemPayload[];
  readonly platforms: readonly ZernioPlatformPayload[];
  readonly publishNow: true;
}

export interface MediaPublishMeta {
  readonly mime?: string;
  readonly duration_ms?: number;
  readonly width?: number;
  readonly height?: number;
}

export interface BuildPublishInput {
  readonly action: string;
  readonly format: ContentFormat;
  readonly caption: string;
  readonly accountId: string;
  readonly items: readonly PreparedMediaItem[];
  readonly expectedCount: number;
  readonly now: Date;
  readonly meta?: Readonly<Record<string, MediaPublishMeta>>;
}

export type BuildPublishResult =
  | { ok: true; body: ZernioPostBody; sanitized: ZernioPostBody }
  | { ok: false; error_code: ErrorCode };

function asAction(action: string): InstagramPublishAction | null {
  return (PUBLISH_ACTIONS as readonly string[]).includes(action) ? (action as InstagramPublishAction) : null;
}

function actionMatchesFormat(action: InstagramPublishAction, format: ContentFormat): boolean {
  if (action === 'feed_publish') return format === 'post';
  if (action === 'carousel_publish') return format === 'carousel';
  if (action === 'reel_publish') return format === 'reel';
  return format === 'story';
}

function metaOf(input: BuildPublishInput, item: PreparedMediaItem): MediaPublishMeta {
  return input.meta?.[item.asset_id] ?? {};
}

function durationMs(input: BuildPublishInput, item: PreparedMediaItem): number | null {
  const raw = metaOf(input, item).duration_ms;
  return typeof raw === 'number' && Number.isFinite(raw) && raw > 0 ? raw : null;
}

function aspectOf(input: BuildPublishInput, item: PreparedMediaItem): number | null {
  const extra = metaOf(input, item);
  if (typeof extra.width === 'number' && typeof extra.height === 'number' && extra.width > 0 && extra.height > 0) {
    return extra.width / extra.height;
  }
  return null;
}

function liveItems(items: readonly PreparedMediaItem[], now: Date): PreparedMediaItem[] | null {
  const live: PreparedMediaItem[] = [];
  for (const item of items) {
    if (item.media_type === 'gif') return null;
    if (new Date(item.expires_at).getTime() <= now.getTime()) return null;
    live.push(item);
  }
  return live;
}

function imagePayload(item: PreparedMediaItem): ZernioMediaItemPayload | null {
  if (item.media_type !== 'image') return null;
  return { type: 'image', url: item.public_url };
}

function videoPayload(item: PreparedMediaItem, coverUrl?: string): ZernioMediaItemPayload | null {
  if (item.media_type !== 'video') return null;
  return coverUrl
    ? { type: 'video', url: item.public_url, instagramThumbnail: coverUrl }
    : { type: 'video', url: item.public_url };
}

function sanitizeUrl(url: string): string {
  try {
    const parsed = new URL(url);
    parsed.search = '';
    parsed.hash = '';
    return parsed.toString();
  } catch {
    return 'https://redacted.invalid/media';
  }
}

export function sanitizePostBody(body: ZernioPostBody): ZernioPostBody {
  return {
    content: body.content,
    publishNow: true,
    mediaItems: body.mediaItems.map((item) => ({
      type: item.type,
      url: sanitizeUrl(item.url),
      ...(item.altText ? { altText: item.altText } : {}),
      ...(item.instagramThumbnail ? { instagramThumbnail: sanitizeUrl(item.instagramThumbnail) } : {}),
    })),
    platforms: body.platforms.map((platform) => ({
      platform: 'instagram',
      accountId: platform.accountId,
      ...(platform.platformSpecificData
        ? {
            platformSpecificData: {
              ...platform.platformSpecificData,
              ...(platform.platformSpecificData.instagramThumbnail
                ? { instagramThumbnail: sanitizeUrl(platform.platformSpecificData.instagramThumbnail) }
                : {}),
              ...(platform.platformSpecificData.reelCover
                ? { reelCover: sanitizeUrl(platform.platformSpecificData.reelCover) }
                : {}),
            },
          }
        : {}),
    })),
  };
}

function fail(error_code: ErrorCode): BuildPublishResult {
  return { ok: false, error_code };
}

/**
 * کاروسل: همهٔ اسلایدهای تأییدشده به ترتیب، حتی اگر فایل اول role=cover داشته باشد.
 * ریلز: تصویر cover فقط در فیلد مستند thumbnail می‌آید، نه به‌عنوان آیتم مستقل.
 * استوری چندفریم: رد؛ API فقط اولی را برمی‌دارد.
 */
export function buildInstagramPost(input: BuildPublishInput): BuildPublishResult {
  const action = asAction(input.action);
  if (!action) return fail('UNSUPPORTED_CAPABILITY');
  if (input.format !== 'post' && input.format !== 'carousel' && input.format !== 'reel' && input.format !== 'story') {
    return fail('UNSUPPORTED_CAPABILITY');
  }
  if (!actionMatchesFormat(action, input.format)) return fail('VALIDATION_FAILED');
  if (!input.accountId.trim()) return fail('VALIDATION_FAILED');
  if (input.caption.length > INSTAGRAM_CAPTION_MAX) return fail('VALIDATION_FAILED');
  if (input.items.length === 0) return fail('INVALID_MEDIA');
  if (input.items.length !== input.expectedCount) return fail('INVALID_MEDIA');

  const live = liveItems(input.items, input.now);
  if (!live) return fail('INVALID_MEDIA');

  const ordered = live;
  const covers = ordered.filter((item) => item.role === 'cover');
  const media = ordered.filter((item) => item.role === 'media');

  let mediaItems: ZernioMediaItemPayload[] = [];
  let platform: ZernioPlatformPayload = { platform: 'instagram', accountId: input.accountId };

  if (action === 'feed_publish') {
    if (ordered.length !== 1) return fail('INVALID_MEDIA');
    const only = ordered[0] as PreparedMediaItem;
    if (only.media_type !== 'image') return fail('INVALID_MEDIA');
    const image = imagePayload(only);
    if (!image) return fail('INVALID_MEDIA');
    const aspect = aspectOf(input, only);
    if (aspect !== null && (aspect < FEED_ASPECT_MIN || aspect > FEED_ASPECT_MAX)) return fail('INVALID_MEDIA');
    mediaItems = [image];
  } else if (action === 'carousel_publish') {
    if (ordered.length < INSTAGRAM_CAROUSEL_MIN || ordered.length > INSTAGRAM_CAROUSEL_MAX) return fail('INVALID_MEDIA');
    const slides: ZernioMediaItemPayload[] = [];
    for (const item of ordered) {
      if (item.media_type === 'video') {
        const duration = durationMs(input, item);
        if (duration !== null && duration > CAROUSEL_VIDEO_MAX_DURATION_MS) return fail('INVALID_MEDIA');
        const video = videoPayload(item);
        if (!video) return fail('INVALID_MEDIA');
        slides.push(video);
      } else {
        const image = imagePayload(item);
        if (!image) return fail('INVALID_MEDIA');
        slides.push(image);
      }
    }
    if (slides.length !== input.expectedCount) return fail('INVALID_MEDIA');
    mediaItems = slides;
  } else if (action === 'story_publish') {
    const frames = ordered.filter((item) => item.role === 'media' || item.media_type === 'video' || item.media_type === 'image');
    if (frames.length !== 1) return fail('INVALID_MEDIA');
    const only = frames[0] as PreparedMediaItem;
    if (only.media_type === 'video') {
      const duration = durationMs(input, only);
      if (duration !== null && duration > STORY_VIDEO_MAX_DURATION_MS) return fail('INVALID_MEDIA');
      const video = videoPayload(only);
      if (!video) return fail('INVALID_MEDIA');
      mediaItems = [video];
    } else {
      const image = imagePayload(only);
      if (!image) return fail('INVALID_MEDIA');
      mediaItems = [image];
    }
    platform = {
      platform: 'instagram',
      accountId: input.accountId,
      platformSpecificData: { contentType: 'story' },
    };
  } else {
    const videos = media.filter((item) => item.media_type === 'video');
    const extraMedia = media.filter((item) => item.media_type !== 'video');
    if (videos.length !== 1 || extraMedia.length > 0) return fail('INVALID_MEDIA');
    if (covers.length > 1) return fail('INVALID_MEDIA');
    const video = videos[0] as PreparedMediaItem;
    const duration = durationMs(input, video);
    if (duration !== null && duration > REEL_MAX_DURATION_MS) return fail('INVALID_MEDIA');
    const coverUrl = covers[0]?.media_type === 'image' ? covers[0].public_url : undefined;
    const payload = videoPayload(video, coverUrl);
    if (!payload) return fail('INVALID_MEDIA');
    mediaItems = [payload];
    platform = {
      platform: 'instagram',
      accountId: input.accountId,
      platformSpecificData: {
        ...(coverUrl ? { instagramThumbnail: coverUrl, reelCover: coverUrl } : {}),
      },
    };
  }

  const body: ZernioPostBody = {
    content: input.caption,
    mediaItems,
    platforms: [platform],
    publishNow: STUDIO_PUBLISH_NOW,
  };
  return { ok: true, body, sanitized: sanitizePostBody(body) };
}

export function preparedFromPublish(input: PublishInput): PreparedMediaItem[] {
  return input.prepared_media ?? [];
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
}

function pickId(row: Record<string, unknown>): string | null {
  if (typeof row['_id'] === 'string' && row['_id'].trim()) return row['_id'].trim();
  if (typeof row['id'] === 'string' && row['id'].trim()) return row['id'].trim();
  return null;
}

export interface ParsedZernioPost {
  readonly provider_post_id: string | null;
  readonly overall: string | null;
  readonly platform_status: string | null;
  readonly platform_post_id: string | null;
  readonly platform_post_url: string | null;
  readonly platform_error: string | null;
}

export function parseZernioPost(json: unknown): ParsedZernioPost | null {
  const root = asRecord(json);
  if (!root) return null;
  const post = asRecord(root['post']) ?? (typeof root['_id'] === 'string' ? root : null);
  if (!post) return null;
  const provider_post_id = pickId(post);
  const overall = typeof post['status'] === 'string' ? post['status'] : null;
  const platforms = Array.isArray(post['platforms']) ? post['platforms'] : [];
  const instagram = platforms
    .map((item) => asRecord(item))
    .find((item) => item && item['platform'] === 'instagram');
  return {
    provider_post_id,
    overall,
    platform_status: instagram && typeof instagram['status'] === 'string' ? instagram['status'] : null,
    platform_post_id:
      instagram && typeof instagram['platformPostId'] === 'string' ? instagram['platformPostId'] : null,
    platform_post_url:
      instagram && typeof instagram['platformPostUrl'] === 'string' ? instagram['platformPostUrl'] : null,
    platform_error:
      instagram && typeof instagram['error'] === 'string'
        ? instagram['error']
        : instagram && asRecord(instagram['error']) && typeof asRecord(instagram['error'])?.['message'] === 'string'
          ? String(asRecord(instagram['error'])?.['message'])
          : null,
  };
}

export function existingPostIdFromConflict(json: unknown): string | null {
  const root = asRecord(json);
  const details = root ? asRecord(root['details']) : null;
  if (details && typeof details['existingPostId'] === 'string' && details['existingPostId'].trim()) {
    return details['existingPostId'].trim();
  }
  return null;
}

function evidence(parsed: ParsedZernioPost): string {
  const parts = [
    parsed.overall ? `overall:${parsed.overall}` : null,
    parsed.platform_status ? `ig:${parsed.platform_status}` : null,
  ].filter(Boolean);
  return parts.join(';').slice(0, 512) || 'zernio_post';
}

/** HTTP 2xx به‌تنهایی انتشار نیست. */
export function connectorResultFromPost(parsed: ParsedZernioPost, providerRequestId: string | null): ConnectorResult {
  const id = parsed.provider_post_id;
  const ig = (parsed.platform_status ?? parsed.overall ?? '').toLowerCase();
  const overall = (parsed.overall ?? '').toLowerCase();
  const base = {
    external_id: id,
    external_url: parsed.platform_post_url,
    provider_request_id: providerRequestId,
    retry_after: null as number | null,
    error_code: null as ErrorCode | null,
    cost_actual: null,
    evidence_ref: evidence(parsed),
  };

  if (!id) {
    return result({ status: 'unknown', ...base, external_id: null, error_code: 'UNKNOWN_OUTCOME' });
  }
  if (ig === 'published' && (overall === 'published' || overall === '')) {
    return result({ status: 'succeeded', ...base });
  }
  if (overall === 'partial' || ig === 'partial') {
    return result({ status: 'unknown', ...base, error_code: 'UNKNOWN_OUTCOME' });
  }
  if (overall === 'failed' || ig === 'failed') {
    return result({ status: 'failed', ...base, error_code: 'VALIDATION_FAILED' });
  }
  if (
    overall === 'publishing' ||
    overall === 'pending' ||
    overall === 'scheduled' ||
    ig === 'publishing' ||
    ig === 'pending' ||
    ig === 'scheduled'
  ) {
    return result({ status: 'accepted', ...base });
  }
  return result({ status: 'unknown', ...base, error_code: 'UNKNOWN_OUTCOME' });
}

export function unknownPostResult(providerRequestId: string | null = null): ConnectorResult {
  return result({
    status: 'unknown',
    error_code: 'UNKNOWN_OUTCOME',
    provider_request_id: providerRequestId,
  });
}
