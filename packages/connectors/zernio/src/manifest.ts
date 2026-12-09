import type { ConnectorManifest } from '@studio/contracts';

/** تاریخ بازخوانی اسناد رسمی Zernio برای این adapter. */
export const ZERNIO_DOCS_CHECKED_AT = '2026-12-09';

export const ZERNIO_DOCS = {
  index: 'https://docs.zernio.com/',
  api: 'https://docs.zernio.com/api-reference',
  media: 'https://docs.zernio.com/guides/media-uploads',
  presign: 'https://docs.zernio.com/media/get-media-presigned-url',
  posts: 'https://docs.zernio.com/posts/create-post',
  instagramPosts: 'https://docs.zernio.com/platforms/instagram/posts',
  accounts: 'https://docs.zernio.com/accounts/list-accounts',
  idempotency: 'https://docs.zernio.com/guides/idempotency',
  errors: 'https://docs.zernio.com/guides/error-handling',
  pricing: 'https://docs.zernio.com/pricing/social',
} as const;

export const zernioManifest: ConnectorManifest = {
  provider_id: 'zernio',
  title_fa: 'Zernio (مسیر انتشار منتخب)',
  auth_kind: 'api_key',
  cost_model: 'free_quota',
  docs_url: ZERNIO_DOCS.index,
  checked_at: ZERNIO_DOCS_CHECKED_AT,
  is_sample: false,
  implemented: true,
  capabilities: [
    {
      action: 'account_route',
      title_fa: 'آزمون کلید و فهرست حساب‌های متصل',
      status: 'needs_access',
      reason_code: 'OPTIONAL_ROUTE_NOT_CONNECTED',
      fallback_fa: 'خروجی ZIP دستی',
    },
    {
      action: 'media_upload',
      title_fa: 'آپلود موقت رسانه به ذخیرهٔ زرنیو',
      status: 'needs_access',
      reason_code: 'ACCOUNT_NOT_MAPPED',
      fallback_fa: 'بستهٔ ZIP دستی',
    },
    {
      action: 'feed_publish',
      title_fa: 'انتشار پست/کاروسل اینستاگرام',
      status: 'needs_access',
      reason_code: 'ACCOUNT_NOT_MAPPED',
      fallback_fa: 'بستهٔ انتشار دستی',
    },
    {
      action: 'carousel_publish',
      title_fa: 'انتشار کاروسل اینستاگرام',
      status: 'needs_access',
      reason_code: 'ACCOUNT_NOT_MAPPED',
      fallback_fa: 'بستهٔ کاروسل دستی',
    },
    {
      action: 'reel_publish',
      title_fa: 'انتشار ریلز اینستاگرام',
      status: 'needs_access',
      reason_code: 'ACCOUNT_NOT_MAPPED',
      fallback_fa: 'بستهٔ ریلز دستی',
    },
    {
      action: 'story_publish',
      title_fa: 'انتشار استوری اینستاگرام',
      status: 'needs_access',
      reason_code: 'ACCOUNT_NOT_MAPPED',
      fallback_fa: 'بستهٔ استوری دستی',
    },
    {
      action: 'post_publish',
      title_fa: 'انتشار لینکدین از مسیر Zernio',
      status: 'unverified',
      reason_code: 'LINKEDIN_AFTER_INSTAGRAM',
      fallback_fa: 'انتشار دستی لینکدین',
    },
    {
      action: 'trial_reel_publish',
      title_fa: 'ریلز تریال',
      status: 'manual_only',
      reason_code: 'API_NOT_PROVEN',
      fallback_fa: 'انتشار تریال دستی در اپ اینستاگرام',
    },
  ],
};
