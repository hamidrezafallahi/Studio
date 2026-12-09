/**
 * آزمون ساخت بدنهٔ POST /v1/posts و نگاشت پاسخ. گواه انتشار زنده نیست.
 */
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { describe, it } from 'node:test';
import type { PreparedMediaItem } from '@studio/contracts';
import {
  buildInstagramPost,
  connectorResultFromPost,
  parseZernioPost,
  sanitizePostBody,
  INSTAGRAM_CAPTION_MAX,
} from './publishing.ts';

const NOW = new Date('2026-12-09T16:00:00.000Z');
const ACCOUNT = '66b2e19d8c3f5a7e9d0b1c2d';
const EXPIRES = '2026-12-16T13:29:06.006Z';

function item(
  role: PreparedMediaItem['role'],
  media_type: PreparedMediaItem['media_type'],
  index: number,
  extra: Partial<PreparedMediaItem> = {},
): PreparedMediaItem {
  return {
    asset_id: randomUUID(),
    checksum: 'a'.repeat(64),
    provider_key: `key-${index}`,
    public_url: `https://media.zernio.com/slide-${index}.jpg`,
    media_type,
    role,
    expires_at: EXPIRES,
    ...extra,
  };
}

describe('ساخت payload انتشار اینستاگرام', () => {
  it('تصویر تکی feed بدون contentType', () => {
    const photo = item('media', 'image', 1);
    const built = buildInstagramPost({
      action: 'feed_publish',
      format: 'post',
      caption: 'کپشن تأییدشده #وب',
      accountId: ACCOUNT,
      items: [photo],
      expectedCount: 1,
      now: NOW,
    });
    assert.equal(built.ok, true);
    if (!built.ok) return;
    assert.equal(built.body.publishNow, true);
    assert.equal(built.body.content, 'کپشن تأییدشده #وب');
    assert.deepEqual(built.body.mediaItems, [{ type: 'image', url: photo.public_url }]);
    assert.deepEqual(built.body.platforms, [{ platform: 'instagram', accountId: ACCOUNT }]);
    assert.equal('contentType' in (built.body.platforms[0] ?? {}), false);
  });

  it('کاروسل هفت‌اسلاید با اسلاید اول role=cover ترتیب را حفظ می‌کند', () => {
    const slides = [
      item('cover', 'image', 1, { public_url: 'https://media.zernio.com/cover.jpg' }),
      ...Array.from({ length: 6 }, (_, index) => item('media', 'image', index + 2)),
    ];
    const built = buildInstagramPost({
      action: 'carousel_publish',
      format: 'carousel',
      caption: 'کاروسل هفت‌تایی',
      accountId: ACCOUNT,
      items: slides,
      expectedCount: 7,
      now: NOW,
    });
    assert.equal(built.ok, true);
    if (!built.ok) return;
    assert.equal(built.body.mediaItems.length, 7);
    assert.deepEqual(
      built.body.mediaItems.map((entry) => entry.url),
      slides.map((slide) => slide.public_url),
    );
    assert.equal(built.body.mediaItems[0]?.url, 'https://media.zernio.com/cover.jpg');
  });

  it('کاروسل ناقص را رد می‌کند', () => {
    const slides = [item('cover', 'image', 1), item('media', 'image', 2)];
    const built = buildInstagramPost({
      action: 'carousel_publish',
      format: 'carousel',
      caption: 'ناقص',
      accountId: ACCOUNT,
      items: slides,
      expectedCount: 7,
      now: NOW,
    });
    assert.equal(built.ok, false);
    if (built.ok) return;
    assert.equal(built.error_code, 'INVALID_MEDIA');
  });

  it('استوری contentType=story دارد و چندفریم را رد می‌کند', () => {
    const frame = item('media', 'image', 1);
    const ok = buildInstagramPost({
      action: 'story_publish',
      format: 'story',
      caption: 'استوری',
      accountId: ACCOUNT,
      items: [frame],
      expectedCount: 1,
      now: NOW,
    });
    assert.equal(ok.ok, true);
    if (!ok.ok) return;
    assert.equal(ok.body.platforms[0]?.platformSpecificData?.contentType, 'story');

    const multi = buildInstagramPost({
      action: 'story_publish',
      format: 'story',
      caption: 'استوری',
      accountId: ACCOUNT,
      items: [frame, item('media', 'image', 2)],
      expectedCount: 2,
      now: NOW,
    });
    assert.equal(multi.ok, false);
  });

  it('ریلز ویدئو را می‌فرستد و cover را thumbnail می‌کند نه آیتم مستقل', () => {
    const video = item('media', 'video', 1, { public_url: 'https://media.zernio.com/reel.mp4' });
    const cover = item('cover', 'image', 2, { public_url: 'https://media.zernio.com/reel-cover.jpg' });
    const built = buildInstagramPost({
      action: 'reel_publish',
      format: 'reel',
      caption: 'ریلز',
      accountId: ACCOUNT,
      items: [cover, video],
      expectedCount: 2,
      now: NOW,
    });
    assert.equal(built.ok, true);
    if (!built.ok) return;
    assert.equal(built.body.mediaItems.length, 1);
    assert.equal(built.body.mediaItems[0]?.type, 'video');
    assert.equal(built.body.mediaItems[0]?.url, video.public_url);
    assert.equal(built.body.platforms[0]?.platformSpecificData?.instagramThumbnail, cover.public_url);
  });

  it('رسانهٔ منقضی و غایب رد می‌شود', () => {
    const expired = item('media', 'image', 1, { expires_at: '2026-12-01T00:00:00.000Z' });
    const stale = buildInstagramPost({
      action: 'feed_publish',
      format: 'post',
      caption: 'x',
      accountId: ACCOUNT,
      items: [expired],
      expectedCount: 1,
      now: NOW,
    });
    assert.equal(stale.ok, false);

    const missing = buildInstagramPost({
      action: 'feed_publish',
      format: 'post',
      caption: 'x',
      accountId: ACCOUNT,
      items: [],
      expectedCount: 1,
      now: NOW,
    });
    assert.equal(missing.ok, false);
  });

  it('قالب ناسازگار و کپشن بلند رد می‌شود', () => {
    const photo = item('media', 'image', 1);
    const mismatch = buildInstagramPost({
      action: 'feed_publish',
      format: 'carousel',
      caption: 'x',
      accountId: ACCOUNT,
      items: [photo],
      expectedCount: 1,
      now: NOW,
    });
    assert.equal(mismatch.ok, false);

    const long = buildInstagramPost({
      action: 'feed_publish',
      format: 'post',
      caption: 'آ'.repeat(INSTAGRAM_CAPTION_MAX + 1),
      accountId: ACCOUNT,
      items: [photo],
      expectedCount: 1,
      now: NOW,
    });
    assert.equal(long.ok, false);
  });

  it('query امضاشده از payload خشک‌اجرا حذف می‌شود', () => {
    const body = {
      content: 'x',
      publishNow: true as const,
      mediaItems: [{ type: 'image' as const, url: 'https://media.zernio.com/a.jpg?X-Amz-Signature=secret' }],
      platforms: [{ platform: 'instagram' as const, accountId: ACCOUNT }],
    };
    const clean = sanitizePostBody(body);
    assert.equal(clean.mediaItems[0]?.url.includes('Signature'), false);
  });
});

