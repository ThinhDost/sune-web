import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { startStudioServer } from '../scripts/dev-studio.js';

function readCookie(headers: Headers, name: string) {
  const list = typeof headers.getSetCookie === 'function' ? headers.getSetCookie() : [];
  for (const item of list) {
    if (item.startsWith(name + '=')) return item.split(';')[0]!;
  }
  return '';
}

async function authorizeOAuthClient(origin: string, instanceId: string, sessionCookie: string, clientName: string) {
  const oauthBase = `${origin}/oauth/${instanceId}`;
  const redirectUri = 'http://127.0.0.1:49999/callback';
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
  assert.equal(regRes.status, 201, `DCR failed for ${clientName}`);
  const { client_id: clientId } = await regRes.json() as { client_id: string };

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
  assert.ok(handle && csrf, 'Consent form missing handle or csrf');
  const consentCookie = (typeof consentGet.headers.getSetCookie === 'function' ? consentGet.headers.getSetCookie() : [])
    .map(c => c.split(';')[0]).join('; ');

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
  const location = consentPost.headers.get('location') || '';
  const code = new URL(location).searchParams.get('code');
  assert.ok(code, 'Authorization code missing from redirect');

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
  const tokens = await tokenRes.json() as { access_token: string };
  return { clientId, accessToken: tokens.access_token };
}

async function mcpCall(endpoint: string, accessToken: string, name: string, args: Record<string, unknown> = {}) {
  const res = await fetch(endpoint, {
    method: 'POST',
    headers: {
      authorization: 'Bearer ' + accessToken,
      'content-type': 'application/json',
      accept: 'application/json, text/event-stream'
    },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } })
  });
  const text = await res.text();
  if (res.status !== 200) return { status: res.status, body: text };
  const line = text.split(/\r?\n/).find(l => l.startsWith('data: '));
  return { status: 200, body: JSON.parse(line ? line.slice(6) : text) };
}

