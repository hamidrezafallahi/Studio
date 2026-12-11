// Inner manifest only; caller must use a private, quiesced workspace.
import { createHash } from 'node:crypto';
import { lstat, open } from 'node:fs/promises';
import { join } from 'node:path';

const names = ['database.dump', 'assets.tar'];
const exact = (v, keys) => v !== null && typeof v === 'object' && !Array.isArray(v)
  && Object.keys(v).length === keys.length && keys.every(k => Object.hasOwn(v, k));
function validateMetadata(m) {
  if (!exact(m, ['created_at','source_commit','schema_version','postgres_major','consistency'])
    || typeof m.created_at !== 'string' || !Number.isFinite(Date.parse(m.created_at))
    || new Date(m.created_at).toISOString() !== m.created_at
    || typeof m.source_commit !== 'string' || !/^[a-f0-9]{40}$/.test(m.source_commit)
    || typeof m.schema_version !== 'string' || !/^\d{4}$/.test(m.schema_version)
    || m.postgres_major !== 18 || m.consistency !== 'quiesced') throw new Error('Invalid backup metadata');
}
async function fingerprint(dir, name) {
  const path = join(dir, name);
  const before = await lstat(path, { bigint: true });
  if (!before.isFile() || before.nlink !== 1n || before.size <= 0n) throw new Error('Invalid backup payload');
  const fd = await open(path, 'r');
  try {
    const stat = await fd.stat({ bigint: true });
    if (!stat.isFile() || stat.nlink !== 1n || stat.dev !== before.dev || stat.ino !== before.ino)
      throw new Error('Backup payload changed');
    const hash = createHash('sha256');
    let bytes = 0n;
    for await (const chunk of fd.createReadStream({ autoClose: false })) {
      bytes += BigInt(chunk.length);
      hash.update(chunk);
    }
    const after = await fd.stat({ bigint: true });
    const final = await lstat(path, { bigint: true });
    if (bytes !== stat.size || after.size !== stat.size || after.mtimeNs !== stat.mtimeNs
      || after.ctimeNs !== stat.ctimeNs || !final.isFile() || final.dev !== stat.dev
      || final.ino !== stat.ino || final.nlink !== 1n) throw new Error('Backup payload changed');
    return { name, bytes: bytes.toString(), sha256: hash.digest('hex') };
  } finally { await fd.close(); }
}
export function validateManifest(m) {
  if (!exact(m, ['format_version','metadata','files']) || m.format_version !== 1
    || !Array.isArray(m.files) || m.files.length !== names.length) throw new Error('Invalid backup manifest');
  validateMetadata(m.metadata);
  for (const [i, f] of m.files.entries()) {
    if (!exact(f,['name','bytes','sha256']) || f.name !== names[i]
      || typeof f.bytes !== 'string' || !/^[1-9][0-9]{0,19}$/.test(f.bytes)
      || typeof f.sha256 !== 'string' || !/^[a-f0-9]{64}$/.test(f.sha256))
      throw new Error('Invalid backup manifest payload entry');
  }
}
export async function createManifest(dir, metadata) {
  validateMetadata(metadata);
  const files = [];
  for (const name of names) files.push(await fingerprint(dir, name));
  const m = { format_version: 1, metadata: { ...metadata }, files };
  validateManifest(m);
  return m;
}
// Integrity, not authenticity. Use only after authenticated decryption.
export async function verifyManifest(dir, m, expected) {
  validateManifest(m);
  if (!exact(expected,['source_commit','schema_version'])
    || m.metadata.source_commit !== expected.source_commit
    || m.metadata.schema_version !== expected.schema_version) throw new Error('Unexpected backup revision or schema');
  for (const f of m.files) {
    const actual = await fingerprint(dir, f.name);
    if (actual.bytes !== f.bytes || actual.sha256 !== f.sha256) throw new Error('Backup integrity check failed');
  }
}
