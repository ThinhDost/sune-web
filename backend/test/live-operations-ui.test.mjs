import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { readFile,realpath,mkdir } from 'node:fs/promises';
import { resolve,extname,sep } from 'node:path';
import { randomUUID } from 'node:crypto';

test('Live approval UI escapes payloads, waits for human confirmation and keeps reviewed hash/revision',{skip:!process.env.SUNE_PLAYWRIGHT_MODULE,timeout:45000},async()=>{
  const {chromium}=await import(process.env.SUNE_PLAYWRIGHT_MODULE);
  const root=await realpath('../sune-preview');
  const server=createServer(async(req,res)=>{
    try{
      const path=decodeURIComponent(new URL(req.url,'http://test.invalid').pathname),file=await realpath(resolve(root,'.'+(path==='/'?'/index.html':path)));
      if(!file.startsWith(root+sep) || !['.html','.js','.css','.woff2','.woff','.png','.webp','.svg','.jpg'].includes(extname(file)))throw new Error('Forbidden');
      const types={'.html':'text/html','.js':'text/javascript','.css':'text/css','.woff2':'font/woff2','.woff':'font/woff','.png':'image/png','.webp':'image/webp','.svg':'image/svg+xml','.jpg':'image/jpeg'};
      res.writeHead(200,{'content-type':types[extname(file)],'cache-control':'no-store'});res.end(await readFile(file));
    }catch{res.writeHead(404);res.end();}
  });await new Promise(done=>server.listen(0,'127.0.0.1',done));
  const origin='http://127.0.0.1:'+server.address().port,browser=await chromium.launch({channel:'chrome',headless:true});
  const wid=randomUUID(),sid=randomUUID(),sid2=randomUUID(),uid=randomUUID(),iid=randomUUID(),cid=randomUUID(),gid=randomUUID();
  const message='<img src=x onerror=alert(1)> /stop',calls=[],errors=[];
  const policy={serverId:sid,revision:1,rules:{messages:'approval',commands:'approval'},effectiveTools:[{tool:'send_message',mode:'approval',supported:true,reason:null},{tool:'save_world',mode:'approval',supported:true,reason:null}]};
  const op={id:randomUUID(),serverId:sid,instanceId:iid,tool:'send_message',arguments:{message,target:{kind:'broadcast'}},payloadHash:'a'.repeat(64),bindingVersion:1,policyRevision:1,state:'pending',revision:1,requesterId:uid,clientId:'Client <script>unsafe</script>',approverId:null,createdAt:new Date().toISOString(),expiresAt:new Date(Date.now()+600000).toISOString(),approvedAt:null,finishedAt:null,resultCode:null};
  let operations=[op,{...op,id:randomUUID(),state:'unknown',arguments:{},tool:'save_world',resultCode:'RCON_OUTCOME_UNKNOWN'}],firstDecision=true;
  try{
    const context=await browser.newContext({viewport:{width:1365,height:900},reducedMotion:'reduce'}),page=await context.newPage();page.on('pageerror',error=>errors.push(error.message));
    await context.route('**/*',async route=>{
      const req=route.request(),url=new URL(req.url());if(url.origin!==origin){await route.abort();return;}
      const path=url.pathname;let data,status=200;
      if(path==='/auth/providers')data={providers:[{id:'discord',loginUrl:'/auth/login'}]};
      else if(path==='/api/v1/session')data={user:{id:uid,displayName:'UI test owner'},workspaces:[{id:wid,name:'Owned test',role:'owner'}],expiresAt:new Date(Date.now()+3600000).toISOString(),csrfToken:'test-csrf-only'};
      else if(path==='/api/v1/workspaces')data={items:[{id:wid,name:'Owned test',revision:1,createdAt:new Date().toISOString()}],nextCursor:null};
      else if(path===`/api/v1/workspaces/${wid}/servers`)data={items:[{id:sid,workspaceId:wid,name:'Owned Minecraft',connectionId:cid,hostType:'rcon'},{id:sid2,workspaceId:wid,name:'Other Minecraft',connectionId:randomUUID(),hostType:'rcon'}],nextCursor:null};
      else if(path===`/api/v1/workspaces/${wid}/connections`)data={items:[],nextCursor:null};
      else if(path===`/api/v1/workspaces/${wid}/mcp-instances`)data={items:[{id:iid,serverId:sid,state:'ready'}],nextCursor:null};
      else if(path===`/api/v1/workspaces/${wid}/agent-grants`)data={items:[{id:gid,instanceId:iid,clientId:'UI test client',state:'active',scopes:['mcp:read','mcp:write'],revision:1,expiresAt:new Date(Date.now()+3600000).toISOString()}],nextCursor:null};
      else if(path.endsWith('/snapshot'))data={freshness:{state:'fresh'},observedAt:new Date().toISOString(),connectionState:'connected'};
      else if(path.endsWith('/players'))data={items:[],availability:'available',freshness:'fresh',observedAt:new Date().toISOString()};
      else if(path.endsWith('/policies')){
        if(req.method()==='PATCH'){
          calls.push({path,body:req.postDataJSON(),headers:req.headers()});assert.equal(req.headers()['x-csrf-token'],'test-csrf-only');assert.equal(req.headers()['if-match'],'"1"');policy.rules=req.postDataJSON();policy.revision++;data=policy;
        }else data=policy;
      }
      else if(path.endsWith('/operations'))data={items:path.includes(sid2)?[]:operations};
      else if(path.endsWith('/decision')){
        const body=req.postDataJSON(),headers=req.headers();calls.push({path,body,headers});assert.equal(headers['x-csrf-token'],'test-csrf-only');assert.ok(headers['idempotency-key']);
        const item=operations.find(item=>path.includes(item.id));assert.equal(body.payloadHash,item.payloadHash);assert.equal(headers['if-match'],'"1"');assert.equal(body.decision,'approve');
        if(firstDecision){firstDecision=false;status=412;op.state='approved';op.revision=2;op.approverId=uid;data=null;}
        else {item.state='approved';item.revision=2;item.approverId=uid;data=item;}
      }
      else {await route.continue();return;}
      await route.fulfill({status,contentType:'application/json',body:JSON.stringify(status===412?{error:{code:'REVISION_CONFLICT'}}:{data,meta:{requestId:'ui-test'}})});
    });
    await page.goto(origin+'/#/dashboard/permissions');await page.locator(`[data-operation="${op.id}"][data-live-action="approve-operation"]`).waitFor();
    assert.equal(await page.locator('.live-operation img').count(),0);assert.ok((await page.locator('main').innerText()).includes(message));
    await page.locator(`[data-operation="${op.id}"][data-live-action="approve-operation"]`).click();assert.equal(calls.length,0);assert.ok((await page.locator('#confirmation').innerText()).includes(message));
    await page.locator('[data-confirm]').click();await page.locator('main [role="alert"]').waitFor();assert.equal(calls.length,1);assert.equal(calls[0].body.payloadHash,'a'.repeat(64));
    const second={...op,id:randomUUID(),state:'pending',revision:1,payloadHash:'b'.repeat(64),arguments:{message:'A separately reviewed request',target:{kind:'broadcast'}},approverId:null};operations=[second,...operations];
    await page.locator('[data-live-action="refresh"]').click();await page.locator(`[data-operation="${second.id}"][data-live-action="approve-operation"]`).waitFor();assert.equal(await page.locator(`[data-operation="${op.id}"][data-live-action="approve-operation"]`).count(),0);
    await page.locator(`[data-operation="${second.id}"][data-live-action="approve-operation"]`).click();assert.equal(calls.length,1);await page.locator('[data-confirm]').click();
    await page.waitForFunction(id=>!document.querySelector(`[data-operation="${id}"][data-live-action="approve-operation"]`),second.id);assert.equal(calls.length,2);assert.equal(calls[1].body.payloadHash,'b'.repeat(64));
    await page.locator('#live-policy-messages').selectOption('block');await page.locator('[data-live-form="policies"] button').click();await page.waitForFunction(()=>window.SunePreview.state.live.detail?.policies?.revision===2);assert.equal(calls.length,3);assert.deepEqual(calls[2].body,{messages:'block',commands:'approval'});
    await page.setViewportSize({width:390,height:844});await page.locator('main h1').waitFor();assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),true,'Mobile approval content must fit the viewport');
    await mkdir('.local/operations-ui',{recursive:true});await page.screenshot({path:'.local/operations-ui/permissions-mobile.png',fullPage:true});
    await page.setViewportSize({width:1365,height:900});await page.screenshot({path:'.local/operations-ui/permissions-desktop.png',fullPage:true});
    await page.locator('[data-live-server]').selectOption(sid2);await page.waitForFunction(id=>window.SunePreview.state.live.detail?.serverId===id && !window.SunePreview.state.live.pending,sid2);assert.equal(await page.locator('[data-live-action="approve-operation"]').count(),0);
    await page.locator('[data-live-server]').selectOption(sid);await page.waitForFunction(id=>window.SunePreview.state.live.detail?.serverId===id && !window.SunePreview.state.live.pending,sid);
    await page.locator('.dash-navigation a[href="#/dashboard/logs"]').click();await page.locator('main .live-operation').first().waitFor();assert.ok((await page.locator('main').innerText()).includes('RCON_OUTCOME_UNKNOWN'));assert.equal(calls.length,3);
    assert.deepEqual(errors,[]);await context.close();
  }finally{await browser.close();await new Promise(done=>server.close(done));}
});
