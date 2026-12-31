import { before,after,test } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { createServer } from 'node:net';
import { mkdtemp,readFile,mkdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { parseEnv } from 'node:util';
import pg from 'pg';
import { LocalPostgres } from '../scripts/local-postgres.js';
import { releaseTarget } from '../scripts/release-target.js';
import { parseReleaseDatabaseArgs,prepareStagingDatabase,saveStagingEnvironment,saveStagingRuntime,stagingValues } from '../scripts/release-database.js';
import { grantRuntimePrivileges } from '../src/runtime-privileges.js';

let cluster:LocalPostgres,control:pg.Client,production:pg.Client,port:number,directory:string,runtimePassword:string;
const password=randomBytes(24).toString('hex'),target=releaseTarget('staging');
async function connect(database:string,user='sune_release_admin',secret=password){
  const client=new pg.Client({host:'127.0.0.1',port,user,password:secret,database});client.on('error',()=>{});await client.connect();return client;
}
before(async()=>{
  const socket=createServer();await new Promise<void>(done=>socket.listen(0,'127.0.0.1',done));port=(socket.address() as {port:number}).port;await new Promise<void>(done=>socket.close(()=>done()));
  directory=await mkdtemp(join(tmpdir(),'sune-staging-database-'));
  cluster=new LocalPostgres({databaseDir:join(directory,'postgres'),port,user:'sune_release_admin',password,persistent:true,createPostgresUser:false,
    authMethod:'scram-sha-256',postgresFlags:['-h','127.0.0.1'],initdbFlags:['--encoding=UTF8','--locale=C'],onLog:()=>{},onError:()=>{}});
  await cluster.initialise();await cluster.start();await cluster.createDatabase('sune_control');await cluster.createDatabase('sune_production');
  control=await connect('sune_control');production=await connect('sune_production');
  await control.query("CREATE ROLE sune_runtime LOGIN PASSWORD 'synthetic-production-password' NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS NOREPLICATION");
  await production.query('CREATE TABLE keep_production(value text); INSERT INTO keep_production VALUES(\'untouched\')');
  await production.query('REVOKE ALL ON DATABASE sune_production FROM PUBLIC; GRANT CONNECT ON DATABASE sune_production TO sune_runtime');
},{timeout:120000});
after(async()=>{await production?.end();await control?.end();await cluster?.stop();});

test('Preparing requires explicit fixed staging environment/database and parameterized grants refuse arbitrary recipients before SQL',async()=>{
  assert.equal(parseReleaseDatabaseArgs(['--environment','staging','--database','sune_staging','--prepare']).target,target);
  for(const args of [[],['--prepare'],['--environment','staging','--prepare'],['--environment','production','--database','sune_production','--prepare'],
    ['--environment','staging','--database','sune_production','--prepare'],['--environment','staging','--database','sune_staging','--prepare','--prepare']])assert.throws(()=>parseReleaseDatabaseArgs(args));
  await assert.rejects(prepareStagingDatabase({} as pg.Client,releaseTarget('production'),{persistPassword:async()=>{},connectDatabase:connect}),/STAGING_ONLY/);
  await assert.rejects(grantRuntimePrivileges({} as pg.Client,'sune_runtime; DROP ROLE other'),/SAFE_RUNTIME_ROLE_REQUIRED/);
  await assert.rejects(grantRuntimePrivileges({} as pg.Client,'postgres'),/SAFE_RUNTIME_ROLE_REQUIRED/);
  const url='postgresql://sune_runtime_staging:'+randomBytes(32).toString('base64url')+'@127.0.0.1/sune_staging',values=stagingValues({},url);
  assert.equal(values.PUBLIC_ORIGIN,target.origin);assert.equal(values.DISCORD_CLIENT_ID,'');assert.equal(values.DISCORD_CLIENT_SECRET,'');assert.notEqual(values.CURSOR_SIGNING_KEY,values.OIDC_FLOW_KEY);
  assert.throws(()=>stagingValues({PUBLIC_ORIGIN:releaseTarget('production').origin},url),/TARGET_MISMATCH/);
});

test('Credential persistence precedes role creation; staging migration/grants leave production role and data untouched',async()=>{
  await assert.rejects(prepareStagingDatabase(control,target,{connectDatabase:connect,persistPassword:async()=>{throw new Error('synthetic-save-refused');}}),/synthetic-save-refused/);
  assert.equal((await control.query('SELECT count(*)::int n FROM pg_roles WHERE rolname=$1',[target.runtimeRole])).rows[0].n,0);
  const proof=await prepareStagingDatabase(control,target,{connectDatabase:connect,persistPassword:async secret=>{
    assert.equal((await control.query('SELECT count(*)::int n FROM pg_roles WHERE rolname=$1',[target.runtimeRole])).rows[0].n,0);
    runtimePassword=secret;const url=`postgresql://sune_runtime_staging:${secret}@127.0.0.1:${port}/sune_staging`;
    await saveStagingEnvironment(directory,stagingValues({},url));
  }});
  assert.equal(proof.tableCount,30);assert.equal(proof.migrationCount,12);assert.equal(proof.fixturesSeeded,false);assert.ok(!JSON.stringify(proof).includes(runtimePassword));
  const saved=parseEnv(await readFile(join(directory,'.env.staging'),'utf8'));assert.equal(saved.RUNTIME_PASSWORD,runtimePassword);assert.equal(saved.PUBLIC_ORIGIN,target.origin);
  const runtime=await connect('sune_staging',target.runtimeRole,runtimePassword),stage=await connect('sune_staging');
  try{
    const rights=(await runtime.query("SELECT current_user role,has_schema_privilege(current_user,'public','CREATE') ddl,has_table_privilege(current_user,'sessions','INSERT') sessions,has_table_privilege(current_user,'capacity_counters','INSERT') capacity,has_table_privilege(current_user,'audit_events','UPDATE,DELETE') audit,has_table_privilege(current_user,'schema_migrations','INSERT,UPDATE,DELETE') migrations")).rows[0];
    assert.equal(rights.role,target.runtimeRole);assert.equal(rights.ddl,false);assert.equal(rights.sessions,true);assert.equal(rights.capacity,true);assert.equal(rights.audit,false);assert.equal(rights.migrations,false);
    await assert.rejects(runtime.query('CREATE TABLE forbidden(id int)'),/permission denied/);
    assert.equal((await stage.query("SELECT has_table_privilege('sune_runtime','public.users','SELECT') allowed")).rows[0].allowed,false);
    assert.equal((await stage.query('SELECT count(*)::int n FROM users')).rows[0].n,0);
  }finally{await runtime.end();await stage.end();}
  assert.deepEqual((await production.query('SELECT value FROM keep_production')).rows,[{value:'untouched'}]);
  await assert.rejects(connect('sune_production',target.runtimeRole,runtimePassword),/permission denied/);
});

test('Rerun preserves owned staging credentials, signing keys and existing data without rotating the runtime account',async()=>{
  const stage=await connect('sune_staging'),saved=parseEnv(await readFile(join(directory,'.env.staging'),'utf8'));
  try{
    await stage.query("INSERT INTO users(id,display_name) VALUES('11000000-0000-4000-8000-000000000001','Preserve staging user')");
    let calls=0;
    await prepareStagingDatabase(control,target,{existingPassword:runtimePassword,connectDatabase:connect,persistPassword:async secret=>{
      calls++;assert.equal(secret,runtimePassword);
      // Simulate the user saving Discord fields after main's initial env read.
      await saveStagingEnvironment(directory,{...saved,DISCORD_CLIENT_ID:'100000000000000001',DISCORD_CLIENT_SECRET:'synthetic-new-discord-secret',USER_SETUP_NOTE:'keep new value'});
      await saveStagingRuntime(directory,saved.NEON_RUNTIME_URL!);
    }});
    assert.equal(calls,1);const next=parseEnv(await readFile(join(directory,'.env.staging'),'utf8'));assert.equal(next.RUNTIME_PASSWORD,runtimePassword);assert.equal(next.CURSOR_SIGNING_KEY,saved.CURSOR_SIGNING_KEY);assert.equal(next.OIDC_FLOW_KEY,saved.OIDC_FLOW_KEY);
    assert.equal(next.DISCORD_CLIENT_ID,'100000000000000001');assert.equal(next.DISCORD_CLIENT_SECRET,'synthetic-new-discord-secret');assert.equal(next.USER_SETUP_NOTE,'keep new value');
    assert.equal((await stage.query('SELECT display_name FROM users')).rows[0].display_name,'Preserve staging user');
    const runtime=await connect('sune_staging',target.runtimeRole,runtimePassword);await runtime.end();
  }finally{await stage.end();}
});

test('Existing roles need owned credentials and cannot inherit privileged groups or own application relations',async()=>{
  let persisted=false;const dependencies={existingPassword:runtimePassword,connectDatabase:connect,persistPassword:async()=>{persisted=true;}};
  await assert.rejects(prepareStagingDatabase(control,target,{connectDatabase:connect,persistPassword:dependencies.persistPassword}),/CREDENTIAL_OWNERSHIP_REQUIRED/);assert.equal(persisted,false);
  await control.query('GRANT pg_read_all_data TO sune_runtime_staging');
  try{await assert.rejects(prepareStagingDatabase(control,target,dependencies),/UNSAFE_RUNTIME_ROLE/);assert.equal(persisted,false);}finally{await control.query('REVOKE pg_read_all_data FROM sune_runtime_staging');}
  const stage=await connect('sune_staging');
  try{
    await stage.query('ALTER TABLE users OWNER TO sune_runtime_staging');
    await assert.rejects(prepareStagingDatabase(control,target,dependencies),/UNSAFE_RUNTIME_ROLE/);assert.equal(persisted,false);
  }finally{await stage.query('ALTER TABLE users OWNER TO sune_release_admin');await stage.end();}
});

test('Wrong actual database, unrelated schema and unsafe credential file fail before persistence or migration',async()=>{
  let persisted=false;const base={existingPassword:runtimePassword,persistPassword:async()=>{persisted=true;}};
  await assert.rejects(prepareStagingDatabase(control,target,{...base,connectDatabase:async()=>connect('sune_control')}),/TARGET_MISMATCH/);assert.equal(persisted,false);
  const stage=await connect('sune_staging');
  try{
    await stage.query('CREATE SCHEMA unrelated; CREATE TABLE unrelated.keep_data(value int); INSERT INTO unrelated.keep_data VALUES(7)');
    await assert.rejects(prepareStagingDatabase(control,target,{...base,connectDatabase:connect}),/SCHEMA_UNSUPPORTED/);assert.equal(persisted,false);
    assert.equal((await stage.query('SELECT value FROM unrelated.keep_data')).rows[0].value,7);
    assert.equal((await stage.query('SELECT count(*)::int n FROM schema_migrations')).rows[0].n,12);
  }finally{await stage.end();}
  const badRoot=await mkdtemp(join(tmpdir(),'sune-stage-file-refuse-'));await mkdir(join(badRoot,'.env.staging'));
  await assert.rejects(saveStagingEnvironment(badRoot,{RUNTIME_PASSWORD:'synthetic'}),/PRIVATE_FILE_REQUIRED/);
});
