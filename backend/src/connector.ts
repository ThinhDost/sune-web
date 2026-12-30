import { randomUUID,createHmac } from 'node:crypto';
import type pg from 'pg';
import type { Config } from './config.js';
import { transaction } from './db.js';
import { token,hash,seal,unseal,ApiError } from './security.js';
import { adminAccess,prior,record } from './lifecycle.js';
import { VerificationError,type HostVerifier } from './host-verifier.js';
import type { CommandTier,WriteTool } from './operation-contract.js';
import type { ConnectorLogEntry } from './log-reader.js';
import type { ServerCapabilities } from './server-capabilities.js';

export type ConnectorReport={version:1;sequence:string;deploymentId:string;connectionState:'connected'|'unreachable';observedAt:string|null;
  sample:{playersOnline:number;maxPlayers:number;players:string[]|null;tps?:number|null;mspt?:number|null;software?:string|null;plugins?:string[]|null;recentLogs?:ConnectorLogEntry[]|null;capabilities?:ServerCapabilities|null}|null;
  writeTools?:WriteTool[];commandTiers?:CommandTier[]};
type Context={workspaceId:string;userId:string;requestId:string;method:string;path:string;key:string};
const enrollmentKey=(config:Config)=>createHmac('sha256',config.flowKey).update('sune-connector-enrollment:v1').digest();
const missing=()=>new ApiError(404,'NOT_FOUND','Resource not found');
function enrollmentDTO(config:Config,row:pg.QueryResultRow) {
  const available=!row.consumed_at && !row.revoked_at && row.expires_at.getTime()>Date.now();
  return {id:row.id,connectionId:row.connection_id,bindingVersion:row.binding_version,expiresAt:row.expires_at.toISOString(),code:available && row.encrypted_code?(unseal(row.encrypted_code,enrollmentKey(config)) as {code:string}).code:null};
}
export async function issueEnrollment(pool:pg.Pool,config:Config,context:Context,connectionId:string,revision:number) {
  const body={revision};return transaction(pool,async client=>{
    await adminAccess(client,context.workspaceId,context.userId,true);
    const connection=(await client.query('SELECT * FROM connections WHERE workspace_id=$1 AND id=$2',[context.workspaceId,connectionId])).rows[0];
    if(!connection || (!config.fixtures && connection.provenance==='fixture'))throw missing();
    const old=await prior(client,context,body);
    if(old) {const row=(await client.query('SELECT * FROM connector_enrollments WHERE workspace_id=$1 AND id=$2',[context.workspaceId,old])).rows[0];if(!row)throw missing();return enrollmentDTO(config,row);}
    if(connection.revision!==revision)throw new ApiError(412,'REVISION_CONFLICT','Refresh this connection first');
    if(connection.mode!=='connector' || connection.state!=='draft')throw new ApiError(409,'ENROLLMENT_NOT_ALLOWED','Enroll an unbound connector draft');
    if((await client.query('SELECT 1 FROM connectors WHERE workspace_id=$1 AND connection_id=$2',[context.workspaceId,connectionId])).rowCount)throw new ApiError(409,'CONNECTOR_EXISTS','This connection already has a connector');
    await client.query('UPDATE connector_enrollments SET revoked_at=now(),encrypted_code=NULL WHERE workspace_id=$1 AND connection_id=$2 AND consumed_at IS NULL AND revoked_at IS NULL',[context.workspaceId,connectionId]);
    const id=randomUUID(),code=token();
    const row=(await client.query('INSERT INTO connector_enrollments(workspace_id,connection_id,id,issuer_id,binding_version,code_hash,encrypted_code) VALUES($1,$2,$3,$4,$5,$6,$7) RETURNING *',[context.workspaceId,connectionId,id,context.userId,connection.binding_version,hash(code),seal({code},enrollmentKey(config))])).rows[0];
    await record(client,context,body,id,'connector.enrollment_issued','connector_enrollment');return enrollmentDTO(config,row);
  });
}
export async function claimEnrollment(pool:pg.Pool,code:string,deploymentId:string) {
  return transaction(pool,async client=>{
    const initial=(await client.query('SELECT workspace_id,issuer_id FROM connector_enrollments WHERE code_hash=$1',[hash(code)])).rows[0];
    if(!initial)throw new ApiError(401,'ENROLLMENT_INVALID','Ask an administrator for a new enrollment code');
    await adminAccess(client,initial.workspace_id,initial.issuer_id,true);
    const row=(await client.query('SELECT * FROM connector_enrollments WHERE code_hash=$1 FOR UPDATE',[hash(code)])).rows[0];
    const now=(await client.query('SELECT clock_timestamp() AS now')).rows[0].now as Date;
    if(!row || row.consumed_at || row.revoked_at || row.expires_at.getTime()<=now.getTime())throw new ApiError(401,'ENROLLMENT_INVALID','Ask an administrator for a new enrollment code');
    const connection=(await client.query('SELECT * FROM connections WHERE workspace_id=$1 AND id=$2 FOR UPDATE',[row.workspace_id,row.connection_id])).rows[0];
    if(connection.mode!=='connector' || connection.state!=='draft' || connection.binding_version!==row.binding_version)throw new ApiError(409,'BINDING_INVALIDATED','Create a new connector draft');
    const id=randomUUID(),credential=token();
    const connector=(await client.query("INSERT INTO connectors(workspace_id,connection_id,id,deployment_id,binding_version,credential_hash,state) VALUES($1,$2,$3,$4,$5,$6,'active') RETURNING *",[row.workspace_id,row.connection_id,id,deploymentId,row.binding_version,hash(credential)])).rows[0];
    await client.query('UPDATE connector_enrollments SET consumed_at=now(),encrypted_code=NULL WHERE workspace_id=$1 AND id=$2',[row.workspace_id,row.id]);
    await client.query("INSERT INTO audit_events(workspace_id,id,actor_id,action,request_id,resource_type,resource_id) VALUES($1,$2,$3,'connector.enrolled',$4,'connector',$5)",[row.workspace_id,randomUUID(),row.issuer_id,randomUUID(),id]);
    return {...identityDTO(connector),credential};
  });
}
const unauthorized=()=>new ApiError(401,'CONNECTOR_UNAUTHORIZED','Enroll an authorized connector');
function validBinding(row:pg.QueryResultRow|undefined) {
  if(!row || row.state!=='active' || row.expires_at.getTime()<=row.validated_at.getTime() || row.connection_state==='revoked' || row.binding_version!==row.current_binding)throw unauthorized();
  return row;
}
function identityDTO(row:pg.QueryResultRow) {
  return {connectorId:row.id,connectionId:row.connection_id,deploymentId:row.deployment_id,bindingVersion:row.binding_version,generation:row.credential_generation,expiresAt:row.expires_at.toISOString(),pollSeconds:10};
}
const connectorJoin=`SELECT k.*,c.binding_version AS current_binding,c.state AS connection_state,c.capabilities AS connection_capabilities FROM connectors k
  JOIN connections c ON (c.workspace_id,c.id)=(k.workspace_id,k.connection_id)`;
