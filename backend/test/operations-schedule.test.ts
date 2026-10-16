import { before,after,test } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes,randomUUID } from 'node:crypto';
import { createServer } from 'node:net';
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import pg from 'pg';
import { LocalPostgres } from '../scripts/local-postgres.js';
import { migrate,migrationManifest } from '../src/migrate.js';
import { readConfig } from '../src/config.js';
import { seedFixtures,fixtureIds as ids } from '../src/fixtures.js';
import { grantOperationsPrivileges } from '../scripts/operations-privileges.js';
import { hash } from '../src/security.js';
import { readScheduleConfig,operatorClientConfig,runScheduledOperations,scheduleLock,type OperationsManifest,type AggregateEvent } from '../src/operations-schedule.js';

const database='sune_schedule_test',password=randomBytes(24).toString('hex'),marker='SCHEDULE_PRIVATE_MARKER';
let cluster:LocalPostgres,admin:pg.Pool,manifest:OperationsManifest,port:number;
const connectorId=randomUUID();
const config=(apply=false)=>readScheduleConfig({OPERATIONS_ENABLED:'true',OPERATIONS_DATABASE:database,
  OPERATIONS_ROLE:apply?'sune_maintenance':'sune_backup_reader',OPERATIONS_RETENTION_APPLY:String(apply),OPERATIONS_BATCH:'2'});
async function connect(user:string) {
  const client=new pg.Client({host:'127.0.0.1',port,user,password,database});client.on('error',()=>{});
  await client.connect();return client;
}
before(async()=>{
  const listener=createServer();await new Promise<void>(done=>listener.listen(0,'127.0.0.1',done));
  port=(listener.address() as {port:number}).port;await new Promise<void>(done=>listener.close(()=>done()));
  cluster=new LocalPostgres({databaseDir:await mkdtemp(join(tmpdir(),'sune-schedule-')),port,user:'sune_schedule_admin',password,persistent:true,
    createPostgresUser:false,authMethod:'scram-sha-256',postgresFlags:['-h','127.0.0.1'],initdbFlags:['--encoding=UTF8','--locale=C'],onLog:()=>{},onError:()=>{}});
  await cluster.initialise();await cluster.start();await cluster.createDatabase(database);
  admin=new pg.Pool({host:'127.0.0.1',port,user:'sune_schedule_admin',password,database});await migrate(admin);
  await seedFixtures(admin,readConfig({NODE_ENV:'test',DATABASE_URL:'postgresql://unused:unused@127.0.0.1/'+database,ALLOW_FIXTURES:'true'}));
  manifest=await migrationManifest();
  const owner=await admin.connect();try {
    await owner.query('REVOKE CREATE ON SCHEMA public FROM PUBLIC');
    for(const role of ['sune_backup_reader','sune_maintenance'])await owner.query(`CREATE ROLE ${role} LOGIN PASSWORD '${password}' NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS`);
    await grantOperationsPrivileges(owner,database);
    await owner.query("CREATE ROLE sune_schedule_observer LOGIN PASSWORD '${password}' NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS".replace('${password}',password));
    await owner.query('GRANT sune_backup_reader TO sune_schedule_observer');
  }finally{owner.release();}
  await admin.query("INSERT INTO connectors(workspace_id,connection_id,id,deployment_id,binding_version,credential_hash,state) VALUES($1,$2,$3,$4,1,$5,'active')",
    [ids.workspaceA,ids.connectionA,connectorId,randomUUID(),hash(marker)]);
  await admin.query("INSERT INTO connector_reports(workspace_id,connector_id,body) VALUES($1,$2,$3)",
    [ids.workspaceA,connectorId,{connectionState:'connected',observedAt:new Date().toISOString(),private:marker}]);
},{timeout:120000});
after(async()=>{await admin?.end();await cluster?.stop();});

