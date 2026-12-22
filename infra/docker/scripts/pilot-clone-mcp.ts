/** Local operator pilot. Calls the same service as the owner route and never
 * prints or copies credential material. The product UI uses the API route. */
import { randomUUID } from 'node:crypto';
import { loadRuntimeConfig, resolveDatabaseUrls } from '@studio/config';
import { createStudioFromConfig } from '@studio/orchestration';
import { createLogger } from '@studio/security';

const readUuid = (name: string): string => {
  const value = process.env[name] ?? '';
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value))
    throw Error(`Missing or invalid ${name}`);
  return value;
};
const config = loadRuntimeConfig();
const studio = createStudioFromConfig({ config, databaseUrl: resolveDatabaseUrls(config).app,
  logger: createLogger({ service: 'mcp-pilot', level: 'error' }) });
try {
  await studio.ready();
  const call = { workspace_id: readUuid('STUDIO_PILOT_WORKSPACE_ID'), brand_id: readUuid('STUDIO_PILOT_BRAND_ID'),
    trace_id: randomUUID(), actor: { type: 'user' as const, id: readUuid('STUDIO_PILOT_OWNER_ID'), role: 'owner' as const } };
  if (process.env['STUDIO_PILOT_INSPECT_ID']) {
    const description = await studio.connections.describeMcpTools(call, readUuid('STUDIO_PILOT_INSPECT_ID'));
    console.log(JSON.stringify({ schema_hash: description.schema_hash,
      items: description.items.map(item => ({ name: item.name, article_fields: item.article_fields,
        output_fields: item.output_fields, input_schema: item.input_schema, output_schema: item.output_schema })) }));
  } else {
  const sourceId = readUuid('STUDIO_PILOT_SOURCE_CONNECTION_ID');
  const resource = process.env['STUDIO_PILOT_MCP_RESOURCE'] ?? '';
  const row = await studio.connections.cloneMcpCredential(call, sourceId, resource,
    process.env['STUDIO_PILOT_MCP_SCOPE']);
  if (row.status === 'active' && process.env['STUDIO_PILOT_REVOKE_FAILED_ID']) {
    const failedId = readUuid('STUDIO_PILOT_REVOKE_FAILED_ID');
    if (failedId === row.id || failedId === sourceId) throw Error('Refusing to revoke source or new connection');
    const failed = await studio.connections.list(call);
    if (!failed.some(item => item.id === failedId && item.protocol === 'mcp-generic-v1' && item.status !== 'revoked'))
      throw Error('Only an earlier generic pilot connection may be revoked');
    await studio.connections.revoke(call, failedId);
  }
  console.log(JSON.stringify({ id: row.id, status: row.status, protocol: row.protocol,
    capabilities: row.capabilities.map(c => ({ action: c.action, status: c.status, reason_code: c.reason_code })) }));
  }
} finally { await studio.close(); }
