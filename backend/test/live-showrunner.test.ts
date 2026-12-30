import { before, after, test } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { createServer } from 'node:net';
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type pg from 'pg';
import type { FastifyInstance } from 'fastify';
import { LocalPostgres } from '../scripts/local-postgres.js';
import { readConfig, type Config } from '../src/config.js';
import { createPool } from '../src/db.js';
import { migrate } from '../src/migrate.js';
import { buildApp } from '../src/app.js';
import { grantRuntimePrivileges } from '../src/runtime-privileges.js';
import { issueSession } from '../src/sessions.js';
import { hash, token } from '../src/security.js';
import { policyDefaults } from '../src/registry.js';
import {
  canonicalArguments,
  classifyMinecraftCommand,
  extractModNamespaces,
  jobHash,
  validateJob,
  type SceneBlueprint
} from '../src/operation-contract.js';
import { scanServerCapabilities } from '../src/server-capabilities.js';
import { decideOperation, pollOperation } from '../src/operations.js';
import { mcpGateway } from '../src/mcp-gateway.js';

let cluster: LocalPostgres, pool: pg.Pool, runtime: pg.Pool, config: Config, app: FastifyInstance;
const owner = randomUUID();
let cookie = '';
let csrf = '';

before(async () => {
  const probe = createServer();
  await new Promise<void>(done => probe.listen(0, '127.0.0.1', done));
  const port = (probe.address() as { port: number }).port;
  await new Promise<void>(done => probe.close(() => done()));
  const password = randomBytes(24).toString('hex');
  cluster = new LocalPostgres({
    databaseDir: await mkdtemp(join(tmpdir(), 'sune-showrunner-')), port, user: 'sune_test', password,
    persistent: true, createPostgresUser: false, authMethod: 'scram-sha-256', postgresFlags: ['-h', '127.0.0.1'],
    initdbFlags: ['--encoding=UTF8', '--locale=C'], onLog: () => {}, onError: () => {}
  });
  await cluster.initialise(); await cluster.start(); await cluster.createDatabase('sune_showrunner');
  config = readConfig({ NODE_ENV: 'test', DATABASE_URL: `postgresql://sune_test:${password}@127.0.0.1:${port}/sune_showrunner` });
  pool = createPool(config); await migrate(pool);
  await pool.query("INSERT INTO users(id,display_name) VALUES($1,'Owner')", [owner]);
  cookie = 'sune_session=' + await issueSession(pool, owner);
  const client = await pool.connect(), rtPass = randomBytes(24).toString('hex');
  try {
    await client.query(`CREATE ROLE sune_runtime LOGIN PASSWORD '${rtPass}'`);
    await client.query('REVOKE CREATE ON SCHEMA public FROM PUBLIC');
    await grantRuntimePrivileges(client);
  } finally { client.release(); }
  runtime = createPool({ ...config, databaseUrl: `postgresql://sune_runtime:${rtPass}@127.0.0.1:${port}/sune_showrunner` });
  app = await buildApp(runtime, config, { rateLimits: false, mcpAvailable: true });
  const sessionRes = await app.inject({ method: 'GET', url: '/api/v1/session', headers: { cookie } });
  csrf = sessionRes.json().data.csrfToken;
}, { timeout: 120000 });

after(async () => { await app?.close(); await runtime?.end(); await pool?.end(); await cluster?.stop(); });

test('classifyMinecraftCommand allows scoped sune:* bossbar and safe tellraw, and rejects hijacks or clickEvent run_command', () => {
  const bAdd = classifyMinecraftCommand('/bossbar add sune:blood_moon {"text":"Blood Moon","color":"red"}');
  assert.equal(bAdd.tier, 'operator');
  assert.equal(classifyMinecraftCommand('bossbar set sune:blood_moon players @a').tier, 'operator');
  assert.equal(classifyMinecraftCommand('bossbar remove sune:blood_moon').tier, 'operator');
  assert.throws(() => classifyMinecraftCommand('bossbar add minecraft:dragon {"text":"Hijack"}'), /OPERATION_ARGUMENTS_INVALID/);
  assert.throws(() => classifyMinecraftCommand('bossbar remove custom:raid'), /OPERATION_ARGUMENTS_INVALID/);

  const tSafe = classifyMinecraftCommand('tellraw @a [{"text":"[Sora] ","color":"light_purple"},{"text":"Blood Moon begins!"}]');
  assert.equal(tSafe.tier, 'operator');
  assert.throws(() => classifyMinecraftCommand('tellraw @a {"text":"Click","clickEvent":{"action":"run_command","value":"/op Sora"}}'), /OPERATION_ARGUMENTS_INVALID/);
  assert.throws(() => classifyMinecraftCommand('tellraw @a {"text":"Hi","extra":[{"text":"x","click_event":{"action":"run_command","command":"/stop"}}]}'), /OPERATION_ARGUMENTS_INVALID/);
  assert.throws(() => classifyMinecraftCommand('tellraw @a not-valid-json'), /OPERATION_ARGUMENTS_INVALID/);
  assert.throws(() => classifyMinecraftCommand('/stop'), /OPERATION_ARGUMENTS_INVALID/);
});

