(function () {
  'use strict';
  let activeScene = 0;
  let activeCharacter = 'sora';
  let activeArchiveChar = 'sora';
  let activeArchivePose = 0;
  let activeConnector = 'rcon';
  let activeDeckTab = 'console';
  let deckApproved = false;
  const logoMark = '<img class="brand-mark sune-logo" src="assets/brand/logo01-small.png" alt="" width="192" height="192" decoding="async" aria-hidden="true">';

  function buildArchiveModel(t) {
    return {
      sora: {
        id: 'sora',
        index: '01',
        name: 'Sora',
        kanji: 'ソラ',
        role: t('Builder AI', 'AI Xây dựng'),
        grantTag: 'role: "builder"',
        tagline: t('Scoped OAuth grant for world staging and bounded building tools without player moderation privileges.', 'OAuth grant giới hạn cho dựng cảnh và công cụ xây dựng trong ngưỡng an toàn, không có quyền kiểm duyệt người chơi.'),
        pxIdle: 'assets/characters/pixel/sora/sora_px_happy.png',
        pxTalk: 'assets/characters/pixel/sora/sora_px_happy_talk.png',
        voiceClip: 'assets/characters/voices/sora-online.mp3',
        quote: t('* My grant unlocks World (T1) and Operator /fill up to 4,096 blocks. Moderation and sealed verbs are rejected at the gate.', '* Grant của mình mở Tầng 1 Thế giới và /fill tối đa 4.096 block. Lệnh kiểm duyệt và lệnh phá hoại đều bị chặn tại cổng.'),
        contractMeta: 'allowedTiers: ["world", "operator"] · scopes: ["mcp:read", "mcp:write"]',
        contractRows: [
          ['get_server_status() · read_console_logs()', t('ALLOW · Read-only', 'CHO PHÉP · Chỉ đọc'), 'allow'],
          ['run_command (/time, /weather, /save-all)', t('HANKO · Tier 1', 'DUYỆT · Tầng 1'), 'hanko'],
          ['run_command (/fill <= 4,096, /setblock)', t('HANKO · Tier 3', 'DUYỆT · Tầng 3'), 'hanko'],
          ['run_command (/kick, /ban, /stop, /op)', t('BLOCKED · Role & Seal', 'CHẶN · Vai trò & Niêm phong'), 'deny']
        ],
        poses: [
          { label: t('Wave', 'Chào'), img: 'assets/characters/sora-hero-wave.webp', w: 736, h: 1152, alt: t('Sora waving cheerfully in full-body anime art', 'Sora vẫy tay hào hứng toàn thân') },
          { label: t('Ready', 'Sẵn sàng'), img: 'assets/characters/sora-hero.webp', w: 491, h: 1040, alt: t('Sora standing ready in full-body anime art', 'Sora đứng sẵn sàng toàn thân') },
          { label: t('Alert', 'Cảnh báo'), img: 'assets/characters/sora-hero-panic.webp', w: 544, h: 1152, alt: t('Sora reacting with panic when blocked by the Hanko gate', 'Sora hốt hoảng khi bị cổng Hanko chặn') }
        ]
      },
      shiro: {
        id: 'shiro',
        index: '02',
        name: 'Shiro',
        kanji: 'シロ',
        role: t('Steward AI', 'AI Quản gia'),
        grantTag: 'role: "steward"',
        tagline: t('Minimal-privilege OAuth grant for live TPS monitoring, IP-scrubbed logs, and safe world saves.', 'OAuth grant quyền tối thiểu để theo dõi TPS, đọc nhật ký đã ẩn IP và lưu thế giới an toàn.'),
        pxIdle: 'assets/characters/pixel/shiro/shiro_px_smug.png',
        pxTalk: 'assets/characters/pixel/shiro/shiro_px_smug_talk.png',
        voiceClip: 'assets/characters/voices/shiro-eyes.mp3',
        quote: t('* My token is issued separately from Sora’s. Revoking one OAuth grant only invalidates that token on the gateway.', '* Token của mình được cấp tách biệt với Sora. Thu hồi một OAuth grant chỉ vô hiệu hóa đúng token đó trên gateway.'),
        contractMeta: 'allowedTiers: ["world"] · scopes: ["mcp:read", "mcp:write"]',
        contractRows: [
          ['get_server_status() · read_console_logs()', t('ALLOW · Read-only', 'CHO PHÉP · Chỉ đọc'), 'allow'],
          ['save_world() · run_command (/time, /weather)', t('HANKO · Tier 1', 'DUYỆT · Tầng 1'), 'hanko'],
          ['run_command (/fill, /setblock, /give)', t('DENIED · Outside role', 'TỪ CHỐI · Ngoài vai trò'), 'deny'],
          ['run_command (/kick, /ban, /stop, /op)', t('BLOCKED · Role & Seal', 'CHẶN · Vai trò & Niêm phong'), 'deny']
        ],
        poses: [
          { label: t('Smug', 'Tự tin'), img: 'assets/characters/shiro-hero-smug.webp', w: 614, h: 1130, alt: t('Shiro smiling smugly in full-body anime art', 'Shiro mỉm cười tự tin toàn thân') },
          { label: t('Calm', 'Điềm tĩnh'), img: 'assets/characters/shiro-hero.webp', w: 565, h: 1040, alt: t('Shiro standing calmly in full-body anime art', 'Shiro đứng điềm tĩnh toàn thân') },
          { label: t('Steady', 'Vững vàng'), img: 'assets/characters/shiro-hero-steady.webp', w: 613, h: 1129, alt: t('Shiro standing steadily monitoring server health', 'Shiro đứng vững vàng theo dõi máy chủ') }
        ]
      }
    };
  }

  function buildHeroModel(t) {
    const characters = {
      sora: {
        id: 'sora',
        name: 'Sora',
        kanji: 'ソラ',
        role: t('Builder AI', 'AI Xây dựng'),
        scope: t('World + <= 4,096 blocks', 'Tầng 1 + Xây <= 4.096 khối'),
        pxThumb: 'assets/characters/pixel/sora/sora_px_happy.png'
      },
      shiro: {
        id: 'shiro',
        name: 'Shiro',
        kanji: 'シロ',
        role: t('Steward AI', 'AI Quản gia'),
        scope: t('AI Eyes + World saves', 'AI Eyes + Lưu thế giới'),
        pxThumb: 'assets/characters/pixel/shiro/shiro_px_neutral.png'
      }
    };
    const scenes = [
      {
        key: 'online',
        pill: t('01 · 1/20 Online', '01 · 1/20 Online'),
        title: t('Bring AI into Minecraft.<br><em>You keep the final stamp.</em>', 'Đưa AI vào Minecraft.<br><em>Quyền quyết định thuộc về bạn.</em>'),
        copy: t('Connect Antigravity, Claude, Codex, or Cursor to your own Minecraft host with $0 AI markup. Zero open ports, zero exposed RCON passwords.', 'Cắm Antigravity, Claude, Codex hoặc Cursor vào máy chủ Minecraft của riêng bạn với 0đ phí AI. Không mở port, không lộ mật khẩu RCON.'),
        status: t('Online · 19.9 TPS · Sora (Builder) & Shiro (Steward)', 'Trực tuyến · 19.9 TPS · Sora (Builder) & Shiro (Steward)'),
        dialogue: {
          sora: {
            mood: t('Excited', 'Hào hứng'),
            poseImg: 'assets/characters/sora-hero-wave.webp',
            poseW: 736,
            poseH: 1152,
            poseAlt: t('Sora waving enthusiastically to welcome you to the server', 'Sora vẫy tay hào hứng chào bạn vào máy chủ'),
            voiceClip: 'assets/characters/voices/sora-online.mp3',
            pxIdle: 'assets/characters/pixel/sora/sora_px_happy.png',
            pxTalk: 'assets/characters/pixel/sora/sora_px_happy_talk.png',
            line: t('* Yahho~! Heard your server is at 1/20? Let us hop in and build together!', '* Yahho~! Nghe bảo server đang 1/20 hả? Để tụi mình vào chơi chung nào!')
          },
          shiro: {
            mood: t('Calm', 'Điềm tĩnh'),
            poseImg: 'assets/characters/shiro-hero.webp',
            poseW: 565,
            poseH: 1040,
            poseAlt: t('Shiro standing calmly ready to monitor server status', 'Shiro đứng điềm tĩnh theo dõi trạng thái máy chủ'),
            voiceClip: 'assets/characters/voices/shiro-online.mp3',
            pxIdle: 'assets/characters/pixel/shiro/shiro_px_tired.png',
            pxTalk: 'assets/characters/pixel/shiro/shiro_px_tired_talk.png',
            line: t('* ...Sora, too loud. TPS is 19.9. No open ports, and your RCON password never leaves your host.', '* ...Sora, ồn quá. TPS 19.9, không mở port, mật khẩu RCON không rời khỏi máy cậu.')
          }
        }
      },
      {
        key: 'hanko',
        pill: t('02 · Hanko Gate', '02 · Duyệt Hanko'),
        title: t('AI proposes the move.<br><em>You stamp approval.</em>', 'AI đề xuất lệnh.<br><em>Bạn đóng dấu duyệt.</em>'),
        copy: t('Reading TPS, players, and scrubbed logs runs freely. World writes pause at your Hanko gate while destructive commands stay permanently sealed.', 'Đọc TPS, người chơi và nhật ký đã lọc IP chạy tự do. Mọi thao tác ghi chờ bạn đóng dấu Hanko, còn lệnh phá hoại bị niêm phong vĩnh viễn.'),
        status: t('Hanko Gate · 3-tier typed command policy active', 'Cổng Hanko · Đang bật chính sách lệnh 3 tầng'),
        dialogue: {
          sora: {
            mood: t('Mischievous', 'Nghịch ngợm'),
            poseImg: 'assets/characters/sora-hero.webp',
            poseW: 491,
            poseH: 1040,
            poseAlt: t('Sora grinning mischievously while proposing a bold command', 'Sora cười tinh nghịch khi định thử lệnh táo bạo'),
            voiceClip: 'assets/characters/voices/sora-hanko.mp3',
            pxIdle: 'assets/characters/pixel/sora/sora_px_manic.png',
            pxTalk: 'assets/characters/pixel/sora/sora_px_manic_talk.png',
            line: t('* Ehehe, how about 50 Creepers and /stop for a surprise? Wait, why is Sune blocking me?!', '* Ehehe, thả 50 con Creeper với /stop tạo bất ngờ nhé? Ơ kìa, sao khiên Sune chặn cứng rồi?!')
          },
          shiro: {
            mood: t('Smug', 'Tự tin'),
            poseImg: 'assets/characters/shiro-hero-smug.webp',
            poseW: 614,
            poseH: 1130,
            poseAlt: t('Shiro folding her arms with a confident smug smile at the Hanko gate', 'Shiro khoanh tay mỉm cười tự tin trước cổng duyệt Hanko'),
            voiceClip: 'assets/characters/voices/shiro-hanko.mp3',
            pxIdle: 'assets/characters/pixel/shiro/shiro_px_smug.png',
            pxTalk: 'assets/characters/pixel/shiro/shiro_px_smug_talk.png',
            line: t('* Reads are free. Every write requires the owner stamp, and /stop stays sealed forever.', '* Đọc thì tự do. Nhưng ghi vào thế giới phải có chủ nhà đóng dấu duyệt, còn /stop khóa vĩnh viễn.')
          }
        }
      },
      {
        key: 'revoke',
        pill: t('03 · 401 Revoke', '03 · Thu hồi 401'),
        title: t('One-click 401 revoke.<br><em>Your world stays live.</em>', 'Thu hồi quyền 1 chạm.<br><em>Server vẫn chạy mượt.</em>'),
        copy: t('Assign each AI its own OAuth grant and role tier. Revoke one rogue assistant instantly with HTTP 401 while other agents and players keep running.', 'Cấp riêng từng phiên OAuth và vai trò cho mỗi AI. Thu hồi tức thì một trợ lý bằng mã 401 trong khi các AI khác và người chơi vẫn mượt mà.'),
        status: t('Multi-Agent Zero-Trust · Independent OAuth 2.1 grants', 'Đa tác nhân Zero-Trust · Quyền OAuth 2.1 độc lập'),
        dialogue: {
          sora: {
            mood: t('Panicked', 'Hoảng hốt'),
            poseImg: 'assets/characters/sora-hero-panic.webp',
            poseW: 544,
            poseH: 1152,
            poseAlt: t('Sora raising both hands in panic after receiving 401 Unauthorized', 'Sora giơ hai tay hoảng hốt khi bị thu hồi quyền 401'),
            voiceClip: 'assets/characters/voices/sora-revoke.mp3',
            pxIdle: 'assets/characters/pixel/sora/sora_px_panic.png',
            pxTalk: 'assets/characters/pixel/sora/sora_px_panic_talk.png',
            line: t('* Wait, 401 Unauthorized already?! I did not even place that giant TNT block yet!!', '* Ơ kìa?! Bị khóa 401 luôn rồi?! Mình còn chưa kịp đặt khối TNT đó mà!!')
          },
          shiro: {
            mood: t('Steady', 'Vững vàng'),
            poseImg: 'assets/characters/shiro-hero-steady.webp',
            poseW: 613,
            poseH: 1129,
            poseAlt: t('Shiro smiling warmly while keeping the world saved and steady', 'Shiro mỉm cười nhẹ giữ thế giới an toàn và ổn định'),
            voiceClip: 'assets/characters/voices/shiro-revoke.mp3',
            pxIdle: 'assets/characters/pixel/shiro/shiro_px_happy.png',
            pxTalk: 'assets/characters/pixel/shiro/shiro_px_happy_talk.png',
            line: t('* 401. Sora revoked in one click. The world is saved, logs are intact, and Shiro is still online.', '* 401. Thu hồi quyền 1 chạm cho Sora. Thế giới đã lưu, nhật ký đủ và Shiro vẫn hoạt động mượt.')
          }
        }
      }
    ];
    return { characters, scenes };
  }

  window.SuneMarketing = {
    render(state, api) {
      const t = api.t, i = api.icon, mark = api.mark || logoMark;
      const { characters, scenes } = buildHeroModel(t);
      const scene = scenes[activeScene];
      const char = characters[activeCharacter] || characters.sora;
      const talk = scene.dialogue[char.id];
      const controls = `<div class="lang-control" aria-label="${t('Language','Ngôn ngữ')}"><button data-lang="en" aria-pressed="${state.lang === 'en'}">EN</button><span>/</span><button data-lang="vi" aria-pressed="${state.lang === 'vi'}">VI</button></div><button class="theme-control" data-theme-cycle title="${t('Change theme: ','Đổi giao diện: ')}${state.theme}" aria-label="${t('Change color theme','Đổi giao diện màu')}">${i(state.theme === 'system' ? 'system' : state.theme === 'dark' ? 'moon' : 'sun')}</button>`;
      const consoleLines = [
        ['14:32:01','MCP','mcp','tools/call minecraft:get_server_status {}'],
        ['14:32:01','OK','ok','19.9 TPS · 3 / 50 players · Boreal Survival'],
        ['14:32:03','RCON','rcon','/list -> Frostbyte, Sora, Shiro'],
        ['14:32:07','MCP','mcp','tools/call minecraft:run_command { cmd: "/time set night" }'],
        ['14:32:07','GATE','gate','Policy tier: World (T1) · Agent: Sora · Hanko approval required'],
        ['14:32:07','GATE','gate','Paused before RCON · Waiting for owner seal'],
        ['14:32:12','HANKO','hanko','承認 Stamped by Frostbyte (SHA-256 verified)'],
        ['14:32:12','RCON','rcon','> time set night'],
        ['14:32:13','OK','ok','✦ Sune [Sora]: time set night · Logged to audit trail']
      ];
      const players = [
        ['Frostbyte','Admin','2h 14m','28 ms'],
        ['Sora','Builder AI','46m','12 ms'],
        ['Shiro','Steward AI','1h 08m','11 ms']
      ];

      const network = `<div class="network" role="img" aria-label="${t('AI request through Sune MCP and Host Connector to Minecraft Server, with a response path back.','Yêu cầu AI qua Sune MCP và Host Connector đến máy chủ Minecraft, với đường phản hồi quay lại.')}">
        <svg class="network-svg" viewBox="0 0 570 470" aria-hidden="true"><defs><marker id="route-arrow" markerWidth="7" markerHeight="7" refX="5" refY="3.5" orient="auto"><path d="M0 0L6 3.5L0 7" fill="none" stroke="var(--action)"/></marker></defs><path class="route-grid" d="M10 130H560 M10 360H560 M100 10V455 M470 10V455" fill="none" stroke-dasharray="2 9"/><path class="route" d="M147 82C147 142 288 85 288 157" marker-end="url(#route-arrow)"/><path class="route" d="M371 217C500 217 491 262 461 310" marker-end="url(#route-arrow)"/><path class="route" d="M444 363C444 423 277 345 238 432" marker-end="url(#route-arrow)"/><path class="route route-response" d="M143 415C48 415 54 226 138 221S161 125 110 83"/><path class="route-glow" d="M147 82C147 142 288 85 288 157 M371 217C500 217 491 262 461 310 M444 363C444 423 277 345 238 432" fill="none"/><path class="route" d="M198 220H110" stroke-dasharray="2 4"/></svg>
        <div class="network-node node-client">${i('zap',22)}<div>${t('AI assistant','Trợ lý AI')}<small>get_server_status()</small></div></div>
        <div class="network-node node-sune">${mark}<span>Sune</span><small>MCP CONTROL LAYER</small></div>
        <div class="network-node node-host">${i('shield',22)}<div>${t('Host connector','Host connector')}<small>${t('Outbound RCON bridge','Cầu nối RCON chủ động')}</small></div></div>
        <div class="network-node node-server">${i('server',22)}<div>Boreal Survival<small>${t('Minecraft server · Online','Máy chủ Minecraft · Trực tuyến')}</small></div></div>
        <span class="network-label label-request">${t('MCP REQUEST','YÊU CẦU MCP')}</span><span class="network-label label-policy">${t('POLICY CHECK','KIỂM TRA QUYỀN')}<br>${t('Scoped · Audited','Giới hạn · Ghi log')}</span><span class="network-label label-response">${t('LIVE STATE','TRẠNG THÁI THẬT')}<br>19.9 TPS · 3 ${t('players','người chơi')}</span>
      </div>`;

      const hero = `<section id="hero-top" class="ss-hero anime-hero" data-anime-scene="${scene.key}" data-character="${char.id}" aria-labelledby="anime-hero-title">
        <div class="wrap ss-hero-wrap">
          <div class="ss-hero-grid">
            <div class="ss-hero-copy">
              <h1 id="anime-hero-title" data-hero-title>${scene.title}</h1>
              <p class="ss-hero-desc" data-hero-copy>${scene.copy}</p>
              <div class="ss-hero-actions">
                <a class="button ss-btn-primary" href="#/connect">${i('server',18)}${t('Connect your server','Kết nối máy chủ')}</a>
                <a class="button ss-btn-secondary" href="#/dashboard/overview?demo=1">${i('play',16)}${t('Open demo workspace','Mở bảng mẫu')}</a>
              </div>
              <div class="ss-hero-status"><span class="ss-live-dot" aria-hidden="true"></span><span data-hero-status>${scene.status}</span></div>
              <div class="ss-char-switcher" role="group" aria-label="${t('Switch featured AI character','Chuyển đổi nhân vật AI hiển thị')}">
                ${['sora','shiro'].map(cid => {
                  const item = characters[cid];
                  const active = cid === char.id;
                  return `<button type="button" class="ss-char-btn${active ? ' is-active' : ''}" data-char-pick="${cid}" aria-pressed="${active}">
                    <img class="ss-char-px-thumb" src="${item.pxThumb}" alt="" width="48" height="48" aria-hidden="true">
                    <span>${item.name} <small>${item.role}</small></span>
                  </button>`;
                }).join('')}
              </div>
            </div>
            <div class="ss-stage">
              <div class="ss-editorial-backdrop" aria-hidden="true">
                <div class="ss-editorial-slash"></div>
                <span class="ss-editorial-kanji" data-hero-kanji>${char.kanji}</span>
              </div>
              <img class="ss-character-figure" data-hero-figure src="${talk.poseImg}" alt="${talk.poseAlt}" width="${talk.poseW}" height="${talk.poseH}" fetchpriority="high" decoding="async">
            </div>
          </div>
          <div class="ss-deltarune-dock">
            <div class="ss-deltarune-box" role="region" aria-label="${t('Character dialogue','Hội thoại nhân vật')}">
              <div class="ss-deltarune-avatar">
                <img data-hero-px src="${talk.pxIdle}" alt="${char.name}" width="48" height="48" decoding="async">
              </div>
              <div class="ss-deltarune-text-col">
                <div class="ss-deltarune-speaker" data-hero-speaker>${char.name} <span>· ${talk.mood}</span></div>
                <p class="ss-deltarune-line" data-hero-line aria-live="polite">${talk.line}</p>
              </div>
              <button type="button" class="ss-voice-btn" data-hero-voice aria-pressed="false" aria-label="${t('Play character voice line','Phát tiếng thoại nhân vật')}" title="${t('Play voice','Phát tiếng thoại')}">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"></polygon><path d="M15.54 8.46a5 5 0 0 1 0 7.07"></path><path d="M19.07 4.93a10 10 0 0 1 0 14.14"></path></svg>
                <span data-voice-label>${t('Voice','Thoại')}</span>
              </button>
            </div>
            <div class="ss-scene-pills" role="group" aria-label="${t('Explore Sune scenes','Chọn phân cảnh Sune')}">
              ${scenes.map((item, idx) => `<button type="button" class="ss-scene-pill${idx === activeScene ? ' is-active' : ''}" data-anime-slide="${idx}" aria-pressed="${idx === activeScene}">${item.pill}</button>`).join('')}
            </div>
          </div>
        </div>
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
          ['scene',t('Live Event','Sự kiện AI'),'SCENE'],
          ['eyes',t('Lag check (AI Eyes)','Soi lag (AI Eyes)'),'READ'],
          ['kick',t('Kick griefer','Kick kẻ phá'),'T2'],
          ['sealed',t('Test /fill 531k','Thử phá /fill'),'封印'],
          ['revoke',t('Revoke Sora','Thu hồi Sora'),'401']
        ].map(([key,lbl,chip],idx)=>`<button type="button" class="try-preset-btn${idx===0?' is-active':''}${key==='sealed'||key==='revoke'?' is-danger':''}" data-try-preset="${key}" aria-pressed="${idx===0}"><span>${lbl}</span><small>${chip}</small></button>`).join('')}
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
              <div class="world-actionbar${deckApproved ? ' is-visible' : ''}" data-world-actionbar role="status">✦ Sune [Sora]: time set night</div>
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
            <div class="ss-omori-deck" aria-label="${t('Dual-AI reaction cards','Thẻ cảm xúc hai nhân vật AI')}">
              <figure class="ss-deck-portrait is-sora" data-omori-sora data-mood="${deckApproved ? 'happy' : 'ecstatic'}">
                <img data-omori-sora-img src="${deckApproved ? 'assets/characters/pixel/sora/sora_px_happy.png' : 'assets/characters/pixel/sora/sora_px_manic.png'}" alt="${t('Sora pixel avatar','Ảnh pixel của Sora')}" width="48" height="48" loading="lazy" decoding="async">
                <figcaption class="ss-deck-portrait-info">
                  <span class="ss-deck-portrait-name">Sora <small>Builder</small></span>
                  <div class="ss-deck-portrait-meta">
                    <span class="ss-deck-portrait-state" data-omori-sora-state>${deckApproved ? '200 OK' : 'WAITING'}</span>
                    <span class="ss-deck-portrait-mood" data-omori-sora-mood>${deckApproved ? 'HAPPY' : 'READY'}</span>
                  </div>
                </figcaption>
              </figure>
              <figure class="ss-deck-portrait is-shiro" data-omori-shiro data-mood="${deckApproved ? 'happy' : 'neutral'}">
                <img data-omori-shiro-img src="${deckApproved ? 'assets/characters/pixel/shiro/shiro_px_happy.png' : 'assets/characters/pixel/shiro/shiro_px_neutral.png'}" alt="${t('Shiro pixel avatar','Ảnh pixel của Shiro')}" width="48" height="48" loading="lazy" decoding="async">
                <figcaption class="ss-deck-portrait-info">
                  <span class="ss-deck-portrait-name">Shiro <small>Steward</small></span>
                  <div class="ss-deck-portrait-meta">
                    <span class="ss-deck-portrait-state" data-omori-shiro-state>200 OK</span>
                    <span class="ss-deck-portrait-mood" data-omori-shiro-mood>${deckApproved ? 'ONLINE' : 'NEUTRAL'}</span>
                  </div>
                </figcaption>
              </figure>
            </div>
            <div class="ss-deck-dialogue">
              <span class="ss-deck-actor is-sora" data-deck-actor>Sora · Builder</span>
              <p class="ss-deck-caption" data-theater-caption>${deckApproved
                ? t('* Approved! Boreal sky is starry night now, and every call is in the audit log.','* Đã duyệt! Bầu trời Boreal chuyển sang đêm sao rồi, toàn bộ lệnh đều lưu nhật ký.')
                : t('* I proposed /time set night! Stamp Approve or test any command on the left.','* Mình vừa đề xuất /time set night! Bấm Phê duyệt hoặc gõ thử lệnh bất kỳ bên trái nhé.')}</p>
            </div>
            <div class="chronicle-action-row">
              <button type="button" class="button primary small chronicle-approve-btn" data-deck-approve ${deckApproved ? 'hidden' : ''}>${i('check',16)}${t('Approve command','Phê duyệt lệnh')}</button>
              <button type="button" class="button secondary small ss-reject-btn" data-deck-reject ${deckApproved ? 'hidden' : ''}>${i('x',15)}${t('Reject','Từ chối')}</button>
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

      return `<div class="marketing-page anime-marketing" data-active-character="${char.id}">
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
              ${(() => {
                const archiveMap = buildArchiveModel(t);
                const op = archiveMap[activeArchiveChar] || archiveMap.sora;
                const poseIdx = activeArchivePose % op.poses.length;
                const pose = op.poses[poseIdx] || op.poses[0];
                return `<div class="ss-archive reveal" data-archive data-character="${op.id}" aria-label="${t('Multi-agent role presets','Hồ sơ phân quyền đa tác nhân AI')}">
                  <div class="ss-archive-bar">
                    <div class="ss-archive-tabs" role="group" aria-label="${t('Select AI role preset','Chọn vai trò nhân vật AI')}">
                      ${['sora','shiro'].map(cid => {
                        const item = archiveMap[cid];
                        const on = cid === op.id;
                        return `<button type="button" class="ss-archive-tab${on ? ' is-active' : ''}" data-archive-char="${cid}" aria-pressed="${on}">
                          <img src="${item.pxIdle}" alt="" width="48" height="48" aria-hidden="true">
                          <span><strong>${item.index} ${item.name}</strong><small>${item.role}</small></span>
                        </button>`;
                      }).join('')}
                    </div>
                    <span class="ss-archive-code" aria-hidden="true">// ROLE PRESET · OAUTH 2.1</span>
                  </div>
                  <div class="ss-archive-grid">
                    <div class="ss-archive-dossier">
                      <div class="ss-archive-title-row">
                        <h3 data-archive-name>${op.name} <span>${op.kanji}</span></h3>
                        <code class="ss-archive-grant" data-archive-grant>${op.grantTag}</code>
                      </div>
                      <p class="ss-archive-tagline" data-archive-tagline>${op.tagline}</p>
                      <div class="ss-grant-contract">
                        <div class="ss-grant-contract-meta" data-archive-contract-meta>${op.contractMeta}</div>
                        <div class="ss-grant-rows" data-archive-contract-rows>
                          ${op.contractRows.map(([tool, policy, kind]) => `<div class="ss-grant-row">
                            <code>${tool}</code>
                            <span class="ss-grant-pill is-${kind}">${policy}</span>
                          </div>`).join('')}
                        </div>
                      </div>
                      <div class="ss-archive-deltarune" role="region" aria-label="${t('Character note','Lời thoại nhân vật')}">
                        <div class="ss-archive-deltarune-avatar">
                          <img data-archive-px src="${op.pxIdle}" alt="${op.name}" width="48" height="48" decoding="async">
                        </div>
                        <div class="ss-archive-deltarune-text">
                          <div class="ss-archive-deltarune-speaker" data-archive-speaker>${op.name} <span>· ${op.role}</span></div>
                          <p class="ss-archive-quote" data-archive-quote aria-live="polite">${op.quote}</p>
                        </div>
                        <button type="button" class="ss-voice-btn ss-archive-voice-btn" data-archive-voice aria-pressed="false" aria-label="${t('Play character voice line','Phát tiếng thoại nhân vật')}" title="${t('Play voice','Phát tiếng thoại')}">
                          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"></polygon><path d="M15.54 8.46a5 5 0 0 1 0 7.07"></path><path d="M19.07 4.93a10 10 0 0 1 0 14.14"></path></svg>
                          <span data-archive-voice-label>${t('Voice','Thoại')}</span>
                        </button>
                      </div>
                      <div class="ss-archive-foot-link">
                        <a class="text-link" href="#/dashboard/permissions?demo=1">${t('Inspect & edit real agent grants in Workspace','Xem & chỉnh sửa grant thật trong Không gian làm việc')}</a>
                      </div>
                    </div>
                    <div class="ss-archive-stage">
                      <div class="ss-archive-backdrop" aria-hidden="true">
                        <div class="ss-archive-slash"></div>
                        <span class="ss-archive-kanji" data-archive-kanji>${op.kanji}</span>
                      </div>
                      <img class="ss-archive-figure" data-archive-figure src="${pose.img}" alt="${pose.alt}" width="${pose.w}" height="${pose.h}" loading="lazy" decoding="async">
                      <div class="ss-archive-poses" data-archive-poses role="group" aria-label="${t('Switch character standing pose','Đổi dáng đứng nhân vật')}">
                        ${op.poses.map((p, idx) => `<button type="button" class="ss-pose-btn${idx === poseIdx ? ' is-active' : ''}" data-archive-pose="${idx}" aria-pressed="${idx === poseIdx}">${p.label}</button>`).join('')}
                      </div>
                    </div>
                  </div>
                </div>`;
              })()}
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
                <h2>${t('Your world.<br>Your rules.','Thế giới của bạn.<br>Ranh giới do bạn định đoạt.')}</h2>
                <p>${t('Give each Minecraft server a scoped MCP endpoint and assign distinct roles to every AI assistant. Sign in with Discord to connect a live host, or explore the demo workspace right now.','Cấp endpoint MCP riêng cho từng máy chủ Minecraft và phân vai rõ ràng cho từng trợ lý AI. Đăng nhập Discord để kết nối máy chủ thật, hoặc khám phá bảng mẫu ngay bây giờ.')}</p>
                <div class="closing-actions">
                  <a class="button primary" href="#/connect">${i('server',17)}${t('Connect your server','Kết nối máy chủ')}</a>
                  <a class="button secondary chronicle-closing-docs" href="#/docs">${t('Read the Docs','Đọc tài liệu')}</a>
                </div>
              </div>
              <div class="chronicle-closing-companion reveal">
                <div class="ss-closing-stage">
                  <div class="ss-closing-duo">
                    <img class="ss-closing-figure is-sora" src="assets/characters/sora-hero-wave.webp" alt="${t('Sora waving happily','Sora vẫy tay hào hứng')}" width="736" height="1152" loading="lazy" decoding="async">
                    <img class="ss-closing-figure is-shiro" src="assets/characters/shiro-hero-smug.webp" alt="${t('Shiro smiling calmly','Shiro mỉm cười điềm tĩnh')}" width="614" height="1130" loading="lazy" decoding="async">
                  </div>
                  <p class="ss-closing-deltarune">${t('* Hey... want to play together?','* Này… chơi chung nhé?')}</p>
                </div>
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
      if (window.SuneCharacterGuide) {
        cleanups.push(window.SuneCharacterGuide.bind(root, state, api));
      }
      const menu = root.querySelector('.mobile-nav-panel');
      const menuToggle = root.querySelector('[data-menu]');
      const closeMenu = (restoreFocus) => { if (!menu) return; menu.hidden = true; menuToggle?.setAttribute('aria-expanded', 'false'); if (restoreFocus) menuToggle?.focus(); };
      let talkInterval = 0;
      let talkStopTimer = 0;
      let typeTimer = 0;
      let voiceAudio = null;
      let voiceCtx = null;
      let voiceSpeaking = false;

      const setVoiceUi = (speaking) => {
        voiceSpeaking = speaking;
        const btn = root.querySelector('[data-hero-voice]');
        if (!btn) return;
        btn.classList.toggle('is-speaking', speaking);
        btn.setAttribute('aria-pressed', String(speaking));
        btn.setAttribute('aria-label', speaking ? api.t('Stop character voice', 'Dừng tiếng thoại') : api.t('Play character voice line', 'Phát tiếng thoại nhân vật'));
        const lbl = btn.querySelector('[data-voice-label]');
        if (lbl) lbl.textContent = speaking ? api.t('Stop', 'Dừng') : api.t('Voice', 'Thoại');
      };

      const stopVoicePlayback = (restoreText = true) => {
        if (talkInterval) { clearInterval(talkInterval); talkInterval = 0; }
        if (talkStopTimer) { clearTimeout(talkStopTimer); talkStopTimer = 0; }
        if (typeTimer) { clearInterval(typeTimer); typeTimer = 0; }
        if (voiceAudio) {
          try { voiceAudio.pause(); voiceAudio.currentTime = 0; } catch {}
          voiceAudio = null;
        }
        const { characters, scenes } = buildHeroModel(api.t);
        const char = characters[activeCharacter] || characters.sora;
        const talk = scenes[activeScene].dialogue[char.id];
        const pxEl = root.querySelector('[data-hero-px]');
        const lineEl = root.querySelector('[data-hero-line]');
        if (pxEl) pxEl.setAttribute('src', talk.pxIdle);
        if (restoreText && lineEl) lineEl.textContent = talk.line;
        setVoiceUi(false);
      };
      cleanups.push(() => {
        stopVoicePlayback(false);
        if (voiceCtx) { voiceCtx.close().catch(() => {}); voiceCtx = null; }
      });

      const playRpgBlip = (charId, charIndex) => {
        const AudioCtx = window.AudioContext || window.webkitAudioContext;
        if (!AudioCtx) return;
        try {
          if (!voiceCtx) voiceCtx = new AudioCtx();
          if (voiceCtx.state === 'suspended') void voiceCtx.resume();
          const now = voiceCtx.currentTime;
          const osc = voiceCtx.createOscillator();
          const gain = voiceCtx.createGain();
          // Distinct character timbre: Sora is bright and bouncy; Shiro is calm and low.
          const isSora = charId === 'sora';
          osc.type = isSora ? 'triangle' : 'sine';
          const baseFreq = isSora ? 560 : 295;
          const jitter = ((charIndex * 37) % 5) * (isSora ? 22 : 9);
          osc.frequency.setValueAtTime(baseFreq + jitter, now);
          gain.gain.setValueAtTime(0.001, now);
          gain.gain.exponentialRampToValueAtTime(isSora ? 0.08 : 0.065, now + 0.008);
          gain.gain.exponentialRampToValueAtTime(0.001, now + 0.055);
          osc.connect(gain);
          gain.connect(voiceCtx.destination);
          osc.start(now);
          osc.stop(now + 0.06);
        } catch {}
      };

      const runSynthVoice = (char, talk) => {
        const pxEl = root.querySelector('[data-hero-px]');
        const lineEl = root.querySelector('[data-hero-line]');
        const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
        const fullChars = [...talk.line];
        let idx = 0;
        let mouthOpen = false;
        if (lineEl && !reduced) lineEl.textContent = '';

        typeTimer = setInterval(() => {
          idx += 1;
          const ch = fullChars[idx - 1] || '';
          if (lineEl && !reduced) lineEl.textContent = fullChars.slice(0, idx).join('');
          if (ch.trim() && ch !== '*') {
            if (idx % 2 === 1) playRpgBlip(char.id, idx);
            if (pxEl && !reduced) {
              mouthOpen = !mouthOpen;
              pxEl.setAttribute('src', mouthOpen ? talk.pxTalk : talk.pxIdle);
            }
          }
          if (idx >= fullChars.length) {
            stopVoicePlayback(true);
          }
        }, char.id === 'sora' ? 34 : 44);
      };

      let voiceManifestPromise = null;
      const loadVoiceManifest = () => {
        if (!voiceManifestPromise) {
          voiceManifestPromise = fetch('assets/characters/voices/manifest.json')
            .then((r) => (r.ok ? r.json() : {}))
            .catch(() => ({}));
        }
        return voiceManifestPromise;
      };

      const toggleHeroVoice = async () => {
        if (voiceSpeaking) {
          stopVoicePlayback(true);
          return;
        }
        const { characters, scenes } = buildHeroModel(api.t);
        const scene = scenes[activeScene];
        const char = characters[activeCharacter] || characters.sora;
        const talk = scene.dialogue[char.id];
        const pxEl = root.querySelector('[data-hero-px]');
        const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
        setVoiceUi(true);

        // Play a recorded Japanese voice clip if listed in assets/characters/voices/manifest.json; otherwise run Deltarune RPG voice blips.
        const manifest = await loadVoiceManifest();
        if (!voiceSpeaking) return;
        const clipKey = `${char.id}-${scene.key}`;
        const clipFile = manifest && typeof manifest[clipKey] === 'string' ? manifest[clipKey] : '';
        if (clipFile && typeof Audio !== 'undefined') {
          const audio = new Audio(`assets/characters/voices/${clipFile}`);
          voiceAudio = audio;
          let fellBack = false;
          const fallback = () => {
            if (fellBack || voiceAudio !== audio) return;
            fellBack = true;
            voiceAudio = null;
            runSynthVoice(char, talk);
          };
          audio.addEventListener('error', fallback, { once: true });
          audio.addEventListener('ended', () => {
            if (voiceAudio === audio) stopVoicePlayback(true);
          }, { once: true });
          audio.addEventListener('playing', () => {
            if (voiceAudio !== audio || !pxEl || reduced) return;
            let open = true;
            pxEl.setAttribute('src', talk.pxTalk);
            talkInterval = setInterval(() => {
              open = !open;
              pxEl.setAttribute('src', open ? talk.pxTalk : talk.pxIdle);
            }, 145);
          }, { once: true });
          audio.play().catch(fallback);
          return;
        }
        runSynthVoice(char, talk);
      };

      const updateHeroInPlace = (nextScene, nextChar, focusSelector) => {
        stopVoicePlayback(false);
        const { characters, scenes } = buildHeroModel(api.t);
        activeScene = (nextScene + scenes.length) % scenes.length;
        if (nextChar && characters[nextChar]) activeCharacter = nextChar;
        const scene = scenes[activeScene];
        const char = characters[activeCharacter] || characters.sora;
        const talk = scene.dialogue[char.id];

        const marketingWrap = root.querySelector('.anime-marketing');
        const heroEl = root.querySelector('#hero-top');
        if (marketingWrap) marketingWrap.dataset.activeCharacter = char.id;
        if (heroEl) {
          heroEl.dataset.animeScene = scene.key;
          heroEl.dataset.character = char.id;
        }
        const titleEl = root.querySelector('[data-hero-title]');
        const copyEl = root.querySelector('[data-hero-copy]');
        const statusEl = root.querySelector('[data-hero-status]');
        const figureEl = root.querySelector('[data-hero-figure]');
        const kanjiEl = root.querySelector('[data-hero-kanji]');
        const roleNameEl = root.querySelector('[data-hero-role-name]');
        const roleScopeEl = root.querySelector('[data-hero-role-scope]');
        const pxEl = root.querySelector('[data-hero-px]');
        const speakerEl = root.querySelector('[data-hero-speaker]');
        const lineEl = root.querySelector('[data-hero-line]');

        if (titleEl) titleEl.innerHTML = scene.title;
        if (copyEl) copyEl.textContent = scene.copy;
        if (statusEl) statusEl.textContent = scene.status;
        if (kanjiEl) kanjiEl.textContent = char.kanji;
        if (roleNameEl) roleNameEl.textContent = `${char.name} · ${char.role}`;
        if (roleScopeEl) roleScopeEl.textContent = char.scope;
        if (speakerEl) speakerEl.innerHTML = `${char.name} <span>· ${talk.mood}</span>`;
        if (lineEl) lineEl.textContent = talk.line;

        if (figureEl && figureEl.getAttribute('src') !== talk.poseImg) {
          figureEl.setAttribute('src', talk.poseImg);
          figureEl.setAttribute('alt', talk.poseAlt);
          figureEl.setAttribute('width', String(talk.poseW));
          figureEl.setAttribute('height', String(talk.poseH));
          figureEl.style.animation = 'none';
          void figureEl.offsetWidth;
          figureEl.style.animation = '';
        }

        root.querySelectorAll('[data-char-pick]').forEach((btn) => {
          const on = btn.dataset.charPick === char.id;
          btn.classList.toggle('is-active', on);
          btn.setAttribute('aria-pressed', String(on));
        });
        root.querySelectorAll('[data-anime-slide]').forEach((btn) => {
          const on = Number(btn.dataset.animeSlide) === activeScene;
          btn.classList.toggle('is-active', on);
          btn.setAttribute('aria-pressed', String(on));
        });

        if (pxEl) {
          pxEl.setAttribute('alt', char.name);
          pxEl.setAttribute('src', talk.pxIdle);
          const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
          if (!reduced) {
            let mouthOpen = true;
            pxEl.setAttribute('src', talk.pxTalk);
            talkInterval = setInterval(() => {
              mouthOpen = !mouthOpen;
              pxEl.setAttribute('src', mouthOpen ? talk.pxTalk : talk.pxIdle);
            }, 160);
            talkStopTimer = setTimeout(() => {
              if (talkInterval) { clearInterval(talkInterval); talkInterval = 0; }
              talkStopTimer = 0;
              if (!voiceSpeaking) pxEl.setAttribute('src', talk.pxIdle);
            }, 1200);
          }
        }
        if (focusSelector) root.querySelector(focusSelector)?.focus({ preventScroll: true });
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
      let archiveTypeTimer = 0;
      let archiveTalkInterval = 0;
      let archiveTalkStopTimer = 0;
      let archiveAudio = null;
      let archiveSpeaking = false;

      const setArchiveVoiceUi = (speaking) => {
        archiveSpeaking = speaking;
        const btn = root.querySelector('[data-archive-voice]');
        if (!btn) return;
        btn.classList.toggle('is-speaking', speaking);
        btn.setAttribute('aria-pressed', String(speaking));
        btn.setAttribute('aria-label', speaking ? api.t('Stop character voice', 'Dừng tiếng thoại') : api.t('Play character voice line', 'Phát tiếng thoại nhân vật'));
        const lbl = btn.querySelector('[data-archive-voice-label]');
        if (lbl) lbl.textContent = speaking ? api.t('Stop', 'Dừng') : api.t('Voice', 'Thoại');
      };

      const stopArchiveVoice = (restoreText = true) => {
        if (archiveTypeTimer) { clearInterval(archiveTypeTimer); archiveTypeTimer = 0; }
        if (archiveTalkInterval) { clearInterval(archiveTalkInterval); archiveTalkInterval = 0; }
        if (archiveTalkStopTimer) { clearTimeout(archiveTalkStopTimer); archiveTalkStopTimer = 0; }
        if (archiveAudio) {
          try { archiveAudio.pause(); archiveAudio.currentTime = 0; } catch {}
          archiveAudio = null;
        }
        const op = buildArchiveModel(api.t)[activeArchiveChar] || buildArchiveModel(api.t).sora;
        const pxEl = root.querySelector('[data-archive-px]');
        const quoteEl = root.querySelector('[data-archive-quote]');
        if (pxEl) pxEl.setAttribute('src', op.pxIdle);
        if (restoreText && quoteEl) quoteEl.textContent = op.quote;
        setArchiveVoiceUi(false);
      };
      cleanups.push(() => stopArchiveVoice(false));

      const runArchiveSynthVoice = (op) => {
        const pxEl = root.querySelector('[data-archive-px]');
        const quoteEl = root.querySelector('[data-archive-quote]');
        const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
        const fullChars = [...op.quote];
        let idx = 0;
        let mouthOpen = false;
        if (quoteEl && !reduced) quoteEl.textContent = '';

        archiveTypeTimer = setInterval(() => {
          idx += 1;
          const ch = fullChars[idx - 1] || '';
          if (quoteEl && !reduced) quoteEl.textContent = fullChars.slice(0, idx).join('');
          if (ch.trim() && ch !== '*') {
            if (idx % 2 === 1) playRpgBlip(op.id, idx);
            if (pxEl && !reduced) {
              mouthOpen = !mouthOpen;
              pxEl.setAttribute('src', mouthOpen ? op.pxTalk : op.pxIdle);
            }
          }
          if (idx >= fullChars.length) {
            stopArchiveVoice(true);
          }
        }, op.id === 'sora' ? 34 : 44);
      };

      const updateArchiveInPlace = (nextChar, nextPose, focusSelector) => {
        stopArchiveVoice(false);
        const archiveMap = buildArchiveModel(api.t);
        const charChanged = Boolean(nextChar && archiveMap[nextChar] && nextChar !== activeArchiveChar);
        if (nextChar && archiveMap[nextChar]) {
          if (charChanged) activeArchivePose = 0;
          activeArchiveChar = nextChar;
        }
        const op = archiveMap[activeArchiveChar] || archiveMap.sora;
        if (typeof nextPose === 'number' && !Number.isNaN(nextPose)) {
          activeArchivePose = ((nextPose % op.poses.length) + op.poses.length) % op.poses.length;
        }
        const poseIdx = activeArchivePose % op.poses.length;
        const pose = op.poses[poseIdx] || op.poses[0];
        const box = root.querySelector('[data-archive]');
        if (!box) return;

        box.dataset.character = op.id;
        box.querySelectorAll('[data-archive-char]').forEach((btn) => {
          const on = btn.dataset.archiveChar === op.id;
          btn.classList.toggle('is-active', on);
          btn.setAttribute('aria-pressed', String(on));
        });
        const nameEl = box.querySelector('[data-archive-name]');
        const grantEl = box.querySelector('[data-archive-grant]');
        const taglineEl = box.querySelector('[data-archive-tagline]');
        const metaEl = box.querySelector('[data-archive-contract-meta]');
        const rowsEl = box.querySelector('[data-archive-contract-rows]');
        const pxEl = box.querySelector('[data-archive-px]');
        const speakerEl = box.querySelector('[data-archive-speaker]');
        const quoteEl = box.querySelector('[data-archive-quote]');
        const kanjiEl = box.querySelector('[data-archive-kanji]');
        const figureEl = box.querySelector('[data-archive-figure]');
        const posesEl = box.querySelector('[data-archive-poses]');

        if (nameEl) nameEl.innerHTML = `${op.name} <span>${op.kanji}</span>`;
        if (grantEl) grantEl.textContent = op.grantTag;
        if (taglineEl) taglineEl.textContent = op.tagline;
        if (metaEl) metaEl.textContent = op.contractMeta;
        if (rowsEl) {
          rowsEl.innerHTML = op.contractRows.map(([tool, policy, kind]) => `<div class="ss-grant-row"><code>${tool}</code><span class="ss-grant-pill is-${kind}">${policy}</span></div>`).join('');
        }
        if (speakerEl) speakerEl.innerHTML = `${op.name} <span>· ${op.role}</span>`;
        if (quoteEl) quoteEl.textContent = op.quote;
        if (kanjiEl) kanjiEl.textContent = op.kanji;
        if (figureEl && figureEl.getAttribute('src') !== pose.img) {
          figureEl.setAttribute('src', pose.img);
          figureEl.setAttribute('alt', pose.alt);
          figureEl.setAttribute('width', String(pose.w));
          figureEl.setAttribute('height', String(pose.h));
          figureEl.style.animation = 'none';
          void figureEl.offsetWidth;
          figureEl.style.animation = '';
        }
        if (posesEl) {
          posesEl.innerHTML = op.poses.map((p, idx) => `<button type="button" class="ss-pose-btn${idx === poseIdx ? ' is-active' : ''}" data-archive-pose="${idx}" aria-pressed="${idx === poseIdx}">${p.label}</button>`).join('');
        }
        if (pxEl) {
          pxEl.setAttribute('alt', op.name);
          pxEl.setAttribute('src', op.pxIdle);
          const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
          if (charChanged && !reduced) {
            let open = true;
            pxEl.setAttribute('src', op.pxTalk);
            archiveTalkInterval = setInterval(() => {
              open = !open;
              pxEl.setAttribute('src', open ? op.pxTalk : op.pxIdle);
            }, 160);
            archiveTalkStopTimer = setTimeout(() => {
              if (archiveTalkInterval) { clearInterval(archiveTalkInterval); archiveTalkInterval = 0; }
              archiveTalkStopTimer = 0;
              if (!archiveSpeaking) pxEl.setAttribute('src', op.pxIdle);
            }, 1100);
          }
        }
        if (focusSelector) box.querySelector(focusSelector)?.focus({ preventScroll: true });
      };

      const toggleArchiveVoice = async () => {
        if (archiveSpeaking) {
          stopArchiveVoice(true);
          return;
        }
        stopVoicePlayback(true);
        stopArchiveVoice(false);
        const op = buildArchiveModel(api.t)[activeArchiveChar] || buildArchiveModel(api.t).sora;
        const pxEl = root.querySelector('[data-archive-px]');
        const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
        setArchiveVoiceUi(true);

        const manifest = await loadVoiceManifest();
        if (!archiveSpeaking) return;
        const clipFile = manifest && typeof manifest[`${op.id}-archive`] === 'string' ? manifest[`${op.id}-archive`] : '';
        if (clipFile && typeof Audio !== 'undefined') {
          const audio = new Audio(`assets/characters/voices/${clipFile}`);
          archiveAudio = audio;
          let fellBack = false;
          const fallback = () => {
            if (fellBack || archiveAudio !== audio) return;
            fellBack = true;
            archiveAudio = null;
            runArchiveSynthVoice(op);
          };
          audio.addEventListener('error', fallback, { once: true });
          audio.addEventListener('ended', () => {
            if (archiveAudio === audio) stopArchiveVoice(true);
          }, { once: true });
          audio.addEventListener('playing', () => {
            if (archiveAudio !== audio || !pxEl || reduced) return;
            let open = true;
            pxEl.setAttribute('src', op.pxTalk);
            archiveTalkInterval = setInterval(() => {
              open = !open;
              pxEl.setAttribute('src', open ? op.pxTalk : op.pxIdle);
            }, 145);
          }, { once: true });
          audio.play().catch(fallback);
          return;
        }
        runArchiveSynthVoice(op);
      };

      const delegatedClick = (event) => {
        if (event.target.closest('[data-hero-voice]')) { stopArchiveVoice(true); toggleHeroVoice(); return; }
        const charPick = event.target.closest('[data-char-pick]');
        if (charPick) { updateHeroInPlace(activeScene, charPick.dataset.charPick); return; }
        const slide = event.target.closest('[data-anime-slide]');
        if (slide) { updateHeroInPlace(Number(slide.dataset.animeSlide), activeCharacter); return; }
        if (event.target.closest('[data-anime-prev]')) { updateHeroInPlace(activeScene - 1, activeCharacter, '[data-anime-prev]'); return; }
        if (event.target.closest('[data-anime-next]')) { updateHeroInPlace(activeScene + 1, activeCharacter, '[data-anime-next]'); return; }
        const archChar = event.target.closest('[data-archive-char]');
        if (archChar) { updateArchiveInPlace(archChar.dataset.archiveChar); return; }
        const archPose = event.target.closest('[data-archive-pose]');
        if (archPose) { updateArchiveInPlace(activeArchiveChar, Number(archPose.dataset.archivePose)); return; }
        if (event.target.closest('[data-archive-voice]')) { toggleArchiveVoice(); return; }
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
        if (event.target.matches('[data-anime-slide]') && ['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) {
          event.preventDefault();
          const next = event.key === 'Home' ? 0 : event.key === 'End' ? 2 : (activeScene + (event.key === 'ArrowRight' ? 1 : -1) + 3) % 3;
          updateHeroInPlace(next, activeCharacter, `[data-anime-slide="${next}"]`);
          return;
        }
        if (event.target.matches('[data-char-pick]') && ['ArrowLeft', 'ArrowRight'].includes(event.key)) {
          event.preventDefault();
          const nextChar = activeCharacter === 'sora' ? 'shiro' : 'sora';
          updateHeroInPlace(activeScene, nextChar, `[data-char-pick="${nextChar}"]`);
          return;
        }
        if (event.target.matches('[data-archive-char]') && ['ArrowLeft', 'ArrowRight'].includes(event.key)) {
          event.preventDefault();
          const nextChar = activeArchiveChar === 'sora' ? 'shiro' : 'sora';
          updateArchiveInPlace(nextChar, 0, undefined, `[data-archive-char="${nextChar}"]`);
        }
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
