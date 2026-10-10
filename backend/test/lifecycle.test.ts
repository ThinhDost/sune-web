import { before, after, test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createServer as socketServer } from 'node:net';
import { randomBytes, randomUUID } from 'node:crypto';
import type pg from 'pg';
import { LocalPostgres } from '../scripts/local-postgres.js';
import { readConfig, type Config } from '../src/config.js';
import { createPool } from '../src/db.js';
import { migrate, migrationManifest } from '../src/migrate.js';
import { migrateNeon } from '../scripts/neon-setup.js';
import { buildApp } from '../src/app.js';
import { issueSession } from '../src/sessions.js';
import { seedFixtures, fixtureIds as ids } from '../src/fixtures.js';
import { verifyHost, VerificationError, type HostVerifier, type VerifiedHost } from '../src/host-verifier.js';
import { grantRuntimePrivileges } from '../src/runtime-privileges.js';

let cluster:LocalPostgres,pool:pg.Pool,config:Config,app:Awaited<ReturnType<typeof buildApp>>;
let cookie:string,otherCookie:string,csrf:string;
const trusted:HostVerifier=async binding=>({externalServerId:'test-deployment-'+binding.connectionId,capabilities:['get_server_status'],provenance:'fixture'});
let verifier:HostVerifier=trusted;
before(async()=>{
  const socket=socketServer();await new Promise<void>(done=>socket.listen(0,'127.0.0.1',done));const address=socket.address();if(!address || typeof address==='string')throw new Error('No port');await new Promise<void>(done=>socket.close(()=>done()));
  const password=randomBytes(24).toString('hex');
  cluster=new LocalPostgres({databaseDir:await mkdtemp(join(tmpdir(),'sune-lifecycle-')),port:address.port,user:'sune_test',password,persistent:true,createPostgresUser:false,authMethod:'scram-sha-256',postgresFlags:['-h','127.0.0.1'],initdbFlags:['--encoding=UTF8','--locale=C'],onLog:()=>{},onError:()=>{}});
  await cluster.initialise();await cluster.start();await cluster.createDatabase('sune_lifecycle');
  config=readConfig({NODE_ENV:'test',DATABASE_URL:`postgresql://sune_test:${password}@127.0.0.1:${address.port}/sune_lifecycle`,ALLOW_FIXTURES:'true'});
  pool=createPool(config);await migrate(pool);await seedFixtures(pool,config);
  app=await buildApp(pool,config,{rateLimits:false,hostVerifier:(binding,signal)=>verifier(binding,signal)});
  cookie='sune_session='+await issueSession(pool,ids.ownerA);otherCookie='sune_session='+await issueSession(pool,ids.ownerB);
  csrf=(await app.inject({url:'/api/v1/session',headers:{cookie}})).json().data.csrfToken;
},{timeout:120000});
after(async()=>{if(app)await app.close();if(pool)await pool.end();if(cluster)await cluster.stop();});
const base=(workspaceId:string)=>'/api/v1/workspaces/'+workspaceId;
const write=(url:string,payload:Record<string,unknown>={},revision?:number,key:string=randomUUID(),method:'POST'|'PATCH'='POST',target=app)=>target.inject({url,method,payload,headers:{cookie,origin:config.origin,'x-csrf-token':csrf,'idempotency-key':key,...(revision===undefined?{}:{'if-match':`"${revision}"`})}});
const get=(url:string,session=cookie)=>app.inject({url,headers:{cookie:session}});
async function workspace() {const r=await write('/api/v1/workspaces',{name:'Lifecycle test'});assert.equal(r.statusCode,201,r.body);return r.json().data.id as string;}
async function draft(workspaceId:string) {const r=await write(base(workspaceId)+'/connections',{hostType:'rcon',mode:'connector'});assert.equal(r.statusCode,201,r.body);return r.json().data;}
async function server(workspaceId:string,label='Survival') {
  const host=await draft(workspaceId),check=await write(base(workspaceId)+'/connections/'+host.id+'/checks',{},host.revision);
  assert.equal(check.statusCode,201,check.body);assert.equal(check.json().data.state,'succeeded');
  const result=await write(base(workspaceId)+'/servers',{name:label,connectionId:host.id,checkId:check.json().data.id});assert.equal(result.statusCode,201,result.body);
  return {host,check:check.json().data,server:result.json().data};
}

