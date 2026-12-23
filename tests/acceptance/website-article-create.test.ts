/**
 * ساخت مقالهٔ سایت مستقل از برنامهٔ هفته، و پیام روشن وقتی انتشار MCP روی غیرمقاله زده شود.
 * محیط: API درون‌فرایندی + PostgreSQL واقعی + CMS ساختگی. انتشار زنده نیست.
 */
import assert from 'node:assert/strict';
import { after, before, it } from 'node:test';
import { contentRepo } from '@studio/data';
import { hashContentRevision } from '@studio/domain';
import { CONTENT_MCP_PROFILE, signedArticleTextReady } from '../../packages/connectors/cms/src/index.ts';
import { createHarness, newKey, type Harness, type TestClient } from '../support/harness.ts';

const origin = 'https://article.example.invalid';
const clientId = 'studio-test';
let harness: Harness;
let owner: TestClient;
const previousMcpOrigins = process.env['STUDIO_CONTENT_MCP_ORIGINS'];

before(async () => {
  process.env['STUDIO_CONTENT_MCP_ORIGINS'] = origin;
  harness = await createHarness({
    cmsFetch: async (raw) => {
      const url = new URL(raw);
      if (url.pathname === '/.well-known/oauth-protected-resource/mcp/service')
        return Response.json({ resource: origin + '/mcp/service', authorization_servers: [origin + '/api/service-identity/'] });
      if (url.pathname === '/api/service-identity/.well-known/oauth-authorization-server' ||
          url.pathname === '/.well-known/oauth-authorization-server/api/service-identity')
        return Response.json({
          issuer: origin + '/api/service-identity/',
          token_endpoint: origin + '/api/service-identity/token',
          grant_types_supported: ['client_credentials'],
        });
      if (url.pathname === '/api/service-identity/token')
        return Response.json({ access_token: 'fixture-token', token_type: 'Bearer', expires_in: 300 });
      if (url.pathname === '/api/service-identity/me')
        return Response.json({ client_id: clientId, audience: 'luca-content-api', scopes: ['articles.read'] });
      if (url.pathname === '/api/content/v2/health')
        return Response.json({
          ok: true, protocol: CONTENT_MCP_PROFILE, site_label: 'mock',
          scopes: ['articles.read'], draft_configured: true, media_supported: false,
        });
      throw new Error('Unexpected URL ' + url.pathname);
    },
  });
  owner = await harness.owner();
});
after(async () => {
  await harness.close();
  if (previousMcpOrigins === undefined) delete process.env['STUDIO_CONTENT_MCP_ORIGINS'];
  else process.env['STUDIO_CONTENT_MCP_ORIGINS'] = previousMcpOrigins;
});

