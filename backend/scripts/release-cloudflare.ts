import { readFile, mkdir, lstat, realpath, open, rename, unlink, chmod } from 'node:fs/promises';
import { parseEnv, promisify } from 'node:util';
import { createHash, randomUUID, X509Certificate } from 'node:crypto';
import { rootCertificates } from 'node:tls';
import { execFile } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { join, resolve, relative, isAbsolute } from 'node:path';
import { parseNeonInput } from './neon-setup.js';
import { releaseTarget, validateTarget, validateReleaseConfig, releaseSecretMetadata, assertReleaseIsolation, ReleaseTargetError, type ReleaseTarget } from './release-target.js';

export const stagingOauthTitle='sune-agent-oauth-staging',caName='sune-neon-isrg-root-x1';
export const neonCaFingerprint='96:BC:EC:06:26:49:76:F3:74:60:77:9A:CF:28:C5:A7:CF:E8:A3:C0:AA:E1:1A:8F:FC:EE:05:C0:BD:DF:08:C6';
export class ReleaseCloudflareError extends Error { constructor(readonly code:string,readonly status?:number){super(code);} }
function refuse(code:string):never{throw new ReleaseCloudflareError(code);}
const idPattern=/^[a-f0-9]{32}$/i,certificatePattern=/^(?:[a-f0-9]{32}|[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12})$/i;
const hash=(value:string|Buffer)=>createHash('sha256').update(value).digest('hex'),runFile=promisify(execFile);
type Row=Record<string,unknown>;
const row=(value:unknown):Row=>{if(!value||typeof value!=='object'||Array.isArray(value))return refuse('CLOUDFLARE_RESPONSE_INVALID');return value as Row;};
const id=(value:unknown)=>{if(typeof value!=='string'||!idPattern.test(value)||/^0{32}$/.test(value))return refuse('CLOUDFLARE_RESOURCE_ID_INVALID');return value.toLowerCase();};
function certId(value:unknown){if(typeof value!=='string'||!certificatePattern.test(value))return refuse('CLOUDFLARE_CERTIFICATE_INVALID');return value.toLowerCase();}
export type CloudflareApi=(path:string,init?:{method:'POST';body:Row})=>Promise<unknown>;
async function request(api:CloudflareApi,path:string,init?:{method:'POST';body:Row}){
  try{return await api(path,init);}catch(error){
    if(error instanceof ReleaseCloudflareError)throw error;
    const status=error&&typeof error==='object'?(error as {status?:unknown}).status:undefined;
    throw new ReleaseCloudflareError(status===401||status===403?'CLOUDFLARE_AUTH_REQUIRED':status===404?'CLOUDFLARE_NOT_FOUND':'CLOUDFLARE_REQUEST_FAILED',typeof status==='number'?status:undefined);
  }
}
async function list(api:CloudflareApi,path:string,paginated=true){
  const all:Row[]=[],seen=new Set<string>();
  for(let page=1;page<=20;page++){
    const value=await request(api,paginated?path+'?per_page=50&page='+page:path);
    if(!Array.isArray(value))return refuse('CLOUDFLARE_RESPONSE_INVALID');
    const items=value.map(row);
    for(const item of items){const key=String(item.id);if(seen.has(key))return refuse('CLOUDFLARE_LIST_INCOMPLETE');seen.add(key);all.push(item);}
    if(items.length<50)return all;
    if(!paginated)return refuse('CLOUDFLARE_LIST_INCOMPLETE');
  }
  return refuse('CLOUDFLARE_LIST_INCOMPLETE');
}
function named(items:Row[],field:string,name:string){const found=items.filter(item=>item[field]===name);if(found.length>1)return refuse('CLOUDFLARE_RESOURCE_NAME_AMBIGUOUS');return found[0];}
function runtimeUrl(target:ReleaseTarget,raw:string){
  let value:URL;
  try{value=new URL(parseNeonInput(raw).connectionString);
    if(decodeURIComponent(value.pathname.slice(1))!==target.database||decodeURIComponent(value.username)!==target.runtimeRole)refuse('STAGING_DATABASE_TARGET_MISMATCH');
  }catch(error){if(error instanceof ReleaseCloudflareError)throw error;return refuse('STAGING_DATABASE_URL_INVALID');}
  return value;
}
function pagesMatches(value:Row,target:ReleaseTarget){
  if(value.name!==target.pagesProject||value.subdomain!==new URL(target.origin).hostname||value.production_branch!=='main')refuse('STAGING_PAGES_MISMATCH');
}
function caMatches(value:Row){
  try{const certificate=new X509Certificate(String(value.certificates));if(value.ca!==true||certificate.ca!==true||certificate.fingerprint256!==neonCaFingerprint)refuse('CLOUDFLARE_CA_MISMATCH');}
  catch(error){if(error instanceof ReleaseCloudflareError)throw error;refuse('CLOUDFLARE_CA_MISMATCH');}
  return certId(value.id);
}
function hyperdriveMatches(value:Row,target:ReleaseTarget,url:URL,caCertificateId:string,productionId:string){
  const origin=row(value.origin),caching=row(value.caching),mtls=row(value.mtls);
  if(id(value.id)===productionId||value.name!==target.hyperdriveName||!['postgres','postgresql'].includes(String(origin.scheme))||
    origin.database!==target.database||origin.user!==target.runtimeRole||origin.host!==url.hostname||(origin.port??5432)!==5432||
    caching.disabled!==true||mtls.sslmode!=='verify-full'||certId(mtls.ca_certificate_id)!==caCertificateId||value.origin_connection_limit!==5)refuse('STAGING_HYPERDRIVE_MISMATCH');
}
export type StagingInfrastructure={
  format:'sune-staging-infrastructure/1';environment:'staging';target:ReleaseTarget;pagesProject:string;hyperdriveId:string;oauthKvId:string;caCertificateId:string;
  queryCaching:false;tlsMode:'verify-full';originConnectionLimit:5;changes:{pagesCreated:boolean;oauthKvCreated:boolean;caCreated:boolean;hyperdriveCreated:boolean};
};
// Importing this module never contacts a provider. Only this explicit staging-only
// function can issue POSTs; existing mismatched resources are never patched/deleted.
export async function prepareStagingCloudflare(api:CloudflareApi,targetInput:ReleaseTarget,rawRuntimeUrl:string,options:{productionHyperdriveId:string;productionOauthKvId:string}):Promise<StagingInfrastructure>{
  const target=validateTarget(targetInput);if(target.environment!=='staging')refuse('STAGING_TARGET_REQUIRED');
  const url=runtimeUrl(target,rawRuntimeUrl),productionHyperdriveId=id(options.productionHyperdriveId),productionOauthKvId=id(options.productionOauthKvId);
  let pages:Row|undefined;
  const found=await Promise.all([
    request(api,'/pages/projects/'+target.pagesProject).catch(error=>{if(error instanceof ReleaseCloudflareError&&error.status===404)return undefined;throw error;}),
    list(api,'/storage/kv/namespaces'),list(api,'/hyperdrive/configs'),list(api,'/mtls_certificates',false)
  ]);
  pages=found[0]===undefined?undefined:row(found[0]);const kv=named(found[1] as Row[],'title',stagingOauthTitle);
  let hyperdrive=named(found[2] as Row[],'name',target.hyperdriveName),ca=named(found[3] as Row[],'name',caName),namespace=kv;
  if(pages)pagesMatches(pages,target);
  if(namespace&&id(namespace.id)===productionOauthKvId)refuse('STAGING_OAUTH_KV_SHARED');
  let caCertificateId=ca?caMatches(ca):undefined;
  if(hyperdrive){if(!caCertificateId)refuse('STAGING_HYPERDRIVE_CA_MISSING');hyperdriveMatches(hyperdrive,target,url,caCertificateId,productionHyperdriveId);}
  const changes={pagesCreated:false,oauthKvCreated:false,caCreated:false,hyperdriveCreated:false};
  // Complete all read/consistency checks before creating any missing resource.
  if(!pages){pages=row(await request(api,'/pages/projects',{method:'POST',body:{name:target.pagesProject,production_branch:'main'}}));pagesMatches(pages,target);changes.pagesCreated=true;}
  if(!namespace){namespace=row(await request(api,'/storage/kv/namespaces',{method:'POST',body:{title:stagingOauthTitle}}));if(namespace.title!==stagingOauthTitle)refuse('STAGING_OAUTH_KV_MISMATCH');changes.oauthKvCreated=true;}
  const oauthKvId=id(namespace.id);if(oauthKvId===productionOauthKvId)refuse('STAGING_OAUTH_KV_SHARED');
  if(!ca){
    const pem=rootCertificates.find(value=>new X509Certificate(value).fingerprint256===neonCaFingerprint);
    if(!pem)refuse('CLOUDFLARE_TRUSTED_CA_MISSING');
    ca=row(await request(api,'/mtls_certificates',{method:'POST',body:{ca:true,name:caName,certificates:pem}}));caCertificateId=caMatches(ca);changes.caCreated=true;
  }
  if(!hyperdrive){
    hyperdrive=row(await request(api,'/hyperdrive/configs',{method:'POST',body:{name:target.hyperdriveName,
      origin:{scheme:'postgres',host:url.hostname,port:5432,database:target.database,user:target.runtimeRole,password:decodeURIComponent(url.password)},
      caching:{disabled:true},mtls:{sslmode:'verify-full',ca_certificate_id:caCertificateId},origin_connection_limit:5}}));changes.hyperdriveCreated=true;
  }
  hyperdriveMatches(hyperdrive,target,url,caCertificateId!,productionHyperdriveId);
  return {format:'sune-staging-infrastructure/1',environment:'staging',target,pagesProject:target.pagesProject,hyperdriveId:id(hyperdrive.id),oauthKvId,caCertificateId:caCertificateId!,
    queryCaching:false,tlsMode:'verify-full',originConnectionLimit:5,changes};
}
export function parseStagingCloudflareArgs(args:string[]){
  if(args.length!==3||args[0]!=='--environment'||args[1]!=='staging'||args[2]!=='--prepare')refuse('STAGING_PREPARE_USAGE');
  return releaseTarget('staging');
}
export function stagingMissingFields(values:Record<string,string|undefined>){
  return ['DISCORD_CLIENT_ID','DISCORD_CLIENT_SECRET','CURSOR_SIGNING_KEY','OIDC_FLOW_KEY'].filter(name=>!values[name]?.trim());
}
export function stagingInputDigest(values:Record<string,string|undefined>){
  return hash(JSON.stringify(Object.fromEntries(['NEON_RUNTIME_URL','DISCORD_CLIENT_ID','DISCORD_CLIENT_SECRET','CURSOR_SIGNING_KEY','OIDC_FLOW_KEY'].map(name=>[name,values[name]??'']))));
}
export async function prepareStagingWithFreshInputs(api:CloudflareApi,target:ReleaseTarget,initialValues:Record<string,string|undefined>,
  readValues:()=>Promise<Record<string,string|undefined>>,options:{productionHyperdriveId:string;productionOauthKvId:string}){
  const expectedRuntimeUrl=initialValues.NEON_RUNTIME_URL??'';
  const infrastructure=await prepareStagingCloudflare(api,target,expectedRuntimeUrl,options);
  // Provider calls may take minutes. A user can fill Discord fields while they
  // run; use that fresh input, never a stale pre-provider credential snapshot.
  const values={...await readValues()};
  if(values.NEON_RUNTIME_URL!==expectedRuntimeUrl)refuse('STAGING_INPUT_CHANGED');
  return {infrastructure,values};
}
export async function assertCurrentStagingInputs(values:Record<string,string|undefined>,readValues:()=>Promise<Record<string,string|undefined>>){
  if(stagingInputDigest(values)!==stagingInputDigest(await readValues()))refuse('STAGING_INPUT_CHANGED');
}
type BaseConfig=Record<string,unknown>;
export function stagingWorkerConfig(base:BaseConfig,infrastructure:StagingInfrastructure,values:Record<string,string|undefined>,backendRoot:string){
  const target=validateTarget(infrastructure.target);
  if(target.environment!=='staging'||base.name!==releaseTarget('production').worker||!isAbsolute(backendRoot)||stagingMissingFields(values).length)refuse('STAGING_WORKER_CONFIG_INVALID');
  const accountId=id(base.account_id),date=base.compatibility_date;
  if(typeof date!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(date)||!Array.isArray(base.compatibility_flags)||!base.compatibility_flags.includes('nodejs_compat'))refuse('STAGING_WORKER_CONFIG_INVALID');
  return {$schema:join(backendRoot,'node_modules/wrangler/config-schema.json'),name:target.worker,main:join(backendRoot,'src/worker.ts'),
    compatibility_date:date,compatibility_flags:[...base.compatibility_flags],build:{cwd:backendRoot,command:'npm run build && node scripts/build-worker-schemas.mjs'},
    workers_dev:false,preview_urls:false,vars:{PUBLIC_ORIGIN:target.origin,DISCORD_CLIENT_ID:values.DISCORD_CLIENT_ID!,MCP_ENABLED:'true',
      // This function rejects every non-staging target above.
      OAUTH_DIAGNOSTICS:target.environment==='staging'&&target.worker==='sune-api-staging'&&target.origin==='https://sune-web-staging.pages.dev'?'true':'false'},
    ratelimits:[{name:'AUTH_LIMITER',namespace_id:'1558011',simple:{limit:10,period:60}},{name:'API_LIMITER',namespace_id:'1558012',simple:{limit:120,period:60}}],
    observability:{enabled:false},account_id:accountId,hyperdrive:[{binding:'HYPERDRIVE',id:id(infrastructure.hyperdriveId)}],kv_namespaces:[{binding:'OAUTH_KV',id:id(infrastructure.oauthKvId)}]};
}
const within=(base:string,path:string)=>{const value=relative(base,path);return value!==''&&!isAbsolute(value)&&value!=='..'&&!value.startsWith('../')&&!value.startsWith('..\\');};
async function privateDirectory(root:string){
  const base=await realpath(root),local=join(root,'.local');await mkdir(local,{recursive:true,mode:0o700});
  if(!within(base,await realpath(local)))refuse('STAGING_PRIVATE_PATH_REQUIRED');
  const directory=join(local,'releases');await mkdir(directory,{recursive:true,mode:0o700});
  if(!within(await realpath(local),await realpath(directory)))refuse('STAGING_PRIVATE_PATH_REQUIRED');
  if(process.platform==='win32'){
    const identity=(await runFile('whoami.exe',[],{windowsHide:true})).stdout.trim();
    await runFile('icacls.exe',[directory,'/inheritance:r','/grant:r',identity+':(OI)(CI)F','*S-1-5-18:(OI)(CI)F','*S-1-5-32-544:(OI)(CI)F'],{windowsHide:true});
  }else await chmod(directory,0o700);
  return directory;
}
async function existing(path:string){
  try{const info=await lstat(path);if(!info.isFile()||info.isSymbolicLink()||info.size>1024*1024)refuse('STAGING_GENERATED_FILE_CONFLICT');return await readFile(path,'utf8');}
  catch(error){if((error as NodeJS.ErrnoException).code==='ENOENT')return undefined;throw error;}
}
async function atomicFile(path:string,content:string){
  const temporary=path+'.'+randomUUID()+'.tmp',handle=await open(temporary,'wx',0o600);
  try{
    if(process.platform==='win32'){const identity=(await runFile('whoami.exe',[],{windowsHide:true})).stdout.trim();await runFile('icacls.exe',[temporary,'/inheritance:r','/grant:r',identity+':F','*S-1-5-18:F','*S-1-5-32-544:F'],{windowsHide:true});}
    await handle.writeFile(content);await handle.sync();await handle.close();await rename(temporary,path);
  }catch(error){await handle.close().catch(()=>{});await unlink(temporary).catch(()=>{});throw error;}
}
function oneBinding(base:Row,field:string,binding:string){const items=base[field];if(!Array.isArray(items))return refuse('STAGING_PRODUCTION_CONFIG_INVALID');const found=items.filter(value=>row(value).binding===binding);if(found.length!==1)return refuse('STAGING_PRODUCTION_CONFIG_INVALID');return id(row(found[0]).id);}
export type StagingReadiness={format:'sune-staging-readiness/1';environment:'staging';deployReady:boolean;missingFields:string[];timestamp:string;
  inputSha256:string;generatedFiles?:GeneratedFileHashes;pendingGeneratedFiles?:GeneratedFileHashes;observedGeneratedFiles?:Partial<GeneratedFileHashes>};
