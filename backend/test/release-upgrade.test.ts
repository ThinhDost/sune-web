import { before,after,test } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes,randomUUID } from 'node:crypto';
import { createServer } from 'node:net';
import { mkdtemp,readFile,writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type pg from 'pg';
import { Client,StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
import { LocalPostgres } from '../scripts/local-postgres.js';
import { createPool } from '../src/db.js';
import { readConfig,type Config } from '../src/config.js';
import { migrationManifest } from '../src/migrate.js';
import { migrateNeon } from '../scripts/neon-setup.js';
import { captureSnapshot,encryptSnapshot,decryptSnapshot,restoreSnapshot,type Snapshot } from '../scripts/application-backup.js';
import { grantRuntimePrivileges } from '../src/runtime-privileges.js';
import { buildApp } from '../src/app.js';
import { issueSession,sessionPrincipal } from '../src/sessions.js';
import { hash } from '../src/security.js';
import { policyDefaults } from '../src/registry.js';
import { agentAccess,type AgentProps } from '../src/agent-access.js';
import { mcpGateway } from '../src/mcp-gateway.js';

// A synthetic release-004 installation, not fixtures loaded from an account,
// .env file, token store, Minecraft world or Cloudflare deployment.
const database='sune_upgrade_test',userId=randomUUID(),workspaceId=randomUUID(),connectionId=randomUUID(),serverId=randomUUID(),instanceId=randomUUID();
const grantId=randomUUID(),connectorId=randomUUID(),deploymentId=randomUUID(),clientId='upgrade-client-'+randomUUID();
const credential=randomBytes(32).toString('base64url'),props:AgentProps={grantId,workspaceId,instanceId,userId,bindingVersion:1};
let cluster:LocalPostgres,pool:pg.Pool,runtime:pg.Pool,admin:pg.PoolClient,config:Config,app:Awaited<ReturnType<typeof buildApp>>;
let directory:string,baseline:Snapshot,rawSession:string,cookie:string;

before(async()=>{
  const socket=createServer();await new Promise<void>(done=>socket.listen(0,'127.0.0.1',done));
  const port=(socket.address() as {port:number}).port;await new Promise<void>(done=>socket.close(()=>done()));
  directory=await mkdtemp(join(tmpdir(),'sune-release-upgrade-'));const password=randomBytes(24).toString('hex');
  cluster=new LocalPostgres({databaseDir:join(directory,'postgres'),port,user:'sune_upgrade_admin',password,persistent:true,createPostgresUser:false,
    authMethod:'scram-sha-256',postgresFlags:['-h','127.0.0.1'],initdbFlags:['--encoding=UTF8','--locale=C'],onLog:()=>{},onError:()=>{}});
  await cluster.initialise();await cluster.start();await cluster.createDatabase(database);
  config=readConfig({NODE_ENV:'test',DATABASE_URL:`postgresql://sune_upgrade_admin:${password}@127.0.0.1:${port}/${database}`});
  pool=createPool(config);admin=await pool.connect();
  const manifest=await migrationManifest();assert.equal(manifest.length,11);
  await admin.query('BEGIN');
  try{
    await admin.query('CREATE TABLE schema_migrations(name text PRIMARY KEY,checksum text NOT NULL,applied_at timestamptz NOT NULL DEFAULT now())');
    for(const migration of manifest.slice(0,4)){await admin.query(migration.source);await admin.query('INSERT INTO schema_migrations(name,checksum) VALUES($1,$2)',[migration.name,migration.checksum]);}
    await admin.query('COMMIT');
  }catch(error){await admin.query('ROLLBACK');throw error;}
  await admin.query("INSERT INTO users(id,display_name) VALUES($1,'Synthetic Discord admin')",[userId]);
  await admin.query("INSERT INTO identities(issuer,subject,user_id) VALUES('https://discord.com','100000000000000001',$1)",[userId]);
  await admin.query("INSERT INTO workspaces(id,name) VALUES($1,'Upgrade rehearsal')",[workspaceId]);
  await admin.query("INSERT INTO memberships(workspace_id,user_id,role) VALUES($1,$2,'owner')",[workspaceId,userId]);
  await admin.query("INSERT INTO workspace_entitlements(workspace_id,instance_limit,plan_version,status) VALUES($1,1,'private-beta-v1','active')",[workspaceId]);
  await admin.query("INSERT INTO connections(workspace_id,id,host_type,mode,state,provenance,capabilities) VALUES($1,$2,'rcon','connector','ready','adapter',$3)",[workspaceId,connectionId,JSON.stringify(['get_server_status','get_online_players'])]);
  await admin.query("INSERT INTO servers(workspace_id,id,name,normalized_name,connection_id,external_server_id) VALUES($1,$2,'Existing Minecraft','existing minecraft',$3,$4)",[workspaceId,serverId,connectionId,'connector:'+deploymentId]);
  await admin.query('INSERT INTO policies(workspace_id,server_id,rules) VALUES($1,$2,$3)',[workspaceId,serverId,policyDefaults]);
  await admin.query("INSERT INTO mcp_instances(workspace_id,id,server_id,state,binding_version) VALUES($1,$2,$3,'ready',1)",[workspaceId,instanceId,serverId]);
  await admin.query("INSERT INTO agent_grants(workspace_id,instance_id,id,user_id,client_id,binding_version,state,expires_at) VALUES($1,$2,$3,$4,$5,1,'active',clock_timestamp()+interval '7 days')",[workspaceId,instanceId,grantId,userId,clientId]);
  await admin.query("INSERT INTO connectors(workspace_id,connection_id,id,deployment_id,binding_version,credential_hash,state,sequence) VALUES($1,$2,$3,$4,1,$5,'active',42)",[workspaceId,connectionId,connectorId,deploymentId,hash(credential)]);
  const observedAt=new Date(Date.now()-1000).toISOString(),oldReport={version:1,sequence:'42',deploymentId,connectionState:'connected',observedAt,sample:{playersOnline:1,maxPlayers:20,players:['Steve']}};
  await admin.query('INSERT INTO connector_reports(workspace_id,connector_id,body,last_observed_at) VALUES($1,$2,$3,$4)',[workspaceId,connectorId,oldReport,observedAt]);
  await admin.query("INSERT INTO observations(workspace_id,server_id,payload,players,observed_at,source_kind,connection_state,binding_version) VALUES($1,$2,$3,$4,$5,'adapter','connected',1)",
    [workspaceId,serverId,{adapterVersion:'sune-rcon/1',serverState:'online',metrics:{playersOnline:1,maxPlayers:20}},JSON.stringify([{uuid:null,name:'Steve',gameRole:null,sessionStartedAt:null,pingMs:null}]),observedAt]);
  await admin.query("INSERT INTO console_entries(workspace_id,server_id,id,sequence,type,text) OVERRIDING SYSTEM VALUE VALUES($1,$2,$3,9007199254740993,'INFO','Synthetic historic entry')",[workspaceId,serverId,randomUUID()]);
  await admin.query("SELECT setval('console_entries_sequence_seq',9007199254740993,true)");
  rawSession=await issueSession(pool,userId);cookie='sune_session='+rawSession;
  baseline=await captureSnapshot(admin,database);
  // Model the old release's trusted read/report rights. Do not use today's grant
  // helper before migration: its new table/column grants must deliberately fail.
  const runtimePassword=randomBytes(24).toString('hex');
  await admin.query(`CREATE ROLE sune_runtime LOGIN PASSWORD '${runtimePassword}' NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS`);
  await admin.query('REVOKE CREATE ON SCHEMA public FROM PUBLIC');await admin.query('GRANT USAGE ON SCHEMA public TO sune_runtime');
  await admin.query('GRANT SELECT ON '+baseline.tables.map(table=>table.name).join(',')+' TO sune_runtime');
  await admin.query('GRANT INSERT ON connector_reports,observations TO sune_runtime');
  await admin.query('GRANT UPDATE(sequence) ON connectors TO sune_runtime');await admin.query('GRANT UPDATE(capabilities) ON connections TO sune_runtime');
  await admin.query('GRANT UPDATE(body,received_at,last_observed_at) ON connector_reports TO sune_runtime');
  await admin.query('GRANT UPDATE(payload,players,observed_at,received_at,source_kind,connection_state,binding_version) ON observations TO sune_runtime');
  const runtimeUrl=new URL(config.databaseUrl);runtimeUrl.username='sune_runtime';runtimeUrl.password=runtimePassword;
  runtime=createPool({...config,databaseUrl:runtimeUrl.href});
},{timeout:120000});
after(async()=>{await app?.close();await runtime?.end();admin?.release();await pool?.end();await cluster?.stop();});
const wireReport=(sequence:string)=>({version:1,sequence,deploymentId,connectionState:'connected',observedAt:new Date().toISOString(),sample:{playersOnline:2,maxPlayers:20,players:['Steve','Alex']}});
const upload=(sequence:string,secret=credential)=>app.inject({method:'POST',url:'/api/v1/connectors/'+connectorId+'/reports',payload:wireReport(sequence),headers:{authorization:'Bearer '+secret}});

async function assertBaselinePreserved(){
  // captureSnapshot serializes timestamps in UTC; compare the same representation.
  await admin.query("SET TIME ZONE 'UTC'");
  const added:Record<string,string[]>={connectors:['credential_generation','credential_rotated_at'],agent_grants:['scopes','agent_name','allowed_tiers']};
  for(const table of baseline.tables){
    if(table.name==='schema_migrations')continue;
    const rows=(await admin.query<{row:string}>(`SELECT (to_jsonb(t)-$1::text[])::text AS row FROM public.${table.name} t ORDER BY (to_jsonb(t)-$1::text[])::text COLLATE "C"`,[added[table.name] ?? []])).rows.map(row=>row.row);
    assert.deepEqual(rows,table.rows,'Upgrade preserves existing '+table.name+' rows');
  }
  const history=(await admin.query('SELECT name,checksum FROM schema_migrations ORDER BY name')).rows;
  assert.deepEqual(history.slice(0,4),baseline.history);assert.equal(history.length,11);
}

test('Release 004 saved encrypted snapshot restores and quarantines only the rehearsal target',async()=>{
  assert.equal(baseline.history.length,4);assert.equal(baseline.tables.length,23);
  assert.equal((await sessionPrincipal(runtime,rawSession)).userId,userId);
  const key=randomBytes(32),file=join(directory,'synthetic-prefix004.sune-backup');await writeFile(file,encryptSnapshot(baseline,key));
  const restoredName='sune_restore_upgrade_'+randomUUID().replaceAll('-','').slice(0,8);await cluster.createDatabase(restoredName);
  const restored=cluster.getPgClient(restoredName,'127.0.0.1');restored.on('error',()=>{});await restored.connect();
  try{
    const proof=await restoreSnapshot(restored,decryptSnapshot(await readFile(file),key),restoredName);
    assert.equal(proof.tables,23);assert.equal(proof.sourceContentVerified,true);assert.equal(proof.quarantined,true);
    assert.equal((await restored.query('SELECT max(sequence)::text value FROM console_entries')).rows[0].value,'9007199254740993');
    assert.equal((await restored.query("SELECT count(*)::int n FROM agent_grants WHERE state='active'")).rows[0].n,0);
    assert.equal((await restored.query("SELECT count(*)::int n FROM connectors WHERE state='active'")).rows[0].n,0);
    assert.equal((await restored.query('SELECT count(*)::int n FROM sessions WHERE revoked_at IS NULL')).rows[0].n,0);
  }finally{await restored.end();}
  assert.equal((await sessionPrincipal(runtime,rawSession)).userId,userId);
  assert.equal((await admin.query('SELECT state,sequence::text FROM connectors WHERE id=$1',[connectorId])).rows[0].state,'active');
  assert.equal((await admin.query("SELECT count(*)::int n FROM agent_grants WHERE id=$1 AND state='active'",[grantId])).rows[0].n,1);
});

test('004 to 008 applies all pending migrations without data loss and admission stays closed until new runtime grants',async()=>{
  const result=await migrateNeon(admin,database);assert.equal(result.publicTableCount,30);assert.equal(result.fixturesSeeded,false);await assertBaselinePreserved();
  assert.deepEqual((await admin.query('SELECT scopes FROM agent_grants WHERE id=$1',[grantId])).rows[0].scopes,['mcp:read']);
  assert.equal((await admin.query('SELECT credential_generation FROM connectors WHERE id=$1',[connectorId])).rows[0].credential_generation,1);
  app=await buildApp(runtime,config,{rateLimits:false,mcpAvailable:true});
  assert.equal((await runtime.query("SELECT has_table_privilege(current_user,'capacity_counters','INSERT') allowed")).rows[0].allowed,false);
  const denied=await app.inject({method:'GET',url:'/api/v1/session',headers:{cookie}});
  assert.equal(denied.statusCode,503,denied.body);assert.equal(denied.json().error.code,'CAPACITY_UNAVAILABLE');assert.match(String(denied.headers['retry-after']),/^[1-9][0-9]*$/);
  await grantRuntimePrivileges(admin);
  const session=await app.inject({method:'GET',url:'/api/v1/session',headers:{cookie}});assert.equal(session.statusCode,200,session.body);assert.equal(session.json().data.user.id,userId);
  // The published 004 shape has no writeTools and remains a truthful read report.
  const oldWire=wireReport('43');assert.equal(Object.hasOwn(oldWire,'writeTools'),false);
  const report=await upload('43');assert.equal(report.statusCode,204,report.body);
  const identity=await app.inject({method:'GET',url:'/api/v1/connectors/'+connectorId+'/identity',headers:{authorization:'Bearer '+credential}});
  assert.equal(identity.statusCode,200,identity.body);assert.equal(identity.json().data.generation,1);
  assert.deepEqual((await agentAccess(runtime,config,instanceId,props,clientId)).grant_scopes,['mcp:read']);
  assert.deepEqual((await admin.query('SELECT capabilities FROM connections WHERE id=$1',[connectionId])).rows[0].capabilities,['get_server_status','get_online_players']);
});

test('Rotation on the upgraded schema preserves the original read grant and the same MCP client continues reading',async()=>{
  const grantBefore=(await admin.query('SELECT to_jsonb(g)::text value FROM agent_grants g WHERE id=$1',[grantId])).rows[0].value;
  const sdk=new Client({name:'Synthetic upgrade client',version:'1'});
  const transport=new StreamableHTTPClientTransport(new URL(config.origin+'/mcp/'+instanceId),{
    fetch:async(input,init)=>mcpGateway(new Request(input,init),runtime,config,instanceId,props,clientId,['mcp:read'])
  });
  try{
    await sdk.connect(transport);
    const before=await sdk.callTool({name:'get_server_status',arguments:{}});assert.notEqual(before.isError,true,JSON.stringify(before));
    assert.equal(JSON.parse((before.content as {text:string}[])[0]!.text).serverId,serverId);
    const nextCredential=randomBytes(32).toString('base64url'),payload={deploymentId,rotationId:randomUUID(),nextCredential};
    const rotate=()=>app.inject({method:'POST',url:'/api/v1/connectors/'+connectorId+'/credential-rotations',payload,headers:{authorization:'Bearer '+credential}});
    const first=await rotate();assert.equal(first.statusCode,200,first.body);assert.equal(first.json().data.generation,2);
    const retry=await rotate();assert.equal(retry.statusCode,200,retry.body);assert.deepEqual(retry.json().data,first.json().data);
    assert.equal((await upload('44')).statusCode,401);
    const report=await upload('44',nextCredential);assert.equal(report.statusCode,204,report.body);
    const after=await sdk.callTool({name:'get_online_players',arguments:{}});assert.notEqual(after.isError,true,JSON.stringify(after));
    const players=JSON.parse((after.content as {text:string}[])[0]!.text);assert.deepEqual(players.items.map((player:{name:string})=>player.name),['Steve','Alex']);
    assert.equal((await admin.query('SELECT to_jsonb(g)::text value FROM agent_grants g WHERE id=$1',[grantId])).rows[0].value,grantBefore);
    assert.deepEqual((await agentAccess(runtime,config,instanceId,props,clientId)).grant_scopes,['mcp:read']);
    assert.equal((await admin.query('SELECT count(*)::int n FROM connector_credential_events WHERE connector_id=$1',[connectorId])).rows[0].n,1);
    assert.equal((await admin.query('SELECT count(*)::int n FROM operations')).rows[0].n,0);
  }finally{await sdk.close();}
});
