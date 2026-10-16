import { before, after, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { createServer } from 'node:net';
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type pg from 'pg';
import { LocalPostgres } from '../scripts/local-postgres.js';
import { createPool } from '../src/db.js';
import { readConfig } from '../src/config.js';
import { migrate } from '../src/migrate.js';
import { seedFixtures, fixtureIds as ids } from '../src/fixtures.js';
import { grantRuntimePrivileges } from '../src/runtime-privileges.js';
import { acquireCapacity, CapacityError, CAPACITY_LIMITS, CAPACITY_LEASE_SECONDS, type CapacityLease } from '../src/capacity.js';

let cluster: LocalPostgres, pool: pg.Pool, runtime: pg.Pool;
const apiA = { kind: 'api' as const, workspaceId: ids.workspaceA }, apiB = { kind: 'api' as const, workspaceId: ids.workspaceB };
const mcpA = { kind: 'mcp' as const, workspaceId: ids.workspaceA, instanceId: ids.instanceA };
const mcpB = { kind: 'mcp' as const, workspaceId: ids.workspaceB, instanceId: ids.instanceB };
before(async () => {
  const socket = createServer(); await new Promise<void>(done => socket.listen(0, '127.0.0.1', done));
  const port = (socket.address() as { port: number }).port; await new Promise<void>(done => socket.close(() => done()));
  const password = randomBytes(24).toString('hex');
  cluster = new LocalPostgres({ databaseDir: await mkdtemp(join(tmpdir(), 'sune-capacity-')), port, user: 'sune_test', password,
    persistent: true, createPostgresUser: false, authMethod: 'scram-sha-256', postgresFlags: ['-h', '127.0.0.1'],
    initdbFlags: ['--encoding=UTF8', '--locale=C'], onLog: () => {}, onError: () => {} });
  await cluster.initialise(); await cluster.start(); await cluster.createDatabase('sune_capacity');
  const config = readConfig({ NODE_ENV: 'test', DATABASE_URL: `postgresql://sune_test:${password}@127.0.0.1:${port}/sune_capacity`, ALLOW_FIXTURES: 'true' });
  pool = createPool(config); await migrate(pool); await seedFixtures(pool, config);
  const client = await pool.connect(), runtimePassword = randomBytes(24).toString('hex');
  try {
    await client.query(`CREATE ROLE sune_runtime LOGIN PASSWORD '${runtimePassword}'`);
    await client.query('REVOKE CREATE ON SCHEMA public FROM PUBLIC'); await grantRuntimePrivileges(client);
  } finally { client.release(); }
  runtime = createPool({ ...config, databaseUrl: `postgresql://sune_runtime:${runtimePassword}@127.0.0.1:${port}/sune_capacity` });
}, { timeout: 120000 });
after(async () => { await runtime?.end(); await pool?.end(); await cluster?.stop(); });
beforeEach(async () => { await pool.query('TRUNCATE capacity_leases,capacity_counters'); });
const release = (leases: CapacityLease[]) => Promise.all(leases.map(lease => lease.release()));
const denied = (reason: CapacityError['reason'], scope: CapacityError['scope']) => (error: unknown) => {
  assert.ok(error instanceof CapacityError); assert.equal(error.reason, reason); assert.equal(error.scope, scope);
  assert.equal(error.status, reason === 'unavailable' ? 503 : 429); assert.ok(Number.isSafeInteger(error.retryAfter));
  assert.ok(error.retryAfter >= 1 && error.retryAfter <= CAPACITY_LEASE_SECONDS); return true;
};
async function counters(kind: string) {
  return (await pool.query('SELECT scope_key,used FROM capacity_counters WHERE kind=$1 ORDER BY scope_key', [kind])).rows;
}
test('Concurrent MCP admissions atomically enforce instance quota across pools and preserve another tenant capacity', async () => {
  const outcomes = await Promise.allSettled(Array.from({ length: 12 }, () => acquireCapacity(runtime, mcpA)));
  const accepted = outcomes.filter((r): r is PromiseFulfilledResult<CapacityLease> => r.status === 'fulfilled').map(r => r.value);
  const rejected = outcomes.filter((r): r is PromiseRejectedResult => r.status === 'rejected');
  assert.equal(accepted.length, CAPACITY_LIMITS.mcp.instance.concurrent); assert.equal(rejected.length, 8);
  rejected.forEach(r => denied('concurrency', 'instance')(r.reason));
  assert.deepEqual((await counters('mcp')).map(row => row.used), [4, 4, 4]);
  const other = await Promise.all(Array.from({ length: 4 }, () => acquireCapacity(pool, mcpB)));
  assert.equal((await pool.query("SELECT used FROM capacity_counters WHERE kind='mcp' AND scope_key='global'")).rows[0].used, 8);
  await release([...accepted, ...other]); assert.equal((await pool.query('SELECT count(*)::int n FROM capacity_leases')).rows[0].n, 0);
});
test('Workspace concurrency is shared by clients, rejects only its tenant, and global concurrency covers tenants', async () => {
  const held = await Promise.all(Array.from({ length: CAPACITY_LIMITS.api.workspace.concurrent }, () => acquireCapacity(runtime, apiA)));
  await assert.rejects(acquireCapacity(pool, apiA), denied('concurrency', 'workspace'));
  const other = await acquireCapacity(runtime, apiB); await release([...held, other]);
  // Fill only the fixed global scope; a tenant cannot get a separate global bucket.
  await pool.query(`INSERT INTO capacity_leases(id,kind,scope_key,expires_at)
    SELECT gen_random_uuid(),'api','global',clock_timestamp()+interval '1 minute' FROM generate_series(1,$1)`, [CAPACITY_LIMITS.api.global.concurrent]);
  const before = await counters('api');
  await assert.rejects(acquireCapacity(runtime, apiB), denied('concurrency', 'global'));
  assert.deepEqual(await counters('api'), before);
});
test('Rate denials roll back every scope and do not spend another quota or allocate instance rows', async () => {
  const first = await acquireCapacity(runtime, mcpA); await first.release();
  await pool.query("UPDATE capacity_counters SET used=$1 WHERE kind='mcp' AND scope_key=$2", [CAPACITY_LIMITS.mcp.workspace.requests, 'workspace:' + ids.workspaceA]);
  const before = await counters('mcp');
  await assert.rejects(acquireCapacity(runtime, mcpA), denied('rate', 'workspace')); assert.deepEqual(await counters('mcp'), before);
  assert.equal((await pool.query('SELECT count(*)::int n FROM capacity_leases')).rows[0].n, 0);
  const other = await acquireCapacity(runtime, mcpB); await other.release();
  await pool.query("UPDATE capacity_counters SET used=$1 WHERE kind='mcp' AND scope_key='global'", [CAPACITY_LIMITS.mcp.global.requests]);
  const full = await counters('mcp'); await assert.rejects(acquireCapacity(runtime, mcpB), denied('rate', 'global'));
  assert.deepEqual(await counters('mcp'), full);
});
test('Release is idempotent, concurrent and replay safe without refunding request rate', async () => {
  const a = await acquireCapacity(runtime, apiA), b = await acquireCapacity(runtime, apiA);
  await Promise.all([a.release(), a.release()]); await a.release();
  assert.equal((await pool.query('SELECT count(DISTINCT id)::int n FROM capacity_leases')).rows[0].n, 1);
  assert.deepEqual((await counters('api')).map(row => row.used), [2, 2]);
  await b.release(); assert.equal((await pool.query('SELECT count(*)::int n FROM capacity_leases')).rows[0].n, 0);
});
test('Expired crash leases and windows are reclaimed with bounded storage, and stale release cannot delete new work', async () => {
  const old = await acquireCapacity(runtime, mcpA);
  await pool.query("UPDATE capacity_leases SET expires_at=clock_timestamp()-interval '1 second'");
  await pool.query("UPDATE capacity_counters SET used=100000,window_start=clock_timestamp()-interval '61 seconds'");
  const next = await acquireCapacity(runtime, mcpA); await old.release();
  assert.equal((await pool.query('SELECT count(DISTINCT id)::int n FROM capacity_leases')).rows[0].n, 1);
  assert.deepEqual((await counters('mcp')).map(row => row.used), [1, 1, 1]); await next.release();
  for (let index = 0; index < 20; index++) await (await acquireCapacity(runtime, mcpA)).release();
  assert.equal((await pool.query('SELECT count(*)::int n FROM capacity_counters')).rows[0].n, 3);
  assert.equal((await pool.query('SELECT count(*)::int n FROM capacity_leases')).rows[0].n, 0);
});
test('Admission reads database time after waiting on a row lock rather than frozen transaction time', async () => {
  await (await acquireCapacity(runtime, { kind: 'api' })).release();
  const blocker = await pool.connect(); let pending: Promise<CapacityLease> | undefined;
  try {
    await blocker.query('BEGIN'); await blocker.query("SELECT scope_key FROM capacity_counters WHERE kind='api' FOR UPDATE");
    await blocker.query("UPDATE capacity_counters SET used=$1,window_start=clock_timestamp()-interval '59.8 seconds' WHERE kind='api'", [CAPACITY_LIMITS.api.global.requests]);
    pending = acquireCapacity(runtime, { kind: 'api' });
    await new Promise(done => setTimeout(done, 350)); await blocker.query('COMMIT');
    const lease = await pending; await lease.release();
    assert.equal((await counters('api'))[0].used, 1);
  } finally { await blocker.query('ROLLBACK'); blocker.release(); await pending?.catch(() => {}); }
});
test('Malformed/unregistered/cross-tenant scope IDs cannot create anonymous counter storage', async () => {
  await assert.rejects(acquireCapacity(runtime, { kind: 'mcp', instanceId: ids.instanceA }), /authenticated scope/);
  await assert.rejects(acquireCapacity(runtime, { kind: 'api', workspaceId: 'arbitrary-untrusted-name' }), /authenticated scope/);
  await assert.rejects(acquireCapacity(runtime, { kind: 'api', workspaceId: randomUUID() }), denied('unavailable', 'global'));
  await assert.rejects(acquireCapacity(runtime, { ...mcpA, instanceId: ids.instanceB }), denied('unavailable', 'global'));
  assert.equal((await pool.query('SELECT count(*)::int n FROM capacity_counters')).rows[0].n, 0);
});
test('Storage stays kind-specific and runtime may admit/release but cannot change scope bindings or drop counters', async () => {
  const a = await acquireCapacity(runtime, apiA), connector = await acquireCapacity(runtime, { kind: 'connector', workspaceId: ids.workspaceA });
  assert.deepEqual((await counters('api')).map(row => row.used), [1, 1]); assert.deepEqual((await counters('connector')).map(row => row.used), [1, 1]);
  await assert.rejects(runtime.query("UPDATE capacity_counters SET workspace_id=$1", [ids.workspaceB]), /permission denied/);
  await assert.rejects(runtime.query("DELETE FROM capacity_counters"), /permission denied/); await release([a, connector]);
});
test('Database admission failure is closed and release can retry after failure without losing its lease identity', async () => {
  const unavailable = { connect: async () => { throw new Error('private connection diagnostic'); } } as unknown as pg.Pool;
  await assert.rejects(acquireCapacity(unavailable, apiA), error => {
    denied('unavailable', 'global')(error); assert.ok(!(error as Error).message.includes('private')); return true;
  });
  let failRelease = true;
  const wrapped = { connect: pool.connect.bind(pool), query: (...args: unknown[]) => {
    if (failRelease) { failRelease = false; return Promise.reject(new Error('private release diagnostic')); }
    return (pool.query as (...input: unknown[]) => unknown)(...args);
  } } as unknown as pg.Pool;
  const lease = await acquireCapacity(wrapped, apiA);
  await assert.rejects(lease.release(), denied('unavailable', 'global'));
  assert.equal((await pool.query('SELECT count(DISTINCT id)::int n FROM capacity_leases')).rows[0].n, 1);
  await lease.release(); assert.equal((await pool.query('SELECT count(*)::int n FROM capacity_leases')).rows[0].n, 0);
});

test('A simultaneous race for the final rate slot admits exactly one request and changes every scope once', async () => {
  await (await acquireCapacity(runtime, mcpA)).release();
  await pool.query(`UPDATE capacity_counters SET used=CASE WHEN scope_key='global' THEN $1::int WHEN scope_key LIKE 'workspace:%' THEN $2::int ELSE $3::int END WHERE kind='mcp'`,
    [CAPACITY_LIMITS.mcp.global.requests - 1, CAPACITY_LIMITS.mcp.workspace.requests - 1, CAPACITY_LIMITS.mcp.instance.requests - 1]);
  const outcomes = await Promise.allSettled(Array.from({ length: 10 }, () => acquireCapacity(runtime, mcpA)));
  const accepted = outcomes.filter((r): r is PromiseFulfilledResult<CapacityLease> => r.status === 'fulfilled').map(r => r.value);
  assert.equal(accepted.length, 1);
  outcomes.filter((r): r is PromiseRejectedResult => r.status === 'rejected').forEach(r => denied('rate', 'global')(r.reason));
  const rows = await counters('mcp');
  assert.equal(rows.find(row => row.scope_key === 'global').used, CAPACITY_LIMITS.mcp.global.requests);
  assert.equal(rows.find(row => row.scope_key.startsWith('workspace:')).used, CAPACITY_LIMITS.mcp.workspace.requests);
  assert.equal(rows.find(row => row.scope_key.startsWith('instance:')).used, CAPACITY_LIMITS.mcp.instance.requests);
  await release(accepted);
});
test('Database lock timeout fails closed without allocating work after a blocked global scope', async () => {
  await (await acquireCapacity(runtime, apiA)).release();
  const blocker = await pool.connect(); const before = await counters('api');
  try {
    await blocker.query('BEGIN'); await blocker.query("SELECT scope_key FROM capacity_counters WHERE kind='api' AND scope_key='global' FOR UPDATE");
    await assert.rejects(acquireCapacity(runtime, apiA), denied('unavailable', 'global'));
  } finally { await blocker.query('ROLLBACK'); blocker.release(); }
  assert.deepEqual(await counters('api'), before);
  assert.equal((await pool.query('SELECT count(*)::int n FROM capacity_leases')).rows[0].n, 0);
});
