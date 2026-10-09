import { before, after, test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createServer } from 'node:net';
import { randomBytes } from 'node:crypto';
import type pg from 'pg';
import { LocalPostgres } from '../scripts/local-postgres.js';
import { readConfig, type Config } from '../src/config.js';
import { createPool, transaction } from '../src/db.js';
import { migrate } from '../src/migrate.js';
import { buildApp } from '../src/app.js';
import { discordIssuer, discordIdentity, type AuthFetch } from '../src/discord.js';
import { finishSignIn, issueSession, resolveIdentity } from '../src/sessions.js';
import { hash, token, seal, unseal } from '../src/security.js';

const clientId = '1558007339959848970', clientSecret = 'test-discord-client-secret';
const accessToken = 'test-discord-access-token', refreshToken = 'test-discord-refresh-token';
let cluster: LocalPostgres, pool: pg.Pool, config: Config;
let nextId = 2000000000000000000n;
const newSubject = () => (++nextId).toString();
const flowCookieName = '__Host-sune_discord', sessionCookieName = '__Host-sune_session';
type App = Awaited<ReturnType<typeof buildApp>>;
const json = (value: unknown, status = 200) => Response.json(value, { status });
const validTokens = { access_token: accessToken, refresh_token: refreshToken, token_type: 'Bearer', scope: 'identify', expires_in: 3600 };

before(async () => {
  const socket = createServer(); await new Promise<void>(done => socket.listen(0, '127.0.0.1', done));
  const address = socket.address(); if (!address || typeof address === 'string') throw new Error('No local port');
  await new Promise<void>((done, reject) => socket.close(error => error ? reject(error) : done()));
  const password = randomBytes(24).toString('hex'), databaseDir = await mkdtemp(join(tmpdir(), 'sune-discord-test-pg-'));
  cluster = new LocalPostgres({ databaseDir, port: address.port, user: 'sune_discord_test', password, persistent: true, createPostgresUser: false,
    authMethod: 'scram-sha-256', postgresFlags: ['-h', '127.0.0.1'], initdbFlags: ['--encoding=UTF8', '--locale=C'], onLog: () => {}, onError: () => {} });
  await cluster.initialise(); await cluster.start(); await cluster.createDatabase('sune_discord_test');
  config = readConfig({ NODE_ENV: 'test', PUBLIC_ORIGIN: 'https://sune.example', DATABASE_URL: `postgresql://sune_discord_test:${password}@127.0.0.1:${address.port}/sune_discord_test`,
    DISCORD_CLIENT_ID: clientId, DISCORD_CLIENT_SECRET: clientSecret });
  pool = createPool(config); pool.on('error', () => {}); await migrate(pool);
}, { timeout: 120000 });
after(async () => { if (pool) await pool.end(); if (cluster) await cluster.stop(); });

function mockDiscord(settings: { subject?: string; tokens?: () => Response; user?: () => Response; fail?: boolean } = {}) {
  const subject = settings.subject ?? newSubject(), calls: { url: string; init: RequestInit }[] = [];
  const transport: AuthFetch = async (url, init) => {
    calls.push({ url, init });
    assert.equal(init.redirect, 'error'); assert.equal(init.cache, 'no-store'); assert.ok(init.signal);
    if (settings.fail) throw new Error(clientSecret + ' ' + accessToken);
    const headers = new Headers(init.headers);
    if (url === discordIssuer + '/api/v10/oauth2/token') {
      assert.equal(init.method, 'POST');
      const authorization = headers.get('authorization')!; assert.match(authorization, /^Basic /);
      const credentials = Buffer.from(authorization.slice(6), 'base64').toString('utf8').split(':');
      assert.equal(decodeURIComponent(credentials[0]!.replace(/\+/g, ' ')), clientId);
      assert.equal(decodeURIComponent(credentials[1]!.replace(/\+/g, ' ')), clientSecret);
      assert.equal(headers.get('content-type'), 'application/x-www-form-urlencoded;charset=UTF-8');
      const form = new URLSearchParams(String(init.body));
      assert.equal(form.get('grant_type'), 'authorization_code'); assert.equal(form.get('redirect_uri'), config.origin + '/auth/callback');
      assert.equal(form.get('code'), 'test-code');
      return settings.tokens ? settings.tokens() : json(validTokens);
    }
    assert.equal(url, discordIssuer + '/api/v10/users/@me'); assert.equal(init.method, 'GET');
    assert.equal(headers.get('authorization'), 'Bearer ' + accessToken);
    return settings.user ? settings.user() : json({ id: subject, username: 'member', global_name: 'Thành viên Sune', email: 'ignored@example.test', role: 'owner' });
  };
  return { subject, calls, transport };
}
async function start(app: App, extraHeaders: Record<string, string> = {}) {
  const response = await app.inject({ url: '/auth/login?returnTo=%2Fapi%2Fv1%2Fsession', headers: extraHeaders });
  assert.equal(response.statusCode, 302);
  assert.equal(response.body, '');
  const location = new URL(String(response.headers.location)), state = location.searchParams.get('state')!;
  const flowCookie = response.cookies.find(cookie => cookie.name === flowCookieName)!;
  assert.ok(flowCookie); return { response, location, state, cookie: flowCookieName + '=' + flowCookie.value };
}
const callback = (app: App, flow: { state: string; cookie: string }, query = 'code=test-code', extraCookie = '') =>
  app.inject({ url: '/auth/callback?state=' + flow.state + '&' + query, headers: { cookie: flow.cookie + (extraCookie ? '; ' + extraCookie : '') } });
