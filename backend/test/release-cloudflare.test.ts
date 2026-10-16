import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash, X509Certificate } from 'node:crypto';
import { rootCertificates } from 'node:tls';
import { resolve } from 'node:path';
import { releaseTarget, ReleaseTargetError } from '../scripts/release-target.js';
import { prepareStagingCloudflare, parseStagingCloudflareArgs, stagingWorkerConfig, stagingMissingFields, stagingInputDigest,
  ReleaseCloudflareError, stagingOauthTitle, caName, neonCaFingerprint, prepareStagingWithFreshInputs, assertCurrentStagingInputs, writeStagingGeneratedArtifacts, type CloudflareApi, type StagingReadiness } from '../scripts/release-cloudflare.js';

type Row=Record<string,unknown>;
const marker='PRIVATE_STAGING_TEST_MARKER',target=releaseTarget('staging');
const hex=(value:string)=>createHash('sha256').update(value).digest('hex').slice(0,32);
const ids={productionHd:hex('prod-hd'),productionKv:hex('prod-kv'),stageHd:hex('stage-hd'),stageKv:hex('stage-kv'),ca:'18d8c290-7287-4d3c-a095-04b523767e9c'};
const options={productionHyperdriveId:ids.productionHd,productionOauthKvId:ids.productionKv};
const url='postgresql://sune_runtime_staging:'+marker+'@ep-staging-test.neon.tech/sune_staging?sslmode=verify-full';
const pem=rootCertificates.find(value=>new X509Certificate(value).fingerprint256===neonCaFingerprint)!;
function ca(){return {id:ids.ca,name:caName,ca:true,certificates:pem};}
function hd(){return {id:ids.stageHd,name:'sune-staging',origin:{scheme:'postgres',host:'ep-staging-test.neon.tech',port:5432,database:'sune_staging',user:'sune_runtime_staging'},
  caching:{disabled:true},mtls:{sslmode:'verify-full',ca_certificate_id:ids.ca},origin_connection_limit:5};}
function project(){return {name:'sune-web-staging',subdomain:'sune-web-staging.pages.dev',production_branch:'main'};}
function namespace(){return {id:ids.stageKv,title:stagingOauthTitle};}
function mock(initial:{pages?:Row;namespaces?:Row[];hyperdrives?:Row[];certificates?:Row[]}={}){
  const state={pages:initial.pages,namespaces:initial.namespaces??[],hyperdrives:initial.hyperdrives??[],certificates:initial.certificates??[]};
  const calls:{path:string;method:string;body?:Row}[]=[];let failPath:string|undefined;
  const api:CloudflareApi=async(path,init)=>{
    calls.push({path,method:init?.method??'GET',...(init?{body:init.body}:{})});
    if(failPath===path){failPath=undefined;throw Object.assign(new Error(marker+' provider body'),{status:403});}
    const parsed=new URL(path,'https://provider.invalid'),name=parsed.pathname;
    if(!init){
      if(name==='/pages/projects/sune-web-staging'){if(state.pages)return state.pages;throw {status:404};}
      const value=name==='/storage/kv/namespaces'?state.namespaces:name==='/hyperdrive/configs'?state.hyperdrives:name==='/mtls_certificates'?state.certificates:undefined;
      if(!value)throw new Error('Unexpected mock endpoint');
      const page=Number(parsed.searchParams.get('page')??'1'),size=Number(parsed.searchParams.get('per_page')??'50');return value.slice((page-1)*size,page*size);
    }
    if(name==='/pages/projects'){state.pages={...init.body,subdomain:'sune-web-staging.pages.dev'};return state.pages;}
    if(name==='/storage/kv/namespaces'){const value={...init.body,id:ids.stageKv};state.namespaces.push(value);return value;}
    if(name==='/mtls_certificates'){const value={...init.body,id:ids.ca};state.certificates.push(value);return value;}
    if(name==='/hyperdrive/configs'){const value={...init.body,id:ids.stageHd};state.hyperdrives.push(value);return value;}
    throw new Error('Unexpected mock mutation');
  };
  return {state,calls,api,failOnce(path:string){failPath=path;}};
}
const posted=<T extends {method:string}>(calls:T[])=>calls.filter(call=>call.method!=='GET');
function failure(code:string){return (error:unknown)=>{assert.ok(error instanceof ReleaseCloudflareError||error instanceof ReleaseTargetError);assert.equal(error.code,code);
  assert.equal(String(error).includes(marker),false);assert.equal(JSON.stringify(error).includes(marker),false);assert.equal(String(error).includes('postgresql://'),false);return true;};}
