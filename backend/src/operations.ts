import { randomUUID } from 'node:crypto';
import type pg from 'pg';
import type { Config } from './config.js';
import { transaction } from './db.js';
import { ApiError } from './security.js';
import { adminAccess,prior,record } from './lifecycle.js';
import { serverAccess,policyDTO } from './reads.js';
import { agentAccess,type AgentProps } from './agent-access.js';
import { connectorIdentity,lockedConnector } from './connector.js';
import { canonicalArguments,classifyMinecraftCommand,extractModNamespaces,jobHash,operationGroup,sanitizeActorLabel,uuidPattern,type CommandTier,type SceneBlueprint,type WriteTool,type OperationJob } from './operation-contract.js';
import { extractSchematicModNamespaces,type SchematicBlueprint } from './schematic-compiler.js';
import { extractAllowedModsFromRules } from './server-capabilities.js';

type Row=pg.QueryResultRow;
type Context={workspaceId:string;userId:string;requestId:string;method:string;path:string;key:string};
const notFound=()=>new ApiError(404,'NOT_FOUND','Resource not found');
const modSlugPattern=/^[a-z][a-z0-9_-]{1,31}$/;
function requiredTier(tool:WriteTool,args:unknown):CommandTier {
  if(tool==='run_command')return classifyMinecraftCommand((args as {command?:unknown})?.command).tier;
  if(tool==='stage_event_scene' || tool==='stage_schematic')return 'operator';
  return 'world';
}
function missingModNamespaces(tool:WriteTool,args:unknown,rules:Record<string,unknown>|null|undefined):string[] {
  const needed=new Set<string>();
  if(tool==='stage_event_scene') {
    const bp=args as SceneBlueprint;
    for(const ns of bp.modNamespaces ?? [])needed.add(ns);
    for(const beat of bp.beats ?? []) {
      for(const ns of extractModNamespaces(beat.command))needed.add(ns);
    }
  } else if(tool==='stage_schematic') {
    for(const ns of extractSchematicModNamespaces(args as SchematicBlueprint))needed.add(ns);
  }
  if(!needed.size)return [];
  const allowed=new Set(extractAllowedModsFromRules(rules));
  return [...needed].filter(ns=>!allowed.has(ns)).sort();
}
export function operationDTO(row:Row) {
  return {id:row.id,serverId:row.server_id,instanceId:row.instance_id,tool:row.tool,arguments:row.arguments,payloadHash:row.payload_hash,
    bindingVersion:row.binding_version,policyRevision:row.policy_revision,state:row.state,revision:row.revision,
    requesterId:row.requester_id,clientId:row.client_id,actorLabel:sanitizeActorLabel(row._agent_name ?? row.agent_name ?? row.client_id),approverId:row.approver_id,createdAt:row.created_at.toISOString(),
    expiresAt:row.expires_at.toISOString(),approvedAt:row.approved_at?.toISOString() ?? null,finishedAt:row.finished_at?.toISOString() ?? null,resultCode:row.result_code};
}
function jobDTO(row:Row):OperationJob {
  const actorLabel=sanitizeActorLabel(row._agent_name ?? row.agent_name ?? row.client_id);
  return {operationId:row.id,connectorId:row.connector_id,connectionId:row.connection_id,deploymentId:row.deployment_id,
    serverId:row.server_id,bindingVersion:row.binding_version,policyRevision:row.policy_revision,tool:row.tool,arguments:row.arguments,
    payloadHash:row.payload_hash,expiresAt:row.expires_at.toISOString(),...(actorLabel?{actorLabel}:{})};
}
async function event(client:pg.PoolClient,row:Row,kind:string,actor:string,name:string,code:string|null=null) {
  await client.query('INSERT INTO operation_events(workspace_id,id,operation_id,actor_kind,actor_id,event,code) VALUES($1,$2,$3,$4,$5,$6,$7)',[row.workspace_id,randomUUID(),row.id,kind,actor,name,code]);
}
async function operation(client:pg.PoolClient,workspaceId:string,id:string) {
  const row=(await client.query('SELECT * FROM operations WHERE workspace_id=$1 AND id=$2 FOR UPDATE',[workspaceId,id])).rows[0];if(!row)throw notFound();return row;
}
export async function reconcile(client:pg.PoolClient,row:Row,clock?:Date) {
  if(!['pending','approved','executing'].includes(row.state))return row;
  const now=clock ?? (await client.query('SELECT clock_timestamp() AS now')).rows[0].now as Date;
  let state:string|undefined,code:string|undefined;
  if(['pending','approved'].includes(row.state) && row.expires_at<=now){state='expired';code='APPROVAL_EXPIRED';}
  if(row.state==='executing') {
    const dispatch=(await client.query('SELECT deadline FROM operation_outbox WHERE workspace_id=$1 AND operation_id=$2 FOR UPDATE',[row.workspace_id,row.id])).rows[0];
    if(dispatch?.deadline<=now){state='unknown';code='RECEIPT_TIMEOUT';}
  }
  if(state) {
    row=(await client.query('UPDATE operations SET state=$3,result_code=$4,finished_at=clock_timestamp(),revision=revision+1 WHERE workspace_id=$1 AND id=$2 RETURNING *',[row.workspace_id,row.id,state,code])).rows[0];
    await client.query('UPDATE operation_outbox SET state=$3,result_code=$4,finished_at=clock_timestamp() WHERE workspace_id=$1 AND operation_id=$2',[row.workspace_id,row.id,state==='expired'?'canceled':state,code]);
    await event(client,row,'system','sune',state,code);
  }
  return row;
}
// Lock every mutable authorization input. The transaction ends before RCON;
// revocations after a start permit cannot roll back an already-issued command.
async function authority(client:pg.PoolClient,row:Row,approved:boolean) {
  const members=(await client.query('SELECT user_id,role FROM memberships WHERE workspace_id=$1 AND user_id=ANY($2::uuid[]) ORDER BY user_id FOR SHARE',
    [row.workspace_id,[row.requester_id,...(approved?[row.approver_id]:[])]] )).rows;
  if(!members.some(m=>m.user_id===row.requester_id && ['owner','admin'].includes(m.role)) ||
    (approved && !members.some(m=>m.user_id===row.approver_id && ['owner','admin'].includes(m.role))))return false;
  const grant=(await client.query('SELECT * FROM agent_grants WHERE workspace_id=$1 AND id=$2 FOR SHARE',[row.workspace_id,row.grant_id])).rows[0];
  const instance=(await client.query('SELECT * FROM mcp_instances WHERE workspace_id=$1 AND id=$2 FOR SHARE',[row.workspace_id,row.instance_id])).rows[0];
  const policy=(await client.query('SELECT * FROM policies WHERE workspace_id=$1 AND server_id=$2 FOR SHARE',[row.workspace_id,row.server_id])).rows[0];
  const entitlement=(await client.query('SELECT status FROM workspace_entitlements WHERE workspace_id=$1 FOR SHARE',[row.workspace_id])).rows[0];
  const host=(await client.query('SELECT c.*,s.external_server_id FROM connections c JOIN servers s ON (s.workspace_id,s.connection_id)=(c.workspace_id,c.id) WHERE c.workspace_id=$1 AND c.id=$2 AND s.id=$3 FOR SHARE OF c,s',[row.workspace_id,row.connection_id,row.server_id])).rows[0];
  const connector=(await client.query('SELECT * FROM connectors WHERE workspace_id=$1 AND id=$2 FOR SHARE',[row.workspace_id,row.connector_id])).rows[0];
  const report=(await client.query('SELECT body,received_at FROM connector_reports WHERE workspace_id=$1 AND connector_id=$2',[row.workspace_id,row.connector_id])).rows[0];
  const now=(await client.query('SELECT clock_timestamp() AS now')).rows[0].now as Date;
  let tierAllowed=true;
  try {
    const tier=requiredTier(row.tool as WriteTool,row.arguments);
    const grantTierOk=Array.isArray(grant?.allowed_tiers) && grant.allowed_tiers.includes(tier);
    const needsConnectorTier=row.tool==='run_command' || row.tool==='stage_event_scene' || row.tool==='stage_schematic';
    const connectorTierOk=!needsConnectorTier || (Array.isArray(report?.body?.commandTiers) && report.body.commandTiers.includes(tier));
    const modsOk=missingModNamespaces(row.tool as WriteTool,row.arguments,policy?.rules).length===0;
    tierAllowed=grantTierOk && connectorTierOk && modsOk;
  }catch{tierAllowed=false;}
  return Boolean(grant?.state==='active' && grant.expires_at>now && grant.revision===row.grant_revision && grant.scopes.includes('mcp:write') &&
    grant.user_id===row.requester_id && grant.client_id===row.client_id && grant.instance_id===row.instance_id && grant.binding_version===row.binding_version &&
    instance?.state==='ready' && instance.server_id===row.server_id && instance.binding_version===row.binding_version &&
    policy?.revision===row.policy_revision && policy.rules[operationGroup(row.tool,row.arguments)]==='approval' && entitlement?.status==='active' &&
    host?.state==='ready' && host.provenance==='adapter' && host.mode==='connector' && host.binding_version===row.binding_version && host.capabilities.includes(row.tool) &&
    host.external_server_id==='connector:'+row.deployment_id && connector?.state==='active' && connector.expires_at>now && connector.connection_id===row.connection_id &&
    connector.deployment_id===row.deployment_id && connector.binding_version===row.binding_version && report?.body.connectionState==='connected' &&
    report.body.writeTools?.includes(row.tool) && tierAllowed && report.received_at>new Date(now.getTime()-30000) &&
    Date.parse(report.body.observedAt)>now.getTime()-30000 && Date.parse(report.body.observedAt)<=now.getTime()+5000 && row.expires_at>now &&
    (!approved || row.approval_hash===row.payload_hash));
}
export async function proposeOperation(pool:pg.Pool,config:Config,instanceId:string,props:AgentProps,clientId:string,tokenScopes:string[],tool:WriteTool,input:unknown,requestKey:string) {
  if(!uuidPattern.test(requestKey))throw new ApiError(400,'REQUEST_KEY_INVALID','Supply a UUID requestId; reuse it only for the same proposal');
  if(!tokenScopes.includes('mcp:write'))throw new ApiError(403,'WRITE_SCOPE_REQUIRED','Authorize mcp:write before proposing changes');
  let args;try{args=canonicalArguments(tool,input);}catch{throw new ApiError(400,'OPERATION_ARGUMENTS_INVALID','Use the supported typed operation arguments');}
  return transaction(pool,async client=>{
    await adminAccess(client,props.workspaceId,props.userId,true);
    const live=await agentAccess(client as unknown as pg.Pool,config,instanceId,props,clientId);
    const old=(await client.query('SELECT * FROM operations WHERE workspace_id=$1 AND grant_id=$2 AND request_key=$3',[props.workspaceId,props.grantId,requestKey])).rows[0];
    if(old){
      // jsonb changes key order; compare canonical values, never caller key order.
      if(old.tool!==tool || JSON.stringify(canonicalArguments(tool,old.arguments))!==JSON.stringify(args))throw new ApiError(409,'IDEMPOTENCY_CONFLICT','Use a new requestId for a different proposal');
      const reconciled=await reconcile(client,await operation(client,props.workspaceId,old.id));
      return operationDTO({...reconciled,_agent_name:live.grant_agent_name});
    }
    const grant=(await client.query('SELECT * FROM agent_grants WHERE workspace_id=$1 AND id=$2',[props.workspaceId,props.grantId])).rows[0];
    const connector=(await client.query('SELECT * FROM connectors WHERE workspace_id=$1 AND connection_id=$2',[props.workspaceId,live.connection_id])).rows[0];
    if(!grant || !connector || !grant.scopes.includes('mcp:write'))throw new ApiError(403,'WRITE_SCOPE_REQUIRED','Authorize mcp:write for a supported connector');
    const tier=requiredTier(tool,args);
    if(!Array.isArray(grant.allowed_tiers) || !grant.allowed_tiers.includes(tier))throw new ApiError(403,'AGENT_ROLE_RESTRICTED','This agent role is not permitted for this command tier');
    const missingMods=missingModNamespaces(tool,args,live.rules);
    if(missingMods.length)throw new ApiError(403,'MOD_NAMESPACE_NOT_ALLOWED',`Enable mod namespace(s) in server policy before staging this scene: ${missingMods.join(', ')}`);
    // Expired proposals must not consume capacity just because no admin has
    // opened their history yet. Read/poll still reconciles their stored state.
    const limits=(await client.query("SELECT count(*) FILTER(WHERE state='executing' OR (state IN ('pending','approved') AND expires_at>clock_timestamp()))::int AS pending,count(*) FILTER(WHERE grant_id=$2 AND created_at>clock_timestamp()-interval '1 minute')::int AS recent FROM operations WHERE workspace_id=$1",[props.workspaceId,props.grantId])).rows[0];
    if(limits.pending>=32 || limits.recent>=12)throw new ApiError(429,'OPERATION_LIMIT','Wait or resolve pending operations before proposing more');
    const expires=(await client.query("SELECT clock_timestamp()+interval '10 minutes' AS expires")).rows[0].expires as Date;
    const row:Row={workspace_id:props.workspaceId,id:randomUUID(),server_id:live.id,instance_id:instanceId,connection_id:live.connection_id,connector_id:connector.id,
      deployment_id:connector.deployment_id,binding_version:live.binding_version,policy_revision:live.policy_revision,grant_id:props.grantId,grant_revision:grant.revision,
      requester_id:props.userId,client_id:clientId,request_key:requestKey,tool,arguments:args,expires_at:expires};
    row.payload_hash=jobHash(jobDTO({...row,expires_at:row.expires_at}));
    if(!await authority(client,row,false))throw new ApiError(403,'OPERATION_NOT_ALLOWED','Enable approval policy and a fresh connector with write support');
    const saved=(await client.query(`INSERT INTO operations(workspace_id,id,server_id,instance_id,connection_id,connector_id,deployment_id,binding_version,policy_revision,
      grant_id,grant_revision,requester_id,client_id,request_key,tool,arguments,payload_hash) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17) RETURNING *`,
      [row.workspace_id,row.id,row.server_id,row.instance_id,row.connection_id,row.connector_id,row.deployment_id,row.binding_version,row.policy_revision,row.grant_id,row.grant_revision,row.requester_id,clientId,requestKey,tool,args,row.payload_hash])).rows[0];
    await event(client,saved,'agent',clientId,'proposed');return operationDTO({...saved,_agent_name:grant.agent_name});
  });
}
export async function getOperation(pool:pg.Pool,config:Config,workspaceId:string,serverId:string,userId:string,id:string,grantId?:string) {
  await serverAccess(pool,config,workspaceId,serverId,userId);
  return transaction(pool,async client=>{
    let row=await operation(client,workspaceId,id);if(row.server_id!==serverId || (grantId && row.grant_id!==grantId))throw notFound();
    const agentName=(await client.query('SELECT agent_name FROM agent_grants WHERE workspace_id=$1 AND id=$2',[workspaceId,row.grant_id])).rows[0]?.agent_name ?? null;
    row=await reconcile(client,row);return operationDTO({...row,_agent_name:agentName});
  });
}
export async function listOperationsForServer(pool:pg.Pool,workspaceId:string,serverId:string) {
  const rows=(await pool.query(
    `SELECT o.*, g.agent_name AS _agent_name, d.deadline AS _outbox_deadline, clock_timestamp() AS _now
     FROM operations o
     LEFT JOIN agent_grants g ON (g.workspace_id,g.id)=(o.workspace_id,o.grant_id)
     LEFT JOIN operation_outbox d ON (d.workspace_id,d.operation_id)=(o.workspace_id,o.id)
     WHERE o.workspace_id=$1 AND o.server_id=$2
     ORDER BY o.created_at DESC,o.id DESC LIMIT 50`,
    [workspaceId,serverId]
  )).rows;
  const needsReconcile=rows.some(row=>
    (['pending','approved'].includes(row.state) && row.expires_at<=row._now) ||
    (row.state==='executing' && row._outbox_deadline && row._outbox_deadline<=row._now)
  );
  if(!needsReconcile)return {items:rows.map(operationDTO)};
  const names=new Map(rows.map(row=>[row.id,row._agent_name]));
  return transaction(pool,async client=>{
    const locked=(await client.query('SELECT * FROM operations WHERE workspace_id=$1 AND server_id=$2 ORDER BY created_at DESC,id DESC LIMIT 50 FOR UPDATE',[workspaceId,serverId])).rows;
    const now=(await client.query('SELECT clock_timestamp() AS now')).rows[0].now as Date;
    const items=[];for(const row of locked)items.push(operationDTO({...(await reconcile(client,row,now)),_agent_name:names.get(row.id) ?? null}));return {items};
  });
}
export async function listOperations(pool:pg.Pool,config:Config,workspaceId:string,serverId:string,userId:string) {
  await adminAccess(pool,workspaceId,userId);await serverAccess(pool,config,workspaceId,serverId,userId);
  return listOperationsForServer(pool,workspaceId,serverId);
}
export async function decideOperation(pool:pg.Pool,config:Config,ctx:Context,serverId:string,id:string,decision:'approve'|'reject',payloadHash:string,revision:number) {
  const body={decision,payloadHash,revision};return transaction(pool,async client=>{
    await adminAccess(client,ctx.workspaceId,ctx.userId,true);await serverAccess(client as unknown as pg.Pool,config,ctx.workspaceId,serverId,ctx.userId);
    let row=await operation(client,ctx.workspaceId,id);if(row.server_id!==serverId)throw notFound();
    const agentName=(await client.query('SELECT agent_name FROM agent_grants WHERE workspace_id=$1 AND id=$2',[ctx.workspaceId,row.grant_id])).rows[0]?.agent_name ?? null;
    if(await prior(client,ctx,body))return operationDTO({...(await reconcile(client,row)),_agent_name:agentName});
    row=await reconcile(client,row);
    if(row.revision!==revision)throw new ApiError(412,'REVISION_CONFLICT','Refresh this proposal before deciding');
    if(row.state!=='pending')throw new ApiError(409,'OPERATION_NOT_PENDING','This proposal no longer awaits approval');
    if(row.payload_hash!==payloadHash)throw new ApiError(409,'APPROVAL_MISMATCH','Approve the exact reviewed payload');
    if(decision==='approve' && !await authority(client,row,false))throw new ApiError(409,'APPROVAL_INVALIDATED','Permissions, policy, host binding or freshness changed; request a new proposal');
    row=(await client.query(`UPDATE operations SET state=$3,revision=revision+1,approver_id=$4,approval_hash=$5,approved_at=clock_timestamp(),
      finished_at=CASE WHEN $3='rejected' THEN clock_timestamp() ELSE NULL END WHERE workspace_id=$1 AND id=$2 RETURNING *`,[ctx.workspaceId,id,decision==='approve'?'approved':'rejected',ctx.userId,payloadHash])).rows[0];
    if(decision==='approve')await client.query('INSERT INTO operation_outbox(workspace_id,operation_id,connector_id) VALUES($1,$2,$3)',[ctx.workspaceId,id,row.connector_id]);
    await event(client,row,'human',ctx.userId,decision==='approve'?'approved':'rejected');
    await record(client,ctx,body,id,'operation.'+(decision==='approve'?'approved':'rejected'),'operation');return operationDTO({...row,_agent_name:agentName});
  });
}
export async function updateApprovalPolicy(pool:pg.Pool,config:Config,ctx:Context,serverId:string,input:{messages:'approval'|'block';commands:'approval'|'block';moderate?:'approval'|'block';allowedMods?:string[]},revision:number) {
  const normalizedMods=input.allowedMods===undefined?undefined:[...new Set(input.allowedMods.map(m=>m.trim().toLowerCase()).filter(m=>modSlugPattern.test(m) && m!=='minecraft' && m!=='sune'))].sort().slice(0,40);
  const body={rules:{messages:input.messages,commands:input.commands,...(input.moderate?{moderate:input.moderate}:{})},...(normalizedMods!==undefined?{allowedMods:normalizedMods}:{}),revision};
  return transaction(pool,async client=>{
    await adminAccess(client,ctx.workspaceId,ctx.userId,true);const server=await serverAccess(client as unknown as pg.Pool,config,ctx.workspaceId,serverId,ctx.userId);
    if(await prior(client,ctx,body))return policyDTO(server);
    if(server.policy_revision!==revision)throw new ApiError(412,'REVISION_CONFLICT','Refresh the policy first');
    const nextRules:Record<string,string>={...(server.rules ?? {})};
    nextRules.messages=input.messages;
    nextRules.commands=input.commands;
    if(input.moderate!==undefined)nextRules.moderate=input.moderate;
    if(normalizedMods!==undefined) {
      for(const key of Object.keys(nextRules))if(key.startsWith('mod:'))delete nextRules[key];
      for(const slug of normalizedMods)nextRules['mod:'+slug]='allow';
    }
    await client.query('UPDATE policies SET rules=$3::jsonb,revision=revision+1 WHERE workspace_id=$1 AND server_id=$2',[ctx.workspaceId,serverId,nextRules]);
    await record(client,ctx,body,serverId,'policy.updated','server');return policyDTO(await serverAccess(client as unknown as pg.Pool,config,ctx.workspaceId,serverId,ctx.userId));
  });
}
async function machine<T>(pool:pg.Pool,id:string,credential:string,deploymentId:string,run:(client:pg.PoolClient,connector:Row)=>Promise<T>) {
  const identity=await connectorIdentity(pool,id,credential);
  if(identity.deploymentId!==deploymentId)throw new ApiError(401,'CONNECTOR_UNAUTHORIZED','The deployment does not match');
  return transaction(pool,async client=>{
    const initial=(await client.query('SELECT workspace_id FROM connectors WHERE id=$1',[id])).rows[0];
    if(!initial)throw new ApiError(401,'CONNECTOR_UNAUTHORIZED','Enroll an authorized connector');
    await client.query('SELECT id FROM workspaces WHERE id=$1 FOR NO KEY UPDATE',[initial.workspace_id]);
    const connector=await lockedConnector(client,id,credential);if(connector.deployment_id!==deploymentId)throw new ApiError(401,'CONNECTOR_UNAUTHORIZED','The deployment does not match');
    return run(client,connector);
  });
}
async function cancel(client:pg.PoolClient,row:Row,code:string) {
  row=(await client.query("UPDATE operations SET state='canceled',result_code=$3,finished_at=clock_timestamp(),revision=revision+1 WHERE workspace_id=$1 AND id=$2 RETURNING *",[row.workspace_id,row.id,code])).rows[0];
  await client.query("UPDATE operation_outbox SET state='canceled',result_code=$3,finished_at=clock_timestamp() WHERE workspace_id=$1 AND operation_id=$2",[row.workspace_id,row.id,code]);
  await event(client,row,'system','sune','canceled',code);return row;
}
export async function pollOperation(pool:pg.Pool,id:string,credential:string,deploymentId:string) {
  return machine(pool,id,credential,deploymentId,async(client,connector)=>{
    const rows=(await client.query("SELECT o.*, g.agent_name AS _agent_name FROM operations o JOIN operation_outbox d ON (d.workspace_id,d.operation_id)=(o.workspace_id,o.id) LEFT JOIN agent_grants g ON (g.workspace_id,g.id)=(o.workspace_id,o.grant_id) WHERE d.workspace_id=$1 AND d.connector_id=$2 AND d.state IN ('queued','executing') ORDER BY o.created_at,o.id LIMIT 32 FOR UPDATE OF o",[connector.workspace_id,id])).rows;
    if(!rows.length)return null;
    const now=(await client.query('SELECT clock_timestamp() AS now')).rows[0].now as Date;
    for(let row of rows) {
      const agentName=row._agent_name ?? null;
      row=await reconcile(client,row,now);if(row.state!=='approved')continue;
      if(!await authority(client,row,true)){await cancel(client,row,'AUTHORIZATION_CHANGED');continue;}
      return jobDTO({...row,_agent_name:agentName});
    }
    return null;
  });
}
export async function startOperation(pool:pg.Pool,id:string,credential:string,operationId:string,input:{deploymentId:string;executionId:string;payloadHash:string}) {
  return machine(pool,id,credential,input.deploymentId,async(client,connector)=>{
    let row=await operation(client,connector.workspace_id,operationId);if(row.connector_id!==id)throw notFound();row=await reconcile(client,row);
    const dispatch=(await client.query('SELECT * FROM operation_outbox WHERE workspace_id=$1 AND operation_id=$2 FOR UPDATE',[row.workspace_id,row.id])).rows[0];
    if(input.payloadHash!==row.payload_hash || !dispatch)throw new ApiError(409,'JOB_MISMATCH','The approved job does not match');
    if(dispatch.execution_id) {
      if(dispatch.execution_id!==input.executionId)throw new ApiError(409,'EXECUTION_CONFLICT','This operation already has an execution intent');
      // A repeated start never hands out another executable permit.
      return {execute:false,state:row.state,deadline:dispatch.deadline.toISOString()};
    }
    if(row.state!=='approved' || dispatch.state!=='queued')return {execute:false,state:row.state,deadline:null};
    if(!await authority(client,row,true)){row=await cancel(client,row,'AUTHORIZATION_CHANGED');return {execute:false,state:row.state,deadline:null};}
    const started=(await client.query("UPDATE operation_outbox SET state='executing',execution_id=$3,started_at=clock_timestamp(),deadline=clock_timestamp()+interval '30 seconds' WHERE workspace_id=$1 AND operation_id=$2 RETURNING *",[row.workspace_id,row.id,input.executionId])).rows[0];
    row=(await client.query("UPDATE operations SET state='executing',revision=revision+1 WHERE workspace_id=$1 AND id=$2 RETURNING *",[row.workspace_id,row.id])).rows[0];
    await event(client,row,'connector',id,'started');return {execute:true,state:'executing',deadline:started.deadline.toISOString()};
  });
}
export type OperationOutcome={state:'succeeded'|'failed'|'unknown';code:'RCON_CONFIRMED'|'RCON_REJECTED'|'RCON_NOT_SENT'|'RCON_OUTCOME_UNKNOWN'|'CONNECTOR_RECOVERY_UNKNOWN'};
export async function finishOperation(pool:pg.Pool,id:string,credential:string,operationId:string,input:{deploymentId:string;executionId:string;outcome:OperationOutcome}) {
  const valid=(input.outcome.state==='succeeded' && input.outcome.code==='RCON_CONFIRMED') ||
    (input.outcome.state==='failed' && ['RCON_REJECTED','RCON_NOT_SENT'].includes(input.outcome.code)) ||
    (input.outcome.state==='unknown' && ['RCON_OUTCOME_UNKNOWN','CONNECTOR_RECOVERY_UNKNOWN'].includes(input.outcome.code));
  if(!valid)throw new ApiError(400,'OUTCOME_INVALID','Supply a valid typed receipt');
  return machine(pool,id,credential,input.deploymentId,async(client,connector)=>{
    let row=await operation(client,connector.workspace_id,operationId);if(row.connector_id!==id)throw notFound();
    const dispatch=(await client.query('SELECT * FROM operation_outbox WHERE workspace_id=$1 AND operation_id=$2 FOR UPDATE',[row.workspace_id,row.id])).rows[0];
    if(!dispatch?.execution_id || dispatch.execution_id!==input.executionId)throw new ApiError(409,'EXECUTION_CONFLICT','No matching execution intent exists');
    if(['succeeded','failed'].includes(row.state) || (row.state==='unknown' && row.result_code!=='RECEIPT_TIMEOUT')) {
      if(row.state!==input.outcome.state || row.result_code!==input.outcome.code)throw new ApiError(409,'RECEIPT_CONFLICT','A different receipt is already final');
      return operationDTO(row);
    }
    if(!['executing','unknown'].includes(row.state))throw new ApiError(409,'RECEIPT_CONFLICT','This operation is not awaiting a receipt');
    row=(await client.query('UPDATE operations SET state=$3,result_code=$4,finished_at=clock_timestamp(),revision=revision+1 WHERE workspace_id=$1 AND id=$2 RETURNING *',[row.workspace_id,row.id,input.outcome.state,input.outcome.code])).rows[0];
    await client.query('UPDATE operation_outbox SET state=$3,result_code=$4,finished_at=clock_timestamp() WHERE workspace_id=$1 AND operation_id=$2',[row.workspace_id,row.id,input.outcome.state,input.outcome.code]);
    await event(client,row,'connector',id,input.outcome.state,input.outcome.code);return operationDTO(row);
  });
}
