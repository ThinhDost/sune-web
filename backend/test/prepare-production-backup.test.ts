import { before,after,test } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { createServer } from 'node:net';
import { mkdtemp,readFile,mkdir,stat,writeFile,symlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify,parseEnv } from 'node:util';
import { execFile } from 'node:child_process';
import pg from 'pg';
import { LocalPostgres } from '../scripts/local-postgres.js';
import { migrationManifest } from '../src/migrate.js';
import { releaseTarget } from '../scripts/release-target.js';
import { assertProductionBackupIdentity,productionBackupLogin as login,productionBackupProfile as profile } from '../scripts/production-backup-identity.js';
import { parseProductionBackupArgs,prepareProductionBackup,saveProductionBackupEnvironment } from '../scripts/prepare-production-backup.js';

const password=randomBytes(24).toString('hex'),target=releaseTarget('production'),runFile=promisify(execFile);
const stageLogin='sune_ops_staging_reader';
let cluster:LocalPostgres,admin:pg.Client,stage:pg.Client,port:number,directory:string,ownedPassword:string,tableCount:number;
let stageAcl:string,stageTableAcl:string,history:string;
async function connect(database:string,user='sune_prod_backup_admin',secret=password) {
  const client=new pg.Client({host:'127.0.0.1',port,user,password:secret,database});client.on('error',()=>{});
  try{await client.connect();return client;}catch(error){await client.end().catch(()=>{});throw error;}
}
const privateUrl=(secret:string)=>'postgresql://'+login+':'+secret+'@ep-synthetic-production.neon.tech/sune_production';
const dependencies=(persistPassword:(password:string)=>Promise<void>,existingPassword?:string)=>({
  ...(existingPassword?{existingPassword}:{}),persistPassword,connectOperator:(secret:string)=>connect('sune_production',login,secret)
});
async function migratePrefix(client:pg.Client,count:number) {
  const manifest=await migrationManifest();assert.equal(manifest.length,10);
  await client.query('BEGIN');
  try {
    await client.query('CREATE TABLE schema_migrations(name text PRIMARY KEY,checksum text NOT NULL,applied_at timestamptz NOT NULL DEFAULT now())');
    for(const migration of manifest.slice(0,count)){await client.query(migration.source);await client.query('INSERT INTO schema_migrations(name,checksum) VALUES($1,$2)',[migration.name,migration.checksum]);}
    await client.query('COMMIT');
  }catch(error){await client.query('ROLLBACK');throw error;}
  return 1+manifest.slice(0,count).flatMap(m=>m.tables).length;
}
async function assertStagePreserved() {
  assert.equal((await stage.query("SELECT datacl::text acl FROM pg_database WHERE datname='sune_staging'")).rows[0].acl,stageAcl);
  assert.equal((await stage.query("SELECT relacl::text acl FROM pg_class WHERE relname='keep_staging'")).rows[0].acl,stageTableAcl);
  assert.equal((await stage.query('SELECT value FROM keep_staging')).rows[0].value,'unchanged');
  assert.equal((await stage.query("SELECT has_table_privilege('sune_backup_reader','keep_staging','SELECT') allowed")).rows[0].allowed,true);
}
before(async()=>{
  const socket=createServer();await new Promise<void>(done=>socket.listen(0,'127.0.0.1',done));port=(socket.address() as {port:number}).port;
  await new Promise<void>(done=>socket.close(()=>done()));
  directory=await mkdtemp(join(tmpdir(),'sune-production-backup-'));
  cluster=new LocalPostgres({databaseDir:join(directory,'postgres'),port,user:'sune_prod_backup_admin',password,persistent:true,
    createPostgresUser:false,authMethod:'scram-sha-256',postgresFlags:['-h','127.0.0.1'],initdbFlags:['--encoding=UTF8','--locale=C'],onLog:()=>{},onError:()=>{}});
  await cluster.initialise();await cluster.start();await cluster.createDatabase('sune_production');await cluster.createDatabase('sune_staging');
  admin=await connect('sune_production');stage=await connect('sune_staging');tableCount=await migratePrefix(admin,4);
  await admin.query('REVOKE ALL ON DATABASE sune_production FROM PUBLIC; REVOKE ALL ON SCHEMA public FROM PUBLIC');
  await admin.query("INSERT INTO users(id,display_name) VALUES('11000000-0000-4000-8000-000000000001','Keep production user')");
  await stage.query("REVOKE ALL ON DATABASE sune_staging FROM PUBLIC; REVOKE ALL ON SCHEMA public FROM PUBLIC; CREATE TABLE keep_staging(value text); INSERT INTO keep_staging VALUES('unchanged')");
  await stage.query('CREATE ROLE sune_backup_reader NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS NOREPLICATION');
  await stage.query("CREATE ROLE sune_ops_staging_reader LOGIN PASSWORD 'synthetic-staging-password' NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS NOREPLICATION");
  await stage.query('GRANT sune_backup_reader TO sune_ops_staging_reader; GRANT CONNECT ON DATABASE sune_staging TO sune_ops_staging_reader; GRANT USAGE ON SCHEMA public TO sune_backup_reader; GRANT SELECT ON keep_staging TO sune_backup_reader');
  stageAcl=(await stage.query("SELECT datacl::text acl FROM pg_database WHERE datname='sune_staging'")).rows[0].acl;
  stageTableAcl=(await stage.query("SELECT relacl::text acl FROM pg_class WHERE relname='keep_staging'")).rows[0].acl;
  history=JSON.stringify((await admin.query('SELECT * FROM schema_migrations ORDER BY name')).rows);
},{timeout:120000});
after(async()=>{await admin?.end();await stage?.end();await cluster?.stop();});

