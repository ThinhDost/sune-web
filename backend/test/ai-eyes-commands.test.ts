import { before, after, test } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { createServer } from 'node:net';
import { mkdtemp, writeFile } from 'node:fs/promises';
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
import { classifyMinecraftCommand, canonicalArguments, operationGroup } from '../src/operation-contract.js';
import { packet, parseTickQuery, parsePaperTps, readRconObservation } from '../src/rcon-reader.js';
import { executeRconOperation, sendRconFeedback, typedCommand } from '../src/rcon-writer.js';
import { scrubLogText, parseLogLines, readRecentLogs, readPluginList } from '../src/log-reader.js';
import { proposeOperation, decideOperation, pollOperation, startOperation, finishOperation } from '../src/operations.js';
import { mcpGateway } from '../src/mcp-gateway.js';

let cluster: LocalPostgres, pool: pg.Pool, runtime: pg.Pool, config: Config, app: FastifyInstance;
const owner = randomUUID();
let cookie = '';

before(async () => {
  const probe = createServer();
  await new Promise<void>(done => probe.listen(0, '127.0.0.1', done));
  const port = (probe.address() as { port: number }).port;
  await new Promise<void>(done => probe.close(() => done()));
  const password = randomBytes(24).toString('hex');
  cluster = new LocalPostgres({
    databaseDir: await mkdtemp(join(tmpdir(), 'sune-ai-eyes-')), port, user: 'sune_test', password,
    persistent: true, createPostgresUser: false, authMethod: 'scram-sha-256', postgresFlags: ['-h', '127.0.0.1'],
    initdbFlags: ['--encoding=UTF8', '--locale=C'], onLog: () => {}, onError: () => {}
  });
  await cluster.initialise(); await cluster.start(); await cluster.createDatabase('sune_ai_eyes');
  config = readConfig({ NODE_ENV: 'test', DATABASE_URL: `postgresql://sune_test:${password}@127.0.0.1:${port}/sune_ai_eyes` });
  pool = createPool(config); await migrate(pool);
  await pool.query("INSERT INTO users(id,display_name) VALUES($1,'Owner')", [owner]);
  cookie = 'sune_session=' + await issueSession(pool, owner);
  const client = await pool.connect(), rtPass = randomBytes(24).toString('hex');
  try {
    await client.query(`CREATE ROLE sune_runtime LOGIN PASSWORD '${rtPass}'`);
    await client.query('REVOKE CREATE ON SCHEMA public FROM PUBLIC');
    await grantRuntimePrivileges(client);
  } finally { client.release(); }
  runtime = createPool({ ...config, databaseUrl: `postgresql://sune_runtime:${rtPass}@127.0.0.1:${port}/sune_ai_eyes` });
  app = await buildApp(runtime, config, { rateLimits: false, mcpAvailable: true });
}, { timeout: 120000 });
after(async () => { await app?.close(); await runtime?.end(); await pool?.end(); await cluster?.stop(); });

test('3-tier command classifier enforces allowlists, fill bounds, moderation targets and sealed commands', () => {
  assert.deepEqual(classifyMinecraftCommand('/time set night'), { tier: 'world', command: 'time set night' });
  assert.deepEqual(classifyMinecraftCommand('weather clear'), { tier: 'world', command: 'weather clear' });
  assert.deepEqual(classifyMinecraftCommand('gamerule keepInventory true'), { tier: 'world', command: 'gamerule keepInventory true' });
  assert.deepEqual(classifyMinecraftCommand('kick Griefer01 spamming'), { tier: 'moderation', command: 'kick Griefer01 spamming' });
  assert.deepEqual(classifyMinecraftCommand('whitelist add Steve'), { tier: 'moderation', command: 'whitelist add Steve' });
  assert.deepEqual(classifyMinecraftCommand('give Steve diamond 5'), { tier: 'operator', command: 'give Steve diamond 5' });
  assert.deepEqual(classifyMinecraftCommand('fill 0 60 0 15 60 15 stone'), { tier: 'operator', command: 'fill 0 60 0 15 60 15 stone' });
  assert.deepEqual(classifyMinecraftCommand('fill ~ ~ ~ ~15 ~15 ~15 glass'), { tier: 'operator', command: 'fill ~ ~ ~ ~15 ~15 ~15 glass' });

  assert.equal(operationGroup('run_command', { command: 'time set day' }), 'commands');
  assert.equal(operationGroup('run_command', { command: 'kick Steve' }), 'moderate');
  assert.equal(operationGroup('run_command', { command: 'give Steve torch 16' }), 'commands');
  assert.equal(typedCommand('run_command', { command: '/weather rain' }), 'weather rain');
  assert.deepEqual(canonicalArguments('run_command', { command: ' /time set 1000 ' }), { command: 'time set 1000' });

  const blocked = [
    'stop', 'restart', 'op Steve', 'deop Steve', 'reload', 'save-off', 'ban-ip 1.2.3.4',
    'execute as @a run op Steve', 'minecraft:stop', 'minecraft:time set day',
    'time set day; stop', 'time set day\nstop', 'kick @a', 'ban @e[type=player]',
    'fill 0 0 0 50 50 50 air', 'fill ~ 60 0 10 60 10 stone', 'fill ^ ^ ^ ^2 ^2 ^2 stone',
    'kill @e'
  ];
  for (const cmd of blocked) {
    assert.throws(() => classifyMinecraftCommand(cmd), /OPERATION_ARGUMENTS_INVALID/, 'Expected blocked: ' + cmd);
  }
});

