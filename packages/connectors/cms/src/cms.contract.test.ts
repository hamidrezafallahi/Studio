/**
 * آزمون قرارداد کانکتور CMS اختصاصی با HTTP ساختگی.
 * گواه اتصال به هیچ سایت واقعی نیست.
 */
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { describe, it } from 'node:test';
import { ConnectorRegistry, buildProviderCatalog, guardConnector } from '@studio/connectors';
import { loadCapabilityRegister } from '@studio/config';
import {
  CONNECTOR_PORT_METHODS,
  ConnectorManifest,
  ConnectorResult,
  StudioError,
  type ConnectorContext,
  type PublishInput,
} from '@studio/contracts';
import { createFakeConnector } from '@studio/connector-fake';
import { CMS_PROTOCOL, cmsManifest, createCmsConnector, type CmsFetch } from './index.ts';

const NOW = new Date('2026-12-01T08:00:00.000Z');
const BASE = 'https://articles.example.invalid';

interface StoredArticle {
  id: string;
  url: string;
  status: string;
  hash: string;
}

function mockSite(options: { failAuth?: boolean; downOnPublish?: boolean; quota?: boolean; rate?: boolean } = {}): {
  fetch: CmsFetch;
  articles: Map<string, StoredArticle>;
  byKey: Map<string, string>;
  calls: string[];
} {
  const articles = new Map<string, StoredArticle>();
  const byKey = new Map<string, string>();
  const calls: string[] = [];
  const fetch: CmsFetch = async (input, init) => {
    const url = new URL(input);
    const method = (init.method ?? 'GET').toUpperCase();
    calls.push(`${method} ${url.pathname}`);
    const auth = new Headers(init.headers).get('authorization');
    if (options.failAuth || auth !== 'Bearer test-token') {
      return new Response(JSON.stringify({ error: 'unauthorized' }), { status: 401 });
    }
    if (method === 'GET' && url.pathname === '/studio/v1/health') {
      return Response.json({ ok: true, protocol: CMS_PROTOCOL, site_label: 'سایت نمونه آزمون' });
    }
    if (method === 'POST' && url.pathname === '/studio/v1/articles') {
      if (options.quota) return new Response('{}', { status: 402 });
      if (options.rate) return new Response('{}', { status: 429, headers: { 'retry-after': '15' } });
      if (options.downOnPublish) throw new Error('network');
      const key = new Headers(init.headers).get('idempotency-key') ?? randomUUID();
      const existing = byKey.get(key);
      if (existing) {
        return Response.json(articles.get(existing));
      }
      const body = JSON.parse(String(init.body ?? '{}')) as { status?: string; content_hash?: string };
      const id = `art_${articles.size + 1}`;
      const row: StoredArticle = {
        id,
        url: `${BASE}/p/${id}`,
        status: body.status === 'published' ? 'published' : 'draft',
        hash: String(body.content_hash ?? ''),
      };
      articles.set(id, row);
      byKey.set(key, id);
      return Response.json(row);
    }
    const publish = /^\/studio\/v1\/articles\/([^/]+)\/publish$/.exec(url.pathname);
    if (method === 'POST' && publish) {
      const row = articles.get(publish[1] ?? '');
      if (!row) return new Response('{}', { status: 404 });
      row.status = 'published';
      return Response.json(row);
    }
    const status = /^\/studio\/v1\/operations\/([^/]+)$/.exec(url.pathname);
    if (method === 'GET' && status) {
      const id = byKey.get(decodeURIComponent(status[1] ?? ''));
      const row = id ? articles.get(id) : undefined;
      if (!row) return new Response('{}', { status: 404 });
      return Response.json(row);
    }
    return new Response('{}', { status: 404 });
  };
  return { fetch, articles, byKey, calls };
}

function context(overrides: Partial<ConnectorContext['connection']['config']> = {}, secret: string | null = 'test-token'): ConnectorContext {
  return {
    connection: {
      id: randomUUID(),
      workspace_id: randomUUID(),
      brand_id: randomUUID(),
      provider: 'cms',
      external_account_id: null,
      config: { base_url: BASE, ...overrides },
    },
    resolveSecret: async () => secret,
    now: () => NOW,
    trace_id: 'test',
  };
}

