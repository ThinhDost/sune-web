import { acquireCapacity } from '../dist/src/capacity.js';
import { before, after, test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp,readFile,writeFile,access } from 'node:fs/promises';
import { spawn } from 'node:child_process';
import { createServer as createHttpServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createServer } from 'node:net';
import { randomBytes, randomUUID,createHash } from 'node:crypto';
import { Miniflare, convertV4MiniflareOptions } from 'miniflare';
import pg from 'pg';
import { LocalPostgres } from '../dist/scripts/local-postgres.js';
import { migrate } from '../dist/src/migrate.js';
import { issueSession } from '../dist/src/sessions.js';
import { policyDefaults } from '../dist/src/registry.js';
import { grantRuntimePrivileges } from '../dist/src/runtime-privileges.js';
import { Client,StreamableHTTPClientTransport,PROTOCOL_VERSION_META_KEY,CLIENT_INFO_META_KEY,CLIENT_CAPABILITIES_META_KEY } from '@modelcontextprotocol/client';
import { readRconPlayers } from '../dist/src/rcon-reader.js';

const origin='https://sune-web.pages.dev';
let cluster, pool, mf, tokenCalls=0, id=0;
let discordFailure=false;
const mockCalls=[];
before(async()=>{
  const listener=createServer(); await new Promise(done=>listener.listen(0,'127.0.0.1',done));
  const port=listener.address().port; await new Promise(done=>listener.close(done));
  const password=randomBytes(24).toString('hex');
  cluster=new LocalPostgres({databaseDir:await mkdtemp(join(tmpdir(),'sune-worker-test-')),port,user:'sune_worker_test',password,persistent:true,
    createPostgresUser:false,authMethod:'scram-sha-256',postgresFlags:['-h','127.0.0.1'],initdbFlags:['--encoding=UTF8','--locale=C'],onLog:()=>{},onError:()=>{}});
  await cluster.initialise();await cluster.start();await cluster.createDatabase('sune_worker_test');
  const connectionString=`postgresql://sune_worker_test:${password}@127.0.0.1:${port}/sune_worker_test`;
  pool=new pg.Pool({connectionString}); await migrate(pool);
  const runtimePassword=randomBytes(24).toString('hex'),admin=await pool.connect();
  try{await admin.query(`CREATE ROLE sune_runtime LOGIN PASSWORD '${runtimePassword}'`);await admin.query('REVOKE CREATE ON SCHEMA public FROM PUBLIC');await grantRuntimePrivileges(admin);}finally{admin.release();}
  const runtimeConnection=`postgresql://sune_runtime:${runtimePassword}@127.0.0.1:${port}/sune_worker_test`;
  mf=new Miniflare(convertV4MiniflareOptions({modules:true,scriptPath:'.local/worker-bundle/worker.js',compatibilityDate:'2026-10-01',compatibilityFlags:['nodejs_compat'],
    bindings:{PUBLIC_ORIGIN:origin,MCP_ENABLED:'true',DISCORD_CLIENT_ID:'1558007339959848970',DISCORD_CLIENT_SECRET:'test-only',CURSOR_SIGNING_KEY:randomBytes(32).toString('base64'),OIDC_FLOW_KEY:randomBytes(32).toString('base64')},kvNamespaces:['OAUTH_KV'],
    hyperdrives:{HYPERDRIVE:runtimeConnection},
    ratelimits:{AUTH_LIMITER:{namespace_id:'1558001',simple:{limit:10,period:60}},API_LIMITER:{namespace_id:'1558002',simple:{limit:120,period:60}}},
    outboundService:async request=>{
      mockCalls.push({url:request.url,method:request.method});
      assert.equal(new URL(request.url).origin,'https://discord.com');
      if(discordFailure) return Response.json({error:'provider-down'},{status:503});
      if(request.url==='https://discord.com/api/v10/oauth2/token'){
        tokenCalls++; assert.equal(request.method,'POST');
        assert.equal(new URLSearchParams(await request.text()).get('redirect_uri'),origin+'/auth/callback');
        return Response.json({access_token:'test-token',token_type:'Bearer',scope:'identify',expires_in:3600});
      }
      assert.equal(request.url,'https://discord.com/api/v10/users/@me');
      return Response.json({id:'2558007339959848970',username:'member',global_name:'Thành viên <Sune>'});
    }
  }));await mf.ready;
},{timeout:120000});
after(async()=>{if(mf)await mf.dispose();if(pool)await pool.end();if(cluster)await cluster.stop();});
const fetchWorker=(path,options={})=>{const headers=new Headers(options.headers);if(!headers.has('x-sune-client-ip'))headers.set('x-sune-client-ip','test-'+(++id));return mf.dispatchFetch(origin+path,{redirect:'manual',...options,headers});};
function cookie(response,name){const item=response.headers.getSetCookie().find(value=>value.startsWith(name+'='));return item?.split(';')[0];}
async function login(){const r=await fetchWorker('/auth/login');assert.equal(r.status,302);return {state:new URL(r.headers.get('location')).searchParams.get('state'),cookie:cookie(r,'__Host-sune_discord')};}
async function account(){const userId=randomUUID();await pool.query('INSERT INTO users(id,display_name) VALUES($1,$2)',[userId,'Worker member']);return {userId,cookie:'__Host-sune_session='+await issueSession(pool,userId)};}

