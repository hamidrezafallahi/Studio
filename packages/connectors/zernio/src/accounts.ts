/**
 * نرمال‌سازی پاسخ واقعی GET /v1/accounts (پوشش accounts + hasAnalyticsAccess).
 * شناسهٔ حساب: `_id`؛ `id` فقط سازگار جایگزین است. profileId رشته یا شیء پروفایل.
 * هرگز شیء پروفایل را با تبدیل رشته‌ای به "[object Object]" تبدیل نمی‌کند.
 */

import type { ZernioAccountsPage, ZernioListedAccount } from './types.ts';

const ID_MAX = 128;
const NAME_MAX = 200;

export type ParseAccountsFailure = { ok: false; reason: 'malformed' };
export type ParseAccountsSuccess = { ok: true; page: ZernioAccountsPage };
export type ParseAccountsResult = ParseAccountsSuccess | ParseAccountsFailure;

function asStringId(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return trimmed ? trimmed.slice(0, ID_MAX) : null;
}

function asName(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return trimmed ? trimmed.slice(0, NAME_MAX) : null;
}

/** شناسهٔ حساب ارائه‌دهنده: `_id` مقدم است؛ `id` فقط اگر رشته باشد. */
export function accountIdentifier(row: Record<string, unknown>): string | null {
  return asStringId(row._id) ?? asStringId(row.id);
}

/**
 * profileId در پاسخ زنده شیء پروفایل است (`_id`/`name`)؛ در سند گاهی رشته.
 * شیء بدون شناسهٔ رشته‌ای کنار گذاشته می‌شود؛ هرگز String(object) نمی‌شود.
 */
export function profileFrom(value: unknown): { id: string; name: string | null } | null {
  if (typeof value === 'string') {
    const id = asStringId(value);
    return id ? { id, name: null } : null;
  }
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const row = value as Record<string, unknown>;
  const id = asStringId(row._id) ?? asStringId(row.id);
  if (!id) return null;
  return { id, name: asName(row.name) };
}

export function asListedAccount(row: unknown): ZernioListedAccount | null {
  if (!row || typeof row !== 'object' || Array.isArray(row)) return null;
  const item = row as Record<string, unknown>;
  const id = accountIdentifier(item);
  const platform = asName(item.platform)?.toLowerCase() ?? '';
  const profile = profileFrom(item.profileId);
  if (!id || !platform || !profile) return null;
  return {
    id,
    platform,
    profile_id: profile.id,
    profile_name: profile.name,
    username: asName(item.username),
    display_name: asName(item.displayName),
    is_active: item.isActive === true,
    needs_reconnection: item.needsReconnection === true,
  };
}

/**
 * فهرست خالی معتبر است. آرایهٔ غیرخالی که هیچ ردیف قابل‌نرمالی ندارد پاسخ ناقص است،
 * نه «حسابی وجود ندارد». ردیف‌های معتبر دور ریخته نمی‌شوند.
 */
export function parseAccountsPage(json: unknown): ParseAccountsResult {
  if (!json || typeof json !== 'object' || Array.isArray(json)) return { ok: false, reason: 'malformed' };
  const raw = json as Record<string, unknown>;
  if (!Array.isArray(raw.accounts)) return { ok: false, reason: 'malformed' };
  const accounts: ZernioListedAccount[] = [];
  for (const item of raw.accounts) {
    const parsed = asListedAccount(item);
    if (parsed) accounts.push(parsed);
  }
  if (raw.accounts.length > 0 && accounts.length === 0) return { ok: false, reason: 'malformed' };
  return {
    ok: true,
    page: {
      accounts,
      has_analytics_access: raw.hasAnalyticsAccess === true,
      truncated: typeof raw.warning === 'string' && raw.warning.length > 0,
    },
  };
}
