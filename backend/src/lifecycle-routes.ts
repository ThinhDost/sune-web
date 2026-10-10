import type { FastifyInstance, FastifyRequest, FastifyReply } from 'fastify';
import type pg from 'pg';
import type { Config } from './config.js';
import { cursor, readCursor } from './security.js';
import { instanceAccess } from './reads.js';
import { type HostVerifier } from './host-verifier.js';
import { adminAccess, connectionDTO, getConnection, getCheck, createConnection, updateConnection, revokeConnection, runCheck, cancelCheck,
  createServer, renameServer, createInstance, changeInstance, revisionHeader, idempotencyKey, type ConnectionInput } from './lifecycle.js';
import { connectionParams, checkParams, connectionBody, bindingBody, connectionSchema, checkSchema, serverCreateBody, serverRenameBody, instanceCreateBody, instanceStateBody } from './lifecycle-schema.js';
import { workspaceParams, serverParams, instanceParams, object, envelope, collection, errorSchema, listQuery, serverSchema, instanceSchema } from './schema.js';

type Params={workspaceId:string;connectionId:string;checkId:string;serverId:string;instanceId:string};
const params=(request:FastifyRequest)=>request.params as Params;
const user=(request:FastifyRequest)=>request.principal!.userId;
const data=(request:FastifyRequest,value:unknown)=>({data:value,meta:{requestId:request.id}});
const schema=(fields:Record<string,unknown>,result:unknown,status=200)=>({...fields,security:[{session:[]}],response:{[status]:envelope(result),'4xx':errorSchema,'5xx':errorSchema}});
const etag=(reply:FastifyReply,value:{revision:number})=>reply.header('ETag',`"${value.revision}"`);
const ctx=(request:FastifyRequest,workspaceId:string,path:string)=>({workspaceId,userId:user(request),requestId:request.id,method:request.method,path,key:idempotencyKey(request.headers['idempotency-key'])});
const base=(workspaceId:string)=>`/api/v1/workspaces/${workspaceId}`;
export function registerLifecycleRoutes(api:FastifyInstance,pool:pg.Pool,config:Config,verifier?:HostVerifier,mcpAvailable=false) {
  api.get('/workspaces/:workspaceId/connections',{schema:{...schema({params:workspaceParams,querystring:listQuery},connectionSchema),response:{200:collection(connectionSchema),'4xx':errorSchema,'5xx':errorSchema}}},async request=>{
    const {workspaceId}=params(request); await adminAccess(pool,workspaceId,user(request));
    const query=request.query as {limit?:string;cursor?:string},limit=Number(query.limit ?? 50),scope=JSON.stringify([user(request),workspaceId,'connections']);
    const after=readCursor(query.cursor,scope,config.cursorKey);
    const rows=(await pool.query("SELECT * FROM connections WHERE workspace_id=$1 AND ($2::uuid IS NULL OR id>$2) AND ($3 OR provenance<>'fixture') ORDER BY id LIMIT $4",[workspaceId,after,config.fixtures,limit+1])).rows;
    return data(request,{items:rows.slice(0,limit).map(connectionDTO),nextCursor:rows.length>limit?cursor(rows[limit-1]!.id,scope,config.cursorKey):null});
  });
  api.post('/workspaces/:workspaceId/connections',{schema:schema({params:workspaceParams,body:connectionBody},connectionSchema,201)},async(request,reply)=>{
    const {workspaceId}=params(request),value=await createConnection(pool,config,ctx(request,workspaceId,base(workspaceId)+'/connections'),request.body as ConnectionInput);
    etag(reply,value).header('Location',base(workspaceId)+'/connections/'+value.id).code(201); return data(request,value);
  });
  api.get('/workspaces/:workspaceId/connections/:connectionId',{schema:schema({params:connectionParams},connectionSchema)},async(request,reply)=>{
    const {workspaceId,connectionId}=params(request),value=await getConnection(pool,config,workspaceId,connectionId,user(request)); etag(reply,value); return data(request,value);
  });
  api.patch('/workspaces/:workspaceId/connections/:connectionId',{schema:schema({params:connectionParams,body:bindingBody},connectionSchema)},async(request,reply)=>{
    const {workspaceId,connectionId}=params(request),value=await updateConnection(pool,config,ctx(request,workspaceId,base(workspaceId)+'/connections/'+connectionId),connectionId,request.body as {endpoint:string;credentialRef:string},revisionHeader(request.headers['if-match'])); etag(reply,value); return data(request,value);
  });
  api.post('/workspaces/:workspaceId/connections/:connectionId/revoke',{schema:schema({params:connectionParams,body:object({})},connectionSchema)},async(request,reply)=>{
    const {workspaceId,connectionId}=params(request),value=await revokeConnection(pool,config,ctx(request,workspaceId,base(workspaceId)+'/connections/'+connectionId+'/revoke'),connectionId,revisionHeader(request.headers['if-match'])); etag(reply,value); return data(request,value);
  });
  api.post('/workspaces/:workspaceId/connections/:connectionId/checks',{schema:schema({params:connectionParams,body:object({})},checkSchema,201)},async(request,reply)=>{
    const {workspaceId,connectionId}=params(request),value=await runCheck(pool,config,ctx(request,workspaceId,base(workspaceId)+'/connections/'+connectionId+'/checks'),connectionId,revisionHeader(request.headers['if-match']),verifier);
    etag(reply,value).header('Location',base(workspaceId)+'/connections/'+connectionId+'/checks/'+value.id).code(201); return data(request,value);
  });
  api.get('/workspaces/:workspaceId/connections/:connectionId/checks/:checkId',{schema:schema({params:checkParams},checkSchema)},async(request,reply)=>{
    const {workspaceId,connectionId,checkId}=params(request),value=await getCheck(pool,config,workspaceId,connectionId,checkId,user(request)); etag(reply,value); return data(request,value);
  });
  api.post('/workspaces/:workspaceId/connections/:connectionId/checks/:checkId/cancel',{schema:schema({params:checkParams,body:object({})},checkSchema)},async(request,reply)=>{
    const {workspaceId,connectionId,checkId}=params(request),value=await cancelCheck(pool,config,ctx(request,workspaceId,base(workspaceId)+'/connections/'+connectionId+'/checks/'+checkId+'/cancel'),connectionId,checkId,revisionHeader(request.headers['if-match'])); etag(reply,value); return data(request,value);
  });
  api.post('/workspaces/:workspaceId/servers',{schema:schema({params:workspaceParams,body:serverCreateBody},serverSchema,201)},async(request,reply)=>{
    const {workspaceId}=params(request),value=await createServer(pool,config,ctx(request,workspaceId,base(workspaceId)+'/servers'),request.body as {name:string;connectionId:string;checkId:string},verifier);
    etag(reply,value).header('Location',base(workspaceId)+'/servers/'+value.id).code(201); return data(request,value);
  });
  api.patch('/workspaces/:workspaceId/servers/:serverId',{schema:schema({params:serverParams,body:serverRenameBody},serverSchema)},async(request,reply)=>{
    const {workspaceId,serverId}=params(request),value=await renameServer(pool,config,ctx(request,workspaceId,base(workspaceId)+'/servers/'+serverId),serverId,request.body as {name:string},revisionHeader(request.headers['if-match'])); etag(reply,value); return data(request,value);
  });
  api.post('/workspaces/:workspaceId/mcp-instances',{schema:schema({params:workspaceParams,body:instanceCreateBody},instanceSchema,201)},async(request,reply)=>{
    const {workspaceId}=params(request),value=await createInstance(pool,config,ctx(request,workspaceId,base(workspaceId)+'/mcp-instances'),(request.body as {serverId:string}).serverId);
    etag(reply,value).header('Location','/api/v1/mcp-instances/'+value.id).code(201); return data(request,value);
  });
  api.patch('/mcp-instances/:instanceId',{schema:schema({params:instanceParams,body:instanceStateBody},instanceSchema)},async(request,reply)=>{
    const {instanceId}=params(request),current=await instanceAccess(pool,config,instanceId,user(request));
    const value=await changeInstance(pool,config,ctx(request,current.workspace_id,'/api/v1/mcp-instances/'+instanceId),instanceId,(request.body as {state:'ready'|'suspended'|'revoked'}).state,revisionHeader(request.headers['if-match']),mcpAvailable); etag(reply,value); return data(request,value);
  });
}
