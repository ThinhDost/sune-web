import { test,type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp,mkdir,writeFile,rename,symlink,link,rm,open } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join,resolve,relative,isAbsolute,basename } from 'node:path';
import { createHash } from 'node:crypto';
import { scanReleaseArtifacts,assertStagingDeployReady,validatePagesRelease,ReleaseArtifactError } from '../scripts/release-artifacts.js';
import { hashArtifactEntries,releaseTarget } from '../scripts/release-target.js';
import { stagingInputDigest } from '../scripts/release-cloudflare.js';

const marker='PRIVATE_RELEASE_TEST_MARKER',sha=(text:string)=>createHash('sha256').update(text).digest('hex');
async function fixture(t:TestContext){
  const base=resolve(tmpdir()),root=await mkdtemp(join(base,'sune-release-artifacts-'));
  t.after(async()=>{
    const path=resolve(root),inside=relative(base,path);
    assert.ok(inside&&!isAbsolute(inside)&&inside!=='..'&&!inside.startsWith('..'+(process.platform==='win32'?'\\':'/'))&&basename(path).startsWith('sune-release-artifacts-'));
    await rm(path,{recursive:true,force:true});
  });
  const upload=join(root,'upload');await mkdir(upload);return {root,upload};
}
function refused(code?:string){return(error:unknown)=>{
  assert.ok(error instanceof ReleaseArtifactError);
  if(code)assert.equal(error.code,code);
  assert.equal(String(error).includes(marker),false);assert.equal(JSON.stringify(error).includes(marker),false);
  assert.equal(String(error).includes('postgresql://'),false);return true;
};}

test('Real directories hash names and exact bytes deterministically and match framed artifact entries',async t=>{
  const f=await fixture(t);await mkdir(join(f.upload,'assets'));
  await writeFile(join(f.upload,'index.html'),'welcome');await writeFile(join(f.upload,'assets','logo.svg'),'<svg/>');
  const first=await scanReleaseArtifacts(f.upload),second=await scanReleaseArtifacts(f.upload);
  const expected=hashArtifactEntries([{path:'index.html',bytes:'welcome'},{path:'assets/logo.svg',bytes:'<svg/>'}]);
  assert.deepEqual(first,second);assert.deepEqual(first,{sha256:expected.sha256,fileCount:2,byteCount:13});
  await rename(join(f.upload,'assets','logo.svg'),join(f.upload,'assets','symbol.svg'));
  assert.notEqual((await scanReleaseArtifacts(f.upload)).sha256,first.sha256);
  await writeFile(join(f.upload,'index.html'),'changed');
  assert.notEqual((await scanReleaseArtifacts(f.upload)).sha256,second.sha256);
});

test('Private file and directory names are rejected before contents can become an upload artifact',async t=>{
  const f=await fixture(t);
  for(const name of ['.env','.env.staging','.ENV.production','private-secrets.json','.local','.git','node_modules']){
    const upload=join(f.root,'candidate-'+sha(name).slice(0,8));await mkdir(upload);
    if(name==='node_modules'||name==='.local'||name==='.git'){await mkdir(join(upload,name));await writeFile(join(upload,name,'data.txt'),marker);}
    else await writeFile(join(upload,name),marker);
    await assert.rejects(scanReleaseArtifacts(upload),refused('RELEASE_ARTIFACT_PRIVATE_CONTENT_REFUSED'));
  }
});

test('Root files, missing roots, empty roots and oversized sparse files fail with sanitized bounded errors',async t=>{
  const f=await fixture(t);const file=join(f.root,'file.txt');await writeFile(file,marker);
  await assert.rejects(scanReleaseArtifacts(file),refused('RELEASE_ARTIFACT_ROOT_REFUSED'));
  await assert.rejects(scanReleaseArtifacts(join(f.root,'missing')),refused('RELEASE_ARTIFACT_SCAN_FAILED'));
  await assert.rejects(scanReleaseArtifacts(f.upload),refused('RELEASE_ARTIFACT_SCAN_FAILED'));
  const handle=await open(join(f.upload,'large.bin'),'wx');await handle.truncate(256*1024*1024+1);await handle.close();
  await assert.rejects(scanReleaseArtifacts(f.upload),refused('RELEASE_ARTIFACT_LIMIT_EXCEEDED'));
});

