import { before,after,test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp,readFile,writeFile,access } from 'node:fs/promises';
import { spawn } from 'node:child_process';
import { createServer as createHttpServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createServer } from 'node:net';
import { randomUUID,randomBytes } from 'node:crypto';
import type pg from 'pg';
import { LocalPostgres } from '../scripts/local-postgres.js';
import { readConfig,type Config } from '../src/config.js';
import { createPool } from '../src/db.js';
import { migrate,migrationManifest } from '../src/migrate.js';
import { buildApp } from '../src/app.js';
import { issueSession } from '../src/sessions.js';
import { readRconPlayers,parsePlayerList } from '../src/rcon-reader.js';
import { grantRuntimePrivileges } from '../src/runtime-privileges.js';
import { hash } from '../src/security.js';
import { retryDelay } from '../src/connector-client.js';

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
  assert.equal((await upload(a,report(a,'2',{sample:{playersOnline:0,maxPlayers:20,players:[],unknownMetric:1}}))).statusCode,400);
  assert.equal((await upload(a,report(a,'2',{sample:{playersOnline:0,maxPlayers:20,players:[],tps:25}}))).statusCode,400);
  assert.equal((await app.inject({method:'POST',url:'/api/v1/connectors/'+a.connectorId+'/reports',headers:{cookie},payload:report(a,'2')})).statusCode,401);
  const revoked=await write(a.path+'/revoke',{},1);assert.equal(revoked.statusCode,200,revoked.body);assert.equal((await upload(a,report(a,'2'))).statusCode,401);
  await pool.query('UPDATE connectors SET expires_at=now() WHERE id=$1',[b.connectorId]);assert.equal((await upload(b)).statusCode,401);
  await assert.rejects(runtime.query('UPDATE connectors SET deployment_id=$1',[randomUUID()]),/permission denied/);
  await assert.rejects(runtime.query("UPDATE connectors SET state='revoked'"),/permission denied/);
});

const identityPath=(f:Awaited<ReturnType<typeof enrolled>>)=>'/api/v1/connectors/'+f.connectorId+'/identity';
const rotationInput=(f:Awaited<ReturnType<typeof enrolled>>)=>({deploymentId:f.deploymentId,rotationId:randomUUID(),nextCredential:randomBytes(32).toString('base64url')});
const rotate=(f:Awaited<ReturnType<typeof enrolled>>,input=rotationInput(f),credential=f.credential)=>app.inject({method:'POST',url:'/api/v1/connectors/'+f.connectorId+'/credential-rotations',payload:input,headers:{authorization:'Bearer '+credential}});

test('Rotation upgrades existing identities without losing their credential, sequence or binding',async()=>{
  await cluster.createDatabase('sune_rotation_upgrade');const url=new URL(config.databaseUrl);url.pathname='/sune_rotation_upgrade';const db=createPool({...config,databaseUrl:url.href});
  try{
    await db.query('CREATE TABLE schema_migrations(name text PRIMARY KEY,checksum text NOT NULL,applied_at timestamptz NOT NULL DEFAULT now())');
    for(const migration of (await migrationManifest()).slice(0,4)){await db.query(migration.source);await db.query('INSERT INTO schema_migrations(name,checksum) VALUES($1,$2)',[migration.name,migration.checksum]);}
    const uid=randomUUID(),wid=randomUUID(),cid=randomUUID(),kid=randomUUID(),deployment=randomUUID(),credential=randomBytes(32).toString('base64url');
    await db.query('INSERT INTO users(id,display_name) VALUES($1,\'Keep owner\')',[uid]);await db.query('INSERT INTO workspaces(id,name) VALUES($1,\'Keep workspace\')',[wid]);
    await db.query("INSERT INTO connections(workspace_id,id,host_type,mode,state,provenance) VALUES($1,$2,'rcon','connector','draft','adapter')",[wid,cid]);
    await db.query("INSERT INTO connectors(workspace_id,connection_id,id,deployment_id,binding_version,credential_hash,state,sequence) VALUES($1,$2,$3,$4,1,$5,'active',42)",[wid,cid,kid,deployment,hash(credential)]);
    const before=(await db.query('SELECT * FROM connectors WHERE id=$1',[kid])).rows[0];await migrate(db);
    const after=(await db.query('SELECT * FROM connectors WHERE id=$1',[kid])).rows[0];assert.equal(after.credential_generation,1);assert.equal(after.credential_rotated_at,null);
    for(const key of Object.keys(before))assert.deepEqual(after[key],before[key]);assert.equal((await db.query('SELECT count(*)::int n FROM schema_migrations')).rows[0].n,10);
  }finally{await db.end();}
});

