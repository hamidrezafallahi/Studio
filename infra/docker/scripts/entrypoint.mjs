import { readFileSync } from 'node:fs';
import { spawn } from 'node:child_process';
const role = process.argv[2];
const commands = new Set(['apps/api/src/main.ts', 'apps/worker/src/main.ts', 'infra/docker/scripts/migrate.ts', 'infra/docker/scripts/bootstrap-db.mjs']);
if (!commands.has(role)) throw new Error('Unsupported runtime entrypoint');
const secret = (name) => {
  const value = readFileSync('/run/secrets/' + name, 'utf8').trim();
  if (!value) throw new Error('Missing required secret: ' + name);
  return value;
};
const env = { ...process.env };
delete env.STUDIO_MASTER_KEY;
delete env.STUDIO_DATABASE_URL;
delete env.STUDIO_MIGRATION_DATABASE_URL;
if (role === 'apps/api/src/main.ts' || role === 'apps/worker/src/main.ts') {
  env.STUDIO_DATABASE_URL = 'postgresql://studio_app:' + encodeURIComponent(secret('db_app')) + '@postgres:5432/studio';
  const key = secret('master_key');
  if (!/^[A-Za-z0-9+/]{43}=$/.test(key) || Buffer.from(key, 'base64').length !== 32) throw new Error('Invalid master key');
  env.STUDIO_MASTER_KEY = key;
} else if (role === 'infra/docker/scripts/migrate.ts') {
  env.STUDIO_MIGRATION_DATABASE_URL = 'postgresql://studio_migrator:' + encodeURIComponent(secret('db_migrator')) + '@postgres:5432/studio';
}
const child = spawn(process.execPath, [role], { env, stdio: 'inherit' });
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => child.kill(signal));
child.on('error', () => { console.error('Studio child failed to start'); process.exitCode = 1; });
child.on('exit', (code) => { process.exitCode = code ?? 1; });
