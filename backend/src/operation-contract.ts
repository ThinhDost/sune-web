import { createHash } from 'node:crypto';
import { validateSchematicBlueprint, type SchematicBlueprint } from './schematic-compiler.js';

// Shared, dependency-free contract: Worker, Node API and host connector use it.
export type WriteTool='send_message'|'save_world'|'run_command'|'stage_event_scene'|'rollback_scene'|'stage_schematic';
export type CommandTier='world'|'moderation'|'operator';
export type AgentRole='observer'|'steward'|'moderator'|'builder'|'full'|'custom';
export type SceneTheme='festival'|'boss'|'mystery'|'rescue'|'custom';
export type SceneBeat={atSec:number;command:string;caption?:string};
export type SceneBlueprint={
  sceneId:string;
  title:string;
  theme:SceneTheme;
  durationSec:number;
  guardMobGriefing:boolean;
  restoreWeather:boolean;
  modNamespaces:string[];
  beats:SceneBeat[];
};
export type RollbackSceneArguments={sceneId:string;reason?:string};
export type WriteArguments={message:string;target:{kind:'broadcast'}}|{command:string}|SceneBlueprint|RollbackSceneArguments|SchematicBlueprint|Record<string,never>;
export type OperationJob={operationId:string;connectorId:string;connectionId:string;deploymentId:string;serverId:string;
  bindingVersion:number;policyRevision:number;tool:WriteTool;arguments:WriteArguments;payloadHash:string;expiresAt:string;actorLabel?:string};
export const writeTools:WriteTool[]=['send_message','save_world','run_command','stage_event_scene','rollback_scene','stage_schematic'];
export const commandTiers:CommandTier[]=['world','moderation','operator'];
export const MAX_FILL_VOLUME=4096;
export const MAX_SCENE_BEATS=24;
export const MAX_SCENE_DURATION_SEC=300;
export const MIN_SCENE_DURATION_SEC=10;
export const MAX_SCENE_SUMMONS=12;

const tier1World=new Set(['time','weather','difficulty','gamerule','save-all']);
const tier2Moderation=new Set(['kick','ban','pardon','whitelist']);
const tier3Operator=new Set(['gamemode','tp','teleport','give','summon','effect','enchant','xp','experience','title','playsound','particle','setblock','fill','bossbar','tellraw']);
const sceneThemes=new Set<SceneTheme>(['festival','boss','mystery','rescue','custom']);
const modRefVerbs=new Set(['summon','give','setblock','fill','particle','playsound','effect','enchant']);
const controlPattern=/[\u0000-\u001f\u007f-\u009f\u2028\u2029]/;
const suneBossbarId=/^sune:[a-z0-9_.-]{1,48}$/;
const safeTargetPattern=/^(?:@[aprs](?:\[[^\]]{1,64}\])?|[A-Za-z0-9_]{1,16})$/;
const modNamespaceToken=/^([a-z][a-z0-9_-]{1,31}):[a-z0-9_./-]+$/i;
const modSlugPattern=/^[a-z][a-z0-9_-]{1,31}$/;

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

function assertSafeJsonTextNode(node:unknown,depth=0):void {
  if(depth>10)throw new Error('OPERATION_ARGUMENTS_INVALID');
  if(typeof node==='string' || typeof node==='number' || typeof node==='boolean')return;
  if(Array.isArray(node)){for(const item of node)assertSafeJsonTextNode(item,depth+1);return;}
  if(!node || typeof node!=='object')throw new Error('OPERATION_ARGUMENTS_INVALID');
  const record=node as Record<string,unknown>;
  for(const [key,val] of Object.entries(record)) {
    const lower=key.toLowerCase();
    if(lower==='clickevent' || lower==='click_event') {
      const action=val && typeof val==='object' && !Array.isArray(val)?String((val as {action?:unknown}).action ?? '').toLowerCase():'';
      if(!action || ['run_command','suggest_command','open_file','change_page','copy_to_clipboard'].includes(action)) {
        throw new Error('OPERATION_ARGUMENTS_INVALID');
      }
    }
    if(val!==null && val!==undefined)assertSafeJsonTextNode(val,depth+1);
  }
}

function validateJsonTextPayload(rawJson:string) {
  let parsed:unknown;
  try{parsed=JSON.parse(rawJson);}catch{throw new Error('OPERATION_ARGUMENTS_INVALID');}
  assertSafeJsonTextNode(parsed);
}

