/**
 * آزمون آپلود رسانهٔ زرنیو با HTTP ساختگی. گواه آپلود زنده نیست.
 */
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { describe, it } from 'node:test';
import type { ConnectorContext, MediaRef, ResolvedLocalMedia } from '@studio/contracts';
import { tinyJpeg, tinyPng } from '@studio/media/fixtures';
import { processScrubber, REDACTED, redact } from '@studio/security';
import { createZernioConnector, type ZernioFetch } from './index.ts';

const KEY = 'test-zernio-secret-key';
const ORIGIN = 'https://zernio.example.invalid/api';
const STORAGE = 'https://bucket.example.invalid/temp/file.jpg?X-Amz-Signature=signed-upload';
const PUBLIC = 'https://media.example.invalid/temp/file.jpg';
const NOW = new Date('2026-12-09T12:00:00.000Z');

function tinyMp4(): Buffer {
  const buf = Buffer.alloc(24);
  buf.writeUInt32BE(24, 0);
  buf.write('ftypisom', 4, 'latin1');
  buf.write('isom', 16, 'latin1');
  return buf;
}

function mediaRef(file: ResolvedLocalMedia, id = randomUUID()): MediaRef {
  return { asset_id: id, version: 1, checksum: 'a'.repeat(64), mime: file.mime };
}

interface MockOptions {
  failAuth?: boolean;
  rateLimit?: boolean;
  presign?: Partial<{ uploadUrl: unknown; publicUrl: unknown; key: unknown; expiresIn: unknown }>;
  putStatus?: number;
  putEmpty?: boolean;
  expireBeforePut?: boolean;
}

function mockMedia(options: MockOptions = {}) {
  const calls: { method: string; path: string; auth: string | null; contentType: string | null }[] = [];
  let nowMs = NOW.getTime();
  const fetch: ZernioFetch = async (input, init) => {
    const url = new URL(input);
    const method = (init.method ?? 'GET').toUpperCase();
    const headers = new Headers(init.headers);
    calls.push({
      method,
      path: url.pathname,
      auth: headers.get('authorization'),
      contentType: headers.get('content-type'),
    });
    if (method === 'POST' && url.pathname.endsWith('/v1/posts')) {
      throw new Error('publish must not run in M5.3');
    }
    if (method === 'PUT') {
      assert.equal(headers.has('authorization'), false, 'storage PUT must not send Authorization');
      if (options.putStatus && options.putStatus >= 400) {
        return new Response('', { status: options.putStatus });
      }
      return new Response(options.putEmpty === false ? 'ok' : '', { status: options.putStatus ?? 200 });
    }
    if (options.failAuth || headers.get('authorization') !== `Bearer ${KEY}`) {
      return Response.json({ error: 'unauthorized', code: 'invalid_credentials' }, { status: 401 });
    }
    if (options.rateLimit) return Response.json({ error: 'slow down' }, { status: 429, headers: { 'retry-after': '30' } });
    if (method === 'GET' && url.pathname.endsWith('/v1/accounts')) {
      return Response.json({
        accounts: [
          {
            _id: '66b2e19d8c3f5a7e9d0b1c2d',
            platform: 'instagram',
            username: 'brand.example',
            profileId: '66a1f0c2a4b9d3e8f1a2b3c4',
            isActive: true,
          },
        ],
        hasAnalyticsAccess: false,
      });
    }
    if (method === 'POST' && url.pathname.endsWith('/v1/media/presign')) {
      if (options.expireBeforePut) nowMs += 2 * 60 * 60 * 1000;
      const body = {
        uploadUrl: STORAGE,
        publicUrl: PUBLIC,
        key: 'temp/123_photo.jpg',
        expiresIn: 3600,
        ...options.presign,
      };
      return Response.json(body);
    }
    return new Response('{}', { status: 404 });
  };
  return { fetch, calls, now: () => new Date(nowMs) };
}

function context(
  files: Map<string, ResolvedLocalMedia>,
  now: () => Date = () => NOW,
  extra: Partial<ConnectorContext['connection']> = {},
): ConnectorContext {
  return {
    connection: {
      id: randomUUID(),
      workspace_id: randomUUID(),
      brand_id: extra.brand_id ?? randomUUID(),
      provider: 'zernio',
      external_account_id: extra.external_account_id ?? '66b2e19d8c3f5a7e9d0b1c2d',
      config: { api_origin: ORIGIN, credential_source: 'vault' },
    },
    resolveSecret: async () => KEY,
    now,
    trace_id: 'test',
    async readMedia(ref) {
      return files.get(ref.asset_id) ?? null;
    },
  };
}

