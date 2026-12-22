/** One-shot Docker Desktop helper. Keep it outside the standard runtime role
 * allowlist; it is copied only into the derived local image. */
import { readSecret } from './read-secret.mjs';
const password = readSecret('db_app', 'STUDIO_DB_APP_PASSWORD', /^[a-f0-9]{64}$/);
process.env.STUDIO_DATABASE_URL = 'postgresql://studio_app:' + encodeURIComponent(password) + '@postgres:5432/studio';
process.env.STUDIO_MASTER_KEY = readSecret('master_key', 'STUDIO_MASTER_KEY', /^[A-Za-z0-9+/]{43}=$/);
if (Buffer.from(process.env.STUDIO_MASTER_KEY, 'base64').length !== 32) throw Error('Invalid master key');
await import('./pilot-clone-mcp.ts');
