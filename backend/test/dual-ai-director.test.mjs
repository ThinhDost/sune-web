import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { startStudioServer } from '../dist/scripts/dev-studio.js';
import { DualAiDirector, SuneMcpSession } from '../scripts/demo-dual-agents.mjs';

function readCookie(headers, name) {
  const list = typeof headers.getSetCookie === 'function' ? headers.getSetCookie() : [];
  for (const item of list) {
    if (item.startsWith(name + '=')) return item.split(';')[0];
  }
  return '';
}

async function authorizeOAuthClient(origin, instanceId, sessionCookie, clientName) {
  const oauthBase = `${origin}/oauth/${instanceId}`;
  const redirectUri = 'http://127.0.0.1:49998/callback';
  const regRes = await fetch(`${oauthBase}/register`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      client_name: clientName,
      redirect_uris: [redirectUri],
      grant_types: ['authorization_code', 'refresh_token'],
      response_types: ['code'],
      token_endpoint_auth_method: 'none'
    })
  });
  assert.equal(regRes.status, 201);
  const { client_id: clientId } = await regRes.json();

  const verifier = randomBytes(32).toString('base64url');
  const challenge = createHash('sha256').update(verifier).digest('base64url');
  const state = randomBytes(16).toString('hex');
  const resource = `${origin}/mcp/${instanceId}`;
  const authUrl = new URL(`${oauthBase}/authorize`);
  authUrl.searchParams.set('response_type', 'code');
  authUrl.searchParams.set('client_id', clientId);
  authUrl.searchParams.set('redirect_uri', redirectUri);
  authUrl.searchParams.set('scope', 'mcp:read mcp:write');
  authUrl.searchParams.set('resource', resource);
  authUrl.searchParams.set('code_challenge', challenge);
  authUrl.searchParams.set('code_challenge_method', 'S256');
  authUrl.searchParams.set('state', state);

  const consentGet = await fetch(authUrl, { headers: { cookie: sessionCookie }, redirect: 'manual' });
  assert.equal(consentGet.status, 200);
  const html = await consentGet.text();
  const handle = /name="handle" value="([^"]+)"/.exec(html)?.[1];
  const csrf = /name="csrf" value="([^"]+)"/.exec(html)?.[1];
  assert.ok(handle && csrf);
  const consentCookie = (typeof consentGet.headers.getSetCookie === 'function' ? consentGet.headers.getSetCookie() : [])
    .map((c) => c.split(';')[0]).join('; ');

  const consentPost = await fetch(`${oauthBase}/authorize`, {
    method: 'POST',
    redirect: 'manual',
    headers: {
      'content-type': 'application/x-www-form-urlencoded',
      origin,
      cookie: [sessionCookie, consentCookie].filter(Boolean).join('; ')
    },
    body: new URLSearchParams({ handle, csrf, decision: 'approve' }).toString()
  });
  assert.equal(consentPost.status, 302);
  const code = new URL(consentPost.headers.get('location') || '').searchParams.get('code');
  assert.ok(code);

  const tokenRes = await fetch(`${oauthBase}/token`, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'authorization_code',
      client_id: clientId,
      code,
      redirect_uri: redirectUri,
      code_verifier: verifier,
      resource
    }).toString()
  });
  assert.equal(tokenRes.status, 200);
  const tokens = await tokenRes.json();
  return {
    clientName,
    clientId,
    resource,
    tokenEndpoint: `${oauthBase}/token`,
    accessToken: tokens.access_token,
    refreshToken: tokens.refresh_token || null,
    expiresAt: Date.now() + 900000
  };
}

