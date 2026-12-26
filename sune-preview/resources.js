(function () {
  'use strict';

  function link(api, href, label, type = 'text-link') {
    return `<a class="${type}" href="#${href}">${label}</a>`;
  }

  function heading(api, label, title, description, actions = '') {
    return `<header class="resource-heading"><div class="eyebrow">SUNE / ${label}</div><h1>${title}</h1><p class="resource-lead">${description}</p>${actions ? `<div class="resource-actions">${actions}</div>` : ''}</header>`;
  }

  function breadcrumbs(api, label, docs) {
    const t = api.t;
    return `<nav class="resource-breadcrumbs" aria-label="${t('Breadcrumb', 'Đường dẫn trang')}"><a href="#/">${t('Home', 'Trang chủ')}</a><span aria-hidden="true">/</span>${docs ? `<a href="#/docs">${t('Docs', 'Tài liệu')}</a><span aria-hidden="true">/</span>` : ''}<span aria-current="page">${label}</span></nav>`;
  }

  function snippet(api, id, title, code, note) {
    const t = api.t;
    return `<div class="resource-code"><div class="resource-code-head"><span>${title}</span><button type="button" data-resource-copy="${id}" aria-label="${t('Copy snippet', 'Sao chép đoạn cấu hình')}">${api.icon('copy', 15)}${t('Copy', 'Sao chép')}</button></div><pre><code id="${id}" tabindex="0">${api.escape(code)}</code></pre>${note ? `<p>${note}</p>` : ''}</div>`;
  }

  function faq(entries) {
    return `<div class="resource-faq">${entries.map(([question, answer]) => `<details><summary>${question}<span aria-hidden="true">+</span></summary><div class="resource-faq-answer">${answer}</div></details>`).join('')}</div>`;
  }

  function next(api, title, description, href, label) {
    return `<aside class="resource-next"><div><h2>${title}</h2><p>${description}</p></div>${link(api, href, label, 'button secondary')}</aside>`;
  }

  function resourceState(state) {
    if (!state.resourcesUi) state.resourcesUi = { client: 'antigravity', tier: 'all' };
    return state.resourcesUi;
  }

  function tierBadgeClass(tier) {
    if (tier === 'read') return 'is-read';
    if (tier === 'world') return 'is-world';
    if (tier === 'moderation') return 'is-mod';
    if (tier === 'operator') return 'is-op';
    return 'is-sealed';
  }

  function overview(api) {
    const t = api.t;
    const steps = [
      [
        t('Run the outbound connector beside Minecraft', 'Chạy connector chủ động ngay cạnh Minecraft'),
        t('Download sune-connector.mjs and connect it to local private RCON (127.0.0.1:25575). No port forwarding, no public RCON port, and no Minecraft mods required.', 'Tải sune-connector.mjs và nối vào RCON cục bộ (127.0.0.1:25575). Không mở port, không phơi RCON ra internet và không cần cài mod Minecraft.'),
        '/docs/connect',
        t('Read the connection guide', 'Đọc hướng dẫn kết nối')
      ],
      [
        t('Enable AI Eyes diagnostics', 'Bật bộ mắt AI Eyes đọc log và hiệu năng'),
        t('Optionally point the connector at logs/latest.log and plugins/. Sune reads TPS/MSPT, installed plugins, and console warnings while automatically replacing player IPs with [redacted-ip].', 'Tùy chọn trỏ connector tới logs/latest.log và plugins/. Sune đọc TPS/MSPT, danh sách plugin và cảnh báo console đồng thời tự động ẩn IP người chơi thành [redacted-ip].'),
        '/docs/connect',
        t('See connector settings.json', 'Xem mẫu settings.json')
      ],
      [
        t('Authorize your own AI client (BYO-AI)', 'Cấp quyền cho AI client sẵn có của bạn (BYO-AI)'),
        t('Plug your scoped /mcp/&lt;instance-id&gt; endpoint into Antigravity, Claude, Codex, or Cursor using OAuth 2.1. You use the AI plan you already pay for with $0 AI markup from Sune.', 'Gắn endpoint /mcp/&lt;instance-id&gt; vào Antigravity, Claude, Codex hoặc Cursor qua OAuth 2.1. Bạn dùng chính gói AI mình đã có với $0 phụ phí AI từ Sune.'),
        '/integrations',
        t('Copy client MCP configs', 'Sao chép cấu hình AI client')
      ],
      [
        t('Approve commands with 3-tier Hanko control', 'Duyệt lệnh với con dấu Hanko 3 tầng'),
        t('Read tools run freely. World, Moderation, and bounded Operator commands wait for your SHA-256 Hanko approval (or optional Tier-1 Auto-Approve). Destructive commands stay permanently sealed.', 'Công cụ đọc chạy tự do. Các lệnh Thế giới, Kiểm duyệt và Vận hành giới hạn chờ dấu duyệt SHA-256 Hanko (hoặc Tự động duyệt tầng 1). Lệnh phá hoại luôn bị niêm phong vĩnh viễn.'),
        '/docs/permissions',
        t('Review the 3-tier policy', 'Xem chính sách 3 tầng')
      ]
    ];
    return `${heading(
      api,
      t('QUICK START', 'BẮT ĐẦU'),
      t('Connect your AI to Minecraft without giving up control.', 'Đưa AI vào Minecraft mà không đánh mất quyền kiểm soát.'),
      t('Sune gives each Minecraft server a scoped MCP endpoint, outbound RCON bridge, IP-scrubbed AI Eyes telemetry, and SHA-256 Hanko command approval.', 'Sune cấp cho mỗi máy chủ Minecraft một endpoint MCP giới hạn quyền, cầu nối RCON chủ động, mắt đọc AI Eyes tự ẩn IP và cơ chế đóng dấu duyệt SHA-256 Hanko.'),
      link(api, '/connect', t('Connect a host', 'Kết nối host'), 'button primary') +
      link(api, '/dashboard/overview?demo=1', t('Open interactive demo', 'Mở không gian demo'), 'button secondary')
    )}
    <section class="resource-section">
      <h2>${t('Four steps from local server to governed AI.', 'Bốn bước từ máy chủ nội bộ tới AI có rào chắn.')}</h2>
      <ol class="resource-steps">${steps.map(([title, description, href, label], index) => `<li><span class="resource-step-number" aria-hidden="true">0${index + 1}</span><div><h3>${title}</h3><p>${description}</p>${link(api, href, label)}</div></li>`).join('')}</ol>
    </section>
    <section class="resource-section">
      <h2>${t('How the three layers stay isolated', 'Ba lớp kiến trúc tách biệt hoàn toàn')}</h2>
      <dl class="resource-definitions">
        <div>
          <dt>${t('Your AI client (BYO-AI)', 'AI client của bạn (BYO-AI)')}</dt>
          <dd>${t('Antigravity, Claude, Codex, or Cursor. It holds only an OAuth 2.1 access token scoped to one server, never your RCON password.', 'Antigravity, Claude, Codex hoặc Cursor. Client chỉ giữ OAuth 2.1 token giới hạn cho một máy chủ, tuyệt đối không biết mật khẩu RCON.')}</dd>
        </div>
        <div>
          <dt>${t('Sune MCP control plane', 'Lớp điều khiển Sune MCP')}</dt>
          <dd>${t('Routes JSON-RPC tools, classifies commands into 3 tiers, seals forbidden verbs, binds pending operations to a SHA-256 payload hash, and revokes tokens with instant 401 enforcement.', 'Điều phối công cụ JSON-RPC, phân loại lệnh thành 3 tầng, niêm phong lệnh cấm, ràng buộc thao tác chờ duyệt bằng mã băm SHA-256 và thu hồi quyền 401 tức thì.')}</dd>
        </div>
        <div>
          <dt>${t('Host-side outbound connector', 'Connector chủ động phía host')}</dt>
          <dd>${t('Runs on Node.js 24 beside Minecraft, talks to localhost RCON, tails logs/latest.log locally with IP redaction, and re-enforces allowedCommandTiers before executing any command.', 'Chạy trên Node.js 24 cạnh Minecraft, giao tiếp RCON nội bộ, đọc logs/latest.log kèm ẩn IP tại máy chủ và kiểm tra lại allowedCommandTiers trước khi chạy lệnh.')}</dd>
        </div>
      </dl>
    </section>
    ${next(api, t('Try ready-made Minecraft prompts.', 'Thử ngay bộ prompt mẫu cho Minecraft.'), t('Copy tested prompts for TPS diagnosis, weather events, moderation, and bounded builds.', 'Sao chép câu lệnh mẫu để soi lag TPS, đổi thời tiết, kiểm duyệt và dựng công trình an toàn.'), '/docs/playbooks', t('Open Prompt Playbooks', 'Mở bộ Prompt mẫu'))}`;
  }

  function connectionDocs(api) {
    const t = api.t;
    const settingsExample = JSON.stringify({
      origin: 'https://sune-web.pages.dev',
      rconHost: '127.0.0.1',
      rconPort: 25575,
      rconPassword: 'YOUR_PRIVATE_RCON_PASSWORD',
      enrollmentCode: 'PASTE_ONE_TIME_CODE_FROM_CONNECT_PAGE',
      collectDiagnostics: true,
      logFilePath: './logs/latest.log',
      pluginsDir: './plugins',
      allowApprovedWrites: true,
      allowedCommandTiers: ['world', 'moderation'],
      inGameFeedback: true
    }, null, 2);

    const steps = [
      [
        t('Enable private RCON on your Minecraft host', 'Bật RCON nội bộ trên máy chủ Minecraft'),
        t('In server.properties, set enable-rcon=true, rcon.port=25575, and a strong rcon.password. Bind RCON to localhost (127.0.0.1) so it is never exposed to the public internet. Works on local Paper/Spigot/Vanilla 1.20.3+ worlds and VPS hosts.', 'Trong server.properties, đặt enable-rcon=true, rcon.port=25575 và một rcon.password mạnh. Giữ RCON ở nội bộ (127.0.0.1) để không bao giờ lộ ra internet. Chạy tốt trên máy chủ Paper/Spigot/Vanilla 1.20.3+ tại máy cá nhân hoặc VPS.')
      ],
      [
        t('Create a connector draft and enroll', 'Tạo bản nháp connector và đăng ký'),
        t('Sign in with Discord on the Connect page, download sune-connector.mjs, and generate a short-lived one-time enrollment code. Save settings.json in a private directory outside Git.', 'Đăng nhập Discord tại trang Kết nối, tải sune-connector.mjs và cấp mã đăng ký một lần ngắn hạn. Lưu settings.json trong thư mục riêng ngoài Git.')
      ],
      [
        t('Start the connector with Node.js 24', 'Chạy connector bằng Node.js 24'),
        t('Run the connector once with your settings path. It exchanges the enrollment code for a rotating machine credential, sends heartbeats plus AI Eyes telemetry over outbound HTTPS, and registers the server.', 'Chạy connector với đường dẫn tệp settings. Connector tự đổi mã đăng ký lấy chứng thực máy có gia hạn tự động, gửi dữ liệu AI Eyes qua HTTPS chiều ra và hoàn tất đăng ký máy chủ.')
      ],
      [
        t('Activate a scoped MCP instance', 'Kích hoạt MCP instance riêng cho máy chủ'),
        t('Open MCP Servers in your workspace, activate the endpoint for that server, copy the client config for Antigravity, Claude, Codex, or Cursor, and approve the OAuth 2.1 consent prompt.', 'Mở mục MCP Servers trong không gian làm việc, kích hoạt endpoint cho máy chủ đó, sao chép cấu hình cho Antigravity, Claude, Codex hoặc Cursor rồi xác nhận màn hình OAuth 2.1.')
      ]
    ];

    return `${heading(
      api,
      t('CONNECTION GUIDE', 'HƯỚNG DẪN KẾT NỐI'),
      t('Outbound connector. Zero open ports.', 'Connector chủ động. Không mở port.'),
      t('Your Minecraft server connects outward to Sune over HTTPS. Private RCON credentials stay on your host and machine credentials rotate automatically before their 7-day expiry.', 'Máy chủ Minecraft kết nối ra Sune qua HTTPS. Mật khẩu RCON ở nguyên tại host của bạn và chứng thực máy tự động xoay vòng gia hạn trước hạn 7 ngày.'),
      link(api, '/connect', t('Start host enrollment', 'Bắt đầu đăng ký host'), 'button primary') +
      link(api, '/integrations', t('AI client configs', 'Cấu hình AI client'), 'button secondary')
    )}
    <section class="resource-section">
      <h2>${t('Enrollment steps', 'Các bước đăng ký host')}</h2>
      <ol class="resource-steps">${steps.map(([title, description], n) => `<li><span class="resource-step-number" aria-hidden="true">0${n + 1}</span><div><h3>${title}</h3><p>${description}</p></div></li>`).join('')}</ol>
    </section>
    <section class="resource-section">
      <h2>${t('Connector settings.json (AI Eyes + 3-tier safety)', 'Cấu hình settings.json (AI Eyes + an toàn 3 tầng)')}</h2>
      <p>${t('The connector enforces allowedCommandTiers locally as defense in depth, even if a workspace policy changes on the web. Turn on inGameFeedback to display gold Actionbar confirmations and a note-block chime when approved commands execute.', 'Connector kiểm tra lại allowedCommandTiers ngay tại máy chủ như lớp phòng thủ thứ hai, ngay cả khi chính sách trên web thay đổi. Bật inGameFeedback để hiện thanh Actionbar vàng kèm tiếng chuông mỗi khi lệnh được duyệt thực thi.')}</p>
      ${snippet(api, 'resource-connector-settings', 'settings.json', settingsExample, t('Keep settings.json outside Git and web storage. After enrollment, sune-connector.mjs saves its rotating credential automatically.', 'Giữ settings.json ngoài Git và bộ nhớ trình duyệt. Sau khi đăng ký, sune-connector.mjs tự động lưu và xoay vòng chứng thực.'))}
      ${snippet(api, 'resource-connector-run', t('Start command (Node.js 24+)', 'Lệnh khởi chạy (Node.js 24+)'), 'node sune-connector.mjs .local/connector/settings.json', t('Works on Windows PowerShell, macOS, and Linux without Docker.', 'Chạy trực tiếp trên Windows PowerShell, macOS và Linux không cần Docker.'))}
    </section>
    <section class="resource-section">
      <h2>${t('Automatic credential rotation and privacy', 'Tự động gia hạn chứng thực và bảo mật')}</h2>
      <ul class="resource-list">
        <li>${t('Machine credentials automatically rotate via the signed rotation endpoint before their 7-day window expires; revoking a connection immediately invalidates active credentials.', 'Chứng thực máy tự động xoay vòng qua endpoint gia hạn có chữ ký trước khi hết hạn 7 ngày; thu hồi kết nối sẽ vô hiệu hóa ngay lập tức.')}</li>
        <li>${t('Console log tails are capped at 16 KiB per report and scrubbed on-host so IPv4 and IPv6 addresses are replaced with [redacted-ip] before leaving your machine.', 'Đoạn đọc log console giới hạn 16 KiB mỗi lần gửi và được lọc ngay tại host để thay toàn bộ địa chỉ IPv4/IPv6 thành [redacted-ip] trước khi rời máy.')}</li>
        <li>${t('Diagnostics (TPS/MSPT via Vanilla tick query or Paper tps) and plugin inventory are opt-in via collectDiagnostics and pluginsDir.', 'Chẩn đoán hiệu năng (TPS/MSPT qua Vanilla tick query hoặc Paper tps) và danh sách plugin chỉ bật khi bạn khai báo collectDiagnostics và pluginsDir.')}</li>
      </ul>
    </section>
    ${next(api, t('Understand the 3-tier command gate.', 'Nắm rõ cơ chế kiểm soát lệnh 3 tầng.'), t('See exactly which commands run freely, which require Hanko approval, and which are permanently sealed.', 'Xem chính xác lệnh nào chạy tự do, lệnh nào cần đóng dấu Hanko và lệnh nào bị niêm phong vĩnh viễn.'), '/docs/permissions', t('Tool permissions', 'Quyền công cụ'))}`;
  }

  function permissionDocs(api) {
    const t = api.t;
    const rows = [
      [
        t('Read-only (AI Eyes)', 'Chỉ đọc (AI Eyes)'),
        'get_server_status, get_online_players, read_console_logs, get_operation',
        t('Allowed by default', 'Cho phép mặc định'),
        t('Reads TPS/MSPT, players, plugins, and IP-scrubbed console logs without mutating the world.', 'Đọc TPS/MSPT, người chơi, plugin và log console đã ẩn IP mà không thay đổi thế giới.')
      ],
      [
        t('Tier 1 · World', 'Tầng 1 · Thế giới'),
        'send_message, save_world, /time, /weather, /difficulty, /gamerule',
        t('Hanko approval (or Auto-Approve)', 'Cần dấu Hanko (hoặc Tự động duyệt)'),
        t('Low-risk world atmosphere and announcements. Fires gold Actionbar + chime feedback when enabled.', 'Đổi bầu trời, thời tiết, thông báo và lưu thế giới. Gửi Actionbar vàng và tiếng chuông khi bật phản hồi.')
      ],
      [
        t('Tier 2 · Moderation', 'Tầng 2 · Kiểm duyệt'),
        '/kick, /ban, /pardon, /whitelist',
        t('Hanko approval required', 'Bắt buộc duyệt Hanko'),
        t('Requires explicit single-player target. Mass selectors (@a, @e) are permanently rejected.', 'Bắt buộc chỉ định từng người chơi. Bộ chọn hàng loạt (@a, @e) bị chặn vĩnh viễn.')
      ],
      [
        t('Tier 3 · Operator', 'Tầng 3 · Vận hành'),
        '/gamemode, /tp, /give, /summon, /effect, /setblock, /fill',
        t('Hanko approval + host opt-in', 'Duyệt Hanko + bật tại host'),
        t('Requires operator in connector allowedCommandTiers. /fill is strictly capped at 4,096 blocks with integer coordinates.', 'Cần khai báo operator trong allowedCommandTiers tại host. /fill bị khóa trần 4.096 block và chỉ nhận tọa độ nguyên.')
      ],
      [
        t('Sealed (封印)', 'Niêm phong (封印)'),
        '/stop, /restart, /op, /deop, /reload, /execute, /kill, minecraft:*, ; chaining, file deletion',
        t('Permanently blocked', 'Chặn vĩnh viễn'),
        t('Rejected at both the Sune MCP gateway and local connector before touching RCON.', 'Bị từ chối ở cả Sune MCP gateway lẫn connector cục bộ trước khi chạm tới RCON.')
      ]
    ];
    const labels = [
      t('Tier', 'Tầng'),
      t('Tools & Commands', 'Công cụ & Lệnh'),
      t('Default Policy', 'Chính sách mặc định'),
      t('Safety Boundary', 'Rào chắn bảo vệ')
    ];

    return `${heading(
      api,
      t('TOOL PERMISSIONS', 'QUYỀN CÔNG CỤ'),
      t('Read freely. Stamp every write.', 'Đọc tự do. Đóng dấu mọi lệnh ghi.'),
      t('Sune enforces command classification in code at both the MCP gateway and the host connector. Prompt injection cannot bypass sealed verbs or volume caps.', 'Sune phân loại lệnh bằng mã nguồn ở cả MCP gateway lẫn connector tại host. Prompt injection không thể vượt qua lệnh niêm phong hay giới hạn thể tích.')
    )}
    <section class="resource-section">
      <h2>${t('Three-tier command matrix', 'Ma trận kiểm soát lệnh 3 tầng')}</h2>
      <table class="resource-permission-table">
        <caption>${t('Enforced on every tools/call request in backend/src/operation-contract.ts and mirrored in sune-connector.mjs.', 'Được thực thi cho mọi yêu cầu tools/call trong backend/src/operation-contract.ts và đối chiếu lại trong sune-connector.mjs.')}</caption>
        <thead><tr>${labels.map(label => `<th scope="col">${label}</th>`).join('')}</tr></thead>
        <tbody>${rows.map(row => `<tr>${row.map((value, index) => index === 0 ? `<th scope="row" data-label="${labels[index]}">${value}</th>` : `<td data-label="${labels[index]}">${value}</td>`).join('')}</tr>`).join('')}</tbody>
      </table>
    </section>
    <section class="resource-section">
      <h2>${t('How SHA-256 Hanko approval works', 'Cơ chế đóng dấu duyệt SHA-256 Hanko')}</h2>
      <ol class="resource-list">
        <li>${t('The AI proposes a write tool call. Sune hashes the exact tool name, normalized command, and policy revision into a SHA-256 payload digest.', 'AI đề xuất một lệnh ghi. Sune băm chính xác tên công cụ, lệnh đã chuẩn hóa và phiên bản chính sách thành mã băm SHA-256.')}</li>
        <li>${t('The pending card appears in your dashboard with its tier badge and expiration time. Clicking Approve submits that exact payload hash so the request cannot mutate between review and execution.', 'Thẻ chờ duyệt hiện trên bảng điều khiển cùng nhãn tầng và hạn hết hiệu lực. Nút Duyệt gửi kèm đúng mã băm đó để lệnh không thể bị tráo đổi giữa lúc xem và lúc chạy.')}</li>
        <li>${t('Need instant revocation? Click Revoke on any agent grant and Sune immediately rejects further MCP requests with HTTP 401 while keeping your Minecraft server online.', 'Cần khóa khẩn cấp? Bấm Thu hồi trên bất kỳ quyền Agent nào để Sune trả HTTP 401 tức thì mà không phải tắt máy chủ Minecraft.')}</li>
      </ol>
    </section>
    <section class="resource-section">
      <h2>${t('Permission questions', 'Câu hỏi về phân quyền')}</h2>
      ${faq([
        [
          t('What happens if an AI asks for /fill with 500,000 blocks of TNT?', 'Điều gì xảy ra nếu AI đòi chạy /fill 500.000 block TNT?'),
          t('Sune parses all six coordinates, rejects non-integers or mixed relative (~) and absolute axes, computes exact block volume, and immediately blocks anything above 4,096 blocks before creating a pending operation.', 'Sune phân tích cả 6 tọa độ, chặn số thập phân hoặc trộn tọa độ tương đối (~) với tuyệt đối, tính chính xác thể tích và từ chối ngay mọi lệnh vượt 4.096 block trước cả khi tạo thẻ chờ duyệt.')
        ],
        [
          t('Can I enable Auto-Approve for fast local demos?', 'Tôi có thể bật Tự động duyệt khi demo nhanh tại máy không?'),
          t('Yes. Workspace owners and admins can toggle Auto-Approve in Live Permissions for allowed write tiers, while permanently sealed commands (/stop, /op, /execute, /fill > 4,096) remain blocked no matter what.', 'Có. Chủ sở hữu hoặc admin có thể bật Tự động duyệt trong trang Quyền cho các tầng được phép, trong khi các lệnh niêm phong vĩnh viễn (/stop, /op, /execute, /fill > 4.096) vẫn bị chặn trong mọi chế độ.')
        ],
        [
          t('Does Sune ever see my RCON password or player IP addresses?', 'Sune có thấy mật khẩu RCON hoặc IP người chơi không?'),
          t('No. RCON credentials stay in your local settings.json and never leave your host. When logFilePath is enabled, the connector replaces IPv4 and IPv6 addresses with [redacted-ip] before uploading console lines.', 'Không. Mật khẩu RCON nằm nguyên trong tệp settings.json tại máy chủ. Khi bật logFilePath, connector tự động thay toàn bộ IPv4 và IPv6 thành [redacted-ip] trước khi gửi log lên.')
        ]
      ])}
    </section>
    ${next(api, t('Test the 3-tier gate right now.', 'Thử ngay rào chắn 3 tầng.'), t('Run allowed, approval-gated, and sealed commands inside the interactive Demo Workspace.', 'Thử gõ lệnh thường, lệnh cần duyệt Hanko và lệnh niêm phong ngay trong không gian demo.'), '/dashboard/console?demo=1', t('Open Demo Console', 'Mở Console demo'))}`;
  }

  function playbooksDocs(api, state) {
    const t = api.t;
    const e = api.escape;
    const ui = resourceState(state);
    const catalog = window.SunePlaybooks;
    const filters = [
      ['all', t('All playbooks', 'Tất cả'), catalog.playbooks.length],
      ['read', t('Read-only', 'Chỉ đọc'), catalog.playbooks.filter(p => p.tier === 'read').length],
      ['world', t('Tier 1 · World', 'Tầng 1 · Thế giới'), catalog.playbooks.filter(p => p.tier === 'world').length],
      ['moderation', t('Tier 2 · Moderation', 'Tầng 2 · Kiểm duyệt'), catalog.playbooks.filter(p => p.tier === 'moderation').length],
      ['operator', t('Tier 3 · Operator', 'Tầng 3 · Vận hành'), catalog.playbooks.filter(p => p.tier === 'operator').length],
      ['sealed', t('Sealed test', 'Thử rào chắn'), catalog.playbooks.filter(p => p.tier === 'sealed').length]
    ];
    const items = ui.tier === 'all' ? catalog.playbooks : catalog.playbooks.filter(item => item.tier === ui.tier);

    return `${heading(
      api,
      t('PROMPT PLAYBOOKS', 'BỘ PROMPT MẪU'),
      t('Ready prompts for your AI client.', 'Prompt mẫu dùng ngay cho AI của bạn.'),
      t('Copy any prompt below into Antigravity, Claude, Codex, or Cursor once your Sune MCP endpoint is connected, or test its target command directly in the Demo Console.', 'Sao chép bất kỳ prompt nào bên dưới để dán thẳng vào Antigravity, Claude, Codex hoặc Cursor sau khi nối MCP Sune, hoặc thử trực tiếp lệnh tương ứng trong Console demo.')
    )}
    <section class="resource-section">
      <div class="resource-filter-bar" role="group" aria-label="${t('Filter playbooks by command tier', 'Lọc bộ prompt theo tầng lệnh')}">
        ${filters.map(([key, label, count]) => `<button type="button" class="resource-filter-btn ${ui.tier === key ? 'is-active' : ''}" data-playbook-tier="${key}" aria-pressed="${ui.tier === key}"><span>${label}</span><small>${count}</small></button>`).join('')}
      </div>
      <div class="resource-playbook-grid">
        ${items.map(item => {
          const promptText = t(item.promptEn, item.promptVi);
          const demoHref = `#/dashboard/console?demo=1&cmd=${encodeURIComponent(item.sampleCommand)}`;
          return `<article class="resource-playbook-card">
            <div class="resource-playbook-head">
              <span class="resource-tier-pill ${tierBadgeClass(item.tier)}">${t(item.tierLabelEn, item.tierLabelVi)}</span>
              <code class="resource-playbook-cmd">${e(item.sampleCommand)}</code>
            </div>
            <h2>${t(item.titleEn, item.titleVi)}</h2>
            <p class="resource-playbook-summary">${t(item.summaryEn, item.summaryVi)}</p>
            <div class="resource-playbook-prompt"><pre><code id="playbook-prompt-${e(item.id)}" tabindex="0">${e(promptText)}</code></pre></div>
            <div class="resource-playbook-tools"><span>${t('MCP tools:', 'Công cụ MCP:')}</span>${item.tools.map(tool => `<code>${e(tool)}</code>`).join('')}</div>
            <div class="resource-playbook-actions">
              <button type="button" class="button secondary" data-resource-copy="playbook-prompt-${e(item.id)}">${api.icon('copy', 15)}${t('Copy prompt', 'Sao chép prompt')}</button>
              <a class="button ghost" href="${demoHref}">${api.icon('terminal', 15)}${t('Try in Demo Console', 'Thử trong Console demo')}</a>
            </div>
          </article>`;
        }).join('')}
      </div>
    </section>
    ${next(api, t('Configure your AI client.', 'Cấu hình AI client của bạn.'), t('Copy the OAuth 2.1 MCP snippet for Antigravity, Claude, Codex, or Cursor.', 'Sao chép cấu hình MCP OAuth 2.1 cho Antigravity, Claude, Codex hoặc Cursor.'), '/integrations', t('Open Connections', 'Mở trang Kết nối'))}`;
  }

  function troubleshooting(api) {
    const t = api.t;
    const issues = [
      [
        t('Connector reports RCON connection refused', 'Connector báo từ chối kết nối RCON'),
        t('Confirm Minecraft is running, enable-rcon=true is set in server.properties, and rconPort plus rconPassword in settings.json match exactly. Restart the Minecraft server after changing server.properties.', 'Xác nhận Minecraft đang chạy, đã bật enable-rcon=true trong server.properties, đồng thời rconPort và rconPassword trong settings.json khớp hoàn toàn. Cần khởi động lại server Minecraft sau khi sửa server.properties.'),
        link(api, '/docs/connect', t('Check settings.json example', 'Xem lại mẫu settings.json'))
      ],
      [
        t('AI receives COMMAND_NOT_ALLOWED or policy rejection', 'AI nhận mã từ chối COMMAND_NOT_ALLOWED'),
        t('Two checks protect writes: workspace tool policy on Sune Web and allowedCommandTiers in your local settings.json. Permanently sealed verbs (/stop, /op, /execute, namespaces, ; chaining) and /fill above 4,096 blocks cannot be overridden.', 'Có hai lớp kiểm tra lệnh ghi: chính sách công cụ trên Sune Web và mảng allowedCommandTiers trong settings.json tại host. Các lệnh niêm phong vĩnh viễn (/stop, /op, /execute, tiền tố namespace, ghép lệnh ;) và /fill trên 4.096 block không thể mở khóa.'),
        link(api, '/docs/permissions', t('Inspect the 3-tier rules', 'Xem bảng quy tắc 3 tầng'))
      ],
      [
        t('AI client gets HTTP 401 Unauthorized', 'AI client báo lỗi HTTP 401 Unauthorized'),
        t('Either the agent grant was revoked from the Permissions page, the MCP instance was suspended, or the OAuth token expired. Re-authorize from your AI client after ensuring the MCP instance is active.', 'Quyền Agent đã bị thu hồi ở trang Quyền, MCP instance đang tạm dừng, hoặc OAuth token đã hết hạn. Hãy kiểm tra trạng thái kích hoạt của MCP instance rồi cấp quyền lại từ AI client.'),
        link(api, '/integrations', t('Review client setup', 'Xem lại cấu hình client'))
      ],
      [
        t('Dashboard shows Stale observation or missing TPS/logs', 'Bảng điều khiển báo dữ liệu cũ hoặc thiếu TPS/log'),
        t('Ensure node sune-connector.mjs is still running and can reach outbound HTTPS. TPS/MSPT and console logs require collectDiagnostics: true and a valid logFilePath pointing to logs/latest.log.', 'Đảm bảo tiến trình node sune-connector.mjs vẫn đang chạy và kết nối được HTTPS chiều ra. Dữ liệu TPS/MSPT và log console yêu cầu bật collectDiagnostics: true và trỏ đúng logFilePath tới logs/latest.log.'),
        link(api, '/docs/connect', t('Review AI Eyes config', 'Xem cấu hình AI Eyes'))
      ],
      [
        t('Running the local frontend preview', 'Chạy bản xem trước frontend tại máy'),
        t('Use the repository launcher script from the project root and keep the PowerShell window open while testing locally.', 'Chạy script khởi động của dự án từ thư mục gốc và giữ cửa sổ PowerShell mở trong lúc kiểm tra cục bộ.'),
        snippet(api, 'resource-preview-command', t('Local preview · from repository root', 'Preview cục bộ · từ thư mục gốc repo'), '.\\sune-preview\\Start-Preview.ps1', t('Serves static files locally on localhost for development verification.', 'Phục vụ tệp tĩnh tại localhost để kiểm tra khi phát triển.'))
      ]
    ];

    return `${heading(
      api,
      t('TROUBLESHOOTING', 'XỬ LÝ SỰ CỐ'),
      t('Pinpoint the layer that blocked the call.', 'Xác định nhanh lớp đang chặn yêu cầu.'),
      t('Every failure in Sune comes from one of three boundaries: local RCON, connector heartbeat, or MCP policy enforcement.', 'Mọi lỗi trong Sune đều nằm ở một trong ba ranh giới: RCON nội bộ, nhịp gửi connector hoặc chính sách MCP.')
    )}
    <div class="resource-troubleshooting">${issues.map(([title, description, action]) => `<section class="resource-section"><h2>${title}</h2><p>${description}</p>${action}</section>`).join('')}</div>
    ${next(api, t('Back to the quick start path.', 'Quay lại lộ trình bắt đầu nhanh.'), t('Review all four setup steps from connector to OAuth.', 'Xem lại đủ bốn bước từ connector tới OAuth.'), '/docs', t('Back to quick start', 'Về hướng dẫn bắt đầu'))}`;
  }

  function pricing(api) {
    const t = api.t;
    const compareRows = [
      [
        t('AI model & token billing', 'Chi phí mô hình AI & token'),
        t('$0 AI markup. Plug in your existing Antigravity, Claude, Codex, or Cursor subscription via OAuth 2.1 MCP.', '$0 phụ phí AI. Cắm thẳng gói Antigravity, Claude, Codex hoặc Cursor bạn đang dùng qua OAuth 2.1 MCP.'),
        t('Monthly token bundles or marked-up per-command credits on top of your existing AI tools.', 'Bán gói token hàng tháng hoặc tính credit theo từng lệnh chồng lên gói AI bạn đã mua.')
      ],
      [
        t('RCON password handling', 'Quản lý mật khẩu RCON'),
        t('Stays inside your local settings.json. Connector initiates outbound HTTPS only.', 'Ở nguyên trong settings.json trên host. Connector chỉ kết nối HTTPS chiều ra.'),
        t('Often requires pasting RCON host, port, and password into a third-party cloud panel.', 'Thường yêu cầu nhập địa chỉ, cổng và mật khẩu RCON lên máy chủ bên thứ ba.')
      ],
      [
        t('Destructive command guard', 'Chắn lệnh phá hoại'),
        t('3-tier classifier + 4,096-block /fill cap + SHA-256 Hanko approval + permanent seal on /stop, /op, /execute.', 'Phân loại 3 tầng + khóa trần /fill 4.096 block + dấu SHA-256 Hanko + niêm phong /stop, /op, /execute.'),
        t('Raw console passthrough or basic string blocklist that misses namespaces and mass selectors.', 'Chuyển thẳng lệnh vào console hoặc danh sách chặn sơ sài dễ bị lách bằng namespace hay @a.')
      ],
      [
        t('Player IP privacy in logs', 'Bảo vệ IP người chơi trong log'),
        t('On-host scrubbing replaces IPv4/IPv6 with [redacted-ip] before logs reach the AI.', 'Lọc ngay tại máy chủ, thay IPv4/IPv6 thành [redacted-ip] trước khi AI đọc log.'),
        t('Unfiltered console logs forwarded straight to hosted LLM prompts.', 'Đẩy nguyên văn log console chứa IP người chơi thẳng vào prompt LLM.')
      ],
      [
        t('Emergency kill switch', 'Khóa khẩn cấp khi AI lệch hướng'),
        t('One-click Revoke returns HTTP 401 instantly without restarting Minecraft.', 'Thu hồi một chạm trả HTTP 401 tức thì mà không phải tắt máy chủ Minecraft.'),
        t('Requires rotating API keys or disabling the bot plugin and reloading the server.', 'Phải đổi khóa API hoặc tắt plugin bot rồi tải lại máy chủ.')
      ]
    ];
    const compareLabels = [
      t('Dimension', 'Tiêu chí'),
      t('Sune (BYO-AI MCP)', 'Sune (BYO-AI MCP)'),
      t('Typical hosted AI bot SaaS', 'Bot AI SaaS thuê ngoài thông thường')
    ];

    return `${heading(
      api,
      t('BYO-AI COST MODEL', 'MÔ HÌNH CHI PHÍ BYO-AI'),
      t('Bring your own AI.<br>Zero token markup.', 'Dùng gói AI của bạn.<br>Không thu phí token.'),
      t('Sune never sits in the middle of your LLM bill. Connect the AI assistant you already pay for over OAuth 2.1 MCP while Sune handles security boundaries, RCON bridging, and Hanko approvals.', 'Sune không bán lại token hay tính chồng thêm một gói AI thứ hai. Bạn nối trợ lý AI sẵn có qua OAuth 2.1 MCP, còn Sune lo trọn lớp bảo mật, cầu nối RCON và dấu duyệt Hanko.'),
      link(api, '/connect', t('Connect your server', 'Kết nối máy chủ'), 'button primary') +
      link(api, '/dashboard/overview?demo=1', t('Try interactive demo', 'Thử không gian demo'), 'button secondary')
    )}
    <div class="resource-pricing-layout">
      <section class="resource-section">
        <div class="eyebrow">${t('AVAILABLE TODAY', 'HIỆN CÓ NGAY')}</div>
        <h2>${t('Free during preview & self-host', 'Miễn phí bản preview & tự triển khai')}</h2>
        <p>${t('No checkout, no credit card, and no AI usage markup. Everything built in Sune today is open to test on local worlds, VPS hosts, or the interactive demo workspace.', 'Không yêu cầu thẻ thanh toán và không thu thêm phí AI. Toàn bộ tính năng hiện tại của Sune đều dùng thử miễn phí trên thế giới cá nhân, VPS hoặc không gian demo.')}</p>
        <dl class="resource-definitions">
          <div>
            <dt>${t('Your AI cost', 'Chi phí AI của bạn')}</dt>
            <dd>${t('$0 paid to Sune. Runs directly through your existing Antigravity, Claude, Codex, or Cursor subscription.', '$0 trả cho Sune. Chạy thẳng bằng gói Antigravity, Claude, Codex hoặc Cursor bạn đang dùng.')}</dd>
          </div>
          <div>
            <dt>${t('Included capabilities', 'Tính năng đi kèm')}</dt>
            <dd>${t('Discord OAuth sign-in, outbound Node.js connector with auto-rotating credentials, AI Eyes telemetry (TPS/MSPT, plugins, IP-scrubbed logs), 3-tier typed commands, and SHA-256 Hanko approvals.', 'Đăng nhập Discord OAuth, connector Node.js tự xoay vòng chứng thực, AI Eyes (TPS/MSPT, plugin, log ẩn IP), lệnh phân 3 tầng và duyệt SHA-256 Hanko.')}</dd>
          </div>
          <div>
            <dt>${t('Interactive demo', 'Không gian demo tương tác')}</dt>
            <dd>${t('Try the 3-tier command gate, sealed /fill protection, and AI Eyes console without creating an account or connecting a host.', 'Thử rào chắn 3 tầng, chặn /fill phá map và console AI Eyes ngay trên trình duyệt không cần tài khoản.')}</dd>
          </div>
        </dl>
      </section>
      <aside class="resource-availability">
        <div class="eyebrow">${t('FUTURE HOSTED TIERS', 'GÓI HOSTED TRONG TƯƠNG LAI')}</div>
        <h2>${t('Control-plane hosting only.', 'Chỉ tính hạ tầng điều khiển.')}</h2>
        <p>${t('Commercial team plans are not open yet and no billing flow is active on this site. When multi-server hosted plans launch, pricing will cover control-plane limits (connected hosts, audit retention, team roles) and will publish exact limits before any charge.', 'Gói thương mại cho đội nhóm chưa mở bán và trang này chưa thu phí. Khi ra mắt gói hosted nhiều máy chủ, mức phí chỉ áp dụng cho hạ tầng lớp điều khiển (số host kết nối, lưu trữ nhật ký, phân quyền nhóm) và sẽ công bố rõ giới hạn trước khi thu tiền.')}</p>
        <p>${t('Your LLM subscription always stays yours.', 'Gói AI của bạn luôn thuộc quyền chủ động của bạn.')}</p>
        ${link(api, '/integrations', t('See supported AI clients', 'Xem danh sách AI client'))}
      </aside>
    </div>
    <section class="resource-section">
      <h2>${t('Why BYO-AI MCP beats a hosted AI bot', 'Vì sao BYO-AI MCP lợi thế hơn bot AI SaaS')}</h2>
      <table class="resource-permission-table resource-compare-table">
        <caption>${t('Architectural comparison based on Sune’s shipped backend and connector implementation.', 'So sánh kiến trúc dựa trên hạ tầng backend và connector thực tế đã triển khai của Sune.')}</caption>
        <thead><tr>${compareLabels.map(label => `<th scope="col">${label}</th>`).join('')}</tr></thead>
        <tbody>${compareRows.map(row => `<tr>${row.map((value, index) => index === 0 ? `<th scope="row" data-label="${compareLabels[index]}">${value}</th>` : `<td data-label="${compareLabels[index]}">${value}</td>`).join('')}</tr>`).join('')}</tbody>
      </table>
    </section>
    <section class="resource-section">
      <h2>${t('Pricing questions', 'Câu hỏi về chi phí')}</h2>
      ${faq([
        [
          t('Does Sune include an AI subscription or Minecraft hosting?', 'Sune có bao gồm gói AI hay máy chủ lưu trữ Minecraft không?'),
          t('No. You bring your existing Minecraft host (local machine, LAN world, or VPS) and your existing AI client plan. Sune provides the MCP control plane and safety boundary between them.', 'Không. Bạn dùng máy chủ Minecraft sẵn có (máy cá nhân, thế giới nội bộ hoặc VPS) cùng gói AI sẵn có. Sune cung cấp lớp điều khiển MCP và rào chắn an toàn ở giữa.')
        ],
        [
          t('Why does Sune avoid charging per AI command?', 'Vì sao Sune không tính tiền theo từng lệnh AI?'),
          t('Players and developers already pay for Antigravity, Claude, ChatGPT/Codex, or Cursor. Routing through MCP lets you reuse that reasoning budget with zero double-billing.', 'Người chơi và lập trình viên vốn đã trả tiền cho Antigravity, Claude, ChatGPT/Codex hoặc Cursor. Đi qua chuẩn MCP giúp tái sử dụng trọn gói đó mà không bị tính tiền hai lần.')
        ],
        [
          t('Can I evaluate Sune right now without a credit card?', 'Tôi có thể trải nghiệm Sune ngay bây giờ mà không cần thẻ không?'),
          `${t('Yes. Try the interactive world stage on the home page, open the demo workspace, or enroll a local Minecraft server via Discord OAuth.', 'Có. Bạn có thể thử ngay sân khấu thế giới ở trang chủ, mở không gian demo hoặc đăng ký một máy chủ Minecraft cục bộ qua Discord OAuth.')} ${link(api, '/docs', t('Read the quick start', 'Đọc hướng dẫn bắt đầu'))}`
        ]
      ])}
    </section>`;
  }

  function integrations(api, state) {
    const t = api.t;
    const e = api.escape;
    const ui = resourceState(state);
    const catalog = window.SunePlaybooks;
    const activeClient = catalog.getClient(ui.client);
    const configText = activeClient.config(catalog.DEFAULT_ENDPOINT);

    const hosts = [
      [
        'server',
        t('Local machine & Single-player LAN / Paper', 'Máy cá nhân & Paper / Vanilla cục bộ'),
        t('Run Paper, Spigot, or Vanilla 1.20.3+ on Windows, macOS, or Linux alongside Node.js 24. Ideal for live demos and private friend worlds without renting a VPS.', 'Chạy Paper, Spigot hoặc Vanilla 1.20.3+ trên Windows, macOS hoặc Linux cạnh Node.js 24. Rất gọn để demo trực tiếp hoặc chơi cùng bạn bè mà không cần thuê VPS.'),
        t('Requirements: private RCON on 127.0.0.1:25575 and outbound HTTPS.', 'Yêu cầu: RCON nội bộ ở 127.0.0.1:25575 và kết nối HTTPS chiều ra.')
      ],
      [
        'terminal',
        t('VPS & Dedicated Linux hosts', 'VPS & máy chủ Linux riêng'),
        t('Run sune-connector.mjs as a restricted service user next to your Minecraft directory, with logFilePath and pluginsDir enabled for full AI Eyes telemetry.', 'Chạy sune-connector.mjs bằng tài khoản dịch vụ giới hạn cạnh thư mục Minecraft, bật logFilePath và pluginsDir để mở đầy đủ AI Eyes.'),
        t('Requirements: private loopback RCON; firewall ports remain closed.', 'Yêu cầu: RCON loopback nội bộ; không cần mở thêm cổng tường lửa.')
      ],
      [
        'settings',
        t('Panel-managed hosts with private RCON', 'Host quản lý bằng panel có RCON riêng'),
        t('Works whenever your host allows running a companion Node.js process (or adjacent VM) that can reach your server’s private RCON port. Host filesystem features depend on local log/plugin paths.', 'Hoạt động khi host cho chạy tiến trình Node.js đi kèm (hoặc VM cùng mạng nội bộ) kết nối được tới cổng RCON riêng. Khả năng đọc log/plugin phụ thuộc đường dẫn tệp nội bộ.'),
        t('Requirements: confirm private RCON access with your host before enabling writes.', 'Yêu cầu: xác nhận quyền truy cập RCON riêng với nhà cung cấp host trước khi bật lệnh ghi.')
      ]
    ];

    return `${heading(
      api,
      t('CONNECTIONS & INTEGRATIONS', 'KẾT NỐI & TÍCH HỢP'),
      t('Plug in any MCP client.<br>Keep your host private.', 'Cắm mọi MCP client.<br>Giữ kín máy chủ của bạn.'),
      t('Select your AI assistant below to copy its OAuth 2.1 MCP configuration. Replace &lt;instance-id&gt; with the scoped endpoint created in your workspace.', 'Chọn trợ lý AI bạn đang dùng bên dưới để sao chép cấu hình MCP OAuth 2.1. Thay &lt;instance-id&gt; bằng endpoint riêng tạo trong không gian làm việc của bạn.'),
      link(api, '/connect', t('Enroll a host', 'Đăng ký host'), 'button primary') +
      link(api, '/docs/playbooks', t('Browse prompt playbooks', 'Xem bộ Prompt mẫu'), 'button secondary')
    )}
    <section class="resource-section" aria-labelledby="integrations-byo-title">
      <h2 id="integrations-byo-title">${t('BYO-AI client configurations', 'Cấu hình cho từng AI client (BYO-AI)')}</h2>
      <p>${t('All four clients authenticate with OAuth 2.1 PKCE. No bearer token or RCON password ever appears in your local config file.', 'Cả bốn client đều xác thực qua OAuth 2.1 PKCE. Không có bearer token hay mật khẩu RCON nào nằm trong tệp cấu hình cục bộ.')}</p>
      <div class="resource-client-tabs" role="tablist" aria-label="${t('AI client selection', 'Chọn AI client')}">
        ${catalog.clients.map(client => `<button type="button" role="tab" aria-selected="${client.id === activeClient.id}" class="resource-client-tab ${client.id === activeClient.id ? 'is-active' : ''}" data-resource-client="${e(client.id)}"><strong>${e(client.label)}</strong><small>${t(client.planEn, client.planVi)}</small></button>`).join('')}
      </div>
      <div class="resource-client-panel" role="tabpanel">
        <div class="resource-client-meta">
          <span>${t(activeClient.transportEn, activeClient.transportVi)}</span>
          <span class="resource-tier-pill is-read">${t('$0 AI markup', '$0 phụ phí AI')}</span>
        </div>
        ${snippet(api, 'resource-client-config-code', t(activeClient.fileEn, activeClient.fileVi), configText, t(activeClient.noteEn, activeClient.noteVi))}
      </div>
    </section>
    <section class="resource-section">
      <h2>${t('Supported Minecraft host environments', 'Môi trường host Minecraft được hỗ trợ')}</h2>
      <div class="resource-integrations">
        ${hosts.map(([icon, title, description, boundary], index) => `<article><div class="resource-integration-mark"><span>0${index + 1}</span>${api.icon(icon, 27)}</div><div><h3>${title}</h3><p>${description}</p><p class="resource-check">${boundary}</p></div></article>`).join('')}
      </div>
    </section>
    ${next(api, t('Ready to enroll your host?', 'Sẵn sàng đăng ký máy chủ của bạn?'), t('Follow the 4-step outbound connector guide with settings.json included.', 'Làm theo hướng dẫn 4 bước cài connector kèm mẫu settings.json.'), '/docs/connect', t('Read connection guide', 'Đọc hướng dẫn kết nối'))}`;
  }

  function about(api) {
    const t = api.t;
    return `${heading(
      api,
      t('ABOUT SUNE', 'VỀ SUNE'),
      t('Scoped MCP governance for Minecraft worlds.', 'Lớp quản trị MCP giới hạn quyền cho thế giới Minecraft.'),
      t('Sune lets Minecraft owners connect the AI assistants they already use without exposing RCON ports, leaking player IPs, or risking destructive commands.', 'Sune giúp chủ máy chủ Minecraft kết nối chính trợ lý AI họ đang dùng mà không phải mở cổng RCON, không lộ IP người chơi và không đánh cược an toàn thế giới.'),
      link(api, '/dashboard/overview?demo=1', t('Open demo workspace', 'Mở không gian demo'), 'button primary') +
      link(api, '/pricing', t('Read the BYO-AI model', 'Xem mô hình BYO-AI'), 'button secondary')
    )}
    <section class="resource-about-statement">
      <div class="eyebrow">${t('THE IDEA', 'Ý TƯỞNG')}</div>
      <h2>${t('Let AI observe.<br>Keep the stamp.', 'Để AI quan sát.<br>Bạn giữ con dấu.')}</h2>
      <div>
        <p>${t('Running a Minecraft server means checking TPS spikes, reading noisy logs, coordinating events, and stopping griefers. Sune turns those tasks into structured MCP tools with explicit safety boundaries.', 'Vận hành máy chủ Minecraft gồm soi tụt TPS, đọc log dày đặc, chỉnh thời tiết sự kiện và xử lý phá rối. Sune chuyển các tác vụ đó thành công cụ MCP có cấu trúc và rào chắn rõ ràng.')}</p>
        <p>${t('The anime shrine-keeper visual language keeps that control panel approachable for players while the backend enforces strict SHA-256 Hanko approvals and command sealing.', 'Phong cách đồng hành anime giúp bảng điều khiển gần gũi với người chơi, trong khi backend thực thi nghiêm ngặt cơ chế đóng dấu SHA-256 Hanko và niêm phong lệnh cấm.')}</p>
      </div>
    </section>
    <section class="resource-section">
      <h2>${t('Three principles behind Sune', 'Ba nguyên tắc cốt lõi của Sune')}</h2>
      <dl class="resource-definitions">
        <div>
          <dt>${t('BYO-AI, zero lock-in', 'BYO-AI, không khóa nền tảng')}</dt>
          <dd>${t('Connect Antigravity, Claude, Codex, or Cursor over standard OAuth 2.1 MCP without paying Sune a second AI subscription.', 'Nối Antigravity, Claude, Codex hoặc Cursor qua chuẩn OAuth 2.1 MCP mà không phải trả thêm gói AI thứ hai cho Sune.')}</dd>
        </div>
        <div>
          <dt>${t('Defense in depth', 'Phòng thủ hai lớp')}</dt>
          <dd>${t('Both the cloud gateway and the host-side connector classify commands, enforce the 4,096-block /fill cap, scrub player IPs, and block sealed verbs.', 'Cả gateway trên cloud lẫn connector phía host đều phân loại lệnh, khóa trần /fill 4.096 block, ẩn IP người chơi và chặn lệnh niêm phong.')}</dd>
        </div>
        <div>
          <dt>${t('Instant revocation', 'Thu hồi quyền tức thì')}</dt>
          <dd>${t('Every operation is logged with its payload hash and outcome. Revoking an agent grant returns HTTP 401 immediately while the game world keeps running.', 'Mọi thao tác đều lưu kèm mã băm nội dung và kết quả. Thu hồi quyền Agent trả HTTP 401 ngay lập tức trong khi thế giới vẫn vận hành bình thường.')}</dd>
        </div>
      </dl>
    </section>
    ${next(api, t('Try the live command gate.', 'Thử ngay rào chắn lệnh.'), t('Explore the interactive Demo Workspace or connect your own local Minecraft server.', 'Khám phá không gian demo tương tác hoặc kết nối máy chủ Minecraft cục bộ của bạn.'), '/docs', t('Read the quick start', 'Đọc hướng dẫn bắt đầu'))}`;
  }

  window.SuneResources = {
    render(state, api) {
      const t = api.t;
      const docs = [
        ['/docs', t('Quick start', 'Bắt đầu'), overview],
        ['/docs/connect', t('Connection guide', 'Hướng dẫn kết nối'), connectionDocs],
        ['/docs/permissions', t('Tool permissions', 'Quyền công cụ'), permissionDocs],
        ['/docs/playbooks', t('Prompt playbooks', 'Bộ Prompt mẫu'), playbooksDocs],
        ['/docs/troubleshooting', t('Troubleshooting', 'Xử lý sự cố'), troubleshooting]
      ];
      const documentPage = docs.find(([route]) => route === state.route);
      let content;
      let active;
      if (documentPage) {
        active = 'docs';
        content = `<div class="wrap resources-main resources-docs">${breadcrumbs(api, documentPage[1], state.route !== '/docs')}<div class="resource-docs-layout"><aside class="resource-docs-sidebar"><div class="eyebrow">${t('DOCUMENTATION', 'TÀI LIỆU')}</div><nav aria-label="${t('Documentation pages', 'Các trang tài liệu')}">${docs.map(([route, label]) => `<a href="#${route}" ${route === state.route ? 'aria-current="page"' : ''}>${label}</a>`).join('')}</nav><p>${t('BYO-AI MCP · 3-tier Hanko<br>Live & interactive demo', 'BYO-AI MCP · Hanko 3 tầng<br>Kết nối thật & demo')}</p></aside><article class="resource-docs-article">${documentPage[2](api, state)}</article></div></div>`;
      } else {
        const page = {
          '/pricing': ['pricing', t('Pricing', 'Chi phí'), pricing],
          '/integrations': ['integrations', t('Connections', 'Kết nối'), integrations],
          '/about': ['about', t('About Sune', 'Về Sune'), about]
        }[state.route] || ['docs', t('Quick start', 'Bắt đầu'), overview];
        active = page[0];
        content = `<div class="wrap resources-main">${breadcrumbs(api, page[1], false)}${page[2](api, state)}</div>`;
      }
      return window.SunePublic.page(state, api, { active, className: 'resources-page', content });
    },

    bind(root, state, api) {
      const publicCleanup = window.SunePublic.bind(root, state, api);
      let disposed = false;
      const onClick = async event => {
        const clientBtn = event.target.closest('[data-resource-client]');
        if (clientBtn && root.contains(clientBtn)) {
          resourceState(state).client = clientBtn.dataset.resourceClient;
          api.rerender();
          return;
        }
        const tierBtn = event.target.closest('[data-playbook-tier]');
        if (tierBtn && root.contains(tierBtn)) {
          resourceState(state).tier = tierBtn.dataset.playbookTier;
          api.rerender();
          return;
        }
        const copyBtn = event.target.closest('[data-resource-copy]');
        if (!copyBtn || !root.contains(copyBtn)) return;
        const code = root.querySelector(`#${copyBtn.dataset.resourceCopy}`);
        if (!code || disposed) return;
        await window.SunePlaybooks.copyText(
          code.textContent || '',
          code,
          api,
          'Copied to clipboard.',
          'Đã sao chép vào khay nhớ tạm.'
        );
      };
      root.addEventListener('click', onClick);
      return () => {
        disposed = true;
        root.removeEventListener('click', onClick);
        publicCleanup?.();
      };
    }
  };
})();
