import type pg from 'pg';
import { maintenanceRun,operationsStatus } from '../scripts/maintenance.js';
import { OperationsError,supportedSchema } from '../scripts/ops-schema.js';
import { assertOperationsRole } from '../scripts/operations-privileges.js';
import type { migrationManifest } from './migrate.js';

export type OperationsManifest=Awaited<ReturnType<typeof migrationManifest>>;
export type OperationsScheduleEnv={
  OPERATIONS_ENABLED?:string; OPERATIONS_DATABASE?:string; OPERATIONS_ROLE?:string;
  OPERATIONS_RETENTION_APPLY?:string; OPERATIONS_BATCH?:string; OPERATIONS_DEADLINE_MS?:string;
};
export type ScheduleConfig={enabled:boolean;database:string;role:'sune_backup_reader'|'sune_maintenance';apply:boolean;batch:number;deadlineMs:number};
export type AggregateEvent=Record<string,unknown>;
export type OperationsLogger=(event:AggregateEvent)=>void;
export const scheduleLock=581204305;
const safeCodes=new Set(['OPERATIONS_CONFIG_INVALID','DATABASE_TARGET_MISMATCH','UNSUPPORTED_APPLICATION_SCHEMA','UNSUPPORTED_MIGRATION_HISTORY',
  'SAFE_OPERATIONS_ROLE_REQUIRED','MAINTENANCE_DEADLINE_EXCEEDED','OPERATIONS_DEADLINE_EXCEEDED','OPERATIONS_DATABASE_URL_INVALID']);
export function scheduleFailure(error:unknown) {
  return error instanceof OperationsError && safeCodes.has(error.code)?error.code:'OPERATIONS_SCHEDULE_FAILED';
}
function flag(value:string|undefined,defaultValue=false) {
  if(value===undefined)return defaultValue;
  if(value==='true')return true;if(value==='false')return false;
  throw new OperationsError('OPERATIONS_CONFIG_INVALID');
}
function bounded(value:string|undefined,fallback:number,min:number,max:number) {
  if(value!==undefined && !/^[1-9][0-9]*$/.test(value))throw new OperationsError('OPERATIONS_CONFIG_INVALID');
  const result=value===undefined?fallback:Number(value);
  if(!Number.isSafeInteger(result) || result<min || result>max)throw new OperationsError('OPERATIONS_CONFIG_INVALID');
  return result;
}
export function readScheduleConfig(env:OperationsScheduleEnv):ScheduleConfig {
  const enabled=flag(env.OPERATIONS_ENABLED),apply=flag(env.OPERATIONS_RETENTION_APPLY);
  const batch=bounded(env.OPERATIONS_BATCH,100,1,200),deadlineMs=bounded(env.OPERATIONS_DEADLINE_MS,20000,1000,30000);
  const database=env.OPERATIONS_DATABASE ?? '',role=env.OPERATIONS_ROLE ?? 'sune_backup_reader';
  if(!['sune_backup_reader','sune_maintenance'].includes(role) || role!==(apply?'sune_maintenance':'sune_backup_reader') ||
    (enabled && !/^[a-zA-Z][a-zA-Z0-9_-]{0,62}$/.test(database)))throw new OperationsError('OPERATIONS_CONFIG_INVALID');
  return {enabled,database,role:role as ScheduleConfig['role'],apply,batch,deadlineMs};
}
// Only a direct Neon hostname is accepted. No runtime API credential/binding fallback.
export function operatorClientConfig(raw:string|undefined,config:ScheduleConfig,runtime:'node'|'cloudflare'='node'):pg.ClientConfig {
  if(runtime!=='node' && runtime!=='cloudflare')throw new OperationsError('OPERATIONS_CONFIG_INVALID');
  let url:URL,username:string,targetDatabase:string;
  try{url=new URL(raw ?? '');username=decodeURIComponent(url.username);targetDatabase=decodeURIComponent(url.pathname.slice(1));}
  catch{throw new OperationsError('OPERATIONS_DATABASE_URL_INVALID');}
  if(!['postgres:','postgresql:'].includes(url.protocol) || !/^ep-[a-z0-9-]+\./.test(url.hostname) ||
    !url.hostname.endsWith('.neon.tech') || url.hostname.includes('-pooler.') || (url.port && url.port!=='5432') ||
    !username || new TextEncoder().encode(username).byteLength>63 || [...username].some(char=>char.charCodeAt(0)<32 || char.charCodeAt(0)===127) ||
    !url.password || url.hash || targetDatabase!==config.database)throw new OperationsError('OPERATIONS_DATABASE_URL_INVALID');
  for(const key of url.searchParams.keys()) {
    if(url.searchParams.getAll(key).length!==1 || !['sslmode','channel_binding'].includes(key) ||
      (key==='sslmode' && !['require','verify-full'].includes(url.searchParams.get(key) ?? '')) ||
      (key==='channel_binding' && url.searchParams.get(key)!=='prefer'))throw new OperationsError('OPERATIONS_DATABASE_URL_INVALID');
  }
  url.search='';
  // pg-cloudflare sockets do not expose the peer certificate needed for SCRAM-SHA-256-PLUS.
  // Workers use SCRAM-SHA-256 over verified TLS; native Node keeps channel binding enabled.
  return {connectionString:url.href,ssl:{rejectUnauthorized:true},enableChannelBinding:runtime==='node',connectionTimeoutMillis:5000,
    statement_timeout:Math.min(5000,config.deadlineMs),query_timeout:Math.min(6000,config.deadlineMs),
    application_name:'sune-operations-scheduled'};
}

