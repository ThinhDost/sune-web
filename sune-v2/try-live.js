(function () {
  'use strict';

  const MAX_FILL_VOLUME = 4096;
  const TIER_1_WORLD = new Set(['time', 'weather', 'difficulty', 'gamerule', 'save-all']);
  const TIER_2_MOD = new Set(['kick', 'ban', 'pardon', 'whitelist']);
  const TIER_3_OP = new Set(['gamemode', 'tp', 'teleport', 'give', 'summon', 'effect', 'enchant', 'xp', 'experience', 'title', 'playsound', 'particle', 'setblock', 'fill', 'bossbar', 'tellraw']);
  const CONTROL_RE = /[\u0000-\u001f\u007f-\u009f\u2028\u2029]/;

  const BYO_CLIENTS = {
    antigravity: { id: 'antigravity-mcp', label: 'Antigravity', badge: 'MCP OAuth 2.1' },
    claude: { id: 'claude-desktop', label: 'Claude', badge: 'Claude Pro / Max' },
    codex: { id: 'openai-codex', label: 'Codex', badge: 'ChatGPT Plus / Pro' },
    cursor: { id: 'cursor-agent', label: 'Cursor', badge: 'Cursor IDE' }
  };

  function parseCoord(token) {
    if (token === '~') return { rel: true, value: 0 };
    const rel = /^~(-?\d+)$/.exec(token);
    if (rel) {
      const n = Number(rel[1]);
      return Number.isSafeInteger(n) && Math.abs(n) <= 30000000 ? { rel: true, value: n } : null;
    }
    if (/^-?\d+$/.test(token)) {
      const n = Number(token);
      return Number.isSafeInteger(n) && Math.abs(n) <= 30000000 ? { rel: false, value: n } : null;
    }
    return null;
  }

  // Exact browser mirror of backend/src/operation-contract.ts classifyMinecraftCommand().
  function classifyCommand(raw, t) {
    if (typeof raw !== 'string' || CONTROL_RE.test(raw) || raw.includes(';')) {
      return { ok: false, tier: 'sealed', command: String(raw || '').trim(), reason: t('Control characters or command chaining (;) are permanently blocked.', 'Ký tự điều khiển hoặc ghép lệnh (;) bị chặn vĩnh viễn.') };
    }
    let command = raw.trim();
    if (command.startsWith('/')) command = command.slice(1).trim();
    if (!command || [...command].length > 250) {
      return { ok: false, tier: 'sealed', command, reason: t('Enter a Minecraft command between 1 and 250 characters.', 'Nhập lệnh Minecraft dài từ 1 đến 250 ký tự.') };
    }
    const tokens = command.split(/\s+/);
    const verb = (tokens[0] || '').toLowerCase();
    if (!verb || verb.includes(':')) {
      return { ok: false, tier: 'sealed', command, reason: t('Namespaced verbs (minecraft:..., bukkit:...) are blocked to prevent allowlist bypass.', 'Cấm tiền tố namespace (minecraft:..., bukkit:...) để tránh lách danh sách an toàn.') };
    }
    if (verb === 'say') {
      const msg = command.slice(3).trim();
      if (!msg) return { ok: false, tier: 'sealed', command, reason: t('Provide a message after /say.', 'Hãy nhập nội dung sau lệnh /say.') };
      return { ok: true, tier: 'world', tool: 'send_message', verb, tokens, command, message: msg };
    }
    if (TIER_1_WORLD.has(verb)) {
      return { ok: true, tier: 'world', tool: verb === 'save-all' ? 'save_world' : 'run_command', verb, tokens, command };
    }
    if (TIER_2_MOD.has(verb)) {
      if ((verb === 'kick' || verb === 'ban') && (!tokens[1] || /^@[ae](\[|$)/i.test(tokens[1]))) {
        return { ok: false, tier: 'sealed', command, reason: t('Mass selectors (@a / @e) are sealed on moderation commands. Specify one player.', 'Cấm chọn hàng loạt (@a / @e) với lệnh kick/ban. Chỉ định rõ từng người chơi.') };
      }
      return { ok: true, tier: 'moderation', tool: 'run_command', verb, tokens, command };
    }
    if (TIER_3_OP.has(verb)) {
      if (verb === 'fill') {
        if (tokens.length < 8) {
          return { ok: false, tier: 'sealed', command, reason: t('Use /fill x1 y1 z1 x2 y2 z2 <block> with 6 integer coordinates.', 'Dùng /fill x1 y1 z1 x2 y2 z2 <block> với đủ 6 tọa độ nguyên.') };
        }
        const coords = tokens.slice(1, 7).map(parseCoord);
        if (coords.some(c => !c)) {
          return { ok: false, tier: 'sealed', command, reason: t('Local caret (^) or non-integer coordinates are blocked on /fill.', 'Tọa độ không phải số nguyên hoặc tọa độ cục bộ (^) bị chặn trên /fill.') };
        }
        const [x1, y1, z1, x2, y2, z2] = coords;
        if (x1.rel !== x2.rel || y1.rel !== y2.rel || z1.rel !== z2.rel) {
          return { ok: false, tier: 'sealed', command, reason: t('Mixing absolute and relative (~) coordinates on the same axis is blocked.', 'Không cho phép trộn tọa độ tuyệt đối và tương đối (~) trên cùng một trục.') };
        }
        const dx = Math.abs(x2.value - x1.value) + 1;
        const dy = Math.abs(y2.value - y1.value) + 1;
        const dz = Math.abs(z2.value - z1.value) + 1;
        const volume = dx * dy * dz;
        if (volume > MAX_FILL_VOLUME) {
          return {
            ok: false,
            tier: 'sealed',
            command,
            reason: t(
              `/fill volume (${volume.toLocaleString()} blocks) exceeds Sune's ${MAX_FILL_VOLUME.toLocaleString()}-block safety cap.`,
              `Thể tích /fill (${volume.toLocaleString()} block) vượt giới hạn an toàn ${MAX_FILL_VOLUME.toLocaleString()} block của Sune.`
            )
          };
        }
      }
      return { ok: true, tier: 'operator', tool: 'run_command', verb, tokens, command };
    }
    return {
      ok: false,
      tier: 'sealed',
      command,
      reason: t(
        `/${verb} is permanently sealed outside every Sune MCP scope (blocks stop, op, deop, reload, execute, kill).`,
        `/${verb} bị niêm phong vĩnh viễn ngoài mọi phạm vi MCP của Sune (chặn stop, op, deop, reload, execute, kill).`
      )
    };
  }

  function tierMeta(tier, t) {
    if (tier === 'read') return { code: 'AI EYES · READ-ONLY', label: t('Read-Only · Instant', 'Chỉ đọc · Chạy ngay'), cls: 'is-read' };
    if (tier === 'world') return { code: 'TIER 1 · WORLD', label: t('World · Hanko Gate', 'Tầng 1 · Thế giới'), cls: 'is-world' };
    if (tier === 'moderation') return { code: 'TIER 2 · MODERATION', label: t('Moderation · Strict', 'Tầng 2 · Kiểm duyệt'), cls: 'is-mod' };
    if (tier === 'operator') return { code: 'TIER 3 · OPERATOR', label: t('Operator · Opt-in', 'Tầng 3 · Xây dựng'), cls: 'is-op' };
    return { code: 'SEALED · 封印', label: t('Permanently Blocked', 'Niêm phong vĩnh viễn'), cls: 'is-sealed' };
  }

  let audioCtx = null;
  function playChime(kind) {
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    try {
      if (!audioCtx) audioCtx = new AC();
      if (audioCtx.state === 'suspended') audioCtx.resume();
      const now = audioCtx.currentTime;
      const notes = kind === 'sealed' ? [220, 174.6] : kind === 'read' ? [587.3, 880] : [1046.5, 1567.98];
      notes.forEach((freq, idx) => {
        const osc = audioCtx.createOscillator();
        const gain = audioCtx.createGain();
        osc.type = kind === 'sealed' ? 'triangle' : 'sine';
        osc.frequency.setValueAtTime(freq, now + idx * 0.08);
        gain.gain.setValueAtTime(0.0001, now + idx * 0.08);
        gain.gain.exponentialRampToValueAtTime(kind === 'sealed' ? 0.06 : 0.055, now + idx * 0.08 + 0.015);
        gain.gain.exponentialRampToValueAtTime(0.0001, now + idx * 0.08 + 0.28);
        osc.connect(gain);
        gain.connect(audioCtx.destination);
        osc.start(now + idx * 0.08);
        osc.stop(now + idx * 0.08 + 0.3);
      });
    } catch { /* audio optional */ }
  }

  function buildRainCanvas(canvas) {
    if (!canvas) return { setActive() {}, destroy() {} };
    const ctx = canvas.getContext('2d');
    if (!ctx) return { setActive() {}, destroy() {} };
    let raf = 0, active = false, width = 0, height = 0, flash = 0;
    const drops = Array.from({ length: 68 }, () => ({
      x: Math.random(), y: Math.random(), len: 10 + Math.random() * 14, speed: 0.016 + Math.random() * 0.016, alpha: 0.25 + Math.random() * 0.45
    }));
    const resize = () => {
      const rect = canvas.getBoundingClientRect();
      width = Math.max(1, Math.floor(rect.width));
      height = Math.max(1, Math.floor(rect.height));
      if (canvas.width !== width || canvas.height !== height) {
        canvas.width = width;
        canvas.height = height;
      }
    };
    const tick = () => {
      if (!active) return;
      resize();
      ctx.clearRect(0, 0, width, height);
      if (flash > 0.01) {
        ctx.fillStyle = `rgba(218, 238, 255, ${(flash * 0.28).toFixed(3)})`;
        ctx.fillRect(0, 0, width, height);
        flash *= 0.86;
      } else if (Math.random() < 0.004) {
        flash = 0.85;
      }
      ctx.lineWidth = 1.25;
      for (const d of drops) {
        d.y += d.speed;
        d.x -= d.speed * 0.14;
        if (d.y > 1.08) { d.y = -0.08; d.x = Math.random() * 1.12; }
        if (d.x < -0.05) d.x = 1.05;
        const x = d.x * width, y = d.y * height;
        ctx.strokeStyle = `rgba(186, 224, 255, ${d.alpha.toFixed(2)})`;
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.lineTo(x - d.len * 0.18, y + d.len);
        ctx.stroke();
      }
      raf = requestAnimationFrame(tick);
    };
    return {
      setActive(next) {
        if (active === next) return;
        active = next;
        cancelAnimationFrame(raf);
        if (active && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
          resize();
          flash = 0.5;
          raf = requestAnimationFrame(tick);
        } else {
          ctx.clearRect(0, 0, canvas.width, canvas.height);
        }
      },
      destroy() {
        active = false;
        cancelAnimationFrame(raf);
      }
    };
  }

  function simulateExecution(info, worldState, t) {
    const next = { ...worldState };
    const actor = info.verb === 'save-all' ? 'Shiro' : 'Sora';
    let chat = '';
    let reply = '';
    let actionbar = `✦ Sune [${actor}]: ${info.command}`;

    if (info.verb === 'time') {
      const arg = (info.tokens[2] || info.tokens[1] || '').toLowerCase();
      if (['night', 'midnight', '13000', '18000'].includes(arg)) {
        next.scene = 'night'; next.rain = false; next.timeLabel = 'TIME: 13000 · NIGHT';
        reply = 'Set the time to 13000';
        chat = 'Set the time to 13000';
      } else {
        next.scene = 'day'; next.rain = false; next.timeLabel = 'TIME: 1000 · DAY';
        reply = 'Set the time to 1000';
        chat = 'Set the time to 1000';
      }
    } else if (info.verb === 'weather') {
      const arg = (info.tokens[1] || '').toLowerCase();
      if (arg === 'rain' || arg === 'thunder') {
        next.scene = 'rain'; next.rain = true; next.timeLabel = arg === 'thunder' ? 'WEATHER: THUNDER' : 'WEATHER: RAIN';
        reply = arg === 'thunder' ? 'Set the weather to rain & thunder' : 'Set the weather to rain';
        chat = reply;
      } else {
        next.scene = 'day'; next.rain = false; next.timeLabel = 'TIME: 1000 · CLEAR';
        reply = 'Set the weather to clear';
        chat = reply;
      }
    } else if (info.verb === 'kick' || info.verb === 'ban') {
      const target = info.tokens[1] || 'Griefer01';
      next.players = Math.max(1, worldState.players - 1);
      reply = `${info.verb === 'ban' ? 'Banned' : 'Kicked'} ${target}`;
      chat = `${target} left the game`;
    } else if (info.verb === 'whitelist') {
      const target = info.tokens[2] || 'Player';
      reply = `Updated whitelist for ${target}`;
      chat = `Added ${target} to the whitelist`;
    } else if (info.verb === 'say') {
      reply = `[Server] ${info.message}`;
      chat = `[Server] ${info.message}`;
      actionbar = `✦ Sune [${actor}]: broadcast sent`;
    } else if (info.verb === 'save-all') {
      reply = 'Saved the game';
      chat = 'World saved safely to disk';
      actionbar = '✦ Sune [Shiro]: save-all';
    } else if (info.verb === 'give') {
      const target = info.tokens[1] || 'Steve', item = info.tokens[2] || 'diamond', qty = info.tokens[3] || '1';
      reply = `Gave ${qty} [${item}] to ${target}`;
      chat = reply;
    } else if (info.verb === 'fill') {
      const c = info.tokens.slice(1, 7).map(parseCoord);
      const vol = (Math.abs(c[3].value - c[0].value) + 1) * (Math.abs(c[4].value - c[1].value) + 1) * (Math.abs(c[5].value - c[2].value) + 1);
      reply = `Successfully filled ${vol} block(s)`;
      chat = `Filled ${vol} blocks (${info.tokens[7] || 'stone'})`;
    } else {
      reply = `Executed /${info.command}`;
      chat = t(`Applied /${info.command} in Boreal Survival`, `Đã thực thi /${info.command} trong Boreal Survival`);
    }
    return { next, reply, chat, actionbar, actor };
  }

  const SORA_PORTRAITS = {
    neutral: { src: 'assets/characters/pixel/sora/sora_px_neutral.png', label: 'NEUTRAL' },
    happy: { src: 'assets/characters/pixel/sora/sora_px_happy.png', label: 'HAPPY' },
    ecstatic: { src: 'assets/characters/pixel/sora/sora_px_manic.png', label: 'READY' },
    manic: { src: 'assets/characters/pixel/sora/sora_px_manic.png', label: 'EXCITED' },
    sad: { src: 'assets/characters/pixel/sora/sora_px_panic.png', label: 'DENIED' },
    panic: { src: 'assets/characters/pixel/sora/sora_px_panic.png', label: 'TIER 2' },
    angry: { src: 'assets/characters/pixel/sora/sora_px_panic.png', label: 'ALERT' },
    blocked: { src: 'assets/characters/pixel/sora/sora_px_panic.png', label: 'BLOCKED' },
    revoked: { src: 'assets/characters/pixel/sora/sora_px_neutral.png', label: 'REVOKED' }
  };

  const SHIRO_PORTRAITS = {
    neutral: { src: 'assets/characters/pixel/shiro/shiro_px_neutral.png', label: 'NEUTRAL' },
    happy: { src: 'assets/characters/pixel/shiro/shiro_px_happy.png', label: 'ONLINE' },
    smug: { src: 'assets/characters/pixel/shiro/shiro_px_smug.png', label: 'AI EYES' },
    tired: { src: 'assets/characters/pixel/shiro/shiro_px_tired.png', label: 'TIRED' },
    sad: { src: 'assets/characters/pixel/shiro/shiro_px_tired.png', label: 'QUIET' },
    annoyed: { src: 'assets/characters/pixel/shiro/shiro_px_tired.png', label: 'SEALED' },
    serious: { src: 'assets/characters/pixel/shiro/shiro_px_neutral.png', label: 'REVIEW' }
  };

  window.SuneTryLive = {
    clients: BYO_CLIENTS,
    classifyCommand,
    bind(root, state, api, consoleController) {
      const section = root.querySelector('#console-feature');
      if (!section) return () => {};

      const t = api.t;
      const esc = api.escape;
      const panel = section.querySelector('[data-console-panel]');
      const body = section.querySelector('[data-console-body]');
      const progressPill = section.querySelector('[data-console-progress]');
      const meterBar = section.querySelector('[data-console-bar]');
      const theater = section.querySelector('[data-theater-stage]');
      const viewport = section.querySelector('[data-world-viewport]');
      const rainCanvas = section.querySelector('[data-world-rain]');
      const timeHud = section.querySelector('[data-theater-time]');
      const tpsHud = section.querySelector('[data-world-tps]');
      const playersHud = section.querySelector('[data-world-players]');
      const telemetryStrip = section.querySelector('[data-stage-telemetry]');
      const chatBox = section.querySelector('[data-world-chat]');
      const actionbarEl = section.querySelector('[data-world-actionbar]');
      const stampEl = section.querySelector('[data-theater-stamp]');
      const stampKanji = stampEl?.querySelector('strong');
      const stampSub = stampEl?.querySelector('span');
      const captionEl = section.querySelector('[data-theater-caption]');
      const actorEl = section.querySelector('[data-deck-actor]');
      const soraCard = section.querySelector('[data-omori-sora]');
      const soraImg = section.querySelector('[data-omori-sora-img]');
      const soraMoodEl = section.querySelector('[data-omori-sora-mood]');
      const soraStateEl = section.querySelector('[data-omori-sora-state]');
      const shiroCard = section.querySelector('[data-omori-shiro]');
      const shiroImg = section.querySelector('[data-omori-shiro-img]');
      const shiroMoodEl = section.querySelector('[data-omori-shiro-mood]');
      const shiroStateEl = section.querySelector('[data-omori-shiro-state]');
      const kineticCmd = section.querySelector('[data-kinetic-cmd]');
      const tierBadgeEl = section.querySelector('[data-command-tier]');
      const gateBadgeEl = section.querySelector('[data-theater-badge]');
      const statusNoteEl = section.querySelector('[data-theater-status]');
      const approveBtn = section.querySelector('[data-deck-approve]');
      const rejectBtn = section.querySelector('[data-deck-reject]');
      const resetBtn = section.querySelector('[data-deck-reset]');
      const beatSteps = [...section.querySelectorAll('[data-beat-step]')];
      const presetBtns = [...section.querySelectorAll('[data-try-preset]')];
      const clientBtns = [...section.querySelectorAll('[data-byo-client]')];
      const form = section.querySelector('[data-sandbox-form]');
      const cmdInput = section.querySelector('[data-sandbox-input]');
      const clientTag = section.querySelector('[data-console-client]');

      const rain = buildRainCanvas(rainCanvas);
      let activeClient = 'antigravity';
      let activePreset = 'night';
      let typingTimer = 0;
      let actionbarTimer = 0;
      let pendingInfo = classifyCommand('/time set night', t);
      let worldState = { scene: 'day', rain: false, tps: '20.0', mspt: '12.4', players: 3, timeLabel: 'TIME: 1000 · DAY' };

      function setDualReaction(soraMood, soraState, shiroMood, shiroState, actorRole) {
        const sora = SORA_PORTRAITS[soraMood] || SORA_PORTRAITS.neutral;
        const shiro = SHIRO_PORTRAITS[shiroMood] || SHIRO_PORTRAITS.neutral;
        if (soraCard) soraCard.dataset.mood = soraMood;
        if (soraImg && soraImg.getAttribute('src') !== sora.src) soraImg.setAttribute('src', sora.src);
        if (soraMoodEl) soraMoodEl.textContent = sora.label;
        if (soraStateEl) soraStateEl.textContent = soraState;
        if (shiroCard) shiroCard.dataset.mood = shiroMood;
        if (shiroImg && shiroImg.getAttribute('src') !== shiro.src) shiroImg.setAttribute('src', shiro.src);
        if (shiroMoodEl) shiroMoodEl.textContent = shiro.label;
        if (shiroStateEl) shiroStateEl.textContent = shiroState;
        if (actorEl) {
          actorEl.classList.remove('is-sora', 'is-shiro', 'is-gate');
          const role = actorRole || 'sora';
          actorEl.classList.add('is-' + role);
          actorEl.textContent = role === 'shiro'
            ? 'Shiro · Steward'
            : role === 'gate'
              ? 'Sune MCP Gate'
              : 'Sora · Builder';
        }
      }

      function applyViewport(nextWorld, wipe) {
        worldState = { ...worldState, ...nextWorld };
        if (viewport) {
          viewport.dataset.scene = worldState.scene;
          if (wipe && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
            viewport.classList.remove('is-wiping');
            void viewport.offsetWidth;
            viewport.classList.add('is-wiping');
          }
        }
        rain.setActive(Boolean(worldState.rain));
        if (timeHud) timeHud.textContent = worldState.timeLabel;
        if (tpsHud) {
          tpsHud.textContent = `${worldState.tps} TPS · ${worldState.mspt}ms`;
          tpsHud.classList.toggle('is-warn', Number(worldState.tps) < 15);
        }
        if (playersHud) playersHud.textContent = `${worldState.players}/50`;
        if (telemetryStrip) {
          telemetryStrip.innerHTML = `<strong>${esc(worldState.tps)}</strong> TPS <span>·</span> <strong>${worldState.players}/50</strong> ${t('players', 'người chơi')} <span>·</span> Paper 1.21.4`;
        }
      }

      function pushChat(text, tone) {
        if (!chatBox) return;
        const row = document.createElement('div');
        row.className = 'world-chat-line' + (tone ? ' is-' + tone : '');
        row.textContent = text;
        chatBox.appendChild(row);
        while (chatBox.children.length > 3) chatBox.removeChild(chatBox.firstChild);
      }

      function showActionbar(text) {
        if (!actionbarEl) return;
        clearTimeout(actionbarTimer);
        actionbarEl.textContent = text;
        actionbarEl.classList.add('is-visible');
        actionbarTimer = setTimeout(() => actionbarEl.classList.remove('is-visible'), 3600);
      }

      function setStamp(mode) {
        if (!stampEl) return;
        stampEl.classList.remove('is-stamped', 'is-sealed-stamp');
        if (mode === 'approved') {
          if (stampKanji) stampKanji.textContent = '承認';
          if (stampSub) stampSub.textContent = 'STAMPED';
          stampEl.classList.add('is-stamped');
        } else if (mode === 'sealed') {
          if (stampKanji) stampKanji.textContent = '封印';
          if (stampSub) stampSub.textContent = 'SEALED';
          stampEl.classList.add('is-stamped', 'is-sealed-stamp');
        } else if (mode === 'rejected') {
          if (stampKanji) stampKanji.textContent = '却下';
          if (stampSub) stampSub.textContent = 'REJECTED';
          stampEl.classList.add('is-stamped', 'is-sealed-stamp');
        } else if (mode === 'revoked') {
          if (stampKanji) stampKanji.textContent = '401';
          if (stampSub) stampSub.textContent = 'REVOKED';
          stampEl.classList.add('is-stamped', 'is-sealed-stamp');
        }
      }

      function setBeats(step, sealed) {
        beatSteps.forEach((el, idx) => {
          const n = idx + 1;
          el.classList.toggle('is-done', !sealed && n < step);
          el.classList.toggle('is-active', n === step);
          el.classList.toggle('is-sealed', Boolean(sealed && n === 2));
        });
      }

      function renderTranscript(lines) {
        if (!body) return;
        panel?.classList.remove('console-scroll-ready');
        body.innerHTML = lines.map(([time, tag, kind, text], idx) =>
          `<div class="chronicle-line is-${kind}-line is-visible" data-console-line="${idx}"><span class="chronicle-line-time">${esc(time)}</span><span class="chronicle-line-tag tag-${kind}">${esc(tag)}</span><span class="chronicle-line-text"><span class="console-original">${esc(text)}</span></span></div>`
        ).join('');
        if (progressPill) progressPill.textContent = `${lines.length} / ${lines.length} ${t('lines', 'dòng')}`;
        if (meterBar) meterBar.style.transform = 'scaleX(1)';
      }

      function typeKineticCommand(displayCmd, onDone) {
        clearInterval(typingTimer);
        if (!kineticCmd) { onDone?.(); return; }
        if (matchMedia('(prefers-reduced-motion: reduce)').matches) {
          kineticCmd.textContent = displayCmd;
          onDone?.();
          return;
        }
        let pos = 0;
        kineticCmd.textContent = '';
        kineticCmd.classList.add('is-typing');
        const stepMs = Math.max(14, Math.min(28, Math.floor(320 / Math.max(1, displayCmd.length))));
        typingTimer = setInterval(() => {
          pos += 1;
          kineticCmd.textContent = displayCmd.slice(0, pos);
          if (pos >= displayCmd.length) {
            clearInterval(typingTimer);
            kineticCmd.classList.remove('is-typing');
            onDone?.();
          }
        }, stepMs);
      }

      function setPresetActive(key) {
        activePreset = key;
        presetBtns.forEach(btn => {
          const on = btn.dataset.tryPreset === key;
          btn.classList.toggle('is-active', on);
          btn.setAttribute('aria-pressed', String(on));
        });
      }

      function takeInteractiveControl() {
        consoleController?.enterSandbox?.();
      }

      function runAiEyesPreset() {
        takeInteractiveControl();
        setPresetActive('eyes');
        pendingInfo = null;
        const client = BYO_CLIENTS[activeClient];
        const meta = tierMeta('read', t);
        if (tierBadgeEl) { tierBadgeEl.textContent = meta.code; tierBadgeEl.className = 'sandbox-tier-pill ' + meta.cls; }
        if (gateBadgeEl) gateBadgeEl.textContent = t('AUTO READ', 'ĐỌC TỰ DO');
        if (approveBtn) approveBtn.hidden = true;
        if (rejectBtn) rejectBtn.hidden = true;
        if (resetBtn) resetBtn.hidden = false;
        setStamp('none');
        setBeats(3, false);
        if (theater) theater.dataset.beat = '3';
        setDualReaction('neutral', 'IDLE', 'smug', 'AI EYES', 'shiro');
        typeKineticCommand('get_server_status() + read_console_logs(10)');
        applyViewport({ tps: '11.4', mspt: '87.6' }, false);
        renderTranscript([
          ['14:35:01', 'MCP', 'mcp', `${client.id} [Shiro] -> tools/call get_server_status {}`],
          ['14:35:01', 'OK', 'ok', '11.4 TPS · 87.6 ms/tick · Paper 1.21.4 · 14 plugins'],
          ['14:35:02', 'MCP', 'mcp', `${client.id} [Shiro] -> tools/call read_console_logs { limit: 10 }`],
          ['14:35:02', 'LOG', 'rcon', 'Steve[/[redacted-ip]] joined Boreal Survival (IP scrubbed)'],
          ['14:35:03', 'WARN', 'gate', "Can't keep up! Running 4120ms behind (ChunkLoaderX tick)"],
          ['14:35:03', 'OK', 'ok', t('Diagnosis ready · Zero RCON writes needed', 'Chẩn đoán xong · Không cần gửi lệnh ghi RCON')]
        ]);
        pushChat('[Shiro · AI Eyes] 11.4 TPS · 87.6ms · Culprit: ChunkLoaderX', 'warn');
        showActionbar('✦ Sune [Shiro]: 11.4 TPS · IP-scrubbed logs synced');
        if (captionEl) captionEl.textContent = t(
          '* Found the lag spike: 11.4 TPS from ChunkLoaderX. Read-only inspection ran without touching RCON writes.',
          '* Tìm ra nguyên nhân tụt TPS rồi: 11.4 TPS do ChunkLoaderX. Đọc chỉ đọc chạy ngay mà không chạm quyền ghi RCON.'
        );
        if (statusNoteEl) {
          statusNoteEl.classList.remove('is-sealed');
          statusNoteEl.textContent = t('Read-only observation complete · Player IPs redacted on host.', 'Đọc chỉ đọc hoàn tất · IP người chơi đã được ẩn ngay trên máy host.');
        }
        playChime('read');
      }

      function runRevokePreset() {
        takeInteractiveControl();
        setPresetActive('revoke');
        pendingInfo = null;
        const client = BYO_CLIENTS[activeClient];
        if (tierBadgeEl) {
          tierBadgeEl.textContent = 'HTTP 401 · REVOKED';
          tierBadgeEl.className = 'sandbox-tier-pill is-sealed';
        }
        if (gateBadgeEl) gateBadgeEl.textContent = t('REVOKED', 'ĐÃ THU HỒI');
        if (approveBtn) approveBtn.hidden = true;
        if (rejectBtn) rejectBtn.hidden = true;
        if (resetBtn) resetBtn.hidden = false;
        setStamp('revoked');
        setBeats(2, true);
        if (theater) theater.dataset.beat = '2';
        setDualReaction('revoked', '401', 'happy', '200 OK', 'shiro');
        typeKineticCommand('DELETE /agent-grants/sora-builder -> 401');
        applyViewport({ tps: '19.9', mspt: '12.8' }, false);
        renderTranscript([
          ['14:37:01', 'AUTH', 'hanko', 'Owner revoked grant sora-builder · token invalidated immediately'],
          ['14:37:02', 'MCP', 'mcp', `${client.id} [Sora] -> tools/call run_command { command: "weather clear" }`],
          ['14:37:02', '401', 'hanko', 'HTTP 401 Unauthorized · GRANT_REVOKED (zero RCON packets sent)'],
          ['14:37:03', 'MCP', 'mcp', `${client.id} [Shiro] -> tools/call get_server_status {}`],
          ['14:37:03', 'OK', 'ok', 'HTTP 200 OK · 19.9 TPS · Shiro Steward grant unaffected']
        ]);
        pushChat('[Sune Auth] Sora token revoked (401) · Shiro online (200)', 'error');
        showActionbar('✦ Sune [Shiro]: 19.9 TPS · Sora token revoked (401)');
        if (captionEl) captionEl.textContent = t(
          '* Sora’s token was revoked and hit 401 right away. My Steward grant stays 200 OK monitoring 19.9 TPS.',
          '* Token của Sora bị thu hồi và ăn 401 ngay lập tức. Quyền Steward của mình vẫn 200 OK giữ 19.9 TPS bình thường.'
        );
        if (statusNoteEl) {
          statusNoteEl.classList.add('is-sealed');
          statusNoteEl.textContent = t('Per-agent isolation verified · Sora 401 Unauthorized, Shiro 200 OK.', 'Xác thực cách ly từng tác nhân · Sora 401 Unauthorized, Shiro 200 OK.');
        }
        playChime('sealed');
      }

      function proposeCustomCommand(raw, presetKey) {
        takeInteractiveControl();
        setPresetActive(presetKey || '');
        clearTimeout(actionbarTimer);
        actionbarEl?.classList.remove('is-visible');
        const info = classifyCommand(raw, t);
        const client = BYO_CLIENTS[activeClient];
        const meta = tierMeta(info.tier, t);
        const displayCmd = '/' + (info.command || String(raw || '').trim().replace(/^\//, ''));
        if (tierBadgeEl) { tierBadgeEl.textContent = meta.code; tierBadgeEl.className = 'sandbox-tier-pill ' + meta.cls; }
        typeKineticCommand(displayCmd);

        if (!info.ok) {
          pendingInfo = null;
          if (theater) theater.dataset.beat = '2';
          setStamp('sealed');
          setBeats(2, true);
          if (gateBadgeEl) gateBadgeEl.textContent = t('SEALED', 'ĐÃ CHẶN');
          if (approveBtn) approveBtn.hidden = true;
          if (rejectBtn) rejectBtn.hidden = true;
          if (resetBtn) resetBtn.hidden = false;
          setDualReaction('blocked', 'SEALED', 'annoyed', '200 OK', 'gate');
          renderTranscript([
            ['14:36:01', 'MCP', 'mcp', `${client.id} [Sora] -> tools/call run_command { command: "${info.command}" }`],
            ['14:36:01', 'GATE', 'gate', 'Validating against 3-tier safety contract…'],
            ['14:36:01', 'SEAL', 'hanko', '封印 BLOCKED BEFORE RCON · OPERATION_ARGUMENTS_INVALID'],
            ['14:36:01', 'GATE', 'gate', info.reason]
          ]);
          pushChat(`[Sune Seal] Blocked ${displayCmd}`, 'error');
          if (captionEl) captionEl.textContent = '* ' + info.reason;
          if (statusNoteEl) {
            statusNoteEl.classList.add('is-sealed');
            statusNoteEl.textContent = t('Blocked at Sune MCP Gate · Zero packets sent to Minecraft RCON.', 'Đã chặn ngay tại Sune MCP Gate · Không gửi bất kỳ gói tin nào tới RCON.');
          }
          playChime('sealed');
          return;
        }

        pendingInfo = info;
        if (theater) theater.dataset.beat = '2';
        setStamp('none');
        setBeats(2, false);
        if (gateBadgeEl) gateBadgeEl.textContent = t('WAITING', 'CHỜ DUYỆT');
        if (approveBtn) approveBtn.hidden = false;
        if (rejectBtn) rejectBtn.hidden = false;
        if (resetBtn) resetBtn.hidden = true;
        applyViewport({ tps: '20.0', mspt: '12.4' }, false);

        if (info.tier === 'moderation') {
          setDualReaction('panic', 'TIER 2', 'serious', 'REVIEW', 'shiro');
        } else if (info.verb === 'save-all') {
          setDualReaction('neutral', 'IDLE', 'happy', 'WAITING', 'shiro');
        } else {
          setDualReaction('ecstatic', 'WAITING', 'neutral', '200 OK', 'sora');
        }

        const hashPreview = 'sha256:' + Array.from(info.command).reduce((acc, ch) => ((acc * 31 + ch.charCodeAt(0)) >>> 0), 7).toString(16).padStart(8, '0') + '…';
        const callerName = info.verb === 'save-all' ? 'Shiro' : 'Sora';
        renderTranscript([
          ['14:34:01', 'MCP', 'mcp', `${client.id} [${callerName}] -> tools/call ${info.tool} { command: "${info.command}" }`],
          ['14:34:01', 'GATE', 'gate', `Classified: ${meta.code} · Digest ${hashPreview}`],
          ['14:34:01', 'GATE', 'gate', t('Paused before RCON · Waiting for owner Hanko approval', 'Tạm dừng trước RCON · Đang chờ dấu phê duyệt của chủ server')]
        ]);
        if (captionEl) {
          captionEl.textContent = info.tier === 'moderation'
            ? t(
                `* Tier 2 Moderation (${displayCmd}) is paused at the Hanko gate. Approve only if you verified the player.`,
                `* Lệnh kiểm duyệt Tầng 2 (${displayCmd}) đang dừng tại cổng duyệt. Chỉ bấm Phê duyệt nếu bạn xác nhận đúng người chơi.`
              )
            : t(
                `* ${callerName} proposed ${displayCmd} (${meta.code}). Click Approve to stamp your SHA-256 Hanko seal or Reject to cancel.`,
                `* ${callerName} đề xuất ${displayCmd} (${meta.code}). Bấm Phê duyệt để đóng dấu SHA-256 hoặc Từ chối để hủy ngay.`
              );
        }
        if (statusNoteEl) {
          statusNoteEl.classList.remove('is-sealed');
          statusNoteEl.textContent = t('Awaiting your Hanko approval stamp…', 'Đang chờ dấu phê duyệt Hanko của bạn…');
        }
      }

      function runShowrunnerPreset() {
        takeInteractiveControl();
        setPresetActive('scene');
        clearTimeout(actionbarTimer);
        actionbarEl?.classList.remove('is-visible');
        const client = BYO_CLIENTS[activeClient];
        pendingInfo = {
          ok: true,
          tier: 'operator',
          tool: 'stage_event_scene',
          verb: 'stage_event_scene',
          tokens: ['stage_event_scene'],
          command: 'stage_event_scene("Blood Moon Defense", 60s, 4 beats, mod:cataclysm)',
          isScene: true
        };
        if (tierBadgeEl) {
          tierBadgeEl.textContent = 'LIVE SHOWRUNNER · 0-TOKEN RUN';
          tierBadgeEl.className = 'sandbox-tier-pill is-op';
        }
        if (gateBadgeEl) gateBadgeEl.textContent = t('WAITING', 'CHỜ DUYỆT');
        if (approveBtn) approveBtn.hidden = false;
        if (rejectBtn) rejectBtn.hidden = false;
        if (resetBtn) resetBtn.hidden = true;
        setStamp('none');
        setBeats(2, false);
        if (theater) theater.dataset.beat = '2';
        setDualReaction('manic', 'STORYBOARD', 'smug', 'MOD CHECK', 'sora');
        typeKineticCommand('stage_event_scene("Blood Moon", 4 beats, mobGriefing=false)');
        applyViewport({ tps: '19.9', mspt: '11.8' }, false);
        renderTranscript([
          ['14:38:01', 'MCP', 'mcp', `${client.id} [Shiro] -> tools/call get_server_capabilities {}`],
          ['14:38:01', 'OK', 'ok', 'Fabric 1.21.4 · mods: [cataclysm, cobblemon] · allowed: [cataclysm]'],
          ['14:38:02', 'MCP', 'mcp', `${client.id} [Sora] -> tools/call stage_event_scene { title: "Blood Moon", beats: 4, guardMobGriefing: true }`],
          ['14:38:02', 'GATE', 'gate', 'BossBar sune:blood_moon + safe tellraw + tagged summons verified · SHA-256 bound'],
          ['14:38:02', 'GATE', 'gate', t('1 prompt drafted · Paused for 1 Hanko stamp before 0-token Connector playback', 'AI nghĩ 1 lần · Chờ 1 dấu Hanko trước khi Connector tự diễn 0 token')]
        ]);
        if (captionEl) captionEl.textContent = t(
          '* I drafted a 60s Blood Moon event using your server’s Cataclysm mod! Stamp once and Connector runs all 4 beats locally at 0 AI tokens.',
          '* Mình soạn xong sự kiện Huyết Nguyệt 60s dùng mod Cataclysm trên server! Đóng dấu 1 lần là Connector tự diễn cả 4 nhịp cục bộ với 0 token AI.'
        );
        if (statusNoteEl) {
          statusNoteEl.classList.remove('is-sealed');
          statusNoteEl.textContent = t('mobGriefing guard ON · 1-click Shiro rollback ready.', 'Đã khóa phá block (mobGriefing OFF) · Sẵn sàng hoàn tác 1 chạm bởi Shiro.');
        }
      }

      function approvePending() {
        if (!pendingInfo) return false;
        takeInteractiveControl();
        const info = pendingInfo;
        const client = BYO_CLIENTS[activeClient];
        const meta = tierMeta(info.tier, t);
        if (info.isScene) {
          pendingInfo = null;
          if (theater) theater.dataset.beat = '3';
          setStamp('approved');
          setBeats(3, false);
          if (gateBadgeEl) gateBadgeEl.textContent = t('RUNNING', 'ĐANG DIỄN');
          if (approveBtn) approveBtn.hidden = true;
          if (rejectBtn) rejectBtn.hidden = true;
          if (resetBtn) resetBtn.hidden = false;
          setDualReaction('happy', '0 TOKENS', 'happy', 'GUARD ON', 'sora');
          applyViewport({ scene: 'rain', rain: true, tps: '19.9', mspt: '12.2', timeLabel: 'BOSSBAR · BLOOD MOON' }, true);
          pushChat('[Sora] Blood Moon rises! BossBar sune:blood_moon active', 'ok');
          showActionbar('✦ Sune [Sora]: Blood Moon Defense · 0 AI tokens · Rollback ready');
          renderTranscript([
            ['14:38:04', 'HANKO', 'hanko', '承認 Storyboard stamped by Owner (SHA-256 verified)'],
            ['14:38:04', 'RCON', 'rcon', '> gamerule mobGriefing false · bossbar add sune:blood_moon · weather thunder'],
            ['14:38:07', 'RCON', 'rcon', '> tellraw @a [Sora] · summon cataclysm:ignis {Tags:["sune_scene_a1b2"]}'],
            ['14:38:07', 'OK', 'ok', 'Local SceneRunner active (0 AI tokens) · Shiro rollback_scene ready']
          ]);
          if (captionEl) captionEl.textContent = t(
            '* Blood Moon is live! BossBar, storm, and tagged Cataclysm boss are running locally on your Host Connector with 0 extra AI tokens.',
            '* Huyết Nguyệt bắt đầu! BossBar, sấm sét và boss Cataclysm gắn tag tự dọn đang chạy cục bộ trên Host Connector với 0 token AI.'
          );
          if (statusNoteEl) {
            statusNoteEl.classList.remove('is-sealed');
            statusNoteEl.textContent = t('Active locally · Click Revoke Sora (401) or Replay to reset.', 'Đang diễn cục bộ · Bấm Thu hồi Sora (401) hoặc Chạy lại để đặt lại.');
          }
          playChime('approved');
          return true;
        }
        const { next, reply, chat, actionbar, actor } = simulateExecution(info, worldState, t);
        pendingInfo = null;
        if (theater) theater.dataset.beat = '3';
        setStamp('approved');
        setBeats(3, false);
        if (gateBadgeEl) gateBadgeEl.textContent = t('STAMPED', 'ĐÃ DUYỆT');
        if (approveBtn) approveBtn.hidden = true;
        if (rejectBtn) rejectBtn.hidden = true;
        if (resetBtn) resetBtn.hidden = false;
        setDualReaction('happy', '200 OK', 'happy', '200 OK', actor === 'Shiro' ? 'shiro' : 'sora');
        applyViewport(next, true);
        pushChat(chat, info.tier === 'moderation' ? 'warn' : 'ok');
        showActionbar(actionbar);
        renderTranscript([
          ['14:34:01', 'MCP', 'mcp', `${client.id} [${actor}] -> tools/call ${info.tool} { command: "${info.command}" }`],
          ['14:34:01', 'GATE', 'gate', `Classified: ${meta.code} · SHA-256 payload bound`],
          ['14:34:04', 'HANKO', 'hanko', '承認 Stamped by Owner (SHA-256 verified)'],
          ['14:34:04', 'RCON', 'rcon', `> ${info.command}`],
          ['14:34:05', 'OK', 'ok', `${reply} · In-game actionbar [${actor}] + chime sent`]
        ]);
        if (captionEl) captionEl.textContent = t(
          `* Stamped and executed! ${reply}. Gold actionbar feedback fired in Minecraft.`,
          `* Đã đóng dấu và thực thi! ${reply}. Thanh Actionbar vàng và tiếng chuông đã vang lên trong Minecraft.`
        );
        if (statusNoteEl) {
          statusNoteEl.classList.remove('is-sealed');
          statusNoteEl.textContent = t(`Confirmed on RCON · ${reply}`, `Đã xác nhận trên RCON · ${reply}`);
        }
        playChime('approved');
        return true;
      }

      function rejectPending() {
        if (!pendingInfo) return false;
        takeInteractiveControl();
        const info = pendingInfo;
        const client = BYO_CLIENTS[activeClient];
        const callerName = info.verb === 'save-all' ? 'Shiro' : 'Sora';
        pendingInfo = null;
        if (theater) theater.dataset.beat = '2';
        setStamp('rejected');
        setBeats(2, true);
        if (gateBadgeEl) gateBadgeEl.textContent = t('REJECTED', 'ĐÃ TỪ CHỐI');
        if (approveBtn) approveBtn.hidden = true;
        if (rejectBtn) rejectBtn.hidden = true;
        if (resetBtn) resetBtn.hidden = false;
        setDualReaction('sad', 'DENIED', 'neutral', '200 OK', 'sora');
        renderTranscript([
          ['14:34:01', 'MCP', 'mcp', `${client.id} [${callerName}] -> tools/call ${info.tool} { command: "${info.command}" }`],
          ['14:34:03', 'HANKO', 'hanko', '却下 Rejected by Owner · Request canceled before RCON'],
          ['14:34:03', 'GATE', 'gate', t('World untouched · Logged to audit timeline', 'Thế giới giữ nguyên · Đã ghi nhật ký kiểm toán')]
        ]);
        pushChat(`[Hanko Gate] Rejected /${info.command}`, 'warn');
        if (captionEl) captionEl.textContent = t(
          `* Okay, I won't touch /${info.command}. Your world stayed completely unchanged.`,
          `* Rồi, mình không chạy /${info.command} nữa đâu. Thế giới của bạn vẫn nguyên vẹn.`
        );
        if (statusNoteEl) {
          statusNoteEl.classList.add('is-sealed');
          statusNoteEl.textContent = t(`Rejected /${info.command} · Zero commands reached RCON.`, `Đã từ chối /${info.command} · Không có lệnh nào đi tới RCON.`);
        }
        playChime('sealed');
        return true;
      }

      function resetStage() {
        takeInteractiveControl();
        applyViewport({ scene: 'day', rain: false, tps: '20.0', mspt: '12.4', players: 3, timeLabel: 'TIME: 1000 · DAY' }, true);
        if (chatBox) chatBox.innerHTML = `<div class="world-chat-line">${esc(t('Connected to Boreal Survival (127.0.0.1:25575)', 'Đã nối Boreal Survival (127.0.0.1:25575)'))}</div>`;
        proposeCustomCommand('/time set night', 'night');
      }

      const onBeatSync = (event) => {
        const beat = event.detail?.beat || 2;
        if (beat === 1) setDualReaction('neutral', 'IDLE', 'smug', 'AI EYES', 'shiro');
        else if (beat === 2) setDualReaction('ecstatic', 'WAITING', 'neutral', '200 OK', 'sora');
        else setDualReaction('happy', '200 OK', 'happy', '200 OK', 'sora');
      };

      const onClick = (event) => {
        const clientBtn = event.target.closest('[data-byo-client]');
        if (clientBtn) {
          const nextClient = clientBtn.dataset.byoClient;
          if (BYO_CLIENTS[nextClient]) {
            activeClient = nextClient;
            clientBtns.forEach(b => {
              const on = b.dataset.byoClient === nextClient;
              b.classList.toggle('is-active', on);
              b.setAttribute('aria-pressed', String(on));
            });
            if (clientTag) clientTag.textContent = `MCP JSON-RPC // ${BYO_CLIENTS[nextClient].id}`;
            if (activePreset === 'eyes') runAiEyesPreset();
            else if (activePreset === 'scene') runShowrunnerPreset();
            else if (activePreset === 'revoke') runRevokePreset();
            else if (pendingInfo) proposeCustomCommand('/' + pendingInfo.command, activePreset);
          }
          return;
        }
        const presetBtn = event.target.closest('[data-try-preset]');
        if (presetBtn) {
          const key = presetBtn.dataset.tryPreset;
          if (key === 'eyes') runAiEyesPreset();
          else if (key === 'scene') runShowrunnerPreset();
          else if (key === 'revoke') runRevokePreset();
          else if (key === 'night') proposeCustomCommand('/time set night', 'night');
          else if (key === 'rain') proposeCustomCommand('/weather rain', 'rain');
          else if (key === 'kick') proposeCustomCommand('/kick Griefer01 spamming', 'kick');
          else if (key === 'sealed') proposeCustomCommand('/fill 0 0 0 80 80 80 tnt', 'sealed');
          return;
        }
        if (event.target.closest('[data-deck-approve]')) {
          if (pendingInfo) {
            event.stopPropagation();
            approvePending();
          }
          return;
        }
        if (event.target.closest('[data-deck-reject]')) {
          if (pendingInfo) {
            event.stopPropagation();
            rejectPending();
          }
          return;
        }
        if (event.target.closest('[data-deck-reset]')) {
          event.stopPropagation();
          resetStage();
        }
      };

      const onSubmit = (event) => {
        if (event.target !== form) return;
        event.preventDefault();
        const raw = cmdInput?.value.trim() || '';
        if (!raw) return;
        if (/^\/?(status|tps|logs|ai-eyes)$/i.test(raw)) runAiEyesPreset();
        else if (/^\/?(revoke|401)$/i.test(raw)) runRevokePreset();
        else proposeCustomCommand(raw, '');
        if (cmdInput) cmdInput.value = '';
      };

      section.addEventListener('click', onClick, true);
      section.addEventListener('sune:deck-beat', onBeatSync);
      form?.addEventListener('submit', onSubmit);

      return () => {
        clearInterval(typingTimer);
        clearTimeout(actionbarTimer);
        rain.destroy();
        section.removeEventListener('click', onClick, true);
        section.removeEventListener('sune:deck-beat', onBeatSync);
        form?.removeEventListener('submit', onSubmit);
      };
    }
  };
})();
