import { spawn } from 'node:child_process';
import { readSecret } from './read-secret.mjs';

const role = process.argv[2];
const commands = new Set(['apps/api/src/main.ts', 'apps/worker/src/main.ts', 'infra/docker/scripts/migrate.ts', 'infra/docker/scripts/bootstrap-db.mjs']);
if (!commands.has(role)) throw new Error('Unsupported runtime entrypoint');
const env = { ...process.env };
delete env.STUDIO_MASTER_KEY;
delete env.STUDIO_DATABASE_URL;
delete env.STUDIO_MIGRATION_DATABASE_URL;
if (role === 'apps/api/src/main.ts' || role === 'apps/worker/src/main.ts') {
  const password = readSecret('db_app', 'STUDIO_DB_APP_PASSWORD', /^[a-f0-9]{64}$/);
  env.STUDIO_DATABASE_URL = 'postgresql://studio_app:' + encodeURIComponent(password) + '@postgres:5432/studio';
  env.STUDIO_MASTER_KEY = readSecret('master_key', 'STUDIO_MASTER_KEY', /^[A-Za-z0-9+/]{43}=$/);
  if (Buffer.from(env.STUDIO_MASTER_KEY, 'base64').length !== 32) throw new Error('Invalid master key');
} else if (role === 'infra/docker/scripts/migrate.ts') {
  const password = readSecret('db_migrator', 'STUDIO_DB_MIGRATOR_PASSWORD', /^[a-f0-9]{64}$/);
  env.STUDIO_MIGRATION_DATABASE_URL = 'postgresql://studio_migrator:' + encodeURIComponent(password) + '@postgres:5432/studio';
}
const child = spawn(process.execPath, [role], { env, stdio: 'inherit' });
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => child.kill(signal));
child.on('error', () => { console.error('Studio child failed to start'); process.exitCode = 1; });
child.on('exit', (code) => { process.exitCode = code ?? 1; });
