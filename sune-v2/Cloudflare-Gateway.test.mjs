import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import assert from 'node:assert/strict';

const template=await readFile(new URL('./Cloudflare-Audio-Worker.mjs',import.meta.url),'utf8');
const targets={
  production:{environment:'production',canonicalOrigin:'https://sune-web.pages.dev',apiService:'sune-api'},
  staging:{environment:'staging',canonicalOrigin:'https://sune-web-staging.pages.dev',apiService:'sune-api-staging'}
};
async function compiled(target,tracks={}) {
  const code=template.replace('__SUNE_RELEASE_TARGET__',JSON.stringify(target)).replace('__TRACK_SIZES__',JSON.stringify(tracks));
  return (await import('data:text/javascript;base64,'+Buffer.from(code).toString('base64'))).default;
}
const protectedPaths=['/auth/login','/api/v1/session','/mcp/11111111-1111-4111-8111-111111111111',
  '/oauth/11111111-1111-4111-8111-111111111111/authorize',
  '/.well-known/oauth-protected-resource/mcp/11111111-1111-4111-8111-111111111111',
  '/.well-known/oauth-authorization-server/oauth/11111111-1111-4111-8111-111111111111','/healthz','/readyz'];

for(const [environment,target] of Object.entries(targets)) {
  test(environment+' gateway uses only the private binding, preserves redirects/cookies and replaces forged trusted-IP header',async()=>{
    const worker=await compiled(target);let calls=0;
    const env={SUNE_API:{async fetch(request){
      calls++;assert.equal(new URL(request.url).origin,target.canonicalOrigin);
      assert.equal(request.headers.get('x-sune-client-ip'),'198.51.100.10');assert.equal(request.redirect,'manual');
      return new Response(null,{status:302,headers:{Location:'https://discord.com/oauth2/authorize',
        'Set-Cookie':'__Host-sune_discord=test; HttpOnly; Secure; SameSite=Lax; Path=/'}});
    }},ASSETS:{fetch:()=>new Response('static')},SUNE_API_PRODUCTION:{fetch(){throw new Error('Unrelated binding must never be used');}}};
    const request=path=>new Request(target.canonicalOrigin+path,{headers:{'cf-connecting-ip':'198.51.100.10','x-sune-client-ip':'forged'}});
    for(const path of protectedPaths) {
      const response=await worker.fetch(request(path),env);assert.equal(response.status,302);assert.ok(response.headers.get('set-cookie'));
      assert.equal(response.headers.get('location'),'https://discord.com/oauth2/authorize');
    }
    assert.equal(calls,protectedPaths.length);
    assert.equal(await (await worker.fetch(request('/index.html'),env)).text(),'static');
    assert.equal((await worker.fetch(request('/api/v1/session'),{ASSETS:env.ASSETS,SUNE_API_PRODUCTION:env.SUNE_API_PRODUCTION})).status,503);
    const unknownIp=await worker.fetch(new Request(target.canonicalOrigin+'/api/v1/session',{headers:{'x-sune-client-ip':'forged'}}),
      {...env,SUNE_API:{fetch:async request=>{assert.equal(request.headers.get('x-sune-client-ip'),'unknown');return new Response(null,{status:401});}}});
    assert.equal(unknownIp.status,401);
  });

  test(environment+' gateway rejects preview and other environment origins despite forged environment/origin headers',async()=>{
    const worker=await compiled(target);let calls=0;
    const other=environment==='production'?targets.staging:targets.production;
    const env={SUNE_API:{fetch:async()=>{calls++;return new Response('unexpected');}},PUBLIC_ORIGIN:other.canonicalOrigin,ENVIRONMENT:environment};
    for(const origin of ['https://preview.sune-web.pages.dev','https://branch.sune-web-staging.pages.dev',other.canonicalOrigin,'http://127.0.0.1:8788']) {
      for(const path of protectedPaths) {
        const response=await worker.fetch(new Request(origin+path,{headers:{origin:target.canonicalOrigin,'x-sune-environment':environment}}),env);
        assert.equal(response.status,403);assert.equal((await response.json()).error.code,'ORIGIN_REJECTED');
      }
    }
    assert.equal(calls,0);
  });

  test(environment+' callback error recovery stays on its canonical origin and removes sensitive callback query',async()=>{
    const worker=await compiled(target),url=target.canonicalOrigin+'/auth/callback?code=private-code&state=private-state';
    const env={SUNE_API:{fetch:async()=>Response.json({error:{code:'AUTH_CANCELLED'}},{status:400,
      headers:{'Set-Cookie':'__Host-sune_discord=; Max-Age=0; HttpOnly; Secure; Path=/'}})}};
    const response=await worker.fetch(new Request(url),env);
    assert.equal(response.status,303);assert.equal(response.headers.get('location'),target.canonicalOrigin+'/#/signin?auth_error=AUTH_CANCELLED');
    assert.match(response.headers.get('set-cookie'),/Max-Age=0/);assert.equal(response.headers.get('cache-control'),'no-store');
    assert.equal(response.headers.get('referrer-policy'),'no-referrer');assert.equal(response.headers.get('location').includes('private-'),false);
    const failure=await worker.fetch(new Request(url),{SUNE_API:{fetch:async()=>{throw new Error('private upstream failure');}}});
    assert.equal(failure.headers.get('location'),target.canonicalOrigin+'/#/signin?auth_error=AUTH_CALLBACK_INVALID');
  });

  test(environment+' gateway forwards the MCP response stream without buffering',async()=>{
    const worker=await compiled(target);
    const streamed=new ReadableStream({start(controller){controller.enqueue(new TextEncoder().encode('data: {"result":{}}\n\n'));controller.close();}});
    const response=await worker.fetch(new Request(target.canonicalOrigin+'/mcp/11111111-1111-4111-8111-111111111111'),
      {SUNE_API:{fetch:async()=>new Response(streamed,{headers:{'content-type':'text/event-stream'}})}});
    assert.equal(response.body,streamed);assert.equal(await response.text(),'data: {"result":{}}\n\n');
  });

  test(environment+' compiled gateway preserves audio partial responses and HEAD',async()=>{
    const worker=await compiled(target,{'/assets/music/test.mp3':10});
    const env={ASSETS:{fetch:async request=>{
      assert.equal(request.headers.get('range'),null);assert.equal(request.headers.get('accept-encoding'),'identity');
      return new Response(request.method==='HEAD'?null:'0123456789',{headers:{'content-type':'audio/mpeg',etag:'"v1"'}});
    }}};
    const ranged=await worker.fetch(new Request(target.canonicalOrigin+'/assets/music/test.mp3',{headers:{range:'bytes=2-5'}}),env);
    assert.equal(ranged.status,206);assert.equal(ranged.headers.get('content-range'),'bytes 2-5/10');assert.equal(await ranged.text(),'2345');
    const head=await worker.fetch(new Request(target.canonicalOrigin+'/assets/music/test.mp3',{method:'HEAD'}),env);
    assert.equal(head.status,200);assert.equal(head.headers.get('content-length'),'10');assert.equal(await head.text(),'');
  });
}

test('Gateway build target is required and mismatched environment/origin/service combinations fail closed',async()=>{
  for(const target of [undefined,null,{}, {environment:'constructor'}, {environment:'__proto__'}, {...targets.staging,canonicalOrigin:targets.production.canonicalOrigin},
    {...targets.production,apiService:'sune-api-staging'}, {...targets.staging,environment:'preview'}]) {
    await assert.rejects(compiled(target),/SUNE_GATEWAY_TARGET_INVALID/);
  }
  const missing=template.replace('__TRACK_SIZES__','{}');
  await assert.rejects(import('data:text/javascript;base64,'+Buffer.from(missing).toString('base64')),/__SUNE_RELEASE_TARGET__ is not defined/);
});
