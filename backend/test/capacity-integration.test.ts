import { before,after,beforeEach,test } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes,randomUUID } from 'node:crypto';
import { createServer } from 'node:net';
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type pg from 'pg';
import { LocalPostgres } from '../scripts/local-postgres.js';
import { createPool } from '../src/db.js';
import { readConfig,type Config } from '../src/config.js';
import { migrate } from '../src/migrate.js';
import { seedFixtures,fixtureIds as ids } from '../src/fixtures.js';
import { grantRuntimePrivileges } from '../src/runtime-privileges.js';
import { buildApp } from '../src/app.js';
import { issueSession } from '../src/sessions.js';
import { hash } from '../src/security.js';
import { policyDefaults } from '../src/registry.js';
import { proposeOperation } from '../src/operations.js';
import { acquireCapacity,CAPACITY_LIMITS,type CapacityKind } from '../src/capacity.js';

let cluster:LocalPostgres,pool:pg.Pool,runtime:pg.Pool,config:Config,app:Awaited<ReturnType<typeof buildApp>>,cookie:string,csrf:string;
const root='/api/v1/workspaces/'+ids.workspaceA;
before(async()=>{
  const socket=createServer();await new Promise<void>(done=>socket.listen(0,'127.0.0.1',done));
  const port=(socket.address() as {port:number}).port;await new Promise<void>(done=>socket.close(()=>done()));
  const password=randomBytes(24).toString('hex');
  cluster=new LocalPostgres({databaseDir:await mkdtemp(join(tmpdir(),'sune-capacity-http-')),port,user:'sune_test',password,persistent:true,
    createPostgresUser:false,authMethod:'scram-sha-256',postgresFlags:['-h','127.0.0.1'],initdbFlags:['--encoding=UTF8','--locale=C'],onLog:()=>{},onError:()=>{}});
  await cluster.initialise();await cluster.start();await cluster.createDatabase('sune_capacity_http');
  config=readConfig({NODE_ENV:'test',DATABASE_URL:`postgresql://sune_test:${password}@127.0.0.1:${port}/sune_capacity_http`,ALLOW_FIXTURES:'true'});
  pool=createPool(config);await migrate(pool);await seedFixtures(pool,config);
  const client=await pool.connect(),runtimePassword=randomBytes(24).toString('hex');
  try{await client.query(`CREATE ROLE sune_runtime LOGIN PASSWORD '${runtimePassword}'`);await client.query('REVOKE CREATE ON SCHEMA public FROM PUBLIC');await grantRuntimePrivileges(client);}finally{client.release();}
  runtime=createPool({...config,databaseUrl:`postgresql://sune_runtime:${runtimePassword}@127.0.0.1:${port}/sune_capacity_http`});
  app=await buildApp(runtime,config,{rateLimits:false,mcpAvailable:true});
},{timeout:120000});
after(async()=>{await app?.close();await runtime?.end();await pool?.end();await cluster?.stop();});
beforeEach(async()=>{
  await pool.query('TRUNCATE capacity_leases,capacity_counters');
  const raw=await issueSession(pool,ids.ownerA);cookie='sune_session='+raw;
  csrf=(await pool.query('SELECT csrf_token FROM sessions WHERE token_hash=$1',[hash(raw)])).rows[0].csrf_token;
});
const get=(url:string)=>app.inject({method:'GET',url,headers:{cookie}});
const write=(url:string,payload:object={},revision=1,extra:Record<string,string>={})=>app.inject({method:'POST',url,payload,
  headers:{cookie,origin:config.origin,'x-csrf-token':csrf,'idempotency-key':randomUUID(),'if-match':`"${revision}"`,...extra}});