test('Concurrent rotation retries commit once, reject the old report token and retain sequence',async()=>{
  const f=await enrolled(),input=rotationInput(f);assert.equal((await upload(f)).statusCode,204);
  const results=await Promise.all([rotate(f,input),rotate(f,input)]);assert.deepEqual(results.map(r=>r.statusCode),[200,200]);
  const result=results[0]!.json().data;assert.equal(result.generation,2);assert.equal(result.connectorId,f.connectorId);assert.equal(result.deploymentId,f.deploymentId);assert.deepEqual(results[1]!.json().data,result);
  assert.equal(result.credential,undefined);assert.equal((await upload(f,report(f,'2'))).statusCode,401);assert.equal((await upload(f,report(f,'2'),input.nextCredential)).statusCode,204);
  assert.equal((await upload(f,report(f,'2'),input.nextCredential)).statusCode,409);
  const receipt=(await pool.query('SELECT * FROM connector_rotation_receipts WHERE connector_id=$1',[f.connectorId])).rows[0];assert.equal(receipt.previous_hash,hash(f.credential));assert.equal(receipt.next_hash,hash(input.nextCredential));
  assert.ok(!JSON.stringify(receipt).includes(input.nextCredential));assert.equal((await pool.query('SELECT count(*)::int n FROM connector_credential_events WHERE connector_id=$1',[f.connectorId])).rows[0].n,1);
  const event=(await pool.query('SELECT * FROM connector_credential_events WHERE connector_id=$1',[f.connectorId])).rows[0];assert.ok(!JSON.stringify(event).includes(f.credential) && !JSON.stringify(event).includes(input.nextCredential));
  assert.equal((await rotate(f,{...input,nextCredential:randomBytes(32).toString('base64url')})).statusCode,401);
  const competing=await Promise.all([rotate(f),rotate(f)]);assert.deepEqual(competing.map(r=>r.statusCode),[401,401]);
  const next=rotationInput(f),tooSoon=await rotate(f,next,input.nextCredential);assert.equal(tooSoon.statusCode,429);assert.equal(tooSoon.headers['retry-after'],'60');
  await pool.query("UPDATE connectors SET credential_rotated_at=now()-interval '61 seconds' WHERE id=$1",[f.connectorId]);
  assert.equal((await rotate(f,next,input.nextCredential)).json().data.generation,3);assert.equal((await rotate(f,input)).statusCode,401);
  assert.equal((await pool.query('SELECT count(*)::int n FROM connector_rotation_receipts WHERE connector_id=$1',[f.connectorId])).rows[0].n,1);
  await assert.rejects(runtime.query('UPDATE connector_credential_events SET generation=1'),/permission denied/);await assert.rejects(runtime.query('DELETE FROM connector_credential_events'),/permission denied/);
});

