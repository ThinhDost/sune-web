import { readFile } from 'node:fs/promises';
import { parseEnv } from 'node:util';
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';
import type { TLSSocket } from 'node:tls';
import type { EventEmitter } from 'node:events';
import pg from 'pg';
import { applyMigrations, migrationManifest, validateMigrationPrefix } from '../src/migrate.js';

export class SetupError extends Error {
  constructor(readonly code: string) { super(code); }
}
export type NeonInput = { connectionString: string; requireChannelBinding: boolean };
export function parseNeonInput(raw: string | undefined): NeonInput {
  if (!raw) throw new SetupError('NEON_URL_REQUIRED');
  let url: URL;
  try { url = new URL(raw); } catch { throw new SetupError('INVALID_NEON_URL'); }
  if (!['postgres:', 'postgresql:'].includes(url.protocol) || !/^ep-[a-z0-9-]+\./.test(url.hostname) ||
      !url.hostname.endsWith('.neon.tech') || url.hostname.includes('-pooler.') ||
      url.hash || !url.username || !url.password || url.pathname.length < 2 ||
      (url.port && url.port !== '5432')) throw new SetupError('DIRECT_NEON_URL_REQUIRED');
  for (const key of url.searchParams.keys()) {
    if (!['sslmode', 'channel_binding'].includes(key) || url.searchParams.getAll(key).length !== 1) throw new SetupError('UNSUPPORTED_NEON_OPTION');
  }
  const sslmode = url.searchParams.get('sslmode');
  if (sslmode && !['require', 'verify-full'].includes(sslmode)) throw new SetupError('VERIFIED_TLS_REQUIRED');
  const binding = url.searchParams.get('channel_binding');
  if (binding && !['require', 'prefer'].includes(binding)) throw new SetupError('INVALID_CHANNEL_BINDING');
  url.search = '';
  return { connectionString: url.href, requireChannelBinding: binding === 'require' };
}

export async function connectNeon(input: NeonInput) {
  const client = new pg.Client({ connectionString: input.connectionString, ssl: { rejectUnauthorized: true },
    enableChannelBinding: true, connectionTimeoutMillis: 15000, statement_timeout: 10000,
    application_name: 'sune-neon-setup' });
  client.on('error', () => {});
  // pg 8 clears saslSession after authentication. Capture the negotiated mechanism
  // at SASLFinal, then check it after pg has validated the server proof.
  const internals = client as unknown as { connection: EventEmitter & { stream: TLSSocket }; saslSession: { mechanism: string } | null };
  let mechanism: string | undefined;
  internals.connection.prependOnceListener('authenticationSASLFinal', () => { mechanism = internals.saslSession?.mechanism; });
  try {
    await client.connect();
    const tls = internals.connection.stream;
    if (tls.authorized !== true || (input.requireChannelBinding && mechanism !== 'SCRAM-SHA-256-PLUS')) throw new SetupError('SECURE_CONNECTION_REQUIRED');
    return { client, security: { tlsCertificateVerified: true, tlsProtocol: tls.getProtocol(), channelBinding: mechanism ?? 'not-scram' } };
  } catch {
    await client.end().catch(() => {});
    throw new SetupError('NEON_SECURE_CONNECT_FAILED');
  }
}

type Relation = { schema: string; name: string; kind: string };
export type Inventory = { database: string; postgresVersion: string; canCreatePublic: boolean; relations: Relation[]; publicRoutines: number; publicTypes: number };
export async function inventory(client: pg.Client): Promise<Inventory> {
  const target = (await client.query("SELECT current_database() AS database, current_setting('server_version') AS version, has_schema_privilege(current_user,'public','CREATE') AS can_create_public")).rows[0];
  const relations = (await client.query<Relation>(`SELECT n.nspname AS schema,c.relname AS name,c.relkind AS kind
    FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
    WHERE n.nspname NOT IN ('pg_catalog','information_schema') AND n.nspname NOT LIKE 'pg_%'
    AND c.relkind IN ('r','p','v','m','S','f')
    AND NOT EXISTS (SELECT 1 FROM pg_depend d WHERE d.classid='pg_class'::regclass AND d.objid=c.oid AND d.deptype='e')
    ORDER BY n.nspname,c.relname`)).rows;
  const extra = (await client.query(`SELECT
    (SELECT count(*)::int FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public'
      AND NOT EXISTS (SELECT 1 FROM pg_depend d WHERE d.classid='pg_proc'::regclass AND d.objid=p.oid AND d.deptype='e')) AS routines,
    (SELECT count(*)::int FROM pg_type t JOIN pg_namespace n ON n.oid=t.typnamespace WHERE n.nspname='public' AND t.typtype IN ('d','e')
      AND NOT EXISTS (SELECT 1 FROM pg_depend d WHERE d.classid='pg_type'::regclass AND d.objid=t.oid AND d.deptype='e')) AS types`)).rows[0];
  return { database: target.database, postgresVersion: target.version, canCreatePublic: target.can_create_public,
    relations, publicRoutines: extra.routines, publicTypes: extra.types };
}

