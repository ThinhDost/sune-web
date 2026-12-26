import { randomUUID } from 'node:crypto';
import type pg from 'pg';
import { OAuthAuthorizationServer, OAuthResourceServer, AuthorizationError, OAuthError } from '@cloudflare/workers-oauth-provider';
import type { Config } from './config.js';
import { transaction } from './db.js';
import { ApiError, hash, equal } from './security.js';
import { cookieName, sessionPrincipal } from './sessions.js';
import { adminAccess } from './lifecycle.js';
import { serverAccess } from './reads.js';
import { agentAccess, type AgentProps } from './agent-access.js';
import { mcpGateway } from './mcp-gateway.js';
import { emitOAuthDiagnostic,type OAuthDiagnosticSink } from './oauth-diagnostics.js';

export type OAuthEnv={OAUTH_KV:unknown};
type ExecutionContext=Parameters<OAuthAuthorizationServer<OAuthEnv>['fetch']>[2];
const UUID='[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';
export function oauthInstanceId(path:string) {
  return new RegExp(`^(?:/mcp/|/\\.well-known/oauth-protected-resource/mcp/|/\\.well-known/oauth-authorization-server/oauth/)(${UUID})$`).exec(path)?.[1]
    ?? new RegExp(`^/oauth/(${UUID})/(?:authorize|token|register)$`).exec(path)?.[1];
}
const escape=(value:string)=>value.replace(/[&<>"']/g,char=>`&#${char.charCodeAt(0)};`);
const secureHeaders={'cache-control':'no-store','referrer-policy':'no-referrer','x-content-type-options':'nosniff','x-frame-options':'DENY'};
const failure=(status:number,code:string)=>Response.json({error:code},{status,headers:secureHeaders});
function webCookie(request:Request,config:Config) {
  const values=(request.headers.get('cookie') ?? '').split(';').map(value=>value.trim()).filter(value=>value.startsWith(cookieName(config)+'='));
  if(values.length!==1)return undefined;try{return decodeURIComponent(values[0]!.slice(cookieName(config).length+1));}catch{return undefined;}
}
async function consentInstance(pool:pg.Pool,config:Config,id:string,userId:string) {
  const row=(await pool.query(`SELECT i.*,s.name,c.state AS connection_state,c.binding_version AS current_binding,c.provenance,e.status AS entitlement_status
    FROM mcp_instances i JOIN servers s ON (s.workspace_id,s.id)=(i.workspace_id,i.server_id)
    JOIN connections c ON (c.workspace_id,c.id)=(s.workspace_id,s.connection_id)
    JOIN memberships m ON m.workspace_id=i.workspace_id AND m.user_id=$2 JOIN workspace_entitlements e ON e.workspace_id=i.workspace_id
    WHERE i.id=$1 AND ($3 OR c.provenance<>'fixture')`,[id,userId,config.fixtures])).rows[0];
  if(!row)throw new ApiError(404,'NOT_FOUND','Resource not found');await adminAccess(pool,row.workspace_id,userId);
  if(row.state!=='ready' || row.connection_state!=='ready' || row.binding_version!==row.current_binding || row.entitlement_status!=='active') throw new ApiError(409,'INSTANCE_NOT_READY','Activate a verified instance before authorizing a client');
  await serverAccess(pool,config,row.workspace_id,row.server_id,userId,'status');return row;
}
async function guarded<T>(pool:pg.Pool,kind:string,path:string,raw:string,run:(client:pg.Client)=>Promise<{value:T;consume:boolean}>,userId?:string) {
  const key=hash(JSON.stringify([kind,path,raw]));
  return transaction(pool,async client=>{
    if(kind!=='consent') await client.query('INSERT INTO auth_exchange_guards(key_hash) VALUES($1) ON CONFLICT DO NOTHING',[key]);
    const row=(await client.query('SELECT * FROM auth_exchange_guards WHERE key_hash=$1 AND expires_at>now() FOR UPDATE',[key])).rows[0];
    if(!row || row.used_at || (kind==='consent' && row.user_id!==userId)) return failure(400,'invalid_grant') as T;
    const result=await run(client);if(result.consume)await client.query('UPDATE auth_exchange_guards SET used_at=now() WHERE key_hash=$1',[key]);return result.value;
  });
}

export async function agentOAuth(request:Request,pool:pg.Pool,config:Config,env:OAuthEnv,ctx:ExecutionContext,diagnostics?:OAuthDiagnosticSink):Promise<Response> {
  const path=new URL(request.url).pathname,id=oauthInstanceId(path);if(!id)return failure(404,'not_found');
  const resource=config.origin+'/mcp/'+id,issuer=config.origin+'/oauth/'+id;
  const authorization=new OAuthAuthorizationServer<OAuthEnv>({issuer,resources:[resource],authorizeEndpoint:issuer+'/authorize',tokenEndpoint:issuer+'/token',clientRegistrationEndpoint:issuer+'/register',
    scopesSupported:['mcp:read','mcp:write'],accessTokenTTL:900,refreshTokenTTL:7*86400,clientRegistrationTTL:7*86400,allowTokenExchangeGrant:false,clientIdMetadataDocumentEnabled:false,
    onError:error=>{emitOAuthDiagnostic(error,diagnostics);return Response.json({error:error.code,error_description:'The authorization request could not be completed'},{status:error.status,headers:{...error.headers,...secureHeaders}});},
    tokenExchangeCallback:async options=>{
      try{const live=await agentAccess(pool,config,id,options.props as AgentProps,options.clientId);
        if(options.requestedScope.some(scope=>!live.grant_scopes.includes(scope)))throw new ApiError(403,'WRITE_SCOPE_REQUIRED','Authorize the requested scope');}catch(error){
        if(error instanceof ApiError && [401,403,404].includes(error.status))throw new OAuthError('invalid_grant',{description:'Authorize this instance again'});
        throw new OAuthError('temporarily_unavailable',{description:'Retry authorization later',statusCode:503});
      }
      if(options.resource!==resource || !options.requestedScope.includes('mcp:read')) throw new OAuthError('invalid_grant',{description:'Authorize this instance again'});
    },
    clientRegistrationCallback:({clientMetadata})=>{
      if(clientMetadata.software_statement || clientMetadata.jwks || clientMetadata.jwks_uri || typeof clientMetadata.client_name!=='string' || clientMetadata.client_name.length>100) return {code:'invalid_client_metadata',description:'Supply a bounded client name and standard registration metadata'};
    }
  });
  const helpers=authorization.getOAuthApi(env);
  try {
    if(path===new URL(issuer).pathname+'/authorize') {
      let principal;try{principal=await sessionPrincipal(pool,webCookie(request,config));}catch(error){
        if(error instanceof ApiError && error.status===401 && request.method==='GET') {
          // This stays on the configured origin; Discord still owns its fixed callback.
          return new Response(null,{status:302,headers:{...secureHeaders,location:config.origin+'/auth/login?returnTo='+encodeURIComponent(path+new URL(request.url).search)}});
        }throw error;
      }
      const instance=await consentInstance(pool,config,id,principal.userId);
      if(request.method==='GET') {
        const authRequest=await helpers.parseAuthRequest(request);
        if(authRequest.resource!==resource || !authRequest.codeChallenge || authRequest.codeChallengeMethod!=='S256' || authRequest.scope.some(scope=>!['mcp:read','mcp:write'].includes(scope)) || !authRequest.scope.includes('mcp:read')) return failure(400,'invalid_request');
        const details=await helpers.describeConsent(authRequest),consent=await helpers.beginConsent(authRequest);
        await pool.query("INSERT INTO auth_exchange_guards(key_hash,user_id,expires_at) VALUES($1,$2,now()+interval '10 minutes')",[hash(JSON.stringify(['consent',path,consent.handle])),principal.userId]);
        const headers=consent.headers;for(const [key,value]of Object.entries(secureHeaders))headers.set(key,value);
        // no-referrer makes native HTML form POSTs send Origin:null. Keep the
        // same-origin proof while withholding OAuth URLs from external clients.
        headers.set('Referrer-Policy','same-origin');
        headers.set('Content-Type','text/html; charset=utf-8');
        // Chrome applies form-action to the approval redirect as well. Permit
        // only the origin of the exact redirect URI validated by the provider.
        const redirectOrigin=new URL(details.redirectUri).origin;
        headers.set('Content-Security-Policy',`default-src 'none'; form-action 'self' ${redirectOrigin}; frame-ancestors 'none'; base-uri 'none'`);
        const writes=authRequest.scope.includes('mcp:write');
        return new Response(`<!doctype html><html lang="vi"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Cấp quyền MCP — Sune</title><h1>Cho phép ${escape(details.clientName)} ${writes?'đọc và đề nghị thay đổi':'đọc'} ${escape(instance.name)}?</h1><p>Tên client do ứng dụng tự đăng ký, chưa được Sune xác minh.</p><p>Quyền: đọc trạng thái, người chơi và log khi server hỗ trợ và chính sách cho phép. ${writes?'Có thể đề nghị gửi thông báo hoặc lưu world. Mỗi yêu cầu vẫn phải được admin duyệt riêng trên Sune; Agent không tự phê duyệt.':'Không cấp quyền thay đổi server.'}</p><p>Kết quả đăng nhập sẽ gửi tới <strong>${escape(details.redirectHost)}</strong>.</p>${details.redirectIsLoopback?'<p>Đây là ứng dụng trên máy của bạn. Chỉ tiếp tục nếu bạn vừa yêu cầu kết nối.</p>':''}<form method="post"><input type="hidden" name="handle" value="${escape(consent.handle)}"><input type="hidden" name="csrf" value="${escape(principal.csrfToken)}"><button name="decision" value="approve">${writes?'Cho phép đọc và đề nghị':'Cho phép đọc'}</button> <button name="decision" value="deny">Từ chối</button></form></html>`,{headers});
      }
      if(request.method!=='POST')return failure(405,'method_not_allowed');
      if(!/^application\/x-www-form-urlencoded(?:;|$)/i.test(request.headers.get('content-type') ?? ''))return failure(415,'unsupported_media_type');
      const form=new URLSearchParams(await request.text());
      if([...form.keys()].some(key=>!['handle','decision','csrf'].includes(key)) || ['handle','decision','csrf'].some(key=>form.getAll(key).length!==1))return failure(400,'invalid_request');
      if(request.headers.get('origin')!==config.origin || !equal(form.get('csrf') ?? '',principal.csrfToken))return failure(403,'csrf_rejected');
      const handle=form.get('handle')!,decision=form.get('decision');if(!['approve','deny'].includes(decision ?? ''))return failure(400,'invalid_request');
      return guarded(pool,'consent',path,handle,async client=>{
        await adminAccess(client,instance.workspace_id,principal.userId,true);
        const current=await consentInstance(client as unknown as pg.Pool,config,id,principal.userId);
        if(decision==='deny') {const denied=await helpers.denyConsent(request,handle);return {value:new Response(null,{status:302,headers:denied.headers}),consume:true};}
        const approved=await helpers.approveConsent(request,handle);
        if(approved.request.resource!==resource || !approved.request.scope.includes('mcp:read') || approved.request.scope.some(scope=>!['mcp:read','mcp:write'].includes(scope)))return {value:failure(400,'invalid_scope'),consume:true};
        const scopes=[...new Set(approved.request.scope)];
        const count=(await client.query("SELECT count(*)::int AS n FROM agent_grants WHERE instance_id=$1 AND user_id=$2 AND state='active' AND expires_at>now()",[id,principal.userId])).rows[0].n;
        if(count>=32)throw new ApiError(409,'GRANT_LIMIT','Revoke an old client before authorizing another');
        const consentDetails=await helpers.describeConsent(approved.request).catch(()=>null);
        const agentName=consentDetails?.clientName?consentDetails.clientName.replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029]/g,'').replace(/\s+/g,' ').trim().slice(0,48)||null:null;
        const grantId=randomUUID(),props:AgentProps={grantId,workspaceId:current.workspace_id,instanceId:id,bindingVersion:current.binding_version,userId:principal.userId};
        await client.query("UPDATE agent_grants SET state='revoked',revision=revision+1 WHERE workspace_id=$1 AND instance_id=$2 AND user_id=$3 AND client_id=$4 AND state='active'",[current.workspace_id,id,principal.userId,approved.request.clientId]);
        await client.query("INSERT INTO agent_grants(workspace_id,instance_id,id,user_id,client_id,binding_version,state,expires_at,scopes,agent_name) VALUES($1,$2,$3,$4,$5,$6,'active',now()+interval '7 days',$7,$8)",[current.workspace_id,id,grantId,principal.userId,approved.request.clientId,current.binding_version,scopes,agentName]);
        const completed=await helpers.completeAuthorization({request:approved.request,userId:principal.userId,metadata:{grantId},scope:scopes,props});
        await client.query('INSERT INTO audit_events(workspace_id,id,actor_id,action,request_id,resource_type,resource_id) VALUES($1,$2,$3,$4,$5,$6,$7)',[current.workspace_id,randomUUID(),principal.userId,'agent_grant.authorized',randomUUID(),'agent_grant',grantId]);
        approved.headers.set('Location',completed.redirectTo);return {value:new Response(null,{status:302,headers:approved.headers}),consume:true};
      },principal.userId);
    }
    if(path===new URL(issuer).pathname+'/token' && request.method==='POST') {
      if(!/^application\/x-www-form-urlencoded(?:;|$)/i.test(request.headers.get('content-type') ?? ''))return failure(415,'unsupported_media_type');
      const form=new URLSearchParams(await request.clone().text()),kind=form.get('grant_type'),raw=form.get(kind==='authorization_code'?'code':'refresh_token');
      if([...form.keys()].some(key=>form.getAll(key).length>1))return failure(400,'invalid_request');
      // RFC 7009 uses the same token endpoint in this provider. Persist token
      // denial in PostgreSQL so KV replication cannot resurrect the revoked token.
      if(!kind && form.get('token')) {
        const token=form.get('token')!;if(token.length>4096)return failure(400,'invalid_request');
        const validated=await authorization.validateToken<AgentProps>(resource,token,env);
        const response=await authorization.fetch(request,env,ctx);
        if(response.status===200) {
          await pool.query('INSERT INTO auth_exchange_guards(key_hash,used_at) VALUES($1,now()) ON CONFLICT(key_hash) DO UPDATE SET used_at=now()',[hash(JSON.stringify(['revoked-token',token]))]);
          if(validated && validated.clientId===form.get('client_id')) await pool.query("UPDATE agent_grants SET state='revoked',revision=revision+1 WHERE id=$1 AND state='active'",[validated.props.grantId]);
        }return response;
      }
      if(!['authorization_code','refresh_token'].includes(kind ?? '') || !raw || raw.length>4096 || form.get('resource')!==resource)return failure(400,'invalid_request');
      if((await pool.query('SELECT 1 FROM auth_exchange_guards WHERE key_hash=$1 AND used_at IS NOT NULL AND expires_at>now()',[hash(JSON.stringify(['revoked-token',raw]))])).rowCount)return failure(400,'invalid_grant');
      return guarded(pool,kind!,path,raw,async()=>{const response=await authorization.fetch(request,env,ctx);return {value:response,consume:response.status===200};});
    }
    if(path.startsWith('/mcp/') || path.startsWith('/.well-known/oauth-protected-resource/')) {
      const protectedResource=new OAuthResourceServer<OAuthEnv,AgentProps>({resourceMetadata:{resource,authorization_servers:[issuer],resource_name:'Sune Minecraft MCP'},requiredScopes:['mcp:read'],
        validateToken:()=>async(audience,raw)=>{
          if((await pool.query('SELECT 1 FROM auth_exchange_guards WHERE key_hash=$1 AND used_at IS NOT NULL AND expires_at>now()',[hash(JSON.stringify(['revoked-token',raw]))])).rowCount)return null;
          const validated=await authorization.validateToken<AgentProps>(audience,raw,env);if(!validated || !validated.scope.includes('mcp:read'))return null;
          try{await agentAccess(pool,config,id,validated.props,validated.clientId);}catch(error){if(error instanceof ApiError && [401,403,404].includes(error.status))return null;throw error;}
          return validated;
        },handler:{fetch:async(req,_env,resourceContext)=>mcpGateway(req,pool,config,id,resourceContext.props,resourceContext.auth.clientId,resourceContext.auth.scope)}});
      return protectedResource.fetch(request,env,ctx);
    }
    return authorization.fetch(request,env,ctx);
  }catch(error){
    if(error instanceof AuthorizationError)return failure(400,'invalid_request');
    if(error instanceof ApiError)return failure(error.status,error.code);
    return failure(503,'temporarily_unavailable');
  }
}
