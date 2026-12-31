(function () {
  'use strict';

  const defaults = {
    boreal: { id: 'boreal', name: 'Boreal Survival', online: true, maxPlayers: 50, tps: 19.9, mspt: 12.4, memoryUsed: 4.2, memoryTotal: 8, cpu: 34, ping: 42, uptime: '4d 12h', version: 'Paper 1.21.4', world: 'boreal', plugins: ['Spark', 'CoreProtect', 'LuckPerms', 'Vault'], players: [{ name: 'Frostbyte', role: 'Admin', session: '2h 14m', ping: 28 }, { name: 'Nova', role: 'Member', session: '46m', ping: 42 }, { name: 'RedstoneFox', role: 'Moderator', session: '1h 08m', ping: 35 }] },
    frostbound: { id: 'frostbound', name: 'Frostbound Creative', online: true, maxPlayers: 20, tps: 20, mspt: 7.8, memoryUsed: 1.3, memoryTotal: 4, cpu: 12, ping: 36, uptime: '1d 3h', version: 'Paper 1.21.4', world: 'frostbound', plugins: ['WorldEdit', 'LuckPerms'], players: [{ name: 'Kai', role: 'Member', session: '32m', ping: 36 }] },
    archive: { id: 'archive', name: 'Archive Test', online: false, maxPlayers: 10, tps: 0, mspt: null, memoryUsed: 0, memoryTotal: 2, cpu: 0, ping: null, uptime: '-', version: 'Paper 1.21.4', world: 'archive', plugins: [], players: [] }
  };

  const routes = [
    ['overview', 'activity', 'Overview', 'Tổng quan'],
    ['servers', 'server', 'Servers', 'Máy chủ'],
    ['players', 'users', 'Players', 'Người chơi'],
    ['console', 'terminal', 'Console', 'Bảng điều khiển'],
    ['schematics', 'eye', 'Schematics', 'Bản vẽ 3D'],
    ['mcp', 'globe', 'MCP Servers', 'MCP Servers'],
    ['permissions', 'shield', 'Permissions', 'Quyền truy cập'],
    ['automations', 'zap', 'Playbooks', 'Bộ lệnh AI'],
    ['logs', 'history', 'Logs', 'Nhật ký'],
    ['status', 'activity', 'Server Status', 'Tình trạng máy chủ'],
    ['settings', 'settings', 'Settings', 'Cài đặt']
  ];

  const navGroups = [
    { en: 'WORLD', vi: 'THẾ GIỚI', keys: ['overview', 'servers', 'players', 'console', 'schematics'] },
    { en: 'AI CONTROL', vi: 'ĐIỀU KHIỂN AI', keys: ['mcp', 'permissions', 'automations', 'logs'] },
    { en: 'SYSTEM', vi: 'HỆ THỐNG', keys: ['status', 'settings'] }
  ];

  function renderGroupedNav(routesList, activeRoute, t, i) {
    const byKey = new Map(routesList.map(r => [r[0], r]));
    return navGroups.map(group => {
      const items = group.keys.map(k => byKey.get(k)).filter(Boolean);
      return `<div class="dash-nav-group"><div class="dash-nav-group-label">${t(group.en, group.vi)}</div>${items.map(r => `<a href="#/dashboard/${r[0]}" class="${activeRoute === r[0] ? 'is-active' : ''}" ${activeRoute === r[0] ? 'aria-current="page"' : ''}>${i(r[1])}<span>${t(r[2], r[3])}</span></a>`).join('')}</div>`;
    }).join('');
  }

  function model(state) {
    if (!state.dashboard) {
      state.dashboard = {
        logs: {},
        playerOverrides: {},
        policies: { status: 'allow', players: 'allow', logs: 'allow', messages: 'approval', commands: 'approval', restart: 'approval', moderate: 'approval', stop: 'block', restore: 'block', delete: 'block' },
        autoApproveTier1: false,
        automation: true,
        search: '',
        menu: null,
        sidebar: false,
        addServer: false,
        addError: '',
        messages: {},
        filter: 'all',
        consoleFilter: 'all',
        prefillCmd: ''
      };
    }
    if (!state.dashboard.companion) {
      let hidden = false;
      try { hidden = localStorage.getItem('sune-companion-hidden') === 'true'; } catch (_) { /* Storage is optional in the preview. */ }
      state.dashboard.companion = { hidden, threads: {}, drafts: {}, errors: {} };
    }
    if (!state.dashboard.serverPolicies) state.dashboard.serverPolicies = {};
    if (state.pendingServerPolicies) { Object.assign(state.dashboard.serverPolicies, state.pendingServerPolicies); delete state.pendingServerPolicies; }
    return state.dashboard;
  }

  function policiesFor(state, id) {
    const m = model(state);
    return m.serverPolicies[id] || (m.serverPolicies[id] = Object.assign({}, m.policies));
  }

  function consumeQueryCommand(state) {
    const query = location.hash.split('?')[1] || '';
    const cmd = new URLSearchParams(query).get('cmd');
    if (cmd && state.dashboard?.lastAppliedQuery !== location.hash) {
      const m = model(state);
      m.prefillCmd = cmd.slice(0, 250);
      m.lastAppliedQuery = location.hash;
    }
  }

  function tierLabel(tier, t) {
    if (tier === 'world') return t('Tier 1 · World', 'Tầng 1 · Thế giới');
    if (tier === 'moderation') return t('Tier 2 · Moderation', 'Tầng 2 · Kiểm duyệt');
    if (tier === 'operator') return t('Tier 3 · Operator', 'Tầng 3 · Vận hành');
    return t('Sealed · 封印', 'Niêm phong · 封印');
  }

  function digestPreview(text) {
    let h = 2166136261;
    for (let idx = 0; idx < text.length; idx++) {
      h ^= text.charCodeAt(idx);
      h = Math.imul(h, 16777619) >>> 0;
    }
    return h.toString(16).padStart(8, '0') + '…';
  }

  function companionView(state, api, server) {
    const c = model(state).companion, t = api.t, e = api.escape, i = api.icon;
    if (c.hidden) return `<section class="dash-companion-hidden"><h2>${t('AI activity', 'Hoạt động AI')}</h2><p>${t('Sora & Shiro companion is hidden. Your tools and workflows stay available.', 'Đã ẩn trợ lý Sora & Shiro. Các công cụ và quy trình vẫn khả dụng.')}</p><button class="button ghost" data-dash-companion-toggle>${i('eye')}${t('Show companion', 'Hiện Sora & Shiro')}</button><a href="#/dashboard/permissions" class="dash-text-link">${t('Review MCP access', 'Xem quyền MCP')}</a></section>`;
    const thread = c.threads[server.id] || { intent: 'welcome', question: '' };
    const issue = c.errors[server.id];
    const mode = !server.online || issue ? 'sad' : thread.intent === 'backup' ? 'sleep' : 'idle';
    const isSora = mode === 'idle' && thread.intent === 'players';
    const charName = isSora ? 'Sora' : 'Shiro';
    const charRole = isSora ? 'Builder' : 'Steward';
    const asset = mode === 'sad'
      ? 'assets/characters/pixel/shiro/shiro_px_tired.png'
      : mode === 'sleep'
        ? 'assets/characters/pixel/shiro/shiro_px_neutral.png'
        : isSora
          ? 'assets/characters/pixel/sora/sora_px_happy.png'
          : 'assets/characters/pixel/shiro/shiro_px_smug.png';
    let reply = t('AI Eyes is active on this sample world. Ask for TPS/MSPT, online players, or try a 3-tier command in Console.', 'AI Eyes đang hoạt động trên thế giới mẫu. Hãy hỏi TPS/MSPT, người chơi trực tuyến hoặc thử lệnh 3 tầng trong Console.');
    if (thread.intent === 'health') reply = server.online ? t(`${server.name} is online. TPS ${server.tps}, MSPT ${server.mspt ?? '-'} ms, memory ${server.memoryUsed}/${server.memoryTotal} GB, plugins: ${(server.plugins || []).join(', ') || 'none'}.`, `${server.name} đang trực tuyến. TPS ${server.tps}, MSPT ${server.mspt ?? '-'} ms, bộ nhớ ${server.memoryUsed}/${server.memoryTotal} GB, plugin: ${(server.plugins || []).join(', ') || 'không có'}.`) : t(`${server.name} is offline. Check the host connection and Console before trying to start it.`, `${server.name} đang ngoại tuyến. Kiểm tra kết nối host và bảng điều khiển trước khi khởi động.`);
    if (thread.intent === 'players') reply = t(`${server.players.length} of ${server.maxPlayers} players online`, `${server.players.length} / ${server.maxPlayers} người chơi trực tuyến`) + (server.players.length ? ': ' + server.players.map(p => p.name).join(', ') + '.' : '.');
    if (thread.intent === 'backup') reply = t('Checklist prepared: notify online players, run save-all via Tier 1 World approval, and verify free disk space on your host. No backup was created.', 'Đã chuẩn bị danh sách: thông báo người chơi trực tuyến, chạy save-all qua duyệt Tầng 1 và kiểm tra dung lượng trống trên host. Chưa tạo bản sao lưu.');
    if (thread.intent === 'unsupported') reply = t('Demo replies cover health, players, and maintenance checklists. Use Console to test 3-tier commands and the permanent safety seal.', 'Bản demo trả lời tình trạng, người chơi và danh sách bảo trì. Vào Console để thử lệnh 3 tầng và rào chắn niêm phong.');
    if (thread.intent === 'welcome' && mode === 'sad') reply = !server.online ? t('This server is offline. Open Console to review its connection before maintenance.', 'Máy chủ đang ngoại tuyến. Mở bảng điều khiển để xem kết nối trước khi bảo trì.') : t('A sealed or console error was recorded. Review the Console log before making changes.', 'Đã ghi nhận cảnh báo hoặc lệnh bị chặn trên console. Xem nhật ký trước khi thao tác.');
    const evidence = !server.online ? t('Offline · check Console', 'Ngoại tuyến · kiểm tra bảng điều khiển') : issue ? t('Console notice · review output', 'Có thông báo console · xem kết quả') : thread.intent === 'backup' ? t('Checklist only · no backup started', 'Chỉ là danh sách · chưa bắt đầu sao lưu') : t(`${server.players.length} players online · 3-tier Hanko active`, `${server.players.length} người chơi · Hanko 3 tầng đang bật`);
    return `<section class="dash-companion is-${isSora ? 'sora' : 'shiro'}" data-companion-state="${mode}" aria-label="${t('Sora and Shiro demo companion', 'Trợ lý demo Sora và Shiro')}"><div class="dash-section-heading"><h2>${charName} <span>· ${charRole}</span></h2><div class="dash-companion-controls"><span class="badge">Demo</span><button class="button ghost" data-dash-companion-toggle aria-label="${t('Hide companion', 'Ẩn trợ lý')}">${i('x', 16)}</button></div></div><div class="dash-companion-voice"><img class="ss-dash-companion-img" src="${asset}" width="48" height="48" alt="" aria-hidden="true" decoding="async"><div>${thread.question ? `<p class="dash-companion-question">${e(thread.question)}</p>` : ''}<p class="dash-companion-reply" role="status">${e(reply)}</p><small>${e(server.name)} · ${t('Preset demo replies', 'Câu trả lời demo có sẵn')}</small></div></div><div class="dash-companion-prompts" aria-label="${t('Suggested questions', 'Câu hỏi gợi ý')}">${[['health', 'activity', 'Check AI Eyes', 'Đọc AI Eyes'], ['players', 'users', 'Online players', 'Người chơi trực tuyến'], ['backup', 'shield', 'Maintenance checklist', 'Danh sách bảo trì']].map(p => `<button class="button secondary" data-dash-companion-prompt="${p[0]}">${i(p[1], 15)}${t(p[2], p[3])}</button>`).join('')}</div><form class="dash-companion-form" data-dash-form="companion"><label class="dash-sr-only" for="dash-companion-input">${t('Ask about your sample server', 'Hỏi về máy chủ mẫu')}</label><input id="dash-companion-input" name="question" data-dash-companion-input value="${e(c.drafts[server.id] || '')}" maxlength="300" autocomplete="off" placeholder="${t('Ask about TPS, players, or maintenance…', 'Hỏi TPS, người chơi hoặc bảo trì…')}" required><button class="button primary" aria-label="${t('Send demo question', 'Gửi câu hỏi demo')}">${i('arrow', 17)}</button></form><div class="dash-companion-evidence">${i(mode === 'sad' ? 'activity' : 'shield', 14)}<span>${e(evidence)}</span>${mode === 'sad' ? `<a href="#/dashboard/console">${t('Open Console', 'Mở bảng điều khiển')}</a>` : `<a href="#/dashboard/permissions">${t('3-tier policy', 'Chính sách 3 tầng')}</a>`}</div>${issue && server.online ? `<button class="dash-companion-dismiss" data-dash-companion-dismiss>${t('Dismiss notice', 'Ẩn thông báo')}</button>` : ''}</section>`;
  }

  function current(state, api, selected) {
    let source = selected || api.server() || {};
    const id = source.id || state.selectedServerId || 'boreal';
    let fallback = defaults[id] || (String(source.name).includes('Frostbound') ? defaults.frostbound : String(source.name).includes('Archive') ? defaults.archive : defaults.boreal);
    const s = Object.assign({}, fallback, source);
    s.id = id;
    s.online = source.online !== undefined ? source.online : source.status ? source.status.toLowerCase() === 'online' : fallback.online;
    if (!Array.isArray(s.players)) s.players = fallback.players;
    if (!Array.isArray(s.plugins)) s.plugins = fallback.plugins || [];
    if (s.mspt === undefined) s.mspt = fallback.mspt;
    s.players = model(state).playerOverrides[id] || s.players;
    return s;
  }

  function allServers(state) {
    return state.data && state.data.servers && state.data.servers.length ? state.data.servers : Object.values(defaults);
  }

  function logs(state, server) {
    const m = model(state);
    if (!m.logs[server.id]) {
      m.logs[server.id] = server.online ? [
        { time: '14:31:52', type: 'INFO', text: `[AI Eyes] Frostbyte logged in from [redacted-ip] (${server.version})`, actor: 'AI Eyes' },
        { time: '14:32:01', type: 'INPUT', text: 'list', actor: 'antigravity-mcp' },
        { time: '14:32:01', type: 'INFO', text: `${server.players.length} of ${server.maxPlayers} players online: ${server.players.map(p => p.name).join(', ')}`, actor: 'Server' },
        { time: '14:32:06', type: 'WARNING', text: 'Can’t keep up! Running 2140ms behind (entity spike near chunk 14, -8)', actor: 'AI Eyes' },
        { time: '14:32:12', type: 'ERROR', text: '封印 SEALED · /fill 0 64 0 99 120 99 tnt rejected (570,000 blocks > 4,096 cap)', actor: 'Sune Gate' },
        { time: '14:32:16', type: 'SUCCESS', text: 'save-all · Saved the game · Actionbar feedback sent', actor: 'Hanko 承認' }
      ] : [];
    }
    return m.logs[server.id];
  }

  function pushLog(state, s, type, text, actor = 'Frostbyte') {
    logs(state, s).push({ time: new Date().toLocaleTimeString('en-GB', { hour12: false }), type, text, actor });
    if (type === 'ERROR') model(state).companion.errors[s.id] = true;
  }

  function render(state, api) {
    if (!api.demoMode()) return window.SuneLive.render(state, api, routes);
    consumeQueryCommand(state);
    const t = api.t, e = api.escape, i = api.icon, m = model(state), s = current(state, api);
    const account = window.SuneSession.view();
    const accountName = account.status === 'authenticated' ? e(account.user.displayName) : t('Sign in', 'Đăng nhập');
    const accountInitials = account.status === 'authenticated' ? e(Array.from(account.user.displayName).slice(0, 2).join('').toUpperCase()) : i('users', 18);
    const route = state.route.split('/')[2] || 'overview';
    const nav = routes.find(r => r[0] === route) || routes[0];
    const link = (name, text, cls = '') => `<a class="${cls}" href="#/dashboard/${name}">${text}</a>`;
    const btn = (label, action, cls = 'secondary', attrs = '') => `<button class="button ${cls}" data-dash-action="${action}" ${m.operation?.serverId === s.id && ['start', 'restart', 'health'].includes(action) ? 'disabled' : ''} ${attrs}>${label}</button>`;
    const status = `<span class="badge ${s.online ? 'online' : ''}">${t(s.online ? 'Online' : 'Offline', s.online ? 'Trực tuyến' : 'Ngoại tuyến')}</span>`;
    const head = (sub, action = '') => `<div class="dash-view-heading"><div><div class="eyebrow">${t('WORKSPACE', 'KHÔNG GIAN LÀM VIỆC')} / ${e(s.name)}</div><h1>${t(nav[2], nav[3])}</h1><p>${sub}</p></div><div class="dash-heading-actions">${action}</div></div>`;
    const metric = (label, value, note) => `<div class="dash-metric"><span>${label}</span><strong>${value}</strong><small>${note}</small></div>`;
    const stats = () => `<section class="dash-metrics" aria-label="${t('Server health', 'Tình trạng máy chủ')}">${metric(t('SERVER', 'MÁY CHỦ'), `<span class="dash-online-word ${!s.online ? 'is-offline' : ''}">${t(s.online ? 'Online' : 'Offline', s.online ? 'Trực tuyến' : 'Ngoại tuyến')}</span>`, e(s.version))}${metric('TPS / MSPT', s.online ? `${s.tps}<em> · ${s.mspt ?? '-'}ms</em>` : '-', s.plugins.length ? `${s.plugins.length} ${t('plugins', 'plugin')}` : t('AI Eyes sample', 'Mẫu AI Eyes'))}${metric(t('PLAYERS', 'NGƯỜI CHƠI'), `${s.players.length}<em> / ${s.maxPlayers}</em>`, t('Online now', 'Đang trực tuyến'))}${metric(t('MEMORY', 'BỘ NHỚ'), `${s.memoryUsed}<em> / ${s.memoryTotal} GB</em>`, `${Math.round(s.memoryUsed / s.memoryTotal * 1000) / 10}% ${t('used', 'đã dùng')}`)}${metric(t('UPTIME', 'THỜI GIAN CHẠY'), e(s.uptime), `CPU ${s.cpu}% · ${s.ping === null ? '-' : s.ping + ' ms'}`)}</section>`;

    const terminal = (full = false) => {
      const rawLogs = logs(state, s);
      const activeFilter = full ? m.consoleFilter : 'all';
      const filteredLogs = rawLogs.filter(l => {
        if (activeFilter === 'all') return true;
        if (activeFilter === 'commands') return l.type === 'INPUT' || l.type === 'SUCCESS';
        if (activeFilter === 'warn') return l.type === 'WARNING';
        if (activeFilter === 'error') return l.type === 'ERROR';
        return true;
      }).slice(full ? -80 : -8);
      const filterTabs = full ? `<div class="dash-console-filters" role="group" aria-label="${t('Filter console logs', 'Lọc dòng nhật ký console')}">${[['all', 'All', 'Tất cả'], ['commands', 'Commands', 'Lệnh'], ['warn', 'WARN', 'Cảnh báo'], ['error', 'ERROR / Sealed', 'Lỗi / Niêm phong']].map(([k, en, vi]) => `<button type="button" class="dash-console-filter-btn ${m.consoleFilter === k ? 'is-active' : ''}" data-dash-console-filter="${k}" aria-pressed="${m.consoleFilter === k}">${t(en, vi)}</button>`).join('')}</div>` : '';
      const prefillVal = full && m.prefillCmd ? e(m.prefillCmd) : '';
      return `<section class="dash-terminal ${full ? 'dash-terminal-full' : ''}" aria-label="${t('Live console', 'Bảng điều khiển trực tiếp')}"><div class="dash-terminal-head"><strong>${i('terminal')}${t('AI Eyes console', 'Console AI Eyes')}</strong><span class="dash-terminal-state">${t(s.online ? 'IP-scrubbed' : 'Offline', s.online ? 'Đã ẩn IP' : 'Ngoại tuyến')}</span>${full ? btn(t('Clear view', 'Xóa hiển thị'), 'clear-console', 'ghost') : link('console', i('external') + t('Open', 'Mở'))}</div>${filterTabs}<div class="dash-console-output" role="log" aria-label="${t('Command output', 'Kết quả lệnh')}">${filteredLogs.map(l => `<div class="dash-log-line"><time>${e(l.time)}</time><span class="dash-log-type dash-log-${l.type.toLowerCase()}">${e(l.type)}</span><span>${e(l.text)}</span></div>`).join('') || `<div class="dash-console-empty">${t(s.online ? 'No log entries match this filter.' : 'Server offline. Start it to use the console.', s.online ? 'Không có dòng log khớp bộ lọc này.' : 'Máy chủ ngoại tuyến. Khởi động để sử dụng bảng điều khiển.')}</div>`}</div><form class="dash-command-form" data-dash-form="command"><span aria-hidden="true">›</span><input class="dash-command-input" name="command" aria-label="${t('Console command', 'Lệnh máy chủ')}" autocomplete="off" value="${prefillVal}" placeholder="${t('Try /time set night, /kick Griefer01, or /fill 0 64 0 99 120 99 tnt…', 'Thử /time set night, /kick Griefer01 hoặc /fill 0 64 0 99 120 99 tnt…')}" ${!s.online ? 'disabled' : ''} required><button class="button" ${!s.online ? 'disabled' : ''}>${t('Send', 'Gửi')}</button></form><div class="dash-console-foot">${t('3-tier classifier + permanent 封印 seal active in demo.', 'Bộ phân loại 3 tầng + rào chắn 封印 đang hoạt động trong demo.')} <span>↑ ${t('History', 'Lịch sử')} · ↵ ${t('Send', 'Gửi')}</span></div></section>`;
    };

    const avatars = p => api.mcAvatar ? api.mcAvatar(p.name) : `<span class="dash-avatar" aria-hidden="true">${e(p.name.slice(0, 2).toUpperCase())}</span>`;
    const playersMini = () => `<section class="dash-players-mini"><div class="dash-section-heading"><h2>${t('Players online', 'Người chơi trực tuyến')}</h2><span class="badge online">${s.players.length} / ${s.maxPlayers}</span></div><p class="dash-description">${s.plugins.length ? `${t('Plugins detected:', 'Plugin đang chạy:')} ${e(s.plugins.join(', '))}` : t('Your community, right here.', 'Cộng đồng của bạn, ngay tại đây.')}</p>${s.players.map(p => `<div class="dash-player-mini-row">${avatars(p)}<div><strong>${e(p.name)}</strong><small>${e(p.session)} · ${p.ping} ms</small></div><span>${t(p.role, p.role === 'Admin' ? 'Quản trị' : p.role === 'Moderator' ? 'Điều phối' : 'Thành viên')}</span></div>`).join('') || `<p class="dash-empty">${t('No players online.', 'Không có người chơi trực tuyến.')}</p>`}${link('players', t('Manage players', 'Quản lý người chơi'), 'dash-text-link')}</section>`;

    let content = '';
    if (route === 'overview') {
      content = head(t('AI Eyes telemetry, 3-tier Hanko governance, and BYO-AI MCP.', 'Đọc AI Eyes, duyệt Hanko 3 tầng và kết nối BYO-AI MCP.'), btn(t(s.online ? 'Restart Server' : 'Start Server', s.online ? 'Khởi động lại' : 'Khởi động máy chủ'), s.online ? 'restart' : 'start') + btn(i('activity') + t('Run AI Eyes Check', 'Chạy kiểm tra AI Eyes'), 'health', 'primary')) +
        stats() +
        `<div class="dash-overview-main">${terminal()}${playersMini()}</div>` +
        `<div class="dash-overview-bottom">${companionView(state, api, s)}<section><div class="dash-section-heading"><h2>${t('AI Prompt Playbooks', 'Bộ Prompt mẫu cho AI')}</h2><span class="badge ${m.autoApproveTier1 ? 'online' : 'warning'}">${m.autoApproveTier1 ? t('Tier-1 Auto', 'Tự duyệt T1') : t('Hanko active', 'Hanko bật')}</span></div><strong>${t('Ready prompts for Antigravity, Claude, Codex & Cursor', 'Câu lệnh mẫu cho Antigravity, Claude, Codex & Cursor')}</strong><p class="dash-description">${t('Test TPS lag diagnosis, world weather events, single-target kicks, or the 4,096-block /fill safety cap right inside this demo.', 'Thử chẩn đoán tụt TPS, đổi thời tiết, kick từng người chơi hoặc rào chắn /fill 4.096 block ngay trong bản demo này.')}</p>${link('automations', t('Open Playbooks & Workflows', 'Mở bộ Prompt & Quy trình'), 'dash-text-link')}</section></div>`;
    }

    if (route === 'mcp') {
      content = head(t('Scoped OAuth 2.1 MCP endpoints for your Minecraft hosts.', 'Endpoint MCP OAuth 2.1 giới hạn quyền cho host Minecraft của bạn.'), link('servers', i('server') + t('Manage hosts', 'Quản lý host'), 'button secondary') + `<a class="button primary" href="#/connect">${i('plus')}${t('Add a connection', 'Thêm kết nối')}</a>`) + window.SuneMCP.render(state, api, s, policiesFor(state, s.id));
    }

    if (route === 'console') {
      const quickCmds = [
        ['/time set night', t('Tier 1 · Night sky', 'Tầng 1 · Trời đêm'), 'world'],
        ['/weather rain', t('Tier 1 · Rain storm', 'Tầng 1 · Gọi mưa'), 'world'],
        ['/kick Griefer01 Griefing', t('Tier 2 · Kick 1 player', 'Tầng 2 · Kick 1 người'), 'mod'],
        ['/fill 10 64 10 18 69 18 oak_planks hollow', t('Tier 3 · Safe 486 blocks', 'Tầng 3 · Xây 486 block'), 'op'],
        ['/fill 0 64 0 99 120 99 tnt', t('Sealed · 531k TNT', 'Niêm phong · 531k TNT'), 'sealed'],
        ['/stop', t('Sealed · /stop', 'Niêm phong · /stop'), 'sealed']
      ];
      content = head(t('Test the exact 3-tier classifier and 封印 safety barrier.', 'Thử trực tiếp bộ phân loại 3 tầng và rào chắn niêm phong 封印.'), btn(i('copy') + t('Copy output', 'Sao chép kết quả'), 'copy-console')) +
        `<div class="dash-console-layout">${terminal(true)}<aside class="dash-console-aside"><div class="eyebrow">${t('TRY 3-TIER GATE', 'THỬ RÀO CHẮN 3 TẦNG')}</div><h2>${t('Click any command to prefill.', 'Chọn lệnh để điền nhanh.')}</h2><p>${t('Allowed tiers prompt Hanko approval. Sealed commands are refused before RCON.', 'Lệnh trong 3 tầng sẽ hiện dấu duyệt Hanko. Lệnh niêm phong bị chặn trước RCON.')}</p><div class="dash-quick-cmds">${quickCmds.map(([cmd, label, tone]) => `<button type="button" class="dash-quick-cmd is-${tone}" data-dash-fill="${e(cmd)}"><span>${label}</span><code>${e(cmd)}</code></button>`).join('')}</div><div class="dash-divider"></div><h3>${t('Command history', 'Lịch sử lệnh')}</h3>${logs(state, s).filter(l => l.type === 'INPUT').slice(-5).reverse().map(l => `<button type="button" class="dash-history-command mono" data-dash-fill="${e(l.text)}">${e(l.text)}<small>${e(l.time)}</small></button>`).join('')}<div class="dash-divider"></div><div class="dash-note">${i('shield')}<p>${t('IP addresses in AI Eyes logs are scrubbed to [redacted-ip] before reaching your AI client.', 'Địa chỉ IP trong log AI Eyes được thay thành [redacted-ip] trước khi tới AI client.')}</p></div></aside></div>`;
    }

    if (route === 'status') {
      content = head(t('Know how your server is doing.', 'Biết máy chủ của bạn đang hoạt động ra sao.'), btn(i('refresh') + t('Refresh sample', 'Làm mới mẫu'), 'health')) + stats() + `<section class="dash-trend panel"><div class="dash-section-heading"><div><h2>${t('Tick performance', 'Hiệu suất tick')}</h2><p class="dash-description">${t('Sample history · Last 15 minutes', 'Lịch sử mẫu · 15 phút gần nhất')}</p></div><span class="badge ${s.online ? 'online' : ''}">${s.online ? s.tps + ' / 20 TPS' : t('Offline', 'Ngoại tuyến')}</span></div><div class="dash-chart"><div class="dash-chart-labels"><span>20</span><span>15</span><span>10</span></div><svg viewBox="0 0 1000 180" preserveAspectRatio="none" role="img" aria-label="${t('Sample tick performance chart', 'Biểu đồ hiệu suất tick mẫu')}"><path d="M0 25 H1000 M0 90 H1000 M0 155 H1000" class="dash-chart-grid"/><path d="M0 32 L40 28 L80 35 L120 31 L160 26 L200 35 L240 30 L280 29 L320 35 L360 33 L400 27 L440 39 L480 32 L520 28 L560 30 L600 31 L640 28 L680 34 L720 26 L760 30 L800 35 L840 32 L880 28 L920 32 L960 28 L1000 31" class="dash-chart-line" ${!s.online ? 'style="opacity:0"' : ''}/></svg></div><div class="dash-chart-times"><span>14:17</span><span>14:22</span><span>14:27</span><span>14:32</span></div></section><div class="dash-status-detail"><section><h2>${t('Server details', 'Thông tin máy chủ')}</h2>${[['Server ID', 'ID máy chủ', s.id === 'boreal' ? 'srv_boreal_01' : 'srv_' + s.id], ['Software', 'Phần mềm', s.version], ['World', 'Thế giới', s.world], ['MSPT', 'MSPT', s.mspt !== null ? s.mspt + ' ms' : '-'], ['Plugins', 'Plugin', s.plugins.length ? s.plugins.join(', ') : '-'], ['Connection', 'Kết nối', t(s.online ? 'Healthy · Outbound HTTPS' : 'Offline', s.online ? 'Ổn định · HTTPS chủ động' : 'Ngoại tuyến')]].map(r => `<div class="dash-detail-row"><span>${t(r[0], r[1])}</span><strong class="mono">${e(r[2])}</strong></div>`).join('')}</section><section><h2>${t('Health summary', 'Tổng kết tình trạng')}</h2><div class="dash-health-statement">${i(s.online ? 'check' : 'pause', 28)}<strong>${t(s.online ? 'AI Eyes telemetry active.' : 'Your server is resting.', s.online ? 'AI Eyes đang theo dõi ổn định.' : 'Máy chủ đang nghỉ.')}</strong></div><p>${t(s.online ? 'TPS/MSPT, installed plugins, and IP-scrubbed logs are ready for read-only MCP calls.' : 'Start the server to resume monitoring and console activity.', s.online ? 'TPS/MSPT, danh sách plugin và log ẩn IP đã sẵn sàng cho các lệnh MCP chỉ đọc.' : 'Khởi động máy chủ để tiếp tục theo dõi và sử dụng bảng điều khiển.')}</p>${btn(t(s.online ? 'Open Console' : 'Start Server', s.online ? 'Mở bảng điều khiển' : 'Khởi động máy chủ'), s.online ? 'open-console' : 'start', 'primary')}</section></div>`;
    }

    if (route === 'players') {
      const visible = s.players.filter(p => p.name.toLowerCase().includes(m.search.toLowerCase()));
      content = head(t('Keep your community running.', 'Giữ cộng đồng hoạt động ổn định.'), `<span class="badge online">${s.players.length} / ${s.maxPlayers} ${t('online', 'trực tuyến')}</span>`) + `<div class="dash-player-toolbar"><label class="dash-search">${i('search')}<input data-dash-search type="search" value="${e(m.search)}" placeholder="${t('Find a player…', 'Tìm người chơi…')}" aria-label="${t('Find a player', 'Tìm người chơi')}"></label><span>${t('Tier 2 Moderation: single player only (@a/@e sealed).', 'Tầng 2 Kiểm duyệt: chỉ từng người chơi (chặn @a/@e).')}</span></div><div class="dash-player-table"><div class="dash-player-table-head"><span>${t('PLAYER', 'NGƯỜI CHƠI')}</span><span>${t('ROLE', 'VAI TRÒ')}</span><span>${t('SESSION', 'PHIÊN CHƠI')}</span><span>PING</span><span>${t('ACTIONS', 'THAO TÁC')}</span></div>${visible.map(p => `<div class="dash-player-row"><div class="dash-player-identity">${avatars(p)}<div><strong>${e(p.name)}</strong><small>${t('Online', 'Trực tuyến')}</small></div></div><span class="dash-player-role">${t(p.role, p.role === 'Admin' ? 'Quản trị' : p.role === 'Moderator' ? 'Điều phối' : 'Thành viên')}</span><span class="mono dash-player-session">${e(p.session)}</span><span class="mono dash-player-ping">${p.ping} ms</span><div class="dash-player-actions"><button class="button ghost" data-dash-player-message="${e(p.name)}" aria-label="${t('Message', 'Nhắn tin')} ${e(p.name)}">${i('mail')}</button><button class="button ghost" data-dash-player-menu="${e(p.name)}" aria-label="${t('Actions for', 'Thao tác với')} ${e(p.name)}" aria-expanded="${m.menu === p.name}">${i('more')}</button>${m.menu === p.name ? `<div class="dash-player-menu">${[['whitelist', 'Add to whitelist', 'Thêm vào danh sách trắng'], ['kick', 'Kick player', 'Ngắt kết nối'], ['ban', 'Ban player', 'Cấm người chơi']].map(a => `<button data-dash-moderate="${a[0]}" data-player="${e(p.name)}" class="${a[0] !== 'whitelist' ? 'dash-destructive' : ''}">${t(a[1], a[2])}</button>`).join('')}</div>` : ''}</div>${m.messagePlayer === p.name ? `<form class="dash-player-message" data-dash-form="message" data-player="${e(p.name)}"><input class="input" name="message" required aria-label="${t('Player message', 'Tin nhắn người chơi')}" placeholder="${t('Write a message…', 'Viết tin nhắn…')}"><button class="button primary">${t('Send', 'Gửi')}</button></form>` : ''}</div>`).join('') || `<div class="dash-empty"><h2>${t(s.players.length ? 'No matching players.' : 'No players online.', s.players.length ? 'Không tìm thấy người chơi phù hợp.' : 'Không có người chơi trực tuyến.')}</h2><p>${t(s.players.length ? 'Try another username.' : 'Your server is ready for the next session.', s.players.length ? 'Thử tên người chơi khác.' : 'Máy chủ sẵn sàng cho phiên tiếp theo.')}</p></div>`}</div><div class="dash-note dash-player-note">${i('shield')}<p>${t('Kick, ban, and whitelist changes run through Tier 2 Moderation Hanko approval and are logged.', 'Thao tác kick, ban và whitelist đi qua duyệt Hanko Tầng 2 và được ghi đầy đủ nhật ký.')}</p></div>`;
    }

    if (route === 'servers') {
      content = head(t('One workspace. All your worlds.', 'Một không gian. Tất cả thế giới của bạn.'), btn(t('Rename selected', 'Đổi tên máy chủ đã chọn'), 'rename-server') + btn(i('plus') + t('Add Server', 'Thêm máy chủ'), 'add-server', 'primary')) + (m.renameServer ? `<form class="dash-add-server panel" data-dash-form="rename-server"><h2>${t('Rename ' + s.name, 'Đổi tên ' + s.name)}</h2><label class="field">${t('Server name', 'Tên máy chủ')}<input class="input" name="name" maxlength="50" value="${e(s.name)}" required></label><p class="dash-destructive">${e(m.addError)}</p><button class="button primary">${t('Save name', 'Lưu tên')}</button> ${btn(t('Cancel', 'Hủy'), 'rename-server', 'ghost')}</form>` : '') + (m.addServer ? `<form class="dash-add-server panel" data-dash-form="add-server"><h2>${t('Add a demo server', 'Thêm máy chủ demo')}</h2><p>${t('Preview the connection flow. No host will be contacted.', 'Xem trước luồng kết nối. Không liên hệ máy chủ lưu trữ.')}</p><label class="field">${t('Server name', 'Tên máy chủ')}<input class="input" name="name" maxlength="50" required placeholder="${t('Your server name', 'Tên máy chủ của bạn')}"></label><p class="dash-destructive">${e(m.addError)}</p><button class="button primary">${t('Add to demo workspace', 'Thêm vào không gian demo')}</button> ${btn(t('Cancel', 'Hủy'), 'add-server', 'ghost')}</form>` : '') + `<div class="dash-server-list">${allServers(state).map(raw => { const x = current(state, api, raw); return `<article class="dash-server-row ${x.id === s.id ? 'is-selected' : ''}"><div class="dash-server-symbol">${i('server', 30)}</div><div class="dash-server-identity"><h2>${e(x.name)}</h2><span class="mono">${e(x.version)} · ${e(x.world)}</span></div><span class="badge ${x.online ? 'online' : ''}">${t(x.online ? 'Online' : 'Offline', x.online ? 'Trực tuyến' : 'Ngoại tuyến')}</span><div class="dash-server-count"><strong>${x.players.length} / ${x.maxPlayers}</strong><small>${t('players', 'người chơi')}</small></div><button class="button ${x.id === s.id ? 'ghost' : 'secondary'}" data-dash-select="${e(x.id)}">${t(x.id === s.id ? 'Selected' : 'Open Server', x.id === s.id ? 'Đã chọn' : 'Mở máy chủ')} ${x.id === s.id ? i('check') : ''}</button></article>`; }).join('')}</div><p class="dash-description">${t('Sample servers. Sign in with Discord to enroll a live Minecraft host.', 'Máy chủ mẫu. Đăng nhập Discord để kết nối host Minecraft thật.')}</p>`;
    }

    if (route === 'automations') {
      const playbookCards = (window.SunePlaybooks?.playbooks || []).map(item => {
        const promptText = t(item.promptEn, item.promptVi);
        return `<article class="dash-playbook-card">
          <div class="dash-section-heading">
            <span class="badge ${item.tier === 'read' ? 'online' : item.tier === 'sealed' ? 'error' : 'warning'}">${t(item.tierLabelEn, item.tierLabelVi)}</span>
            <code class="mono">${e(item.sampleCommand)}</code>
          </div>
          <h3>${t(item.titleEn, item.titleVi)}</h3>
          <p class="dash-description">${t(item.summaryEn, item.summaryVi)}</p>
          <pre class="dash-playbook-prompt"><code id="dash-pb-${e(item.id)}">${e(promptText)}</code></pre>
          <div class="dash-playbook-actions">
            <button type="button" class="button secondary" data-dash-copy-prompt="dash-pb-${e(item.id)}">${i('copy', 15)}${t('Copy prompt', 'Sao chép prompt')}</button>
            <button type="button" class="button ghost" data-dash-try-cmd="${e(item.sampleCommand)}">${i('terminal', 15)}${t('Test in Console', 'Thử trong Console')}</button>
          </div>
        </article>`;
      }).join('');

      content = head(t('Copy tested BYO-AI prompts or simulate a maintenance workflow.', 'Sao chép prompt mẫu cho AI hoặc chạy thử quy trình bảo trì.'), `<a class="button secondary" href="#/docs/playbooks">${t('Full playbooks docs', 'Xem tài liệu bộ Prompt')}</a>`) +
        `<div class="dash-automation-layout"><section class="dash-workflow panel"><div class="dash-section-heading"><div><span class="eyebrow">${t('SERVER WORKFLOW', 'QUY TRÌNH MÁY CHỦ')}</span><h2>${t('Save & notify when empty', 'Lưu & thông báo khi vắng người')}</h2></div><button class="dash-toggle ${m.automation ? 'is-on' : ''}" data-dash-action="toggle-automation" role="switch" aria-checked="${m.automation}" aria-label="${t('Enable automation', 'Bật tự động hóa')}"><span></span></button></div><p>${t('“Check players and save chunks before scheduled maintenance.”', '“Kiểm tra người chơi và lưu thế giới trước khi bảo trì.”')}</p><div class="dash-workflow-step"><span>01</span><div><small>${t('MCP READ', 'ĐỌC MCP')}</small><strong class="mono">get_online_players()</strong><p>${s.players.length} ${t('players online', 'người chơi trực tuyến')}</p></div><span class="badge online">${t('Checked', 'Đã kiểm tra')}</span></div><div class="dash-workflow-step"><span>02</span><div><small>${t('CONDITION', 'ĐIỀU KIỆN')}</small><strong class="mono">players_online = 0</strong><p>${t('Wait until the server is empty.', 'Chờ đến khi máy chủ không còn người chơi.')}</p></div><span class="badge warning">${t(m.automation ? 'Waiting' : 'Paused', m.automation ? 'Đang chờ' : 'Tạm dừng')}</span></div><div class="dash-workflow-step"><span>03</span><div><small>${t('HANKO APPROVAL', 'DUYỆT HANKO')}</small><strong class="mono">save_world()</strong><p>${t('Owner stamps SHA-256 payload before execution.', 'Chủ sở hữu đóng dấu SHA-256 trước khi chạy.')}</p></div><span class="hanko-seal"><span class="hanko-kanji">承認</span></span></div><div class="dash-workflow-footer">${btn(t('Test workflow', 'Thử quy trình'), 'run-automation', 'primary')}<span>${t('Demo execution only', 'Chỉ thực thi demo')}</span></div></section><aside><div class="eyebrow">${t('BYO-AI PLAYBOOKS', 'BỘ PROMPT BYO-AI')}</div><h2>${t('One prompt, governed by Sune.', 'Một câu lệnh, có rào chắn Sune.')}</h2><p>${t('Copy any playbook below into Antigravity, Claude, Codex, or Cursor, or click Test in Console to run its target command through the 3-tier gate here.', 'Sao chép prompt bất kỳ bên dưới vào Antigravity, Claude, Codex hoặc Cursor, hoặc bấm Thử trong Console để chạy ngay qua bộ lọc 3 tầng.')}</p><div class="dash-note">${i('shield')}<p>${t('Permanently sealed commands (/stop, /op, /execute, /fill > 4,096) are always blocked.', 'Các lệnh niêm phong vĩnh viễn (/stop, /op, /execute, /fill > 4.096) luôn bị chặn.')}</p></div>${link('permissions', t('Review 3-tier policies', 'Xem chính sách 3 tầng'), 'dash-text-link')}</aside></div>` +
        `<section class="dash-playbooks-section"><h2>${t('Ready-to-copy Minecraft playbooks', 'Bộ prompt Minecraft dùng ngay')}</h2><div class="dash-playbooks-grid">${playbookCards}</div></section>`;
    }

    if (route === 'schematics') {
      content = window.SuneSchematicStudio
        ? window.SuneSchematicStudio.renderStudio(api, { isDemo: true })
        : `<section class="dash-empty"><h2>${t('Schematic Studio loading', 'Đang tải Studio Bản vẽ 3D')}</h2></section>`;
    }

    if (route === 'permissions') {
      const policies = [
        ['status', 'AI Eyes: Status & TPS/MSPT', 'AI Eyes: Trạng thái & TPS/MSPT', 'get_server_status()'],
        ['players', 'AI Eyes: Online players', 'AI Eyes: Người chơi trực tuyến', 'get_online_players()'],
        ['logs', 'AI Eyes: IP-scrubbed logs', 'AI Eyes: Log console đã ẩn IP', 'read_console_logs()'],
        ['messages', 'Tier 1: Broadcast messages', 'Tầng 1: Gửi thông báo', 'send_message()'],
        ['commands', 'Tier 1 & 3: World & Builder', 'Tầng 1 & 3: Thế giới & Xây dựng', 'save_world(), run_command (/time, /weather, /fill <= 4,096)'],
        ['moderate', 'Tier 2: Player moderation', 'Tầng 2: Kiểm duyệt người chơi', 'run_command (/kick, /ban, /pardon, /whitelist; no @a/@e)'],
        ['stop', 'Sealed (封印): Destructive verbs', 'Niêm phong (封印): Lệnh phá hoại', '/stop, /restart, /op, /execute, namespaces, ;, /fill > 4,096'],
        ['delete', 'Sealed (封印): File deletion', 'Niêm phong (封印): Xóa tệp host', 'delete_files() / restore_backup()']
      ];
      if (!Array.isArray(m.allowedMods)) m.allowedMods = ['cataclysm', 'cobblemon'];
      if (!m.demoSceneState) m.demoSceneState = 'pending';
      const demoMods = [
        ['cataclysm', "L_Ender's Cataclysm", true],
        ['cobblemon', 'Cobblemon', false],
        ['mowziesmobs', "Mowzie's Mobs", true]
      ];
      const modCards = demoMods.map(([slug, label, warn]) => {
        const on = m.allowedMods.includes(slug);
        return `<label class="ss-mod-chip${on ? ' is-on' : ''}"><input type="checkbox" data-dash-mod="${slug}" ${on ? 'checked' : ''}><span><code>${slug}</code> · ${e(label)}${warn ? ` <small class="ss-mod-warn">${t('Boss grief guard', 'Cảnh báo phá block')}</small>` : ''}</span></label>`;
      }).join('');
      const sceneBeats = [
        ['0s', t('Open sune:blood_moon BossBar + storm', 'Mở thanh BossBar sune:blood_moon + trời bão'), '/bossbar add sune:blood_moon {"text":"Blood Moon"}'],
        ['3s', t('Narrate arrival via safe tellraw', 'Dẫn chuyện bằng tellraw an toàn'), '/tellraw @a [{"text":"[Sora] ","color":"light_purple"},{"text":"Hold the village!"}]'],
        ['8s', t('Spawn wave with cleanup tag', 'Triệu hồi đợt quái gắn tag tự dọn'), m.allowedMods.includes('cataclysm') ? '/summon cataclysm:ignis ~ ~2 ~' : '/summon minecraft:zombie ~ ~2 ~'],
        ['60s', t('Auto-restore weather & mobGriefing', 'Tự khôi phục thời tiết & mobGriefing'), '/weather clear · /gamerule mobGriefing true']
      ];
      const sceneBadge = m.demoSceneState === 'running'
        ? `<span class="badge online">${t('Active on Connector (0 AI tokens)', 'Đang diễn trên Connector (0 token AI)')}</span>`
        : m.demoSceneState === 'rolled_back'
          ? `<span class="badge">${t('Rolled back by Shiro', 'Shiro đã hoàn tác')}</span>`
          : `<span class="hanko-seal"><span class="hanko-kanji">承認</span><span>${t('Awaiting Hanko', 'Chờ duyệt Hanko')}</span></span>`;
      const showrunnerPanel = `<section class="ss-demo-showrunner" data-demo-showrunner>
        <div class="dash-section-heading">
          <div class="live-operation-head-left">
            <img class="ss-dash-avatar is-sora" src="assets/characters/pixel/sora/sora_px_happy.png" alt="Sora" width="44" height="44" decoding="async">
            <div>
              <h2>${t('AI Live Showrunner · Pending Storyboard', 'AI Live Showrunner · Kịch bản chờ duyệt')}</h2>
              <p class="dash-description">${t('Sora drafted 1 JSON SceneBlueprint (1 prompt). After approval, Host Connector runs all beats locally at 0 AI tokens.', 'Sora soạn 1 JSON SceneBlueprint (1 lượt gọi). Sau khi duyệt, Host Connector tự chạy toàn bộ nhịp cục bộ với 0 token AI.')}</p>
            </div>
          </div>
          ${sceneBadge}
        </div>
        <div class="ss-storyboard-card">
          <div class="ss-storyboard-head">
            <strong>${t('Blood Moon Village Defense', 'Phòng thủ Làng Huyết Nguyệt')}</strong>
            <div class="dash-server-badges">
              <span class="badge">BOSS</span>
              <span class="badge">60s · 4 ${t('beats', 'nhịp')}</span>
              <span class="badge online">${t('mobGriefing Guard ON', 'Khóa phá block: BẬT')}</span>
              ${m.allowedMods.includes('cataclysm') ? '<span class="badge">mod:cataclysm</span>' : '<span class="badge">vanilla</span>'}
            </div>
          </div>
          <div class="ss-storyboard-beats">${sceneBeats.map(([sec, cap, cmd]) => `<div class="ss-storyboard-beat"><span class="mono ss-beat-time">${sec}</span><div class="ss-beat-detail"><strong>${e(cap)}</strong><code>${e(cmd)}</code></div></div>`).join('')}</div>
        </div>
        <div class="ss-demo-showrunner-actions">
          ${m.demoSceneState === 'pending' ? btn(i('check') + t('Approve Storyboard (Hanko)', 'Duyệt Kịch bản (Hanko)'), 'demo-approve-scene', 'primary') : ''}
          ${m.demoSceneState === 'running' ? btn(i('shield') + t('Stop & Rollback Scene (Shiro)', 'Dừng & Hoàn tác 1 chạm (Shiro)'), 'demo-rollback-scene', 'primary') : ''}
          ${m.demoSceneState !== 'pending' ? btn(i('refresh') + t('Reset Storyboard', 'Đặt lại Kịch bản'), 'demo-reset-scene', 'secondary') : ''}
        </div>
        <div class="field">
          <label>${t('Detected Server Mods · Allowlist (Fabric 1.21.4)', 'Mod phát hiện trên Server · Danh sách cho phép (Fabric 1.21.4)')}</label>
          <div class="ss-mod-allowlist">${modCards}</div>
        </div>
      </section>`;
      content = head(t('Three-tier boundaries with permanent sealing.', 'Phân quyền 3 tầng kèm lớp niêm phong vĩnh viễn.'), btn(i('check') + t('Save policies', 'Lưu chính sách'), 'save-policies', 'primary')) +
        `<div class="dash-permission-context"><div><strong>BYO-AI Agent (Demo)</strong><span>${t('OAuth 2.1 MCP · Scoped to this server', 'OAuth 2.1 MCP · Giới hạn cho máy chủ này')}</span><div class="ss-dash-dual-chips"><span class="ss-dash-mini-chip is-sora"><img src="assets/characters/pixel/sora/sora_px_happy.png" alt="" width="24" height="24" aria-hidden="true">Sora · Builder</span><span class="ss-dash-mini-chip is-shiro"><img src="assets/characters/pixel/shiro/shiro_px_smug.png" alt="" width="24" height="24" aria-hidden="true">Shiro · Steward</span></div></div><div><small>${t('SERVER ACCESS', 'QUYỀN MÁY CHỦ')}</small><strong>${e(s.name)}</strong></div><span class="hanko-seal"><span class="hanko-kanji">権限</span><span>${t('3-tier Hanko', 'Hanko 3 tầng')}</span></span></div>` +
        showrunnerPanel +
        `<section class="dash-auto-approve-card panel"><div><strong>${t('Tier-1 Auto-Approve (Demo Console)', 'Tự động duyệt Tầng 1 (Console demo)')}</strong><p class="dash-description">${t('When enabled, Tier 1 world commands (/time, /weather, /say, /save-all) execute immediately without a Hanko dialog. Tier 2, Tier 3, and Sealed commands remain protected.', 'Khi bật, lệnh Tầng 1 (/time, /weather, /say, /save-all) chạy ngay không cần hộp thoại duyệt. Tầng 2, Tầng 3 và lệnh niêm phong vẫn được bảo vệ.')}</p></div><button type="button" class="dash-toggle ${m.autoApproveTier1 ? 'is-on' : ''}" data-dash-action="toggle-auto-approve" role="switch" aria-checked="${m.autoApproveTier1}" aria-label="${t('Toggle Tier-1 Auto-Approve', 'Bật tắt Tự động duyệt Tầng 1')}"><span></span></button></section>` +
        `<div class="dash-policy-list"><div class="dash-policy-head"><span>${t('TIER / TOOL', 'TẦNG / CÔNG CỤ')}</span><span>${t('MCP METHOD & SCOPE', 'PHƯƠNG THỨC MCP & PHẠM VI')}</span><span>${t('POLICY', 'CHÍNH SÁCH')}</span></div>${policies.map(p => {
          const locked = ['stop', 'delete'].includes(p[0]);
          const readOnly = ['status', 'players', 'logs'].includes(p[0]);
          return `<div class="dash-policy-row"><strong>${t(p[1], p[2])}</strong><span class="mono">${e(p[3])}</span><select class="input" data-dash-policy="${p[0]}" aria-label="${t('Policy for', 'Chính sách cho')} ${t(p[1], p[2])}" ${locked ? 'disabled' : ''}>${locked ? `<option value="block" selected>${t('Sealed (封印)', 'Niêm phong (封印)')}</option>` : [['allow', 'Allowed', 'Cho phép'], ['approval', 'Hanko approval', 'Cần duyệt Hanko'], ['block', 'Blocked', 'Bị chặn']].filter(o => readOnly ? o[0] !== 'approval' : o[0] !== 'allow').map(o => `<option value="${o[0]}" ${policiesFor(state, s.id)[p[0]] === o[0] ? 'selected' : ''}>${t(o[1], o[2])}</option>`).join('')}</select></div>`;
        }).join('')}</div>` +
        `<div class="dash-note"><span>${i('shield')}</span><p>${t('Destructive verbs and oversized /fill commands are sealed in both the gateway and local connector and cannot be unlocked from UI settings.', 'Lệnh phá hoại và /fill vượt giới hạn bị niêm phong ở cả gateway lẫn connector cục bộ, không thể mở khóa từ giao diện.')}</p></div>`;
    }

    if (route === 'logs') {
      const rows = logs(state, s).slice().reverse().filter(l => m.filter === 'all' || (m.filter === 'commands' ? (l.type === 'INPUT' || l.type === 'SUCCESS') : m.filter === 'warn' ? l.type === 'WARNING' : l.type === 'ERROR'));
      content = head(t('A record of every operation and AI Eyes event.', 'Ghi lại mọi thao tác và sự kiện AI Eyes.'), btn(i('copy') + t('Copy logs', 'Sao chép nhật ký'), 'copy-console')) + `<div class="dash-log-toolbar"><div class="dash-tabs">${[['all', 'All activity', 'Mọi hoạt động'], ['commands', 'Commands', 'Lệnh'], ['warn', 'Warnings', 'Cảnh báo'], ['errors', 'Errors / Sealed', 'Lỗi / Niêm phong']].map(f => `<button class="${m.filter === f[0] ? 'is-active' : ''}" data-dash-filter="${f[0]}">${t(f[1], f[2])}</button>`).join('')}</div><span class="mono">${e(s.name)}</span></div><div class="dash-audit-table"><div class="dash-audit-head"><span>${t('TIME', 'THỜI GIAN')}</span><span>${t('ACTOR', 'TÁC NHÂN')}</span><span>${t('ACTION / RESPONSE', 'THAO TÁC / PHẢN HỒI')}</span><span>${t('TYPE', 'LOẠI')}</span></div>${rows.map(l => `<div class="dash-audit-row"><time class="mono">${e(l.time)}</time><span>${e(l.actor)}</span><span class="mono">${e(l.text)}</span><span class="badge ${l.type === 'ERROR' ? 'error' : l.type === 'WARNING' ? 'warning' : l.type === 'SUCCESS' ? 'online' : ''}">${e(l.type)}</span></div>`).join('') || `<div class="dash-empty"><h2>${t('No activity here yet.', 'Chưa có hoạt động.')}</h2><p>${t('Console commands and AI Eyes alerts will appear here.', 'Lệnh máy chủ và cảnh báo AI Eyes sẽ xuất hiện ở đây.')}</p></div>`}</div>`;
    }

    if (route === 'settings') {
      content = head(t('Make Sune feel like your workspace.', 'Điều chỉnh Sune theo không gian của bạn.')) + `<div class="dash-settings-layout"><section><h2>${t('Appearance', 'Giao diện')}</h2><p>${t('A calm interface, in any light.', 'Giao diện rõ ràng, dễ chịu ở mọi chế độ sáng.')}</p><div class="dash-theme-options">${[['light', 'sun', 'Light', 'Sáng'], ['dark', 'moon', 'Dark', 'Tối'], ['system', 'system', 'System', 'Hệ thống']].map(o => `<button class="dash-theme-option ${state.theme === o[0] ? 'is-selected' : ''}" data-dash-theme="${o[0]}" aria-pressed="${state.theme === o[0]}">${i(o[1], 24)}<strong>${t(o[2], o[3])}</strong>${state.theme === o[0] ? i('check', 16) : ''}</button>`).join('')}</div><div class="dash-setting-row"><div><h3>${t('Language', 'Ngôn ngữ')}</h3><p>${t('Applied across the entire experience.', 'Áp dụng trên toàn bộ trải nghiệm.')}</p></div><select class="input" data-dash-language aria-label="${t('Language', 'Ngôn ngữ')}"><option value="en" ${state.lang === 'en' ? 'selected' : ''}>English</option><option value="vi" ${state.lang === 'vi' ? 'selected' : ''}>Tiếng Việt</option></select></div><div class="dash-setting-row"><div><h3>${t('Sora & Shiro companion', 'Trợ lý Sora & Shiro')}</h3><p>${t('Show preset demo help on Overview.', 'Hiện trợ giúp demo có sẵn ở Tổng quan.')}</p></div><button class="dash-toggle ${!m.companion.hidden ? 'is-on' : ''}" data-dash-companion-toggle role="switch" aria-checked="${!m.companion.hidden}" aria-label="${t('Show Sora and Shiro companion', 'Hiện trợ lý Sora và Shiro')}"><span></span></button></div><div class="dash-setting-row"><div><h3>${t('Reduced motion', 'Giảm chuyển động')}</h3><p>${t('Automatically follows your device preference.', 'Tự động theo tùy chọn thiết bị của bạn.')}</p></div><span class="badge">${t('System', 'Hệ thống')}</span></div></section><section><h2>${t('Workspace', 'Không gian làm việc')}</h2><div class="dash-detail-row"><span>${t('Name', 'Tên')}</span><strong>${e(state.workspaceName || 'Northern Studio')}</strong></div><div class="dash-detail-row"><span>${t('Your role', 'Vai trò của bạn')}</span><strong>${t('Admin', 'Quản trị viên')}</strong></div><div class="dash-detail-row"><span>${t('Environment', 'Môi trường')}</span><span class="badge">${t('Demo workspace', 'Không gian demo')}</span></div><div class="dash-setting-row"><div><h3>${t('Cost model', 'Mô hình chi phí')}</h3><p>${t('BYO-AI MCP with $0 AI markup from Sune.', 'BYO-AI MCP với $0 phụ phí AI từ Sune.')}</p><a class="dash-text-link" href="#/pricing">${t('View BYO-AI pricing', 'Xem mô hình chi phí')}</a></div></div><div class="dash-setting-row"><div><h3>${t('MCP client', 'MCP client')}</h3><p>Antigravity · Claude · Codex · Cursor</p></div><span class="badge online">${t('Demo ready', 'Sẵn sàng demo')}</span></div></section></div>`;
    }

    if (!content) content = head(t('This view could not be found.', 'Không tìm thấy màn hình.')) + link('overview', t('Back to Overview', 'Về Tổng quan'), 'button primary');

    return `<div class="dashboard-page ${m.sidebar ? 'dash-mobile-open' : ''}" data-dash-shell="demo"><aside class="dash-sidebar"><a class="dash-brand" href="#/"><span class="dash-mark">${api.mark || '◇'}</span> sune<span>${t('MCP FOR MINECRAFT', 'MCP CHO MINECRAFT')}</span></a><div class="dash-workspace">${e(state.workspaceName || 'Northern Studio')}<small>${t('Demo workspace', 'Không gian demo')}</small></div><nav class="dash-navigation" aria-label="${t('Dashboard navigation', 'Điều hướng quản trị')}">${renderGroupedNav(routes, route, t, i)}</nav><div class="dash-sidebar-bottom"><div class="dash-connection-links"><a href="#/connect">${i('plus', 16)}${t('Add a connection', 'Thêm kết nối')}</a><a href="#/docs">${i('external', 16)}${t('Documentation', 'Tài liệu')}</a></div><div class="dash-connection">${i('check', 14)} MCP ${t('demo ready', 'demo sẵn sàng')}</div><a href="#/">${i('external', 16)}${t('View website', 'Xem website')}</a><a class="dash-account" href="#/signin"><span class="dash-avatar">${accountInitials}</span><div>${accountName}<small>${account.status === 'authenticated' ? t('Discord account', 'Tài khoản Discord') : t('Discord sign-in available', 'Đăng nhập bằng Discord')}</small></div></a></div></aside><button class="dash-sidebar-backdrop" data-dash-action="menu" aria-label="${t('Close navigation', 'Đóng điều hướng')}"></button><div class="dash-app"><header class="dash-topbar"><button class="button ghost dash-menu-button" data-dash-action="menu" aria-expanded="${m.sidebar}" aria-label="${t('Navigation', 'Điều hướng')}">${i(m.sidebar ? 'x' : 'menu')}</button><div class="dash-server-select"><span>${i('server')}</span><select data-dash-server aria-label="${t('Selected server', 'Máy chủ đã chọn')}">${allServers(state).map(x => `<option value="${e(x.id)}" ${x.id === s.id ? 'selected' : ''}>${e(x.name)}</option>`).join('')}</select>${i('chevron', 14)}</div>${status}<div class="dash-hud-telemetry" aria-hidden="true"><span><strong>${s.online ? s.tps : '0.0'}</strong> TPS</span><span class="dash-hud-sep">·</span><span><strong>${s.players.length}/${s.maxPlayers}</strong> ${t('players', 'người chơi')}</span><span class="dash-hud-sep">·</span><span>${e(s.version)}</span></div><div class="dash-topbar-controls"><button class="button ghost" data-dash-action="cycle-theme" aria-label="${t('Change theme', 'Đổi giao diện')}">${i(state.theme === 'dark' ? 'moon' : state.theme === 'system' ? 'system' : 'sun')}</button><button class="button ghost dash-lang" data-dash-action="language" aria-label="${t('Switch language', 'Đổi ngôn ngữ')}">${state.lang.toUpperCase()} ${i('chevron', 12)}</button><a class="dash-avatar dash-top-account" href="#/signin" aria-label="${t('Account', 'Tài khoản')}">${accountInitials}</a></div></header><main class="dash-content" id="main-content" tabindex="-1">${m.operation?.serverId === s.id ? `<div class="dash-operation-status" role="status" data-dash-operation="starting">${i('refresh')}${t('Starting sample server… Leaving this view cancels the simulation.', 'Đang khởi động máy chủ mẫu… Rời màn hình sẽ hủy mô phỏng.')}</div>` : ''}${content}<footer class="dash-demo-foot"><span>◇ Sune</span><span>${t('Sample data · Interactive Gói A preview', 'Dữ liệu mẫu · Bản xem trước tương tác Gói A')}</span></footer></main></div></div>`;
  }

  function bind(root, state, api) {
    if (!api.demoMode()) return window.SuneLive.bind(root, state, api);
    const m = model(state), t = api.t, s = () => current(state, api);
    const companionServerId = s().id, boundRoute = state.route;
    let accountDisposed = false;
    const accountBefore = JSON.stringify(window.SuneSession.view());
    window.SuneSession.refresh().then(value => { if (!accountDisposed && state.route === boundRoute && JSON.stringify(value) !== accountBefore) api.rerender(); });
    let operationTimer;
    const mcpCleanup = window.SuneMCP.bind(root, state, api);
    const redraw = () => {
      const active = document.activeElement;
      let selector = null;
      if (root.contains(active) && active.matches('[data-dash-companion-input]')) selector = '[data-dash-companion-input]';
      else if (root.contains(active) && active.matches('[name="command"]')) selector = '[name="command"]';
      const cursor = selector ? { start: active.selectionStart, end: active.selectionEnd } : null;
      const commandDraft = selector === '[name="command"]' ? active.value : null;
      api.rerender();
      const next = selector && root.querySelector(selector);
      if (next) { if (commandDraft !== null) next.value = commandDraft; next.focus({ preventScroll: true }); try { next.setSelectionRange(cursor.start, cursor.end); } catch (_) {} }
    };
    const reply = (intent, question = '') => {
      const server = s();
      m.companion.threads[server.id] = { intent, question };
      const oldInput = root.querySelector('[data-dash-companion-input]');
      if (oldInput) oldInput.value = '';
      m.companion.drafts[server.id] = '';
      redraw();
      const input = root.querySelector('[data-dash-companion-input]');
      if (input) input.focus({ preventScroll: true });
    };
    root.querySelectorAll('[data-dash-companion-toggle]').forEach(el => el.addEventListener('click', () => {
      m.companion.hidden = !m.companion.hidden;
      try { localStorage.setItem('sune-companion-hidden', String(m.companion.hidden)); } catch (_) { /* Non-persistent preview remains usable. */ }
      const inSettings = state.route.endsWith('/settings');
      redraw();
      const target = root.querySelector(inSettings ? '[data-dash-companion-toggle]' : m.companion.hidden ? '.dash-companion-hidden [data-dash-companion-toggle]' : '[data-dash-companion-input]');
      if (target) target.focus({ preventScroll: true });
    }));
    root.querySelectorAll('[data-dash-companion-prompt]').forEach(el => el.addEventListener('click', () => reply(el.dataset.dashCompanionPrompt)));
    root.querySelectorAll('[data-dash-companion-dismiss]').forEach(el => el.addEventListener('click', () => { delete m.companion.errors[s().id]; redraw(); root.querySelector('[data-dash-companion-input]')?.focus({ preventScroll: true }); }));
    const companionInput = root.querySelector('[data-dash-companion-input]');
    if (companionInput) companionInput.addEventListener('input', () => { m.companion.drafts[s().id] = companionInput.value; });

    const allowed = key => { if (policiesFor(state, s().id)[key] === 'block') { api.toast(t('Permission denied. This tool is blocked.', 'Từ chối quyền truy cập. Công cụ này bị chặn.'), 'error'); return false; } return true; };
    const authorize = (key, server, run, label, opts = {}) => {
      const policy = policiesFor(state, server.id)[key];
      if (policy === 'block') { api.toast(t('Permission denied. This tool is blocked.', 'Từ chối quyền truy cập. Công cụ này bị chặn.'), 'error'); return; }
      const execute = () => { if (state.selectedServerId === server.id && state.route === boundRoute) run(); };
      if (policy === 'approval' && !opts.autoApproved) {
        api.confirm({
          title: opts.title || (t('Approve ', 'Phê duyệt ') + label + '?'),
          body: opts.body || (t('Run this simulated action on ', 'Thực hiện thao tác mô phỏng trên ') + server.name + t('. No command is sent to a real host.', '. Không gửi lệnh đến host thật.')),
          confirmLabel: opts.confirmLabel || t('Stamp Hanko approval', 'Đóng dấu duyệt Hanko'),
          danger: Boolean(opts.danger),
          onConfirm: execute
        });
      } else {
        execute();
      }
    };

    const restart = () => {
      const server = s();
      if (!allowed('restart')) return;
      api.confirm({
        title: t('Restart ' + server.name + '?', 'Khởi động lại ' + server.name + '?'),
        body: t('Players will be disconnected. This demo records the restart without contacting a host.', 'Người chơi sẽ bị ngắt kết nối. Demo ghi nhận lần khởi động lại mà không liên hệ host.'),
        confirmLabel: t('Restart Server', 'Khởi động lại máy chủ'),
        danger: true,
        onConfirm: () => {
          if (state.selectedServerId !== server.id || state.route !== boundRoute) return;
          pushLog(state, server, 'SUCCESS', 'restart_server() · Approved demo action', 'Hanko 承認');
          api.toast(t('Restart simulated and recorded.', 'Đã mô phỏng và ghi nhận khởi động lại.'));
          redraw();
        }
      });
    };

    const finishCommandRender = () => {
      m.prefillCmd = '';
      const oldCommandInput = root.querySelector('[name="command"]');
      if (oldCommandInput) oldCommandInput.value = '';
      redraw();
      const input = root.querySelector('[name="command"]');
      if (input) input.focus();
      const output = root.querySelector('.dash-console-output');
      if (output) output.scrollTop = output.scrollHeight;
    };

    const submitCommand = rawCommand => {
      const server = s();
      const raw = String(rawCommand || '').trim();
      const stripped = raw.replace(/^\//, '').trim();
      if (!stripped || !server.online) return;

      // Read-only console inspection shortcuts run directly under AI Eyes read policy.
      if (/^(list|tps|help|plugins)$/i.test(stripped)) {
        const lower = stripped.toLowerCase();
        const key = lower === 'list' ? 'players' : lower === 'tps' || lower === 'plugins' ? 'status' : 'logs';
        authorize(key, server, () => {
          pushLog(state, server, 'INPUT', lower, 'Owner');
          if (lower === 'list') pushLog(state, server, 'INFO', `${server.players.length} of ${server.maxPlayers} players online: ${server.players.map(p => p.name).join(', ')}`, 'AI Eyes');
          else if (lower === 'tps') pushLog(state, server, 'INFO', `TPS: ${server.tps} · MSPT: ${server.mspt ?? '-'} ms`, 'AI Eyes');
          else if (lower === 'plugins') pushLog(state, server, 'INFO', `Plugins (${server.plugins.length}): ${server.plugins.join(', ') || 'none'}`, 'AI Eyes');
          else pushLog(state, server, 'INFO', 'Read: list, tps, plugins | Tier 1: /time, /weather, /say, /save-all | Tier 2: /kick, /ban, /whitelist | Tier 3: /fill (<=4096), /tp, /give', 'Sune');
          finishCommandRender();
        }, lower);
        return;
      }

      // Enforce the exact Gói A 3-tier + permanent seal classifier from SuneTryLive.
      const classified = window.SuneTryLive?.classifyCommand ? window.SuneTryLive.classifyCommand(raw, t) : null;
      if (classified && !classified.ok) {
        pushLog(state, server, 'INPUT', stripped, 'Agent');
        pushLog(state, server, 'ERROR', `封印 SEALED · /${stripped} · ${classified.reason}`, 'Sune Gate');
        api.toast(classified.reason, 'error');
        finishCommandRender();
        return;
      }

      if (classified && classified.ok) {
        const policyKey = classified.tool === 'send_message' ? 'messages' : classified.tier === 'moderation' ? 'moderate' : 'commands';
        const autoApproved = m.autoApproveTier1 && classified.tier === 'world';
        const digest = digestPreview(`${classified.tool}:${classified.command}`);
        authorize(policyKey, server, () => {
          pushLog(state, server, 'INPUT', '/' + classified.command, autoApproved ? 'Auto-Approve' : 'Hanko 承認');
          if (classified.verb === 'say') {
            pushLog(state, server, 'SUCCESS', `[Server] ${classified.message} · Actionbar feedback sent`, 'RCON');
          } else if (classified.verb === 'save-all') {
            pushLog(state, server, 'SUCCESS', 'Saved the game · ✦ Sune: save-all (Actionbar + chime)', 'RCON');
          } else if (classified.verb === 'kick' || classified.verb === 'ban') {
            const target = classified.tokens[1];
            if (target) m.playerOverrides[server.id] = server.players.filter(p => p.name.toLowerCase() !== target.toLowerCase());
            pushLog(state, server, 'SUCCESS', `${classified.verb === 'ban' ? 'Banned' : 'Kicked'} ${target || 'player'} · ✦ Sune: ${classified.command}`, 'RCON');
          } else {
            pushLog(state, server, 'SUCCESS', `Executed /${classified.command} · ✦ Sune: actionbar + chime sent`, 'RCON');
          }
          api.toast(t(
            autoApproved ? `Auto-approved Tier 1: /${classified.command}` : `Hanko stamped & executed: /${classified.command}`,
            autoApproved ? `Tự động duyệt Tầng 1: /${classified.command}` : `Đã đóng dấu Hanko & chạy: /${classified.command}`
          ));
          finishCommandRender();
        }, '/' + classified.command, {
          autoApproved,
          danger: classified.tier === 'moderation',
          title: `${tierLabel(classified.tier, t)} · /${classified.command}`,
          body: t(
            `Tool: ${classified.tool} · SHA-256: ${digest}. Approve to execute on ${server.name} (demo simulation).`,
            `Công cụ: ${classified.tool} · SHA-256: ${digest}. Đóng dấu để thực thi trên ${server.name} (mô phỏng demo).`
          ),
          confirmLabel: t('Stamp 承認 Approve', 'Đóng dấu 承認 Duyệt')
        });
        return;
      }

      pushLog(state, server, 'ERROR', 'Command not available in demo. Try help.', 'Server');
      finishCommandRender();
    };

    root.querySelectorAll('[data-dash-action]').forEach(b => b.addEventListener('click', () => {
      switch (b.dataset.dashAction) {
        case 'menu': m.sidebar = !m.sidebar; redraw(); break;
        case 'health': {
          const server = s();
          authorize('status', server, () => {
            pushLog(state, server, 'INFO', server.online ? `[AI Eyes] TPS ${server.tps}, MSPT ${server.mspt ?? '-'}ms, players ${server.players.length}/${server.maxPlayers}, plugins: ${server.plugins.join(', ') || 'none'}` : 'Health check: server offline', 'AI Eyes');
            api.toast(t(server.online ? 'AI Eyes check complete. Sample server is healthy.' : 'Server offline. Start it to resume monitoring.', server.online ? 'Đã đọc AI Eyes. Máy chủ mẫu hoạt động ổn định.' : 'Máy chủ ngoại tuyến. Khởi động để tiếp tục theo dõi.'));
            redraw();
          }, t('AI Eyes check', 'kiểm tra AI Eyes'));
          break;
        }
        case 'restart': restart(); break;
        case 'start': {
          const server = s();
          if (server.online || m.operation) return;
          authorize('restart', server, () => {
            m.operation = { serverId: server.id, status: 'starting' };
            pushLog(state, server, 'INFO', 'start_server() · Approved demo request', 'Hanko 承認');
            redraw();
          }, t('start server', 'khởi động máy chủ'));
          break;
        }
        case 'open-console': api.navigate('/dashboard/console'); break;
        case 'suggest-save': submitCommand('/save-all'); break;
        case 'copy-console': {
          const text = logs(state, s()).map(l => `${l.time} ${l.type} ${l.text}`).join('\n');
          if (window.SunePlaybooks) {
            window.SunePlaybooks.copyText(text, root.querySelector('.dash-console-output'), api, 'Console output copied.', 'Đã sao chép nhật ký console.');
          }
          break;
        }
        case 'clear-console': m.logs[s().id] = []; redraw(); break;
        case 'add-server': api.navigate('/connect'); break;
        case 'rename-server': m.renameServer = !m.renameServer; m.addError = ''; m.addServer = false; redraw(); break;
        case 'toggle-automation': m.automation = !m.automation; redraw(); break;
        case 'toggle-auto-approve':
          m.autoApproveTier1 = !m.autoApproveTier1;
          pushLog(state, s(), 'INFO', `Tier-1 Auto-Approve ${m.autoApproveTier1 ? 'enabled' : 'disabled'} · Sealed commands remain blocked`, 'Policy');
          api.toast(t(m.autoApproveTier1 ? 'Tier-1 Auto-Approve enabled in demo.' : 'Manual Hanko approval restored for all tiers.', m.autoApproveTier1 ? 'Đã bật Tự động duyệt Tầng 1 trong demo.' : 'Đã khôi phục duyệt Hanko thủ công cho mọi tầng.'));
          redraw();
          break;
        case 'run-automation':
          if (!m.automation) api.toast(t('Workflow is paused. Enable it first.', 'Quy trình đang tạm dừng. Hãy bật trước.'), 'warning');
          else if (s().players.length) {
            pushLog(state, s(), 'INFO', `get_online_players() -> ${s().players.length} players · Workflow waiting`, 'BYO-AI');
            api.toast(t('Condition not met. Players are still online.', 'Chưa đáp ứng điều kiện. Vẫn còn người chơi trực tuyến.'), 'warning');
            redraw();
          } else if (!s().online) api.toast(t('Server offline. Workflow is waiting.', 'Máy chủ ngoại tuyến. Quy trình đang chờ.'), 'warning');
          else submitCommand('/save-all');
          break;
        case 'save-policies':
          pushLog(state, s(), 'SUCCESS', '3-tier MCP tool policies updated · Demo workspace', 'Policy');
          api.toast(t('3-tier policies saved in this demo.', 'Đã lưu chính sách 3 tầng trong bản demo.'));
          redraw();
          break;
        case 'demo-approve-scene':
          m.demoSceneState = 'running';
          pushLog(state, s(), 'SUCCESS', 'stage_event_scene("Blood Moon Village Defense") · Hanko stamped · Connector running 4 beats locally (0 AI tokens)', 'Hanko 承認');
          api.toast(t('Storyboard approved! Host Connector is running the 60s event locally (0 AI tokens).', 'Đã duyệt Kịch bản! Host Connector đang diễn sự kiện 60s cục bộ (0 token AI).'));
          redraw();
          break;
        case 'demo-rollback-scene':
          m.demoSceneState = 'rolled_back';
          pushLog(state, s(), 'INFO', 'rollback_scene() by Shiro · bossbar removed · tagged mobs cleared · weather clear · mobGriefing restored', 'Shiro');
          api.toast(t('Scene stopped and rolled back cleanly by Shiro.', 'Shiro đã dừng khẩn cấp và hoàn tác thế giới sạch sẽ.'));
          redraw();
          break;
        case 'demo-reset-scene':
          m.demoSceneState = 'pending';
          redraw();
          break;
        case 'cycle-theme': api.setTheme(state.theme === 'light' ? 'dark' : state.theme === 'dark' ? 'system' : 'light'); break;
        case 'language': api.setLang(state.lang === 'en' ? 'vi' : 'en'); break;
      }
    }));

    root.querySelectorAll('[data-dash-server]').forEach(el => el.addEventListener('change', () => { state.selectedServerId = el.value; m.menu = null; m.search = ''; redraw(); }));
    root.querySelectorAll('[data-dash-select]').forEach(el => el.addEventListener('click', () => { state.selectedServerId = el.dataset.dashSelect; m.search = ''; api.navigate('/dashboard/overview'); }));
    root.querySelectorAll('[data-dash-theme]').forEach(el => el.addEventListener('click', () => api.setTheme(el.dataset.dashTheme)));
    root.querySelectorAll('[data-dash-language]').forEach(el => el.addEventListener('change', () => api.setLang(el.value)));
    root.querySelectorAll('[data-dash-policy]').forEach(el => el.addEventListener('change', () => { policiesFor(state, s().id)[el.dataset.dashPolicy] = el.value; }));
    root.querySelectorAll('[data-dash-mod]').forEach(el => el.addEventListener('change', () => {
      const slug = el.dataset.dashMod;
      if (!Array.isArray(m.allowedMods)) m.allowedMods = [];
      if (el.checked && !m.allowedMods.includes(slug)) m.allowedMods.push(slug);
      if (!el.checked) m.allowedMods = m.allowedMods.filter(item => item !== slug);
      pushLog(state, s(), 'INFO', `Mod allowlist updated: [${m.allowedMods.join(', ') || 'vanilla only'}]`, 'Policy');
      redraw();
    }));
    root.querySelectorAll('[data-dash-filter]').forEach(el => el.addEventListener('click', () => { m.filter = el.dataset.dashFilter; redraw(); }));
    root.querySelectorAll('[data-dash-console-filter]').forEach(el => el.addEventListener('click', () => { m.consoleFilter = el.dataset.dashConsoleFilter; redraw(); }));
    root.querySelectorAll('[data-dash-player-menu]').forEach(el => el.addEventListener('click', () => { m.menu = m.menu === el.dataset.dashPlayerMenu ? null : el.dataset.dashPlayerMenu; redraw(); }));
    root.querySelectorAll('[data-dash-player-message]').forEach(el => el.addEventListener('click', () => { if (!allowed('messages')) return; m.messagePlayer = m.messagePlayer === el.dataset.dashPlayerMessage ? null : el.dataset.dashPlayerMessage; m.menu = null; redraw(); }));
    root.querySelectorAll('[data-dash-fill]').forEach(el => el.addEventListener('click', () => {
      m.prefillCmd = el.dataset.dashFill;
      const input = root.querySelector('[name="command"]');
      if (input) { input.value = el.dataset.dashFill; input.focus(); }
    }));
    root.querySelectorAll('[data-dash-copy-prompt]').forEach(el => el.addEventListener('click', () => {
      const codeEl = root.querySelector(`#${el.dataset.dashCopyPrompt}`);
      if (codeEl && window.SunePlaybooks) {
        window.SunePlaybooks.copyText(codeEl.textContent || '', codeEl, api, 'Prompt copied. Paste into your AI client.', 'Đã sao chép prompt. Dán vào AI client của bạn.');
      }
    }));
    root.querySelectorAll('[data-dash-try-cmd]').forEach(el => el.addEventListener('click', () => {
      m.prefillCmd = el.dataset.dashTryCmd || '';
      api.navigate('/dashboard/console');
    }));

    const search = root.querySelector('[data-dash-search]');
    if (search) search.addEventListener('input', () => { const cursor = search.selectionStart; m.search = search.value; redraw(); const next = root.querySelector('[data-dash-search]'); if (next) { next.focus(); try { next.setSelectionRange(cursor, cursor); } catch (_) {} } });

    root.querySelectorAll('[data-dash-moderate]').forEach(el => el.addEventListener('click', () => {
      if (!allowed('moderate')) return;
      const player = el.dataset.player, action = el.dataset.dashModerate;
      m.menu = null;
      if (action === 'whitelist') {
        const server = s();
        authorize('moderate', server, () => {
          pushLog(state, server, 'SUCCESS', 'whitelist add ' + player + ' · Tier 2 Hanko stamped', 'Hanko 承認');
          api.toast(t(player + ' added to demo whitelist.', 'Đã thêm ' + player + ' vào danh sách trắng demo.'));
          redraw();
        }, t('whitelist change', 'thay đổi danh sách trắng'));
        return;
      }
      const targetServer = s();
      api.confirm({
        title: t(`Tier 2 Moderation · ${action === 'ban' ? 'Ban' : 'Kick'} ${player}?`, `Tầng 2 Kiểm duyệt · ${action === 'ban' ? 'Cấm' : 'Ngắt kết nối'} ${player}?`),
        body: t('Single-player target verified. This player will be removed from the demo session and logged.', 'Đã xác minh mục tiêu đơn lẻ. Người chơi sẽ được xóa khỏi phiên demo và ghi nhật ký.'),
        confirmLabel: t(action === 'ban' ? 'Stamp Ban' : 'Stamp Kick', action === 'ban' ? 'Đóng dấu Cấm' : 'Đóng dấu Kick'),
        danger: true,
        onConfirm: () => {
          if (state.selectedServerId !== targetServer.id || state.route !== boundRoute) return;
          m.playerOverrides[targetServer.id] = targetServer.players.filter(p => p.name !== player);
          pushLog(state, targetServer, 'SUCCESS', action + ' ' + player + ' · Tier 2 Hanko stamped', 'Hanko 承認');
          api.toast(t('Player action recorded.', 'Đã ghi nhận thao tác với người chơi.'));
          redraw();
        }
      });
    }));

    root.querySelectorAll('[data-dash-form]').forEach(form => form.addEventListener('submit', event => {
      event.preventDefault();
      const values = new FormData(form);
      if (form.dataset.dashForm === 'companion') {
        const question = String(values.get('question') || '').trim().slice(0, 300);
        if (!question) return;
        const normalized = question.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd');
        let intent = 'unsupported';
        if (/(health|status|tps|mspt|plugin|memory|cpu|ping|tinh trang|hieu suat|bo nho)/.test(normalized)) intent = 'health';
        else if (/(player|online|nguoi choi|truc tuyen)/.test(normalized)) intent = 'players';
        else if (/(backup|sao luu|checklist|bao tri|maintenance)/.test(normalized)) intent = 'backup';
        if (/(^|\s)(restart|stop|ban|kick|delete|restore|say|save-all)(\s|$)/.test(normalized) || /(khoi dong|dung may|xoa tep|cam nguoi)/.test(normalized)) intent = 'unsupported';
        if (intent === 'health' || intent === 'players') authorize(intent === 'health' ? 'status' : 'players', s(), () => reply(intent, question), t('read server sample', 'đọc dữ liệu máy chủ mẫu'));
        else reply(intent, question);
      }
      if (form.dataset.dashForm === 'command') submitCommand(String(values.get('command') || ''));
      if (form.dataset.dashForm === 'message') {
        const server = s(), message = String(values.get('message') || '').trim().slice(0, 300);
        if (!message) return;
        authorize('messages', server, () => {
          pushLog(state, server, 'INFO', `tell ${form.dataset.player} ${message}`, 'Hanko 承認');
          m.messagePlayer = null;
          api.toast(t('Demo message sent.', 'Đã gửi tin nhắn demo.'));
          redraw();
        }, t('message', 'tin nhắn'));
      }
      if (form.dataset.dashForm === 'add-server') {
        const name = String(values.get('name') || '').trim();
        if (!name) return;
        if (allServers(state).some(x => x.name.toLowerCase() === name.toLowerCase())) { m.addError = t('This name is already in use.', 'Tên này đã được sử dụng.'); redraw(); return; }
        const id = 'demo-' + Date.now();
        if (!state.data) state.data = {};
        if (!state.data.servers) state.data.servers = Object.values(defaults);
        state.data.servers.push(Object.assign({}, defaults.archive, { id, name, world: 'new_world' }));
        m.addServer = false;
        api.toast(t('Demo server added. No host connected.', 'Đã thêm máy chủ demo. Chưa kết nối host.'));
        redraw();
      }
      if (form.dataset.dashForm === 'rename-server') {
        const name = String(values.get('name') || '').trim();
        if (!name) return;
        if (allServers(state).some(x => x.id !== s().id && x.name.toLowerCase() === name.toLowerCase())) { m.addError = t('This name is already in use.', 'Tên này đã được sử dụng.'); redraw(); return; }
        api.server().name = name;
        m.renameServer = false;
        pushLog(state, s(), 'SUCCESS', 'Server renamed to ' + name + ' · Demo workspace');
        api.toast(t('Server name updated.', 'Đã cập nhật tên máy chủ.'));
        redraw();
      }
    }));

    const commandInput = root.querySelector('[name="command"]');
    if (commandInput) {
      commandInput.addEventListener('keydown', event => {
        if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return;
        event.preventDefault();
        const history = logs(state, s()).filter(l => l.type === 'INPUT');
        let index = Number(commandInput.dataset.historyIndex || history.length);
        index = event.key === 'ArrowUp' ? Math.max(0, index - 1) : Math.min(history.length, index + 1);
        commandInput.dataset.historyIndex = index;
        commandInput.value = history[index] ? history[index].text : '';
      });
    }

    root.querySelectorAll('.dash-navigation a').forEach(el => el.addEventListener('click', () => { m.sidebar = false; m.menu = null; }));
    const onKey = event => {
      if (event.key === 'Escape' && (m.menu || m.sidebar || m.messagePlayer)) {
        const player = m.menu, wasSidebar = m.sidebar;
        m.menu = null; m.sidebar = false; m.messagePlayer = null; redraw();
        const target = wasSidebar ? root.querySelector('.dash-menu-button') : [...root.querySelectorAll('[data-dash-player-menu]')].find(el => el.dataset.dashPlayerMenu === player);
        if (target) target.focus();
      }
      if (event.key === 'Tab' && m.sidebar && matchMedia('(max-width: 767px)').matches) {
        const focusable = [...root.querySelectorAll('.dash-sidebar a, .dash-sidebar button')];
        if (event.shiftKey && document.activeElement === focusable[0]) { event.preventDefault(); focusable[focusable.length - 1].focus(); }
        else if (!event.shiftKey && document.activeElement === focusable[focusable.length - 1]) { event.preventDefault(); focusable[0].focus(); }
      }
    };
    root.addEventListener('keydown', onKey);
    if (m.menu) root.querySelector('.dash-player-menu button')?.focus();
    if (m.sidebar && matchMedia('(max-width: 767px)').matches) root.querySelector('.dash-navigation a.is-active')?.focus();
    const previousFocus = m.companion.focus;
    m.companion.focus = null;
    if (previousFocus && previousFocus.server === companionServerId && previousFocus.route === boundRoute && !m.sidebar) {
      const input = root.querySelector('[data-dash-companion-input]');
      if (input) { input.focus({ preventScroll: true }); try { input.setSelectionRange(previousFocus.start, previousFocus.end); } catch (_) {} }
    }
    if (m.operation?.serverId === companionServerId) {
      operationTimer = setTimeout(() => {
        if (state.route !== boundRoute || state.selectedServerId !== companionServerId) return;
        const source = api.server();
        Object.assign(source, { online: true, status: 'online', tps: 20, mspt: 8.2, memoryUsed: 0.8, cpu: 8, ping: 36, uptime: 'Just started', players: [] });
        delete m.companion.errors[companionServerId];
        m.operation = null;
        pushLog(state, current(state, api), 'SUCCESS', 'Server online · Simulated startup', 'Server');
        api.toast(t('Sample server is online. No host was contacted.', 'Máy chủ mẫu đã trực tuyến. Không liên hệ host thật.'));
        redraw();
      }, 900);
    }

    const schematicCleanup = window.SuneSchematicStudio
      ? window.SuneSchematicStudio.bindStudio(root, api, {
        isDemo: true,
        redraw,
        onDemoStage: compiled => {
          pushLog(state, s(), 'SUCCESS', `stage_schematic("${compiled.title}", ${compiled.totalBlocks} blocks) · Hanko stamped · //schem load sune_${compiled.slug}`, 'Hanko 承認');
        }
      })
      : () => {};

    return () => {
      accountDisposed = true;
      mcpCleanup();
      schematicCleanup();
      clearTimeout(operationTimer);
      const nextRoute = location.hash.slice(1).split('?')[0];
      if (m.operation?.serverId === companionServerId && (nextRoute !== boundRoute || state.selectedServerId !== companionServerId)) {
        const cancelledServer = current(state, api, allServers(state).find(server => server.id === companionServerId));
        pushLog(state, cancelledServer, 'INFO', 'Simulated startup cancelled after leaving the view');
        m.operation = null;
      }
      const input = root.querySelector('[data-dash-companion-input]');
      if (input) {
        m.companion.drafts[companionServerId] = input.value;
        if (document.activeElement === input) m.companion.focus = { server: companionServerId, route: boundRoute, start: input.selectionStart, end: input.selectionEnd };
      }
      root.removeEventListener('keydown', onKey);
    };
  }

  window.SuneDashboard = { render, bind };
}());