test('Machine identity and rotation enforce expiry, tenant, binding, revocation and strict inputs',async()=>{
  const a=await enrolled(),b=await enrolled(),input=rotationInput(a);
  assert.equal((await app.inject(identityPath(a))).statusCode,401);assert.equal((await app.inject({url:identityPath(a),headers:{authorization:'Bearer '+b.credential}})).statusCode,401);
  assert.equal((await rotate(a,input,b.credential)).statusCode,401);assert.equal((await rotate(a,{...input,deploymentId:b.deploymentId})).statusCode,401);
  assert.equal((await rotate(a,{...input,nextCredential:a.credential})).statusCode,400);
  const path='/api/v1/connectors/'+a.connectorId+'/credential-rotations';
  assert.equal((await app.inject({method:'POST',url:path,payload:input,headers:{cookie}})).statusCode,401);
  assert.equal((await app.inject({method:'POST',url:path,payload:{...input,workspaceId:b.wid},headers:{authorization:'Bearer '+a.credential}})).statusCode,400);
  assert.equal((await app.inject({method:'POST',url:path,payload:input,headers:{authorization:'Bearer '+a.credential,origin:'https://evil.invalid'}})).statusCode,403);
  assert.equal((await rotate(a,input)).statusCode,200);
  await pool.query('UPDATE connector_rotation_receipts SET valid_until=now() WHERE connector_id=$1',[a.connectorId]);assert.equal((await rotate(a,input)).statusCode,401);
  const identity=await app.inject({url:identityPath(a),headers:{authorization:'Bearer '+input.nextCredential}});assert.equal(identity.statusCode,200);assert.equal(identity.headers['cache-control'],'no-store');assert.equal(identity.json().data.credential,undefined);
  await pool.query('UPDATE connections SET binding_version=binding_version+1 WHERE id=$1',[a.cid]);assert.equal((await rotate(a,rotationInput(a),input.nextCredential)).statusCode,401);assert.equal((await app.inject({url:identityPath(a),headers:{authorization:'Bearer '+input.nextCredential}})).statusCode,401);
  await pool.query('UPDATE connectors SET expires_at=now() WHERE id=$1',[b.connectorId]);assert.equal((await rotate(b)).statusCode,401);
  const revoked=await enrolled(),intent=rotationInput(revoked);assert.equal((await rotate(revoked,intent)).statusCode,200);assert.equal((await write(revoked.path+'/revoke',{},1)).statusCode,200);assert.equal((await rotate(revoked,intent)).statusCode,401);assert.equal((await rotate(revoked,rotationInput(revoked),intent.nextCredential)).statusCode,401);
});

test('Different concurrent rotations have one winner and audit failure rolls back the credential change',async()=>{
  const f=await enrolled(),a=rotationInput(f),b=rotationInput(f),results=await Promise.all([rotate(f,a),rotate(f,b)]);assert.deepEqual(results.map(r=>r.statusCode).sort(),[200,401]);
  const broken=await enrolled(),input=rotationInput(broken);await pool.query('REVOKE INSERT ON connector_credential_events FROM sune_runtime');
  try{assert.equal((await rotate(broken,input)).statusCode,500);assert.equal((await upload(broken)).statusCode,204);assert.equal((await pool.query('SELECT credential_generation FROM connectors WHERE id=$1',[broken.connectorId])).rows[0].credential_generation,1);assert.equal((await pool.query('SELECT 1 FROM connector_rotation_receipts WHERE connector_id=$1',[broken.connectorId])).rowCount,0);}
  finally{await pool.query('GRANT INSERT ON connector_credential_events TO sune_runtime');}
  const race=await enrolled(),intent=rotationInput(race);const [rotation,revoke]=await Promise.all([rotate(race,intent),write(race.path+'/revoke',{},1)]);assert.ok([200,401].includes(rotation.statusCode));assert.equal(revoke.statusCode,200);assert.equal((await upload(race)).statusCode,401);assert.equal((await upload(race,report(race),intent.nextCredential)).statusCode,401);
});

test('Connector retry delay grows with jitter and honors a bounded Retry-After',()=>{
  assert.ok(retryDelay(1,0,()=>0.5)>=5000);assert.ok(retryDelay(10,0,()=>0.5)>retryDelay(1,0,()=>0.5));assert.ok(retryDelay(100,0,()=>1)<=120000);assert.ok(retryDelay(1,60000,()=>0)>=60000);assert.equal(retryDelay(1,999999999,()=>0),120000);
});

