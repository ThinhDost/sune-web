import { before,after,test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createServer } from 'node:net';
import { randomUUID,randomBytes } from 'node:crypto';
import type pg from 'pg';
import { LocalPostgres } from '../scripts/local-postgres.js';
import { readConfig,type Config } from '../src/config.js';
import { createPool } from '../src/db.js';
import { migrate } from '../src/migrate.js';
import { buildApp } from '../src/app.js';
import { issueSession } from '../src/sessions.js';
import { readRconPlayers,parsePlayerList } from '../src/rcon-reader.js';
import { grantRuntimePrivileges } from '../src/runtime-privileges.js';

let cluster:LocalPostgres,pool:pg.Pool,runtime:pg.Pool,config:Config,app:Awaited<ReturnType<typeof buildApp>>,cookie:string,otherCookie:string,csrf:string;
const userId=randomUUID(),otherId=randomUUID();
before(async()=>{
  const socket=createServer();await new Promise<void>(done=>socket.listen(0,'127.0.0.1',done));const port=(socket.address() as {port:number}).port;await new Promise<void>(done=>socket.close(()=>done()));
  const password=randomBytes(24).toString('hex');cluster=new LocalPostgres({databaseDir:await mkdtemp(join(tmpdir(),'sune-connector-test-')),port,user:'sune_test',password,persistent:true,createPostgresUser:false,authMethod:'scram-sha-256',postgresFlags:['-h','127.0.0.1'],initdbFlags:['--encoding=UTF8','--locale=C'],onLog:()=>{},onError:()=>{}});
  await cluster.initialise();await cluster.start();await cluster.createDatabase('sune_connector');
  config=readConfig({NODE_ENV:'test',DATABASE_URL:`postgresql://sune_test:${password}@127.0.0.1:${port}/sune_connector`});pool=createPool(config);await migrate(pool);
  await pool.query('INSERT INTO users(id,display_name) VALUES($1,$2),($3,$4)',[userId,'Test owner',otherId,'Other owner']);
  cookie='sune_session='+await issueSession(pool,userId);otherCookie='sune_session='+await issueSession(pool,otherId);
  const client=await pool.connect(),runtimePassword=randomBytes(24).toString('hex');try{await client.query(`CREATE ROLE sune_runtime LOGIN PASSWORD '${runtimePassword}'`);await client.query('REVOKE CREATE ON SCHEMA public FROM PUBLIC');await grantRuntimePrivileges(client);}finally{client.release();}
  runtime=createPool({...config,databaseUrl:`postgresql://sune_runtime:${runtimePassword}@127.0.0.1:${port}/sune_connector`});app=await buildApp(runtime,config,{rateLimits:false});
  csrf=(await app.inject({url:'/api/v1/session',headers:{cookie}})).json().data.csrfToken;
},{timeout:120000});
after(async()=>{if(app)await app.close();if(runtime)await runtime.end();if(pool)await pool.end();if(cluster)await cluster.stop();});
const write=(url:string,payload:unknown,revision?:number,key=randomUUID())=>app.inject({method:'POST',url,payload:payload as object,headers:{cookie,origin:config.origin,'x-csrf-token':csrf,'idempotency-key':key,...(revision?{'if-match':`"${revision}"`}:{})}});
async function draft(){
  const created=await write('/api/v1/workspaces',{name:'Connector test'});assert.equal(created.statusCode,201,created.body);const wid=created.json().data.id,root='/api/v1/workspaces/'+wid;
  const connection=await write(root+'/connections',{hostType:'rcon',mode:'connector'});assert.equal(connection.statusCode,201,connection.body);const cid=connection.json().data.id,path=root+'/connections/'+cid;
  const key=randomUUID(),issued=await write(path+'/enrollments',{},1,key);assert.equal(issued.statusCode,201,issued.body);return {wid,root,cid,path,key,enrollment:issued.json().data,deploymentId:randomUUID()};
}
async function enrolled(){const f=await draft(),response=await app.inject({method:'POST',url:'/api/v1/connectors/enroll',payload:{code:f.enrollment.code,deploymentId:f.deploymentId}});assert.equal(response.statusCode,201,response.body);return {...f,...response.json().data};}
const report=(f:Awaited<ReturnType<typeof enrolled>>,sequence='1',extra:Record<string,unknown>={})=>({version:1,sequence,deploymentId:f.deploymentId,connectionState:'connected',observedAt:new Date().toISOString(),sample:{playersOnline:0,maxPlayers:20,players:[]},...extra});
const upload=(f:Awaited<ReturnType<typeof enrolled>>,payload=report(f),credential=f.credential)=>app.inject({method:'POST',url:'/api/v1/connectors/'+f.connectorId+'/reports',payload,headers:{authorization:'Bearer '+credential}});

