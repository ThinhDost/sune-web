import type pg from 'pg';
import type { Config } from './config.js';
import { ApiError } from './security.js';
import { serverAccess } from './reads.js';

export type AgentProps={grantId:string;workspaceId:string;instanceId:string;bindingVersion:number;userId:string};
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
export async function agentAccess(pool:pg.Pool,config:Config,instanceId:string,props:AgentProps,clientId:string) {
  if(!props || ![props.grantId,props.workspaceId,props.instanceId,props.userId].every(value=>typeof value==='string' && uuid.test(value)) || !Number.isSafeInteger(props.bindingVersion) || props.instanceId!==instanceId) throw new ApiError(401,'AGENT_GRANT_INVALID','Authorize this MCP instance again');
  const row=(await pool.query(`SELECT i.server_id,c.capabilities,g.scopes AS grant_scopes,g.agent_name AS grant_agent_name,g.allowed_tiers AS grant_allowed_tiers FROM agent_grants g
    JOIN mcp_instances i ON (i.workspace_id,i.id)=(g.workspace_id,g.instance_id)
    JOIN memberships m ON (m.workspace_id,m.user_id)=(g.workspace_id,g.user_id)
    JOIN servers s ON (s.workspace_id,s.id)=(i.workspace_id,i.server_id)
    JOIN connections c ON (c.workspace_id,c.id)=(s.workspace_id,s.connection_id)
    JOIN workspace_entitlements e ON e.workspace_id=i.workspace_id
    WHERE g.workspace_id=$1 AND g.id=$2 AND g.instance_id=$3 AND g.user_id=$4 AND g.client_id=$5
      AND g.state='active' AND g.expires_at>now() AND i.state='ready' AND c.state='ready'
      AND g.binding_version=$6 AND i.binding_version=$6 AND c.binding_version=$6
      AND m.role IN ('owner','admin') AND e.status='active' AND ($7 OR c.provenance<>'fixture')`,
    [props.workspaceId,props.grantId,instanceId,props.userId,clientId,props.bindingVersion,config.fixtures])).rows[0];
  if(!row) throw new ApiError(401,'AGENT_GRANT_INVALID','Authorize this MCP instance again');
  return {...await serverAccess(pool,config,props.workspaceId,row.server_id,props.userId,'status'),
    grant_scopes:row.grant_scopes as string[],
    grant_agent_name:(row.grant_agent_name as string|null) ?? null,
    grant_allowed_tiers:(row.grant_allowed_tiers as ('world'|'moderation'|'operator')[]) ?? []};
}
