import { before,after,test } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { createServer } from 'node:net';
import { mkdtemp,readFile,mkdir,stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify,parseEnv } from 'node:util';
import { execFile } from 'node:child_process';
import pg from 'pg';
import { LocalPostgres } from '../scripts/local-postgres.js';
import { migrate } from '../src/migrate.js';
import { releaseTarget } from '../scripts/release-target.js';
import { readScheduleConfig,operatorClientConfig } from '../src/operations-schedule.js';
import { parseStagingOperationsArgs,prepareStagingOperations,saveStagingOperationsEnvironment,saveStagingOperationsArtifacts,stagingOperationsConfig,
  stagingOperatorLogin as login,stagingOperatorProfile as profile } from '../scripts/prepare-staging-operations.js';

const password=randomBytes(24).toString('hex'),target=releaseTarget('staging'),runFile=promisify(execFile);
let cluster:LocalPostgres,admin:pg.Client,production:pg.Client,pool:pg.Pool,port:number,directory:string,ownedPassword:string;
async function connect(database:string,user='sune_stage_ops_admin',secret=password) {
  const client=new pg.Client({host:'127.0.0.1',port,user,password:secret,database});client.on('error',()=>{});
  try{await client.connect();return client;}catch(error){await client.end().catch(()=>{});throw error;}
}
const privateUrl=(secret:string)=>'postgresql://'+login+':'+secret+'@ep-synthetic-staging.neon.tech/sune_staging';
const dependencies=(persistPassword:(password:string)=>Promise<void>,existingPassword?:string)=>({
  ...(existingPassword?{existingPassword}:{}),persistPassword,connectOperator:(secret:string)=>connect('sune_staging',login,secret)
});
before(async()=>{
  const socket=createServer();await new Promise<void>(done=>socket.listen(0,'127.0.0.1',done));port=(socket.address() as {port:number}).port;
  await new Promise<void>(done=>socket.close(()=>done()));
  directory=await mkdtemp(join(tmpdir(),'sune-staging-operations-'));
  cluster=new LocalPostgres({databaseDir:join(directory,'postgres'),port,user:'sune_stage_ops_admin',password,persistent:true,
    createPostgresUser:false,authMethod:'scram-sha-256',postgresFlags:['-h','127.0.0.1'],initdbFlags:['--encoding=UTF8','--locale=C'],onLog:()=>{},onError:()=>{}});
  await cluster.initialise();await cluster.start();await cluster.createDatabase('sune_staging');await cluster.createDatabase('sune_production');
  admin=await connect('sune_staging');production=await connect('sune_production');
  pool=new pg.Pool({host:'127.0.0.1',port,user:'sune_stage_ops_admin',password,database:'sune_staging'});await migrate(pool);
  await admin.query('REVOKE ALL ON DATABASE sune_staging FROM PUBLIC; REVOKE ALL ON SCHEMA public FROM PUBLIC');
  await production.query("REVOKE ALL ON DATABASE sune_production FROM PUBLIC; CREATE TABLE keep_production(value text); INSERT INTO keep_production VALUES('unchanged')");
},{timeout:120000});
after(async()=>{await admin?.end();await production?.end();await pool?.end();await cluster?.stop();});

