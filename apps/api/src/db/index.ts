import 'dotenv/config';
import { drizzle } from 'drizzle-orm/node-postgres';
import pg from 'pg';
import * as schema from './schema.js';

const { Pool } = pg;

export const databaseUrl =
  process.env.DATABASE_URL ??
  'postgresql://intiva:intiva_dev_secret@localhost:5433/intiva_v2';

export const pool = new Pool({
  connectionString: databaseUrl,
  max: 10,
  idleTimeoutMillis: 30_000,
  connectionTimeoutMillis: 5_000,
});

export const db = drizzle(pool, { schema });

export async function checkDatabaseHealth(): Promise<{
  connected: boolean;
  latencyMs: number | null;
  postgisVersion: string | null;
}> {
  const start = performance.now();
  try {
    const result = await pool.query<{ ok: number; postgis_version: string }>(
      'SELECT 1 AS ok, PostGIS_Version() AS postgis_version',
    );
    const latencyMs = Math.round((performance.now() - start) * 100) / 100;
    return {
      connected: result.rows[0]?.ok === 1,
      latencyMs,
      postgisVersion: result.rows[0]?.postgis_version ?? null,
    };
  } catch {
    return {
      connected: false,
      latencyMs: null,
      postgisVersion: null,
    };
  }
}
