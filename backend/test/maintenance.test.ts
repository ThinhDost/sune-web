import { before,after,test } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes,randomUUID } from 'node:crypto';
import { createServer } from 'node:net';
import { mkdtemp,readFile,writeFile,mkdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join,resolve } from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import pg from 'pg';
import { LocalPostgres } from '../scripts/local-postgres.js';
import { createPool } from '../src/db.js';
import { readConfig,type Config } from '../src/config.js';
import { migrate,migrationManifest } from '../src/migrate.js';
import { seedFixtures,fixtureIds as ids } from '../src/fixtures.js';
import { hash } from '../src/security.js';
import { acquireCapacity } from '../src/capacity.js';
import { issueSession } from '../src/sessions.js';
import { connectorIdentity } from '../src/connector.js';
import { agentAccess,type AgentProps } from '../src/agent-access.js';
import { grantRuntimePrivileges } from '../src/runtime-privileges.js';
import { captureSnapshot,encryptSnapshot,decryptSnapshot,restoreSnapshot,type Snapshot } from '../scripts/application-backup.js';
import { maintenanceRun,operationsStatus } from '../scripts/maintenance.js';
import { grantOperationsPrivileges } from '../scripts/operations-privileges.js';
import { parseOperationsArgs } from '../scripts/operations-cli.js';

