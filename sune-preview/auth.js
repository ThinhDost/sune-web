(function () {
  'use strict';
  const ui = { resetSent: false, motionPaused: false, reducedMotion: false, draft: null };
  const authRoute = () => {
    const hash = location.hash.slice(1);
    return hash.startsWith('/') ? hash.split('?')[0] : '/';
  };
  function head(state, api) {
    const t = api.t, e = api.escape;
    return `<header class="auth-header"><a class="auth-brand" href="#/" data-auth-route="/" aria-label="Sune">${api.mark || api.icon('activity', 26)}<span>Sune</span></a><div class="auth-header-actions"><div class="auth-language" aria-label="${e(t('Language', 'Ngôn ngữ'))}"><button type="button" data-auth-lang="en" class="${state.lang === 'en' ? 'selected' : ''}" aria-pressed="${state.lang === 'en'}">EN</button><button type="button" data-auth-lang="vi" class="${state.lang === 'vi' ? 'selected' : ''}" aria-pressed="${state.lang === 'vi'}">VI</button></div><label class="auth-theme-label">${api.icon('sun', 17)}<select data-auth-theme aria-label="${e(t('Appearance', 'Giao diện'))}">${['light', 'dark', 'system'].map((mode, i) => `<option value="${mode}" ${state.theme === mode ? 'selected' : ''}>${[t('Light', 'Sáng'), t('Dark', 'Tối'), t('System', 'Hệ thống')][i]}</option>`).join('')}</select></label><a href="#/" data-auth-route="/" class="auth-back">${t('Back to website', 'Về trang chủ')}${api.icon('arrow', 16)}</a></div></header>`;
  }
  function field(api, name, label, type, placeholder, autocomplete) {
    const e = api.escape;
    return `<div class="field auth-field"><label for="auth-${name}">${e(label)}</label><div class="auth-input-wrap"><input class="input" id="auth-${name}" name="${name}" type="${type || 'text'}" placeholder="${e(placeholder || '')}" autocomplete="${autocomplete || 'off'}" required aria-describedby="auth-form-error" ${name === 'password' ? 'minlength="8"' : ''}>${type === 'password' ? `<button class="auth-show-password" type="button" data-auth-password aria-label="${e(api.t('Show password', 'Hiện mật khẩu'))}" aria-pressed="false">${api.icon('eye', 18)}</button>` : ''}</div></div>`;
  }
  function auth(state, api) {
    const t = api.t, route = state.route, creating = route === '/create', forgot = route === '/forgot';
    const title = forgot ? t('Reset your password.', 'Đặt lại mật khẩu.') : creating ? t('Create your workspace.', 'Tạo không gian làm việc.') : t('Welcome back.', 'Chào mừng trở lại.');
    const intro = forgot ? t('Enter your account email to preview the reset flow.', 'Nhập email tài khoản để xem luồng đặt lại mật khẩu.') : creating ? t('A clear place for your servers, players, and AI tools.', 'Một nơi rõ ràng để quản lý máy chủ, người chơi và công cụ AI.') : t('Your servers, your tools, your control.', 'Máy chủ, công cụ và quyền kiểm soát của bạn.');
    let form = '';
    if (forgot && ui.resetSent) {
      form = `<div class="auth-reset-success" role="status" tabindex="-1">${api.icon('mail', 30)}<h2>${t('Check your inbox', 'Kiểm tra hộp thư')}</h2><p>${t('If an account exists for this email, a reset link would arrive shortly.', 'Nếu email này có tài khoản, liên kết đặt lại mật khẩu sẽ được gửi đến trong giây lát.')}</p><div class="auth-demo-note">${t('This is a preview. No email has been sent.', 'Đây là bản xem trước. Chưa có email nào được gửi.')}</div><button type="button" class="button secondary" data-auth-reset>${t('Try another email', 'Thử email khác')}</button></div>`;
    } else {
      form = `<form class="auth-form" data-auth-form novalidate>${creating ? field(api, 'name', t('Your name', 'Tên của bạn'), 'text', t('Alex Nguyen', 'Alex Nguyễn'), 'name') : ''}${field(api, 'email', t('Email address', 'Địa chỉ email'), 'email', 'you@example.com', 'email')}${!forgot ? field(api, 'password', t('Password', 'Mật khẩu'), 'password', creating ? t('At least 8 characters', 'Ít nhất 8 ký tự') : t('Enter your password', 'Nhập mật khẩu'), creating ? 'new-password' : 'current-password') : ''}${creating ? field(api, 'workspace', t('Workspace name', 'Tên không gian làm việc'), 'text', 'Northern Studio', 'organization') : ''}${!creating && !forgot ? `<div class="auth-options"><label class="auth-checkbox"><input type="checkbox" name="remember">${t('Remember me', 'Ghi nhớ đăng nhập')}</label><a href="#/forgot" data-auth-route="/forgot">${t('Forgot password?', 'Quên mật khẩu?')}</a></div>` : ''}${creating ? `<label class="auth-checkbox auth-terms"><input type="checkbox" name="terms" required>${t('I understand this preview does not create a real account.', 'Tôi hiểu bản xem trước này không tạo tài khoản thật.')}</label>` : ''}<p id="auth-form-error" class="auth-error" role="alert" aria-live="polite"></p><button type="submit" class="button primary auth-submit">${forgot ? t('Preview reset link', 'Xem bước đặt lại') : creating ? t('Create demo workspace', 'Tạo không gian minh họa') : t('Enter demo workspace', 'Vào không gian minh họa')}${api.icon('arrow', 18)}</button></form>`;
    }
    return `<div class="auth-page">${head(state, api)}<main id="main-content" class="auth-main" tabindex="-1"><section class="auth-content"><div class="eyebrow">${t('SUNE / ACCOUNT', 'SUNE / TÀI KHOẢN')}</div><h1>${title}</h1><p class="auth-intro">${intro}</p>${form}<div class="auth-switch">${forgot ? `<a href="#/signin" data-auth-route="/signin">${api.icon('arrow', 16)}${t('Back to sign in', 'Quay lại đăng nhập')}</a>` : creating ? `${t('Already have an account?', 'Đã có tài khoản?')} <a href="#/signin" data-auth-route="/signin">${t('Sign in', 'Đăng nhập')}</a>` : `${t('New to Sune?', 'Bạn mới dùng Sune?')} <a href="#/create" data-auth-route="/create">${t('Create an account', 'Tạo tài khoản')}</a>`}</div><p class="auth-demo-note">${t('Interactive design preview. No real account, credentials, or email are submitted.', 'Bản xem trước tương tác. Không gửi tài khoản, thông tin đăng nhập hay email thật.')}</p></section></main><footer class="auth-footer"><span>${t('A calm control layer for Minecraft operations.', 'Lớp điều khiển rõ ràng cho máy chủ Minecraft.')}</span><a href="#/design" data-auth-route="/design">${t('Design system', 'Hệ thống thiết kế')}${api.icon('external', 14)}</a></footer></div>`;
  }
  const stateDefinitions = [
    ['server', 'No servers connected yet.', 'Chưa kết nối máy chủ.', 'Connect your first Minecraft server to monitor its health and choose MCP tools.', 'Kết nối máy chủ Minecraft đầu tiên để theo dõi tình trạng và chọn công cụ MCP.', 'Connect server', 'Kết nối máy chủ', 'connect'],
    ['users', 'No players online.', 'Không có người chơi trực tuyến.', 'Your server is quiet. Player sessions will appear here when someone joins.', 'Máy chủ đang vắng. Phiên chơi sẽ hiện ở đây khi có người tham gia.', 'Refresh players', 'Làm mới danh sách', 'refresh'],
    ['terminal', 'No recent commands.', 'Chưa có lệnh gần đây.', 'Commands and their results will appear here. Open the console to get started.', 'Lệnh và kết quả sẽ hiện ở đây. Mở bảng điều khiển để bắt đầu.', 'Open console', 'Mở bảng điều khiển', 'console'],
    ['server', 'Server offline', 'Máy chủ ngoại tuyến', 'Boreal Survival is stopped. Review the server before requesting a start.', 'Boreal Survival đã dừng. Kiểm tra máy chủ trước khi yêu cầu khởi động.', 'Request start', 'Yêu cầu khởi động', 'start'],
    ['refresh', 'Server restarting', 'Máy chủ đang khởi động lại', 'Boreal Survival is reconnecting. Commands are temporarily unavailable.', 'Boreal Survival đang kết nối lại. Tạm thời chưa thể gửi lệnh.', 'View console', 'Xem bảng điều khiển', 'console'],
    ['activity', 'Connection failed', 'Kết nối thất bại', 'The host did not respond. Check the host address and connection credentials.', 'Host chưa phản hồi. Kiểm tra địa chỉ host và thông tin kết nối.', 'Retry connection', 'Thử kết nối lại', 'retry'],
    ['lock', 'Session expired', 'Phiên đăng nhập hết hạn', 'Sign in again to continue. Unsaved commands have not been submitted.', 'Đăng nhập lại để tiếp tục. Lệnh chưa lưu chưa được gửi.', 'Sign in again', 'Đăng nhập lại', 'signin'],
    ['zap', 'MCP client disconnected', 'Client MCP mất kết nối', 'The dashboard is available, but your AI client cannot access MCP tools.', 'Trang quản trị vẫn hoạt động, nhưng client AI chưa thể dùng công cụ MCP.', 'Reconnect client', 'Kết nối lại client', 'reconnect'],
    ['shield', 'Permission denied', 'Không có quyền truy cập', 'Your current role cannot run this tool. Ask a workspace admin to review access.', 'Vai trò hiện tại không được dùng công cụ này. Nhờ quản trị viên xem lại quyền.', 'Request access', 'Yêu cầu quyền', 'access'],
    ['terminal', 'Command failed', 'Lệnh thất bại', 'save-all returned a host timeout. Inspect the error before trying again.', 'save-all gặp lỗi host không phản hồi. Xem lỗi trước khi thử lại.', 'Inspect error', 'Xem lỗi', 'inspect']
  ];
  function specimens(state, api) {
    const t = api.t;
    return `<section class="auth-specimens"><div class="eyebrow">${t('INTERACTION LANGUAGE', 'NGÔN NGỮ TƯƠNG TÁC')}</div><h2>${t('Fast feedback. Clear consequences.', 'Phản hồi nhanh. Tác động rõ ràng.')}</h2><div class="auth-button-specs">${['default', 'hover', 'pressed', 'focus', 'loading'].map((s) => `<div><span class="mono auth-spec-label">${{default:t('Default','Mặc định'),hover:t('Hover','Di chuột'),pressed:t('Pressed','Nhấn'),focus:t('Focus','Tiêu điểm'),loading:t('Loading','Đang tải')}[s]}</span><button type="button" class="button primary auth-sample-${s}" data-auth-spec="${s}" ${s === 'loading' ? 'disabled aria-busy="true"' : ''}>${s === 'loading' ? `<span class="auth-spinner" aria-hidden="true"></span>${t('Checking…','Đang kiểm tra…')}` : t('Run health check','Kiểm tra tình trạng')}</button></div>`).join('')}</div><div class="auth-spec-two"><div><label for="auth-focus-sample">${t('Keyboard focus', 'Tiêu điểm bàn phím')}</label><input id="auth-focus-sample" class="input auth-sample-focus" value="Boreal Survival" aria-label="${t('Focused input example', 'Ví dụ ô nhập có tiêu điểm')}"><p class="auth-spec-help">${t('Tab through the page. Focus stays visible; controls respond in 160–220ms.', 'Dùng Tab để di chuyển. Tiêu điểm luôn rõ; điều khiển phản hồi trong 160–220ms.')}</p><button type="button" class="button secondary" data-auth-toast>${api.icon('check',18)}${t('Preview success toast','Xem thông báo thành công')}</button></div><div><label for="auth-server-example">${t('Server switcher', 'Chọn máy chủ')}</label><select id="auth-server-example" class="input" data-auth-server><option>Boreal Survival · 3 / 50</option><option>Frostbound Creative · 1 / 20</option><option>Archive Test · ${t('Offline','Ngoại tuyến')}</option></select><div class="auth-player-example"><div>${api.icon('users',20)}<strong>Frostbyte</strong><span class="badge online">${t('Admin','Quản trị viên')}</span></div><div class="auth-menu-wrap"><button type="button" class="button ghost" data-auth-player-menu aria-expanded="false" aria-label="${t('Player actions','Thao tác người chơi')}">${api.icon('more',20)}</button><div class="auth-player-menu" data-auth-menu hidden><button type="button" data-auth-player-action="message">${t('Message','Nhắn tin')}</button><button type="button" data-auth-player-action="details">${t('View details','Xem chi tiết')}</button><button type="button" data-auth-player-action="kick">${t('Kick · approval required','Mời ra · cần phê duyệt')}</button><button type="button" data-auth-player-action="ban">${t('Ban · approval required','Cấm · cần phê duyệt')}</button></div></div></div></div></div><div class="auth-confirm-spec"><div><span class="badge warning">${t('APPROVAL REQUIRED','CẦN PHÊ DUYỆT')}</span><h3>${t('Restart Boreal Survival?','Khởi động lại Boreal Survival?')}</h3><p>${t('3 players are currently online. Restarting will disconnect them. Review the server and confirm explicitly.', 'Hiện có 3 người chơi trực tuyến. Khởi động lại sẽ ngắt kết nối của họ. Hãy kiểm tra máy chủ và xác nhận rõ ràng.')}</p></div><button type="button" class="button danger" data-auth-confirm>${api.icon('refresh',18)}${t('Preview confirmation','Xem bước xác nhận')}</button></div></section>`;
  }
  function states(state, api) {
    const t = api.t;
    return `<div class="states-page">${head(state,api)}<main id="main-content" class="auth-wide" tabindex="-1"><div class="eyebrow">${t('PRODUCT STATES / DEMO', 'TRẠNG THÁI SẢN PHẨM / MINH HỌA')}</div><h1>${t('Every state has a next step.', 'Mỗi trạng thái đều có bước tiếp theo.')}</h1><p class="auth-wide-intro">${t('Quiet, useful feedback for empty workspaces, interrupted connections, and guarded actions.', 'Phản hồi rõ ràng, hữu ích khi chưa có dữ liệu, mất kết nối hoặc thao tác cần kiểm soát.')}</p><div class="auth-states-grid">${stateDefinitions.map((d,i) => `<article class="auth-state-card ${i < 3 ? 'auth-state-empty' : ''}"><div class="auth-state-icon">${api.icon(d[0],24)}<span class="mono">${String(i+1).padStart(2,'0')}</span></div><h2>${t(d[1],d[2])}</h2><p>${t(d[3],d[4])}</p><button type="button" class="button ${i < 3 ? 'secondary' : 'ghost'}" data-auth-state="${d[7]}">${t(d[5],d[6])}${api.icon('arrow',16)}</button></article>`).join('')}</div>${specimens(state,api)}<div class="auth-demo-note">${t('All states use sample data. These controls never contact a Minecraft server.', 'Mọi trạng thái dùng dữ liệu minh họa. Các điều khiển không kết nối với máy chủ Minecraft.')}</div></main></div>`;
  }
  function flow(api) {
    const t = api.t;
    return `<div class="auth-motion-flow ${ui.motionPaused ? 'is-paused' : ''} ${ui.reducedMotion ? 'is-reduced' : ''}"><svg class="auth-motion-path" viewBox="0 0 1000 100" preserveAspectRatio="none" aria-hidden="true"><path d="M90 35 C175 35 165 65 320 65 S510 35 580 35 S740 65 900 65" fill="none" stroke="currentColor" stroke-width="2"/><path d="M900 83 C680 83 490 92 90 83" fill="none" stroke="currentColor" stroke-width="1" stroke-dasharray="4 6"/><circle class="auth-motion-packet" cx="90" cy="35" r="5" fill="currentColor"/></svg><div class="auth-flow-node">${api.icon('zap',24)}<strong>${t('AI client','Client AI')}</strong><span>get_server_status()</span></div><div class="auth-flow-node auth-flow-sune">${api.mark || api.icon('activity',24)}<strong>Sune MCP</strong><span>${t('Permission check','Kiểm tra quyền')}</span></div><div class="auth-flow-node">${api.icon('shield',24)}<strong>${t('Host admin','Quản trị host')}</strong><span>${t('Tool routing','Định tuyến công cụ')}</span></div><div class="auth-flow-node">${api.icon('server',24)}<strong>Boreal Survival</strong><span>${t('Online · 19.9 TPS','Trực tuyến · 19.9 TPS')}</span></div></div>`;
  }
  function design(state, api) {
    const t=api.t;
    const colors=[['Background','#F7FAFC','#0E1822'],['Surface','#FFFFFF','#162532'],['Text','#142330','#F0F6FA'],['Muted','#536879','#AEC2D1'],['Border','#D7E1E8','#304552'],['Ice','#D9EFFB','#203D50'],['Action','#17658C','#9CD7F5'],['Online','#257553','#8DD9B1'],['Warning','#8A5B16','#E8C079'],['Error','#AD3D43','#F0A0A4']];
    const role={Background:t('Background','Nền'),Surface:t('Surface','Bề mặt'),Text:t('Text','Chữ'),Muted:t('Secondary text','Chữ phụ'),Border:t('Border','Đường viền'),Ice:t('Ice accent','Điểm nhấn băng'),Action:t('Action','Thao tác'),Online:t('Online','Trực tuyến'),Warning:t('Warning','Cảnh báo'),Error:t('Error','Lỗi')};
    const phases=[['00–02s',t('Request','Yêu cầu'),t('The AI client sends a tool call into Sune.','Client AI gửi yêu cầu công cụ đến Sune.')],['02–03s',t('Validate','Kiểm tra'),t('Sune checks the tool, role, and server boundary.','Sune kiểm tra công cụ, vai trò và phạm vi máy chủ.')],['03–05s',t('Execute','Thực thi'),t('The host adapter routes the permitted call.','Adapter host định tuyến yêu cầu được phép.')],['05–08s',t('Respond','Phản hồi'),t('The response returns; status and console update.','Phản hồi quay lại; trạng thái và bảng điều khiển cập nhật.')]];
    return `<div class="design-page">${head(state,api)}<main id="main-content" class="auth-wide" tabindex="-1"><div class="eyebrow">${t('FROSTED INFRASTRUCTURE / DESIGN SYSTEM','HẠ TẦNG BĂNG TUYẾT / HỆ THỐNG THIẾT KẾ')}</div><h1>${t('Calm by design. Precise in use.','Thiết kế bình tĩnh. Sử dụng chính xác.')}</h1><p class="auth-wide-intro">${t('Editorial on the outside. Operational at its core. Sune borrows visual discipline, then builds its own identity around routing and real server tools.','Editorial bên ngoài, vận hành ở cốt lõi. Sune học tính kỷ luật thị giác và tạo bản sắc riêng bằng định tuyến cùng công cụ máy chủ thực tế.')}</p><section class="auth-design-section"><div class="auth-design-heading"><h2>${t('One palette, two environments.','Một bảng màu, hai môi trường.')}</h2><span class="mono">${t('LIGHT / DARK','SÁNG / TỐI')}</span></div><div class="auth-token-grid">${colors.map(c=>`<div class="auth-token"><div class="auth-color-pair"><span style="background:${c[1]}"></span><span style="background:${c[2]}"></span></div><strong>${role[c[0]]}</strong><code>${c[1]} / ${c[2]}</code></div>`).join('')}</div></section><section class="auth-design-section auth-type-section"><div><span class="eyebrow">NEWSREADER / 400</span><div class="auth-serif-sample">${t('Your server, clearly in view.','Máy chủ của bạn, rõ ràng trong tầm mắt.')}</div><p>${t('Marketing: 64/68px desktop, 48/52px tablet, 40/44px mobile. Section headings: 44/48px.','Marketing: 64/68px desktop, 48/52px tablet, 40/44px mobile. Tiêu đề phần: 44/48px.')}</p></div><div><span class="eyebrow">GEIST / 400 · 500 · 600</span><h3>${t('Operations stay readable.','Vận hành luôn dễ đọc.')}</h3><p>${t('Body 16/24px. UI 14/20px. Functional headings 28/36px. Flexible labels support English and Vietnamese.','Nội dung 16/24px. Giao diện 14/20px. Tiêu đề thao tác 28/36px. Nhãn linh hoạt hỗ trợ tiếng Anh và tiếng Việt.')}</p><span class="eyebrow">GEIST MONO / 400</span><pre class="auth-code-sample">14:32:08 INFO  Saved the game.\nget_online_players() → 3</pre></div></section><section class="auth-design-section"><h2>${t('Space and structure.','Khoảng cách và cấu trúc.')}</h2><div class="auth-spacing-row">${[4,8,12,16,24,32,48,64,96].map(n=>`<div><span style="height:${n}px"></span><code>${n}</code></div>`).join('')}</div><p class="auth-spec-help">${t('Radius 4 / 8 / 16px. Pill for compact controls. Borders 1px. Focus 2px + 2px offset. Controls at least 44px; mobile inputs 48px.','Bo góc 4 / 8 / 16px. Dạng viên cho điều khiển gọn. Viền 1px. Tiêu điểm 2px + khoảng cách 2px. Điều khiển tối thiểu 44px; ô nhập mobile 48px.')}</p></section><section class="auth-design-section"><div class="auth-design-heading"><h2>${t('Motion follows the operation.','Chuyển động đi theo thao tác.')}</h2><button class="button secondary" type="button" data-auth-motion>${api.icon(ui.motionPaused?'play':'pause',16)}${ui.motionPaused?t('Play','Phát'):t('Pause','Tạm dừng')}</button></div>${flow(api)}<div class="auth-motion-phases">${phases.map((p,i)=>`<article><span class="mono">0${i+1} / ${p[0]}</span><h3>${p[1]}</h3><p>${p[2]}</p></article>`).join('')}</div><label class="auth-checkbox auth-reduced-control"><input type="checkbox" data-auth-reduced ${ui.reducedMotion?'checked':''}>${t('Preview reduced motion: preserve the route, pause the packet.','Xem giảm chuyển động: giữ đường định tuyến, dừng gói dữ liệu.')}</label><p class="auth-spec-help">${t('UI 160–220ms · Panel 300ms · Story 700ms · Ambient 8s. System reduced-motion preference also disables ambient movement.','Giao diện 160–220ms · Panel 300ms · Câu chuyện 700ms · Nền 8s. Tùy chọn giảm chuyển động của hệ thống cũng tắt chuyển động nền.')}</p></section><section class="auth-design-section"><h2>${t('A continuous scroll story.','Câu chuyện cuộn liên tục.')}</h2><div class="auth-transform-list">${[[t('Living hero → Architecture','Hero sống → Kiến trúc'),t('The Sune anchor remains; the network resolves into four clear layers.','Điểm neo Sune được giữ; mạng chuyển thành bốn lớp rõ ràng.')],[t('Architecture → Product','Kiến trúc → Sản phẩm'),t('Console, status, and players branch out, then assemble into the dashboard.','Console, trạng thái và người chơi phân nhánh rồi ráp thành trang quản trị.')],[t('Dashboard → Permissions','Trang quản trị → Quyền truy cập'),t('Administrative paths meet explicit approval boundaries.','Đường thao tác quản trị gặp ranh giới phê duyệt rõ ràng.')],[t('Permissions → Final CTA','Quyền truy cập → CTA cuối'),t('The network simplifies into one clean Sune connection.','Mạng đơn giản hóa thành một kết nối Sune rõ ràng.')]].map((r,i)=>`<div><span class="mono">0${i+1}</span><strong>${r[0]}</strong><p>${r[1]}</p></div>`).join('')}</div><p class="auth-spec-help">${t('This storyboard specifies the complete scroll transformation. The preview demonstrates routing and section reveals; it does not implement every storyboard transition.','Storyboard này mô tả toàn bộ phép chuyển đổi khi cuộn. Bản xem trước thể hiện định tuyến và hiện nội dung; chưa triển khai mọi chuyển cảnh trong storyboard.')}</p></section><section class="auth-design-section"><h2>${t('Responsive, not simply smaller.','Thích ứng, không chỉ thu nhỏ.')}</h2><div class="auth-responsive-grid">${[['1440',t('Two-column marketing, spacious sidebar dashboard.','Marketing hai cột, trang quản trị có thanh bên rộng.')],['1280',t('Smaller gutters; preserve hero and console hierarchy.','Giảm lề; giữ thứ bậc hero và console.')],['768',t('Stack the hero. Reflow metrics. Navigation becomes a drawer.','Xếp dọc hero. Sắp lại chỉ số. Điều hướng chuyển thành ngăn mở.')],['390',t('Four-node route, usable console input, compact player rows.','Luồng bốn nút, ô nhập console dễ dùng, hàng người chơi gọn.')]].map(p=>`<article><div class="auth-breakpoint">${p[0]}<small>px</small></div><p>${p[1]}</p></article>`).join('')}</div></section>${specimens(state,api)}<footer class="auth-design-footer"><a class="button secondary" href="#/states" data-auth-route="/states">${t('Explore product states','Xem trạng thái sản phẩm')}${api.icon('arrow',18)}</a><a class="button ghost" href="#/" data-auth-route="/">${t('Back to Sune','Quay lại Sune')}</a></footer></main></div>`;
  }
  function bind(root, state, api) {
    const t = api.t;
    const route = state.route;
    const form = root.querySelector('[data-auth-form]');
    let disposed = false;
    let completed = false;
    let pending = false;
    let submitTimer;
    const active = () => !disposed && state.route === route && authRoute() === route;

    const captureDraft = () => {
      if (!form || completed) return;
      const values = {};
      form.querySelectorAll('input[name]').forEach(input => { values[input.name] = input.type === 'checkbox' ? input.checked : input.value; });
      ui.draft = { route, values, passwordVisible: form.querySelector('[name="password"]')?.type === 'text' };
    };
    if (form && ui.draft?.route === route) {
      form.querySelectorAll('input[name]').forEach(input => {
        if (!(input.name in ui.draft.values)) return;
        if (input.type === 'checkbox') input.checked = ui.draft.values[input.name];
        else input.value = ui.draft.values[input.name];
      });
      if (ui.draft.passwordVisible) {
        const password = form.querySelector('[name="password"]');
        const toggle = form.querySelector('[data-auth-password]');
        if (password) password.type = 'text';
        toggle?.setAttribute('aria-pressed', 'true');
        toggle?.setAttribute('aria-label', t('Hide password','Ẩn mật khẩu'));
      }
    } else if (ui.draft?.route !== route) ui.draft = null;

    const submit = event => {
      if (event.target !== form) return;
      event.preventDefault();
      if (!active() || pending) return;
      const error = form.querySelector('.auth-error');
      error.textContent = '';
      form.querySelectorAll('[aria-invalid]').forEach(input => input.removeAttribute('aria-invalid'));
      const email = form.querySelector('[name="email"]');
      let invalid = null;
      let message = '';
      for (const input of form.querySelectorAll('input[required]')) {
        if (input.type === 'checkbox' && !input.checked) { invalid = input; message = t('Please confirm that this is a demo workspace.','Vui lòng xác nhận đây là không gian minh họa.'); break; }
        if (input.type !== 'checkbox' && !input.value.trim()) { invalid = input; message = t('Please fill in all required fields.','Vui lòng điền đầy đủ các trường bắt buộc.'); break; }
      }
      if (!invalid && !email.validity.valid) { invalid = email; message = t('Enter a valid email address.','Nhập địa chỉ email hợp lệ.'); }
      const password = form.querySelector('[name="password"]');
      if (!invalid && password && route === '/create' && password.value.length < 8) { invalid = password; message = t('Use at least 8 characters for your password.','Mật khẩu cần ít nhất 8 ký tự.'); }
      if (invalid) { error.textContent = message; invalid.setAttribute('aria-invalid','true'); invalid.focus(); return; }
      captureDraft();
      pending = true;
      const button = form.querySelector('[type="submit"]');
      button.disabled = true;
      button.setAttribute('aria-busy','true');
      button.textContent = t('Opening preview…','Đang mở bản xem trước…');
      submitTimer = window.setTimeout(() => {
        submitTimer = null;
        if (!active() || !form.isConnected) return;
        completed = true;
        ui.draft = null;
        if (route === '/forgot') {
          ui.resetSent = true;
          api.rerender();
          root.querySelector('.auth-reset-success')?.focus({preventScroll:true});
        } else {
          if (route === '/create') state.workspaceName = form.querySelector('[name="workspace"]').value.trim();
          api.toast(t('Demo workspace opened. No account was created.','Đã mở không gian minh họa. Chưa tạo tài khoản thật.'),'success');
          api.navigate(route === '/create' ? '/connect' : '/dashboard/overview');
        }
      }, 450);
    };

    const input = event => {
      if (!form?.contains(event.target)) return;
      if (event.target.hasAttribute('aria-invalid')) {
        event.target.removeAttribute('aria-invalid');
        form.querySelector('.auth-error').textContent = '';
      }
      captureDraft();
    };

    const click = event => {
      if (!active()) return;
      let target = event.target.closest('[data-auth-route]');
      if (target) { event.preventDefault(); if (target.dataset.authRoute !== route) { ui.draft = null; ui.resetSent = false; } api.navigate(target.dataset.authRoute); return; }
      target = event.target.closest('[data-auth-lang]');
      if (target) { api.setLang(target.dataset.authLang); return; }
      target = event.target.closest('[data-auth-password]');
      if (target) {
        const password = form.querySelector('[name="password"]');
        const visible = password.type === 'password';
        password.type = visible ? 'text' : 'password';
        target.setAttribute('aria-pressed', String(visible));
        target.setAttribute('aria-label', visible ? t('Hide password','Ẩn mật khẩu') : t('Show password','Hiện mật khẩu'));
        captureDraft(); return;
      }
      if (event.target.closest('[data-auth-reset]')) { ui.resetSent = false; ui.draft = null; api.rerender(); root.querySelector('#auth-email')?.focus({preventScroll:true}); return; }
      target = event.target.closest('[data-auth-state]');
      if (target) {
        const kind = target.dataset.authState;
        const destinations = {signin:'/signin',console:'/dashboard/console',connect:'/connect',retry:'/connect',reconnect:'/docs/connect',access:'/dashboard/permissions',inspect:'/docs/troubleshooting'};
        if (destinations[kind]) api.navigate(destinations[kind]);
        else if (kind === 'start') api.confirm({title:t('Start Boreal Survival?','Khởi động Boreal Survival?'),body:t('This is a sample offline state. No server command will be sent.','Đây là trạng thái ngoại tuyến minh họa. Không gửi lệnh máy chủ thật.'),confirmLabel:t('Preview start','Xem khởi động'),onConfirm:() => { if (active()) api.toast(t('Demo start request recorded.','Đã ghi nhận yêu cầu khởi động minh họa.'),'success'); }});
        else if (kind === 'refresh') api.toast(t('Sample player list refreshed. No live server was contacted.','Đã làm mới danh sách người chơi mẫu. Chưa liên hệ máy chủ thật.'),'success');
        return;
      }
      if (event.target.closest('[data-auth-spec]')) { api.toast(t('Demo health check: Online · 19.9 TPS · 3 players.','Kiểm tra minh họa: Trực tuyến · 19.9 TPS · 3 người chơi.'),'success'); return; }
      if (event.target.closest('[data-auth-toast]')) { api.toast(t('Permissions updated in this preview.','Đã cập nhật quyền trong bản xem trước.'),'success'); return; }
      if (event.target.closest('[data-auth-confirm]')) { api.confirm({title:t('Restart Boreal Survival?','Khởi động lại Boreal Survival?'),body:t('3 players are currently online. Restarting will disconnect Frostbyte, Nova, and RedstoneFox. This preview sends no real command.','Hiện có 3 người chơi trực tuyến. Khởi động lại sẽ ngắt Frostbyte, Nova và RedstoneFox. Bản xem trước không gửi lệnh thật.'),confirmLabel:t('Restart server','Khởi động lại máy chủ'),danger:true,onConfirm:() => { if (active()) api.toast(t('Demo restart approved. No live server was affected.','Đã phê duyệt khởi động lại minh họa. Không ảnh hưởng máy chủ thật.'),'success'); }}); return; }
      target = event.target.closest('[data-auth-player-menu]');
      if (target) { const menu = target.parentElement.querySelector('[data-auth-menu]'); menu.hidden = !menu.hidden; target.setAttribute('aria-expanded',String(!menu.hidden)); if (!menu.hidden) menu.querySelector('button').focus(); return; }
      target = event.target.closest('[data-auth-player-action]');
      if (target) {
        const wrap = target.closest('.auth-menu-wrap');
        wrap.querySelector('[data-auth-menu]').hidden = true;
        wrap.querySelector('[data-auth-player-menu]').setAttribute('aria-expanded','false');
        const kind = target.dataset.authPlayerAction;
        if (['kick','ban'].includes(kind)) api.confirm({title:kind === 'kick' ? t('Kick Frostbyte?','Mời Frostbyte ra?') : t('Ban Frostbyte?','Cấm Frostbyte?'),body:t('Administrative action requires explicit approval. This is a demonstration; no player will be affected.','Thao tác quản trị cần phê duyệt rõ ràng. Đây là minh họa; không ảnh hưởng người chơi thật.'),confirmLabel:t('Approve demo action','Phê duyệt minh họa'),danger:true,onConfirm:() => { if (active()) api.toast(t('Demo action approved.','Đã phê duyệt thao tác minh họa.'),'success'); }});
        else api.toast(kind === 'message' ? t('Demo message composer ready.','Ô soạn tin nhắn minh họa đã sẵn sàng.') : t('Frostbyte · Admin · 2h 14m · 28ms','Frostbyte · Quản trị viên · 2g 14p · 28ms'),'success');
        return;
      }
      if (event.target.closest('[data-auth-motion]')) { ui.motionPaused = !ui.motionPaused; api.rerender(); }
    };
    const change = event => {
      if (!active()) return;
      if (event.target.matches('[data-auth-theme]')) { api.setTheme(event.target.value); return; }
      if (event.target.matches('[data-auth-server]')) { api.toast(t('Sample server selected: ','Đã chọn máy chủ mẫu: ') + event.target.value,'success'); return; }
      if (event.target.matches('[data-auth-reduced]')) { ui.reducedMotion = event.target.checked; api.rerender(); }
      else input(event);
    };
    const key = event => {
      if (event.key !== 'Escape') return;
      const menu = event.target.closest('[data-auth-menu]');
      if (menu && !menu.hidden) {
        menu.hidden = true;
        const toggle = menu.parentElement.querySelector('[data-auth-player-menu]');
        toggle.setAttribute('aria-expanded','false'); toggle.focus();
      }
    };
    root.addEventListener('click', click);
    root.addEventListener('change', change);
    root.addEventListener('input', input);
    root.addEventListener('keydown', key);
    root.addEventListener('submit', submit);
    return () => {
      disposed = true;
      if (submitTimer) window.clearTimeout(submitTimer);
      if (authRoute() === route && !completed) captureDraft();
      else { ui.draft = null; if (authRoute() !== route) ui.resetSent = false; }
      root.removeEventListener('click', click);
      root.removeEventListener('change', change);
      root.removeEventListener('input', input);
      root.removeEventListener('keydown', key);
      root.removeEventListener('submit', submit);
    };
  }
  window.SuneAuth={render:(state,api)=>state.route==='/states'?states(state,api):state.route==='/design'?design(state,api):auth(state,api),bind};
}());