test('CLI requires explicit staging prepare and wrong environment/database fail before role or credential mutation',async()=>{
  assert.equal(parseStagingOperationsArgs(['--environment','staging','--prepare']),target);
  for(const args of [[],['--prepare'],['--environment','production','--prepare'],['--environment','staging','--prepare','--prepare'],
    ['--environment','staging','--database','sune_production','--prepare']])assert.throws(()=>parseStagingOperationsArgs(args),/STAGING_OPERATIONS_USAGE/);
  const deps=dependencies(async()=>{throw new Error('persistence must not run');});
  await assert.rejects(prepareStagingOperations({} as pg.Client,releaseTarget('production'),deps),/STAGING_ONLY/);
  await assert.rejects(prepareStagingOperations(production,target,deps),/DATABASE_TARGET_MISMATCH/);
  assert.equal((await admin.query('SELECT count(*)::int n FROM pg_roles WHERE rolname=$1',[login])).rows[0].n,0);
});
test('Failed durable persistence creates no roles; existing unowned LOGIN is never adopted',async()=>{
  await assert.rejects(prepareStagingOperations(admin,target,dependencies(async()=>{throw new Error('save refused');})),/save refused/);
  assert.equal((await admin.query("SELECT count(*)::int n FROM pg_roles WHERE rolname=ANY($1)",[[login,profile,'sune_maintenance']])).rows[0].n,0);
  await admin.query("CREATE ROLE sune_ops_staging_reader LOGIN PASSWORD 'unowned-synthetic' NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS NOREPLICATION");
  try{await assert.rejects(prepareStagingOperations(admin,target,dependencies(async()=>{throw new Error('persistence must not run');})),/CREDENTIAL_OWNERSHIP_REQUIRED/);}
  finally{await admin.query('DROP ROLE sune_ops_staging_reader');}
});
test('An interruption after LOGIN commit resumes with the saved credential and finishes grants without password rotation',async()=>{
  let savedPassword='',beginCount=0;
  const interrupted=new Proxy(admin,{get(client,key){
    if(key!=='query'){const value=Reflect.get(client,key);return typeof value==='function'?value.bind(client):value;}
    return async(...args:unknown[])=>{
      if(args[0]==='BEGIN' && ++beginCount===2)throw new Error('synthetic interruption after role commit');
      return (client.query as Function).apply(client,args);
    };
  }});
  try {
    await assert.rejects(prepareStagingOperations(interrupted,target,dependencies(async secret=>{savedPassword=secret;})),/synthetic interruption/);
    assert.equal((await admin.query('SELECT count(*)::int n FROM pg_roles WHERE rolname=$1',[login])).rows[0].n,1);
    const partial=await connect('sune_staging',login,savedPassword);
    try{await assert.rejects(partial.query('SELECT * FROM public.users'),/permission denied/);}finally{await partial.end();}
    const proof=await prepareStagingOperations(admin,target,dependencies(async secret=>{assert.equal(secret,savedPassword);},savedPassword));
    assert.equal(proof.deployReady,true);
    const complete=await connect('sune_staging',login,savedPassword);
    try{assert.equal((await complete.query('SELECT count(*)::int n FROM users')).rows[0].n,0);}finally{await complete.end();}
    await assert.rejects(connect('sune_production',login,savedPassword),/permission denied/);
  }finally{
    const remaining=(await admin.query('SELECT rolname FROM pg_roles WHERE rolname=ANY($1)',[[login,profile,'sune_maintenance']])).rows.map(r=>r.rolname);
    if(remaining.length){await admin.query('DROP OWNED BY '+remaining.join(','));await admin.query('DROP ROLE '+remaining.join(','));}
  }
});
test('Private owned password precedes CREATE ROLE; effective reader can observe but cannot write, migrate or connect production',async()=>{
  const prodBefore=(await production.query("SELECT datacl::text acl FROM pg_database WHERE datname='sune_production'")).rows[0].acl;
  const proof=await prepareStagingOperations(admin,target,dependencies(async secret=>{
    assert.equal((await admin.query('SELECT count(*)::int n FROM pg_roles WHERE rolname=$1',[login])).rows[0].n,0);
    ownedPassword=secret;await saveStagingOperationsEnvironment(directory,privateUrl(secret));
    const saved=parseEnv(await readFile(join(directory,'.local/releases/staging-operations.env'),'utf8'));assert.equal(saved.OPERATOR_PASSWORD,secret);
  }));
  assert.equal(proof.deployReady,true);assert.equal(proof.migrationCount,11);assert.equal(proof.tableCount,30);assert.equal(proof.retentionApply,false);
  assert.equal(JSON.stringify(proof).includes(ownedPassword),false);assert.equal(JSON.stringify(proof).includes('postgresql://'),false);
  const reader=await connect('sune_staging',login,ownedPassword);
  try {
    assert.equal((await reader.query('SELECT count(*)::int n FROM users')).rows[0].n,0);
    for(const sql of ['DELETE FROM sessions','UPDATE users SET display_name=display_name','CREATE TABLE forbidden(id int)',
      'DELETE FROM schema_migrations','INSERT INTO audit_events SELECT * FROM audit_events',"SELECT nextval('console_entries_sequence_seq')"])await assert.rejects(reader.query(sql),/permission denied/);
    const rights=(await reader.query("SELECT current_user name,has_database_privilege('sune_backup_reader','sune_staging','CONNECT') group_connect,has_database_privilege(current_user,'sune_staging','CONNECT') login_connect,has_database_privilege(current_user,'sune_production','CONNECT') prod_connect")).rows[0];
    assert.equal(rights.name,login);assert.equal(rights.group_connect,false);assert.equal(rights.login_connect,true);assert.equal(rights.prod_connect,false);
  }finally{await reader.end();}
  await assert.rejects(connect('sune_production',login,ownedPassword),/permission denied/);
  assert.equal((await production.query('SELECT value FROM keep_production')).rows[0].value,'unchanged');
  assert.equal((await production.query("SELECT datacl::text acl FROM pg_database WHERE datname='sune_production'")).rows[0].acl,prodBefore);
});
test('Rerun verifies owned authentication, preserves password/data and keeps grants outside the role transaction',async()=>{
  await admin.query("INSERT INTO users(id,display_name) VALUES('11000000-0000-4000-8000-000000000001','Keep stage user')");
  let persisted=0;
  const proof=await prepareStagingOperations(admin,target,dependencies(async secret=>{persisted++;assert.equal(secret,ownedPassword);await saveStagingOperationsEnvironment(directory,privateUrl(secret));},ownedPassword));
  assert.equal(persisted,1);assert.equal(proof.deployReady,true);assert.equal((await admin.query('SELECT display_name FROM users')).rows[0].display_name,'Keep stage user');
  // A BEGIN nested inside the role transaction would commit early; successful role+grants and data checks exercise the real helper boundary.
  const wrong=randomBytes(32).toString('base64url');
  await assert.rejects(prepareStagingOperations(admin,target,dependencies(async()=>{throw new Error('must not persist wrong password');},wrong)),/password authentication failed/);
  const reader=await connect('sune_staging',login,ownedPassword);await reader.end();
});
test('Unsafe login/group attributes, inherited memberships, application ownership and reader writes fail before persistence',async()=>{
  let persisted=false;const deps=dependencies(async()=>{persisted=true;},ownedPassword);
  for(const [grant,revoke] of [
    ['ALTER ROLE sune_ops_staging_reader CREATEDB','ALTER ROLE sune_ops_staging_reader NOCREATEDB'],
    ['GRANT pg_read_all_data TO sune_ops_staging_reader','REVOKE pg_read_all_data FROM sune_ops_staging_reader'],
    ['GRANT pg_read_all_data TO sune_backup_reader','REVOKE pg_read_all_data FROM sune_backup_reader'],
    ['GRANT sune_backup_reader TO sune_ops_staging_reader WITH ADMIN OPTION','REVOKE ADMIN OPTION FOR sune_backup_reader FROM sune_ops_staging_reader'],
    ['ALTER TABLE users OWNER TO sune_ops_staging_reader','ALTER TABLE users OWNER TO sune_stage_ops_admin'],
    ['GRANT UPDATE(display_name) ON users TO sune_backup_reader','REVOKE UPDATE(display_name) ON users FROM sune_backup_reader'],
    ['ALTER ROLE sune_backup_reader LOGIN','ALTER ROLE sune_backup_reader NOLOGIN'],
    ['GRANT USAGE ON SEQUENCE console_entries_sequence_seq TO sune_ops_staging_reader','REVOKE USAGE ON SEQUENCE console_entries_sequence_seq FROM sune_ops_staging_reader'],
    ['GRANT UPDATE ON SEQUENCE console_entries_sequence_seq TO sune_backup_reader','REVOKE UPDATE ON SEQUENCE console_entries_sequence_seq FROM sune_backup_reader']
  ] as const) {
    await admin.query(grant);
    try{await assert.rejects(prepareStagingOperations(admin,target,deps),/(UNSAFE_ROLE|SAFE_OPERATIONS_ROLE_REQUIRED)/);assert.equal(persisted,false);}
    finally{await admin.query(revoke);}
  }
  await production.query('GRANT CONNECT ON DATABASE sune_production TO sune_backup_reader');
  try{await assert.rejects(prepareStagingOperations(admin,target,deps),/PRODUCTION_ACCESS_REFUSED/);assert.equal(persisted,false);}
  finally{await production.query('REVOKE CONNECT ON DATABASE sune_production FROM sune_backup_reader');}
});
test('Generated secret/config artifacts stay private, contain only staging URL and enable observe-only scheduled Worker',async()=>{
  await saveStagingOperationsArtifacts(directory,privateUrl(ownedPassword));
  const base=join(directory,'.local/releases'),saved=parseEnv(await readFile(join(base,'staging-operations.env'),'utf8'));
  const secrets=JSON.parse(await readFile(join(base,'staging-operations-secrets.json'),'utf8'));
  assert.deepEqual(Object.keys(secrets),['OPERATIONS_DATABASE_URL']);assert.equal(secrets.OPERATIONS_DATABASE_URL,saved.OPERATIONS_DATABASE_URL);
  const config=JSON.parse(await readFile(join(base,'staging-operations.wrangler.jsonc'),'utf8'));
  assert.equal(config.name,'sune-operations-staging');assert.equal(config.vars.OPERATIONS_ENABLED,'true');assert.equal(config.vars.OPERATIONS_DATABASE,'sune_staging');
  assert.equal(config.vars.OPERATIONS_ROLE,'sune_backup_reader');assert.equal(config.vars.OPERATIONS_RETENTION_APPLY,'false');assert.equal(config.workers_dev,false);
  assert.equal(config.vars.OPERATIONS_DEADLINE_MS,'30000');
  const schedule=readScheduleConfig(config.vars);assert.equal(schedule.deadlineMs,30000);assert.equal(schedule.apply,false);
  assert.equal(readScheduleConfig({}).deadlineMs,20000,'The shared scheduler default remains unchanged');
  assert.equal(operatorClientConfig(privateUrl(ownedPassword),schedule,'cloudflare').statement_timeout,5000,'Staging total budget does not raise the per-statement ceiling');
  assert.throws(()=>readScheduleConfig({...config.vars,OPERATIONS_DEADLINE_MS:'30001'}),/OPERATIONS_CONFIG_INVALID/);
  assert.equal(config.build.cwd,directory);assert.equal(config.main,join(directory,'src/operations-worker.ts'));assert.equal(JSON.stringify(config).includes(ownedPassword),false);
  for(const name of ['staging-operations.env','staging-operations-secrets.json','staging-operations.wrangler.jsonc']) {
    const path=join(base,name);
    if(process.platform==='win32'){const acl=(await runFile('icacls.exe',[path],{windowsHide:true})).stdout;assert.equal(acl.includes('(I)'),false);assert.equal(acl.includes('Everyone:'),false);}
    else assert.equal((await stat(path)).mode & 0o777,0o600);
  }
  assert.throws(()=>stagingOperationsConfig('relative'),/PRIVATE_PATH_REQUIRED/);
  await assert.rejects(saveStagingOperationsEnvironment(directory,privateUrl(randomBytes(32).toString('base64url'))),/CREDENTIAL_CHANGED/);
  await assert.rejects(saveStagingOperationsEnvironment(directory,privateUrl(ownedPassword).replace('/sune_staging','/sune_production')),/DATABASE_URL_INVALID/);
});
test('Foreign schema and directory-as-secret-file are refused without mutation',async()=>{
  let persisted=false;await admin.query('CREATE TABLE unexpected_keep(value int); INSERT INTO unexpected_keep VALUES(7)');
  try{await assert.rejects(prepareStagingOperations(admin,target,dependencies(async()=>{persisted=true;},ownedPassword)),/UNSUPPORTED_APPLICATION_SCHEMA/);
    assert.equal(persisted,false);assert.equal((await admin.query('SELECT value FROM unexpected_keep')).rows[0].value,7);}
  finally{await admin.query('DROP TABLE unexpected_keep');}
  const badRoot=await mkdtemp(join(tmpdir(),'sune-stage-ops-private-refuse-'));
  await mkdir(join(badRoot,'.local/releases/staging-operations.env'),{recursive:true});
  await assert.rejects(saveStagingOperationsEnvironment(badRoot,privateUrl(ownedPassword)),/PRIVATE_PATH_REQUIRED/);
});
