import { randomUUID } from 'node:crypto';
import type pg from 'pg';
import { transaction } from './db.js';
import { ApiError } from './security.js';

export type CapacityKind = 'api' | 'mcp' | 'connector';
export type CapacityScope = 'global' | 'workspace' | 'instance';
type Limit = Readonly<{ requests: number; concurrent: number }>;
// Fixed private-beta safety limits, never a paid plan or entitlement.
export const CAPACITY_WINDOW_SECONDS = 60;
export const CAPACITY_LEASE_SECONDS = 120;
export const CAPACITY_LIMITS = {
  api: { global: { requests: 1200, concurrent: 40 }, workspace: { requests: 240, concurrent: 8 } },
  mcp: { global: { requests: 600, concurrent: 30 }, workspace: { requests: 120, concurrent: 6 }, instance: { requests: 60, concurrent: 4 } },
  connector: { global: { requests: 1200, concurrent: 40 }, workspace: { requests: 240, concurrent: 8 } }
} as const;
export class CapacityError extends ApiError {
  constructor(public readonly reason: 'rate' | 'concurrency' | 'unavailable', public readonly scope: CapacityScope, public readonly retryAfter: number) {
    super(reason === 'unavailable' ? 503 : 429, reason === 'unavailable' ? 'CAPACITY_UNAVAILABLE' : 'CAPACITY_LIMITED',
      reason === 'unavailable' ? 'Request capacity could not be verified; retry later' : 'Request capacity reached; retry later');
  }
}
export type CapacityInput = { kind: CapacityKind; workspaceId?: string; instanceId?: string };
export type CapacityLease = { release(): Promise<void> };
type Scope = { name: CapacityScope; key: string; workspaceId: string | null; instanceId: string | null; limit: Limit };
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
function scopesFor(input: CapacityInput): Scope[] {
  if (!Object.hasOwn(CAPACITY_LIMITS, input.kind) || input.workspaceId !== undefined && !uuid.test(input.workspaceId) ||
      input.instanceId !== undefined && (!uuid.test(input.instanceId) || !input.workspaceId || input.kind !== 'mcp')) {
    throw new ApiError(500, 'INVALID_CAPACITY_SCOPE', 'Capacity requires an authenticated scope');
  }
  const limits = CAPACITY_LIMITS[input.kind], workspaceId = input.workspaceId?.toLowerCase() ?? null, instanceId = input.instanceId?.toLowerCase() ?? null;
  const scopes: Scope[] = [{ name: 'global', key: 'global', workspaceId: null, instanceId: null, limit: limits.global }];
  if (workspaceId) scopes.push({ name: 'workspace', key: 'workspace:' + workspaceId, workspaceId, instanceId: null, limit: limits.workspace });
  if (instanceId) scopes.push({ name: 'instance', key: 'instance:' + instanceId, workspaceId, instanceId, limit: CAPACITY_LIMITS.mcp.instance });
  return scopes;
}
// Call only AFTER authentication/authorization resolved the scope. A path parameter,
// header, or OAuth input by itself must never allocate counters. 120s leases recover
// crashed isolates; work stalled beyond that TTL can outlive its concurrency slot.
// The transaction/connection is returned before the request handler starts.
export async function acquireCapacity(pool: pg.Pool, input: CapacityInput): Promise<CapacityLease> {
  const scopes = scopesFor(input), id = randomUUID();
  try {
    await transaction(pool, async client => {
      await client.query("SET LOCAL lock_timeout = '2s'");
      const keys = scopes.map(scope => scope.key);
      const lockSql = `SELECT scope_key,workspace_id,instance_id FROM capacity_counters
        WHERE kind=$1 AND scope_key=ANY($2::text[])
        ORDER BY CASE scope_key WHEN 'global' THEN 0 ELSE CASE WHEN instance_id IS NULL THEN 1 ELSE 2 END END
        FOR UPDATE`;
      // Stable global -> workspace -> instance ordering prevents lock inversions.
      // Fast-path locks existing rows in one round trip; only missing scopes insert.
      let locked = (await client.query<{ scope_key: string; workspace_id: string | null; instance_id: string | null }>(lockSql, [input.kind, keys])).rows;
      if (locked.length < scopes.length) {
        const present = new Set(locked.map(row => row.scope_key));
        const missing = scopes.filter(scope => !present.has(scope.key));
        await client.query(
          `INSERT INTO capacity_counters(kind,scope_key,workspace_id,instance_id)
           SELECT $1,k,w,i FROM unnest($2::text[],$3::uuid[],$4::uuid[]) AS t(k,w,i) ON CONFLICT DO NOTHING`,
          [input.kind, missing.map(s => s.key), missing.map(s => s.workspaceId), missing.map(s => s.instanceId)]
        );
        locked = (await client.query<{ scope_key: string; workspace_id: string | null; instance_id: string | null }>(lockSql, [input.kind, keys])).rows;
      }
      if (locked.length !== scopes.length) throw new Error('Capacity scope mismatch');
      for (const scope of scopes) {
        const row = locked.find(item => item.scope_key === scope.key);
        if (!row || row.workspace_id !== scope.workspaceId || row.instance_id !== scope.instanceId) throw new Error('Capacity scope mismatch');
      }
      // clock_timestamp() after every lock: transaction now() freezes before waits.
      // Reclaim expired leases, reset expired windows and read counts in one round trip.
      const counters = (await client.query<{ scope_key: string; used: number; window_start: Date; active: number; first_expiry: Date | null; now: Date }>(
        `WITH clk AS (SELECT clock_timestamp() AS now),
         del AS (
           DELETE FROM capacity_leases
           WHERE kind=$1 AND scope_key=ANY($2::text[]) AND expires_at <= (SELECT now FROM clk)
           RETURNING id
         ),
         rst AS (
           UPDATE capacity_counters SET used=0, window_start=(SELECT now FROM clk)
           WHERE kind=$1 AND scope_key=ANY($2::text[]) AND window_start <= (SELECT now FROM clk) - interval '60 seconds'
           RETURNING scope_key, used, window_start
         )
         SELECT c.scope_key,
                COALESCE(r.used, c.used) AS used,
                COALESCE(r.window_start, c.window_start) AS window_start,
                count(l.id) FILTER (WHERE l.expires_at > (SELECT now FROM clk))::int AS active,
                min(l.expires_at) FILTER (WHERE l.expires_at > (SELECT now FROM clk)) AS first_expiry,
                (SELECT now FROM clk) AS now
         FROM capacity_counters c
         LEFT JOIN rst r ON r.scope_key = c.scope_key
         LEFT JOIN capacity_leases l ON l.kind = c.kind AND l.scope_key = c.scope_key
         WHERE c.kind=$1 AND c.scope_key=ANY($2::text[])
         GROUP BY c.kind, c.scope_key, r.used, r.window_start`, [input.kind, keys])).rows;
      const clock = counters[0]!.now;
      const denials: { reason: 'rate' | 'concurrency'; scope: CapacityScope; retryAfter: number }[] = [];
      for (const scope of scopes) {
        const counter = counters.find(counter => counter.scope_key === scope.key)!;
        if (counter.used >= scope.limit.requests) denials.push({ reason: 'rate', scope: scope.name,
          retryAfter: Math.max(1, Math.min(CAPACITY_WINDOW_SECONDS, Math.ceil((counter.window_start.getTime() + CAPACITY_WINDOW_SECONDS * 1000 - clock.getTime()) / 1000))) });
        if (counter.active >= scope.limit.concurrent) denials.push({ reason: 'concurrency', scope: scope.name,
          retryAfter: Math.max(1, Math.min(CAPACITY_LEASE_SECONDS, Math.ceil((counter.first_expiry!.getTime() - clock.getTime()) / 1000))) });
      }
      if (denials.length) {
        const denial = denials.sort((a, b) => b.retryAfter - a.retryAfter)[0]!;
        throw new CapacityError(denial.reason, denial.scope, denial.retryAfter);
      }
      await client.query(
        `WITH bump AS (
           UPDATE capacity_counters SET used=used+1 WHERE kind=$1 AND scope_key=ANY($2::text[])
         )
         INSERT INTO capacity_leases(id,kind,scope_key,expires_at)
         SELECT $3::uuid,$1,key,$4::timestamptz + interval '120 seconds' FROM unnest($2::text[]) AS key`,
        [input.kind, keys, id, clock]
      );
    });
  } catch (error) {
    if (error instanceof CapacityError) throw error;
    // Missing migration, lock/connection timeout or DB failure must not bypass limits.
    throw new CapacityError('unavailable', 'global', 5);
  }
  let released = false, releasing: Promise<void> | undefined;
  return { release() {
    if (released) return Promise.resolve();
    if (releasing) return releasing;
    // A random lease ID plus DELETE makes retries safe, even after expiry/new work.
    releasing = pool.query('DELETE FROM capacity_leases WHERE id=$1', [id]).then(() => { released = true; }, () => {
      throw new CapacityError('unavailable', 'global', 5);
    }).finally(() => { releasing = undefined; });
    return releasing;
  } };
}
