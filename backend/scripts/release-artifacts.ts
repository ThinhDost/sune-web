import { lstat,realpath,readdir,open,readFile } from 'node:fs/promises';
import { constants } from 'node:fs';
import { createHash } from 'node:crypto';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { resolve,relative,isAbsolute,join,basename } from 'node:path';
import { hashArtifactEntries,releaseTarget,validateTarget,validateReleaseConfig,releaseSecretMetadata,type ReleaseTarget } from './release-target.js';
import { stagingInputDigest } from './release-cloudflare.js';

export class ReleaseArtifactError extends Error {constructor(readonly code:string){super(code);}}
function refuse(code:string):never{throw new ReleaseArtifactError(code);}
const maxFiles=20000,maxBytes=256*1024*1024,hash=(text:string|Buffer)=>createHash('sha256').update(text).digest('hex');
const samePath=(a:string,b:string)=>process.platform==='win32'?a.toLowerCase()===b.toLowerCase():a===b;
const secretName=(name:string)=>{const value=name.toLowerCase();return value.startsWith('.env')||value.includes('secret')||['.git','.local','node_modules'].includes(value);};
function within(root:string,path:string){const value=relative(root,path);return value!==''&&!isAbsolute(value)&&value!=='..'&&!value.startsWith('../')&&!value.startsWith('..\\');}
async function rejectWindowsReparse(root:string){
  if(process.platform!=='win32')return;
  // lstat catches symlinks/junctions; this additional metadata-only pass rejects
  // other Windows reparse tags too. No path or shell text comes from interpolation.
  const source="$ErrorActionPreference='Stop'; $q=New-Object 'System.Collections.Generic.Queue[System.IO.FileSystemInfo]'; $q.Enqueue((Get-Item -LiteralPath $env:SUNE_RELEASE_ARTIFACT_ROOT -Force)); $n=0; while($q.Count -gt 0){ $x=$q.Dequeue(); $n++; if($n -gt 40001){exit 4}; if(($x.Attributes -band [IO.FileAttributes]::ReparsePoint) -ne 0){exit 3}; if(($x.Attributes -band [IO.FileAttributes]::Directory) -ne 0){ foreach($c in (Get-ChildItem -LiteralPath $x.FullName -Force)){ $q.Enqueue($c) } } }";
  try{await promisify(execFile)('powershell.exe',['-NoLogo','-NoProfile','-NonInteractive','-EncodedCommand',Buffer.from(source,'utf16le').toString('base64')],
    {windowsHide:true,timeout:30000,maxBuffer:1024,env:{...process.env,SUNE_RELEASE_ARTIFACT_ROOT:root}});}
  catch{refuse('RELEASE_ARTIFACT_LINK_OR_LIMIT_REFUSED');}
}
export type ScannedReleaseArtifacts=Readonly<{sha256:string;fileCount:number;byteCount:number}>;
export async function scanReleaseArtifacts(directory:string):Promise<ScannedReleaseArtifacts>{
  try{
    const requested=resolve(directory),rootInfo=await lstat(requested),root=await realpath(requested);
    if(!rootInfo.isDirectory()||rootInfo.isSymbolicLink()||!samePath(requested,root)||secretName(basename(root)))refuse('RELEASE_ARTIFACT_ROOT_REFUSED');
    await rejectWindowsReparse(root);
    const entries:{path:string;bytes:Buffer}[]=[];let bytes=0,visited=0;
    async function walk(current:string,depth:number){
      if(depth>64)refuse('RELEASE_ARTIFACT_LIMIT_EXCEEDED');
      for(const item of (await readdir(current)).sort()){
        if(++visited>40000)refuse('RELEASE_ARTIFACT_LIMIT_EXCEEDED');
        if(secretName(item))refuse('RELEASE_ARTIFACT_PRIVATE_CONTENT_REFUSED');
        const file=join(current,item),info=await lstat(file),actual=await realpath(file),path=relative(root,file).split('\\').join('/');
        if(info.isSymbolicLink()||!within(root,actual)||!samePath(actual,file)||path.length>512)refuse('RELEASE_ARTIFACT_LINK_REFUSED');
        if(info.isDirectory()){await walk(file,depth+1);continue;}
        if(!info.isFile())refuse('RELEASE_ARTIFACT_TYPE_REFUSED');
        if(info.nlink>1)refuse('RELEASE_ARTIFACT_LINK_REFUSED');
        if(entries.length>=maxFiles||info.size>maxBytes-bytes)refuse('RELEASE_ARTIFACT_LIMIT_EXCEEDED');
        const handle=await open(file,constants.O_RDONLY|(constants.O_NOFOLLOW??0));
        try{
          const opened=await handle.stat();
          if(!opened.isFile()||opened.ino!==info.ino||opened.dev!==info.dev||opened.size!==info.size)refuse('RELEASE_ARTIFACT_CHANGED');
          const body=await handle.readFile(),after=await handle.stat();
          if(body.length!==info.size||after.size!==info.size||after.mtimeMs!==info.mtimeMs||!samePath(await realpath(file),file))refuse('RELEASE_ARTIFACT_CHANGED');
          bytes+=body.length;entries.push({path,bytes:body});
        }finally{await handle.close();}
      }
    }
    await walk(root,0);if(!samePath(await realpath(requested),root)||(await lstat(requested)).isSymbolicLink())refuse('RELEASE_ARTIFACT_CHANGED');
    const digest=hashArtifactEntries(entries);return {sha256:digest.sha256,fileCount:digest.files,byteCount:digest.bytes};
  }catch(error){if(error instanceof ReleaseArtifactError)throw error;refuse('RELEASE_ARTIFACT_SCAN_FAILED');}
}
type Row=Record<string,unknown>;
function row(value:unknown):Row{if(!value||typeof value!=='object'||Array.isArray(value))return refuse('RELEASE_ARTIFACT_METADATA_INVALID');return value as Row;}
function exact(value:Row,keys:string[]){if(Object.keys(value).some(key=>!keys.includes(key)))refuse('RELEASE_ARTIFACT_METADATA_INVALID');}
function binding(config:Row,key:string,name:string){const values=config[key];if(!Array.isArray(values)||values.length!==1)refuse('STAGING_DEPLOY_BINDING_INVALID');const item=row(values[0]);if(item.binding!==name)refuse('STAGING_DEPLOY_BINDING_INVALID');return item.id;}
export function assertStagingDeployReady(values:Record<string,string|undefined>,readinessInput:unknown,configText:string,secretsText:string){
  try{
    const readiness=row(readinessInput),files=row(readiness.generatedFiles),target=releaseTarget('staging');
    if(readiness.format!=='sune-staging-readiness/1'||readiness.environment!=='staging'||readiness.deployReady!==true||
      !Array.isArray(readiness.missingFields)||readiness.missingFields.length||readiness.inputSha256!==stagingInputDigest(values))refuse('STAGING_DEPLOY_NOT_READY');
    const configSha256=hash(configText),secretsSha256=hash(secretsText);
    if(files.configSha256!==configSha256||files.secretsSha256!==secretsSha256)refuse('STAGING_DEPLOY_ARTIFACT_CHANGED');
    const config=row(JSON.parse(configText)),vars=row(config.vars),secrets=row(JSON.parse(secretsText));
    exact(vars,['PUBLIC_ORIGIN','DISCORD_CLIENT_ID','MCP_ENABLED','OAUTH_DIAGNOSTICS']);exact(secrets,['DISCORD_CLIENT_SECRET','CURSOR_SIGNING_KEY','OIDC_FLOW_KEY']);
    if(config.name!==target.worker||config.workers_dev!==false||config.preview_urls!==false||config.env!==undefined||config.services!==undefined||
      config.routes!==undefined||vars.PUBLIC_ORIGIN!==target.origin||vars.DISCORD_CLIENT_ID!==values.DISCORD_CLIENT_ID||vars.MCP_ENABLED!=='true'||vars.OAUTH_DIAGNOSTICS!=='true')refuse('STAGING_DEPLOY_TARGET_INVALID');
    for(const name of ['DISCORD_CLIENT_SECRET','CURSOR_SIGNING_KEY','OIDC_FLOW_KEY'])if(secrets[name]!==values[name])refuse('STAGING_DEPLOY_SECRET_CHANGED');
    const validated=validateReleaseConfig({target,resources:{accountId:config.account_id,hyperdriveId:binding(config,'hyperdrive','HYPERDRIVE'),
      oauthKvId:binding(config,'kv_namespaces','OAUTH_KV'),serviceBindingWorker:target.worker},runtimeDatabaseUrl:values.NEON_RUNTIME_URL,
      secretMetadata:releaseSecretMetadata({DISCORD_CLIENT_SECRET:values.DISCORD_CLIENT_SECRET,CURSOR_SIGNING_KEY:values.CURSOR_SIGNING_KEY,OIDC_FLOW_KEY:values.OIDC_FLOW_KEY}),discordClientId:values.DISCORD_CLIENT_ID});
    return {environment:'staging' as const,worker:target.worker,origin:target.origin,hyperdriveId:validated.resources.hyperdriveId,oauthKvId:validated.resources.oauthKvId,
      inputSha256:readiness.inputSha256 as string,configSha256,secretsSha256};
  }catch(error){if(error instanceof ReleaseArtifactError)throw error;refuse('STAGING_DEPLOY_CONFIG_INVALID');}
}
export async function validatePagesRelease(root:string,sidecar:string,targetInput:ReleaseTarget){
  try{
    const target=validateTarget(targetInput),directory=resolve(root),metadataPath=resolve(sidecar),info=await lstat(metadataPath);
    if(!info.isFile()||info.isSymbolicLink()||info.nlink>1||info.size>64*1024||!samePath(metadataPath,await realpath(metadataPath))||samePath(directory,metadataPath)||within(directory,metadataPath))refuse('RELEASE_PAGES_SIDECAR_REFUSED');
    const digest=await scanReleaseArtifacts(directory),metadata=row(JSON.parse(await readFile(metadataPath,'utf8')));
    exact(metadata,['format','environment','canonicalOrigin','apiService','gatewaySha256','fileCount']);
    const worker=await readFile(join(root,'_worker.js'));
    if(metadata.format!=='sune.pages-release/1'||metadata.environment!==target.environment||metadata.canonicalOrigin!==target.origin||metadata.apiService!==target.worker||
      metadata.gatewaySha256!==hash(worker)||metadata.fileCount!==digest.fileCount)refuse('RELEASE_PAGES_METADATA_MISMATCH');
    return {environment:target.environment,origin:target.origin,worker:target.worker,...digest,gatewaySha256:metadata.gatewaySha256 as string};
  }catch(error){if(error instanceof ReleaseArtifactError)throw error;refuse('RELEASE_PAGES_VALIDATION_FAILED');}
}
