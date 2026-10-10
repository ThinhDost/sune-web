import { randomUUID } from 'node:crypto';
import type pg from 'pg';
import type { Config } from './config.js';
import { transaction } from './db.js';
import { ApiError, hash } from './security.js';
import { serverDTO, instanceDTO } from './reads.js';
import { policyDefaults } from './registry.js';
import { validateEndpoint, verifyHost, VerificationError, type HostVerifier, type HostBinding } from './host-verifier.js';

type Row=pg.QueryResultRow;
type Context={workspaceId:string;userId:string;requestId:string;method:string;path:string;key:string};
export type ConnectionInput={hostType:'panel'|'vps'|'rcon';mode:'connector'|'existing_mcp';endpoint?:string;credentialRef?:string};
const missing=()=>new ApiError(404,'NOT_FOUND','Resource not found');
const conflict=()=>new ApiError(412,'REVISION_CONFLICT','The resource changed; refresh before saving');
const time=(value:Date|null)=>value?.toISOString() ?? null;
export function connectionDTO(row:Row) { return {id:row.id,workspaceId:row.workspace_id,hostType:row.host_type,mode:row.mode,endpoint:row.endpoint,
  state:row.state,revision:row.revision,bindingVersion:row.binding_version,capabilities:row.capabilities,source:row.provenance,createdAt:time(row.created_at),updatedAt:time(row.updated_at)}; }
export function checkDTO(row:Row) { return {id:row.id,workspaceId:row.workspace_id,connectionId:row.connection_id,bindingVersion:row.binding_version,revision:row.revision,
  state:row.state,externalServerId:row.external_server_id,capabilities:row.capabilities,source:row.provenance,errorCode:row.error_code,
  startedAt:time(row.started_at),finishedAt:time(row.finished_at),validUntil:time(row.valid_until)}; }
export function revisionHeader(value:unknown) {
  if (value===undefined) throw new ApiError(428,'REVISION_REQUIRED','Provide the current ETag in If-Match');
  if (typeof value!=='string' || !/^"[1-9][0-9]*"$/.test(value) || !Number.isSafeInteger(Number(value.slice(1,-1)))) throw new ApiError(400,'INVALID_REVISION','Use the current ETag');
  return Number(value.slice(1,-1));
}
export function idempotencyKey(value:unknown) {
  if (value===undefined) throw new ApiError(400,'IDEMPOTENCY_KEY_REQUIRED','Provide an Idempotency-Key');
  if (typeof value!=='string' || !/^[\x21-\x7e]{16,128}$/.test(value)) throw new ApiError(400,'INVALID_IDEMPOTENCY_KEY','Use an opaque key with 16 to 128 ASCII characters');
  return value;
}
export async function adminAccess(db:Pick<pg.Pool,'query'>,workspaceId:string,userId:string,lock=false) {
  const row=(await db.query(`SELECT role FROM memberships WHERE workspace_id=$1 AND user_id=$2 ${lock?'FOR SHARE':''}`,[workspaceId,userId])).rows[0];
  if (!row) throw missing();
  if (!['owner','admin'].includes(row.role)) throw new ApiError(403,'ROLE_REQUIRED','An administrator must make this change');
  if (lock) await db.query('SELECT id FROM workspaces WHERE id=$1 FOR NO KEY UPDATE',[workspaceId]);
}
export async function prior(client:pg.Client,ctx:Context,body:unknown):Promise<string|null> {
  const bodyHash=hash(JSON.stringify(body));
  const row=(await client.query('SELECT * FROM idempotency_records WHERE principal_id=$1 AND method=$2 AND path=$3 AND key=$4 AND expires_at>now()',
    [ctx.userId,ctx.method,ctx.path,ctx.key])).rows[0];
  if (row && row.body_hash!==bodyHash) throw new ApiError(409,'IDEMPOTENCY_CONFLICT','This key was used for a different request');
  if (row) return row.resource_id;
  await client.query('DELETE FROM idempotency_records WHERE principal_id=$1 AND method=$2 AND path=$3 AND key=$4 AND expires_at<=now()',[ctx.userId,ctx.method,ctx.path,ctx.key]);
  return null;
}
export async function record(client:pg.Client,ctx:Context,body:unknown,id:string,action:string,type:string) {
  await client.query('INSERT INTO idempotency_records(principal_id,method,path,key,body_hash,resource_id) VALUES($1,$2,$3,$4,$5,$6)',
    [ctx.userId,ctx.method,ctx.path,ctx.key,hash(JSON.stringify(body)),id]);
  await audit(client,ctx,id,action,type);
}
async function audit(client:pg.Client,ctx:Pick<Context,'workspaceId'|'userId'|'requestId'>,id:string,action:string,type:string) {
  await client.query('INSERT INTO audit_events(workspace_id,id,actor_id,action,request_id,resource_type,resource_id) VALUES($1,$2,$3,$4,$5,$6,$7)',
    [ctx.workspaceId,randomUUID(),ctx.userId,action,ctx.requestId,type,id]);
}
async function connection(db:Pick<pg.Pool,'query'>,config:Config,workspaceId:string,id:string) {
  const row=(await db.query('SELECT * FROM connections WHERE workspace_id=$1 AND id=$2',[workspaceId,id])).rows[0];
  if (!row || (!config.fixtures && row.provenance==='fixture')) throw missing(); return row;
}
async function check(db:Pick<pg.Pool,'query'>,workspaceId:string,connectionId:string,id:string) {
  const row=(await db.query('SELECT * FROM connection_checks WHERE workspace_id=$1 AND connection_id=$2 AND id=$3',[workspaceId,connectionId,id])).rows[0];
  if (!row) throw missing(); return row;
}
async function credential(client:pg.Client,workspaceId:string,id:string) {
  if (!(await client.query("SELECT id FROM host_credential_refs WHERE workspace_id=$1 AND id=$2 AND state='active' FOR SHARE",[workspaceId,id])).rows[0]) throw new ApiError(404,'CREDENTIAL_NOT_FOUND','No active credential reference exists in this workspace');
}
const binding=(row:Row):HostBinding=>({workspaceId:row.workspace_id,connectionId:row.id,bindingVersion:row.binding_version,mode:row.mode,endpoint:row.endpoint,credentialRef:row.credential_ref});
function active(row:Row) { if(row.state==='revoked') throw new ApiError(409,'CONNECTION_REVOKED','Create a new connection after revocation'); }
function expected(row:Row,revision:number) { if(row.revision!==revision) throw conflict(); }