const counters=()=>pool.query('SELECT kind,scope_key,used FROM capacity_counters ORDER BY kind,scope_key').then(result=>result.rows);
async function noLeases(){
  // Fastify sends the response before asynchronous onResponse hooks finish.
  // Require prompt cleanup, well before the 120-second crash fallback.
  const deadline=Date.now()+1000;let active=0;
  do{active=(await pool.query('SELECT count(*)::int n FROM capacity_leases')).rows[0].n;if(!active)return;await new Promise(done=>setTimeout(done,10));}while(Date.now()<deadline);
  assert.equal(active,0,'HTTP response hooks should promptly release all admission leases');
}
async function exhaust(kind:CapacityKind,workspaceId:string){
  await (await acquireCapacity(runtime,{kind,workspaceId})).release();
  await pool.query('UPDATE capacity_counters SET used=$3,window_start=clock_timestamp() WHERE kind=$1 AND scope_key=$2',[kind,'workspace:'+workspaceId,CAPACITY_LIMITS[kind].workspace.requests]);
}
async function host(){
  const wid=randomUUID(),cid=randomUUID(),sid=randomUUID(),iid=randomUUID(),kid=randomUUID(),gid=randomUUID(),deployment=randomUUID(),credential=randomBytes(32).toString('base64url'),clientId='capacity-'+randomUUID();
  await pool.query("INSERT INTO workspaces(id,name) VALUES($1,'Capacity host')",[wid]);
  await pool.query("INSERT INTO memberships(workspace_id,user_id,role) VALUES($1,$2,'owner')",[wid,ids.ownerA]);
  await pool.query("INSERT INTO workspace_entitlements(workspace_id,instance_limit,plan_version,status) VALUES($1,1,'capacity-test','active')",[wid]);
  await pool.query("INSERT INTO connections(workspace_id,id,host_type,mode,state,provenance,capabilities) VALUES($1,$2,'rcon','connector','ready','adapter',$3)",[wid,cid,JSON.stringify(['get_server_status','get_online_players','send_message','save_world'])]);
  await pool.query("INSERT INTO servers(workspace_id,id,name,normalized_name,connection_id,external_server_id) VALUES($1,$2,'Capacity Minecraft','capacity minecraft',$3,$4)",[wid,sid,cid,'connector:'+deployment]);
  await pool.query('INSERT INTO policies(workspace_id,server_id,rules) VALUES($1,$2,$3)',[wid,sid,{...policyDefaults,messages:'approval',commands:'approval'}]);
  await pool.query("INSERT INTO mcp_instances(workspace_id,id,server_id,state) VALUES($1,$2,$3,'ready')",[wid,iid,sid]);
  await pool.query("INSERT INTO agent_grants(workspace_id,instance_id,id,user_id,client_id,binding_version,state,expires_at,scopes) VALUES($1,$2,$3,$4,$5,1,'active',clock_timestamp()+interval '7 days',ARRAY['mcp:read','mcp:write'])",[wid,iid,gid,ids.ownerA,clientId]);
  await pool.query("INSERT INTO connectors(workspace_id,connection_id,id,deployment_id,binding_version,credential_hash,state) VALUES($1,$2,$3,$4,1,$5,'active')",[wid,cid,kid,deployment,hash(credential)]);
  await pool.query("INSERT INTO connector_reports(workspace_id,connector_id,body,last_observed_at) VALUES($1,$2,$3,clock_timestamp()-interval '1 second')",[wid,kid,{connectionState:'connected',observedAt:new Date(Date.now()-1000).toISOString(),writeTools:['send_message','save_world']}]);
  return {wid,cid,sid,iid,kid,gid,deployment,credential,clientId,props:{workspaceId:wid,instanceId:iid,grantId:gid,userId:ids.ownerA,bindingVersion:1},root:'/api/v1/workspaces/'+wid,machine:'/api/v1/connectors/'+kid};
}
type Host=Awaited<ReturnType<typeof host>>;
const report=(f:Host,sequence='1')=>({version:1,sequence,deploymentId:f.deployment,connectionState:'connected',observedAt:new Date().toISOString(),sample:{playersOnline:0,maxPlayers:20,players:[]}});
const machine=(f:Host,suffix:string,payload:object,credential=f.credential)=>app.inject({method:'POST',url:f.machine+suffix,payload,headers:{authorization:'Bearer '+credential}});

// These HTTP tests cover the boundary between trusted domain identity and global
// admission; the capacity unit tests separately exercise its SQL race algorithm.
test('Foreign workspace/instance URLs and malformed identifiers never allocate a victim bucket',async()=>{
  assert.equal((await get('/api/v1/workspaces/'+ids.workspaceB+'/servers')).statusCode,404);
  assert.equal((await get('/api/v1/mcp-instances/'+ids.instanceB)).statusCode,404);
  assert.equal((await get('/api/v1/workspaces/not-a-uuid/servers')).statusCode,400);
  assert.equal((await get('/api/v1/mcp-instances/not-a-uuid')).statusCode,400);
  assert.deepEqual(await counters(),[]);await noLeases();
});