test('Explicit staging CLI is required and production/malformed URL targets fail before any provider access',async()=>{
  assert.equal(parseStagingCloudflareArgs(['--environment','staging','--prepare']).environment,'staging');
  for(const args of [[],['--prepare'],['--environment','production','--prepare'],['--environment','staging'],['--environment','staging','--prepare','--deploy']]){
    assert.throws(()=>parseStagingCloudflareArgs(args),failure('STAGING_PREPARE_USAGE'));
  }
  const m=mock();
  await assert.rejects(prepareStagingCloudflare(m.api,releaseTarget('production'),url,options),failure('STAGING_TARGET_REQUIRED'));
  await assert.rejects(prepareStagingCloudflare(m.api,target,url.replace('/sune_staging','/sune_production'),options),failure('STAGING_DATABASE_TARGET_MISMATCH'));
  await assert.rejects(prepareStagingCloudflare(m.api,target,url.replace('sune_runtime_staging:','sune_runtime:'),options),failure('STAGING_DATABASE_TARGET_MISMATCH'));
  await assert.rejects(prepareStagingCloudflare(m.api,target,url.replace('verify-full','disable'),options),failure('STAGING_DATABASE_URL_INVALID'));
  assert.equal(m.calls.length,0);
});
test('Existing correct named staging resources and shared public CA are reused without any mutation',async()=>{
  const m=mock({pages:project(),namespaces:[{id:ids.productionKv,title:'sune-agent-oauth'},namespace()],hyperdrives:[hd()],certificates:[ca()]});
  const result=await prepareStagingCloudflare(m.api,target,url,options);
  assert.deepEqual(result.changes,{pagesCreated:false,oauthKvCreated:false,caCreated:false,hyperdriveCreated:false});
  assert.equal(result.hyperdriveId,ids.stageHd);assert.equal(result.oauthKvId,ids.stageKv);assert.equal(result.caCertificateId,ids.ca);
  assert.equal(posted(m.calls).length,0);assert.equal(JSON.stringify(result).includes(marker),false);assert.equal(JSON.stringify(result).includes('postgresql://'),false);
});
test('Missing resources create only staging Pages/KV/Hyperdrive and the pinned public CA; a rerun is idempotent',async()=>{
  const m=mock(),first=await prepareStagingCloudflare(m.api,target,url,options);
  assert.deepEqual(first.changes,{pagesCreated:true,oauthKvCreated:true,caCreated:true,hyperdriveCreated:true});
  const writes=posted(m.calls);assert.deepEqual(writes.map(call=>call.path),['/pages/projects','/storage/kv/namespaces','/mtls_certificates','/hyperdrive/configs']);
  const request=m.calls.find(call=>call.method==='POST'&&call.path==='/hyperdrive/configs')!.body!;
  assert.equal((request.origin as Row).database,'sune_staging');assert.equal((request.origin as Row).user,'sune_runtime_staging');
  assert.equal((request.origin as Row).password,marker);assert.equal((request.caching as Row).disabled,true);assert.equal((request.mtls as Row).sslmode,'verify-full');assert.equal(request.origin_connection_limit,5);
  const before=writes.length,second=await prepareStagingCloudflare(m.api,target,url,options);assert.equal(posted(m.calls).length,before);
  assert.equal(second.hyperdriveId,first.hyperdriveId);assert.equal(second.oauthKvId,first.oauthKvId);assert.equal(JSON.stringify(second).includes(marker),false);
});
test('Existing Pages branch/subdomain/name mismatch is refused before creating missing resources',async()=>{
  for(const change of [{production_branch:'production'},{subdomain:'sune-web.pages.dev'},{name:'sune-web'}]){
    const m=mock({pages:{...project(),...change},certificates:[ca()]});
    await assert.rejects(prepareStagingCloudflare(m.api,target,url,options),failure('STAGING_PAGES_MISMATCH'));assert.equal(posted(m.calls).length,0);
  }
});
test('Production OAuth KV or Hyperdrive IDs cannot be reused even with a staging-looking name',async()=>{
  const m=mock({pages:project(),namespaces:[{...namespace(),id:ids.productionKv}],certificates:[ca()]});
  await assert.rejects(prepareStagingCloudflare(m.api,target,url,options),failure('STAGING_OAUTH_KV_SHARED'));assert.equal(posted(m.calls).length,0);
  const n=mock({pages:project(),namespaces:[namespace()],hyperdrives:[{...hd(),id:ids.productionHd}],certificates:[ca()]});
  await assert.rejects(prepareStagingCloudflare(n.api,target,url,options),failure('STAGING_HYPERDRIVE_MISMATCH'));assert.equal(posted(n.calls).length,0);
});
test('Wrong existing Hyperdrive DB/user/host/cache/TLS/limit or missing CA is refused without PATCH/DELETE or earlier creation',async()=>{
  for(const change of [{origin:{...(hd().origin as Row),database:'sune_production'}},{origin:{...(hd().origin as Row),user:'sune_runtime'}},
    {origin:{...(hd().origin as Row),host:'ep-production.neon.tech'}},{caching:{disabled:false}},{mtls:{sslmode:'require',ca_certificate_id:ids.ca}},{origin_connection_limit:20}]){
    const m=mock({namespaces:[namespace()],hyperdrives:[{...hd(),...change}],certificates:[ca()]});
    await assert.rejects(prepareStagingCloudflare(m.api,target,url,options),failure('STAGING_HYPERDRIVE_MISMATCH'));assert.equal(posted(m.calls).length,0);
  }
  const m=mock({hyperdrives:[hd()]});
  await assert.rejects(prepareStagingCloudflare(m.api,target,url,options),failure('STAGING_HYPERDRIVE_CA_MISSING'));assert.equal(posted(m.calls).length,0);
});
test('Wrong CA fingerprint and ambiguous names are refused rather than overwriting public certificates or namespaces',async()=>{
  const other=rootCertificates.find(value=>new X509Certificate(value).fingerprint256!==neonCaFingerprint)!;
  const m=mock({pages:project(),certificates:[{...ca(),certificates:other}]});
  await assert.rejects(prepareStagingCloudflare(m.api,target,url,options),failure('CLOUDFLARE_CA_MISMATCH'));assert.equal(posted(m.calls).length,0);
  const n=mock({pages:project(),namespaces:[namespace(),{...namespace(),id:hex('duplicate')}],certificates:[ca()]});
  await assert.rejects(prepareStagingCloudflare(n.api,target,url,options),failure('CLOUDFLARE_RESOURCE_NAME_AMBIGUOUS'));assert.equal(posted(n.calls).length,0);
});
test('Read-only inventory pagination locates existing namespaces beyond page one without duplicate creation',async()=>{
  const namespaces=[...Array.from({length:50},(_,index)=>({id:hex('namespace'+index),title:'other-'+index})),namespace()];
  const m=mock({pages:project(),namespaces,hyperdrives:[hd()],certificates:[ca()]});
  await prepareStagingCloudflare(m.api,target,url,options);
  assert.equal(m.calls.some(call=>call.path.includes('/storage/kv/namespaces?per_page=50&page=2')),true);assert.equal(posted(m.calls).length,0);
});
test('Provider auth/error bodies are sanitized and partially created staging resources are preserved for safe rerun',async()=>{
  const m=mock({certificates:[ca()]});m.failOnce('/storage/kv/namespaces');
  await assert.rejects(prepareStagingCloudflare(m.api,target,url,options),failure('CLOUDFLARE_AUTH_REQUIRED'));assert.equal(m.state.pages?.name,'sune-web-staging');
  const before=posted(m.calls).filter(call=>call.path==='/pages/projects').length;
  await prepareStagingCloudflare(m.api,target,url,options);
  assert.equal(posted(m.calls).filter(call=>call.path==='/pages/projects').length,before);
  const bad:CloudflareApi=async()=>{throw new Error(marker+' Authorization Bearer '+url);};
  await assert.rejects(prepareStagingCloudflare(bad,target,url,options),failure('CLOUDFLARE_REQUEST_FAILED'));
});
test('Generated staging config has absolute build paths and isolated resources/rate namespaces without copied production vars or secrets',async()=>{
  const m=mock({pages:project(),namespaces:[namespace()],hyperdrives:[hd()],certificates:[ca()]});
  const infrastructure=await prepareStagingCloudflare(m.api,target,url,options);
  const values={DISCORD_CLIENT_ID:'1558007339959848971',DISCORD_CLIENT_SECRET:marker,CURSOR_SIGNING_KEY:Buffer.alloc(32,5).toString('base64'),OIDC_FLOW_KEY:Buffer.alloc(32,6).toString('base64')};
  const base={name:'sune-api',account_id:hex('account'),compatibility_date:'2026-10-01',compatibility_flags:['nodejs_compat'],vars:{PUBLIC_ORIGIN:'https://sune-web.pages.dev',PRIVATE_VAR:marker}};
  const config=stagingWorkerConfig(base,infrastructure,values,resolve('backend'));
  assert.equal(config.vars.OAUTH_DIAGNOSTICS,'true');
  assert.throws(()=>stagingWorkerConfig(base,{...infrastructure,target:releaseTarget('production')},values,resolve('backend')),/STAGING_WORKER_CONFIG_INVALID/);
  assert.equal(config.name,'sune-api-staging');assert.equal(config.vars.PUBLIC_ORIGIN,'https://sune-web-staging.pages.dev');assert.equal(config.vars.DISCORD_CLIENT_ID,values.DISCORD_CLIENT_ID);
  assert.equal(config.workers_dev,false);assert.equal(config.preview_urls,false);assert.equal(config.hyperdrive[0]!.id,ids.stageHd);assert.equal(config.kv_namespaces[0]!.id,ids.stageKv);
  assert.equal(config.ratelimits.some(limit=>['1558001','1558002'].includes(limit.namespace_id)),false);
  assert.equal(JSON.stringify(config).includes(marker),false);assert.equal(JSON.stringify(config).includes('postgresql://'),false);
  assert.equal(stagingMissingFields(values).length,0);assert.deepEqual(stagingMissingFields({}),['DISCORD_CLIENT_ID','DISCORD_CLIENT_SECRET','CURSOR_SIGNING_KEY','OIDC_FLOW_KEY']);
  assert.notEqual(stagingInputDigest(values),stagingInputDigest({...values,DISCORD_CLIENT_SECRET:marker+'changed'}));
});

