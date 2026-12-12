// Disposable read-only network smoke. Not an application connector transport.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { lookup } from 'node:dns/promises';
import { fixedMcpHttps } from '../../../packages/connectors/cms/src/v2-transport.ts';
import { createSdkContentMcpSession } from '../../../packages/connectors/cms/src/mcp-sdk.ts';
import { isApprovedMcpMetadata, readMcpEnvelope, resourceOnlyMcpFetch } from '../../../packages/connectors/cms/src/mcp-profile.ts';

const origin = 'https://luca-t05.example.invalid:8443';
const resource = origin + '/mcp/service';
const issuer = origin + '/api/service-identity/';
const clientId = 't05_stage_reader';
const signal = AbortSignal.timeout(60000);
const allowed = new Map([
  [origin + '/health', 'GET'],
  [origin + '/.well-known/oauth-protected-resource/mcp/service', 'GET'],
  [origin + '/.well-known/oauth-authorization-server/api/service-identity/', 'GET'],
  [issuer + 'token', 'POST'],
  [resource, 'POST'],
  ['http://api:4310/readyz', 'GET'],
]);
// Synthetic operator fixture resolves the known alias once; actual route never resolves DNS.
let fixed;
const transport = async (url, init = {}) => {
  if (!allowed.has(url) || allowed.get(url) !== (init.method ?? 'GET')) throw Error('Probe destination denied');
  if (url === resource) {
    const rpc = JSON.parse(String(init.body));
    if (rpc.method === 'tools/call' && rpc.params?.name !== 'content_health') throw Error('Probe write denied');
  }
  const request = { ...init, redirect: 'error', signal: AbortSignal.any([signal, AbortSignal.timeout(10000), ...(init.signal ? [init.signal] : [])]) };
  // Readiness and anonymous denial are separate fixture checks.
  if (fixed && url !== origin + '/health' && url !== 'http://api:4310/readyz' &&
      (url !== resource || new Headers(init.headers).has('authorization'))) return fixed(url, request);
  return fetch(url, request);
};
// Only fixed OAuth error codes and numeric HTTP statuses may reach CI logs.
const knownOAuthErrors = new Set(['invalid_request', 'invalid_client', 'invalid_grant',
  'unauthorized_client', 'unsupported_grant_type', 'invalid_scope', 'invalid_target',
  'server_error', 'temporarily_unavailable', 'access_denied']);