test('CLI requires explicit production prepare; wrong targets never persist or create roles',async()=>{
  assert.equal(parseProductionBackupArgs(['--environment','production','--prepare']),target);
  for(const args of [[],['--prepare'],['--environment','staging','--prepare'],['--environment','production','--prepare','--prepare'],
    ['--environment','production','--database','sune_staging','--prepare']])assert.throws(()=>parseProductionBackupArgs(args),/PRODUCTION_BACKUP_USAGE/);
  const deps=dependencies(async()=>{throw new Error('persistence must not run');});
  await assert.rejects(prepareProductionBackup({} as pg.Client,releaseTarget('staging'),deps),/PRODUCTION_ONLY/);
  await assert.rejects(prepareProductionBackup(stage,target,deps),/DATABASE_TARGET_MISMATCH/);
  assert.equal((await admin.query('SELECT count(*)::int n FROM pg_roles WHERE rolname=$1',[login])).rows[0].n,0);
});

test('Failed persistence creates no LOGIN; an existing unowned LOGIN is refused',async()=>{
  await assert.rejects(prepareProductionBackup(admin,target,dependencies(async()=>{throw new Error('save refused');})),/save refused/);
  assert.equal((await admin.query('SELECT count(*)::int n FROM pg_roles WHERE rolname=$1',[login])).rows[0].n,0);
  await admin.query("CREATE ROLE sune_ops_production_reader LOGIN PASSWORD 'unowned-synthetic' NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS NOREPLICATION");
  try{await assert.rejects(prepareProductionBackup(admin,target,dependencies(async()=>{throw new Error('persistence must not run');})),/CREDENTIAL_OWNERSHIP_REQUIRED/);}
  finally{await admin.query('DROP ROLE sune_ops_production_reader');}
  await assertStagePreserved();
});

