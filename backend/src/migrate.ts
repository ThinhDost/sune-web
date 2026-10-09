import { readFile, readdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import type pg from 'pg';
import { hash } from './security.js';
import { transaction } from './db.js';

// The caller owns the transaction. Administration tools use a verified direct connection.
export async function applyMigrations(client: pg.Client) {
  const dir = fileURLToPath(new URL('../../migrations/', import.meta.url));
  const names = (await readdir(dir)).filter(name => /^\d{3}_[a-z_]+\.sql$/.test(name)).sort();
  await client.query('SELECT pg_advisory_xact_lock(581204302)');
  await client.query('CREATE TABLE IF NOT EXISTS schema_migrations (name text PRIMARY KEY, checksum text NOT NULL, applied_at timestamptz NOT NULL DEFAULT now())');
  for (const name of names) {
    const source = await readFile(new URL('../../migrations/' + name, import.meta.url), 'utf8');
    const checksum = hash(source); const existing = await client.query('SELECT checksum FROM schema_migrations WHERE name=$1', [name]);
    if (existing.rows[0]) { if (existing.rows[0].checksum !== checksum) throw new Error('Applied migration has changed'); continue; }
    await client.query(source); await client.query('INSERT INTO schema_migrations(name,checksum) VALUES($1,$2)', [name,checksum]);
  }
}
export async function migrate(pool: pg.Pool) {
  await transaction(pool, applyMigrations);
}
