import { readFile,rename,open,unlink,realpath,stat } from 'node:fs/promises';
import { setTimeout as pause } from 'node:timers/promises';
import { dirname } from 'node:path';
import { randomUUID,randomBytes } from 'node:crypto';
import { readRconObservation } from './rcon-reader.js';
import { readRecentLogs,readPluginList } from './log-reader.js';
import type { ConnectorReport } from './connector.js';
import { executeRconOperation,runRawRconCommand,sendRconFeedback } from './rcon-writer.js';
import { commandTiers,validateJob,type CommandTier,type OperationJob,type RollbackSceneArguments,type SceneBlueprint } from './operation-contract.js';
import { scanServerCapabilities } from './server-capabilities.js';
import { SceneRunner } from './scene-runner.js';
import { writeStagedSchematicFiles } from './schematic-writer.js';
import type { SchematicBlueprint } from './schematic-compiler.js';
import type { OperationOutcome } from './operations.js';

type Identity={connectorId:string;connectionId:string;deploymentId:string;bindingVersion:number;generation:number;expiresAt:string;pollSeconds:10};
export type ConnectorSettings={origin:string;rconHost:string;rconPort:number;rconPassword:string;enrollmentCode?:string;
  connectorId?:string;credential?:string;deploymentId?:string;sequence?:string;connectionId?:string;bindingVersion?:number;generation?:number;expiresAt?:string;
  pendingRotation?:{rotationId:string;nextCredential:string};allowApprovedWrites?:boolean;
  allowedCommandTiers?:CommandTier[];collectDiagnostics?:boolean;logFilePath?:string;pluginsDir?:string;serverDir?:string;eventsLogPath?:string;inGameFeedback?:boolean;
  pendingOperation?:{job:OperationJob;executionId:string;phase:'intent'|'executing'|'receipt';outcome?:OperationOutcome}};
