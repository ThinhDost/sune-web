import { before, after, test } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { createServer } from 'node:net';
import { mkdtemp } from 'node:fs/promises';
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
import { agentRole, jobHash, sanitizeActorLabel, validateJob } from '../src/operation-contract.js';
import { proposeOperation, decideOperation, pollOperation } from '../src/operations.js';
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
    databaseDir: await mkdtemp(join(tmpdir(), 'sune-multi-agent-')), port, user: 'sune_test', password,
    persistent: true, createPostgresUser: false, authMethod: 'scram-sha-256', postgresFlags: ['-h', '127.0.0.1'],
    initdbFlags: ['--encoding=UTF8', '--locale=C'], onLog: () => {}, onError: () => {}
  });
  await cluster.initialise(); await cluster.start(); await cluster.createDatabase('sune_multi_agent');
  config = readConfig({ NODE_ENV: 'test', DATABASE_URL: `postgresql://sune_test:${password}@127.0.0.1:${port}/sune_multi_agent` });
  pool = createPool(config); await migrate(pool);
  await pool.query("INSERT INTO users(id,display_name) VALUES($1,'Owner')", [owner]);
  cookie = 'sune_session=' + await issueSession(pool, owner);
  const client = await pool.connect(), rtPass = randomBytes(24).toString('hex');
  try {
    await client.query(`CREATE ROLE sune_runtime LOGIN PASSWORD '${rtPass}'`);
    await client.query('REVOKE CREATE ON SCHEMA public FROM PUBLIC');
    await grantRuntimePrivileges(client);
  } finally { client.release(); }
  runtime = createPool({ ...config, databaseUrl: `postgresql://sune_runtime:${rtPass}@127.0.0.1:${port}/sune_multi_agent` });
  app = await buildApp(runtime, config, { rateLimits: false, mcpAvailable: true });
  const sessionRes = await app.inject({ method: 'GET', url: '/api/v1/session', headers: { cookie } });
  csrf = sessionRes.json().data.csrfToken;
}, { timeout: 120000 });

after(async () => { await app?.close(); await runtime?.end(); await pool?.end(); await cluster?.stop(); });

test('agentRole, sanitizeActorLabel and validateJob keep jobHash stable while bounding actorLabel', () => {
  assert.equal(agentRole([]), 'observer');
  assert.equal(agentRole(['world']), 'steward');
  assert.equal(agentRole(['world', 'moderation']), 'moderator');
  assert.equal(agentRole(['operator', 'world']), 'builder');
  assert.equal(agentRole(['world', 'moderation', 'operator']), 'full');
  assert.equal(agentRole(['operator']), 'custom');

  assert.equal(sanitizeActorLabel('  Sora (Builder AI)  '), 'Sora (Builder AI)');
  assert.equal(sanitizeActorLabel('Shiro"\n\\inject'), 'Shiroinject');
  assert.equal(sanitizeActorLabel('   '), null);
  assert.equal(sanitizeActorLabel('A'.repeat(40))?.length, 24);

  const identity = { connectorId: randomUUID(), connectionId: randomUUID(), deploymentId: randomUUID(), bindingVersion: 1 };
  const base = {
    operationId: randomUUID(), serverId: randomUUID(), ...identity,
    policyRevision: 1, tool: 'run_command' as const, arguments: { command: 'time set night' },
    expiresAt: new Date(Date.now() + 60_000).toISOString()
  };
  const digest = jobHash(base);
  const valid = validateJob({ ...base, payloadHash: digest, actorLabel: 'Sora' }, identity);
  assert.equal(valid.actorLabel, 'Sora');
  assert.equal(jobHash({ ...base, actorLabel: 'Sora' }), digest);
  assert.throws(() => validateJob({ ...base, payloadHash: digest, actorLabel: 'Bad"Quote' }, identity), /OPERATION_JOB_INVALID/);
  assert.throws(() => validateJob({ ...base, payloadHash: digest, actorLabel: 'X'.repeat(25) }, identity), /OPERATION_JOB_INVALID/);
});

