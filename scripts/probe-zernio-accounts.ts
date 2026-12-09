/**
 * کشف خواندنی زندهٔ GET /v1/accounts با کلید STUDIO_HOME/.env.
 * هیچ حسابی انتخاب، منتشر، آپلود یا حذف نمی‌شود. کلید چاپ نمی‌شود.
 *   node scripts/probe-zernio-accounts.ts
 */
import { loadRuntimeConfig } from '@studio/config';
import {
  asListedAccount,
  parseAccountsPage,
  ZERNIO_API_ORIGIN,
  ZERNIO_ENV_KEY,
} from '../packages/connectors/zernio/src/index.ts';

loadRuntimeConfig();
const key = process.env[ZERNIO_ENV_KEY]?.trim() ?? '';
if (!key) {
  console.log(JSON.stringify({ ok: false, error: 'ZERNIO_API_KEY missing in STUDIO_HOME/.env' }));
  process.exit(1);
}

const url = `${ZERNIO_API_ORIGIN}/v1/accounts`;
const response = await fetch(url, {
  method: 'GET',
  headers: { accept: 'application/json', authorization: `Bearer ${key}` },
  redirect: 'error',
});
const text = await response.text();
let json: unknown;
try {
  json = JSON.parse(text) as unknown;
} catch {
  json = undefined;
}
const parsed = parseAccountsPage(json);
const rawAccounts = json && typeof json === 'object' && Array.isArray((json as { accounts?: unknown }).accounts)
  ? ((json as { accounts: unknown[] }).accounts)
  : [];
const legacyDropped = rawAccounts.filter((row) => {
  if (!row || typeof row !== 'object') return true;
  const item = row as Record<string, unknown>;
  return typeof item.profileId !== 'string';
}).length;

console.log(
  JSON.stringify(
    {
      ok: response.ok && parsed.ok,
      status: response.status,
      top_keys: json && typeof json === 'object' && !Array.isArray(json) ? Object.keys(json) : [],
      raw_count: rawAccounts.length,
      parsed_count: parsed.ok ? parsed.page.accounts.length : 0,
      malformed: parsed.ok ? false : true,
      instagram_active: parsed.ok
        ? parsed.page.accounts.filter((item) => item.platform === 'instagram' && item.is_active).length
        : 0,
      linkedin_active: parsed.ok
        ? parsed.page.accounts.filter((item) => item.platform === 'linkedin' && item.is_active).length
        : 0,
      usernames: parsed.ok ? parsed.page.accounts.map((item) => ({ platform: item.platform, username: item.username, is_active: item.is_active })) : [],
      legacy_would_drop: legacyDropped,
      sample_profileId_type:
        rawAccounts[0] && typeof rawAccounts[0] === 'object'
          ? Array.isArray((rawAccounts[0] as { profileId?: unknown }).profileId)
            ? 'array'
            : typeof (rawAccounts[0] as { profileId?: unknown }).profileId
          : null,
      sample_has_id: rawAccounts[0] && typeof rawAccounts[0] === 'object' ? 'id' in (rawAccounts[0] as object) : null,
      sample_has__id: rawAccounts[0] && typeof rawAccounts[0] === 'object' ? '_id' in (rawAccounts[0] as object) : null,
      first_parsed: parsed.ok ? asListedAccount(rawAccounts[0]) : null,
    },
    null,
    2,
  ),
);
if (!response.ok || !parsed.ok) process.exit(1);