type GeneratedFileHashes={configSha256:string;secretsSha256:string};
export type StagingGeneratedIo={
  readExisting():Promise<{config?:string;secrets?:string}>;
  writeReadiness(value:StagingReadiness):Promise<void>;writeConfig(value:string):Promise<void>;writeSecrets(value:string):Promise<void>;
  assertCurrentInputs():Promise<void>;
};
export async function writeStagingGeneratedArtifacts(readiness:StagingReadiness,contents:{config:string;secrets:string},io:StagingGeneratedIo):Promise<StagingReadiness>{
  try{
    if(readiness.format!=='sune-staging-readiness/1'||readiness.environment!=='staging'||readiness.deployReady!==false)refuse('STAGING_READINESS_INVALID');
    const disk=await io.readExisting(),observedGeneratedFiles:Partial<GeneratedFileHashes>={};
    for(const [kind,field]of [['config','configSha256'],['secrets','secretsSha256']] as const){
      const value=disk[kind];if(value===undefined)continue;
      const actual=hash(value),allowed=[readiness.generatedFiles?.[field],readiness.pendingGeneratedFiles?.[field],readiness.observedGeneratedFiles?.[field]];
      if(!allowed.includes(actual))refuse('STAGING_GENERATED_FILE_CONFLICT');
      observedGeneratedFiles[field]=actual;
    }
    const expected={configSha256:hash(contents.config),secretsSha256:hash(contents.secrets)};
    // Persist expected hashes BEFORE writes. Actual mixed old/new files are also
    // remembered, so resuming after another input change remains bounded/safe.
    const journal:StagingReadiness={...readiness,deployReady:false,pendingGeneratedFiles:expected,observedGeneratedFiles};
    await io.writeReadiness(journal);
    await io.writeConfig(contents.config);await io.writeSecrets(contents.secrets);
    await io.assertCurrentInputs();
    const {pendingGeneratedFiles:_pending,observedGeneratedFiles:_observed,...stable}=readiness;
    const ready:StagingReadiness={...stable,deployReady:true,generatedFiles:expected};
    await io.writeReadiness(ready);return ready;
  }catch(error){if(error instanceof ReleaseCloudflareError||error instanceof ReleaseTargetError)throw error;refuse('STAGING_GENERATION_FAILED');}
}
export async function main(args:string[]){
  const target=parseStagingCloudflareArgs(args),root=fileURLToPath(new URL('../../',import.meta.url));
  const base=row(JSON.parse(await readFile(join(root,'wrangler.jsonc'),'utf8'))),vars=row(base.vars),accountId=id(base.account_id);
  if(base.name!==releaseTarget('production').worker||vars.PUBLIC_ORIGIN!==releaseTarget('production').origin)refuse('STAGING_PRODUCTION_CONFIG_INVALID');
  const readValues=async()=>parseEnv(await readFile(join(root,'.env.staging'),'utf8'));
  const initialValues=await readValues();runtimeUrl(target,initialValues.NEON_RUNTIME_URL??'');
  const productionHyperdriveId=oneBinding(base,'hyperdrive','HYPERDRIVE'),productionOauthKvId=oneBinding(base,'kv_namespaces','OAUTH_KV');
  const directory=await privateDirectory(root),metadataPath=join(directory,'staging-infrastructure.json'),readinessPath=join(directory,'staging-readiness.json');
  const priorMetadata=await existing(metadataPath);if(priorMetadata&&row(JSON.parse(priorMetadata)).format!=='sune-staging-infrastructure/1')refuse('STAGING_GENERATED_FILE_CONFLICT');
  const priorText=await existing(readinessPath),prior=priorText?row(JSON.parse(priorText)):undefined;
  if(prior&&(prior.format!=='sune-staging-readiness/1'||prior.environment!=='staging'))refuse('STAGING_GENERATED_FILE_CONFLICT');
  const makeReadiness=(values:Record<string,string|undefined>):StagingReadiness=>({format:'sune-staging-readiness/1',environment:'staging',deployReady:false,
    missingFields:stagingMissingFields(values),timestamp:new Date().toISOString(),inputSha256:stagingInputDigest(values),
    ...(prior?.generatedFiles?{generatedFiles:prior.generatedFiles as GeneratedFileHashes}:{}),
    ...(prior?.pendingGeneratedFiles?{pendingGeneratedFiles:prior.pendingGeneratedFiles as GeneratedFileHashes}:{}),
    ...(prior?.observedGeneratedFiles?{observedGeneratedFiles:prior.observedGeneratedFiles as Partial<GeneratedFileHashes>}:{} )});
  // Invalidate any prior successful generation before remote calls or private
  // input awaits. Every later error leaves deployReady=false and old files intact.
  await atomicFile(readinessPath,JSON.stringify(makeReadiness(initialValues),null,2)+'\n');
  const appData=process.env.APPDATA;if(!appData)refuse('CLOUDFLARE_LOGIN_REQUIRED');
  const store=await readFile(join(appData!,'xdg.config/.wrangler/config/default.toml'),'utf8'),token=/^oauth_token\s*=\s*"([^"]+)"/m.exec(store)?.[1];
  if(!token)refuse('CLOUDFLARE_LOGIN_REQUIRED');
  const api:CloudflareApi=async(path,init)=>{
    // No provider response/error body is logged or saved; it can echo secrets.
    let response:Response;try{response=await fetch('https://api.cloudflare.com/client/v4/accounts/'+accountId+path,{method:init?.method??'GET',redirect:'error',
      headers:{authorization:'Bearer '+token,'content-type':'application/json'},...(init?{body:JSON.stringify(init.body)}:{}),signal:AbortSignal.timeout(45000)});}
    catch{throw new ReleaseCloudflareError('CLOUDFLARE_REQUEST_FAILED');}
    let value:Row;try{value=row(await response.json());}catch{throw new ReleaseCloudflareError('CLOUDFLARE_RESPONSE_INVALID',response.status);}
    if(!response.ok||value.success!==true)throw new ReleaseCloudflareError(response.status===401||response.status===403?'CLOUDFLARE_AUTH_REQUIRED':response.status===404?'CLOUDFLARE_NOT_FOUND':'CLOUDFLARE_REQUEST_FAILED',response.status);
    return value.result;
  };
  const {infrastructure,values}=await prepareStagingWithFreshInputs(api,target,initialValues,readValues,{productionHyperdriveId,productionOauthKvId});
  await atomicFile(metadataPath,JSON.stringify({...infrastructure,accountId},null,2)+'\n');
  const readiness=makeReadiness(values),missingFields=readiness.missingFields;
  await atomicFile(readinessPath,JSON.stringify(readiness,null,2)+'\n');
  if(missingFields.length){console.log(JSON.stringify({environment:'staging',infrastructureReady:true,deployReady:false,missingFields,
    metadataFile:'.local/releases/staging-infrastructure.json',readinessFile:'.local/releases/staging-readiness.json'}));refuse('STAGING_CONFIG_REQUIRED');}
  const production=parseEnv(await readFile(join(root,'.env.production'),'utf8'));
  const secrets=(value:Record<string,string|undefined>)=>releaseSecretMetadata({CURSOR_SIGNING_KEY:value.CURSOR_SIGNING_KEY,OIDC_FLOW_KEY:value.OIDC_FLOW_KEY,DISCORD_CLIENT_SECRET:value.DISCORD_CLIENT_SECRET});
  const stage=validateReleaseConfig({target,resources:{accountId,hyperdriveId:infrastructure.hyperdriveId,oauthKvId:infrastructure.oauthKvId,serviceBindingWorker:target.worker},
    runtimeDatabaseUrl:values.NEON_RUNTIME_URL,secretMetadata:secrets(values),discordClientId:values.DISCORD_CLIENT_ID});
  const prod=validateReleaseConfig({target:releaseTarget('production'),resources:{accountId,hyperdriveId:productionHyperdriveId,oauthKvId:productionOauthKvId,serviceBindingWorker:releaseTarget('production').worker},
    runtimeDatabaseUrl:production.NEON_RUNTIME_URL,secretMetadata:secrets(production),discordClientId:vars.DISCORD_CLIENT_ID});assertReleaseIsolation(prod,stage);
  const configPath=join(directory,'staging-api.wrangler.jsonc'),secretsPath=join(directory,'staging-worker-secrets.json');
  const config=JSON.stringify(stagingWorkerConfig(base,infrastructure,values,root),null,2)+'\n';
  const secretFile=JSON.stringify({DISCORD_CLIENT_SECRET:values.DISCORD_CLIENT_SECRET,CURSOR_SIGNING_KEY:values.CURSOR_SIGNING_KEY,OIDC_FLOW_KEY:values.OIDC_FLOW_KEY},null,2)+'\n';
  await writeStagingGeneratedArtifacts(readiness,{config,secrets:secretFile},{
    async readExisting(){const config=await existing(configPath),secrets=await existing(secretsPath);return {...(config===undefined?{}:{config}),...(secrets===undefined?{}:{secrets})};},
    writeReadiness:value=>atomicFile(readinessPath,JSON.stringify(value,null,2)+'\n'),
    writeConfig:value=>atomicFile(configPath,value),writeSecrets:value=>atomicFile(secretsPath,value),
    assertCurrentInputs:()=>assertCurrentStagingInputs(values,readValues)
  });
  console.log(JSON.stringify({environment:'staging',infrastructureReady:true,deployReady:true,missingFields:[],metadataFile:'.local/releases/staging-infrastructure.json',
    readinessFile:'.local/releases/staging-readiness.json',configFile:'.local/releases/staging-api.wrangler.jsonc',secretsFile:'.local/releases/staging-worker-secrets.json'}));
}
if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url)main(process.argv.slice(2)).catch(error=>{
  const code=error instanceof ReleaseCloudflareError||error instanceof ReleaseTargetError?error.code:'STAGING_PREPARATION_FAILED';
  console.error(JSON.stringify({error:code,secretDetailsOmitted:true}));process.exitCode=1;
});
