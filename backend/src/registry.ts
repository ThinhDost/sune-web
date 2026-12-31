import { object, uuid } from './schema.js';
export const policyDefaults = { status: 'allow', players: 'allow', logs: 'allow', messages: 'block', commands: 'block', restart: 'approval', moderate: 'approval', stop: 'approval', restore: 'block', delete: 'block' };
export const tools = [
  { name: 'get_server_status', group: 'status', readOnly: true, input: object({}) },
  { name: 'get_online_players', group: 'players', readOnly: true, input: object({}) },
  { name: 'read_console_logs', group: 'logs', readOnly: true, input: object({ limit: { type: 'integer', minimum: 1, maximum: 100 } }, ['limit']) },
  { name: 'get_server_capabilities', group: 'status', readOnly: true, input: object({}) },
  { name: 'get_operation', group: 'status', readOnly: true, input: object({ operationId: uuid }) },
  { name: 'save_world', group: 'commands', readOnly: false, input: object({requestId:uuid}) },
  { name: 'run_command', group: 'commands', readOnly: false, input: object({requestId:uuid,command:{type:'string',minLength:1,maxLength:250,pattern:'^[^\\u0000-\\u001f\\u007f-\\u009f\\u2028\\u2029;]+$'}}) },
  { name: 'stage_event_scene', group: 'commands', readOnly: false, input: object({requestId:uuid,sceneId:uuid,title:{type:'string',minLength:1,maxLength:64},theme:{enum:['festival','boss','mystery','rescue','custom']},durationSec:{type:'integer',minimum:10,maximum:300},guardMobGriefing:{type:'boolean'},restoreWeather:{type:'boolean'},modNamespaces:{type:'array',maxItems:12,items:{type:'string'}},beats:{type:'array',minItems:1,maxItems:24,items:object({atSec:{type:'integer',minimum:0,maximum:300},command:{type:'string',minLength:1,maxLength:250},caption:{type:'string',minLength:1,maxLength:80}},['atSec','command'])}},['requestId','sceneId','title','theme','durationSec','beats']) },
  { name: 'rollback_scene', group: 'commands', readOnly: false, input: object({requestId:uuid,sceneId:uuid,reason:{type:'string',minLength:1,maxLength:120}},['requestId','sceneId']) },
  { name: 'stage_schematic', group: 'commands', readOnly: false, input: object({requestId:uuid,slug:{type:'string',minLength:2,maxLength:48},title:{type:'string',minLength:1,maxLength:64},description:{type:'string',maxLength:160},theme:{enum:['sakura','nordic','blood_moon','classic','custom']},size:{type:'array',minItems:3,maxItems:3,items:{type:'integer',minimum:3,maximum:96}},palette:{type:'object',additionalProperties:{type:'string'}},ops:{type:'array',minItems:1,maxItems:96,items:{type:'object',additionalProperties:true}}},['requestId','slug','title','size','palette','ops']) },
  { name: 'start_server', group: 'restart', readOnly: false, input: object({}) },
  { name: 'restart_server', group: 'restart', readOnly: false, input: object({ requireEmpty: { type: 'boolean' } }) },
  { name: 'stop_server', group: 'stop', readOnly: false, input: object({}) },
  { name: 'send_message', group: 'messages', readOnly: false, input: object({requestId:uuid,message:{type:'string',minLength:1,maxLength:300,pattern:'^[^\\u0000-\\u001f\\u007f-\\u009f\\u2028\\u2029]+$'},target:object({kind:{const:'broadcast'}})}) },
  { name: 'kick_player', group: 'moderate', readOnly: false, input: object({ uuid, reason: { type: 'string', maxLength: 300 } }, ['uuid']) },
  { name: 'ban_player', group: 'moderate', readOnly: false, input: object({ uuid, reason: { type: 'string', maxLength: 300 } }, ['uuid']) },
  { name: 'whitelist_player', group: 'moderate', readOnly: false, input: object({ uuid }) }
] as const;
// Only send_message, save_world, tier-allowlisted run_command and Showrunner scene tools have approved dispatch.
// Lifecycle, arbitrary console, shell, file deletion and restore remain unsupported.
export const metricNames = ['tps','memoryUsedBytes','memoryTotalBytes','cpuPercent','pingMs','uptimeSeconds','playersOnline','maxPlayers'] as const;
export const metricsSchema = object(Object.fromEntries(metricNames.map(name => [name, { type: ['number','null'], minimum: 0, ...(name === 'tps' ? { maximum: 20 } : name === 'cpuPercent' ? { maximum: 100 } : {}) }])));
const serverCapabilitiesSchema = object({
  loader: { enum: ['vanilla','paper','fabric','forge','neoforge','unknown'] },
  mcVersion: { type: ['string','null'] },
  installedMods: { type: 'array', items: { type: 'string' } },
  curatedProps: { type: 'array', items: object({ namespace: { type: 'string' }, label: { type: 'string' }, entityPrefix: { type: 'string' }, itemPrefix: { type: 'string' }, griefWarning: { type: 'boolean' } }) }
});
export const snapshotSchema = object({
  serverId: uuid, observedAt: { type: ['string','null'], format: 'date-time' }, receivedAt: { type: ['string','null'], format: 'date-time' },
  source: object({ kind: { enum: ['adapter','fixture'] }, connectionId: uuid, adapterVersion: { type: ['string','null'] } }),
  connectionState: { enum: ['connected','unreachable','unauthorized','revoked'] }, serverState: { enum: ['online','offline','starting','stopping','unknown'] },
  freshness: object({ state: { enum: ['fresh','stale','unavailable'] }, maxAgeSeconds: { type: 'integer' } }), metrics: metricsSchema,
  metricAvailability: { type: 'object', additionalProperties: { enum: ['unsupported','no_sample','stale'] } },
  software: { type: ['string','null'] }, world: { type: ['string','null'] }, lastRestartAt: { type: ['string','null'], format: 'date-time' },
  mspt: { type: ['number','null'], minimum: 0 },
  plugins: { type: ['array','null'], items: { type: 'string' } },
  serverCapabilities: { anyOf: [{ type: 'null' }, serverCapabilitiesSchema] },
  capabilities: { type: 'array', items: object({ tool: { type: 'string' }, supported: { type: 'boolean' }, reason: { type: ['string','null'] }, revision: { type: 'integer' }, features: { type: 'array', items: { type: 'string' } } }) }
}, ['serverId','observedAt','receivedAt','source','connectionState','serverState','freshness','metrics','metricAvailability','software','world','lastRestartAt','capabilities']);
export const playerSchema = object({ uuid: { type: ['string','null'], format: 'uuid' }, name: { type: 'string' }, gameRole: { type: ['string','null'] }, sessionStartedAt: { type: ['string','null'], format: 'date-time' }, pingMs: { type: ['number','null'], minimum: 0 } });
