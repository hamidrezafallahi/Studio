import assert from 'node:assert/strict';
import { it } from 'node:test';
import { randomUUID } from 'node:crypto';
import { mkdtemp, writeFile, chmod, symlink, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { readMcpDestination, readMcpDeployment } from './deployment-destination.ts';
import { fixedMcpHttps, isPublicV4, pinnedHttps } from './v2-transport.ts';
import { readRestrictedApprovalKey, serverApprovalPath } from './deployment-key.ts';

it('server MCP operator grant binds exact connection, tenant, client and resource; private routes remain separate', async () => {
  const connection = { id: randomUUID(), workspace_id: randomUUID(), brand_id: randomUUID() };
  const origin = 'https://content.example.com', client = 'studio-client';
  const base = { workspace_id: connection.workspace_id, brand_id: connection.brand_id,
    origin, client_id: client, resource: origin + '/mcp/service', route: 'public' };
  const env = (row: object) => ({ STUDIO_CONTENT_MCP_DESTINATIONS: JSON.stringify({ [connection.id]: row }) });
  assert.equal(readMcpDestination(connection, origin, client, {}), null);
  assert.equal(readMcpDestination(connection, origin, client, env(base)), pinnedHttps);
  assert.equal(readMcpDeployment(connection, origin, client, env({ ...base, article_site: 'tobe' }))?.site, 'tobe');
  assert.equal(readMcpDeployment(connection, origin, client, env({ ...base, article_site: 'unknown' })), null);
  const tobeRoute = fixedMcpHttps(origin, '172.18.0.5', '/nonexistent/fixture-ca', 'tobe');
  await assert.rejects(tobeRoute(origin + '/api/service-identity/token', { method: 'POST', redirect: 'error' }), /destination denied/);
  await assert.rejects(tobeRoute(origin + '/api/mcp-identity/token', { method: 'POST', redirect: 'error' }), /request denied/);
  for (const c of [{ ...connection, id: randomUUID() }, { ...connection, brand_id: randomUUID() },
    { ...connection, workspace_id: randomUUID() }]) assert.equal(readMcpDestination(c, origin, client, env(base)), null);
  assert.equal(readMcpDestination(connection, origin, 'other-client', env(base)), null);
  assert.equal(readMcpDestination(connection, 'https://other.example.com', client, env(base)), null);
  assert.equal(readMcpDestination(connection, origin, client, env({ ...base, resource: origin + '/mcp' })), null);
  assert.equal(readMcpDestination(connection, origin, client, env({ ...base, extra: true })), null);
  for (const address of ['127.0.0.1','169.254.169.254','100.64.0.1','8.8.8.8','::1']) {
    assert.equal(readMcpDestination(connection, origin, client, env({ ...base, route: 'fixed_private', address })), null);
  }
  assert.equal(isPublicV4('172.18.0.5'), false);
  assert.ok(readMcpDestination(connection, origin, client, env({ ...base, route: 'fixed_private', address: '172.18.0.5' })));
  const route = fixedMcpHttps(origin, '172.18.0.5', '/nonexistent/fixture-ca');
  for (const url of [origin + '/admin', origin + '/mcp/service?extra=1', 'https://other.example.com/mcp/service'])
    await assert.rejects(route(url, { method: 'POST', redirect: 'error' }), /destination denied/);
  await assert.rejects(route(origin + '/mcp/service', { method: 'POST', redirect: 'error',
    headers: { host: 'other.example.com' } }), /header denied/);
  await assert.rejects(route(origin + '/mcp/service', { method: 'POST', redirect: 'error',
    body: '{}' }), /request denied/);
});

it('Linux worker approval key reads only bounded owner-only regular files, never symlinks', { skip: process.platform !== 'linux' }, async () => {
  const dir = await mkdtemp(join(tmpdir(), 'studio-key-custody-')), key = join(dir, 'key.pem');
  try {
    await writeFile(key, 'synthetic-key', { mode: 0o400, flag: 'wx' });
    assert.equal((await readRestrictedApprovalKey(key)).toString(), 'synthetic-key');
    await chmod(key, 0o444);
    await assert.rejects(readRestrictedApprovalKey(key));
    await chmod(key, 0o400);
    const link = join(dir, 'link.pem'); await symlink(key, link);
    await assert.rejects(readRestrictedApprovalKey(link));
    const big = join(dir, 'big.pem'); await writeFile(big, Buffer.alloc(16385), { mode: 0o400, flag: 'wx' });
    await assert.rejects(readRestrictedApprovalKey(big));
    assert.equal(serverApprovalPath('../escape'), null);
    assert.match(serverApprovalPath(randomUUID())!, /^\/run\/secrets\/studio_approval_/);
  } finally { await rm(dir, { recursive: true, force: true }); }
});