export async function assertMigrationTarget(client: pg.Client, value: Inventory, expectedDatabase: string, knownTables: Set<string>) {
  if (!expectedDatabase || expectedDatabase !== value.database) throw new SetupError('DATABASE_TARGET_MISMATCH');
  if (!value.canCreatePublic) throw new SetupError('MIGRATION_PRIVILEGE_REQUIRED');
  if (value.publicRoutines || value.publicTypes) throw new SetupError('UNEXPECTED_PUBLIC_OBJECTS');
  const publicRelations = value.relations.filter(row => row.schema === 'public');
  if (!publicRelations.length) return;
  if (publicRelations.some(row => row.kind !== 'r' || !knownTables.has(row.name))) throw new SetupError('UNEXPECTED_PUBLIC_OBJECTS');
  if (!publicRelations.some(row => row.name === 'schema_migrations')) throw new SetupError('UNRECOGNIZED_EXISTING_DATABASE');
  const applied = (await client.query<{name:string;checksum:string}>('SELECT name,checksum FROM public.schema_migrations ORDER BY name')).rows;
  if (!applied.length) throw new SetupError('UNRECOGNIZED_EXISTING_DATABASE');
  const manifest=await migrationManifest(); validateMigrationPrefix(applied,manifest);
  const expectedTables=new Set(['schema_migrations',...manifest.slice(0,applied.length).flatMap(item=>item.tables)]);
  if(publicRelations.length!==expectedTables.size || publicRelations.some(row=>!expectedTables.has(row.name))) throw new SetupError('INCOMPLETE_EXISTING_SCHEMA');
}

export async function migrateNeon(client: pg.Client, expectedDatabase: string) {
  const manifest=await migrationManifest();
  const knownTables = new Set(['schema_migrations',...manifest.flatMap(item=>item.tables)]);
  await client.query('BEGIN');
  try {
    await client.query("SET LOCAL search_path TO public, pg_catalog");
    await client.query("SET LOCAL lock_timeout = '5s'");
    await client.query('SELECT pg_advisory_xact_lock(581204302)');
    const before = await inventory(client);
    // Exempt an identity sequence only when it is owned by a known Sune table.
    const hasStamp = before.relations.some(row => row.schema === 'public' && row.name === 'schema_migrations' && row.kind === 'r');
    const ownedSequences = hasStamp ? new Set((await client.query<{ name: string; table: string }>(`SELECT s.relname AS name,t.relname AS table
      FROM pg_class s JOIN pg_namespace sn ON sn.oid=s.relnamespace JOIN pg_depend d ON d.classid='pg_class'::regclass AND d.objid=s.oid AND d.deptype IN ('a','i')
      JOIN pg_class t ON d.refclassid='pg_class'::regclass AND t.oid=d.refobjid JOIN pg_namespace tn ON tn.oid=t.relnamespace
      WHERE s.relkind='S' AND sn.nspname='public' AND tn.nspname='public'`)).rows.filter(row=>knownTables.has(row.table)).map(row=>row.name)) : new Set<string>();
    const checked = { ...before, relations: before.relations.filter(row => !(row.schema === 'public' && row.kind === 'S' && ownedSequences.has(row.name))) };
    await assertMigrationTarget(client, checked, expectedDatabase, knownTables);
    await applyMigrations(client);
    const after = await inventory(client);
    await client.query('COMMIT');
    return { database: after.database, publicTableCount: after.relations.filter(row => row.schema === 'public' && row.kind === 'r').length,
      otherSchemasPreserved: [...new Set(before.relations.filter(row => row.schema !== 'public').map(row => row.schema))], fixturesSeeded: false };
  } catch (error) { await client.query('ROLLBACK'); throw error; }
}

export async function main(args: string[]) {
  const mode = args[0] ?? 'check';
  const expectedDatabase = args.length === 3 && args[1] === '--database' ? args[2] : undefined;
  if (!['check', 'migrate'].includes(mode) || (mode === 'check' && args.length > 1) || (mode === 'migrate' && !expectedDatabase)) throw new SetupError('USE_CHECK_OR_MIGRATE_WITH_DATABASE');
  const values = parseEnv(await readFile(new URL('../../.env.setup', import.meta.url), 'utf8'));
  const input = parseNeonInput(values.NEON_DATABASE_URL);
  const { client, security } = await connectNeon(input);
  try {
    if (mode === 'migrate') {
      const result = await migrateNeon(client, expectedDatabase!);
      console.log(JSON.stringify({ action: 'migrated', ...security, ...result }));
    } else {
      await client.query('BEGIN READ ONLY');
      const value = await inventory(client);
      await client.query('COMMIT');
      console.log(JSON.stringify({ action: 'read-only-check', ...security, ...value }));
    }
  } finally { await client.end(); }
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  main(process.argv.slice(2)).catch(error => {
    const code = error instanceof SetupError ? error.code : 'NEON_SETUP_FAILED';
    console.error(JSON.stringify({ error: code, secretDetailsOmitted: true })); process.exitCode = 1;
  });
}
