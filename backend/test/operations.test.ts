import { before,after,test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp,writeFile,readFile,access } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join,resolve } from 'node:path';
import { randomUUID,randomBytes } from 'node:crypto';
import { createServer } from 'node:net';
import { createServer as httpServer } from 'node:http';
import { spawn } from 'node:child_process';
import type pg from 'pg';
import { LocalPostgres } from '../scripts/local-postgres.js';
import { readConfig,type Config } from '../src/config.js';
import { createPool } from '../src/db.js';
import { migrate } from '../src/migrate.js';
import { buildApp } from '../src/app.js';
import { grantRuntimePrivileges } from '../src/runtime-privileges.js';
import { issueSession } from '../src/sessions.js';
import { hash } from '../src/security.js';
import { policyDefaults } from '../src/registry.js';
import { proposeOperation,getOperation } from '../src/operations.js';
import { canonicalArguments } from '../src/operation-contract.js';
import { packet } from '../src/rcon-reader.js';
import { typedCommand,executeRconOperation } from '../src/rcon-writer.js';
import type { AgentProps } from '../src/agent-access.js';
import { mcpGateway } from '../src/mcp-gateway.js';

let cluster:LocalPostgres,pool:pg.Pool,runtime:pg.Pool,config:Config,app:Awaited<ReturnType<typeof buildApp>>,cookie:string,otherCookie:string,csrf:string;
const owner=randomUUID(),other=randomUUID();
before(async()=>{
  const socket=createServer();await new Promise<void>(done=>socket.listen(0,'127.0.0.1',done));const port=(socket.address() as {port:number}).port;await new Promise<void>(done=>socket.close(()=>done()));
  const password=randomBytes(24).toString('hex');cluster=new LocalPostgres({databaseDir:await mkdtemp(join(tmpdir(),'sune-operations-')),port,user:'sune_test',password,persistent:true,createPostgresUser:false,authMethod:'scram-sha-256',postgresFlags:['-h','127.0.0.1'],initdbFlags:['--encoding=UTF8','--locale=C'],onLog:()=>{},onError:()=>{}});
  await cluster.initialise();await cluster.start();await cluster.createDatabase('sune_operations');
  config=readConfig({NODE_ENV:'test',DATABASE_URL:`postgresql://sune_test:${password}@127.0.0.1:${port}/sune_operations`});pool=createPool(config);await migrate(pool);
  await pool.query('INSERT INTO users(id,display_name) VALUES($1,\'Owner\'),($2,\'Other\')',[owner,other]);
  cookie='sune_session='+await issueSession(pool,owner);otherCookie='sune_session='+await issueSession(pool,other);
  const client=await pool.connect(),password2=randomBytes(24).toString('hex');try{await client.query(`CREATE ROLE sune_runtime LOGIN PASSWORD '${password2}'`);await client.query('REVOKE CREATE ON SCHEMA public FROM PUBLIC');await grantRuntimePrivileges(client);}finally{client.release();}
  runtime=createPool({...config,databaseUrl:`postgresql://sune_runtime:${password2}@127.0.0.1:${port}/sune_operations`});app=await buildApp(runtime,config,{rateLimits:false,mcpAvailable:true});
  csrf=(await app.inject({url:'/api/v1/session',headers:{cookie}})).json().data.csrfToken;
},{timeout:120000});
after(async()=>{if(app)await app.close();if(runtime)await runtime.end();if(pool)await pool.end();if(cluster)await cluster.stop();});
async function fixture(writes=true) {
  const wid=randomUUID(),cid=randomUUID(),sid=randomUUID(),iid=randomUUID(),kid=randomUUID(),gid=randomUUID(),deployment=randomUUID(),credential=randomBytes(32).toString('base64url'),clientId='test-client-'+randomUUID();
  await pool.query('INSERT INTO workspaces(id,name) VALUES($1,\'Operations test\')',[wid]);await pool.query("INSERT INTO memberships(workspace_id,user_id,role) VALUES($1,$2,'owner')",[wid,owner]);
  await pool.query("INSERT INTO workspace_entitlements(workspace_id,instance_limit,plan_version,status) VALUES($1,3,'test','active')",[wid]);
  await pool.query("INSERT INTO connections(workspace_id,id,host_type,mode,state,provenance,capabilities) VALUES($1,$2,'rcon','connector','ready','adapter',$3)",[wid,cid,JSON.stringify(['get_server_status','get_online_players',...(writes?['send_message','save_world']:[])])]);
  await pool.query('INSERT INTO servers(workspace_id,id,name,normalized_name,connection_id,external_server_id) VALUES($1,$2,\'Owned Minecraft\',\'owned minecraft\',$3,$4)',[wid,sid,cid,'connector:'+deployment]);
  await pool.query('INSERT INTO policies(workspace_id,server_id,rules) VALUES($1,$2,$3)',[wid,sid,{...policyDefaults,...(writes?{messages:'approval',commands:'approval'}:{})}]);
  await pool.query("INSERT INTO mcp_instances(workspace_id,id,server_id,state,binding_version) VALUES($1,$2,$3,'ready',1)",[wid,iid,sid]);
  await pool.query("INSERT INTO agent_grants(workspace_id,instance_id,id,user_id,client_id,binding_version,state,expires_at,scopes) VALUES($1,$2,$3,$4,$5,1,'active',clock_timestamp()+interval '7 days',$6)",[wid,iid,gid,owner,clientId,writes?['mcp:read','mcp:write']:['mcp:read']]);
  await pool.query("INSERT INTO connectors(workspace_id,connection_id,id,deployment_id,binding_version,credential_hash,state) VALUES($1,$2,$3,$4,1,$5,'active')",[wid,cid,kid,deployment,hash(credential)]);
  await pool.query("INSERT INTO connector_reports(workspace_id,connector_id,body,last_observed_at) VALUES($1,$2,$3,clock_timestamp())",[wid,kid,{connectionState:'connected',observedAt:new Date(Date.now()-1000).toISOString(),writeTools:writes?['send_message','save_world']:[]}]);
  const props:AgentProps={workspaceId:wid,instanceId:iid,grantId:gid,userId:owner,bindingVersion:1};
  return {wid,cid,sid,iid,kid,gid,deployment,credential,clientId,props,server:`/api/v1/workspaces/${wid}/servers/${sid}`,machine:`/api/v1/connectors/${kid}/jobs`};
}
type Fixture=Awaited<ReturnType<typeof fixture>>;
const propose=(f:Fixture,requestKey=randomUUID(),message='Chào Minecraft')=>proposeOperation(runtime,config,f.iid,f.props,f.clientId,['mcp:read','mcp:write'],'send_message',{message,target:{kind:'broadcast'}},requestKey);
const write=(url:string,body:object,revision:number,key=randomUUID(),extra:Record<string,string>={})=>app.inject({method:'POST',url,payload:body,headers:{cookie,origin:config.origin,'x-csrf-token':csrf,'if-match':`"${revision}"`,'idempotency-key':key,...extra}});
const decision=(f:Fixture,op:Awaited<ReturnType<typeof propose>>,key=randomUUID(),choice='approve')=>write(f.server+'/operations/'+op.id+'/decision',{decision:choice,payloadHash:op.payloadHash},op.revision,key);
const machine=(f:Fixture,path:string,body:object,credential=f.credential)=>app.inject({method:'POST',url:f.machine+path,payload:{deploymentId:f.deployment,...body},headers:{authorization:'Bearer '+credential}});
const start=(f:Fixture,op:Awaited<ReturnType<typeof propose>>,executionId=randomUUID())=>machine(f,'/'+op.id+'/start',{executionId,payloadHash:op.payloadHash});
async function approved(){const f=await fixture(),op=await propose(f),result=await decision(f,op);assert.equal(result.statusCode,200,result.body);return {...f,op:result.json().data as typeof op};}

