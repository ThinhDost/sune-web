(function () {
  'use strict';

  const hostTypes = ['panel', 'vps', 'rcon'];
  const outcomes = ['success', 'timeout', 'denied'];
  function draft(state) {
    if (!state.connection) state.connection = {
      step: 0, hostType: 'panel', connectionMode: 'managed', name: '', endpoint: 'https://demo-adapter.example/mcp',
      testOutcome: 'success', testStatus: 'idle', permissions: { messages: false, commands: false },
      complete: false, submitted: false, errors: {}
    };
    return state.connection;
  }
  function safeEndpoint(value) {
    const text = String(value || '').trim();
    try {
      const url = new URL(text);
      return url.username || url.password || url.search || url.hash ? '' : text;
    } catch { return /[@?#]/.test(text) ? '' : text; }
  }
  function validateEndpoint(value) {
    try {
      const url = new URL(value);
      if (url.protocol !== 'https:') return 'scheme';
      if (url.username || url.password || url.search || url.hash) return 'credentials';
      return '';
    } catch { return 'url'; }
  }
  function hostContent(t) {
    return {
      panel: [t('Host panel', 'Panel host'), 'settings', t('For a server managed through a hosting panel.', 'Cho máy chủ quản lý qua panel hosting.'), t('A host adapter must support your panel and be scoped to one server. This demo does not verify any hosting vendor or collect panel credentials.', 'Host adapter cần hỗ trợ panel của bạn và giới hạn cho một máy chủ. Demo không xác minh nhà cung cấp hosting hoặc thu thập thông tin đăng nhập panel.')],
      vps: [t('VPS / Dedicated', 'VPS / Host riêng'), 'server', t('For a server running on your own host.', 'Cho máy chủ chạy trên host riêng của bạn.'), t('Deploy an adapter under a separate service account with access only to the selected server. This wizard does not install an adapter or access your VPS.', 'Triển khai adapter bằng tài khoản dịch vụ riêng, chỉ có quyền trên máy chủ đã chọn. Wizard không cài adapter hoặc truy cập VPS của bạn.')],
      rcon: ['RCON', 'terminal', t('For a restricted Minecraft console bridge.', 'Cho cầu nối console Minecraft có giới hạn.'), t('Use a private connector and a small command allowlist. RCON alone does not guarantee health metrics, file tools, or server lifecycle controls.', 'Dùng connector riêng tư và danh sách lệnh nhỏ được phép. RCON riêng không đảm bảo có số liệu tình trạng, công cụ tệp hoặc quản lý vòng đời máy chủ.')]
    };
  }
  function body(state, api) {
    const m = draft(state), t = api.t, i = api.icon, e = api.escape;
    const hosts = hostContent(t);
    const labels = [t('Host & connection', 'Host & kết nối'), m.connectionMode === 'existing' ? t('Name & endpoint', 'Tên & endpoint') : t('Name & connector', 'Tên & connector'), t('Test the connection', 'Kiểm tra kết nối'), t('Permissions & review', 'Quyền & kiểm tra')];
    const descriptions = [t('Start with how your server is hosted.', 'Bắt đầu với cách bạn host máy chủ.'), t('Name the Minecraft server and its host-side connection.', 'Đặt tên máy chủ Minecraft và kết nối phía host.'), t('Practice a connection check without making a request.', 'Thử kiểm tra kết nối mà không gửi yêu cầu.'), t('Choose the boundaries for your demo workspace.', 'Chọn giới hạn cho không gian demo.')];
    const status = m.testStatus;
    const testCopy = {
      idle: [t('Ready for a simulated check', 'Sẵn sàng kiểm tra mô phỏng'), t('Choose a result below, then run the local simulation. Your endpoint is never contacted.', 'Chọn kết quả bên dưới rồi chạy mô phỏng cục bộ. Endpoint của bạn không được truy cập.')],
      checking: [t('Checking the sample connection…', 'Đang kiểm tra kết nối mẫu…'), t('Simulating adapter discovery and a read-only response.', 'Đang mô phỏng tìm adapter và phản hồi chỉ đọc.')],
      success: [t('Sample connection check passed', 'Kiểm tra kết nối mẫu thành công'), t('Simulated adapter response: read-only access available. Continue to review permissions.', 'Phản hồi adapter mô phỏng: có quyền chỉ đọc. Tiếp tục để kiểm tra quyền.')],
      timeout: [t('Simulated connection timed out', 'Kết nối mô phỏng quá thời gian'), t('For a real adapter, check its address and service availability. Here, select Success to practice a passing check or retry the same scenario.', 'Với adapter thật, kiểm tra địa chỉ và tình trạng dịch vụ. Tại đây, chọn Thành công để thử kiểm tra đạt hoặc thử lại cùng tình huống.')],
      denied: [t('Simulated permission denied', 'Mô phỏng bị từ chối quyền'), t('For a real adapter, review its scoped read permissions. Here, select Success to continue or retry the same scenario.', 'Với adapter thật, kiểm tra quyền đọc có giới hạn. Tại đây, chọn Thành công để tiếp tục hoặc thử lại cùng tình huống.')],
      cancelled: [t('Sample check cancelled', 'Đã hủy kiểm tra mẫu'), t('No request was made. Start another check when you are ready.', 'Không gửi yêu cầu nào. Bắt đầu kiểm tra khác khi bạn sẵn sàng.')],
      interrupted: [t('Sample check interrupted', 'Kiểm tra mẫu bị gián đoạn'), t('The previous check stopped when you left or changed the page. Run it again to continue.', 'Kiểm tra trước đã dừng khi bạn rời hoặc đổi trang. Chạy lại để tiếp tục.')]
    }[status] || [];
    const errors = {
      name: t('Enter a server name from 1 to 48 characters.', 'Nhập tên máy chủ từ 1 đến 48 ký tự.'),
      duplicate: t('A sample server already uses this name. Choose a different name.', 'Đã có máy chủ mẫu dùng tên này. Hãy chọn tên khác.'),
      scheme: t('Use an HTTPS sample URL.', 'Dùng URL mẫu HTTPS.'),
      credentials: t('Use a sample URL without passwords, tokens, query parameters, or fragments.', 'Dùng URL mẫu không có mật khẩu, token, tham số truy vấn hoặc fragment.'),
      url: t('Enter a complete sample URL, such as https://demo-adapter.example/mcp.', 'Nhập URL mẫu đầy đủ, ví dụ https://demo-adapter.example/mcp.'),
      open: t('The demo workspace could not be opened. Try again or start over to review the connection.', 'Chưa thể mở không gian demo. Thử lại hoặc bắt đầu lại để kiểm tra kết nối.')
    };
    const error = (key) => `<p class="connect-error" id="connect-${key}-error" ${m.errors[key] ? '' : 'hidden'}>${e(errors[m.errors[key]] || '')}</p>`;
    let content = '';
    const connectionChoices = `<fieldset class="connect-modes"><legend>${t('How will Sune reach your host?', 'Sune kết nối tới host của bạn bằng cách nào?')}</legend>${[['managed', t('Sune connector', 'Connector Sune'), t('Preview a connector enrolled to your workspace. No software is installed here.', 'Xem trước connector được đăng ký vào không gian làm việc. Trang này chưa cài phần mềm.')], ['existing', t('I already have an MCP server', 'Tôi đã có MCP server'), t('Bridge your existing host MCP through Sune’s endpoint and tool policies.', 'Kết nối MCP phía host có sẵn qua endpoint và chính sách công cụ của Sune.')]].map(([value, title, copy]) => `<label><input type="radio" name="connectionMode" data-connect-mode value="${value}" ${m.connectionMode === value ? 'checked' : ''}><span><strong>${title}</strong><small>${copy}</small></span></label>`).join('')}</fieldset>`;
    if (m.step === 0) content = `<fieldset class="connect-hosts"><legend class="connect-sr-only">${t('Hosting approach', 'Cách hosting')}</legend>${hostTypes.map(type => `<label class="connect-host ${type === m.hostType ? 'is-selected' : ''}"><input type="radio" name="hostType" value="${type}" data-connect-host ${type === m.hostType ? 'checked' : ''}><span class="connect-host-icon">${i(hosts[type][1], 21)}</span><span><strong>${hosts[type][0]}</strong><small>${hosts[type][2]}</small></span></label>`).join('')}</fieldset>${connectionChoices}<div class="connect-guidance">${i('shield', 19)}<p>${hosts[m.hostType][3]}</p></div><a class="text-link" href="#/docs/connect">${t('Read the connection guide', 'Đọc hướng dẫn kết nối')}${i('arrow', 16)}</a>`;
    if (m.step === 1) content = `<form data-connect-config novalidate>
      <div class="field"><label for="connect-name">${t('Server name', 'Tên máy chủ')}</label><input class="input" id="connect-name" name="serverName" data-connect-name type="text" value="${e(m.name)}" maxlength="48" autocomplete="off" required aria-invalid="${!!m.errors.name}" aria-describedby="connect-name-help connect-name-error" placeholder="${t('My Minecraft world', 'Thế giới Minecraft của tôi')}"><small id="connect-name-help">${t('A label for this sample server. Up to 48 characters.', 'Tên hiển thị cho máy chủ mẫu này. Tối đa 48 ký tự.')}</small>${error('name')}</div>
      ${m.connectionMode === 'existing' ? `<div class="field"><label for="connect-endpoint">${m.connectionMode === 'existing' ? t('Existing host MCP endpoint (example)', 'Endpoint MCP phía host có sẵn (ví dụ)') : t('Host connector address (example)', 'Địa chỉ connector phía host (ví dụ)')}</label><input class="input connect-endpoint" id="connect-endpoint" name="endpoint" data-connect-endpoint type="url" value="${e(m.endpoint)}" maxlength="240" autocomplete="off" spellcheck="false" required aria-invalid="${!!m.errors.endpoint}" aria-describedby="connect-endpoint-help connect-endpoint-error" placeholder="https://demo-adapter.example/mcp"><small id="connect-endpoint-help">${t('This address is for the host connection. Sune’s client-facing MCP endpoint is shown in the workspace. Use an HTTPS example without credentials; no request is made.', 'Địa chỉ này dành cho kết nối host. Endpoint MCP của Sune dành cho client nằm trong không gian làm việc. Dùng ví dụ HTTPS không có thông tin đăng nhập; không gửi yêu cầu mạng.')}</small>${error('endpoint')}</div>` : `<div class="connect-guidance">${i('server', 22)}<p>${t('Sune will provide a connector enrollment flow for your host. A private outbound connector does not need a public host URL. This preview does not issue an enrollment code or install software.', 'Sune sẽ cung cấp luồng đăng ký connector cho host của bạn. Connector kết nối từ host ra ngoài không cần URL host công khai. Bản xem trước chưa cấp mã đăng ký hoặc cài phần mềm.')}</p></div>`}
      <div class="connect-guidance">${i('lock', 18)}<p>${t('Do not enter passwords, API keys, or access tokens. Connection drafts stay only in this local demo session.', 'Không nhập mật khẩu, API key hoặc access token. Bản nháp kết nối chỉ nằm trong phiên demo cục bộ này.')}</p></div>
      <button class="button primary connect-form-submit" type="submit" data-connect-config-next>${t('Continue to sample test', 'Tiếp tục kiểm tra mẫu')}${i('arrow', 17)}</button>
    </form>`;
    if (m.step === 2) content = `<div class="connect-test-route" aria-hidden="true"><span>${i('globe', 24)}<small>Sune</small></span><div class="connect-test-line ${status === 'checking' ? 'is-checking' : ''}"></div><span>${i(hosts[m.hostType][1], 24)}<small>${hosts[m.hostType][0]}</small></span><div class="connect-test-line ${status === 'checking' ? 'is-checking' : ''}"></div><span>${i('server', 24)}<small>${e(m.name)}</small></span></div>
      <div class="connect-test-feedback connect-test-${status}" role="status" aria-live="polite" aria-atomic="true" tabindex="-1" data-connect-test-feedback><span class="connect-test-symbol">${status === 'checking' ? '<span class="connect-spinner" aria-hidden="true"></span>' : i(status === 'success' ? 'check' : ['denied', 'timeout'].includes(status) ? 'x' : 'activity', 23)}</span><div><h3>${testCopy[0]}</h3><p>${testCopy[1]}</p></div></div>
      <div class="field connect-test-scenario"><label for="connect-outcome">${t('Choose a simulated result', 'Chọn kết quả mô phỏng')}</label><select class="select" id="connect-outcome" data-connect-outcome ${status === 'checking' ? 'disabled' : ''}><option value="success" ${m.testOutcome === 'success' ? 'selected' : ''}>${t('Success', 'Thành công')}</option><option value="timeout" ${m.testOutcome === 'timeout' ? 'selected' : ''}>${t('Connection timeout', 'Kết nối quá thời gian')}</option><option value="denied" ${m.testOutcome === 'denied' ? 'selected' : ''}>${t('Permission denied', 'Từ chối quyền')}</option></select></div>
      <div class="connect-test-actions"><button type="button" class="button secondary" data-connect-test ${status === 'checking' ? 'disabled' : ''}>${i('refresh', 17)}${t(['timeout', 'denied', 'cancelled', 'interrupted'].includes(status) ? 'Retry sample check' : 'Run sample check', ['timeout', 'denied', 'cancelled', 'interrupted'].includes(status) ? 'Thử lại kiểm tra mẫu' : 'Chạy kiểm tra mẫu')}</button><button type="button" class="button ghost" data-connect-stop ${status === 'checking' ? '' : 'hidden'}>${t('Cancel check', 'Hủy kiểm tra')}</button></div>`;
    if (m.step === 3 && !m.complete) content = `<div class="connect-policy-row"><div>${i('eye', 20)}<span><strong>${t('Read server status & players', 'Đọc tình trạng & người chơi')}</strong><small>${t('Required for this server. Always read-only.', 'Bắt buộc cho máy chủ này. Luôn chỉ đọc.')}</small></span></div><span class="connect-policy-label is-allowed">${i('check', 15)}${t('Allowed', 'Cho phép')}</span></div>
      <label class="connect-policy-row connect-policy-option"><div>${i('terminal', 20)}<span><strong>${t('Allow world saves with approval', 'Cho phép lưu thế giới có phê duyệt')}</strong><small>${t('Optional for this server. Each save needs your approval.', 'Tùy chọn cho máy chủ này. Mỗi lần lưu cần bạn phê duyệt.')}</small></span></div><input type="checkbox" data-connect-permission="commands" ${m.permissions.commands ? 'checked' : ''}></label>
      <label class="connect-policy-row connect-policy-option"><div>${i('users', 20)}<span><strong>${t('Allow server messages with approval', 'Cho phép tin nhắn có phê duyệt')}</strong><small>${t('Optional for this server. Each message needs your approval.', 'Tùy chọn cho máy chủ này. Mỗi tin nhắn cần bạn phê duyệt.')}</small></span></div><input type="checkbox" data-connect-permission="messages" ${m.permissions.messages ? 'checked' : ''}></label>
      <div class="connect-policy-row"><div>${i('shield', 20)}<span><strong>${t('Restart, kick & ban', 'Khởi động lại, kick & ban')}</strong><small>${t('Administrative actions always require approval.', 'Thao tác quản trị luôn cần phê duyệt.')}</small></span></div><span class="connect-policy-label is-approval">${i('lock', 15)}${t('Approval', 'Phê duyệt')}</span></div>
      <div class="connect-policy-row"><div>${i('x', 20)}<span><strong>${t('Delete files', 'Xóa tệp')}</strong><small>${t('Destructive file operations remain blocked.', 'Thao tác xóa tệp vẫn bị chặn.')}</small></span></div><span class="connect-policy-label is-blocked">${i('lock', 15)}${t('Blocked', 'Bị chặn')}</span></div>
      <div class="connect-review"><span class="eyebrow">${t('REVIEW YOUR SAMPLE CONNECTION', 'KIỂM TRA KẾT NỐI MẪU')}</span><dl><div><dt>${t('Server', 'Máy chủ')}</dt><dd>${e(m.name)}</dd></div><div><dt>${t('Host', 'Host')}</dt><dd>${hosts[m.hostType][0]}</dd></div><div><dt>${t('Host address', 'Địa chỉ host')}</dt><dd class="mono">${m.connectionMode === 'existing' ? e(m.endpoint) : t('Private connector · Enrollment preview', 'Connector riêng tư · Đăng ký mẫu')}</dd></div></dl></div><a class="text-link" href="#/docs/permissions">${t('Understand tool permissions', 'Tìm hiểu quyền công cụ')}${i('arrow', 16)}</a>`;
    if (m.complete) content = `<div class="connect-success"><span class="connect-success-mark">${i('check', 30)}</span><h3>${t('Your demo connection is ready.', 'Kết nối demo của bạn đã sẵn sàng.')}</h3><p>${t('Open the workspace to explore your named sample server. It is simulated; your Minecraft host has not been connected or changed.', 'Mở không gian làm việc để khám phá máy chủ mẫu bạn vừa đặt tên. Đây là mô phỏng; host Minecraft của bạn chưa được kết nối hoặc thay đổi.')}</p><dl><div><dt>${t('Sample server', 'Máy chủ mẫu')}</dt><dd>${e(m.name)}</dd></div><div><dt>${t('Connection', 'Kết nối')}</dt><dd>${m.connectionMode === 'existing' ? t('Existing MCP bridge', 'Cầu nối MCP có sẵn') : t('Sune connector preview', 'Connector Sune xem trước')}</dd></div><div><dt>${t('Host approach', 'Cách kết nối host')}</dt><dd>${hosts[m.hostType][0]}</dd></div><div><dt>${t('World saves', 'Lưu thế giới')}</dt><dd>${m.permissions.commands ? t('Approval required', 'Cần phê duyệt') : t('Blocked', 'Bị chặn')}</dd></div><div><dt>${t('Messages', 'Tin nhắn')}</dt><dd>${m.permissions.messages ? t('Approval required', 'Cần phê duyệt') : t('Blocked', 'Bị chặn')}</dd></div><div><dt>${t('Policy', 'Chính sách')}</dt><dd>${t('Read-only access · Admin approval · File deletion blocked', 'Quyền chỉ đọc · Phê duyệt quản trị · Chặn xóa tệp')}</dd></div></dl><button type="button" class="button primary" data-connect-open ${m.submitted ? 'disabled' : ''}>${t(m.submitted ? 'Opening workspace…' : 'Open demo workspace', m.submitted ? 'Đang mở không gian…' : 'Mở không gian demo')}${i('arrow', 18)}</button>${m.errors.open ? `<p class="connect-error" role="alert" data-connect-open-error>${e(errors.open)}</p>` : ''}</div>`;
    return `<div class="connect-layout" data-connect-step="${m.step}" data-connect-complete="${m.complete}"><aside class="connect-rail"><ol aria-label="${t('Connection setup progress', 'Tiến trình thiết lập kết nối')}">${labels.map((label, index) => `<li class="${index === m.step ? 'is-current' : ''} ${index < m.step || m.complete ? 'is-done' : ''}" ${index === m.step ? 'aria-current="step"' : ''}><span class="connect-step-number" aria-hidden="true">${index < m.step || m.complete ? i('check', 15) : '0' + (index + 1)}</span><div><strong>${label}</strong><small>${t('STEP', 'BƯỚC')} ${index + 1}</small></div></li>`).join('')}</ol><p>${i('shield', 17)}${t('Local simulation.<br>No credentials collected.', 'Mô phỏng cục bộ.<br>Không thu thập thông tin đăng nhập.')}</p></aside>
      <section class="connect-step-body" aria-labelledby="connect-step-heading"><div class="connect-step-kicker">${t('STEP', 'BƯỚC')} ${m.step + 1} / 4 ${m.complete ? '· ' + t('COMPLETE', 'HOÀN TẤT') : ''}</div><h2 id="connect-step-heading" tabindex="-1" data-connect-heading>${m.complete ? t('Ready to explore.', 'Sẵn sàng khám phá.') : labels[m.step]}</h2><p class="connect-step-description">${m.complete ? t('A connection preview, with boundaries you chose.', 'Kết nối mẫu với giới hạn do bạn chọn.') : descriptions[m.step]}</p><div class="connect-step-content">${content}</div>
      <div class="connect-navigation">${m.step > 0 && !m.complete ? `<button type="button" class="button secondary" data-connect-back>${i('arrow', 16)}${t('Back', 'Quay lại')}</button>` : ''}<button type="button" class="button ghost" data-connect-cancel>${t('Cancel setup', 'Hủy thiết lập')}</button><button type="button" class="button ghost connect-start-over" data-connect-reset>${t('Start over', 'Bắt đầu lại')}</button>${m.step !== 1 && !m.complete ? `<button type="button" class="button primary" data-connect-next ${m.step === 2 && status !== 'success' ? 'disabled aria-describedby="connect-test-required"' : ''}>${t(m.step === 3 ? 'Create demo connection' : 'Continue', m.step === 3 ? 'Tạo kết nối demo' : 'Tiếp tục')}${i('arrow', 17)}</button>` : ''}</div>${m.step === 2 ? `<p class="connect-next-note" id="connect-test-required">${t('A passing simulated check is required to continue.', 'Cần kiểm tra mô phỏng thành công để tiếp tục.')}</p>` : ''}</section></div>`;
  }

  window.SuneConnect = {
    render(state, api) {
      if(!api.demoMode())return window.SuneLive.renderConnect(state,api);
      const t = api.t;
      const content = `<div class="wrap connect-container"><div class="connect-intro"><div class="eyebrow">${t('CONNECT / A GUIDED PREVIEW', 'KẾT NỐI / TRẢI NGHIỆM CÓ HƯỚNG DẪN')}</div><h1>${t('Your world.<br>Your boundaries.', 'Thế giới của bạn.<br>Giới hạn do bạn chọn.')}</h1><p>${t('Connect a Minecraft host to your workspace, then share a scoped Sune MCP endpoint with your AI client. This four-step preview is simulated.', 'Kết nối host Minecraft vào không gian làm việc, rồi cấp endpoint MCP của Sune cho AI client. Bản xem trước bốn bước này được mô phỏng.')}</p></div><div class="connect-flow" data-connect-flow>${body(state, api)}</div></div>`;
      return window.SunePublic.page(state, api, { active: 'connect', className: 'connect-page', content });
    },
    bind(root, state, api) {
      if(!api.demoMode())return window.SuneLive.bind(root,state,api);
      const shellCleanup = window.SunePublic.bind(root, state, api);
      const flow = root.querySelector('[data-connect-flow]');
      if (!flow) return shellCleanup || (() => {});
      let timer = null, generation = 0, disposed = false;
      const m = draft(state);
      if (m.testStatus === 'checking') m.testStatus = 'interrupted';
      // A saved completion can reopen its existing sample server; the API reuses this id.
      if (m.complete && m.completedServerId && (state.data?.servers || []).some(server => server.id === m.completedServerId)) {
        m.submitted = false;
      }
      const active = () => !disposed && flow.isConnected && root.contains(flow);
      function stopTest(status = 'interrupted') {
        if (timer !== null) clearTimeout(timer);
        timer = null;
        generation++;
        if (m.testStatus === 'checking') m.testStatus = status;
      }
      function redraw(focus = '') {
        if (!active()) return;
        flow.innerHTML = body(state, api);
        if (focus) flow.querySelector(focus)?.focus({ preventScroll: false });
      }
      function go(step) {
        stopTest();
        m.step = step;
        m.errors = {};
        redraw('[data-connect-heading]');
      }
      function config(form) {
        const name = form.querySelector('[data-connect-name]').value.trim();
        const endpoint = m.connectionMode === 'existing' ? form.querySelector('[data-connect-endpoint]').value.trim() : '';
        m.errors = {};
        if (!name || name.length > 48) m.errors.name = 'name';
        else if ((state.data?.servers || []).some(server => String(server.name || '').trim().toLocaleLowerCase() === name.toLocaleLowerCase())) m.errors.name = 'duplicate';
        const endpointError = m.connectionMode === 'existing' ? validateEndpoint(endpoint) : '';
        if (endpointError) m.errors.endpoint = endpointError;
        m.name = name.slice(0, 48);
        m.endpoint = safeEndpoint(endpoint);
        if (Object.keys(m.errors).length) {
          redraw(m.errors.name ? '[data-connect-name]' : '[data-connect-endpoint]');
          return;
        }
        m.testStatus = 'idle';
        m.complete = false;
        m.submitted = false;
        delete m.completedServerId;
        go(2);
      }
      function runTest() {
        if (!active() || m.step !== 2 || m.testStatus === 'checking') return;
        stopTest();
        const id = generation, outcome = outcomes.includes(m.testOutcome) ? m.testOutcome : 'success';
        m.testStatus = 'checking';
        redraw('[data-connect-test-feedback]');
        timer = setTimeout(() => {
          timer = null;
          if (!active() || generation !== id || m.step !== 2 || m.testStatus !== 'checking') return;
          m.testStatus = outcome;
          redraw('[data-connect-test-feedback]');
        }, matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 950);
      }
      function change(event) {
        if (!active()) return;
        const element = event.target;
        if (element.matches('[data-connect-host]') && m.step === 0 && hostTypes.includes(element.value)) {
          m.hostType = element.value;
          m.testStatus = 'idle';
          redraw(`[data-connect-host][value="${m.hostType}"]`);
        }
        if (element.matches('[data-connect-mode]') && m.step === 0 && ['managed', 'existing'].includes(element.value)) {
          m.connectionMode = element.value;
          redraw(`[data-connect-mode][value="${m.connectionMode}"]`);
        }
        if (element.matches('[data-connect-outcome]') && m.step === 2 && m.testStatus !== 'checking' && outcomes.includes(element.value)) {
          m.testOutcome = element.value;
          m.testStatus = 'idle';
          redraw('[data-connect-outcome]');
        }
        if (element.matches('[data-connect-permission]') && m.step === 3 && !m.complete && ['commands', 'messages'].includes(element.dataset.connectPermission)) {
          m.permissions[element.dataset.connectPermission] = element.checked;
        }
      }
      function input(event) {
        if (!active() || m.step !== 1) return;
        if (event.target.matches('[data-connect-name]')) m.name = event.target.value.slice(0, 48);
        if (event.target.matches('[data-connect-endpoint]')) m.endpoint = safeEndpoint(event.target.value.slice(0, 240));
        if (event.target.matches('[data-connect-name], [data-connect-endpoint]')) {
          const key = event.target.matches('[data-connect-name]') ? 'name' : 'endpoint';
          delete m.errors[key];
          event.target.setAttribute('aria-invalid', 'false');
          flow.querySelector(`#connect-${key}-error`).hidden = true;
          m.testStatus = 'idle';
          m.complete = false;
        }
      }
      function click(event) {
        if (!active()) return;
        const button = event.target.closest('button');
        if (!button || !flow.contains(button) || button.disabled || button.hidden) return;
        if (button.matches('[data-connect-cancel]')) { stopTest('cancelled'); api.navigate('/'); return; }
        if (button.matches('[data-connect-reset]')) {
          stopTest();
          Object.assign(m, { step: 0, hostType: 'panel', connectionMode: 'managed', name: '', endpoint: 'https://demo-adapter.example/mcp', testOutcome: 'success', testStatus: 'idle', permissions: { messages: false, commands: false }, complete: false, submitted: false, errors: {} });
          delete m.completedServerId;
          redraw('[data-connect-heading]');
        }
        if (button.matches('[data-connect-back]') && m.step > 0 && !m.complete) go(m.step - 1);
        if (button.matches('[data-connect-test]') && m.step === 2) runTest();
        if (button.matches('[data-connect-stop]') && m.step === 2 && m.testStatus === 'checking') { stopTest('cancelled'); redraw('[data-connect-test-feedback]'); }
        if (button.matches('[data-connect-next]') && !m.complete) {
          if (m.step === 0 && hostTypes.includes(m.hostType)) go(1);
          else if (m.step === 2 && m.testStatus === 'success') go(3);
          else if (m.step === 3 && m.testStatus === 'success') { m.complete = true; redraw('[data-connect-heading]'); }
        }
        if (button.matches('[data-connect-open]') && m.complete && m.testStatus === 'success' && !m.submitted) {
          m.submitted = true;
          delete m.errors.open;
          redraw('[data-connect-open]');
          try {
            const completed = api.completeConnection({ name: m.name, hostType: m.hostType, connectionMode: m.connectionMode, endpoint: m.endpoint, permissions: { commands: !!m.permissions.commands, messages: !!m.permissions.messages } });
            if (completed === false) throw new Error('Connection preview rejected');
          } catch {
            m.submitted = false;
            m.errors.open = 'open';
            redraw('[data-connect-open]');
          }
        }
      }
      function submit(event) {
        if (!active() || m.step !== 1 || !event.target.matches('[data-connect-config]')) return;
        event.preventDefault();
        config(event.target);
      }
      flow.addEventListener('click', click);
      flow.addEventListener('change', change);
      flow.addEventListener('input', input);
      flow.addEventListener('submit', submit);
      redraw();
      return () => {
        stopTest();
        disposed = true;
        flow.removeEventListener('click', click);
        flow.removeEventListener('change', change);
        flow.removeEventListener('input', input);
        flow.removeEventListener('submit', submit);
        shellCleanup?.();
      };
    }
  };
})();
