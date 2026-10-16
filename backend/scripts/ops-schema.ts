import type pg from 'pg';
import { migrationManifest, validateMigrationPrefix } from '../src/migrate.js';
import { inventory } from './neon-setup.js';
import { hash } from '../src/security.js';

export class OperationsError extends Error {
  constructor(readonly code:string) { super(code); }
}
export type OperationsManifest = Awaited<ReturnType<typeof migrationManifest>>;
export async function supportedSchema(client:pg.Client, expectedDatabase:string, bundledManifest?:OperationsManifest) {
  const value=await inventory(client);
  if(!expectedDatabase || value.database!==expectedDatabase)throw new OperationsError('DATABASE_TARGET_MISMATCH');
  if(value.publicRoutines || value.publicTypes || value.relations.some(r=>r.schema!=='public'))throw new OperationsError('UNSUPPORTED_APPLICATION_SCHEMA');
  const extraBehavior=(await client.query(`SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
    WHERE n.nspname='public' AND c.relkind='r' AND (c.relrowsecurity OR c.relforcerowsecurity
      OR EXISTS(SELECT 1 FROM pg_trigger t WHERE t.tgrelid=c.oid AND NOT t.tgisinternal)) LIMIT 1`)).rowCount;
  if(extraBehavior)throw new OperationsError('UNSUPPORTED_APPLICATION_SCHEMA');
  const manifest=bundledManifest ?? await migrationManifest();
  const history=(await client.query<{name:string;checksum:string}>('SELECT name,checksum FROM public.schema_migrations ORDER BY name')).rows;
  try{validateMigrationPrefix(history,manifest);}catch{throw new OperationsError('UNSUPPORTED_MIGRATION_HISTORY');}
  if(!history.length)throw new OperationsError('UNSUPPORTED_MIGRATION_HISTORY');
  const tables=['schema_migrations',...manifest.slice(0,history.length).flatMap(m=>m.tables)];
  const relations=value.relations.filter(r=>r.kind!=='S');
  if(relations.length!==tables.length || relations.some(r=>r.kind!=='r' || !tables.includes(r.name)))throw new OperationsError('UNSUPPORTED_APPLICATION_SCHEMA');
  const sequences=value.relations.filter(r=>r.kind==='S').map(r=>r.name);
  if(sequences.length!==1 || sequences[0]!=='console_entries_sequence_seq')throw new OperationsError('UNSUPPORTED_APPLICATION_SCHEMA');
  return {manifest,history,tables,sequences,postgresMajor:Number(value.postgresVersion.split('.')[0])};
}
// Compare source DDL to migration-created DDL in the fresh restore target.
// OIDs, owners and privileges are deliberately excluded: they are environment-specific.
export async function schemaFingerprint(client:pg.Client) {
  const columns=(await client.query(`SELECT c.relname,a.attname,a.attnum,format_type(a.atttypid,a.atttypmod) AS type,
    a.attnotnull,a.attidentity,pg_get_expr(d.adbin,d.adrelid) AS default_value
    FROM pg_attribute a JOIN pg_class c ON c.oid=a.attrelid JOIN pg_namespace n ON n.oid=c.relnamespace
    LEFT JOIN pg_attrdef d ON d.adrelid=c.oid AND d.adnum=a.attnum
    WHERE n.nspname='public' AND c.relkind='r' AND a.attnum>0 AND NOT a.attisdropped ORDER BY c.relname,a.attnum`)).rows;
  const constraints=(await client.query(`SELECT c.relname,k.conname,pg_get_constraintdef(k.oid) AS definition
    FROM pg_constraint k JOIN pg_class c ON c.oid=k.conrelid JOIN pg_namespace n ON n.oid=c.relnamespace
    WHERE n.nspname='public' ORDER BY c.relname,k.conname`)).rows;
  const indexes=(await client.query("SELECT tablename,indexname,indexdef FROM pg_indexes WHERE schemaname='public' ORDER BY tablename,indexname")).rows;
  return hash(JSON.stringify({columns,constraints,indexes}));
}
