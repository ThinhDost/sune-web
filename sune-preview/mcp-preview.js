(function () {
  'use strict';

  // Demo MCP catalog mirrors Gói A backend tools; demo endpoints are never contacted.
  const tools = [
    ['get_server_status', 'status', 'Server status & TPS/MSPT', 'Trạng thái & TPS/MSPT'],
    ['get_online_players', 'players', 'Online players', 'Người chơi trực tuyến'],
    ['read_console_logs', 'logs', 'AI Eyes logs (IP-scrubbed)', 'Log AI Eyes (đã ẩn IP)'],
    ['get_operation', 'logs', 'Operation audit status', 'Trạng thái nhật ký lệnh'],
    ['send_message', 'messages', 'Send server broadcast', 'Gửi thông báo server'],
    ['save_world', 'commands', 'Save world chunks', 'Lưu toàn bộ thế giới'],
    ['run_command (Tier 1)', 'commands', 'World time & weather', 'Lệnh thế giới (time, weather)'],
    ['run_command (Tier 2)', 'moderate', 'Moderation (single target)', 'Kiểm duyệt (từng người chơi)'],
    ['run_command (Tier 3)', 'commands', 'Operator (/fill <= 4,096)', 'Vận hành (/fill <= 4.096 block)'],
    ['stop / op / execute', 'sealed', 'Permanently sealed verbs', 'Lệnh niêm phong vĩnh viễn']
  ];

  const endpoint = server => 'https://sune-web.pages.dev/mcp/demo-' + encodeURIComponent(server.id);

  function selectedClient(state) {
    if (!state.mcpDemoClient) state.mcpDemoClient = 'antigravity';
    return window.SunePlaybooks ? window.SunePlaybooks.getClient(state.mcpDemoClient) : {
      id: 'antigravity',
      label: 'Antigravity',
      fileEn: 'mcp_config.json',
      fileVi: 'mcp_config.json',
      noteEn: 'No API key is embedded. OAuth 2.1 consent authorizes one server.',
      noteVi: 'Không nhúng khóa API. OAuth 2.1 cấp quyền riêng cho một máy chủ.',
      config: url => JSON.stringify({ mcpServers: { sune: { serverUrl: url } } }, null, 2)
    };
  }

  const configuration = (server, state) => selectedClient(state || {}).config(endpoint(server));

  function render(state, api, server, policies) {
    const t = api.t, e = api.escape, i = api.icon;
    const readGroups = ['status', 'players', 'logs'];
    const mode = key => key === 'sealed' ? 'sealed' : policies[key] === 'block' ? 'block' : readGroups.includes(key) ? 'allow' : 'approval';
    const readable = tools.filter(tool => mode(tool[1]) === 'allow').length;
    const reviewable = tools.filter(tool => mode(tool[1]) === 'approval').length;
    const existing = server.connectionMode === 'existing';
    const client = selectedClient(state);
    const clientList = window.SunePlaybooks ? window.SunePlaybooks.clients : [client];
    const configSnippet = client.config(endpoint(server));

    return `<div class="mcp-preview-notice">${i('activity', 19)}<p>${t('Demo endpoint preview. Sign in with Discord to activate a live OAuth 2.1 MCP instance bound to your own Minecraft host.', 'Endpoint xem trước trong chế độ Demo. Đăng nhập Discord để kích hoạt MCP instance OAuth 2.1 thật cho máy chủ Minecraft của bạn.')}</p></div>
      <section class="mcp-instance" aria-labelledby="mcp-instance-title">
        <div class="mcp-instance-heading"><div><span class="eyebrow">MCP SERVER / ${t('SELECTED WORLD', 'THẾ GIỚI ĐÃ CHỌN')}</span><h2 id="mcp-instance-title">${e(server.name)}</h2><p>${t('One Minecraft server. One OAuth 2.1 MCP endpoint. $0 AI markup.', 'Một máy chủ Minecraft. Một endpoint MCP OAuth 2.1. $0 phụ phí AI.')}</p></div><span class="badge">${t('Demo', 'Mẫu')}</span></div>
        <div class="mcp-endpoint"><label for="mcp-public-endpoint">${t('Endpoint for your AI client', 'Endpoint dành cho AI client')}</label><div><input id="mcp-public-endpoint" class="input mono" readonly value="${e(endpoint(server))}"><button type="button" class="button secondary" data-mcp-copy="endpoint">${i('copy', 16)}${t('Copy URL', 'Sao chép URL')}</button></div><small>${t('Scoped Sune MCP URL. Requires OAuth 2.1 client consent; the URL alone grants no access.', 'URL MCP giới hạn quyền của Sune. Client cần đồng ý OAuth 2.1; riêng URL không cấp quyền truy cập.')}</small></div>
        <dl class="mcp-binding"><div><dt>${t('Workspace', 'Không gian làm việc')}</dt><dd>${e(state.workspaceName || 'Northern Studio')}</dd></div><div><dt>${t('Host connection', 'Kết nối host')}</dt><dd>${existing ? t('Existing MCP bridge', 'Cầu nối MCP có sẵn') : t('Outbound Sune connector', 'Connector Sune chủ động')}</dd></div><div><dt>${existing ? t('Host address', 'Địa chỉ host') : t('AI Eyes & Safety', 'AI Eyes & An toàn')}</dt><dd class="mono">${existing ? e(server.connectorEndpoint || 'https://demo-adapter.example/mcp') : t('IP-scrubbed logs · 3-tier Hanko', 'Log ẩn IP · Hanko 3 tầng')}</dd></div></dl>
      </section>
      <div class="mcp-workbench">
        <section class="mcp-client-config" aria-labelledby="mcp-config-title">
          <div class="dash-section-heading"><h2 id="mcp-config-title">${t('Connect your AI client (BYO-AI)', 'Kết nối AI client của bạn (BYO-AI)')}</h2><button type="button" class="button ghost" data-mcp-copy="config">${i('copy', 16)}${t('Copy config', 'Sao chép cấu hình')}</button></div>
          <div class="dash-client-tabs" role="tablist" aria-label="${t('BYO-AI client', 'Chọn AI client')}">${clientList.map(item => `<button type="button" role="tab" aria-selected="${item.id === client.id}" class="dash-client-tab ${item.id === client.id ? 'is-active' : ''}" data-mcp-client="${e(item.id)}">${e(item.label)}</button>`).join('')}</div>
          <pre tabindex="0" aria-label="${t('MCP client configuration', 'Cấu hình MCP client')}"><code>${e(configSnippet)}</code></pre>
          <p class="dash-description">${t(client.noteEn, client.noteVi)}</p>
          <ol class="mcp-client-steps"><li>${t('Run sune-connector.mjs beside Minecraft over local RCON.', 'Chạy sune-connector.mjs cạnh Minecraft qua RCON nội bộ.')}</li><li>${t('Paste this snippet into your AI client and approve OAuth 2.1.', 'Dán cấu hình này vào AI client và xác nhận OAuth 2.1.')}</li><li>${t('Read TPS and logs freely; stamp write commands with Hanko.', 'Đọc TPS và log tự do; đóng dấu Hanko cho mọi lệnh ghi.')}</li></ol>
          <a class="dash-text-link" href="#/integrations">${t('Full BYO-AI connection guide', 'Xem hướng dẫn kết nối BYO-AI')}${i('arrow', 16)}</a>
        </section>
        <section class="mcp-tool-catalog" aria-labelledby="mcp-tools-title">
          <div class="dash-section-heading"><h2 id="mcp-tools-title">${t('Tool access', 'Quyền công cụ')}</h2><a class="dash-text-link" href="#/dashboard/permissions">${t('Edit policies', 'Đổi chính sách')}${i('arrow', 16)}</a></div>
          <p class="dash-description">${readable} ${t('read tools', 'công cụ đọc')} · ${reviewable} ${t('approval-gated', 'cần duyệt Hanko')} · ${t('Sealed verbs permanently blocked.', 'Lệnh niêm phong luôn bị chặn.')}</p>
          <div class="mcp-tools">${tools.map(([name, key, en, vi]) => {
            const m = mode(key);
            const cls = m === 'allow' ? 'online' : m === 'approval' ? 'warning' : m === 'sealed' ? 'error' : '';
            const label = m === 'allow' ? t('Read', 'Đọc') : m === 'approval' ? t('Hanko', 'Duyệt Hanko') : m === 'sealed' ? t('Sealed 封印', 'Niêm phong 封印') : t('Blocked', 'Chặn');
            return `<div class="mcp-tool"><div><strong>${t(en, vi)}</strong><code>${e(name)}</code></div><span class="badge ${cls}">${label}</span></div>`;
          }).join('')}</div>
        </section>
      </div>
      <aside class="mcp-plan-note"><div><strong>${t('Bring your own AI subscription ($0 token markup).', 'Dùng chính gói AI sẵn có của bạn ($0 phụ phí token).')}</strong><p>${t('Sune never resells LLM tokens. Your Antigravity, Claude, Codex, or Cursor plan powers the reasoning while Sune enforces Minecraft safety boundaries.', 'Sune không bán lại token LLM. Gói Antigravity, Claude, Codex hoặc Cursor lo phần suy luận, còn Sune giữ rào chắn an toàn cho Minecraft.')}</p></div><a class="button secondary" href="#/pricing">${t('BYO-AI cost model', 'Xem mô hình BYO-AI')}${i('arrow', 16)}</a></aside>`;
  }

  function bind(root, state, api) {
    let disposed = false;
    const onClick = async event => {
      const tab = event.target.closest('[data-mcp-client]');
      if (tab && root.contains(tab)) {
        state.mcpDemoClient = tab.dataset.mcpClient;
        api.rerender();
        return;
      }
      const button = event.target.closest('[data-mcp-copy]');
      if (!button || !root.contains(button) || disposed) return;
      const server = api.server();
      const isConfig = button.dataset.mcpCopy === 'config';
      const value = isConfig ? configuration(server, state) : endpoint(server);
      const target = root.querySelector(isConfig ? '.mcp-client-config pre' : '#mcp-public-endpoint');
      if (window.SunePlaybooks) {
        await window.SunePlaybooks.copyText(
          value,
          target,
          api,
          'Demo config copied. Sign in for a live endpoint.',
          'Đã sao chép mẫu cấu hình. Đăng nhập để lấy endpoint thật.'
        );
      }
    };
    root.addEventListener('click', onClick);
    return () => { disposed = true; root.removeEventListener('click', onClick); };
  }

  window.SuneMCP = { tools, endpoint, configuration, render, bind };
})();
