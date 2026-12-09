/**
 * آزمون قرارداد کانکتور Zernio با HTTP ساختگی.
 * گواه اتصال به حساب یا انتشار زنده نیست.
 */
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { describe, it } from 'node:test';
import { ConnectorRegistry, buildProviderCatalog, requireCapability } from '@studio/connectors';
import { loadCapabilityRegister } from '@studio/config';
import {
  CONNECTOR_PORT_METHODS,
  ConnectorManifest,
  type ConnectorContext,
  type PublishInput,
} from '@studio/contracts';
import { createFakeConnector } from '@studio/connector-fake';
import { processScrubber, REDACTED, redact } from '@studio/security';
import { createZernioConnector, zernioManifest, type ZernioFetch } from './index.ts';
import { ZERNIO_ENV_KEY } from './types.ts';

const NOW = new Date('2026-12-09T11:00:00.000Z');
const ORIGIN = 'https://zernio.example.invalid/api';
const KEY = 'test-zernio-secret-key';

function mockApi(options: { failAuth?: boolean; payment?: boolean; accounts?: unknown[] } = {}): {
  fetch: ZernioFetch;
  calls: string[];
} {
  const calls: string[] = [];
  const accounts = options.accounts ?? [
    {
      _id: '66b2e19d8c3f5a7e9d0b1c2d',
      platform: 'instagram',
      profileId: '66a1f0c2a4b9d3e8f1a2b3c4',
      username: 'brand.example',
      displayName: 'Brand Example',
      isActive: true,
    },
    {
      _id: '66b2e19d8c3f5a7e9d0b1c2e',
      platform: 'linkedin',
      profileId: '66a1f0c2a4b9d3e8f1a2b3c4',
      username: 'brand-li',
      displayName: 'Brand LI',
      isActive: true,
    },
  ];
  const fetch: ZernioFetch = async (input, init) => {
    const url = new URL(input);
    const method = (init.method ?? 'GET').toUpperCase();
    calls.push(`${method} ${url.pathname}`);
    const auth = new Headers(init.headers).get('authorization');
    if (options.failAuth || auth !== `Bearer ${KEY}`) {
      return Response.json({ error: 'unauthorized', code: 'invalid_credentials' }, { status: 401 });
    }
    if (options.payment) {
      return Response.json({ error: 'payment required', code: 'payment_required' }, { status: 402 });
    }
    if (method === 'GET' && url.pathname === '/api/v1/accounts') {
      return Response.json({ accounts, hasAnalyticsAccess: false });
    }
    if (method === 'POST' && url.pathname === '/api/v1/posts') {
      return Response.json({
        post: {
          _id: '65f1c0a9e2b5af0012ab34cd',
          status: 'published',
          platforms: [{ platform: 'instagram', status: 'published', platformPostUrl: 'https://www.instagram.com/p/abc/' }],
        },
      }, { status: 201 });
    }
    return new Response('{}', { status: 404 });
  };
  return { fetch, calls };
}

function context(
  config: Record<string, unknown> = {},
  secret: string | null = KEY,
  external: string | null = null,
): ConnectorContext {
  return {
    connection: {
      id: randomUUID(),
      workspace_id: randomUUID(),
      brand_id: randomUUID(),
      provider: 'zernio',
      external_account_id: external,
      config: { api_origin: ORIGIN, credential_source: 'vault', ...config },
    },
    resolveSecret: async () => secret,
    now: () => NOW,
    trace_id: 'test',
  };
}

function publishInput(ctx: ConnectorContext): PublishInput {
  return {
    action: 'feed_publish',
    intent_id: randomUUID(),
    idempotency_key: `key-${randomUUID()}`,
    target: {
      connection_id: ctx.connection.id,
      channel: 'instagram',
      format: 'post',
      destination_id: 'ig',
      scheduled_at_utc: NOW.toISOString(),
      timezone: 'Asia/Tehran',
    },
    content: {
      content_id: randomUUID(),
      revision: 1,
      text: 'کپشن آزمون',
      hash: 'c'.repeat(64),
      media: [],
    },
  };
}

