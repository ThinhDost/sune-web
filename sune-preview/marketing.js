(function () {
  'use strict';
  let activeScene = 0;
  let activeConnector = 'rcon';
  let activeDeckTab = 'console';
  let deckApproved = false;
  const logoMark = '<img class="brand-mark sune-logo" src="assets/brand/logo01-small.png" alt="" width="192" height="192" decoding="async" aria-hidden="true">';

  window.SuneMarketing = {
    render(state, api) {
      const t = api.t, i = api.icon, mark = api.mark || logoMark;
      const scenes = [
        {
          key: 'health',
          label: t('MCP Command Deck', 'Bảng điều khiển MCP'),
          title: t('Your world.<br>In good hands.', 'Thế giới của bạn.<br>Sune chăm sóc.'),
          copy: t('Give any AI assistant a scoped MCP server for your Minecraft world. Keep your own host, connect via outbound RCON, and approve changes in one workspace.', 'Cấp MCP Server giới hạn quyền cho thế giới Minecraft của bạn. Giữ host hiện có, kết nối qua RCON chủ động và phê duyệt mọi thay đổi trong một không gian.'),
          image: 'assets/mascots/fubuki-hero-v2.webp',
          thumb: 'assets/mascots/fubuki-hero-v2-thumb.webp',
          note: t('All clear. 19.9 TPS and 3 explorers online.', 'Ổn định rồi. 19.9 TPS và 3 người chơi đang khám phá.'),
          status: t('Online · 19.9 TPS · 3 / 50 players', 'Trực tuyến · 19.9 TPS · 3 / 50 người chơi'),
          detail: t('Discord OAuth + Outbound RCON Connector', 'Đăng nhập Discord + Kết nối RCON chủ động')
        },
        {
          key: 'modcare',
          label: t('Approval Guard', 'Cổng phê duyệt'),
          title: t('AI proposes.<br>You stamp it.', 'AI đề xuất.<br>Bạn đóng dấu duyệt.'),
          copy: t('Let assistants inspect logs, check tick rate, and draft maintenance commands. Disruptive actions wait for your explicit approval or optional Auto-Approve.', 'Trợ lý AI kiểm tra nhật ký, theo dõi TPS và chuẩn bị lệnh bảo trì. Thao tác quan trọng chờ bạn phê duyệt hoặc chạy theo chế độ Tự động Duyệt.'),
          image: 'assets/mascots/fubuki-sad.webp',
          thumb: 'assets/mascots/fubuki-sad-thumb.webp',
          note: t('Ready when you stamp approval.', 'Chờ bạn đóng dấu xác nhận nhé.'),
          status: t('Approval gate · Hanko review ready', 'Cổng phê duyệt · Sẵn sàng kiểm tra'),
          detail: t('Manual review or per-server Auto-Approve', 'Duyệt thủ công hoặc Tự động Duyệt theo máy chủ')
        },
        {
          key: 'nightwatch',
          label: t('Night Watch', 'Canh gác ban đêm'),
          title: t('Rest easy.<br>Sune keeps watch.', 'Ngủ ngon nhé.<br>Sune vẫn canh gác.'),
          copy: t('Schedule upkeep when the world quiets down. Check active players before saving or restarting, with every tool call recorded in the audit log.', 'Chuẩn bị bảo trì khi thế giới vắng người. Kiểm tra người chơi đang trực tuyến trước khi lưu hoặc khởi động lại, mọi lệnh đều có nhật ký đầy đủ.'),
          image: 'assets/mascots/fubuki-sleep.webp',
          note: t('Shhh… three explorers are still building.', 'Suỵt… vẫn còn ba người chơi đang xây dựng.'),
          status: t('3 players online · Restart waiting', '3 người chơi trực tuyến · Chờ khởi động lại'),
          detail: t('Full audit trail on every MCP call', 'Nhật ký kiểm tra đầy đủ cho từng lời gọi MCP')
        }
      ];
      const scene = scenes[activeScene];
      const controls = `<div class="lang-control" aria-label="${t('Language','Ngôn ngữ')}"><button data-lang="en" aria-pressed="${state.lang === 'en'}">EN</button><span>/</span><button data-lang="vi" aria-pressed="${state.lang === 'vi'}">VI</button></div><button class="theme-control" data-theme-cycle title="${t('Change theme: ','Đổi giao diện: ')}${state.theme}" aria-label="${t('Change color theme','Đổi giao diện màu')}">${i(state.theme === 'system' ? 'system' : state.theme === 'dark' ? 'moon' : 'sun')}</button>`;
      const consoleLines = [
        ['14:32:01','MCP','mcp','tools/call minecraft:get_server_status {}'],
        ['14:32:01','OK','ok','19.9 TPS · 3 / 50 players · Boreal Survival'],
        ['14:32:03','RCON','rcon','/list -> Frostbyte, Nova, RedstoneFox'],
        ['14:32:07','MCP','mcp','tools/call minecraft:run_command { cmd: "/time set night" }'],
        ['14:32:07','GATE','gate','Policy tier: Administrative · Hanko approval required'],
        ['14:32:07','GATE','gate','Paused before RCON · Waiting for owner seal'],
        ['14:32:12','HANKO','hanko','承認 Stamped by Frostbyte (SHA-256 verified)'],
        ['14:32:12','RCON','rcon','> time set night'],
        ['14:32:13','OK','ok','Set the time to 13000 · Logged to audit trail']
      ];
      const players = [
        ['Frostbyte','Admin','2h 14m','28 ms'],
        ['Nova','Member','46m','42 ms'],
        ['RedstoneFox','Moderator','1h 08m','35 ms']
      ];

      const network = `<div class="network" role="img" aria-label="${t('AI request through Sune MCP and Host Connector to Minecraft Server, with a response path back.','Yêu cầu AI qua Sune MCP và Host Connector đến máy chủ Minecraft, với đường phản hồi quay lại.')}">
        <svg class="network-svg" viewBox="0 0 570 470" aria-hidden="true"><defs><marker id="route-arrow" markerWidth="7" markerHeight="7" refX="5" refY="3.5" orient="auto"><path d="M0 0L6 3.5L0 7" fill="none" stroke="var(--action)"/></marker></defs><path class="route-grid" d="M10 130H560 M10 360H560 M100 10V455 M470 10V455" fill="none" stroke-dasharray="2 9"/><path class="route" d="M147 82C147 142 288 85 288 157" marker-end="url(#route-arrow)"/><path class="route" d="M371 217C500 217 491 262 461 310" marker-end="url(#route-arrow)"/><path class="route" d="M444 363C444 423 277 345 238 432" marker-end="url(#route-arrow)"/><path class="route route-response" d="M143 415C48 415 54 226 138 221S161 125 110 83"/><path class="route-glow" d="M147 82C147 142 288 85 288 157 M371 217C500 217 491 262 461 310 M444 363C444 423 277 345 238 432" fill="none"/><path class="route" d="M198 220H110" stroke-dasharray="2 4"/></svg>
        <div class="network-node node-client">${i('zap',22)}<div>${t('AI assistant','Trợ lý AI')}<small>get_server_status()</small></div></div>
        <div class="network-node node-sune">${mark}<span>Sune</span><small>MCP CONTROL LAYER</small></div>
        <div class="network-node node-host">${i('shield',22)}<div>${t('Host connector','Host connector')}<small>${t('Outbound RCON bridge','Cầu nối RCON chủ động')}</small></div></div>
        <div class="network-node node-server">${i('server',22)}<div>Boreal Survival<small>${t('Minecraft server · Online','Máy chủ Minecraft · Trực tuyến')}</small></div></div>
        <span class="network-label label-request">${t('MCP REQUEST','YÊU CẦU MCP')}</span><span class="network-label label-policy">${t('POLICY CHECK','KIỂM TRA QUYỀN')}<br>${t('Scoped · Audited','Giới hạn · Ghi log')}</span><span class="network-label label-response">${t('LIVE STATE','TRẠNG THÁI THẬT')}<br>19.9 TPS · 3 ${t('players','người chơi')}</span>
      </div>`;

      const hero = `<section id="hero-top" class="anime-hero" data-anime-scene="${scene.key}" aria-labelledby="anime-hero-title">
        <div class="anime-ambient" aria-hidden="true"></div>
        <div class="wrap anime-hero-main">
          <div class="anime-scene-copy">
            <div class="anime-kicker"><span>MCP CONTROL LAYER</span><span>·</span><span>世界管理</span></div>
            <h1 id="anime-hero-title">${scene.title}</h1>
            <p class="anime-hero-description">${scene.copy}</p>
            <div class="anime-hero-actions">
              <a class="button anime-connect" href="#/connect">${i('server',18)}${t('Connect your server','Kết nối máy chủ')}</a>
              <a class="button anime-demo" href="#/dashboard/overview?demo=1">${i('play',16)}${t('Open demo deck','Mở bảng mẫu')}</a>
            </div>
            <div class="anime-scene-status">${i(activeScene===0?'activity':activeScene===1?'shield':'pause',15)}<span>${scene.status.replace(/\d+(?:\.\d+)?(?:\s*\/\s*\d+)?/g, number => `<span class="inline-number">${number}</span>`)}</span></div>
          </div>
        </div>
        <div class="anime-mascot-stage anime-mascot-${scene.key}" aria-hidden="true">
          <div class="anime-mascot-aura"></div>
          <img class="anime-mascot" src="${scene.image}" alt="" width="${activeScene===0?'1254':activeScene===1?'1303':'480'}" height="${activeScene===0?'1254':activeScene===1?'1207':'480'}" fetchpriority="high" decoding="async">
          <div class="anime-handnote">${scene.note}</div>
        </div>
        <div class="wrap anime-scene-navigation">
          <button type="button" class="anime-scene-arrow" data-anime-prev aria-label="${t('Previous scene','Cảnh trước')}">${i('arrow',20)}</button>
          <div class="anime-scene-tabs" role="group" aria-label="${t('Explore Sune workflows','Khám phá quy trình Sune')}">
            ${scenes.map((item,index)=>`<button type="button" class="anime-scene-tab ${index===activeScene?'is-active':''}" data-anime-slide="${index}" aria-pressed="${index===activeScene}"><img src="${item.thumb || item.image}" alt="" width="160" height="160" loading="lazy" decoding="async"><span class="anime-scene-tab-copy"><span class="anime-scene-index">0${index+1}</span><span>${item.label}</span></span></button>`).join('')}
          </div>
          <button type="button" class="anime-scene-arrow" data-anime-next aria-label="${t('Next scene','Cảnh tiếp theo')}">${i('arrow',20)}</button>
        </div>
        <div class="wrap anime-hero-foot"><span></span><p aria-live="polite">${t('Live workspace & interactive demo','Hỗ trợ kết nối thật & demo tương tác')}<small>${scene.detail}</small></p><span></span></div>
      </section>`;

      const initialBeat = deckApproved ? '3' : '2';
      const byoBar = `<div class="byo-ai-strip" role="group" aria-label="${t('Bring your own AI client','Chọn trợ lý AI của bạn')}">
        <div class="byo-ai-left">
          <span class="byo-ai-tag">BYO-AI</span>
          <span class="byo-ai-label">${t('Use your own AI plan · $0 AI markup from Sune','Dùng chính gói AI của bạn · 0đ phí AI từ Sune')}</span>
        </div>
        <div class="byo-ai-pills">
          ${[
            ['antigravity','Antigravity'],
            ['claude','Claude'],
            ['codex','Codex'],
            ['cursor','Cursor']
          ].map(([key,lbl],idx)=>`<button type="button" class="byo-ai-pill${idx===0?' is-active':''}" data-byo-client="${key}" aria-pressed="${idx===0}">${lbl}</button>`).join('')}
        </div>
      </div>`;

      const presetBar = `<div class="try-preset-bar" role="group" aria-label="${t('Try live Minecraft scenarios','Thử kịch bản Minecraft trực tiếp')}">
        ${[
          ['night',t('Night sky','Đổi trời đêm'),'T1'],
          ['rain',t('Call rain','Gọi mưa bão'),'T1'],
          ['eyes',t('Lag check (AI Eyes)','Soi lag (AI Eyes)'),'READ'],
          ['kick',t('Kick griefer','Kick kẻ phá'),'T2'],
          ['sealed',t('Test /fill 531k','Thử phá /fill'),'封印']
        ].map(([key,lbl,chip],idx)=>`<button type="button" class="try-preset-btn${idx===0?' is-active':''}${key==='sealed'?' is-danger':''}" data-try-preset="${key}" aria-pressed="${idx===0}"><span>${lbl}</span><small>${chip}</small></button>`).join('')}
      </div>`;

      const deckConsoleView = `<div class="chronicle-split">
        <div class="chronicle-console-panel" data-console-panel>
          <div class="chronicle-console-head">
            <span data-console-client>MCP JSON-RPC // antigravity-mcp</span>
            <span class="chronicle-console-meta">
              <span class="chronicle-progress-pill" data-console-progress>${deckApproved ? '9 / 9' : '6 / 9'} ${t('lines','dòng')}</span>
              <span class="badge online">${t('Connected','Đã kết nối')}</span>
            </span>
          </div>
          <div class="chronicle-scrub-track" aria-hidden="true"><span class="chronicle-scrub-meter" data-console-bar></span></div>
          ${presetBar}
          <div class="chronicle-console-body" data-console-body role="log" aria-label="${t('Live MCP and RCON transcript','Nhật ký MCP và RCON trực tiếp')}">
            ${consoleLines.map(([time,tag,kind,line],idx)=>`<div class="chronicle-line is-${kind}-line" data-console-line="${idx}"><span class="chronicle-line-time">${time}</span><span class="chronicle-line-tag tag-${kind}">${tag}</span><span class="chronicle-line-text"><span class="console-original">${line}</span><span class="console-typed" aria-hidden="true"></span></span></div>`).join('')}
          </div>
          <form class="sandbox-cmd-form" data-sandbox-form>
            <span class="sandbox-cmd-slash" aria-hidden="true">/</span>
            <input class="sandbox-cmd-input" type="text" data-sandbox-input autocomplete="off" spellcheck="false" maxlength="250" aria-label="${t('Try any Minecraft command','Gõ thử bất kỳ lệnh Minecraft nào')}" placeholder="${t('Try any command: /weather rain, /give Steve diamond 5, /op Hacker…','Gõ thử lệnh bất kỳ: /weather rain, /give Steve diamond 5, /op Hacker…')}">
            <button type="submit" class="button primary small sandbox-cmd-run">${t('Test gate','Thử cổng')}</button>
          </form>
          <div class="chronicle-console-foot">
            <span>${t('Runs Sune’s real 3-tier safety contract live in your browser','Chạy đúng bộ luật an toàn 3 tầng thật của Sune ngay trên trình duyệt')}</span>
            <span>SHA-256 · RCON</span>
          </div>
        </div>
        <div class="chronicle-theater" data-theater-stage data-beat="${initialBeat}">
          <div class="world-viewport" data-theater-sky data-world-viewport data-scene="${deckApproved ? 'night' : 'day'}">
            <img class="world-scene-img is-day" src="assets/minecraft/world-day.webp" alt="${t('Boreal Survival daytime campsite','Khu cắm trại Boreal Survival ban ngày')}" width="1200" height="800" loading="lazy" decoding="async">
            <img class="world-scene-img is-night" src="assets/minecraft/world-night.webp" alt="" width="1200" height="800" loading="lazy" decoding="async" aria-hidden="true">
            <img class="world-scene-img is-rain" src="assets/minecraft/world-rain.webp" alt="" width="1200" height="800" loading="lazy" decoding="async" aria-hidden="true">
            <canvas class="world-rain-canvas" data-world-rain aria-hidden="true"></canvas>
            <div class="world-wipe-flash" aria-hidden="true"></div>
            <div class="world-vignette" aria-hidden="true"></div>
            <div class="chronicle-world-hud">
              <div class="world-hud-top">
                <span class="chronicle-world-time" data-theater-time>${deckApproved ? 'TIME: 13000 · NIGHT' : 'TIME: 1000 · DAY'}</span>
                <span class="world-hud-chip" data-world-tps>20.0 TPS · 12.4ms</span>
                <span class="world-hud-chip" data-world-players>3/50</span>
              </div>
            </div>
            <div class="chronicle-stamp-seal ${deckApproved ? 'is-stamped' : ''}" data-theater-stamp aria-hidden="true">
              <strong>承認</strong>
              <span>STAMPED</span>
            </div>
            <div class="world-bottom-overlay">
              <div class="world-chat-box" data-world-chat aria-live="polite">
                <div class="world-chat-line">${deckApproved ? 'Set the time to 13000' : t('Connected to Boreal Survival (127.0.0.1:25575)','Đã nối Boreal Survival (127.0.0.1:25575)')}</div>
              </div>
              <div class="world-actionbar${deckApproved ? ' is-visible' : ''}" data-world-actionbar role="status">✦ Sune: time set night</div>
            </div>
          </div>
          <div class="chronicle-hanko-card">
            <div class="chronicle-beat-pills" aria-hidden="true">
              <span class="chronicle-beat-pill is-done" data-beat-step="1">01 · ${t('Inspect','Đọc trạng thái')}</span>
              <span class="chronicle-beat-pill ${deckApproved ? 'is-done' : 'is-active'}" data-beat-step="2">02 · ${t('Hanko Gate','Cổng duyệt')}</span>
              <span class="chronicle-beat-pill ${deckApproved ? 'is-active' : ''}" data-beat-step="3">03 · ${t('Executed','Thực thi')}</span>
            </div>
            <div class="chronicle-command-row">
              <div class="sandbox-kinetic-wrap">
                <span class="sandbox-tier-pill is-world" data-command-tier>TIER 1 · WORLD</span>
                <code class="sandbox-kinetic-cmd" data-kinetic-cmd>/time set night</code>
              </div>
              <span class="hanko-seal"><span class="hanko-kanji">承認</span><span data-theater-badge>${deckApproved ? t('STAMPED','ĐÃ DUYỆT') : t('WAITING','CHỜ DUYỆT')}</span></span>
            </div>
            <div class="chronicle-operator-inline">
              <div class="chronicle-mascot-frame is-compact">
                <img class="chronicle-mascot-img is-calm" src="assets/mascots/fubuki-hero-v2-thumb.webp" alt="" width="160" height="160" decoding="async">
                <img class="chronicle-mascot-img is-gate" src="assets/mascots/fubuki-sad-thumb.webp" alt="" width="160" height="160" decoding="async">
              </div>
              <p class="chronicle-operator-note" data-theater-caption>${deckApproved
                ? t('Approved and executed. Boreal sky is now starry night, and every tool call is in the audit log.','Đã duyệt và thực thi. Bầu trời Boreal đã chuyển sang đêm sao, toàn bộ lệnh đã được ghi nhật ký.')
                : t('AI proposed /time set night. Press Approve or try any Minecraft command on the left to watch Boreal Survival react.','AI đề xuất /time set night. Bấm Phê duyệt hoặc gõ thử bất kỳ lệnh Minecraft nào bên trái để xem thế giới phản ứng ngay.')}</p>
            </div>
            <div class="chronicle-action-row">
              <button type="button" class="button primary small chronicle-approve-btn" data-deck-approve ${deckApproved ? 'hidden' : ''}>${i('check',16)}${t('Approve command','Phê duyệt lệnh')}</button>
              <button type="button" class="button secondary small" data-deck-reset ${deckApproved ? '' : 'hidden'}>${i('refresh',15)}${t('Replay sequence','Chạy lại kịch bản')}</button>
              <a class="button secondary small" href="#/dashboard/console?demo=1">${t('Open full deck','Mở bảng đầy đủ')}</a>
            </div>
            <div class="chronicle-status-note" data-theater-status role="status" aria-live="polite">${deckApproved ? t('Executed in Boreal Survival · Set time to 13000.','Đã thực thi trong Boreal Survival · Chuyển giờ sang 13000.') : ''}</div>
          </div>
        </div>
      </div>`;

      const deckHealthView = `<div class="status-surface" style="border:0;padding:0">
        <div class="status-metrics">
          ${[
            [t('TICK RATE','TỐC ĐỘ TICK'),'19.9','TPS'],
            [t('PLAYERS','NGƯỜI CHƠI'),'3','/ 50'],
            [t('MEMORY','BỘ NHỚ'),'4.2','/ 8 GB'],
            ['CPU','34','%'],
            ['PING','42','ms'],
            [t('UPTIME','THỜI GIAN CHẠY'),'4d 12h','']
          ].map(([name,n,unit])=>`<div class="status-metric"><div class="metric-name">${name}</div><div class="metric-number">${n} <small>${unit}</small></div></div>`).join('')}
        </div>
        <div class="trend">
          <div class="trend-label"><span>${t('Tick rate · 60-minute snapshot','TPS · biểu đồ 60 phút')}</span><span class="inline-number">19.9 TPS</span></div>
          <svg data-status-trend role="img" viewBox="0 0 600 80" preserveAspectRatio="none" aria-label="${t('Stable tick rate trend','Biểu đồ TPS ổn định')}"><path data-trend-grid d="M0 68H600 M0 35H600" stroke="var(--border)" fill="none" stroke-dasharray="3 5"/><path data-trend-line d="M0 40L23 37L48 38L74 35L96 39L121 38L146 30L171 32L197 34L222 29L245 35L270 33L299 29L325 31L350 28L375 29L402 26L428 29L452 25L478 27L505 26L530 29L557 25L580 27L600 24" fill="none" stroke="var(--action)" stroke-width="2.2"/></svg>
        </div>
      </div>`;

      const deckPlayersView = `<div class="player-table" style="border:0;padding:0">
        <div class="player-line table-head"><span>${t('PLAYER','NGƯỜI CHƠI')}</span><span class="role-column">${t('ROLE','VAI TRÒ')}</span><span class="session-column">${t('SESSION','PHIÊN')}</span><span>PING</span><span></span></div>
        ${players.map(([name,role,session,ping])=>`<div class="player-line"><span class="player-identity">${api.mcAvatar(name)}<span><strong>${name}</strong></span></span><span class="role-column muted">${t(role,role==='Admin'?'Quản trị':role==='Moderator'?'Điều hành':'Thành viên')}</span><span class="session-column mono muted">${session}</span><span class="mono muted">${ping}</span><a class="icon-button" href="#/dashboard/players?demo=1" aria-label="${t('Manage ','Quản lý ')}${name}">${i('more',18)}</a></div>`).join('')}
      </div>`;

      const commandDeck = `<section id="console-feature" class="chronicle-stage-section" aria-labelledby="chronicle-stage-title">
        <div class="wrap">
          <div class="chronicle-stage-head reveal">
            <div>
              <div class="eyebrow section-label"><span class="section-index">01</span> / ${t('TRY IT LIVE · COMMAND STAGE','THỬ TRỰC TIẾP · SÂN KHẤU LỆNH')} <span class="jp-sublabel">実況制御</span></div>
              <h2 id="chronicle-stage-title">${t('Test any Minecraft command<br>against your Hanko gate.','Thử mọi lệnh Minecraft<br>qua cổng dấu duyệt thật.')}</h2>
            </div>
            <div class="chronicle-stage-intro">
              <p>${t('Pick a scenario or type your own command below. Sune classifies every call across 3 safety tiers, blocks destructive commands before RCON, and streams world reactions live.','Chọn kịch bản hoặc tự gõ lệnh bất kỳ bên dưới. Sune phân loại từng lệnh theo 3 tầng an toàn, chặn cứng lệnh phá hoại trước RCON và phản hồi ngay trong thế giới.')}</p>
              <span class="chronicle-scroll-cue"><span class="chronicle-scroll-cue-dot" aria-hidden="true"></span><span>${t('Live 3-tier sandbox · BYO-AI $0 markup','Sandbox 3 tầng thật · Dùng AI riêng 0đ phụ phí')}</span></span>
            </div>
          </div>
          <div class="chronicle-stage-pin" data-chronicle-pin data-active-tab="${activeDeckTab}">
            ${byoBar}
            <div class="chronicle-stage-bar">
              <div class="chronicle-world-id">
                <span class="chronicle-world-name">${i('server',17)}Boreal Survival</span>
                <span class="badge online">${t('Online','Trực tuyến')}</span>
                <span class="chronicle-telemetry-strip" data-stage-telemetry><strong>20.0</strong> TPS <span>·</span> <strong>3/50</strong> ${t('players','người chơi')} <span>·</span> Paper 1.21.4</span>
              </div>
              <div class="chronicle-stage-tabs" role="tablist" aria-label="${t('Command stage views','Chế độ sân khấu lệnh')}">
                ${[
                  ['console','terminal',t('Try-it-Live Stage','Thử lệnh trực tiếp')],
                  ['health','activity',t('Server Health','Hiệu năng')],
                  ['players','users',t('Players (3)','Người chơi (3)')]
                ].map(([key,ic,lbl])=>`<button type="button" role="tab" class="chronicle-stage-tab ${activeDeckTab===key?'is-active':''}" data-deck-tab="${key}" aria-selected="${activeDeckTab===key}">${i(ic,15)}<span>${lbl}</span></button>`).join('')}
              </div>
            </div>
            <div class="chronicle-stage-body">
              ${activeDeckTab==='console' ? deckConsoleView : activeDeckTab==='health' ? deckHealthView : deckPlayersView}
            </div>
            <div class="chronicle-stage-footer">
              <span>${t('Scoped MCP server · Outbound RCON · Full audit trail','MCP Server giới hạn quyền · RCON chủ động · Nhật ký đầy đủ')}</span>
              <a class="text-link" href="#/dashboard/overview?demo=1">${t('Explore full workspace','Khám phá toàn bộ không gian')}</a>
            </div>
          </div>
        </div>
      </section>`;

      const portalDestination = `<div id="sune-after-portal" class="chronicle-arrival" tabindex="-1">
        <div class="wrap chronicle-arrival-inner">
          <div class="chronicle-arrival-left">
            <p>${t('Entered Boreal Survival MCP layer. Keep scrolling to step through a live AI command.','Đã bước vào tầng điều khiển MCP của Boreal Survival. Cuộn tiếp để theo dõi từng nhịp lệnh AI.')}</p>
          </div>
          <div class="chronicle-arrival-stats">
            <span><strong>19.9</strong> TPS</span>
            <span><strong>3 / 50</strong> ${t('ONLINE','TRỰC TUYẾN')}</span>
            <span class="hanko-seal"><span class="hanko-kanji">承認</span><span>${t('GATE ARMED','CỔNG SẴN SÀNG')}</span></span>
          </div>
        </div>
      </div>`;

      const buildConnectorGuides = (tr) => ({
        rcon: {
          icon: 'terminal',
          title: tr('Outbound RCON Connector (Recommended for local & LAN)', 'Outbound RCON Connector (Khuyên dùng cho máy cá nhân & LAN)'),
          intro: tr('Run the lightweight sune-connector.mjs bridge beside your Minecraft server. Your server never opens a public RCON port to the internet.', 'Chạy cầu nối nhẹ sune-connector.mjs ngay cạnh máy chủ Minecraft. Không cần mở cổng RCON công khai ra internet.'),
          filename: 'mcp-config.json',
          foot: tr('Paste your server MCP endpoint from Sune Connect into Claude, Cursor, or any MCP client.', 'Dán endpoint MCP của máy chủ từ mục Kết nối của Sune vào Claude, Cursor hoặc bất kỳ AI client nào.'),
          code: [
            '{',
            '  "mcpServers": {',
            '    "sune": {',
            '      "url": "https://sune-web.pages.dev/mcp/your-server-id",',
            '      "transport": "streamable-http"',
            '    }',
            '  }',
            '}'
          ],
          steps: [
            [tr('Enable local RCON in server.properties','Bật RCON nội bộ trong server.properties'), tr('Bind RCON to 127.0.0.1 with a local password. Keep port 25575 private on your machine.','Gắn RCON tại 127.0.0.1 cùng mật khẩu nội bộ. Giữ cổng 25575 riêng tư trên máy của bạn.')],
            [tr('Sign in with Discord & issue a connector token','Đăng nhập Discord & lấy token kết nối'), tr('Create your server entry in Sune Connect to generate a scoped connector token and MCP URL.','Tạo máy chủ trong mục Kết nối của Sune để nhận token connector và đường dẫn MCP riêng.')],
            [tr('Start the bridge & connect your AI client','Chạy cầu nối & kết nối trợ lý AI'), tr('Launch sune-connector.mjs locally and paste the MCP endpoint into Claude, Cursor, or your agent.','Khởi chạy sune-connector.mjs tại máy và dán endpoint MCP vào Claude, Cursor hoặc agent của bạn.')]
          ]
        },
        panel: {
          icon: 'settings',
          title: tr('A panel-managed host','Host quản lý bằng panel'),
          intro: tr('Keep your existing Pterodactyl or managed Minecraft panel while routing AI tool calls through Sune policy checks.', 'Giữ nguyên panel quản trị hiện có của bạn trong khi định tuyến mọi lời gọi AI qua lớp kiểm soát quyền của Sune.'),
          filename: 'mcp-panel-config.json',
          foot: tr('Keep panel credentials on your host side while AI clients talk only to your scoped Sune endpoint.', 'Giữ thông tin panel ở phía host trong khi AI client chỉ gọi qua endpoint Sune giới hạn quyền.'),
          code: [
            '{',
            '  "mcpServers": {',
            '    "sune-panel": {',
            '      "url": "https://sune-web.pages.dev/mcp/your-panel-id",',
            '      "defaultScope": "read-only",',
            '      "approvalGate": "hanko"',
            '    }',
            '  }',
            '}'
          ],
          steps: [
            [tr('Create restricted host access','Tạo quyền truy cập host giới hạn'), tr('Scope credentials to one Minecraft server and start with read-only status and player checks.','Giới hạn thông tin truy cập cho một máy chủ Minecraft và bắt đầu với quyền chỉ đọc.')],
            [tr('Connect via outbound bridge','Kết nối qua cầu nối chủ động'), tr('Run the connector alongside your host without exposing admin credentials to AI prompts.','Chạy connector bên phía host để không bao giờ lộ thông tin quản trị trong prompt AI.')],
            [tr('Enable approvals per tool','Bật phê duyệt theo từng công cụ'), tr('Allow status and list automatically while gating restarts, moderation, and world edits.','Cho phép lệnh đọc trạng thái tự động và giữ cổng duyệt cho thao tác quản trị.')]
          ]
        },
        vps: {
          icon: 'server',
          title: tr('Your own VPS or dedicated server','VPS hoặc máy chủ riêng'),
          intro: tr('Deploy the Sune connector inside your own VPS or Docker stack so every command passes through your server-side allowlist.', 'Triển khai connector của Sune ngay trên VPS hoặc Docker để mọi lệnh đi qua danh sách cho phép tại phía bạn.'),
          filename: 'sune-vps-bridge.json',
          foot: tr('Run as a non-root service bound to local RCON so every approved action is logged end-to-end.', 'Chạy dịch vụ không quyền root gắn vào RCON nội bộ để mọi thao tác đã duyệt đều có nhật ký.'),
          code: [
            '{',
            '  "connector": "sune-connector.mjs",',
            '  "rconHost": "127.0.0.1:25575",',
            '  "mcpEndpoint": "https://sune-web.pages.dev/mcp/your-vps-id",',
            '  "auditLog": true',
            '}'
          ],
          steps: [
            [tr('Isolate a dedicated service account','Tách tài khoản dịch vụ riêng'), tr('Run the connector as a non-root process pointing only to your local Minecraft RCON socket.','Chạy connector không cần quyền root, chỉ kết nối đến RCON nội bộ của Minecraft.')],
            [tr('Set approval rules in Permissions','Thiết lập quy tắc trong Quyền truy cập'), tr('Choose manual approval per command or toggle Auto-Approve during live demos.','Chọn duyệt thủ công từng lệnh hoặc bật Tự động Duyệt khi demo trực tiếp.')],
            [tr('Verify with live audit logs','Kiểm chứng bằng nhật ký kiểm tra'), tr('Every MCP call records caller identity, command payload, and execution status.','Mọi lời gọi MCP đều lưu người gửi, nội dung lệnh và kết quả thực thi.')]
          ]
        }
      });
      this._buildConnectorGuides = buildConnectorGuides;
      const connectorGuides = buildConnectorGuides(t);
      const guide = connectorGuides[activeConnector];
      const renderConfigLines = (lines) => lines.map((line, idx) => `<div class="chronicle-code-line" data-config-line="${idx}"><span class="chronicle-code-num">${String(idx + 1).padStart(2, '0')}</span><span class="chronicle-code-cell"><span class="code-original">${line}</span><span class="code-typed" aria-hidden="true"></span></span></div>`).join('');
      this._renderConfigLines = renderConfigLines;

      const setup = `<section id="setup" class="section setup-section anime-setup">
        <div class="wrap">
          <div class="anime-setup-heading reveal">
            <div class="eyebrow section-label"><span class="section-index">03</span> / ${t('CONNECT YOUR HOST','KẾT NỐI MÁY CHỦ')} <span class="jp-sublabel">接続</span></div>
            <h2>${t('Your host. Your tools.<br>Your boundaries.','Host của bạn. Công cụ của bạn.<br>Giới hạn do bạn chọn.')}</h2>
            <p>${t('Pick how you host Minecraft. Follow the setup guide for your live server or explore the interactive demo workspace first.','Chọn cách bạn vận hành Minecraft. Làm theo hướng dẫn cho máy chủ thật hoặc thử trước trong không gian mẫu.')}</p>
          </div>
          <div class="anime-connector-picker" role="group" aria-label="${t('Choose a connection approach','Chọn cách kết nối')}">
            ${[['rcon','terminal',t('Outbound RCON','RCON chủ động')],['panel','settings',t('Host panel','Panel host')],['vps','server',t('VPS / Dedicated','VPS / Host riêng')]].map(([key,ic,label])=>`<button type="button" class="anime-connector ${key===activeConnector?'is-active':''}" data-anime-connector="${key}" aria-pressed="${key===activeConnector}">${i(ic,18)}<span>${label}</span></button>`).join('')}
          </div>
          <div class="setup-layout anime-setup-guide reveal">
            <div>
              <div class="anime-guide-title" data-guide-title>${i(guide.icon,24)}<h3>${guide.title}</h3></div>
              <p class="anime-guide-intro" data-guide-intro>${guide.intro}</p>
              <div class="setup-steps" data-guide-steps>${guide.steps.map(([h,p],x)=>`<div class="setup-step"><span class="step-circle">0${x+1}</span><div><h4>${h}</h4><p>${p}</p></div></div>`).join('')}</div>
              <div class="anime-guide-actions">
                <a class="button primary" href="#/connect">${t('Start server connection','Bắt đầu kết nối máy chủ')}</a>
                <a class="text-link" href="#/dashboard/permissions?demo=1">${t('Preview tool permissions','Xem quyền công cụ')}</a>
              </div>
            </div>
            <div class="config-window chronicle-code-window" data-config-window>
              <div class="config-head chronicle-code-head">
                <span class="chronicle-code-filename" data-config-filename>${guide.filename}</span>
                <button type="button" class="chronicle-copy-btn" data-copy-config aria-label="${t('Copy example configuration','Sao chép cấu hình mẫu')}">${i('copy',15)}<span>${t('Copy','Sao chép')}</span></button>
              </div>
              <div class="chronicle-code-body" data-config-code role="region" aria-label="${guide.filename}">${renderConfigLines(guide.code)}</div>
              <div class="config-foot chronicle-code-foot" data-config-foot>${guide.foot}</div>
              <div class="anime-guide-policy">
                <span>${i('shield',17)}${t('Start read-only by default','Mặc định bắt đầu với chỉ đọc')}</span>
                <span>${i('lock',17)}${t('Hanko approval gate for sensitive commands','Cổng phê duyệt cho lệnh quan trọng')}</span>
                <span>${i('history',17)}${t('Audit log for every request and result','Nhật ký kiểm tra cho mọi lệnh và kết quả')}</span>
              </div>
            </div>
          </div>
        </div>
      </section>`;

      return `<div class="marketing-page anime-marketing">
        <header class="public-header">
          <nav class="public-nav wrap" aria-label="${t('Main navigation','Điều hướng chính')}">
            <a class="brand" href="#/">${mark}Sune</a>
            <div class="public-nav-links">
              <a href="#console-feature">${t('Command Deck','Bảng điều khiển')}</a>
              <a href="#architecture">${t('Permissions','Kiến trúc & Quyền')}</a>
              <a href="#/connect">${t('Connect','Kết nối')}</a>
              <a href="#/docs">${t('Docs','Tài liệu')}</a>
              <a href="#/pricing">${t('Pricing','Chi phí')}</a>
            </div>
            <div class="nav-controls">
              ${controls}
              <a class="button ghost sign-in-link" href="#/signin">${t('Sign In','Đăng nhập')}</a>
              <a class="button secondary anime-nav-demo" href="#/dashboard/overview?demo=1">${t('Open demo','Mở demo')}</a>
              <button class="icon-button mobile-menu" data-menu aria-expanded="false" aria-label="${t('Open navigation','Mở điều hướng')}">${i('menu')}</button>
            </div>
          </nav>
          <div class="mobile-nav-panel" hidden>
            <a href="#console-feature">${t('Command Deck','Bảng điều khiển')}</a>
            <a href="#architecture">${t('Permissions','Kiến trúc & Quyền')}</a>
            <a href="#/docs">${t('Docs','Tài liệu')}</a>
            <a href="#/connect">${t('Connect','Kết nối')}</a>
            <a href="#/pricing">${t('Pricing','Chi phí')}</a>
            <a href="#/signin">${t('Sign In','Đăng nhập')}</a>
            <a href="#/dashboard/overview?demo=1">${t('Open demo','Mở demo')}</a>
          </div>
        </header>
        <aside class="f3-waypoint-rail is-over-dark" data-f3-rail aria-label="${t('Dimension chapter navigation','Điều hướng chương thế giới')}">
          <div class="f3-waypoint-head">
            <span class="f3-waypoint-short" data-f3-short>Y:64</span>
            <span class="f3-waypoint-dim" data-f3-dim>DIM: OVERWORLD</span>
            <span class="f3-waypoint-coords" data-f3-coords>X:0 Y:64 Z:0</span>
          </div>
          <div class="f3-waypoint-list">
            ${[
              ['#hero-top','00',t('OVERWORLD','OVERWORLD')],
              ['#end-journey','01',t('THE END','THE END')],
              ['#console-feature','02',t('COMMAND','COMMAND')],
              ['#architecture','03',t('POLICY','POLICY')],
              ['#setup','04',t('CONNECT','CONNECT')]
            ].map(([target,idx,lbl],n)=>`<button type="button" class="f3-waypoint-item ${n===0?'is-active':''}" data-f3-target="${target}"><span class="f3-waypoint-tick" aria-hidden="true"></span><span class="f3-waypoint-index">${idx}</span><span>${lbl}</span></button>`).join('')}
          </div>
        </aside>
        <main id="main-content" tabindex="-1">
          ${hero}
          ${window.SuneEndPortal.render(state, api, portalDestination)}
          ${commandDeck}
          <div id="shoji-divider" class="shoji-divider" data-shoji-divider aria-hidden="true">
            <div class="shoji-backdrop">
              <div class="wrap shoji-reveal-core" data-shoji-core>
                <p class="shoji-mantra">${t('Every AI call crosses a verifiable boundary before touching your world.','Mọi lệnh AI đều đi qua một cổng kiểm soát rõ ràng trước khi chạm vào thế giới của bạn.')}</p>
              </div>
            </div>
            <div class="shoji-door shoji-door-left" data-shoji-left>
              <svg class="shoji-lattice-svg" width="100%" height="100%" aria-hidden="true"><defs><pattern id="shoji-kumiko-l" width="64" height="46" patternUnits="userSpaceOnUse"><path d="M64 0H0V46" fill="none" stroke="currentColor" stroke-width="1.5"/></pattern></defs><rect width="100%" height="100%" fill="url(#shoji-kumiko-l)"/></svg>
              <div class="shoji-stile"></div>
              <div class="shoji-seal-half shoji-seal-left"><span>権</span></div>
            </div>
            <div class="shoji-door shoji-door-right" data-shoji-right>
              <svg class="shoji-lattice-svg" width="100%" height="100%" aria-hidden="true"><defs><pattern id="shoji-kumiko-r" width="64" height="46" patternUnits="userSpaceOnUse"><path d="M0 0H64V46" fill="none" stroke="currentColor" stroke-width="1.5"/></pattern></defs><rect width="100%" height="100%" fill="url(#shoji-kumiko-r)"/></svg>
              <div class="shoji-stile"></div>
              <div class="shoji-seal-half shoji-seal-right"><span>限</span></div>
            </div>
          </div>
          <section id="architecture" class="section architecture-section chronicle-architecture">
            <div class="wrap">
              <div class="anime-architecture-intro">
                <div class="architecture-head reveal">
                  <div class="eyebrow section-label"><span class="section-index">02</span> / ${t('ARCHITECTURE & PERMISSIONS','KIẾN TRÚC & QUYỀN HẠN')} <span class="jp-sublabel">権限</span></div>
                  <h2>${t('Zero-trust routing.<br>Clear tool boundaries.','Định tuyến không tin cậy.<br>Ranh giới quyền rõ ràng.')}</h2>
                  <p class="muted" style="margin-top:20px">${t('AI asks. Sune enforces your policy and routes approved calls through your outbound connector. Your Minecraft world responds with structured state.','AI gửi yêu cầu. Sune kiểm tra chính sách và chuyển lệnh đã duyệt qua connector chủ động. Máy chủ Minecraft phản hồi trạng thái rõ ràng.')}</p>
                </div>
                <div class="anime-routing reveal">${network}</div>
              </div>
              <div class="redstone-conduit" data-redstone-conduit>
                <div class="redstone-rail" aria-hidden="true">
                  <div class="redstone-wire-base"></div>
                  <div class="redstone-wire-fill" data-redstone-wire></div>
                  <div class="redstone-pips">
                    ${[0,1,2,3].map(idx=>`<span class="redstone-pip is-powered" data-redstone-pip="${idx}"><img class="redstone-repeater-img is-off" src="assets/minecraft/redstone-repeater-off.webp" alt="" width="128" height="84" decoding="async"><img class="redstone-repeater-img is-on" src="assets/minecraft/redstone-repeater-on.webp" alt="" width="128" height="84" decoding="async"></span>`).join('')}
                  </div>
                </div>
                <div class="redstone-grid">
                  ${[
                    ['01','zap',t('AI assistant','Trợ lý AI'),'tools/call JSON-RPC',t('Turns natural requests into typed MCP tool calls instead of raw console guessing.','Chuyển yêu cầu tự nhiên thành lời gọi công cụ MCP có kiểu dữ liệu rõ ràng.'),false],
                    ['02','shield','Sune MCP Gate','SHA-256 · 承認 HANKO',t('Verifies Discord scope, policy tier, and your Hanko seal before any command leaves the gate.','Xác thực phạm vi Discord, cấp độ quyền và dấu duyệt trước khi bất kỳ lệnh nào được đi qua.'),true],
                    ['03','settings',t('Host connector','Host connector'),'wss:// -> 127.0.0.1:25575',t('Bridges your local RCON, VPS, or host panel via outbound connection with zero public RCON ports.','Cầu nối RCON chủ động cho máy cá nhân, VPS hoặc panel mà không cần mở cổng công khai.'),false],
                    ['04','server','Minecraft Server','19.9 TPS · AUDIT LOG',t('Executes the approved action and streams structured world state back to your workspace.','Thực thi lệnh đã duyệt và trả trạng thái thế giới rõ ràng về lại không gian làm việc.'),false]
                  ].map(([no,ic,title,payload,copy,featured],x)=>`<article class="redstone-node is-powered${featured?' is-gatekeeper':''}" data-redstone-node="${x}">
                    <div class="redstone-node-top">
                      <span class="redstone-node-index">${no}</span>
                      <span class="redstone-node-icon">${i(ic,20)}</span>
                    </div>
                    <h3>${title}</h3>
                    <code class="redstone-node-payload">${payload}</code>
                    <p>${copy}</p>
                  </article>`).join('')}
                </div>
              </div>
              <div class="shrine-policy-board">
                <div class="shrine-policy-pillar reveal">
                  <div class="shrine-tategaki" aria-hidden="true"><div class="shrine-tategaki-kanji"><span>権</span><span>限</span><span>管</span><span>理</span></div></div>
                  <div class="shrine-policy-copy">
                    <h3>${t('Every action fits a clear seal tier.','Mọi thao tác thuộc một tầng niêm phong rõ ràng.')}</h3>
                    <p>${t('Choose which tools run automatically, which pause for your Hanko approval stamp, and which stay permanently sealed from AI.', 'Chọn công cụ nào chạy tự động, công cụ nào chờ dấu duyệt của bạn và công cụ nào luôn bị khóa vĩnh viễn khỏi AI.')}</p>
                    <a class="text-link" href="#/dashboard/permissions?demo=1">${t('Review tool permissions','Xem bảng quyền công cụ')}</a>
                  </div>
                </div>
                <div class="shrine-tiers">
                  <article class="shrine-tier shrine-tier-allow reveal">
                    <div class="shrine-tier-head">
                      <span class="shrine-tier-code">TIER 01 · 常時許可</span>
                      <span class="policy-label allowed">${i('check',14)}${t('Allowed','Cho phép')}</span>
                    </div>
                    <h4>${t('Read-Only Observation','Quan sát chỉ đọc')}</h4>
                    <p>${t('Server status, TPS snapshots, online players, and console logs run freely so AI always inspects before acting.','Trạng thái máy chủ, TPS, người chơi trực tuyến và nhật ký chạy tự do để AI luôn kiểm tra trước khi hành động.')}</p>
                  </article>
                  <article class="shrine-tier shrine-tier-hanko reveal">
                    <div class="shrine-tier-head">
                      <span class="shrine-tier-code">TIER 02 · 承認制</span>
                      <span class="hanko-seal"><span class="hanko-kanji">承認</span><span>${t('HANKO GATE','CỔNG DUYỆT')}</span></span>
                    </div>
                    <h4>${t('Command & World Control','Điều khiển lệnh & thế giới')}</h4>
                    <div class="shrine-tier-lanes">
                      <div class="shrine-lane">
                        <div><strong>${t('Tier 1 · World','Tầng 1 · Thế giới')}</strong><span>${t('time, weather, difficulty, gamerule, save-all, say','time, weather, difficulty, gamerule, save-all, say')}</span></div>
                        <span class="shrine-lane-chip">${t('Hanko approval','Duyệt Hanko')}</span>
                      </div>
                      <div class="shrine-lane">
                        <div><strong>${t('Tier 2 · Moderation','Tầng 2 · Kiểm duyệt')}</strong><span>${t('kick, ban, pardon, whitelist (no @a/@e mass target)','kick, ban, pardon, whitelist (cấm chọn @a/@e)')}</span></div>
                        <span class="shrine-lane-chip is-strict">${t('Separate host & policy opt-in','Bật riêng trên host & policy')}</span>
                      </div>
                      <div class="shrine-lane">
                        <div><strong>${t('Tier 3 · Operator / Builder','Tầng 3 · Xây dựng')}</strong><span>${t('give, tp, title, setblock, fill (capped at 4,096 blocks)','give, tp, title, setblock, fill (giới hạn 4.096 block)')}</span></div>
                        <span class="shrine-lane-chip is-strict">${t('Off by default · Opt-in','Tắt mặc định · Tự mở')}</span>
                      </div>
                    </div>
                  </article>
                  <article class="shrine-tier shrine-tier-sealed reveal">
                    <div class="shrine-tier-head">
                      <span class="shrine-tier-code">TIER 03 · 封印</span>
                      <span class="policy-label blocked">${i('lock',14)}${t('Permanently Blocked','Chặn vĩnh viễn')}</span>
                    </div>
                    <h4>${t('Destructive & Smuggled Commands','Lệnh phá hoại & leo thang quyền')}</h4>
                    <p>${t('stop, restart, op, deop, reload, execute, kill, namespaces (minecraft:), command chaining (;) and oversized /fill stay permanently sealed outside every MCP scope.','stop, restart, op, deop, reload, execute, kill, tiền tố namespace (minecraft:), ghép lệnh (;) và /fill vượt 4.096 block luôn bị niêm phong vĩnh viễn.')}</p>
                  </article>
                </div>
              </div>
            </div>
          </section>
          <div id="voxel-divider" class="voxel-divider" data-voxel-divider aria-hidden="true">
            <svg class="voxel-horizon-svg" viewBox="0 0 1440 88" preserveAspectRatio="none">
              <path class="voxel-layer-back" data-voxel-back d="M0 88V52H120V36H260V48H420V24H580V40H740V16H920V34H1080V22H1240V44H1360V30H1440V88Z"/>
              <path class="voxel-layer-front" d="M0 88V68H96V56H216V68H348V46H492V58H624V38H792V54H948V42H1104V60H1260V48H1368V64H1440V88Z"/>
              <path class="voxel-layer-crest" d="M0 68H96V56H216V68H348V46H492V58H624V38H792V54H948V42H1104V60H1260V48H1368V64H1440" fill="none"/>
            </svg>
          </div>
          ${setup}
          <section class="closing chronicle-closing">
            <div class="chronicle-closing-stars" aria-hidden="true"></div>
            <div class="wrap chronicle-closing-grid">
              <div class="chronicle-closing-copy reveal">
                <h2>${t('Bring your Minecraft server<br>into the AI workflow.','Đưa máy chủ Minecraft<br>vào quy trình AI.')}</h2>
                <p>${t('Give each Minecraft server a scoped MCP endpoint. Sign in with Discord to connect a live host, or explore the demo deck right now.','Cấp endpoint MCP riêng cho từng máy chủ Minecraft. Đăng nhập Discord để kết nối máy chủ thật, hoặc khám phá bảng mẫu ngay bây giờ.')}</p>
                <div class="closing-actions">
                  <a class="button primary" href="#/connect">${i('server',17)}${t('Connect your server','Kết nối máy chủ')}</a>
                  <a class="button secondary chronicle-closing-docs" href="#/docs">${t('Read the Docs','Đọc tài liệu')}</a>
                </div>
              </div>
              <div class="chronicle-closing-companion reveal">
                <div class="chronicle-sleep-stage">
                  <img class="chronicle-sleep-img" src="assets/mascots/fubuki-sleep.webp" alt="" width="480" height="480" loading="lazy" decoding="async">
                </div>
                <p class="chronicle-sleep-note">${t('Shhh… 19.9 TPS. Sune keeps watch while your world rests.','Suỵt… 19.9 TPS. Sune vẫn canh gác khi thế giới của bạn nghỉ ngơi.')}</p>
              </div>
            </div>
          </section>
        </main>
        <footer class="footer chronicle-colophon">
          <div class="wrap">
            <div class="colophon-grid">
              <div class="colophon-brand">
                <div class="colophon-brand-row">
                  <a class="brand" href="#/">${mark}Sune</a>
                  <span class="colophon-seal" aria-hidden="true">守</span>
                </div>
                <p class="colophon-tagline">${t('Scoped MCP servers for Minecraft hosts. Your tools, your boundaries.','MCP Server giới hạn quyền cho host Minecraft. Công cụ của bạn, giới hạn do bạn chọn.')}</p>
                <div class="colophon-controls">
                  <span class="badge online">${t('Live & demo ready','Sẵn sàng chạy thật & demo')}</span>
                  ${controls}
                </div>
              </div>
              <div class="colophon-ledger">
                ${[
                  ['01',t('Workspace','Sản phẩm'),[[t('Command Deck','Bảng điều khiển'),'#console-feature'],[t('Architecture','Kiến trúc'),'#architecture'],[t('Live & Demo Workspace','Không gian làm việc'),'#/dashboard/overview'],[t('Connect Server','Kết nối máy chủ'),'#/connect']]],
                  ['02',t('Documentation','Tài liệu'),[[t('Docs Overview','Tổng quan tài liệu'),'#/docs'],[t('MCP Setup Guide','Hướng dẫn MCP'),'#/docs/connect'],[t('Permissions Model','Mô hình quyền'),'#/docs/permissions'],[t('Integrations','Tích hợp'),'#/integrations']]],
                  ['03',t('Account & Info','Tài khoản'),[[t('Sign In','Đăng nhập'),'#/signin'],[t('Pricing','Chi phí'),'#/pricing'],[t('About Sune','Về Sune'),'#/about'],[t('Design System','Hệ thống thiết kế'),'#/design']]]
                ].map(([num,h,links])=>`<div class="colophon-col"><h4><span class="colophon-col-num">${num}</span>${h}</h4>${links.map(([label,href])=>`<a href="${href}">${label}</a>`).join('')}</div>`).join('')}
              </div>
            </div>
            <div class="colophon-foot">
              <span>© 2026 Sune</span>
              <span class="colophon-meta">${t('Minecraft MCP Control Layer · Discord OAuth · Outbound RCON','Lớp điều khiển MCP cho Minecraft · Discord OAuth · RCON chủ động')}</span>
            </div>
          </div>
        </footer>
      </div>`;
    },
    bind(root, state, api) {
      const cleanups = [];
      cleanups.push(window.SuneMotion.bind(root, state, api));
      cleanups.push(window.SuneEndPortal.bind(root, state));
      const trendCleanup = window.SuneTrend?.bind(root, state, api);
      if (trendCleanup) cleanups.push(trendCleanup);
      if (window.SuneScrollMotion) cleanups.push(window.SuneScrollMotion.bind(root, state));
      let consoleController = null;
      if (window.SuneScrollConsole) {
        const res = window.SuneScrollConsole.bind(root, state, api, { initialApproved: deckApproved });
        if (typeof res === 'function') cleanups.push(res);
        else if (res && typeof res.cleanup === 'function') { consoleController = res; cleanups.push(res.cleanup); }
      }
      if (window.SuneTryLive) {
        cleanups.push(window.SuneTryLive.bind(root, state, api, consoleController));
      }
      const menu = root.querySelector('.mobile-nav-panel');
      const menuToggle = root.querySelector('[data-menu]');
      const closeMenu = (restoreFocus) => { if (!menu) return; menu.hidden = true; menuToggle?.setAttribute('aria-expanded', 'false'); if (restoreFocus) menuToggle?.focus(); };
      const chooseScene = (index, selector) => {
        activeScene = (index + 3) % 3;
        api.rerender();
        requestAnimationFrame(() => root.querySelector(selector || `[data-anime-slide="${activeScene}"]`)?.focus({ preventScroll: true }));
      };
      const switchConnectorInPlace = (nextKey) => {
        const guides = this._buildConnectorGuides?.(api.t);
        const guide = guides?.[nextKey];
        if (!guide) {
          activeConnector = nextKey;
          api.rerender();
          return;
        }
        activeConnector = nextKey;
        root.querySelectorAll('[data-anime-connector]').forEach((btn) => {
          const on = btn.dataset.animeConnector === nextKey;
          btn.classList.toggle('is-active', on);
          btn.setAttribute('aria-pressed', String(on));
        });
        const titleBox = root.querySelector('[data-guide-title]');
        const introEl = root.querySelector('[data-guide-intro]');
        const stepsBox = root.querySelector('[data-guide-steps]');
        const fileEl = root.querySelector('[data-config-filename]');
        const footEl = root.querySelector('[data-config-foot]');
        const codeBox = root.querySelector('[data-config-code]');
        if (titleBox) titleBox.innerHTML = `${api.icon(guide.icon, 24)}<h3>${guide.title}</h3>`;
        if (introEl) introEl.textContent = guide.intro;
        if (stepsBox) stepsBox.innerHTML = guide.steps.map(([h, p], x) => `<div class="setup-step"><span class="step-circle">0${x + 1}</span><div><h4>${h}</h4><p>${p}</p></div></div>`).join('');
        if (fileEl) fileEl.textContent = guide.filename;
        if (footEl) footEl.textContent = guide.foot;
        if (codeBox && this._renderConfigLines) {
          codeBox.setAttribute('aria-label', guide.filename);
          codeBox.innerHTML = this._renderConfigLines(guide.code);
          consoleController?.replaySetupCode?.();
        }
      };
      const delegatedClick = (event) => {
        const slide = event.target.closest('[data-anime-slide]');
        if (slide) { chooseScene(Number(slide.dataset.animeSlide)); return; }
        if (event.target.closest('[data-anime-prev]')) { chooseScene(activeScene - 1, '[data-anime-prev]'); return; }
        if (event.target.closest('[data-anime-next]')) { chooseScene(activeScene + 1, '[data-anime-next]'); return; }
        const deckTab = event.target.closest('[data-deck-tab]');
        if (deckTab) {
          activeDeckTab = deckTab.dataset.deckTab;
          api.rerender();
          requestAnimationFrame(() => root.querySelector(`[data-deck-tab="${activeDeckTab}"]`)?.focus({ preventScroll: true }));
          return;
        }
        if (event.target.closest('[data-deck-approve]')) {
          deckApproved = true;
          api.toast(api.t('Approved /time set night in sample world.', 'Đã phê duyệt lệnh /time set night trong thế giới mẫu.'));
          if (consoleController?.setApproved) consoleController.setApproved(true);
          else api.rerender();
          return;
        }
        if (event.target.closest('[data-deck-reset]')) {
          deckApproved = false;
          if (consoleController?.setApproved) consoleController.setApproved(false);
          else api.rerender();
          return;
        }
        const connector = event.target.closest('[data-anime-connector]');
        if (connector) {
          switchConnectorInPlace(connector.dataset.animeConnector);
          return;
        }
        if (event.target.closest('[data-menu]')) { const opening = menu.hidden; menu.hidden = !opening; menuToggle.setAttribute('aria-expanded', String(opening)); if (opening) menu.querySelector('a')?.focus(); return; }
        const anchor = event.target.closest('a');
        if (anchor && menu && !menu.hidden) closeMenu(false);
        const href = anchor?.getAttribute('href') || '';
        if (href === '#console-feature' || href === '#architecture' || href === '#setup') {
          event.preventDefault();
          if (consoleController?.jumpTo) consoleController.jumpTo(href);
          else root.querySelector(href)?.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth', block: 'start' });
        }
      };
      const delegatedKey = (event) => {
        if (event.key === 'Escape' && menu && !menu.hidden) { event.preventDefault(); closeMenu(true); return; }
        if (event.target.matches('[data-anime-slide]') && ['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) { event.preventDefault(); chooseScene(event.key === 'Home' ? 0 : event.key === 'End' ? 2 : activeScene + (event.key === 'ArrowRight' ? 1 : -1)); }
      };
      root.addEventListener('click', delegatedClick);
      root.addEventListener('keydown', delegatedKey);
      cleanups.push(() => { root.removeEventListener('click', delegatedClick); root.removeEventListener('keydown', delegatedKey); });
      if ('IntersectionObserver' in window) {
        const header = root.querySelector('.public-header');
        const headerObserver = new IntersectionObserver(entries => entries.forEach(entry => header?.classList.toggle('anime-header-away', !entry.isIntersecting)), { rootMargin: '-70px 0px 0px 0px', threshold: 0 });
        const hero = root.querySelector('.anime-hero'); if (hero) headerObserver.observe(hero);
        cleanups.push(() => headerObserver.disconnect());
      }
      root.querySelector('[data-copy-config]')?.addEventListener('click', async () => {
        const guides = this._buildConnectorGuides?.(api.t);
        const content = guides?.[activeConnector]?.code?.join('\n') || '{\n  "mcpServers": {\n    "sune": {\n      "url": "https://sune-web.pages.dev/mcp/your-server-id"\n    }\n  }\n}';
        try { await navigator.clipboard.writeText(content); api.toast(api.t('Example configuration copied.', 'Đã sao chép cấu hình mẫu.')); }
        catch { api.toast(api.t('Select the configuration text to copy it.', 'Chọn nội dung cấu hình để sao chép.'), 'info'); }
      });
      root.querySelectorAll('a[href^="#"]:not([href^="#/"])').forEach(el => el.addEventListener('click', () => { const mobileMenu = root.querySelector('.mobile-nav-panel'); if (mobileMenu) mobileMenu.hidden = true; }));
      if (!window.SuneScrollMotion && 'IntersectionObserver' in window && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
        root.classList.add('motion-ready');
        const observer = new IntersectionObserver(entries => entries.forEach(entry => { if (entry.isIntersecting) { entry.target.classList.add('is-visible'); observer.unobserve(entry.target); } }), { threshold: .08 });
        root.querySelectorAll('.reveal').forEach(el => observer.observe(el));
        cleanups.push(() => observer.disconnect());
      }
      return () => cleanups.forEach(cleanup => cleanup());
    }
  };
})();