it('creates a website article without a weekly article slot and explains MCP publish rejection for a story', async () => {
  const createdBrand = await owner.ok('createBrand', {
    params: { workspace_id: owner.workspaceId },
    body: { name: 'برند مقاله آزمون', industry_pack_id: 'dental-loupes' },
  });
  const params = owner.brand(createdBrand.brand.id);
  await owner.ok('updateBrandProfile', {
    params,
    body: {
      expected_revision: createdBrand.brand.current_revision,
      profile: {
        ...createdBrand.profile,
        offers: [{ id: 'main', title: 'لوپ آزمون', kind: 'product' }],
        audience: { summary: 'دندان‌پزشکان آزمون', segments: ['کلینیک'] },
        pack_fields: { catalog: 'https://example.invalid/catalog', models: 'مدل آزمون' },
      },
    },
  });

  await owner.fail('createWebsiteArticle', 'BRAND_NOT_READY', {
    params: owner.brand((await owner.ok('createBrand', {
      params: { workspace_id: owner.workspaceId },
      body: { name: 'برند ناقص', industry_pack_id: 'dental-loupes' },
    })).brand.id),
    body: {},
  });

  const conn = await owner.ok('createConnection', {
    params,
    body: {
      provider: 'cms',
      secret: 'fixture-secret',
      config: { protocol: CONTENT_MCP_PROFILE, base_url: origin, client_id: clientId },
    },
  });

  const article = await owner.ok('createWebsiteArticle', { params, body: {} });
  assert.equal(article.item.channel, 'website');
  assert.equal(article.item.format, 'article');
  assert.equal(article.item.schedule_entry_id, null);
  assert.equal(signedArticleTextReady(article.revisions[0]?.text ?? ''), true);
  assert.match(article.revisions[0]?.text ?? '', /example\.invalid\/catalog/);
  assert.match(article.revisions[0]?.text ?? '', /〔/);
  const again = await owner.ok('createWebsiteArticle', { params, body: {} });
  assert.equal(again.item.id, article.item.id);

  const storyId = await harness.studio.deps.db.tenant(
    { workspaceId: owner.workspaceId, brandId: createdBrand.brand.id },
    async (tx) => {
      const item = await contentRepo.insertContentItem(tx, {
        workspace_id: owner.workspaceId,
        brand_id: createdBrand.brand.id,
        schedule_entry_id: null,
        channel: 'website',
        format: 'story',
        pillar: 'buying_faq',
        title_fa: 'استوری آزمون',
        state: 'ready_for_review',
        is_sample: false,
        scheduled_at_utc: harness.clock.now.toISOString(),
        created_by: owner.session!.user.id,
      });
      const text = 'فریم ۱: متن استوری آزمون';
      await contentRepo.insertBrief(tx, {
        workspace_id: owner.workspaceId,
        brand_id: createdBrand.brand.id,
        content_id: item.id,
        brief: {
          goal: 'آزمون',
          audience: 'دندان‌پزشکان آزمون',
          pillar: 'buying_faq',
          channel: 'website',
          format: 'story',
          source_ids: [],
          cta: 'سایت',
          due_at: harness.clock.now.toISOString(),
        },
      });
      await contentRepo.insertRevision(tx, {
        workspace_id: owner.workspaceId,
        brand_id: createdBrand.brand.id,
        content_id: item.id,
        revision: 1,
        text,
        source_refs: [],
        claims: [],
        qa_result: { status: 'pass_with_warnings', qa_version: 'fixture', checks: [] },
        hash: hashContentRevision({ text, asset_ids: [], source_refs: [], claims: [] }),
        generator: { kind: 'human', provider: 'fixture', role: null, prompt_version: null },
        note: null,
        created_by: owner.session!.user.id,
      });
      await contentRepo.updateContentState(tx, item.id, item.version, {
        state: 'ready_for_review',
        current_revision: 1,
        qa_status: 'pass_with_warnings',
      });
      return item.id;
    },
  );

  const storyError = await owner.fail('createPublishIntent', 'VALIDATION_FAILED', {
    params: { ...params, content_id: storyId },
    body: { connection_id: conn.id, idempotency_key: newKey() },
  });
  assert.match(storyError.message_fa, /فقط مقالهٔ وب/);

  const markdownId = await harness.studio.deps.db.tenant(
    { workspaceId: owner.workspaceId, brandId: createdBrand.brand.id },
    async (tx) => {
      const item = await contentRepo.insertContentItem(tx, {
        workspace_id: owner.workspaceId,
        brand_id: createdBrand.brand.id,
        schedule_entry_id: null,
        channel: 'website',
        format: 'article',
        pillar: 'selection_guide',
        title_fa: 'مقالهٔ قالبی',
        state: 'ready_for_review',
        is_sample: false,
        scheduled_at_utc: harness.clock.now.toISOString(),
        created_by: owner.session!.user.id,
      });
      const text = 'عنوان: مقالهٔ قالبی بدون JSON';
      await contentRepo.insertBrief(tx, {
        workspace_id: owner.workspaceId,
        brand_id: createdBrand.brand.id,
        content_id: item.id,
        brief: {
          goal: 'آزمون',
          audience: 'دندان‌پزشکان آزمون',
          pillar: 'selection_guide',
          channel: 'website',
          format: 'article',
          source_ids: [],
          cta: 'سایت',
          due_at: harness.clock.now.toISOString(),
        },
      });
      await contentRepo.insertRevision(tx, {
        workspace_id: owner.workspaceId,
        brand_id: createdBrand.brand.id,
        content_id: item.id,
        revision: 1,
        text,
        source_refs: [],
        claims: [],
        qa_result: { status: 'pass', qa_version: 'fixture', checks: [] },
        hash: hashContentRevision({ text, asset_ids: [], source_refs: [], claims: [] }),
        generator: { kind: 'human', provider: 'fixture', role: null, prompt_version: null },
        note: null,
        created_by: owner.session!.user.id,
      });
      await contentRepo.updateContentState(tx, item.id, item.version, {
        state: 'ready_for_review',
        current_revision: 1,
        qa_status: 'pass',
      });
      return item.id;
    },
  );
  const jsonError = await owner.fail('createPublishIntent', 'VALIDATION_FAILED', {
    params: { ...params, content_id: markdownId },
    body: { connection_id: conn.id, idempotency_key: newKey() },
  });
  assert.match(jsonError.message_fa, /JSON ساخت‌یافته/);
});