test('Authorized API scopes use the database workspace and release leases without spending MCP quota',async()=>{
  const response=await get(root+'/servers');assert.equal(response.statusCode,200,response.body);
  const instance=await get('/api/v1/mcp-instances/'+ids.instanceA);assert.equal(instance.statusCode,200,instance.body);
  assert.deepEqual(await counters(),[{kind:'api',scope_key:'global',used:2},{kind:'api',scope_key:'workspace:'+ids.workspaceA,used:2}]);
  const mcp=await acquireCapacity(runtime,{kind:'mcp',workspaceId:ids.workspaceA,instanceId:ids.instanceA});await mcp.release();
  const rows=await counters();assert.equal(rows.filter(row=>row.kind==='api').length,2);assert.equal(rows.filter(row=>row.kind==='mcp').length,3);await noLeases();
});

test('Schema failures, domain conflicts and CSRF rejection do not leak active HTTP capacity',async()=>{
  const invalid=await app.inject({method:'PATCH',url:root,payload:{name:'Updated',unexpected:true},headers:{cookie,origin:config.origin,'x-csrf-token':csrf,'if-match':'"1"'}});
  assert.equal(invalid.statusCode,400,invalid.body);await noLeases();
  const conflict=await app.inject({method:'PATCH',url:root,payload:{name:'Updated'},headers:{cookie,origin:config.origin,'x-csrf-token':csrf,'if-match':'"999"'}});
  assert.equal(conflict.statusCode,412,conflict.body);await noLeases();
  const before=await counters();const rejected=await write(root+'/connections',{hostType:'rcon',mode:'connector'},1,{'x-csrf-token':'invalid'});
  assert.equal(rejected.statusCode,403,rejected.body);assert.deepEqual(await counters(),before);await noLeases();
  assert.equal((await get(root+'/servers')).statusCode,200);await noLeases();
});

test('Missing admission storage fails closed with retry guidance and recovers after schema repair',async()=>{
  await pool.query('ALTER TABLE capacity_counters RENAME TO capacity_counters_unavailable');
  try{
    const response=await get(root+'/servers');assert.equal(response.statusCode,503,response.body);assert.equal(response.json().error.code,'CAPACITY_UNAVAILABLE');
    assert.match(String(response.headers['retry-after']),/^[1-9][0-9]*$/);assert.ok(!response.body.includes('capacity_counters'));
  }finally{await pool.query('ALTER TABLE capacity_counters_unavailable RENAME TO capacity_counters');}
  assert.equal((await get(root+'/servers')).statusCode,200);await noLeases();
});

test('Saturated tenant capacity preserves real rejection, cancellation, revocation and logout with original security checks',async()=>{
  const f=await host(),proposal=await proposeOperation(runtime,config,f.iid,f.props,f.clientId,['mcp:read','mcp:write'],'save_world',{},randomUUID());
  const checkId=randomUUID(),checkingId=randomUUID();
  await pool.query("INSERT INTO connections(workspace_id,id,host_type,mode,state,provenance) VALUES($1,$2,'rcon','connector','checking','adapter')",[f.wid,checkingId]);
  await pool.query("INSERT INTO connection_checks(workspace_id,connection_id,id,binding_version,state,provenance) VALUES($1,$2,$3,1,'checking','adapter')",[f.wid,checkingId,checkId]);
  await exhaust('api',f.wid);
  const full=await get(f.root+'/servers');assert.equal(full.statusCode,429,full.body);assert.match(String(full.headers['retry-after']),/^[1-9][0-9]*$/);
  const decision=f.root+'/servers/'+f.sid+'/operations/'+proposal.id+'/decision';
  assert.equal((await write(decision,{decision:'approve',payloadHash:proposal.payloadHash},proposal.revision)).statusCode,429);
  assert.equal((await write(decision,{decision:'reject',payloadHash:proposal.payloadHash},proposal.revision,{'x-csrf-token':'wrong'})).statusCode,403);
  const rejected=await write(decision,{decision:'reject',payloadHash:proposal.payloadHash},proposal.revision);assert.equal(rejected.statusCode,200,rejected.body);assert.equal(rejected.json().data.state,'rejected');
  const canceled=await write(f.root+'/connections/'+checkingId+'/checks/'+checkId+'/cancel');assert.equal(canceled.statusCode,200,canceled.body);assert.equal(canceled.json().data.state,'cancelled');
  const revoke=await write(f.root+'/connections/'+f.cid+'/revoke');assert.equal(revoke.statusCode,200,revoke.body);assert.equal(revoke.json().data.state,'revoked');
  const logout=await write('/api/v1/session/logout');assert.equal(logout.statusCode,204,logout.body);assert.equal((await get('/api/v1/session')).statusCode,401);
  assert.equal((await pool.query("SELECT used FROM capacity_counters WHERE kind='api' AND scope_key=$1",['workspace:'+f.wid])).rows[0].used,CAPACITY_LIMITS.api.workspace.requests);await noLeases();
});