test('Migration upgrades a stamped foundation database and preserves application data',async()=>{
  await cluster.createDatabase('sune_upgrade');const url=new URL(config.databaseUrl);url.pathname='/sune_upgrade';const db=createPool({...config,databaseUrl:url.href}),client=await db.connect();
  try {
    const first=(await migrationManifest())[0]!;
    await client.query('CREATE TABLE schema_migrations(name text PRIMARY KEY,checksum text NOT NULL,applied_at timestamptz NOT NULL DEFAULT now())');
    await client.query(first.source);await client.query('INSERT INTO schema_migrations(name,checksum) VALUES($1,$2)',[first.name,first.checksum]);
    await client.query('INSERT INTO users(id,display_name) VALUES($1,$2)',[ids.ownerA,'Keep this user']);
    assert.equal((await migrateNeon(client,'sune_upgrade')).publicTableCount,20);
    assert.equal((await client.query('SELECT display_name FROM users WHERE id=$1',[ids.ownerA])).rows[0].display_name,'Keep this user');
    await client.query("DELETE FROM schema_migrations WHERE name='001_foundation.sql'");
    await assert.rejects(migrateNeon(client,'sune_upgrade'),/Unrecognized migration history/);
    assert.equal((await client.query('SELECT count(*)::int AS n FROM users')).rows[0].n,1);
  }finally{client.release();await db.end();}
});
test('Connection drafts require session, CSRF, strict schema, current role and opaque idempotency key',async()=>{
  const root=base(ids.workspaceA)+'/connections';
  assert.equal((await app.inject({url:root,method:'POST',payload:{hostType:'rcon',mode:'connector'}})).statusCode,401);
  assert.equal((await app.inject({url:root,method:'POST',payload:{hostType:'rcon',mode:'connector'},headers:{cookie}})).statusCode,403);
  assert.equal((await write(root,{hostType:'rcon',mode:'connector',state:'ready'})).statusCode,400);
  assert.equal((await write(root,{hostType:'rcon',mode:'connector'},undefined,'short')).statusCode,400);
  const viewer='sune_session='+await issueSession(pool,ids.viewerA),token=(await get('/api/v1/session',viewer)).json().data.csrfToken;
  assert.equal((await app.inject({url:root,method:'POST',payload:{hostType:'rcon',mode:'connector'},headers:{cookie:viewer,origin:config.origin,'x-csrf-token':token,'idempotency-key':randomUUID()}})).statusCode,403);
});
test('Concurrent draft retries create one resource and one audit event; changed bodies conflict',async()=>{
  const wid=await workspace(),path=base(wid)+'/connections',key=randomUUID(),body={hostType:'vps',mode:'connector'};
  const replies=await Promise.all([write(path,body,undefined,key),write(path,body,undefined,key)]);
  assert.ok(replies.every(r=>r.statusCode===201));assert.equal(replies[0]!.json().data.id,replies[1]!.json().data.id);
  assert.equal((await pool.query("SELECT count(*)::int AS n FROM audit_events WHERE workspace_id=$1 AND action='connection.created'",[wid])).rows[0].n,1);
  assert.equal((await write(path,{hostType:'rcon',mode:'connector'},undefined,key)).statusCode,409);
  await pool.query('DELETE FROM memberships WHERE workspace_id=$1 AND user_id=$2',[wid,ids.ownerA]);
  assert.equal((await write(path,body,undefined,key)).statusCode,404);
});
test('Connection/check metadata is tenant scoped and never accepts credentials from another workspace',async()=>{
  const wid=await workspace(),host=await draft(wid),path=base(wid)+'/connections/'+host.id;
  assert.equal((await get(path,otherCookie)).statusCode,404);assert.equal((await get(base(wid)+'/connections',otherCookie)).statusCode,404);
  const ref=randomUUID();await pool.query("INSERT INTO host_credential_refs(workspace_id,id,state) VALUES($1,$2,'active')",[ids.workspaceB,ref]);
  assert.equal((await write(base(wid)+'/connections',{hostType:'panel',mode:'existing_mcp',endpoint:'https://host.example/mcp',credentialRef:ref})).statusCode,404);
  for(const endpoint of ['http://host.example/mcp','https://user:secret@host.example/mcp','https://127.0.0.1/mcp','https://host.example/mcp?token=secret','https://host.example:25240/mcp','https://server.local/mcp']) {
    assert.equal((await write(base(wid)+'/connections',{hostType:'panel',mode:'existing_mcp',endpoint,credentialRef:ref})).statusCode,400,endpoint);
  }
});
test('Unconfigured verification fails truthfully; client cannot forge verification or register a draft',async()=>{
  const isolated=await buildApp(pool,config,{rateLimits:false});try {
    const wid=await workspace(),host=await draft(wid),path=base(wid)+'/connections/'+host.id+'/checks',key=randomUUID();
    const r=await write(path,{},host.revision,key,'POST',isolated);assert.equal(r.statusCode,201,r.body);assert.equal(r.json().data.state,'failed');assert.equal(r.json().data.errorCode,'HOST_ADAPTER_NOT_CONFIGURED');
    assert.equal((await write(path,{testOutcome:'success'},host.revision)).statusCode,400);
    assert.equal((await write(base(wid)+'/servers',{name:'Unverified',connectionId:host.id,checkId:r.json().data.id})).statusCode,409);
    assert.equal((await write(path,{},host.revision,key,'POST',isolated)).json().data.id,r.json().data.id);
  }finally{await isolated.close();}
});
test('Verification validates responses, excludes write tools and times out noncooperative adapters',async()=>{
  const b={workspaceId:ids.workspaceA,connectionId:ids.connectionA,bindingVersion:1,mode:'connector' as const,endpoint:null,credentialRef:null};
  const bad:HostVerifier=async()=>({externalServerId:'host',capabilities:['get_server_status','restart_server'],provenance:'adapter'});
  await assert.rejects(verifyHost(config,b,bad),e=>e instanceof VerificationError && e.code==='INVALID_HOST_RESPONSE');
  await assert.rejects(verifyHost({...config,fixtures:false},b,trusted),e=>e instanceof VerificationError && e.code==='INVALID_HOST_RESPONSE');
  let signal:AbortSignal|undefined;
  await assert.rejects(verifyHost(config,b,async(_b,s)=>{signal=s;return new Promise<VerifiedHost>(()=>{});},10),e=>e instanceof VerificationError && e.code==='HOST_TIMEOUT');assert.equal(signal!.aborted,true);
});
test('Cancellation wins over a late verification result without making the host ready',async()=>{
  const wid=await workspace(),host=await draft(wid),path=base(wid)+'/connections/'+host.id;
  let resolve!:(result:VerifiedHost)=>void,entered!:()=>void;const called=new Promise<void>(done=>{entered=done;});
  verifier=async()=>{entered();return new Promise<VerifiedHost>(done=>{resolve=done;});};
  const pending=write(path+'/checks',{},host.revision);await called;
  try {
    const row=(await pool.query("SELECT * FROM connection_checks WHERE connection_id=$1 AND state='checking'",[host.id])).rows[0];
    const r=await write(path+'/checks/'+row.id+'/cancel',{},row.revision);assert.equal(r.statusCode,200,r.body);
    resolve(await trusted({workspaceId:wid,connectionId:host.id,bindingVersion:1,mode:'connector',endpoint:null,credentialRef:null},new AbortController().signal));
    assert.equal((await pending).json().data.state,'cancelled');assert.equal((await get(path)).json().data.state,'draft');
    assert.equal((await get(path+'/checks/'+row.id,otherCookie)).statusCode,404);
  }finally{verifier=trusted;}
});
test('Membership removal while verification runs cancels the result and refuses the response',async()=>{
  const wid=await workspace(),host=await draft(wid);let resolve!:(result:VerifiedHost)=>void,entered!:()=>void;const called=new Promise<void>(done=>{entered=done;});
  verifier=async()=>{entered();return new Promise<VerifiedHost>(done=>{resolve=done;});};const pending=write(base(wid)+'/connections/'+host.id+'/checks',{},host.revision);await called;
  try {
    await pool.query('DELETE FROM memberships WHERE workspace_id=$1 AND user_id=$2',[wid,ids.ownerA]);
    resolve({externalServerId:'removed-user-host',capabilities:['get_server_status'],provenance:'fixture'});
    assert.equal((await pending).statusCode,404);assert.equal((await pool.query('SELECT state FROM connection_checks WHERE connection_id=$1',[host.id])).rows[0].state,'cancelled');
  }finally{verifier=trusted;}
});
test('Registration re-verifies binding, rejects expired checks and creates no observations',async()=>{
  const wid=await workspace(),host=await draft(wid),check=await write(base(wid)+'/connections/'+host.id+'/checks',{},1),body={name:' Survival ',connectionId:host.id,checkId:check.json().data.id};
  verifier=async()=>({externalServerId:'different-server',capabilities:['get_server_status'],provenance:'fixture'});
  try{assert.equal((await write(base(wid)+'/servers',body)).statusCode,409);}finally{verifier=trusted;}
  const key=randomUUID(),created=await write(base(wid)+'/servers',body,undefined,key);assert.equal(created.statusCode,201,created.body);
  assert.equal(created.json().data.name,'Survival');assert.equal((await write(base(wid)+'/servers',body,undefined,key)).json().data.id,created.json().data.id);
  assert.equal((await write(base(wid)+'/servers',body)).json().error.code,'CONNECTION_ALREADY_REGISTERED');
  const snapshot=(await get(base(wid)+'/servers/'+created.json().data.id+'/snapshot')).json().data;
  assert.equal(snapshot.freshness.state,'unavailable');assert.ok(Object.values(snapshot.metrics).every(value=>value===null));
  assert.equal(snapshot.capabilities.find((c:any)=>c.tool==='get_online_players').supported,false);
  assert.equal((await get(base(wid)+'/servers/'+created.json().data.id+'/players')).json().data.availability,'unsupported');
  const other=await draft(wid),proof=await write(base(wid)+'/connections/'+other.id+'/checks',{},1);
  await pool.query("UPDATE connection_checks SET valid_until=now()-interval '1 second' WHERE id=$1",[proof.json().data.id]);
  assert.equal((await write(base(wid)+'/servers',{name:'Expired',connectionId:other.id,checkId:proof.json().data.id})).statusCode,409);
});
test('Server naming/revisions are normalized and stale edits fail',async()=>{
  const wid=await workspace(),a=await server(wid,'Café'),b=await server(wid,'Creative');const path=base(wid)+'/servers/'+b.server.id;
  assert.equal((await write(path,{name:'CAFE\u0301'},1,randomUUID(),'PATCH')).statusCode,409);
  const renamed=await write(path,{name:'Creative 2'},1,randomUUID(),'PATCH');assert.equal(renamed.statusCode,200,renamed.body);
  assert.equal((await write(path,{name:'Creative 3'},1,randomUUID(),'PATCH')).statusCode,412);
  assert.equal((await write(path,{name:'Creative 3'},undefined,randomUUID(),'PATCH')).statusCode,428);
  assert.equal((await get(base(wid)+'/servers/'+a.server.id)).headers.etag,'"1"');
});
test('Workspace locking prevents concurrent instance quota oversubscription; revoke is terminal',async()=>{
  const wid=await workspace(),a=await server(wid,'A'),b=await server(wid,'B'),path=base(wid)+'/mcp-instances';
  const r=await Promise.all([write(path,{serverId:a.server.id}),write(path,{serverId:b.server.id})]);assert.deepEqual(r.map(x=>x.statusCode).sort(),[201,409]);
  const value=r.find(x=>x.statusCode===201)!.json().data,instancePath='/api/v1/mcp-instances/'+value.id;
  assert.equal(value.state,'draft');assert.equal((await write(instancePath,{state:'ready'},1,randomUUID(),'PATCH')).statusCode,503);
  assert.equal((await get(instancePath,otherCookie)).statusCode,404);
  const key=randomUUID(),revoked=await write(instancePath,{state:'revoked'},1,key,'PATCH');assert.equal(revoked.statusCode,200,revoked.body);
  assert.equal((await write(instancePath,{state:'revoked'},1,key,'PATCH')).json().data.revision,2);
  assert.equal((await write(instancePath,{state:'suspended'},2,randomUUID(),'PATCH')).json().error.code,'INSTANCE_REVOKED');
  const next=await write(path,{serverId:value.serverId});assert.equal(next.statusCode,201,next.body);assert.notEqual(next.json().data.id,value.id);
});
test('Changing host binding cancels proof and suspends instances; revoke prevents future checks',async()=>{
  const wid=await workspace(),ref=randomUUID();await pool.query("INSERT INTO host_credential_refs(workspace_id,id,state) VALUES($1,$2,'active')",[wid,ref]);
  const draft=await write(base(wid)+'/connections',{hostType:'panel',mode:'existing_mcp',endpoint:'https://host.example/mcp',credentialRef:ref}),host=draft.json().data,path=base(wid)+'/connections/'+host.id;
  const proof=await write(path+'/checks',{},1),registered=await write(base(wid)+'/servers',{name:'Bound host',connectionId:host.id,checkId:proof.json().data.id});assert.equal(registered.statusCode,201,registered.body);
  const created=await write(base(wid)+'/mcp-instances',{serverId:registered.json().data.id}),iid=created.json().data.id;
  const current=(await get(path)).json().data,changed=await write(path,{endpoint:'https://other.example/mcp',credentialRef:ref},current.revision,randomUUID(),'PATCH');assert.equal(changed.statusCode,200,changed.body);
  assert.equal(changed.json().data.bindingVersion,2);assert.equal((await get(path+'/checks/'+proof.json().data.id)).json().data.state,'cancelled');
  const instance=(await get('/api/v1/mcp-instances/'+iid)).json().data;assert.equal(instance.state,'suspended');assert.equal(instance.bindingVersion,1);
  const revoked=await write(path+'/revoke',{},changed.json().data.revision);assert.equal(revoked.statusCode,200);
  assert.equal((await write(path+'/checks',{},revoked.json().data.revision)).json().error.code,'CONNECTION_REVOKED');
});
test('Registration refuses a connection revoked during final host verification',async()=>{
  const wid=await workspace(),host=await draft(wid),path=base(wid)+'/connections/'+host.id,proof=await write(path+'/checks',{},1);
  let resolve!:(result:VerifiedHost)=>void,entered!:()=>void;const called=new Promise<void>(done=>{entered=done;});
  verifier=async()=>{entered();return new Promise<VerifiedHost>(done=>{resolve=done;});};
  const pending=write(base(wid)+'/servers',{name:'Late registration',connectionId:host.id,checkId:proof.json().data.id});await called;
  try {
    const current=(await get(path)).json().data;assert.equal((await write(path+'/revoke',{},current.revision)).statusCode,200);
    resolve({externalServerId:'test-deployment-'+host.id,capabilities:['get_server_status'],provenance:'fixture'});
    assert.equal((await pending).statusCode,409);assert.equal((await pool.query('SELECT count(*)::int AS n FROM servers WHERE workspace_id=$1',[wid])).rows[0].n,0);
  }finally{verifier=trusted;}
});
test('Lifecycle works with the restricted production grant set while migration/audit changes remain forbidden',async()=>{
  const password=randomBytes(24).toString('hex');await pool.query(`CREATE ROLE sune_runtime LOGIN PASSWORD '${password}' NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS`);
  const client=await pool.connect();try{await grantRuntimePrivileges(client);}finally{client.release();}
  const url=new URL(config.databaseUrl);url.username='sune_runtime';url.password=password;const runtime=createPool({...config,databaseUrl:url.href});
  const limited=await buildApp(runtime,config,{rateLimits:false,hostVerifier:trusted});
  try {
    const created=await write('/api/v1/workspaces',{name:'Restricted role'},undefined,randomUUID(),'POST',limited);assert.equal(created.statusCode,201,created.body);const wid=created.json().data.id;
    const host=await write(base(wid)+'/connections',{hostType:'rcon',mode:'connector'},undefined,randomUUID(),'POST',limited);assert.equal(host.statusCode,201,host.body);const path=base(wid)+'/connections/'+host.json().data.id;
    const proof=await write(path+'/checks',{},1,randomUUID(),'POST',limited);assert.equal(proof.statusCode,201,proof.body);assert.equal(proof.json().data.state,'succeeded');
    const registered=await write(base(wid)+'/servers',{name:'Restricted',connectionId:host.json().data.id,checkId:proof.json().data.id},undefined,randomUUID(),'POST',limited);assert.equal(registered.statusCode,201,registered.body);
    const instance=await write(base(wid)+'/mcp-instances',{serverId:registered.json().data.id},undefined,randomUUID(),'POST',limited);assert.equal(instance.statusCode,201,instance.body);
    assert.equal((await write('/api/v1/mcp-instances/'+instance.json().data.id,{state:'revoked'},1,randomUUID(),'PATCH',limited)).statusCode,200);
    await assert.rejects(runtime.query("UPDATE audit_events SET action='tampered'"),/permission denied/);
    await assert.rejects(runtime.query("UPDATE schema_migrations SET checksum='tampered'"),/permission denied/);
    await assert.rejects(runtime.query("INSERT INTO host_credential_refs(workspace_id,id,state) VALUES($1,$2,'active')",[wid,randomUUID()]),/permission denied/);
    await assert.rejects(runtime.query('CREATE TABLE forbidden_runtime_table(id integer)'),/permission denied/);
  }finally{await limited.close();await runtime.end();}
});