test('Scheduler defaults disabled/observe and rejects unsafe configuration before any database access',async()=>{
  const value=readScheduleConfig({});assert.equal(value.enabled,false);assert.equal(value.apply,false);assert.equal(value.role,'sune_backup_reader');
  for(const env of [{OPERATIONS_ENABLED:'yes'},{OPERATIONS_ENABLED:'true'},{OPERATIONS_BATCH:'201'},{OPERATIONS_BATCH:'01'},
    {OPERATIONS_DEADLINE_MS:'30001'},{OPERATIONS_RETENTION_APPLY:'true'},{OPERATIONS_ROLE:'sune_runtime'}])assert.throws(()=>readScheduleConfig(env),/OPERATIONS_CONFIG_INVALID/);
  const events:AggregateEvent[]=[];
  assert.equal((await runScheduledOperations({} as pg.Client,value,[],event=>events.push(event))).mode,'disabled');
  assert.equal(events.length,1);
});
test('Direct operator configuration requires matching restricted login and verified direct Neon TLS',()=>{
  const cfg=config(),url='postgresql://sune_backup_reader:synthetic-password@ep-synthetic.neon.tech/'+database;
  const value=operatorClientConfig(url+'?sslmode=verify-full',cfg);
  assert.deepEqual(value.ssl,{rejectUnauthorized:true});assert.equal(value.enableChannelBinding,true);
  assert.ok(operatorClientConfig(url.replace('sune_backup_reader','sune_observer_login'),cfg).connectionString);
  for(const raw of [undefined,url.replace('sune_backup_reader','x'.repeat(64)),url.replace('ep-synthetic.','ep-synthetic-pooler.'),url.replace('.neon.tech','.example.com'),
    url.replace(database,'wrong'),url+'?sslmode=disable',url+'?sslmode=require&sslmode=require',url+'?channel_binding=require',url+'#private']) {
    assert.throws(()=>operatorClientConfig(raw,cfg),/OPERATIONS_DATABASE_URL_INVALID/);
  }
});
test('Explicit Cloudflare runtime uses SCRAM over verified TLS while native Node retains channel binding',()=>{
  const cfg=config(),url='postgresql://sune_backup_reader:synthetic-password@ep-synthetic.neon.tech/'+database+'?channel_binding=prefer&sslmode=verify-full';
  const native=operatorClientConfig(url,cfg),explicitNative=operatorClientConfig(url,cfg,'node'),worker=operatorClientConfig(url,cfg,'cloudflare');
  assert.equal(native.enableChannelBinding,true);assert.equal(explicitNative.enableChannelBinding,true);assert.equal(worker.enableChannelBinding,false);
  for(const value of [native,explicitNative,worker]){
    assert.deepEqual(value.ssl,{rejectUnauthorized:true});
    assert.equal(new URL(value.connectionString!).search,'');
    assert.equal(value.connectionTimeoutMillis,5000);
  }
  for(const runtime of ['worker','browser','',null,false] as const){
    assert.throws(()=>operatorClientConfig(url,cfg,runtime as unknown as 'node'),/OPERATIONS_CONFIG_INVALID/);
  }
  for(const runtime of ['node','cloudflare'] as const){
    assert.throws(()=>operatorClientConfig(url.replace('channel_binding=prefer','channel_binding=require'),cfg,runtime),/OPERATIONS_DATABASE_URL_INVALID/);
    assert.throws(()=>operatorClientConfig(url.replace('sslmode=verify-full','sslmode=disable'),cfg,runtime),/OPERATIONS_DATABASE_URL_INVALID/);
  }
});

test('Dedicated SQL timeout cache preserves server limits across helper overrides and transaction boundaries',async()=>{
  const reader=await connect('sune_schedule_observer'),events:AggregateEvent[]=[];
  let refreshes=0,checked=0,helperOverrides=0,boundaries=0;
  const observed=new Proxy(reader,{get(target,key){
    if(key!=='query'){const value=Reflect.get(target,key);return typeof value==='function'?value.bind(target):value;}
    return async(...args:unknown[])=>{
      const sql=typeof args[0]==='string'?args[0]:'';
      if(sql==="SELECT set_config('statement_timeout',$1,false)"){
        refreshes++;assert.ok(Number((args[1] as string[])[0])<=5000);
      }else if(!/^\s*(ROLLBACK\b|SELECT pg_advisory_unlock\b)/i.test(sql)){
        const setting=(await target.query("SELECT setting::int AS ms FROM pg_settings WHERE name='statement_timeout'")).rows[0].ms;
        assert.ok(setting>0 && setting<=5000,`Every controlled statement starts with a bounded server timeout: ${setting}`);checked++;
      }
      const result=await (target.query as Function).apply(target,args);
      if(sql.includes("set_config('statement_timeout'") && sql!== "SELECT set_config('statement_timeout',$1,false)")helperOverrides++;
      if(/^\s*(BEGIN|COMMIT)\b/i.test(sql))boundaries++;
      return result;
    };
  }});
  try{
    assert.equal((await runScheduledOperations(observed,config(),manifest,event=>events.push(event))).mode,'observe');
    assert.ok(checked>30);assert.ok(refreshes<=20,`Timeout refreshes must stay bounded across repeated checks: ${refreshes}`);
    assert.ok(helperOverrides>=4);assert.equal(boundaries,4);
    assert.equal(events[0]!.phase,'complete');
    assert.deepEqual(Object.keys(events[0]!.phaseDurationsMs as Record<string,number>),['schema','role','lock','status','retention']);
    for(const value of Object.values(events[0]!.phaseDurationsMs as Record<string,number>))assert.ok(Number.isSafeInteger(value) && value>=0);
  }finally{await reader.end();}
});

