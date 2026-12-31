(function(){
  'use strict';
  const initial=()=>({phase:'loading',userId:null,workspaces:[],workspaceId:null,servers:[],connections:[],instances:[],grants:[],selected:null,detail:null,loaded:false,pending:false,busy:false,autoApproving:false,autoApproved:{},bundleUnsupported:false,consoleFilter:'ALL',lastLoadedAt:0,sidebar:false,error:null,generation:0,keys:{},connect:{name:'',hostType:'rcon'}});
  const model=state=>state.live||(state.live=initial());
  const request=(path,options)=>window.SuneSession.request(path,options);
  const id=value=>encodeURIComponent(value);
  const base=m=>'/api/v1/workspaces/'+id(m.workspaceId);
  const current=m=>m.servers.find(item=>item.id===m.selected);
  const workspace=m=>m.workspaces.find(item=>item.id===m.workspaceId);
  const admin=m=>['owner','admin'].includes(workspace(m)?.role);
  const autoKey=serverId=>serverId?'sune:autoApprove:'+serverId:'';
  function isAutoApprove(serverId){if(!serverId)return false;try{return localStorage.getItem(autoKey(serverId))==='1';}catch{return false;}}
  function setAutoApprove(serverId,enabled){if(!serverId)return;try{if(enabled)localStorage.setItem(autoKey(serverId),'1');else localStorage.removeItem(autoKey(serverId));}catch{}}
  const key=(m,path,body,revision)=>m.keys[JSON.stringify([m.userId,path,body,revision])]||(m.keys[JSON.stringify([m.userId,path,body,revision])]=crypto.randomUUID());
  async function mutation(m,path,body={},revision,method='POST'){
    const scope=JSON.stringify([m.userId,path,body,revision]);
    const value=await request(path,{method,body:JSON.stringify(body),headers:{'Idempotency-Key':key(m,path,body,revision),...(revision?{'If-Match':`"${revision}"`}:{})}});
    delete m.keys[scope];return value;
  }
  function clear(m){m.controller?.abort();const generation=m.generation+1;for(const field of Object.keys(m))delete m[field];Object.assign(m,initial(),{generation});}
  const visible=()=>!window.SunePreview.api.demoMode() && (location.hash.startsWith('#/dashboard/') || location.hash.split('?')[0]==='#/connect');
  const redraw=api=>{if(visible())api.rerender();};
  function issue(error){return typeof error?.message==='string' && /^[A-Z_]{1,64}$/.test(error.message)?error.message:'API_UNAVAILABLE';}
  function errorText(api,code){
    const copy={SESSION_REQUIRED:['Please sign in again.','Hãy đăng nhập lại.'],REVISION_CONFLICT:['This item changed. Refresh before trying again.','Dữ liệu đã thay đổi. Làm mới trước khi thử lại.'],MCP_NOT_READY:['MCP has not been enabled for this deployment.','MCP chưa được bật ở môi trường này.'],HOST_UNREACHABLE:['No recent connector observation. Check the connector and RCON, then retry.','Chưa có dữ liệu connector mới. Kiểm tra connector và RCON rồi thử lại.'],HOST_ADAPTER_NOT_CONFIGURED:['The connector has not enrolled yet.','Connector chưa đăng ký kết nối.'],LIMIT_EXCEEDED:['The workspace has reached its current capacity.','Không gian làm việc đã đạt giới hạn hiện tại.'],POLICY_BLOCKED:['This read is blocked by server policy.','Chính sách máy chủ chặn quyền đọc này.'],NOT_FOUND:['This resource or feature is unavailable. Refresh your workspace.','Tài nguyên hoặc tính năng chưa khả dụng. Hãy làm mới không gian làm việc.']};
    Object.assign(copy,{APPROVAL_INVALIDATED:['Permissions, policy or host state changed. Ask for and review a new proposal.','Quyền, chính sách hoặc trạng thái host đã thay đổi. Hãy tạo và xem xét đề nghị mới.'],APPROVAL_MISMATCH:['The request does not match the reviewed content. Refresh it first.','Yêu cầu không khớp nội dung đã xem. Hãy làm mới trước.'],OPERATION_NOT_PENDING:['This request no longer awaits approval. Refresh its result.','Yêu cầu không còn chờ phê duyệt. Hãy làm mới kết quả.'],OPERATION_LIMIT:['Resolve pending operations or wait before requesting more.','Xử lý thao tác đang chờ hoặc đợi trước khi yêu cầu thêm.']});
    Object.assign(copy,{INSTANCE_LIMIT:['This workspace already has an active MCP instance (limit: 1). Revoke the previous server’s MCP instance first.','Không gian làm việc đã đạt giới hạn 1 MCP instance. Hãy thu hồi MCP instance của máy chủ cũ ngay bên dưới hoặc trong mục Máy chủ trước khi tạo mới.'],CONNECTION_NOT_READY:['This host connection is not ready or was revoked. Select or connect an active host first.','Kết nối host chưa sẵn sàng hoặc đã thu hồi. Hãy chọn hoặc kết nối host đang hoạt động.'],CONNECTION_REVOKED:['This host connection has been revoked.','Kết nối host này đã được thu hồi.'],INSTANCE_NOT_READY:['Verify an active host connection before activating this MCP instance.','Kết nối host đã bị thu hồi hoặc chưa sẵn sàng nên chưa thể kích hoạt MCP instance này.'],INSTANCE_EXISTS:['An MCP instance already exists for this server.','Máy chủ này đã có MCP instance.'],NAME_CONFLICT:['A server with this name already exists in this workspace.','Tên máy chủ này đã tồn tại trong không gian làm việc.']});
    return api.t(...(copy[code]||['The request could not finish. Check your connection and retry.','Yêu cầu chưa hoàn tất. Kiểm tra kết nối rồi thử lại.']));
  }
  async function collection(path,signal){
    let cursor=null,items=[];do{const page=await request(path+'?limit=100'+(cursor?'&cursor='+id(cursor):''),{signal});if(!Array.isArray(page.items))throw new Error('API_RESPONSE_INVALID');items.push(...page.items);cursor=page.nextCursor;if(items.length>1000)throw new Error('COLLECTION_LIMIT');}while(cursor);return items;
  }
  async function drainAutoApprovals(state,api){
    const m=model(state),selected=m.selected,wid=m.workspaceId;
    if(!selected || !wid || !admin(m) || !isAutoApprove(selected) || m.busy || m.autoApproving || m.detail?.serverId!==selected)return;
    const pendingItems=(m.detail?.operations?.items||[]).filter(item=>item.state==='pending' && Date.parse(item.expiresAt)>Date.now() && !m.autoApproved[item.id+':'+item.revision]);
    if(!pendingItems.length)return;
    m.autoApproving=true;let approvedCount=0;
    try{
      for(const item of pendingItems){
        if(!isAutoApprove(selected) || m.selected!==selected || m.workspaceId!==wid)break;
        const stamp=item.id+':'+item.revision;m.autoApproved[stamp]=true;
        try{
          const updated=await mutation(m,base(m)+'/servers/'+id(selected)+'/operations/'+id(item.id)+'/decision',{decision:'approve',payloadHash:item.payloadHash},Number(item.revision));
          Object.assign(item,updated||{state:'approved'});approvedCount++;
          api.toast(api.t('Auto-approved: ','⚡ Đã tự động duyệt: ')+item.tool);
        }catch(err){
          const code=issue(err);
          if(!['REVISION_CONFLICT','OPERATION_NOT_PENDING','APPROVAL_INVALIDATED','APPROVAL_MISMATCH'].includes(code))delete m.autoApproved[stamp];
        }
      }
    }finally{
      m.autoApproving=false;
      if(approvedCount>0){redraw(api);void load(state,api,true);}
    }
  }
  async function pollOperationsOnly(state,api){
    const m=model(state),selected=m.selected,wid=m.workspaceId,generation=m.generation;
    if(!selected || !wid || !admin(m) || m.pending || m.busy || m.autoApproving)return;
    try{
      const ops=await request(base(m)+'/servers/'+id(selected)+'/operations');
      if(generation!==m.generation || selected!==m.selected || wid!==m.workspaceId)return;
      if(!m.detail || m.detail.serverId!==selected)m.detail={serverId:selected};
      m.detail.operations=ops;delete m.detail.operationsError;
      await drainAutoApprovals(state,api);
    }catch{}
  }
  async function load(state,api,force=false){
    const m=model(state);if(m.pending)return;
    m.pending=true;const generation=++m.generation;m.controller?.abort();m.controller=new AbortController();const signal=m.controller.signal;
    try{
      const session=await window.SuneSession.refresh(force);if(generation!==m.generation)return;
      if(session.status!=='authenticated'){clear(m);m.phase=session.status==='anonymous'?'anonymous':'unavailable';redraw(api);return;}
      if(m.userId && m.userId!==session.user.id){clear(m);m.userId=session.user.id;redraw(api);return load(state,api,true);}
      m.userId=session.user.id;
      if(force || !m.workspaces.length){
        const memberships=await collection('/api/v1/workspaces',signal);if(generation!==m.generation)return;
        m.workspaces=memberships.map(item=>({...item,role:session.workspaces.find(member=>member.id===item.id)?.role}));
      }else{
        m.workspaces=m.workspaces.map(item=>({...item,role:session.workspaces.find(member=>member.id===item.id)?.role||item.role}));
      }
      if(!m.workspaces.some(item=>item.id===m.workspaceId)){m.workspaceId=m.workspaces[0]?.id||null;m.selected=null;m.detail=null;m.connect={name:'',hostType:'rcon'};}
      if(m.workspaceId){
        let bundled=false;
        if(!m.bundleUnsupported){
          try{
            const q=m.selected?'?serverId='+id(m.selected):'';
            const bundle=await request(base(m)+'/bundle'+q,{signal});if(generation!==m.generation)return;
            m.error=null;m.servers=bundle.servers||[];m.connections=bundle.connections||[];m.instances=bundle.instances||[];m.grants=bundle.grants||[];
            if(!admin(m)){m.grants=[];m.connect.enrollment=null;}
            m.selected=bundle.selectedServerId||null;m.detail=bundle.detail||null;bundled=true;
          }catch(err){
            if(err?.status===404)m.bundleUnsupported=true;
            else throw err;
          }
        }
        if(!bundled){
          const paths=['servers','connections','mcp-instances',...(admin(m)?['agent-grants']:[])];
          const results=await Promise.allSettled(paths.map(path=>collection(base(m)+'/'+path,signal)));if(generation!==m.generation)return;
          m.error=null;for(let n=0;n<paths.length;n++){const field={'mcp-instances':'instances','agent-grants':'grants'}[paths[n]]||paths[n];m[field]=results[n].status==='fulfilled'?results[n].value:[];if(results[n].status==='rejected')m.error=issue(results[n].reason);}
          if(!admin(m)){m.grants=[];m.connect.enrollment=null;}
          if(!m.servers.some(server=>server.id===m.selected)){m.selected=m.servers[0]?.id||null;m.detail=null;}
          const selected=m.selected;
          if(selected){
            const fields=['snapshot','players','policies',...(admin(m)?['operations']:[])];
            const reads=await Promise.allSettled(fields.map(path=>request(base(m)+'/servers/'+id(selected)+'/'+path,{signal})));if(generation!==m.generation || selected!==m.selected)return;
            m.detail={serverId:selected};fields.forEach((field,n)=>{if(reads[n].status==='fulfilled')m.detail[field]=reads[n].value;else m.detail[field+'Error']=issue(reads[n].reason);});
          }
        }
      }else{m.servers=[];m.connections=[];m.instances=[];m.grants=[];m.detail=null;}
      m.phase='ready';m.loaded=true;m.lastLoadedAt=Date.now();
    }catch(error){if(generation===m.generation && error.name!=='AbortError'){m.error=issue(error);m.phase=m.loaded?'ready':'unavailable';}}
    finally{if(generation===m.generation){m.pending=false;redraw(api);void drainAutoApprovals(state,api);}}
  }
  const button=(api,label,action,attrs='',cls='secondary')=>`<button class="button ${cls}" data-live-action="${action}" ${attrs}>${label}</button>`;
  function gate(m,api){
    if(m.phase==='loading')return `<p role="status">${api.t('Loading your workspace…','Đang tải không gian làm việc…')}</p>`;
    if(m.phase==='anonymous')return `<p>${api.t('Sign in to manage your Minecraft hosts.','Đăng nhập để quản lý host Minecraft của bạn.')}</p><a class="button primary" href="#/signin">${api.t('Sign in with Discord','Đăng nhập bằng Discord')}</a>`;
    if(m.phase==='unavailable')return `<p role="alert">${errorText(api,m.error)}</p>${button(api,api.t('Retry','Thử lại'),'refresh')}`;
    if(!m.workspaceId)return `<p>${api.t('Create your first workspace.','Tạo không gian làm việc đầu tiên.')}</p><form data-live-form="workspace"><label for="live-workspace-name">${api.t('Workspace name','Tên không gian làm việc')}</label><input class="input" id="live-workspace-name" name="name" maxlength="50" required><button class="button primary" ${m.busy?'disabled':''}>${api.t('Create workspace','Tạo không gian làm việc')}</button></form>`;
    return '';
  }
  function freshness(api,snapshot){
    if(!snapshot || snapshot.freshness.state==='unavailable')return api.t('No observation','Chưa có dữ liệu');
    const fresh=snapshot.freshness.state==='fresh' && Date.now()-Date.parse(snapshot.observedAt)<=30000;
    return api.t(fresh?'Fresh':'Stale',fresh?'Dữ liệu mới':'Dữ liệu cũ');
  }
  const display=value=>value==null?'—':String(value);
  function commandTier(command){
    const verb=String(command||'').trim().replace(/^\//,'').split(/\s+/)[0]?.toLowerCase()||'';
    if(['time','weather','difficulty','gamerule','save-all'].includes(verb))return {key:'world',en:'TIER 1 · WORLD',vi:'TẦNG 1 · THẾ GIỚI'};
    if(['kick','ban','pardon','whitelist'].includes(verb))return {key:'moderation',en:'TIER 2 · MODERATION',vi:'TẦNG 2 · KIỂM DUYỆT'};
    if(['gamemode','tp','teleport','give','summon','effect','enchant','xp','experience','title','playsound','particle','setblock','fill'].includes(verb))return {key:'operator',en:'TIER 3 · OPERATOR',vi:'TẦNG 3 · XÂY DỰNG'};
    return null;
  }
  const liveNavGroups=[
    {en:'WORLD',vi:'THẾ GIỚI',keys:['overview','servers','players','console','schematics']},
    {en:'AI CONTROL',vi:'ĐIỀU KHIỂN AI',keys:['mcp','permissions','automations','logs']},
    {en:'SYSTEM',vi:'HỆ THỐNG',keys:['status','settings']}
  ];
  function renderLiveNav(routes,activeRoute,t,i){
    const byKey=new Map(routes.map(item=>[item[0],item]));
    return liveNavGroups.map(group=>{
      const items=group.keys.map(k=>byKey.get(k)).filter(Boolean);
      return `<div class="dash-nav-group"><div class="dash-nav-group-label">${t(group.en,group.vi)}</div>${items.map(item=>`<a href="#/dashboard/${item[0]}" class="${activeRoute===item[0]?'is-active':''}" ${activeRoute===item[0]?'aria-current="page"':''}>${i(item[1])}<span>${t(item[2],item[3])}</span></a>`).join('')}</div>`;
    }).join('');
  }
  function metrics(m,api){
    const s=m.detail?.snapshot,values=s?.metrics||{},e=api.escape,t=api.t;
    const tpsText=values.tps==null?'—':Number(values.tps).toFixed(1);
    const tpsNote=s?.mspt!=null?`${Number(s.mspt).toFixed(1)} ms/tick`:values.tps!=null?t('Reported by connector','Connector báo cáo'):t('Enable collectDiagnostics in connector','Bật collectDiagnostics trong connector');
    const plugins=Array.isArray(s?.plugins)?s.plugins:null;
    const pluginStrip=plugins?`<section class="dash-players-mini"><div class="dash-section-heading"><h2>${t('Plugins / Mods','Plugins / Mods')}</h2><span class="badge">${plugins.length}</span></div><p class="dash-description mono">${plugins.length?plugins.map(name=>e(name)).join(' · '):t('No .jar files found in pluginsDir.','Không tìm thấy file .jar trong pluginsDir.')}</p></section>`:'';
    return `<p class="dash-description" data-live-freshness>${freshness(api,s)}${s?.observedAt?' · '+e(new Date(s.observedAt).toLocaleString()):''}${s?' · '+e(s.connectionState):''}${s?.software?' · '+e(s.software):''}</p><section class="dash-metrics" aria-label="${t('Server health','Tình trạng máy chủ')}">${[
      [t('SERVER','MÁY CHỦ'),s?.serverState||t('Unknown','Chưa rõ'),t('Last observed state','Trạng thái quan sát gần nhất')],
      ['TPS',tpsText,tpsNote],
      [t('PLAYERS','NGƯỜI CHƠI'),display(values.playersOnline)+' / '+display(values.maxPlayers),t('Reported by connector','Connector báo cáo')],
      [t('MEMORY','BỘ NHỚ'),values.memoryUsedBytes==null?'—':(values.memoryUsedBytes/1073741824).toFixed(2)+' GiB',t('Memory used','Bộ nhớ đã dùng')],
      ['CPU',values.cpuPercent==null?'—':values.cpuPercent+'%',t('Host observation','Dữ liệu host')]
    ].map(([label,value,note])=>`<div class="dash-metric"><span>${e(label)}</span><strong>${e(value)}</strong><small>${e(note)}</small></div>`).join('')}</section>${pluginStrip}${m.detail?.snapshotError?`<p role="alert">${errorText(api,m.detail.snapshotError)}</p>`:''}`;
  }
  function liveConsole(m,api){
    const e=api.escape,t=api.t,snap=m.detail?.snapshot;
    const supported=snap?.capabilities?.some(cap=>cap.tool==='read_console_logs' && cap.supported);
    if(!supported && !m.detail?.console?.items?.length){
      return `<section class="dash-terminal dash-terminal-full"><div class="dash-terminal-head"><strong>${api.icon('terminal')}${t('Read-only server logs','Nhật ký máy chủ (chỉ đọc)')}</strong><span class="dash-terminal-state">${t('Not enabled','Chưa bật')}</span></div><div class="dash-console-output"><div class="dash-console-empty">${t('Add "logFilePath": "./logs/latest.log" to your connector settings.json to stream IP-scrubbed logs to Sune and your AI agent.','Thêm "logFilePath": "./logs/latest.log" vào file settings.json của connector để truyền nhật ký đã ẩn IP lên Sune và AI Agent.')}</div></div></section>`;
    }
    const items=m.detail?.console?.items||[];
    const filter=m.consoleFilter||'ALL';
    const filtered=filter==='ALL'?items:items.filter(line=>line.type===filter);
    const fmtTime=iso=>{try{return new Date(iso).toTimeString().slice(0,8);}catch{return '--:--:--';}};
    const filters=['ALL','WARNING','ERROR'].map(level=>button(api,level==='ALL'?t('All','Tất cả'):level,'console-filter',`data-filter="${level}"`,filter===level?'primary':'ghost')).join('');
    return `<section class="dash-terminal dash-terminal-full" aria-label="${t('Read-only server logs','Nhật ký máy chủ (chỉ đọc)')}"><div class="dash-terminal-head"><strong>${api.icon('terminal')}${t('Live server logs (read-only)','Nhật ký máy chủ trực tiếp (chỉ đọc)')}</strong><span class="dash-terminal-state">${freshness(api,snap)}</span><div class="product-action-row">${filters}</div></div><div class="dash-console-output" role="log" aria-label="${t('Server log stream','Luồng nhật ký máy chủ')}">${filtered.map(l=>`<div class="dash-log-line"><time>${e(fmtTime(l.occurredAt))}</time><span class="dash-log-type dash-log-${e(l.type.toLowerCase())}">${e(l.type)}</span><span>${e(l.text)}</span></div>`).join('')||`<div class="dash-console-empty">${t('No matching log lines in the latest connector sample.','Không có dòng nhật ký phù hợp trong lần đồng bộ gần nhất.')}</div>`}</div><div class="dash-console-foot">${t('Read-only IP-scrubbed tail from logs/latest.log. Write commands require Hanko approval.','Nhật ký chỉ đọc đã tự động ẩn địa chỉ IP từ logs/latest.log. Mọi lệnh ghi đều đi qua phê duyệt Hanko.')}</div></section>`;
  }
  function players(m,api){
    const value=m.detail?.players,e=api.escape,t=api.t;
    if(!value || value.availability!=='available')return `<p class="dash-empty">${m.detail?.playersError?errorText(api,m.detail.playersError):t('Player data is unavailable.','Chưa có dữ liệu người chơi.')}</p>`;
    const fresh=value.freshness==='fresh' && Date.now()-Date.parse(value.observedAt)<=30000;
    return `<section class="dash-players-mini"><div class="dash-section-heading"><h2>${t('Players','Người chơi')}</h2><span class="badge">${t(fresh?'Fresh':'Stale',fresh?'Dữ liệu mới':'Dữ liệu cũ')}</span></div>${value.items.map(p=>`<div class="dash-player-mini-row">${api.mcAvatar?api.mcAvatar(p.name):`<span class="dash-avatar">${e(p.name.slice(0,2))}</span>`}<div><strong>${e(p.name)}</strong><small>${e(display(p.pingMs))} ms</small></div><span>${e(display(p.gameRole))}</span></div>`).join('')||`<p class="dash-empty">${t('No players in this observation.','Không có người chơi trong lần quan sát này.')}</p>`}</section>`;
  }
  function mcp(m,api){
    const t=api.t,e=api.escape,instance=m.instances.find(item=>item.serverId===m.selected && item.state!=='revoked'),disabled=m.busy||m.pending||!admin(m);
    if(!instance){
      const other=m.instances.find(item=>item.serverId!==m.selected && item.state!=='revoked'),otherServer=other&&m.servers.find(s=>s.id===other.serverId);
      return `<section class="mcp-instance"><p class="dash-description">${t('No MCP instance for this server.','Máy chủ này chưa có MCP instance.')}</p>${other?`<div class="mcp-preview-notice">${api.icon('activity',18)}<div><p>${t('Another server in this workspace currently holds an MCP instance: ','Một máy chủ khác trong không gian làm việc đang giữ MCP instance: ')}<strong>${e(otherServer?.name||other.serverId)}</strong> (<code>${e(other.state)}</code>).</p>${admin(m)?`<div class="product-action-row">${button(api,t('Revoke old MCP instance','Thu hồi MCP instance cũ'),'revoke-server-instance','data-instance="'+e(other.id)+'" '+(disabled?'disabled':''))}</div>`:''}</div></div>`:''}<div class="product-action-row">${button(api,t('Create MCP instance','Tạo MCP instance'),'create-instance',disabled?'disabled':'','primary')}</div></section>`;
    }
    return `<section class="mcp-instance"><div class="mcp-instance-heading"><div><h2>MCP Server</h2><p>${e(instance.state)}</p></div><span class="badge">${e(instance.state)}</span></div><div class="mcp-endpoint"><label for="live-mcp-url">${t('Sune MCP endpoint','Endpoint MCP Sune')}</label><div><input class="input mono" id="live-mcp-url" value="${e(instance.endpoint)}" readonly>${button(api,t('Copy endpoint','Sao chép endpoint'),'copy-endpoint')}</div><small>${t('Your AI client must request OAuth access for this instance.','AI client cần xin quyền OAuth riêng cho instance này.')}</small></div><div class="product-action-row">${instance.state!=='ready'?button(api,t('Activate','Kích hoạt'),'activate',disabled?'disabled':''):button(api,t('Suspend','Tạm ngưng'),'suspend',disabled?'disabled':'')}${button(api,t('Revoke instance','Thu hồi instance'),'revoke-instance',disabled?'disabled':'')}${instance.state==='ready'?button(api,t('Load client configuration','Lấy cấu hình client'),'profile',disabled?'disabled':''):''}</div>${m.profile?.instanceId===instance.id?`<div class="mcp-client-config"><pre>${e(JSON.stringify(m.profile.configuration,null,2))}</pre>${button(api,t('Copy configuration','Sao chép cấu hình'),'copy-profile')}</div>`:''}</section>`;
  }
  const roleTiers={observer:[],steward:['world'],moderator:['world','moderation'],builder:['world','operator'],full:['world','moderation','operator']};
  const rolePresets=[
    ['observer','Observer · Read-only','Quan sát · Chỉ đọc'],
    ['steward','Steward · World','Quản gia · Thế giới'],
    ['moderator','Moderator · World + Mod','Kiểm duyệt · Thế giới + Mod'],
    ['builder','Builder · World + <=4,096','Xây dựng · Thế giới + <=4.096'],
    ['full','Full · All 3 tiers','Đầy đủ · Cả 3 tầng']
  ];
  function grantRoleKey(grant){
    if(grant?.role && roleTiers[grant.role])return grant.role;
    const list=Array.isArray(grant?.allowedTiers)?[...new Set(grant.allowedTiers)].sort().join(','):'moderation,operator,world';
    if(!list)return 'observer';
    if(list==='world')return 'steward';
    if(list==='moderation,world')return 'moderator';
    if(list==='operator,world')return 'builder';
    if(list==='moderation,operator,world')return 'full';
    return 'full';
  }
  function roleLabel(role,t){
    const found=rolePresets.find(item=>item[0]===role);
    return found?t(found[1],found[2]):t('Custom role','Vai trò tùy chỉnh');
  }
  function agentPersona(name,role){
    const lower=String(name||'').toLowerCase();
    if(lower.includes('sora')||role==='builder')return 'sora';
    if(lower.includes('shiro')||role==='steward'||role==='observer')return 'shiro';
    return 'default';
  }
  function agentAvatar(name,role,status,e){
    const persona=agentPersona(name,role);
    const revoked=status==='revoked';
    if(persona==='sora'){
      const px=revoked?'sora_px_neutral':status==='pending'?'sora_px_manic':status==='rejected'||status==='failed'?'sora_px_panic':'sora_px_happy';
      return `<span class="ss-dash-avatar is-sora${revoked?' is-revoked':''}" aria-hidden="true"><img src="assets/characters/pixel/sora/${px}.png" alt="" width="48" height="48" loading="lazy" decoding="async"></span>`;
    }
    if(persona==='shiro'){
      const px=revoked?'shiro_px_tired':status==='pending'?'shiro_px_neutral':status==='rejected'||status==='failed'?'shiro_px_tired':'shiro_px_smug';
      return `<span class="ss-dash-avatar is-shiro${revoked?' is-revoked':''}" aria-hidden="true"><img src="assets/characters/pixel/shiro/${px}.png" alt="" width="48" height="48" loading="lazy" decoding="async"></span>`;
    }
    const initials=Array.from(String(name||'AI').replace(/[^a-zA-Z0-9]/g,'')).slice(0,2).join('').toUpperCase()||'AI';
    return `<span class="ss-dash-avatar is-fallback${revoked?' is-revoked':''}" aria-hidden="true">${e(initials)}</span>`;
  }
  function renderStoryboardBody(item,t,e){
    if(item.tool==='stage_event_scene' && item.arguments && Array.isArray(item.arguments.beats)){
      const bp=item.arguments;
      const mods=Array.isArray(bp.modNamespaces)?bp.modNamespaces:[];
      const summons=bp.beats.filter(b=>/^summon\b/i.test(String(b.command||''))).length;
      const beatsHtml=bp.beats.slice(0,8).map(b=>`<div class="ss-storyboard-beat"><span class="mono ss-beat-time">${Number(b.atSec)||0}s</span><div class="ss-beat-detail">${b.caption?`<strong>${e(b.caption)}</strong>`:''}<code>/${e(b.command)}</code></div></div>`).join('');
      const more=bp.beats.length>8?`<small class="mono">+${bp.beats.length-8} ${t('more beats','nhịp khác')}</small>`:'';
      return `<div class="ss-storyboard-card"><div class="ss-storyboard-head"><strong>${e(bp.title||'Event Scene')}</strong><div class="dash-server-badges"><span class="badge">${e(String(bp.theme||'custom').toUpperCase())}</span><span class="badge">${Number(bp.durationSec)||0}s · ${bp.beats.length} ${t('beats','nhịp')}</span>${summons?`<span class="badge">${summons} ${t('summons','triệu hồi')}</span>`:''}${bp.guardMobGriefing?`<span class="badge online">${t('mobGriefing Guard ON','Khóa phá block: BẬT')}</span>`:''}${mods.map(mod=>`<span class="badge">mod:${e(mod)}</span>`).join('')}</div></div><div class="ss-storyboard-beats">${beatsHtml}${more}</div><small>${t('Runs locally on Host Connector after approval (0 AI tokens during playback).','Chạy cục bộ trên Host Connector sau khi duyệt (0 token AI trong lúc diễn).')}</small></div>`;
    }
    if(item.tool==='rollback_scene' && item.arguments){
      return `<div class="ss-storyboard-card is-rollback"><strong>${t('Emergency Scene Rollback','Dừng & Hoàn tác Sự kiện')}</strong><p class="mono">sceneId: ${e(item.arguments.sceneId||'-')}${item.arguments.reason?' · '+e(item.arguments.reason):''}</p></div>`;
    }
    if(item.tool==='stage_schematic' && item.arguments && Array.isArray(item.arguments.size)){
      const bp=item.arguments;
      const mods=[...new Set(Object.values(bp.palette||{}).map(v=>String(v||'').split(':')[0]).filter(ns=>ns && ns!=='minecraft'))];
      return `<div class="ss-storyboard-card ss-hanko-schematic" data-hanko-schematic="${e(item.id)}"><div class="ss-hanko-schematic-row"><canvas class="ss-hanko-mini-canvas" width="220" height="150" data-hanko-canvas="${e(item.id)}" aria-label="${e(bp.title||'Schematic 3D preview')}"></canvas><div class="ss-hanko-schematic-meta"><strong>${e(bp.title||'Schematic')}</strong><div class="dash-server-badges"><span class="badge">${bp.size[0]}×${bp.size[1]}×${bp.size[2]}</span><span class="badge">${Array.isArray(bp.ops)?bp.ops.length:0} ${t('ops','khối lệnh')}</span>${mods.map(mod=>`<span class="badge">mod:${e(mod)}</span>`).join('')}</div><small>${t('Approving writes real .schem, .litematic and .nbt files into the server schematic folders.','Duyệt sẽ ghi file thật .schem, .litematic và .nbt vào thư mục schematics của máy chủ.')}</small></div></div></div>`;
    }
    const preview=item.tool==='run_command' && item.arguments?.command?'/'+item.arguments.command:JSON.stringify(item.arguments,null,2);
    return `<pre>${e(preview)}</pre>`;
  }
  function permissions(m,api){
    const t=api.t,e=api.escape,policy=m.detail?.policies,autoOn=isAutoApprove(m.selected),tiers=Array.isArray(m.detail?.commandTiers)?m.detail.commandTiers:[];
    const caps=m.detail?.snapshot?.serverCapabilities;
    const allowedMods=Array.isArray(policy?.allowedMods)?policy.allowedMods:[];
    const installedMods=Array.isArray(caps?.installedMods)?caps.installedMods:[];
    const curatedMap=new Map((Array.isArray(caps?.curatedProps)?caps.curatedProps:[]).map(p=>[p.namespace,p]));
    const allModSlugs=[...new Set([...installedMods,...allowedMods])].sort();
    const tierSummary=`<div class="mcp-tool"><div><strong>${t('Host command tiers','Tầng lệnh mở trên Host Connector')}</strong><small>${t('Configured locally in settings.json (allowedCommandTiers). Dangerous commands like stop, op and execute stay permanently sealed.','Cấu hình cục bộ trong settings.json (allowedCommandTiers). Các lệnh nguy hiểm như stop, op, execute luôn bị niêm phong vĩnh viễn.')}</small></div><div class="dash-server-badges">${[['world','WORLD'],['moderation','MODERATION'],['operator','OPERATOR']].map(([k,label])=>`<span class="badge ${tiers.includes(k)?'online':''}">${label}${tiers.includes(k)?' ✓':''}</span>`).join('')}</div></div>`;
    const modSection=allModSlugs.length?`<div class="field ss-mod-allowlist-field"><label>${t('Allowed Mod Namespaces (Showrunner & Schematics)','Namespace Mod được phép (Showrunner & Schematics)')}</label><div class="ss-mod-allowlist">${allModSlugs.map(slug=>{const prop=curatedMap.get(slug);const on=allowedMods.includes(slug);return `<label class="ss-mod-chip${on?' is-on':''}"><input type="checkbox" name="allowedMods" value="${e(slug)}" ${on?'checked':''} ${m.busy?'disabled':''}><span><code>${e(slug)}</code>${prop?.griefWarning?` <small class="ss-mod-warn">${t('Boss grief guard','Cảnh báo phá block')}</small>`:''}</span></label>`;}).join('')}</div><small>${t('Loader detected','Nền tảng phát hiện')}: <code>${e(caps?.loader||'vanilla')}</code>${caps?.mcVersion?` (${e(caps.mcVersion)})`:''}</small></div>`:'';
    const policyFields=[['messages','Send messages','Gửi thông báo'],['commands','World, Showrunner & Schematic commands (save_world, run_command, stage_event_scene, rollback_scene, stage_schematic)','Lệnh thế giới, Showrunner & Schematic (save_world, run_command, stage_event_scene, rollback_scene, stage_schematic)'],...(policy?.rules?.moderate!==undefined?[['moderate','Moderation commands (kick, ban, whitelist)','Lệnh kiểm duyệt (kick, ban, whitelist)']]:[])];
    const controls=policy?.rules && admin(m)?`<form class="live-policy-form" data-live-form="policies"><h2>${t('Changes that require approval','Thay đổi cần phê duyệt')}</h2>${policyFields.map(([group,en,vi])=>`<div class="field"><label for="live-policy-${group}">${t(en,vi)}</label><select class="input" id="live-policy-${group}" name="${group}" ${m.busy?'disabled':''}>${[['block','Blocked','Bị chặn'],['approval','Approval required','Cần phê duyệt']].map(([value,en,vi])=>`<option value="${value}" ${policy.rules[group]===value?'selected':''}>${t(en,vi)}</option>`).join('')}</select></div>`).join('')}${modSection}<button class="button secondary" ${m.busy?'disabled':''}>${t('Save policy','Lưu chính sách')}</button><p>${t('The host must enable approved writes. Your Agent also needs separate OAuth write consent. Changing a policy invalidates earlier approvals.','Host cần bật thao tác có phê duyệt. Agent cũng cần được cấp thêm quyền ghi qua OAuth. Đổi chính sách làm mất hiệu lực phê duyệt cũ.')}</p></form>`:'';
    const autoCard=admin(m)&&m.selected?`<div class="live-auto-approve${autoOn?' is-active':''}"><div class="live-auto-approve-body"><div class="live-auto-approve-head"><h2>${t('Auto-Approve Mode (Live Session)','Chế độ Tự động Duyệt (Phiên trực tiếp)')}</h2><span class="badge ${autoOn?'online':''}">${autoOn?t('Active · Auto-approval','Đang bật · Tự động duyệt'):t('Off · Manual review','Đang tắt · Duyệt thủ công')}</span></div><p>${t('Keep this Sune tab open while playing: every request still passes through Sune Cloud with full audit logging, and pending operations for this server are approved automatically without leaving Minecraft.','Giữ tab Sune Web này mở khi đang trong game: mọi lệnh vẫn đi qua Sune Cloud và ghi nhật ký đầy đủ, đồng thời các yêu cầu chờ duyệt của máy chủ này sẽ được duyệt tự động ngay lập tức mà không cần thoát game.')}</p></div><div class="live-auto-approve-actions">${button(api,autoOn?t('Disable Auto-Approve','Tắt Tự động Duyệt'):t('Enable Auto-Approve','Bật Tự động Duyệt'),'toggle-auto-approve',m.busy?'disabled':'',autoOn?'secondary':'primary')}</div></div>`:'';
    const activeGrants=m.grants.filter(grant=>m.instances.some(instance=>instance.id===grant.instanceId && instance.serverId===m.selected));
    const grantCards=activeGrants.map(grant=>{
      const rKey=grantRoleKey(grant),revoked=grant.state==='revoked',label=grant.agentName||grant.clientId;
      const persona=agentPersona(label,grant.role||rKey);
      const roleForm=admin(m)&&!revoked?`<form class="live-grant-form" data-live-form="update-grant" data-grant="${e(grant.id)}"><div class="field"><label for="live-grant-name-${e(grant.id)}">${t('Agent label','Tên hiển thị Agent')}</label><input class="input" id="live-grant-name-${e(grant.id)}" name="agentName" maxlength="48" value="${e(grant.agentName||'')}" placeholder="${t('e.g. Sora or Shiro','VD: Sora hoặc Shiro')}" ${m.busy?'disabled':''}></div><div class="field"><label for="live-grant-role-${e(grant.id)}">${t('Role scope','Vai trò được phép')}</label><select class="input" id="live-grant-role-${e(grant.id)}" name="role" ${m.busy?'disabled':''}>${rolePresets.map(([key,en,vi])=>`<option value="${key}" ${rKey===key?'selected':''}>${t(en,vi)}</option>`).join('')}</select></div><button type="submit" class="button secondary" ${m.busy?'disabled':''}>${t('Save role','Lưu vai trò')}</button></form>`:'';
      return `<article class="live-grant-card is-${persona}${revoked?' is-revoked':''}"><div class="live-grant-head"><div class="live-grant-identity">${agentAvatar(label,grant.role||rKey,revoked?'revoked':'active',e)}<div><strong>${e(label)}</strong> <span class="badge ${revoked?'dash-badge-revoked':'online'}">${revoked?t('Revoked (401)','Đã thu hồi (401)'):roleLabel(grant.role||rKey,t)}</span><small class="mono">${e(grant.clientId)} · ${e((grant.scopes||['mcp:read']).join(', '))} · ${t('Expires','Hết hạn')}: ${e(new Date(grant.expiresAt).toLocaleString())}</small></div></div>${button(api,t('Revoke','Thu hồi'),'revoke-grant','data-grant="'+e(grant.id)+'" '+(m.busy||!admin(m)||revoked?'disabled':''))}</div>${roleForm}</article>`;
    }).join('');
    return `<section class="live-permissions">${tierSummary}${policy?policy.effectiveTools.map(tool=>`<div class="mcp-tool"><code>${e(tool.tool)}</code><span class="badge">${e(tool.supported?tool.mode:tool.reason)}</span></div>`).join(''):`<p>${t('Policy is unavailable.','Chưa có chính sách.')}</p>`}${controls}${autoCard}</section>${operations(m,api)}<section class="live-permissions"><h2>${t('Agent access & roles','Quyền & vai trò từng Agent')}</h2><p class="dash-description">${t('Assign separate roles per OAuth grant (for example Shiro as Steward and Sora as Builder). Revoking one agent returns HTTP 401 immediately without interrupting other agents or Minecraft.','Phân vai riêng cho từng OAuth grant (ví dụ Shiro là Quản gia, Sora là Xây dựng). Thu hồi một Agent trả HTTP 401 tức thì mà không làm gián đoạn Agent khác hay máy chủ Minecraft.')}</p>${grantCards||`<p>${t('No Agent grants to display.','Chưa có quyền Agent để hiển thị.')}</p>`}</section>`;
  }
  function operations(m,api){
    const t=api.t,e=api.escape;
    const labels={pending:['Awaiting approval','Chờ phê duyệt'],approved:['Approved, awaiting host','Đã duyệt, chờ host'],rejected:['Rejected','Đã từ chối'],canceled:['Canceled','Đã hủy'],executing:['Executing','Đang thực thi'],succeeded:['Confirmed','Đã xác nhận'],failed:['Failed','Thất bại'],unknown:['Outcome unknown','Chưa xác định kết quả'],expired:['Expired','Hết hạn']};
    return `<section><h2>${t('Operations','Thao tác')}</h2>${m.detail?.operationsError?`<p role="alert">${errorText(api,m.detail.operationsError)}</p>`:(m.detail?.operations?.items||[]).map(item=>{
      const tier=item.tool==='run_command'?commandTier(item.arguments?.command):null;
      const actor=item.actorLabel||item.clientId;
      const persona=agentPersona(actor,null);
      return `<article class="live-operation is-${persona}${item.state==='pending'?' is-pending':''}"><div class="dash-section-heading"><div class="live-operation-head-left">${agentAvatar(actor,null,item.state,e)}<h3><code>${e(item.tool)}</code> <span class="badge live-actor-badge is-${persona}">${t('Agent','Agent')}: ${e(actor)}</span>${tier?` <span class="badge">${t(tier.en,tier.vi)}</span>`:''}</h3></div>${item.state==='pending'?`<span class="hanko-seal"><span class="hanko-kanji">承認</span><span>${t(...labels.pending)}</span></span>`:`<span class="badge ${item.state==='succeeded'?'online':item.state==='failed'?'error':''}">${t(...(labels[item.state]||labels.unknown))}</span>`}</div><p>${e(current(m)?.name)} · ${t('Client ID','Mã client')}: <code>${e(item.clientId)}</code></p>${renderStoryboardBody(item,t,e)}<small>${t('Policy revision','Phiên bản chính sách')}: ${item.policyRevision} · ${t('Binding','Liên kết')}: ${item.bindingVersion} · ${t('Expires','Hết hạn')}: ${e(new Date(item.expiresAt).toLocaleString())}</small>${item.resultCode?`<p><code>${e(item.resultCode)}</code></p>`:''}${item.state==='unknown'?`<p>${t('The host may have applied this action. Check Minecraft before creating another request.','Host có thể đã thực hiện thao tác. Kiểm tra Minecraft trước khi tạo yêu cầu khác.')}</p>`:''}${item.state==='pending' && admin(m)?`<div class="product-action-row">${['approve','reject'].map(decision=>button(api,decision==='approve'?t('Approve this request','Duyệt yêu cầu này'):t('Reject','Từ chối'),decision+'-operation',`data-operation="${e(item.id)}" data-revision="${item.revision}" data-payload-hash="${e(item.payloadHash)}" ${m.busy||Date.parse(item.expiresAt)<=Date.now()?'disabled':''}`,decision==='approve'?'primary':'secondary')).join('')}</div>`:''}</article>`;
    }).join('')||`<p>${t('No operations yet.','Chưa có thao tác.')}</p>`}</section>`;
  }
  function content(m,state,api){
    const t=api.t,e=api.escape,route=state.route.split('/')[2],blocked=gate(m,api);if(blocked)return blocked;
    if(route==='servers'){
      const cards=m.servers.map(server=>{
        const conn=m.connections.find(item=>item.id===server.connectionId),inst=m.instances.find(item=>item.serverId===server.id && item.state!=='revoked');
        const revoked=conn?.state==='revoked',isSelected=server.id===m.selected;
        return `<article class="dash-server-card${isSelected?' is-selected':''}${revoked?' is-revoked':''}"><div class="dash-server-symbol">${api.icon('server',26)}</div><div class="dash-server-card-body"><div class="dash-server-card-head"><h2>${e(server.name)}</h2><div class="dash-server-badges">${isSelected?`<span class="badge online">${t('Selected','Đang chọn')}</span>`:''}${revoked?`<span class="badge dash-badge-revoked">${t('Host revoked','Kết nối đã thu hồi')}</span>`:conn?.state==='ready'?`<span class="badge online">${t('Connected','Đã kết nối')}</span>`:conn?.state?`<span class="badge">${e(conn.state)}</span>`:''}${inst?`<span class="badge">MCP: ${e(inst.state)}</span>`:''}</div></div><p class="mono dash-server-meta">${e(server.hostType)}${revoked?' · '+t('Disconnected permanently. Connect a new host to replace it.','Đã ngắt kết nối vĩnh viễn. Tạo kết nối mới để thay thế.'):''}</p></div><div class="dash-server-card-actions">${button(api,isSelected?t('Open overview','Xem tổng quan'):t('Open server','Mở máy chủ'),'select-server','data-server="'+e(server.id)+'"',isSelected?'primary':'secondary')}${button(api,revoked?t('Host connection revoked','Đã thu hồi kết nối'):t('Revoke host connection','Thu hồi kết nối host'),'revoke-connection','data-server="'+e(server.id)+'" '+(m.busy||m.pending||!admin(m)||revoked?'disabled':''))}${inst&&admin(m)?button(api,t('Revoke MCP instance','Thu hồi MCP instance'),'revoke-server-instance','data-instance="'+e(inst.id)+'" '+(m.busy||m.pending?'disabled':'')):''}</div></article>`;
      }).join('');
      return `<div class="dash-server-grid">${cards||`<p class="dash-empty">${t('No Minecraft hosts connected yet.','Chưa có host Minecraft được kết nối.')}</p>`}</div><div class="dash-server-footer-actions"><a class="button primary" href="#/connect">${api.icon('plus',16)}${t('Connect a host','Kết nối host')}</a></div>`;
    }
    if(route==='settings')return `<section><h2>${e(workspace(m)?.name)}</h2><p>${t('Your role','Vai trò của bạn')}: ${e(workspace(m)?.role)}</p><a class="button secondary" href="#/signin">${t('Account and sign out','Tài khoản và đăng xuất')}</a></section>`;
    if(route==='schematics' && window.SuneSchematicStudio)return window.SuneSchematicStudio.renderStudio(api,{isDemo:false});
    if(!current(m))return `<p>${t('Connect a Minecraft host to begin.','Kết nối host Minecraft để bắt đầu.')}</p><a class="button primary" href="#/connect">${t('Add a connection','Thêm kết nối')}</a>`;
    if(['overview','status'].includes(route))return metrics(m,api)+(route==='overview'?players(m,api):'');
    if(route==='players')return players(m,api);
    if(route==='console')return liveConsole(m,api);
    if(route==='mcp')return mcp(m,api);
    if(route==='permissions')return permissions(m,api);
    if(route==='logs' && admin(m))return operations(m,api);
    return `<p class="dash-empty">${t('This connector does not support this feature yet.','Connector này chưa hỗ trợ tính năng này.')}</p>`;
  }
  function render(state,api,routes){
    const m=model(state),t=api.t,e=api.escape,i=api.icon,route=state.route.split('/')[2]||'overview',nav=routes.find(item=>item[0]===route)||routes[0],session=window.SuneSession.view(),autoOn=admin(m)&&isAutoApprove(m.selected);
    return `<div class="dashboard-page ${m.sidebar?'dash-mobile-open':''}" data-dash-shell="live"><aside class="dash-sidebar"><a class="dash-brand" href="#/"><span class="dash-mark">${api.mark}</span>sune<span>${t('MCP FOR MINECRAFT','MCP CHO MINECRAFT')}</span></a><div class="dash-workspace"><label for="live-workspace">${t('Workspace','Không gian làm việc')}</label><select class="input" id="live-workspace" data-live-workspace aria-label="${t('Workspace','Không gian làm việc')}" ${m.pending||m.busy?'disabled':''}>${m.workspaces.map(item=>`<option value="${e(item.id)}" ${item.id===m.workspaceId?'selected':''}>${e(item.name)}</option>`).join('')||'<option>-</option>'}</select></div><nav class="dash-navigation" aria-label="${t('Dashboard navigation','Điều hướng quản trị')}">${renderLiveNav(routes,route,t,i)}</nav><div class="dash-sidebar-bottom"><a href="#/connect">${i('plus',16)}${t('Add a connection','Thêm kết nối')}</a><a class="dash-account" href="#/signin"><span class="dash-avatar">${i('discord',18)}</span><div>${e(session.user?.displayName||t('Sign in','Đăng nhập'))}<small>${t('Discord account','Tài khoản Discord')}</small></div></a><a href="#/">${i('external',15)}${t('View website','Xem website')}</a></div></aside><button class="dash-sidebar-backdrop" data-live-action="menu" aria-label="${t('Close navigation','Đóng điều hướng')}"></button><div class="dash-app"><header class="dash-topbar">${button(api,i(m.sidebar?'x':'menu'),'menu','aria-expanded="'+m.sidebar+'" aria-label="'+t('Navigation','Điều hướng')+'"','ghost dash-menu-button')}<div class="dash-server-select"><span>${i('server')}</span><select data-live-server aria-label="${t('Selected server','Máy chủ đã chọn')}" ${m.busy?'disabled':''}>${m.servers.map(server=>{const revoked=m.connections.find(c=>c.id===server.connectionId)?.state==='revoked';return `<option value="${e(server.id)}" ${server.id===m.selected?'selected':''}>${e(server.name)}${revoked?' ('+t('revoked','đã thu hồi')+')':''}</option>`;}).join('')||'<option>-</option>'}</select>${i('chevron',14)}</div><span class="badge">${freshness(api,m.detail?.snapshot)}</span><div class="dash-hud-telemetry" data-live-telemetry aria-hidden="true">${current(m)?`<span><strong>${e((current(m).hostType||'rcon').toUpperCase())}</strong></span><span class="dash-hud-sep">·</span><span>${e(m.detail?.snapshot?.connectionState||t('Standby','Chờ kết nối'))}</span>`:`<span>${e(workspace(m)?.role||'member')}</span>`}</div><div class="dash-topbar-controls">${button(api,i(state.theme==='dark'?'moon':'sun'),'theme','aria-label="'+t('Change theme','Đổi giao diện')+'"','ghost')}${button(api,state.lang.toUpperCase(),'language','aria-label="'+t('Switch language','Đổi ngôn ngữ')+'"','ghost dash-lang')}</div></header><main class="dash-content" id="main-content" tabindex="-1"><div class="dash-view-heading"><div><div class="eyebrow">${e(workspace(m)?.name||'SUNE')} / ${e(current(m)?.name||t('Workspace','Không gian làm việc'))}</div><h1>${t(nav[2],nav[3])}</h1></div><div class="dash-heading-actions">${autoOn?`<span class="badge online dash-auto-badge">${t('Auto-Approve ON','Tự động duyệt: BẬT')}</span>`:''}${m.pending && m.loaded?`<span class="dash-refresh-status" role="status">${t('Refreshing…','Đang làm mới…')}</span>`:''}${button(api,t('Refresh','Làm mới'),'refresh',m.pending||m.busy?'disabled':'')}</div></div>${m.error?`<p class="dash-live-alert" role="alert">${errorText(api,m.error)}</p>`:''}${content(m,state,api)}<footer class="dash-demo-foot"><span>◇ Sune</span><span>${t('Your Minecraft workspace','Không gian Minecraft của bạn')}</span></footer></main></div></div>`;
  }
  function renderConnect(state,api){
    const m=model(state),c=m.connect,t=api.t,e=api.escape,gated=gate(m,api),busy=m.busy||m.pending||!admin(m);
    const code=admin(m) && c.enrollment?.code && Date.parse(c.enrollment.expiresAt)>Date.now()?c.enrollment.code:null;
    const download=`<p><a class="button secondary" href="assets/connector/sune-connector.mjs" download>${t('Download Node.js connector','Tải connector Node.js')}</a></p>`;
    const recovery=`<div class="field"><label for="live-connection-draft">${t('Resume an unregistered connection','Tiếp tục kết nối chưa đăng ký')}</label><select class="input" id="live-connection-draft" data-live-draft ${busy?'disabled':''}><option value="">${t('New connection','Kết nối mới')}</option>${m.connections.filter(item=>item.mode==='connector' && item.state!=='revoked' && !m.servers.some(server=>server.connectionId===item.id)).map(item=>`<option value="${e(item.id)}" ${item.id===c.draft?.id?'selected':''}>${e(item.id)} · ${e(item.state)}</option>`).join('')}</select></div>`;
    const sampleConfig={origin:location.origin,rconHost:'127.0.0.1',rconPort:25575,rconPassword:'YOUR_PRIVATE_RCON_PASSWORD',enrollmentCode:code,collectDiagnostics:true,logFilePath:'./logs/latest.log',pluginsDir:'./plugins',allowApprovedWrites:true,allowedCommandTiers:['world'],inGameFeedback:true};
    const content=`<div class="wrap connect-container"><div class="connect-intro"><div class="eyebrow">SUNE / ${t('CONNECT','KẾT NỐI')}</div><h1>${t('Connect your Minecraft host.','Kết nối host Minecraft của bạn.')}</h1><p>${t('Run a Sune connector next to Minecraft. Your RCON password stays on the host.','Chạy connector Sune cạnh Minecraft. Mật khẩu RCON ở lại host của bạn.')}</p></div><div class="connect-flow">${m.error?`<p class="connect-error" role="alert">${errorText(api,m.error)}</p>`:''}${gated||`${download}${recovery}<label for="connect-workspace">${t('Workspace','Không gian làm việc')}</label><select class="input" id="connect-workspace" data-live-workspace ${busy?'disabled':''}>${m.workspaces.map(item=>`<option value="${e(item.id)}" ${item.id===m.workspaceId?'selected':''}>${e(item.name)}</option>`).join('')}</select>${!admin(m)?`<p>${t('An owner or administrator must enroll a host.','Owner hoặc admin mới có quyền đăng ký host.')}</p>`:''}<form data-live-form="connection"><div class="field"><label for="live-server-name">${t('Server name','Tên máy chủ')}</label><input class="input" id="live-server-name" name="name" value="${e(c.name)}" maxlength="48" required ${c.serverId?'readonly':''}></div>${button(api,t('Create connector draft','Tạo bản nháp connector'),'draft',busy||c.draft?'disabled':'','primary')}</form>${c.draft?`<p>${t('Connection','Kết nối')}: <code>${e(c.draft.id)}</code></p><div class="product-action-row">${button(api,t('Issue enrollment code','Cấp mã đăng ký'),'enroll',busy?'disabled':'')}${button(api,t('Check connector','Kiểm tra connector'),'check',busy?'disabled':'')}${c.check?.state==='succeeded'?button(api,t('Register server','Đăng ký máy chủ'),'register',busy||c.serverId?'disabled':'','primary'):''}</div>${c.check?`<p role="status">${c.check.state==='succeeded'?t('Connector verified. Register this server.','Connector đã được xác minh. Hãy đăng ký máy chủ.'):errorText(api,c.check.errorCode)}</p>`:''}`:''}${code?`<div class="mcp-client-config"><label for="live-enrollment-code">${t('One-time enrollment code','Mã đăng ký một lần')}</label><input class="input mono" id="live-enrollment-code" value="${e(code)}" readonly>${button(api,t('Copy code','Sao chép mã'),'copy-enrollment')}<p>${t('Expires','Hết hạn')}: ${e(new Date(c.enrollment.expiresAt).toLocaleString())}</p><pre>${e(JSON.stringify(sampleConfig,null,2))}</pre><p>${t('Save settings privately on the host, then run:','Lưu settings riêng trên host rồi chạy:')}</p><code>node sune-connector.mjs .local/connector/settings.json</code></div>`:''}${c.serverId?`<a class="button primary" href="#/dashboard/mcp">${t('Open MCP setup','Mở thiết lập MCP')}</a>`:''}<p class="dash-description">${t('Supports 3-tier typed commands (world, moderation, operator) with SHA-256 Hanko approval. Dangerous commands like stop, op and execute stay permanently sealed.','Hỗ trợ 3 tầng lệnh có kiểm soát (world, moderation, operator) kèm dấu phê duyệt SHA-256 Hanko. Các lệnh nguy hiểm như stop, op, execute luôn bị niêm phong vĩnh viễn.')}</p>`}</div></div>`;
    return window.SunePublic.page(state,api,{active:'connect',className:'connect-page',content});
  }
  function bind(root,state,api){
    const m=model(state),route=state.route,shell=route==='/connect'?window.SunePublic.bind(root,state,api):null;let disposed=false,timer;
    if(!m.loaded && !m.pending && m.phase==='loading')void load(state,api);
    const schedulePoll=()=>{
      clearTimeout(timer);
      if(disposed || !m.loaded || route==='/connect')return;
      const autoOn=admin(m)&&isAutoApprove(m.selected);
      // Pause manual polling while the tab is hidden to protect Hyperdrive daily quota.
      if(document.hidden && !autoOn)return;
      const delay=autoOn?(document.hidden?8000:5000):30000;
      timer=setTimeout(async()=>{
        if(disposed)return;
        if(!m.busy && !m.pending){
          if(autoOn){
            if(!document.hidden && Date.now()-m.lastLoadedAt>=30000)await load(state,api);
            else await pollOperationsOnly(state,api);
          }else if(!document.hidden){
            await load(state,api);
          }
        }
        schedulePoll();
      },delay);
    };
    schedulePoll();
    const onVisibility=()=>{
      if(disposed)return;
      if(!document.hidden && m.loaded && route!=='/connect' && !m.busy && !m.pending && Date.now()-m.lastLoadedAt>=15000)void load(state,api);
      schedulePoll();
    };
    const select=serverId=>{if(m.busy || !m.servers.some(server=>server.id===serverId))return;m.controller?.abort();m.generation++;m.pending=false;m.selected=serverId;m.detail=null;m.profile=null;redraw(api);void load(state,api);};
    const change=event=>{
      if(event.target.matches('[data-live-server]'))select(event.target.value);
      if(event.target.matches('[data-live-workspace]') && !m.busy){m.controller?.abort();m.generation++;m.pending=false;m.workspaceId=event.target.value;m.selected=null;m.detail=null;m.servers=[];m.instances=[];m.grants=[];m.profile=null;m.connect={name:'',hostType:'rcon'};redraw(api);void load(state,api);}
      if(event.target.matches('[data-live-draft]') && !m.busy){const draft=m.connections.find(item=>item.id===event.target.value);m.connect={name:m.connect.name,hostType:'rcon',...(draft?{draft}:{})};redraw(api);}
    };
    async function run(action,element,form){
      if(m.busy||m.pending)return;m.busy=true;m.error=null;const generation=m.generation,wid=m.workspaceId,selected=m.selected,c=m.connect;
      const safe=promise=>promise.then(value=>{if(generation!==m.generation || wid!==m.workspaceId)throw new Error('SESSION_REQUIRED');return value;});
      const path=()=>base(m)+'/connections/'+id(c.draft.id);const instance=()=>m.instances.find(item=>item.serverId===selected && item.state!=='revoked');
      try{
        if(action==='workspace')await safe(mutation(m,'/api/v1/workspaces',{name:String(new FormData(form).get('name')).trim()}));
        if(action==='draft'){c.name=String(new FormData(form).get('name')).trim();c.draft=await safe(mutation(m,base(m)+'/connections',{hostType:c.hostType,mode:'connector'}));m.connections.push(c.draft);}
        if(action==='enroll'){c.draft=await safe(request(path()));const value=await safe(mutation(m,path()+'/enrollments',{},c.draft.revision));if(location.hash.split('?')[0]==='#/connect')c.enrollment=value;}
        if(action==='check'){c.draft=await safe(request(path()));c.check=await safe(mutation(m,path()+'/checks',{},c.draft.revision));c.draft=await safe(request(path()));c.enrollment=null;}
        if(action==='register'){const server=await safe(mutation(m,base(m)+'/servers',{name:c.name,connectionId:c.draft.id,checkId:c.check.id}));c.serverId=server.id;m.selected=server.id;}
        if(action==='create-instance'){const value=await safe(mutation(m,base(m)+'/mcp-instances',{serverId:selected}));m.instances.push(value);}
        if(['activate','suspend','revoke-instance'].includes(action)){const item=instance();const value=await safe(mutation(m,'/api/v1/mcp-instances/'+id(item.id),{state:{activate:'ready',suspend:'suspended','revoke-instance':'revoked'}[action]},item.revision,'PATCH'));Object.assign(item,value);m.profile=null;if(action==='revoke-instance')api.toast(api.t('MCP instance revoked.','Đã thu hồi MCP instance.'));}
        if(action==='revoke-server-instance'){const item=m.instances.find(v=>v.id===element.dataset.instance);if(item){const value=await safe(mutation(m,'/api/v1/mcp-instances/'+id(item.id),{state:'revoked'},item.revision,'PATCH'));Object.assign(item,value);if(m.profile?.instanceId===item.id)m.profile=null;api.toast(api.t('MCP instance revoked.','Đã thu hồi MCP instance.'));}}
        if(action==='profile'){const item=instance();m.profile={...await safe(request('/api/v1/mcp-instances/'+id(item.id)+'/client-config')),instanceId:item.id};}
        if(action==='update-grant'){const grant=m.grants.find(item=>item.id===form.dataset.grant);if(grant){const values=new FormData(form),rKey=String(values.get('role')||'full');const agentName=String(values.get('agentName')||'').trim()||null;const allowedTiers=roleTiers[rKey]||roleTiers.full;Object.assign(grant,await safe(mutation(m,base(m)+'/agent-grants/'+id(grant.id),{agentName,allowedTiers},grant.revision,'PATCH')));api.toast(api.t('Agent role saved.','Đã lưu vai trò Agent.'));}}
        if(action==='revoke-grant'){const grant=m.grants.find(item=>item.id===element.dataset.grant);Object.assign(grant,await safe(mutation(m,base(m)+'/agent-grants/'+id(grant.id)+'/revoke',{},grant.revision)));api.toast(api.t('Agent access revoked.','Đã thu hồi quyền Agent.'));}
        if(action==='revoke-connection'){const server=m.servers.find(item=>item.id===element.dataset.server),route=base(m)+'/connections/'+id(server.connectionId),connection=await safe(request(route));const updated=await safe(mutation(m,route+'/revoke',{},connection.revision));const localConn=m.connections.find(item=>item.id===server.connectionId);if(localConn)Object.assign(localConn,updated);m.profile=null;api.toast(api.t('Host connection revoked.','Đã thu hồi kết nối host.'));}
        if(action==='policies'){const values=new FormData(form);const payload={messages:values.get('messages'),commands:values.get('commands')};if(values.get('moderate'))payload.moderate=values.get('moderate');if(form.querySelector('input[name="allowedMods"]'))payload.allowedMods=values.getAll('allowedMods').map(String);await safe(mutation(m,base(m)+'/servers/'+id(selected)+'/policies',payload,m.detail.policies.revision,'PATCH'));api.toast(api.t('Policy saved.','Đã lưu chính sách.'));}
        if(action==='enable-auto-approve'){
          const rules=m.detail?.policies?.rules;
          if(rules && (rules.messages!=='approval' || rules.commands!=='approval')){
            await safe(mutation(m,base(m)+'/servers/'+id(selected)+'/policies',{messages:'approval',commands:'approval'},m.detail.policies.revision,'PATCH'));
          }
          setAutoApprove(selected,true);
          api.toast(api.t('Auto-Approve enabled for this server.','Đã bật Tự động Duyệt cho máy chủ này.'));
        }
        if(['approve-operation','reject-operation'].includes(action))await safe(mutation(m,base(m)+'/servers/'+id(selected)+'/operations/'+id(element.dataset.operation)+'/decision',{decision:action==='approve-operation'?'approve':'reject',payloadHash:element.dataset.payloadHash},Number(element.dataset.revision)));
      }catch(error){if(generation===m.generation)m.error=issue(error);}
      finally{if(generation===m.generation && wid===m.workspaceId){m.busy=false;redraw(api);if(!m.error && !['profile','enroll','draft','check'].includes(action))void load(state,api,true);}}
    }
    const click=event=>{
      if(event.target.closest('.dash-navigation a') && m.sidebar)m.sidebar=false;
      const element=event.target.closest('[data-live-action]');if(!element || element.disabled)return;const action=element.dataset.liveAction;
      if(action==='menu'){m.sidebar=!m.sidebar;redraw(api);return;}
      if(action==='theme'){api.setTheme(state.theme==='dark'?'light':'dark');return;}
      if(action==='language'){api.setLang(state.lang==='en'?'vi':'en');return;}
      if(action==='console-filter'){m.consoleFilter=element.dataset.filter||'ALL';redraw(api);return;}
      if(action==='refresh'){m.phase=m.loaded?'ready':'loading';void load(state,api,true);redraw(api);return;}
      if(action==='select-server'){select(element.dataset.server);api.navigate('/dashboard/overview');return;}
      if(action==='toggle-auto-approve'){
        const wid=m.workspaceId,selected=m.selected;if(!selected)return;
        if(isAutoApprove(selected)){setAutoApprove(selected,false);api.toast(api.t('Auto-Approve disabled. Manual review restored.','Đã tắt Tự động Duyệt. Đã quay lại duyệt thủ công.'));redraw(api);return;}
        api.confirm({title:api.t('Enable Auto-Approve for this server?','Bật Tự động Duyệt cho máy chủ này?'),body:api.t('While this Sune tab stays open, pending requests for this server will still be audited on Sune Cloud and approved automatically. Blocked write policies will also switch to Approval required.','Khi giữ tab Sune Web này mở, các yêu cầu chờ duyệt của máy chủ này vẫn được lưu nhật ký đầy đủ trên Sune Cloud và tự động duyệt ngay lập tức. Nếu chính sách đang để "Bị chặn", hệ thống sẽ tự chuyển sang "Cần phê duyệt".'),onConfirm:()=>{if(wid===m.workspaceId && selected===m.selected)void run('enable-auto-approve',element);}});
        return;
      }
      if(action.startsWith('copy-')){
        const item=m.instances.find(value=>value.serverId===m.selected && value.state!=='revoked');const enrollment=m.connect.enrollment;let text=action==='copy-endpoint'?item?.endpoint:action==='copy-profile'?JSON.stringify(m.profile?.configuration,null,2):enrollment && Date.parse(enrollment.expiresAt)>Date.now()?enrollment.code:null;
        const fallback=()=>{const input=root.querySelector(action==='copy-endpoint'?'#live-mcp-url':action==='copy-enrollment'?'#live-enrollment-code':'.mcp-client-config pre');input?.focus();if(input?.select)input.select();else if(input){const range=document.createRange();range.selectNodeContents(input);const selection=getSelection();selection.removeAllRanges();selection.addRange(range);}api.toast(api.t('Select and copy the text manually.','Chọn và sao chép nội dung thủ công.'),'info');};
        if(text){if(navigator.clipboard)navigator.clipboard.writeText(text).then(()=>api.toast(api.t('Copied.','Đã sao chép.'))).catch(fallback);else fallback();}return;
      }
      if(action==='draft')return; // Form submission owns its validation.
      if(['approve-operation','reject-operation'].includes(action)){
        const wid=m.workspaceId,selected=m.selected,item=m.detail?.operations?.items.find(value=>value.id===element.dataset.operation);if(!item)return;
        const actor=item.actorLabel||item.clientId;
        api.confirm({title:api.t(action==='approve-operation'?'Approve this exact action?':'Reject this request?',action==='approve-operation'?'Duyệt đúng thao tác này?':'Từ chối yêu cầu này?'),body:current(m)?.name+' · Agent: '+actor+' · '+item.tool+' · '+JSON.stringify(item.arguments),onConfirm:()=>{if(wid===m.workspaceId && selected===m.selected)void run(action,element);}});return;
      }
      if(['revoke-instance','revoke-server-instance','revoke-grant','revoke-connection'].includes(action)){const wid=m.workspaceId,selected=m.selected;api.confirm({title:api.t('Revoke access?','Thu hồi quyền?'),body:api.t('New requests using this access will be denied.','Yêu cầu mới dùng quyền này sẽ bị từ chối.'),onConfirm:()=>{if(wid===m.workspaceId && selected===m.selected)void run(action,element);}});return;}
      void run(action,element);
    };
    const submit=event=>{const form=event.target.closest('[data-live-form]');if(!form)return;event.preventDefault();if(!form.reportValidity())return;void run(form.dataset.liveForm==='connection'?'draft':form.dataset.liveForm,null,form);};
    const input=event=>{if(event.target.id==='live-server-name')m.connect.name=event.target.value;};
    const keydown=event=>{if(event.key==='Escape' && m.sidebar){m.sidebar=false;redraw(api);root.querySelector('.dash-menu-button')?.focus();}if(event.key==='Tab' && m.sidebar && matchMedia('(max-width:767px)').matches){const items=[...root.querySelectorAll('.dash-sidebar a,.dash-sidebar select')];if(event.shiftKey && document.activeElement===items[0]){event.preventDefault();items.at(-1).focus();}else if(!event.shiftKey && document.activeElement===items.at(-1)){event.preventDefault();items[0].focus();}}};
    if(m.sidebar && matchMedia('(max-width:767px)').matches)root.querySelector('.dash-navigation a.is-active')?.focus();
    const schematicCleanup=window.SuneSchematicStudio
      ? window.SuneSchematicStudio.bindStudio(root,api,{isDemo:false,redraw:()=>redraw(api)})
      : ()=>{};
    if(window.SuneSchematicEngine && window.SuneSchematicViewer && m.detail?.operations?.items){
      root.querySelectorAll('[data-hanko-canvas]').forEach(canvas=>{
        const op=m.detail.operations.items.find(item=>item.id===canvas.dataset.hankoCanvas);
        if(op && op.arguments && Array.isArray(op.arguments.size)){
          try{window.SuneSchematicViewer.renderMiniPreview(canvas,window.SuneSchematicEngine.compile(op.arguments));}catch(_){}
        }
      });
    }
    root.addEventListener('click',click);root.addEventListener('change',change);root.addEventListener('submit',submit);root.addEventListener('input',input);root.addEventListener('keydown',keydown);document.addEventListener('visibilitychange',onVisibility);
    return ()=>{disposed=true;clearTimeout(timer);shell?.();schematicCleanup();root.removeEventListener('click',click);root.removeEventListener('change',change);root.removeEventListener('submit',submit);root.removeEventListener('input',input);root.removeEventListener('keydown',keydown);document.removeEventListener('visibilitychange',onVisibility);if(location.hash.split('?')[0]!=='#/connect')m.connect.enrollment=null;};
  }
  window.addEventListener('sune:session-ended',()=>{const state=window.SunePreview?.state;if(state?.live){clear(state.live);state.live.phase='anonymous';redraw(window.SunePreview.api);}});
  window.SuneLive={render,renderConnect,bind};
}());
