import { lookup } from 'node:dns';
import { request, type RequestOptions } from 'node:https';
import { readFile } from 'node:fs/promises';
import { MCP_METADATA_PATH, MCP_RESOURCE_PATH, articleSiteRoutes, type ArticleSite } from './mcp-profile.ts';
import { BlockList, isIP } from 'node:net';
import type { CmsFetch } from './index.ts';

// Conservative IPv4-only pilot: deny private, loopback, link-local, carrier NAT,
// documentation, benchmarking, multicast and reserved ranges. No IPv6 fallback.
const denied = new BlockList();
for (const [network, bits] of [
  ['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10],
  ['127.0.0.0', 8], ['169.254.0.0', 16], ['172.16.0.0', 12],
  ['192.0.0.0', 24], ['192.0.2.0', 24], ['192.88.99.0', 24],
  ['192.168.0.0', 16], ['198.18.0.0', 15], ['198.51.100.0', 24],
  ['203.0.113.0', 24], ['224.0.0.0', 4], ['240.0.0.0', 4],
] as const) denied.addSubnet(network, bits, 'ipv4');

export const isPublicV4 = (address: string): boolean =>
  isIP(address) === 4 && !denied.check(address, 'ipv4');

const MAX_RESPONSE = 128 * 1024;

// Shared bounded HTTPS request; only the two vetted policies below supply lookup/CA.
function boundedHttps(url: URL, init: RequestInit, connection: Pick<RequestOptions, 'lookup' | 'ca'>): Promise<Response> {
  return new Promise((resolve, reject) => {
  const headers = Object.fromEntries(new Headers(init.headers).entries());
  const body = typeof init.body === 'string' ? init.body : undefined;
  if (body !== undefined) headers['content-length'] = String(Buffer.byteLength(body));
  const req = request(url, {
    method: init.method ?? 'GET', headers, agent: false, family: 4, // Explicit family disables autoSelectFamily; keep the pinned IPv4 lookup.
    rejectUnauthorized: true,
    signal: init.signal ?? undefined,
    ...connection,
  }, res => {
    const chunks: Buffer[] = [];
    let total = 0;
    res.on('data', (chunk: Buffer) => {
      total += chunk.length;
      if (total > MAX_RESPONSE) { res.destroy(new Error('Response limit exceeded')); return; }
      chunks.push(chunk);
    });
    res.on('error', reject);
    res.on('aborted', () => reject(new Error('Response aborted')));
    res.on('end', () => {
      try {
        const responseHeaders = new Headers();
        for (const [name, value] of Object.entries(res.headers)) {
          if (Array.isArray(value)) for (const v of value) responseHeaders.append(name, v);
          else if (value !== undefined) responseHeaders.set(name, value);
        }
        const status = res.statusCode ?? 502;
        resolve(new Response([204, 205, 304].includes(status) ? null : Buffer.concat(chunks).toString('utf8'),
          { status, headers: responseHeaders }));
      } catch (error) { reject(error); }
    });
  });
  req.on('error', reject);
  req.end(body);
  });
}

/** Public transport: same DNS/IP guard, original TLS hostname, no re-resolution. */
export const pinnedHttps: CmsFetch = async (input, init) => {
  const url = new URL(input);
  if (url.protocol !== 'https:' || url.username || url.password || isIP(url.hostname.replace(/^\[|\]$/g, '')))
    throw Error('Invalid HTTPS origin');
  return boundedHttps(url, init, {
    lookup(hostname, _options, callback) {
      lookup(hostname, { family: 4, all: true }, (error, rows) => {
        if (error || !rows.length || rows.some(row => !isPublicV4(row.address))) {
          callback(error ?? Object.assign(new Error('Blocked DNS destination'), { code: 'EACCES' }), '', 4);
          return;
        }
        // No second resolution, even if DNS changes after this call.
        callback(null, rows[0]!.address, 4);
      });
    },
  });
};
const privateNetwork = new BlockList();
for (const [network, bits] of [['10.0.0.0', 8], ['172.16.0.0', 12], ['192.168.0.0', 16]] as const)
  privateNetwork.addSubnet(network, bits, 'ipv4');
export const isFixedPrivateV4 = (address: string): boolean =>
  isIP(address) === 4 && privateNetwork.check(address, 'ipv4');

/** Separate operator-owned fixed MCP route. Construct only after exact
 * deployment binding; never use for arbitrary URLs or general fetch. */
export function fixedMcpHttps(origin: string, address: string, caPath: string, site: ArticleSite = 'luca'): CmsFetch {
  const root = new URL(origin);
  if (root.origin !== origin || root.protocol !== 'https:' || root.username || root.password ||
      isIP(root.hostname.replace(/^\[|\]$/g, '')) || !isFixedPrivateV4(address))
    throw Error('Invalid fixed MCP route');
  const profile = articleSiteRoutes(site);
  const routes = new Map([
    [origin + MCP_METADATA_PATH, 'GET'],
    [origin + profile.metadata, 'GET'],
    [origin + profile.issuer + 'token', 'POST'],
    [origin + MCP_RESOURCE_PATH, 'POST'],
  ]);
  return async (input, init) => {
    if (routes.get(input) !== (init.method ?? 'GET') || init.redirect !== 'error')
      throw Error('Fixed MCP destination denied');
    const headers = new Headers(init.headers);
    for (const name of headers.keys()) {
      if (!['accept','content-type','authorization','mcp-protocol-version','user-agent'].includes(name))
        throw Error('Fixed MCP header denied');
    }
    const token = input === origin + profile.issuer + 'token';
    const rpc = input === origin + MCP_RESOURCE_PATH;
    if ((!rpc && headers.has('authorization')) ||
        (rpc && !headers.get('authorization')?.startsWith('Bearer ')) ||
        (token && headers.get('content-type') !== 'application/x-www-form-urlencoded') ||
        ((rpc || token) && (typeof init.body !== 'string' || Buffer.byteLength(init.body) > 1024 * 1024)) ||
        (!rpc && !token && init.body != null)) throw Error('Fixed MCP request denied');
    // Destination CA is an operator-mounted, public certificate, not a secret.
    const ca = await readFile(caPath);
    if (!ca.length || ca.length > 65536) throw Error('Invalid fixed MCP CA');
    const response = await boundedHttps(new URL(input), { ...init, headers,
      signal: AbortSignal.any([AbortSignal.timeout(10000), ...(init.signal ? [init.signal] : [])]) }, {
      ca,
      lookup(hostname, _options, callback) {
        if (hostname !== root.hostname) {
          callback(Object.assign(new Error('Fixed MCP hostname denied'), { code: 'EACCES' }), '', 4);
          return;
        }
        callback(null, address, 4);
      },
    });
    if (response.status >= 300 && response.status < 400) throw Error('Fixed MCP redirect denied');
    return response;
  };
}
