/**
 * پذیرش M5.2 — کشف و نگاشت صریح حساب Zernio (HTTP ساختگی).
 * گواه اتصال یا انتشار زنده نیست.
 */
import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import type { BrandDetail } from '@studio/contracts';
import { createHarness, type Harness, type TestClient } from '../support/harness.ts';

const KEY = 'test-zernio-secret-key';
const IG_ID = '66b2e19d8c3f5a7e9d0b1c2d';
const LI_ID = '66b2e19d8c3f5a7e9d0b1c2e';
const PROFILE = { _id: '66a1f0c2a4b9d3e8f1a2b3c4', name: 'Default', isDefault: true };

const ACCOUNTS = [
  {
    _id: IG_ID,
    platform: 'instagram',
    isActive: true,
    username: 'hamidrezafalahi.ir',
    profileId: PROFILE,
  },
  {
    _id: LI_ID,
    platform: 'linkedin',
    isActive: true,
    username: 'hamidreza falahi',
    profileId: PROFILE,
  },
];

let harness: Harness;
let owner: TestClient;
let brandA: BrandDetail;
let brandB: BrandDetail;

before(async () => {
  harness = await createHarness({
    zernioEnv: { ZERNIO_API_KEY: KEY },
    zernioFetch: async (input: string, init: RequestInit) => {
      const auth = new Headers(init?.headers).get('authorization');
      if (auth !== `Bearer ${KEY}`) {
        return Response.json({ error: 'unauthorized', code: 'invalid_credentials' }, { status: 401 });
      }
      const url = new URL(input);
      if ((init?.method ?? 'GET').toUpperCase() === 'GET' && url.pathname.endsWith('/v1/accounts')) {
        return Response.json({ accounts: ACCOUNTS, hasAnalyticsAccess: true });
      }
      return new Response('{}', { status: 404 });
    },
  });
  owner = await harness.owner();
  const createdA = await owner.ok('createBrand', {
    params: { workspace_id: owner.workspaceId },
    body: { name: 'برند زرنیو الف', industry_pack_id: 'web-services' },
  });
  brandA = createdA;
  const createdB = await owner.ok('createBrand', {
    params: { workspace_id: owner.workspaceId },
    body: { name: 'برند زرنیو ب', industry_pack_id: 'generic' },
  });
  brandB = createdB;
});

after(async () => {
  await harness.close();
});

describe('M5.2 نگاشت حساب زرنیو', () => {
  it('کشف دو حساب بدون انتخاب خودکار و بدون verified انتشار', async () => {
    const connection = await owner.ok('createConnection', {
      params: owner.brand(brandA.brand.id),
      body: {
        provider: 'zernio',
        config: { credential_source: 'env', env_key: 'ZERNIO_API_KEY' },
      },
    });
    assert.equal(connection.health?.ok, true);
    assert.match(connection.health?.account_label ?? '', /هنوز انتخاب نشده/);
    assert.equal(connection.external_account_id, null);
    const listed = await owner.ok('listConnectionAccounts', {
      params: { ...owner.brand(brandA.brand.id), connection_id: connection.id },
    });
    assert.equal(listed.items.length, 2);
    assert.equal(listed.items[0]?.platform, 'instagram');
    assert.equal(listed.items[0]?.username, 'hamidrezafalahi.ir');
    assert.equal(listed.items[0]?.profile_id, PROFILE._id);
    assert.equal(listed.items[1]?.platform, 'linkedin');
    assert.equal(
      connection.capabilities.some((item) => item.action === 'feed_publish' && item.status === 'verified'),
      false,
    );
  });

  it('انتخاب صریح اینستاگرام را ذخیره می‌کند و برند دیگر همان حساب را برنمی‌دارد', async () => {
    const list = await owner.ok('listConnections', { params: owner.brand(brandA.brand.id) });
    const connection = list.items[0];
    assert.ok(connection);
    const mapped = await owner.ok('mapConnectionAccount', {
      params: { ...owner.brand(brandA.brand.id), connection_id: connection.id },
      body: { account_id: IG_ID },
    });
    assert.equal(mapped.external_account_id, IG_ID);
    assert.equal(mapped.mapped_profile_id, PROFILE._id);
    assert.equal(mapped.health?.account_label, 'hamidrezafalahi.ir');
    assert.equal(
      mapped.capabilities.some((item) => item.action === 'feed_publish' && item.status === 'verified'),
      false,
    );

    const other = await owner.ok('createConnection', {
      params: owner.brand(brandB.brand.id),
      body: {
        provider: 'zernio',
        config: { credential_source: 'env', env_key: 'ZERNIO_API_KEY' },
      },
    });
    await owner.fail('mapConnectionAccount', 'CONFLICT', {
      params: { ...owner.brand(brandB.brand.id), connection_id: other.id },
      body: { account_id: IG_ID },
    });
    const again = await owner.ok('mapConnectionAccount', {
      params: { ...owner.brand(brandA.brand.id), connection_id: connection.id },
      body: { account_id: IG_ID },
    });
    assert.equal(again.external_account_id, IG_ID);
  });
});