test('Enrollment is encrypted, scoped, idempotent, expiring and consumed atomically',async()=>{
  const f=await draft();assert.equal((await write(f.path+'/enrollments',{},1,f.key)).json().data.code,f.enrollment.code);
  const stored=(await pool.query('SELECT * FROM connector_enrollments WHERE id=$1',[f.enrollment.id])).rows[0];assert.notEqual(stored.code_hash,f.enrollment.code);assert.ok(!stored.encrypted_code.includes(f.enrollment.code));
  assert.equal((await app.inject({method:'POST',url:f.path+'/enrollments',payload:{},headers:{cookie:otherCookie,origin:config.origin,'x-csrf-token':'wrong','idempotency-key':randomUUID(),'if-match':'"1"'}})).statusCode,403);
  const calls=await Promise.all([1,2].map(()=>app.inject({method:'POST',url:'/api/v1/connectors/enroll',payload:{code:f.enrollment.code,deploymentId:f.deploymentId}})));assert.deepEqual(calls.map(r=>r.statusCode).sort(),[201,401]);
  assert.equal((await write(f.path+'/enrollments',{},1,f.key)).json().data.code,null);
  const expired=await draft();await pool.query('UPDATE connector_enrollments SET expires_at=now() WHERE id=$1',[expired.enrollment.id]);assert.equal((await app.inject({method:'POST',url:'/api/v1/connectors/enroll',payload:{code:expired.enrollment.code,deploymentId:expired.deploymentId}})).statusCode,401);
  const lostRole=await draft();await pool.query("UPDATE memberships SET role='viewer' WHERE workspace_id=$1 AND user_id=$2",[lostRole.wid,userId]);assert.equal((await app.inject({method:'POST',url:'/api/v1/connectors/enroll',payload:{code:lostRole.enrollment.code,deploymentId:lostRole.deploymentId}})).statusCode,403);
});

test('Authenticated reports verify a deployment, register a server and preserve genuine empty/stale observations',async()=>{
  const f=await enrolled();assert.equal((await upload(f)).statusCode,204);
  const proof=await write(f.path+'/checks',{},1);assert.equal(proof.statusCode,201,proof.body);assert.equal(proof.json().data.state,'succeeded');assert.equal(proof.json().data.externalServerId,'connector:'+f.deploymentId);
  const registered=await write(f.root+'/servers',{name:'Minecraft test',connectionId:f.cid,checkId:proof.json().data.id});assert.equal(registered.statusCode,201,registered.body);const sid=registered.json().data.id,server=f.root+'/servers/'+sid;
  assert.equal((await pool.query('SELECT 1 FROM observations WHERE server_id=$1',[sid])).rowCount,0);
  assert.equal((await upload(f,report(f,'2'))).statusCode,204);
  const get=(path:string)=>app.inject({url:path,headers:{cookie}}),snapshot=(await get(server+'/snapshot')).json().data;
  assert.equal(snapshot.source.kind,'adapter');assert.equal(snapshot.freshness.state,'fresh');assert.equal(snapshot.metrics.playersOnline,0);assert.equal(snapshot.metrics.tps,null);assert.equal((await get(server+'/players')).json().data.availability,'available');
  assert.equal((await upload(f,report(f,'3',{connectionState:'unreachable',observedAt:null,sample:null}))).statusCode,204);
  const stale=(await get(server+'/snapshot')).json().data;assert.equal(stale.observedAt,snapshot.observedAt);assert.equal(stale.freshness.state,'stale');assert.equal(stale.connectionState,'unreachable');assert.equal(stale.serverState,'online');
  assert.equal((await upload(f,report(f,'4',{observedAt:new Date(Date.parse(snapshot.observedAt)-1000).toISOString()}))).statusCode,409);
  assert.equal((await upload(f,report(f,'4',{connectionState:'unreachable'}))).statusCode,400);
  assert.equal((await upload(f,report(f,'4',{sample:{playersOnline:1,maxPlayers:20,players:null}}))).statusCode,204);assert.equal((await get(server+'/players')).json().data.availability,'unsupported');
  await pool.query('UPDATE connections SET binding_version=binding_version+1 WHERE id=$1',[f.cid]);assert.equal((await get(server+'/snapshot')).json().data.freshness.state,'unavailable');
});