test('Wrong machine credentials, foreign tokens and spoofed Origin cannot spend a connector tenant budget',async()=>{
  const a=await host(),b=await host();
  assert.equal((await machine(a,'/reports',report(a),b.credential)).statusCode,401);
  assert.equal((await machine(a,'/reports',report(a),'invalid')).statusCode,401);
  const origin=await app.inject({method:'POST',url:a.machine+'/reports',payload:report(a),headers:{authorization:'Bearer '+a.credential,origin:'https://untrusted.example'}});assert.equal(origin.statusCode,403);
  assert.deepEqual(await counters(),[]);await noLeases();
});

test('Saturated report budget cannot starve identity or lost-response credential rotation recovery',async()=>{
  const f=await host(),proposal=await proposeOperation(runtime,config,f.iid,f.props,f.clientId,['mcp:read','mcp:write'],'save_world',{},randomUUID());
  const approved=await write(f.root+'/servers/'+f.sid+'/operations/'+proposal.id+'/decision',{decision:'approve',payloadHash:proposal.payloadHash},proposal.revision);
  assert.equal(approved.statusCode,200,approved.body);await noLeases();await exhaust('connector',f.wid);
  assert.equal((await machine(f,'/reports',report(f))).statusCode,429);
  assert.equal((await machine(f,'/jobs/poll',{deploymentId:f.deployment})).statusCode,429);
  const identity=await app.inject({method:'GET',url:f.machine+'/identity',headers:{authorization:'Bearer '+f.credential}});assert.equal(identity.statusCode,200,identity.body);
  const executionId=randomUUID(),started=await machine(f,'/jobs/'+proposal.id+'/start',{deploymentId:f.deployment,executionId,payloadHash:proposal.payloadHash});
  assert.equal(started.statusCode,200,started.body);assert.equal(started.json().data.execute,true);
  const finished=await machine(f,'/jobs/'+proposal.id+'/result',{deploymentId:f.deployment,executionId,outcome:{state:'failed',code:'RCON_NOT_SENT'}});
  assert.equal(finished.statusCode,200,finished.body);assert.equal(finished.json().data.state,'failed');
  const input={deploymentId:f.deployment,rotationId:randomUUID(),nextCredential:randomBytes(32).toString('base64url')};
  const first=await machine(f,'/credential-rotations',input);assert.equal(first.statusCode,200,first.body);
  const retry=await machine(f,'/credential-rotations',input);assert.equal(retry.statusCode,200,retry.body);assert.deepEqual(retry.json().data,first.json().data);
  assert.equal((await machine(f,'/reports',report(f))).statusCode,401);
  assert.equal((await machine(f,'/reports',report(f),input.nextCredential)).statusCode,429);
  assert.equal((await get(f.root+'/servers')).statusCode,200);await noLeases();
});

test('Authenticated reports and job polling share their connector workspace budget and release errors',async()=>{
  const f=await host(),uploaded=await machine(f,'/reports',report(f));assert.equal(uploaded.statusCode,204,uploaded.body);await noLeases();
  const polled=await machine(f,'/jobs/poll',{deploymentId:f.deployment});assert.equal(polled.statusCode,200,polled.body);assert.equal(polled.json().data,null);await noLeases();
  const wrongBinding=await machine(f,'/jobs/poll',{deploymentId:randomUUID()});assert.equal(wrongBinding.statusCode,401,wrongBinding.body);await noLeases();
  assert.deepEqual(await counters(),[{kind:'connector',scope_key:'global',used:3},{kind:'connector',scope_key:'workspace:'+f.wid,used:3}]);
  assert.equal((await get(f.root+'/servers')).statusCode,200);await noLeases();
});
