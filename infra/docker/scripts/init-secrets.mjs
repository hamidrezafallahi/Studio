// Run on the host. Creates a NEW directory; never overwrites keys or passwords.
import { randomBytes } from 'node:crypto';
import { mkdirSync, writeFileSync, realpathSync } from 'node:fs';
import { resolve, relative, dirname, isAbsolute, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
const input = process.argv[2];
if (!input || !isAbsolute(input)) throw new Error('Provide an absolute secret directory outside the repository');
const repo = realpathSync(fileURLToPath(new URL('../../../', import.meta.url)));
const path = resolve(realpathSync(dirname(input)), input.split(/[\\/]/).filter(Boolean).at(-1));
const rel = relative(repo, path);
if (rel === '' || (!rel.startsWith('..'+sep) && rel !== '..' && !isAbsolute(rel))) throw new Error('Secret directory must be outside repository');
mkdirSync(path, { mode: 0o700 });
for (const name of ['db_admin','db_app','db_migrator','master_key']) {
  writeFileSync(resolve(path,name), randomBytes(32).toString(name === 'master_key' ? 'base64' : 'hex')+'\n', { mode:0o444, flag:'wx' });
}
console.log('Secret files created. Restrict host directory access and back up master_key separately.');
