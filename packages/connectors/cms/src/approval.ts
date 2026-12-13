import { createHash, createPrivateKey, sign, constants } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { isAbsolute } from 'node:path';
import type { ArticlePublishBinding, SignedArticleApproval } from '@studio/contracts';
import { MCP_RESOURCE_PATH, articleSite, articleSiteRoutes, type ArticleSite } from './mcp-profile.ts';
import { readRestrictedApprovalKey, serverApprovalPath } from './deployment-key.ts';

export interface ArticleAuthority {
  origin: string;
  resource?: string;
  article_site?: ArticleSite;
  public_origin: string;
  client_id: string;
  key_id: string;
  private_key_path: string;
}
const id = (v: unknown): v is string => typeof v === 'string' && /^[A-Za-z0-9._:-]{1,128}$/.test(v);
function exactHttpsOrigin(v: unknown): v is string {
  if (typeof v !== 'string') return false;
  try { const u = new URL(v); return u.protocol === 'https:' && u.origin === v && !u.username && !u.password; }
  catch { return false; }
}

/** Deployment-owned map, keyed by immutable connection UUID, not tenant config.
 * API may see metadata; private key file mounted only in worker. */
export function readArticleAuthority(connectionId: string, origin: string, clientId: string, resource?: string): ArticleAuthority | null {
  try {
    const raw = process.env['STUDIO_CONTENT_APPROVAL_AUTHORITIES'];
    if (!raw || raw.length > 65536) return null;
    const map = JSON.parse(raw) as Record<string, unknown>;
    if (!map || !Object.hasOwn(map, connectionId)) return null;
    const row = map[connectionId] as Partial<ArticleAuthority> | null;
    if (!row || row.origin !== origin || row.client_id !== clientId || !exactHttpsOrigin(row.origin) ||
        row.resource !== resource || (resource !== undefined && resource !== origin + MCP_RESOURCE_PATH) ||
        !exactHttpsOrigin(row.public_origin) || !id(row.key_id) || row.key_id.length > 64 ||
        typeof row.private_key_path !== 'string' || !isAbsolute(row.private_key_path) ||
        (process.env['STUDIO_PROFILE'] === 'server' && row.private_key_path !== serverApprovalPath(connectionId))) return null;
    const site = articleSite(row.article_site);
    if (!site || (!resource && site !== 'luca')) return null;
    return { origin: row.origin, ...(site === 'tobe' ? { article_site: site } : {}), ...(resource ? { resource } : {}), public_origin: row.public_origin, client_id: clientId,
      key_id: row.key_id, private_key_path: row.private_key_path };
  } catch { return null; }
}

export function articleOperationKey(connectionId: string, raw: string, kind: 'draft' | 'publish'): string {
  if (raw.length < 8 || raw.length > 128) throw new Error('Invalid operation key');
  return kind + '-' + createHash('sha256').update(JSON.stringify([connectionId, raw])).digest('hex');
}
type ApprovalFields = Omit<SignedArticleApproval, 'signature'>;
export function articleApprovalMessage(b: ArticlePublishBinding, a: ApprovalFields): Buffer {
  if (b.resource && !b.public_url) throw new Error('Missing MCP public destination');
  const values = [b.resource ? 'content-approval-v2' : 'content-approval-v1', b.resource ?? b.origin, b.client_id, b.article_id, b.content_id, b.revision,
    b.intent_id, b.content_hash, b.snapshot_hash, b.draft_key, b.publish_key, b.draft_version,
    a.approval_id, a.approver_id, a.policy_revision, a.issued_at, a.expires_at, a.key_id,
    ...(b.resource ? [b.public_url!] : [])].map(String);
  if (values.some(v => !v || /[\r\n]/.test(v))) throw new Error('Invalid approval binding');
  return Buffer.from(values.join('\n'), 'utf8');
}
export async function signArticleApproval(authority: ArticleAuthority, binding: ArticlePublishBinding,
  approval: { id: string; approver_id: string; policy_revision: number; expires_at: Date }, now: Date | (() => Date)): Promise<SignedArticleApproval | null> {
  if (!id(approval.id) || !id(approval.approver_id) ||
      !Number.isSafeInteger(approval.policy_revision) || approval.policy_revision < 1 ||
      authority.origin !== binding.origin || authority.resource !== binding.resource ||
      (binding.resource !== undefined && binding.resource !== binding.origin + MCP_RESOURCE_PATH) || authority.client_id !== binding.client_id ||
      authority.key_id !== binding.key_id) return null;
  if (binding.resource) {
    const prefix = authority.public_origin + articleSiteRoutes(authority.article_site).article;
    if (!binding.public_url?.startsWith(prefix) || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(binding.public_url.slice(prefix.length)) ||
        binding.public_url.slice(prefix.length).length > 200) return null;
  }
  try {
    const server = process.env['STUDIO_PROFILE'] === 'server';
    if (server && !/^\/run\/secrets\/studio_approval_[0-9a-f-]{36}\.pem$/.test(authority.private_key_path)) return null;
    const pem = server ? await readRestrictedApprovalKey(authority.private_key_path) : await readFile(authority.private_key_path);
    let key: ReturnType<typeof createPrivateKey>;
    try {
      if (pem.length > 16384) return null;
      key = createPrivateKey(pem);
    } finally { pem.fill(0); }
    if (key.asymmetricKeyType !== 'rsa' || (key.asymmetricKeyDetails?.modulusLength ?? 0) < 2048 ||
        (key.asymmetricKeyDetails?.modulusLength ?? 0) > 4096) return null;
    const issued = Math.floor((typeof now === 'function' ? now() : now).getTime() / 1000);
    const expires = Math.min(issued + 90, Math.floor(approval.expires_at.getTime() / 1000));
    if (!Number.isSafeInteger(issued) || !Number.isSafeInteger(expires) || expires <= issued) return null;
    const a: ApprovalFields = { key_id: authority.key_id, approval_id: approval.id, approver_id: approval.approver_id,
      policy_revision: approval.policy_revision, draft_version: binding.draft_version, issued_at: issued, expires_at: expires };
    const signature = sign('sha256', articleApprovalMessage(binding, a),
      { key, padding: constants.RSA_PKCS1_PADDING }).toString('base64');
    return { ...a, signature };
  } catch { return null; } // no secret/path or crypto exception reaches logs
}

/** Non-secret projection of the receipt known before publish dispatch. Fixed order;
 * domain, ownership, keys and resource are checked separately by the connector. */
export function articleReceiptHash(row: Record<string, unknown>): string {
  return createHash('sha256').update(JSON.stringify(['article-receipt-v1', row['id'], row['snapshot_hash'],
    row['draft_version'], row['external_approval_id'], row['url']])).digest('hex');
}
