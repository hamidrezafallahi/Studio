/**
 * شکل‌های مستند API v1 زرنیو (بررسی 2026-12-09).
 * فیلد حدس‌زده ذخیره یا ارسال نمی‌شود.
 */

export const ZERNIO_API_ORIGIN = 'https://zernio.com/api';
export const ZERNIO_ENV_KEY = 'ZERNIO_API_KEY';
export const PRESIGN_MAX_BYTES = 5 * 1024 * 1024 * 1024;
export const ALLOWED_CREDENTIAL_SOURCES = ['vault', 'env'] as const;
export type ZernioCredentialSource = (typeof ALLOWED_CREDENTIAL_SOURCES)[number];

export type ZernioFetch = (input: string, init: RequestInit) => Promise<Response>;

export interface ZernioListedAccount {
  readonly id: string;
  readonly platform: string;
  readonly profile_id: string;
  readonly profile_name: string | null;
  readonly username: string | null;
  readonly display_name: string | null;
  readonly is_active: boolean;
  readonly needs_reconnection: boolean;
}

export interface ZernioAccountsPage {
  readonly accounts: readonly ZernioListedAccount[];
  readonly has_analytics_access: boolean;
  readonly truncated: boolean;
}

export interface ZernioErrorBody {
  readonly error?: unknown;
  readonly type?: unknown;
  readonly code?: unknown;
}

export interface ZernioPresignResult {
  readonly upload_url: string;
  readonly public_url: string;
  readonly key: string;
  readonly expires_in: number;
}