test('Interruption after LOGIN commit resumes saved authentication with missing SELECT and no rotation',async()=>{
  let savedPassword='',beginCount=0;
  const interrupted=new Proxy(admin,{get(client,key){
    if(key!=='query'){const value=Reflect.get(client,key);return typeof value==='function'?value.bind(client):value;}
    return async(...args:unknown[])=>{
      if(args[0]==='BEGIN' && ++beginCount===2)throw new Error('synthetic interruption after role commit');
      return (client.query as Function).apply(client,args);
    };
  }});
  try {
    await assert.rejects(prepareProductionBackup(interrupted,target,dependencies(async secret=>{savedPassword=secret;})),/synthetic interruption/);
    assert.equal((await admin.query('SELECT count(*)::int n FROM pg_roles WHERE rolname=$1',[login])).rows[0].n,1);
    const partial=await connect('sune_production',login,savedPassword);
    try {
      await assert.rejects(partial.query('SELECT * FROM public.users'),/permission denied/);
      await assert.rejects(assertProductionBackupIdentity(partial),/(SAFE_OPERATIONS_ROLE_REQUIRED|permission denied)/);
    }finally{await partial.end();}
    const proof=await prepareProductionBackup(admin,target,dependencies(async secret=>{assert.equal(secret,savedPassword);},savedPassword));
    assert.equal(proof.readOnly,true);assert.equal(proof.migrationCount,4);
    const complete=await connect('sune_production',login,savedPassword);
    try{assert.equal((await complete.query('SELECT display_name FROM users')).rows[0].display_name,'Keep production user');}finally{await complete.end();}
    await assertStagePreserved();
  }finally{
    await admin.query('DROP OWNED BY sune_ops_production_reader,sune_backup_reader');
    await admin.query('DROP ROLE sune_ops_production_reader');
  }
});

test('Private password precedes CREATE; prefix004 is unchanged and reader cannot mutate data/sequence or cross environments',async()=>{
  const proof=await prepareProductionBackup(admin,target,dependencies(async secret=>{
    assert.equal((await admin.query('SELECT count(*)::int n FROM pg_roles WHERE rolname=$1',[login])).rows[0].n,0);
    ownedPassword=secret;await saveProductionBackupEnvironment(directory,privateUrl(secret));
    const saved=parseEnv(await readFile(join(directory,'.local/releases/production-backup-reader.env'),'utf8'));assert.equal(saved.OPERATOR_PASSWORD,secret);
  }));
  assert.equal(proof.migrationCount,4);assert.equal(proof.tableCount,tableCount);assert.equal(proof.migrationsApplied,false);assert.equal(proof.retentionApply,false);assert.equal(proof.deployed,false);
  assert.equal(JSON.stringify(proof).includes(ownedPassword),false);assert.equal(JSON.stringify(proof).includes('postgresql://'),false);
  const reader=await connect('sune_production',login,ownedPassword);
  try {
    await assertProductionBackupIdentity(reader);
    assert.equal((await reader.query('SELECT display_name FROM users')).rows[0].display_name,'Keep production user');
    assert.equal((await reader.query('SELECT count(*)::int n FROM schema_migrations')).rows[0].n,4);
    await reader.query('SELECT last_value,is_called FROM console_entries_sequence_seq');
    for(const sql of ['DELETE FROM sessions','UPDATE users SET display_name=display_name','CREATE TABLE forbidden(id int)',
      'DELETE FROM schema_migrations','INSERT INTO audit_events SELECT * FROM audit_events',"SELECT nextval('console_entries_sequence_seq')",
      "SELECT setval('console_entries_sequence_seq',2)"])await assert.rejects(reader.query(sql),/permission denied/);
    const rights=(await reader.query("SELECT current_user name,has_database_privilege('sune_backup_reader','sune_production','CONNECT') group_connect,has_database_privilege(current_user,'sune_production','CONNECT') login_connect,has_database_privilege(current_user,'sune_staging','CONNECT') stage_connect,has_database_privilege('sune_ops_staging_reader','sune_production','CONNECT') stage_login_connect")).rows[0];
    assert.equal(rights.name,login);assert.equal(rights.group_connect,false);assert.equal(rights.login_connect,true);assert.equal(rights.stage_connect,false);assert.equal(rights.stage_login_connect,false);
  }finally{await reader.end();}
  await assert.rejects(connect('sune_staging',login,ownedPassword),/permission denied/);
  await assert.rejects(connect('sune_production',stageLogin,'synthetic-staging-password'),/permission denied/);
  assert.equal(JSON.stringify((await admin.query('SELECT * FROM schema_migrations ORDER BY name')).rows),history);
  assert.equal((await admin.query("SELECT count(*)::int n FROM pg_roles WHERE rolname='sune_maintenance'")).rows[0].n,0);
  await assertStagePreserved();
});