function validateBossbarCommand(tokens:string[]) {
  const sub=tokens[1]?.toLowerCase();
  if(!sub)throw new Error('OPERATION_ARGUMENTS_INVALID');
  if(sub==='list') {
    if(tokens.length!==2)throw new Error('OPERATION_ARGUMENTS_INVALID');
    return;
  }
  if(!['add','set','remove','get'].includes(sub))throw new Error('OPERATION_ARGUMENTS_INVALID');
  const id=tokens[2];
  if(!id || !suneBossbarId.test(id))throw new Error('OPERATION_ARGUMENTS_INVALID');
  if(sub==='add') {
    if(tokens.length<4)throw new Error('OPERATION_ARGUMENTS_INVALID');
    validateJsonTextPayload(tokens.slice(3).join(' '));
  } else if(sub==='set') {
    if(tokens.length<4)throw new Error('OPERATION_ARGUMENTS_INVALID');
    if(tokens[3]?.toLowerCase()==='name') {
      if(tokens.length<5)throw new Error('OPERATION_ARGUMENTS_INVALID');
      validateJsonTextPayload(tokens.slice(4).join(' '));
    }
  }
}

function validateTellrawCommand(tokens:string[]) {
  if(tokens.length<3 || !safeTargetPattern.test(tokens[1]!))throw new Error('OPERATION_ARGUMENTS_INVALID');
  validateJsonTextPayload(tokens.slice(2).join(' '));
}