test('Root and nested directory links are rejected without traversing an outside fixture directory',async t=>{
  const f=await fixture(t),outside=join(f.root,'outside');await mkdir(outside);await writeFile(join(outside,'data.txt'),marker);
  const alias=join(f.root,'alias');await symlink(outside,alias,process.platform==='win32'?'junction':'dir');
  await assert.rejects(scanReleaseArtifacts(alias),refused('RELEASE_ARTIFACT_ROOT_REFUSED'));
  await symlink(outside,join(f.upload,'alias'),process.platform==='win32'?'junction':'dir');
  await assert.rejects(scanReleaseArtifacts(f.upload),refused(process.platform==='win32'?'RELEASE_ARTIFACT_LINK_OR_LIMIT_REFUSED':'RELEASE_ARTIFACT_LINK_REFUSED'));
});

test('Hardlinked files are rejected even when their upload filename appears public',async t=>{
  const f=await fixture(t),outside=join(f.root,'outside.txt');await writeFile(outside,marker);await link(outside,join(f.upload,'public.txt'));
  await assert.rejects(scanReleaseArtifacts(f.upload),refused('RELEASE_ARTIFACT_LINK_REFUSED'));
});

const values={NEON_RUNTIME_URL:'postgresql://sune_runtime_staging:'+marker+'@ep-stage-test.neon.tech/sune_staging?sslmode=verify-full',
  DISCORD_CLIENT_ID:'1558007339959848971',DISCORD_CLIENT_SECRET:marker,CURSOR_SIGNING_KEY:Buffer.alloc(32,5).toString('base64'),OIDC_FLOW_KEY:Buffer.alloc(32,6).toString('base64')};
function deployment(){
  const root=resolve('backend');
  const config={name:'sune-api-staging',account_id:'1'.repeat(32),main:join(root,'src','worker.ts'),compatibility_date:'2026-10-01',compatibility_flags:['nodejs_compat'],
    build:{cwd:root,command:'npm run build && node scripts/build-worker-schemas.mjs'},workers_dev:false,preview_urls:false,
    vars:{PUBLIC_ORIGIN:'https://sune-web-staging.pages.dev',DISCORD_CLIENT_ID:values.DISCORD_CLIENT_ID,MCP_ENABLED:'true',OAUTH_DIAGNOSTICS:'true'},
    hyperdrive:[{binding:'HYPERDRIVE',id:'2'.repeat(32)}],kv_namespaces:[{binding:'OAUTH_KV',id:'3'.repeat(32)}]};
  const secrets={DISCORD_CLIENT_SECRET:values.DISCORD_CLIENT_SECRET,CURSOR_SIGNING_KEY:values.CURSOR_SIGNING_KEY,OIDC_FLOW_KEY:values.OIDC_FLOW_KEY};
  const configText=JSON.stringify(config),secretsText=JSON.stringify(secrets);
  const readiness={format:'sune-staging-readiness/1',environment:'staging',deployReady:true,missingFields:[],
    timestamp:'2026-10-16T00:00:00.000Z',inputSha256:stagingInputDigest(values),generatedFiles:{configSha256:sha(configText),secretsSha256:sha(secretsText)}};
  return {config,secrets,configText,secretsText,readiness};
}
function generated(readiness:ReturnType<typeof deployment>['readiness'],config:string,secrets:string){
  return {...readiness,generatedFiles:{configSha256:sha(config),secretsSha256:sha(secrets)}};
}