function publishInput(ctx: ConnectorContext, action = 'article_publish', key = `key-${randomUUID()}`): PublishInput {
  return {
    action,
    intent_id: randomUUID(),
    idempotency_key: key,
    target: {
      connection_id: ctx.connection.id,
      channel: 'website',
      format: 'article',
      destination_id: 'site',
      scheduled_at_utc: NOW.toISOString(),
      timezone: 'Asia/Tehran',
    },
    content: {
      content_id: randomUUID(),
      revision: 1,
      text: 'عنوان مقاله آزمون\nمتن بدنه.',
      hash: 'b'.repeat(64),
      media: [],
    },
  };
}

describe('قرارداد کانکتور سایت اختصاصی', () => {
  it('manifest معتبر است، نمونه نیست و همهٔ متدهای port پیاده شده‌اند', () => {
    assert.equal(ConnectorManifest.safeParse(cmsManifest).success, true);
    assert.equal(cmsManifest.is_sample, false);
    assert.equal(cmsManifest.implemented, true);
    const port = createCmsConnector({ fetch: async () => new Response('{}') }) as unknown as Record<string, unknown>;
    for (const method of CONNECTOR_PORT_METHODS) assert.equal(typeof port[method], 'function', method);
  });

  it('نشانی غیر HTTPS یا لوکال رد می‌شود (SSRF)', async () => {
    const port = createCmsConnector({ fetch: async () => new Response('{}') });
    for (const base_url of ['http://example.com', 'https://127.0.0.1', 'https://localhost', 'https://192.168.1.8']) {
      const health = await port.validateConnection(context({ base_url }));
      assert.equal(health.ok, false, base_url);
      assert.equal(health.error_code, 'VALIDATION_FAILED', base_url);
    }
  });

  it('happy path: پیش‌نویس و انتشار با رسید؛ دامنهٔ ‎.invalid', async () => {
    const mock = mockSite();
    const port = createCmsConnector({ fetch: mock.fetch });
    const ctx = context();
    const health = await port.validateConnection(ctx);
    assert.equal(health.ok, true);
    assert.equal(health.account_label, 'سایت نمونه آزمون');
    const result = await port.publish(ctx, publishInput(ctx));
    assert.equal(ConnectorResult.safeParse(result).success, true);
    assert.equal(result.status, 'succeeded');
    assert.match(result.external_url ?? '', /^https:\/\/articles\.example\.invalid\//);
    assert.equal(result.cost_actual?.amount_minor, 0);
  });

  it('تکرار همان کلید یکتایی مقالهٔ دوم نمی‌سازد', async () => {
    const mock = mockSite();
    const port = createCmsConnector({ fetch: mock.fetch });
    const ctx = context();
    const input = publishInput(ctx);
    const first = await port.publish(ctx, input);
    const second = await port.publish(ctx, input);
    assert.equal(first.external_id, second.external_id);
    assert.equal(mock.articles.size, 1);
  });

  it('auth منقضی: آزمون اتصال شکست و انتشار AUTH_EXPIRED', async () => {
    const mock = mockSite({ failAuth: true });
    const port = createCmsConnector({ fetch: mock.fetch });
    const ctx = context();
    const health = await port.validateConnection(ctx);
    assert.equal(health.ok, false);
    assert.equal(health.error_code, 'AUTH_EXPIRED');
    assert.equal((await port.publish(ctx, publishInput(ctx))).error_code, 'AUTH_EXPIRED');
  });

  it('سهمیه و محدودیت نرخ خطای مشخص می‌دهند', async () => {
    const quota = createCmsConnector({ fetch: mockSite({ quota: true }).fetch });
    const qctx = context();
    assert.equal((await quota.publish(qctx, publishInput(qctx))).error_code, 'QUOTA_EXHAUSTED');
    const limited = createCmsConnector({ fetch: mockSite({ rate: true }).fetch });
    const lctx = context();
    const result = await limited.publish(lctx, publishInput(lctx));
    assert.equal(result.error_code, 'RATE_LIMITED');
    assert.equal(result.retry_after, 15);
  });

  it('قطع شبکه هنگام انتشار: unknown نه موفقیت', async () => {
    const port = createCmsConnector({ fetch: mockSite({ downOnPublish: true }).fetch });
    const ctx = context();
    const result = await port.publish(ctx, publishInput(ctx));
    assert.equal(result.status, 'unknown');
    assert.equal(result.error_code, 'UNKNOWN_OUTCOME');
  });

  it('عملیات ناموجود NOT_FOUND است', async () => {
    const port = createCmsConnector({ fetch: mockSite().fetch });
    const ctx = context();
    const status = await port.getOperationStatus(ctx, { action: 'article_publish', idempotency_key: 'never-sent-key' });
    assert.equal(status.error_code, 'NOT_FOUND');
  });

  it('قابلیت دستی و ناشناخته با نگهبان رد می‌شود', async () => {
    const mock = mockSite();
    const port = createCmsConnector({ fetch: mock.fetch });
    const ctx = context();
    const guarded = guardConnector(port, async () => {
      const discovered = await port.discoverCapabilities(ctx);
      return discovered.map((item) => ({ ...item, connection_id: ctx.connection.id }));
    });
    await assert.rejects(
      guarded.publish(ctx, { ...publishInput(ctx), action: 'article_export' }),
      (error: unknown) => error instanceof StudioError && error.code === 'UNSUPPORTED_CAPABILITY',
    );
    assert.equal((await guarded.publish(ctx, publishInput(ctx))).status, 'succeeded');
  });

  it('نگاشت مسیر سفارشی همان origin را صدا می‌زند نه پیش‌فرض studio-article-v1', async () => {
    const calls: string[] = [];
    const fetch: CmsFetch = async (input, init) => {
      const url = new URL(input);
      const method = (init.method ?? 'GET').toUpperCase();
      calls.push(`${method} ${url.pathname}`);
      if (method === 'GET' && url.pathname === '/custom/health') {
        return Response.json({ ok: true, protocol: CMS_PROTOCOL, site_label: 'نگاشت آزمون' });
      }
      if (method === 'POST' && url.pathname === '/custom/posts') {
        return Response.json({ id: 'p1', url: `${BASE}/p/p1`, status: 'draft' });
      }
      if (method === 'POST' && url.pathname === '/custom/posts/p1/go-live') {
        return Response.json({ id: 'p1', url: `${BASE}/p/p1`, status: 'published' });
      }
      if (method === 'GET' && url.pathname === '/custom/ops/job-1') {
        return Response.json({ id: 'p1', url: `${BASE}/p/p1`, status: 'published' });
      }
      return new Response('{}', { status: 404 });
    };
    const port = createCmsConnector({ fetch });
    const ctx = context({
      inspect_path: '/custom/health',
      draft_path: '/custom/posts',
      publish_path: '/custom/posts/{id}/go-live',
      status_path: '/custom/ops/{key}',
    });
    const health = await port.validateConnection(ctx);
    assert.equal(health.ok, true);
    assert.equal(health.account_label, 'نگاشت آزمون');
    const published = await port.publish(ctx, publishInput(ctx));
    assert.equal(published.status, 'succeeded');
    assert.equal(published.external_id, 'p1');
    const status = await port.getOperationStatus(ctx, { action: 'article_publish', idempotency_key: 'job-1' });
    assert.equal(status.status, 'succeeded');
    assert.deepEqual(calls, [
      'GET /custom/health',
      'POST /custom/posts',
      'POST /custom/posts/p1/go-live',
      'GET /custom/ops/job-1',
    ]);
    assert.equal(calls.some((item) => item.includes('/studio/v1/')), false);
  });

  it('مسیر سفارشی با پرش origin رد می‌شود', async () => {
    const port = createCmsConnector({ fetch: async () => new Response('{}') });
    const health = await port.validateConnection(context({ inspect_path: '//evil.example/x' }));
    assert.equal(health.ok, false);
    assert.equal(health.error_code, 'VALIDATION_FAILED');
  });

  it('reconcile پس از ثبت با همان کلید مقاله را برمی‌گرداند', async () => {
    const mock = mockSite();
    const port = createCmsConnector({ fetch: mock.fetch });
    const ctx = context();
    const input = publishInput(ctx);
    await port.publish(ctx, input);
    const status = await port.getOperationStatus(ctx, { action: 'article_publish', idempotency_key: input.idempotency_key });
    assert.equal(status.status, 'succeeded');
    assert.ok(status.external_id);
  });
});

describe('فهرست ارائه‌دهنده‌ها با cms اجرایی', () => {
  it('cms و fake قابل اتصال‌اند؛ وردپرس بدون adapter نیست', () => {
    const registry = new ConnectorRegistry()
      .register(createFakeConnector())
      .register(createCmsConnector({ fetch: async () => new Response('{}') }));
    const catalog = buildProviderCatalog(loadCapabilityRegister(), registry);
    const connectable = catalog.filter((entry) => entry.connectable).map((entry) => entry.manifest.provider_id).sort();
    assert.deepEqual(connectable, ['cms', 'fake']);
    const wordpress = catalog.find((entry) => entry.manifest.provider_id === 'wordpress');
    assert.equal(wordpress?.connectable, false);
    assert.equal(wordpress?.manifest.implemented, false);
  });
});