// Trusted adapter rows are software test data in a disposable local database.
// They do not establish Minecraft reachability or any production connection.
async function mcpFixture(){
  const a=await account(),other=await account(),info=await (await fetchWorker('/api/v1/session',{headers:{cookie:a.cookie}})).json();
  a.csrf=info.data.csrfToken;
  const created=await fetchWorker('/api/v1/workspaces',{method:'POST',body:JSON.stringify({name:'MCP test '+randomUUID()}),headers:{cookie:a.cookie,origin,'x-csrf-token':a.csrf,'content-type':'application/json','idempotency-key':randomUUID()}});
  assert.equal(created.status,201,await created.clone().text());
  const wid=(await created.json()).data.id,cid=randomUUID(),sid=randomUUID(),iid=randomUUID();
  await pool.query("INSERT INTO connections(workspace_id,id,host_type,mode,state,provenance,capabilities) VALUES($1,$2,'rcon','connector','ready','adapter',$3)",[wid,cid,JSON.stringify(['get_server_status','get_online_players'])]);
  await pool.query("INSERT INTO servers(workspace_id,id,name,normalized_name,connection_id,external_server_id) VALUES($1,$2,'Test Minecraft','test minecraft',$3,$4)",[wid,sid,cid,'disposable-test-'+sid]);
  await pool.query('INSERT INTO policies(workspace_id,server_id,rules) VALUES($1,$2,$3)',[wid,sid,policyDefaults]);
  await pool.query("INSERT INTO observations(workspace_id,server_id,payload,players,observed_at,source_kind,connection_state) VALUES($1,$2,$3,$4,now(),'adapter','connected')",[wid,sid,{serverState:'online',metrics:{playersOnline:1},adapterVersion:'software-test'},JSON.stringify([{uuid:randomUUID(),name:'Test player'}])]);
  await pool.query("INSERT INTO mcp_instances(workspace_id,id,server_id,state,binding_version) VALUES($1,$2,$3,'draft',1)",[wid,iid,sid]);
  const enabled=await fetchWorker('/api/v1/mcp-instances/'+iid,{method:'PATCH',body:'{"state":"ready"}',headers:{cookie:a.cookie,origin,'x-csrf-token':a.csrf,'content-type':'application/json','idempotency-key':randomUUID(),'if-match':'"1"'}});
  assert.equal(enabled.status,200,await enabled.clone().text());
  return {a,other,wid,cid,sid,iid,resource:origin+'/mcp/'+iid,issuer:'/oauth/'+iid};
}
async function authorizeClient(f,{decision='approve',clientId,scope='mcp:read',resource=f.resource,submit=true,redirect='http://127.0.0.1:54321/callback'}={}){
  if(!clientId){
    const registered=await fetchWorker(f.issuer+'/register',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({client_name:'Agent <script>unsafe</script>',redirect_uris:[redirect],token_endpoint_auth_method:'none',grant_types:['authorization_code','refresh_token'],response_types:['code']})});
    assert.equal(registered.status,201,await registered.clone().text());clientId=(await registered.json()).client_id;
  }
  const verifier=randomBytes(32).toString('base64url'),challenge=createHash('sha256').update(verifier).digest('base64url');
  const query=new URLSearchParams({client_id:clientId,redirect_uri:redirect,response_type:'code',scope,state:'client-state',resource,code_challenge:challenge,code_challenge_method:'S256'});
  const path=f.issuer+'/authorize?'+query;
  const page=await fetchWorker(path,{headers:{cookie:f.a.cookie}}),html=await page.text();
  if(page.status!==200)return {page,html,path,verifier,clientId};
  assert.ok(html.includes('&#60;script&#62;'));assert.ok(!html.includes('<script>'));assert.match(page.headers.get('content-security-policy'),/frame-ancestors 'none'/);
  const handle=/name="handle" value="([^"]+)"/.exec(html)[1],consentCookie=page.headers.getSetCookie().map(value=>value.split(';')[0]).join('; ');
  const body=new URLSearchParams({handle,decision,csrf:f.a.csrf});
  if(!submit)return {page,html,path,verifier,clientId,redirect,handle,consentCookie,body};
  const result=await fetchWorker(f.issuer+'/authorize',{method:'POST',body,headers:{cookie:f.a.cookie+'; '+consentCookie,origin,'content-type':'application/x-www-form-urlencoded'}});
  const code=result.headers.get('location')?new URL(result.headers.get('location')).searchParams.get('code'):null;
  return {page,html,path,verifier,clientId,redirect,handle,consentCookie,body,result,code};
}
const exchange=(f,authorization,overrides={})=>fetchWorker(f.issuer+'/token',{method:'POST',headers:{'content-type':'application/x-www-form-urlencoded'},body:new URLSearchParams({grant_type:'authorization_code',client_id:authorization.clientId,code:authorization.code,redirect_uri:authorization.redirect,code_verifier:authorization.verifier,resource:f.resource,...overrides})});
const rpc=(f,token,method,params={},extra={})=>fetchWorker('/mcp/'+f.iid,{method:'POST',body:JSON.stringify({jsonrpc:'2.0',id:1,method,params:{...params,_meta:{[PROTOCOL_VERSION_META_KEY]:'2026-07-28',[CLIENT_INFO_META_KEY]:{name:'software-test',version:'1'},[CLIENT_CAPABILITIES_META_KEY]:{}}}}),headers:{authorization:'Bearer '+token,'content-type':'application/json',accept:'application/json, text/event-stream','mcp-protocol-version':'2026-07-28','mcp-method':method,...(params.name?{'mcp-name':params.name}:{}),...extra}});

