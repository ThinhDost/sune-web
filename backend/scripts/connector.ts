import { readFile,writeFile,rename,mkdir,open,unlink } from 'node:fs/promises';
import { setTimeout as pause } from 'node:timers/promises';
import { resolve,dirname } from 'node:path';
import { randomUUID } from 'node:crypto';
import { readRconPlayers } from '../src/rcon-reader.js';
import type { ConnectorReport } from '../src/connector.js';

type Settings={origin:string;rconHost:string;rconPort:number;rconPassword:string;enrollmentCode?:string;connectorId?:string;credential?:string;deploymentId?:string;sequence?:string};
const file=resolve(process.argv[2] ?? '.local/connector/settings.json');
const once=process.argv[3]==='--once';
if(process.argv.length>4 || (process.argv[3] && !once))throw new Error('CONNECTOR_ARGUMENT_INVALID');
async function save(settings:Settings) {
  await mkdir(dirname(file),{recursive:true});await writeFile(file+'.tmp',JSON.stringify(settings,null,2)+'\n',{mode:0o600});await rename(file+'.tmp',file);
}
async function post(origin:string,path:string,body:unknown,credential?:string) {
  const response=await fetch(origin+path,{method:'POST',redirect:'error',signal:AbortSignal.timeout(8000),headers:{'content-type':'application/json',...(credential?{authorization:'Bearer '+credential}:{})},body:JSON.stringify(body)});
  if(!response.ok){await response.body?.cancel();throw new Error(response.status===401?'CREDENTIAL_REJECTED':response.status===409?'REPORT_OR_ENROLLMENT_CONFLICT':'SUNE_REQUEST_FAILED');}
  if(response.status===204)return undefined;
  if(!response.body || Number(response.headers.get('content-length'))>16384){await response.body?.cancel();throw new Error('SUNE_RESPONSE_INVALID');}
  const reader=response.body.getReader(),chunks:Uint8Array[]=[];let size=0;
  try{while(true){const part=await reader.read();if(part.done)break;size+=part.value.byteLength;if(size>16384)throw new Error('SUNE_RESPONSE_INVALID');chunks.push(part.value);}}finally{await reader.cancel().catch(()=>{});reader.releaseLock();}
  return JSON.parse(Buffer.concat(chunks,size).toString('utf8')).data;
}
async function main() {
  const settings=JSON.parse(await readFile(file,'utf8')) as Settings,url=new URL(settings.origin);
  if(url.username || url.password || url.pathname!=='/' || url.search || url.hash || (url.protocol!=='https:' && !(process.env.SUNE_CONNECTOR_LOCAL_TEST==='true' && url.protocol==='http:' && ['127.0.0.1','[::1]'].includes(url.hostname))))throw new Error('SUNE_ORIGIN_INVALID');
  settings.origin=url.origin;
  if(!settings.deploymentId) {settings.deploymentId=randomUUID();await save(settings);}
  if(!settings.credential) {
    if(!settings.enrollmentCode)throw new Error('ENROLLMENT_CODE_REQUIRED');
    const enrollment=await post(settings.origin,'/api/v1/connectors/enroll',{code:settings.enrollmentCode,deploymentId:settings.deploymentId});
    settings.connectorId=enrollment.connectorId;settings.credential=enrollment.credential;settings.sequence='0';delete settings.enrollmentCode;await save(settings);
  }
  const controller=new AbortController();process.once('SIGINT',()=>controller.abort());process.once('SIGTERM',()=>controller.abort());
  while(!controller.signal.aborted) {
    // Persist before transmission: a lost response/restart skips a number instead
    // of reusing one. Run one process per settings file; duplicate processes stop.
    settings.sequence=(BigInt(settings.sequence ?? '0')+1n).toString();await save(settings);
    const report:ConnectorReport={version:1,sequence:settings.sequence,deploymentId:settings.deploymentId,connectionState:'unreachable',observedAt:null,sample:null};
    try{report.sample=await readRconPlayers({host:settings.rconHost,port:settings.rconPort,password:settings.rconPassword});report.connectionState='connected';report.observedAt=new Date().toISOString();}catch{console.log('Minecraft observation unavailable');}
    try{await post(settings.origin,'/api/v1/connectors/'+settings.connectorId+'/reports',report,settings.credential);}catch(error){
      const code=error instanceof Error?error.message:'';console.log(['CREDENTIAL_REJECTED','REPORT_OR_ENROLLMENT_CONFLICT'].includes(code)?code:'Observation delivery unavailable');
      if(['CREDENTIAL_REJECTED','REPORT_OR_ENROLLMENT_CONFLICT'].includes(code)){process.exitCode=1;break;}
      if(once){process.exitCode=1;break;}
    }
    if(once)break;
    await pause(10000,undefined,{signal:controller.signal}).catch(()=>{});
  }
}
async function lockedMain(){await mkdir(dirname(file),{recursive:true});const lock=await open(file+'.lock','wx',0o600);try{await lock.writeFile(String(process.pid));await main();}finally{await lock.close();await unlink(file+'.lock');}}
lockedMain().catch(()=>{console.error('Connector could not start; check private settings, enrollment and process lock');process.exitCode=1;});