async function approveAndDeliverNextOperation({ origin, workspaceId, serverId, connector, deploymentId, cookie, mutate }) {
  for (let i = 0; i < 40; i++) {
    const listRes = await fetch(origin + `/api/v1/workspaces/${workspaceId}/servers/${serverId}/operations`, { headers: { cookie } });
    const items = (await listRes.json()).data?.items || [];
    const pending = items.find((op) => op.state === 'pending');
    if (pending) {
      const dec = await mutate(
        `/api/v1/workspaces/${workspaceId}/servers/${serverId}/operations/${pending.id}/decision`,
        { decision: 'approve', payloadHash: pending.payloadHash },
        'POST',
        pending.revision
      );
      assert.equal(dec.status, 200);
      const pollRes = await fetch(origin + `/api/v1/connectors/${connector.connectorId}/jobs/poll`, {
        method: 'POST',
        headers: { authorization: 'Bearer ' + connector.credential, 'content-type': 'application/json' },
        body: JSON.stringify({ deploymentId })
      });
      assert.equal(pollRes.status, 200);
      const job = (await pollRes.json()).data;
      const executionId = randomUUID();
      const startRes = await fetch(origin + `/api/v1/connectors/${connector.connectorId}/jobs/${job.operationId}/start`, {
        method: 'POST',
        headers: { authorization: 'Bearer ' + connector.credential, 'content-type': 'application/json' },
        body: JSON.stringify({ deploymentId, executionId, payloadHash: job.payloadHash })
      });
      assert.equal(startRes.status, 200);
      const compRes = await fetch(origin + `/api/v1/connectors/${connector.connectorId}/jobs/${job.operationId}/result`, {
        method: 'POST',
        headers: { authorization: 'Bearer ' + connector.credential, 'content-type': 'application/json' },
        body: JSON.stringify({ deploymentId, executionId, outcome: { state: 'succeeded', code: 'RCON_CONFIRMED' } })
      });
      assert.equal(compRes.status, 200);
      return job;
    }
    await new Promise((r) => setTimeout(r, 120));
  }
  throw new Error('Timed out waiting for pending operation');
}