test('SceneBlueprint canonicalization enforces bounds, hashes stably, and extracts non-vanilla mod namespaces', () => {
  const sceneId = randomUUID();
  const blueprint: SceneBlueprint = {
    sceneId,
    title: 'Blood Moon Village Defense',
    theme: 'boss',
    durationSec: 90,
    guardMobGriefing: true,
    restoreWeather: true,
    modNamespaces: ['cataclysm'],
    beats: [
      { atSec: 10, command: '/summon cataclysm:ignis ~ ~2 ~', caption: 'Summon Ignis boss' },
      { atSec: 0, command: '/bossbar add sune:blood_moon {"text":"Blood Moon"}', caption: 'Open BossBar' },
      { atSec: 0, command: '/weather thunder', caption: 'Start storm' }
    ]
  };
  const canonical = canonicalArguments('stage_event_scene', blueprint) as SceneBlueprint;
  assert.equal(canonical.beats[0]!.atSec, 0);
  assert.equal(canonical.beats[2]!.atSec, 10);
  assert.deepEqual(extractModNamespaces('summon cataclysm:ignis ~ ~2 ~'), ['cataclysm']);
  assert.deepEqual(extractModNamespaces('give @a cobblemon:poke_ball 4'), ['cobblemon']);
  assert.deepEqual(extractModNamespaces('particle minecraft:cherry_leaves ~ ~2 ~ 1 1 1 0.1 20'), []);

  const identity = { connectorId: randomUUID(), connectionId: randomUUID(), deploymentId: randomUUID(), bindingVersion: 1 };
  const base = {
    operationId: randomUUID(), serverId: randomUUID(), ...identity,
    policyRevision: 1, tool: 'stage_event_scene' as const, arguments: canonical,
    expiresAt: new Date(Date.now() + 60_000).toISOString()
  };
  const digest = jobHash(base);
  const validated = validateJob({ ...base, payloadHash: digest, actorLabel: 'Sora' }, identity);
  assert.equal(validated.tool, 'stage_event_scene');

  // Reject >24 beats
  const tooManyBeats = {
    ...blueprint,
    beats: Array.from({ length: 25 }, (_, i) => ({ atSec: i, command: 'time set night' }))
  };
  assert.throws(() => canonicalArguments('stage_event_scene', tooManyBeats), /OPERATION_ARGUMENTS_INVALID/);

  // Reject >12 summon beats
  const tooManySummons = {
    ...blueprint,
    beats: Array.from({ length: 13 }, (_, i) => ({ atSec: i, command: 'summon minecraft:zombie ~ ~ ~' }))
  };
  assert.throws(() => canonicalArguments('stage_event_scene', tooManySummons), /OPERATION_ARGUMENTS_INVALID/);

  // Reject invalid duration
  assert.throws(() => canonicalArguments('stage_event_scene', { ...blueprint, durationSec: 301 }), /OPERATION_ARGUMENTS_INVALID/);
  assert.throws(() => canonicalArguments('stage_event_scene', { ...blueprint, durationSec: 5 }), /OPERATION_ARGUMENTS_INVALID/);

  // Rollback scene canonicalization
  const rb = canonicalArguments('rollback_scene', { sceneId, reason: 'Sora revoked' });
  assert.deepEqual(rb, { sceneId, reason: 'Sora revoked' });
});

