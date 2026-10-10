import type { FastifyInstance } from 'fastify';
import type pg from 'pg';
import type { Config } from './config.js';
import { ApiError } from './security.js';
import { idempotencyKey,revisionHeader } from './lifecycle.js';
import { issueEnrollment,claimEnrollment,ingestReport,type ConnectorReport } from './connector.js';
import { object,uuid,envelope,errorSchema } from './schema.js';

const secret={type:'string',pattern:'^[A-Za-z0-9_-]{43}$'};
const date={type:'string',format:'date-time'};
const schema={version:{const:1},sequence:{type:'string',pattern:'^[1-9][0-9]{0,18}$'},deploymentId:uuid,connectionState:{enum:['connected','unreachable']},observedAt:{type:['string','null'],format:'date-time'},sample:{anyOf:[{type:'null'},object({playersOnline:{type:'integer',minimum:0,maximum:100000},maxPlayers:{type:'integer',minimum:1,maximum:100000},players:{anyOf:[{type:'null'},{type:'array',maxItems:100,uniqueItems:true,items:{type:'string',pattern:'^[A-Za-z0-9_]{1,16}$'}}]}})]}};
const failures={'4xx':errorSchema,'5xx':errorSchema};
export function registerConnectorAdmin(api:FastifyInstance,pool:pg.Pool,config:Config) {
  api.post('/workspaces/:workspaceId/connections/:connectionId/enrollments',{schema:{security:[{session:[]}],params:object({workspaceId:uuid,connectionId:uuid}),body:object({}),response:{201:envelope(object({id:uuid,connectionId:uuid,bindingVersion:{type:'integer'},expiresAt:date,code:{type:['string','null']}})),...failures}}},async(request,reply)=>{
    const {workspaceId,connectionId}=request.params as {workspaceId:string;connectionId:string};
    const value=await issueEnrollment(pool,config,{workspaceId,userId:request.principal!.userId,requestId:request.id,method:request.method,path:`/api/v1/workspaces/${workspaceId}/connections/${connectionId}/enrollments`,key:idempotencyKey(request.headers['idempotency-key'])},connectionId,revisionHeader(request.headers['if-match']));
    reply.code(201);return {data:value,meta:{requestId:request.id}};
  });
}
export function registerConnectorMachine(app:FastifyInstance,pool:pg.Pool,config:Config) {
  app.addHook('preValidation',async request=>{if(request.url.startsWith('/api/v1/connectors') && request.headers.origin && request.headers.origin!==config.origin)throw new ApiError(403,'ORIGIN_REJECTED','Use the configured Sune origin');});
  app.post('/api/v1/connectors/enroll',{schema:{body:object({code:secret,deploymentId:uuid}),response:{201:envelope(object({connectorId:uuid,connectionId:uuid,bindingVersion:{type:'integer'},credential:secret,expiresAt:date,pollSeconds:{const:10}})),...failures}}},async(request,reply)=>{
    const input=request.body as {code:string;deploymentId:string},value=await claimEnrollment(pool,input.code,input.deploymentId);reply.code(201);return {data:value,meta:{requestId:request.id}};
  });
  app.post('/api/v1/connectors/:connectorId/reports',{schema:{security:[{connector:[]}],params:object({connectorId:uuid}),body:object(schema),response:{204:{type:'null'},...failures}}},async(request,reply)=>{
    const credential=/^Bearer ([A-Za-z0-9_-]{43})$/.exec(request.headers.authorization ?? '')?.[1];
    if(!credential)throw new ApiError(401,'CONNECTOR_UNAUTHORIZED','Use a connector credential');
    await ingestReport(pool,(request.params as {connectorId:string}).connectorId,credential,request.body as ConnectorReport);return reply.code(204).send();
  });
}
