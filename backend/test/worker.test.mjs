import { before, after, test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createServer } from 'node:net';
import { randomBytes, randomUUID } from 'node:crypto';
import { Miniflare, convertV4MiniflareOptions } from 'miniflare';
import pg from 'pg';
import { LocalPostgres } from '../dist/scripts/local-postgres.js';
import { migrate } from '../dist/src/migrate.js';
import { issueSession } from '../dist/src/sessions.js';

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
  mf=new Miniflare(convertV4MiniflareOptions({modules:true,scriptPath:'.local/worker-bundle/worker.js',compatibilityDate:'2026-10-01',compatibilityFlags:['nodejs_compat'],
    bindings:{PUBLIC_ORIGIN:origin,DISCORD_CLIENT_ID:'1558007339959848970',DISCORD_CLIENT_SECRET:'test-only',CURSOR_SIGNING_KEY:randomBytes(32).toString('base64'),OIDC_FLOW_KEY:randomBytes(32).toString('base64')},
    hyperdrives:{HYPERDRIVE:connectionString},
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
const fetchWorker=(path,options={})=>mf.dispatchFetch(origin+path,{redirect:'manual',...options,headers:{'x-sune-client-ip':'test-'+(++id),...options.headers}});
function cookie(response,name){const item=response.headers.getSetCookie().find(value=>value.startsWith(name+'='));return item?.split(';')[0];}
async function login(){const r=await fetchWorker('/auth/login');assert.equal(r.status,302);return {state:new URL(r.headers.get('location')).searchParams.get('state'),cookie:cookie(r,'__Host-sune_discord')};}
async function account(){const userId=randomUUID();await pool.query('INSERT INTO users(id,display_name) VALUES($1,$2)',[userId,'Worker member']);return {userId,cookie:'__Host-sune_session='+await issueSession(pool,userId)};}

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
  assert.equal((await fetchWorker('/mcp/'+randomUUID())).status,501);
});