export async function connectorCapacityScope(pool:pg.Pool,id:string,credential:string) {
  const row=(await pool.query(connectorJoin.replace('SELECT k.*,','SELECT clock_timestamp() AS validated_at,k.*,')+' WHERE k.id=$1 AND k.credential_hash=$2',[id,hash(credential)])).rows[0];
  return {workspaceId:validBinding(row).workspace_id as string};
}
export async function connectorIdentity(pool:pg.Pool,id:string,credential:string) {
  const row=(await pool.query(connectorJoin.replace('SELECT k.*,','SELECT clock_timestamp() AS validated_at,k.*,')+' WHERE k.id=$1 AND k.credential_hash=$2',[id,hash(credential)])).rows[0];
  return identityDTO(validBinding(row));
}
export async function lockedConnector(client:pg.PoolClient,id:string,credential?:string) {
  const row=(await client.query(connectorJoin+' WHERE k.id=$1'+(credential?' AND k.credential_hash=$2':'')+' FOR UPDATE OF k,c',credential?[id,hash(credential)]:[id])).rows[0];
  // Database time after lock acquisition: transaction now() is frozen and a
  // Worker/Windows host clock can differ from PostgreSQL's clock.
  const now=(await client.query('SELECT clock_timestamp() AS now')).rows[0].now as Date;
  if(row)row.validated_at=now;return validBinding(row);
}
export async function rotateCredential(pool:pg.Pool,id:string,credential:string,input:{rotationId:string;deploymentId:string;nextCredential:string}) {
  return transaction(pool,async client=>{
    // Same lock scope/order as reports: serialize this connector and its binding.
    // The receipt is examined under these locks, including on a retry.
    const row=await lockedConnector(client,id);
    if(row.deployment_id!==input.deploymentId)throw unauthorized();
    const previous=hash(credential),next=hash(input.nextCredential);
    const receipt=(await client.query('SELECT * FROM connector_rotation_receipts WHERE workspace_id=$1 AND connector_id=$2',[row.workspace_id,id])).rows[0];
    if(receipt?.rotation_id===input.rotationId) {
      if(receipt.previous_hash!==previous || receipt.next_hash!==next || receipt.generation!==row.credential_generation || row.credential_hash!==next || receipt.valid_until.getTime()<=row.validated_at.getTime())throw unauthorized();
      return identityDTO(row); // Does not extend expiry, rotate again or append another event.
    }
    if(row.credential_hash!==previous)throw unauthorized();
    if(previous===next)throw new ApiError(400,'CREDENTIAL_UNCHANGED','Generate a new random connector credential');
    if(row.credential_rotated_at && row.validated_at.getTime()-row.credential_rotated_at.getTime()<60000)throw new ApiError(429,'ROTATION_RATE_LIMITED','Wait before rotating this connector again');
    if(row.credential_generation===2147483647)throw new ApiError(409,'GENERATION_EXHAUSTED','Enroll a new connector');
    const updated=(await client.query(`UPDATE connectors SET credential_hash=$3,credential_generation=credential_generation+1,
      credential_rotated_at=clock_timestamp(),expires_at=clock_timestamp()+interval '7 days' WHERE workspace_id=$1 AND id=$2 RETURNING *`,[row.workspace_id,id,next])).rows[0];
    await client.query(`INSERT INTO connector_rotation_receipts(workspace_id,connector_id,rotation_id,previous_hash,next_hash,generation)
      VALUES($1,$2,$3,$4,$5,$6) ON CONFLICT(workspace_id,connector_id) DO UPDATE SET rotation_id=excluded.rotation_id,
      previous_hash=excluded.previous_hash,next_hash=excluded.next_hash,generation=excluded.generation,valid_until=clock_timestamp()+interval '10 minutes'`,[row.workspace_id,id,input.rotationId,previous,next,updated.credential_generation]);
    await client.query('INSERT INTO connector_credential_events(workspace_id,connector_id,id,rotation_id,generation,expires_at) VALUES($1,$2,$3,$4,$5,$6)',[row.workspace_id,id,randomUUID(),input.rotationId,updated.credential_generation,updated.expires_at]);
    return identityDTO(updated);
  });
}
function reportedCapabilities(report:ConnectorReport) {
  return [
    'get_server_status',
    ...(report.sample!.players===null?[]:['get_online_players']),
    ...(Array.isArray(report.sample!.recentLogs)?['read_console_logs']:[]),
    ...(report.sample!.capabilities?['get_server_capabilities']:[]),
    ...(report.writeTools ?? [])
  ];
}
export async function ingestReport(pool:pg.Pool,id:string,credential:string,report:ConnectorReport):Promise<{hasPendingJobs:boolean}> {
  if(BigInt(report.sequence)>9223372036854775807n)throw new ApiError(400,'INVALID_SEQUENCE','Sequence exceeds the wire limit');
  if(report.connectionState==='connected' && (!report.sample || !report.observedAt))throw new ApiError(400,'SAMPLE_REQUIRED','A successful read requires a timestamp and sample');
  if(report.connectionState==='unreachable' && (report.sample!==null || report.observedAt!==null))throw new ApiError(400,'INVALID_SAMPLE','An unsuccessful read must not contain a sample');
  if(report.sample && (!report.observedAt || report.sample.playersOnline>report.sample.maxPlayers || (report.sample.players && (report.sample.players.length!==report.sample.playersOnline || new Set(report.sample.players).size!==report.sample.players.length))))throw new ApiError(400,'INVALID_SAMPLE','The observation is inconsistent');
  const observed=report.observedAt?Date.parse(report.observedAt):null;
  if(observed!==null && (!Number.isFinite(observed) || observed>Date.now()+5000 || (report.connectionState==='connected' && observed<Date.now()-30000)))throw new ApiError(400,'INVALID_OBSERVATION_TIME','Report a recent successful observation');
  return transaction(pool,async client=>{
    const row=await lockedConnector(client,id,credential);
    if(row.deployment_id!==report.deploymentId)throw unauthorized();
    // No workspace lock here: reports serialize only this connector/connection.
    if(BigInt(report.sequence)<=BigInt(row.sequence))throw new ApiError(409,'REPORT_REPLAY','Use a new increasing report sequence');
    const state=(await client.query<{last_observed_at:Date|null;server_id:string|null;has_jobs:boolean}>(
      `SELECT
         (SELECT last_observed_at FROM connector_reports WHERE workspace_id=$1 AND connector_id=$2) AS last_observed_at,
         (SELECT id FROM servers WHERE workspace_id=$1 AND connection_id=$3 AND external_server_id=$4) AS server_id,
         CASE WHEN $5::boolean THEN EXISTS(
           SELECT 1 FROM operation_outbox WHERE workspace_id=$1 AND connector_id=$2 AND state IN ('queued','executing')
         ) ELSE false END AS has_jobs`,
      [row.workspace_id,id,row.connection_id,'connector:'+row.deployment_id,Boolean(report.writeTools?.length)]
    )).rows[0]!;
    if(report.connectionState==='connected' && state.last_observed_at && observed! < state.last_observed_at.getTime())throw new ApiError(409,'OBSERVATION_REGRESSION','Observation time must not move backwards');
    if(report.connectionState==='connected') {
      const nextCaps=reportedCapabilities(report);
      if(JSON.stringify(row.connection_capabilities)!==JSON.stringify(nextCaps)) {
        await client.query('UPDATE connections SET capabilities=$3 WHERE workspace_id=$1 AND id=$2',[row.workspace_id,row.connection_id,JSON.stringify(nextCaps)]);
      }
    }
    if(state.server_id && report.connectionState==='connected') {
      const sample=report.sample!;
      const metrics:Record<string,number>={playersOnline:sample.playersOnline,maxPlayers:sample.maxPlayers};
      if(typeof sample.tps==='number' && Number.isFinite(sample.tps))metrics.tps=sample.tps;
      const payload={
        adapterVersion:'sune-rcon/1',serverState:'online',metrics,
        ...(typeof sample.mspt==='number' && Number.isFinite(sample.mspt)?{mspt:sample.mspt}:{}),
        ...(typeof sample.software==='string' && sample.software?{software:sample.software}:{}),
        ...(Array.isArray(sample.plugins)?{plugins:sample.plugins}:{}),
        ...(Array.isArray(sample.recentLogs)?{recentLogs:sample.recentLogs}:{}),
        ...(sample.capabilities?{serverCapabilities:sample.capabilities}:{}),
        ...(Array.isArray(report.commandTiers)?{commandTiers:report.commandTiers}:{})
      };
      const players=sample.players?.map(name=>({uuid:null,name,gameRole:null,sessionStartedAt:null,pingMs:null})) ?? [];
      await client.query(
        `WITH seq AS (UPDATE connectors SET sequence=$3 WHERE workspace_id=$1 AND id=$2),
         rep AS (
           INSERT INTO connector_reports(workspace_id,connector_id,body,last_observed_at) VALUES($1,$2,$4,$5)
           ON CONFLICT(workspace_id,connector_id) DO UPDATE SET body=excluded.body,received_at=now(),last_observed_at=COALESCE(excluded.last_observed_at,connector_reports.last_observed_at)
         )
         INSERT INTO observations(workspace_id,server_id,payload,players,observed_at,source_kind,connection_state,binding_version)
         VALUES($1,$6,$7,$8,$5,'adapter','connected',$9)
         ON CONFLICT(workspace_id,server_id) DO UPDATE SET payload=excluded.payload,players=excluded.players,observed_at=excluded.observed_at,received_at=now(),source_kind='adapter',connection_state='connected',binding_version=excluded.binding_version`,
        [row.workspace_id,id,report.sequence,JSON.stringify(report),report.observedAt,state.server_id,payload,JSON.stringify(players),row.binding_version]
      );
    } else if(state.server_id) {
      await client.query(
        `WITH seq AS (UPDATE connectors SET sequence=$3 WHERE workspace_id=$1 AND id=$2),
         rep AS (
           INSERT INTO connector_reports(workspace_id,connector_id,body,last_observed_at) VALUES($1,$2,$4,$5)
           ON CONFLICT(workspace_id,connector_id) DO UPDATE SET body=excluded.body,received_at=now(),last_observed_at=COALESCE(excluded.last_observed_at,connector_reports.last_observed_at)
         )
         UPDATE observations SET connection_state='unreachable' WHERE workspace_id=$1 AND server_id=$6 AND binding_version=$7`,
        [row.workspace_id,id,report.sequence,JSON.stringify(report),report.observedAt,state.server_id,row.binding_version]
      );
    } else {
      await client.query(
        `WITH seq AS (UPDATE connectors SET sequence=$3 WHERE workspace_id=$1 AND id=$2)
         INSERT INTO connector_reports(workspace_id,connector_id,body,last_observed_at) VALUES($1,$2,$4,$5)
         ON CONFLICT(workspace_id,connector_id) DO UPDATE SET body=excluded.body,received_at=now(),last_observed_at=COALESCE(excluded.last_observed_at,connector_reports.last_observed_at)`,
        [row.workspace_id,id,report.sequence,JSON.stringify(report),report.observedAt]
      );
    }
    return {hasPendingJobs:Boolean(state.has_jobs)};
  });
}
export function connectorVerifier(pool:pg.Pool):HostVerifier {
  return async binding=>{
    if(binding.mode!=='connector')throw new VerificationError('HOST_ADAPTER_NOT_CONFIGURED');
    const row=(await pool.query(`SELECT k.*,r.body,r.received_at FROM connectors k LEFT JOIN connector_reports r ON (r.workspace_id,r.connector_id)=(k.workspace_id,k.id)
      WHERE k.workspace_id=$1 AND k.connection_id=$2 AND k.binding_version=$3 AND k.state='active' AND k.expires_at>now()`,[binding.workspaceId,binding.connectionId,binding.bindingVersion])).rows[0];
    if(!row)throw new VerificationError('HOST_ADAPTER_NOT_CONFIGURED');
    const report=row.body as ConnectorReport|undefined;
    if(!report || report.connectionState!=='connected' || !report.observedAt || !report.sample || Date.now()-Date.parse(report.observedAt)>30000 || Date.now()-row.received_at.getTime()>30000)throw new VerificationError('HOST_UNREACHABLE');
    const identity='connector:'+row.deployment_id;
    const registered=(await pool.query('SELECT external_server_id FROM servers WHERE workspace_id=$1 AND connection_id=$2',[binding.workspaceId,binding.connectionId])).rows[0];
    if(registered && registered.external_server_id!==identity)throw new VerificationError('SERVER_BINDING_MISMATCH');
    return {externalServerId:identity,capabilities:reportedCapabilities(report),provenance:'adapter'};
  };
}
