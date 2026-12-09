/**
 * پذیرش M5.4 — انتشار اینستاگرام از زرنیو (HTTP ساختگی). گواه انتشار زنده نیست.
 */
import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import type { BrandSummary, ContentItemSummary, IntentView } from '@studio/contracts';
import { tinyJpeg, tinyPng } from '@studio/media/fixtures';
import { createHarness, newKey, type Harness, type TestClient } from '../support/harness.ts';

const KEY = 'test-zernio-secret-key-publish';
const IG_ID = '66b2e19d8c3f5a7e9d0b1c2d';
const PROFILE = { _id: '66a1f0c2a4b9d3e8f1a2b3c4', name: 'Default', isDefault: true };
const PUBLIC = 'https://media.example.invalid/temp/photo.jpg';
const STORAGE = 'https://bucket.example.invalid/temp/photo.jpg?X-Amz-Signature=upload-secret';

const calls: { method: string; path: string; auth: boolean; body?: unknown; idem?: string | null }[] = [];
let postMode: 'published' | 'pending' | 'partial' | 'failed' | 'timeout' | 'rate' | 'auth' | 'validate' = 'published';
let postCount = 0;

function postResponse(): Response {
  if (postMode === 'timeout') throw new Error('socket hang up');
  if (postMode === 'rate') return Response.json({ error: 'slow' }, { status: 429, headers: { 'retry-after': '9' } });
  if (postMode === 'auth') return Response.json({ error: 'unauthorized', code: 'invalid_credentials' }, { status: 401 });
  if (postMode === 'validate') return Response.json({ error: 'bad media', code: 'media_empty_or_corrupt' }, { status: 400 });
  const status =
    postMode === 'published' ? 'published' : postMode === 'pending' ? 'publishing' : postMode === 'partial' ? 'partial' : 'failed';
  return Response.json(
    {
      post: {
        _id: '65f1c0a9e2b5af0012ab34cd',
        status,
        platforms: [
          {
            platform: 'instagram',
            status,
            platformPostUrl: status === 'published' ? 'https://www.instagram.com/p/abc/' : undefined,
          },
        ],
      },
    },
    { status: 201 },
  );
}

let harness: Harness;
let owner: TestClient;
let brandA: BrandSummary;
let brandB: BrandSummary;
let connectionId: string;
let feedItem: ContentItemSummary;
let carouselItem: ContentItemSummary;

async function setMode(mode: 'draft_only' | 'review_required'): Promise<void> {
  const current = await owner.ok('getPolicy', { params: owner.brand(brandA.id) });
  await owner.ok('updatePolicy', {
    params: owner.brand(brandA.id),
    body: { expected_revision: current.revision, mode },
  });
}

async function attach(item: ContentItemSummary, assetIds: string[], filenameHint?: string): Promise<void> {
  const params = { ...owner.brand(brandA.id), content_id: item.id };
  const current = await owner.ok('getContent', { params });
  await owner.ok('createContentRevision', {
    params,
    body: {
      expected_revision: current.item.current_revision,
      text: `${current.revisions[0]?.text ?? 'کپشن تأییدشده'}\n#وب`,
      asset_ids: assetIds,
      ...(filenameHint ? {} : {}),
    },
  });
}