test('Idempotent rerun preserves credentials and data; wrong owned password fails before persistence',async()=>{
  let persisted=0;
  const proof=await prepareProductionBackup(admin,target,dependencies(async secret=>{persisted++;assert.equal(secret,ownedPassword);await saveProductionBackupEnvironment(directory,privateUrl(secret));},ownedPassword));
  assert.equal(persisted,1);assert.equal(proof.readOnly,true);
  assert.equal((await admin.query('SELECT display_name FROM users')).rows[0].display_name,'Keep production user');
  await assert.rejects(prepareProductionBackup(admin,target,dependencies(async()=>{throw new Error('must not persist wrong password');},randomBytes(32).toString('base64url'))),/password authentication failed/);
  const reader=await connect('sune_production',login,ownedPassword);await reader.end();
  assert.equal(JSON.stringify((await admin.query('SELECT * FROM schema_migrations ORDER BY name')).rows),history);
  await assertStagePreserved();
});

test('Unsafe attributes, inherited/admin memberships, ownership, writes and sequence mutation fail before persistence',async()=>{
  let persisted=false;const deps=dependencies(async()=>{persisted=true;},ownedPassword);
  for(const [grant,revoke] of [
    ['ALTER ROLE sune_ops_production_reader CREATEDB','ALTER ROLE sune_ops_production_reader NOCREATEDB'],
    ['ALTER ROLE sune_ops_production_reader NOINHERIT','ALTER ROLE sune_ops_production_reader INHERIT'],
    ['GRANT pg_read_all_data TO sune_ops_production_reader','REVOKE pg_read_all_data FROM sune_ops_production_reader'],
    ['GRANT pg_read_all_data TO sune_backup_reader','REVOKE pg_read_all_data FROM sune_backup_reader'],
    ['GRANT sune_backup_reader TO sune_ops_production_reader WITH ADMIN OPTION','REVOKE ADMIN OPTION FOR sune_backup_reader FROM sune_ops_production_reader'],
    ['ALTER TABLE users OWNER TO sune_ops_production_reader','ALTER TABLE users OWNER TO sune_prod_backup_admin'],
    ['GRANT UPDATE(display_name) ON users TO sune_backup_reader','REVOKE UPDATE(display_name) ON users FROM sune_backup_reader'],
    ['GRANT INSERT(display_name) ON users TO sune_ops_production_reader','REVOKE INSERT(display_name) ON users FROM sune_ops_production_reader'],
    ['GRANT CREATE ON SCHEMA public TO sune_backup_reader','REVOKE CREATE ON SCHEMA public FROM sune_backup_reader'],
    ['GRANT CREATE ON DATABASE sune_production TO sune_ops_production_reader','REVOKE CREATE ON DATABASE sune_production FROM sune_ops_production_reader'],
    ['ALTER ROLE sune_backup_reader LOGIN','ALTER ROLE sune_backup_reader NOLOGIN'],
    ['ALTER ROLE sune_backup_reader NOINHERIT','ALTER ROLE sune_backup_reader INHERIT'],
    ['GRANT USAGE ON SEQUENCE console_entries_sequence_seq TO sune_ops_production_reader','REVOKE USAGE ON SEQUENCE console_entries_sequence_seq FROM sune_ops_production_reader'],
    ['GRANT UPDATE ON SEQUENCE console_entries_sequence_seq TO sune_backup_reader','REVOKE UPDATE ON SEQUENCE console_entries_sequence_seq FROM sune_backup_reader']
  ] as const) {
    await admin.query(grant);
    try{await assert.rejects(prepareProductionBackup(admin,target,deps),/UNSAFE_ROLE/);assert.equal(persisted,false);}
    finally{await admin.query(revoke);}
  }
  await assertStagePreserved();
});

