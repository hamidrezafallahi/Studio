// Fail-closed T05.2C.3 operator preflight. Prints codes only; never secrets or URLs.
import { isIP } from 'node:net';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const KEY_ID = /^[A-Za-z0-9._:-]{1,64}$/;
const CLIENT = /^[A-Za-z0-9._:-]{1,128}$/;
const RESOURCE_PATH = '/mcp/service';
const LOCALE_FIELDS = {
  title: 200, intro: 1000, body: 60000, conclusion: 2000, excerpt: 160,
  meta_description: 160, meta_keywords: 250,
};
const BLOCKED_HOSTS = new Set(['localhost', 'localhost.localdomain', 'metadata.google.internal']);

const object = (value) => value !== null && typeof value === 'object' && !Array.isArray(value) ? value : null;

function parseJson(raw, max = 65536) {
  if (typeof raw !== 'string' || raw.length === 0 || raw.length > max) return null;
  try { return JSON.parse(raw); } catch { return null; }
}

function exactHttpsOrigin(raw) {
  if (typeof raw !== 'string') return null;
  try {
    const url = new URL(raw);
    if (url.protocol !== 'https:' || url.origin !== raw || url.username || url.password) return null;
    return url;
  } catch { return null; }
}

function hostOf(url) {
  return url.hostname.replace(/^\[|\]$/g, '').toLowerCase();
}

function isTestOnlyHostname(hostname) {
  const host = hostname.toLowerCase();
  return host.endsWith('.invalid') || host.endsWith('.test');
}

function isPrivateOrLocalIPv4(host) {
  const match = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(host);
  if (!match) return false;
  const parts = match.slice(1).map(Number);
  if (parts.some((n) => n > 255)) return false;
  const [a, b] = parts;
  if (a === 0 || a === 10 || a === 127) return true;
  if (a === 169 && b === 254) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  if (a === 100 && b >= 64 && b <= 127) return true;
  return false;
}

function isBlockedIPv6(host) {
  const h = host.replace(/^\[|\]$/g, '').toLowerCase();
  if (h === '::1' || h === '::') return true;
  if (h.startsWith('fc') || h.startsWith('fd') || h.startsWith('fe80:')) return true;
  if (h.startsWith('::ffff:')) return isPrivateOrLocalIPv4(h.slice('::ffff:'.length));
  return false;
}

function rejectedPublicHost(url) {
  const host = hostOf(url);
  if (!host) return true;
  if (BLOCKED_HOSTS.has(host) || host.endsWith('.local') || host.endsWith('.localhost')) return true;
  if (isTestOnlyHostname(host) || isIP(host) || isPrivateOrLocalIPv4(host) || isBlockedIPv6(host)) return true;
  return false;
}

function localeReady(value) {
  const row = object(value);
  if (!row) return false;
  const keys = Object.keys(row);
  if (keys.length !== Object.keys(LOCALE_FIELDS).length) return false;
  for (const [name, max] of Object.entries(LOCALE_FIELDS)) {
    const field = row[name];
    if (typeof field !== 'string' || field.length > max) return false;
  }
  return Boolean(String(row.title).trim() && String(row.body).trim());
}

/** True only for the exact MCP article JSON the worker will publish. */
export function articleJsonReady(text) {
  if (typeof text !== 'string' || text.length === 0 || text.length > 256000) return false;
  const row = object(parseJson(text, 256000));
  if (!row || Object.keys(row).length !== 2 || typeof row.slug !== 'string' ||
      row.slug.length > 200 || !SLUG.test(row.slug)) return false;
  const translations = object(row.translations);
  if (!translations || Object.keys(translations).some((key) => key !== 'fa' && key !== 'en')) return false;
  if (!Object.hasOwn(translations, 'fa') || !Object.hasOwn(translations, 'en')) return false;
  if (!localeReady(translations.fa)) return false;
  return translations.en == null || localeReady(translations.en);
}

function destinationReady(env, connectionId, workspaceId, brandId, origin, clientId) {
  const map = object(parseJson(env.STUDIO_CONTENT_MCP_DESTINATIONS));
  if (!map || !Object.hasOwn(map, connectionId)) return false;
  const row = object(map[connectionId]);
  if (!row || row.workspace_id !== workspaceId || row.brand_id !== brandId ||
      row.origin !== origin || row.client_id !== clientId || row.resource !== origin + RESOURCE_PATH)
    return false;
  const site = row.article_site === undefined || row.article_site === 'luca' ? 'luca'
    : row.article_site === 'tobe' ? 'tobe' : null;
  if (!site) return false;
  const common = ['workspace_id', 'brand_id', 'origin', 'client_id', 'resource', 'route',
    ...(Object.hasOwn(row, 'article_site') ? ['article_site'] : [])];
  const exact = (keys) => Object.keys(row).length === keys.length && keys.every((key) => Object.hasOwn(row, key));
  if (row.route === 'public' && exact(common)) return true;
  if (row.route !== 'fixed_private' || !exact([...common, 'address']) || typeof row.address !== 'string') return false;
  return /^172\.(1[6-9]|2\d|3[0-1])\.\d{1,3}\.\d{1,3}$/.test(row.address) ||
    /^10\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(row.address) ||
    /^192\.168\.\d{1,3}\.\d{1,3}$/.test(row.address);
}