const oauthResult = async (label, response) => {
  let payload;
  try { payload = await response.json(); } catch { payload = null; }
  const code = knownOAuthErrors.has(payload?.error) ? payload.error : 'none-or-unrecognized';
  // Print only the fixed-format public OpenIddict documentation identifier.
  const ref = typeof payload?.error_uri === 'string'
    ? /^https:\/\/documentation\.openiddict\.com\/errors\/(ID[0-9]{4})$/.exec(payload.error_uri)?.[1]
    : undefined;
  console.log('T05 OAuth ' + label + ': HTTP ' + response.status + ', code=' + code + ', reference=' + (ref ?? 'none'));
  return { payload, code };
};
const mode = process.argv[2] ?? 'initial';
let stage = 'probe mode', session;
try {
  assert.ok(['initial','rotated','revoked'].includes(mode) && process.argv.length <= 3);
  stage = 'readiness';
  assert.ok((await transport('http://api:4310/readyz')).ok);
  assert.ok((await transport(origin + '/health')).ok);
  stage = 'fixed route setup';
  const rows = await lookup(new URL(origin).hostname, { family: 4, all: true });
  assert.equal(rows.length, 1);
  fixed = fixedMcpHttps(origin, rows[0].address, '/run/secrets/luca_ca');
  stage = 'metadata';
  const metadata = await transport(origin + '/.well-known/oauth-protected-resource/mcp/service');
  const auth = await transport(origin + '/.well-known/oauth-authorization-server/api/service-identity/');
  assert.ok(metadata.ok && auth.ok);
  assert.ok(isApprovedMcpMetadata(resource, await metadata.json(), await auth.json()));
  stage = 'anonymous denial';
  const anonymous = await transport(resource, { method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }) });
  assert.equal(anonymous.status, 401);
  stage = 'OAuth secret mount';
  const oldSecret = (await readFile('/run/secrets/luca_reader', 'utf8')).trim();
  const rotatedSecret = (await readFile('/run/secrets/luca_reader_rotated', 'utf8')).trim();
  assert.match(oldSecret, /^[a-f0-9]{64}$/);
  assert.match(rotatedSecret, /^[a-f0-9]{64}$/);
  assert.notEqual(oldSecret, rotatedSecret);
  const token = (scope, secret) => transport(issuer + 'token', { method: 'POST', headers: {'content-type':'application/x-www-form-urlencoded'},
    body: new URLSearchParams({ grant_type: 'client_credentials', client_id: clientId, client_secret: secret, scope, resource }).toString() });
  const deniedCredential = async (label, secret, codes) => {
    const response = await token('articles.read', secret);
    const { payload, code } = await oauthResult(label, response);
    assert.ok([400,401,403].includes(response.status) && codes.includes(code));
    assert.ok(payload && !payload.access_token && !payload.refresh_token);
  };
  if (mode === 'revoked') {
    stage = 'OAuth revoked credentials';
    const codes = ['invalid_client','unauthorized_client','invalid_request'];
    await deniedCredential('revoked original', oldSecret, codes);
    await deniedCredential('revoked rotated', rotatedSecret, codes);
    console.log('T05 OAuth REVOKED PASS: both credentials denied');
  } else {
  const secret = mode === 'rotated' ? rotatedSecret : oldSecret;
  stage = 'OAuth reader exchange';
  const response = await token('articles.read', secret);
  const { payload: authResult } = await oauthResult('reader', response);
  assert.equal(response.status, 200);
  stage = 'OAuth reader token shape';
  assert.ok(authResult && typeof authResult.access_token === 'string' && authResult.access_token.length > 0 && !authResult.refresh_token);
  if (mode === 'rotated') {
    stage = 'OAuth old credential after rotation';
    await deniedCredential('rotated original', oldSecret, ['invalid_client']);
  }
  stage = 'OAuth excess scope denial';
  const denied = await token('articles.read articles.publish', secret);
  const { payload: denial, code } = await oauthResult('excess scope', denied);
  assert.ok([400, 403].includes(denied.status) && ['invalid_scope', 'invalid_request', 'unauthorized_client'].includes(code));
  assert.ok(denial && !denial.access_token && !denial.refresh_token);
  stage = 'SDK discovery';
  session = await createSdkContentMcpSession({ resource, signal,
    fetch: resourceOnlyMcpFetch(resource, authResult.access_token, transport, signal) });
  assert.deepEqual([...(await session.listTools())].sort(), ['content_health', 'get_operation_status']);
  stage = 'content_health';
  const envelope = readMcpEnvelope(await session.callTool('content_health', {}), clientId, resource);
  assert.ok(envelope && envelope.status === 200 && envelope.payload.ok === true &&
    envelope.payload.protocol === 'content-article-v2' && envelope.payload.publish_enabled === false);
  assert.deepEqual(envelope.payload.scopes, ['articles.read']);
  console.log('T05 DOCKER READ-ONLY PASS: Studio readiness, Luca fixed-route TLS, metadata, anonymous denial, scope denial, SDK discovery, ledger health; no writes');
  if (mode === 'rotated') console.log('T05 OAuth ROTATED PASS: original credential denied, replacement read-only');
  }
} catch {
  console.error('T05 Docker probe failed at ' + stage);
  process.exitCode = 1;
} finally {
  if (session) await session.close().catch(() => { process.exitCode = 1; });
}