test('A short total budget always lowers SQL timeout below the fixed per-statement ceiling',async()=>{
  const reader=await connect('sune_backup_reader'),limits:number[]=[];
  const observed=new Proxy(reader,{get(target,key){
    if(key!=='query'){const value=Reflect.get(target,key);return typeof value==='function'?value.bind(target):value;}
    return async(...args:unknown[])=>{
      if(args[0]==="SELECT set_config('statement_timeout',$1,false)"){
        const limit=Number((args[1] as string[])[0]);assert.ok(limit>0 && limit<=1000);limits.push(limit);
      }else if(!/^\s*(ROLLBACK\b|SELECT pg_advisory_unlock\b)/i.test(String(args[0]))){
        const setting=(await target.query("SELECT setting::int AS ms FROM pg_settings WHERE name='statement_timeout'")).rows[0].ms;
        assert.ok(setting>0 && setting<=1000);
      }
      return (target.query as Function).apply(target,args);
    };
  }});
  try{
    assert.equal((await runScheduledOperations(observed,{...config(),deadlineMs:1000},manifest,()=>{})).mode,'observe');
    assert.ok(limits.length>1);
    for(let i=1;i<limits.length;i++)assert.ok(limits[i]!<=limits[i-1]!);
  }finally{await reader.end();}
});

