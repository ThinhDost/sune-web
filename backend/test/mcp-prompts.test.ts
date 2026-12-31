import { before, after, test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp } from 'node:fs/promises';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomBytes, randomUUID } from 'node:crypto';
import type pg from 'pg';
import { LocalPostgres } from '../scripts/local-postgres.js';
import { readConfig, type Config } from '../src/config.js';
import { createPool } from '../src/db.js';
import { migrate } from '../src/migrate.js';
import { mcpGateway } from '../src/mcp-gateway.js';
import { canonicalArguments } from '../src/operation-contract.js';
import { validateSchematicBlueprint } from '../src/schematic-compiler.js';
import { FEW_SHOT_SCHEMATIC_EXAMPLE, FEW_SHOT_SHOWRUNNER_EXAMPLE } from '../src/mcp-prompts.js';
import type { AgentProps } from '../src/agent-access.js';

let cluster: LocalPostgres;
let pool: pg.Pool;
let config: Config;

before(async () => {
  const probe = createServer();
  await new Promise<void>(done => probe.listen(0, '127.0.0.1', done));
  const port = (probe.address() as { port: number }).port;
  await new Promise<void>(done => probe.close(() => done()));
  const password = randomBytes(24).toString('hex');
  cluster = new LocalPostgres({
    databaseDir: await mkdtemp(join(tmpdir(), 'sune-mcp-prompts-')), port, user: 'sune_test', password,
    persistent: true, createPostgresUser: false, authMethod: 'scram-sha-256', postgresFlags: ['-h', '127.0.0.1'],
    initdbFlags: ['--encoding=UTF8', '--locale=C'], onLog: () => {}, onError: () => {}
  });
  await cluster.initialise();
  await cluster.start();
  await cluster.createDatabase('sune_prompts');
  config = readConfig({ NODE_ENV: 'test', DATABASE_URL: `postgresql://sune_test:${password}@127.0.0.1:${port}/sune_prompts` });
  pool = createPool(config);
  await migrate(pool);
}, { timeout: 120000 });

after(async () => {
  await pool?.end();
  await cluster?.stop();
});

async function setupFixture() {
  const uid = randomUUID(), wid = randomUUID(), cid = randomUUID(), sid = randomUUID(), iid = randomUUID(),
    connId = randomUUID(), depId = randomUUID(), grantId = randomUUID(), clientId = 'prompt-test-client';
  const now = new Date(), exp = new Date(now.getTime() + 3600_000);
  await pool.query("INSERT INTO users(id,display_name) VALUES($1,'Prompt Owner')", [uid]);
  await pool.query("INSERT INTO workspaces(id,name) VALUES($1,'Prompt Studio')", [wid]);
  await pool.query("INSERT INTO memberships(workspace_id,user_id,role) VALUES($1,$2,'owner')", [wid, uid]);
  await pool.query("INSERT INTO workspace_entitlements(workspace_id,instance_limit,plan_version,status) VALUES($1,1,'free','active')", [wid]);
  await pool.query(
    "INSERT INTO connections(workspace_id,id,mode,host_type,provenance,state,capabilities,binding_version) VALUES($1,$2,'connector','rcon','adapter','ready',$3::jsonb,1)",
    [wid, cid, JSON.stringify(['get_server_status', 'get_server_capabilities', 'stage_schematic', 'stage_event_scene'])]
  );
  await pool.query(
    "INSERT INTO servers(workspace_id,id,connection_id,external_server_id,name,normalized_name) VALUES($1,$2,$3,$4,'Prompt Realm','prompt realm')",
    [wid, sid, cid, `connector:${depId}`]
  );
  await pool.query(
    'INSERT INTO policies(workspace_id,server_id,revision,rules) VALUES($1,$2,$3,$4)',
    [wid, sid, 1, JSON.stringify({ status: 'allow', players: 'allow', logs: 'block', messages: 'approval', commands: 'approval', moderate: 'block' })]
  );
  await pool.query("INSERT INTO mcp_instances(workspace_id,id,server_id,state,binding_version) VALUES($1,$2,$3,'ready',1)", [wid, iid, sid]);
  await pool.query("INSERT INTO connectors(workspace_id,connection_id,id,deployment_id,binding_version,credential_hash,state,expires_at) VALUES($1,$2,$3,$4,1,'hash','active',$5)", [wid, cid, connId, depId, exp]);
  await pool.query(
    "INSERT INTO agent_grants(workspace_id,instance_id,id,user_id,client_id,binding_version,state,expires_at,scopes,agent_name,allowed_tiers) VALUES($1,$2,$3,$4,$5,1,'active',$6,ARRAY['mcp:read','mcp:write'],'Sora',ARRAY['world','operator'])",
    [wid, iid, grantId, uid, clientId, exp]
  );
  const props: AgentProps = { workspaceId: wid, instanceId: iid, grantId, userId: uid, bindingVersion: 1 };
  return { iid, props, clientId };
}

