import { lookup } from 'node:dns';
import { request } from 'node:https';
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

/** DNS validation is the lookup actually used by the socket, not a separate
 * preflight that fetch could re-resolve. HTTPS still validates the original host.
 * No connection pooling, redirects, IPv6 or proxy fallback. */
export const pinnedHttps: CmsFetch = (input, init) => new Promise((resolve, reject) => {
  const url = new URL(input);
  if (url.protocol !== 'https:' || url.username || url.password || isIP(url.hostname.replace(/^\[|\]$/g, ''))) {
    reject(new Error('Invalid HTTPS origin')); return;
  }
  const headers = Object.fromEntries(new Headers(init.headers).entries());
  const body = typeof init.body === 'string' ? init.body : undefined;
  if (body !== undefined) headers['content-length'] = String(Buffer.byteLength(body));
  const req = request(url, {
    method: init.method ?? 'GET', headers, agent: false, family: 4, autoSelectFamily: false,
    rejectUnauthorized: true,
    signal: init.signal ?? undefined,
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