test('Cross-environment CONNECT drift is refused without rewriting either database ACL',async()=>{
  const deps=dependencies(async()=>{throw new Error('persistence must not run');},ownedPassword);
  for(const [client,grant,revoke] of [
    [admin,'GRANT CONNECT ON DATABASE sune_production TO sune_backup_reader','REVOKE CONNECT ON DATABASE sune_production FROM sune_backup_reader'],
    [admin,'GRANT CONNECT ON DATABASE sune_production TO sune_ops_staging_reader','REVOKE CONNECT ON DATABASE sune_production FROM sune_ops_staging_reader'],
    [admin,'GRANT CONNECT ON DATABASE sune_production TO PUBLIC','REVOKE CONNECT ON DATABASE sune_production FROM PUBLIC'],
    [stage,'GRANT CONNECT ON DATABASE sune_staging TO sune_ops_production_reader','REVOKE CONNECT ON DATABASE sune_staging FROM sune_ops_production_reader'],
    [stage,'GRANT CONNECT ON DATABASE sune_staging TO sune_backup_reader','REVOKE CONNECT ON DATABASE sune_staging FROM sune_backup_reader'],
    [stage,'GRANT CONNECT ON DATABASE sune_staging TO PUBLIC','REVOKE CONNECT ON DATABASE sune_staging FROM PUBLIC']
  ] as const) {
    await client.query(grant);const before=(await client.query('SELECT datacl::text acl FROM pg_database ORDER BY datname')).rows;
    try{await assert.rejects(prepareProductionBackup(admin,target,deps),/CROSS_ENVIRONMENT_ACCESS_REFUSED/);assert.deepEqual((await client.query('SELECT datacl::text acl FROM pg_database ORDER BY datname')).rows,before);}
    finally{await client.query(revoke);}
  }
  await assertStagePreserved();
});

test('Foreign inventory, bad migration checksum and unsupported prefix fail without saving',async()=>{
  let persisted=false;const deps=dependencies(async()=>{persisted=true;},ownedPassword);
  await admin.query('CREATE TABLE unexpected_keep(value int); INSERT INTO unexpected_keep VALUES(7)');
  try{await assert.rejects(prepareProductionBackup(admin,target,deps),/UNSUPPORTED_APPLICATION_SCHEMA/);assert.equal((await admin.query('SELECT value FROM unexpected_keep')).rows[0].value,7);}
  finally{await admin.query('DROP TABLE unexpected_keep');}
  const original=(await admin.query('SELECT name,checksum FROM schema_migrations ORDER BY name LIMIT 1')).rows[0];
  await admin.query("UPDATE schema_migrations SET checksum=repeat('0',64) WHERE name=$1",[original.name]);
  try{await assert.rejects(prepareProductionBackup(admin,target,deps),/UNSUPPORTED_MIGRATION_HISTORY/);}
  finally{await admin.query('UPDATE schema_migrations SET checksum=$2 WHERE name=$1',[original.name,original.checksum]);}
  assert.equal(persisted,false);

});

