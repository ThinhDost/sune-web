import { CapacityError } from './capacity.js';
import { registerApiCapacity,registerMachineCapacity } from './capacity-hooks.js';
import Fastify, { type FastifyRequest, type FastifyError, type FastifyInstance } from 'fastify';
import cookie from '@fastify/cookie';
import rateLimit from '@fastify/rate-limit';
import swagger from '@fastify/swagger';
import { randomUUID } from 'node:crypto';
import type pg from 'pg';
import type { Config } from './config.js';
import { ApiError, cursor, readCursor, hash } from './security.js';
import { authenticate, csrf, cookieName, localLogin } from './sessions.js';
import { registerOIDC } from './oidc.js';
import { registerDiscord, type AuthFetch } from './discord.js';
import { workspaceAccess, serverAccess, instanceAccess, workspaceDTO, serverDTO, instanceDTO, snapshot, policyDTO } from './reads.js';
import { createWorkspace, renameWorkspace } from './workspaces.js';
import { object, uuid, text, listQuery, workspaceParams, serverParams, instanceParams, workspaceBody, errorSchema, envelope, workspaceSchema, serverSchema, instanceSchema, collection } from './schema.js';
import { snapshotSchema, playerSchema } from './registry.js';
import { registerLifecycleRoutes } from './lifecycle-routes.js';
import type { HostVerifier } from './host-verifier.js';
import { registerAgentGrants } from './agent-grants.js';
import { adminAccess } from './lifecycle.js';
import { registerConnectorAdmin,registerConnectorMachine } from './connector-routes.js';
import { connectorVerifier } from './connector.js';
import { registerOperationAdmin,registerOperationMachine } from './operation-routes.js';

type WorkspaceParams = { workspaceId: string };
type ServerParams = WorkspaceParams & { serverId: string };
type ListQuery = { limit?: string; cursor?: string };
const data = (request: FastifyRequest, value: unknown) => ({ data: value, meta: { requestId: request.id } });
const userId = (request: FastifyRequest) => request.principal!.userId;
const consoleSchema = object({ id: uuid, serverId:uuid, sequence:{type:'string',pattern:'^[1-9][0-9]*$'}, occurredAt: { type: 'string', format: 'date-time' }, type: { enum: ['INPUT','INFO','WARNING','SUCCESS','ERROR'] }, text, operationId:{type:['string','null'],format:'uuid'} });
const policySchema = object({ serverId: uuid, revision: { type: 'integer' }, rules: { type: 'object', additionalProperties: { enum: ['allow','approval','block'] } }, effectiveTools: { type: 'array', items: object({ tool: text, mode: text, supported: { type: 'boolean' }, reason: { type: ['string','null'] } }) } });
const responses = (success: unknown, status = 200) => ({ [status]: success, '4xx': errorSchema, '5xx': errorSchema });
class QuietLogController extends Fastify.LogController {
  constructor() { super({ disableRequestLogging: true }); }
}