test('Credentials filled while provider calls are awaiting are reread and used; changed runtime URL aborts',async()=>{
  const initial={NEON_RUNTIME_URL:url,DISCORD_CLIENT_ID:'',DISCORD_CLIENT_SECRET:'',CURSOR_SIGNING_KEY:'key-a',OIDC_FLOW_KEY:'key-b'};
  let current={...initial};
  const m=mock({pages:project(),namespaces:[namespace()],certificates:[ca()]});
  const api:CloudflareApi=async(path,init)=>{
    const value=await m.api(path,init);
    if(path==='/hyperdrive/configs'&&init)current={...current,DISCORD_CLIENT_ID:'1558007339959848971',DISCORD_CLIENT_SECRET:marker+'fresh'};
    return value;
  };
  const result=await prepareStagingWithFreshInputs(api,target,initial,async()=>current,options);
  assert.equal(result.values.DISCORD_CLIENT_ID,'1558007339959848971');assert.equal(result.values.DISCORD_CLIENT_SECRET,marker+'fresh');
  assert.equal(result.infrastructure.hyperdriveId,ids.stageHd);assert.equal(initial.DISCORD_CLIENT_SECRET,'');
  const changed={...current,NEON_RUNTIME_URL:url.replace(marker,marker+'changed')};
  await assert.rejects(prepareStagingWithFreshInputs(m.api,target,initial,async()=>changed,options),failure('STAGING_INPUT_CHANGED'));
});
test('Final readiness input gate rejects selected credentials changed after generation and ignores unrelated unused fields',async()=>{
  const current={NEON_RUNTIME_URL:url,DISCORD_CLIENT_ID:'1558007339959848971',DISCORD_CLIENT_SECRET:marker,CURSOR_SIGNING_KEY:'key-a',OIDC_FLOW_KEY:'key-b'};
  await assertCurrentStagingInputs(current,async()=>({...current,UNUSED_SETTING:'changed'}));
  for(const field of ['NEON_RUNTIME_URL','DISCORD_CLIENT_ID','DISCORD_CLIENT_SECRET','CURSOR_SIGNING_KEY','OIDC_FLOW_KEY']){
    await assert.rejects(assertCurrentStagingInputs(current,async()=>({...current,[field]:current[field as keyof typeof current]+'changed'})),failure('STAGING_INPUT_CHANGED'));
  }
});
const fullHash=(value:string)=>createHash('sha256').update(value).digest('hex');
function readiness():StagingReadiness{return {format:'sune-staging-readiness/1',environment:'staging',deployReady:false,missingFields:[],
  timestamp:'2026-10-16T00:00:00.000Z',inputSha256:fullHash('input')};}