test('Local Full-Stack Studio serves same-origin web, real OAuth 2.1 Dual-AI (Sora & Shiro), roles, actor attribution, 401 revoke, and restart persistence', { timeout: 120000 }, async () => {
  const dataDir = await mkdtemp(join(tmpdir(), 'sune-studio-e2e-'));
  let studio = await startStudioServer({ port: 0, dataDir, silent: true });
  let workspaceId = '';
  let shiroGrantId = '';
  try {
    const origin = studio.origin;

    const indexRes = await fetch(origin + '/');
    assert.equal(indexRes.status, 200);
    assert.match(await indexRes.text(), /Sune/);

    const loginRes = await fetch(origin + '/auth/login', { redirect: 'manual' });
    assert.equal(loginRes.status, 302);
    const cookie = readCookie(loginRes.headers, 'sune_session');
    assert.ok(cookie.startsWith('sune_session='));

    const sessionRes = await fetch(origin + '/api/v1/session', { headers: { cookie } });
    assert.equal(sessionRes.status, 200);
    const session = (await sessionRes.json() as { data: { csrfToken: string; workspaces: { id: string }[] } }).data;
    const csrf = session.csrfToken;
    workspaceId = session.workspaces[0]!.id;

    const mutate = async (path: string, body: unknown, method = 'POST', rev?: number) => {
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
      return { status: res.status, json: await res.json() as { data?: any; error?: any } };
    };

    const conn = (await mutate(`/api/v1/workspaces/${workspaceId}/connections`, { hostType: 'rcon', mode: 'connector' })).json.data;
    const enrollCode = (await mutate(`/api/v1/workspaces/${workspaceId}/connections/${conn.id}/enrollments`, {}, 'POST', conn.revision)).json.data.code;
    const deploymentId = randomUUID();
    const enrolledRes = await fetch(origin + '/api/v1/connectors/enroll', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ code: enrollCode, deploymentId })
    });
    assert.equal(enrolledRes.status, 201);
    const connector = (await enrolledRes.json() as { data: { connectorId: string; credential: string } }).data;

    const reportRes = await fetch(origin + `/api/v1/connectors/${connector.connectorId}/reports`, {
      method: 'POST',
      headers: { authorization: 'Bearer ' + connector.credential, 'content-type': 'application/json' },
      body: JSON.stringify({
        version: 1, sequence: '1', deploymentId, connectionState: 'connected', observedAt: new Date().toISOString(),
        writeTools: ['send_message', 'save_world', 'run_command'], commandTiers: ['world', 'moderation', 'operator'],
        sample: { playersOnline: 1, maxPlayers: 20, players: ['Owner'], tps: 19.9, mspt: 11.8 }
      })
    });
    assert.equal(reportRes.status, 204);

    const connFresh = (await (await fetch(origin + `/api/v1/workspaces/${workspaceId}/connections/${conn.id}`, { headers: { cookie } })).json() as { data: { revision: number } }).data;
    const check = (await mutate(`/api/v1/workspaces/${workspaceId}/connections/${conn.id}/checks`, {}, 'POST', connFresh.revision)).json.data;
    const server = (await mutate(`/api/v1/workspaces/${workspaceId}/servers`, { name: 'Studio Survival', connectionId: conn.id, checkId: check.id })).json.data;
    const report2 = await fetch(origin + `/api/v1/connectors/${connector.connectorId}/reports`, {
      method: 'POST',
      headers: { authorization: 'Bearer ' + connector.credential, 'content-type': 'application/json' },
      body: JSON.stringify({
        version: 1, sequence: '2', deploymentId, connectionState: 'connected', observedAt: new Date().toISOString(),
        writeTools: ['send_message', 'save_world', 'run_command'], commandTiers: ['world', 'moderation', 'operator'],
        sample: { playersOnline: 1, maxPlayers: 20, players: ['Owner'], tps: 19.9, mspt: 11.8 }
      })
    });
    assert.equal(report2.status, 204);
    const policy = (await (await fetch(origin + `/api/v1/workspaces/${workspaceId}/servers/${server.id}/policies`, { headers: { cookie } })).json() as { data: { revision: number } }).data;
    await mutate(`/api/v1/workspaces/${workspaceId}/servers/${server.id}/policies`, { messages: 'approval', commands: 'approval', moderate: 'approval' }, 'PATCH', policy.revision);

    const instance = (await mutate(`/api/v1/workspaces/${workspaceId}/mcp-instances`, { serverId: server.id })).json.data;
    await mutate(`/api/v1/mcp-instances/${instance.id}`, { state: 'ready' }, 'PATCH', instance.revision);

    const sora = await authorizeOAuthClient(origin, instance.id, cookie, 'Sora (Builder AI)');
    const shiro = await authorizeOAuthClient(origin, instance.id, cookie, 'Shiro (Steward AI)');

    const grants = (await (await fetch(origin + `/api/v1/workspaces/${workspaceId}/agent-grants`, { headers: { cookie } })).json() as { data: { items: any[] } }).data.items;
    const soraGrant = grants.find(g => g.clientId === sora.clientId);
    const shiroGrant = grants.find(g => g.clientId === shiro.clientId);
    assert.equal(soraGrant?.agentName, 'Sora (Builder AI)');
    assert.equal(shiroGrant?.agentName, 'Shiro (Steward AI)');
    shiroGrantId = shiroGrant.id;

    const soraPatched = await mutate(`/api/v1/workspaces/${workspaceId}/agent-grants/${soraGrant.id}`, { agentName: 'Sora', allowedTiers: ['world', 'operator'] }, 'PATCH', soraGrant.revision);
    assert.equal(soraPatched.status, 200);
    assert.equal(soraPatched.json.data.role, 'builder');
    const shiroPatched = await mutate(`/api/v1/workspaces/${workspaceId}/agent-grants/${shiroGrant.id}`, { agentName: 'Shiro', allowedTiers: ['world'] }, 'PATCH', shiroGrant.revision);
    assert.equal(shiroPatched.status, 200);
    assert.equal(shiroPatched.json.data.role, 'steward');

    const endpoint = `${origin}/mcp/${instance.id}`;
    const kickAttempt = await mcpCall(endpoint, sora.accessToken, 'run_command', { requestId: randomUUID(), command: '/kick Griefer01 spam' });
    assert.equal(kickAttempt.status, 200);
    assert.equal(kickAttempt.body.result.isError, true);
    assert.match(kickAttempt.body.result.content[0].text, /AGENT_ROLE_RESTRICTED/);

    const stopAttempt = await mcpCall(endpoint, sora.accessToken, 'run_command', { requestId: randomUUID(), command: '/stop' });
    assert.equal(stopAttempt.status, 200);
    assert.equal(stopAttempt.body.result.isError, true);
    assert.match(stopAttempt.body.result.content[0].text, /OPERATION_ARGUMENTS_INVALID/);

    const nightProposal = await mcpCall(endpoint, sora.accessToken, 'run_command', { requestId: randomUUID(), command: '/time set night' });
    assert.equal(nightProposal.status, 200);
    const op = JSON.parse(nightProposal.body.result.content[0].text);
    assert.equal(op.state, 'pending');
    assert.equal(op.actorLabel, 'Sora');

    const approve = await mutate(`/api/v1/workspaces/${workspaceId}/servers/${server.id}/operations/${op.id}/decision`, { decision: 'approve', payloadHash: op.payloadHash }, 'POST', op.revision);
    assert.equal(approve.status, 200);

    const pollRes = await fetch(origin + `/api/v1/connectors/${connector.connectorId}/jobs/poll`, {
      method: 'POST',
      headers: { authorization: 'Bearer ' + connector.credential, 'content-type': 'application/json' },
      body: JSON.stringify({ deploymentId })
    });
    assert.equal(pollRes.status, 200);
    const job = (await pollRes.json() as { data: { operationId: string; actorLabel?: string } }).data;
    assert.equal(job.operationId, op.id);
    assert.equal(job.actorLabel, 'Sora');

    const revokeRes = await mutate(`/api/v1/workspaces/${workspaceId}/agent-grants/${soraGrant.id}/revoke`, {}, 'POST', soraPatched.json.data.revision);
    assert.equal(revokeRes.status, 200);
    const soraDenied = await mcpCall(endpoint, sora.accessToken, 'get_server_status');
    assert.equal(soraDenied.status, 401);
    const shiroOk = await mcpCall(endpoint, shiro.accessToken, 'get_server_status');
    assert.equal(shiroOk.status, 200);
    assert.match(shiroOk.body.result.content[0].text, /"tps":19\.9/);
  } finally {
    await studio.stop();
  }

  studio = await startStudioServer({ port: 0, dataDir, silent: true });
  try {
    const loginRes = await fetch(studio.origin + '/auth/login', { redirect: 'manual' });
    const cookie = readCookie(loginRes.headers, 'sune_session');
    const grants = (await (await fetch(studio.origin + `/api/v1/workspaces/${workspaceId}/agent-grants`, { headers: { cookie } })).json() as { data: { items: any[] } }).data.items;
    const persistedShiro = grants.find(g => g.id === shiroGrantId);
    assert.equal(persistedShiro?.agentName, 'Shiro');
    assert.equal(persistedShiro?.role, 'steward');
  } finally {
    await studio.stop();
    await rm(dataDir, { recursive: true, force: true });
  }
});
