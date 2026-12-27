import fs from 'node:fs/promises';
import assert from 'node:assert/strict';
const template=await fs.readFile(new URL('./Cloudflare-Audio-Worker.mjs',import.meta.url),'utf8');
const code=template.replace('__SUNE_RELEASE_TARGET__',JSON.stringify({environment:'production',canonicalOrigin:'https://sune-web.pages.dev',apiService:'sune-api'})).replace('__TRACK_SIZES__',JSON.stringify({'/assets/music/test.mp3':10}));
const worker=(await import('data:text/javascript;base64,'+Buffer.from(code).toString('base64'))).default;
const bytes=new TextEncoder().encode('0123456789');
let canceled=false;
const env={ASSETS:{fetch:async request=>{let index=0;const chunks=[bytes.subarray(0,3),bytes.subarray(3,7),bytes.subarray(7)];return new Response(request.method==='HEAD'?null:new ReadableStream({pull(c){if(index<chunks.length)c.enqueue(chunks[index++]);else c.close();},cancel(){canceled=true;}}),{headers:{'Content-Type':'audio/mpeg',ETag:'"v1"'}});}}};
for(const [range,status,body,contentRange] of [
 ['bytes=2-5',206,'2345','bytes 2-5/10'],['bytes=7-',206,'789','bytes 7-9/10'],
 ['bytes=-3',206,'789','bytes 7-9/10'],['bytes=0-99',206,'0123456789','bytes 0-9/10'],
 ['bytes=10-',416,'','bytes */10'],['bytes=5-2',416,'','bytes */10'],['bytes=-0',416,'','bytes */10'],
 [null,200,'0123456789',null],['bytes=0-1,4-5',200,'0123456789',null]
]){
 const headers=range?{Range:range}:{};
 const response=await worker.fetch(new Request('https://site.test/assets/music/test.mp3',{headers}),env);
 assert.equal(response.status,status);assert.equal(await response.text(),body);assert.equal(response.headers.get('Content-Range'),contentRange);
}
const stale=await worker.fetch(new Request('https://site.test/assets/music/test.mp3',{headers:{Range:'bytes=2-5','If-Range':'"old"'}}),env);
assert.equal(stale.status,200);assert.equal(await stale.text(),'0123456789');
const head=await worker.fetch(new Request('https://site.test/assets/music/test.mp3',{method:'HEAD'}),env);
assert.equal(head.headers.get('Content-Length'),'10');assert.equal(await head.text(),'');assert(canceled);
console.log('PASS 11 audio worker cases: streaming bounds, suffix, invalid/multipart ranges, validator, full GET and HEAD');
