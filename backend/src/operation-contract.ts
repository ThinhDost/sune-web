import { createHash } from 'node:crypto';

// Shared, dependency-free contract: Worker, Node API and host connector use it.
export type WriteTool='send_message'|'save_world'|'run_command';
export type CommandTier='world'|'moderation'|'operator';
export type AgentRole='observer'|'steward'|'moderator'|'builder'|'full'|'custom';
export type WriteArguments={message:string;target:{kind:'broadcast'}}|{command:string}|Record<string,never>;
export type OperationJob={operationId:string;connectorId:string;connectionId:string;deploymentId:string;serverId:string;
  bindingVersion:number;policyRevision:number;tool:WriteTool;arguments:WriteArguments;payloadHash:string;expiresAt:string;actorLabel?:string};
export const writeTools:WriteTool[]=['send_message','save_world','run_command'];
export const commandTiers:CommandTier[]=['world','moderation','operator'];
export const MAX_FILL_VOLUME=4096;

const tier1World=new Set(['time','weather','difficulty','gamerule','save-all']);
const tier2Moderation=new Set(['kick','ban','pardon','whitelist']);
const tier3Operator=new Set(['gamemode','tp','teleport','give','summon','effect','enchant','xp','experience','title','playsound','particle','setblock','fill']);
const controlPattern=/[\u0000-\u001f\u007f-\u009f\u2028\u2029]/;

export function sanitizeActorLabel(raw:unknown):string|null {
  if(typeof raw!=='string')return null;
  const cleaned=raw.replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029"\\]/g,'').replace(/\s+/g,' ').trim().slice(0,24);
  return cleaned.length?cleaned:null;
}

export function agentRole(tiers:readonly string[]|null|undefined):AgentRole {
  const unique=[...new Set((tiers ?? []).filter((t):t is CommandTier=>commandTiers.includes(t as CommandTier)))].sort();
  const key=unique.join(',');
  if(!key)return 'observer';
  if(key==='world')return 'steward';
  if(key==='moderation,world')return 'moderator';
  if(key==='operator,world')return 'builder';
  if(key==='moderation,operator,world')return 'full';
  return 'custom';
}

function parseCoord(token:string):{rel:boolean;value:number}|null {
  if(token==='~')return {rel:true,value:0};
  const rel=/^~(-?\d+)$/.exec(token);
  if(rel) {const n=Number(rel[1]);return Number.isSafeInteger(n) && Math.abs(n)<=30000000?{rel:true,value:n}:null;}
  if(/^-?\d+$/.test(token)) {const n=Number(token);return Number.isSafeInteger(n) && Math.abs(n)<=30000000?{rel:false,value:n}:null;}
  return null;
}

function validateFillBounds(tokens:string[]) {
  if(tokens.length<8)throw new Error('OPERATION_ARGUMENTS_INVALID');
  const coords=tokens.slice(1,7).map(parseCoord);
  if(coords.some(c=>!c))throw new Error('OPERATION_ARGUMENTS_INVALID');
  const [x1,y1,z1,x2,y2,z2]=coords as {rel:boolean;value:number}[];
  if(x1!.rel!==x2!.rel || y1!.rel!==y2!.rel || z1!.rel!==z2!.rel)throw new Error('OPERATION_ARGUMENTS_INVALID');
  const dx=Math.abs(x2!.value-x1!.value)+1,dy=Math.abs(y2!.value-y1!.value)+1,dz=Math.abs(z2!.value-z1!.value)+1;
  if(dx>MAX_FILL_VOLUME || dy>MAX_FILL_VOLUME || dz>MAX_FILL_VOLUME || dx*dy*dz>MAX_FILL_VOLUME)throw new Error('OPERATION_ARGUMENTS_INVALID');
}