async function connectorMcpRoundtrip(sample,rconSettings){
  const a=await account();a.csrf=(await (await fetchWorker('/api/v1/session',{headers:{cookie:a.cookie}})).json()).data.csrfToken;
  const write=(path,body={},revision,method='POST')=>fetchWorker(path,{method,body:JSON.stringify(body),headers:{cookie:a.cookie,origin,'x-csrf-token':a.csrf,'content-type':'application/json','idempotency-key':randomUUID(),...(revision?{'if-match':`"${revision}"`}:{})}});
  const wid=(await (await write('/api/v1/workspaces',{name:'Connector MCP integration'})).json()).data.id,root='/api/v1/workspaces/'+wid;
  const cid=(await (await write(root+'/connections',{hostType:'rcon',mode:'connector'})).json()).data.id,path=root+'/connections/'+cid;
  const issued=await write(path+'/enrollments',{},1);assert.equal(issued.status,201,await issued.clone().text());const code=(await issued.json()).data.code,deploymentId=randomUUID();
  let credential,relay,settingsFile;
  const send=sequence=>fetchWorker('/api/v1/connectors/'+credential.connectorId+'/reports',{method:'POST',headers:{'content-type':'application/json',authorization:'Bearer '+credential.credential},body:JSON.stringify({version:1,sequence,deploymentId,connectionState:'connected',observedAt:new Date().toISOString(),sample,writeTools:['send_message','save_world']})});
  const machine=(suffix,body={})=>fetchWorker('/api/v1/connectors/'+credential.connectorId+'/jobs'+suffix,{method:'POST',headers:{'content-type':'application/json',authorization:'Bearer '+credential.credential},body:JSON.stringify({deploymentId,...body})});
  async function runDriver(expectedExit=0,flags=[]){
    const entry=process.env.SUNE_CONNECTOR_RELEASE_TEST==='true'?'../sune-preview/assets/connector/sune-connector.mjs':'dist/scripts/connector.js';
    const child=spawn(process.execPath,[entry,settingsFile,'--once',...flags],{env:{...process.env,SUNE_CONNECTOR_LOCAL_TEST:'true'},stdio:['ignore','pipe','pipe'],windowsHide:true});
    let output='';for(const stream of [child.stdout,child.stderr])stream.on('data',chunk=>{output=(output+chunk.toString()).slice(-16384);});
    const timer=setTimeout(()=>child.kill(),15000);
    try{const exit=await new Promise((done,reject)=>{child.once('error',reject);child.once('exit',done);});assert.equal(exit,expectedExit,'Private connector process exit status');}finally{clearTimeout(timer);if(child.exitCode===null)child.kill();}
    assert.ok(!output.includes(rconSettings.rconPassword) && !output.includes(code),'Connector must not print secrets');
    const persisted=JSON.parse(await readFile(settingsFile,'utf8'));assert.ok(!output.includes(persisted.credential),'Credential must remain private');assert.equal(persisted.enrollmentCode,undefined);
    await assert.rejects(access(settingsFile+'.lock'));return persisted;
  }
  try{
  if(rconSettings){
    // A loopback-only test relay feeds canonical requests to the real workerd
    // bundle. It is not a production HTTP gateway or a TLS deployment.
    relay=createHttpServer(async(req,res)=>{try{
      if(!['GET','POST'].includes(req.method) || !/^\/api\/v1\/connectors\/(enroll|[a-f0-9-]+\/(reports|identity|credential-rotations|jobs\/(poll|[a-f0-9-]+\/(start|result))))$/.test(req.url??'')){res.writeHead(404).end();return;}
      let size=0;const chunks=[];for await(const chunk of req){size+=chunk.length;if(size>16384){res.writeHead(413).end();return;}chunks.push(chunk);}
      const response=await fetchWorker(req.url,{method:req.method,...(req.method==='GET'?{}:{body:Buffer.concat(chunks)}),headers:{'content-type':'application/json',...(req.headers.authorization?{authorization:req.headers.authorization}:{})}});
      res.writeHead(response.status,{'content-type':'application/json'});res.end(Buffer.from(await response.arrayBuffer()));
    }catch{res.writeHead(503).end();}});await new Promise(done=>relay.listen(0,'127.0.0.1',done));
    settingsFile=join(await mkdtemp('.local/minecraft-test/connector-run-'),'settings.json');
    await writeFile(settingsFile,JSON.stringify({origin:'http://127.0.0.1:'+relay.address().port,rconHost:rconSettings.rconHost,rconPort:rconSettings.rconPort,rconPassword:rconSettings.rconPassword,enrollmentCode:code,deploymentId,allowApprovedWrites:true}),{mode:0o600});
    credential=await runDriver();
  }else{
    const enrolled=await fetchWorker('/api/v1/connectors/enroll',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({code,deploymentId})});assert.equal(enrolled.status,201,await enrolled.clone().text());credential=(await enrolled.json()).data;
    assert.equal((await send('1')).status,204);
  }
  const checked=await write(path+'/checks',{},1);assert.equal(checked.status,201,await checked.clone().text());const proof=(await checked.json()).data;assert.equal(proof.state,'succeeded');
  const registered=await write(root+'/servers',{name:'Connected Minecraft',connectionId:cid,checkId:proof.id});assert.equal(registered.status,201,await registered.clone().text());const sid=(await registered.json()).data.id;
  if(rconSettings)await runDriver();else assert.equal((await send('2')).status,204);
  const created=await write(root+'/mcp-instances',{serverId:sid});assert.equal(created.status,201,await created.clone().text());const iid=(await created.json()).data.id;
  const activated=await write('/api/v1/mcp-instances/'+iid,{state:'ready'},1,'PATCH');assert.equal(activated.status,200,await activated.clone().text());
  const f={a,wid,cid,sid,iid,resource:origin+'/mcp/'+iid,issuer:'/oauth/'+iid},authorization=await authorizeClient(f),exchanged=await exchange(f,authorization);assert.equal(exchanged.status,200,await exchanged.clone().text());const tokens=await exchanged.json();
  const status=await rpc(f,tokens.access_token,'tools/call',{name:'get_server_status',arguments:{}});assert.equal(status.status,200,await status.clone().text());const snapshot=JSON.parse((await status.json()).result.content[0].text);
  assert.equal(snapshot.metrics.playersOnline,sample.playersOnline);assert.equal(snapshot.source.adapterVersion,'sune-rcon/1');assert.equal(snapshot.freshness.state,'fresh');assert.equal(snapshot.metrics.memoryUsedBytes,null);
  const players=JSON.parse((await (await rpc(f,tokens.access_token,'tools/call',{name:'get_online_players',arguments:{}})).json()).result.content[0].text);assert.deepEqual(players.items.map(p=>p.name),sample.players);
  const oldCredential=credential.credential;
  if(rconSettings)credential=await runDriver(0,['--rotate']);
  else {
    const nextCredential=randomBytes(32).toString('base64url');
    const rotated=await fetchWorker('/api/v1/connectors/'+credential.connectorId+'/credential-rotations',{method:'POST',headers:{authorization:'Bearer '+credential.credential,'content-type':'application/json'},body:JSON.stringify({deploymentId,rotationId:randomUUID(),nextCredential})});
    assert.equal(rotated.status,200,await rotated.clone().text());credential={...credential,...(await rotated.json()).data,credential:nextCredential};assert.equal((await send('3')).status,204);
  }
  assert.equal(credential.generation,2);
  const identity=await fetchWorker('/api/v1/connectors/'+credential.connectorId+'/identity',{headers:{authorization:'Bearer '+credential.credential}});assert.equal(identity.status,200);assert.equal((await identity.json()).data.generation,2);
  assert.equal((await fetchWorker('/api/v1/connectors/'+credential.connectorId+'/identity',{headers:{authorization:'Bearer '+oldCredential}})).status,401);
  // A machine rotation does not change the binding or revoke the Agent grant.
  const afterRotation=await rpc(f,tokens.access_token,'tools/call',{name:'get_server_status',arguments:{}});assert.equal(afterRotation.status,200);assert.equal(JSON.parse((await afterRotation.json()).result.content[0].text).freshness.state,'fresh');
  const policy=await write(root+'/servers/'+sid+'/policies',{messages:'approval',commands:'approval'},1,'PATCH');assert.equal(policy.status,200,await policy.clone().text());
  const challenge=await rpc(f,tokens.access_token,'tools/call',{name:'save_world',arguments:{requestId:randomUUID()}});assert.equal(challenge.status,403);assert.match(challenge.headers.get('www-authenticate'),/insufficient_scope.*mcp:write/);
  const writeConsent=await authorizeClient(f,{clientId:authorization.clientId,scope:'mcp:read mcp:write'});assert.match(writeConsent.html,/Mỗi yêu cầu vẫn phải được admin duyệt/);
  const writeExchange=await exchange(f,writeConsent);assert.equal(writeExchange.status,200,await writeExchange.clone().text());const writeTokens=await writeExchange.json();assert.ok(writeTokens.scope.includes('mcp:write'));
  assert.equal((await rpc(f,tokens.access_token,'tools/list')).status,401,'Reauthorization replaces the old grant without upgrading its token');
  for(const tool of ['save_world','send_message']) {
    const args=tool==='save_world'?{requestId:randomUUID()}:{requestId:randomUUID(),message:'Sune approved operation test',target:{kind:'broadcast'}};
    const proposed=await rpc(f,writeTokens.access_token,'tools/call',{name:tool,arguments:args});assert.equal(proposed.status,200,await proposed.clone().text());const proposal=JSON.parse((await proposed.json()).result.content[0].text);assert.equal(proposal.state,'pending');
    const retried=await rpc(f,writeTokens.access_token,'tools/call',{name:tool,arguments:args});assert.equal(JSON.parse((await retried.json()).result.content[0].text).id,proposal.id);
    assert.equal((await machine('/poll')).status,200);assert.equal((await (await machine('/poll')).json()).data,null,'An Agent proposal is not a dispatch permission');
    const decision=await write(root+'/servers/'+sid+'/operations/'+proposal.id+'/decision',{decision:'approve',payloadHash:proposal.payloadHash},proposal.revision);assert.equal(decision.status,200,await decision.clone().text());
    if(rconSettings)await runDriver();
    else {
      const job=await machine('/poll');assert.equal(job.status,200,await job.clone().text());assert.equal((await job.json()).data.operationId,proposal.id);
      const executionId=randomUUID(),started=await machine('/'+proposal.id+'/start',{executionId,payloadHash:proposal.payloadHash});assert.equal(started.status,200);assert.equal((await started.json()).data.execute,true);
      const receipt=await machine('/'+proposal.id+'/result',{executionId,outcome:{state:'succeeded',code:'RCON_CONFIRMED'}});assert.equal(receipt.status,200,await receipt.clone().text());
    }
    const result=await rpc(f,writeTokens.access_token,'tools/call',{name:'get_operation',arguments:{operationId:proposal.id}});assert.equal(result.status,200,await result.clone().text());const operation=JSON.parse((await result.json()).result.content[0].text);assert.equal(operation.state,'succeeded',JSON.stringify({tool,state:operation.state,code:operation.resultCode}));
    const history=await fetchWorker(root+'/servers/'+sid+'/operations',{headers:{cookie:a.cookie}});assert.equal(history.status,200);assert.ok((await history.json()).data.items.some(item=>item.id===proposal.id && item.approverId===a.userId));
  }
  const connection=(await (await fetchWorker(path,{headers:{cookie:a.cookie}})).json()).data;
  const revoked=await write(path+'/revoke',{},connection.revision);assert.equal(revoked.status,200,await revoked.clone().text());assert.equal((await send('4')).status,401);assert.equal((await rpc(f,tokens.access_token,'tools/list')).status,401);
  if(rconSettings)await runDriver(1);
  }finally{if(relay)await new Promise(done=>relay.close(done));}
}
test('Connector wire lifecycle, write consent, approved dispatch and revocation run in workerd',async()=>{
  await connectorMcpRoundtrip({playersOnline:2,maxPlayers:20,players:['Steve','Alex']});
});
test('REAL local Minecraft reads and approved writes cross connector API and authenticated MCP', {skip:process.env.SUNE_REAL_MINECRAFT!=='true'},async()=>{
  const settings=JSON.parse(await readFile('.local/minecraft-test/config.private.json','utf8'));
  const sample=await readRconPlayers({host:settings.rconHost,port:settings.rconPort,password:settings.rconPassword});assert.ok(sample.players!==null);
  await connectorMcpRoundtrip(sample,settings);
});