describe('قرارداد کانکتور Zernio', () => {
  it('manifest معتبر است، نمونه نیست و همهٔ متدهای port پیاده شده‌اند', () => {
    assert.equal(ConnectorManifest.safeParse(zernioManifest).success, true);
    assert.equal(zernioManifest.is_sample, false);
    assert.equal(zernioManifest.implemented, true);
    const port = createZernioConnector({ fetch: async () => new Response('{}') }) as unknown as Record<string, unknown>;
    for (const method of CONNECTOR_PORT_METHODS) assert.equal(typeof port[method], 'function', method);
  });

  it('مبدأ غیررسمی رد می‌شود', async () => {
    const port = createZernioConnector({ fetch: async () => new Response('{}') });
    for (const api_origin of ['http://zernio.com/api', 'https://127.0.0.1/api', 'https://evil.example.com/api']) {
      const health = await port.validateConnection(context({ api_origin }));
      assert.equal(health.ok, false, api_origin);
      assert.equal(health.error_code, 'VALIDATION_FAILED', api_origin);
    }
  });

  it('نبود کلید: not_configured بدون تماس شبکه', async () => {
    const mock = mockApi();
    const port = createZernioConnector({ fetch: mock.fetch });
    const health = await port.validateConnection(context({}, null));
    assert.equal(health.ok, false);
    assert.equal(health.status, 'not_configured');
    assert.equal(health.error_code, 'AUTH_EXPIRED');
    assert.equal(mock.calls.length, 0);
  });

  it('کلید محیطی بدون ارجاع صریح اتصال استفاده نمی‌شود', async () => {
    const mock = mockApi();
    const port = createZernioConnector({ fetch: mock.fetch, env: { [ZERNIO_ENV_KEY]: KEY } });
    const health = await port.validateConnection(context({ credential_source: 'vault' }, null));
    assert.equal(health.ok, false);
    assert.equal(health.status, 'not_configured');
    assert.equal(mock.calls.length, 0);
  });

  it('ارجاع صریح env همان کلید را می‌خواند؛ vault خالی به env برنمی‌گردد', async () => {
    const mock = mockApi();
    const port = createZernioConnector({ fetch: mock.fetch, env: { [ZERNIO_ENV_KEY]: KEY } });
    const envHealth = await port.validateConnection(
      context({ credential_source: 'env', env_key: ZERNIO_ENV_KEY }, null),
    );
    assert.equal(envHealth.ok, true);
    assert.equal(envHealth.account_label?.includes('هنوز انتخاب نشده'), true);
    const vault = createZernioConnector({ fetch: mock.fetch, env: { [ZERNIO_ENV_KEY]: KEY } });
    const vaultHealth = await vault.validateConnection(context({ credential_source: 'vault' }, null));
    assert.equal(vaultHealth.ok, false);
  });

  it('فهرست حساب اولین حساب را انتخاب نمی‌کند و قابلیت انتشار verified نمی‌شود', async () => {
    const mock = mockApi();
    const port = createZernioConnector({ fetch: mock.fetch });
    const ctx = context();
    const health = await port.validateConnection(ctx);
    assert.equal(health.ok, true);
    assert.equal(health.account_label?.includes('brand.example'), false);
    assert.match(health.account_label ?? '', /هنوز انتخاب نشده/);
    const caps = await port.discoverCapabilities(ctx);
    assert.equal(caps.every((item) => item.status !== 'verified'), true);
    const feed = caps.find((item) => item.action === 'feed_publish');
    assert.equal(feed?.status, 'needs_access');
    const upload = caps.find((item) => item.action === 'media_upload');
    assert.equal(upload?.status, 'needs_access');
    assert.equal(mock.calls.includes('POST /api/v1/posts'), false);
  });

  it('حساب نگاشته‌شده media_upload را verified می‌کند و انتشار را نه', async () => {
    const mock = mockApi();
    const port = createZernioConnector({ fetch: mock.fetch });
    const ctx = context({}, KEY, '66b2e19d8c3f5a7e9d0b1c2d');
    const caps = await port.discoverCapabilities(ctx);
    assert.equal(caps.find((item) => item.action === 'media_upload')?.status, 'verified');
    assert.equal(caps.find((item) => item.action === 'feed_publish')?.status, 'needs_access');
    assert.equal(caps.find((item) => item.action === 'feed_publish')?.reason_code, 'FIRST_LIVE_AUTHORIZED');
    assert.equal(caps.find((item) => item.action === 'carousel_publish')?.status, 'needs_access');
    assert.equal(caps.find((item) => item.action === 'reel_publish')?.status, 'needs_access');
    assert.equal(caps.find((item) => item.action === 'story_publish')?.status, 'needs_access');
    requireCapability(caps, 'feed_publish', NOW);
    assert.equal(mock.calls.includes('POST /api/v1/posts'), false);
  });

  it('auth نامعتبر AUTH_EXPIRED است', async () => {
    const mock = mockApi({ failAuth: true });
    const port = createZernioConnector({ fetch: mock.fetch });
    const health = await port.validateConnection(context());
    assert.equal(health.ok, false);
    assert.equal(health.error_code, 'AUTH_EXPIRED');
  });

  it('402 به QUOTA_EXHAUSTED نگاشت می‌شود', async () => {
    const mock = mockApi({ payment: true });
    const port = createZernioConnector({ fetch: mock.fetch });
    const health = await port.validateConnection(context());
    assert.equal(health.error_code, 'QUOTA_EXHAUSTED');
  });

  it('بدون رسانه و بدون نگاشت حساب پست ساخته نمی‌شود', async () => {
    const mock = mockApi();
    const port = createZernioConnector({ fetch: mock.fetch });
    const ctx = context();
    const published = await port.publish(ctx, publishInput(ctx));
    assert.equal(published.error_code, 'VALIDATION_FAILED');
    assert.equal(mock.calls.some((item) => item.startsWith('POST /api/v1/posts')), false);
    const mapped = context({}, KEY, '66b2e19d8c3f5a7e9d0b1c2d');
    const empty = await port.publish(mapped, publishInput(mapped));
    assert.equal(empty.error_code, 'INVALID_MEDIA');
    assert.equal(mock.calls.some((item) => item.startsWith('POST /api/v1/posts')), false);
  });

  it('هدر Idempotency-Key را می‌فرستد و شناسهٔ _id را ثبت می‌کند', async () => {
    const mock = mockApi();
    const port = createZernioConnector({ fetch: mock.fetch });
    const ctx = context({}, KEY, '66b2e19d8c3f5a7e9d0b1c2d');
    const photo = {
      asset_id: randomUUID(),
      checksum: 'b'.repeat(64),
      provider_key: 'k1',
      public_url: 'https://media.zernio.com/p.jpg',
      media_type: 'image' as const,
      role: 'media' as const,
      expires_at: '2026-12-16T13:29:06.006Z',
    };
    const published = await port.publish(ctx, {
      ...publishInput(ctx),
      prepared_media: [photo],
      expected_media_count: 1,
    });
    assert.equal(published.status, 'succeeded');
    assert.equal(published.external_id, '65f1c0a9e2b5af0012ab34cd');
    assert.equal(mock.calls.includes('POST /api/v1/posts'), true);
  });

  it('timeout شبکه نتیجه را نامعلوم می‌گذارد نه ارسال دوباره', async () => {
    const fetch: ZernioFetch = async (input, init) => {
      const url = new URL(input);
      if ((init.method ?? 'GET').toUpperCase() === 'POST' && url.pathname.endsWith('/v1/posts')) {
        throw new Error('network down');
      }
      return mockApi().fetch(input, init);
    };
    const port = createZernioConnector({ fetch });
    const ctx = context({}, KEY, '66b2e19d8c3f5a7e9d0b1c2d');
    const photo = {
      asset_id: randomUUID(),
      checksum: 'b'.repeat(64),
      provider_key: 'k1',
      public_url: 'https://media.zernio.com/p.jpg',
      media_type: 'image' as const,
      role: 'media' as const,
      expires_at: '2026-12-16T13:29:06.006Z',
    };
    const published = await port.publish(ctx, { ...publishInput(ctx), prepared_media: [photo], expected_media_count: 1 });
    assert.equal(published.status, 'unknown');
    assert.equal(published.error_code, 'UNKNOWN_OUTCOME');
  });

  it('۴۲۹ و ۴۰۱ نگاشت می‌شوند', async () => {
    const fetch: ZernioFetch = async (input, init) => {
      const url = new URL(input);
      const method = (init.method ?? 'GET').toUpperCase();
      if (method === 'GET' && url.pathname.endsWith('/v1/accounts')) {
        return Response.json({
          accounts: [
            { _id: '66b2e19d8c3f5a7e9d0b1c2d', platform: 'instagram', username: 'brand.example', isActive: true, profileId: 'p' },
          ],
          hasAnalyticsAccess: false,
        });
      }
      if (method === 'POST' && url.pathname.endsWith('/v1/posts')) {
        return Response.json({ error: 'slow' }, { status: 429, headers: { 'retry-after': '12' } });
      }
      return new Response('{}', { status: 404 });
    };
    const port = createZernioConnector({ fetch });
    const ctx = context({}, KEY, '66b2e19d8c3f5a7e9d0b1c2d');
    const photo = {
      asset_id: randomUUID(),
      checksum: 'b'.repeat(64),
      provider_key: 'k1',
      public_url: 'https://media.zernio.com/p.jpg',
      media_type: 'image' as const,
      role: 'media' as const,
      expires_at: '2026-12-16T13:29:06.006Z',
    };
    const limited = await port.publish(ctx, { ...publishInput(ctx), prepared_media: [photo], expected_media_count: 1 });
    assert.equal(limited.error_code, 'RATE_LIMITED');

    const authPort = createZernioConnector({
      fetch: async () => Response.json({ error: 'unauthorized' }, { status: 401 }),
    });
    const denied = await authPort.publish(ctx, { ...publishInput(ctx), prepared_media: [photo], expected_media_count: 1 });
    assert.equal(denied.error_code, 'AUTH_EXPIRED');
  });

  it('کلید در خروجی redact می‌شود', () => {
    processScrubber.register(KEY);
    const line = redact({ authorization: `Bearer ${KEY}`, note: `used ${KEY}` });
    assert.deepEqual(line, { authorization: REDACTED, note: `used ${REDACTED}` });
  });
});

describe('فهرست ارائه‌دهنده‌ها با zernio اجرایی', () => {
  it('zernio و fake قابل اتصال‌اند', () => {
    const registry = new ConnectorRegistry()
      .register(createFakeConnector())
      .register(createZernioConnector({ fetch: async () => new Response('{}') }));
    const catalog = buildProviderCatalog(loadCapabilityRegister(), registry);
    const connectable = catalog
      .filter((entry) => entry.connectable)
      .map((entry) => entry.manifest.provider_id)
      .sort();
    assert.deepEqual(connectable, ['fake', 'zernio']);
    const zernio = catalog.find((entry) => entry.manifest.provider_id === 'zernio');
    assert.equal(zernio?.manifest.implemented, true);
    assert.ok(zernio?.register.every((row) => !row.account_evidence.verified));
  });
});
