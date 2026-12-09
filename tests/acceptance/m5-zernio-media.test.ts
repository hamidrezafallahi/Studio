/**
 * پذیرش M5.3 — آپلود رسانه به زرنیو (HTTP ساختگی). گواه آپلود زنده نیست و POST /v1/posts ندارد.
 */
import assert from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';
import { after, before, describe, it } from 'node:test';
import type { BrandDetail } from '@studio/contracts';
import { assetRepo } from '@studio/data';
import { tinyJpeg, tinyPng } from '@studio/media/fixtures';
import { createHarness, type Harness, type TestClient } from '../support/harness.ts';

const KEY = 'test-zernio-secret-key-media';
const IG_ID = '66b2e19d8c3f5a7e9d0b1c2d';
const PROFILE = { _id: '66a1f0c2a4b9d3e8f1a2b3c4', name: 'Default', isDefault: true };
const PUBLIC = 'https://media.example.invalid/temp/photo.jpg';
const STORAGE = 'https://bucket.example.invalid/temp/photo.jpg?X-Amz-Signature=upload-secret';

const calls: { method: string; path: string; auth: boolean }[] = [];

let harness: Harness;
let owner: TestClient;
let brandA: BrandDetail;
let brandB: BrandDetail;
let connectionId: string;

before(async () => {
  harness = await createHarness({
    zernioEnv: { ZERNIO_API_KEY: KEY },
    zernioFetch: async (input: string, init: RequestInit) => {
      const url = new URL(input);
      const method = (init?.method ?? 'GET').toUpperCase();
      const headers = new Headers(init?.headers);
      calls.push({ method, path: url.pathname, auth: headers.has('authorization') });
      if (method === 'POST' && url.pathname.endsWith('/v1/posts')) {
        throw new Error('publish must not run in M5.3');
      }
      if (method === 'PUT') {
        assert.equal(headers.has('authorization'), false);
        return new Response('', { status: 200 });
      }
      if (headers.get('authorization') !== `Bearer ${KEY}`) {
        return Response.json({ error: 'unauthorized', code: 'invalid_credentials' }, { status: 401 });
      }
      if (method === 'GET' && url.pathname.endsWith('/v1/accounts')) {
        return Response.json({
          accounts: [
            { _id: IG_ID, platform: 'instagram', isActive: true, username: 'hamidrezafalahi.ir', profileId: PROFILE },
          ],
          hasAnalyticsAccess: true,
        });
      }
      if (method === 'POST' && url.pathname.endsWith('/v1/media/presign')) {
        return Response.json({
          uploadUrl: STORAGE,
          publicUrl: PUBLIC,
          key: `temp/${calls.length}_photo.jpg`,
          expiresIn: 3600,
        });
      }
      return new Response('{}', { status: 404 });
    },
  });
  owner = await harness.owner();
  brandA = await owner.ok('createBrand', {
    params: { workspace_id: owner.workspaceId },
    body: { name: 'برند آپلود الف', industry_pack_id: 'web-services' },
  });
  brandB = await owner.ok('createBrand', {
    params: { workspace_id: owner.workspaceId },
    body: { name: 'برند آپلود ب', industry_pack_id: 'generic' },
  });
  const connection = await owner.ok('createConnection', {
    params: owner.brand(brandA.brand.id),
    body: { provider: 'zernio', config: { credential_source: 'env', env_key: 'ZERNIO_API_KEY' } },
  });
  const mapped = await owner.ok('mapConnectionAccount', {
    params: { ...owner.brand(brandA.brand.id), connection_id: connection.id },
    body: { account_id: IG_ID },
  });
  connectionId = mapped.id;
  assert.equal(mapped.capabilities.some((item) => item.action === 'media_upload' && item.status === 'verified'), true);
  assert.equal(mapped.capabilities.some((item) => item.action === 'feed_publish' && item.status === 'verified'), false);
});

after(async () => {
  await harness.close();
});

