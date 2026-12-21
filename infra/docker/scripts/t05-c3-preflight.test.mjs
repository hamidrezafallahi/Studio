import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { articleJsonReady, evaluateC3Preflight } from './t05-c3-preflight.mjs';

const connection = '11111111-1111-4111-8111-111111111111';
const workspace = '22222222-2222-4222-8222-222222222222';
const brand = '33333333-3333-4333-8333-333333333333';
const origin = 'https://cms-staging.example.com';
const production = 'https://cms.example.com';
const client = 'studio_brand_client';
const proved = { workerMount: true, vaultRoute: true, egress: true };

const locale = (title) => ({
  title, intro: 'intro', body: 'body text', conclusion: 'end', excerpt: 'ex',
  meta_description: 'desc', meta_keywords: 'kw',
});
const article = JSON.stringify({
  slug: 'staging-acceptance-article',
  translations: { fa: locale('عنوان آزمایشی'), en: null },
});

function baseEnv(overrides = {}) {
  return {
    STUDIO_T05_C3_OWNER_AUTHORIZED: 'read',
    STUDIO_T05_C3_STAGING_ORIGIN: origin,
    STUDIO_T05_C3_PRODUCTION_ORIGINS: production,
    STUDIO_T05_C3_CONNECTION_ID: connection,
    STUDIO_T05_C3_WORKSPACE_ID: workspace,
    STUDIO_T05_C3_BRAND_ID: brand,
    STUDIO_T05_C3_CLIENT_ID: client,
    STUDIO_CONTENT_MCP_ORIGINS: origin,
    STUDIO_CONTENT_MCP_DESTINATIONS: JSON.stringify({
      [connection]: {
        workspace_id: workspace, brand_id: brand, origin, client_id: client,
        resource: origin + '/mcp/service', route: 'public',
      },
    }),
    ...overrides,
  };
}

test('empty environment fails closed and never reports ready', () => {
  const result = evaluateC3Preflight({});
  assert.equal(result.ok, false);
  assert.ok(result.codes.includes('OWNER_AUTHORIZATION_REQUIRED'));
  assert.ok(result.codes.includes('PRODUCTION_DENYLIST_REQUIRED'));
  assert.ok(result.codes.includes('C2_WORKER_MOUNT_UNPROVED'));
});

test('synthetic, private, production and missing-allowlist origins are rejected', () => {
  assert.ok(evaluateC3Preflight(baseEnv({
    STUDIO_T05_C3_STAGING_ORIGIN: 'https://luca-t05.example.invalid',
    STUDIO_CONTENT_MCP_ORIGINS: 'https://luca-t05.example.invalid',
  }), proved).codes.includes('STAGING_ORIGIN_REJECTED'));
  assert.ok(evaluateC3Preflight(baseEnv({
    STUDIO_T05_C3_STAGING_ORIGIN: 'https://127.0.0.1',
    STUDIO_CONTENT_MCP_ORIGINS: 'https://127.0.0.1',
  }), proved).codes.includes('STAGING_ORIGIN_REJECTED'));
  assert.ok(evaluateC3Preflight(baseEnv({
    STUDIO_T05_C3_STAGING_ORIGIN: production,
    STUDIO_CONTENT_MCP_ORIGINS: production,
    STUDIO_CONTENT_MCP_DESTINATIONS: JSON.stringify({
      [connection]: {
        workspace_id: workspace, brand_id: brand, origin: production, client_id: client,
        resource: production + '/mcp/service', route: 'public',
      },
    }),
  }), proved).codes.includes('PRODUCTION_ORIGIN_REJECTED'));
  assert.ok(evaluateC3Preflight(baseEnv({ STUDIO_CONTENT_MCP_ORIGINS: 'https://other.example.com' }), proved)
    .codes.includes('ORIGINS_ALLOWLIST_MISMATCH'));
});

test('read mode still requires remaining C.2 proofs', () => {
  const blocked = evaluateC3Preflight(baseEnv());
  assert.equal(blocked.ok, false);
  assert.deepEqual(blocked.codes, [
    'C2_WORKER_MOUNT_UNPROVED', 'C2_VAULT_ROUTE_UNPROVED', 'C2_EGRESS_UNPROVED',
  ]);
  const ready = evaluateC3Preflight(baseEnv(), proved);
  assert.equal(ready.ok, true);
  assert.equal(ready.mode, 'read');
});

test('publish requires explicit flag, worker authority path and structured article JSON', () => {
  const publishEnv = baseEnv({
    STUDIO_T05_C3_OWNER_AUTHORIZED: 'publish',
    STUDIO_CONTENT_APPROVAL_AUTHORITIES: JSON.stringify({
      [connection]: {
        origin, resource: origin + '/mcp/service', public_origin: origin, client_id: client,
        key_id: 'staging-key-1', private_key_path: '/run/secrets/studio_approval_' + connection + '.pem',
      },
    }),
    STUDIO_T05_C3_ARTICLE_JSON: article,
  });
  assert.ok(evaluateC3Preflight(publishEnv, proved).codes.includes('PUBLISH_AUTHORIZATION_REQUIRED'));
  assert.ok(evaluateC3Preflight({ ...publishEnv, STUDIO_T05_C3_PUBLISH_AUTHORIZED: '1',
    STUDIO_T05_C3_ARTICLE_JSON: 'عنوان: پیش‌نویس قالبی' }, proved).codes.includes('ARTICLE_JSON_REQUIRED'));
  assert.ok(evaluateC3Preflight({ ...publishEnv, STUDIO_T05_C3_PUBLISH_AUTHORIZED: '1',
    STUDIO_CONTENT_APPROVAL_AUTHORITIES: JSON.stringify({
      [connection]: {
        origin, resource: origin + '/mcp/service', public_origin: production, client_id: client,
        key_id: 'staging-key-1', private_key_path: '/tmp/leaked.pem',
      },
    }) }, proved).codes.includes('AUTHORITIES_MISMATCH'));
  const ready = evaluateC3Preflight({ ...publishEnv, STUDIO_T05_C3_PUBLISH_AUTHORIZED: '1' }, proved);
  assert.equal(ready.ok, true);
  assert.equal(ready.mode, 'publish');
});

test('article JSON helper accepts only the MCP contract shape', () => {
  assert.equal(articleJsonReady(article), true);
  assert.equal(articleJsonReady('عنوان: مقاله'), false);
  assert.equal(articleJsonReady(JSON.stringify({ slug: 'Bad_Slug', translations: { fa: locale('t'), en: null } })), false);
});

test('CLI prints codes only and stays blocked without owner staging authorization', () => {
  const script = fileURLToPath(new URL('./t05-c3-preflight.mjs', import.meta.url));
  let output = '';
  try {
    execFileSync(process.execPath, [script], {
      encoding: 'utf8',
      env: { ...process.env, STUDIO_T05_C3_CLIENT_SECRET: 'super-secret-value', STUDIO_CONTENT_MCP_ORIGINS: origin },
    });
    assert.fail('preflight must exit non-zero');
  } catch (error) {
    assert.equal(error.status, 2);
    output = String(error.stdout ?? '') + String(error.stderr ?? '');
  }
  assert.match(output, /T05 C3 PREFLIGHT BLOCKED/);
  assert.match(output, /OWNER_AUTHORIZATION_REQUIRED/);
  assert.doesNotMatch(output, /super-secret-value/);
  assert.doesNotMatch(output, /cms-staging\.example\.com/);
});
