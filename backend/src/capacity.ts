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
      // Stable global -> workspace -> instance ordering prevents lock inversions.
      for (const scope of scopes) {
        await client.query(`INSERT INTO capacity_counters(kind,scope_key,workspace_id,instance_id) VALUES($1,$2,$3,$4) ON CONFLICT DO NOTHING`,
          [input.kind, scope.key, scope.workspaceId, scope.instanceId]);
        const locked = await client.query('SELECT workspace_id,instance_id FROM capacity_counters WHERE kind=$1 AND scope_key=$2 FOR UPDATE', [input.kind, scope.key]);
        if (locked.rows[0]?.workspace_id !== scope.workspaceId || locked.rows[0]?.instance_id !== scope.instanceId) throw new Error('Capacity scope mismatch');
      }
      // clock_timestamp() after every lock: transaction now() freezes before waits.
      const clock = (await client.query<{ now: Date }>('SELECT clock_timestamp() AS now')).rows[0]!.now;
      const keys = scopes.map(scope => scope.key);
      await client.query('DELETE FROM capacity_leases WHERE kind=$1 AND scope_key=ANY($2::text[]) AND expires_at<=$3', [input.kind, keys, clock]);
      await client.query(`UPDATE capacity_counters SET used=0,window_start=$3 WHERE kind=$1 AND scope_key=ANY($2::text[])
        AND window_start <= $3::timestamptz - interval '60 seconds'`, [input.kind, keys, clock]);
      const counters = (await client.query<{ scope_key: string; used: number; window_start: Date; active: number; first_expiry: Date | null }>(
        `SELECT c.scope_key,c.used,c.window_start,count(l.id)::int AS active,min(l.expires_at) AS first_expiry
         FROM capacity_counters c LEFT JOIN capacity_leases l ON l.kind=c.kind AND l.scope_key=c.scope_key
         WHERE c.kind=$1 AND c.scope_key=ANY($2::text[]) GROUP BY c.kind,c.scope_key`, [input.kind, keys])).rows;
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
      await client.query('UPDATE capacity_counters SET used=used+1 WHERE kind=$1 AND scope_key=ANY($2::text[])', [input.kind, keys]);
      await client.query(`INSERT INTO capacity_leases(id,kind,scope_key,expires_at)
        SELECT $1::uuid,$2,key,$4::timestamptz + interval '120 seconds' FROM unnest($3::text[]) AS key`, [id, input.kind, keys, clock]);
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