test('MCP discovery, direct Discord return, explicit consent, PKCE and scoped read transport run in workerd',async()=>{
  const f=await mcpFixture();
  const anonymous=await fetchWorker('/mcp/'+f.iid);assert.equal(anonymous.status,401,await anonymous.clone().text());assert.match(anonymous.headers.get('www-authenticate'),/oauth-protected-resource/);
  const metadata=await (await fetchWorker('/.well-known/oauth-protected-resource/mcp/'+f.iid)).json();assert.equal(metadata.resource,f.resource);assert.deepEqual(metadata.authorization_servers,[origin+f.issuer]);
  const as=await (await fetchWorker('/.well-known/oauth-authorization-server'+f.issuer)).json();assert.equal(as.issuer,origin+f.issuer);assert.ok(as.code_challenge_methods_supported.includes('S256'));
  const authorization=await authorizeClient(f);assert.equal(authorization.result.status,302,await authorization.result.clone().text());assert.ok(authorization.code);
  const bounce=await fetchWorker(authorization.path);assert.equal(bounce.status,302);const returnTo=new URL(bounce.headers.get('location')).searchParams.get('returnTo');assert.equal(returnTo,authorization.path);
  const flow=await fetchWorker('/auth/login?returnTo='+encodeURIComponent(returnTo));assert.equal(flow.status,302,await flow.clone().text());
  const issued=await exchange(f,authorization);assert.equal(issued.status,200,await issued.clone().text());const tokens=await issued.json();assert.ok(tokens.refresh_token);assert.equal(tokens.expires_in,900);
  assert.equal((await exchange(f,authorization)).status,400);
  const listed=await rpc(f,tokens.access_token,'tools/list');assert.equal(listed.status,200,await listed.clone().text());const tools=(await listed.json()).result.tools;assert.deepEqual(tools.map(t=>t.name).sort(),['get_online_players','get_operation','get_server_capabilities','get_server_status']);
  const read=await rpc(f,tokens.access_token,'tools/call',{name:'get_server_status',arguments:{}});assert.equal(read.status,200,await read.clone().text());const observation=JSON.parse((await read.json()).result.content[0].text);assert.equal(observation.serverId,f.sid);assert.equal(observation.source.adapterVersion,'software-test');assert.equal(observation.metrics.tps,null);
  const invalid=await (await rpc(f,tokens.access_token,'tools/call',{name:'get_server_status',arguments:{serverId:randomUUID()}})).json();assert.ok(invalid.error || invalid.result.isError);
  const write=await (await rpc(f,tokens.access_token,'tools/call',{name:'minecraft_command',arguments:{command:'stop'}})).json();assert.ok(write.error || write.result.isError);
  assert.equal((await rpc(f,tokens.access_token,'tools/list',{}, {origin:'https://evil.invalid'})).status,403);
  assert.equal((await fetchWorker('/mcp/'+f.iid,{headers:{cookie:f.a.cookie}})).status,401);
  const profile=await (await fetchWorker('/api/v1/mcp-instances/'+f.iid+'/client-config',{headers:{cookie:f.a.cookie}})).json();assert.equal(profile.data.configuration.mcpServers.sune.serverUrl,f.resource);assert.ok(!JSON.stringify(profile).includes(tokens.access_token));
  const legacy=await fetchWorker('/mcp/'+f.iid,{method:'POST',headers:{authorization:'Bearer '+tokens.access_token,'content-type':'application/json',accept:'application/json, text/event-stream','mcp-protocol-version':'2025-11-25'},body:JSON.stringify({jsonrpc:'2.0',id:2,method:'initialize',params:{protocolVersion:'2025-11-25',capabilities:{},clientInfo:{name:'Legacy software test',version:'1'}}})});assert.equal(legacy.status,200,await legacy.clone().text());
  const legacyText=await legacy.text(),legacyResult=JSON.parse(legacy.headers.get('content-type').includes('text/event-stream')?legacyText.split('\n').find(line=>line.startsWith('data: ')).slice(6):legacyText);assert.equal(legacyResult.result.protocolVersion,'2025-11-25');
  const legacyTools=await fetchWorker('/mcp/'+f.iid,{method:'POST',headers:{authorization:'Bearer '+tokens.access_token,'content-type':'application/json',accept:'application/json, text/event-stream','mcp-protocol-version':'2025-11-25'},body:JSON.stringify({jsonrpc:'2.0',id:3,method:'tools/list',params:{}})});assert.equal(legacyTools.status,200,await legacyTools.clone().text());const legacyToolsText=await legacyTools.text();assert.equal(JSON.parse(legacyTools.headers.get('content-type').includes('text/event-stream')?legacyToolsText.split('\n').find(line=>line.startsWith('data: ')).slice(6):legacyToolsText).result.tools.length,4);
  const client=new Client({name:'SDK integration',version:'1'});
  const transport=new StreamableHTTPClientTransport(new URL(f.resource),{authProvider:{token:async()=>tokens.access_token},fetch:(url,options)=>fetchWorker(new URL(typeof url==='string'?url:url instanceof URL?url.href:url.url).pathname,options)});
  try{await client.connect(transport);assert.deepEqual((await client.listTools()).tools.map(t=>t.name).sort(),['get_online_players','get_operation','get_server_capabilities','get_server_status']);const status=await client.callTool({name:'get_server_status',arguments:{}});assert.equal(JSON.parse(status.content[0].text).serverId,f.sid);}finally{await client.close();}
});