function authorityReady(env, connectionId, origin, clientId, production) {
  const map = object(parseJson(env.STUDIO_CONTENT_APPROVAL_AUTHORITIES));
  if (!map || !Object.hasOwn(map, connectionId)) return false;
  const row = object(map[connectionId]);
  if (!row || row.origin !== origin || row.client_id !== clientId ||
      row.resource !== origin + RESOURCE_PATH || !KEY_ID.test(String(row.key_id ?? '')) ||
      row.private_key_path !== '/run/secrets/studio_approval_' + connectionId + '.pem')
    return false;
  const publicOrigin = exactHttpsOrigin(row.public_origin);
  if (!publicOrigin || rejectedPublicHost(publicOrigin) || production.includes(row.public_origin)) return false;
  const site = row.article_site === undefined || row.article_site === 'luca' ? 'luca'
    : row.article_site === 'tobe' ? 'tobe' : null;
  return Boolean(site);
}

/**
 * Evaluate owner staging readiness. `proofs` is injected only by tests;
 * the CLI never treats missing C.2 evidence as passed.
 */
export function evaluateC3Preflight(env = {}, proofs = {}) {
  const codes = [];
  const add = (code) => { if (!codes.includes(code)) codes.push(code); };

  const mode = env.STUDIO_T05_C3_OWNER_AUTHORIZED;
  if (mode !== 'read' && mode !== 'publish') add('OWNER_AUTHORIZATION_REQUIRED');
  if (mode === 'publish' && env.STUDIO_T05_C3_PUBLISH_AUTHORIZED !== '1') add('PUBLISH_AUTHORIZATION_REQUIRED');

  const productionRaw = env.STUDIO_T05_C3_PRODUCTION_ORIGINS;
  if (typeof productionRaw !== 'string' || !productionRaw.trim()) add('PRODUCTION_DENYLIST_REQUIRED');
  const production = String(productionRaw ?? '').split(',').map((item) => item.trim()).filter(Boolean);
  for (const item of production) {
    if (!exactHttpsOrigin(item)) add('PRODUCTION_DENYLIST_REQUIRED');
  }

  const origin = env.STUDIO_T05_C3_STAGING_ORIGIN;
  const staging = exactHttpsOrigin(origin);
  if (!origin) add('STAGING_ORIGIN_REQUIRED');
  else if (!staging || rejectedPublicHost(staging)) add('STAGING_ORIGIN_REJECTED');
  else if (production.includes(origin)) add('PRODUCTION_ORIGIN_REJECTED');

  const connectionId = env.STUDIO_T05_C3_CONNECTION_ID;
  const workspaceId = env.STUDIO_T05_C3_WORKSPACE_ID;
  const brandId = env.STUDIO_T05_C3_BRAND_ID;
  const clientId = env.STUDIO_T05_C3_CLIENT_ID;
  if (![connectionId, workspaceId, brandId].every((value) => typeof value === 'string' && UUID.test(value)) ||
      typeof clientId !== 'string' || !CLIENT.test(clientId))
    add('CONNECTION_BINDING_REQUIRED');

  const origins = String(env.STUDIO_CONTENT_MCP_ORIGINS ?? '').split(',').map((item) => item.trim()).filter(Boolean);
  if (staging && !origins.includes(origin)) add('ORIGINS_ALLOWLIST_MISMATCH');

  if (UUID.test(String(connectionId ?? '')) && staging && typeof clientId === 'string' &&
      !destinationReady(env, connectionId, workspaceId, brandId, origin, clientId))
    add('DESTINATIONS_MISMATCH');

  if (mode === 'publish') {
    if (UUID.test(String(connectionId ?? '')) && staging && typeof clientId === 'string' &&
        !authorityReady(env, connectionId, origin, clientId, production))
      add('AUTHORITIES_MISMATCH');
    if (!articleJsonReady(env.STUDIO_T05_C3_ARTICLE_JSON)) add('ARTICLE_JSON_REQUIRED');
  }

  if (proofs.workerMount !== true) add('C2_WORKER_MOUNT_UNPROVED');
  if (proofs.vaultRoute !== true) add('C2_VAULT_ROUTE_UNPROVED');
  if (proofs.egress !== true) add('C2_EGRESS_UNPROVED');

  return {
    ok: codes.length === 0,
    mode: mode === 'publish' || mode === 'read' ? mode : 'none',
    codes,
  };
}

function invokedDirectly() {
  const entry = process.argv[1];
  if (!entry) return false;
  return import.meta.url === pathToFileURL(resolve(entry)).href;
}

if (invokedDirectly()) {
  const result = evaluateC3Preflight(process.env);
  if (process.platform !== 'linux') result.codes.push('LINUX_DOCKER_HOST_REQUIRED');
  if (result.ok && process.platform === 'linux') {
    console.log(result.mode === 'publish' ? 'T05 C3 PREFLIGHT READY FOR OWNER PUBLISH' : 'T05 C3 PREFLIGHT READY FOR OWNER READ');
    process.exit(0);
  }
  console.log('T05 C3 PREFLIGHT BLOCKED');
  for (const code of result.codes) console.log(code);
  process.exit(2);
}