async function counts() {
  return (await pool.query('SELECT (SELECT count(*)::int FROM users) AS users,(SELECT count(*)::int FROM identities) AS identities,(SELECT count(*)::int FROM sessions) AS sessions')).rows[0];
}

test('Discord configuration is explicit, complete, mutually exclusive and requires a production flow key', () => {
  const base = { NODE_ENV: 'test', DATABASE_URL: 'postgresql://unused@127.0.0.1/unused' };
  assert.throws(() => readConfig({ ...base, DISCORD_CLIENT_ID: clientId }), /Both Discord/);
  assert.throws(() => readConfig({ ...base, DISCORD_CLIENT_ID: 'not-a-snowflake', DISCORD_CLIENT_SECRET: clientSecret }), /Invalid Discord/);
  assert.throws(() => readConfig({ ...base, DISCORD_CLIENT_ID: clientId, DISCORD_CLIENT_SECRET: clientSecret,
    OIDC_ISSUER: 'https://issuer.example', OIDC_CLIENT_ID: 'oidc-client', OIDC_CLIENT_SECRET: 'oidc-secret' }), /not both/);
  assert.throws(() => readConfig({ ...base, NODE_ENV: 'production', PUBLIC_ORIGIN: 'https://sune.example', CURSOR_SIGNING_KEY: randomBytes(32).toString('base64'),
    DISCORD_CLIENT_ID: clientId, DISCORD_CLIENT_SECRET: clientSecret }), /OIDC_FLOW_KEY/);
});

test('Discord start requests only identify, pins the canonical callback and stores only hashes/encrypted flow', async () => {
  const mock = mockDiscord(), app = await buildApp(pool, config, { rateLimits: false, authFetch: mock.transport });
  try {
    assert.deepEqual((await app.inject('/auth/providers')).json().data.providers, [{ id: 'discord', loginUrl: '/auth/login' }]);
    const flow = await start(app, { host: 'evil.invalid', 'x-forwarded-host': 'evil.invalid', 'x-forwarded-proto': 'http' });
    assert.equal(flow.location.origin, discordIssuer); assert.equal(flow.location.pathname, '/oauth2/authorize');
    assert.equal(flow.location.searchParams.get('client_id'), clientId); assert.equal(flow.location.searchParams.get('scope'), 'identify');
    assert.equal(flow.location.searchParams.get('response_type'), 'code'); assert.equal(flow.location.searchParams.get('redirect_uri'), config.origin + '/auth/callback');
    assert.ok(!flow.location.href.includes(clientSecret)); assert.match(String(flow.response.headers['set-cookie']), /HttpOnly; Secure; SameSite=Lax/);
    assert.match(String(flow.response.headers['set-cookie']), /Max-Age=300/); assert.equal(flow.response.headers['cache-control'], 'no-store');
    const stored = (await pool.query('SELECT * FROM oidc_flows WHERE state_hash=$1', [hash(flow.state)])).rows[0];
    assert.equal(stored.browser_hash, hash(flow.cookie.split('=')[1]!));
    assert.ok(!JSON.stringify(stored).includes(flow.state)); assert.ok(!JSON.stringify(stored).includes(clientSecret));
    assert.deepEqual(unseal(stored.encrypted_payload, config.flowKey), { provider: 'discord', clientId, redirectUri: config.origin + '/auth/callback', returnTo: '/api/v1/session' });
    assert.equal(mock.calls.length, 0);
    assert.equal((await app.inject('/auth/login?returnTo=https%3A%2F%2Fevil.invalid')).statusCode, 400);
  } finally { await app.close(); }
});

