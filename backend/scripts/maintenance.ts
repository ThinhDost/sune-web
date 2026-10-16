import type pg from 'pg';
import { reconcile } from '../src/operations.js';
import { OperationsError,supportedSchema,type OperationsManifest } from './ops-schema.js';

type RunOptions={manifest?:OperationsManifest;deadlineMs?:number};
function runBudget(client:pg.Client,options:RunOptions) {
  const ms=options.deadlineMs ?? 60000;
  if(!Number.isSafeInteger(ms) || ms<1 || ms>60000)throw new OperationsError('OPERATIONS_DEADLINE_INVALID');
  const until=Date.now()+ms;
  return async()=>{const remaining=until-Date.now();if(remaining<=0)throw new OperationsError('OPERATIONS_DEADLINE_EXCEEDED');
    await client.query("SELECT set_config('statement_timeout',$1,true)",[String(Math.min(15000,remaining))+'ms']);};
}

type Rule={table:string;predicate:string};
function retentionRules(tables:string[]):Rule[] {
  const rules:Rule[]=[
    {table:'capacity_leases',predicate:"expires_at<$1::timestamptz-interval '1 minute'"},
    {table:'sessions',predicate:"(expires_at<$1::timestamptz-interval '7 days' OR revoked_at<$1::timestamptz-interval '7 days')"},
    {table:'oidc_flows',predicate:"expires_at<$1::timestamptz-interval '1 day'"},
    {table:'idempotency_records',predicate:"expires_at<$1::timestamptz-interval '7 days'"},
    {table:'auth_exchange_guards',predicate:"expires_at<$1::timestamptz-interval '7 days'"},
    {table:'connector_enrollments',predicate:"expires_at<$1::timestamptz-interval '7 days'"},
    {table:'connector_rotation_receipts',predicate:"valid_until<$1::timestamptz-interval '1 day'"},
    {table:'console_entries',predicate:"occurred_at<$1::timestamptz-interval '30 days'"},
    {table:'agent_grants',predicate:"expires_at<$1::timestamptz-interval '30 days'"+(tables.includes('operations')?' AND NOT EXISTS(SELECT 1 FROM operations o WHERE o.workspace_id=agent_grants.workspace_id AND o.grant_id=agent_grants.id)':'')}
  ];
  return rules.filter(rule=>tables.includes(rule.table));
}
const overdue="o.state IN ('pending','approved') AND o.expires_at<$1 OR o.state='executing' AND d.deadline<$1";
// Restricted operator only: the CLI and isolated scheduler share this implementation.
export async function maintenanceRun(client:pg.Client,expectedDatabase:string,apply=false,batch=200,options:RunOptions={}) {
  if(!Number.isSafeInteger(batch) || batch<1 || batch>1000)throw new OperationsError('MAINTENANCE_BATCH_INVALID');
  const budget=runBudget(client,options);
  await client.query(apply?'BEGIN':'BEGIN READ ONLY');
  try {
    await client.query("SET LOCAL search_path TO public,pg_catalog; SET LOCAL TIME ZONE 'UTC'; SET LOCAL statement_timeout='15s'; SET LOCAL lock_timeout='2s'");
    await budget();
    const schema=await supportedSchema(client,expectedDatabase,options.manifest);
    const at=(await client.query('SELECT clock_timestamp() AS at')).rows[0].at as Date;
    const due:Record<string,number>={},deleted:Record<string,number>={};let reconciled=0;
    if(apply && !(await client.query('SELECT pg_try_advisory_xact_lock(581204304) AS acquired')).rows[0].acquired){await client.query('ROLLBACK');return {mode:'busy',observedAt:at.toISOString(),due,deleted,reconciled};}
    if(schema.tables.includes('operations')) {
      due.operations=Number((await client.query(`SELECT count(*) AS n FROM operations o LEFT JOIN operation_outbox d ON (d.workspace_id,d.operation_id)=(o.workspace_id,o.id) WHERE ${overdue}`,[at])).rows[0].n);
      if(apply) {
        const workspaces=(await client.query(`SELECT DISTINCT o.workspace_id FROM operations o LEFT JOIN operation_outbox d ON (d.workspace_id,d.operation_id)=(o.workspace_id,o.id) WHERE ${overdue} ORDER BY o.workspace_id LIMIT $2`,[at,batch])).rows;
        for(const workspace of workspaces) {
          await budget();
          // Same lock order as approval/dispatch. Busy workspaces are left for a later run.
          if(!(await client.query('SELECT id FROM workspaces WHERE id=$1 FOR NO KEY UPDATE SKIP LOCKED',[workspace.workspace_id])).rowCount)continue;
          const rows=(await client.query(`SELECT o.* FROM operations o LEFT JOIN operation_outbox d ON (d.workspace_id,d.operation_id)=(o.workspace_id,o.id)
            WHERE o.workspace_id=$1 AND (${overdue.replaceAll('$1','$2')}) ORDER BY o.id LIMIT $3 FOR UPDATE OF o SKIP LOCKED`,[workspace.workspace_id,at,batch-reconciled])).rows;
          for(const row of rows){await budget();await reconcile(client as unknown as pg.PoolClient,row);reconciled++;}
          if(reconciled>=batch)break;
        }
      }
    }
    const rules=retentionRules(schema.tables);
    if(!apply && rules.length) {
      // Observe all retention rules in one round trip, using the same database timestamp.
      // Table names and predicates come only from the fixed, schema-filtered rules above.
      await budget();
      const rows=(await client.query<{table_name:string;n:string}>(rules.map(rule=>
        `SELECT '${rule.table}'::text AS table_name,count(*) AS n FROM public.${rule.table} WHERE ${rule.predicate}`).join(' UNION ALL '),[at])).rows;
      for(const row of rows)due[row.table_name]=Number(row.n);
    }else {
      for(const rule of rules) {
        await budget();
        due[rule.table]=Number((await client.query(`SELECT count(*) AS n FROM public.${rule.table} WHERE ${rule.predicate}`,[at])).rows[0].n);
        if(apply) {
          // Recheck eligibility after a concurrent update; never remove a refreshed receipt.
          await budget();
          const result=await client.query(`DELETE FROM public.${rule.table} WHERE ctid IN
            (SELECT ctid FROM public.${rule.table} WHERE ${rule.predicate} LIMIT $2) AND (${rule.predicate})`,[at,batch]);
          deleted[rule.table]=result.rowCount ?? 0;
        }
      }
    }
    await budget();
    await client.query('COMMIT');return {mode:apply?'apply':'dry-run',observedAt:at.toISOString(),due,deleted,reconciled};
  }catch(error){await client.query('ROLLBACK');throw error;}
}
// Aggregate-only operator diagnostics. Does not expose tenant IDs, payloads or secrets.
export async function operationsStatus(client:pg.Client,expectedDatabase:string,options:RunOptions={}) {
  const budget=runBudget(client,options);
  await client.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
  try {
    await client.query("SET LOCAL search_path TO public,pg_catalog; SET LOCAL TIME ZONE 'UTC'; SET LOCAL statement_timeout='15s'");
    await budget();
    const schema=await supportedSchema(client,expectedDatabase,options.manifest),at=(await client.query('SELECT clock_timestamp() AS at')).rows[0].at as Date;
    const counts:Record<string,number>={};
    if(schema.tables.includes('connectors')) {
      const row=(await client.query(`SELECT count(*) FILTER(WHERE k.state='active' AND k.expires_at>$1) AS active,
        count(*) FILTER(WHERE k.state='active' AND k.expires_at>$1 AND (r.received_at IS NULL OR r.received_at<$1::timestamptz-interval '30 seconds' OR r.body->>'connectionState'<>'connected'
          OR r.body->>'observedAt' IS NULL OR (r.body->>'observedAt')::timestamptz<$1::timestamptz-interval '30 seconds' OR (r.body->>'observedAt')::timestamptz>$1::timestamptz+interval '5 seconds')) AS stale,
        count(*) FILTER(WHERE k.state='active' AND k.expires_at<=$1) AS expired,
        count(*) FILTER(WHERE k.state='active' AND (c.state='revoked' OR c.binding_version<>k.binding_version)) AS blocked
        FROM connectors k JOIN connections c ON (c.workspace_id,c.id)=(k.workspace_id,k.connection_id) LEFT JOIN connector_reports r ON (r.workspace_id,r.connector_id)=(k.workspace_id,k.id)`,[at])).rows[0];
      counts.activeConnectors=Number(row.active);counts.staleConnectors=Number(row.stale);counts.expiredConnectors=Number(row.expired);counts.blockedBindings=Number(row.blocked);
    }
    if(schema.tables.includes('operations')) {
      const row=(await client.query(`SELECT count(*) FILTER(WHERE o.state='unknown') AS unknown,
        count(*) FILTER(WHERE o.state='unknown' AND COALESCE(o.finished_at,o.created_at)>$1::timestamptz-interval '24 hours') AS recent_unknown,
        count(*) FILTER(WHERE o.state='approved' AND o.expires_at>$1 AND o.approved_at<$1::timestamptz-interval '30 seconds') AS delayed,
        count(*) FILTER(WHERE o.state='executing' AND d.deadline<$1) AS overdue FROM operations o LEFT JOIN operation_outbox d ON (d.workspace_id,d.operation_id)=(o.workspace_id,o.id)`,[at])).rows[0];
      counts.unknownOperations=Number(row.unknown);counts.recentUnknownOperations=Number(row.recent_unknown);counts.delayedApproved=Number(row.delayed);counts.overdueExecuting=Number(row.overdue);
    }
    await budget();
    await client.query('COMMIT');return {event:'sune.operations.status',observedAt:at.toISOString(),migrations:schema.history.length,
      status:Object.entries(counts).some(([k,v])=>!['activeConnectors','unknownOperations'].includes(k) && v>0)?'degraded':'ok',counts};
  }catch(error){await client.query('ROLLBACK');throw error;}
}
