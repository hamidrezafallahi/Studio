// Idempotent first-install provisioning. Password rotation is deliberately separate.
import pg from 'pg';
import { readSecret } from './read-secret.mjs';

const hex = /^[a-f0-9]{64}$/;
const admin = readSecret('db_admin', 'STUDIO_DB_ADMIN_PASSWORD', hex);
const client = new pg.Client({ host: 'postgres', port: 5432, database: 'postgres', user: 'postgres', password: admin, connectionTimeoutMillis: 10000 });
try {
  await client.connect();
  await client.query("SELECT pg_advisory_lock(hashtext('studio_bootstrap'))");
  for (const [role, file, envName] of [
    ['studio_migrator', 'db_migrator', 'STUDIO_DB_MIGRATOR_PASSWORD'],
    ['studio_app', 'db_app', 'STUDIO_DB_APP_PASSWORD'],
  ]) {
    const result = await client.query('SELECT rolcanlogin, rolsuper, rolcreatedb, rolcreaterole, rolbypassrls, rolreplication FROM pg_roles WHERE rolname=$1', [role]);
    if (!result.rowCount) {
      await client.query('CREATE ROLE ' + pg.escapeIdentifier(role) + ' LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS NOREPLICATION PASSWORD ' + pg.escapeLiteral(readSecret(file, envName, hex)));
    } else {
      const r = result.rows[0];
      if (!r.rolcanlogin || r.rolsuper || r.rolcreatedb || r.rolcreaterole || r.rolbypassrls || r.rolreplication) throw new Error('Unsafe existing role');
    }
    const membership = await client.query('SELECT 1 FROM pg_auth_members WHERE member=(SELECT oid FROM pg_roles WHERE rolname=$1)', [role]);
    if (membership.rowCount) throw new Error('Unexpected role membership');
  }
  const db = await client.query("SELECT pg_get_userbyid(datdba) AS owner FROM pg_database WHERE datname='studio'");
  if (!db.rowCount) await client.query("CREATE DATABASE studio OWNER studio_migrator TEMPLATE template0 ENCODING 'UTF8'");
  else if (db.rows[0].owner !== 'studio_migrator') throw new Error('Unexpected database owner');
  await client.query('REVOKE ALL ON DATABASE studio FROM PUBLIC');
  await client.query('GRANT CONNECT ON DATABASE studio TO studio_app');
  console.log('Database roles and ownership verified');
} catch {
  console.error('Database bootstrap failed; verify role ownership, permissions and .env secrets.');
  process.exitCode = 1;
} finally {
  await client.end().catch(() => undefined);
}