test('RCON diagnostics parser handles Vanilla tick query and Paper tps fallback over one socket', async () => {
  assert.deepEqual(parseTickQuery('Target tick rate: 20.0 per second.\nAverage time per tick: 12.4ms'), { tps: 20, mspt: 12.4 });
  assert.deepEqual(parseTickQuery('Mean tick time: 80.0 ms'), { tps: 12.5, mspt: 80 });
  assert.equal(parsePaperTps('§6TPS from last 1m, 5m, 15m: §a*19.85, §a*20.0, §a*20.0'), 19.85);

  for (const mode of ['vanilla', 'paper'] as const) {
    const server = createServer(socket => {
      let buf = Buffer.alloc(0);
      socket.on('data', chunk => {
        buf = Buffer.concat([buf, chunk]);
        while (buf.length >= 4 && buf.length >= buf.readInt32LE(0) + 4) {
          const size = buf.readInt32LE(0) + 4, frame = buf.subarray(0, size); buf = buf.subarray(size);
          const id = frame.readInt32LE(4), type = frame.readInt32LE(8), body = frame.subarray(12, size - 2).toString('utf8');
          if (type === 3) socket.write(packet(id, 2, ''));
          else if (body === 'list') socket.write(packet(id, 0, 'There are 1 of a max of 20 players online: Steve'));
          else if (body === 'tick query') socket.write(packet(id, 0, mode === 'vanilla' ? 'Average time per tick: 15.2ms' : 'Unknown command'));
          else if (body === 'tps') socket.write(packet(id, 0, '§6TPS from last 1m, 5m, 15m: §a*19.4, §a*19.8, §a*20.0'));
        }
      });
    });
    await new Promise<void>(done => server.listen(0, '127.0.0.1', done));
    try {
      const obs = await readRconObservation({ host: '127.0.0.1', port: (server.address() as { port: number }).port, password: 'secret', collectDiagnostics: true });
      assert.equal(obs.playersOnline, 1);
      assert.deepEqual(obs.players, ['Steve']);
      if (mode === 'vanilla') { assert.equal(obs.tps, 20); assert.equal(obs.mspt, 15.2); }
      else { assert.equal(obs.tps, 19.4); assert.equal(obs.mspt, null); }
    } finally { await new Promise<void>(done => server.close(() => done())); }
  }
});

test('Log reader tails latest.log read-only, scrubs player IPv4/IPv6 addresses, and inventories plugins', async () => {
  assert.equal(scrubLogText('§aSteve[/192.168.1.42:51234] logged in from [2001:db8::1]:443'), 'Steve[/[redacted-ip]] logged in from [redacted-ip]');
  const dir = await mkdtemp(join(tmpdir(), 'sune-logs-'));
  const logFile = join(dir, 'latest.log');
  await writeFile(logFile, [
    '[12:00:01] [Server thread/INFO]: Starting minecraft server version 1.21.4',
    '[12:00:05] [Server thread/INFO]: Steve[/203.0.113.19:54321] logged in with entity id 12',
    '[12:00:10] [Server thread/WARN]: Can\'t keep up! Is the server overloaded?',
    '[12:00:12] [Server thread/ERROR]: Could not pass event PlayerJoinEvent to DemoPlugin'
  ].join('\n'));
  const logs = await readRecentLogs(logFile, 10);
  assert.ok(logs && logs.length === 4);
  assert.equal(logs[1]!.text.includes('203.0.113.19'), false);
  assert.equal(logs[1]!.text.includes('[redacted-ip]'), true);
  assert.equal(logs[2]!.type, 'WARNING');
  assert.equal(logs[3]!.type, 'ERROR');
  assert.equal(parseLogLines('', 10).length, 0);

  await writeFile(join(dir, 'Vault.jar'), '');
  await writeFile(join(dir, 'EssentialsX.jar'), '');
  await writeFile(join(dir, 'README.txt'), 'ignored');
  const plugins = await readPluginList(dir);
  assert.deepEqual(plugins, ['EssentialsX', 'Vault']);
});