test('Prefix008 also prepares without migration after a synthetic local-only upgrade',async()=>{
  const manifest=await migrationManifest(),fifth=manifest[4]!;
  await admin.query(fifth.source);await admin.query('INSERT INTO schema_migrations(name,checksum) VALUES($1,$2)',[fifth.name,fifth.checksum]);
  await assert.rejects(prepareProductionBackup(admin,target,dependencies(async()=>{throw new Error('must not persist prefix005');},ownedPassword)),/SCHEMA_PREFIX_REQUIRED/);
  await admin.query('BEGIN');
  try{for(const migration of manifest.slice(5)){await admin.query(migration.source);await admin.query('INSERT INTO schema_migrations(name,checksum) VALUES($1,$2)',[migration.name,migration.checksum]);}await admin.query('COMMIT');}
  catch(error){await admin.query('ROLLBACK');throw error;}
  const before=JSON.stringify((await admin.query('SELECT * FROM schema_migrations ORDER BY name')).rows);
  const proof=await prepareProductionBackup(admin,target,dependencies(async secret=>{assert.equal(secret,ownedPassword);},ownedPassword));
  assert.equal(proof.migrationCount,10);assert.equal(proof.tableCount,30);assert.equal(proof.migrationsApplied,false);
  assert.equal(JSON.stringify((await admin.query('SELECT * FROM schema_migrations ORDER BY name')).rows),before);
  const reader=await connect('sune_production',login,ownedPassword);
  try{await assertProductionBackupIdentity(reader);await reader.query('SELECT * FROM operations');}
  finally{await reader.end();}
  await assertStagePreserved();
});

test('Private environment contains exact operator keys and guards files, directories, links and credential changes',async()=>{
  const path=join(directory,'.local/releases/production-backup-reader.env'),saved=parseEnv(await readFile(path,'utf8'));
  assert.deepEqual(Object.keys(saved).sort(),['OPERATOR_PASSWORD','SUNE_OPS_DATABASE_URL']);assert.equal(saved.OPERATOR_PASSWORD,ownedPassword);
  const url=new URL(saved.SUNE_OPS_DATABASE_URL!);assert.equal(url.username,login);assert.equal(url.pathname,'/sune_production');assert.equal(url.search,'?sslmode=verify-full');
  if(process.platform==='win32'){const acl=(await runFile('icacls.exe',[path],{windowsHide:true})).stdout;assert.equal(acl.includes('(I)'),false);assert.equal(acl.includes('Everyone:'),false);}
  else assert.equal((await stat(path)).mode & 0o777,0o600);
  await assert.rejects(saveProductionBackupEnvironment(directory,privateUrl(randomBytes(32).toString('base64url'))),/CREDENTIAL_CHANGED/);
  for(const invalid of [privateUrl(ownedPassword).replace('/sune_production','/sune_staging'),privateUrl(ownedPassword).replace(login,stageLogin),
    privateUrl(ownedPassword).replace('.neon.tech','-pooler.neon.tech')])await assert.rejects(saveProductionBackupEnvironment(directory,invalid),/DATABASE_URL_INVALID/);
  const badRoot=await mkdtemp(join(tmpdir(),'sune-prod-backup-file-refuse-'));
  await mkdir(join(badRoot,'.local/releases/production-backup-reader.env'),{recursive:true});
  await assert.rejects(saveProductionBackupEnvironment(badRoot,privateUrl(ownedPassword)),/PRIVATE_PATH_REQUIRED/);
  const foreign=await mkdtemp(join(tmpdir(),'sune-prod-backup-foreign-'));
  await mkdir(join(foreign,'.local/releases'),{recursive:true});
  await writeFile(join(foreign,'.local/releases/production-backup-reader.env'),'FOREIGN_KEY=keep\n',{mode:0o600});
  await assert.rejects(saveProductionBackupEnvironment(foreign,privateUrl(ownedPassword)),/CREDENTIAL_FILE_INVALID/);
  assert.equal(await readFile(join(foreign,'.local/releases/production-backup-reader.env'),'utf8'),'FOREIGN_KEY=keep\n');
  const linkRoot=await mkdtemp(join(tmpdir(),'sune-prod-backup-link-refuse-')),destination=await mkdtemp(join(tmpdir(),'sune-prod-backup-link-target-'));
  await symlink(destination,join(linkRoot,'.local'),process.platform==='win32'?'junction':'dir');
  await assert.rejects(saveProductionBackupEnvironment(linkRoot,privateUrl(ownedPassword)),/PRIVATE_PATH_REQUIRED/);
});
