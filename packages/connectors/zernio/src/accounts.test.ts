/**
 * رگرسیون شکل واقعی GET /v1/accounts (2026-12-09، خواندنی).
 * پاسخ زنده: پوشش accounts + hasAnalyticsAccess؛ حساب با `_id` بدون `id`؛ profileId شیء.
 * آزمون mock گواه اتصال زنده نیست.
 */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { asListedAccount, parseAccountsPage } from './accounts.ts';
import { createZernioConnector, type ZernioFetch } from './index.ts';
import { ZERNIO_ENV_KEY } from './types.ts';
import { randomUUID } from 'node:crypto';
import type { ConnectorContext } from '@studio/contracts';

const NOW = new Date('2026-12-09T12:00:00.000Z');
const ORIGIN = 'https://zernio.example.invalid/api';
const KEY = 'test-zernio-secret-key';

const PROFILE_OBJECT = {
  _id: '66a1f0c2a4b9d3e8f1a2b3c4',
  name: 'Default',
  isDefault: true,
};

/** شکل گزارش‌شدهٔ پاسخ زندهٔ مالک (بدون راز). */
const LIVE_SHAPED_ACCOUNTS = [
  {
    _id: '66b2e19d8c3f5a7e9d0b1c2d',
    platform: 'instagram',
    isActive: true,
    username: 'hamidrezafalahi.ir',
    profileId: PROFILE_OBJECT,
  },
  {
    _id: '66b2e19d8c3f5a7e9d0b1c2e',
    platform: 'linkedin',
    isActive: true,
    username: 'hamidreza falahi',
    profileId: PROFILE_OBJECT,
  },
];

/** همان باگ M5.1: profileId فقط اگر رشته بود پذیرفته می‌شد. */
function legacyAsAccount(row: unknown): { id: string; platform: string; profile_id: string } | null {
  if (!row || typeof row !== 'object') return null;
  const item = row as Record<string, unknown>;
  const id = typeof item._id === 'string' && item._id.trim() ? item._id.trim() : null;
  const platform = typeof item.platform === 'string' ? item.platform : '';
  const profileId = typeof item.profileId === 'string' ? item.profileId : '';
  if (!id || !platform || !profileId) return null;
  return { id, platform, profile_id: profileId };
}

function context(): ConnectorContext {
  return {
    connection: {
      id: randomUUID(),
      workspace_id: randomUUID(),
      brand_id: randomUUID(),
      provider: 'zernio',
      external_account_id: null,
      config: { api_origin: ORIGIN, credential_source: 'env', env_key: ZERNIO_ENV_KEY },
    },
    resolveSecret: async () => null,
    now: () => NOW,
    trace_id: 'test',
  };
}

function mockFetch(body: unknown, status = 200): ZernioFetch {
  return async () => Response.json(body, { status });
}

describe('رگرسیون فهرست حساب زرنیو (شکل واقعی)', () => {
  it('باگ قبلی: profileId شیء همهٔ حساب‌ها را دور می‌ریخت و اینستاگرام «نیست» دیده می‌شد', async () => {
    const legacy = LIVE_SHAPED_ACCOUNTS.map(legacyAsAccount).filter(Boolean);
    assert.equal(legacy.length, 0);
    const port = createZernioConnector({
      fetch: mockFetch({ accounts: LIVE_SHAPED_ACCOUNTS, hasAnalyticsAccess: true }),
      env: { [ZERNIO_ENV_KEY]: KEY },
    });
    const health = await port.validateConnection(context());
    assert.equal(health.ok, true);
    assert.match(health.account_label ?? '', /هنوز انتخاب نشده/);
    assert.equal(health.account_label?.includes('حساب اینستاگرام در فهرست نیست'), false);
  });

  it('حساب با `_id` بدون `id` و profileId شیء حفظ می‌شود', () => {
    const parsed = parseAccountsPage({ accounts: LIVE_SHAPED_ACCOUNTS, hasAnalyticsAccess: true });
    assert.equal(parsed.ok, true);
    if (!parsed.ok) return;
    assert.equal(parsed.page.accounts.length, 2);
    assert.equal(parsed.page.has_analytics_access, true);
    const ig = parsed.page.accounts.find((item) => item.platform === 'instagram');
    const li = parsed.page.accounts.find((item) => item.platform === 'linkedin');
    assert.equal(ig?.id, '66b2e19d8c3f5a7e9d0b1c2d');
    assert.equal(ig?.username, 'hamidrezafalahi.ir');
    assert.equal(ig?.is_active, true);
    assert.equal(ig?.profile_id, PROFILE_OBJECT._id);
    assert.equal(ig?.profile_name, 'Default');
    assert.equal(li?.username, 'hamidreza falahi');
    assert.equal(li?.is_active, true);
    assert.equal(JSON.stringify(ig).includes('[object Object]'), false);
  });

  it('profileId رشته‌ای سازگار است', () => {
    const parsed = asListedAccount({
      _id: 'acc-1',
      platform: 'instagram',
      profileId: '66a1f0c2a4b9d3e8f1a2b3c4',
      username: 'brand.example',
      isActive: true,
    });
    assert.equal(parsed?.profile_id, '66a1f0c2a4b9d3e8f1a2b3c4');
    assert.equal(parsed?.profile_name, null);
  });

  it('id رشته‌ای جایگزین `_id` است', () => {
    const parsed = asListedAccount({
      id: 'acc-legacy',
      platform: 'instagram',
      profileId: 'prof-1',
      isActive: true,
    });
    assert.equal(parsed?.id, 'acc-legacy');
  });

  it('حساب غیرفعال فهرست می‌شود و فعال نیست', () => {
    const parsed = asListedAccount({
      _id: 'acc-off',
      platform: 'instagram',
      profileId: { _id: 'prof-1', name: 'Default' },
      username: 'quiet',
      isActive: false,
    });
    assert.equal(parsed?.is_active, false);
    assert.equal(parsed?.username, 'quiet');
  });

  it('فهرست خالی با پاسخ ناقص فرق دارد', () => {
    const empty = parseAccountsPage({ accounts: [], hasAnalyticsAccess: false });
    assert.equal(empty.ok, true);
    if (empty.ok) assert.equal(empty.page.accounts.length, 0);
    assert.equal(parseAccountsPage({ hasAnalyticsAccess: false }).ok, false);
    assert.equal(parseAccountsPage(null).ok, false);
    assert.equal(parseAccountsPage({ accounts: [{ username: 'x' }] }).ok, false);
  });

  it('شیء پروفایل بدون شناسه رشته‌ای به [object Object] تبدیل نمی‌شود', () => {
    const parsed = asListedAccount({
      _id: 'acc-1',
      platform: 'instagram',
      profileId: { name: 'Default' },
      isActive: true,
    });
    assert.equal(parsed, null);
  });

  it('auth نامعتبر از فهرست خالی جدا است', async () => {
    const port = createZernioConnector({
      fetch: mockFetch({ error: 'unauthorized', code: 'invalid_credentials' }, 401),
      env: { [ZERNIO_ENV_KEY]: KEY },
    });
    const health = await port.validateConnection(context());
    assert.equal(health.ok, false);
    assert.equal(health.error_code, 'AUTH_EXPIRED');
    await assert.rejects(() => port.listAccounts(context()), (error: Error) => error.message.includes('AUTH_EXPIRED'));
  });
});
