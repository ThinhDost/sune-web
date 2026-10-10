import { readFile } from 'node:fs/promises';
import assert from 'node:assert/strict';
const template=await readFile(new URL('./Cloudflare-Audio-Worker.mjs',import.meta.url),'utf8');
const worker=(await import('data:text/javascript;base64,'+Buffer.from(template.replace('__TRACK_SIZES__','{}')).toString('base64'))).default;
let calls=0;
const env={SUNE_API:{async fetch(request){calls++;assert.equal(request.headers.get('x-sune-client-ip'),'198.51.100.10');assert.equal(request.redirect,'manual');return new Response(null,{status:302,headers:{Location:'https://discord.com/oauth2/authorize','Set-Cookie':'__Host-sune_discord=test; HttpOnly; Secure; SameSite=Lax; Path=/'}});}},ASSETS:{fetch:()=>new Response('static')}};
const request=path=>new Request('https://sune-web.pages.dev'+path,{headers:{'cf-connecting-ip':'198.51.100.10','x-sune-client-ip':'forged'}});
const redirect=await worker.fetch(request('/auth/login'),env);assert.equal(redirect.status,302);assert.ok(redirect.headers.get('set-cookie'));assert.equal(calls,1);
assert.equal((await worker.fetch(new Request('https://preview.sune-web.pages.dev/auth/providers'),env)).status,403);assert.equal(calls,1);
assert.equal((await worker.fetch(request('/api/v1/session'),{ASSETS:env.ASSETS})).status,503);
const callbackEnv={...env,SUNE_API:{fetch:async()=>Response.json({error:{code:'AUTH_CANCELLED'}},{status:400,headers:{'Set-Cookie':'__Host-sune_discord=; Max-Age=0; HttpOnly; Secure; Path=/'}})}};
const callback=await worker.fetch(request('/auth/callback?code=private&state=private'),callbackEnv);assert.equal(callback.status,303);assert.equal(callback.headers.get('location'),'https://sune-web.pages.dev/#/signin?auth_error=AUTH_CANCELLED');assert.match(callback.headers.get('set-cookie'),/Max-Age=0/);assert.equal(callback.headers.get('cache-control'),'no-store');assert.equal(callback.headers.get('referrer-policy'),'no-referrer');
assert.equal(await (await worker.fetch(request('/index.html'),env)).text(),'static');
for(const path of ['/oauth/11111111-1111-4111-8111-111111111111/authorize','/.well-known/oauth-protected-resource/mcp/11111111-1111-4111-8111-111111111111','/.well-known/oauth-authorization-server/oauth/11111111-1111-4111-8111-111111111111']) {
  assert.equal((await worker.fetch(request(path),env)).status,302);
  assert.equal((await worker.fetch(new Request('https://preview.sune-web.pages.dev'+path),env)).status,403);
}
const streamed=new ReadableStream({start(controller){controller.enqueue(new TextEncoder().encode('data: {"result":{}}\n\n'));controller.close();}});
const mcp=await worker.fetch(request('/mcp/11111111-1111-4111-8111-111111111111'),{...env,SUNE_API:{fetch:async()=>new Response(streamed,{headers:{'content-type':'text/event-stream'}})}});
assert.equal(mcp.body,streamed);assert.equal(await mcp.text(),'data: {"result":{}}\n\n');
console.log('PASS gateway: private service proxy, canonical origin, IP replacement, no redirect following, failed callback recovery, static assets');