describe('آپلود رسانه زرنیو (mock)', () => {
  it('تصویر تکی را presign و PUT می‌کند', async () => {
    const mock = mockMedia({ putEmpty: true });
    const port = createZernioConnector({ fetch: mock.fetch });
    const file: ResolvedLocalMedia = { bytes: tinyJpeg(32, 32), filename: 'one.jpg', mime: 'image/jpeg', kind: 'image' };
    const ref = mediaRef(file);
    const prepared = await port.prepareMedia(context(new Map([[ref.asset_id, file]]), mock.now), {
      action: 'media_upload',
      media: [ref],
    });
    assert.equal(prepared.ok, true);
    assert.equal(prepared.items.length, 1);
    assert.equal(prepared.items[0]?.media_type, 'image');
    assert.equal(prepared.items[0]?.public_url, PUBLIC);
    assert.equal(mock.calls.some((item) => item.method === 'POST' && item.path.endsWith('/v1/posts')), false);
    const put = mock.calls.find((item) => item.method === 'PUT');
    assert.ok(put);
    assert.equal(put.auth, null);
    assert.equal(put.contentType, 'image/jpeg');
    const presign = mock.calls.find((item) => item.method === 'POST' && item.path.endsWith('/v1/media/presign'));
    assert.ok(presign?.auth?.startsWith('Bearer '));
  });

  it('کاروسل را به همان ترتیب آپلود می‌کند', async () => {
    const mock = mockMedia();
    const port = createZernioConnector({ fetch: mock.fetch });
    const first: ResolvedLocalMedia = { bytes: tinyPng(10, 10, 10), filename: '01.png', mime: 'image/png', kind: 'image' };
    const second: ResolvedLocalMedia = { bytes: tinyPng(10, 10, 20), filename: '02.png', mime: 'image/png', kind: 'image' };
    const a = mediaRef(first);
    const b = mediaRef(second);
    const prepared = await port.prepareMedia(context(new Map([[a.asset_id, first], [b.asset_id, second]])), {
      action: 'media_upload',
      media: [a, b],
    });
    assert.equal(prepared.ok, true);
    assert.deepEqual(prepared.items.map((item) => item.asset_id), [a.asset_id, b.asset_id]);
  });

  it('ویدئو را با نوع video آپلود می‌کند و زیرنویس را رد نمی‌کند بلکه کنار می‌گذارد', async () => {
    const mock = mockMedia();
    const port = createZernioConnector({ fetch: mock.fetch });
    const video: ResolvedLocalMedia = { bytes: tinyMp4(), filename: 'reel.mp4', mime: 'video/mp4', kind: 'video' };
    const sub: ResolvedLocalMedia = {
      bytes: Buffer.from('WEBVTT\n\n'),
      filename: 'reel.fa.vtt',
      mime: 'text/vtt',
      kind: 'subtitle',
    };
    const v = mediaRef(video);
    const s = mediaRef(sub);
    s.mime = 'text/vtt';
    const prepared = await port.prepareMedia(context(new Map([[v.asset_id, video], [s.asset_id, sub]])), {
      action: 'media_upload',
      media: [v, s],
    });
    assert.equal(prepared.ok, true);
    assert.equal(prepared.items.length, 1);
    assert.equal(prepared.items[0]?.media_type, 'video');
    assert.equal(prepared.items[0]?.role, 'media');
  });

  it('پاسخ ناقص presign را رد می‌کند', async () => {
    const mock = mockMedia({ presign: { uploadUrl: 1, expiresIn: 3600 } });
    const port = createZernioConnector({ fetch: mock.fetch });
    const file: ResolvedLocalMedia = { bytes: tinyJpeg(16, 16), filename: 'x.jpg', mime: 'image/jpeg', kind: 'image' };
    const ref = mediaRef(file);
    const prepared = await port.prepareMedia(context(new Map([[ref.asset_id, file]])), {
      action: 'media_upload',
      media: [ref],
    });
    assert.equal(prepared.ok, false);
    assert.equal(prepared.error_code, 'UNKNOWN_OUTCOME');
  });

  it('expiresIn نامعتبر را رد می‌کند', async () => {
    const mock = mockMedia({ presign: { expiresIn: -1 } });
    const port = createZernioConnector({ fetch: mock.fetch });
    const file: ResolvedLocalMedia = { bytes: tinyJpeg(16, 16), filename: 'x.jpg', mime: 'image/jpeg', kind: 'image' };
    const ref = mediaRef(file);
    const prepared = await port.prepareMedia(context(new Map([[ref.asset_id, file]])), {
      action: 'media_upload',
      media: [ref],
    });
    assert.equal(prepared.error_code, 'UNKNOWN_OUTCOME');
  });

  it('PUT ناموفق را ثبت می‌کند و پست نمی‌سازد', async () => {
    const mock = mockMedia({ putStatus: 500 });
    const port = createZernioConnector({ fetch: mock.fetch });
    const file: ResolvedLocalMedia = { bytes: tinyJpeg(16, 16), filename: 'x.jpg', mime: 'image/jpeg', kind: 'image' };
    const ref = mediaRef(file);
    const prepared = await port.prepareMedia(context(new Map([[ref.asset_id, file]])), {
      action: 'media_upload',
      media: [ref],
    });
    assert.equal(prepared.ok, false);
    assert.equal(prepared.error_code, 'PROVIDER_UNAVAILABLE');
    assert.equal(mock.calls.some((item) => item.path.endsWith('/v1/posts')), false);
  });

  it('auth نامعتبر AUTH_EXPIRED است', async () => {
    const mock = mockMedia({ failAuth: true });
    const port = createZernioConnector({ fetch: mock.fetch });
    const file: ResolvedLocalMedia = { bytes: tinyJpeg(16, 16), filename: 'x.jpg', mime: 'image/jpeg', kind: 'image' };
    const ref = mediaRef(file);
    const prepared = await port.prepareMedia(context(new Map([[ref.asset_id, file]])), {
      action: 'media_upload',
      media: [ref],
    });
    assert.equal(prepared.error_code, 'AUTH_EXPIRED');
  });

  it('429 را RATE_LIMITED می‌کند', async () => {
    const mock = mockMedia({ rateLimit: true });
    const port = createZernioConnector({ fetch: mock.fetch });
    const file: ResolvedLocalMedia = { bytes: tinyJpeg(16, 16), filename: 'x.jpg', mime: 'image/jpeg', kind: 'image' };
    const ref = mediaRef(file);
    const prepared = await port.prepareMedia(context(new Map([[ref.asset_id, file]])), {
      action: 'media_upload',
      media: [ref],
    });
    assert.equal(prepared.error_code, 'RATE_LIMITED');
  });

  it('نشانی امضاشدهٔ منقضی را PUT نمی‌کند', async () => {
    const mock = mockMedia({ expireBeforePut: true });
    const port = createZernioConnector({ fetch: mock.fetch });
    const file: ResolvedLocalMedia = { bytes: tinyJpeg(16, 16), filename: 'x.jpg', mime: 'image/jpeg', kind: 'image' };
    const ref = mediaRef(file);
    const prepared = await port.prepareMedia(context(new Map([[ref.asset_id, file]]), mock.now), {
      action: 'media_upload',
      media: [ref],
    });
    assert.equal(prepared.error_code, 'VALIDATION_FAILED');
    assert.equal(mock.calls.some((item) => item.method === 'PUT'), false);
  });

  it('دارایی غایب را رد می‌کند', async () => {
    const mock = mockMedia();
    const port = createZernioConnector({ fetch: mock.fetch });
    const file: ResolvedLocalMedia = { bytes: tinyJpeg(16, 16), filename: 'x.jpg', mime: 'image/jpeg', kind: 'image' };
    const ref = mediaRef(file);
    const prepared = await port.prepareMedia(context(new Map()), {
      action: 'media_upload',
      media: [ref],
    });
    assert.equal(prepared.error_code, 'NOT_FOUND');
  });

  it('نوع پشتیبانی‌نشده را رد می‌کند', async () => {
    const mock = mockMedia();
    const port = createZernioConnector({ fetch: mock.fetch });
    const file: ResolvedLocalMedia = {
      bytes: Buffer.from('wOF2\0\0\0\0\0\0\0\0'),
      filename: 'x.woff2',
      mime: 'font/woff2',
      kind: 'font',
    };
    const ref = mediaRef(file);
    const prepared = await port.prepareMedia(context(new Map([[ref.asset_id, file]])), {
      action: 'media_upload',
      media: [ref],
    });
    assert.equal(prepared.error_code, 'INVALID_MEDIA');
    assert.equal(mock.calls.some((item) => item.method === 'PUT'), false);
  });

  it('نشانی امضاشده در redact دیده نمی‌شود', () => {
    processScrubber.register(STORAGE);
    processScrubber.register(KEY);
    const line = redact({ uploadUrl: STORAGE, authorization: `Bearer ${KEY}` });
    assert.deepEqual(line, { uploadUrl: REDACTED, authorization: REDACTED });
  });
});
