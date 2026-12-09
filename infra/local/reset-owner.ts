/** Local recovery for the sole owner account. Never pass the password on the command line. */
import { Database } from '@studio/data';
import { loadRuntimeConfig, resolveDatabaseUrls } from '@studio/config';
import { hashPassword, verifyPassword } from '@studio/security';

function readHidden(label: string): Promise<string> {
  if (!process.stdin.isTTY || !process.stdout.isTTY || !process.stdin.setRawMode) {
    throw new Error('Run this command in an interactive terminal.');
  }
  process.stdout.write(label);
  return new Promise((resolve, reject) => {
    let value = '';
    const wasRaw = process.stdin.isRaw;
    process.stdin.setRawMode(true);
    process.stdin.resume();
    const finish = (error?: Error) => {
      process.stdin.off('data', onData);
      process.stdin.setRawMode(wasRaw);
      process.stdin.pause();
      process.stdout.write('\n');
      if (error) reject(error);
      else resolve(value);
    };
    const onData = (chunk: Buffer) => {
      for (const char of chunk.toString('utf8')) {
        if (char === '\r' || char === '\n') return finish();
        if (char === '\u0003') return finish(new Error('Cancelled.'));
        if (char === '\u007f' || char === '\b') value = value.slice(0, -1);
        else if (char >= ' ' && value.length < 200) value += char;
      }
    };
    process.stdin.on('data', onData);
  });
}

const email = process.argv[2]?.trim().toLowerCase();
if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
  throw new Error('Usage: node infra/local/reset-owner.ts owner@example.com');
}
const config = loadRuntimeConfig();
if (config.profile !== 'local' || config.databaseUrl) {
  throw new Error('Recovery only supports the embedded local database.');
}
const db = new Database(resolveDatabaseUrls(config).app);
try {
  const owners = await db.identity((tx) => tx.query<{ id: string }>(
    "SELECT DISTINCT u.id FROM users u JOIN memberships m ON m.user_id = u.id WHERE m.role = 'owner'",
  ));
  if (owners.rowCount !== 1) throw new Error('Expected exactly one existing owner; no account was changed.');
  const password = await readHidden('New password (hidden): ');
  const confirmation = await readHidden('Repeat password (hidden): ');
  if (password !== confirmation || !password || password.length > 200) {
    throw new Error('Passwords do not match or have an invalid length.');
  }
  const hash = await hashPassword(password);
  if (!await verifyPassword(password, hash)) throw new Error('Password verification failed.');
  await db.identity(async (tx) => {
    const result = await tx.query(
      `UPDATE users SET email = $1, password_hash = $2, status = 'active',
         failed_login_count = 0, locked_until = NULL, updated_at = now()
       WHERE id = $3`,
      [email, hash, owners.rows[0]!.id],
    );
    if (result.rowCount !== 1) throw new Error('Owner changed during recovery.');
    await tx.query('UPDATE sessions SET revoked_at = now() WHERE user_id = $1 AND revoked_at IS NULL', [owners.rows[0]!.id]);
  });
  console.log('Owner credentials updated; previous sessions revoked.');
} finally {
  await db.close();
}
