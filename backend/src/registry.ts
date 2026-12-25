import { object, uuid } from './schema.js';
export const policyDefaults = { status: 'allow', players: 'allow', logs: 'allow', messages: 'block', commands: 'block', restart: 'approval', moderate: 'approval', stop: 'approval', restore: 'block', delete: 'block' };
export const tools = [
  { name: 'get_server_status', group: 'status', readOnly: true, input: object({}) },
  { name: 'get_online_players', group: 'players', readOnly: true, input: object({}) },
  { name: 'read_console_logs', group: 'logs', readOnly: true, input: object({ limit: { type: 'integer', minimum: 1, maximum: 100 } }, ['limit']) },
  { name: 'get_operation', group: 'status', readOnly: true, input: object({ operationId: uuid }) },
  { name: 'save_world', group: 'commands', readOnly: false, input: object({requestId:uuid}) },
  { name: 'run_command', group: 'commands', readOnly: false, input: object({requestId:uuid,command:{type:'string',minLength:1,maxLength:250,pattern:'^[^\\u0000-\\u001f\\u007f-\\u009f\\u2028\\u2029;]+$'}}) },
  { name: 'start_server', group: 'restart', readOnly: false, input: object({}) },
  { name: 'restart_server', group: 'restart', readOnly: false, input: object({ requireEmpty: { type: 'boolean' } }) },
  { name: 'stop_server', group: 'stop', readOnly: false, input: object({}) },
  { name: 'send_message', group: 'messages', readOnly: false, input: object({requestId:uuid,message:{type:'string',minLength:1,maxLength:300,pattern:'^[^\\u0000-\\u001f\\u007f-\\u009f\\u2028\\u2029]+$'},target:object({kind:{const:'broadcast'}})}) },
  { name: 'kick_player', group: 'moderate', readOnly: false, input: object({ uuid, reason: { type: 'string', maxLength: 300 } }, ['uuid']) },
  { name: 'ban_player', group: 'moderate', readOnly: false, input: object({ uuid, reason: { type: 'string', maxLength: 300 } }, ['uuid']) },
  { name: 'whitelist_player', group: 'moderate', readOnly: false, input: object({ uuid }) }
] as const;
// Only send_message, save_world and tier-allowlisted run_command have approved dispatch.
// Lifecycle, arbitrary console, shell, file deletion and restore remain unsupported.
export const metricNames = ['tps','memoryUsedBytes','memoryTotalBytes','cpuPercent','pingMs','uptimeSeconds','playersOnline','maxPlayers'] as const;
export const metricsSchema = object(Object.fromEntries(metricNames.map(name => [name, { type: ['number','null'], minimum: 0, ...(name === 'tps' ? { maximum: 20 } : name === 'cpuPercent' ? { maximum: 100 } : {}) }])));
export const snapshotSchema = object({
  serverId: uuid, observedAt: { type: ['string','null'], format: 'date-time' }, receivedAt: { type: ['string','null'], format: 'date-time' },
  source: object({ kind: { enum: ['adapter','fixture'] }, connectionId: uuid, adapterVersion: { type: ['string','null'] } }),
  connectionState: { enum: ['connected','unreachable','unauthorized','revoked'] }, serverState: { enum: ['online','offline','starting','stopping','unknown'] },
  freshness: object({ state: { enum: ['fresh','stale','unavailable'] }, maxAgeSeconds: { type: 'integer' } }), metrics: metricsSchema,
  metricAvailability: { type: 'object', additionalProperties: { enum: ['unsupported','no_sample','stale'] } },
  software: { type: ['string','null'] }, world: { type: ['string','null'] }, lastRestartAt: { type: ['string','null'], format: 'date-time' },
  mspt: { type: ['number','null'], minimum: 0 },
  plugins: { type: ['array','null'], items: { type: 'string' } },
  capabilities: { type: 'array', items: object({ tool: { type: 'string' }, supported: { type: 'boolean' }, reason: { type: ['string','null'] }, revision: { type: 'integer' }, features: { type: 'array', items: { type: 'string' } } }) }
}, ['serverId','observedAt','receivedAt','source','connectionState','serverState','freshness','metrics','metricAvailability','software','world','lastRestartAt','capabilities']);
export const playerSchema = object({ uuid: { type: ['string','null'], format: 'uuid' }, name: { type: 'string' }, gameRole: { type: ['string','null'] }, sessionStartedAt: { type: ['string','null'], format: 'date-time' }, pingMs: { type: ['number','null'], minimum: 0 } });
