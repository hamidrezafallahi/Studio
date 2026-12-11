import { migrate } from '../../../packages/data/src/migrate.ts';
const url = process.env.STUDIO_MIGRATION_DATABASE_URL;
if (!url || new URL(url).username !== 'studio_migrator') throw new Error('Dedicated migration credential required');
try {
  const result = await migrate(url);
  console.log('Migration complete: ' + result.applied.length + ' applied; schema ' + result.current);
} catch {
  console.error('Migration failed; inspect schema and migration checksums in an isolated administrative session.');
  process.exitCode = 1;
}
