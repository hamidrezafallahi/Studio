import assert from 'node:assert/strict';
import { readFile, writeFile, unlink } from 'node:fs/promises';
import { join } from 'node:path';
import { createVault } from './packages/security/src/vault.ts';

// Run from /app via stdin; never print the master key or plaintext from real records.
const mode = process.argv[2];
assert.ok(['write', 'verify', 'cleanup'].includes(mode), 'expected write, verify or cleanup');
assert.equal(process.env.STUDIO_PROFILE, 'server');
assert.equal(process.env.STUDIO_HOME, '/var/lib/studio');
const path = join(process.env.STUDIO_HOME, 'assets', '.t04-persistence-smoke.json');
const keyText = (process.env.STUDIO_MASTER_KEY ?? (await readFile('/run/secrets/master_key', 'utf8'))).trim();
assert.match(keyText, /^[A-Za-z0-9+/]{43}=$/);
const key = Buffer.from(keyText, 'base64');
assert.equal(key.length, 32);
const vault = createVault(key);
const binding = { workspace_id: 't04-smoke', brand_id: 'synthetic', secret_id: 'fixture' };
const marker = 'T04-public-synthetic-test-not-a-provider-key';
const asset = Buffer.from('Studio T04 synthetic asset fixture', 'utf8');
try {
  if (mode === 'write') {
    const sealed = vault.seal(marker, binding);
    assert.equal(vault.open(sealed, binding), marker);
    assert.ok(!sealed.ciphertext.includes(Buffer.from(marker)));
    const fixture = { version: 1, asset: asset.toString('base64'), ciphertext: sealed.ciphertext.toString('base64'), wrapped_key: sealed.wrapped_key.toString('base64'), key_version: sealed.key_version };
    await writeFile(path, JSON.stringify(fixture), { flag: 'wx', mode: 0o600 });
    console.log('T04 persistence fixture WRITE PASS');
  } else {
    const fixture = JSON.parse(await readFile(path, 'utf8'));
    assert.equal(fixture.version, 1);
    assert.deepEqual(Buffer.from(fixture.asset, 'base64'), asset);
    const sealed = { ciphertext: Buffer.from(fixture.ciphertext, 'base64'), wrapped_key: Buffer.from(fixture.wrapped_key, 'base64'), key_version: fixture.key_version };
    assert.ok(!sealed.ciphertext.includes(Buffer.from(marker)));
    assert.equal(vault.open(sealed, binding), marker);
    assert.throws(() => vault.open(sealed, { ...binding, brand_id: 'other' }));
    if (mode === 'cleanup') {
      await unlink(path);
      console.log('T04 persistence fixture CLEANUP PASS');
    } else console.log('T04 shared volume + Vault encryption VERIFY PASS');
  }
} finally { key.fill(0); }
