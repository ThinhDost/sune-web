import type { FastifyInstance } from 'fastify';
import type pg from 'pg';
import type { Config } from './config.js';
import { ApiError } from './security.js';
import { idempotencyKey,revisionHeader } from './lifecycle.js';
import { issueEnrollment,claimEnrollment,ingestReport,connectorIdentity,rotateCredential,type ConnectorReport } from './connector.js';
import { object,uuid,envelope,errorSchema } from './schema.js';

const secret={type:'string',pattern:'^[A-Za-z0-9_-]{43}$'};
const date={type:'string',format:'date-time'};
const logEntrySchema=object({occurredAt:date,type:{enum:['INFO','WARNING','ERROR']},text:{type:'string',minLength:1,maxLength:240}});
const curatedPropSchema=object({namespace:{type:'string',minLength:1,maxLength:32},label:{type:'string',minLength:1,maxLength:64},entityPrefix:{type:'string',minLength:1,maxLength:36},itemPrefix:{type:'string',minLength:1,maxLength:36},griefWarning:{type:'boolean'}});
const serverCapsSchema=object({
  loader:{enum:['vanilla','paper','fabric','forge','neoforge','unknown']},
  mcVersion:{type:['string','null'],maxLength:24},
  installedMods:{type:'array',maxItems:80,uniqueItems:true,items:{type:'string',pattern:'^[a-z][a-z0-9_-]{1,31}$'}},
  curatedProps:{type:'array',maxItems:24,items:curatedPropSchema}
},['loader','mcVersion','installedMods','curatedProps']);
const sampleSchema=object({
  playersOnline:{type:'integer',minimum:0,maximum:100000},
  maxPlayers:{type:'integer',minimum:1,maximum:100000},
  players:{anyOf:[{type:'null'},{type:'array',maxItems:100,uniqueItems:true,items:{type:'string',pattern:'^[A-Za-z0-9_]{1,16}$'}}]},
  tps:{type:['number','null'],minimum:0,maximum:20},
  mspt:{type:['number','null'],minimum:0,maximum:10000},
  software:{type:['string','null'],maxLength:100},
  plugins:{anyOf:[{type:'null'},{type:'array',maxItems:50,uniqueItems:true,items:{type:'string',minLength:1,maxLength:60}}]},
  recentLogs:{anyOf:[{type:'null'},{type:'array',maxItems:30,items:logEntrySchema}]},
  capabilities:{anyOf:[{type:'null'},serverCapsSchema]}
},['playersOnline','maxPlayers','players']);
const schema={version:{const:1},sequence:{type:'string',pattern:'^[1-9][0-9]{0,18}$'},deploymentId:uuid,connectionState:{enum:['connected','unreachable']},observedAt:{type:['string','null'],format:'date-time'},writeTools:{type:'array',maxItems:6,uniqueItems:true,items:{enum:['send_message','save_world','run_command','stage_event_scene','rollback_scene','stage_schematic']}},commandTiers:{type:'array',maxItems:3,uniqueItems:true,items:{enum:['world','moderation','operator']}},sample:{anyOf:[{type:'null'},sampleSchema]}};
const failures={'4xx':errorSchema,'5xx':errorSchema};
const identity={connectorId:uuid,connectionId:uuid,deploymentId:uuid,bindingVersion:{type:'integer',minimum:1},generation:{type:'integer',minimum:1},expiresAt:date,pollSeconds:{const:10}};
function bearer(authorization:string|undefined) {
  const credential=/^Bearer ([A-Za-z0-9_-]{43})$/.exec(authorization ?? '')?.[1];
  if(!credential)throw new ApiError(401,'CONNECTOR_UNAUTHORIZED','Use a connector credential');
  return credential;
}
export function registerConnectorAdmin(api:FastifyInstance,pool:pg.Pool,config:Config) {
  api.post('/workspaces/:workspaceId/connections/:connectionId/enrollments',{schema:{security:[{session:[]}],params:object({workspaceId:uuid,connectionId:uuid}),body:object({}),response:{201:envelope(object({id:uuid,connectionId:uuid,bindingVersion:{type:'integer'},expiresAt:date,code:{type:['string','null']}})),...failures}}},async(request,reply)=>{
    const {workspaceId,connectionId}=request.params as {workspaceId:string;connectionId:string};
    const value=await issueEnrollment(pool,config,{workspaceId,userId:request.principal!.userId,requestId:request.id,method:request.method,path:`/api/v1/workspaces/${workspaceId}/connections/${connectionId}/enrollments`,key:idempotencyKey(request.headers['idempotency-key'])},connectionId,revisionHeader(request.headers['if-match']));
    reply.code(201);return {data:value,meta:{requestId:request.id}};
  });
}
export function registerConnectorMachine(app:FastifyInstance,pool:pg.Pool,config:Config) {
  app.addHook('preValidation',async request=>{if(request.url.startsWith('/api/v1/connectors') && request.headers.origin!==undefined && request.headers.origin!==config.origin)throw new ApiError(403,'ORIGIN_REJECTED','Use the configured Sune origin');});
  app.post('/api/v1/connectors/enroll',{schema:{body:object({code:secret,deploymentId:uuid}),response:{201:envelope(object({...identity,credential:secret})),...failures}}},async(request,reply)=>{
    const input=request.body as {code:string;deploymentId:string},value=await claimEnrollment(pool,input.code,input.deploymentId);reply.code(201);return {data:value,meta:{requestId:request.id}};
  });
  app.get('/api/v1/connectors/:connectorId/identity',{schema:{security:[{connector:[]}],params:object({connectorId:uuid}),response:{200:envelope(object(identity)),...failures}}},async request=>({data:await connectorIdentity(pool,(request.params as {connectorId:string}).connectorId,bearer(request.headers.authorization)),meta:{requestId:request.id}}));
  app.post('/api/v1/connectors/:connectorId/credential-rotations',{schema:{security:[{connector:[]}],params:object({connectorId:uuid}),body:object({rotationId:uuid,deploymentId:uuid,nextCredential:secret}),response:{200:envelope(object(identity)),...failures}}},async(request,reply)=>{
    try{return {data:await rotateCredential(pool,(request.params as {connectorId:string}).connectorId,bearer(request.headers.authorization),request.body as {rotationId:string;deploymentId:string;nextCredential:string}),meta:{requestId:request.id}};}
    catch(error){if(error instanceof ApiError && error.code==='ROTATION_RATE_LIMITED')reply.header('retry-after','60');throw error;}
  });
  app.post('/api/v1/connectors/:connectorId/reports',{schema:{security:[{connector:[]}],params:object({connectorId:uuid}),body:object(schema,Object.keys(schema).filter(key=>!['writeTools','commandTiers'].includes(key))),response:{204:{type:'null'},...failures}}},async(request,reply)=>{
    const credential=bearer(request.headers.authorization);
    const result=await ingestReport(pool,(request.params as {connectorId:string}).connectorId,credential,request.body as ConnectorReport);
    reply.header('x-sune-has-jobs',result.hasPendingJobs?'1':'0');
    return reply.code(204).send();
  });
}