async function runDriver(settingsFile:string,flags:string[]=[],onStart?:(child:ReturnType<typeof spawn>)=>void) {
  const child=spawn(process.execPath,['dist/scripts/connector.js',settingsFile,'--once',...flags],{env:{...process.env,SUNE_CONNECTOR_LOCAL_TEST:'true'},stdio:['ignore','pipe','pipe'],windowsHide:true});
  let output='';for(const stream of [child.stdout,child.stderr])stream.on('data',chunk=>{output=(output+chunk.toString()).slice(-16384);});
  onStart?.(child);
  const timer=setTimeout(()=>child.kill(),20000);
  try{const exit=await new Promise<number|null>((done,reject)=>{child.once('error',reject);child.once('exit',done);});return {exit,output};}
  finally{clearTimeout(timer);if(child.exitCode===null)child.kill();}
}
async function driverFixture() {
  const f=await enrolled(),settingsFile=join(await mkdtemp(join(tmpdir(),'sune-driver-')),'settings.json');let loseRotation=false,rotations=0,afterCommit:(()=>void)|undefined;
  const relay=createHttpServer(async(req,res)=>{try{
    const path=req.url ?? '',chunks:Buffer[]=[];let size=0;for await(const chunk of req){size+=chunk.length;if(size>16384){res.writeHead(413).end();return;}chunks.push(chunk as Buffer);}
    if(req.method==='POST' && path.endsWith('/credential-rotations')) {
      rotations++;const pending=JSON.parse(await readFile(settingsFile,'utf8')).pendingRotation,input=JSON.parse(Buffer.concat(chunks).toString());
      assert.equal(pending?.nextCredential===input.nextCredential,true,'Pending credential must be on disk before rotation');assert.equal(pending?.rotationId===input.rotationId,true);
    }
    const response=await app.inject({method:req.method as 'GET'|'POST',url:path,headers:{...(req.headers.authorization?{authorization:req.headers.authorization}:{}),'content-type':'application/json'},...(chunks.length?{payload:Buffer.concat(chunks)}:{})});
    if(path.endsWith('/credential-rotations') && response.statusCode===200 && afterCommit){const action=afterCommit;afterCommit=undefined;action();res.destroy();return;}
    if(loseRotation && path.endsWith('/credential-rotations') && response.statusCode===200){loseRotation=false;res.destroy();return;}
    res.writeHead(response.statusCode,{'content-type':'application/json',...(response.headers['retry-after']?{'retry-after':String(response.headers['retry-after'])}:{})});res.end(response.body);
  }catch{res.writeHead(503).end();}});
  await new Promise<void>(done=>relay.listen(0,'127.0.0.1',done));
  const rcon=createServer(socket=>{let buffered=Buffer.alloc(0);socket.on('data',chunk=>{buffered=Buffer.concat([buffered,chunk]);while(buffered.length>=4 && buffered.length>=buffered.readInt32LE(0)+4){const size=buffered.readInt32LE(0)+4,frame=buffered.subarray(0,size);buffered=buffered.subarray(size);const id=frame.readInt32LE(4);socket.write(rconPacket(id,id===1?2:0,id===1?'':'There are 0 of a max of 20 players online: '));}});});
  await new Promise<void>(done=>rcon.listen(0,'127.0.0.1',done));
  const password=randomBytes(24).toString('hex');
  await writeFile(settingsFile,JSON.stringify({origin:'http://127.0.0.1:'+(relay.address() as {port:number}).port,rconHost:'127.0.0.1',rconPort:(rcon.address() as {port:number}).port,rconPassword:password,connectorId:f.connectorId,credential:f.credential,deploymentId:f.deploymentId,sequence:'0'}),{mode:0o600});
  return {f,settingsFile,password,loseNext:()=>{loseRotation=true;},killAfterCommit:(action:()=>void)=>{afterCommit=action;},rotations:()=>rotations,close:async()=>{await new Promise<void>(done=>relay.close(()=>done()));await new Promise<void>(done=>rcon.close(()=>done()));}};
}
test('A hard crash after rotation commit recovers its saved secret and dead process lock',{timeout:60000},async()=>{
  const fixture=await driverFixture();try {
    // SIGKILL is immediate on POSIX; Windows terminates the owned process too.
    const crashed=await runDriver(fixture.settingsFile,['--rotate'],child=>fixture.killAfterCommit(()=>child.kill('SIGKILL')));assert.equal(crashed.exit,null);
    const pending=JSON.parse(await readFile(fixture.settingsFile,'utf8'));assert.ok(pending.pendingRotation);assert.equal((await pool.query('SELECT credential_generation FROM connectors WHERE id=$1',[fixture.f.connectorId])).rows[0].credential_generation,2);
    await access(fixture.settingsFile+'.lock');await pool.query('UPDATE connector_rotation_receipts SET valid_until=now() WHERE connector_id=$1',[fixture.f.connectorId]);
    assert.equal((await runDriver(fixture.settingsFile)).exit,1);const recovered=await runDriver(fixture.settingsFile,['--recover-lock']);assert.equal(recovered.exit,0,recovered.output);
    const saved=JSON.parse(await readFile(fixture.settingsFile,'utf8'));assert.equal(saved.credential===pending.pendingRotation.nextCredential,true);assert.equal(saved.pendingRotation,undefined);assert.equal(saved.sequence,'1');assert.equal(fixture.rotations(),1);await assert.rejects(access(fixture.settingsFile+'.lock'));
  }finally{await fixture.close();}
});
test('CLI resumes a lost rotation response after restart and receipt expiry without exposing secrets',{timeout:60000},async()=>{
  const fixture=await driverFixture();try {
    fixture.loseNext();const first=await runDriver(fixture.settingsFile,['--rotate']);assert.equal(first.exit,1);
    const pending=JSON.parse(await readFile(fixture.settingsFile,'utf8'));assert.ok(pending.pendingRotation);assert.equal(pending.credential===fixture.f.credential,true);assert.equal(pending.sequence,'0');
    await pool.query('UPDATE connector_rotation_receipts SET valid_until=now() WHERE connector_id=$1',[fixture.f.connectorId]);
    const second=await runDriver(fixture.settingsFile);assert.equal(second.exit,0,second.output);const persisted=JSON.parse(await readFile(fixture.settingsFile,'utf8'));
    assert.equal(persisted.pendingRotation,undefined);assert.equal(persisted.credential===pending.pendingRotation.nextCredential,true);assert.equal(persisted.generation,2);assert.equal(persisted.sequence,'1');assert.equal(fixture.rotations(),1);
    assert.equal((await upload(fixture.f,report(fixture.f,'2'))).statusCode,401);assert.equal((await upload(fixture.f,report(fixture.f,'2'),persisted.credential)).statusCode,204);
    for(const credential of [fixture.f.credential,persisted.credential,fixture.password])assert.ok(!(first.output+second.output).includes(credential),'Driver output excludes all secrets');await assert.rejects(access(fixture.settingsFile+'.lock'));
  }finally{await fixture.close();}
});
test('CLI renews automatically near expiry; live locks and revoked pending rotations remain blocked',{timeout:60000},async()=>{
  const fixture=await driverFixture();try {
    await pool.query("UPDATE connectors SET expires_at=now()+interval '20 hours' WHERE id=$1",[fixture.f.connectorId]);
    assert.equal((await runDriver(fixture.settingsFile)).exit,0);const renewed=JSON.parse(await readFile(fixture.settingsFile,'utf8'));assert.equal(renewed.generation,2);assert.ok(Date.parse(renewed.expiresAt)-Date.now()>6*86400000);
    await writeFile(fixture.settingsFile+'.lock',String(process.pid));const blocked=await runDriver(fixture.settingsFile,['--recover-lock']);assert.equal(blocked.exit,1);assert.match(blocked.output,/CONNECTOR_LOCK_ACTIVE/);assert.equal(await readFile(fixture.settingsFile+'.lock','utf8'),String(process.pid));
    // A deliberately spawned and exited process supplies an actually dead PID.
    const exited=spawn(process.execPath,['-e',''],{stdio:'ignore',windowsHide:true});await new Promise<void>(done=>exited.once('exit',()=>done()));await writeFile(fixture.settingsFile+'.lock',String(exited.pid));
    assert.equal((await runDriver(fixture.settingsFile,['--recover-lock'])).exit,0);await assert.rejects(access(fixture.settingsFile+'.lock'));
    await pool.query("UPDATE connectors SET credential_rotated_at=now()-interval '61 seconds' WHERE id=$1",[fixture.f.connectorId]);fixture.loseNext();assert.equal((await runDriver(fixture.settingsFile,['--rotate'])).exit,1);
    assert.equal((await write(fixture.f.path+'/revoke',{},1)).statusCode,200);const stopped=await runDriver(fixture.settingsFile);assert.equal(stopped.exit,1);assert.match(stopped.output,/CREDENTIAL_REJECTED/);assert.equal(fixture.rotations(),2);
    const pending=JSON.parse(await readFile(fixture.settingsFile,'utf8'));assert.ok(pending.pendingRotation);await assert.rejects(access(fixture.settingsFile+'.lock'));
  }finally{await fixture.close();}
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
