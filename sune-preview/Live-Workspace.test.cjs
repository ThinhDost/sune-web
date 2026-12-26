const assert=require('node:assert/strict');
const {test}=require('node:test');
const {mkdir}=require('node:fs/promises');
const path=require('node:path');
const {chromium}=require(process.env.SUNE_PLAYWRIGHT_MODULE||'playwright');
const base=process.env.SUNE_FRONTEND_TEST_ORIGIN||'http://127.0.0.1:4184';
const out=path.resolve(__dirname,'../backend/.local/frontend-live-qa');
const W='10000000-0000-4000-8000-000000000001',W2='10000000-0000-4000-8000-000000000002';
const A='20000000-0000-4000-8000-000000000001',B='20000000-0000-4000-8000-000000000002',C='30000000-0000-4000-8000-000000000001',I='40000000-0000-4000-8000-000000000001',G='50000000-0000-4000-8000-000000000001';
const pause=ms=>new Promise(done=>setTimeout(done,ms));

test('Live workspace browser: scoped reads, genuine empty/null/stale, mutations, replay recovery, session loss and responsive UI',async()=>{
  await mkdir(out,{recursive:true});const browser=await chromium.launch({headless:true,channel:'chrome'});
  const errors=[],writes=[];let anonymous=false,unavailable=false,empty=false,role='owner',slowA=false,stale=false,denyClipboard=false,lostDraft=false;
  let connection=null,instance=null,grant={id:G,workspaceId:W,instanceId:I,clientId:'Test client <script>',revision:1,state:'active',expiresAt:new Date(Date.now()+600000).toISOString()};
  let draftKeys=[],code='A'.repeat(43),check=null;
  const servers=[{id:A,workspaceId:W,connectionId:C,name:'Actual host <img src=x onerror=alert(1)>',hostType:'rcon',revision:1},{id:B,workspaceId:W,connectionId:'30000000-0000-4000-8000-000000000002',name:'Second host',hostType:'rcon',revision:1}];
  const workspaces=()=>empty?[]:[{id:W,name:'Workspace A',revision:1},{id:W2,name:'Workspace B',revision:1}];
  const memberships=()=>workspaces().map(item=>({...item,role}));
  const snapshot=sid=>({serverId:sid,connectionState:stale?'unreachable':'connected',serverState:'online',observedAt:new Date(Date.now()-(stale?60000:100)).toISOString(),receivedAt:new Date().toISOString(),source:{kind:'adapter',connectionId:C,adapterVersion:'sune-rcon/1'},freshness:{state:stale?'stale':'fresh',maxAgeSeconds:30},metrics:{playersOnline:sid===A?0:2,maxPlayers:20,tps:null,memoryUsedBytes:null,memoryTotalBytes:null,cpuPercent:null,pingMs:null,uptimeSeconds:null},metricAvailability:{tps:'unsupported'},software:null,world:null,lastRestartAt:null,capabilities:[]});
  const playerData=sid=>({serverId:sid,availability:'available',freshness:stale?'stale':'fresh',observedAt:new Date().toISOString(),items:sid===A?[]:[{name:'BetaPlayer',uuid:null,gameRole:null,pingMs:null},{name:'OtherPlayer',uuid:null,gameRole:null,pingMs:null}],source:'adapter'});
  try{
    const context=await browser.newContext({viewport:{width:1440,height:900},reducedMotion:'reduce'}),page=await context.newPage();page.on('pageerror',error=>errors.push(error.message));
    await context.route('**/*',async route=>{
      const url=new URL(route.request().url()),p=url.pathname,method=route.request().method();
      if(url.origin!==base)return route.abort();
      const send=(data,status=200)=>route.fulfill({status,contentType:'application/json',body:JSON.stringify(status>=400?{error:{code:data},meta:{requestId:'test'}}:{data,meta:{requestId:'test'}})}).catch(()=>{});
      if(p==='/auth/providers')return send({providers:[{id:'discord',loginUrl:'/auth/login'}]});
      if(p==='/api/v1/session')return unavailable?send('API_UNAVAILABLE',503):anonymous?send('UNAUTHENTICATED',401):send({user:{id:'60000000-0000-4000-8000-000000000001',displayName:'Member <img src=x>'},workspaces:memberships(),expiresAt:new Date(Date.now()+600000).toISOString(),csrfToken:'test-csrf-value'});
      if(!p.startsWith('/api/'))return route.continue();
      if(unavailable)return send('API_UNAVAILABLE',503);if(anonymous)return send('UNAUTHENTICATED',401);
      if(method!=='GET'){
        const headers=route.request().headers();assert.equal(headers['x-csrf-token'],'test-csrf-value');assert.equal(headers.origin,base);assert.ok(headers['idempotency-key']);assert.ok(!headers.authorization);writes.push(p);
        if(role==='viewer')return send('FORBIDDEN',403);
        const body=route.request().postDataJSON();
        if(p==='/api/v1/workspaces'){empty=false;return send(workspaces()[0],201);}
        if(p.endsWith('/connections')){draftKeys.push(headers['idempotency-key']);connection={id:C,workspaceId:W,mode:'connector',hostType:'rcon',state:'draft',bindingVersion:1,revision:1};if(lostDraft){lostDraft=false;return route.abort();}return send(connection,201);}
        if(p.endsWith('/enrollments')){assert.equal(headers['if-match'],'"1"');return send({id:G,connectionId:C,bindingVersion:1,code,expiresAt:new Date(Date.now()+600000).toISOString()},201);}
        if(p.endsWith('/checks')){connection.revision=3;connection.state='ready';check={id:G,connectionId:C,state:'succeeded',revision:2,externalServerId:'connector:'+C,errorCode:null};return send(check,201);}
        if(p.endsWith('/servers')){assert.equal(body.checkId,G);return send(servers[0],201);}
        if(p.endsWith('/mcp-instances')){instance={id:I,workspaceId:W,serverId:A,state:'draft',revision:1,endpoint:base+'/mcp/'+I};return send(instance,201);}
        if(p==='/api/v1/mcp-instances/'+I){assert.equal(headers['if-match'],'"'+instance.revision+'"');instance={...instance,state:body.state,revision:instance.revision+1};return send(instance);}
        if(p.includes('/connections/') && p.endsWith('/revoke')){assert.equal(headers['if-match'],'"'+connection.revision+'"');connection={...connection,state:'revoked',revision:connection.revision+1};if(instance)instance={...instance,state:'suspended',revision:instance.revision+1};return send(connection);}
        if(p.includes('/agent-grants/') && method==='PATCH'){assert.equal(headers['if-match'],'"'+grant.revision+'"');grant={...grant,agentName:body.agentName,allowedTiers:body.allowedTiers,role:body.allowedTiers.includes('operator')?'builder':'steward',revision:grant.revision+1};return send(grant);}
        if(p.endsWith('/revoke')){grant={...grant,state:'revoked',revision:grant.revision+1};return send(grant);}
        return send('NOT_FOUND',404);
      }
      if(p==='/api/v1/workspaces')return send({items:workspaces(),nextCursor:null});
      if(p.endsWith('/servers'))return send({items:p.includes(W2)?[]:servers,nextCursor:null});
      if(p.endsWith('/connections'))return send({items:connection?[connection]:[],nextCursor:null});
      if(p.endsWith('/mcp-instances'))return send({items:instance?[instance]:[],nextCursor:null});
      if(p.endsWith('/agent-grants'))return send({items:instance?[grant]:[],nextCursor:null});
      if(p.endsWith('/connections/'+C))return send(connection);
      if(p.endsWith('/snapshot')){if(slowA&&p.includes(A))await pause(500);return send(snapshot(p.includes(A)?A:B));}
      if(p.endsWith('/players'))return send(playerData(p.includes(A)?A:B));
      if(p.endsWith('/policies'))return send({serverId:A,revision:1,effectiveTools:[{tool:'get_server_status',mode:'allow',supported:true,reason:null},{tool:'restart_server',mode:'approval',supported:false,reason:'NOT_IMPLEMENTED'}]});
      if(p.endsWith('/operations'))return send({items:[{id:'70000000-0000-4000-8000-000000000001',serverId:A,instanceId:I,tool:'run_command',arguments:{command:'time set night'},payloadHash:'a'.repeat(64),bindingVersion:1,policyRevision:1,state:'pending',revision:1,requesterId:'60000000-0000-4000-8000-000000000001',clientId:'sora-client',actorLabel:'Sora',approverId:null,createdAt:new Date().toISOString(),expiresAt:new Date(Date.now()+600000).toISOString(),approvedAt:null,finishedAt:null,resultCode:null}]});
      if(p.endsWith('/client-config'))return send({client:'antigravity',authorization:'oauth2',configuration:{mcpServers:{sune:{serverUrl:instance.endpoint}}}});
      return send('NOT_FOUND',404);
    });
    await page.goto(base+'/#/dashboard/overview');await page.waitForFunction(()=>SunePreview.state.live?.loaded);
    assert.equal(await page.locator('.dash-metric').nth(2).locator('strong').textContent(),'0 / 20');assert.equal(await page.locator('.dash-metric').nth(1).locator('strong').textContent(),'—');
    assert.ok(!(await page.locator('main').textContent()).includes('Boreal'));assert.equal(await page.locator('img[src="x"]').count(),0);
    const navigate=async target=>{await page.evaluate(target=>SunePreview.api.navigate(target),target);await page.waitForFunction(target=>SunePreview.state.route===target && document.querySelector('main h1'),target);};
    await navigate('/dashboard/players');assert.match(await page.locator('main').textContent(),/No players in this observation/);
    slowA=true;await page.locator('[data-live-server]').selectOption(B);await page.waitForFunction(sid=>SunePreview.state.live?.detail?.serverId===sid,B);assert.match(await page.locator('main').textContent(),/BetaPlayer/);await pause(600);assert.equal(await page.evaluate(()=>SunePreview.state.live.detail.serverId),B);slowA=false;
    await page.locator('[data-live-workspace]').selectOption(W2);await page.waitForFunction(()=>SunePreview.state.live.workspaceId==='10000000-0000-4000-8000-000000000002' && !SunePreview.state.live.pending);assert.match(await page.locator('main').textContent(),/Connect a Minecraft host/);assert.ok(!(await page.locator('main').textContent()).includes('BetaPlayer'));
    await page.locator('[data-live-workspace]').selectOption(W);await page.waitForFunction(sid=>!SunePreview.state.live.pending && SunePreview.state.live.selected===sid,A);
    stale=true;await navigate('/dashboard/status');await page.locator('[data-live-action="refresh"]').click();await page.waitForFunction(()=>SunePreview.state.live.detail?.snapshot?.connectionState==='unreachable');assert.match(await page.locator('main').textContent(),/Stale/);assert.equal(await page.evaluate(()=>SunePreview.state.live.detail.snapshot.serverState),'online');stale=false;
    await navigate('/connect');await page.locator('#live-server-name').fill('Connected test host');lostDraft=true;await page.locator('[data-live-action="draft"]').click();await page.waitForFunction(()=>!!SunePreview.state.live.error);await page.locator('[data-live-action="draft"]').click();await page.waitForFunction(()=>!!SunePreview.state.live.connect.draft);assert.equal(draftKeys.length,2);assert.equal(draftKeys[0],draftKeys[1]);
    await page.locator('[data-live-action="enroll"]').click();await page.waitForSelector('#live-enrollment-code');assert.equal(await page.locator('#live-enrollment-code').inputValue(),code);
    await page.locator('[data-live-action="check"]').click();await page.waitForSelector('[data-live-action="register"]');assert.equal(await page.locator('#live-enrollment-code').count(),0);
    await page.locator('[data-live-action="register"]').click();await page.waitForFunction(()=>!!SunePreview.state.live.connect.serverId && !SunePreview.state.live.pending);
    await navigate('/dashboard/mcp');await page.locator('[data-live-action="create-instance"]').click();await page.waitForSelector('[data-live-action="activate"]');await page.waitForFunction(()=>!SunePreview.state.live.pending);await page.locator('[data-live-action="activate"]').click();await page.waitForSelector('[data-live-action="profile"]');await page.waitForFunction(()=>!SunePreview.state.live.pending);await page.locator('[data-live-action="profile"]').click();await page.waitForSelector('.mcp-client-config pre');assert.ok(!(await page.locator('main').textContent()).includes('Bearer'));
    await page.evaluate(()=>Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText:()=>Promise.reject(new Error('denied'))}}));await page.locator('[data-live-action="copy-profile"]').click();await page.waitForFunction(()=>getSelection().toString().includes('mcpServers'));
    await navigate('/dashboard/permissions');
    assert.match(await page.locator('.live-actor-badge').first().textContent(),/Sora/);
    await page.locator(`#live-grant-name-${G}`).fill('Sora');
    await page.locator(`#live-grant-role-${G}`).selectOption('builder');
    await page.locator('[data-live-form="update-grant"] button[type="submit"]').click();
    await page.waitForFunction(()=>SunePreview.state.live.grants[0]?.agentName==='Sora' && SunePreview.state.live.grants[0]?.role==='builder' && !SunePreview.state.live.pending);
    await page.locator('[data-live-action="revoke-grant"]').click();await page.locator('#confirmation [data-confirm]').click();await page.waitForFunction(()=>SunePreview.state.live.grants[0]?.state==='revoked');
    for(const width of [1440,390])for(const lang of ['en','vi'])for(const theme of ['light','dark']){
      await page.setViewportSize({width,height:width===390?844:900});await page.evaluate(({lang,theme})=>{SunePreview.api.setLang(lang);SunePreview.api.setTheme(theme);},{lang,theme});
      for(const target of ['/dashboard/overview','/dashboard/mcp','/dashboard/permissions','/dashboard/servers','/connect','/docs','/docs/connect']){
        await navigate(target);const dom=await page.evaluate(()=>({width:document.documentElement.clientWidth,scroll:document.documentElement.scrollWidth,h1:document.querySelectorAll('main h1').length,main:document.querySelectorAll('main').length,duplicate:[...document.querySelectorAll('[id]')].map(el=>el.id).filter((v,n,a)=>a.indexOf(v)!==n)}));assert.ok(dom.scroll<=dom.width+1,JSON.stringify({target,width,lang,theme,dom}));assert.equal(dom.h1,1);assert.equal(dom.main,1);assert.deepEqual(dom.duplicate,[]);
      }
      await navigate('/dashboard/permissions');await page.screenshot({path:path.join(out,`permissions-${width}-${lang}-${theme}.png`),fullPage:true});
    }
    await page.setViewportSize({width:390,height:844});await page.locator('.dash-menu-button[data-live-action="menu"]').click();await page.keyboard.press('Escape');assert.equal(await page.locator('.dash-mobile-open').count(),0);
    await navigate('/dashboard/servers');await page.locator('[data-live-action="revoke-connection"]').first().click();await page.locator('#confirmation [data-confirm]').click();await page.waitForFunction(()=>SunePreview.state.live.connections[0]?.state==='revoked' && !SunePreview.state.live.pending);await navigate('/dashboard/mcp');assert.equal(await page.locator('[data-live-action="activate"]').count(),1);
    await page.evaluate(()=>SunePreview.api.setLang('en'));role='viewer';await page.locator('[data-live-action="refresh"]').click();await page.waitForFunction(()=>SunePreview.state.live.workspaces[0]?.role==='viewer' && !SunePreview.state.live.pending);assert.equal(await page.locator('[data-live-action="activate"]').isDisabled(),true);assert.deepEqual(await page.evaluate(()=>SunePreview.state.live.grants),[]);
    await navigate('/connect');assert.equal(await page.locator('[data-live-action="draft"]').isDisabled(),true);assert.equal(await page.locator('#live-enrollment-code').count(),0);
    role='owner';await navigate('/dashboard/overview');empty=true;await page.locator('[data-live-action="refresh"]').click();await page.waitForSelector('[data-live-form="workspace"]');await page.locator('#live-workspace-name').fill('New workspace');await page.locator('[data-live-form="workspace"] button').click();await page.waitForFunction(()=>SunePreview.state.live.workspaceId && !SunePreview.state.live.pending);assert.equal(await page.evaluate(()=>SunePreview.state.live.workspaces[0].role),'owner');
    unavailable=true;await page.locator('[data-live-action="refresh"]').first().click();await page.waitForFunction(()=>SunePreview.state.live.phase==='unavailable');assert.ok(!(await page.locator('main').textContent()).includes('Boreal'));unavailable=false;await page.locator('[data-live-action="refresh"]').first().click();await page.waitForFunction(()=>SunePreview.state.live.loaded && !SunePreview.state.live.pending);
    anonymous=true;await page.locator('[data-live-action="refresh"]').click();await page.waitForFunction(()=>SunePreview.state.live.phase==='anonymous');assert.match(await page.locator('main').textContent(),/Sign in/);assert.equal(await page.locator('#live-mcp-url').count(),0);assert.equal(await page.evaluate(()=>SunePreview.state.live.profile),undefined);
    await navigate('/signin');await page.waitForSelector('a[href="#/dashboard/overview?demo=1"]');await page.locator('a[href="#/dashboard/overview?demo=1"]').click();await page.waitForSelector('[data-dash-server]');assert.match(await page.locator('main').textContent(),/Sample data/);await page.locator('.dash-menu-button[data-dash-action="menu"]').click();await page.locator('.dash-navigation a[href^="#/dashboard/mcp"]').click();await page.waitForSelector('#mcp-public-endpoint');assert.ok(page.url().includes('demo=1'));
    await page.evaluate(()=>{for(const [k,v] of Object.entries(localStorage))if(/csrf|credential|enrollment|token/i.test(k)||v.includes('test-csrf-value'))throw new Error('Secret in browser storage');});
    assert.deepEqual(errors,[]);assert.ok(writes.includes('/api/v1/mcp-instances/'+I));console.log('PASS live reads/mutations/session boundaries, explicit demo, 56 layout cases and 8 screenshots');
    await context.close();
  }finally{await browser.close();}
},{timeout:180000});
