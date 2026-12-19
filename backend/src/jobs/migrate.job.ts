import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { getEnv } from '../config/env.js';
import { getPool, closePool } from '../db/pool.js';

// Run from the backend directory. Each migration and its ledger entry commit together.
getEnv();
const pool = getPool();
const client = await pool.connect();
try {
  await client.query('SELECT pg_advisory_lock(71920416)');
  await client.query('CREATE TABLE IF NOT EXISTS schema_migrations (name TEXT PRIMARY KEY, applied_at TIMESTAMPTZ NOT NULL DEFAULT now())');
  const dir = join(process.cwd(), 'src', 'db', 'migrations');
  for (const name of (await readdir(dir)).filter(n => n.endsWith('.sql')).sort()) {
    if ((await client.query('SELECT 1 FROM schema_migrations WHERE name=$1', [name])).rowCount) continue;
    await client.query('BEGIN');
    try {
      await client.query(await readFile(join(dir, name), 'utf8'));
      await client.query('INSERT INTO schema_migrations(name) VALUES ($1)', [name]);
      await client.query('COMMIT');
      console.log(`Applied ${name}`);
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    }
  }
} finally {
  await client.query('SELECT pg_advisory_unlock(71920416)').catch(() => {});
  client.release();
  await closePool();
}