test('Agent authorization rejects wrong resource, CSRF, consent replay, PKCE and foreign principals',async()=>{
  const f=await mcpFixture(),a=await authorizeClient(f);assert.equal(a.result.status,302);
  const headers={cookie:f.a.cookie+'; '+a.consentCookie,origin,'content-type':'application/x-www-form-urlencoded'};
  assert.equal((await fetchWorker(f.issuer+'/authorize',{method:'POST',headers,body:a.body})).status,400);
  const wrong=await exchange(f,a,{code_verifier:'bad'});assert.equal(wrong.status,400);
  assert.equal((await exchange(f,a,{resource:origin+'/mcp/'+randomUUID()})).status,400);
  const issued=await exchange(f,a);assert.equal(issued.status,200,await issued.clone().text());
  const foreign=await fetchWorker(a.path,{headers:{cookie:f.other.cookie}});assert.equal(foreign.status,404);
  const badScope=await authorizeClient(f,{scope:'mcp:write'});assert.equal(badScope.page.status,400);
  const denied=await authorizeClient(f,{decision:'deny'});assert.equal(denied.result.status,302);assert.equal(new URL(denied.result.headers.get('location')).searchParams.get('error'),'access_denied');
  // Get a fresh consent but submit without the session-bound CSRF token.
  const page=await fetchWorker(a.path,{headers:{cookie:f.a.cookie}}),html=await page.text(),handle=/name="handle" value="([^"]+)"/.exec(html)[1];
  const cookies=page.headers.getSetCookie().map(value=>value.split(';')[0]).join('; ');
  const invalidCsrf=await fetchWorker(f.issuer+'/authorize',{method:'POST',headers:{...headers,cookie:f.a.cookie+'; '+cookies},body:new URLSearchParams({handle,decision:'approve',csrf:'wrong'})});assert.equal(invalidCsrf.status,403);
  for(const source of [undefined,'null','https://evil.invalid']){
    const hostileHeaders={...headers,cookie:f.a.cookie+'; '+cookies};
    if(source===undefined)delete hostileHeaders.origin;else hostileHeaders.origin=source;
    const rejected=await fetchWorker(f.issuer+'/authorize',{method:'POST',headers:hostileHeaders,body:new URLSearchParams({handle,decision:'approve',csrf:f.a.csrf})});
    assert.equal(rejected.status,403);assert.equal((await rejected.json()).error,'csrf_rejected');
  }
});