test('Typed commands are allowlisted and reject control characters, nested targets and arbitrary commands',()=>{
  assert.equal(typedCommand('save_world',{}),'save-all flush');assert.equal(typedCommand('send_message',{message:'/stop; "hello"',target:{kind:'broadcast'}}),'say /stop; "hello"');
  for(const message of ['hello\nstop','\u0000','\u0085','\u2028'])assert.throws(()=>canonicalArguments('send_message',{message,target:{kind:'broadcast'}}));
  assert.throws(()=>canonicalArguments('send_message',{message:'hello',target:{kind:'player',uuid:randomUUID()}}));assert.throws(()=>canonicalArguments('save_world',{command:'stop'}));
});
test('New writes require OAuth scope, host opt-in and approval policy; old grants stay read-only',async()=>{
  const f=await fixture(false);await assert.rejects(propose(f),/Authorize mcp:write/);
  await pool.query("UPDATE agent_grants SET scopes=ARRAY['mcp:read','mcp:write'] WHERE id=$1",[f.gid]);await assert.rejects(propose(f),/Enable approval policy/);
  const g=await fixture();await assert.rejects(proposeOperation(runtime,config,g.iid,g.props,g.clientId,['mcp:read'],'save_world',{},randomUUID()),/Authorize mcp:write/);
  await pool.query("UPDATE policies SET rules=jsonb_set(rules,'{messages}','\"allow\"') WHERE server_id=$1",[g.sid]);await assert.rejects(propose(g),/Enable approval policy/);
});
test('MCP write calls from read tokens receive an HTTP scope challenge before creating a proposal',async()=>{
  const f=await fixture();const request=new Request(config.origin+'/mcp/'+f.iid,{method:'POST',headers:{'content-type':'application/json',accept:'application/json, text/event-stream'},body:JSON.stringify({jsonrpc:'2.0',id:1,method:'tools/call',params:{name:'save_world',arguments:{requestId:randomUUID()}}})});
  const response=await mcpGateway(request,runtime,config,f.iid,f.props,f.clientId,['mcp:read']);assert.equal(response.status,403);assert.match(response.headers.get('www-authenticate')!,/insufficient_scope.*mcp:write.*resource_metadata/);
  assert.equal((await pool.query('SELECT count(*)::int n FROM operations WHERE workspace_id=$1',[f.wid])).rows[0].n,0);
});
test('Concurrent proposal and decision retries commit one operation and one durable dispatch',async()=>{
  const f=await fixture(),requestKey=randomUUID(),ops=await Promise.all([propose(f,requestKey),propose(f,requestKey)]);assert.equal(ops[0]!.id,ops[1]!.id);
  await assert.rejects(propose(f,requestKey,'Changed'),/new requestId/);assert.equal(ops[0]!.state,'pending');assert.equal((await machine(f,'/poll',{})).json().data,null);
  const key=randomUUID(),results=await Promise.all([decision(f,ops[0]!,key),decision(f,ops[0]!,key)]);assert.deepEqual(results.map(r=>r.statusCode),[200,200]);
  assert.equal((await pool.query('SELECT count(*)::int n FROM operation_outbox WHERE workspace_id=$1',[f.wid])).rows[0].n,1);
  const executionId=randomUUID(),starts=await Promise.all([start(f,ops[0]!,executionId),start(f,ops[0]!,executionId)]);assert.deepEqual(starts.map(r=>r.statusCode),[200,200]);assert.equal(starts.filter(r=>r.json().data.execute).length,1);
  assert.equal((await start(f,ops[0]!)).statusCode,409);assert.equal((await machine(f,'/poll',{})).json().data,null);
});
test('Approval requires human session, CSRF, admin role, exact reviewed hash and current revision',async()=>{
  const f=await fixture(),op=await propose(f),path=f.server+'/operations/'+op.id+'/decision',payload={decision:'approve',payloadHash:op.payloadHash};
  assert.equal((await app.inject({method:'POST',url:path,payload,headers:{authorization:'Bearer '+f.credential}})).statusCode,401);
  assert.equal((await write(path,payload,1,randomUUID(),{'x-csrf-token':'wrong'})).statusCode,403);
  assert.equal((await write(path,{...payload,payloadHash:'a'.repeat(64)},1)).statusCode,409);
  assert.equal((await write(path,payload,2)).statusCode,412);
  await pool.query("UPDATE memberships SET role='viewer' WHERE workspace_id=$1 AND user_id=$2",[f.wid,owner]);assert.equal((await write(path,payload,1)).statusCode,403);
  assert.equal((await app.inject({url:path.replace('/decision',''),headers:{cookie:otherCookie}})).statusCode,404);
});
test('Rejection creates no job; expiry and exact policy revisions invalidate approval',async()=>{
  const f=await fixture(),op=await propose(f);assert.equal((await decision(f,op,randomUUID(),'reject')).json().data.state,'rejected');assert.equal((await machine(f,'/poll',{})).json().data,null);
  const expired=await propose(f);await pool.query('UPDATE operations SET expires_at=clock_timestamp()-interval \'1 second\' WHERE id=$1',[expired.id]);assert.equal((await getOperation(runtime,config,f.wid,f.sid,owner,expired.id)).state,'expired');
  const stale=await propose(f);await pool.query('UPDATE policies SET revision=revision+1 WHERE server_id=$1',[f.sid]);assert.equal((await decision(f,stale)).statusCode,409);
});
test('Expired proposals free workspace capacity without weakening the per-grant burst limit',async()=>{
  const f=await fixture();
  for(let i=0;i<32;i++) {
    const op=await propose(f);
    await pool.query("UPDATE operations SET created_at=clock_timestamp()-interval '11 minutes',expires_at=clock_timestamp()-interval '1 minute' WHERE id=$1",[op.id]);
  }
  // No history read/poll has reconciled these rows. The quota must still free.
  assert.equal((await pool.query("SELECT count(*)::int n FROM operations WHERE workspace_id=$1 AND state='pending'",[f.wid])).rows[0].n,32);
  for(let i=0;i<12;i++)assert.equal((await propose(f)).state,'pending');
  await assert.rejects(propose(f),/Wait or resolve pending operations/);
});
test('Queued dispatch rechecks grant, both human roles, instance, policy, freshness and tenant binding',async()=>{
  const changes=[
    "UPDATE agent_grants SET state='revoked' WHERE workspace_id=$1",
    "UPDATE memberships SET role='viewer' WHERE workspace_id=$1",
    "UPDATE mcp_instances SET state='suspended' WHERE workspace_id=$1",
    "UPDATE policies SET revision=revision+1 WHERE workspace_id=$1",
    "UPDATE connector_reports SET received_at=clock_timestamp()-interval '40 seconds' WHERE workspace_id=$1",
    "UPDATE workspace_entitlements SET status='suspended' WHERE workspace_id=$1"
  ];
  for(const sql of changes){const f=await approved();await pool.query(sql,[f.wid]);const result=await start(f,f.op);assert.equal(result.statusCode,200,result.body);assert.equal(result.json().data.execute,false);assert.equal(result.json().data.state,'canceled');}
  const a=await approved(),b=await approved();assert.equal((await machine(a,'/'+a.op.id+'/start',{executionId:randomUUID(),payloadHash:a.op.payloadHash},b.credential)).statusCode,401);
  assert.equal((await machine(b,'/'+a.op.id+'/start',{executionId:randomUUID(),payloadHash:a.op.payloadHash})).statusCode,404);
  await pool.query('UPDATE connections SET binding_version=2 WHERE workspace_id=$1',[a.wid]);assert.equal((await start(a,a.op)).statusCode,401);
});
test('Receipts are idempotent, mismatches fail and lost replies become UNKNOWN without redispatch',async()=>{
  const f=await approved(),executionId=randomUUID();assert.equal((await start(f,f.op,executionId)).json().data.execute,true);
  await pool.query("UPDATE operation_outbox SET deadline=clock_timestamp()-interval '1 second' WHERE operation_id=$1",[f.op.id]);
  assert.equal((await getOperation(runtime,config,f.wid,f.sid,owner,f.op.id)).state,'unknown');assert.equal((await machine(f,'/poll',{})).json().data,null);
  const body={executionId,outcome:{state:'succeeded',code:'RCON_CONFIRMED'}};
  assert.equal((await machine(f,'/'+f.op.id+'/result',body)).json().data.state,'succeeded');assert.equal((await machine(f,'/'+f.op.id+'/result',body)).statusCode,200);
  assert.equal((await machine(f,'/'+f.op.id+'/result',{executionId,outcome:{state:'failed',code:'RCON_NOT_SENT'}})).statusCode,409);
  assert.equal((await pool.query("SELECT count(*)::int n FROM operation_events WHERE operation_id=$1 AND event='succeeded'",[f.op.id])).rows[0].n,1);
});
test('Runtime cannot modify payloads/scopes or rewrite immutable operation evidence',async()=>{
  await assert.rejects(runtime.query("UPDATE operations SET arguments='{}'"),/permission denied/);await assert.rejects(runtime.query("UPDATE operations SET payload_hash='changed'"),/permission denied/);
  await assert.rejects(runtime.query("UPDATE agent_grants SET scopes=ARRAY['mcp:read','mcp:write']"),/permission denied/);
  await assert.rejects(runtime.query("UPDATE operation_events SET event='changed'"),/permission denied/);await assert.rejects(runtime.query('DELETE FROM operation_events'),/permission denied/);
  await assert.rejects(runtime.query('DELETE FROM operation_outbox'),/permission denied/);
});
test('RCON write distinguishes a confirmed sentinel reply from ambiguous post-send disconnect',async()=>{
  for(const mode of ['confirmed','single-request-read','empty-message','crlf-save','crlf-message','empty-save','lost','auth']) {
    const commands:string[]=[],server=createServer(socket=>{
      socket.on('error',()=>{});let buffer=Buffer.alloc(0);
      socket.on('data',chunk=>{buffer=Buffer.concat([buffer,chunk]);while(buffer.length>=4 && buffer.length>=buffer.readInt32LE(0)+4){const size=buffer.readInt32LE(0)+4,frame=buffer.subarray(0,size);buffer=buffer.subarray(size);const id=frame.readInt32LE(4),type=frame.readInt32LE(8),value=frame.subarray(12,size-2).toString('utf8');
        const replyBody=mode.startsWith('empty-')?'':mode==='crlf-save'?'Saved the game\r\n':mode==='crlf-message'?'[Server] Test broadcast\r\n':'Saving the game (this may take a moment!)Saved the game';
        if(type===3)socket.write(packet(mode==='auth'?-1:id,2,''));else{commands.push(value);if(mode==='lost'){socket.destroy();return;}socket.write(packet(id,0,id===2?replyBody:'There are 0 of a max of 20 players online:'));}
        if(mode==='single-request-read'){buffer=Buffer.alloc(0);break;}
      }});
    });await new Promise<void>(done=>server.listen(0,'127.0.0.1',done));
    try{const message=mode==='empty-message'||mode==='crlf-message';const value=await executeRconOperation({host:'127.0.0.1',port:(server.address() as {port:number}).port,password:'test-only'},message?'send_message':'save_world',message?{message:'Test broadcast',target:{kind:'broadcast'}}:{});assert.equal(value.state,['confirmed','single-request-read','empty-message','crlf-save','crlf-message'].includes(mode)?'succeeded':['lost','empty-save'].includes(mode)?'unknown':'failed');if(['confirmed','single-request-read','empty-message','crlf-save','crlf-message'].includes(mode))assert.deepEqual(commands,[message?'say Test broadcast':'save-all flush','list']);}
    finally{await new Promise<void>(done=>server.close(()=>done()));}
  }
});
test('A connector killed after RCON send recovers its journal and never sends the command twice',{timeout:30000},async()=>{
  const f=await approved();let sent!:()=>void;const sawCommand=new Promise<void>(done=>{sent=done;});let writeCount=0;
  const sockets=new Set<import('node:net').Socket>();
  const rcon=createServer(socket=>{sockets.add(socket);socket.on('close',()=>sockets.delete(socket));socket.on('error',()=>{});let buffer=Buffer.alloc(0);
    socket.on('data',chunk=>{buffer=Buffer.concat([buffer,chunk]);while(buffer.length>=4 && buffer.length>=buffer.readInt32LE(0)+4){const size=buffer.readInt32LE(0)+4,frame=buffer.subarray(0,size);buffer=buffer.subarray(size);const id=frame.readInt32LE(4),type=frame.readInt32LE(8),value=frame.subarray(12,size-2).toString('utf8');
      if(type===3)socket.write(packet(id,2,''));else if(value==='list')socket.write(packet(id,0,'There are 0 of a max of 20 players online:'));else{writeCount++;sent();}
    }});
  });await new Promise<void>(done=>rcon.listen(0,'127.0.0.1',done));
  const bridge=httpServer(async(req,res)=>{let body='';for await(const part of req)body+=part;try{const result=await app.inject({method:req.method as 'POST',url:req.url!,headers:req.headers,...(body?{payload:body}:{})});res.writeHead(result.statusCode,Object.fromEntries(Object.entries(result.headers).filter(([,v])=>v!==undefined)) as Record<string,string>);res.end(result.body);}catch{res.writeHead(500);res.end();}});
  await new Promise<void>(done=>bridge.listen(0,'127.0.0.1',done));
  const dir=await mkdtemp(join(tmpdir(),'sune-operation-crash-')),file=join(dir,'settings.json');
  await writeFile(file,JSON.stringify({origin:'http://127.0.0.1:'+(bridge.address() as {port:number}).port,rconHost:'127.0.0.1',rconPort:(rcon.address() as {port:number}).port,rconPassword:'test-only',connectorId:f.kid,credential:f.credential,deploymentId:f.deployment,sequence:'0',allowApprovedWrites:true}));
  const launch=(recover=false)=>spawn(process.execPath,[resolve('dist/scripts/connector.js'),file,'--once',...(recover?['--recover-lock']:[])],{cwd:process.cwd(),windowsHide:true,stdio:['ignore','pipe','pipe'],env:{...process.env,SUNE_CONNECTOR_LOCAL_TEST:'true'}});
  const child=launch();let output='';child.stdout.on('data',chunk=>output+=chunk);child.stderr.on('data',chunk=>output+=chunk);
  const exited=new Promise(done=>child.once('exit',done));
  try{
    await Promise.race([sawCommand,new Promise((_,reject)=>setTimeout(()=>reject(new Error('Connector did not reach RCON: '+output)),10000).unref())]);
    child.kill('SIGKILL');await exited;assert.equal(JSON.parse(await readFile(file,'utf8')).pendingOperation.phase,'executing');
    const recovered=launch(true);let errors='';recovered.stderr.on('data',chunk=>errors+=chunk);const code=await new Promise<number|null>(done=>recovered.once('exit',done));assert.equal(code,0,errors);
    assert.equal(writeCount,1);assert.equal((await getOperation(runtime,config,f.wid,f.sid,owner,f.op.id)).state,'unknown');assert.equal(JSON.parse(await readFile(file,'utf8')).pendingOperation,undefined);
    await assert.rejects(access(file+'.lock'));
  }finally{if(child.exitCode===null && child.signalCode===null){child.kill('SIGKILL');await exited;}for(const socket of sockets)socket.destroy();await Promise.all([new Promise<void>(done=>rcon.close(()=>done())),new Promise<void>(done=>bridge.close(()=>done()))]);}
});