test('Multi-agent per-grant roles enforce independent boundaries, invalidation on downgrade, actor attribution, and independent 401 revocation', async () => {
  const wid = randomUUID(), cid = randomUUID(), sid = randomUUID(), iid = randomUUID(), kid = randomUUID(), dep = randomUUID();
  const soraGrant = randomUUID(), shiroGrant = randomUUID();
  const cred = token();
  const caps = ['get_server_status', 'get_online_players', 'read_console_logs', 'send_message', 'save_world', 'run_command'];
  const rules = { ...policyDefaults, messages: 'approval', commands: 'approval', moderate: 'approval' };

  await pool.query("INSERT INTO workspaces(id,name) VALUES($1,'Dual AI Studio')", [wid]);
  await pool.query("INSERT INTO memberships(workspace_id,user_id,role) VALUES($1,$2,'owner')", [wid, owner]);
  await pool.query("INSERT INTO workspace_entitlements(workspace_id,instance_limit,plan_version,status) VALUES($1,1,'free','active')", [wid]);
  await pool.query("INSERT INTO connections(workspace_id,id,mode,host_type,provenance,state,capabilities,binding_version) VALUES($1,$2,'connector','rcon','adapter','ready',$3::jsonb,1)", [wid, cid, JSON.stringify(caps)]);
  await pool.query("INSERT INTO servers(workspace_id,id,connection_id,external_server_id,name,normalized_name) VALUES($1,$2,$3,$4,'Boreal Live','boreal live')", [wid, sid, cid, 'connector:' + dep]);
  await pool.query("INSERT INTO policies(workspace_id,server_id,rules,revision) VALUES($1,$2,$3,1)", [wid, sid, rules]);
  await pool.query("INSERT INTO mcp_instances(workspace_id,id,server_id,state,binding_version) VALUES($1,$2,$3,'ready',1)", [wid, iid, sid]);
  await pool.query("INSERT INTO connectors(workspace_id,connection_id,id,deployment_id,binding_version,credential_hash,state) VALUES($1,$2,$3,$4,1,$5,'active')", [wid, cid, kid, dep, hash(cred)]);
  const rep = await app.inject({
    method: 'POST', url: `/api/v1/connectors/${kid}/reports`,
    headers: { authorization: 'Bearer ' + cred },
    payload: {
      version: 1, sequence: '1', deploymentId: dep, connectionState: 'connected', observedAt: new Date().toISOString(),
      writeTools: ['send_message', 'save_world', 'run_command'], commandTiers: ['world', 'moderation', 'operator'],
      sample: { playersOnline: 1, maxPlayers: 20, players: ['Owner'], tps: 19.9, mspt: 12.1 }
    }
  });
  assert.equal(rep.statusCode, 204);
  await pool.query("INSERT INTO agent_grants(workspace_id,instance_id,id,user_id,client_id,binding_version,state,expires_at,scopes,agent_name) VALUES($1,$2,$3,$4,'sora-client',1,'active',now()+interval '7 days',ARRAY['mcp:read','mcp:write'],'Sora Raw')", [wid, iid, soraGrant, owner]);
  await pool.query("INSERT INTO agent_grants(workspace_id,instance_id,id,user_id,client_id,binding_version,state,expires_at,scopes,agent_name) VALUES($1,$2,$3,$4,'shiro-client',1,'active',now()+interval '7 days',ARRAY['mcp:read','mcp:write'],'Shiro Raw')", [wid, iid, shiroGrant, owner]);

  // Configure Sora = Builder (['world','operator']) and Shiro = Steward (['world']) via PATCH API.
  const patchHeaders = (rev: number, key = randomUUID()) => ({
    cookie, origin: config.origin, 'x-csrf-token': csrf, 'if-match': `"${rev}"`, 'idempotency-key': key
  });
  const soraPatchKey = randomUUID();
  const soraPatch = await app.inject({
    method: 'PATCH', url: `/api/v1/workspaces/${wid}/agent-grants/${soraGrant}`,
    headers: patchHeaders(1, soraPatchKey),
    payload: { agentName: 'Sora', allowedTiers: ['world', 'operator'] }
  });
  assert.equal(soraPatch.statusCode, 200);
  assert.equal(soraPatch.json().data.agentName, 'Sora');
  assert.equal(soraPatch.json().data.role, 'builder');
  assert.deepEqual(soraPatch.json().data.allowedTiers, ['world', 'operator']);
  assert.equal(soraPatch.json().data.revision, 2);

  // Idempotent replay succeeds with same body, stale If-Match returns 412.
  const replay = await app.inject({
    method: 'PATCH', url: `/api/v1/workspaces/${wid}/agent-grants/${soraGrant}`,
    headers: patchHeaders(1, soraPatchKey),
    payload: { agentName: 'Sora', allowedTiers: ['world', 'operator'] }
  });
  assert.equal(replay.statusCode, 200);
  const stale = await app.inject({
    method: 'PATCH', url: `/api/v1/workspaces/${wid}/agent-grants/${soraGrant}`,
    headers: patchHeaders(1),
    payload: { agentName: 'Sora 2' }
  });
  assert.equal(stale.statusCode, 412);

  const shiroPatch = await app.inject({
    method: 'PATCH', url: `/api/v1/workspaces/${wid}/agent-grants/${shiroGrant}`,
    headers: patchHeaders(1),
    payload: { agentName: 'Shiro', allowedTiers: ['world'] }
  });
  assert.equal(shiroPatch.statusCode, 200);
  assert.equal(shiroPatch.json().data.role, 'steward');

  const soraProps = { grantId: soraGrant, workspaceId: wid, instanceId: iid, bindingVersion: 1, userId: owner };
  const shiroProps = { grantId: shiroGrant, workspaceId: wid, instanceId: iid, bindingVersion: 1, userId: owner };
  const writeScopes = ['mcp:read', 'mcp:write'];

  // Sora (Builder) can propose bounded /fill (Tier 3 operator), gets actorLabel = 'Sora', and job carries actorLabel.
  const soraFill = await proposeOperation(runtime, config, iid, soraProps, 'sora-client', writeScopes, 'run_command', { command: '/fill 10 64 10 14 68 14 oak_planks hollow' }, randomUUID());
  assert.equal(soraFill.actorLabel, 'Sora');
  await decideOperation(runtime, config, { workspaceId: wid, userId: owner, requestId: randomUUID(), method: 'POST', path: '/decision', key: randomUUID() }, sid, soraFill.id, 'approve', soraFill.payloadHash, soraFill.revision);
  const job = await pollOperation(runtime, kid, cred, dep);
  assert.equal(job?.operationId, soraFill.id);
  assert.equal(job?.actorLabel, 'Sora');

  // Sora (Builder) cannot propose Tier 2 moderation (/kick), while Shiro (Steward) cannot propose Tier 3 (/fill).
  await assert.rejects(
    proposeOperation(runtime, config, iid, soraProps, 'sora-client', writeScopes, 'run_command', { command: 'kick Griefer01 spam' }, randomUUID()),
    (err: { code?: string }) => err.code === 'AGENT_ROLE_RESTRICTED'
  );
  await assert.rejects(
    proposeOperation(runtime, config, iid, shiroProps, 'shiro-client', writeScopes, 'run_command', { command: 'fill 10 64 10 12 66 12 stone' }, randomUUID()),
    (err: { code?: string }) => err.code === 'AGENT_ROLE_RESTRICTED'
  );

  // Shiro (Steward) can propose save_world with actorLabel = 'Shiro'.
  const shiroSave = await proposeOperation(runtime, config, iid, shiroProps, 'shiro-client', writeScopes, 'save_world', {}, randomUUID());
  assert.equal(shiroSave.actorLabel, 'Shiro');

  // Downgrading Sora to Observer invalidates Sora's pending proposal and hides write tools in MCP tools/list.
  const soraPending = await proposeOperation(runtime, config, iid, soraProps, 'sora-client', writeScopes, 'run_command', { command: 'time set night' }, randomUUID());
  const downgrade = await app.inject({
    method: 'PATCH', url: `/api/v1/workspaces/${wid}/agent-grants/${soraGrant}`,
    headers: patchHeaders(2),
    payload: { allowedTiers: [] }
  });
  assert.equal(downgrade.statusCode, 200);
  assert.equal(downgrade.json().data.role, 'observer');
  await assert.rejects(
    decideOperation(runtime, config, { workspaceId: wid, userId: owner, requestId: randomUUID(), method: 'POST', path: '/decision', key: randomUUID() }, sid, soraPending.id, 'approve', soraPending.payloadHash, soraPending.revision),
    (err: { code?: string }) => err.code === 'APPROVAL_INVALIDATED'
  );

  const parseMcp = async (res: Response) => {
    const text = await res.text();
    const line = text.split(/\r?\n/).find(l => l.startsWith('data: '));
    return JSON.parse(line ? line.slice(6) : text);
  };
  const listReq = new Request(`${config.origin}/mcp/${iid}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list', params: {} })
  });
  const soraListRes = await mcpGateway(listReq, runtime, config, iid, soraProps, 'sora-client', writeScopes);
  const soraToolNames = ((await parseMcp(soraListRes)) as { result: { tools: { name: string }[] } }).result.tools.map(t => t.name);
  assert.ok(soraToolNames.includes('get_server_status'));
  assert.ok(!soraToolNames.includes('run_command'));
  assert.ok(!soraToolNames.includes('save_world'));

  // Revoke Sora independently: PATCH on revoked grant returns 409, Sora gets 401, Shiro still reads server status.
  const revokeRes = await app.inject({
    method: 'POST', url: `/api/v1/workspaces/${wid}/agent-grants/${soraGrant}/revoke`,
    headers: patchHeaders(3), payload: {}
  });
  assert.equal(revokeRes.statusCode, 200);
  const patchRevoked = await app.inject({
    method: 'PATCH', url: `/api/v1/workspaces/${wid}/agent-grants/${soraGrant}`,
    headers: patchHeaders(4), payload: { agentName: 'Ghost' }
  });
  assert.equal(patchRevoked.statusCode, 409);
  assert.equal(patchRevoked.json().error.code, 'GRANT_REVOKED');

  const statusCall = () => new Request(`${config.origin}/mcp/${iid}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'get_server_status', arguments: {} } })
  });
  await assert.rejects(mcpGateway(statusCall(), runtime, config, iid, soraProps, 'sora-client', writeScopes), (err: { status?: number }) => err.status === 401);
  const shiroStatusRes = await mcpGateway(statusCall(), runtime, config, iid, shiroProps, 'shiro-client', writeScopes);
  assert.equal(shiroStatusRes.status, 200);
  const shiroBody = (await parseMcp(shiroStatusRes)) as { result: { content: { text: string }[] } };
  assert.match(shiroBody.result.content[0]!.text, /"tps":19\.9/);
});