export async function getConnection(pool:pg.Pool,config:Config,workspaceId:string,id:string,userId:string) {
  await adminAccess(pool,workspaceId,userId); return connectionDTO(await connection(pool,config,workspaceId,id));
}
export async function getCheck(pool:pg.Pool,config:Config,workspaceId:string,connectionId:string,id:string,userId:string) {
  await adminAccess(pool,workspaceId,userId); await connection(pool,config,workspaceId,connectionId); return checkDTO(await check(pool,workspaceId,connectionId,id));
}
export async function createConnection(pool:pg.Pool,config:Config,ctx:Context,input:ConnectionInput) {
  const body={hostType:input.hostType,mode:input.mode,endpoint:input.mode==='existing_mcp'?validateEndpoint(input.endpoint!):null,credentialRef:input.credentialRef ?? null};
  return transaction(pool,async client=>{
    await adminAccess(client,ctx.workspaceId,ctx.userId,true);
    const old=await prior(client,ctx,body); if(old) return connectionDTO(await connection(client,config,ctx.workspaceId,old));
    if(body.credentialRef) await credential(client,ctx.workspaceId,body.credentialRef);
    const id=randomUUID();
    const row=(await client.query(`INSERT INTO connections(workspace_id,id,host_type,mode,endpoint,credential_ref,state,provenance)
      VALUES($1,$2,$3,$4,$5,$6,'draft','adapter') RETURNING *`,[ctx.workspaceId,id,body.hostType,body.mode,body.endpoint,body.credentialRef])).rows[0];
    await record(client,ctx,body,id,'connection.created','connection'); return connectionDTO(row);
  });
}
async function invalidate(client:pg.Client,workspaceId:string,id:string) {
  await client.query("UPDATE connection_checks SET state='cancelled',revision=revision+1,finished_at=now(),valid_until=NULL,error_code='BINDING_INVALIDATED' WHERE workspace_id=$1 AND connection_id=$2 AND state IN ('checking','succeeded')",[workspaceId,id]);
  await client.query(`UPDATE mcp_instances SET state='suspended',revision=revision+1,updated_at=now()
    WHERE workspace_id=$1 AND state<>'revoked' AND server_id IN (SELECT id FROM servers WHERE workspace_id=$1 AND connection_id=$2)`,[workspaceId,id]);
}
export async function updateConnection(pool:pg.Pool,config:Config,ctx:Context,id:string,input:{endpoint:string;credentialRef:string},revision:number) {
  const body={endpoint:validateEndpoint(input.endpoint),credentialRef:input.credentialRef,revision};
  return transaction(pool,async client=>{
    await adminAccess(client,ctx.workspaceId,ctx.userId,true); const row=await connection(client,config,ctx.workspaceId,id);
    if(await prior(client,ctx,body)) return connectionDTO(row); expected(row,revision); active(row);
    if(row.mode!=='existing_mcp') throw new ApiError(409,'CONNECTOR_BINDING_MANAGED','Connector binding is managed by enrollment');
    await credential(client,ctx.workspaceId,body.credentialRef); await invalidate(client,ctx.workspaceId,id);
    const updated=(await client.query("UPDATE connections SET endpoint=$3,credential_ref=$4,binding_version=binding_version+1,revision=revision+1,state='draft',capabilities='[]',updated_at=now() WHERE workspace_id=$1 AND id=$2 RETURNING *",[ctx.workspaceId,id,body.endpoint,body.credentialRef])).rows[0];
    await record(client,ctx,body,id,'connection.binding_changed','connection'); return connectionDTO(updated);
  });
}
export async function revokeConnection(pool:pg.Pool,config:Config,ctx:Context,id:string,revision:number) {
  const body={revision};
  return transaction(pool,async client=>{
    await adminAccess(client,ctx.workspaceId,ctx.userId,true); const row=await connection(client,config,ctx.workspaceId,id);
    if(await prior(client,ctx,body)) return connectionDTO(row); expected(row,revision);
    if(row.state!=='revoked') {
      await invalidate(client,ctx.workspaceId,id);
      await client.query("UPDATE connections SET state='revoked',revision=revision+1,binding_version=binding_version+1,capabilities='[]',updated_at=now() WHERE workspace_id=$1 AND id=$2",[ctx.workspaceId,id]);
    }
    await record(client,ctx,body,id,'connection.revoked','connection'); return connectionDTO(await connection(client,config,ctx.workspaceId,id));
  });
}
export async function runCheck(pool:pg.Pool,config:Config,ctx:Context,id:string,revision:number,verifier?:HostVerifier) {
  const body={revision};
  const start=await transaction(pool,async client=>{
    await adminAccess(client,ctx.workspaceId,ctx.userId,true); const row=await connection(client,config,ctx.workspaceId,id);
    const old=await prior(client,ctx,body); if(old) return {row,check:await check(client,ctx.workspaceId,id,old),replay:true};
    expected(row,revision); active(row); if(row.credential_ref) await credential(client,ctx.workspaceId,row.credential_ref);
    // A terminated Worker may leave a lease behind. Only an expired lease can be replaced.
    await client.query("UPDATE connection_checks SET state='failed',error_code='HOST_TIMEOUT',revision=revision+1,finished_at=now() WHERE workspace_id=$1 AND connection_id=$2 AND state='checking' AND started_at<now()-interval '30 seconds'",[ctx.workspaceId,id]);
    if((await client.query("SELECT id FROM connection_checks WHERE workspace_id=$1 AND connection_id=$2 AND state='checking'",[ctx.workspaceId,id])).rows[0]) throw new ApiError(409,'CHECK_IN_PROGRESS','Wait for or cancel the current check');
    const checkId=randomUUID();
    const created=(await client.query("INSERT INTO connection_checks(workspace_id,connection_id,id,binding_version,state,provenance) VALUES($1,$2,$3,$4,'checking',$5) RETURNING *",[ctx.workspaceId,id,checkId,row.binding_version,row.provenance])).rows[0];
    await client.query("UPDATE connections SET state='checking',revision=revision+1,capabilities='[]',updated_at=now() WHERE workspace_id=$1 AND id=$2",[ctx.workspaceId,id]);
    await record(client,ctx,body,checkId,'connection.check_started','connection_check'); return {row,check:created,replay:false};
  });
  if(start.replay) return checkDTO(start.check);
  let result:Awaited<ReturnType<typeof verifyHost>>|undefined,errorCode:string|null=null;
  try { result=await verifyHost(config,binding(start.row),verifier); } catch(error) { errorCode=(error as VerificationError).code; }
  const finished=await transaction(pool,async client=>{
    // Recheck current authority before accepting a host result; revocation may race network I/O.
    let lost=false; try { await adminAccess(client,ctx.workspaceId,ctx.userId,true); } catch(error) { if(error instanceof ApiError && [403,404].includes(error.status)) lost=true; else throw error; }
    if(lost) await client.query('SELECT id FROM workspaces WHERE id=$1 FOR NO KEY UPDATE',[ctx.workspaceId]);
    const row=await connection(client,config,ctx.workspaceId,id), current=await check(client,ctx.workspaceId,id,start.check.id);
    if(current.state!=='checking') return {current,lost};
    if(lost || row.binding_version!==start.row.binding_version || row.state==='revoked') {
      const cancelled=(await client.query("UPDATE connection_checks SET state='cancelled',revision=revision+1,error_code='BINDING_INVALIDATED',finished_at=now() WHERE workspace_id=$1 AND id=$2 RETURNING *",[ctx.workspaceId,current.id])).rows[0];
      if(row.state==='checking') await client.query("UPDATE connections SET state='draft',revision=revision+1,updated_at=now() WHERE workspace_id=$1 AND id=$2",[ctx.workspaceId,id]);
      return {current:cancelled,lost};
    }
    const bound=(await client.query('SELECT external_server_id FROM servers WHERE workspace_id=$1 AND connection_id=$2',[ctx.workspaceId,id])).rows[0];
    if(result && bound && result.externalServerId!==bound.external_server_id) { result=undefined; errorCode='SERVER_BINDING_MISMATCH'; }
    if(result && row.credential_ref && !(await client.query("SELECT id FROM host_credential_refs WHERE workspace_id=$1 AND id=$2 AND state='active' FOR SHARE",[ctx.workspaceId,row.credential_ref])).rows[0]) { result=undefined; errorCode='HOST_UNAUTHORIZED'; }
    const caps=result?.capabilities ?? [], source=result?.provenance ?? row.provenance;
    const updated=(await client.query(`UPDATE connection_checks SET state=$3,revision=revision+1,external_server_id=$4,capabilities=$5,provenance=$6,error_code=$7,finished_at=now(),
      valid_until=CASE WHEN $3='succeeded' THEN now()+interval '5 minutes' ELSE NULL END WHERE workspace_id=$1 AND id=$2 RETURNING *`,
      [ctx.workspaceId,current.id,result?'succeeded':'failed',result?.externalServerId ?? null,JSON.stringify(caps),source,errorCode])).rows[0];
    await client.query('UPDATE connections SET state=$3,revision=revision+1,capabilities=$4,provenance=$5,updated_at=now() WHERE workspace_id=$1 AND id=$2',
      [ctx.workspaceId,id,result?'ready':'unreachable',JSON.stringify(caps),source]);
    await audit(client,ctx,current.id,result?'connection.check_succeeded':'connection.check_failed','connection_check'); return {current:updated,lost};
  });
  if(finished.lost) throw missing(); return checkDTO(finished.current);
}
export async function cancelCheck(pool:pg.Pool,config:Config,ctx:Context,id:string,checkId:string,revision:number) {
  const body={revision}; return transaction(pool,async client=>{
    await adminAccess(client,ctx.workspaceId,ctx.userId,true); await connection(client,config,ctx.workspaceId,id);
    const row=await check(client,ctx.workspaceId,id,checkId); if(await prior(client,ctx,body)) return checkDTO(row); expected(row,revision);
    if(row.state!=='checking') throw new ApiError(409,'CHECK_FINISHED','This check is already finished');
    const updated=(await client.query("UPDATE connection_checks SET state='cancelled',revision=revision+1,error_code='CHECK_CANCELLED',finished_at=now() WHERE workspace_id=$1 AND id=$2 RETURNING *",[ctx.workspaceId,checkId])).rows[0];
    await client.query("UPDATE connections SET state='draft',revision=revision+1,capabilities='[]',updated_at=now() WHERE workspace_id=$1 AND id=$2 AND binding_version=$3 AND state='checking'",[ctx.workspaceId,id,row.binding_version]);
    await record(client,ctx,body,checkId,'connection.check_cancelled','connection_check'); return checkDTO(updated);
  });
}
function name(value:string) {
  const normalized=value.trim().normalize('NFC');
  if(!normalized || [...normalized].length>48 || /[\u0000-\u001f\u007f]/.test(normalized)) throw new ApiError(400,'INVALID_NAME','Use 1 to 48 visible characters'); return normalized;
}
async function registered(client:pg.Client,config:Config,workspaceId:string,id:string) {
  const row=(await client.query('SELECT s.*,c.host_type,c.provenance FROM servers s JOIN connections c ON (c.workspace_id,c.id)=(s.workspace_id,s.connection_id) WHERE s.workspace_id=$1 AND s.id=$2',[workspaceId,id])).rows[0];
  if(!row || (!config.fixtures && row.provenance==='fixture')) throw missing(); return row;
}
async function checkedBinding(client:pg.Client,config:Config,workspaceId:string,connectionId:string,checkId:string) {
  const row=await connection(client,config,workspaceId,connectionId), proof=await check(client,workspaceId,connectionId,checkId);
  if(row.state!=='ready' || proof.state!=='succeeded' || proof.binding_version!==row.binding_version || !proof.valid_until || proof.valid_until.getTime()<=Date.now()) throw new ApiError(409,'CONNECTION_VERIFICATION_REQUIRED','Run a new connection check before registering this server');
  if(row.credential_ref) await credential(client,workspaceId,row.credential_ref);
  return {row,proof};
}
export async function createServer(pool:pg.Pool,config:Config,ctx:Context,input:{name:string;connectionId:string;checkId:string},verifier?:HostVerifier) {
  const body={name:name(input.name),connectionId:input.connectionId,checkId:input.checkId};
  const start=await transaction(pool,async client=>{
    await adminAccess(client,ctx.workspaceId,ctx.userId,true); const old=await prior(client,ctx,body);
    if(old) return {existing:serverDTO(await registered(client,config,ctx.workspaceId,old))};
    return {binding:await checkedBinding(client,config,ctx.workspaceId,input.connectionId,input.checkId)};
  });
  if(start.existing) return start.existing;
  let verified:Awaited<ReturnType<typeof verifyHost>>;
  try { verified=await verifyHost(config,binding(start.binding!.row),verifier); }
  catch { throw new ApiError(503,'HOST_REVERIFICATION_FAILED','The host could not be reverified; run a new connection check'); }
  return transaction(pool,async client=>{
    await adminAccess(client,ctx.workspaceId,ctx.userId,true); const old=await prior(client,ctx,body);
    if(old) return serverDTO(await registered(client,config,ctx.workspaceId,old));
    const current=await checkedBinding(client,config,ctx.workspaceId,input.connectionId,input.checkId);
    if(current.row.binding_version!==start.binding!.row.binding_version || verified.externalServerId!==current.proof.external_server_id || verified.provenance!==current.proof.provenance || JSON.stringify(verified.capabilities)!==JSON.stringify(current.proof.capabilities)) throw new ApiError(409,'SERVER_BINDING_MISMATCH','The verified server binding changed; run a new connection check');
    if((await client.query('SELECT id FROM servers WHERE workspace_id=$1 AND connection_id=$2',[ctx.workspaceId,input.connectionId])).rows[0]) throw new ApiError(409,'CONNECTION_ALREADY_REGISTERED','This connection already has a registered server');
    if((await client.query('SELECT id FROM servers WHERE workspace_id=$1 AND normalized_name=$2',[ctx.workspaceId,body.name.toLowerCase()])).rows[0]) throw new ApiError(409,'NAME_CONFLICT','A server with this name already exists');
    const id=randomUUID();
    await client.query('INSERT INTO servers(workspace_id,id,name,normalized_name,connection_id,external_server_id) VALUES($1,$2,$3,$4,$5,$6)',[ctx.workspaceId,id,body.name,body.name.toLowerCase(),input.connectionId,verified.externalServerId]);
    await client.query('INSERT INTO policies(workspace_id,server_id,rules) VALUES($1,$2,$3)',[ctx.workspaceId,id,JSON.stringify(policyDefaults)]);
    await record(client,ctx,body,id,'server.registered','server'); return serverDTO(await registered(client,config,ctx.workspaceId,id));
  });
}
export async function renameServer(pool:pg.Pool,config:Config,ctx:Context,id:string,input:{name:string},revision:number) {
  const body={name:name(input.name),revision}; return transaction(pool,async client=>{
    await adminAccess(client,ctx.workspaceId,ctx.userId,true); const row=await registered(client,config,ctx.workspaceId,id);
    if(await prior(client,ctx,body)) return serverDTO(row); expected(row,revision);
    if((await client.query('SELECT id FROM servers WHERE workspace_id=$1 AND normalized_name=$2 AND id<>$3',[ctx.workspaceId,body.name.toLowerCase(),id])).rows[0]) throw new ApiError(409,'NAME_CONFLICT','A server with this name already exists');
    await client.query('UPDATE servers SET name=$3,normalized_name=$4,revision=revision+1 WHERE workspace_id=$1 AND id=$2',[ctx.workspaceId,id,body.name,body.name.toLowerCase()]);
    await record(client,ctx,body,id,'server.renamed','server'); return serverDTO(await registered(client,config,ctx.workspaceId,id));
  });
}
async function instance(client:pg.Client,config:Config,workspaceId:string,id:string) {
  const row=(await client.query('SELECT i.*,s.connection_id,c.provenance FROM mcp_instances i JOIN servers s ON (s.workspace_id,s.id)=(i.workspace_id,i.server_id) JOIN connections c ON (c.workspace_id,c.id)=(s.workspace_id,s.connection_id) WHERE i.workspace_id=$1 AND i.id=$2',[workspaceId,id])).rows[0];
  if(!row || (!config.fixtures && row.provenance==='fixture')) throw missing(); return row;
}
export async function createInstance(pool:pg.Pool,config:Config,ctx:Context,serverId:string) {
  const body={serverId}; return transaction(pool,async client=>{
    await adminAccess(client,ctx.workspaceId,ctx.userId,true); const old=await prior(client,ctx,body); if(old) return instanceDTO(config,await instance(client,config,ctx.workspaceId,old));
    const server=await registered(client,config,ctx.workspaceId,serverId), host=await connection(client,config,ctx.workspaceId,server.connection_id);
    if(host.state!=='ready') throw new ApiError(409,'CONNECTION_NOT_READY','Verify the connection before creating an instance');
    if((await client.query("SELECT id FROM mcp_instances WHERE workspace_id=$1 AND server_id=$2 AND state<>'revoked'",[ctx.workspaceId,serverId])).rows[0]) throw new ApiError(409,'INSTANCE_EXISTS','An active instance already exists for this server');
    const entitlement=(await client.query('SELECT * FROM workspace_entitlements WHERE workspace_id=$1 FOR SHARE',[ctx.workspaceId])).rows[0];
    const count=(await client.query("SELECT count(*)::int AS n FROM mcp_instances WHERE workspace_id=$1 AND state<>'revoked'",[ctx.workspaceId])).rows[0].n;
    if(!entitlement || entitlement.status!=='active' || count>=entitlement.instance_limit) throw new ApiError(409,'INSTANCE_LIMIT','The workspace has reached its technical instance limit');
    const id=randomUUID(); await client.query("INSERT INTO mcp_instances(workspace_id,id,server_id,state,binding_version) VALUES($1,$2,$3,'draft',$4)",[ctx.workspaceId,id,serverId,host.binding_version]);
    await record(client,ctx,body,id,'mcp_instance.created','mcp_instance'); return instanceDTO(config,await instance(client,config,ctx.workspaceId,id));
  });
}
export async function changeInstance(pool:pg.Pool,config:Config,ctx:Context,id:string,state:'ready'|'suspended'|'revoked',revision:number,mcpAvailable=false) {
  const body={state,revision}; return transaction(pool,async client=>{
    await adminAccess(client,ctx.workspaceId,ctx.userId,true); const row=await instance(client,config,ctx.workspaceId,id);
    if(await prior(client,ctx,body)) return instanceDTO(config,row); expected(row,revision);
    if(row.state==='revoked' && state!=='revoked') throw new ApiError(409,'INSTANCE_REVOKED','Create a new instance after revocation');
    if(state==='ready') {
      if(!mcpAvailable) throw new ApiError(503,'MCP_NOT_READY','Agent authorization and live MCP transport are not enabled');
      const host=await connection(client,config,ctx.workspaceId,row.connection_id);
      const entitlement=(await client.query('SELECT status FROM workspace_entitlements WHERE workspace_id=$1 FOR SHARE',[ctx.workspaceId])).rows[0];
      if(host.state!=='ready' || host.binding_version!==row.binding_version || !host.capabilities.includes('get_server_status') || entitlement?.status!=='active') throw new ApiError(409,'INSTANCE_NOT_READY','Verify the original server binding before activation');
    }
    if(row.state!==state) await client.query('UPDATE mcp_instances SET state=$3,revision=revision+1,updated_at=now() WHERE workspace_id=$1 AND id=$2',[ctx.workspaceId,id,state]);
    await record(client,ctx,body,id,`mcp_instance.${state}`,'mcp_instance'); return instanceDTO(config,await instance(client,config,ctx.workspaceId,id));
  });
}