type Options={once?:boolean;rotate?:boolean;recoverLock?:boolean;serverDir?:string;eventsLogPath?:string;signal:AbortSignal};
const secret=/^[A-Za-z0-9_-]{43}$/,uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const failure=(code:string)=>new Error(code);
class DeliveryError extends Error {
  constructor(readonly status:number,readonly retryAfter=0){super(status===401?'CREDENTIAL_REJECTED':status===409?'CONNECTOR_CONFLICT':status===429?'SUNE_RATE_LIMITED':'SUNE_REQUEST_REJECTED');}
  get transient(){return this.status===408 || this.status===429 || this.status>=500;}
}
export function retryDelay(failures:number,retryAfter=0,random=Math.random) {
  const ceiling=Math.min(120000,10000*2**Math.min(Math.max(failures-1,0),4));
  return Math.max(Math.floor(ceiling*(0.5+random()*0.5)),Math.min(120000,Math.max(0,retryAfter)));
}
// Persist the pending secret before mutation. fsync + same-directory rename
// protects process-crash recovery. Windows file security comes from ACLs.
async function save(file:string,settings:ConnectorSettings) {
  const temporary=file+'.'+randomUUID()+'.tmp',handle=await open(temporary,'wx',0o600);
  try{await handle.writeFile(JSON.stringify(settings,null,2)+'\n');await handle.sync();}finally{await handle.close();}
  try{await rename(temporary,file);}finally{await unlink(temporary).catch(()=>{});}
  if(process.platform!=='win32') {const directory=await open(dirname(file),'r');try{await directory.sync();}finally{await directory.close();}}
}
async function request(origin:string,path:string,signal:AbortSignal,credential?:string,body?:unknown,onHeaders?:(headers:Headers)=>void) {
  const response=await fetch(origin+path,{method:body===undefined?'GET':'POST',redirect:'error',signal:AbortSignal.any([signal,AbortSignal.timeout(8000)]),
    headers:{...(body===undefined?{}:{'content-type':'application/json'}),...(credential?{authorization:'Bearer '+credential}:{})},...(body===undefined?{}:{body:JSON.stringify(body)})});
  if(!response.ok) {
    const header=response.headers.get('retry-after'),seconds=header && /^\d{1,6}$/.test(header)?Number(header):0;
    await response.body?.cancel();throw new DeliveryError(response.status,seconds*1000);
  }
  onHeaders?.(response.headers);
  if(response.status===204)return undefined;
  if(!response.body || Number(response.headers.get('content-length'))>16384){await response.body?.cancel();throw failure('SUNE_RESPONSE_INVALID');}
  const reader=response.body.getReader(),chunks:Uint8Array[]=[];let size=0;
  try{while(true){const part=await reader.read();if(part.done)break;size+=part.value.byteLength;if(size>16384)throw failure('SUNE_RESPONSE_INVALID');chunks.push(part.value);}}
  finally{await reader.cancel().catch(()=>{});reader.releaseLock();}
  try{return JSON.parse(Buffer.concat(chunks,size).toString('utf8')).data as unknown;}catch{throw failure('SUNE_RESPONSE_INVALID');}
}
function identity(value:unknown,settings:ConnectorSettings):Identity {
  if(!value || typeof value!=='object')throw failure('SUNE_RESPONSE_INVALID');
  const row=value as Identity;
  if(!uuid.test(row.connectorId ?? '') || !uuid.test(row.connectionId ?? '') || row.deploymentId!==settings.deploymentId || row.pollSeconds!==10 ||
    !Number.isInteger(row.bindingVersion) || row.bindingVersion<1 || !Number.isInteger(row.generation) || row.generation<1 || typeof row.expiresAt!=='string' || !Number.isFinite(Date.parse(row.expiresAt)) || Date.parse(row.expiresAt)<=Date.now() ||
    (settings.connectorId && row.connectorId!==settings.connectorId) || (settings.connectionId && row.connectionId!==settings.connectionId) ||
    (settings.bindingVersion && row.bindingVersion!==settings.bindingVersion) || (settings.generation && row.generation<settings.generation))throw failure('SUNE_RESPONSE_INVALID');
  return row;
}
function metadata(settings:ConnectorSettings,row:Identity){settings.connectorId=row.connectorId;settings.connectionId=row.connectionId;settings.bindingVersion=row.bindingVersion;settings.generation=row.generation;settings.expiresAt=row.expiresAt;}
async function maintainCredential(file:string,settings:ConnectorSettings,signal:AbortSignal,refresh:boolean,forceRotate:boolean):Promise<boolean> {
  const path='/api/v1/connectors/'+settings.connectorId;
  if(settings.pendingRotation) {
    const pending=settings.pendingRotation;let result:Identity|undefined;
    try{result=identity(await request(settings.origin,path+'/identity',signal,pending.nextCredential),settings);}
    catch(error){if(!(error instanceof DeliveryError) || error.status!==401)throw error;}
    if(!result) {
      // Expiry/revocation never authorizes automatic re-enrollment. A live old
      // token can retry only the pending intent saved on this machine.
      identity(await request(settings.origin,path+'/identity',signal,settings.credential),settings);
      result=identity(await request(settings.origin,path+'/credential-rotations',signal,settings.credential,{...pending,deploymentId:settings.deploymentId}),settings);
    }
    metadata(settings,result);settings.credential=pending.nextCredential;delete settings.pendingRotation;await save(file,settings);return true;
  }
  if(refresh || !settings.expiresAt) {metadata(settings,identity(await request(settings.origin,path+'/identity',signal,settings.credential),settings));await save(file,settings);}
  if(forceRotate || Date.parse(settings.expiresAt!)-Date.now()<=86400000) {
    settings.pendingRotation={rotationId:randomUUID(),nextCredential:randomBytes(32).toString('base64url')};await save(file,settings);
    return maintainCredential(file,settings,signal,false,false);
  }
  return false;
}
function configuredCommandTiers(settings:ConnectorSettings):CommandTier[] {
  if(settings.allowApprovedWrites!==true)return [];
  if(settings.allowedCommandTiers===undefined)return ['world'];
  return [...new Set(settings.allowedCommandTiers)];
}
async function load(file:string) {
  if((await stat(file)).size>65536)throw failure('CONNECTOR_SETTINGS_INVALID');
  const settings=JSON.parse(await readFile(file,'utf8')) as ConnectorSettings;
  if(!settings || typeof settings!=='object' || typeof settings.origin!=='string' || typeof settings.rconHost!=='string' || !Number.isInteger(settings.rconPort) || settings.rconPort<1 || settings.rconPort>65535 || typeof settings.rconPassword!=='string' || !settings.rconPassword ||
    (settings.credential!==undefined && !secret.test(settings.credential)) || (settings.connectorId!==undefined && !uuid.test(settings.connectorId)) ||
    (settings.enrollmentCode!==undefined && !secret.test(settings.enrollmentCode)) || (settings.deploymentId!==undefined && !uuid.test(settings.deploymentId)) ||
    (settings.sequence!==undefined && (!/^(0|[1-9][0-9]{0,18})$/.test(settings.sequence) || BigInt(settings.sequence)>9223372036854775807n)) ||
    (settings.pendingRotation!==undefined && (!settings.credential || !settings.connectorId || !uuid.test(settings.pendingRotation?.rotationId ?? '') || !secret.test(settings.pendingRotation?.nextCredential ?? ''))))throw failure('CONNECTOR_SETTINGS_INVALID');
  const url=new URL(settings.origin);
  if(url.username || url.password || url.pathname!=='/' || url.search || url.hash || (url.protocol!=='https:' && !(process.env.SUNE_CONNECTOR_LOCAL_TEST==='true' && url.protocol==='http:' && ['127.0.0.1','[::1]'].includes(url.hostname))))throw failure('SUNE_ORIGIN_INVALID');
  settings.origin=url.origin;
  if(settings.credential && !settings.connectorId)throw failure('CONNECTOR_SETTINGS_INVALID');
  if((settings.connectionId!==undefined && !uuid.test(settings.connectionId)) || (settings.bindingVersion!==undefined && (!Number.isInteger(settings.bindingVersion) || settings.bindingVersion<1)) ||
    (settings.generation!==undefined && (!Number.isInteger(settings.generation) || settings.generation<1)) || (settings.expiresAt!==undefined && (typeof settings.expiresAt!=='string' || !Number.isFinite(Date.parse(settings.expiresAt)))))throw failure('CONNECTOR_SETTINGS_INVALID');
  if(!settings.deploymentId){if(settings.credential)throw failure('CONNECTOR_SETTINGS_INVALID');settings.deploymentId=randomUUID();await save(file,settings);}
  if(settings.allowApprovedWrites!==undefined && typeof settings.allowApprovedWrites!=='boolean')throw failure('CONNECTOR_SETTINGS_INVALID');
  if(settings.collectDiagnostics!==undefined && typeof settings.collectDiagnostics!=='boolean')throw failure('CONNECTOR_SETTINGS_INVALID');
  if(settings.inGameFeedback!==undefined && typeof settings.inGameFeedback!=='boolean')throw failure('CONNECTOR_SETTINGS_INVALID');
  if(settings.logFilePath!==undefined && (typeof settings.logFilePath!=='string' || settings.logFilePath.length>512))throw failure('CONNECTOR_SETTINGS_INVALID');
  if(settings.pluginsDir!==undefined && (typeof settings.pluginsDir!=='string' || settings.pluginsDir.length>512))throw failure('CONNECTOR_SETTINGS_INVALID');
  if(settings.serverDir!==undefined && (typeof settings.serverDir!=='string' || settings.serverDir.length>512))throw failure('CONNECTOR_SETTINGS_INVALID');
  if(settings.eventsLogPath!==undefined && (typeof settings.eventsLogPath!=='string' || settings.eventsLogPath.length>512))throw failure('CONNECTOR_SETTINGS_INVALID');
  if(settings.allowedCommandTiers!==undefined && (!Array.isArray(settings.allowedCommandTiers) || settings.allowedCommandTiers.some(tier=>!commandTiers.includes(tier))))throw failure('CONNECTOR_SETTINGS_INVALID');
  if(settings.pendingOperation) {
    const pending=settings.pendingOperation;
    if(!settings.connectorId || !settings.connectionId || !settings.bindingVersion || !uuid.test(pending.executionId) || !['intent','executing','receipt'].includes(pending.phase) ||
      (pending.phase==='receipt' && (!pending.outcome || !['succeeded','failed','unknown'].includes(pending.outcome.state) ||
        !['RCON_CONFIRMED','RCON_REJECTED','RCON_NOT_SENT','RCON_OUTCOME_UNKNOWN','CONNECTOR_RECOVERY_UNKNOWN'].includes(pending.outcome.code))))throw failure('CONNECTOR_SETTINGS_INVALID');
    validateJob(pending.job,{connectorId:settings.connectorId,connectionId:settings.connectionId,deploymentId:settings.deploymentId,bindingVersion:settings.bindingVersion});
  }
  return settings;
}
async function approvedOperation(file:string,settings:ConnectorSettings,signal:AbortSignal,sceneRunner:SceneRunner,serverDir?:string,eventsLogPath?:string):Promise<boolean> {
  const path='/api/v1/connectors/'+settings.connectorId;
  if(!settings.pendingOperation && settings.allowApprovedWrites===true) {
    const value=await request(settings.origin,path+'/jobs/poll',signal,settings.credential,{deploymentId:settings.deploymentId});
    if(value===null)return false;
    const job=validateJob(value,{connectorId:settings.connectorId!,connectionId:settings.connectionId!,deploymentId:settings.deploymentId!,bindingVersion:settings.bindingVersion!});
    settings.pendingOperation={job,executionId:randomUUID(),phase:'intent'};await save(file,settings);
  }
  const pending=settings.pendingOperation;if(!pending)return false;
  const jobPath=path+'/jobs/'+pending.job.operationId;let freshPermit=false,deadline=0;
  if(pending.phase==='intent') {
    const started=Date.now();
    const result=await request(settings.origin,jobPath+'/start',signal,settings.credential,{deploymentId:settings.deploymentId,executionId:pending.executionId,payloadHash:pending.job.payloadHash}) as {execute:boolean;state:string;deadline:string|null};
    if(!result || typeof result.execute!=='boolean' || typeof result.state!=='string')throw failure('OPERATION_PERMIT_INVALID');
    if(result.execute) {
      deadline=Date.parse(result.deadline ?? '');
      freshPermit=settings.allowApprovedWrites===true && !signal.aborted && Date.now()-started<5000 && deadline>Date.now() && deadline<=Date.now()+35000;
      pending.phase='executing';await save(file,settings);
    }else if(['executing','unknown'].includes(result.state))pending.phase='executing';
    else if(['expired','rejected','canceled','succeeded','failed'].includes(result.state)){delete settings.pendingOperation;await save(file,settings);return true;}
    else throw failure('OPERATION_PERMIT_INVALID');
  }
  if(pending.phase==='executing') {
    const tiers=configuredCommandTiers(settings);
    // On restart/lost start reply there is no new permit: never repeat RCON.
    if(!(freshPermit && deadline>Date.now() && !signal.aborted)) {
      pending.outcome={state:'unknown',code:'CONNECTOR_RECOVERY_UNKNOWN'};
    } else if(pending.job.tool==='stage_event_scene') {
      pending.outcome=tiers.includes('operator')
        ? await sceneRunner.startScene(pending.job.arguments as SceneBlueprint,pending.job.actorLabel)
        : {state:'failed',code:'RCON_NOT_SENT'};
    } else if(pending.job.tool==='rollback_scene') {
      pending.outcome=await sceneRunner.rollbackScene(pending.job.arguments as RollbackSceneArguments,pending.job.actorLabel);
    } else if(pending.job.tool==='stage_schematic') {
      if(!tiers.includes('operator')) {
        pending.outcome={state:'failed',code:'RCON_NOT_SENT'};
      } else {
        try {
          const targetRoot=serverDir ?? dirname(file);
          const staged=await writeStagedSchematicFiles(targetRoot,pending.job.arguments as SchematicBlueprint,{
            ...(eventsLogPath?{eventsLogPath}:{}),
            ...(pending.job.actorLabel?{actorLabel:pending.job.actorLabel}:{})
          });
          pending.outcome={state:'succeeded',code:'RCON_CONFIRMED'};
          const hint=staged.loadHints[0] ?? `sune_${staged.slug}.litematic`;
          await sendRconFeedback(
            {host:settings.rconHost,port:settings.rconPort,password:settings.rconPassword},
            `[Sune Schematic] ${staged.title} (${staged.totalBlocks} blocks) -> ${hint}`
          ).catch(()=>{});
        } catch {
          pending.outcome={state:'failed',code:'RCON_REJECTED'};
        }
      }
    } else {
      pending.outcome=await executeRconOperation({host:settings.rconHost,port:settings.rconPort,password:settings.rconPassword},pending.job.tool,pending.job.arguments,tiers);
    }
    pending.phase='receipt';await save(file,settings);
    if(settings.inGameFeedback===true && pending.outcome?.state==='succeeded' && pending.job.tool!=='send_message' && pending.job.tool!=='stage_schematic') {
      const cmdLabel=pending.job.tool==='save_world'?'save-all'
        :pending.job.tool==='stage_event_scene'?(pending.job.arguments as SceneBlueprint).title
        :pending.job.tool==='rollback_scene'?'rollback scene'
        :(pending.job.arguments as {command?:string}).command ?? pending.job.tool;
      const label=pending.job.actorLabel?`[${pending.job.actorLabel}] ${cmdLabel}`:cmdLabel;
      await sendRconFeedback({host:settings.rconHost,port:settings.rconPort,password:settings.rconPassword},label).catch(()=>{});
    }
  }
  if(pending.phase==='receipt') {
    const result=await request(settings.origin,jobPath+'/result',signal,settings.credential,{deploymentId:settings.deploymentId,executionId:pending.executionId,outcome:pending.outcome}) as {id:string;state:string;resultCode:string};
    if(result?.id!==pending.job.operationId || result.state!==pending.outcome?.state || result.resultCode!==pending.outcome?.code)throw failure('OPERATION_RECEIPT_INVALID');
    delete settings.pendingOperation;await save(file,settings);
  }
  return true;
}
async function run(file:string,options:Options) {
  const settings=await load(file);let failures=0,refresh=true,forceRotate=options.rotate===true;
  const serverDir=options.serverDir ?? settings.serverDir ?? process.env.SUNE_SERVER_DIR;
  const eventsLogPath=options.eventsLogPath ?? settings.eventsLogPath ?? process.env.SUNE_EVENTS_LOG;
  const sceneRunner=new SceneRunner({
    sendCommand:async(cmd)=>{await runRawRconCommand({host:settings.rconHost,port:settings.rconPort,password:settings.rconPassword},cmd);},
    ...(eventsLogPath?{eventsLogPath}:{})
  });
  try {
    while(!options.signal.aborted) {
      // Keep reports safely inside the 30s freshness window while halving idle DB queries.
      let delay=18000;
      try {
        if(!settings.credential) {
          if(!settings.enrollmentCode)throw failure('ENROLLMENT_CODE_REQUIRED');
          const value=await request(settings.origin,'/api/v1/connectors/enroll',options.signal,undefined,{code:settings.enrollmentCode,deploymentId:settings.deploymentId});
          const row=identity(value,settings),credential=(value as {credential?:string}).credential;
          if(!credential || !secret.test(credential))throw failure('SUNE_RESPONSE_INVALID');
          metadata(settings,row);settings.credential=credential;settings.sequence='0';delete settings.enrollmentCode;await save(file,settings);refresh=false;
        }
        if(await maintainCredential(file,settings,options.signal,refresh,forceRotate))forceRotate=false;
        refresh=false;
        const next=BigInt(settings.sequence ?? '0')+1n;if(next>9223372036854775807n)throw failure('SEQUENCE_EXHAUSTED');
        settings.sequence=next.toString();await save(file,settings);
        const report:ConnectorReport={version:1,sequence:settings.sequence,deploymentId:settings.deploymentId!,connectionState:'unreachable',observedAt:null,sample:null};
        try{
          const obs=await readRconObservation({host:settings.rconHost,port:settings.rconPort,password:settings.rconPassword,collectDiagnostics:settings.collectDiagnostics===true});
          const [recentLogs,plugins]=await Promise.all([
            settings.logFilePath?readRecentLogs(settings.logFilePath,30):Promise.resolve(null),
            settings.pluginsDir?readPluginList(settings.pluginsDir,50):Promise.resolve(null)
          ]);
          const caps=(serverDir || settings.collectDiagnostics===true)
            ? await scanServerCapabilities({...(serverDir?{serverDir}:{}),...(settings.pluginsDir?{pluginsDir:settings.pluginsDir}:{}),...(obs.software!==undefined?{software:obs.software}:{}),plugins})
            : null;
          report.sample={
            playersOnline:obs.playersOnline,maxPlayers:obs.maxPlayers,players:obs.players,
            ...(obs.tps!==undefined?{tps:obs.tps}:{}),
            ...(obs.mspt!==undefined?{mspt:obs.mspt}:{}),
            ...(obs.software!==undefined?{software:obs.software}:{}),
            ...(plugins!==null?{plugins}:{}),
            ...(recentLogs!==null?{recentLogs}:{}),
            ...(caps!==null?{capabilities:caps}:{})
          };
          report.connectionState='connected';report.observedAt=new Date().toISOString();
        }
        catch(error){if(error instanceof Error && error.message==='RCON_CONFIGURATION_INVALID')throw error;console.log('Minecraft observation unavailable');}
        if(options.signal.aborted)break;
        if(settings.allowApprovedWrites===true) {
          const tiers=configuredCommandTiers(settings);
          const extraTools:Array<'run_command'|'stage_event_scene'|'rollback_scene'|'stage_schematic'>=[];
          if(tiers.length)extraTools.push('run_command');
          if(tiers.includes('operator'))extraTools.push('stage_event_scene','stage_schematic');
          if(tiers.includes('world'))extraTools.push('rollback_scene');
          report.writeTools=['send_message','save_world',...extraTools];
          if(tiers.length)report.commandTiers=tiers;
        }
        let hasJobs:string|null=null;
        await request(settings.origin,'/api/v1/connectors/'+settings.connectorId+'/reports',options.signal,settings.credential,report,headers=>{hasJobs=headers.get('x-sune-has-jobs');});
        const shouldCheckJobs=Boolean(settings.pendingOperation) || (settings.allowApprovedWrites===true && report.connectionState==='connected' && hasJobs!=='0');
        if(shouldCheckJobs && await approvedOperation(file,settings,options.signal,sceneRunner,serverDir,eventsLogPath))delay=2000;
        failures=0;
      }catch(error) {
        if(options.signal.aborted)break;
        if(error instanceof DeliveryError && !error.transient)throw error;
        if(!(error instanceof DeliveryError) && !(error instanceof TypeError) && !(error instanceof DOMException))throw error;
        console.log('Sune connection unavailable; retrying with bounded backoff');
        if(options.once)throw failure('SUNE_DELIVERY_UNAVAILABLE');
        delay=retryDelay(++failures,error instanceof DeliveryError?error.retryAfter:0);
      }
      if(options.once)break;
      await pause(delay,undefined,{signal:options.signal}).catch(()=>{});
    }
  } finally {
    sceneRunner.dispose();
  }
}
async function recover(lockPath:string) {
  const stored=await readFile(lockPath,'utf8');
  const pid=/^\d+$/.test(stored)?Number(stored):(JSON.parse(stored) as {pid?:number}).pid;
  if(!pid || !Number.isInteger(pid) || pid<=0)throw failure('CONNECTOR_LOCK_INVALID');
  try{process.kill(pid,0);throw failure('CONNECTOR_LOCK_ACTIVE');}
  catch(error){if((error as NodeJS.ErrnoException).code!=='ESRCH')throw failure('CONNECTOR_LOCK_ACTIVE');}
  if(await readFile(lockPath,'utf8')!==stored)throw failure('CONNECTOR_LOCK_CHANGED');
  await unlink(lockPath);
}
export async function runLockedConnector(settingsPath:string,options:Options) {
  const file=await realpath(settingsPath),lockPath=file+'.lock';
  if(options.recoverLock) {
    // Serialize explicit recovery too: two rescuers must not unlink a new lock
    // between checking a dead PID and acquiring their own process lock.
    const guard=await open(lockPath+'.recovery','wx',0o600);
    try{await guard.writeFile(String(process.pid));try{await recover(lockPath);}catch(error){if((error as NodeJS.ErrnoException).code!=='ENOENT')throw error;}}
    finally{await guard.close();await unlink(lockPath+'.recovery');}
  }
  const lock=await open(lockPath,'wx',0o600);
  try{await lock.writeFile(JSON.stringify({pid:process.pid,nonce:randomUUID()}));await lock.sync();await run(file,options);}
  finally{await lock.close();await unlink(lockPath);}
}