test('Browser-generated consent POST preserves Origin, completes PKCE and hides referrer from loopback',{
  skip:!process.env.SUNE_PLAYWRIGHT_MODULE,timeout:60000
},async()=>{
  const {chromium}=await import(process.env.SUNE_PLAYWRIGHT_MODULE);
  let postedOrigin,postStatus,callbackUrl,callbackReferrer,browser;
  const receiver=createHttpServer((request,response)=>{
    if(request.url.startsWith('/callback?')){callbackUrl=new URL(request.url,'http://127.0.0.1:'+receiver.address().port);callbackReferrer=request.headers.referer;}
    response.writeHead(200,{'content-type':'text/plain','cache-control':'no-store'}).end('Consent received by isolated test client');
  });
  await new Promise(done=>receiver.listen(0,'127.0.0.1',done));
  try{
    const f=await mcpFixture(),a=await authorizeClient(f,{submit:false,redirect:'http://127.0.0.1:'+receiver.address().port+'/callback'});
    browser=await chromium.launch({channel:'chrome',headless:true});
    const context=await browser.newContext();
    // Disposable test sessions only. The browser generates Origin and submits
    // the form; no hand-written Origin header can mask a policy regression.
    const pairs=[f.a.cookie,...a.page.headers.getSetCookie().map(value=>value.split(';')[0])];
    await context.addCookies(pairs.map(pair=>{const split=pair.indexOf('=');return {name:pair.slice(0,split),value:pair.slice(split+1),url:origin,secure:true,httpOnly:true,sameSite:'Lax'};}));
    await context.route(origin+'/**',async route=>{
      const request=route.request(),url=new URL(request.url());
      if(url.origin===origin && url.pathname===f.issuer+'/authorize'){
        const response=request.method()==='GET'?a.page:await fetchWorker(url.pathname+url.search,{method:request.method(),headers:await request.allHeaders(),body:request.postDataBuffer()});
        if(request.method()==='POST'){postedOrigin=(await request.allHeaders()).origin;postStatus=response.status;}
        const responseHeaders=Object.fromEntries(response.headers);delete responseHeaders['set-cookie'];
        await route.fulfill({status:response.status,headers:responseHeaders,body:request.method()==='GET'?a.html:Buffer.from(await response.arrayBuffer())});
      }else await route.abort();
    });
    const page=await context.newPage();await page.goto(origin+a.path);
    await Promise.all([page.waitForNavigation(),page.getByRole('button',{name:'Cho phép đọc',exact:true}).click()]);
    assert.equal(postedOrigin,origin,'Browser form POST must carry the canonical origin');
    assert.equal(postStatus,302);assert.equal(callbackReferrer,undefined,'OAuth query must not reach the loopback client as Referer');
    assert.ok(callbackUrl,'Browser must reach the validated client redirect after approval');
    assert.equal(callbackUrl.searchParams.get('state'),'client-state');
    a.code=callbackUrl.searchParams.get('code');assert.ok(a.code);
    const issued=await exchange(f,a);assert.equal(issued.status,200);
    const tokens=await issued.json();assert.equal((await rpc(f,tokens.access_token,'tools/list')).status,200);
  }finally{await browser?.close();await new Promise(done=>receiver.close(done));}
});

test('PostgreSQL rejects token replay, cross-instance use, grant revocation, policy and binding changes immediately',async()=>{
  const f=await mcpFixture(),a=await authorizeClient(f);
  const exchanges=await Promise.all([exchange(f,a),exchange(f,a)]);assert.deepEqual(exchanges.map(r=>r.status).sort(),[200,400]);
  const tokens=await exchanges.find(r=>r.status===200).json();
  const refreshBody=new URLSearchParams({grant_type:'refresh_token',client_id:a.clientId,refresh_token:tokens.refresh_token,resource:f.resource});
  const refreshed=await fetchWorker(f.issuer+'/token',{method:'POST',body:refreshBody,headers:{'content-type':'application/x-www-form-urlencoded'}});assert.equal(refreshed.status,200,await refreshed.clone().text());
  assert.equal((await fetchWorker(f.issuer+'/token',{method:'POST',body:refreshBody,headers:{'content-type':'application/x-www-form-urlencoded'}})).status,400);
  const latest=await refreshed.json(),other=await mcpFixture();assert.equal((await rpc(other,latest.access_token,'tools/list')).status,401);
  await pool.query("UPDATE policies SET rules=jsonb_set(rules,'{players}','\"block\"') WHERE workspace_id=$1 AND server_id=$2",[f.wid,f.sid]);
  const listed=await (await rpc(f,latest.access_token,'tools/list')).json();assert.deepEqual(listed.result.tools.map(t=>t.name),['get_server_status','get_server_capabilities','get_operation']);
  await pool.query('UPDATE connections SET binding_version=binding_version+1 WHERE workspace_id=$1 AND id=$2',[f.wid,f.cid]);assert.equal((await rpc(f,latest.access_token,'tools/list')).status,401);
  await pool.query('UPDATE connections SET binding_version=binding_version-1 WHERE workspace_id=$1 AND id=$2',[f.wid,f.cid]);
  const root='/api/v1/workspaces/'+f.wid+'/agent-grants',grants=await (await fetchWorker(root,{headers:{cookie:f.a.cookie}})).json(),grant=grants.data.items[0];
  assert.equal((await fetchWorker(root,{headers:{cookie:f.other.cookie}})).status,404);
  const key=randomUUID(),revokeHeaders={cookie:f.a.cookie,origin,'x-csrf-token':f.a.csrf,'content-type':'application/json','idempotency-key':key,'if-match':`"${grant.revision}"`};
  const revoked=await fetchWorker(root+'/'+grant.id+'/revoke',{method:'POST',headers:revokeHeaders,body:'{}'});assert.equal(revoked.status,200,await revoked.clone().text());assert.equal((await revoked.json()).data.state,'revoked');
  assert.equal((await fetchWorker(root+'/'+grant.id+'/revoke',{method:'POST',headers:revokeHeaders,body:'{}'})).status,200);
  assert.equal((await rpc(f,latest.access_token,'tools/list')).status,401);
});

