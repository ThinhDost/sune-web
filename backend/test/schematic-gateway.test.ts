import { before, after, test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, rm } from 'node:fs/promises';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { gunzipSync } from 'node:zlib';
import { randomBytes, randomUUID } from 'node:crypto';
import type pg from 'pg';
import { LocalPostgres } from '../scripts/local-postgres.js';
import { readConfig, type Config } from '../src/config.js';
import { createPool } from '../src/db.js';
import { migrate } from '../src/migrate.js';
import { mcpGateway } from '../src/mcp-gateway.js';
import { SCHEMATIC_PRESETS } from '../src/schematic-compiler.js';
import { writeStagedSchematicFiles } from '../src/schematic-writer.js';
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
    databaseDir: await mkdtemp(join(tmpdir(), 'sune-schem-gw-')), port, user: 'sune_test', password,
    persistent: true, createPostgresUser: false, authMethod: 'scram-sha-256', postgresFlags: ['-h', '127.0.0.1'],
    initdbFlags: ['--encoding=UTF8', '--locale=C'], onLog: () => {}, onError: () => {}
  });
  await cluster.initialise();
  await cluster.start();
  await cluster.createDatabase('sune_schem');
  config = readConfig({ NODE_ENV: 'test', DATABASE_URL: `postgresql://sune_test:${password}@127.0.0.1:${port}/sune_schem` });
  pool = createPool(config);
  await migrate(pool);
}, { timeout: 120000 });

after(async () => {
  await pool?.end();
  await cluster?.stop();
});

