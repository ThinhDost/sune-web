// One-time pre-MCP foundation snapshot; refuses other schema histories.
// Private backup and restore-test files stay under .local/backups with OS ACLs.
import { readFile,writeFile,mkdir,mkdtemp } from 'node:fs/promises';
import { parseEnv,promisify } from 'node:util';
import { randomBytes,createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { execFile } from 'node:child_process';
import { createServer } from 'node:net';
import { connectNeon,parseNeonInput,inventory,assertMigrationTarget } from '../dist/scripts/neon-setup.js';
import { migrationManifest } from '../dist/src/migrate.js';
import { LocalPostgres } from '../dist/scripts/local-postgres.js';

const dir=fileURLToPath(new URL('../.local/backups/',import.meta.url));
let remote,local,cluster;
try{
  await mkdir(dir,{recursive:true});
  if(process.platform!=='win32')throw new Error('WINDOWS_PRIVATE_BACKUP_REQUIRED');
  const run=promisify(execFile),identity=(await run('whoami.exe',[],{windowsHide:true})).stdout.trim();
  await run('icacls.exe',[dir,'/inheritance:r','/grant:r',identity+':(OI)(CI)F','*S-1-5-18:(OI)(CI)F','*S-1-5-32-544:(OI)(CI)F'],{windowsHide:true});
  const env=parseEnv(await readFile(new URL('../.env.setup',import.meta.url),'utf8'));
  const input=parseNeonInput(env.NEON_DATABASE_URL),url=new URL(input.connectionString);url.pathname='/sune_production';
  const result=await connectNeon({...input,connectionString:url.href});remote=result.client;
  await remote.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");await remote.query("SET LOCAL TIME ZONE 'UTC'");
  const history=(await remote.query('SELECT name,checksum FROM schema_migrations ORDER BY name')).rows;
  const manifest=await migrationManifest();
  if(history.length!==1 || history[0].name!=='001_foundation.sql')throw new Error('FOUNDATION_ONLY_BACKUP_REFUSED');
  const value=await inventory(remote);
  const checked={...value,relations:value.relations.filter(item=>item.kind!=='S')};
  await assertMigrationTarget(remote,checked,'sune_production',new Set(['schema_migrations',...manifest[0].tables]));
  if(value.relations.some(item=>item.schema!=='public'))throw new Error('UNSUPPORTED_ADDITIONAL_SCHEMA');
  const tables=[];
  for(const name of ['schema_migrations',...manifest[0].tables]){
    const rows=(await remote.query(`SELECT to_jsonb(t)::text AS row FROM public.${name} t ORDER BY to_jsonb(t)::text COLLATE "C" LIMIT 10001`)).rows.map(item=>item.row);
    if(rows.length>10000)throw new Error('SNAPSHOT_TOO_LARGE');tables.push({name,rows});
  }
  const sequences=[];
  for(const item of value.relations.filter(item=>item.kind==='S')){
    if(item.name!=='console_entries_sequence_seq')throw new Error('UNEXPECTED_SEQUENCE');
    const row=(await remote.query('SELECT last_value::text,is_called FROM public.console_entries_sequence_seq')).rows[0];sequences.push({name:item.name,...row});
  }
  await remote.query('COMMIT');await remote.end();remote=null;
  const snapshot={format:'sune-foundation-snapshot/1',capturedAt:new Date().toISOString(),database:'sune_production',history,tables,sequences};
  const bytes=JSON.stringify(snapshot),path=join(dir,'foundation-'+Date.now()+'.private.json');
  await writeFile(path,bytes,{mode:0o600,flag:'wx'});
  // Re-read the saved artifact, not the in-memory rows, for restore validation.
  const saved=JSON.parse(await readFile(path,'utf8'));
  const listener=createServer();await new Promise(done=>listener.listen(0,'127.0.0.1',done));const port=listener.address().port;await new Promise(done=>listener.close(done));
  cluster=new LocalPostgres({databaseDir:await mkdtemp(join(dir,'restore-')),port,user:'sune_backup_test',password:randomBytes(24).toString('hex'),persistent:true,createPostgresUser:false,authMethod:'scram-sha-256',postgresFlags:['-h','127.0.0.1'],initdbFlags:['--encoding=UTF8','--locale=C'],onLog:()=>{},onError:()=>{}});
  await cluster.initialise();await cluster.start();await cluster.createDatabase('sune_backup_restore');local=cluster.getPgClient('sune_backup_restore','127.0.0.1');await local.connect();await local.query("SET TIME ZONE 'UTC'");
  await local.query('BEGIN');
  await local.query('CREATE TABLE schema_migrations(name text PRIMARY KEY,checksum text NOT NULL,applied_at timestamptz NOT NULL DEFAULT now())');await local.query(manifest[0].source);
  for(const table of saved.tables)for(const row of table.rows)await local.query(`INSERT INTO public.${table.name} OVERRIDING SYSTEM VALUE SELECT * FROM json_populate_record(NULL::public.${table.name},$1::json)`,[row]);
  for(const sequence of saved.sequences)await local.query('SELECT setval($1::regclass,$2::bigint,$3)',[sequence.name,sequence.last_value,sequence.is_called]);
  await local.query('COMMIT');
  for(const table of saved.tables){const restored=(await local.query(`SELECT to_jsonb(t)::text AS row FROM public.${table.name} t ORDER BY to_jsonb(t)::text COLLATE "C"`)).rows.map(item=>item.row);if(JSON.stringify(restored)!==JSON.stringify(table.rows))throw new Error('RESTORE_CONTENT_MISMATCH');}
  const proof={action:'foundation-backup-verified',capturedAt:saved.capturedAt,database:saved.database,tableCount:saved.tables.length,rows:saved.tables.reduce((count,item)=>count+item.rows.length,0),sha256:createHash('sha256').update(bytes).digest('hex'),backupFile:path,tlsCertificateVerified:result.security.tlsCertificateVerified,restoreChecked:true,restoredOnlyToIsolatedLoopback:true};
  await writeFile(path+'.verification.json',JSON.stringify(proof,null,2),{mode:0o600,flag:'wx'});console.log(JSON.stringify(proof));
}catch(error){console.error(JSON.stringify({error:/^[A-Z_]+$/.test(error.message)?error.message:'FOUNDATION_BACKUP_FAILED',secretDetailsOmitted:true}));process.exitCode=1;}
finally{await remote?.end().catch(()=>{});await local?.end().catch(()=>{});await cluster?.stop().catch(()=>{console.error('ISOLATED_RESTORE_STOP_FAILED');process.exitCode=1;});}