function writer(initialDisk:{config?:string;secrets?:string},initialReadiness:StagingReadiness){
  const state={disk:{...initialDisk},readiness:structuredClone(initialReadiness)};
  let stopAt:string|undefined;
  return {state,interruptAt(value:string|undefined){stopAt=value;},io:{
    async readExisting(){return {...state.disk};},
    async writeReadiness(value:StagingReadiness){
      if(stopAt==='ready'&&value.deployReady){stopAt=undefined;throw new Error(marker+' simulated interrupted write');}
      state.readiness=structuredClone(value);
      if(stopAt==='journal'&&!value.deployReady){stopAt=undefined;throw new Error(marker+' simulated interrupted write');}},
    async writeConfig(value:string){state.disk.config=value;if(stopAt==='config'){stopAt=undefined;throw new Error(marker+' simulated config interruption');}},
    async writeSecrets(value:string){state.disk.secrets=value;if(stopAt==='secrets'){stopAt=undefined;throw new Error(marker+' simulated secrets interruption');}},
    async assertCurrentInputs(){if(stopAt==='input'){stopAt=undefined;throw new ReleaseCloudflareError('STAGING_INPUT_CHANGED');}}
  }};
}
test('First generation records pending hashes before writes and resumes at every interrupted file boundary',async()=>{
  const content={config:'new-config',secrets:marker+'-new-secrets'};
  for(const boundary of ['journal','config','secrets','ready','input']){
    const h=writer({},readiness());h.interruptAt(boundary);
    await assert.rejects(writeStagingGeneratedArtifacts(h.state.readiness,content,h.io),failure(boundary==='input'?'STAGING_INPUT_CHANGED':'STAGING_GENERATION_FAILED'));
    assert.equal(h.state.readiness.deployReady,false);
    assert.deepEqual(h.state.readiness.pendingGeneratedFiles,{configSha256:fullHash(content.config),secretsSha256:fullHash(content.secrets)});
    h.interruptAt(undefined);
    const ready=await writeStagingGeneratedArtifacts(h.state.readiness,content,h.io);
    assert.equal(ready.deployReady,true);assert.deepEqual(h.state.disk,content);
    assert.equal(Object.hasOwn(ready,'pendingGeneratedFiles'),false);assert.equal(Object.hasOwn(ready,'observedGeneratedFiles'),false);
  }
});
test('Known mixed prior/new files can resume after repeated interruptions and changed next input without trusting manual edits',async()=>{
  const old={config:'old-config',secrets:'old-secrets'},next={config:'new-config',secrets:marker+'new-secrets'};
  const initial={...readiness(),generatedFiles:{configSha256:fullHash(old.config),secretsSha256:fullHash(old.secrets)}};
  const h=writer(old,initial);h.interruptAt('config');
  await assert.rejects(writeStagingGeneratedArtifacts(h.state.readiness,next,h.io),failure('STAGING_GENERATION_FAILED'));
  assert.deepEqual(h.state.disk,{config:next.config,secrets:old.secrets});
  const later={config:'later-config',secrets:marker+'later-secrets'};h.interruptAt('journal');
  await assert.rejects(writeStagingGeneratedArtifacts(h.state.readiness,later,h.io),failure('STAGING_GENERATION_FAILED'));
  assert.equal(h.state.readiness.observedGeneratedFiles?.configSha256,fullHash(next.config));
  assert.equal(h.state.readiness.observedGeneratedFiles?.secretsSha256,fullHash(old.secrets));
  h.interruptAt(undefined);await writeStagingGeneratedArtifacts(h.state.readiness,later,h.io);assert.deepEqual(h.state.disk,later);
  const edited=writer({...later,config:'manual-unrecognized-edit'},{...h.state.readiness,deployReady:false});
  await assert.rejects(writeStagingGeneratedArtifacts(edited.state.readiness,next,edited.io),failure('STAGING_GENERATED_FILE_CONFLICT'));
  assert.equal(edited.state.disk.config,'manual-unrecognized-edit');
});