async function callMcp(
  instanceId: string,
  props: AgentProps,
  clientId: string,
  scopes: string[],
  method: string,
  params: Record<string, unknown> = {}
) {
  const req = new Request(`${config.origin}/mcp/${instanceId}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params })
  });
  const res = await mcpGateway(req, pool, config, instanceId, props, clientId, scopes);
  const raw = await res.text();
  const dataLine = raw.split('\n').find((line: string) => line.startsWith('data: '));
  const jsonText = dataLine ? dataLine.slice(6) : raw;
  return { status: res.status, body: jsonText ? JSON.parse(jsonText) : null };
}

async function setupSchematicFixture() {
  const uid = randomUUID(), wid = randomUUID(), cid = randomUUID(), sid = randomUUID(), iid = randomUUID(),
    connId = randomUUID(), depId = randomUUID(), grantId = randomUUID(), clientId = 'sora-architect-client';
  const now = new Date(), exp = new Date(now.getTime() + 3600_000);
  await pool.query("INSERT INTO users(id,display_name) VALUES($1,'Architect Owner')", [uid]);
  await pool.query("INSERT INTO workspaces(id,name) VALUES($1,'Architect Studio')", [wid]);
  await pool.query("INSERT INTO memberships(workspace_id,user_id,role) VALUES($1,$2,'owner')", [wid, uid]);
  await pool.query("INSERT INTO workspace_entitlements(workspace_id,instance_limit,plan_version,status) VALUES($1,1,'free','active')", [wid]);
  await pool.query(
    "INSERT INTO connections(workspace_id,id,mode,host_type,provenance,state,capabilities,binding_version) VALUES($1,$2,'connector','rcon','adapter','ready',$3::jsonb,1)",
    [wid, cid, JSON.stringify(['get_server_status', 'get_server_capabilities', 'run_command', 'stage_schematic'])]
  );
  await pool.query(
    "INSERT INTO servers(workspace_id,id,connection_id,external_server_id,name,normalized_name) VALUES($1,$2,$3,$4,'Sakura Survival','sakura survival')",
    [wid, sid, cid, `connector:${depId}`]
  );
  await pool.query(
    'INSERT INTO policies(workspace_id,server_id,revision,rules) VALUES($1,$2,$3,$4)',
    [wid, sid, 1, JSON.stringify({ status: 'allow', players: 'allow', logs: 'block', messages: 'approval', commands: 'approval', moderate: 'block' })]
  );
  await pool.query(
    "INSERT INTO mcp_instances(workspace_id,id,server_id,state,binding_version) VALUES($1,$2,$3,'ready',1)",
    [wid, iid, sid]
  );
  await pool.query(
    "INSERT INTO connectors(workspace_id,connection_id,id,deployment_id,binding_version,credential_hash,state,expires_at) VALUES($1,$2,$3,$4,1,'hash','active',$5)",
    [wid, cid, connId, depId, exp]
  );
  await pool.query(
    'INSERT INTO connector_reports(workspace_id,connector_id,body,received_at) VALUES($1,$2,$3,$4)',
    [wid, connId, JSON.stringify({
      version: 1, sequence: '1', deploymentId: depId, connectionState: 'connected',
      observedAt: now.toISOString(),
      writeTools: ['run_command', 'stage_schematic'],
      commandTiers: ['world', 'operator']
    }), now]
  );
  await pool.query(
    "INSERT INTO agent_grants(workspace_id,instance_id,id,user_id,client_id,binding_version,state,expires_at,scopes,agent_name,allowed_tiers) VALUES($1,$2,$3,$4,$5,1,'active',$6,ARRAY['mcp:read','mcp:write'],'Sora Architect',ARRAY['world','operator'])",
    [wid, iid, grantId, uid, clientId, exp]
  );
  const props: AgentProps = { workspaceId: wid, instanceId: iid, grantId, userId: uid, bindingVersion: 1 };
  return { wid, sid, iid, props, clientId };
}

test('stage_schematic proposes vanilla blueprints, blocks unapproved mod blocks, and allows allowlisted mods via MCP', async () => {
  const f = await setupSchematicFixture();

  const listed = await callMcp(f.iid, f.props, f.clientId, ['mcp:read', 'mcp:write'], 'tools/list');
  assert.equal(listed.status, 200);
  const names = (listed.body.result.tools as Array<{ name: string }>).map(t => t.name);
  assert.ok(names.includes('stage_schematic'), 'stage_schematic must be exposed to operator-tier grants');

  const vanillaRes = await callMcp(f.iid, f.props, f.clientId, ['mcp:read', 'mcp:write'], 'tools/call', {
    name: 'stage_schematic',
    arguments: {
      requestId: randomUUID(),
      ...SCHEMATIC_PRESETS.sakura_cottage
    }
  });
  assert.equal(vanillaRes.status, 200);
  assert.ok(!vanillaRes.body.result.isError, JSON.stringify(vanillaRes.body));
  const op = JSON.parse(vanillaRes.body.result.content[0].text);
  assert.equal(op.tool, 'stage_schematic');
  assert.equal(op.state, 'pending');

  // Unapproved mod namespace must be blocked by Mod Allowlist.
  const moddedBlueprint = {
    ...SCHEMATIC_PRESETS.sakura_cottage,
    slug: 'create_sakura',
    palette: { ...SCHEMATIC_PRESETS.sakura_cottage.palette, accent: 'create:andesite_casing' }
  };
  const blockedRes = await callMcp(f.iid, f.props, f.clientId, ['mcp:read', 'mcp:write'], 'tools/call', {
    name: 'stage_schematic',
    arguments: { requestId: randomUUID(), ...moddedBlueprint }
  });
  assert.equal(blockedRes.status, 200);
  assert.equal(blockedRes.body.result.isError, true);

  // Allow create in server policy -> proposal succeeds.
  await pool.query(
    "UPDATE policies SET revision=revision+1, rules=jsonb_set(rules, '{mod:create}', '\"allow\"') WHERE workspace_id=$1 AND server_id=$2",
    [f.wid, f.sid]
  );
  const allowedRes = await callMcp(f.iid, f.props, f.clientId, ['mcp:read', 'mcp:write'], 'tools/call', {
    name: 'stage_schematic',
    arguments: { requestId: randomUUID(), ...moddedBlueprint }
  });
  assert.equal(allowedRes.status, 200);
  assert.ok(!allowedRes.body.result.isError, JSON.stringify(allowedRes.body));
});

test('writeStagedSchematicFiles writes valid .schem, .litematic, .nbt into mod folders and logs puppet event', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'sune-schem-'));
  try {
    await mkdir(join(dir, 'plugins/WorldEdit'), { recursive: true });
    await mkdir(join(dir, 'schematics'), { recursive: true });
    await mkdir(join(dir, 'world'), { recursive: true });
    const eventsLogPath = join(dir, 'logs/agent-events.jsonl');

    const result = await writeStagedSchematicFiles(dir, SCHEMATIC_PRESETS.blood_moon_arena, {
      eventsLogPath,
      actorLabel: 'Sora'
    });
    assert.equal(result.slug, 'blood_moon_arena');
    assert.ok(result.totalBlocks >= 6000);
    assert.ok(result.writtenFiles.includes('plugins/WorldEdit/schematics/sune_blood_moon_arena.schem'));
    assert.ok(result.writtenFiles.includes('schematics/sune_blood_moon_arena.litematic'));
    assert.ok(result.writtenFiles.includes('schematics/sune_blood_moon_arena.nbt'));
    assert.ok(result.writtenFiles.includes('world/generated/sune/structures/blood_moon_arena_x0_y0_z0.nbt'));
    assert.ok(result.loadHints.some(h => h.includes('//schem load sune_blood_moon_arena')));

    const schemBytes = await readFile(join(dir, 'plugins/WorldEdit/schematics/sune_blood_moon_arena.schem'));
    assert.ok(gunzipSync(schemBytes).length > 100);

    const logLine = JSON.parse((await readFile(eventsLogPath, 'utf8')).trim());
    assert.equal(logLine.event, 'schematic.staged');
    assert.equal(logLine.slug, 'blood_moon_arena');

    // Path traversal slug must be rejected before touching disk.
    await assert.rejects(
      () => writeStagedSchematicFiles(dir, { ...SCHEMATIC_PRESETS.sakura_cottage, slug: '../../etc/passwd' }),
      /OPERATION_ARGUMENTS_INVALID|SCHEMATIC_SLUG_INVALID/
    );
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
