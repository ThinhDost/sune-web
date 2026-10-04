(function () {
  'use strict';
  const storage = {
    get(key, fallback) { try { return localStorage.getItem(key) || fallback; } catch { return fallback; } },
    set(key,value) { try { localStorage.setItem(key,value); } catch { /* Preview also works without storage. */ } }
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
      {id:'archive',name:'Archive Test',online:false,status:'offline',players:[],maxPlayers:10,tps:0,memoryUsed:0,memoryTotal:4,cpu:0,ping:0,uptime:'—',version:'Paper 1.21.4',world:'archive',restart:'—'}
    ]}
  };
  const paths = {
    arrow:'M5 12h14M13 6l6 6-6 6',chevron:'m6 9 6 6 6-6',sun:'M12 3v2M12 19v2M3 12h2M19 12h2M5.6 5.6l1.4 1.4M17 17l1.4 1.4M5.6 18.4l1.4-1.4M17 7l1.4-1.4M16 12a4 4 0 1 1-8 0 4 4 0 0 1 8 0',
    moon:'M20 15.8A8.5 8.5 0 0 1 8.2 4a8.5 8.5 0 1 0 11.8 11.8',system:'M3 4h18v13H3zM8 21h8M12 17v4',menu:'M4 6h16M4 12h16M4 18h16',x:'m6 6 12 12M6 18 18 6',terminal:'M3 4h18v16H3zM7 9l3 3-3 3M13 15h4',server:'M4 3h16v7H4zM4 14h16v7H4zM7 6.5h.1M7 17.5h.1M16 6h2M16 17h2',
    users:'M15 8a3 3 0 1 1-6 0 3 3 0 0 1 6 0M5 21v-2a7 7 0 0 1 14 0v2M19 4a3 3 0 0 1 0 6M20 14a5 5 0 0 1 3 5',activity:'M3 12h4l3-7 4 14 3-7h4',zap:'m13 2-9 12h7l-1 8 10-13h-7l1-7',shield:'M12 3 3 7v5c0 5 9 9 9 9s9-4 9-9V7l-9-4M8 12l3 3 5-6',history:'M3 11a9 9 0 1 1 2 7M3 5v6h6M12 7v5l3 2',settings:'M9 3h6l1 3 3 1 2 5-2 5-3 1-1 3H9l-1-3-3-1-2-5 2-5 3-1 1-3M15 12a3 3 0 1 1-6 0 3 3 0 0 1 6 0',
    plus:'M12 5v14M5 12h14',check:'m5 12 4 4L19 6',copy:'M8 8h13v13H8zM16 8V3H3v13h5',search:'M19 19l-4-4M16 9a7 7 0 1 1-14 0 7 7 0 0 1 14 0',more:'M5 12h.1M12 12h.1M19 12h.1',play:'m8 5 11 7-11 7V5',pause:'M8 5v14M16 5v14',refresh:'M20 7v5h-5M4 17v-5h5M19 12a7 7 0 0 0-12-5M5 12a7 7 0 0 0 12 5',
    'log-out':'M9 4H3v16h6M12 12h9M17 8l4 4-4 4',external:'M14 3h7v7M21 3l-10 10M10 3H3v18h18v-7',globe:'M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0M3 12h18M12 3a18 18 0 0 1 0 18 18 18 0 0 1 0-18',mail:'M3 5h18v14H3zM3 5l9 7 9-7',lock:'M5 10h14v11H5zM8 10V7a4 4 0 0 1 8 0v3',eye:'M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12M15 12a3 3 0 1 1-6 0 3 3 0 0 1 6 0'
  };
  const icon = (name,size=18) => `<svg class="icon" width="${Number(size)}" height="${Number(size)}" style="width:${Number(size)}px;height:${Number(size)}px" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${paths[name] || paths.server}"/></svg>`;
  const mark = '<svg class="brand-mark" viewBox="0 0 32 32" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 17 3 4l10 8h6l10-8-2 13c0 7-5 11-11 11S5 24 5 17Z"/><path d="m8 19 3 2m13-2-3 2m-7 3 2 1 2-1"/></svg>';
  const escape = (value) => String(value ?? '').replace(/[&<>"']/g, char => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
  const system = matchMedia('(prefers-color-scheme: dark)');
  let cleanup;
  function applyTheme(){
    const dark = state.theme === 'dark' || (state.theme === 'system' && system.matches);
    document.documentElement.dataset.theme = dark ? 'dark' : 'light';
    document.documentElement.lang = state.lang;
    document.querySelector('meta[name="theme-color"]').content = dark ? '#0E1822' : '#F7FAFC';
    document.querySelector('.skip-link').textContent = state.lang === 'vi' ? 'Đến nội dung chính' : 'Skip to content';
  }
  const api = {
    t:(en,vi) => state.lang === 'vi' ? vi : en, icon, mark, escape,
    server:() => state.data.servers.find(server => server.id === state.selectedServerId) || state.data.servers[0],
    navigate(path){ if(!path.startsWith('/')) path='/'+path; if(location.hash === '#'+path) render(); else location.hash = path; },
    rerender:() => render(false),
    setTheme(mode){ if(!['light','dark','system'].includes(mode))return;state.theme=mode;storage.set('sune-theme',mode);render(false); },
    setLang(lang){if(!['en','vi'].includes(lang))return;state.lang=lang;storage.set('sune-lang',lang);render(false);},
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
      dialog.querySelector('[data-confirm]').onclick=()=>{dialog.close();options.onConfirm?.();};
      dialog.onclose=()=>{if(previous?.isConnected)previous.focus();};
      dialog.onclick=event=>{if(event.target===dialog){const b=dialog.getBoundingClientRect();if(event.clientX<b.left||event.clientX>b.right||event.clientY<b.top||event.clientY>b.bottom)dialog.close();}};
      dialog.showModal();dialog.querySelector('[data-cancel]').focus();
    }
  };
  function routeFromHash(){const hash=location.hash.slice(1);return hash.startsWith('/')?hash.split('?')[0]:'/';}
  function render(scroll=true){
    const root=document.querySelector('#app');cleanup?.();cleanup=null;
    state.route=routeFromHash();applyTheme();
    const provider=state.route.startsWith('/dashboard')?window.SuneDashboard:state.route==='/'?window.SuneMarketing:window.SuneAuth;
    if(!provider){root.innerHTML='<main id="main-content" class="wrap" style="padding:80px 0">The preview is loading…</main>';return;}
    root.innerHTML=provider.render(state,api);cleanup=provider.bind?.(root,state,api);
    root.querySelectorAll('[data-lang]').forEach(el=>el.addEventListener('click',()=>api.setLang(el.dataset.lang)));
    root.querySelectorAll('[data-theme-cycle]').forEach(el=>el.addEventListener('click',()=>{const modes=['light','dark','system'];api.setTheme(modes[(modes.indexOf(state.theme)+1)%3]);}));
    document.title=state.route.startsWith('/dashboard')?'Sune — '+api.t('Demo Workspace','Không gian mẫu'):'Sune — '+api.t('Your world. In good hands.','Thế giới của bạn. Sune chăm sóc.');
    if(scroll)window.scrollTo(0,0);
    window.dispatchEvent(new CustomEvent('sune:render', {detail:{route:state.route,lang:state.lang}}));
  }
  window.SunePreview={state,api,render};
  window.addEventListener('hashchange',()=>{if(location.hash.startsWith('#/'))render();else if(!location.hash)render();});
  system.addEventListener?.('change',()=>{if(state.theme==='system')applyTheme();});
  render();
})();