test('Discord callback establishes a real scoped Sune session, stores no provider tokens, and logout revokes it', async () => {
  const mock = mockDiscord(), app = await buildApp(pool, config, { rateLimits: false, authFetch: mock.transport });
  try {
    const flow = await start(app), response = await callback(app, flow);
    assert.equal(response.statusCode, 303); assert.equal(response.headers.location, config.origin + '/api/v1/session'); assert.equal(response.body, '');
    const spec = app.swagger() as any;
    assert.equal(spec.paths['/auth/login'].get.responses['302'].headers.Location.schema.format, 'uri');
    assert.equal(spec.paths['/auth/callback'].get.responses['303'].content, undefined);
    const session = response.cookies.find(cookie => cookie.name === sessionCookieName)!;
    assert.ok(session); assert.match(String(response.headers['set-cookie']), /HttpOnly; Secure; SameSite=Lax/);
    const cookie = sessionCookieName + '=' + session.value;
    const signedIn = await app.inject({ url: '/api/v1/session', headers: { cookie } });
    assert.equal(signedIn.statusCode, 200); assert.equal(signedIn.json().data.user.displayName, 'Thành viên Sune');
    assert.deepEqual(signedIn.json().data.workspaces, []); assert.equal((await app.inject({ method: 'POST', url: '/auth/dev-login', payload: {} })).statusCode, 404);
    const identity = (await pool.query('SELECT * FROM identities WHERE issuer=$1 AND subject=$2', [discordIssuer, mock.subject])).rows[0];
    assert.equal(identity.user_id, signedIn.json().data.user.id);
    const stored = (await pool.query('SELECT * FROM sessions WHERE user_id=$1', [identity.user_id])).rows;
    assert.equal(stored[0].token_hash, hash(session.value));
    assert.ok(!JSON.stringify(stored).includes(session.value)); assert.ok(!JSON.stringify(stored).includes(accessToken)); assert.ok(!JSON.stringify(stored).includes(refreshToken));
    const csrfToken = signedIn.json().data.csrfToken;
    const denied = await app.inject({ method: 'POST', url: '/api/v1/workspaces', headers: { cookie, origin: config.origin, 'idempotency-key': 'discord-no-csrf' }, payload: { name: 'Denied' } });
    assert.equal(denied.statusCode, 403);
    const created = await app.inject({ method: 'POST', url: '/api/v1/workspaces', headers: { cookie, origin: config.origin, 'x-csrf-token': csrfToken, 'idempotency-key': 'discord-workspace' }, payload: { name: 'My Discord workspace' } });
    assert.equal(created.statusCode, 201);
    assert.equal((await app.inject({ method: 'POST', url: '/api/v1/session/logout', headers: { cookie, origin: config.origin, 'x-csrf-token': csrfToken }, payload: {} })).statusCode, 204);
    assert.equal((await app.inject({ url: '/api/v1/session', headers: { cookie } })).statusCode, 401);
    assert.equal((await callback(app, flow)).statusCode, 400); assert.equal(mock.calls.length, 2);
  } finally { await app.close(); }
});

test('State/browser mismatch, duplicate parameters, missing cookie and expiry never contact Discord', async () => {
  const mock = mockDiscord(), app = await buildApp(pool, config, { rateLimits: false, authFetch: mock.transport });
  try {
    const flow = await start(app), before = await counts();
    assert.equal((await callback(app, { ...flow, state: token() })).statusCode, 400);
    assert.equal((await callback(app, { ...flow, cookie: flowCookieName + '=' + token() })).statusCode, 400);
    assert.equal((await app.inject('/auth/callback?state=' + flow.state + '&code=test-code')).statusCode, 400);
    assert.equal((await callback(app, flow, 'code=test-code&state=' + flow.state)).statusCode, 400);
    assert.equal((await callback(app, flow, 'code=test-code&code=another')).statusCode, 400);
    assert.equal((await pool.query('SELECT count(*)::int AS n FROM oidc_flows WHERE state_hash=$1', [hash(flow.state)])).rows[0].n, 1);
    await pool.query("UPDATE oidc_flows SET expires_at=now()-interval '1 second' WHERE state_hash=$1", [hash(flow.state)]);
    assert.equal((await callback(app, flow)).statusCode, 400); assert.equal(mock.calls.length, 0); assert.deepEqual(await counts(), before);
  } finally { await app.close(); }
});