test('Deploy gate returns only safe target evidence and rejects stale input, false readiness or changed saved files',()=>{
  const d=deployment(),proof=assertStagingDeployReady(values,d.readiness,d.configText,d.secretsText);
  assert.equal(proof.environment,'staging');assert.equal(proof.worker,'sune-api-staging');
  assert.equal(JSON.stringify(proof).includes(marker),false);assert.equal(JSON.stringify(proof).includes('postgresql://'),false);
  assert.throws(()=>assertStagingDeployReady({...values,DISCORD_CLIENT_SECRET:marker+'changed'},d.readiness,d.configText,d.secretsText),refused('STAGING_DEPLOY_NOT_READY'));
  assert.throws(()=>assertStagingDeployReady(values,{...d.readiness,deployReady:false},d.configText,d.secretsText),refused('STAGING_DEPLOY_NOT_READY'));
  assert.throws(()=>assertStagingDeployReady(values,d.readiness,d.configText+'\n',d.secretsText),refused('STAGING_DEPLOY_ARTIFACT_CHANGED'));
  assert.throws(()=>assertStagingDeployReady(values,d.readiness,d.configText,d.secretsText+'\n'),refused('STAGING_DEPLOY_ARTIFACT_CHANGED'));
});

test('Deploy gate refuses production origins/names, extra bindings/variables/secrets and changed secret values',()=>{
  const d=deployment();
  for(const change of [{name:'sune-api'},{vars:{...d.config.vars,PUBLIC_ORIGIN:'https://sune-web.pages.dev'}},{workers_dev:true},{vars:{...d.config.vars,OAUTH_DIAGNOSTICS:'false'}},
    {routes:['example.invalid/*']},{env:{production:{}}},{services:[{binding:'SUNE_API',service:'sune-api'}]},
    {hyperdrive:[...d.config.hyperdrive,{binding:'EXTRA',id:'4'.repeat(32)}]},{vars:{...d.config.vars,PRIVATE_VAR:marker}}]){
    const config=JSON.stringify({...d.config,...change});
    assert.throws(()=>assertStagingDeployReady(values,generated(d.readiness,config,d.secretsText),config,d.secretsText),refused());
  }
  for(const secrets of [{...d.secrets,EXTRA_SECRET:marker},{...d.secrets,DISCORD_CLIENT_SECRET:marker+'changed'}]){
    const text=JSON.stringify(secrets);
    assert.throws(()=>assertStagingDeployReady(values,generated(d.readiness,d.configText,text),d.configText,text),refused());
  }
  assert.throws(()=>assertStagingDeployReady(values,d.readiness,marker,d.secretsText),refused('STAGING_DEPLOY_ARTIFACT_CHANGED'));
});

test('Pages sidecar verifies canonical target, exact gateway hash/count and remains outside upload files',async t=>{
  const f=await fixture(t),worker='export default {fetch(){ return new Response("staging"); }}';
  await writeFile(join(f.upload,'_worker.js'),worker);await writeFile(join(f.upload,'index.html'),'welcome');
  const sidecar=join(f.root,'upload.release.json'),metadata={format:'sune.pages-release/1',environment:'staging',
    canonicalOrigin:'https://sune-web-staging.pages.dev',apiService:'sune-api-staging',gatewaySha256:sha(worker),fileCount:2};
  await writeFile(sidecar,JSON.stringify(metadata));
  const proof=await validatePagesRelease(f.upload,sidecar,releaseTarget('staging'));
  assert.equal(proof.environment,'staging');assert.equal(proof.fileCount,2);
  assert.equal(proof.gatewaySha256,sha(worker));assert.equal(proof.sha256,(await scanReleaseArtifacts(f.upload)).sha256);
  for(const change of [{environment:'production'},{canonicalOrigin:'https://sune-web.pages.dev'},{apiService:'sune-api'},{gatewaySha256:'0'.repeat(64)},{fileCount:3},{unexpected:marker}]){
    await writeFile(sidecar,JSON.stringify({...metadata,...change}));
    await assert.rejects(validatePagesRelease(f.upload,sidecar,releaseTarget('staging')),refused());
  }
  await writeFile(sidecar,JSON.stringify(metadata));await writeFile(join(f.upload,'_worker.js'),worker+'//changed');
  await assert.rejects(validatePagesRelease(f.upload,sidecar,releaseTarget('staging')),refused('RELEASE_PAGES_METADATA_MISMATCH'));
  await writeFile(join(f.upload,'_worker.js'),worker);await writeFile(join(f.upload,'manifest.json'),JSON.stringify({...metadata,fileCount:3}));
  await assert.rejects(validatePagesRelease(f.upload,join(f.upload,'manifest.json'),releaseTarget('staging')),refused('RELEASE_PAGES_SIDECAR_REFUSED'));
});
