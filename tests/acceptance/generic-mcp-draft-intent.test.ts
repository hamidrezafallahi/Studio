import assert from 'node:assert/strict';
import { it } from 'node:test';
import { contentRepo } from '@studio/data';
import { hashContentRevision } from '@studio/domain';
import { createHarness, newKey } from '../support/harness.ts';

it('generic MCP draft intent keeps a draft separate from publication and blocks unverified writes', async () => {
  const origin = 'https://generic.example.invalid', resource = origin + '/mcp';
  let writeCalls = 0;
  const tools = [
    { name: 'create_article_draft', description: null,
      input_schema: { type: 'object', required: ['title', 'operation_key'], properties: {
        title: { type: 'string' }, operation_key: { type: 'string' },
      } }, output_schema: { type: 'object', properties: { id: { type: 'string' } } } },
    { name: 'publish_article', description: null, input_schema: { type: 'object', properties: { id: { type: 'string' } } },
      output_schema: { type: 'object', properties: { id: { type: 'string' }, url: { type: 'string' } } } },
  ];
  const harness = await createHarness({ sampleData: false,
    cmsFetch: async url => {
      if (url === origin + '/.well-known/oauth-protected-resource/mcp')
        return Response.json({ resource, authorization_servers: [origin + '/identity/'] });
      if (url === origin + '/.well-known/oauth-authorization-server/identity/')
        return Response.json({ issuer: origin + '/identity/', token_endpoint: origin + '/identity/token', grant_types_supported: ['client_credentials'] });
      if (url === origin + '/identity/token') return Response.json({ token_type: 'Bearer', access_token: 'fixture-token' });
      throw Error('Unexpected URL');
    },
    cmsMcpSessionFactory: async () => ({ listTools: async () => [], describeTools: async () => tools,
      callTool: async () => { throw Error('Unexpected tool call'); },
      callReviewedTool: async () => { writeCalls++; throw Error('Draft write must be blocked'); },
      close: async () => {},
    }),
  });
  try {
    const owner = await harness.owner();
    const { brand } = await owner.ok('createBrand', { params: { workspace_id: owner.workspaceId },
      body: { name: 'Generic MCP draft intent', industry_pack_id: 'web-services' } });
    const params = owner.brand(brand.id);
    const conn = await owner.ok('createConnection', { params, body: { provider: 'cms', secret: 'fixture-secret',
      config: { protocol: 'mcp-generic-v1', base_url: resource, client_id: 'editor' } } });
    await owner.ok('testConnection', { params: { ...params, connection_id: conn.id } });
    const discovery = await owner.ok('describeMcpTools', { params: { ...params, connection_id: conn.id } });
    await owner.ok('reviewMcpArticleMapping', { params: { ...params, connection_id: conn.id }, body: {
      draft_tool: 'create_article_draft', publish_tool: 'publish_article', schema_hash: discovery.schema_hash,
      field_roles: { title: 'title', operation_key: 'operation_key' },
      receipt_paths: { draft_id: 'id', published_id: 'id', published_url: 'url' },
    } });
    const contentId = await harness.studio.deps.db.tenant({ workspaceId: owner.workspaceId, brandId: brand.id }, async tx => {
      const item = await contentRepo.insertContentItem(tx, { workspace_id: owner.workspaceId, brand_id: brand.id,
        schedule_entry_id: null, channel: 'website', format: 'article', pillar: 'education', title_fa: 'Fixture',
        state: 'ready_for_review', is_sample: false, scheduled_at_utc: harness.clock.now.toISOString(), created_by: owner.session!.user.id });
      const text = JSON.stringify({ title: 'مقالهٔ آزمایشی' });
      await contentRepo.insertRevision(tx, { workspace_id: owner.workspaceId, brand_id: brand.id,
        content_id: item.id, revision: 1, text, source_refs: [], claims: [],
        qa_result: { status: 'pass', qa_version: 'fixture', checks: [] },
        hash: hashContentRevision({ text, asset_ids: [], source_refs: [], claims: [] }),
        generator: { kind: 'human', provider: 'fixture', role: null, prompt_version: null,
          mapping_hash: discovery.schema_hash }, note: null, created_by: owner.session!.user.id });
      await contentRepo.updateContentState(tx, item.id, item.version,
        { state: 'ready_for_review', current_revision: 1, qa_status: 'pass' });
      return item.id;
    });
    const key = newKey();
    const request = () => owner.ok('createDraftIntent', { params: { ...params, content_id: contentId },
      body: { connection_id: conn.id, idempotency_key: key } });
    const intent = await request();
    assert.equal(intent.action_type, 'draft_write');
    assert.equal(intent.state, 'awaiting_approval');
    assert.equal((await request()).id, intent.id);
    await owner.ok('decideApproval', { params: { ...params, intent_id: intent.id },
      body: { decision: 'approved', payload_hash: intent.payload_hash } });
    await harness.studio.execution.tick({ worker: 'generic-draft-test' });
    const final = await owner.ok('getIntent', { params: { ...params, intent_id: intent.id } });
    assert.equal(final.state, 'manual_required');
    assert.equal(writeCalls, 0);
    const item = await harness.studio.deps.db.tenant({ workspaceId: owner.workspaceId, brandId: brand.id },
      tx => contentRepo.getContentItem(tx, contentId));
    assert.ok(item);
    assert.notEqual(item.state, 'published');
    const tasks = await owner.ok('listManualTasks', { params });
    const task = tasks.items.find(row => row.intent_id === intent.id);
    assert.ok(task);
    await owner.fail('completeManualTask', 'UNSUPPORTED_CAPABILITY', { params: { ...params, task_id: task.id },
      body: { external_url: origin + '/draft/1' } });
    const cloned = await owner.ok('cloneMcpCredential', { params: { ...params, connection_id: conn.id },
      body: { resource_url: resource } });
    assert.equal(cloned.status, 'active');
    await owner.ok('revokeConnection', { params: { ...params, connection_id: conn.id } });
    assert.equal((await owner.ok('testConnection', { params: { ...params, connection_id: cloned.id } })).status, 'active');
  } finally { await harness.close(); }
});
