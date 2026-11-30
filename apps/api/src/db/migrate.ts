import 'dotenv/config';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { db, pool } from './index.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

async function runMigrations() {
  const migrationsFolder = resolve(__dirname, '../../drizzle');
  console.log(`[db:migrate] Running migrations from ${migrationsFolder}...`);
  await migrate(db, { migrationsFolder });
  console.log('[db:migrate] Migrations applied successfully.');
}

runMigrations()
  .catch((err) => {
    console.error('[db:migrate] Migration failed:', err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await pool.end();
  });
