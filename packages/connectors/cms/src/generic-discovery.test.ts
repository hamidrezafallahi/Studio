import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { articleInputFields, articleOutputFields, inspectMcpTools, interpretStatusReceipt, operationKeyPrefix, prepareMappedDraftRequest, renderMappedArticleDraft, suggestArticleFieldRole, suggestArticleTools, validPublishInputMapping, validStatusMapping } from './generic-discovery.ts';

describe('generic MCP discovery', () => {
  it('extracts only a literal anchored operation key prefix', () => {
    const tool = { name: 'create_article_draft', description: null, output_schema: null, input_schema: { properties: { request: { properties: {
      idempotency_key: { pattern: '^draft-[A-Za-z0-9._:-]+$' },
    } } } } };
    assert.equal(operationKeyPrefix(tool, 'request.idempotency_key'), 'draft-');
    assert.equal(operationKeyPrefix(tool, 'request.missing'), null);
    assert.equal(operationKeyPrefix({ ...tool, input_schema: { properties: { key: { pattern: '[a-z]+' } } } }, 'key'), null);
  });
  it('returns bounded schemas without assigning article semantics', () => {
    assert.deepEqual(inspectMcpTools([{ name: 'submit_post', inputSchema: { type: 'object', properties: { title: { type: 'string' } } } }]),
      [{ name: 'submit_post', description: null, input_schema: { type: 'object', properties: { title: { type: 'string' } } }, output_schema: null }]);
  });
  it('rejects duplicate tools and external schema references', () => {
    assert.throws(() => inspectMcpTools([{ name: 'x', inputSchema: {} }, { name: 'x', inputSchema: {} }]));
    assert.throws(() => inspectMcpTools([{ name: 'x', inputSchema: { $ref: 'https://example.com/schema' } }]));
  });
  it('marks inferred mappings as review required', () => {
    const tools = inspectMcpTools([{ name: 'create_article_draft', inputSchema: { type: 'object', properties: { request: { properties: { input: {}, idempotency_key: {} } } } } }]);
    assert.deepEqual(suggestArticleTools(tools), [{ tool_name: 'create_article_draft', operation: 'create_draft', fields: ['input', 'idempotency_key'], requires_review: true }]);
    assert.equal(suggestArticleTools(inspectMcpTools([{ name: 'do_it', inputSchema: {} }]))[0]?.operation, 'unknown');
  });
  it('extracts required article fields through local references', () => {
    const [tool] = inspectMcpTools([{ name: 'create_article_draft', inputSchema: {
      type: 'object', required: ['request'], properties: { request: { $ref: '#/$defs/request' } },
      $defs: { request: { type: 'object', required: ['input'], properties: { input: {
        type: 'object', required: ['title', 'body'], properties: {
          title: { type: 'string', minLength: 2, maxLength: 150 }, body: { type: 'string' },
          excerpt: { type: 'string' },
        },
      } } } },
    } }]);
    assert.deepEqual(articleInputFields(tool!), [
      { path: 'request.input.title', type: 'string', required: true, min_length: 2, max_length: 150 },
      { path: 'request.input.body', type: 'string', required: true, min_length: null, max_length: null },
      { path: 'request.input.excerpt', type: 'string', required: false, min_length: null, max_length: null },
    ]);
  });
  it('renders mapped article JSON and reports unmapped required fields', () => {
    const rendered = renderMappedArticleDraft({
      fields: [
        { path: 'request.input.title', type: 'string', required: true, min_length: 2, max_length: 80 },
        { path: 'request.input.body', type: 'string', required: true, min_length: null, max_length: null },
        { path: 'request.input.status', type: 'string', required: true, min_length: null, max_length: null },
      ],
      field_roles: { 'request.input.title': 'title', 'request.input.body': 'body', 'request.input.status': 'unmapped' },
    }, { title: 'آزمون', text: 'متن مقاله', slug: 'studio-test' });
    assert.deepEqual(JSON.parse(rendered.text), { request: { input: { title: 'آزمون', body: 'متن مقاله' } } });
    assert.deepEqual(rendered.issues, ['request.input.status: no content mapping']);
  });
  it('does not propose a Persian draft as an English translation', () => {
    assert.equal(suggestArticleFieldRole('request.input.translations.en.body'), 'unmapped');
  });
  it('leaves the operation key out of generated content and inserts the stable intent key later', () => {
    const mapping = { fields: [
      { path: 'request.input.title', type: 'string', required: true, min_length: null, max_length: null },
      { path: 'request.idempotency_key', type: 'string', required: true, min_length: null, max_length: null },
    ], field_roles: { 'request.input.title': 'title', 'request.idempotency_key': 'operation_key' } as const };
    const rendered = renderMappedArticleDraft(mapping, { title: 'مقاله', text: 'متن', slug: 'example' });
    assert.deepEqual(rendered.issues, []);
    assert.deepEqual(JSON.parse(rendered.text), { request: { input: { title: 'مقاله' } } });
    const operation = { providerKey: 'intent-12345678', contentId: 'content-1', revision: 1,
      intentId: 'intent-1', contentHash: 'a'.repeat(64) };
    assert.deepEqual(prepareMappedDraftRequest(mapping, rendered.text, operation),
      { request: { input: { title: 'مقاله' }, idempotency_key: 'intent-12345678' } });
    assert.throws(() => prepareMappedDraftRequest(mapping, '{"request":{"idempotency_key":"override","input":{"title":"x"}}}', operation));
  });
  it('uses schema constants and binds system article fields from the intent', () => {
    const tool = inspectMcpTools([{ name: 'create_article_draft', inputSchema: { type: 'object',
      required: ['request'], properties: { request: { type: 'object', required: ['input', 'idempotency_key'], properties: {
        idempotency_key: { type: 'string' }, input: { type: 'object',
          required: ['protocol', 'status', 'title', 'content_id', 'revision', 'intent_id', 'content_hash'], properties: {
            protocol: { type: ['string', 'null'], const: 'content-article-v2' },
            status: { type: ['string', 'null'], const: 'draft' }, title: { type: 'string' },
            content_id: { type: 'string' }, revision: { type: 'integer' },
            intent_id: { type: 'string' }, content_hash: { type: 'string' },
          } },
      } } } } }])[0]!;
    const fields = articleInputFields(tool);
    assert.equal(fields.find(field => field.path === 'request.input.status')?.constant, 'draft');
    const field_roles = Object.fromEntries(fields.map(field => [field.path, suggestArticleFieldRole(field.path)]));
    const rendered = renderMappedArticleDraft({ fields, field_roles }, { title: 'مقاله', text: 'بدنه', slug: 'article' });
    assert.deepEqual(rendered.issues, []);
    assert.deepEqual(JSON.parse(rendered.text), { request: { input: {
      protocol: 'content-article-v2', status: 'draft', title: 'مقاله',
    } } });
    assert.deepEqual(prepareMappedDraftRequest({ fields, field_roles }, rendered.text, {
      providerKey: 'draft-12345678', contentId: 'content-1', revision: 3,
      intentId: 'intent-1', contentHash: 'a'.repeat(64),
    }), { request: { idempotency_key: 'draft-12345678', input: {
      protocol: 'content-article-v2', status: 'draft', title: 'مقاله', content_id: 'content-1',
      revision: 3, intent_id: 'intent-1', content_hash: 'a'.repeat(64),
    } } });
  });
  it('lists only advertised output fields for receipt review', () => {
    const [tool] = inspectMcpTools([{ name: 'publish_article', inputSchema: { type: 'object' },
      outputSchema: { type: 'object', properties: { result: { type: 'object', required: ['id', 'url'],
        properties: { id: { type: 'string' }, url: { type: 'string' }, status: { type: 'boolean' } } } } } }]);
    assert.deepEqual(articleOutputFields(tool!), [
      { path: 'result.id', type: 'string', required: false, min_length: null, max_length: null },
      { path: 'result.url', type: 'string', required: false, min_length: null, max_length: null },
      { path: 'result.status', type: 'boolean', required: false, min_length: null, max_length: null },
    ]);
    assert.deepEqual(articleOutputFields({ ...tool!, output_schema: null }), []);
  });
  it('requires every publish input to be bound to a supported value', () => {
    const fields = [
      { path: 'request.draft_id', type: 'string', required: true, min_length: null, max_length: null },
      { path: 'request.idempotency_key', type: 'string', required: true, min_length: null, max_length: null },
      { path: 'request.force', type: 'boolean', required: false, min_length: null, max_length: null },
    ];
    assert.equal(validPublishInputMapping(fields, { draft_id: 'request.draft_id', idempotency_key: 'request.idempotency_key' }), true);
    assert.equal(validPublishInputMapping(fields, { draft_id: 'request.draft_id' }), false);
    assert.equal(validPublishInputMapping(fields, { draft_id: 'request.force', idempotency_key: 'request.idempotency_key' }), false);
    assert.equal(validPublishInputMapping(fields, { draft_id: 'request.draft_id', idempotency_key: 'request.draft_id' }), false);
  });
  it('requires a complete status lookup shape', () => {
    const [tool] = inspectMcpTools([{ name: 'get_operation_status', inputSchema: { type: 'object',
      required: ['key'], properties: { key: { type: 'string' }, extra: { type: 'string' } } },
      outputSchema: { type: 'object', properties: { state: { type: 'string' }, id: { type: 'string' },
        url: { type: 'string' }, retry: { type: 'boolean' } } } }]);
    const selected = { input_key: 'key', status: 'state', external_id: 'id', external_url: 'url' };
    assert.equal(validStatusMapping(tool!, selected), true);
    assert.equal(validStatusMapping(tool!, { ...selected, status: 'retry' }), false);
    assert.equal(validStatusMapping(tool!, { ...selected, external_url: 'id' }), false);
    assert.equal(validStatusMapping(tool!, { ...selected, input_key: 'extra' }), false);
  });
  it('accepts only an exact successful receipt on the expected site', () => {
    const mapping = { status: 'result.state', external_id: 'result.id', external_url: 'result.url', success_value: 'published' };
    const value = { result: { state: 'published', id: '42', url: 'https://example.com/fa/article/42' } };
    assert.deepEqual(interpretStatusReceipt(value, mapping, 'https://example.com'),
      { status: 'succeeded', external_id: '42', external_url: 'https://example.com/fa/article/42' });
    assert.deepEqual(interpretStatusReceipt({ result: { ...value.result, state: 'missing' } }, mapping, 'https://example.com'),
      { status: 'unknown' });
    assert.deepEqual(interpretStatusReceipt({ result: { ...value.result, url: 'https://other.com/42' } }, mapping, 'https://example.com'),
      { status: 'unknown' });
    assert.deepEqual(interpretStatusReceipt({ result: { ...value.result, id: '' } }, mapping, 'https://example.com'),
      { status: 'unknown' });
  });
});