test('AI Eyes reports flow into /snapshot, /console, /bundle and MCP read_console_logs; run_command enforces tiers & policies end-to-end', async () => {
  const wid = randomUUID(), cid = randomUUID(), sid = randomUUID(), iid = randomUUID(), kid = randomUUID(), gid = randomUUID(), deployment = randomUUID();
  const credential = token();
  await pool.query("INSERT INTO workspaces(id,name) VALUES($1,'AI Eyes WS')", [wid]);
  await pool.query("INSERT INTO memberships(workspace_id,user_id,role) VALUES($1,$2,'owner')", [wid, owner]);
  await pool.query("INSERT INTO workspace_entitlements(workspace_id,instance_limit,plan_version,status) VALUES($1,1,'free','active')", [wid]);
  await pool.query("INSERT INTO connections(workspace_id,id,host_type,mode,state,provenance,capabilities) VALUES($1,$2,'rcon','connector','ready','adapter',$3)",
    [wid, cid, JSON.stringify(['get_server_status', 'get_online_players'])]);
  await pool.query("INSERT INTO connectors(workspace_id,connection_id,id,deployment_id,binding_version,credential_hash,state) VALUES($1,$2,$3,$4,1,$5,'active')",
    [wid, cid, kid, deployment, hash(credential)]);
  await pool.query("INSERT INTO servers(workspace_id,id,connection_id,name,normalized_name,external_server_id) VALUES($1,$2,$3,'Local Survival','local survival',$4)", [wid, sid, cid, 'connector:' + deployment]);
  await pool.query("INSERT INTO policies(workspace_id,server_id,rules) VALUES($1,$2,$3)", [wid, sid, { ...policyDefaults, messages: 'approval', commands: 'approval', moderate: 'block' }]);
  await pool.query("INSERT INTO mcp_instances(workspace_id,id,server_id,state,binding_version) VALUES($1,$2,$3,'ready',1)", [wid, iid, sid]);
  await pool.query("INSERT INTO agent_grants(workspace_id,id,instance_id,user_id,client_id,binding_version,state,scopes,expires_at) VALUES($1,$2,$3,$4,'ai-agent',1,'active',ARRAY['mcp:read','mcp:write'],now()+interval '1 hour')", [wid, gid, iid, owner]);

  // Upload connector report with TPS, MSPT, plugins, scrubbed recentLogs, and Tier 1 commandTiers=['world'].
  const nowIso = new Date().toISOString();
  const rep = await app.inject({
    method: 'POST', url: `/api/v1/connectors/${kid}/reports`,
    headers: { authorization: 'Bearer ' + credential },
    payload: {
      version: 1, sequence: '1', deploymentId: deployment, connectionState: 'connected', observedAt: nowIso,
      writeTools: ['send_message', 'save_world', 'run_command'], commandTiers: ['world'],
      sample: {
        playersOnline: 1, maxPlayers: 20, players: ['Steve'],
        tps: 19.8, mspt: 14.5, software: 'Paper 1.21.4', plugins: ['EssentialsX', 'Vault'],
        recentLogs: [{ occurredAt: nowIso, type: 'WARNING', text: 'Can\'t keep up! [redacted-ip]' }]
      }
    }
  });
  assert.equal(rep.statusCode, 204);

  // Verify /snapshot, /console, and /bundle reflect AI Eyes data.
  const snap = (await app.inject({ url: `/api/v1/workspaces/${wid}/servers/${sid}/snapshot`, headers: { cookie } })).json().data;
  assert.equal(snap.metrics.tps, 19.8);
  assert.equal(snap.mspt, 14.5);
  assert.deepEqual(snap.plugins, ['EssentialsX', 'Vault']);

  const consoleRes = (await app.inject({ url: `/api/v1/workspaces/${wid}/servers/${sid}/console`, headers: { cookie } })).json().data;
  assert.equal(consoleRes.items.length, 1);
  assert.equal(consoleRes.items[0].type, 'WARNING');

  const bundleRes = (await app.inject({ url: `/api/v1/workspaces/${wid}/bundle?serverId=${sid}`, headers: { cookie } })).json().data;
  assert.deepEqual(bundleRes.detail.commandTiers, ['world']);
  assert.equal(bundleRes.detail.console.items.length, 1);

  // Verify MCP read_console_logs returns live connector logs.
  const props = { workspaceId: wid, userId: owner, grantId: gid, instanceId: iid, bindingVersion: 1 };
  const mcpLogsReq = new Request(`${config.origin}/mcp/${iid}`, {
    method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'read_console_logs', arguments: { limit: 10 } } })
  });
  const mcpLogsRes = await mcpGateway(mcpLogsReq, runtime, config, iid, props, 'ai-agent', ['mcp:read', 'mcp:write']);
  const mcpLogsText = await mcpLogsRes.text();
  const mcpLogsPayload = JSON.parse(mcpLogsRes.headers.get('content-type')?.includes('text/event-stream')
    ? mcpLogsText.split('\n').find(line => line.startsWith('data: '))!.slice(6)
    : mcpLogsText);
  const mcpLogsJson = JSON.parse(mcpLogsPayload.result.content[0].text);
  assert.equal(mcpLogsJson.items.length, 1);
  assert.match(mcpLogsJson.items[0].text, /Can't keep up/);

  // Tier 3 (operator) command must be rejected when connector only allows ['world'].
  await assert.rejects(
    proposeOperation(runtime, config, iid, props, 'ai-agent', ['mcp:read', 'mcp:write'], 'run_command', { command: 'give Steve diamond 1' }, randomUUID()),
    /Enable approval policy/
  );
  // Tier 2 (moderation) command must be rejected when policy.moderate='block'.
  await assert.rejects(
    proposeOperation(runtime, config, iid, props, 'ai-agent', ['mcp:read', 'mcp:write'], 'run_command', { command: 'kick Steve' }, randomUUID()),
    /Enable approval policy/
  );

  // Tier 1 (world) command succeeds through proposal -> Hanko approval -> poll -> start -> RCON execute -> feedback -> finish!
  const proposed = await proposeOperation(runtime, config, iid, props, 'ai-agent', ['mcp:read', 'mcp:write'], 'run_command', { command: '/time set night' }, randomUUID());
  assert.equal(proposed.tool, 'run_command');
  assert.deepEqual(proposed.arguments, { command: 'time set night' });

  const approved = await decideOperation(runtime, config, {
    workspaceId: wid, userId: owner, requestId: randomUUID(), method: 'POST',
    path: `/api/v1/workspaces/${wid}/servers/${sid}/operations/${proposed.id}/decision`, key: randomUUID()
  }, sid, proposed.id, 'approve', proposed.payloadHash, proposed.revision);
  assert.equal(approved.state, 'approved');

  const job = await pollOperation(runtime, kid, credential, deployment);
  assert.equal(job?.tool, 'run_command');
  const executionId = randomUUID();
  const permit = await startOperation(runtime, kid, credential, proposed.id, { deploymentId: deployment, executionId, payloadHash: proposed.payloadHash });
  assert.equal(permit.execute, true);

  // Connector-side defense-in-depth rejects unapproved tier locally without opening RCON.
  const localBlock = await executeRconOperation({ host: '127.0.0.1', port: 1, password: 'x' }, 'run_command', { command: 'give Steve diamond 1' }, ['world']);
  assert.deepEqual(localBlock, { state: 'failed', code: 'RCON_NOT_SENT' });

  // Mock RCON server for run_command + sendRconFeedback.
  const ran: string[] = [];
  const rcon = createServer(socket => {
    let buf = Buffer.alloc(0);
    socket.on('data', chunk => {
      buf = Buffer.concat([buf, chunk]);
      while (buf.length >= 4 && buf.length >= buf.readInt32LE(0) + 4) {
        const size = buf.readInt32LE(0) + 4, frame = buf.subarray(0, size); buf = buf.subarray(size);
        const id = frame.readInt32LE(4), type = frame.readInt32LE(8), body = frame.subarray(12, size - 2).toString('utf8');
        if (type === 3) socket.write(packet(id, 2, ''));
        else {
          ran.push(body);
          socket.write(packet(id, 0, body === 'list' ? 'There are 1 of a max of 20 players online: Steve' : 'Set the time to 13000'));
        }
      }
    });
  });
  await new Promise<void>(done => rcon.listen(0, '127.0.0.1', done));
  try {
    const port = (rcon.address() as { port: number }).port;
    const outcome = await executeRconOperation({ host: '127.0.0.1', port, password: 'secret' }, 'run_command', job!.arguments, ['world']);
    assert.deepEqual(outcome, { state: 'succeeded', code: 'RCON_CONFIRMED' });
    await sendRconFeedback({ host: '127.0.0.1', port, password: 'secret' }, 'time set night');
    assert.equal(ran[0], 'time set night');
    assert.equal(ran[1], 'list');
    assert.match(ran[2]!, /^title @a actionbar /);
    assert.match(ran[3]!, /^playsound minecraft:block\.note_block\.chime/);

    const finished = await finishOperation(runtime, kid, credential, proposed.id, { deploymentId: deployment, executionId, outcome });
    assert.equal(finished.state, 'succeeded');
    assert.equal(finished.resultCode, 'RCON_CONFIRMED');
  } finally { await new Promise<void>(done => rcon.close(() => done())); }
});