test('OAuth token revocation, membership loss and instance suspension deny MCP without trusting KV claims',async()=>{
  const f=await mcpFixture(),a=await authorizeClient(f),issued=await exchange(f,a);assert.equal(issued.status,200);const tokens=await issued.json();
  await pool.query("UPDATE memberships SET role='viewer' WHERE workspace_id=$1 AND user_id=$2",[f.wid,f.a.userId]);assert.equal((await rpc(f,tokens.access_token,'tools/list')).status,401);
  await pool.query("UPDATE memberships SET role='owner' WHERE workspace_id=$1 AND user_id=$2",[f.wid,f.a.userId]);
  await pool.query("UPDATE mcp_instances SET state='suspended' WHERE id=$1",[f.iid]);assert.equal((await rpc(f,tokens.access_token,'tools/list')).status,401);
  await pool.query("UPDATE mcp_instances SET state='ready' WHERE id=$1",[f.iid]);
  const revoke=await fetchWorker(f.issuer+'/token',{method:'POST',headers:{'content-type':'application/x-www-form-urlencoded'},body:new URLSearchParams({client_id:a.clientId,token:tokens.access_token,token_type_hint:'access_token'})});assert.equal(revoke.status,200,await revoke.clone().text());
  assert.equal((await rpc(f,tokens.access_token,'tools/list')).status,401);
  const refresh=await fetchWorker(f.issuer+'/token',{method:'POST',headers:{'content-type':'application/x-www-form-urlencoded'},body:new URLSearchParams({client_id:a.clientId,grant_type:'refresh_token',refresh_token:tokens.refresh_token,resource:f.resource})});assert.equal(refresh.status,400,await refresh.clone().text());
});

test('Worker connection lifecycle rejects forged host verification and cross-tenant access without host fetches',async()=>{
  const a=await account(),b=await account(),info=await (await fetchWorker('/api/v1/session',{headers:{cookie:a.cookie}})).json();
  const headers={cookie:a.cookie,origin,'x-csrf-token':info.data.csrfToken,'content-type':'application/json'};
  const write=(path,body={},revision,key=randomUUID())=>fetchWorker(path,{method:'POST',body:JSON.stringify(body),headers:{...headers,'idempotency-key':key,...(revision?{'if-match':`"${revision}"`}:{})}});
  const wid=(await (await write('/api/v1/workspaces',{name:'Worker lifecycle'})).json()).data.id,root='/api/v1/workspaces/'+wid;
  const key=randomUUID(),created=await write(root+'/connections',{hostType:'rcon',mode:'connector'},undefined,key);assert.equal(created.status,201,await created.clone().text());
  const host=(await created.json()).data,path=root+'/connections/'+host.id;
  assert.equal((await (await write(root+'/connections',{hostType:'rcon',mode:'connector'},undefined,key)).json()).data.id,host.id);
  assert.equal((await fetchWorker(path,{headers:{cookie:b.cookie}})).status,404);
  assert.equal((await write(path+'/checks',{testOutcome:'success'},1)).status,400);
  const calls=mockCalls.length,checked=await write(path+'/checks',{},1);assert.equal(checked.status,201,await checked.clone().text());
  const proof=(await checked.json()).data;assert.equal(proof.state,'failed');assert.equal(proof.errorCode,'HOST_ADAPTER_NOT_CONFIGURED');assert.equal(mockCalls.length,calls);
  assert.equal((await write(root+'/servers',{name:'Unverified server',connectionId:host.id,checkId:proof.id})).status,409);
  const current=(await (await fetchWorker(path,{headers:{cookie:a.cookie}})).json()).data;
  const revoked=await write(path+'/revoke',{},current.revision);assert.equal(revoked.status,200,await revoked.clone().text());
  assert.equal((await write(path+'/checks',{},(await revoked.json()).data.revision)).status,409);
});

