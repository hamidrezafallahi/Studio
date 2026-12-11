// Encrypted backup writer. No plaintext payload is persisted by this module.
import { spawn } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { createWriteStream } from 'node:fs';
import { mkdir, open, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { Readable, Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { validateManifest } from './backup-manifest.mjs';
import { privateRoot } from './backup-private-root.mjs';
import { MAX_PAYLOAD, checkSize, requireCapacity, abortDeadline } from './backup-limits.mjs';

export const recipientPattern = /^age1[023456789acdefghjklmnpqrstuvwxyz]{58}$/;
const files = ['database.dump', 'assets.tar'];
export function childExit(child, name) {
  return new Promise((resolve, reject) => {
    child.once('error', () => reject(new Error(name + ' could not start')));
    child.once('close', (code) => code === 0 ? resolve() : reject(new Error(name + ' failed')));
  });
}
async function syncFile(path) {
  const fd = await open(path, 'r+');
  try { await fd.sync(); } finally { await fd.close(); }
}
async function syncDirectory(path) {
  // Node/Windows cannot open a directory for fsync. File flush still applies.
  if (process.platform === 'win32') return;
  const fd = await open(path, 'r');
  try { await fd.sync(); } finally { await fd.close(); }
}
async function encrypt(dir, name, recipient, source, signal, maxBytes) {
  const path = join(dir, name + '.age');
  const hash = createHash('sha256');
  let bytes = 0n;
  const counter = new Transform({
    transform(chunk, _encoding, done) {
      try {
        source.validator?.update(chunk);
        bytes += BigInt(chunk.length);
        checkSize(bytes,maxBytes);
        hash.update(chunk);
        done(null, chunk);
      } catch (error) { done(error); }
    },
    flush(done) { try { source.validator?.finish(); done(); } catch (error) { done(error); } }
  });
  const age = spawn('age', ['-e', '-r', recipient], { stdio: ['pipe', 'pipe', 'ignore'], signal, killSignal:'SIGKILL', windowsHide: true });
  const tasks = [
    childExit(age, 'age encryption'),
    pipeline(source.stream, counter, age.stdin,{signal}),
    pipeline(age.stdout, createWriteStream(path, { flags: 'wx', mode: 0o600 }),{signal}),
    source.done
  ];
  try {
    await Promise.all(tasks);
    if (bytes === 0n) throw new Error('Empty backup payload');
    await syncFile(path);
    return { name, bytes: bytes.toString(), sha256: hash.digest('hex') };
  } catch (error) {
    source.stream.destroy();
    source.cancel?.();
    age.kill('SIGKILL');
    await Promise.allSettled(tasks);
    throw error;
  }
}
function bufferSource(value) {
  return { stream: Readable.from([Buffer.from(value)]), done: Promise.resolve() };
}
// capture is an independently collected provenance record, encrypted together
// with the inner manifest. age authenticates ciphertext integrity, not sender identity.
export async function writeEncryptedBackup({ root, recipient, metadata, capture, source, verifyQuiescence, signal:inputSignal, maxBytes=MAX_PAYLOAD }) {
  const signal=abortDeadline(inputSignal);
  checkSize(maxBytes);
  signal.throwIfAborted();
  if (typeof recipient !== 'string' || !recipientPattern.test(recipient)) throw new Error('Native age recipient required');
  if (typeof verifyQuiescence !== 'function' || typeof source !== 'function') throw new Error('Backup gates required');
  // Validate metadata before opening any payload.
  validateManifest({ format_version: 1, metadata, files: files.map(name => ({ name, bytes: '1', sha256: '0'.repeat(64) })) });
  const parent = await privateRoot(root);
  await requireCapacity(parent,0n);
  const dir = join(parent, 'studio-backup-' + randomUUID());
  await mkdir(dir, { mode: 0o700 });
  try {
    await verifyQuiescence();
    const entries = [];
    for (const name of files) {
      signal.throwIfAborted();
      await requireCapacity(parent,0n);
      entries.push(await encrypt(dir, name, recipient, await source(name),signal,maxBytes));
    }
    await verifyQuiescence();
    const manifest = { format_version: 1, metadata, files: entries };
    validateManifest(manifest);
    await encrypt(dir, 'manifest.json', recipient, bufferSource(JSON.stringify({ bundle_version: 1, manifest, capture })),signal,1024n**2n);
    signal.throwIfAborted();
    // A directory without this marker is NEVER restorable. The marker is not a signature.
    const marker = await open(join(dir, 'COMPLETE'), 'wx', 0o600);
    try { await marker.writeFile('studio-backup-v1\n'); await marker.sync(); } finally { await marker.close(); }
    await syncDirectory(dir);
    await syncDirectory(parent);
    return dir;
  } catch (error) {
    // Only the directory exclusively created by this invocation is removed.
    await rm(dir, { recursive: true, force: true }).catch(() => undefined);
    throw error;
  }
}
