import type { FastifyInstance } from 'fastify';
import type pg from 'pg';
import type { Config } from './config.js';
import { ApiError } from './security.js';
import { acquireCapacity,type CapacityLease } from './capacity.js';
import { workspaceAccess,instanceAccess } from './reads.js';
import { connectorCapacityScope } from './connector.js';

const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export async function releaseCapacity(lease:CapacityLease|undefined) {
  // Preserve the primary result if DB cleanup fails. The durable lease expires.
  try{await lease?.release();}catch{/* No raw driver error, credential or scope ID is logged. */}
}
export function registerApiCapacity(api:FastifyInstance,pool:pg.Pool,config:Config) {
  const leases=new WeakMap<object,CapacityLease>();
  api.addHook('preValidation',async request=>{
    const path=request.routeOptions.url ?? '';
    const body=request.body as Record<string,unknown>|undefined;
    // Keep recovery/admin revocation available when ordinary work is saturated.
    // All original session, CSRF, role, revision and domain checks still apply.
    if(request.method==='POST' && (path.endsWith('/session/logout') || path.endsWith('/revoke') || path.endsWith('/cancel') ||
      path.endsWith('/decision') && body?.decision==='reject') ||
      request.method==='PATCH' && path.includes('/mcp-instances/') && ['suspended','revoked'].includes(String(body?.state)))return;
    const params=request.params as Record<string,string>;
    for(const [key,value] of Object.entries(params))if(key.endsWith('Id') && !uuid.test(value))throw new ApiError(400,'INVALID_REQUEST','Request does not match the API contract');
    const userId=request.principal!.userId;
    let workspaceId:string|undefined;
    if(params.workspaceId)workspaceId=(await workspaceAccess(pool,params.workspaceId,userId)).id;
    if(params.instanceId) {
      const instance=await instanceAccess(pool,config,params.instanceId,userId);
      if(workspaceId && workspaceId!==instance.workspace_id)throw new ApiError(404,'NOT_FOUND','Resource not found');
      workspaceId=instance.workspace_id;
    }
    leases.set(request,await acquireCapacity(pool,{kind:'api',...(workspaceId?{workspaceId}:{})}));
  });
  api.addHook('onResponse',async request=>{await releaseCapacity(leases.get(request));leases.delete(request);});
}
export function registerMachineCapacity(app:FastifyInstance,pool:pg.Pool,config:Config) {
  const leases=new WeakMap<object,CapacityLease>();
  app.addHook('preValidation',async request=>{
    const match=/^\/api\/v1\/connectors\/([^/?]+)\/(?:reports|jobs\/poll)$/.exec(request.url.split('?')[0]!);
    if(request.method!=='POST' || !match)return;
    if(!uuid.test(match[1]!))throw new ApiError(400,'INVALID_REQUEST','Request does not match the API contract');
    if(request.headers.origin!==undefined && request.headers.origin!==config.origin)throw new ApiError(403,'ORIGIN_REJECTED','Use the configured Sune origin');
    const raw=typeof request.headers.authorization==='string'?/^Bearer ([A-Za-z0-9_-]{43})$/.exec(request.headers.authorization)?.[1]:undefined;
    if(!raw)throw new ApiError(401,'CONNECTOR_UNAUTHORIZED','Use a connector credential');
    const {workspaceId}=await connectorCapacityScope(pool,match[1]!,raw);
    leases.set(request,await acquireCapacity(pool,{kind:'connector',workspaceId}));
  });
  app.addHook('onResponse',async request=>{await releaseCapacity(leases.get(request));leases.delete(request);});
}