describe('M5.3 آپلود رسانه زرنیو', () => {
  it('خشک‌اجرا تصویر تکی را می‌سنجد بدون PUT و بدون هزینهٔ حساب تازه', async () => {
    calls.length = 0;
    const asset = (await owner.uploadAsset(
      brandA.brand.id,
      { kind: 'image', filename: 'probe.jpg', license: 'اثر خود مالک' },
      tinyJpeg(48, 48),
    )).json;
    const dry = await owner.ok('prepareZernioMedia', {
      params: { ...owner.brand(brandA.brand.id), connection_id: connectionId },
      body: { asset_ids: [asset.id], confirm_upload: false },
    });
    assert.equal(dry.ok, true);
    assert.equal(dry.dry_run, true);
    assert.equal(dry.charge_risk, false);
    assert.equal(dry.items.length, 1);
    assert.equal(dry.items[0]?.asset_id, asset.id);
    assert.equal(dry.items[0]?.media_type, 'image');
    assert.equal(dry.items[0]?.role, 'media');
    assert.equal(dry.items[0]?.provider_key, 'dry-run');
    assert.equal(dry.provider_media_ids.length, 0);
    assert.equal(calls.some((item) => item.method === 'PUT'), false);
    assert.equal(calls.some((item) => item.path.endsWith('/v1/media/presign')), false);
    assert.equal(calls.some((item) => item.path.endsWith('/v1/posts')), false);
  });

  it('خشک‌اجرا دارایی غایب، برند دیگر و نوع نامجاز را با خطا رد می‌کند', async () => {
    await owner.fail('prepareZernioMedia', 'NOT_FOUND', {
      params: { ...owner.brand(brandA.brand.id), connection_id: connectionId },
      body: { asset_ids: ['0190d5a0-0000-7000-8000-00000000ffff'], confirm_upload: false },
    });
    const foreign = (await owner.uploadAsset(
      brandB.brand.id,
      { kind: 'image', filename: 'other-dry.jpg', license: 'اثر خود مالک' },
      tinyJpeg(32, 32),
    )).json;
    await owner.fail('prepareZernioMedia', 'NOT_FOUND', {
      params: { ...owner.brand(brandA.brand.id), connection_id: connectionId },
      body: { asset_ids: [foreign.id], confirm_upload: false },
    });
    const font = (await owner.uploadAsset(
      brandA.brand.id,
      { kind: 'font', filename: 'dry.woff2', license: 'SIL OFL' },
      Buffer.concat([Buffer.from('wOF2'), Buffer.alloc(12)]),
    )).json;
    await owner.fail('prepareZernioMedia', 'INVALID_MEDIA', {
      params: { ...owner.brand(brandA.brand.id), connection_id: connectionId },
      body: { asset_ids: [font.id], confirm_upload: false },
    });
  });

  it('تصویر تکی را آپلود می‌کند و Authorization را به ذخیره نمی‌فرستد', async () => {
    const asset = (await owner.uploadAsset(
      brandA.brand.id,
      { kind: 'image', filename: 'one.jpg', license: 'اثر خود مالک' },
      tinyJpeg(64, 64),
    )).json;
    const uploaded = await owner.ok('prepareZernioMedia', {
      params: { ...owner.brand(brandA.brand.id), connection_id: connectionId },
      body: { asset_ids: [asset.id], confirm_upload: true },
    });
    assert.equal(uploaded.ok, true);
    assert.equal(uploaded.dry_run, false);
    assert.equal(uploaded.items[0]?.public_url, PUBLIC);
    assert.equal(uploaded.items[0]?.media_type, 'image');
    assert.equal(calls.filter((item) => item.method === 'PUT' && item.auth).length, 0);
    assert.equal(calls.some((item) => item.path.endsWith('/v1/posts')), false);
    const joined = harness.logs.join('\n');
    assert.equal(joined.includes(KEY), false);
    assert.equal(joined.includes('upload-secret'), false);
    assert.equal(joined.includes(STORAGE), false);
  });

  it('ترتیب کاروسل را حفظ می‌کند', async () => {
    const first = (await owner.uploadAsset(
      brandA.brand.id,
      { kind: 'image', filename: '01.png', license: 'اثر خود مالک' },
      tinyPng(20, 20, 40),
    )).json;
    const second = (await owner.uploadAsset(
      brandA.brand.id,
      { kind: 'image', filename: '02.png', license: 'اثر خود مالک' },
      tinyPng(20, 20, 80),
    )).json;
    const uploaded = await owner.ok('prepareZernioMedia', {
      params: { ...owner.brand(brandA.brand.id), connection_id: connectionId },
      body: { asset_ids: [first.id, second.id], confirm_upload: true },
    });
    assert.deepEqual(uploaded.items.map((item) => item.asset_id), [first.id, second.id]);
  });

  it('دارایی غایب و برند دیگر را رد می‌کند', async () => {
    await owner.fail('prepareZernioMedia', 'NOT_FOUND', {
      params: { ...owner.brand(brandA.brand.id), connection_id: connectionId },
      body: { asset_ids: ['0190d5a0-0000-7000-8000-00000000ffff'], confirm_upload: true },
    });
    const foreign = (await owner.uploadAsset(
      brandB.brand.id,
      { kind: 'image', filename: 'other.jpg', license: 'اثر خود مالک' },
      tinyJpeg(32, 32),
    )).json;
    await owner.fail('prepareZernioMedia', 'NOT_FOUND', {
      params: { ...owner.brand(brandA.brand.id), connection_id: connectionId },
      body: { asset_ids: [foreign.id], confirm_upload: true },
    });
  });

  it('فایل خراب و نوع نامجاز را رد می‌کند', async () => {
    const asset = (await owner.uploadAsset(
      brandA.brand.id,
      { kind: 'image', filename: 'broken.jpg', license: 'اثر خود مالک' },
      tinyJpeg(40, 40),
    )).json;
    const record = await harness.studio.deps.db.tenant(
      { workspaceId: owner.workspaceId, brandId: brandA.brand.id },
      (tx) => assetRepo.getAsset(tx, asset.id),
    );
    assert.ok(record);
    await writeFile(harness.studio.deps.assets.pathOf(record.storage_key), Buffer.alloc(64, 7));
    await owner.fail('prepareZernioMedia', 'INVALID_MEDIA', {
      params: { ...owner.brand(brandA.brand.id), connection_id: connectionId },
      body: { asset_ids: [asset.id], confirm_upload: true },
    });

    const font = (await owner.uploadAsset(
      brandA.brand.id,
      { kind: 'font', filename: 'x.woff2', license: 'SIL OFL' },
      Buffer.concat([Buffer.from('wOF2'), Buffer.alloc(12)]),
    )).json;
    await owner.fail('prepareZernioMedia', 'INVALID_MEDIA', {
      params: { ...owner.brand(brandA.brand.id), connection_id: connectionId },
      body: { asset_ids: [font.id], confirm_upload: true },
    });
  });

  it('آپلود رسانه به قابلیت انتشار verified وابسته نیست حتی اگر media_upload در پایگاه کهنه باشد', async () => {
    await harness.studio.deps.db.tenant(
      { workspaceId: owner.workspaceId, brandId: brandA.brand.id },
      async (tx) => {
        await tx.query(`DELETE FROM capabilities WHERE connection_id = $1 AND action = 'media_upload'`, [connectionId]);
        await tx.query(
          `UPDATE capabilities SET status = 'needs_access', reason_code = 'ACCOUNT_MAPPED_PUBLISH_UNVERIFIED'
            WHERE connection_id = $1 AND action IN ('feed_publish', 'carousel_publish', 'reel_publish', 'story_publish')`,
          [connectionId],
        );
      },
    );
    const asset = (await owner.uploadAsset(
      brandA.brand.id,
      { kind: 'image', filename: 'stale-cap.jpg', license: 'اثر خود مالک' },
      tinyJpeg(28, 28),
    )).json;
    const uploaded = await owner.ok('prepareZernioMedia', {
      params: { ...owner.brand(brandA.brand.id), connection_id: connectionId },
      body: { asset_ids: [asset.id], confirm_upload: true },
    });
    assert.equal(uploaded.ok, true);
    assert.equal(uploaded.dry_run, false);
    assert.equal(calls.some((item) => item.path.endsWith('/v1/posts')), false);
    const after = await owner.ok('listConnections', { params: owner.brand(brandA.brand.id) });
    const view = after.items.find((item) => item.id === connectionId);
    assert.equal(view?.capabilities.some((item) => item.action === 'media_upload' && item.status === 'verified'), true);
    assert.equal(view?.capabilities.some((item) => item.action === 'feed_publish' && item.status === 'verified'), false);
  });

  it('اتصال بدون نگاشت حساب را رد می‌کند و پست منتشر نمی‌کند', async () => {
    const unmapped = await owner.ok('createConnection', {
      params: owner.brand(brandB.brand.id),
      body: { provider: 'zernio', config: { credential_source: 'env', env_key: 'ZERNIO_API_KEY' } },
    });
    assert.equal(unmapped.external_account_id, null);
    assert.equal(unmapped.capabilities.some((item) => item.action === 'media_upload' && item.status === 'verified'), false);
    const asset = (await owner.uploadAsset(
      brandB.brand.id,
      { kind: 'image', filename: 'unmapped.jpg', license: 'اثر خود مالک' },
      tinyJpeg(22, 22),
    )).json;
    const denied = await owner.fail('prepareZernioMedia', 'UNSUPPORTED_CAPABILITY', {
      params: { ...owner.brand(brandB.brand.id), connection_id: unmapped.id },
      body: { asset_ids: [asset.id], confirm_upload: true },
    });
    assert.match(denied.message_fa, /انتخاب کنید/);
    assert.equal(calls.some((item) => item.path.endsWith('/v1/posts')), false);
  });

  it('اتصال قطع‌شده را رد می‌کند', async () => {
    const extra = await owner.ok('createConnection', {
      params: owner.brand(brandB.brand.id),
      body: { provider: 'zernio', config: { credential_source: 'env', env_key: 'ZERNIO_API_KEY' } },
    });
    await owner.ok('revokeConnection', {
      params: { ...owner.brand(brandB.brand.id), connection_id: extra.id },
    });
    const asset = (await owner.uploadAsset(
      brandB.brand.id,
      { kind: 'image', filename: 'revoked.jpg', license: 'اثر خود مالک' },
      tinyJpeg(24, 24),
    )).json;
    await owner.fail('prepareZernioMedia', 'CONFLICT', {
      params: { ...owner.brand(brandB.brand.id), connection_id: extra.id },
      body: { asset_ids: [asset.id], confirm_upload: true },
    });
  });
});
