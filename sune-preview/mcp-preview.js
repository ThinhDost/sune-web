(function () {
  'use strict';

  // Product preview only. These addresses are reserved examples, never contacted.
  const tools = [
    ['get_server_status', 'status', 'Server status', 'Tình trạng máy chủ'],
    ['get_online_players', 'players', 'Online players', 'Người chơi trực tuyến'],
    ['read_console_logs', 'logs', 'Console logs', 'Nhật ký console'],
    ['get_operation', 'logs', 'Operation result', 'Kết quả thao tác'],
    ['send_message', 'messages', 'Send a message', 'Gửi tin nhắn'],
    ['save_world', 'commands', 'Save the world', 'Lưu thế giới'],
    ['start_server', 'restart', 'Start the server', 'Khởi động máy chủ'],
    ['restart_server', 'restart', 'Restart the server', 'Khởi động lại'],
    ['stop_server', 'stop', 'Stop the server', 'Dừng máy chủ'],
    ['kick_player', 'moderate', 'Kick a player', 'Ngắt kết nối người chơi'],
    ['ban_player', 'moderate', 'Ban a player', 'Cấm người chơi'],
    ['whitelist_player', 'moderate', 'Update whitelist', 'Đổi danh sách trắng']
  ];
  const endpoint = server => 'https://mcp.sune.example/mcp/demo-' + encodeURIComponent(server.id);
  const configuration = server => JSON.stringify({ mcpServers: { sune: { url: endpoint(server) } } }, null, 2);
  function render(state, api, server, policies) {
    const t = api.t, e = api.escape, i = api.icon;
    const readGroups = ['status', 'players', 'logs'];
    const mode = key => policies[key] === 'block' ? 'block' : readGroups.includes(key) ? 'allow' : 'approval';
    const readable = tools.filter(tool => mode(tool[1]) === 'allow').length;
    const reviewable = tools.filter(tool => mode(tool[1]) === 'approval').length;
    const existing = server.connectionMode === 'existing';
    return `<div class="mcp-preview-notice">${i('activity', 19)}<p>${t('Endpoint preview · No MCP service or client authorization is active. These example addresses cannot connect to your host.', 'Endpoint xem trước · Chưa có dịch vụ MCP hoặc cấp quyền client hoạt động. Địa chỉ ví dụ này không kết nối tới host của bạn.')}</p></div>
      <section class="mcp-instance" aria-labelledby="mcp-instance-title">
        <div class="mcp-instance-heading"><div><span class="eyebrow">MCP SERVER / ${t('SELECTED WORLD', 'THẾ GIỚI ĐÃ CHỌN')}</span><h2 id="mcp-instance-title">${e(server.name)}</h2><p>${t('One Minecraft server. One scoped MCP endpoint.', 'Một máy chủ Minecraft. Một endpoint MCP có phạm vi riêng.')}</p></div><span class="badge">${t('Demo', 'Mẫu')}</span></div>
        <div class="mcp-endpoint"><label for="mcp-public-endpoint">${t('Endpoint for your AI client', 'Endpoint dành cho AI client')}</label><div><input id="mcp-public-endpoint" class="input mono" readonly value="${e(endpoint(server))}"><button class="button secondary" data-mcp-copy="endpoint">${i('copy', 16)}${t('Copy URL', 'Sao chép URL')}</button></div><small>${t('Public Sune address · Client access will require authorization. An endpoint URL alone grants no access.', 'Địa chỉ Sune công khai · Client sẽ cần được cấp quyền. Có URL endpoint không đồng nghĩa có quyền truy cập.')}</small></div>
        <dl class="mcp-binding"><div><dt>${t('Workspace', 'Không gian làm việc')}</dt><dd>${e(state.workspaceName || 'Northern Studio')}</dd></div><div><dt>${t('Host connection', 'Kết nối host')}</dt><dd>${existing ? t('Existing MCP bridge', 'Cầu nối MCP có sẵn') : t('Sune connector preview', 'Connector Sune xem trước')}</dd></div><div><dt>${existing ? t('Host address', 'Địa chỉ host') : t('Connection path', 'Đường kết nối')}</dt><dd class="mono">${existing ? e(server.connectorEndpoint || 'https://demo-adapter.example/mcp') : t('Private connector · Enrollment preview', 'Connector riêng tư · Đăng ký mẫu')}</dd></div></dl>
      </section>
      <div class="mcp-workbench"><section class="mcp-client-config" aria-labelledby="mcp-config-title"><div class="dash-section-heading"><h2 id="mcp-config-title">${t('Connect your client', 'Kết nối client của bạn')}</h2><button class="button ghost" data-mcp-copy="config">${i('copy', 16)}${t('Copy example', 'Sao chép ví dụ')}</button></div><pre tabindex="0" aria-label="${t('Example MCP client configuration', 'Cấu hình MCP client ví dụ')}"><code>${e(configuration(server))}</code></pre><p class="dash-description">${t('Configuration shape only. Client support and sign-in will be verified when the service is built. No key is embedded in this example.', 'Chỉ minh họa cấu trúc cấu hình. Hỗ trợ client và đăng nhập sẽ được kiểm chứng khi xây dựng dịch vụ. Ví dụ không chứa khóa truy cập.')}</p><ol class="mcp-client-steps"><li>${t('Connect a host to your workspace.', 'Kết nối host vào không gian làm việc.')}</li><li>${t('Authorize your client for this server.', 'Cấp quyền client cho máy chủ này.')}</li><li>${t('Read status first; review proposed changes.', 'Đọc trạng thái trước; xem xét thay đổi được đề xuất.')}</li></ol><a class="dash-text-link" href="#/docs/connect">${t('Read the connection guide', 'Đọc hướng dẫn kết nối')}${i('arrow', 16)}</a></section>
      <section class="mcp-tool-catalog" aria-labelledby="mcp-tools-title"><div class="dash-section-heading"><h2 id="mcp-tools-title">${t('Tool access', 'Quyền công cụ')}</h2><a class="dash-text-link" href="#/dashboard/permissions">${t('Edit policies', 'Đổi chính sách')}${i('arrow', 16)}</a></div><p class="dash-description">${readable} ${t('read tools', 'công cụ đọc')} · ${reviewable} ${t('require approval', 'cần phê duyệt')} · ${t('Sample capabilities, subject to host support.', 'Khả năng mẫu, còn phụ thuộc hỗ trợ của host.')}</p><div class="mcp-tools">${tools.map(([name, key, en, vi]) => `<div class="mcp-tool"><div><strong>${t(en, vi)}</strong><code>${name}</code></div><span class="badge ${mode(key) === 'allow' ? 'online' : mode(key) === 'approval' ? 'warning' : ''}">${mode(key) === 'allow' ? t('Read', 'Đọc') : mode(key) === 'approval' ? t('Approval', 'Phê duyệt') : t('Blocked', 'Chặn')}</span></div>`).join('')}</div></section></div>
      <aside class="mcp-plan-note"><div><strong>${t('A workspace that grows with your hosts.', 'Không gian làm việc mở rộng cùng các host.')}</strong><p>${t('Plans will cover connected servers and MCP usage. Quotas, prices and billing are not active in this preview.', 'Gói dịch vụ sẽ áp dụng cho số máy chủ kết nối và mức sử dụng MCP. Hạn mức, giá và thanh toán chưa hoạt động trong bản xem trước.')}</p></div><a class="button secondary" href="#/pricing">${t('Pricing status', 'Tình trạng giá')}${i('arrow', 16)}</a></aside>`;
  }
  function bind(root, state, api) {
    let disposed = false;
    const copy = async event => {
      const button = event.target.closest('[data-mcp-copy]');
      if (!button || !root.contains(button)) return;
      const server = api.server();
      const value = button.dataset.mcpCopy === 'config' ? configuration(server) : endpoint(server);
      try {
        if (!navigator.clipboard?.writeText) throw new Error('Clipboard unavailable');
        await navigator.clipboard.writeText(value);
        if (!disposed) api.toast(api.t('Example copied. This endpoint is not active.', 'Đã sao chép ví dụ. Endpoint này chưa hoạt động.'));
      } catch {
        if (disposed) return;
        const target = root.querySelector(button.dataset.mcpCopy === 'config' ? '.mcp-client-config pre' : '#mcp-public-endpoint');
        target?.focus();
        if (target?.select) target.select();
        else if (target) { const range = document.createRange(); range.selectNodeContents(target); const selection = window.getSelection(); selection.removeAllRanges(); selection.addRange(range); }
        api.toast(api.t('Example selected. Use your device’s copy command.', 'Đã chọn ví dụ. Dùng thao tác sao chép trên thiết bị.'), 'info');
      }
    };
    root.addEventListener('click', copy);
    return () => { disposed = true; root.removeEventListener('click', copy); };
  }
  window.SuneMCP = { tools, endpoint, configuration, render, bind };
})();
