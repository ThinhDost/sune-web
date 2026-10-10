import type pg from 'pg';
import type { Config } from './config.js';
import { transaction } from './db.js';
import { policyDefaults } from './registry.js';

// Public, deterministic fixture IDs; these are identifiers, never credentials.
export const fixtureIds = {
  ownerA:'10000000-0000-4000-8000-000000000001',ownerB:'10000000-0000-4000-8000-000000000002',viewerA:'10000000-0000-4000-8000-000000000003',
  workspaceA:'20000000-0000-4000-8000-000000000001',workspaceB:'20000000-0000-4000-8000-000000000002',
  connectionA:'30000000-0000-4000-8000-000000000001',connectionB:'30000000-0000-4000-8000-000000000002',connectionEmpty:'30000000-0000-4000-8000-000000000003',
  serverA:'40000000-0000-4000-8000-000000000001',serverB:'40000000-0000-4000-8000-000000000002',serverEmpty:'40000000-0000-4000-8000-000000000003',
  instanceA:'50000000-0000-4000-8000-000000000001',instanceB:'50000000-0000-4000-8000-000000000002'
} as const;

export async function seedFixtures(pool: pg.Pool, config: Config) {
  if (!config.fixtures || !['development','test'].includes(config.mode)) throw new Error('Explicit local fixture configuration required');
  await transaction(pool,async client => {
    await client.query('SELECT pg_advisory_xact_lock(581204303)');
    // Never overwrite any existing data. Use a new, dedicated local database.
    if ((await client.query('SELECT EXISTS(SELECT 1 FROM users) AS populated')).rows[0].populated) throw new Error('Fixture seed requires an empty dedicated database');
    for (const [id,subject,name] of [[fixtureIds.ownerA,'owner-a','Local owner A'],[fixtureIds.ownerB,'owner-b','Local owner B'],[fixtureIds.viewerA,'viewer-a','Local viewer A']]) {
      await client.query('INSERT INTO users(id,display_name) VALUES($1,$2)',[id,name]);
      await client.query("INSERT INTO identities(issuer,subject,user_id) VALUES('urn:sune:fixture',$1,$2)",[subject,id]);
    }
    for (const [workspace,owner,name] of [[fixtureIds.workspaceA,fixtureIds.ownerA,'Fixture workspace A'],[fixtureIds.workspaceB,fixtureIds.ownerB,'Fixture workspace B']]) {
      await client.query('INSERT INTO workspaces(id,name) VALUES($1,$2)',[workspace,name]);
      await client.query("INSERT INTO memberships(workspace_id,user_id,role) VALUES($1,$2,'owner')",[workspace,owner]);
      await client.query("INSERT INTO workspace_entitlements(workspace_id,instance_limit,plan_version,status) VALUES($1,1,'private-beta-v1','active')",[workspace]);
    }
    await client.query("INSERT INTO memberships(workspace_id,user_id,role) VALUES($1,$2,'viewer')",[fixtureIds.workspaceA,fixtureIds.viewerA]);
    for (const [workspace,connection,server,name] of [
      [fixtureIds.workspaceA,fixtureIds.connectionA,fixtureIds.serverA,'Fixture survival'],
      [fixtureIds.workspaceB,fixtureIds.connectionB,fixtureIds.serverB,'Fixture other tenant'],
      [fixtureIds.workspaceA,fixtureIds.connectionEmpty,fixtureIds.serverEmpty,'Fixture without observations']
    ]) {
      await client.query("INSERT INTO connections(workspace_id,id,host_type,mode,state,provenance,capabilities) VALUES($1,$2,'panel','connector','ready','fixture',$3)",[workspace,connection,JSON.stringify(['get_server_status','get_online_players','read_console_logs'])]);
      await client.query('INSERT INTO servers(workspace_id,id,name,normalized_name,connection_id,external_server_id) VALUES($1,$2,$3,$4,$5,$6)',[workspace,server,name,name!.toLowerCase(),connection,server]);
      await client.query('INSERT INTO policies(workspace_id,server_id,rules) VALUES($1,$2,$3)',[workspace,server,JSON.stringify(policyDefaults)]);
    }
    await client.query("INSERT INTO mcp_instances(workspace_id,id,server_id,state) VALUES($1,$2,$3,'draft'),($4,$5,$6,'draft')",[fixtureIds.workspaceA,fixtureIds.instanceA,fixtureIds.serverA,fixtureIds.workspaceB,fixtureIds.instanceB,fixtureIds.serverB]);
    const payload = { serverState:'online',adapterVersion:'fixture-v1',metrics:{tps:19.9,memoryUsedBytes:2097152000,memoryTotalBytes:4294967296,cpuPercent:null,pingMs:null,uptimeSeconds:3600,playersOnline:1,maxPlayers:20},software:'Paper fixture',world:'world',lastRestartAt:null };
    const players = [{uuid:'60000000-0000-4000-8000-000000000001',name:'SamplePlayer',gameRole:null,sessionStartedAt:null,pingMs:null}];
    await client.query("INSERT INTO observations(workspace_id,server_id,payload,players,observed_at,source_kind,connection_state) VALUES($1,$2,$3,$4,now(),'fixture','connected')",[fixtureIds.workspaceA,fixtureIds.serverA,JSON.stringify(payload),JSON.stringify(players)]);
    for (let i=1;i<=3;i++) await client.query("INSERT INTO console_entries(workspace_id,server_id,id,type,text) VALUES($1,$2,$3,'INFO',$4)",[fixtureIds.workspaceA,fixtureIds.serverA,`70000000-0000-4000-8000-${String(i).padStart(12,'0')}`,`[fixture] Sample log ${i}`]);
  });
}
