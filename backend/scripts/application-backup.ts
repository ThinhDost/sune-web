import type pg from 'pg';
import { createCipheriv,createDecipheriv,createHash,randomBytes,randomUUID } from 'node:crypto';
import { inventory } from './neon-setup.js';
import { OperationsError,supportedSchema,schemaFingerprint } from './ops-schema.js';

const magic=Buffer.from('SUNEBK01'),maxBytes=64*1024*1024,maxRows=100000;
export type Snapshot={format:'sune-application-snapshot/1';sourceDatabase:string;capturedAt:string;postgresMajor:number;schemaHash:string;
  history:{name:string;checksum:string}[];tables:{name:string;rows:string[]}[];
  sequences:{name:string;lastValue:string;isCalled:boolean}[]};
function keyCheck(key:Buffer){if(key.length!==32)throw new OperationsError('BACKUP_KEY_INVALID');}
export function encryptSnapshot(snapshot:Snapshot,key:Buffer) {
  keyCheck(key);const plain=Buffer.from(JSON.stringify(snapshot));
  if(plain.length>maxBytes)throw new OperationsError('BACKUP_LIMIT_EXCEEDED');
  const iv=randomBytes(12),cipher=createCipheriv('aes-256-gcm',key,iv,{authTagLength:16});
  cipher.setAAD(magic);const encrypted=Buffer.concat([cipher.update(plain),cipher.final()]);
  return Buffer.concat([magic,iv,cipher.getAuthTag(),encrypted]);
}
export function decryptSnapshot(bytes:Buffer,key:Buffer):Snapshot {
  keyCheck(key);
  if(bytes.length<37 || bytes.length>maxBytes+36 || !bytes.subarray(0,8).equals(magic))throw new OperationsError('BACKUP_FORMAT_INVALID');
  try {
    const cipher=createDecipheriv('aes-256-gcm',key,bytes.subarray(8,20),{authTagLength:16});
    cipher.setAAD(magic);cipher.setAuthTag(bytes.subarray(20,36));
    // Never parse/use unauthenticated plaintext before final() verifies the tag.
    const plain=Buffer.concat([cipher.update(bytes.subarray(36)),cipher.final()]);
    return JSON.parse(plain.toString('utf8')) as Snapshot;
  }catch{throw new OperationsError('BACKUP_AUTHENTICATION_FAILED');}
}
export async function captureSnapshot(client:pg.Client,expectedDatabase:string):Promise<Snapshot> {
  await client.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
  try {
    await client.query("SET LOCAL search_path TO public,pg_catalog; SET LOCAL TIME ZONE 'UTC'; SET LOCAL row_security=off; SET LOCAL statement_timeout='30s'; SET LOCAL lock_timeout='5s'");
    const state=await supportedSchema(client,expectedDatabase),tables:Snapshot['tables']=[];
    await client.query(`LOCK TABLE ${state.tables.map(name=>'public.'+name).join(',')} IN ACCESS SHARE MODE`);
    const capturedAt=(await client.query('SELECT clock_timestamp() AS at')).rows[0].at.toISOString();let size=0;
    for(const name of state.tables) {
      await client.query(`DECLARE sune_backup_rows NO SCROLL CURSOR FOR SELECT to_jsonb(t)::text AS row FROM public.${name} t ORDER BY to_jsonb(t)::text COLLATE "C"`);
      const rows:string[]=[];
      while(true) {
        const batch=(await client.query<{row:string}>('FETCH 128 FROM sune_backup_rows')).rows;
        if(!batch.length)break;
        for(const item of batch){size+=Buffer.byteLength(item.row);rows.push(item.row);}
        if(rows.length>maxRows || size>maxBytes/2)throw new OperationsError('BACKUP_LIMIT_EXCEEDED');
      }
      await client.query('CLOSE sune_backup_rows');tables.push({name,rows});
    }
    const sequence=(await client.query('SELECT last_value::text AS value,is_called FROM public.console_entries_sequence_seq')).rows[0];
    const result:Snapshot={format:'sune-application-snapshot/1',sourceDatabase:expectedDatabase,capturedAt,postgresMajor:state.postgresMajor,schemaHash:await schemaFingerprint(client),
      history:state.history,tables,sequences:[{name:'console_entries_sequence_seq',lastValue:sequence.value,isCalled:sequence.is_called}]};
    await client.query('COMMIT');return result;
  }catch(error){await client.query('ROLLBACK');throw error;}
}
async function validateSnapshot(snapshot:Snapshot) {
  if(!snapshot || snapshot.format!=='sune-application-snapshot/1' || typeof snapshot.sourceDatabase!=='string' || !/^[a-z][a-z0-9_]{0,62}$/.test(snapshot.sourceDatabase) || !Number.isSafeInteger(snapshot.postgresMajor) ||
    !Number.isFinite(Date.parse(snapshot.capturedAt)) || !/^[a-f0-9]{64}$/.test(snapshot.schemaHash) ||
    !Array.isArray(snapshot.history) || !snapshot.history.length || !Array.isArray(snapshot.tables) || !Array.isArray(snapshot.sequences))throw new OperationsError('BACKUP_CONTENT_INVALID');
  const {migrationManifest,validateMigrationPrefix}=await import('../src/migrate.js'),manifest=await migrationManifest();
  try{validateMigrationPrefix(snapshot.history,manifest);}catch{throw new OperationsError('UNSUPPORTED_MIGRATION_HISTORY');}
  const tables=['schema_migrations',...manifest.slice(0,snapshot.history.length).flatMap(m=>m.tables)];
  if(tables.length!==snapshot.tables.length || snapshot.tables.some((t,i)=>t.name!==tables[i] || !Array.isArray(t.rows) || t.rows.length>maxRows || t.rows.some(r=>typeof r!=='string' || Buffer.byteLength(r)>1024*1024)))throw new OperationsError('BACKUP_CONTENT_INVALID');
  if(snapshot.sequences.length!==1 || snapshot.sequences[0]?.name!=='console_entries_sequence_seq' ||
    !/^[1-9][0-9]{0,18}$/.test(snapshot.sequences[0].lastValue) || BigInt(snapshot.sequences[0].lastValue)>9223372036854775807n || typeof snapshot.sequences[0].isCalled!=='boolean')throw new OperationsError('BACKUP_CONTENT_INVALID');
  return manifest.slice(0,snapshot.history.length);
}
async function verifyRows(client:pg.Client,snapshot:Snapshot) {
  for(const table of snapshot.tables) {
    const rows=(await client.query<{row:string}>(`SELECT to_jsonb(t)::text AS row FROM public.${table.name} t ORDER BY to_jsonb(t)::text COLLATE "C"`)).rows.map(r=>r.row);
    if(JSON.stringify(rows)!==JSON.stringify(table.rows))throw new OperationsError('RESTORE_CONTENT_MISMATCH');
  }
}
async function quarantine(client:pg.Client,tables:string[]) {
  // Admission state is ephemeral; a restored archive must not revive old slots.
  if(tables.includes('capacity_leases'))await client.query('DELETE FROM capacity_leases');
  if(tables.includes('capacity_counters'))await client.query('DELETE FROM capacity_counters');
  await client.query('UPDATE sessions SET revoked_at=COALESCE(revoked_at,clock_timestamp())');await client.query('DELETE FROM oidc_flows');
  if(tables.includes('agent_grants'))await client.query("UPDATE agent_grants SET state='revoked',revision=revision+1 WHERE state='active'");
  if(tables.includes('connectors'))await client.query("UPDATE connectors SET state='revoked' WHERE state='active'");
  if(tables.includes('connector_enrollments'))await client.query('UPDATE connector_enrollments SET revoked_at=COALESCE(revoked_at,clock_timestamp()),encrypted_code=NULL');
  if(tables.includes('connector_rotation_receipts'))await client.query('DELETE FROM connector_rotation_receipts');
  await client.query("UPDATE connections SET state='revoked',binding_version=binding_version+1 WHERE state<>'revoked'");
  await client.query("UPDATE mcp_instances SET state='suspended',revision=revision+1 WHERE state<>'revoked'");
  if(tables.includes('operations')) {
    // Minecraft may have changed AFTER the snapshot was taken. Even a proposal
    // that was still pending then cannot now be proved unexecuted in the source.
    const rows=(await client.query("UPDATE operations SET state='unknown',result_code='RECOVERY_QUARANTINE',finished_at=clock_timestamp(),revision=revision+1 WHERE state IN ('pending','approved','executing') RETURNING workspace_id,id,state")).rows;
    for(const row of rows) {
      await client.query('UPDATE operation_outbox SET state=$3,result_code=\'RECOVERY_QUARANTINE\',finished_at=clock_timestamp() WHERE workspace_id=$1 AND operation_id=$2',[row.workspace_id,row.id,row.state]);
      await client.query("INSERT INTO operation_events(workspace_id,id,operation_id,actor_kind,actor_id,event,code) VALUES($1,$2,$3,'system','sune-recovery',$4,'RECOVERY_QUARANTINE')",[row.workspace_id,randomUUID(),row.id,row.state]);
    }
  }
}
// This is an OFFLINE rehearsal, never a production restore endpoint.
export async function restoreSnapshot(client:pg.Client,snapshot:Snapshot,expectedDatabase:string) {
  const manifest=await validateSnapshot(snapshot);
  await client.query('BEGIN');
  try {
    const target=(await client.query("SELECT current_database() AS database,host(inet_server_addr()) AS address,current_setting('server_version_num')::int/10000 AS major")).rows[0];
    if(!/^sune_restore_[a-z0-9_]{1,40}$/.test(expectedDatabase) || target.database!==expectedDatabase || !['127.0.0.1','::1'].includes(target.address))throw new OperationsError('ISOLATED_RESTORE_REQUIRED');
    if(target.major!==snapshot.postgresMajor)throw new OperationsError('POSTGRES_MAJOR_MISMATCH');
    const state=(await client.query("SELECT count(*)::int AS count FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname NOT IN ('pg_catalog','information_schema') AND n.nspname NOT LIKE 'pg_%' AND c.relkind IN ('r','p','S','v','m','f')")).rows[0];
    if(state.count!==0)throw new OperationsError('EMPTY_RESTORE_TARGET_REQUIRED');
    const targetInventory=await inventory(client);
    if(targetInventory.publicRoutines || targetInventory.publicTypes || !targetInventory.canCreatePublic)throw new OperationsError('EMPTY_RESTORE_TARGET_REQUIRED');
    const extras=(await client.query("SELECT count(*)::int n FROM pg_namespace WHERE nspname NOT IN ('public','pg_catalog','information_schema') AND nspname NOT LIKE 'pg_%'")).rows[0];
    if(extras.n)throw new OperationsError('EMPTY_RESTORE_TARGET_REQUIRED');
    await client.query("SET LOCAL search_path TO public,pg_catalog; SET LOCAL TIME ZONE 'UTC'; SET LOCAL statement_timeout='30s'; SET LOCAL lock_timeout='5s'");
    await client.query('CREATE TABLE schema_migrations(name text PRIMARY KEY,checksum text NOT NULL,applied_at timestamptz NOT NULL DEFAULT now())');
    for(const migration of manifest)await client.query(migration.source);
    if(await schemaFingerprint(client)!==snapshot.schemaHash)throw new OperationsError('RESTORE_SCHEMA_MISMATCH');
    for(const table of snapshot.tables)for(const row of table.rows)await client.query(`INSERT INTO public.${table.name} OVERRIDING SYSTEM VALUE SELECT * FROM json_populate_record(NULL::public.${table.name},$1::json)`,[row]);
    const restored=await supportedSchema(client,expectedDatabase);
    if(JSON.stringify(restored.history)!==JSON.stringify(snapshot.history))throw new OperationsError('RESTORE_CONTENT_MISMATCH');
    for(const sequence of snapshot.sequences)await client.query('SELECT setval($1::regclass,$2::bigint,$3)',[sequence.name,sequence.lastValue,sequence.isCalled]);
    const sequenceOK=(await client.query('SELECT last_value >= COALESCE((SELECT max(sequence) FROM console_entries),0) AS valid FROM console_entries_sequence_seq')).rows[0];
    if(!sequenceOK.valid)throw new OperationsError('BACKUP_SEQUENCE_INVALID');
    await verifyRows(client,snapshot);await quarantine(client,restored.tables);await client.query('COMMIT');
    return {sourceDatabase:snapshot.sourceDatabase,capturedAt:snapshot.capturedAt,tables:snapshot.tables.length,rows:snapshot.tables.reduce((n,t)=>n+t.rows.length,0),sourceContentVerified:true,quarantined:true};
  }catch(error){await client.query('ROLLBACK');throw error;}
}
export const backupChecksum=(bytes:Buffer)=>createHash('sha256').update(bytes).digest('hex');
