import { before,after,test } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { createServer } from 'node:net';
import { mkdtemp,mkdir,writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join,resolve } from 'node:path';
import { promisify } from 'node:util';
import { execFile } from 'node:child_process';
import pg from 'pg';
import { LocalPostgres } from '../scripts/local-postgres.js';
import { migrationManifest } from '../src/migrate.js';
import { assertProductionBackupIdentity,productionBackupLogin as login,productionBackupProfile as profile } from '../scripts/production-backup-identity.js';

const password=randomBytes(24).toString('hex'),runFile=promisify(execFile);
let cluster:LocalPostgres,admin:pg.Client,reader:pg.Client,port:number;
const connect=async(user:string)=>{const client=new pg.Client({host:'127.0.0.1',port,user,password,database:'sune_production'});client.on('error',()=>{});await client.connect();return client;};
before(async()=>{
  const socket=createServer();await new Promise<void>(done=>socket.listen(0,'127.0.0.1',done));
  port=(socket.address() as {port:number}).port;await new Promise<void>(done=>socket.close(()=>done()));
  const directory=await mkdtemp(join(tmpdir(),'sune-production-backup-identity-'));
  cluster=new LocalPostgres({databaseDir:join(directory,'postgres'),port,user:'sune_guard_admin',password,persistent:true,createPostgresUser:false,
    authMethod:'scram-sha-256',postgresFlags:['-h','127.0.0.1'],initdbFlags:['--encoding=UTF8','--locale=C'],onLog:()=>{},onError:()=>{}});
  await cluster.initialise();await cluster.start();await cluster.createDatabase('sune_production');await cluster.createDatabase('sune_staging');
  admin=await connect('sune_guard_admin');
  await admin.query('CREATE TABLE schema_migrations(name text PRIMARY KEY,checksum text NOT NULL,applied_at timestamptz NOT NULL DEFAULT now())');
  for(const migration of (await migrationManifest()).slice(0,4)) {
    await admin.query(migration.source);await admin.query('INSERT INTO schema_migrations(name,checksum) VALUES($1,$2)',[migration.name,migration.checksum]);
  }
  await admin.query("REVOKE ALL ON DATABASE sune_production,sune_staging FROM PUBLIC; REVOKE ALL ON SCHEMA public FROM PUBLIC; CREATE ROLE sune_backup_reader NOLOGIN; CREATE ROLE sune_ops_staging_reader LOGIN");
  await admin.query((await admin.query("SELECT format('CREATE ROLE sune_ops_production_reader LOGIN PASSWORD %L',$1::text) sql",[password])).rows[0].sql);
  await admin.query('GRANT sune_backup_reader TO sune_ops_production_reader; GRANT CONNECT ON DATABASE sune_production TO sune_ops_production_reader; GRANT USAGE ON SCHEMA public TO sune_backup_reader; GRANT SELECT ON ALL TABLES IN SCHEMA public TO sune_backup_reader; GRANT SELECT ON SEQUENCE console_entries_sequence_seq TO sune_backup_reader');
  reader=await connect(login);
},{timeout:120000});
after(async()=>{await reader?.end();await admin?.end();await cluster?.stop();});

test('Production prefix 004 accepts the dedicated read-only login with complete snapshot reads',async()=>{
  const schema=await assertProductionBackupIdentity(reader);assert.equal(schema.history.length,4);assert.equal(schema.tables.length,23);
  assert.equal((await reader.query('SELECT count(*)::int n FROM users')).rows[0].n,0);
  await assert.rejects(reader.query("SELECT nextval('console_entries_sequence_seq')"),/permission denied/);
});
test('Owner sessions and SET ROLE impersonation are refused before schema/capture',async()=>{
  await assert.rejects(assertProductionBackupIdentity(admin),/SAFE_OPERATIONS_ROLE_REQUIRED/);
  await admin.query('SET ROLE sune_ops_production_reader');
  try{await assert.rejects(assertProductionBackupIdentity(admin),/SAFE_OPERATIONS_ROLE_REQUIRED/);}
  finally{await admin.query('RESET ROLE');}
  await assert.rejects(assertProductionBackupIdentity(reader,'sune_staging'),/DATABASE_TARGET_MISMATCH/);
});
test('Missing table/sequence reads and sequence mutation capability all refuse capture',async()=>{
  for(const [change,undo] of [
    ['REVOKE SELECT ON users FROM sune_backup_reader','GRANT SELECT ON users TO sune_backup_reader'],
    ['REVOKE SELECT ON SEQUENCE console_entries_sequence_seq FROM sune_backup_reader','GRANT SELECT ON SEQUENCE console_entries_sequence_seq TO sune_backup_reader'],
    ['GRANT USAGE ON SEQUENCE console_entries_sequence_seq TO sune_ops_production_reader','REVOKE USAGE ON SEQUENCE console_entries_sequence_seq FROM sune_ops_production_reader'],
    ['GRANT UPDATE ON SEQUENCE console_entries_sequence_seq TO sune_backup_reader','REVOKE UPDATE ON SEQUENCE console_entries_sequence_seq FROM sune_backup_reader']
  ]) {
    await admin.query(change!);try{await assert.rejects(assertProductionBackupIdentity(reader),/SAFE_OPERATIONS_ROLE_REQUIRED/);}finally{await admin.query(undo!);}
  }
});
test('Group login, admin membership and environment CONNECT drift all refuse capture',async()=>{
  for(const [change,undo] of [
    ['ALTER ROLE sune_backup_reader LOGIN','ALTER ROLE sune_backup_reader NOLOGIN'],
    ['GRANT sune_backup_reader TO sune_ops_production_reader WITH ADMIN OPTION','REVOKE ADMIN OPTION FOR sune_backup_reader FROM sune_ops_production_reader'],
    ['GRANT CONNECT ON DATABASE sune_production TO sune_backup_reader','REVOKE CONNECT ON DATABASE sune_production FROM sune_backup_reader'],
    ['GRANT CONNECT ON DATABASE sune_production TO sune_ops_staging_reader','REVOKE CONNECT ON DATABASE sune_production FROM sune_ops_staging_reader'],
    ['GRANT CONNECT ON DATABASE sune_staging TO sune_ops_production_reader','REVOKE CONNECT ON DATABASE sune_staging FROM sune_ops_production_reader']
  ]) {
    await admin.query(change!);try{await assert.rejects(assertProductionBackupIdentity(reader),/SAFE_OPERATIONS_ROLE_REQUIRED/);}finally{await admin.query(undo!);}
  }
});
test('Production CLI refuses an owner URL before requiring a backup key or emitting capture metadata',async()=>{
  await mkdir(resolve('.local'),{recursive:true});const directory=await mkdtemp(resolve('.local','production-guard-test-')),envFile=join(directory,'test.env');
  const url=new URL('postgresql://127.0.0.1:'+port+'/sune_production');url.username='sune_guard_admin';url.password=password;
  await writeFile(envFile,'SUNE_OPS_DATABASE_URL='+JSON.stringify(url.href)+'\n',{mode:0o600});
  await assert.rejects(runFile(process.execPath,[resolve('dist/scripts/operations-cli.js'),'backup','--database','sune_production'],{env:{...process.env,SUNE_OPERATIONS_ENV_FILE:envFile},windowsHide:true,timeout:30000}),
  (error:unknown)=>{const result=error as {stderr?:string;stdout?:string};assert.equal(result.stdout,'');assert.deepEqual(JSON.parse(result.stderr!),{error:'SAFE_OPERATIONS_ROLE_REQUIRED',secretDetailsOmitted:true});assert.equal(result.stderr!.includes(password),false);return true;});
});