export function classifyMinecraftCommand(raw:unknown):{tier:CommandTier;command:string} {
  if(typeof raw!=='string' || controlPattern.test(raw) || raw.includes(';'))throw new Error('OPERATION_ARGUMENTS_INVALID');
  let command=raw.trim();
  if(command.startsWith('/'))command=command.slice(1).trim();
  const length=[...command].length;
  if(length<1 || length>250)throw new Error('OPERATION_ARGUMENTS_INVALID');
  const tokens=command.split(/\s+/);
  const verb=tokens[0]!.toLowerCase();
  if(!verb || verb.includes(':'))throw new Error('OPERATION_ARGUMENTS_INVALID');
  if(tier1World.has(verb))return {tier:'world',command};
  if(tier2Moderation.has(verb)) {
    if((verb==='kick' || verb==='ban') && (!tokens[1] || /^@[ae](\[|$)/i.test(tokens[1])))throw new Error('OPERATION_ARGUMENTS_INVALID');
    return {tier:'moderation',command};
  }
  if(tier3Operator.has(verb)) {
    if(verb==='fill')validateFillBounds(tokens);
    return {tier:'operator',command};
  }
  throw new Error('OPERATION_ARGUMENTS_INVALID');
}

export function operationGroup(tool:WriteTool,args?:unknown):'messages'|'commands'|'moderate' {
  if(tool==='send_message')return 'messages';
  if(tool==='run_command' && args && typeof args==='object' && !Array.isArray(args) && typeof (args as {command?:unknown}).command==='string') {
    try{if(classifyMinecraftCommand((args as {command:string}).command).tier==='moderation')return 'moderate';}catch{/* fall through */}
  }
  return 'commands';
}
export const uuidPattern=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export function canonicalArguments(tool:WriteTool,input:unknown):WriteArguments {
  if(!input || typeof input!=='object' || Array.isArray(input))throw new Error('OPERATION_ARGUMENTS_INVALID');
  const args=input as Record<string,unknown>;
  if(tool==='save_world' && Object.keys(args).length===0)return {};
  if(tool==='run_command') {
    if(Object.keys(args).join(',')!=='command')throw new Error('OPERATION_ARGUMENTS_INVALID');
    return {command:classifyMinecraftCommand(args.command).command};
  }
  if(tool!=='send_message' || Object.keys(args).sort().join(',')!=='message,target' || typeof args.message!=='string' ||
    [...args.message].length<1 || [...args.message].length>300 || controlPattern.test(args.message) ||
    !args.target || typeof args.target!=='object' || Array.isArray(args.target) || Object.keys(args.target).join(',')!=='kind' ||
    (args.target as {kind:unknown}).kind!=='broadcast')throw new Error('OPERATION_ARGUMENTS_INVALID');
  return {message:args.message,target:{kind:'broadcast'}};
}
export function jobHash(job:Omit<OperationJob,'payloadHash'|'expiresAt'>) {
  return createHash('sha256').update(JSON.stringify([job.operationId,job.connectorId,job.connectionId,job.deploymentId,job.serverId,
    job.bindingVersion,job.policyRevision,job.tool,canonicalArguments(job.tool,job.arguments)])).digest('hex');
}
export function validateJob(value:unknown,identity:{connectorId:string;connectionId:string;deploymentId:string;bindingVersion:number}):OperationJob {
  if(!value || typeof value!=='object')throw new Error('OPERATION_JOB_INVALID');
  const job=value as OperationJob;
  if(![job.operationId,job.serverId,job.connectorId,job.connectionId,job.deploymentId].every(id=>typeof id==='string' && uuidPattern.test(id)) ||
    job.connectorId!==identity.connectorId || job.connectionId!==identity.connectionId || job.deploymentId!==identity.deploymentId || job.bindingVersion!==identity.bindingVersion ||
    !Number.isSafeInteger(job.policyRevision) || job.policyRevision<1 || !writeTools.includes(job.tool) ||
    typeof job.expiresAt!=='string' || !Number.isFinite(Date.parse(job.expiresAt)) || job.payloadHash!==jobHash(job) ||
    (job.actorLabel!==undefined && (typeof job.actorLabel!=='string' || job.actorLabel.length<1 || job.actorLabel.length>24 || controlPattern.test(job.actorLabel) || /["\\]/.test(job.actorLabel))))throw new Error('OPERATION_JOB_INVALID');
  canonicalArguments(job.tool,job.arguments);return job;
}
