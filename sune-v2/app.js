(function () {
  'use strict';
  const storage = {
    get(key, fallback) { try { return localStorage.getItem(key) || fallback; } catch { return fallback; } },
    set(key,value) { try { localStorage.setItem(key,value); } catch { /* Works without local storage. */ } }
  };
  const players = [
    {name:'Frostbyte',role:'Admin',session:'2h 14m',ping:28},
    {name:'Nova',role:'Member',session:'46m',ping:42},
    {name:'RedstoneFox',role:'Moderator',session:'1h 08m',ping:35}
  ];
  const state = {
    lang:storage.get('sune-lang','en') === 'vi' ? 'vi' : 'en',
    theme:['light','dark','system'].includes(storage.get('sune-theme','system')) ? storage.get('sune-theme','system') : 'system',
    selectedServerId:'boreal', route:'/',
    data:{ servers:[
      {id:'boreal',name:'Boreal Survival',online:true,status:'online',players,maxPlayers:50,tps:19.9,memoryUsed:4.2,memoryTotal:8,cpu:34,ping:42,uptime:'4d 12h',version:'Paper 1.21.4',world:'boreal',restart:'4 days ago'},
      {id:'frostbound',name:'Frostbound Creative',online:true,status:'online',players:[{name:'Snowbird',role:'Member',session:'24m',ping:32}],maxPlayers:20,tps:20,memoryUsed:2.1,memoryTotal:4,cpu:18,ping:36,uptime:'1d 8h',version:'Paper 1.21.4',world:'frostbound',restart:'1 day ago'},
      {id:'archive',name:'Archive Test',online:false,status:'offline',players:[],maxPlayers:10,tps:0,memoryUsed:0,memoryTotal:4,cpu:0,ping:0,uptime:'-',version:'Paper 1.21.4',world:'archive',restart:'-'}
    ]}
  };
  const icon = (name, size = 20) => window.SuneIcons.render(name, size);
  const mark = '<img class="brand-mark sune-logo" src="assets/brand/logo01-small.png" alt="" width="192" height="192" decoding="async" aria-hidden="true">';
  const escape = (value) => String(value ?? '').replace(/[&<>"']/g, char => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));

  // Crisp 8x8 pixel-art Minecraft character head SVG generator (fox skin for fox names, distinct explorer palettes otherwise).
  function mcAvatar(name, small = false) {
    const raw = String(name || 'Player');
    const lower = raw.toLowerCase();
    const cls = `mc-head-avatar${small ? ' is-small' : ''}`;
    if (lower.includes('fox') || lower.includes('kitsune') || lower.includes('sune')) {
      return `<span class="${cls}" aria-hidden="true"><svg viewBox="0 0 8 8" shape-rendering="crispEdges">
        <rect width="8" height="8" fill="#D96B27"/>
        <rect x="0" y="0" width="2" height="2" fill="#8C3B14"/><rect x="6" y="0" width="2" height="2" fill="#8C3B14"/>
        <rect x="0" y="5" width="8" height="3" fill="#F5F4F0"/>
        <rect x="2" y="5" width="4" height="3" fill="#E8843C"/>
        <rect x="1" y="3" width="1" height="1" fill="#F5F4F0"/><rect x="2" y="3" width="1" height="1" fill="#13202D"/>
        <rect x="5" y="3" width="1" height="1" fill="#13202D"/><rect x="6" y="3" width="1" height="1" fill="#F5F4F0"/>
        <rect x="3" y="5" width="2" height="1" fill="#13202D"/>
      </svg></span>`;
    }
    const presets = [
      { skin:'#E5B89B', hair:'#1F3B57', eye:'#0E7490', accent:'#7AE7FF' },
      { skin:'#D8A482', hair:'#3D2856', eye:'#7C3AED', accent:'#C4B5FD' },
      { skin:'#ECC5A8', hair:'#1E4D3B', eye:'#15803D', accent:'#4ADE80' },
      { skin:'#C8916D', hair:'#2C3E50', eye:'#B83623', accent:'#F5C369' }
    ];
    let hash = 0;
    for (let idx = 0; idx < raw.length; idx++) hash = (hash * 31 + raw.charCodeAt(idx)) >>> 0;
    const p = presets[hash % presets.length];
    return `<span class="${cls}" aria-hidden="true"><svg viewBox="0 0 8 8" shape-rendering="crispEdges">
      <rect width="8" height="8" fill="${p.skin}"/>
      <rect x="0" y="0" width="8" height="2" fill="${p.hair}"/>
      <rect x="0" y="2" width="1" height="2" fill="${p.hair}"/><rect x="7" y="2" width="1" height="2" fill="${p.hair}"/>
      <rect x="1" y="1" width="6" height="1" fill="${p.accent}" opacity="0.55"/>
      <rect x="1" y="4" width="1" height="1" fill="#FFFFFF"/><rect x="2" y="4" width="1" height="1" fill="${p.eye}"/>
      <rect x="5" y="4" width="1" height="1" fill="${p.eye}"/><rect x="6" y="4" width="1" height="1" fill="#FFFFFF"/>
      <rect x="3" y="6" width="2" height="1" fill="#8C5A44"/>
    </svg></span>`;
  }

  const system = matchMedia('(prefers-color-scheme: dark)');
  let cleanup, hasRendered = false, cancelViewportRestore;
  function applyTheme(){
    const dark = state.theme === 'dark' || (state.theme === 'system' && system.matches);
    document.documentElement.dataset.theme = dark ? 'dark' : 'light';
    document.documentElement.lang = state.lang;
    document.querySelector('meta[name="theme-color"]').content = dark ? '#0D1B2A' : '#FAF8F5';
    document.querySelector('.skip-link').textContent = state.lang === 'vi' ? 'Đến nội dung chính' : 'Skip to content';
  }
  const api = {
    t:(en,vi) => state.lang === 'vi' ? vi : en, icon, mark, escape, mcAvatar,
    demoMode:()=>new URLSearchParams(location.hash.split('?')[1]||'').get('demo')==='1',
    server:() => state.data.servers.find(server => server.id === state.selectedServerId) || state.data.servers[0],
    navigate(path){ if(!path.startsWith('/')) path='/'+path;if(api.demoMode() && !path.includes('?') && (path.startsWith('/dashboard/') || path==='/connect'))path+='?demo=1';if(location.hash === '#'+path) render(); else location.hash = path; },
    rerender:() => render(false),
    setTheme(mode){ if(!['light','dark','system'].includes(mode))return;state.theme=mode;storage.set('sune-theme',mode);render(false); },
    setLang(lang){if(!['en','vi'].includes(lang))return;state.lang=lang;storage.set('sune-lang',lang);render(false);},
    completeConnection(config){
      const name = String(config.name || '').trim().slice(0, 50);
      if (!name || !['panel','vps','rcon'].includes(config.hostType)) return false;
      let endpoint;
      if (config.connectionMode === 'existing') {
        try { endpoint = new URL(config.endpoint); if (endpoint.protocol !== 'https:' || endpoint.username || endpoint.password || endpoint.search || endpoint.hash) return false; } catch (_) { return false; }
      }
      const previous = state.connection?.completedServerId;
      if (previous && state.data.servers.some(server => server.id === previous)) { state.selectedServerId = previous; api.navigate('/dashboard/overview'); return true; }
      if (state.data.servers.some(server => server.name.toLowerCase() === name.toLowerCase())) return false;
      const id = 'connected-' + Date.now().toString(36);
      const sample = state.data.servers[0];
      state.data.servers.push(Object.assign({}, sample, {id, name, hostType:config.hostType, connectionMode:config.connectionMode === 'existing' ? 'existing' : 'managed', connectorEndpoint:endpoint?.href || null, source:'demo', online:true,status:'online',tps:19.9,memoryUsed:1.2,cpu:12,ping:36,uptime:'Just connected',players:players.map(player => Object.assign({}, player)), world:'your_world'}));
      state.selectedServerId = id;
      const grants = config.permissions || {};
      state.pendingServerPolicies = Object.assign({}, state.pendingServerPolicies, {[id]:{status:'allow',players:'allow',logs:'allow',messages:grants.messages ? 'approval':'block',commands:grants.commands ? 'approval':'block',restart:'approval',moderate:'approval',stop:'approval',restore:'block',delete:'block'}});
      if (state.connection) state.connection.completedServerId = id;
      api.toast(api.t('Your sample server is ready. No real host was contacted.','Máy chủ mẫu đã sẵn sàng. Chưa liên hệ host thật.'));
      api.navigate('/dashboard/overview'); return true;
    },
    toast(message,type='success'){
      const el=document.createElement('div');el.className='toast '+type;el.setAttribute('role',type==='error'?'alert':'status');
      el.innerHTML=icon(type==='error'?'x':type==='info'?'activity':'check')+'<span>'+escape(message)+'</span>';
      document.querySelector('#toast-region').appendChild(el);setTimeout(()=>el.remove(),4200);
    },
    confirm(options){
      const dialog = document.querySelector('#confirmation');
      const previous = document.activeElement;
      if(dialog.open) dialog.close();
      dialog.innerHTML=`<div class="dialog-body"><h2 id="dialog-title">${escape(options.title)}</h2><p id="dialog-description">${escape(options.body)}</p></div><div class="dialog-actions"><button class="button secondary" data-cancel>${api.t('Cancel','Hủy')}</button><button class="button ${options.danger?'danger':'primary'}" data-confirm>${escape(options.confirmLabel || api.t('Confirm','Xác nhận'))}</button></div>`;
      dialog.setAttribute('aria-labelledby','dialog-title');dialog.setAttribute('aria-describedby','dialog-description');
      dialog.querySelector('[data-cancel]').onclick=()=>dialog.close();
      let resolved = false;
      dialog.querySelector('[data-confirm]').onclick=()=>{if(!dialog.open || resolved)return;resolved=true;dialog.close();options.onConfirm?.();};
      dialog.onclose=()=>{if(previous?.isConnected)previous.focus();};
      dialog.onclick=event=>{if(event.target===dialog){const b=dialog.getBoundingClientRect();if(event.clientX<b.left||event.clientX>b.right||event.clientY<b.top||event.clientY>b.bottom)dialog.close();}};
      dialog.showModal();dialog.querySelector('[data-cancel]').focus();
    }
  };
  const accountRoutes = ['/signin','/create','/forgot','/design','/states'];
  const resourceRoutes = ['/docs','/docs/connect','/docs/permissions','/docs/playbooks','/docs/troubleshooting','/pricing','/integrations','/about'];
  const dashboardRoutes = ['overview','servers','mcp','console','schematics','status','players','automations','permissions','logs','settings'].map(name=>'/dashboard/'+name);
  const pageAssets = {
    connect:{key:'SuneConnect',files:['connect.css','dashboard.css','live-workspace.js','connect.js']},
    resources:{key:'SuneResources',files:['resources.css','playbooks.js','resources.js']},
    dashboard:{key:'SuneDashboard',files:['dashboard.css','playbooks.js','schematic-engine.js','schematic-viewer.js','schematic-studio.js','live-workspace.js','mcp-preview.js','dashboard.js']},
    account:{key:'SuneAuth',files:['auth.css','account-view.js','auth.js']}
  };
  const assetLoads = new Map();
  const readyPages = new Set();
  function loadAsset(path){
    if(assetLoads.has(path))return assetLoads.get(path);
    const style=path.endsWith('.css'),el=document.createElement(style?'link':'script');
    if(style){el.rel='stylesheet';el.href=path;}else el.src=path;
    const pending=new Promise((resolve,reject)=>{el.onload=resolve;el.onerror=()=>reject(new Error('Unable to load '+path));});
    const guarded=pending.catch(error=>{assetLoads.delete(path);el.remove();throw error;});
    assetLoads.set(path,guarded);document.head.appendChild(el);return guarded;
  }
  function routeFromHash(){const hash=location.hash.slice(1);return hash.startsWith('/')?hash.split('?')[0]:'/';}
  function rememberViewport(root){
    const y=window.scrollY, max=document.documentElement.scrollHeight-innerHeight;
    if(dashboardRoutes.includes(state.route))return {x:window.scrollX,y,bottom:false};
    const position={x:window.scrollX,y,bottom:y>0 && max-y<=2};
    if(position.bottom || y<=2)return position;
    const pin=window.ScrollTrigger?.getAll().find(trigger=>trigger.vars.pin && trigger.isActive && trigger.vars.id);
    if(pin)return {...position,pin:pin.vars.id,progress:pin.progress};
    const sections=[...root.querySelectorAll('section[id],footer')];
    const anchor=sections.filter(el=>el.getBoundingClientRect().bottom>120)
      .sort((a,b)=>Math.abs(a.getBoundingClientRect().top-120)-Math.abs(b.getBoundingClientRect().top-120))[0];
    return anchor?{...position,anchor:anchor.id?'#'+CSS.escape(anchor.id):'footer',offset:anchor.getBoundingClientRect().top}:position;
  }
  function restoreViewport(root,position){
    let cancelled=false,frame;
    const events=['wheel','touchstart','pointerdown','keydown'];
    const stop=()=>{cancelled=true;cancelAnimationFrame(frame);events.forEach(event=>window.removeEventListener(event,stop,true));if(cancelViewportRestore===stop)cancelViewportRestore=null;};
    const restore=()=>{
      if(cancelled)return;
      const style=document.documentElement.style,behavior=style.scrollBehavior;
      style.scrollBehavior='auto';
      try{
        window.ScrollTrigger?.refresh();
        let top=position.y;
        const pin=position.pin && window.ScrollTrigger?.getById(position.pin);
        const anchor=position.anchor && root.querySelector(position.anchor);
        if(position.bottom)top=document.documentElement.scrollHeight-innerHeight;
        else if(pin)top=pin.start+(pin.end-pin.start)*position.progress;
        else if(anchor)top=window.scrollY+anchor.getBoundingClientRect().top-position.offset;
        window.scrollTo({left:position.x,top:Math.max(0,top),behavior:'instant'});
        window.ScrollTrigger?.update();
      }finally{style.scrollBehavior=behavior;}
    };
    restore();cancelViewportRestore=stop;
    events.forEach(event=>window.addEventListener(event,stop,{capture:true,passive:true}));
    Promise.resolve(document.fonts?.ready).then(()=>{if(!cancelled)frame=requestAnimationFrame(()=>{frame=requestAnimationFrame(()=>{restore();stop();});});});
  }
  function render(scroll=true){
    const root=document.querySelector('#app'), previousRoute=state.route, active=document.activeElement;
    cancelViewportRestore?.();
    const viewport=!scroll && previousRoute===routeFromHash()?rememberViewport(root):null;
    let focusSelector,focusIndex=0;
    if(!scroll && root.contains(active)){
      if(active.id)focusSelector='#'+CSS.escape(active.id);
      else if(active.name)focusSelector='[name="'+CSS.escape(active.name)+'"]';
      else {const hook=[...active.attributes].find(attribute=>attribute.name.startsWith('data-'));if(hook)focusSelector='['+hook.name+'="'+CSS.escape(hook.value)+'"]';}
      if(focusSelector)focusIndex=[...root.querySelectorAll(focusSelector)].indexOf(active);
    }
    const dialog=document.querySelector('#confirmation');
    if(dialog.open)dialog.close();dialog.querySelectorAll('button').forEach(button=>button.onclick=null);dialog.replaceChildren();dialog.onclose=null;dialog.onclick=null;
    cleanup?.();cleanup=null;
    state.route=routeFromHash();applyTheme();
    const bundle=dashboardRoutes.includes(state.route)?pageAssets.dashboard:state.route==='/connect'?pageAssets.connect:resourceRoutes.includes(state.route)?pageAssets.resources:accountRoutes.includes(state.route)?pageAssets.account:null;
    const provider=bundle?(readyPages.has(bundle.key)?window[bundle.key]:null):state.route==='/'?window.SuneMarketing:{render:(s,a)=>window.SunePublic.notFound(s,a),bind:(r,s,a)=>window.SunePublic.bind(r,s,a)};
    if(!provider && bundle){
      const loadingRoute=state.route;
      root.innerHTML=`<main id="main-content" class="wrap product-loading" tabindex="-1"><div class="eyebrow">SUNE / ${api.t('LOADING','ĐANG TẢI')}</div><h1>${api.t('Opening your workspace…','Đang mở không gian làm việc…')}</h1><p role="status">${api.t('Loading this page’s tools.','Đang tải công cụ của trang này.')}</p><div class="product-action-row"><a class="button secondary" href="#/">${api.t('Back to home','Về trang chủ')}</a></div></main>`;
      document.title='Sune · '+api.t('Opening workspace','Đang mở không gian');
      const main=root.querySelector('main');if(scroll)window.scrollTo({top:0,behavior:'instant'});if(hasRendered&&previousRoute!==state.route)main.focus({preventScroll:true});hasRendered=true;
      Promise.all(bundle.files.map(loadAsset)).then(()=>{
        if(!window[bundle.key])throw new Error('Page module missing');
        readyPages.add(bundle.key);
        if(routeFromHash()===loadingRoute)render(false);
      }).catch(()=>{
        if(routeFromHash()!==loadingRoute)return;
        root.innerHTML=`<main id="main-content" class="wrap product-loading" tabindex="-1"><div class="eyebrow">SUNE / ${api.t('LOAD ERROR','LỖI TẢI TRANG')}</div><h1>${api.t('This page could not load.','Chưa thể tải trang này.')}</h1><p role="alert">${api.t('Check your connection or preview server, then retry.','Kiểm tra kết nối hoặc máy chủ preview rồi thử lại.')}</p><div class="product-action-row"><button class="button primary" data-page-retry>${api.t('Retry','Thử lại')}</button><a class="button secondary" href="#/">${api.t('Back to home','Về trang chủ')}</a></div></main>`;
        root.querySelector('[data-page-retry]').onclick=()=>render(false);root.querySelector('main').focus({preventScroll:true});
      });return;
    }
    function syncSelect(curSel,nextSel){
      if(!curSel || !nextSel)return;
      const sig=sel=>[...sel.options].map(o=>o.value+'\t'+o.textContent).join('\n');
      if(sig(curSel)!==sig(nextSel))curSel.innerHTML=nextSel.innerHTML;
      if(curSel.value!==nextSel.value)curSel.value=nextSel.value;
      curSel.disabled=nextSel.disabled;
      const label=nextSel.getAttribute('aria-label');if(label)curSel.setAttribute('aria-label',label);
    }
    function patchDashboardShell(targetRoot,html){
      const curPage=targetRoot.firstElementChild;
      if(!curPage || !curPage.dataset.dashShell)return false;
      const tpl=document.createElement('template');tpl.innerHTML=html;
      const nextPage=tpl.content.firstElementChild;
      if(!nextPage || nextPage.dataset.dashShell!==curPage.dataset.dashShell)return false;
      const curMain=curPage.querySelector('#main-content'),nextMain=nextPage.querySelector('#main-content');
      if(!curMain || !nextMain)return false;
      curPage.className=nextPage.className;
      const curBrandSub=curPage.querySelector('.dash-brand>span:last-child'),nextBrandSub=nextPage.querySelector('.dash-brand>span:last-child');
      if(curBrandSub && nextBrandSub && curBrandSub.textContent!==nextBrandSub.textContent)curBrandSub.textContent=nextBrandSub.textContent;
      if(curPage.dataset.dashShell==='live'){
        const curWsLabel=curPage.querySelector('.dash-workspace label'),nextWsLabel=nextPage.querySelector('.dash-workspace label');
        if(curWsLabel && nextWsLabel && curWsLabel.textContent!==nextWsLabel.textContent)curWsLabel.textContent=nextWsLabel.textContent;
        syncSelect(curPage.querySelector('[data-live-workspace]'),nextPage.querySelector('[data-live-workspace]'));
      }else{
        const curWs=curPage.querySelector('.dash-workspace'),nextWs=nextPage.querySelector('.dash-workspace');
        if(curWs && nextWs && curWs.innerHTML!==nextWs.innerHTML)curWs.innerHTML=nextWs.innerHTML;
      }
      const curGroupLabels=[...curPage.querySelectorAll('.dash-nav-group-label')],nextGroupLabels=[...nextPage.querySelectorAll('.dash-nav-group-label')];
      if(curGroupLabels.length===nextGroupLabels.length){
        curGroupLabels.forEach((lbl,idx)=>{ if(lbl.textContent!==nextGroupLabels[idx].textContent)lbl.textContent=nextGroupLabels[idx].textContent; });
      }
      const curLinks=[...curPage.querySelectorAll('.dash-navigation a')],nextLinks=[...nextPage.querySelectorAll('.dash-navigation a')];
      if(curLinks.length===nextLinks.length && curGroupLabels.length===nextGroupLabels.length){
        curLinks.forEach((link,idx)=>{
          const nextLink=nextLinks[idx];
          if(link.getAttribute('href')!==nextLink.getAttribute('href'))link.setAttribute('href',nextLink.getAttribute('href'));
          if(link.className!==nextLink.className)link.className=nextLink.className;
          if(nextLink.hasAttribute('aria-current'))link.setAttribute('aria-current','page');else link.removeAttribute('aria-current');
          const curSpan=link.querySelector('span:last-child'),nextSpan=nextLink.querySelector('span:last-child');
          if(curSpan && nextSpan && curSpan.textContent!==nextSpan.textContent)curSpan.textContent=nextSpan.textContent;
        });
      }else{
        const curNav=curPage.querySelector('.dash-navigation'),nextNav=nextPage.querySelector('.dash-navigation');
        if(curNav && nextNav)curNav.innerHTML=nextNav.innerHTML;
      }
      const curBottom=curPage.querySelector('.dash-sidebar-bottom'),nextBottom=nextPage.querySelector('.dash-sidebar-bottom');
      if(curBottom && nextBottom && curBottom.innerHTML!==nextBottom.innerHTML)curBottom.innerHTML=nextBottom.innerHTML;
      const curMenu=curPage.querySelector('.dash-menu-button'),nextMenu=nextPage.querySelector('.dash-menu-button');
      if(curMenu && nextMenu){
        curMenu.setAttribute('aria-expanded',nextMenu.getAttribute('aria-expanded')||'false');
        curMenu.setAttribute('aria-label',nextMenu.getAttribute('aria-label')||'');
        if(curMenu.innerHTML!==nextMenu.innerHTML)curMenu.innerHTML=nextMenu.innerHTML;
      }
      syncSelect(curPage.querySelector('[data-live-server], [data-dash-server]'),nextPage.querySelector('[data-live-server], [data-dash-server]'));
      const curBadge=curPage.querySelector('.dash-topbar>.badge'),nextBadge=nextPage.querySelector('.dash-topbar>.badge');
      if(curBadge && nextBadge){if(curBadge.className!==nextBadge.className)curBadge.className=nextBadge.className;if(curBadge.textContent!==nextBadge.textContent)curBadge.textContent=nextBadge.textContent;}
      const curTele=curPage.querySelector('.dash-hud-telemetry'),nextTele=nextPage.querySelector('.dash-hud-telemetry');
      if(curTele && nextTele && curTele.innerHTML!==nextTele.innerHTML)curTele.innerHTML=nextTele.innerHTML;
      const curControls=curPage.querySelector('.dash-topbar-controls'),nextControls=nextPage.querySelector('.dash-topbar-controls');
      if(curControls && nextControls && curControls.innerHTML!==nextControls.innerHTML)curControls.innerHTML=nextControls.innerHTML;
      curMain.innerHTML=nextMain.innerHTML;
      return true;
    }
    const rendered=provider.render(state,api);
    if(!patchDashboardShell(root,rendered))root.innerHTML=rendered;
    if(!dashboardRoutes.includes(state.route) && state.route!=='/connect')root.querySelectorAll('a[href^="#/dashboard/"]').forEach(link=>{if(!link.hash.includes('?') && /demo|sample|mẫu|minh họa/i.test(link.textContent))link.setAttribute('href',link.getAttribute('href')+'?demo=1');});
    if(api.demoMode())root.querySelectorAll('a[href^="#/dashboard/"],a[href="#/connect"]').forEach(link=>{if(!link.hash.includes('?'))link.setAttribute('href',link.getAttribute('href')+'?demo=1');});
    cleanup=provider.bind?.(root,state,api);
    const pageCleanup=cleanup, flatCleanup=window.SuneFlatMotion?.bind(root,state);
    cleanup=()=>{pageCleanup?.();flatCleanup?.();};
    root.querySelectorAll('[data-lang]').forEach(el=>el.addEventListener('click',()=>api.setLang(el.dataset.lang)));
    root.querySelectorAll('[data-theme-cycle]').forEach(el=>el.addEventListener('click',()=>{const modes=['light','dark','system'];api.setTheme(modes[(modes.indexOf(state.theme)+1)%3]);}));
    const title=dashboardRoutes.includes(state.route)?api.t(api.demoMode()?'Demo workspace':'Workspace',api.demoMode()?'Không gian mẫu':'Không gian làm việc'):state.route==='/connect'?api.t('Connect your server','Kết nối máy chủ'):resourceRoutes.includes(state.route)&&state.route.startsWith('/docs')?api.t('Documentation','Tài liệu'):state.route==='/pricing'?api.t('Pricing','Chi phí'):state.route==='/integrations'?api.t('Connections','Kết nối'):state.route==='/about'?api.t('About Sune','Về Sune'):state.route==='/'?api.t('Your world. In good hands.','Thế giới của bạn. Sune chăm sóc.'):accountRoutes.includes(state.route)?api.t('Account','Tài khoản'):api.t('Page not found','Không tìm thấy trang');
    document.title='Sune · '+title;
    const main=root.querySelector('#main-content');main?.setAttribute('tabindex','-1');
    if(scroll && (hasRendered || state.route !== '/'))window.scrollTo({top:0,behavior:'instant'});
    if(hasRendered && previousRoute!==state.route)main?.focus({preventScroll:true});
    else if(focusSelector)root.querySelectorAll(focusSelector)[Math.max(0,focusIndex)]?.focus({preventScroll:true});
    if(viewport)restoreViewport(root,viewport);
    hasRendered=true;
    window.dispatchEvent(new CustomEvent('sune:render', {detail:{route:state.route,lang:state.lang}}));
  }
  window.SunePreview={state,api,render};
  window.addEventListener('hashchange',()=>{if(location.hash.startsWith('#/'))render();else if(!location.hash)render();});
  system.addEventListener?.('change',()=>{if(state.theme==='system')applyTheme();});
  render();
})();