async function rpc(f: { iid: string; props: AgentProps; clientId: string }, method: string, params: Record<string, unknown> = {}) {
  const req = new Request(`${config.origin}/mcp/${f.iid}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params })
  });
  const res = await mcpGateway(req, pool, config, f.iid, f.props, f.clientId, ['mcp:read', 'mcp:write']);
  const raw = await res.text();
  const dataLine = raw.split('\n').find((line: string) => line.startsWith('data: '));
  return { status: res.status, body: JSON.parse(dataLine ? dataLine.slice(6) : raw) };
}

test('embedded few-shot examples in mcp-prompts pass live backend validators', () => {
  const validSchem = validateSchematicBlueprint(FEW_SHOT_SCHEMATIC_EXAMPLE);
  assert.equal(validSchem.slug, 'sakura_tea_house');

  const validScene = canonicalArguments('stage_event_scene', {
    sceneId: randomUUID(),
    ...FEW_SHOT_SHOWRUNNER_EXAMPLE
  });
  assert.equal((validScene as { title: string }).title, 'Blood Moon Village Defense');
});

test('MCP initialize auto-delivers instructions and prompts/list + prompts/get expose sune_architect and sune_showrunner', async () => {
  const f = await setupFixture();

  const init = await rpc(f, 'initialize', {
    protocolVersion: '2025-11-25',
    capabilities: {},
    clientInfo: { name: 'PromptTest', version: '1.0' }
  });
  assert.equal(init.status, 200);
  const instructions = String(init.body.result?.instructions ?? '');
  assert.ok(instructions.includes('get_server_capabilities'), 'initialize must auto-deliver capability rule');
  assert.ok(instructions.includes('stage_schematic'), 'initialize must auto-deliver stage_schematic layering rules');

  const listed = await rpc(f, 'prompts/list');
  assert.equal(listed.status, 200);
  const names = (listed.body.result.prompts as Array<{ name: string }>).map(p => p.name).sort();
  assert.deepEqual(names, ['sune_architect', 'sune_showrunner']);

  const arch = await rpc(f, 'prompts/get', {
    name: 'sune_architect',
    arguments: { request: 'Build a floating cherry shrine', mode: 'showoff', theme: 'sakura' }
  });
  assert.equal(arch.status, 200);
  const archText = arch.body.result.messages[0].content.text as string;
  assert.ok(archText.includes('Build a floating cherry shrine'));
  assert.ok(archText.includes('sakura_tea_house'));

  const show = await rpc(f, 'prompts/get', {
    name: 'sune_showrunner',
    arguments: { request: 'Meteor shower festival', durationSec: '90' }
  });
  assert.equal(show.status, 200);
  const showText = show.body.result.messages[0].content.text as string;
  assert.ok(showText.includes('Meteor shower festival'));
  assert.ok(showText.includes('90s'));
});