test('Cancelled or mixed error/code callbacks consume the flow once without authenticating', async () => {
  const mock = mockDiscord(), app = await buildApp(pool, config, { rateLimits: false, authFetch: mock.transport });
  try {
    const before = await counts(), flow = await start(app);
    const denied = await callback(app, flow, 'error=access_denied&error_description=' + clientSecret);
    assert.equal(denied.statusCode, 400); assert.equal(denied.json().error.code, 'AUTH_CANCELLED'); assert.ok(!denied.body.includes(clientSecret));
    assert.equal((await callback(app, flow)).statusCode, 400);
    assert.equal((await callback(app, await start(app), 'error=access_denied&code=test-code')).statusCode, 400);
    assert.equal(mock.calls.length, 0); assert.deepEqual(await counts(), before);
  } finally { await app.close(); }
});

test('Tampered flow, wrong provider/client/callback and foreign issuer are rejected without a session', async () => {
  const mock = mockDiscord(), app = await buildApp(pool, config, { rateLimits: false, authFetch: mock.transport });
  try {
    const before = await counts();
    for (const payload of [ { provider: 'oidc', clientId, redirectUri: config.origin + '/auth/callback', returnTo: '/' },
      { provider: 'discord', clientId: '1999999999999999999', redirectUri: config.origin + '/auth/callback', returnTo: '/' },
      { provider: 'discord', clientId, redirectUri: 'https://evil.invalid/auth/callback', returnTo: '/' },
      { provider: 'discord', clientId, redirectUri: config.origin + '/auth/callback', returnTo: 'https://evil.invalid' } ]) {
      const flow = await start(app);
      await pool.query('UPDATE oidc_flows SET encrypted_payload=$1 WHERE state_hash=$2', [seal(payload, config.flowKey), hash(flow.state)]);
      assert.equal((await callback(app, flow)).statusCode, 400);
    }
    const tampered = await start(app);
    await pool.query("UPDATE oidc_flows SET encrypted_payload='corrupt' WHERE state_hash=$1", [hash(tampered.state)]);
    assert.equal((await callback(app, tampered)).statusCode, 400);
    assert.equal((await callback(app, await start(app), 'code=test-code&iss=https%3A%2F%2Fevil.invalid')).statusCode, 400);
    assert.equal(mock.calls.length, 0); assert.deepEqual(await counts(), before);
  } finally { await app.close(); }
});

test('Concurrent callbacks for the same flow exchange the code only once', async () => {
  const mock = mockDiscord(), app = await buildApp(pool, config, { rateLimits: false, authFetch: mock.transport });
  try {
    const flow = await start(app), responses = await Promise.all([callback(app, flow), callback(app, flow)]);
    assert.deepEqual(responses.map(response => response.statusCode).sort(), [303, 400]); assert.equal(mock.calls.length, 2);
    assert.equal((await pool.query('SELECT count(*)::int AS n FROM identities WHERE issuer=$1 AND subject=$2', [discordIssuer, mock.subject])).rows[0].n, 1);
  } finally { await app.close(); }
});

test('Repeat Discord login reuses stable ID despite a changed name and rotates the previous Sune session', async () => {
  const subject = newSubject(); let profileRead = 0;
  const mock = mockDiscord({ subject, user: () => json({ id: subject, username: profileRead++ === 0 ? 'original-name' : 'changed-name', global_name: null }) });
  const app = await buildApp(pool, config, { rateLimits: false, authFetch: mock.transport });
  try {
    const first = await callback(app, await start(app)), old = first.cookies.find(cookie => cookie.name === sessionCookieName)!;
    const previous = sessionCookieName + '=' + old.value;
    const firstUser = (await app.inject({ url: '/api/v1/session', headers: { cookie: previous } })).json().data.user.id;
    const second = await callback(app, await start(app), 'code=test-code', previous);
    assert.equal(second.statusCode, 303); assert.equal((await app.inject({ url: '/api/v1/session', headers: { cookie: previous } })).statusCode, 401);
    const fresh = second.cookies.find(cookie => cookie.name === sessionCookieName)!; assert.notEqual(fresh.value, old.value);
    assert.equal((await app.inject({ url: '/api/v1/session', headers: { cookie: sessionCookieName + '=' + fresh.value } })).json().data.user.id, firstUser);
    assert.equal((await pool.query('SELECT count(*)::int AS n FROM identities WHERE issuer=$1 AND subject=$2', [discordIssuer, subject])).rows[0].n, 1);
  } finally { await app.close(); }
});