before(async () => {
  harness = await createHarness({
    zernioEnv: { ZERNIO_API_KEY: KEY },
    zernioFetch: async (input: string, init: RequestInit) => {
      const url = new URL(input);
      const method = (init?.method ?? 'GET').toUpperCase();
      const headers = new Headers(init?.headers);
      let body: unknown;
      if (typeof init?.body === 'string') {
        try {
          body = JSON.parse(init.body);
        } catch {
          body = null;
        }
      }
      calls.push({
        method,
        path: url.pathname,
        auth: headers.has('authorization'),
        body,
        idem: headers.get('idempotency-key'),
      });
      if (headers.get('authorization') === `Bearer ${KEY}` && KEY.length > 0) {
        /* ok */
      }
      if (method === 'PUT') {
        assert.equal(headers.has('authorization'), false);
        return new Response('', { status: 200 });
      }
      if (headers.get('authorization') !== `Bearer ${KEY}` && method !== 'PUT') {
        return Response.json({ error: 'unauthorized' }, { status: 401 });
      }
      if (method === 'GET' && url.pathname.endsWith('/v1/accounts')) {
        return Response.json({
          accounts: [{ _id: IG_ID, platform: 'instagram', isActive: true, username: 'hamidrezafalahi.ir', profileId: PROFILE }],
          hasAnalyticsAccess: true,
        });
      }
      if (method === 'POST' && url.pathname.endsWith('/v1/media/presign')) {
        return Response.json({
          uploadUrl: STORAGE,
          publicUrl: `${PUBLIC}?n=${calls.length}`,
          key: `temp/${calls.length}.jpg`,
          expiresIn: 3600,
        });
      }
      if (method === 'POST' && url.pathname.endsWith('/v1/posts')) {
        postCount += 1;
        return postResponse();
      }
      if (method === 'GET' && url.pathname.includes('/v1/posts/')) {
        return postResponse();
      }
      return new Response('{}', { status: 404 });
    },
  });
  owner = await harness.owner();
  const seeded = await owner.ok('seedSampleBrands', { params: { workspace_id: owner.workspaceId } });
  brandA = seeded.items.find((item) => item.industry_pack.id === 'web-services') as BrandSummary;
  brandB = seeded.items.find((item) => item.id !== brandA.id) as BrandSummary;
  for (const week of ['2026-11-11', '2026-11-18', '2026-11-25']) {
    for (const intent of ['build_weekly_plan', 'generate_drafts'] as const) {
    const run = await owner.ok('createRun', {
      params: owner.brand(brandA.id),
        body: { intent, idempotency_key: newKey(), params: { week_of: week } },
      });
      assert.equal(run.status, 'succeeded', JSON.stringify(run.error));
    }
  }
  const items = (await owner.ok('listContent', { params: owner.brand(brandA.id) })).items.filter(
    (item) => item.channel === 'instagram' && item.state === 'ready_for_review',
  );
  feedItem = items.find((item) => item.format === 'post') as ContentItemSummary;
  carouselItem = items.find((item) => item.format === 'carousel') as ContentItemSummary;
  assert.ok(feedItem && carouselItem, 'محتوای پست و کاروسل لازم است');

  const connection = await owner.ok('createConnection', {
    params: owner.brand(brandA.id),
    body: { provider: 'zernio', config: { credential_source: 'env', env_key: 'ZERNIO_API_KEY' } },
  });
  const mapped = await owner.ok('mapConnectionAccount', {
    params: { ...owner.brand(brandA.id), connection_id: connection.id },
    body: { account_id: IG_ID },
  });
  connectionId = mapped.id;
  assert.equal(mapped.capabilities.some((item) => item.action === 'feed_publish' && item.status === 'verified'), false);
  assert.equal(
    mapped.capabilities.some((item) => item.action === 'feed_publish' && item.reason_code === 'FIRST_LIVE_AUTHORIZED'),
    true,
  );
  await setMode('review_required');
});

after(async () => {
  await harness.close();
});

describe('M5.4 خشک‌اجرا و نگهبان‌ها', () => {
  it('خشک‌اجرا حساب، کپشن، ترتیب رسانه و posts_called=false را نشان می‌دهد', async () => {
    const asset = (
      await owner.uploadAsset(brandA.id, { kind: 'image', filename: 'feed.jpg', license: 'اثر خود مالک' }, tinyJpeg(48, 48))
    ).json;
    await attach(feedItem, [asset.id]);
    calls.length = 0;
    postCount = 0;
    const preview = await owner.ok('previewZernioPublish', {
      params: { ...owner.brand(brandA.id), content_id: feedItem.id },
      body: { connection_id: connectionId, confirm_publish: false },
    });
    assert.equal(preview.dry_run, true);
    assert.equal(preview.posts_called, false);
    assert.equal(preview.charge_risk, false);
    assert.equal(preview.mapped_account_id, IG_ID);
    assert.equal(preview.content_type, 'post');
    assert.equal(preview.media_count, 1);
    assert.equal(preview.media_order[0]?.role, 'media');
    assert.equal(preview.budget_policy.spend_mode, 'free_only');
    assert.equal(JSON.stringify(preview).includes(KEY), false);
    assert.equal(JSON.stringify(preview).includes('X-Amz-Signature'), false);
    assert.equal(calls.some((item) => item.path.endsWith('/v1/posts')), false);
    assert.equal(postCount, 0);
  });

  it('کاروسل هفت‌اسلاید با cover اول ترتیب را نگه می‌دارد', async () => {
    const ids: string[] = [];
    for (let index = 0; index < 7; index += 1) {
      const filename = index === 0 ? 'cover.jpg' : `slide-${index}.jpg`;
      const uploaded = await owner.uploadAsset(
        brandA.id,
        { kind: 'image', filename, license: 'اثر خود مالک' },
        tinyPng(32, 32, index + 10),
      );
      ids.push(uploaded.json.id);
    }
    await attach(carouselItem, ids);
    const preview = await owner.ok('previewZernioPublish', {
      params: { ...owner.brand(brandA.id), content_id: carouselItem.id },
      body: { connection_id: connectionId, confirm_publish: false },
    });
    assert.equal(preview.media_count, 7);
    assert.equal(preview.media_order[0]?.role, 'cover');
    assert.deepEqual(
      preview.media_order.map((item) => item.asset_id),
      ids,
    );
    const payload = preview.sanitized_payload as { mediaItems?: { url: string }[] };
    assert.equal(payload.mediaItems?.length, 7);
  });

  it('بدون تأیید، نگاشت برند دیگر و اتصال قطع‌شده رد می‌شود', async () => {
    const asset = (
      await owner.uploadAsset(brandA.id, { kind: 'image', filename: 'x.jpg', license: 'اثر خود مالک' }, tinyJpeg(24, 24))
    ).json;
    await attach(feedItem, [asset.id]);
    const intent = await owner.ok('createPublishIntent', {
      params: { ...owner.brand(brandA.id), content_id: feedItem.id },
      body: { connection_id: connectionId, idempotency_key: newKey(), scheduled_at_utc: harness.clock.now.toISOString() },
    });
    assert.equal(intent.state, 'awaiting_approval');
    const before = postCount;
    await harness.studio.execution.tick({ worker: 'w-preview' });
    assert.equal(postCount, before);

    await owner.fail('previewZernioPublish', 'NOT_FOUND', {
      params: { ...owner.brand(brandB.id), content_id: feedItem.id },
      body: { connection_id: connectionId, confirm_publish: false },
    });

    const extra = await owner.ok('createConnection', {
      params: owner.brand(brandA.id),
      body: { provider: 'zernio', config: { credential_source: 'env', env_key: 'ZERNIO_API_KEY' } },
    });
    await owner.ok('revokeConnection', {
      params: { ...owner.brand(brandA.id), connection_id: extra.id },
    });
    await owner.fail('previewZernioPublish', 'CONFLICT', {
      params: { ...owner.brand(brandA.id), content_id: feedItem.id },
      body: { connection_id: extra.id, confirm_publish: false },
    });
    await owner.ok('cancelIntent', {
      params: { ...owner.brand(brandA.id), intent_id: intent.id },
    });
  });
});

