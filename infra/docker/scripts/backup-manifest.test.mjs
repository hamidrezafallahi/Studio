import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, writeFile, rm, symlink, link, unlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createManifest, verifyManifest, validateManifest } from './backup-manifest.mjs';
const meta = { created_at: '2026-12-11T12:00:00.000Z', source_commit: 'a'.repeat(40),
  schema_version: '0007', postgres_major: 18, consistency: 'quiesced' };
const expected = { source_commit: meta.source_commit, schema_version: meta.schema_version };
async function fixture(t) {
  const d = await mkdtemp(join(tmpdir(), 'studio-t04-manifest-'));
  t.after(() => rm(d, { recursive: true, force: true }));
  await writeFile(join(d, 'database.dump'), 'synthetic db');
  await writeFile(join(d, 'assets.tar'), 'synthetic assets');
  return d;
}
test('creates and verifies both payloads', async t => {
  const d = await fixture(t);
  const m = await createManifest(d, meta);
  assert.equal(m.files[0].bytes, '12');
  await verifyManifest(d, JSON.parse(JSON.stringify(m)), expected);
});
test('rejects tampered and missing payload', async t => {
  const d = await fixture(t);
  const m = await createManifest(d, meta);
  await writeFile(join(d,'database.dump'), 'synthetic xx');
  await assert.rejects(verifyManifest(d,m,expected), /integrity/);
  await unlink(join(d,'assets.tar'));
  await assert.rejects(createManifest(d,meta));
});
test('rejects traversal, duplicate, extra, and unsupported manifest fields', async t => {
  const m = await createManifest(await fixture(t), meta);
  for (const bad of [
    {...m, format_version: 2},
    {...m, files: [{...m.files[0],name:'../master_key'},m.files[1]]},
    {...m, files:[m.files[0],m.files[0]]},
    {...m, files:[...m.files,m.files[0]]},
    {...m, metadata:{...meta,master_key:'not permitted'}},
  ]) assert.throws(() => validateManifest(bad));
});
test('rejects wrong release, schema and metadata', async t => {
  const d = await fixture(t);
  const m = await createManifest(d,meta);
  await assert.rejects(verifyManifest(d,m,{...expected,schema_version:'0008'}), /Unexpected/);
  await assert.rejects(verifyManifest(d,m,{...expected,source_commit:'b'.repeat(40)}), /Unexpected/);
  for (const patch of [{postgres_major:17},{consistency:'online'},{created_at:'2026-02-31T12:00:00.000Z'}])
    await assert.rejects(createManifest(d,{...meta,...patch}), /metadata/);
});
test('rejects empty files and hard links', async t => {
  const d = await fixture(t);
  const p = join(d,'assets.tar');
  await writeFile(p,'');
  await assert.rejects(createManifest(d,meta), /payload/);
  await writeFile(p,'asset');
  await link(p,join(d,'extra'));
  await assert.rejects(createManifest(d,meta), /payload/);
});
test('rejects symlinks', async t => {
  const d = await fixture(t);
  await unlink(join(d,'assets.tar'));
  await symlink('database.dump',join(d,'assets.tar'));
  await assert.rejects(createManifest(d,meta), /payload/);
});
