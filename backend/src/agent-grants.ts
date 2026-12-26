import type { FastifyInstance } from 'fastify';
import type pg from 'pg';
import type { Config } from './config.js';
import { transaction } from './db.js';
import { ApiError,cursor,readCursor } from './security.js';
import { adminAccess,prior,record,idempotencyKey,revisionHeader } from './lifecycle.js';
import { object,uuid,text,envelope,collection,errorSchema,listQuery,workspaceParams } from './schema.js';
import { agentRole,commandTiers,type CommandTier } from './operation-contract.js';

const controlChars=/[\u0000-\u001f\u007f-\u009f\u2028\u2029]/;
export const grantSchema=object({
  id:uuid,workspaceId:uuid,instanceId:uuid,userId:uuid,clientId:text,
  agentName:{type:['string','null']},
  allowedTiers:{type:'array',items:{enum:['world','moderation','operator']}},
  role:{enum:['observer','steward','moderator','builder','full','custom']},
  scopes:{type:'array',items:{enum:['mcp:read','mcp:write']}},
  bindingVersion:{type:'integer'},revision:{type:'integer'},
  state:{enum:['active','revoked']},createdAt:{type:'string',format:'date-time'},expiresAt:{type:'string',format:'date-time'}
});
export const grantDTO=(row:pg.QueryResultRow)=>{
  const allowedTiers=(Array.isArray(row.allowed_tiers)?row.allowed_tiers:[]) as CommandTier[];
  return {id:row.id,workspaceId:row.workspace_id,instanceId:row.instance_id,userId:row.user_id,clientId:row.client_id,
    agentName:(row.agent_name as string|null) ?? null,allowedTiers,role:agentRole(allowedTiers),
    scopes:row.scopes,bindingVersion:row.binding_version,revision:row.revision,state:row.state,
    createdAt:row.created_at.toISOString(),expiresAt:row.expires_at.toISOString()};
};
const dto=grantDTO;

function normalizeAgentName(value:unknown):string|null|undefined {
  if(value===undefined)return undefined;
  if(value===null)return null;
  if(typeof value!=='string' || controlChars.test(value))throw new ApiError(400,'AGENT_NAME_INVALID','Use a clean display name up to 48 characters');
  const trimmed=value.replace(/\s+/g,' ').trim();
  if(!trimmed)return null;
  if(trimmed.length>48)throw new ApiError(400,'AGENT_NAME_INVALID','Use a clean display name up to 48 characters');
  return trimmed;
}

function normalizeAllowedTiers(value:unknown):CommandTier[]|undefined {
  if(value===undefined)return undefined;
  if(!Array.isArray(value) || value.some(item=>typeof item!=='string' || !commandTiers.includes(item as CommandTier))) {
    throw new ApiError(400,'ALLOWED_TIERS_INVALID','Supply valid command tiers');
  }
  return commandTiers.filter(tier=>value.includes(tier));
}