export function extractModNamespaces(rawCommand:string):string[] {
  const command=rawCommand.trim().replace(/^\/+/,'');
  const tokens=command.split(/\s+/);
  const verb=tokens[0]?.toLowerCase() ?? '';
  if(!modRefVerbs.has(verb))return [];
  const found=new Set<string>();
  for(const tok of tokens.slice(1)) {
    const clean=tok.replace(/[\[{].*$/,'');
    const match=modNamespaceToken.exec(clean);
    if(!match)continue;
    const ns=match[1]!.toLowerCase();
    if(ns!=='minecraft' && ns!=='sune')found.add(ns);
  }
  return [...found].sort();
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
    if(verb==='bossbar')validateBossbarCommand(tokens);
    if(verb==='tellraw')validateTellrawCommand(tokens);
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

function canonicalSceneBlueprint(args:Record<string,unknown>):SceneBlueprint {
  const allowedKeys=new Set(['sceneId','title','theme','durationSec','guardMobGriefing','restoreWeather','modNamespaces','beats']);
  if(Object.keys(args).some(k=>!allowedKeys.has(k)))throw new Error('OPERATION_ARGUMENTS_INVALID');
  if(typeof args.sceneId!=='string' || !uuidPattern.test(args.sceneId))throw new Error('OPERATION_ARGUMENTS_INVALID');
  if(typeof args.title!=='string' || controlPattern.test(args.title))throw new Error('OPERATION_ARGUMENTS_INVALID');
  const title=args.title.trim();
  if([...title].length<1 || [...title].length>64)throw new Error('OPERATION_ARGUMENTS_INVALID');
  if(typeof args.theme!=='string' || !sceneThemes.has(args.theme as SceneTheme))throw new Error('OPERATION_ARGUMENTS_INVALID');
  if(typeof args.durationSec!=='number' || !Number.isInteger(args.durationSec) || args.durationSec<MIN_SCENE_DURATION_SEC || args.durationSec>MAX_SCENE_DURATION_SEC)throw new Error('OPERATION_ARGUMENTS_INVALID');
  const guardMobGriefing=args.guardMobGriefing===undefined?true:args.guardMobGriefing;
  const restoreWeather=args.restoreWeather===undefined?true:args.restoreWeather;
  if(typeof guardMobGriefing!=='boolean' || typeof restoreWeather!=='boolean')throw new Error('OPERATION_ARGUMENTS_INVALID');
  const declaredMods=new Set<string>();
  if(args.modNamespaces!==undefined) {
    if(!Array.isArray(args.modNamespaces) || args.modNamespaces.length>12)throw new Error('OPERATION_ARGUMENTS_INVALID');
    for(const item of args.modNamespaces) {
      if(typeof item!=='string' || !modSlugPattern.test(item) || item==='minecraft' || item==='sune')throw new Error('OPERATION_ARGUMENTS_INVALID');
      declaredMods.add(item);
    }
  }
  if(!Array.isArray(args.beats) || args.beats.length<1 || args.beats.length>MAX_SCENE_BEATS)throw new Error('OPERATION_ARGUMENTS_INVALID');
  let summonCount=0;
  const normalizedBeats:Array<{beat:SceneBeat;order:number}>=[];
  for(let idx=0;idx<args.beats.length;idx++) {
    const rawBeat=args.beats[idx];
    if(!rawBeat || typeof rawBeat!=='object' || Array.isArray(rawBeat))throw new Error('OPERATION_ARGUMENTS_INVALID');
    const b=rawBeat as Record<string,unknown>;
    if(Object.keys(b).some(k=>!['atSec','command','caption'].includes(k)))throw new Error('OPERATION_ARGUMENTS_INVALID');
    if(typeof b.atSec!=='number' || !Number.isInteger(b.atSec) || b.atSec<0 || b.atSec>args.durationSec)throw new Error('OPERATION_ARGUMENTS_INVALID');
    const classified=classifyMinecraftCommand(b.command);
    if(classified.tier==='moderation')throw new Error('OPERATION_ARGUMENTS_INVALID');
    if(classified.command.split(/\s+/)[0]!.toLowerCase()==='summon')summonCount+=1;
    for(const ns of extractModNamespaces(classified.command))declaredMods.add(ns);
    let caption:string|undefined;
    if(b.caption!==undefined) {
      if(typeof b.caption!=='string' || controlPattern.test(b.caption))throw new Error('OPERATION_ARGUMENTS_INVALID');
      const trimmed=b.caption.trim();
      if([...trimmed].length<1 || [...trimmed].length>80)throw new Error('OPERATION_ARGUMENTS_INVALID');
      caption=trimmed;
    }
    normalizedBeats.push({order:idx,beat:{atSec:b.atSec,command:classified.command,...(caption?{caption}:{})}});
  }
  if(summonCount>MAX_SCENE_SUMMONS)throw new Error('OPERATION_ARGUMENTS_INVALID');
  normalizedBeats.sort((a,b)=>a.beat.atSec-b.beat.atSec || a.order-b.order);
  return {
    sceneId:args.sceneId.toLowerCase(),
    title,
    theme:args.theme as SceneTheme,
    durationSec:args.durationSec,
    guardMobGriefing,
    restoreWeather,
    modNamespaces:[...declaredMods].sort(),
    beats:normalizedBeats.map(entry=>entry.beat)
  };
}

function canonicalRollbackScene(args:Record<string,unknown>):RollbackSceneArguments {
  if(Object.keys(args).some(k=>!['sceneId','reason'].includes(k)))throw new Error('OPERATION_ARGUMENTS_INVALID');
  if(typeof args.sceneId!=='string' || !uuidPattern.test(args.sceneId))throw new Error('OPERATION_ARGUMENTS_INVALID');
  if(args.reason!==undefined) {
    if(typeof args.reason!=='string' || controlPattern.test(args.reason))throw new Error('OPERATION_ARGUMENTS_INVALID');
    const reason=args.reason.trim();
    if([...reason].length<1 || [...reason].length>120)throw new Error('OPERATION_ARGUMENTS_INVALID');
    return {sceneId:args.sceneId.toLowerCase(),reason};
  }
  return {sceneId:args.sceneId.toLowerCase()};
}

export function canonicalArguments(tool:WriteTool,input:unknown):WriteArguments {
  if(!input || typeof input!=='object' || Array.isArray(input))throw new Error('OPERATION_ARGUMENTS_INVALID');
  const args=input as Record<string,unknown>;
  if(tool==='save_world' && Object.keys(args).length===0)return {};
  if(tool==='run_command') {
    if(Object.keys(args).join(',')!=='command')throw new Error('OPERATION_ARGUMENTS_INVALID');
    return {command:classifyMinecraftCommand(args.command).command};
  }
  if(tool==='stage_event_scene')return canonicalSceneBlueprint(args);
  if(tool==='rollback_scene')return canonicalRollbackScene(args);
  if(tool==='stage_schematic')return validateSchematicBlueprint(args);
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
