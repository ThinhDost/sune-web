import { before,after,test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID,createHash } from 'node:crypto';
import { copyFile,mkdtemp,mkdir,readFile,writeFile,readdir,access,rm } from 'node:fs/promises';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { tmpdir } from 'node:os';
import { join,resolve,dirname } from 'node:path';
const run=promisify(execFile),source=new URL('./',import.meta.url);
let root;
before(async()=>{
  root=await mkdtemp(join(tmpdir(),'sune-pages-release-'));
  await mkdir(join(root,'assets/music'),{recursive:true});
  for(const file of ['Prepare-Pages.ps1','Cloudflare-Audio-Worker.mjs'])await copyFile(new URL(file,source),join(root,file));
  await writeFile(join(root,'index.html'),'<!doctype html><title>Fixture</title>');
  await writeFile(join(root,'app.js'),'console.log("fixture");');
  await writeFile(join(root,'style.css'),'body { color: black; }');
  await writeFile(join(root,'assets/music/test.mp3'),'0123456789');
  await writeFile(join(root,'assets/music/playlist.js'),'const playlist = [];');
  for(const file of ['.env','.dev.vars','wrangler.jsonc','private-notes.md','private-test.mjs'])await writeFile(join(root,file),'SYNTHETIC_PRIVATE_MARKER');
  await writeFile(join(root,'assets/music/.env'),'SYNTHETIC_PRIVATE_MARKER');
});
after(async()=>{
  const base=resolve(tmpdir()),target=resolve(root ?? '');
  // Only remove this test's fresh owned fixture directory, never a project directory.
  assert.equal(dirname(target),base);assert.ok(target.startsWith(join(base,'sune-pages-release-')));
  await rm(target,{recursive:true,force:true});
});
async function build(environment,destination,extra=[]) {
  return run('powershell.exe',['-NoLogo','-NoProfile','-NonInteractive','-ExecutionPolicy','Bypass','-File',join(root,'Prepare-Pages.ps1'),
    ...(environment?['-Environment',environment]:[]),...(destination?['-Destination',destination]:[]),...extra],
    {windowsHide:true,timeout:30000,maxBuffer:32768});
}
const targetFor=environment=>({environment,canonicalOrigin:environment==='staging'?'https://sune-web-staging.pages.dev':'https://sune-web.pages.dev',
  apiService:environment==='staging'?'sune-api-staging':'sune-api'});
for(const environment of ['production','staging']) {
  test(environment+' PowerShell package stamps the matching gateway, leaves secrets out and keeps metadata outside upload',async()=>{
    const destination=join(root,'.pages-build',environment+'-'+randomUUID());
    await build(environment,destination);
    const metadata=JSON.parse(await readFile(destination+'.release.json','utf8')),target=targetFor(environment);
    assert.equal(metadata.format,'sune.pages-release/1');
    for(const key of ['environment','canonicalOrigin','apiService'])assert.equal(metadata[key],target[key]);
    const workerSource=await readFile(join(destination,'_worker.js'),'utf8');
    assert.equal(metadata.gatewaySha256,createHash('sha256').update(workerSource).digest('hex'));
    assert.equal(workerSource.includes('__SUNE_RELEASE_TARGET__'),false);assert.equal(workerSource.includes('__TRACK_SIZES__'),false);
    const worker=(await import('data:text/javascript;base64,'+Buffer.from(workerSource).toString('base64'))).default;
    let calls=0;
    const env={SUNE_API:{fetch:async request=>{calls++;assert.equal(new URL(request.url).origin,target.canonicalOrigin);return new Response('bound');}}};
    assert.equal(await (await worker.fetch(new Request(target.canonicalOrigin+'/api/v1/session'),env)).text(),'bound');
    assert.equal((await worker.fetch(new Request('https://preview.sune-web.pages.dev/api/v1/session'),env)).status,403);assert.equal(calls,1);
    assert.equal(await readFile(join(destination,'index.html'),'utf8'),await readFile(join(root,'index.html'),'utf8'));
    assert.equal(await readFile(join(destination,'assets/music/playlist.js'),'utf8'),await readFile(join(root,'assets/music/playlist.js'),'utf8'));
    for(const file of ['.env','.dev.vars','wrangler.jsonc','private-notes.md','private-test.mjs','Prepare-Pages.ps1','Cloudflare-Audio-Worker.mjs',
      '.sune-release.json','assets/music/.env'])await assert.rejects(access(join(destination,file)),{code:'ENOENT'});
    const files=await readdir(destination,{recursive:true,withFileTypes:true});
    assert.equal(files.filter(file=>file.isFile()).length,metadata.fileCount);
    assert.equal(files.some(file=>file.name.endsWith('.release.json')),false);
    const routes=JSON.parse(await readFile(join(destination,'_routes.json'),'utf8'));
    assert.ok(routes.include.includes('/auth/*'));assert.ok(routes.include.includes('/oauth/*'));assert.ok(routes.include.includes('/assets/music/*'));
    assert.match(await readFile(join(destination,'_headers'),'utf8'),/max-age=0, must-revalidate/);
  });
}
test('Backwards-compatible default is production while repeated automatic output directories remain distinct',async()=>{
  const a=await build(),b=await build();
  const output=text=>text.stdout.split(/\r?\n/).find(line=>line.startsWith('Pages bundle: ')).slice('Pages bundle: '.length);
  const first=output(a),second=output(b);assert.notEqual(first,second);
  assert.match(first,/production-[0-9]{8}-[0-9]{6}-[0-9a-f]{8}$/);
  assert.equal(JSON.parse(await readFile(first+'.release.json','utf8')).environment,'production');
});
test('Unknown environment, source/assets destinations and reused output or metadata fail closed',async()=>{
  await assert.rejects(build('preview',join(root,'.pages-build','invalid')));
  await assert.rejects(build('staging',root));
  await assert.rejects(build('staging',join(root,'assets')));
  await assert.rejects(build('staging',join(root,'assets','invalid')));
  const existing=join(root,'.pages-build','existing');await mkdir(existing,{recursive:true});await writeFile(join(existing,'user.txt'),'keep');
  await assert.rejects(build('staging',existing));assert.equal(await readFile(join(existing,'user.txt'),'utf8'),'keep');
  const metadataOnly=join(root,'.pages-build','metadata-only');await writeFile(metadataOnly+'.release.json','keep');
  await assert.rejects(build('staging',metadataOnly));assert.equal(await readFile(metadataOnly+'.release.json','utf8'),'keep');
});
test('Missing release placeholder fails before creating a package or release sidecar',async()=>{
  const path=join(root,'Cloudflare-Audio-Worker.mjs'),original=await readFile(path,'utf8');
  const destination=join(root,'.pages-build','invalid-template');
  try {
    await writeFile(path,original.replace('__SUNE_RELEASE_TARGET__','{}'));
    await assert.rejects(build('staging',destination));
    await assert.rejects(access(destination),{code:'ENOENT'});await assert.rejects(access(destination+'.release.json'),{code:'ENOENT'});
  }finally{await writeFile(path,original);}
});