const countKeys=['activeConnectors','staleConnectors','expiredConnectors','blockedBindings','unknownOperations','recentUnknownOperations','delayedApproved','overdueExecuting'];
const tableKeys=['sessions','oidc_flows','idempotency_records','auth_exchange_guards','connector_enrollments','connector_rotation_receipts','console_entries','agent_grants','capacity_leases','operations'];
function aggregates(value:Record<string,number>,keys:string[]) {
  return Object.fromEntries(keys.filter(key=>Object.hasOwn(value,key)).map(key=>[key,Number.isSafeInteger(value[key]) && value[key]!>=0?value[key]:0]));
}
export function healthEvent(observedAt:string,status:'ok'|'degraded'|'error',code?:string):AggregateEvent {
  return {event:'sune.operations.health',observedAt,status,alert:status==='ok'?'clear':'active',...(code?{code}:{})};
}
// Direct operator connection ONLY. Session locks must never go through Hyperdrive/transaction poolers.
export async function runScheduledOperations(original:pg.Client,config:ScheduleConfig,manifest:OperationsManifest,emit:OperationsLogger=event=>console.log(JSON.stringify(event))) {
  const started=Date.now(),observedAt=new Date(started).toISOString(),deadline=started+config.deadlineMs;
  if(!config.enabled){emit({event:'sune.operations.scheduled',observedAt,mode:'disabled'});return {mode:'disabled'};}
  let acquired=false,expired=false,statementTimeout:number|undefined;
  type Phase='schema'|'role'|'lock'|'status'|'retention';
  let phase:Phase='schema',phaseStarted=started;
  const phaseDurationsMs:Partial<Record<Phase,number>>={};
  const nextPhase=(next:Phase)=>{phaseDurationsMs[phase]=Date.now()-phaseStarted;phase=next;phaseStarted=Date.now();};
  const phaseTimings=()=>({...phaseDurationsMs,[phase]:Date.now()-phaseStarted});
  const remaining=()=>{const ms=deadline-Date.now();if(ms<=0)throw new OperationsError('OPERATIONS_DEADLINE_EXCEEDED');return ms;};
  // The dedicated connection has a 5s per-statement ceiling and the SAME total budget.
  // Reuse a known, tighter server timeout across controlled SQL to avoid an extra network
  // round trip for every query. Helpers and transaction boundaries invalidate this cache.
  const client=new Proxy(original,{get(target,key){
    if(key!=='query'){const value=Reflect.get(target,key);return typeof value==='function'?value.bind(target):value;}
    return async(...args:unknown[])=>{
      const sql=typeof args[0]==='string'?args[0]:'';
      if(!/^\s*(ROLLBACK\b|SELECT pg_advisory_unlock\b)/i.test(sql)) {
        const timeout=Math.max(1,Math.min(5000,remaining()));
        if(statementTimeout===undefined || statementTimeout>timeout) {
          await target.query("SELECT set_config('statement_timeout',$1,false)",[String(timeout)]);statementTimeout=timeout;
        }
        remaining();
      }
      // Unknown query objects are never trusted to preserve session state. Invalidate
      // before execution too, so errors cannot leave a stale value marked as known.
      if(!sql || /^\s*(BEGIN|START|COMMIT|END|ROLLBACK|ABORT|SAVEPOINT|RELEASE|SET|RESET|DISCARD)\b/i.test(sql) ||
        /\bstatement_timeout\b|\bset_config\s*\(/i.test(sql))statementTimeout=undefined;
      return (target.query as Function).apply(target,args);
    };
  }});
  // End the owned connection on expiry; this interrupts any in-flight SQL and releases locks.
  // No Promise.race returns while SQL is still running.
  const timer=setTimeout(()=>{expired=true;void original.end().catch(()=>{});},config.deadlineMs);
  try {
    const schema=await supportedSchema(client,config.database,manifest);
    nextPhase('role');await assertOperationsRole(client,config.role,schema.tables);
    nextPhase('lock');acquired=Boolean((await client.query('SELECT pg_try_advisory_lock($1) AS acquired',[scheduleLock])).rows[0].acquired);
    if(!acquired){emit({event:'sune.operations.scheduled',observedAt,mode:'busy'});return {mode:'busy'};}
    nextPhase('status');const status=await operationsStatus(client,config.database,{manifest,deadlineMs:remaining()});
    nextPhase('retention');const maintenance=await maintenanceRun(client,config.database,config.apply,config.batch,{manifest,deadlineMs:remaining()});
    remaining();
    const mode=maintenance.mode==='busy'?'busy':config.apply?'apply':'observe';
    emit({event:'sune.operations.scheduled',observedAt:status.observedAt,mode,migrations:status.migrations,
      durationMs:Date.now()-started,phase:'complete',phaseDurationsMs:phaseTimings(),counts:aggregates(status.counts,countKeys),retention:{mode:maintenance.mode,due:aggregates(maintenance.due,tableKeys),
        deleted:aggregates(maintenance.deleted,tableKeys),reconciled:maintenance.reconciled}});
    // Stateless condition sample: "clear" is emitted on every healthy run. It is not a deduplicated recovery transition.
    emit(healthEvent(status.observedAt,status.status==='ok'?'ok':'degraded'));
    return {mode,status:status.status};
  }catch(error) {
    const code=expired || Date.now()>=deadline?'OPERATIONS_DEADLINE_EXCEEDED':scheduleFailure(error);
    emit({event:'sune.operations.scheduled',observedAt,mode:'error',code,durationMs:Date.now()-started,phase,phaseDurationsMs:phaseTimings()});
    emit(healthEvent(observedAt,'error',code));throw new OperationsError(code);
  }finally {
    clearTimeout(timer);
    if(acquired)await original.query('SELECT pg_advisory_unlock($1)',[scheduleLock]).catch(()=>{});
  }
}