test('Worker health/readiness, canonical origin, private gateway and anonymous API',async()=>{
  for(const path of ['/healthz','/readyz','/auth/providers']){const r=await fetchWorker(path);assert.equal(r.status,200);assert.equal(r.headers.get('cache-control'),'no-store');}
  assert.equal((await mf.dispatchFetch(origin+'/healthz')).status,403);
  assert.equal((await mf.dispatchFetch('https://preview.sune-web.pages.dev/healthz',{headers:{'x-sune-client-ip':'test'}})).status,403);
  assert.equal((await fetchWorker('/api/v1/session')).status,401);
  assert.equal((await fetchWorker('/auth/dev-login',{method:'POST'})).status,404);
});
test('Worker Discord code exchange uses single-use flow and separate secure cookies',async()=>{
  const flow=await login(); const before=tokenCalls;
  const result=await fetchWorker('/auth/callback?state='+flow.state+'&code=test-code',{headers:{cookie:flow.cookie}});
  assert.equal(result.status,303,JSON.stringify({body:await result.clone().text(),mockCalls}));assert.equal(result.headers.get('location'),origin+'/#/dashboard/overview');
  assert.equal(result.headers.getSetCookie().length,2);
  for(const item of result.headers.getSetCookie())assert.match(item,/HttpOnly; Secure; SameSite=lax/i);
  const session=cookie(result,'__Host-sune_session');assert.ok(session);
  const info=await fetchWorker('/api/v1/session',{headers:{cookie:session}});assert.equal(info.status,200);
  assert.equal((await info.json()).data.user.displayName,'Thành viên <Sune>');
  assert.equal((await fetchWorker('/auth/callback?state='+flow.state+'&code=test-code',{headers:{cookie:flow.cookie}})).status,400);
  assert.equal(tokenCalls,before+1);
});
test('Worker rejects duplicate/foreign inputs, cancellation and provider failures',async()=>{
  assert.equal((await fetchWorker('/auth/login?returnTo=https://evil.invalid')).status,400);
  assert.equal((await fetchWorker('/auth/login?unexpected=yes')).status,400);
  let flow=await login();assert.equal((await fetchWorker('/auth/callback?state='+flow.state+'&state='+flow.state+'&code=x',{headers:{cookie:flow.cookie}})).status,400);
  flow=await login();const cancelled=await fetchWorker('/auth/callback?state='+flow.state+'&error=access_denied',{headers:{cookie:flow.cookie}});
  assert.equal(cancelled.status,400);assert.equal((await cancelled.json()).error.code,'AUTH_CANCELLED');
  flow=await login();discordFailure=true;
  try{const failed=await fetchWorker('/auth/callback?state='+flow.state+'&code=x',{headers:{cookie:flow.cookie}});assert.equal(failed.status,503);assert.equal((await failed.json()).error.code,'AUTH_PROVIDER_UNAVAILABLE');}finally{discordFailure=false;}
});
test('Worker enforces tenant isolation, schemas, CSRF, idempotency and ETag',async()=>{
  const a=await account(), b=await account();
  const info=await (await fetchWorker('/api/v1/session',{headers:{cookie:a.cookie}})).json();
  const headers={cookie:a.cookie,origin,'x-csrf-token':info.data.csrfToken,'content-type':'application/json','idempotency-key':randomUUID()};
  assert.equal((await fetchWorker('/api/v1/workspaces',{method:'POST',body:'{"name":"Sune"}',headers:{...headers,origin:'https://evil.invalid'}})).status,403);
  assert.equal((await fetchWorker('/api/v1/workspaces',{method:'POST',body:'{"name":"Sune","role":"owner"}',headers})).status,400);
  const created=await fetchWorker('/api/v1/workspaces',{method:'POST',body:'{"name":"Sune"}',headers});assert.equal(created.status,201);
  const workspace=(await created.json()).data;
  const duplicate=await fetchWorker('/api/v1/workspaces',{method:'POST',body:'{"name":"Sune"}',headers});assert.equal((await duplicate.json()).data.id,workspace.id);
  const path='/api/v1/workspaces/'+workspace.id;
  assert.equal((await fetchWorker(path,{headers:{cookie:b.cookie}})).status,404);
  assert.equal((await fetchWorker('/api/v1/workspaces?limit=50&limit=50',{headers:{cookie:a.cookie}})).status,400);
  const renamed=await fetchWorker(path,{method:'PATCH',body:'{"name":"New Sune"}',headers:{...headers,'if-match':'"1"'}});assert.equal(renamed.status,200);assert.equal(renamed.headers.get('etag'),'"2"');
  assert.equal((await fetchWorker(path,{method:'PATCH',body:'{"name":"Other"}',headers:{...headers,'if-match':'"1"'}})).status,412);
});
test('Worker separates concurrent sessions and revokes logout immediately',async()=>{
  const accounts=await Promise.all(Array.from({length:8},account));
  const responses=await Promise.all(accounts.map(a=>fetchWorker('/api/v1/session',{headers:{cookie:a.cookie}})));
  const infos=await Promise.all(responses.map(r=>r.json()));assert.deepEqual(infos.map(v=>v.data.user.id),accounts.map(a=>a.userId));
  const a=accounts[0];
  assert.equal((await fetchWorker('/api/v1/session/logout',{method:'POST',headers:{cookie:a.cookie,origin,'content-type':'application/json'},body:'{}'})).status,403);
  const out=await fetchWorker('/api/v1/session/logout',{method:'POST',headers:{cookie:a.cookie,origin,'content-type':'application/json','x-csrf-token':infos[0].data.csrfToken},body:'{}'});
  assert.equal(out.status,204);assert.equal(await out.text(),'');assert.match(out.headers.get('set-cookie'),/Max-Age=0/);
  assert.equal((await fetchWorker('/api/v1/session',{headers:{cookie:a.cookie}})).status,401);
});
test('Worker limits large bodies and OAuth bursts before database writes',async()=>{
  const tooBig=await fetchWorker('/api/v1/workspaces',{method:'POST',body:'x'.repeat(16385)});assert.equal(tooBig.status,413);
  const statuses=[];for(let i=0;i<11;i++)statuses.push((await fetchWorker('/auth/login',{headers:{'x-sune-client-ip':'rate-case'}})).status);
  assert.deepEqual(statuses,[...Array(10).fill(302),429]);
  assert.equal((await fetchWorker('/mcp/'+randomUUID())).status,401);
});

test('Global MCP tool admission holds its slot during modern and legacy SSE callbacks', {timeout:30000},async()=>{
  for(const legacy of [false,true]) {
    const f=await mcpFixture(),authorization=await authorizeClient(f),exchanged=await exchange(f,authorization);
    assert.equal(exchanged.status,200);const tokens=await exchanged.json();
    const held=await Promise.all(Array.from({length:3},()=>acquireCapacity(pool,{kind:'mcp',workspaceId:f.wid,instanceId:f.iid})));
    const blocker=await pool.connect();let pending,response;
    const call=()=>legacy?fetchWorker('/mcp/'+f.iid,{method:'POST',headers:{authorization:'Bearer '+tokens.access_token,'content-type':'application/json',accept:'application/json, text/event-stream','mcp-protocol-version':'2025-03-26'},
      body:JSON.stringify({jsonrpc:'2.0',id:1,method:'tools/call',params:{name:'get_server_status',arguments:{}}})}):rpc(f,tokens.access_token,'tools/call',{name:'get_server_status',arguments:{}});
    const decode=async r=>{const text=await r.text();if(r.headers.get('content-type')?.startsWith('text/event-stream')){
      const messages=[...text.matchAll(/^data:\s*(.+)$/gm)].map(m=>JSON.parse(m[1]));return messages.find(m=>m.id===1);
    }return JSON.parse(text);};
    try {
      await blocker.query('BEGIN');await blocker.query('LOCK TABLE observations IN ACCESS EXCLUSIVE MODE');
      pending=call();
      const until=Date.now()+3000;let active=0;
      while(Date.now()<until) {
        active=(await pool.query("SELECT count(*)::int n FROM capacity_leases WHERE kind='mcp' AND scope_key=$1",['instance:'+f.iid])).rows[0].n;
        if(active===4)break;await new Promise(done=>setTimeout(done,20));
      }
      assert.equal(active,4,'The delayed tool owns admission before reading observations');
      const limited=await call(),body=await decode(limited);
      assert.equal(limited.status,200);assert.equal(body.result.isError,true);
      const error=JSON.parse(body.result.content[0].text).error;assert.equal(error.code,'CAPACITY_LIMITED');assert.ok(error.retryAfterSeconds>=1);
      await blocker.query('ROLLBACK');response=await pending;
      assert.equal(response.status,200);const completed=await decode(response);assert.notEqual(completed.result.isError,true);
    } finally {
      await blocker.query('ROLLBACK');blocker.release();
      if(pending && !response){const abandoned=await pending.catch(()=>undefined);if(abandoned && !abandoned.bodyUsed)await abandoned.text().catch(()=>{});}
      await Promise.all(held.map(lease=>lease.release()));
    }
    assert.equal((await pool.query("SELECT count(*)::int n FROM capacity_leases WHERE kind='mcp' AND scope_key=$1",['instance:'+f.iid])).rows[0].n,0);
  }
});