test('scanServerCapabilities detects loader, sanitized mod slugs, curated props, and degrades to vanilla safely', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'sune-mc-caps-'));
  try {
    await mkdir(join(dir, 'mods'));
    await writeFile(join(dir, 'fabric-server-launch.jar'), '');
    await writeFile(join(dir, 'mods', 'L_Enders_Cataclysm-2.18-1.21.1.jar'), '');
    await writeFile(join(dir, 'mods', 'Cobblemon-fabric-1.6.1+1.21.1.jar'), '');
    await writeFile(join(dir, 'mods', 'README.txt'), 'ignore');

    const caps = await scanServerCapabilities({ serverDir: dir, software: 'Fabric 1.21.1' });
    assert.equal(caps.loader, 'fabric');
    assert.equal(caps.mcVersion, '1.21.1');
    assert.ok(caps.installedMods.includes('cataclysm'));
    assert.ok(caps.installedMods.includes('cobblemon'));
    assert.ok(caps.curatedProps.some(p => p.namespace === 'cataclysm' && p.griefWarning === true));
    assert.ok(caps.curatedProps.some(p => p.namespace === 'cobblemon' && p.griefWarning === false));

    const vanilla = await scanServerCapabilities({ software: 'Vanilla 1.21.4' });
    assert.equal(vanilla.loader, 'vanilla');
    assert.deepEqual(vanilla.installedMods, []);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('MCP Live Showrunner enforces mod allowlist, approves Storyboard Blueprint, and allows Shiro steward rollback after Sora 401 revoke', async () => {
  const wid = randomUUID(), cid = randomUUID(), sid = randomUUID(), iid = randomUUID(), kid = randomUUID(), dep = randomUUID();
  const soraGrant = randomUUID(), shiroGrant = randomUUID();
  const cred = token();
  const capsList = ['get_server_status', 'get_online_players', 'read_console_logs', 'get_server_capabilities', 'send_message', 'save_world', 'run_command', 'stage_event_scene', 'rollback_scene'];
  const rules = { ...policyDefaults, messages: 'approval', commands: 'approval', moderate: 'approval' };

  await pool.query("INSERT INTO workspaces(id,name) VALUES($1,'Showrunner Studio')", [wid]);
  await pool.query("INSERT INTO memberships(workspace_id,user_id,role) VALUES($1,$2,'owner')", [wid, owner]);
  await pool.query("INSERT INTO workspace_entitlements(workspace_id,instance_limit,plan_version,status) VALUES($1,1,'free','active')", [wid]);
  await pool.query("INSERT INTO connections(workspace_id,id,mode,host_type,provenance,state,capabilities,binding_version) VALUES($1,$2,'connector','rcon','adapter','ready',$3::jsonb,1)", [wid, cid, JSON.stringify(capsList)]);
  await pool.query("INSERT INTO servers(workspace_id,id,connection_id,external_server_id,name,normalized_name) VALUES($1,$2,$3,$4,'Showrunner Realm','showrunner realm')", [wid, sid, cid, 'connector:' + dep]);
  await pool.query("INSERT INTO policies(workspace_id,server_id,rules,revision) VALUES($1,$2,$3,1)", [wid, sid, rules]);
  await pool.query("INSERT INTO mcp_instances(workspace_id,id,server_id,state,binding_version) VALUES($1,$2,$3,'ready',1)", [wid, iid, sid]);
  await pool.query("INSERT INTO connectors(workspace_id,connection_id,id,deployment_id,binding_version,credential_hash,state) VALUES($1,$2,$3,$4,1,$5,'active')", [wid, cid, kid, dep, hash(cred)]);

  const rep = await app.inject({
    method: 'POST', url: `/api/v1/connectors/${kid}/reports`,
    headers: { authorization: 'Bearer ' + cred },
    payload: {
      version: 1, sequence: '1', deploymentId: dep, connectionState: 'connected', observedAt: new Date().toISOString(),
      writeTools: ['send_message', 'save_world', 'run_command', 'stage_event_scene', 'rollback_scene'],
      commandTiers: ['world', 'operator'],
      sample: {
        playersOnline: 1, maxPlayers: 20, players: ['Owner'], tps: 19.9, mspt: 11.4, software: 'Fabric 1.21.1',
        capabilities: {
          loader: 'fabric',
          mcVersion: '1.21.1',
          installedMods: ['cataclysm', 'cobblemon'],
          curatedProps: [
            { namespace: 'cataclysm', label: "L_Ender's Cataclysm", entityPrefix: 'cataclysm:', itemPrefix: 'cataclysm:', griefWarning: true }
          ]
        }
      }
    }
  });
  assert.equal(rep.statusCode, 204);

  await pool.query("INSERT INTO agent_grants(workspace_id,instance_id,id,user_id,client_id,binding_version,state,expires_at,scopes,agent_name,allowed_tiers) VALUES($1,$2,$3,$4,'sora-client',1,'active',now()+interval '7 days',ARRAY['mcp:read','mcp:write'],'Sora',ARRAY['world','operator'])", [wid, iid, soraGrant, owner]);
  await pool.query("INSERT INTO agent_grants(workspace_id,instance_id,id,user_id,client_id,binding_version,state,expires_at,scopes,agent_name,allowed_tiers) VALUES($1,$2,$3,$4,'shiro-client',1,'active',now()+interval '7 days',ARRAY['mcp:read','mcp:write'],'Shiro',ARRAY['world'])", [wid, iid, shiroGrant, owner]);

  const callMcp = async (grantId: string, clientId: string, name: string, args: Record<string, unknown>) => {
    const req = new Request(`${config.origin}/mcp/${iid}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } })
    });
    const res = await mcpGateway(req, runtime, config, iid, { userId: owner, workspaceId: wid, instanceId: iid, grantId, bindingVersion: 1 }, clientId, ['mcp:read', 'mcp:write']);
    const raw = await res.text();
    const dataLine = raw.split('\n').find(line => line.startsWith('data: '));
    const body = JSON.parse(dataLine ? dataLine.slice(6) : raw) as { result?: { isError?: boolean; content?: Array<{ text: string }> } };
    return { status: res.status, isError: Boolean(body.result?.isError), data: body.result?.content?.[0]?.text ? JSON.parse(body.result.content[0].text) : body };
  };

  // 1. Shiro reads server capabilities via get_server_capabilities
  const capsRes = await callMcp(shiroGrant, 'shiro-client', 'get_server_capabilities', {});
  assert.equal(capsRes.status, 200);
  assert.equal(capsRes.isError, false);
  assert.equal(capsRes.data.loader, 'fabric');
  assert.deepEqual(capsRes.data.installedMods, ['cataclysm', 'cobblemon']);
  assert.deepEqual(capsRes.data.allowedModNamespaces, ['minecraft']);

  // 2. Sora tries to stage a scene using cataclysm BEFORE owner allows cataclysm -> blocked!
  const sceneId = randomUUID();
  const blueprint = {
    sceneId,
    title: 'Ignis Arena Showdown',
    theme: 'boss',
    durationSec: 60,
    guardMobGriefing: true,
    restoreWeather: true,
    modNamespaces: ['cataclysm'],
    beats: [
      { atSec: 0, command: 'bossbar add sune:ignis {"text":"Ignis Awakens","color":"red"}', caption: 'Show BossBar' },
      { atSec: 3, command: 'summon cataclysm:ignis ~ ~2 ~', caption: 'Summon Ignis' }
    ]
  };
  const blockedRes = await callMcp(soraGrant, 'sora-client', 'stage_event_scene', { requestId: randomUUID(), ...blueprint });
  assert.equal(blockedRes.isError, true);
  assert.equal(blockedRes.data.error.code, 'MOD_NAMESPACE_NOT_ALLOWED');

  // 3. Owner enables cataclysm in Policy via PATCH /policies
  const policyPatch = await app.inject({
    method: 'PATCH', url: `/api/v1/workspaces/${wid}/servers/${sid}/policies`,
    headers: { cookie, origin: config.origin, 'x-csrf-token': csrf, 'if-match': '"1"', 'idempotency-key': randomUUID() },
    payload: { messages: 'approval', commands: 'approval', moderate: 'approval', allowedMods: ['cataclysm'] }
  });
  assert.equal(policyPatch.statusCode, 200);
  assert.deepEqual(policyPatch.json().data.allowedMods, ['cataclysm']);

  // 4. Sora stages the scene now -> succeeds as pending!
  const staged = await callMcp(soraGrant, 'sora-client', 'stage_event_scene', { requestId: randomUUID(), ...blueprint });
  assert.equal(staged.isError, false);
  assert.equal(staged.data.state, 'pending');
  assert.equal(staged.data.tool, 'stage_event_scene');

  // Owner approves Storyboard with Hanko hash; connector polls job cleanly.
  const approved = await decideOperation(runtime, config, {
    workspaceId: wid, userId: owner, requestId: randomUUID(), method: 'POST', path: `/approve/${staged.data.id}`, key: randomUUID()
  }, sid, staged.data.id, 'approve', staged.data.payloadHash, staged.data.revision);
  assert.equal(approved.state, 'approved');
  const polled = await pollOperation(runtime, kid, cred, dep);
  assert.ok(polled);
  assert.equal(polled.tool, 'stage_event_scene');
  assert.equal(polled.actorLabel, 'Sora');

  // 5. Revoke Sora -> Sora is rejected with 401/403, while Shiro (steward) can still propose rollback_scene!
  await pool.query("UPDATE agent_grants SET state='revoked',revision=revision+1 WHERE workspace_id=$1 AND id=$2", [wid, soraGrant]);
  await assert.rejects(() => callMcp(soraGrant, 'sora-client', 'get_server_status', {}), (err: { status?: number }) => err.status === 401);
  const rb = await callMcp(shiroGrant, 'shiro-client', 'rollback_scene', { requestId: randomUUID(), sceneId, reason: 'Emergency stop after Sora revoke' });
  assert.equal(rb.isError, false);
  assert.equal(rb.data.tool, 'rollback_scene');
  assert.equal(rb.data.state, 'pending');
});
