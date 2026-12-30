import { createHash } from 'node:crypto';
import type pg from 'pg';
import type { Config } from './config.js';
import { ApiError } from './security.js';
import { metricNames, policyDefaults, tools } from './registry.js';
import { writeTools, type WriteTool } from './operation-contract.js';
import { extractAllowedModsFromRules, normalizeStoredCapabilities } from './server-capabilities.js';

export async function workspaceAccess(pool: pg.Pool, workspaceId: string, userId: string) {
  const result = await pool.query('SELECT w.*,m.role FROM workspaces w JOIN memberships m ON m.workspace_id=w.id WHERE w.id=$1 AND m.user_id=$2',[workspaceId,userId]);
  if (!result.rows[0]) throw new ApiError(404,'NOT_FOUND','Resource not found');
  return result.rows[0];
}
export async function serverAccess(pool: pg.Pool, config: Config, workspaceId: string, serverId: string, userId: string, policy?: string) {
  const result = await pool.query(`SELECT s.*,c.host_type,c.provenance,c.state AS connection_state,c.binding_version,c.capabilities,p.rules,p.revision AS policy_revision,m.role
    FROM servers s JOIN memberships m ON m.workspace_id=s.workspace_id JOIN connections c ON (c.workspace_id,c.id)=(s.workspace_id,s.connection_id)
    JOIN policies p ON (p.workspace_id,p.server_id)=(s.workspace_id,s.id) WHERE s.workspace_id=$1 AND s.id=$2 AND m.user_id=$3`,[workspaceId,serverId,userId]);
  const row = result.rows[0]; if (!row || (!config.fixtures && row.provenance==='fixture')) throw new ApiError(404,'NOT_FOUND','Resource not found');
  if (policy && row.rules[policy] !== 'allow') throw new ApiError(403,'POLICY_BLOCKED','This read tool is blocked');
  return row;
}
export function workspaceDTO(row: pg.QueryResultRow) { return { id:row.id,name:row.name,revision:row.revision,createdAt:row.created_at.toISOString() }; }
export function serverDTO(row: pg.QueryResultRow) { return { id:row.id,workspaceId:row.workspace_id,name:row.name,connectionId:row.connection_id,hostType:row.host_type,externalServerId:row.external_server_id,revision:row.revision,createdAt:row.created_at.toISOString() }; }
export function capabilities(server:pg.QueryResultRow) { return tools.map(tool => {
  const isWrite=writeTools.includes(tool.name as WriteTool);
  const supported=(tool.name==='get_operation' || tool.name==='get_server_capabilities')
    ? server.capabilities?.includes('get_server_status') || server.capabilities?.includes(tool.name)
    : (tool.readOnly || isWrite) && server.capabilities?.includes(tool.name);
  return {tool:tool.name,supported:Boolean(supported),reason:supported?null:isWrite?'HOST_WRITE_UNAVAILABLE':tool.readOnly?'UNSUPPORTED':'NOT_IMPLEMENTED',revision:server.binding_version,features:[]};
}); }
function deterministicEntryId(serverId: string, index: number, occurredAt: string, text: string) {
  const hex = createHash('sha256').update(`${serverId}:${index}:${occurredAt}:${text}`).digest('hex');
  return `${hex.slice(0,8)}-${hex.slice(8,12)}-4${hex.slice(13,16)}-a${hex.slice(17,20)}-${hex.slice(20,32)}`;
}
export function consoleEntriesFromObservation(serverId: string, observation: pg.QueryResultRow | undefined, limit = 50) {
  const raw = observation?.payload?.recentLogs;
  if (!Array.isArray(raw)) return [];
  const slice = raw.slice(-Math.max(1, Math.min(limit, 100)));
  return slice.map((entry: { occurredAt?: string; type?: string; text?: string }, index: number) => {
    const occurredAt = typeof entry?.occurredAt === 'string' && Number.isFinite(Date.parse(entry.occurredAt))
      ? new Date(entry.occurredAt).toISOString() : new Date().toISOString();
    const type = entry?.type === 'WARNING' || entry?.type === 'ERROR' ? entry.type : 'INFO';
    const text = typeof entry?.text === 'string' ? entry.text.slice(0, 240) : '';
    return {
      id: deterministicEntryId(serverId, index, occurredAt, text),
      serverId,
      sequence: String(index + 1),
      occurredAt,
      type,
      text,
      operationId: null
    };
  }).filter(item => item.text.length > 0);
}
export function snapshotFromObservation(config: Config, server: pg.QueryResultRow, observation: pg.QueryResultRow | undefined) {
  if (!observation || observation.binding_version!==server.binding_version || (!config.fixtures && observation.source_kind==='fixture')) {
    return {
      serverId:server.id, observedAt:null,receivedAt:null,source:{kind:server.provenance,connectionId:server.connection_id,adapterVersion:null},
      connectionState:server.connection_state==='revoked' ? 'revoked' : 'unreachable',serverState:'unknown',freshness:{state:'unavailable',maxAgeSeconds:30},
      metrics:Object.fromEntries(metricNames.map(name => [name,null])),metricAvailability:Object.fromEntries(metricNames.map(name => [name,'no_sample'])),
      software:null,world:null,lastRestartAt:null,mspt:null,plugins:null,serverCapabilities:null,capabilities:capabilities(server)
    };
  }
  const data = observation.payload;
  const age = Date.now()-observation.observed_at.getTime();
  const fresh = observation.connection_state==='connected' && server.connection_state==='ready' && age>=-5000 && age<=30000;
  const metrics = Object.fromEntries(metricNames.map(name => [name,data.metrics[name] ?? null]));
  const availability = Object.fromEntries(metricNames.filter(name => metrics[name]===null || !fresh).map(name => [name,metrics[name]===null ? 'unsupported' : 'stale']));
  return {
    serverId:server.id,observedAt:observation.observed_at.toISOString(),receivedAt:observation.received_at.toISOString(),
    source:{kind:observation.source_kind,connectionId:server.connection_id,adapterVersion:data.adapterVersion ?? null},
    connectionState:server.connection_state==='revoked' ? 'revoked' : server.connection_state==='unreachable' ? 'unreachable' : observation.connection_state,
    serverState:data.serverState,freshness:{state:fresh ? 'fresh' : 'stale',maxAgeSeconds:30},metrics,metricAvailability:availability,
    software:data.software ?? null,world:data.world ?? null,lastRestartAt:data.lastRestartAt ?? null,
    mspt:typeof data.mspt==='number' ? data.mspt : null,
    plugins:Array.isArray(data.plugins) ? data.plugins : null,
    serverCapabilities:normalizeStoredCapabilities(data.serverCapabilities,data.software,data.plugins),
    capabilities:capabilities(server)
  };
}
export async function snapshot(pool: pg.Pool, config: Config, server: pg.QueryResultRow) {
  const result = await pool.query('SELECT * FROM observations WHERE workspace_id=$1 AND server_id=$2',[server.workspace_id,server.id]);
  return snapshotFromObservation(config, server, result.rows[0]);
}
export function policyDTO(server: pg.QueryResultRow) {
  const rules = server.rules ?? policyDefaults;
  return { serverId:server.id,revision:server.policy_revision,rules,allowedMods:extractAllowedModsFromRules(rules),effectiveTools:capabilities(server).map(tool => ({tool:tool.tool,mode:rules[tools.find(item=>item.name===tool.tool)!.group],supported:tool.supported,reason:tool.reason})) };
}
export async function instanceAccess(pool: pg.Pool, config: Config, instanceId: string, userId: string) {
  const result = await pool.query(`SELECT i.*,s.connection_id,c.provenance FROM mcp_instances i
    JOIN memberships m ON m.workspace_id=i.workspace_id JOIN servers s ON (s.workspace_id,s.id)=(i.workspace_id,i.server_id)
    JOIN connections c ON (c.workspace_id,c.id)=(s.workspace_id,s.connection_id) JOIN policies p ON (p.workspace_id,p.server_id)=(s.workspace_id,s.id)
    WHERE i.id=$1 AND m.user_id=$2 AND p.rules->>'status'='allow'`,[instanceId,userId]);
  const row = result.rows[0]; if (!row || (!config.fixtures && row.provenance==='fixture')) throw new ApiError(404,'NOT_FOUND','Resource not found'); return row;
}
export function instanceDTO(config: Config, row: pg.QueryResultRow) { return { id:row.id,workspaceId:row.workspace_id,serverId:row.server_id,connectionId:row.connection_id,endpoint:config.origin+'/mcp/'+row.id,state:row.state,revision:row.revision,bindingVersion:row.binding_version,toolRegistryVersion:row.tool_registry_version,createdAt:row.created_at.toISOString(),updatedAt:row.updated_at.toISOString() }; }