describe('تفسیر پاسخ زرنیو', () => {
  it('published، pending، partial و failed را جدا می‌کند', () => {
    const published = parseZernioPost({
      post: {
        _id: '65f1c0a9e2b5af0012ab34cd',
        status: 'published',
        platforms: [
          {
            platform: 'instagram',
            status: 'published',
            platformPostUrl: 'https://www.instagram.com/p/abc/',
          },
        ],
      },
    });
    assert.ok(published);
    const ok = connectorResultFromPost(published, null);
    assert.equal(ok.status, 'succeeded');
    assert.equal(ok.external_id, '65f1c0a9e2b5af0012ab34cd');

    const pending = connectorResultFromPost(
      parseZernioPost({ post: { _id: '1', status: 'publishing', platforms: [{ platform: 'instagram', status: 'publishing' }] } })!,
      null,
    );
    assert.equal(pending.status, 'accepted');

    const partial = connectorResultFromPost(
      parseZernioPost({ post: { _id: '1', status: 'partial', platforms: [{ platform: 'instagram', status: 'failed' }] } })!,
      null,
    );
    assert.equal(partial.status, 'unknown');

    const failed = connectorResultFromPost(
      parseZernioPost({ post: { _id: '1', status: 'failed', platforms: [{ platform: 'instagram', status: 'failed' }] } })!,
      null,
    );
    assert.equal(failed.status, 'failed');
  });
});
