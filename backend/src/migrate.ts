import { readFile, readdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import type pg from 'pg';
import { hash } from './security.js';
import { transaction } from './db.js';

export async function migrationManifest() {
  const dir = fileURLToPath(new URL('../../migrations/', import.meta.url));
  const names = (await readdir(dir)).filter(name => /^\d{3}_[a-z_]+\.sql$/.test(name)).sort();
  return Promise.all(names.map(async name=>{
    const source=await readFile(new URL('../../migrations/'+name,import.meta.url),'utf8');
    return {name,source,checksum:hash(source),tables:[...source.matchAll(/^CREATE TABLE ([a-z_]+) /gm)].map(match=>match[1]!)};
  }));
}
export function validateMigrationPrefix(applied: {name:string;checksum:string}[], manifest:Awaited<ReturnType<typeof migrationManifest>>) {
  for(let index=0;index<applied.length;index++) {
    if(applied[index]!.name!==manifest[index]?.name) throw new Error('Unrecognized migration history');
    if(applied[index]!.checksum!==manifest[index]!.checksum) throw new Error('Applied migration has changed');
  }
}
// The caller owns the transaction. Administration tools use a verified direct connection.
export async function applyMigrations(client: pg.Client) {
  const manifest=await migrationManifest();
  await client.query('SELECT pg_advisory_xact_lock(581204302)');
  await client.query('CREATE TABLE IF NOT EXISTS schema_migrations (name text PRIMARY KEY, checksum text NOT NULL, applied_at timestamptz NOT NULL DEFAULT now())');
  const applied=(await client.query<{name:string;checksum:string}>('SELECT name,checksum FROM schema_migrations ORDER BY name')).rows;
  validateMigrationPrefix(applied,manifest);
  for (const {name,source,checksum} of manifest.slice(applied.length)) {
    await client.query(source); await client.query('INSERT INTO schema_migrations(name,checksum) VALUES($1,$2)', [name,checksum]);
  }
}
export async function migrate(pool: pg.Pool) {
  await transaction(pool, applyMigrations);
}