describe('M5.4 اجرا با mock', () => {
  it('پس از تأیید یک‌بار منتشر می‌شود؛ تکرار و worker هم‌زمان پست دوم نمی‌سازند', async () => {
    const item = (await owner.ok('listContent', { params: owner.brand(brandA.id) })).items.find(
      (row) => row.format === 'post' && row.id !== feedItem.id && row.state === 'ready_for_review',
    ) as ContentItemSummary;
    const asset = (
      await owner.uploadAsset(brandA.id, { kind: 'image', filename: 'live.jpg', license: 'اثر خود مالک' }, tinyJpeg(40, 40))
    ).json;
    await attach(item, [asset.id]);
    const intent: IntentView = await owner.ok('createPublishIntent', {
      params: { ...owner.brand(brandA.id), content_id: item.id },
      body: { connection_id: connectionId, idempotency_key: newKey(), scheduled_at_utc: harness.clock.now.toISOString() },
    });
    await owner.ok('decideApproval', {
      params: { ...owner.brand(brandA.id), intent_id: intent.id },
      body: { decision: 'approved', payload_hash: intent.payload_hash },
    });
    postMode = 'published';
    postCount = 0;
    const [a, b] = await Promise.all([
      harness.studio.execution.tick({ worker: 'pub-1' }),
      harness.studio.execution.tick({ worker: 'pub-2' }),
    ]);
    assert.equal(a.claimed + b.claimed, 1);
    assert.equal(postCount, 1);
    const done = await owner.ok('getIntent', {
      params: { ...owner.brand(brandA.id), intent_id: intent.id },
    });
    assert.equal(done.state, 'succeeded');
    assert.equal(done.result?.external_id, '65f1c0a9e2b5af0012ab34cd');
    const again = await harness.studio.execution.tick({ worker: 'pub-3' });
    assert.equal(again.outcomes.some((row) => row.outcome.includes('published')), false);
    assert.equal(postCount, 1);
    assert.equal(JSON.stringify(done).includes(KEY), false);
  });

  it('timeout شبکه unknown است و POST کور تکرار نمی‌شود', async () => {
    const item = (await owner.ok('listContent', { params: owner.brand(brandA.id) })).items.find(
      (row) => row.format === 'post' && row.state === 'ready_for_review',
    ) as ContentItemSummary;
    const asset = (
      await owner.uploadAsset(brandA.id, { kind: 'image', filename: 'to.jpg', license: 'اثر خود مالک' }, tinyJpeg(36, 36))
    ).json;
    await attach(item, [asset.id]);
    const intent = await owner.ok('createPublishIntent', {
      params: { ...owner.brand(brandA.id), content_id: item.id },
      body: { connection_id: connectionId, idempotency_key: newKey(), scheduled_at_utc: harness.clock.now.toISOString() },
    });
    await owner.ok('decideApproval', {
      params: { ...owner.brand(brandA.id), intent_id: intent.id },
      body: { decision: 'approved', payload_hash: intent.payload_hash },
    });
    postMode = 'timeout';
    postCount = 0;
    await harness.studio.execution.tick({ worker: 'timeout' });
    const unknown = await owner.ok('getIntent', {
      params: { ...owner.brand(brandA.id), intent_id: intent.id },
    });
    assert.equal(unknown.state, 'unknown');
    const before = postCount;
    postMode = 'published';
    await harness.studio.execution.tick({ worker: 'timeout-2' });
    const after = await owner.ok('getIntent', {
      params: { ...owner.brand(brandA.id), intent_id: intent.id },
    });
    assert.equal(after.state, 'unknown');
    assert.equal(postCount, before);
  });
});
