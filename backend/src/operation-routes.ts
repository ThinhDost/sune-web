import type { FastifyInstance,FastifyRequest } from 'fastify';
import type pg from 'pg';
import type { Config } from './config.js';
import { object,uuid,text,serverParams,envelope,errorSchema } from './schema.js';
import { ApiError } from './security.js';
import { adminAccess,idempotencyKey,revisionHeader } from './lifecycle.js';
import { listOperations,getOperation,decideOperation,updateApprovalPolicy,pollOperation,startOperation,finishOperation,type OperationOutcome } from './operations.js';

export const operationSchema=object({id:uuid,serverId:uuid,instanceId:uuid,tool:{enum:['send_message','save_world','run_command','stage_event_scene','rollback_scene','stage_schematic']},arguments:{type:'object',additionalProperties:true},
  payloadHash:{type:'string',pattern:'^[a-f0-9]{64}$'},bindingVersion:{type:'integer'},policyRevision:{type:'integer'},
  state:{enum:['pending','approved','rejected','canceled','executing','succeeded','failed','unknown','expired']},revision:{type:'integer'},
  requesterId:uuid,clientId:text,actorLabel:{type:['string','null']},approverId:{type:['string','null'],format:'uuid'},createdAt:{type:'string',format:'date-time'},expiresAt:{type:'string',format:'date-time'},
  approvedAt:{type:['string','null'],format:'date-time'},finishedAt:{type:['string','null'],format:'date-time'},resultCode:{type:['string','null']}});
const failures={'4xx':errorSchema,'5xx':errorSchema},data=(request:FastifyRequest,value:unknown)=>({data:value,meta:{requestId:request.id}});
const operationParams=object({workspaceId:uuid,serverId:uuid,operationId:uuid});
type Params={workspaceId:string;serverId:string;operationId:string};
export function registerOperationAdmin(api:FastifyInstance,pool:pg.Pool,config:Config) {
  const security=[{session:[]}];
  api.get('/workspaces/:workspaceId/servers/:serverId/operations',{schema:{security,params:serverParams,response:{200:envelope(object({items:{type:'array',items:operationSchema}})),...failures}}},async request=>{
    const {workspaceId,serverId}=request.params as Params;return data(request,await listOperations(pool,config,workspaceId,serverId,request.principal!.userId));
  });
  api.get('/workspaces/:workspaceId/servers/:serverId/operations/:operationId',{schema:{security,params:operationParams,response:{200:envelope(operationSchema),...failures}}},async(request,reply)=>{
    const {workspaceId,serverId,operationId}=request.params as Params;await adminAccess(pool,workspaceId,request.principal!.userId);
    const value=await getOperation(pool,config,workspaceId,serverId,request.principal!.userId,operationId);reply.header('ETag',`"${value.revision}"`);return data(request,value);
  });
  api.post('/workspaces/:workspaceId/servers/:serverId/operations/:operationId/decision',{schema:{security,params:operationParams,body:object({decision:{enum:['approve','reject']},payloadHash:{type:'string',pattern:'^[a-f0-9]{64}$'}}),response:{200:envelope(operationSchema),...failures}}},async(request,reply)=>{
    const {workspaceId,serverId,operationId}=request.params as Params,input=request.body as {decision:'approve'|'reject';payloadHash:string};
    const value=await decideOperation(pool,config,{workspaceId,userId:request.principal!.userId,requestId:request.id,method:request.method,path:`/api/v1/workspaces/${workspaceId}/servers/${serverId}/operations/${operationId}/decision`,key:idempotencyKey(request.headers['idempotency-key'])},serverId,operationId,input.decision,input.payloadHash,revisionHeader(request.headers['if-match']));
    reply.header('ETag',`"${value.revision}"`);return data(request,value);
  });
  api.patch('/workspaces/:workspaceId/servers/:serverId/policies',{schema:{security,params:serverParams,body:object({messages:{enum:['approval','block']},commands:{enum:['approval','block']},moderate:{enum:['approval','block']},allowedMods:{type:'array',maxItems:40,uniqueItems:true,items:{type:'string',pattern:'^[a-z][a-z0-9_-]{1,31}$'}}},['messages','commands']),response:{200:envelope({type:'object',additionalProperties:true}),...failures}}},async(request,reply)=>{
    const {workspaceId,serverId}=request.params as Params;
    const value=await updateApprovalPolicy(pool,config,{workspaceId,userId:request.principal!.userId,requestId:request.id,method:request.method,path:`/api/v1/workspaces/${workspaceId}/servers/${serverId}/policies`,key:idempotencyKey(request.headers['idempotency-key'])},serverId,request.body as {messages:'approval'|'block';commands:'approval'|'block';moderate?:'approval'|'block';allowedMods?:string[]},revisionHeader(request.headers['if-match']));
    reply.header('ETag',`"${value.revision}"`);return data(request,value);
  });
}
function bearer(value:unknown) {if(typeof value!=='string' || !/^Bearer [A-Za-z0-9_-]{43}$/.test(value))throw new ApiError(401,'CONNECTOR_UNAUTHORIZED','Use a connector credential');return value.slice(7);}
export function registerOperationMachine(app:FastifyInstance,pool:pg.Pool,config:Config) {
  const security=[{connector:[]}],params=object({connectorId:uuid}),jobParams=object({connectorId:uuid,operationId:uuid});
  // Exact Origin enforcement also applies to machine endpoints when Origin is present.
  const credential=(request:FastifyRequest)=>{if(request.headers.origin!==undefined && request.headers.origin!==config.origin)throw new ApiError(403,'ORIGIN_REJECTED','Origin rejected');return bearer(request.headers.authorization);};
  app.post('/api/v1/connectors/:connectorId/jobs/poll',{schema:{security,params,body:object({deploymentId:uuid}),response:{200:envelope({type:['object','null'],additionalProperties:true}),...failures}}},async request=>
    data(request,await pollOperation(pool,(request.params as {connectorId:string}).connectorId,credential(request),(request.body as {deploymentId:string}).deploymentId)));
  app.post('/api/v1/connectors/:connectorId/jobs/:operationId/start',{schema:{security,params:jobParams,body:object({deploymentId:uuid,executionId:uuid,payloadHash:{type:'string',pattern:'^[a-f0-9]{64}$'}}),response:{200:envelope(object({execute:{type:'boolean'},state:text,deadline:{type:['string','null'],format:'date-time'}})),...failures}}},async request=>{
    const {connectorId,operationId}=request.params as {connectorId:string;operationId:string};return data(request,await startOperation(pool,connectorId,credential(request),operationId,request.body as {deploymentId:string;executionId:string;payloadHash:string}));
  });
  app.post('/api/v1/connectors/:connectorId/jobs/:operationId/result',{schema:{security,params:jobParams,body:object({deploymentId:uuid,executionId:uuid,outcome:object({state:{enum:['succeeded','failed','unknown']},code:{enum:['RCON_CONFIRMED','RCON_REJECTED','RCON_NOT_SENT','RCON_OUTCOME_UNKNOWN','CONNECTOR_RECOVERY_UNKNOWN']}})}),response:{200:envelope(operationSchema),...failures}}},async request=>{
    const {connectorId,operationId}=request.params as {connectorId:string;operationId:string};return data(request,await finishOperation(pool,connectorId,credential(request),operationId,request.body as {deploymentId:string;executionId:string;outcome:OperationOutcome}));
  });
}
