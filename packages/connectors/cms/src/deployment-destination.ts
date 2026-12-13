import { assertPublicHttpsUrl, isTestOnlyHostname } from '@studio/security';
import { isIP } from 'node:net';
import { MCP_RESOURCE_PATH, articleSite, type ArticleSite } from './mcp-profile.ts';
import { fixedMcpHttps, isFixedPrivateV4, pinnedHttps } from './v2-transport.ts';
import type { CmsFetch } from './index.ts';

export const deploymentUuid = (v: string): boolean => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
type Connection = { id: string; workspace_id: string; brand_id: string };
type Row = Record<string, unknown>;
const object = (v: unknown): Row | null => v !== null && typeof v === 'object' && !Array.isArray(v) ? v as Row : null;

/** Server operator policy, never tenant configuration. Missing/mismatched
 * binding grants nothing; the existing origin allowlist still applies. */
export function readMcpDeployment(connection: Connection, origin: string, clientId: string,
  env: NodeJS.ProcessEnv = process.env): { transport: CmsFetch; site: ArticleSite } | null {
  try {
    if (![connection.id, connection.workspace_id, connection.brand_id].every(deploymentUuid)) return null;
    const url = assertPublicHttpsUrl(origin);
    if (url.origin !== origin || isTestOnlyHostname(url.hostname) || isIP(url.hostname.replace(/^\[|\]$/g, ''))) return null;
    const raw = env['STUDIO_CONTENT_MCP_DESTINATIONS'];
    if (!raw || raw.length > 65536) return null;
    const map = object(JSON.parse(raw));
    if (!map || !Object.hasOwn(map, connection.id)) return null;
    const row = object(map[connection.id]);
    if (!row || row['workspace_id'] !== connection.workspace_id || row['brand_id'] !== connection.brand_id ||
        row['origin'] !== origin || row['client_id'] !== clientId || row['resource'] !== origin + MCP_RESOURCE_PATH)
      return null;
    const site = articleSite(row['article_site']);
    if (!site) return null;
    const common = ['workspace_id','brand_id','origin','client_id','resource','route',
      ...(Object.hasOwn(row,'article_site') ? ['article_site'] : [])];
    const exact = (keys: string[]) => Object.keys(row).length === keys.length && keys.every(k => Object.hasOwn(row,k));
    if (row['route'] === 'public' && exact(common)) return { transport: pinnedHttps, site };
    if (row['route'] !== 'fixed_private' || !exact([...common,'address']) ||
        typeof row['address'] !== 'string' || !isFixedPrivateV4(row['address'])) return null;
    return { transport: fixedMcpHttps(origin, row['address'], '/run/secrets/studio_mcp_ca_' + connection.id + '.pem', site), site };
  } catch { return null; }
}

export function readMcpDestination(connection: Connection, origin: string, clientId: string,
  env: NodeJS.ProcessEnv = process.env): CmsFetch | null {
  return readMcpDeployment(connection, origin, clientId, env)?.transport ?? null;
}