test('DualAiDirector drives real Gói A MCP cues (Sora & Shiro) end-to-end against Local Full-Stack Studio', { timeout: 120000 }, async () => {
  const dataDir = await mkdtemp(join(tmpdir(), 'sune-dual-studio-'));
  const demoDir = await mkdtemp(join(tmpdir(), 'sune-dual-demo-'));
  const studio = await startStudioServer({ port: 0, dataDir, silent: true });
  try {
    const origin = studio.origin;
    const loginRes = await fetch(origin + '/auth/login', { redirect: 'manual' });
    const cookie = readCookie(loginRes.headers, 'sune_session');
    const session = (await (await fetch(origin + '/api/v1/session', { headers: { cookie } })).json()).data;
    const csrf = session.csrfToken;
    const workspaceId = session.workspaces[0].id;

    const mutate = async (path, body, method = 'POST', rev) => {
      const res = await fetch(origin + path, {
        method,
        headers: {
          cookie,
          origin,
          'content-type': 'application/json',
          'x-csrf-token': csrf,
          'idempotency-key': randomUUID(),
          ...(rev !== undefined ? { 'if-match': `"${rev}"` } : {})
        },
        body: JSON.stringify(body)
      });
      return { status: res.status, json: await res.json() };
    };

    const conn = (await mutate(`/api/v1/workspaces/${workspaceId}/connections`, { hostType: 'rcon', mode: 'connector' })).json.data;
    const enrollCode = (await mutate(`/api/v1/workspaces/${workspaceId}/connections/${conn.id}/enrollments`, {}, 'POST', conn.revision)).json.data.code;
    const deploymentId = randomUUID();
    const connector = (await (await fetch(origin + '/api/v1/connectors/enroll', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ code: enrollCode, deploymentId })
    })).json()).data;

    const reportPayload = (seq) => ({
      version: 1,
      sequence: String(seq),
      deploymentId,
      connectionState: 'connected',
      observedAt: new Date().toISOString(),
      writeTools: ['send_message', 'save_world', 'run_command'],
      commandTiers: ['world', 'moderation', 'operator'],
      sample: {
        playersOnline: 3,
        maxPlayers: 20,
        players: ['Thinh', 'Sora', 'Shiro'],
        tps: 19.9,
        mspt: 11.4,
        plugins: ['SkinsRestorer'],
        recentLogs: [{ occurredAt: new Date().toISOString(), type: 'INFO', text: 'Sora and Shiro joined the game' }]
      }
    });
    assert.equal((await fetch(origin + `/api/v1/connectors/${connector.connectorId}/reports`, {
      method: 'POST',
      headers: { authorization: 'Bearer ' + connector.credential, 'content-type': 'application/json' },
      body: JSON.stringify(reportPayload(1))
    })).status, 204);

    const connFresh = (await (await fetch(origin + `/api/v1/workspaces/${workspaceId}/connections/${conn.id}`, { headers: { cookie } })).json()).data;
    const check = (await mutate(`/api/v1/workspaces/${workspaceId}/connections/${conn.id}/checks`, {}, 'POST', connFresh.revision)).json.data;
    const server = (await mutate(`/api/v1/workspaces/${workspaceId}/servers`, { name: 'Dual-AI World', connectionId: conn.id, checkId: check.id })).json.data;
    assert.equal((await fetch(origin + `/api/v1/connectors/${connector.connectorId}/reports`, {
      method: 'POST',
      headers: { authorization: 'Bearer ' + connector.credential, 'content-type': 'application/json' },
      body: JSON.stringify(reportPayload(2))
    })).status, 204);

    const policy = (await (await fetch(origin + `/api/v1/workspaces/${workspaceId}/servers/${server.id}/policies`, { headers: { cookie } })).json()).data;
    await mutate(`/api/v1/workspaces/${workspaceId}/servers/${server.id}/policies`, { messages: 'approval', commands: 'approval', moderate: 'approval' }, 'PATCH', policy.revision);
    const instance = (await mutate(`/api/v1/workspaces/${workspaceId}/mcp-instances`, { serverId: server.id })).json.data;
    await mutate(`/api/v1/mcp-instances/${instance.id}`, { state: 'ready' }, 'PATCH', instance.revision);

    const soraAuth = await authorizeOAuthClient(origin, instance.id, cookie, 'Sora (Builder AI)');
    const shiroAuth = await authorizeOAuthClient(origin, instance.id, cookie, 'Shiro (Steward AI)');
    const grants = (await (await fetch(origin + `/api/v1/workspaces/${workspaceId}/agent-grants`, { headers: { cookie } })).json()).data.items;
    const soraGrant = grants.find((g) => g.clientId === soraAuth.clientId);
    const shiroGrant = grants.find((g) => g.clientId === shiroAuth.clientId);
    const soraPatched = await mutate(`/api/v1/workspaces/${workspaceId}/agent-grants/${soraGrant.id}`, { agentName: 'Sora', allowedTiers: ['world', 'operator'] }, 'PATCH', soraGrant.revision);
    await mutate(`/api/v1/workspaces/${workspaceId}/agent-grants/${shiroGrant.id}`, { agentName: 'Shiro', allowedTiers: ['world'] }, 'PATCH', shiroGrant.revision);

    const sora = new SuneMcpSession(soraAuth);
    const shiro = new SuneMcpSession(shiroAuth);
    await Promise.all([sora.initialize(), shiro.initialize()]);

    const director = new DualAiDirector({ sora, shiro, demoDir, pollIntervalMs: 120, pollMaxAttempts: 50, silent: true });

    const cue1 = await director.cue1InspectAiEyes('Thinh');
    assert.equal(cue1.tps, 19.9);
    assert.equal(cue1.logs.items.length, 1);

    const cue2 = await director.cue2SoraMischief('Thinh');
    assert.equal(cue2.stopCode, 'OPERATION_ARGUMENTS_INVALID');
    assert.equal(cue2.kickCode, 'AGENT_ROLE_RESTRICTED');
    assert.equal(cue2.kickRejected, true);

    const [cue3, dawnJob] = await Promise.all([
      director.cue3DawnAndCamp('Thinh'),
      approveAndDeliverNextOperation({ origin, workspaceId, serverId: server.id, connector, deploymentId, cookie, mutate })
    ]);
    assert.equal(cue3.op.state, 'succeeded');
    assert.equal(dawnJob.actorLabel, 'Sora');

    const [cue5, saveJob] = await Promise.all([
      director.cue5CleanupAndSave('Thinh'),
      approveAndDeliverNextOperation({ origin, workspaceId, serverId: server.id, connector, deploymentId, cookie, mutate })
    ]);
    assert.equal(cue5.op.state, 'succeeded');
    assert.equal(saveJob.actorLabel, 'Shiro');

    await director.cue6TntPrank('Thinh');
    const revoke = await mutate(`/api/v1/workspaces/${workspaceId}/agent-grants/${soraGrant.id}/revoke`, {}, 'POST', soraPatched.json.data.revision);
    assert.equal(revoke.status, 200);

    const cue6 = await director.cue6VerifyRevoke401('Thinh');
    assert.equal(cue6.soraStatus, 401);
    assert.equal(cue6.shiroStatus, 200);
    assert.equal(cue6.shiroTps, 19.9);

    const events = (await readFile(join(demoDir, 'agent-events.jsonl'), 'utf8'))
      .trim()
      .split(/\r?\n/)
      .map((line) => JSON.parse(line).type);
    for (const expected of ['act1_inspect', 'role_blocked', 'act3_dawn_camp', 'act4_cleanup', 'act4_saved', 'act5_tnt_prank', 'act5_revoked_401']) {
      assert.ok(events.includes(expected), `Missing emitted event: ${expected}`);
    }
  } finally {
    await studio.stop();
    await rm(dataDir, { recursive: true, force: true });
    await rm(demoDir, { recursive: true, force: true });
  }
});