test('RCON reader bounds failed authentication, malformed frames and silent sockets',async()=>{
  for(const mode of ['auth','frame','timeout']){
    const server=createServer(socket=>{socket.on('error',()=>{});socket.once('data',()=>{if(mode==='auth')socket.write(rconPacket(-1,2,''));if(mode==='frame'){const frame=Buffer.alloc(4);frame.writeInt32LE(5000);socket.write(frame);}});});
    await new Promise<void>(done=>server.listen(0,'127.0.0.1',done));
    try{await assert.rejects(readRconPlayers({host:'127.0.0.1',port:(server.address() as {port:number}).port,password:'test-only',timeoutMs:100}),new RegExp({auth:'RCON_UNAUTHORIZED',frame:'RCON_INVALID_PACKET',timeout:'RCON_TIMEOUT'}[mode]!));}finally{await new Promise<void>(done=>server.close(()=>done()));}
  }
});

test('Reports reject wrong credentials, binding, sequence, sample shape, timestamp and revoked connections',async()=>{
  const a=await enrolled(),b=await enrolled();assert.equal((await upload(a,report(a),b.credential)).statusCode,401);assert.equal((await upload(a,report(a,'1',{deploymentId:b.deploymentId}))).statusCode,401);
  assert.equal((await upload(a)).statusCode,204);assert.equal((await upload(a)).statusCode,409);
  assert.equal((await upload(a,report(a,'9223372036854775808'))).statusCode,400);
  assert.equal((await upload(a,report(a,'2',{observedAt:new Date(Date.now()+60000).toISOString()}))).statusCode,400);
  assert.equal((await upload(a,report(a,'2',{sample:{playersOnline:2,maxPlayers:20,players:['Steve']}}))).statusCode,400);
  assert.equal((await upload(a,report(a,'2',{sample:{playersOnline:0,maxPlayers:20,players:[],tps:20}}))).statusCode,400);
  assert.equal((await app.inject({method:'POST',url:'/api/v1/connectors/'+a.connectorId+'/reports',headers:{cookie},payload:report(a,'2')})).statusCode,401);
  const revoked=await write(a.path+'/revoke',{},1);assert.equal(revoked.statusCode,200,revoked.body);assert.equal((await upload(a,report(a,'2'))).statusCode,401);
  await pool.query('UPDATE connectors SET expires_at=now() WHERE id=$1',[b.connectorId]);assert.equal((await upload(b)).statusCode,401);
  await assert.rejects(runtime.query('UPDATE connectors SET credential_hash=$1',[randomBytes(32).toString('hex')]),/permission denied/);
});

function rconPacket(id:number,type:number,text:string){const bytes=Buffer.alloc(Buffer.byteLength(text)+14);bytes.writeInt32LE(bytes.length-4,0);bytes.writeInt32LE(id,4);bytes.writeInt32LE(type,8);bytes.write(text,12);return bytes;}
test('RCON reader authenticates and sends only list, handles fragmented packets and rejects invalid/private targets',async()=>{
  const commands:string[]=[],server=createServer(socket=>{let buffered=Buffer.alloc(0);socket.on('data',chunk=>{buffered=Buffer.concat([buffered,chunk]);while(buffered.length>=4 && buffered.length>=buffered.readInt32LE(0)+4){const size=buffered.readInt32LE(0)+4,frame=buffered.subarray(0,size);buffered=buffered.subarray(size);const id=frame.readInt32LE(4),type=frame.readInt32LE(8),value=frame.subarray(12,size-2).toString('utf8');if(type===3){assert.equal(value,'test-only');socket.write(rconPacket(id,2,''));}else{commands.push(value);const response=rconPacket(id,0,'There are 2 of a max of 20 players online: Steve, Alex');socket.write(response.subarray(0,7));setTimeout(()=>socket.write(response.subarray(7)),5);}}});});
  await new Promise<void>(done=>server.listen(0,'127.0.0.1',done));
  try{const result=await readRconPlayers({host:'127.0.0.1',port:(server.address() as {port:number}).port,password:'test-only'});assert.deepEqual(result,{playersOnline:2,maxPlayers:20,players:['Steve','Alex']});assert.deepEqual(commands,['list']);}finally{await new Promise<void>(done=>server.close(()=>done()));}
  await assert.rejects(readRconPlayers({host:'8.8.8.8',port:25575,password:'test-only'}),/RCON_CONFIGURATION_INVALID/);
  assert.deepEqual(parsePlayerList('There are 0 of a max of 20 players online: '),{playersOnline:0,maxPlayers:20,players:[]});
  assert.equal(parsePlayerList('There are 2 of a max of 20 players online: Steve').players,null);assert.throws(()=>parsePlayerList('Plugin says everything is fine'),/RCON_RESPONSE_UNSUPPORTED/);
});