export function registerAgentGrants(api:FastifyInstance,pool:pg.Pool,config:Config) {
  api.get('/workspaces/:workspaceId/agent-grants',{schema:{security:[{session:[]}],params:workspaceParams,querystring:listQuery,response:{200:collection(grantSchema),'4xx':errorSchema,'5xx':errorSchema}}},async request=>{
    const {workspaceId}=request.params as {workspaceId:string},userId=request.principal!.userId;
    await adminAccess(pool,workspaceId,userId);
    const query=request.query as {limit?:string;cursor?:string},limit=Number(query.limit ?? 50),scope=JSON.stringify([userId,workspaceId,'agent-grants']);
    const after=readCursor(query.cursor,scope,config.cursorKey);
    const rows=(await pool.query(`SELECT g.* FROM agent_grants g JOIN mcp_instances i ON (i.workspace_id,i.id)=(g.workspace_id,g.instance_id)
      JOIN servers s ON (s.workspace_id,s.id)=(i.workspace_id,i.server_id) JOIN connections c ON (c.workspace_id,c.id)=(s.workspace_id,s.connection_id)
      WHERE g.workspace_id=$1 AND ($2::uuid IS NULL OR g.id>$2) AND ($3 OR c.provenance<>'fixture') ORDER BY g.id LIMIT $4`,[workspaceId,after,config.fixtures,limit+1])).rows;
    return {data:{items:rows.slice(0,limit).map(dto),nextCursor:rows.length>limit?cursor(rows[limit-1]!.id,scope,config.cursorKey):null},meta:{requestId:request.id}};
  });
  api.patch('/workspaces/:workspaceId/agent-grants/:grantId',{schema:{security:[{session:[]}],params:object({workspaceId:uuid,grantId:uuid}),
    body:object({agentName:{type:['string','null'],maxLength:48},allowedTiers:{type:'array',items:{enum:['world','moderation','operator']},maxItems:3}},[]),
    response:{200:envelope(grantSchema),'4xx':errorSchema,'5xx':errorSchema}}},async(request,reply)=>{
    const {workspaceId,grantId}=request.params as {workspaceId:string;grantId:string};
    const raw=request.body as {agentName?:string|null;allowedTiers?:CommandTier[]};
    const nextName=normalizeAgentName(raw.agentName),nextTiers=normalizeAllowedTiers(raw.allowedTiers);
    if(nextName===undefined && nextTiers===undefined)throw new ApiError(400,'UPDATE_EMPTY','Provide agentName or allowedTiers to update');
    const context={workspaceId,userId:request.principal!.userId,requestId:request.id,method:request.method,path:`/api/v1/workspaces/${workspaceId}/agent-grants/${grantId}`,key:idempotencyKey(request.headers['idempotency-key'])};
    const revision=revisionHeader(request.headers['if-match']),body={revision,agentName:nextName,allowedTiers:nextTiers};
    const value=await transaction(pool,async client=>{
      await adminAccess(client,workspaceId,context.userId,true);
      const row=(await client.query(`SELECT g.* FROM agent_grants g JOIN mcp_instances i ON (i.workspace_id,i.id)=(g.workspace_id,g.instance_id)
        JOIN servers s ON (s.workspace_id,s.id)=(i.workspace_id,i.server_id) JOIN connections c ON (c.workspace_id,c.id)=(s.workspace_id,s.connection_id)
        WHERE g.workspace_id=$1 AND g.id=$2 AND ($3 OR c.provenance<>'fixture') FOR UPDATE OF g`,[workspaceId,grantId,config.fixtures])).rows[0];
      if(!row)throw new ApiError(404,'NOT_FOUND','Resource not found');
      if(await prior(client,context,body))return dto(row);
      if(row.state==='revoked')throw new ApiError(409,'GRANT_REVOKED','Revoked grants cannot be updated');
      if(row.revision!==revision)throw new ApiError(412,'REVISION_CONFLICT','Refresh the grant before updating');
      const finalName=nextName===undefined?row.agent_name:nextName;
      const finalTiers=nextTiers===undefined?row.allowed_tiers:nextTiers;
      const updated=(await client.query('UPDATE agent_grants SET agent_name=$3,allowed_tiers=$4,revision=revision+1 WHERE workspace_id=$1 AND id=$2 RETURNING *',[workspaceId,grantId,finalName,finalTiers])).rows[0];
      await record(client,context,body,grantId,'agent_grant.updated','agent_grant');return dto(updated);
    });
    reply.header('ETag',`"${value.revision}"`);return {data:value,meta:{requestId:request.id}};
  });
  api.post('/workspaces/:workspaceId/agent-grants/:grantId/revoke',{schema:{security:[{session:[]}],params:object({workspaceId:uuid,grantId:uuid}),body:object({}),response:{200:envelope(grantSchema),'4xx':errorSchema,'5xx':errorSchema}}},async(request,reply)=>{
    const {workspaceId,grantId}=request.params as {workspaceId:string;grantId:string};
    const context={workspaceId,userId:request.principal!.userId,requestId:request.id,method:request.method,path:`/api/v1/workspaces/${workspaceId}/agent-grants/${grantId}/revoke`,key:idempotencyKey(request.headers['idempotency-key'])};
    const revision=revisionHeader(request.headers['if-match']),body={revision};
    const value=await transaction(pool,async client=>{
      await adminAccess(client,workspaceId,context.userId,true);
      const row=(await client.query(`SELECT g.* FROM agent_grants g JOIN mcp_instances i ON (i.workspace_id,i.id)=(g.workspace_id,g.instance_id)
        JOIN servers s ON (s.workspace_id,s.id)=(i.workspace_id,i.server_id) JOIN connections c ON (c.workspace_id,c.id)=(s.workspace_id,s.connection_id)
        WHERE g.workspace_id=$1 AND g.id=$2 AND ($3 OR c.provenance<>'fixture') FOR UPDATE OF g`,[workspaceId,grantId,config.fixtures])).rows[0];
      if(!row)throw new ApiError(404,'NOT_FOUND','Resource not found');
      if(await prior(client,context,body))return dto(row);
      if(row.revision!==revision)throw new ApiError(412,'REVISION_CONFLICT','Refresh the grant before revocation');
      if(row.state!=='revoked') {await client.query("UPDATE agent_grants SET state='revoked',revision=revision+1 WHERE workspace_id=$1 AND id=$2",[workspaceId,grantId]);row.state='revoked';row.revision++;}
      await record(client,context,body,grantId,'agent_grant.revoked','agent_grant');return dto(row);
    });
    reply.header('ETag',`"${value.revision}"`);return {data:value,meta:{requestId:request.id}};
  });
}