test('Provider network/HTTP failure is bounded, safe, consumed and never produces a session', async () => {
  for (const { settings, status } of [{ settings: { fail: true }, status: 503 }, { settings: { tokens: () => json({ error: clientSecret }, 503) }, status: 503 }, { settings: { tokens: () => json({ error: accessToken }, 400) }, status: 400 }]) {
    const mock = mockDiscord(settings), logs: string[] = [], app = await buildApp(pool, config, { logging: true, rateLimits: false, authFetch: mock.transport, logStream: { write: chunk => { logs.push(chunk); } } });
    try {
      const before = await counts(), flow = await start(app), response = await callback(app, flow);
      assert.equal(response.statusCode, status);
      assert.ok(!response.cookies.some(cookie => cookie.name === sessionCookieName)); assert.equal((await callback(app, flow)).statusCode, 400);
      const output = response.body + logs.join(''); for (const value of [clientSecret, accessToken, refreshToken, 'test-code', flow.state]) assert.ok(!output.includes(value));
      assert.deepEqual(await counts(), before);
    } finally { await app.close(); }
  }
});

test('Invalid JSON, excessive response size, redirects and invalid scope fail without token/user persistence', async () => {
  const cases = [
    { tokens: () => new Response('{bad', { headers: { 'content-type': 'application/json' } }), status: 400 },
    { tokens: () => new Response('x'.repeat(17000), { headers: { 'content-type': 'application/json' } }), status: 503 },
    { tokens: () => new Response(null, { status: 302, headers: { location: 'https://evil.invalid' } }), status: 503 },
    { tokens: () => json({ ...validTokens, scope: 'identify email' }), status: 400 },
    { tokens: () => json({ ...validTokens, token_type: 'not-bearer' }), status: 400 },
    { user: () => json({ id: 123, username: 'member' }), status: 400 },
    { user: () => json({ id: newSubject(), username: 'member', bot: true }), status: 400 },
    { user: () => new Response('unexpected html', { headers: { 'content-type': 'text/html' } }), status: 503 }
  ];
  for (const settings of cases) {
    const mock = mockDiscord(settings), app = await buildApp(pool, config, { rateLimits: false, authFetch: mock.transport });
    try {
      const before = await counts(), response = await callback(app, await start(app));
      assert.equal(response.statusCode, settings.status, response.body); assert.deepEqual(await counts(), before);
      assert.ok(!response.cookies.some(cookie => cookie.name === sessionCookieName));
    } finally { await app.close(); }
  }
});

test('Discord identity ignores email/roles and keeps snowflakes as strings, names as bounded untrusted display data', () => {
  const subject = newSubject(), mapped = discordIdentity({ id: subject, username: 'same name', global_name: '\u0000  Tên mới  ', email: 'same@example.test', role: 'owner' });
  assert.deepEqual(mapped, { issuer: discordIssuer, subject, displayName: 'Tên mới' });
  assert.notEqual(discordIdentity({ id: newSubject(), username: 'same name' }).subject, subject);
  assert.equal(Array.from(discordIdentity({ id: subject, username: 'name', global_name: '🌟'.repeat(150) }).displayName).length, 100);
  assert.throws(() => discordIdentity({ id: '18446744073709551616', username: 'overflow' }));
});

test('Failed session rotation rolls back the new identity/session and keeps the old session active', async () => {
  const oldUser = await transaction(pool, client => resolveIdentity(client, 'urn:sune:test', newSubject(), 'Existing member'));
  const raw = await issueSession(pool, oldUser), before = await counts(), subject = newSubject();
  const failingPool = { connect: async () => {
    const client = await pool.connect();
    return { query: (sql: string, values?: unknown[]) => {
      if (sql.startsWith('UPDATE sessions SET revoked_at')) return Promise.reject(new Error('simulate database failure'));
      return client.query(sql, values);
    }, release: () => client.release() };
  } } as unknown as pg.Pool;
  await assert.rejects(finishSignIn(failingPool, { issuer: discordIssuer, subject, displayName: 'Rollback member' }, raw), /simulate database failure/);
  assert.deepEqual(await counts(), before);
  assert.equal((await pool.query('SELECT revoked_at FROM sessions WHERE token_hash=$1', [hash(raw)])).rows[0].revoked_at, null);
});

test('Discord auth rate limits apply before creating more flows', async () => {
  const mock = mockDiscord(), app = await buildApp(pool, config, { authFetch: mock.transport });
  try {
    for (let index = 0; index < 10; index++) assert.equal((await app.inject('/auth/login')).statusCode, 302);
    assert.equal((await app.inject('/auth/login')).statusCode, 429); assert.equal(mock.calls.length, 0);
  } finally { await app.close(); }
});