test('Scheduler rejects wrong database, changed manifest and admin/unsafe effective role without deleting',async()=>{
  const reader=await connect('sune_backup_reader'),owner=await connect('sune_schedule_admin');const events:AggregateEvent[]=[];
  try {
    await assert.rejects(runScheduledOperations(reader,{...config(),database:'wrong_database'},manifest,event=>events.push(event)),/DATABASE_TARGET_MISMATCH/);
    const changed=manifest.map((m,i)=>i?m:{...m,checksum:'0'.repeat(64)});
    await assert.rejects(runScheduledOperations(reader,config(),changed,()=>{}),/UNSUPPORTED_MIGRATION_HISTORY/);
    await assert.rejects(runScheduledOperations(owner,config(),manifest,()=>{}),/SAFE_OPERATIONS_ROLE_REQUIRED/);
    await admin.query('GRANT UPDATE(display_name) ON users TO sune_backup_reader');
    await assert.rejects(runScheduledOperations(reader,config(),manifest,()=>{}),/SAFE_OPERATIONS_ROLE_REQUIRED/);
  }finally{await admin.query('REVOKE UPDATE(display_name) ON users FROM sune_backup_reader');await reader.end();await owner.end();}
  const text=JSON.stringify(events);for(const secret of [database,password,ids.workspaceA,ids.ownerA,marker])assert.equal(text.includes(secret),false);
});
test('Observe mode reports eligible data without deleting; apply deletes at most its per-table batch',async()=>{
  const sessionKeys=[];
  for(let i=0;i<5;i++){const key=hash(randomUUID());sessionKeys.push(key);await admin.query("INSERT INTO sessions(token_hash,user_id,csrf_token,expires_at) VALUES($1,$2,$3,clock_timestamp()-interval '8 days')",[key,ids.ownerA,marker]);}
  const reader=await connect('sune_backup_reader'),writer=await connect('sune_maintenance'),events:AggregateEvent[]=[];
  try {
    assert.equal((await runScheduledOperations(reader,config(),manifest,event=>events.push(event))).mode,'observe');
    assert.equal(Number((await admin.query('SELECT count(*) AS n FROM sessions WHERE token_hash=ANY($1)',[sessionKeys])).rows[0].n),5);
    assert.equal((await runScheduledOperations(writer,config(true),manifest,event=>events.push(event))).mode,'apply');
    assert.equal(Number((await admin.query('SELECT count(*) AS n FROM sessions WHERE token_hash=ANY($1)',[sessionKeys])).rows[0].n),3);
    assert.equal((events[2]!.retention as {deleted:{sessions:number}}).deleted.sessions,2);
  }finally{await reader.end();await writer.end();}
});
test('Concurrent invocation skips immediately while direct session scheduler lock is held',async()=>{
  const owner=await connect('sune_schedule_admin'),reader=await connect('sune_backup_reader'),events:AggregateEvent[]=[];
  try{await owner.query('SELECT pg_advisory_lock($1)',[scheduleLock]);
    assert.equal((await runScheduledOperations(reader,config(),manifest,event=>events.push(event))).mode,'busy');
    assert.deepEqual(events.map(e=>e.mode),['busy']);
  }finally{await owner.query('SELECT pg_advisory_unlock($1)',[scheduleLock]);await owner.end();await reader.end();}
});
test('Degraded and subsequent clear health samples include aggregate counts without identities, URLs or report payloads',async()=>{
  const reader=await connect('sune_backup_reader'),events:AggregateEvent[]=[];
  try {
    await admin.query("UPDATE connector_reports SET received_at=clock_timestamp()-interval '1 minute' WHERE connector_id=$1",[connectorId]);
    await runScheduledOperations(reader,config(),manifest,event=>events.push(event));
    assert.equal(events[1]!.status,'degraded');assert.equal(events[1]!.alert,'active');
    await admin.query('UPDATE connector_reports SET received_at=clock_timestamp(),body=$2 WHERE connector_id=$1',[connectorId,{connectionState:'connected',observedAt:new Date().toISOString(),private:marker}]);
    await runScheduledOperations(reader,config(),manifest,event=>events.push(event));
    assert.equal(events[3]!.status,'ok');assert.equal(events[3]!.alert,'clear');
    const text=JSON.stringify(events);
    for(const secret of [database,password,ids.workspaceA,ids.ownerA,connectorId,marker,'postgresql://'])assert.equal(text.includes(secret),false);
  }finally{await reader.end();}
});
test('Unexpected driver errors are sanitized and total deadline interrupts in-flight SQL and releases session lock',async()=>{
  const reader=await connect('sune_backup_reader'),events:AggregateEvent[]=[];
  const broken=new Proxy(reader,{get(target,key){if(key!=='query'){const value=Reflect.get(target,key);return typeof value==='function'?value.bind(target):value;}
    return async()=>{throw new Error('postgresql://'+password+'@private.example/'+database+' '+marker);};}});
  try{await assert.rejects(runScheduledOperations(broken,config(),manifest,event=>events.push(event)),/OPERATIONS_SCHEDULE_FAILED/);}
  finally{await reader.end();}
  assert.equal(JSON.stringify(events).includes(password),false);assert.equal(JSON.stringify(events).includes(marker),false);
  const slow=await connect('sune_backup_reader');let injected=false;
  const delayed=new Proxy(slow,{get(target,key){if(key!=='query'){const value=Reflect.get(target,key);return typeof value==='function'?value.bind(target):value;}
    return async(...args:unknown[])=>{const result=await (target.query as Function).apply(target,args);
      if(!injected && typeof args[0]==='string' && args[0].startsWith('SELECT pg_try_advisory_lock')){injected=true;await target.query('SELECT pg_sleep(3)');}
      return result;};}});
  const started=Date.now();
  try{await assert.rejects(runScheduledOperations(delayed,{...config(),deadlineMs:1000},manifest,()=>{}),/OPERATIONS_(DEADLINE_EXCEEDED|SCHEDULE_FAILED)/);assert.equal(injected,true);assert.ok(Date.now()-started<2500);}
  finally{await slow.end().catch(()=>{});}
  const verifier=await connect('sune_backup_reader');
  try{assert.equal((await runScheduledOperations(verifier,config(),manifest,()=>{})).mode,'observe');}finally{await verifier.end();}
});

test('Maintenance held by a direct CLI transaction is reported busy instead of a completed apply',async()=>{
  const owner=await connect('sune_schedule_admin'),writer=await connect('sune_maintenance'),events:AggregateEvent[]=[];
  try {
    await owner.query('BEGIN');await owner.query('SELECT pg_advisory_xact_lock(581204304)');
    assert.equal((await runScheduledOperations(writer,config(true),manifest,event=>events.push(event))).mode,'busy');
    assert.equal(events[0]!.mode,'busy');assert.equal((events[0]!.retention as {mode:string}).mode,'busy');
  }finally{await owner.query('ROLLBACK');await owner.end();await writer.end();}
});



test('Separate restricted LOGIN inherits the reader group while unsafe additional memberships fail closed',async()=>{
  const observer=await connect('sune_schedule_observer');
  try {
    assert.equal((await runScheduledOperations(observer,config(),manifest,()=>{})).mode,'observe');
    await admin.query('GRANT pg_read_all_data TO sune_schedule_observer');
    await assert.rejects(runScheduledOperations(observer,config(),manifest,()=>{}),/SAFE_OPERATIONS_ROLE_REQUIRED/);
  }finally{await admin.query('REVOKE pg_read_all_data FROM sune_schedule_observer');await observer.end();}
});