export async function buildApp(pool: pg.Pool, config: Config, options: { logging?: boolean; rateLimits?: boolean; logStream?: { write: (chunk:string) => void }; authFetch?: AuthFetch; hostVerifier?: HostVerifier; mcpAvailable?: boolean;
  compilers?: { validator: NonNullable<FastifyInstance['validatorCompiler']>; serializer: NonNullable<FastifyInstance['serializerCompiler']> };
  runtimeApp?: FastifyInstance } = {}) {
  if (config.discord && config.oidc) throw new Error('Choose one web sign-in provider');
  const app = options.runtimeApp ?? Fastify({
    logger: options.logging ? { level: 'info', redact: ['req.headers','req.body','res.headers','err'], ...(options.logStream ? {stream:options.logStream} : {}) } : false,
    logController: new QuietLogController(), requestIdHeader: false, genReqId: () => randomUUID(),
    trustProxy: false, bodyLimit: 16384,
    ajv: { customOptions: { removeAdditional: false, coerceTypes: false, allErrors: false } }
  });
  if (options.compilers) {
    app.setValidatorCompiler(options.compilers.validator);
    app.setSerializerCompiler(options.compilers.serializer);
  }
  app.decorateRequest('principal', null);
  if (!options.runtimeApp) {
    await app.register(cookie);
    if (options.rateLimits !== false) await app.register(rateLimit, { max: 120, timeWindow: '1 minute' });
    await app.register(swagger, { openapi: {
    openapi: '3.1.0', info: { title: 'Sune API', version: '0.3.0', description: 'Tenant-scoped lifecycle, agent grant management and cache API. Mutations require exact Origin and X-CSRF-Token; lifecycle writes require Idempotency-Key and updates require If-Match. List limit defaults to 50. MCP/OAuth transport is a separate feature-gated Worker handler; host verification requires a trusted adapter.' },
    servers: [{ url: config.origin }], components: { securitySchemes: { session: { type: 'apiKey', in: 'cookie', name: cookieName(config) },connector:{type:'http',scheme:'bearer',description:'Per-connector machine credential; not a web session or MCP token'} } }
    } });
  }
  app.addHook('onRequest', async (_request, reply) => {
    reply.header('Cache-Control','no-store').header('X-Content-Type-Options','nosniff').header('Referrer-Policy','no-referrer').header('X-Frame-Options','DENY');
  });
  app.addHook('onResponse', async (request, reply) => {
    // Route templates omit OAuth codes, cookies, request bodies and resource identifiers.
    app.log.info({ requestId: request.id, method: request.method, route: request.routeOptions.url ?? 'unknown', status: reply.statusCode },'request completed');
  });
  registerMachineCapacity(app,pool,config);
  app.setErrorHandler((error, request, reply) => {
    if(error instanceof CapacityError)reply.header('Retry-After',String(error.retryAfter));
    const known = error instanceof ApiError;
    const frameworkError = error as FastifyError;
    const status = known ? error.status : frameworkError.validation || frameworkError.statusCode === 400 ? 400 : [413,415,429].includes(frameworkError.statusCode ?? 0) ? frameworkError.statusCode! : 500;
    const code = known ? error.code : status === 400 ? 'INVALID_REQUEST' : status === 413 ? 'BODY_TOO_LARGE' : status === 415 ? 'UNSUPPORTED_MEDIA_TYPE' : status === 429 ? 'RATE_LIMITED' : 'INTERNAL_ERROR';
    const message = known ? error.message : status === 400 ? 'Request does not match the API contract' : status === 413 ? 'Request body is too large' : status === 415 ? 'Send a JSON request body' : status === 429 ? 'Please wait before trying again' : 'The request could not be completed';
    if (status >= 500) app.log.error({ requestId: request.id, code },'request failed');
    reply.header('Cache-Control','no-store').code(status).send({ error: { code, message, retryable: status === 429 || status === 503 }, meta: { requestId: request.id } });
  });
  app.setNotFoundHandler((request, reply) => reply.code(404).send({ error: { code: 'NOT_FOUND', message: 'Resource not found', retryable: false }, meta: { requestId: request.id } }));
  app.get('/healthz', { schema: { response: responses(envelope(object({ status: { const: 'ok' } }))) } }, async request => data(request,{ status: 'ok' }));
  app.get('/readyz', { schema: { response: responses(envelope(object({ status: { const: 'ready' } }))) } }, async request => {
    try { await pool.query('SELECT 1 FROM schema_migrations LIMIT 1'); } catch { throw new ApiError(503,'NOT_READY','Database migrations are not ready'); }
    return data(request,{ status: 'ready' });
  });
  app.get('/auth/providers', { schema: { summary: 'List configured web sign-in providers', response: responses(envelope(object({ providers: { type: 'array', items: object({ id: { enum: ['discord','oidc'] }, loginUrl: { const: '/auth/login' } }) } }))) } }, async request =>
    data(request,{ providers: config.discord ? [{ id: 'discord', loginUrl: '/auth/login' }] : config.oidc ? [{ id: 'oidc', loginUrl: '/auth/login' }] : [] }));
  if (config.discord) await registerDiscord(app,pool,config,options.authFetch);
  else await registerOIDC(app,pool,config);
  registerConnectorMachine(app,pool,config);
  registerOperationMachine(app,pool,config);
  if (config.devLogin) app.post('/auth/dev-login', { schema: { body: object({}), response: responses(envelope(object({ environment: { const: 'fixture' } }))) }, config: { rateLimit: { max: 10, timeWindow: '1 minute' } } }, async (request,reply) => localLogin(pool,config,request,reply));

  await app.register(async api => {
    api.addHook('onRequest', async request => authenticate(pool,config,request));
    api.addHook('preValidation', async request => { if (!['GET','HEAD','OPTIONS'].includes(request.method)) csrf(config,request); });
    registerApiCapacity(api,pool,config);
    const secured = { security: [{ session: [] }] };
    registerLifecycleRoutes(api,pool,config,options.hostVerifier ?? connectorVerifier(pool),options.mcpAvailable);
    registerConnectorAdmin(api,pool,config);
    registerAgentGrants(api,pool,config);
    registerOperationAdmin(api,pool,config);
    api.get('/session', { schema: { ...secured, response: responses(envelope(object({
      user: object({ id: uuid, displayName: text }), workspaces: { type: 'array', items: object({ id: uuid, name: text, role: { enum: ['owner','admin','operator','viewer'] } }) }, expiresAt: { type: 'string', format: 'date-time' }, csrfToken: text
    }))) } }, async request => {
      const result = await pool.query('SELECT w.id,w.name,m.role FROM workspaces w JOIN memberships m ON m.workspace_id=w.id WHERE m.user_id=$1 ORDER BY w.id',[userId(request)]);
      return data(request,{ user: { id: userId(request), displayName: request.principal!.displayName }, workspaces: result.rows, expiresAt: request.principal!.expiresAt.toISOString(), csrfToken: request.principal!.csrfToken });
    });
    api.post('/session/logout', { schema: { ...secured, body: object({}) } }, async (request,reply) => {
      await pool.query('UPDATE sessions SET revoked_at=now() WHERE token_hash=$1',[hash(request.cookies[cookieName(config)]!)]);
      reply.clearCookie(cookieName(config),{ path:'/', secure:config.origin.startsWith('https:'), httpOnly:true, sameSite:'lax' }); return reply.code(204).send();
    });
    api.get('/workspaces', { schema: { ...secured, querystring: listQuery, response: responses(collection(workspaceSchema)) } }, async request => {
      const query = request.query as ListQuery, limit = Number(query.limit ?? 50), scope = JSON.stringify([userId(request),'workspaces']);
      const after = readCursor(query.cursor,scope,config.cursorKey);
      const result = await pool.query('SELECT w.* FROM workspaces w JOIN memberships m ON m.workspace_id=w.id WHERE m.user_id=$1 AND ($2::uuid IS NULL OR w.id>$2) ORDER BY w.id LIMIT $3',[userId(request),after,limit+1]);
      const rows = result.rows.slice(0,limit);
      return data(request,{ items: rows.map(workspaceDTO), nextCursor: result.rows.length>limit ? cursor(rows.at(-1)!.id,scope,config.cursorKey) : null });
    });
    api.post('/workspaces', { schema: { ...secured, body: workspaceBody, response: responses(envelope(workspaceSchema),201) } }, async (request,reply) => {
      const key = request.headers['idempotency-key']; if (typeof key !== 'string') throw new ApiError(400,'IDEMPOTENCY_KEY_REQUIRED','Provide an Idempotency-Key');
      const value = await createWorkspace(pool,userId(request),(request.body as { name: string }).name,key,request.id);
      reply.header('ETag',`"${value.revision}"`).header('Location',`/api/v1/workspaces/${value.id}`).code(201); return data(request,value);
    });
    api.get('/workspaces/:workspaceId', { schema: { ...secured, params: workspaceParams, response: responses(envelope(workspaceSchema)) } }, async (request,reply) => {
      const value = workspaceDTO(await workspaceAccess(pool,(request.params as WorkspaceParams).workspaceId,userId(request))); reply.header('ETag',`"${value.revision}"`); return data(request,value);
    });
    api.patch('/workspaces/:workspaceId', { schema: { ...secured, params: workspaceParams, body: workspaceBody, response: responses(envelope(workspaceSchema)) } }, async (request,reply) => {
      const condition = request.headers['if-match'];
      if (condition === undefined) throw new ApiError(428,'REVISION_REQUIRED','Provide the current ETag in If-Match');
      if (typeof condition !== 'string' || !/^"[1-9][0-9]*"$/.test(condition) || !Number.isSafeInteger(Number(condition.slice(1,-1)))) throw new ApiError(400,'INVALID_REVISION','Use the current ETag');
      const value = await renameWorkspace(pool,(request.params as WorkspaceParams).workspaceId,userId(request),(request.body as { name:string }).name,Number(condition.slice(1,-1)),request.id);
      reply.header('ETag',`"${value.revision}"`); return data(request,value);
    });
    api.get('/workspaces/:workspaceId/servers', { schema: { ...secured, params: workspaceParams, querystring: listQuery, response: responses(collection(serverSchema)) } }, async request => {
      const { workspaceId } = request.params as WorkspaceParams; await workspaceAccess(pool,workspaceId,userId(request));
      const query = request.query as ListQuery, limit = Number(query.limit ?? 50), scope = JSON.stringify([userId(request),workspaceId,'servers']);
      const after = readCursor(query.cursor,scope,config.cursorKey);
      const result = await pool.query(`SELECT s.*,c.host_type FROM servers s JOIN connections c ON (c.workspace_id,c.id)=(s.workspace_id,s.connection_id)
        WHERE s.workspace_id=$1 AND ($2::uuid IS NULL OR s.id>$2) AND ($3 OR c.provenance<>'fixture') ORDER BY s.id LIMIT $4`,[workspaceId,after,config.fixtures,limit+1]);
      const rows = result.rows.slice(0,limit);
      return data(request,{ items: rows.map(serverDTO), nextCursor: result.rows.length>limit ? cursor(rows.at(-1)!.id,scope,config.cursorKey) : null });
    });
    api.get('/workspaces/:workspaceId/servers/:serverId', { schema: { ...secured, params: serverParams, response: responses(envelope(serverSchema)) } }, async (request,reply) => {
      const { workspaceId,serverId } = request.params as ServerParams; const value=serverDTO(await serverAccess(pool,config,workspaceId,serverId,userId(request))); reply.header('ETag',`"${value.revision}"`); return data(request,value);
    });
    api.get('/workspaces/:workspaceId/servers/:serverId/snapshot', { schema: { ...secured, params: serverParams, response: responses(envelope(snapshotSchema)) } }, async request => {
      const { workspaceId,serverId } = request.params as ServerParams; const server = await serverAccess(pool,config,workspaceId,serverId,userId(request),'status'); return data(request,await snapshot(pool,config,server));
    });
    api.get('/workspaces/:workspaceId/servers/:serverId/players', { schema: { ...secured, params: serverParams, response: responses(envelope(object({ serverId:uuid,items: { type:'array',items:playerSchema }, observedAt:{ type:['string','null'],format:'date-time' }, freshness:{ enum:['fresh','stale','unavailable'] }, availability:{enum:['available','unsupported','unavailable']},source:{ enum:['fixture','adapter'] } }))) } }, async request => {
      const { workspaceId,serverId } = request.params as ServerParams; const server = await serverAccess(pool,config,workspaceId,serverId,userId(request),'players');
      if(!server.capabilities.includes('get_online_players')) return data(request,{serverId,items:[],observedAt:null,freshness:'unavailable',availability:'unsupported',source:server.provenance});
      const observation = (await pool.query('SELECT * FROM observations WHERE workspace_id=$1 AND server_id=$2',[workspaceId,serverId])).rows[0];
      const current = await snapshot(pool,config,server); return data(request,{ serverId,items: current.freshness.state==='unavailable' ? [] : observation?.players ?? [], observedAt:current.observedAt,freshness:current.freshness.state,availability:current.freshness.state==='unavailable' ? 'unavailable' : 'available',source:current.source.kind });
    });
    api.get('/workspaces/:workspaceId/servers/:serverId/policies', { schema: { ...secured, params: serverParams, response: responses(envelope(policySchema)) } }, async (request,reply) => {
      const { workspaceId,serverId } = request.params as ServerParams; const value=policyDTO(await serverAccess(pool,config,workspaceId,serverId,userId(request))); reply.header('ETag',`"${value.revision}"`); return data(request,value);
    });
    api.get('/workspaces/:workspaceId/servers/:serverId/console', { schema: { ...secured, params: serverParams, querystring: listQuery, response: responses(collection(consoleSchema)) } }, async request => {
      const { workspaceId,serverId } = request.params as ServerParams; const server=await serverAccess(pool,config,workspaceId,serverId,userId(request),'logs');
      if(!server.capabilities.includes('read_console_logs')) throw new ApiError(409,'TOOL_UNSUPPORTED','This connection does not provide console history');
      const query = request.query as ListQuery, limit = Number(query.limit ?? 50), scope = JSON.stringify([userId(request),workspaceId,serverId,'console']);
      const after = readCursor(query.cursor,scope,config.cursorKey);
      const anchor = after ? (await pool.query('SELECT sequence FROM console_entries WHERE workspace_id=$1 AND server_id=$2 AND id=$3',[workspaceId,serverId,after])).rows[0] : null;
      if (after && !anchor) throw new ApiError(400,'INVALID_CURSOR','Console cursor is no longer available');
      const result = await pool.query('SELECT id,server_id,sequence,occurred_at,type,text FROM console_entries WHERE workspace_id=$1 AND server_id=$2 AND ($3::bigint IS NULL OR sequence>$3) ORDER BY sequence LIMIT $4',[workspaceId,serverId,anchor?.sequence ?? null,limit+1]);
      const rows = result.rows.slice(0,limit); return data(request,{ items:rows.map(row => ({id:row.id,serverId:row.server_id,sequence:row.sequence,occurredAt:row.occurred_at.toISOString(),type:row.type,text:row.text,operationId:null})),nextCursor:result.rows.length>limit ? cursor(rows.at(-1)!.id,scope,config.cursorKey) : null });
    });
    api.get('/workspaces/:workspaceId/entitlements', { schema: { ...secured, params:workspaceParams,response:responses(envelope(object({ workspaceId:uuid,instanceLimit:{type:'integer',minimum:0},planVersion:text,status:{enum:['active','suspended']} }))) } }, async request => {
      const { workspaceId } = request.params as WorkspaceParams; await workspaceAccess(pool,workspaceId,userId(request));
      const row = (await pool.query('SELECT * FROM workspace_entitlements WHERE workspace_id=$1',[workspaceId])).rows[0];
      if (!row) throw new ApiError(404,'NOT_FOUND','Resource not found'); return data(request,{workspaceId,instanceLimit:row.instance_limit,planVersion:row.plan_version,status:row.status});
    });
    api.get('/workspaces/:workspaceId/mcp-instances', { schema: { ...secured, params:workspaceParams,querystring:listQuery,response:responses(collection(instanceSchema)) } }, async request => {
      const {workspaceId} = request.params as WorkspaceParams; await workspaceAccess(pool,workspaceId,userId(request));
      const query=request.query as ListQuery,limit=Number(query.limit ?? 50),scope=JSON.stringify([userId(request),workspaceId,'instances']);
      const after=readCursor(query.cursor,scope,config.cursorKey);
      const result=await pool.query(`SELECT i.*,s.connection_id FROM mcp_instances i JOIN servers s ON (s.workspace_id,s.id)=(i.workspace_id,i.server_id)
        JOIN connections c ON (c.workspace_id,c.id)=(s.workspace_id,s.connection_id) JOIN policies p ON (p.workspace_id,p.server_id)=(s.workspace_id,s.id)
        WHERE i.workspace_id=$1 AND ($2::uuid IS NULL OR i.id>$2) AND ($3 OR c.provenance<>'fixture') AND p.rules->>'status'='allow' ORDER BY i.id LIMIT $4`,[workspaceId,after,config.fixtures,limit+1]);
      const rows=result.rows.slice(0,limit); return data(request,{items:rows.map(row=>instanceDTO(config,row)),nextCursor:result.rows.length>limit ? cursor(rows.at(-1)!.id,scope,config.cursorKey) : null});
    });
    api.get('/mcp-instances/:instanceId', { schema: { ...secured,params:instanceParams,response:responses(envelope(instanceSchema)) } }, async (request,reply) => { const value=instanceDTO(config,await instanceAccess(pool,config,(request.params as {instanceId:string}).instanceId,userId(request))); reply.header('ETag',`"${value.revision}"`); return data(request,value); });
    api.get('/mcp-instances/:instanceId/client-config', { schema: { ...secured,params:instanceParams,response:responses(envelope(object({client:{const:'antigravity'},authorization:{const:'oauth2'},configuration:object({mcpServers:object({sune:object({serverUrl:text})})})}))) } }, async request => {
      const row=await instanceAccess(pool,config,(request.params as {instanceId:string}).instanceId,userId(request));
      await adminAccess(pool,row.workspace_id,userId(request));
      if(!options.mcpAvailable)throw new ApiError(503,'MCP_NOT_READY','Agent authorization and live MCP transport are not enabled');
      if(row.state!=='ready')throw new ApiError(409,'INSTANCE_NOT_READY','Activate this instance first');
      return data(request,{client:'antigravity',authorization:'oauth2',configuration:{mcpServers:{sune:{serverUrl:config.origin+'/mcp/'+row.id}}}});
    });
  }, { prefix:'/api/v1' });
  // No MCP authentication, tool execution or host network requests exist in this foundation.
  app.all('/mcp/:instanceId', { schema: { hide:true } }, async () => { throw new ApiError(501,'MCP_NOT_IMPLEMENTED','Live MCP transport is not implemented yet'); });
  await app.ready(); return app;
}
