import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { StudioError } from '@studio/contracts';
import { z } from 'zod';
import { createSelectedModelSession, type GenerateRequest } from './index.ts';

const connection = '01900000-0000-7000-8000-000000000001';
const selected = { provider: 'openrouter', connection_id: connection, model_id: 'vendor/model:free' };
const schema = z.strictObject({ value: z.string() });
const request: GenerateRequest<string, { value: string }> = {
  role: 'test', prompt_version: 'test-template', input: 'brief',
  output_schema: schema,
  template: () => ({ value: 'template' }),
  model: { prompt_version: 'test-model', build: (input) => ({ system: 'JSON', user: input }),
    schema, finish: (_input, output) => output },
  allowed_modes: ['free_api', 'template'],
};
const ok = (cost: unknown, model = selected.model_id) => new Response(JSON.stringify({
  model, choices: [{ message: { content: '{"value":"model"}' } }], usage: { cost },
}), { status: 200 });
const code = (expected: string) => (error: unknown) => error instanceof StudioError && error.code === expected;
const deps = (mock: typeof fetch) => ({ resolveOpenRouterKey: async () => 'test-only', fetch: mock });

describe('T03.3.1 explicit model selection (mock only)', () => {
  it('resolves only the selected connection and uses one exact model', async () => {
    let calls = 0;
    const session = await createSelectedModelSession(selected, {
      resolveOpenRouterKey: async (id) => { assert.equal(id, connection); return 'test-only'; },
      fetch: async (url, init) => {
        calls++;
        assert.equal(String(url), 'https://openrouter.ai/api/v1/chat/completions');
        assert.equal(JSON.parse(String(init?.body)).model, selected.model_id);
        assert.equal(init?.redirect, 'error');
        return ok(0);
      },
    });
    const output = await session.generate(request);
    assert.equal(output.output.value, 'model');
    assert.equal(output.generator.provider, 'openrouter:vendor/model:free');
    assert.deepEqual(output.fallbacks_fa, []);
    assert.equal(calls, 1);
  });

  it('template is explicit and never resolves a secret or contacts a provider', async () => {
    const session = await createSelectedModelSession({ provider: 'template' }, {
      resolveOpenRouterKey: async () => { throw new Error('unexpected lookup'); },
      fetch: async () => { throw new Error('unexpected network'); },
    });
    assert.equal((await session.generate(request)).output.value, 'template');
  });

  it('invalid/paid/local selections fail before Vault or network', async () => {
    let lookups = 0;
    const d = { resolveOpenRouterKey: async () => { lookups++; return 'test-only'; } };
    for (const bad of [{ ...selected, model_id: 'vendor/paid' }, { ...selected, api_key: 'unexpected' },
      { ...selected, connection_id: 'bad' }, { provider: 'ollama' }, null]) {
      await assert.rejects(createSelectedModelSession(bad, d), code('VALIDATION_FAILED'));
    }
    assert.equal(lookups, 0);
  });

  it('does not silently fall back when rate-limited', async () => {
    let calls = 0;
    const session = await createSelectedModelSession(selected, deps(async () => {
      calls++; return new Response('{}', { status: 429 });
    }));
    await assert.rejects(session.generate(request), code('RATE_LIMITED'));
    assert.equal(calls, 1);
  });

  it('rejects unknown, negative and nonzero cost without retry or fallback', async () => {
    for (const cost of [undefined, null, -1, 0.01, '0']) {
      let calls = 0;
      const session = await createSelectedModelSession(selected, deps(async () => { calls++; return ok(cost); }));
      await assert.rejects(session.generate(request), code('PAYMENT_REQUIRED'));
      assert.equal(calls, 1);
    }
  });

  it('rejects a mismatched model; permits official free router to report its actual model', async () => {
    const missing = await createSelectedModelSession(selected, deps(async () => new Response(JSON.stringify({
      choices: [{ message: { content: '{"value":"model"}' } }], usage: { cost: 0 },
    }), { status: 200 })));
    await assert.rejects(missing.generate(request), code('PROVIDER_UNAVAILABLE'));
    const wrong = await createSelectedModelSession(selected, deps(async () => ok(0, 'vendor/other:free')));
    await assert.rejects(wrong.generate(request), code('PROVIDER_UNAVAILABLE'));
    const router = await createSelectedModelSession({ ...selected, model_id: 'openrouter/free' },
      deps(async () => ok(0, 'vendor/other:free')));
    assert.equal((await router.generate(request)).generator.provider, 'openrouter:vendor/other:free');
  });

  it('redacts Vault failures and rejects absent keys before network', async () => {
    for (const resolveOpenRouterKey of [async () => { throw new Error('private-detail'); }, async () => ' ']) {
      await assert.rejects(createSelectedModelSession(selected, { resolveOpenRouterKey,
        fetch: async () => { throw new Error('unexpected network'); } }),
        (error: unknown) => error instanceof StudioError && error.code === 'AUTH_EXPIRED'
          && !error.message.includes('private-detail') && !error.message_fa.includes('private-detail'));
    }
  });
});
