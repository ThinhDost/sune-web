import { before, after, test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createServer } from 'node:net';
import { randomBytes, randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';
import { LocalPostgres } from '../scripts/local-postgres.js';
import type pg from 'pg';
import { readConfig, type Config } from '../src/config.js';
import { createPool, transaction } from '../src/db.js';
import { migrate } from '../src/migrate.js';
import { buildApp } from '../src/app.js';
import { seedFixtures, fixtureIds as ids } from '../src/fixtures.js';
import { issueSession, resolveIdentity } from '../src/sessions.js';
import { hash, seal, unseal, localReturnTo } from '../src/security.js';
import { snapshotSchema } from '../src/registry.js';
import { migrateNeon, SetupError } from '../scripts/neon-setup.js';

const require=createRequire(import.meta.url), Ajv=require('ajv'), Ajv2020=require('ajv/dist/2020'), addFormats=require('ajv-formats');
const ajv=new Ajv({strict:false,allowUnionTypes:true}); addFormats(ajv);
const snapshotValid=ajv.compile(snapshotSchema);
let cluster:LocalPostgres,pool:pg.Pool,config:Config,app:Awaited<ReturnType<typeof buildApp>>;
let ownerA:string,ownerB:string,viewer:string,csrfToken:string;
const root=`/api/v1/workspaces/${ids.workspaceA}`, server=`${root}/servers/${ids.serverA}`;
const headers=(cookie=ownerA,extra:Record<string,string>={})=>({cookie,...extra});
const mutation=(extra:Record<string,string>={})=>headers(ownerA,{origin:config.origin,'x-csrf-token':csrfToken,...extra});
const get=(url:string,cookie=ownerA)=>app.inject({url,headers:headers(cookie)});
async function freePort() { const socket=createServer(); await new Promise<void>(resolve=>socket.listen(0,'127.0.0.1',resolve)); const address=socket.address(); if (!address || typeof address==='string') throw new Error('No local port'); await new Promise<void>((resolve,reject)=>socket.close(error=>error ? reject(error) : resolve())); return address.port; }

before(async ()=>{
  const password=randomBytes(24).toString('hex'),port=await freePort(),databaseDir=await mkdtemp(join(tmpdir(),'sune-test-pg-'));
  cluster=new LocalPostgres({databaseDir,port,user:'sune_test',password,persistent:true,createPostgresUser:false,authMethod:'scram-sha-256',postgresFlags:['-h','127.0.0.1'],initdbFlags:['--encoding=UTF8','--locale=C'],onLog:()=>{},onError:()=>{}});
  await cluster.initialise(); await cluster.start(); await cluster.createDatabase('sune_test');
  config=readConfig({NODE_ENV:'test',DATABASE_URL:`postgresql://sune_test:${password}@127.0.0.1:${port}/sune_test`,ALLOW_FIXTURES:'true',DEV_LOGIN:'true'});
  pool=createPool(config); pool.on('error',()=>{}); await migrate(pool); await seedFixtures(pool,config);
  app=await buildApp(pool,config,{rateLimits:false});
  ownerA='sune_session='+await issueSession(pool,ids.ownerA); ownerB='sune_session='+await issueSession(pool,ids.ownerB); viewer='sune_session='+await issueSession(pool,ids.viewerA);
  csrfToken=(await get('/api/v1/session')).json().data.csrfToken;
}, {timeout:120000});
after(async ()=>{ if(app) await app.close(); if(pool) await pool.end(); if(cluster) await cluster.stop(); });

test('PostgreSQL migrations persist once and reject changed applied checksums',async()=>{
  await migrate(pool); assert.equal((await pool.query('SELECT count(*)::int AS n FROM schema_migrations')).rows[0].n,10);
  const prior=(await pool.query("SELECT checksum FROM schema_migrations WHERE name='001_foundation.sql'")).rows[0].checksum;
  await pool.query("UPDATE schema_migrations SET checksum='changed' WHERE name='001_foundation.sql'"); await assert.rejects(migrate(pool),/Applied migration has changed/);
  await pool.query("UPDATE schema_migrations SET checksum=$1 WHERE name='001_foundation.sql'",[prior]);
});
test('Seed never overwrites an existing database',async()=>{ await assert.rejects(seedFixtures(pool,config),/empty dedicated database/); });
test('Direct Neon migration can replay Sune migrations while preserving another auth schema and application data',async()=>{
  const priorName=(await pool.query('SELECT name FROM public.workspaces WHERE id=$1',[ids.workspaceA])).rows[0].name;
  await pool.query('CREATE SCHEMA neon_auth');
  await pool.query('CREATE TABLE neon_auth.existing_auth(id integer PRIMARY KEY,marker text NOT NULL)');
  await pool.query("INSERT INTO neon_auth.existing_auth VALUES(1,'preserve-auth')");
  const client=await pool.connect();
  try {
    const result=await migrateNeon(client,'sune_test');
    assert.equal(result.publicTableCount,30); assert.deepEqual(result.otherSchemasPreserved,['neon_auth']); assert.equal(result.fixturesSeeded,false);
    assert.equal((await client.query('SELECT marker FROM neon_auth.existing_auth WHERE id=1')).rows[0].marker,'preserve-auth');
    assert.equal((await client.query('SELECT name FROM public.workspaces WHERE id=$1',[ids.workspaceA])).rows[0].name,priorName);
  } finally { client.release(); }
});
test('Direct Neon migration initializes only public in an empty application database with existing auth data',async()=>{
  await cluster.createDatabase('sune_setup');
  const setupUrl=new URL(config.databaseUrl); setupUrl.pathname='/sune_setup';
  const setupPool=createPool({...config,databaseUrl:setupUrl.href}),client=await setupPool.connect();
  try {
    await client.query('CREATE SCHEMA neon_auth');
    await client.query('CREATE TABLE neon_auth.existing_auth(id integer PRIMARY KEY,marker text NOT NULL)');
    await client.query("INSERT INTO neon_auth.existing_auth VALUES(1,'preserve-auth')");
    const result=await migrateNeon(client,'sune_setup');
    assert.equal(result.publicTableCount,30); assert.deepEqual(result.otherSchemasPreserved,['neon_auth']);
    assert.equal((await client.query('SELECT count(*)::int AS n FROM public.users')).rows[0].n,0);
    assert.equal((await client.query('SELECT count(*)::int AS n FROM public.workspaces')).rows[0].n,0);
    assert.equal((await client.query('SELECT marker FROM neon_auth.existing_auth WHERE id=1')).rows[0].marker,'preserve-auth');
    assert.equal((await migrateNeon(client,'sune_setup')).publicTableCount,30);
  } finally { client.release(); await setupPool.end(); }
});
test('Direct Neon migration refuses unrelated public tables and wrong database without changing existing data',async()=>{
  await pool.query('CREATE TABLE public.unrelated_setup_test(id integer PRIMARY KEY,marker text NOT NULL)');
  await pool.query("INSERT INTO public.unrelated_setup_test VALUES(1,'keep-me')");
  const client=await pool.connect();
  try {
    await assert.rejects(migrateNeon(client,'sune_test'),(error:unknown)=>error instanceof SetupError && error.code==='UNEXPECTED_PUBLIC_OBJECTS');
    await assert.rejects(migrateNeon(client,'wrong_database'),(error:unknown)=>error instanceof SetupError && error.code==='DATABASE_TARGET_MISMATCH');
    assert.equal((await client.query('SELECT marker FROM public.unrelated_setup_test WHERE id=1')).rows[0].marker,'keep-me');
    assert.equal((await client.query('SELECT count(*)::int AS n FROM schema_migrations')).rows[0].n,10);
  } finally { client.release(); await pool.query('DROP TABLE public.unrelated_setup_test'); }
});
test('Health, readiness, request IDs and no-store headers',async()=>{
  const one=await app.inject('/healthz'),two=await app.inject({url:'/healthz',headers:{'x-request-id':'attacker-value'}});
  assert.equal(one.statusCode,200); assert.equal((await app.inject('/readyz')).statusCode,200);
  assert.equal(one.headers['cache-control'],'no-store'); assert.equal(one.headers['x-content-type-options'],'nosniff');
  assert.notEqual(one.json().meta.requestId,two.json().meta.requestId); assert.notEqual(two.json().meta.requestId,'attacker-value');
});
test('Authentication comes from a stored session, not caller-selected user IDs',async()=>{
  assert.equal((await app.inject('/api/v1/session')).statusCode,401);
  assert.equal((await app.inject({url:server+'/snapshot',headers:{'x-user-id':ids.ownerA,authorization:'Bearer fake'}})).statusCode,401);
  const response=await get('/api/v1/session'); assert.equal(response.json().data.user.id,ids.ownerA); assert.equal(response.json().data.workspaces.length,1);
  const raw=ownerA.slice('sune_session='.length),stored=(await pool.query('SELECT token_hash FROM sessions WHERE token_hash=$1',[hash(raw)])).rows[0];
  assert.ok(stored); assert.notEqual(stored.token_hash,raw);
});
test('Expired and revoked sessions fail',async()=>{
  const raw=await issueSession(pool,ids.ownerA),cookie='sune_session='+raw;
  await pool.query("UPDATE sessions SET expires_at=now()-interval '1 second' WHERE token_hash=$1",[hash(raw)]); assert.equal((await get('/api/v1/session',cookie)).statusCode,401);
  await pool.query("UPDATE sessions SET expires_at=now()+interval '1 hour',revoked_at=now() WHERE token_hash=$1",[hash(raw)]); assert.equal((await get('/api/v1/session',cookie)).statusCode,401);
});
test('Other tenants cannot read workspaces, servers, observations, policies or MCP instances',async()=>{
  for (const path of [root,root+'/servers',server,server+'/snapshot',server+'/players',server+'/console',server+'/policies',root+'/entitlements',root+'/mcp-instances',`/api/v1/mcp-instances/${ids.instanceA}`,`/api/v1/mcp-instances/${ids.instanceA}/client-config`]) assert.equal((await get(path,ownerB)).statusCode,404,path);
  assert.equal((await get(`${root}/servers/${ids.serverB}`)).statusCode,404);
});
test('Composite foreign keys reject cross-workspace connection and instance bindings',async()=>{
  await assert.rejects(pool.query('INSERT INTO servers(workspace_id,id,name,normalized_name,connection_id,external_server_id) VALUES($1,$2,$3,$3,$4,$3)',[ids.workspaceA,randomUUID(),'cross-tenant',ids.connectionB]),(error:any)=>error.code==='23503');
  await assert.rejects(pool.query("INSERT INTO mcp_instances(workspace_id,id,server_id,state) VALUES($1,$2,$3,'draft')",[ids.workspaceA,randomUUID(),ids.serverB]),(error:any)=>error.code==='23503');
});
test('Mutations require exact Origin and the session CSRF token',async()=>{
  for (const input of [headers(),headers(ownerA,{origin:config.origin}),mutation({origin:'https://evil.invalid'}),mutation({'x-csrf-token':'invalid'})]) {
    const result=await app.inject({method:'POST',url:'/api/v1/workspaces',headers:input,payload:{name:'should not exist'}}); assert.equal(result.statusCode,403);
  }
});
test('Strict request schemas reject unknown fields, malformed IDs, limits and names',async()=>{
  for (const payload of [{name:'okay',role:'owner'},{name:42},{name:''},{name:'  '},{name:'x\nunsafe'}]) assert.equal((await app.inject({method:'POST',url:'/api/v1/workspaces',headers:mutation({'idempotency-key':randomUUID()}),payload})).statusCode,400);
  for(const query of ['limit=101','limit=0','limit=abc','limit=1&unknown=true','limit=1&limit=2']) assert.equal((await get(root+'/servers?'+query)).statusCode,400,query);
  assert.equal((await get('/api/v1/workspaces/not-a-uuid')).statusCode,400);
  assert.equal((await app.inject({method:'POST',url:'/api/v1/workspaces',headers:mutation(),payload:{name:'valid'}})).statusCode,400);
});
test('Concurrent idempotent creation returns one workspace, membership and audit event',async()=>{
  const key=randomUUID(),payload={name:'  Shared request  '};
  const responses=await Promise.all(Array.from({length:5},()=>app.inject({method:'POST',url:'/api/v1/workspaces',headers:mutation({'idempotency-key':key}),payload})));
  assert.ok(responses.every(response=>response.statusCode===201)); const id=responses[0]!.json().data.id; assert.ok(responses.every(response=>response.json().data.id===id));
  assert.equal(responses[0]!.json().data.name,'Shared request');
  assert.equal((await pool.query('SELECT count(*)::int AS n FROM audit_events WHERE workspace_id=$1',[id])).rows[0].n,1);
  assert.equal((await pool.query('SELECT role FROM memberships WHERE workspace_id=$1 AND user_id=$2',[id,ids.ownerA])).rows[0].role,'owner');
  assert.equal((await get(`/api/v1/workspaces/${id}/servers`)).json().data.items.length,0);
  assert.equal((await get(`/api/v1/workspaces/${id}/mcp-instances`)).json().data.items.length,0);
  assert.equal((await get(`/api/v1/workspaces/${id}/entitlements`)).json().data.instanceLimit,1);
  assert.equal((await app.inject({method:'POST',url:'/api/v1/workspaces',headers:mutation({'idempotency-key':key}),payload:{name:'Different'}})).statusCode,409);
  await pool.query('DELETE FROM memberships WHERE workspace_id=$1 AND user_id=$2',[id,ids.ownerA]);
  assert.equal((await app.inject({method:'POST',url:'/api/v1/workspaces',headers:mutation({'idempotency-key':key}),payload})).statusCode,404);
});
test('Workspace creation rolls back if a later transaction step fails',async()=>{
  const name='rollback-'+randomUUID();
  await pool.query("CREATE FUNCTION reject_test_audit() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'test failure'; END $$");
  await pool.query('CREATE TRIGGER reject_test_audit BEFORE INSERT ON audit_events FOR EACH ROW EXECUTE FUNCTION reject_test_audit()');
  try { const response=await app.inject({method:'POST',url:'/api/v1/workspaces',headers:mutation({'idempotency-key':randomUUID()}),payload:{name}}); assert.equal(response.statusCode,500); assert.ok(!response.body.includes('test failure')); }
  finally { await pool.query('DROP TRIGGER reject_test_audit ON audit_events'); await pool.query('DROP FUNCTION reject_test_audit()'); }
  assert.equal((await pool.query('SELECT count(*)::int AS n FROM workspaces WHERE name=$1',[name])).rows[0].n,0);
});
test('Parameterized SQL preserves hostile-looking text without executing it',async()=>{
  const name="Test'); DROP TABLE users; --",response=await app.inject({method:'POST',url:'/api/v1/workspaces',headers:mutation({'idempotency-key':randomUUID()}),payload:{name}});
  assert.equal(response.statusCode,201); assert.equal(response.json().data.name,name); assert.equal((await pool.query('SELECT count(*)::int AS n FROM users')).rows[0].n,3);
});
test('If-Match prevents overwriting newer changes and viewers cannot rename',async()=>{
  const current=await get(root); assert.equal(current.headers.etag,'"1"');
  const send=(extra:Record<string,string>)=>app.inject({method:'PATCH',url:root,headers:mutation(extra),payload:{name:'Renamed fixture'}});
  assert.equal((await send({})).statusCode,428); assert.equal((await send({'if-match':'*'})).statusCode,400);
  const result=await send({'if-match':'"1"'}); assert.equal(result.statusCode,200); assert.equal(result.headers.etag,'"2"'); assert.equal((await send({'if-match':'"1"'})).statusCode,412);
  const viewerCsrf=(await get('/api/v1/session',viewer)).json().data.csrfToken;
  assert.equal((await app.inject({method:'PATCH',url:root,headers:headers(viewer,{origin:config.origin,'x-csrf-token':viewerCsrf,'if-match':'"2"'}),payload:{name:'Forbidden'}})).statusCode,403);
});
test('Pagination is stable, signed and bound to user, workspace and collection',async()=>{
  const first=await get(root+'/servers?limit=1'),next=first.json().data.nextCursor; assert.ok(next); assert.equal(first.json().data.items.length,1);
  const second=await get(root+'/servers?limit=1&cursor='+encodeURIComponent(next)); assert.equal(second.statusCode,200); assert.notEqual(first.json().data.items[0].id,second.json().data.items[0].id); assert.equal(second.json().data.nextCursor,null);
  assert.equal((await get(root+'/servers?cursor='+encodeURIComponent(next+'x'))).statusCode,400);
  assert.equal((await get(root+'/servers?cursor='+encodeURIComponent(next),viewer)).statusCode,400);
  assert.equal((await get(server+'/console?cursor='+encodeURIComponent(next))).statusCode,400);
  const b=`/api/v1/workspaces/${ids.workspaceB}/servers?cursor=`+encodeURIComponent(next); assert.equal((await get(b,ownerB)).statusCode,400);
});
test('Console is paginated plain text, never raw HTML or commands',async()=>{
  const first=await get(server+'/console?limit=2'); assert.equal(first.json().data.items.length,2); assert.ok(first.json().data.nextCursor);
  const next=await get(server+'/console?limit=2&cursor='+encodeURIComponent(first.json().data.nextCursor)); assert.equal(next.json().data.items.length,1); assert.equal(next.json().data.nextCursor,null);
});
test('Console follows arrival sequence rather than random UUID ordering',async()=>{
  const id='00000000-0000-4000-8000-000000000001';
  await pool.query("INSERT INTO console_entries(workspace_id,server_id,id,type,text) VALUES($1,$2,$3,'INFO','later entry')",[ids.workspaceA,ids.serverA,id]);
  const response=await get(server+'/console'); assert.equal(response.json().data.items.at(-1).id,id);
  const entries=response.json().data.items; assert.ok(entries.every((entry:any,index:number)=>!index || BigInt(entry.sequence)>BigInt(entries[index-1].sequence)));
});
test('Fresh snapshots and players disclose fixture provenance and unsupported metrics as null',async()=>{
  // Control fixture age on the API clock. PostgreSQL's now() can be a few ms
  // ahead on Windows; a future observation is correctly stale in production.
  await pool.query('UPDATE observations SET observed_at=$2,received_at=$2 WHERE server_id=$1',[ids.serverA,new Date(Date.now()-1000)]);
  const response=await get(server+'/snapshot'),value=response.json().data; assert.equal(response.statusCode,200); assert.ok(snapshotValid(value),JSON.stringify(snapshotValid.errors));
  assert.equal(value.source.kind,'fixture'); assert.equal(value.freshness.state,'fresh'); assert.equal(value.metrics.cpuPercent,null); assert.equal(value.metricAvailability.cpuPercent,'unsupported');
  assert.equal(value.capabilities.find((entry:any)=>entry.tool==='restart_server').supported,false);
  const players=(await get(server+'/players')).json().data; assert.equal(players.items.length,1); assert.equal(players.items[0].gameRole,null); assert.equal(players.source,'fixture');
});
test('Unavailable observations return null metrics rather than manufactured zeroes',async()=>{
  const response=await get(`${root}/servers/${ids.serverEmpty}/snapshot`),value=response.json().data; assert.ok(snapshotValid(value),JSON.stringify(snapshotValid.errors));
  assert.equal(value.freshness.state,'unavailable'); assert.equal(value.serverState,'unknown'); assert.ok(Object.values(value.metrics).every(metric=>metric===null)); assert.equal(value.metricAvailability.tps,'no_sample');
});
test('Stale or unreachable hosts retain the last sample and do not imply Minecraft offline',async()=>{
  await pool.query("UPDATE observations SET observed_at=now()+interval '2 seconds' WHERE server_id=$1",[ids.serverA]);
  assert.equal((await get(server+'/snapshot')).json().data.freshness.state,'fresh');
  await pool.query("UPDATE observations SET observed_at=now()+interval '2 minutes' WHERE server_id=$1",[ids.serverA]);
  assert.equal((await get(server+'/snapshot')).json().data.freshness.state,'stale');
  await pool.query("UPDATE observations SET observed_at=now()-interval '2 minutes' WHERE server_id=$1",[ids.serverA]);
  let value=(await get(server+'/snapshot')).json().data; assert.equal(value.freshness.state,'stale'); assert.equal(value.metrics.tps,19.9); assert.equal(value.metricAvailability.tps,'stale');
  await pool.query("UPDATE connections SET state='unreachable' WHERE id=$1",[ids.connectionA]);
  value=(await get(server+'/snapshot')).json().data; assert.equal(value.connectionState,'unreachable'); assert.equal(value.serverState,'online'); assert.equal(value.freshness.state,'stale');
  assert.equal((await get(server+'/players')).json().data.items.length,1);
  await pool.query("UPDATE connections SET state='ready' WHERE id=$1",[ids.connectionA]);
});
test('Server policies restrict cached reads independently of membership',async()=>{
  await pool.query("UPDATE policies SET rules=jsonb_set(rules,'{status}','\"block\"') WHERE server_id=$1",[ids.serverA]);
  assert.equal((await get(server+'/snapshot')).statusCode,403); assert.equal((await get(`/api/v1/mcp-instances/${ids.instanceA}`)).statusCode,404);
  await pool.query("UPDATE policies SET rules=jsonb_set(rules,'{status}','\"allow\"') WHERE server_id=$1",[ids.serverA]);
});
test('Fixture-disabled API never exposes seeded servers or MCP instances',async()=>{
  const safe=await buildApp(pool,{...config,fixtures:false,devLogin:false},{rateLimits:false});
  try {
    assert.equal((await safe.inject({url:root+'/servers',headers:headers()})).json().data.items.length,0);
    assert.equal((await safe.inject({url:server+'/snapshot',headers:headers()})).statusCode,404);
    assert.equal((await safe.inject({url:root+'/mcp-instances',headers:headers()})).json().data.items.length,0);
    assert.equal((await safe.inject({url:`/api/v1/mcp-instances/${ids.instanceA}`,headers:headers()})).statusCode,404);
    assert.equal((await safe.inject({method:'POST',url:'/auth/dev-login',payload:{}})).statusCode,404);
  } finally { await safe.close(); }
});
test('MCP drafts do not claim working OAuth, provisioning or write execution',async()=>{
  const value=(await get(`/api/v1/mcp-instances/${ids.instanceA}`)).json().data; assert.equal(value.state,'draft'); assert.equal(value.endpoint,config.origin+'/mcp/'+ids.instanceA);
  assert.equal((await get(`/api/v1/mcp-instances/${ids.instanceA}/client-config`)).statusCode,503);
  assert.equal((await app.inject({method:'POST',url:'/mcp/'+ids.instanceA,payload:{jsonrpc:'2.0',method:'tools/call',id:1,params:{name:'restart_server'}}})).statusCode,501);
  assert.equal((await app.inject({method:'POST',url:server+'/operations',headers:mutation(),payload:{tool:'restart_server'}})).statusCode,404);
});
test('Development sign-in requires loopback and exact Origin and sets HttpOnly cookies',async()=>{
  const login=()=>app.inject({method:'POST',url:'/auth/dev-login',headers:{origin:config.origin},payload:{}});
  assert.equal((await app.inject({method:'POST',url:'/auth/dev-login',payload:{}})).statusCode,403);
  assert.equal((await app.inject({method:'POST',url:'/auth/dev-login',headers:{origin:config.origin},remoteAddress:'192.0.2.1',payload:{}})).statusCode,403);
  const response=await login(); assert.equal(response.statusCode,200); assert.match(String(response.headers['set-cookie']),/HttpOnly/); assert.match(String(response.headers['set-cookie']),/SameSite=Lax/);
  const secureConfig={...config,origin:'https://sune.example',fixtures:false,devLogin:false};
  const secure=await buildApp(pool,secureConfig,{rateLimits:false});
  try { assert.equal((await secure.inject({url:'/api/v1/session',headers:headers()})).statusCode,401); const cookie='__Host-sune_session='+await issueSession(pool,ids.ownerA); assert.equal((await secure.inject({url:'/api/v1/session',headers:headers(cookie)})).statusCode,200); }
  finally { await secure.close(); }
});
test('Production config rejects dev login, HTTP origins and unverified remote databases',()=>{
  const base={NODE_ENV:'production',PUBLIC_ORIGIN:'https://sune.example',DATABASE_URL:'postgresql://unused@127.0.0.1/test',CURSOR_SIGNING_KEY:randomBytes(32).toString('base64')};
  assert.throws(()=>readConfig({...base,DEV_LOGIN:'true',ALLOW_FIXTURES:'true'}),/local development/);
  assert.throws(()=>readConfig({...base,PUBLIC_ORIGIN:'http://127.0.0.1:4300'}),/HTTPS/);
  assert.throws(()=>readConfig({...base,DATABASE_URL:'postgresql://unused@database.example/test'}),/verified TLS/);
  assert.throws(()=>readConfig({...base,DATABASE_URL:'postgresql://unused@127.0.0.1/test?sslmode=no-verify'}),/configure TLS separately/);
  assert.throws(()=>readConfig({...base,OIDC_ISSUER:'https://issuer.example'}),/together/);
  assert.throws(()=>readConfig({...base,CURSOR_SIGNING_KEY:''}),/required/);
  assert.equal(readConfig(base).mode,'production');
});
test('OIDC is explicitly unavailable before provider configuration; redirects are local only',async()=>{
  assert.equal((await app.inject('/auth/login')).statusCode,503); assert.equal((await app.inject('/auth/callback?state=fake&code=fake')).statusCode,503);
  assert.equal((await app.inject('/auth/login?returnTo=https%3A%2F%2Fevil.invalid')).statusCode,400);
  for (const url of ['https://evil.invalid','//evil.invalid','/\\evil.invalid','/auth/callback']) assert.throws(()=>localReturnTo(url));
  assert.equal(localReturnTo('/#/dashboard/mcp'),'/#/dashboard/mcp');
});
test('OIDC flow encryption detects tampering and does not store a plaintext verifier',()=>{
  const encrypted=seal({verifier:'sensitive-verifier'},config.flowKey); assert.ok(!encrypted.includes('sensitive-verifier')); assert.deepEqual(unseal(encrypted,config.flowKey),{verifier:'sensitive-verifier'});
  const bytes=Buffer.from(encrypted,'base64url'); bytes[28]=bytes[28]!^1; assert.throws(()=>unseal(bytes.toString('base64url'),config.flowKey)); assert.throws(()=>unseal(encrypted,randomBytes(32)));
});
test('Concurrent first OIDC logins resolve to one provider subject without email merging',async()=>{
  const before=(await pool.query('SELECT count(*)::int AS n FROM users')).rows[0].n;
  const resolve=()=>transaction(pool,client=>resolveIdentity(client,'https://issuer.example','same-subject','Managed member'));
  const results=await Promise.all(Array.from({length:8},resolve)); assert.equal(new Set(results).size,1);
  assert.equal((await pool.query('SELECT count(*)::int AS n FROM users')).rows[0].n,before+1,'Losing concurrent logins must not leave orphan users');
  const other=await transaction(pool,client=>resolveIdentity(client,'https://other-issuer.example','same-subject','Managed member')); assert.notEqual(other,results[0]);
  assert.equal((await pool.query('SELECT count(*)::int AS n FROM users')).rows[0].n,before+2);
});
test('First-login identity and user roll back with the enclosing transaction',async()=>{
  const subject=randomUUID(),before=(await pool.query('SELECT count(*)::int AS n FROM users')).rows[0].n;
  await assert.rejects(transaction(pool,async client=>{
    await resolveIdentity(client,'https://issuer.example',subject,'Rolled back member');
    throw new Error('abort after identity resolution');
  }),/abort after identity resolution/);
  assert.equal((await pool.query('SELECT count(*)::int AS n FROM users')).rows[0].n,before);
  assert.equal((await pool.query('SELECT count(*)::int AS n FROM identities WHERE issuer=$1 AND subject=$2',['https://issuer.example',subject])).rows[0].n,0);
  const restored=await transaction(pool,client=>resolveIdentity(client,'https://issuer.example',subject,'Retried member'));
  assert.equal((await pool.query('SELECT user_id FROM identities WHERE issuer=$1 AND subject=$2',['https://issuer.example',subject])).rows[0].user_id,restored);
});
test('OpenAPI 3.1 is generated from runtime routes and validates actual nullable responses',async()=>{
  const spec=app.swagger() as any; assert.equal(spec.openapi,'3.1.0'); assert.ok(spec.paths['/api/v1/workspaces/{workspaceId}/servers/{serverId}/snapshot']);
  const exported=JSON.parse(await readFile(new URL('../../openapi.json',import.meta.url),'utf8')); assert.equal(exported.openapi,'3.1.0');
  const jsonAjv=new Ajv2020({strict:false,allowUnionTypes:true}); addFormats(jsonAjv);
  const operation=spec.paths['/api/v1/workspaces/{workspaceId}/servers/{serverId}/snapshot'].get;
  const schema={...operation.responses['200'].content['application/json'].schema,components:spec.components};
  const validate=jsonAjv.compile(schema),response=await get(server+'/snapshot'); assert.ok(validate(response.json()),JSON.stringify(validate.errors));
  const text=JSON.stringify(spec); assert.ok(!text.includes(config.databaseUrl)); assert.ok(!text.includes(csrfToken)); assert.equal(spec.paths['/mcp/{instanceId}'],undefined);
  const clean=await buildApp(pool,{...config,fixtures:false,devLogin:false},{rateLimits:false});
  try { assert.deepEqual(exported,clean.swagger(),'Regenerate backend/openapi.json when runtime schemas change'); } finally { await clean.close(); }
});
test('Sensitive query parameters, cookies and bodies never enter application logs',async()=>{
  const logs:string[]=[];
  const logged=await buildApp(pool,config,{logging:true,rateLimits:false,logStream:{write:chunk=>{logs.push(chunk);}}});
  try {
    await logged.inject({url:'/auth/callback?code=secret-oidc-code&state=secret-oidc-state',headers:{cookie:'sune_session=secret-cookie'}});
    await logged.inject({method:'POST',url:'/api/v1/workspaces',headers:{cookie:'sune_session=secret-cookie'},payload:{name:'secret-body'}});
    await logged.inject('/missing?token=secret-query');
    const output=logs.join(''); assert.match(output,/request completed/); assert.ok(!output.includes('secret-')); assert.ok(!output.includes(config.databaseUrl));
  } finally { await logged.close(); }
});
test('Oversized and unsupported request bodies receive bounded client errors',async()=>{
  assert.equal((await app.inject({method:'POST',url:'/api/v1/workspaces',headers:mutation(),payload:{name:'x'.repeat(17000)}})).statusCode,413);
  assert.equal((await app.inject({method:'POST',url:'/api/v1/workspaces',headers:mutation({'content-type':'application/xml'}),payload:'<name>test</name>'})).statusCode,415);
});
test('Rate limiting rejects repeated requests',async()=>{
  const limited=await buildApp(pool,{...config,devLogin:false});
  try { let response; for(let i=0;i<121;i++) response=await limited.inject('/healthz'); assert.equal(response!.statusCode,429); assert.equal(response!.json().error.code,'RATE_LIMITED'); }
  finally { await limited.close(); }
});
test('Backend serves real local HTTP without changing the frontend',async()=>{
  const address=await app.listen({host:'127.0.0.1',port:0}); const response=await fetch(address+'/healthz'); assert.equal(response.status,200); assert.equal((await response.json() as any).data.status,'ok');
});
test('Logout revokes the stored session and clears its cookie',async()=>{
  const raw=await issueSession(pool,ids.ownerA),cookie='sune_session='+raw,csrf=(await get('/api/v1/session',cookie)).json().data.csrfToken;
  const response=await app.inject({method:'POST',url:'/api/v1/session/logout',headers:headers(cookie,{origin:config.origin,'x-csrf-token':csrf}),payload:{}});
  assert.equal(response.statusCode,204); assert.match(String(response.headers['set-cookie']),/Max-Age=0/); assert.equal((await get('/api/v1/session',cookie)).statusCode,401);
});
test('Workspace bundle returns full dashboard state in one request while preserving RBAC, policy blocks and tenant isolation',async()=>{
  const ownerRes=await get(root+'/bundle'); assert.equal(ownerRes.statusCode,200,ownerRes.body);
  const ownerData=ownerRes.json().data;
  assert.equal(ownerData.workspaceId,ids.workspaceA); assert.equal(ownerData.role,'owner');
  assert.equal(ownerData.servers.length,2); assert.equal(ownerData.connections.length,2); assert.equal(ownerData.instances.length,1);
  assert.equal(ownerData.selectedServerId,ids.serverA); assert.equal(ownerData.detail.serverId,ids.serverA);
  assert.equal(ownerData.detail.snapshot.serverState,'online'); assert.equal(ownerData.detail.players.items.length,1);
  assert.ok(Array.isArray(ownerData.detail.operations.items));
  const emptyRes=await get(root+'/bundle?serverId='+ids.serverEmpty); assert.equal(emptyRes.statusCode,200,emptyRes.body);
  assert.equal(emptyRes.json().data.selectedServerId,ids.serverEmpty); assert.equal(emptyRes.json().data.detail.snapshot.freshness.state,'unavailable');
  const viewerRes=await get(root+'/bundle',viewer); assert.equal(viewerRes.statusCode,200,viewerRes.body);
  const viewerData=viewerRes.json().data;
  assert.equal(viewerData.role,'viewer'); assert.deepEqual(viewerData.connections,[]); assert.deepEqual(viewerData.grants,[]); assert.equal(viewerData.detail.operations,undefined);
  assert.equal((await get(root+'/bundle',ownerB)).statusCode,404);
  await pool.query("UPDATE policies SET rules=jsonb_set(rules,'{status}','\"block\"') WHERE server_id=$1",[ids.serverA]);
  try {
    const blocked=await get(root+'/bundle'); assert.equal(blocked.statusCode,200,blocked.body);
    assert.equal(blocked.json().data.detail.snapshotError,'POLICY_BLOCKED'); assert.equal(blocked.json().data.detail.snapshot,undefined);
  } finally { await pool.query("UPDATE policies SET rules=jsonb_set(rules,'{status}','\"allow\"') WHERE server_id=$1",[ids.serverA]); }
});