const runFile=promisify(execFile),marker='PRIVATE_BACKUP_TEST_MARKER',database='sune_ops_test';
const gid=randomUUID(),kid=randomUUID(),deployment=randomUUID(),machineSecret=randomBytes(32).toString('base64url');
const operationIds={pending:randomUUID(),approved:randomUUID(),executing:randomUUID(),succeeded:randomUUID()};
let cluster:LocalPostgres,pool:pg.Pool,client:pg.PoolClient,config:Config,snapshot:Snapshot,rawSession:string;
const props:AgentProps={workspaceId:ids.workspaceA,instanceId:ids.instanceA,grantId:gid,userId:ids.ownerA,bindingVersion:1};
before(async()=>{
  const listener=createServer();await new Promise<void>(done=>listener.listen(0,'127.0.0.1',done));const port=(listener.address() as {port:number}).port;await new Promise<void>(done=>listener.close(()=>done()));
  const password=randomBytes(24).toString('hex');cluster=new LocalPostgres({databaseDir:await mkdtemp(join(tmpdir(),'sune-ops-')),port,user:'sune_ops_test',password,persistent:true,createPostgresUser:false,authMethod:'scram-sha-256',postgresFlags:['-h','127.0.0.1'],initdbFlags:['--encoding=UTF8','--locale=C'],onLog:()=>{},onError:()=>{}});
  await cluster.initialise();await cluster.start();await cluster.createDatabase(database);
  config=readConfig({NODE_ENV:'test',DATABASE_URL:`postgresql://sune_ops_test:${password}@127.0.0.1:${port}/${database}`,ALLOW_FIXTURES:'true'});
  pool=createPool(config);await migrate(pool);await seedFixtures(pool,config);client=await pool.connect();
  await client.query('REVOKE CREATE ON SCHEMA public FROM PUBLIC');
  for(const role of ['sune_runtime','sune_backup_reader','sune_maintenance'])await client.query(`CREATE ROLE ${role} NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS`);
  await grantRuntimePrivileges(client);await grantOperationsPrivileges(client,database);
  rawSession=await issueSession(pool,ids.ownerA);
  await client.query("INSERT INTO oidc_flows(state_hash,browser_hash,encrypted_payload,expires_at) VALUES($1,$2,$3,clock_timestamp()+interval '10 minutes')",[hash(randomUUID()),hash(randomUUID()),marker]);
  await client.query('INSERT INTO host_credential_refs(workspace_id,id,state) VALUES($1,$2,\'active\')',[ids.workspaceA,randomUUID()]);
  await client.query("INSERT INTO connection_checks(workspace_id,connection_id,id,binding_version,state,provenance) VALUES($1,$2,$3,1,'succeeded','fixture')",[ids.workspaceA,ids.connectionA,randomUUID()]);
  await client.query("INSERT INTO idempotency_records(principal_id,method,path,key,body_hash,resource_id) VALUES($1,'POST','/test','test-key-abcdefghijkl',$2,$3)",[ids.ownerA,hash(marker),randomUUID()]);
  await client.query("INSERT INTO audit_events(workspace_id,id,actor_id,action,request_id) VALUES($1,$2,$3,'test.fixture',$4)",[ids.workspaceA,randomUUID(),ids.ownerA,randomUUID()]);
  await client.query('INSERT INTO auth_exchange_guards(key_hash,user_id) VALUES($1,$2)',[hash(randomUUID()),ids.ownerA]);
  await client.query("UPDATE mcp_instances SET state='ready' WHERE id=$1",[ids.instanceA]);
  await client.query("INSERT INTO agent_grants(workspace_id,instance_id,id,user_id,client_id,binding_version,state,expires_at,scopes) VALUES($1,$2,$3,$4,'test-client',1,'active',clock_timestamp()+interval '7 days',ARRAY['mcp:read','mcp:write'])",[ids.workspaceA,ids.instanceA,gid,ids.ownerA]);
  await client.query("INSERT INTO connector_enrollments(workspace_id,connection_id,id,issuer_id,binding_version,code_hash,encrypted_code) VALUES($1,$2,$3,$4,1,$5,$6)",[ids.workspaceA,ids.connectionA,randomUUID(),ids.ownerA,hash(randomUUID()),marker]);
  await client.query("INSERT INTO connectors(workspace_id,connection_id,id,deployment_id,binding_version,credential_hash,state,credential_generation) VALUES($1,$2,$3,$4,1,$5,'active',2)",[ids.workspaceA,ids.connectionA,kid,deployment,hash(machineSecret)]);
  await client.query("INSERT INTO connector_reports(workspace_id,connector_id,body,last_observed_at) VALUES($1,$2,$3,clock_timestamp())",[ids.workspaceA,kid,{connectionState:'connected',observedAt:new Date().toISOString(),writeTools:['save_world']}]);
  const rotationId=randomUUID();await client.query('INSERT INTO connector_rotation_receipts(workspace_id,connector_id,rotation_id,previous_hash,next_hash,generation) VALUES($1,$2,$3,$4,$5,2)',[ids.workspaceA,kid,rotationId,hash(randomUUID()),hash(machineSecret)]);
  await client.query("INSERT INTO connector_credential_events(workspace_id,connector_id,id,rotation_id,generation,expires_at) VALUES($1,$2,$3,$4,2,clock_timestamp()+interval '7 days')",[ids.workspaceA,kid,randomUUID(),rotationId]);
  for(const [state,id] of Object.entries(operationIds)) {
    const approved=state!=='pending';
    await client.query(`INSERT INTO operations(workspace_id,id,server_id,instance_id,connection_id,connector_id,deployment_id,binding_version,policy_revision,
      grant_id,grant_revision,requester_id,client_id,request_key,tool,arguments,payload_hash,state,approver_id,approval_hash,approved_at,result_code)
      VALUES($1,$2,$3,$4,$5,$6,$7,1,1,$8,1,$9,'test-client',$10,'save_world','{}',$11,$12,$13,$14,$15,$16)`,
      [ids.workspaceA,id,ids.serverA,ids.instanceA,ids.connectionA,kid,deployment,gid,ids.ownerA,randomUUID(),hash(marker),state,approved?ids.ownerA:null,approved?hash(marker):null,approved?new Date():null,state==='succeeded'?'RCON_CONFIRMED':null]);
    if(state==='approved')await client.query('INSERT INTO operation_outbox(workspace_id,operation_id,connector_id) VALUES($1,$2,$3)',[ids.workspaceA,id,kid]);
    if(['executing','succeeded'].includes(state))await client.query("INSERT INTO operation_outbox(workspace_id,operation_id,connector_id,state,execution_id,started_at,deadline) VALUES($1,$2,$3,$4,$5,clock_timestamp(),clock_timestamp()+interval '30 seconds')",[ids.workspaceA,id,kid,state,randomUUID()]);
    await client.query("INSERT INTO operation_events(workspace_id,id,operation_id,actor_kind,actor_id,event) VALUES($1,$2,$3,'agent','test-client','proposed')",[ids.workspaceA,randomUUID(),id]);
  }
  await client.query("INSERT INTO console_entries(workspace_id,server_id,id,sequence,type,text) OVERRIDING SYSTEM VALUE VALUES($1,$2,$3,9007199254740993,'INFO',$4)",[ids.workspaceA,ids.serverA,randomUUID(),marker]);
  await client.query("SELECT setval('console_entries_sequence_seq',9007199254740993,true)");
  // An archived request may have been in flight: restore must not revive its slot.
  await acquireCapacity(pool,{kind:'api',workspaceId:ids.workspaceA});
  snapshot=await captureSnapshot(client,database);
},{timeout:120000});
after(async()=>{client?.release();await pool?.end();await cluster?.stop();});
async function target(suffix:string) {
  const name='sune_restore_'+suffix+'_'+randomUUID().replaceAll('-','').slice(0,8);await cluster.createDatabase(name);
  const db=cluster.getPgClient(name,'127.0.0.1');db.on('error',()=>{});await db.connect();return {name,db};
}
test('Encrypted archive authenticates bytes and rejects wrong keys, tampering and invalid format',()=>{
  const key=randomBytes(32),bytes=encryptSnapshot(snapshot,key);assert.equal(bytes.includes(Buffer.from(marker)),false);assert.deepEqual(decryptSnapshot(bytes,key),snapshot);
  assert.throws(()=>decryptSnapshot(bytes,randomBytes(32)),/BACKUP_AUTHENTICATION_FAILED/);
  const corrupt=Buffer.from(bytes);corrupt[corrupt.length-1]=corrupt[corrupt.length-1]!^1;assert.throws(()=>decryptSnapshot(corrupt,key),/BACKUP_AUTHENTICATION_FAILED/);
  assert.throws(()=>decryptSnapshot(Buffer.from('SUNEBK01'),key),/BACKUP_FORMAT_INVALID/);assert.throws(()=>encryptSnapshot(snapshot,Buffer.alloc(16)),/BACKUP_KEY_INVALID/);
});
test('Full-schema restore verifies all rows, preserves bigint and quarantines credentials and unexecuted jobs',async()=>{
  const {name,db}=await target('full'),url=new URL(config.databaseUrl);url.pathname='/'+name;const restoredPool=createPool({...config,databaseUrl:url.href});
  try {
    const proof=await restoreSnapshot(db,decryptSnapshot(encryptSnapshot(snapshot,Buffer.alloc(32,7)),Buffer.alloc(32,7)),name);
    assert.equal(proof.tables,30);assert.equal(proof.sourceDatabase,database);assert.equal(proof.capturedAt,snapshot.capturedAt);assert.equal(proof.sourceContentVerified,true);assert.equal(proof.quarantined,true);
    assert.equal((await db.query('SELECT max(sequence)::text AS value FROM console_entries')).rows[0].value,'9007199254740993');
    assert.equal((await db.query("SELECT nextval('console_entries_sequence_seq')::text AS value")).rows[0].value,'9007199254740994');
    assert.equal((await db.query('SELECT count(*)::int n FROM sessions WHERE revoked_at IS NULL')).rows[0].n,0);
    assert.equal((await db.query("SELECT count(*)::int n FROM agent_grants WHERE state='active'")).rows[0].n,0);
    assert.equal((await db.query('SELECT count(*)::int n FROM oidc_flows')).rows[0].n,0);
    assert.equal((await db.query('SELECT count(*)::int n FROM capacity_leases')).rows[0].n,0);
    assert.equal((await db.query('SELECT count(*)::int n FROM capacity_counters')).rows[0].n,0);
    assert.equal((await client.query('SELECT count(*)::int n FROM capacity_leases')).rows[0].n,2,'Restoring does not release original in-flight source slots');
    await assert.rejects(agentAccess(restoredPool,config,ids.instanceA,props,'test-client'),/Authorize this MCP/);
    await assert.rejects(connectorIdentity(restoredPool,kid,machineSecret),/Enroll an authorized/);
    const states=(await db.query('SELECT id,state,result_code FROM operations')).rows;
    assert.equal(states.find(r=>r.id===operationIds.pending).state,'unknown');assert.equal(states.find(r=>r.id===operationIds.approved).state,'unknown');assert.equal(states.find(r=>r.id===operationIds.executing).state,'unknown');assert.equal(states.find(r=>r.id===operationIds.succeeded).state,'succeeded');
    assert.equal((await db.query('SELECT count(*)::int n FROM operation_events WHERE code=\'RECOVERY_QUARANTINE\'')).rows[0].n,3);
    // Rehearsal does not revoke the source's user/client/connector.
    assert.equal((await client.query('SELECT revoked_at FROM sessions WHERE token_hash=$1',[hash(rawSession)])).rows[0].revoked_at,null);
    assert.equal((await connectorIdentity(pool,kid,machineSecret)).connectorId,kid);
    assert.equal((await agentAccess(pool,config,ids.instanceA,props,'test-client')).id,ids.serverA);
  }finally{await restoredPool.end();await db.end();}
});
test('Restore refuses a populated/wrong target, altered schema, unrecognized history and invalid sequence without partial DDL',async()=>{
  await assert.rejects(restoreSnapshot(client,{...snapshot,sourceDatabase:undefined} as unknown as Snapshot,database),/BACKUP_CONTENT_INVALID/);
  await assert.rejects(restoreSnapshot(client,snapshot,database),/ISOLATED_RESTORE_REQUIRED/);
  const a=await target('occupied');try{await a.db.query('CREATE TABLE keep_data(id int); INSERT INTO keep_data VALUES(1)');await assert.rejects(restoreSnapshot(a.db,snapshot,a.name),/EMPTY_RESTORE_TARGET_REQUIRED/);assert.equal((await a.db.query('SELECT id FROM keep_data')).rows[0].id,1);}finally{await a.db.end();}
  const b=await target('drift');try {
    await assert.rejects(restoreSnapshot(b.db,{...snapshot,schemaHash:'0'.repeat(64)},b.name),/RESTORE_SCHEMA_MISMATCH/);
    assert.equal((await b.db.query("SELECT count(*)::int n FROM pg_tables WHERE schemaname='public'")).rows[0].n,0);
    const history=snapshot.history.map((m,i)=>i?m:{...m,checksum:'0'.repeat(64)});await assert.rejects(restoreSnapshot(b.db,{...snapshot,history},b.name),/UNSUPPORTED_MIGRATION_HISTORY/);
    await assert.rejects(restoreSnapshot(b.db,{...snapshot,sequences:[{name:'console_entries_sequence_seq',lastValue:'1',isCalled:true}]},b.name),/BACKUP_SEQUENCE_INVALID/);
    assert.equal((await b.db.query("SELECT count(*)::int n FROM pg_tables WHERE schemaname='public'")).rows[0].n,0);
  }finally{await b.db.end();}
});
test('Backup supports the published four-migration schema and refuses additional application schemas',async()=>{
  const a=await target('prefix');try {
    const manifest=await migrationManifest();await a.db.query('CREATE TABLE schema_migrations(name text PRIMARY KEY,checksum text NOT NULL,applied_at timestamptz NOT NULL DEFAULT now())');
    for(const m of manifest.slice(0,4)){await a.db.query(m.source);await a.db.query('INSERT INTO schema_migrations(name,checksum) VALUES($1,$2)',[m.name,m.checksum]);}
    const old=await captureSnapshot(a.db,a.name);assert.equal(old.tables.length,23);assert.equal(old.history.length,4);
    const b=await target('old');try{assert.equal((await restoreSnapshot(b.db,old,b.name)).tables,23);}finally{await b.db.end();}
    await a.db.query('ALTER TABLE users ENABLE ROW LEVEL SECURITY');await assert.rejects(captureSnapshot(a.db,a.name),/UNSUPPORTED_APPLICATION_SCHEMA/);await a.db.query('ALTER TABLE users DISABLE ROW LEVEL SECURITY');
    await a.db.query('ALTER TABLE workspaces ADD COLUMN unexpected text');
    const drift=await captureSnapshot(a.db,a.name),c=await target('ddl');try{await assert.rejects(restoreSnapshot(c.db,drift,c.name),/RESTORE_SCHEMA_MISMATCH/);}finally{await c.db.end();}
    await a.db.query('CREATE SCHEMA extra; CREATE TABLE extra.private_auth(id int)');await assert.rejects(captureSnapshot(a.db,a.name),/UNSUPPORTED_APPLICATION_SCHEMA/);
  }finally{await a.db.end();}
});
test('Separate roles allow capture/maintenance while runtime and operators cannot approve, migrate or erase audit',async()=>{
  await client.query('SET ROLE sune_backup_reader');try{assert.equal((await captureSnapshot(client,database)).tables.length,30);await assert.rejects(client.query("UPDATE users SET display_name='changed'"),/permission denied/);}finally{await client.query('RESET ROLE');}
  await client.query('SET ROLE sune_runtime');try{await assert.rejects(client.query('DELETE FROM sessions'),/permission denied/);await assert.rejects(client.query('DELETE FROM operation_events'),/permission denied/);}finally{await client.query('RESET ROLE');}
  await client.query('SET ROLE sune_maintenance');try{await assert.rejects(client.query('UPDATE operations SET approval_hash=payload_hash'),/permission denied/);await assert.rejects(client.query('INSERT INTO operation_outbox SELECT * FROM operation_outbox'),/permission denied/);await assert.rejects(client.query('DELETE FROM audit_events'),/permission denied/);await assert.rejects(client.query('CREATE TABLE operator_bad(id int)'),/permission denied/);}finally{await client.query('RESET ROLE');}
  await client.query('GRANT UPDATE ON audit_events TO sune_backup_reader');await assert.rejects(grantOperationsPrivileges(client,database),/SAFE_OPERATIONS_ROLE_REQUIRED/);await client.query('REVOKE UPDATE ON audit_events FROM sune_backup_reader');
  await client.query('GRANT UPDATE(approval_hash) ON operations TO sune_maintenance');await assert.rejects(grantOperationsPrivileges(client,database),/SAFE_OPERATIONS_ROLE_REQUIRED/);await client.query('REVOKE UPDATE(approval_hash) ON operations FROM sune_maintenance');
  await grantOperationsPrivileges(client,database); // Safe retries preserve the restricted write profile.
});
test('Dry-run never deletes; apply batches expired data, retains replay/idempotency windows and referenced grants',async()=>{
  for(let i=0;i<3;i++)await client.query("INSERT INTO sessions(token_hash,user_id,csrf_token,expires_at) VALUES($1,$2,$3,clock_timestamp()-interval '8 days')",[hash(randomUUID()),ids.ownerA,marker]);
  const protectedGuard=hash(randomUUID()),oldGuard=hash(randomUUID());await client.query("INSERT INTO auth_exchange_guards(key_hash,expires_at) VALUES($1,clock_timestamp()+interval '1 day'),($2,clock_timestamp()-interval '8 days')",[protectedGuard,oldGuard]);
  const recentKey='recent-window-'+randomUUID();await client.query("INSERT INTO idempotency_records(principal_id,method,path,key,body_hash,resource_id,expires_at) VALUES($1,'POST','/window',$2,$3,$4,clock_timestamp()-interval '1 day')",[ids.ownerA,recentKey,hash(marker),randomUUID()]);
  const orphan=randomUUID();await client.query("INSERT INTO agent_grants(workspace_id,instance_id,id,user_id,client_id,binding_version,state,expires_at) VALUES($1,$2,$3,$4,'orphan',1,'revoked',clock_timestamp()-interval '31 days')",[ids.workspaceA,ids.instanceA,orphan,ids.ownerA]);
  await client.query("UPDATE agent_grants SET expires_at=clock_timestamp()-interval '31 days' WHERE id=$1",[gid]);
  await client.query("UPDATE operations SET expires_at=clock_timestamp()-interval '1 second' WHERE id IN ($1,$2)",[operationIds.pending,operationIds.approved]);
  await client.query("UPDATE operation_outbox SET deadline=clock_timestamp()-interval '1 second' WHERE operation_id=$1",[operationIds.executing]);
  const auditCount=(await client.query('SELECT count(*)::int n FROM audit_events')).rows[0].n;
  await client.query('SET ROLE sune_maintenance');try {
    const trips={observe:0,apply:0};let phase:'observe'|'apply'='observe';
    const measured=new Proxy(client,{get(target,key){
      if(key!=='query'){const value=Reflect.get(target,key);return typeof value==='function'?value.bind(target):value;}
      return (...args:unknown[])=>{trips[phase]++;return (target.query as Function).apply(target,args);};
    }});
    const dry=await maintenanceRun(measured,database);assert.equal(dry.mode,'dry-run');assert.equal(dry.due.sessions,3);assert.equal(dry.reconciled,0);
    assert.equal(dry.due.auth_exchange_guards,1);assert.equal(dry.due.idempotency_records,0);
    assert.equal(dry.due.agent_grants,1,'An expired grant referenced by operations remains protected');
    assert.equal(dry.due.operations,3);assert.deepEqual(dry.deleted,{});
    assert.ok(trips.observe<=16,`Observe must finish with bounded network round trips; received ${trips.observe}`);
    assert.equal((await client.query("SELECT state FROM operations WHERE id=$1",[operationIds.pending])).rows[0].state,'pending');
    assert.equal((await client.query('SELECT count(*)::int n FROM sessions WHERE expires_at<clock_timestamp()-interval \'7 days\'')).rows[0].n,3);
    phase='apply';
    const first=await maintenanceRun(measured,database,true,1);assert.equal(first.deleted.sessions,1);assert.equal(first.reconciled,1);
    assert.equal(first.due.sessions,dry.due.sessions);assert.equal(first.due.auth_exchange_guards,dry.due.auth_exchange_guards);
    assert.equal(first.due.agent_grants,dry.due.agent_grants);
    assert.ok(trips.apply>trips.observe,'Apply retains individual eligibility rechecks and bounded mutations');
    const second=await maintenanceRun(client,database,true,100);assert.equal(second.deleted.sessions,2);assert.equal(second.reconciled,2);
    assert.equal((await client.query('SELECT count(*)::int n FROM auth_exchange_guards WHERE key_hash=$1',[protectedGuard])).rows[0].n,1);
    assert.equal((await client.query('SELECT count(*)::int n FROM idempotency_records WHERE key=$1',[recentKey])).rows[0].n,1);
    assert.equal((await client.query('SELECT count(*)::int n FROM agent_grants WHERE id=$1',[gid])).rows[0].n,1);
    assert.equal((await client.query('SELECT count(*)::int n FROM agent_grants WHERE id=$1',[orphan])).rows[0].n,0);
    assert.equal((await client.query('SELECT state,result_code FROM operations WHERE id=$1',[operationIds.executing])).rows[0].result_code,'RECEIPT_TIMEOUT');
    assert.equal((await client.query('SELECT count(*)::int n FROM audit_events')).rows[0].n,auditCount);
    assert.equal((await maintenanceRun(client,database,true)).reconciled,0);
  }finally{await client.query('RESET ROLE');}
});
test('Maintenance skips a concurrent run and locked workspace without waiting behind live approval',async()=>{
  const blocker=await pool.connect();try {
    await blocker.query('BEGIN');await blocker.query('SELECT pg_advisory_xact_lock(581204304)');assert.equal((await maintenanceRun(client,database,true)).mode,'busy');await blocker.query('ROLLBACK');
    await client.query("UPDATE operations SET state='pending',result_code=NULL,finished_at=NULL WHERE id=$1",[operationIds.pending]);
    await blocker.query('BEGIN');await blocker.query('SELECT id FROM workspaces WHERE id=$1 FOR NO KEY UPDATE',[ids.workspaceA]);
    assert.equal((await maintenanceRun(client,database,true)).reconciled,0);await blocker.query('ROLLBACK');
    assert.equal((await maintenanceRun(client,database,true)).reconciled,1);
  }finally{await blocker.query('ROLLBACK');blocker.release();}
});
test('Operator status is aggregate-only, detects delayed/unavailable work and emits no source secrets/identities',async()=>{
  await client.query("UPDATE connector_reports SET received_at=clock_timestamp()-interval '1 minute' WHERE connector_id=$1",[kid]);
  const value=await operationsStatus(client,database),text=JSON.stringify(value);assert.equal(value.status,'degraded');assert.equal(value.counts.staleConnectors,1);assert.equal(value.migrations,10);
  for(const secret of [marker,rawSession,machineSecret,ids.ownerA,ids.workspaceA,kid,gid,config.databaseUrl])assert.equal(text.includes(secret),false);
  await assert.rejects(operationsStatus(client,'wrong_database'),/DATABASE_TARGET_MISMATCH/);await assert.rejects(maintenanceRun(client,database,true,1001),/MAINTENANCE_BATCH_INVALID/);
});
test('Operator CLI rejects ambiguous/destructive arguments and rehearses the saved encrypted archive on owned loopback',{timeout:180000},async()=>{
  for(const args of [['maintenance','--database','sune_ops_test','--apply','--apply'],['status','--database','name;DROP'],['rehearse','--file','x','--database','sune_production'],['backup','--database','x','--apply']])assert.throws(()=>parseOperationsArgs(args));
  const cli=resolve('dist/scripts/operations-cli.js'),keyResult=JSON.parse((await runFile(process.execPath,[cli,'key-init'],{windowsHide:true,timeout:30000})).stdout);
  const directory=await mkdtemp(resolve('.local','cli-test-')),envFile=join(directory,'test.env');
  await writeFile(envFile,`SUNE_BACKUP_KEY_FILE=${JSON.stringify(keyResult.keyFile)}\nSUNE_OPS_DATABASE_URL=${JSON.stringify(config.databaseUrl)}\n`,{mode:0o600});
  const env={...process.env,SUNE_OPERATIONS_ENV_FILE:envFile};
  const saved=JSON.parse((await runFile(process.execPath,[cli,'backup','--database',database],{env,windowsHide:true,timeout:30000})).stdout);assert.equal(saved.encrypted,true);assert.equal(saved.restoreVerified,false);
  const bytes=await readFile(saved.archiveFile);assert.equal(bytes.includes(Buffer.from(marker)),false);
  const result=(await runFile(process.execPath,[cli,'rehearse','--file',saved.archiveFile],{env,windowsHide:true,timeout:120000})).stdout;
  const proof=JSON.parse(result);assert.equal(proof.quarantined,true);assert.equal(proof.sourceContentVerified,true);assert.equal(proof.archiveSha256,saved.archiveSha256);
  assert.equal(result.includes(marker),false);assert.equal(result.includes(config.databaseUrl),false);
});
test('Repeatable-read capture keeps related tables consistent during a concurrent committed change',async()=>{
  const oldUser=(await client.query('SELECT display_name FROM users WHERE id=$1',[ids.ownerA])).rows[0].display_name;
  const oldWorkspace=(await client.query('SELECT name FROM workspaces WHERE id=$1',[ids.workspaceA])).rows[0].name;
  let changed=false;
  const instrumented=new Proxy(client,{get(target,key){if(key!=='query'){const value=Reflect.get(target,key);return typeof value==='function'?value.bind(target):value;}
    return async(...args:unknown[])=>{const result=await (target.query as Function)(...args);if(!changed && typeof args[0]==='string' && args[0].startsWith('DECLARE')){changed=true;const writer=await pool.connect();try{await writer.query('BEGIN');await writer.query("UPDATE users SET display_name='after snapshot' WHERE id=$1",[ids.ownerA]);await writer.query("UPDATE workspaces SET name='after snapshot' WHERE id=$1",[ids.workspaceA]);await writer.query('COMMIT');}finally{writer.release();}}return result;};}});
  const value=await captureSnapshot(instrumented,database);
  const user=value.tables.find(t=>t.name==='users')!.rows.map(r=>JSON.parse(r)).find(r=>r.id===ids.ownerA);
  const workspace=value.tables.find(t=>t.name==='workspaces')!.rows.map(r=>JSON.parse(r)).find(r=>r.id===ids.workspaceA);
  assert.equal(user.display_name,oldUser);assert.equal(workspace.name,oldWorkspace);assert.equal(changed,true);
});
