import { randomUUID } from 'node:crypto';
import { open, stat } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import {
  DEFAULT_DEMO_DIR,
  appendJsonLine,
  executeCustomCommandsOnRcon,
  isSafePlayerName,
  loadOrEnsureDemoConfig,
  markNonceExecuted,
  runLocalRconCommands,
  sendMinecraftTitle,
  stripAccents,
  verifyServerBroadcastTag
} from './demo-world-shared.mjs';

const scriptsDir = dirname(fileURLToPath(import.meta.url));
const backendRoot = resolve(scriptsDir, '..');
const botPkgPath = join(backendRoot, '.local', 'demo-bots', 'package.json');

let mineflayer;
try {
  const requireFromBots = createRequire(botPkgPath);
  mineflayer = requireFromBots('mineflayer');
} catch {
  console.error('Chưa cài đặt thư viện bot trong backend/.local/demo-bots. Hãy chạy script Start-Demo-Players.ps1.');
  process.exit(1);
}

function parseArgs(argv) {
  const options = {
    host: '127.0.0.1',
    port: 25565,
    version: '1.21.11',
    players: ['Linh_Builder', 'Minh_Explorer', 'RedstoneFox'],
    demoDir: DEFAULT_DEMO_DIR,
    silent: false,
    calm: false
  };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--port' && argv[i + 1]) options.port = Number(argv[++i]);
    else if (arg === '--players' && argv[i + 1]) options.players = argv[++i].split(',').map((s) => s.trim()).filter(Boolean);
    else if (arg === '--version' && argv[i + 1]) options.version = argv[++i];
    else if (arg === '--demo-dir' && argv[i + 1]) options.demoDir = resolve(argv[++i]);
    else if (arg === '--silent') options.silent = true;
    else if (arg === '--calm') options.calm = true;
  }
  return options;
}

const opts = parseArgs(process.argv.slice(2));
if (opts.host !== '127.0.0.1') {
  throw new Error('Người chơi ảo demo chỉ được phép kết nối vào máy chủ loopback 127.0.0.1.');
}
if (!Number.isInteger(opts.port) || opts.port < 1024 || opts.port > 65535) {
  throw new Error('Cổng máy chủ Minecraft không hợp lệ.');
}
for (const name of opts.players) {
  if (!isSafePlayerName(name)) {
    throw new Error(`Tên người chơi không hợp lệ (3-16 ký tự chữ/số/_): ${name}`);
  }
}

const botNameSet = new Set(opts.players.map((n) => n.toLowerCase()));
const requestsFile = join(opts.demoDir, 'player-requests.jsonl');
const agentEventsFile = join(opts.demoDir, 'agent-events.jsonl');

const plainServerReplies = [
  'Đã nhận thông báo từ Admin! Mình đứng yên chờ lưu thế giới nhé.',
  'Ok Sune AI, thế giới đang hoạt động rất mượt!',
  'Cảm ơn Admin đã phê duyệt thông báo trên Sune!'
];

const stamp = () => new Date().toLocaleTimeString('vi-VN', { hour12: false });
const activeBots = [];
const timers = new Set();
const executedNonces = new Set();
const welcomedHumans = new Set();
const botBusyUntil = new Map();

let shuttingDown = false;
let lastBroadcastReplyAt = 0;
let lastHumanPlayer = null;
let demoConfig = await loadOrEnsureDemoConfig(opts.demoDir);

function getRconOpts() {
  if (!demoConfig?.rconPassword || !demoConfig?.rconPort) return null;
  return {
    host: '127.0.0.1',
    port: Number(demoConfig.rconPort),
    password: String(demoConfig.rconPassword)
  };
}

async function refreshDemoConfig() {
  const latest = await loadOrEnsureDemoConfig(opts.demoDir);
  if (latest) demoConfig = latest;
  return demoConfig;
}

function schedule(fn, ms) {
  const id = setTimeout(() => {
    timers.delete(id);
    if (!shuttingDown) fn();
  }, ms);
  timers.add(id);
  return id;
}

function stopBotMotion(bot) {
  for (const state of ['forward', 'back', 'left', 'right', 'jump', 'sneak', 'sprint']) {
    try { bot.setControlState(state, false); } catch {}
  }
}

function isBotBusy(bot) {
  return (botBusyUntil.get(bot.username) || 0) > Date.now();
}

function setBotBusy(bot, durationMs) {
  botBusyUntil.set(bot.username, Date.now() + durationMs);
  stopBotMotion(bot);
}

function findHumanInBot(bot) {
  if (lastHumanPlayer && isSafePlayerName(lastHumanPlayer) && bot.players?.[lastHumanPlayer]) {
    return lastHumanPlayer;
  }
  for (const name of Object.keys(bot.players || {})) {
    if (!botNameSet.has(name.toLowerCase()) && isSafePlayerName(name)) {
      lastHumanPlayer = name;
      return name;
    }
  }
  return lastHumanPlayer;
}

async function lookAtHuman(bot, humanName) {
  const targetEntity = bot.players?.[humanName]?.entity;
  if (!targetEntity || !bot.entity) return false;
  try {
    await bot.lookAt(targetEntity.position.offset(0, 1.6, 0), true);
    return true;
  } catch {
    return false;
  }
}

function startLifeLoop(bot, index) {
  const step = async () => {
    if (shuttingDown || !bot.entity) return;
    if (!isBotBusy(bot)) {
      stopBotMotion(bot);
      const human = findHumanInBot(bot);
      const humanEntity = human ? bot.players?.[human]?.entity : null;
      const roll = Math.random();

      if (humanEntity && bot.entity.position.distanceTo(humanEntity.position) <= 14 && Math.random() < 0.55) {
        await lookAtHuman(bot, human);
        if (Math.random() < 0.45) {
          try { bot.swingArm('right'); } catch {}
        }
      } else {
        const yaw = (Math.random() * Math.PI * 2) - Math.PI;
        const pitch = (Math.random() * 0.45) - 0.2;
        bot.look(yaw, pitch, false).catch(() => {});
      }

      if (!opts.calm && roll < 0.48) {
        const dist = humanEntity ? bot.entity.position.distanceTo(humanEntity.position) : 0;
        // Nếu người chơi thật đang ở gần, di chuyển nhẹ quanh khu vực đó thay vì đi quá xa
        if (!humanEntity || dist > 5) {
          bot.setControlState('forward', true);
          if (Math.random() < 0.3) bot.setControlState('jump', true);
        } else if (Math.random() < 0.3) {
          bot.setControlState('jump', true);
        }
        schedule(() => {
          if (!isBotBusy(bot)) {
            stopBotMotion(bot);
            if (bot.entity && Math.random() < 0.5) {
              try { bot.swingArm('right'); } catch {}
            }
          }
        }, 750 + Math.floor(Math.random() * 750));
      } else if (roll < 0.78) {
        try { bot.swingArm('right'); } catch {}
      } else {
        bot.setControlState('sneak', true);
        schedule(() => {
          if (!isBotBusy(bot)) stopBotMotion(bot);
        }, 550);
      }
    }
    schedule(step, 2600 + (index * 450) + Math.floor(Math.random() * 2000));
  };
  schedule(step, 1500 + index * 700);
}

async function gatherCompanionsNearHuman(humanName, greet = false) {
  await refreshDemoConfig();
  const rcon = getRconOpts();
  if (!rcon || !isSafePlayerName(humanName)) return;

  const offsets = ['~4 ~ ~3', '~-4 ~ ~3', '~3 ~ ~-4'];
  const cmds = [];
  opts.players.forEach((botName, idx) => {
    const off = offsets[idx % offsets.length];
    cmds.push(`execute at ${humanName} run tp ${botName} ${off}`);
  });
  try {
    await runLocalRconCommands({ ...rcon, commands: cmds });
  } catch {}

  const leader = activeBots[0];
  if (leader?.entity) {
    await delay(300);
    await lookAtHuman(leader, humanName);
    try { leader.swingArm('right'); } catch {}
    if (greet && !opts.silent) {
      try {
        leader.chat(`Chào ${humanName}! Gõ !ai <yêu cầu> trong chat (VD: !ai bình minh, !ai tiếp tế lửa trại, !ai mở thử thách) để Sune AI tác động thế giới nhé!`);
      } catch {}
      schedule(() => {
        if (!shuttingDown) {
          try {
            leader.chat('Mẹo quay video: Gõ !scene storm để dựng cảnh đêm mưa bão trước, rồi gõ !ai trời mưa tối quá bật bình minh giúp mình!');
          } catch {}
        }
      }, 1600);
    }
  }
}

async function handleSceneStaging(humanName, sceneArg) {
  await refreshDemoConfig();
  const rcon = getRconOpts();
  const leader = activeBots[0];
  if (!rcon) return;

  const norm = stripAccents(sceneArg);
  if (norm.includes('storm') || norm.includes('mua') || norm.includes('bao')) {
    await runLocalRconCommands({
      ...rcon,
      commands: ['time set 18000', 'weather thunder 900']
    });
    console.log(`[${stamp()}] 🎬 Đã dựng cảnh Đêm Mưa Bão theo lệnh !scene của ${humanName}.`);
    if (leader && !opts.silent) {
      try { leader.chat(`Đã dựng cảnh Đêm Mưa Bão! Giờ ${humanName} hãy gõ !ai trời mưa bão tối quá, đổi sang bình minh giúp mình nhé!`); } catch {}
    }
  } else if (norm.includes('night') || norm.includes('dem') || norm.includes('toi')) {
    await runLocalRconCommands({
      ...rcon,
      commands: ['time set 18000', 'weather clear 900']
    });
    if (leader && !opts.silent) {
      try { leader.chat(`Đã chuyển sang cảnh Ban Đêm để quay demo!`); } catch {}
    }
  } else if (norm.includes('here') || norm.includes('gather') || norm.includes('tap hop')) {
    await gatherCompanionsNearHuman(humanName, false);
    if (leader && !opts.silent) {
      try { leader.chat(`Cả nhóm người chơi ảo đã tập hợp quanh ${humanName}!`); } catch {}
    }
  } else {
    await runLocalRconCommands({
      ...rcon,
      commands: ['difficulty peaceful', 'time set 1000', 'weather clear 1200']
    });
    if (leader && !opts.silent) {
      try { leader.chat('Đã đưa cảnh nền về Ban Ngày Quang Đãng!'); } catch {}
    }
  }
}

async function executeApprovedWorldAction(verified) {
  const { kind, action, commands, target } = verified;
  await refreshDemoConfig();
  const rcon = getRconOpts();
  const leader = activeBots[0];
  if (!rcon) {
    console.warn(`[${stamp()}] ⚠️ Không đọc được cấu hình RCON trong config.private.json để thực thi hiệu ứng 3D.`);
    return;
  }

  const humanTarget =
    target !== 'all' && isSafePlayerName(target)
      ? target
      : (findHumanInBot(leader || {}) || opts.players[0]);
  const atSelector = isSafePlayerName(humanTarget) ? humanTarget : '@a';

  if (kind === 'rcon_command' && Array.isArray(commands) && commands.length) {
    console.log(`[${stamp()}] ⚙️ [World Director] Sune đã xác nhận phê duyệt! Đang thực thi lệnh Minecraft cho ${humanTarget}: /${commands.join(' ; /')}`);
    const results = await executeCustomCommandsOnRcon(rcon, commands, humanTarget);
    for (const r of results) {
      console.log(`[${stamp()}]    ↳ /${r.command} => ${r.reply || '(OK)'}`);
    }
    if (leader?.entity) {
      lookAtHuman(leader, humanTarget).catch(() => {});
      try { leader.swingArm('right'); } catch {}
    }
    return;
  }

  console.log(`[${stamp()}] ✨ [World Director] Sune đã xác nhận Admin phê duyệt! Đang thực thi hiệu ứng 3D "${action}" quanh ${humanTarget}...`);

  if (action === 'dawn') {
    await runLocalRconCommands({
      ...rcon,
      commands: [
        'weather clear 1800',
        'time set 1000',
        `execute at ${atSelector} run playsound minecraft:ui.toast.challenge_complete master @a ~ ~ ~ 0.9 1.05`,
        `execute at ${atSelector} run particle minecraft:happy_villager ~ ~1.3 ~ 2.5 1.2 2.5 0.1 60 force`,
        `execute at ${atSelector} run summon minecraft:firework_rocket ~2 ~1 ~2 {LifeTime:22}`
      ]
    });
    await sendMinecraftTitle(rcon, '@a', '☀ BÌNH MINH ĐÃ LÊN', 'gold', 'Sune AI thực thi sau khi Admin phê duyệt', 'aqua');
    for (const bot of activeBots) {
      if (bot.entity) {
        lookAtHuman(bot, humanTarget).catch(() => {});
        bot.setControlState('jump', true);
        schedule(() => stopBotMotion(bot), 600);
      }
    }
    if (leader && !opts.silent) {
      schedule(() => {
        try { leader.chat(`Tuyệt vời! Bầu trời đã hửng nắng bình minh đúng như ${humanTarget} yêu cầu!`); } catch {}
      }, 900);
    }
    return;
  }

  if (action === 'night') {
    await runLocalRconCommands({
      ...rcon,
      commands: [
        'weather clear 1800',
        'time set 18000',
        `execute at ${atSelector} run playsound minecraft:block.amethyst_block.chime master @a ~ ~ ~ 1.0 1.0`,
        `execute at ${atSelector} run particle minecraft:end_rod ~ ~1.6 ~ 2.5 1.2 2.5 0.04 55 force`
      ]
    });
    await sendMinecraftTitle(rcon, '@a', '🌙 MÀN ĐÊM BUÔNG XUỐNG', 'aqua', 'Sune AI đã chuyển sang bầu trời đêm theo lệnh được duyệt', 'gray');
    if (leader && !opts.silent) {
      schedule(() => {
        try { leader.chat(`Đã chuyển sang bầu trời đêm đầy sao theo yêu cầu của ${humanTarget}!`); } catch {}
      }, 900);
    }
    return;
  }

  if (action === 'storm') {
    await runLocalRconCommands({
      ...rcon,
      commands: [
        'time set 18000',
        'weather thunder 900',
        `execute at ${atSelector} run summon minecraft:lightning_bolt ~9 ~ ~9`,
        `execute at ${atSelector} run particle minecraft:cloud ~ ~1.5 ~ 3 1.5 3 0.05 50 force`
      ]
    });
    await sendMinecraftTitle(rcon, '@a', '⚡ ĐÊM MƯA BÃO KÉO ĐẾN', 'aqua', 'Sune AI đã chuyển thời tiết theo lệnh được duyệt', 'gray');
    if (leader && !opts.silent) {
      schedule(() => {
        try { leader.chat('Trời nổi sấm chớp rồi! Khi nào muốn trời sáng lại, hãy gọi !ai bình minh nhé!'); } catch {}
      }, 900);
    }
    return;
  }

  if (action === 'camp') {
    if (leader?.entity) setBotBusy(leader, 12000);
    // Đưa Quản gia Linh_Builder tới gần trước mặt người chơi để nhìn thấy cảnh chạy lại & ném vật phẩm tận tay
    await runLocalRconCommands({
      ...rcon,
      commands: [
        `execute at ${atSelector} run tp ${opts.players[0]} ~4 ~ ~2`,
        ...(opts.players[1] ? [`execute at ${atSelector} run tp ${opts.players[1]} ~-3 ~ ~3`] : []),
        `clear ${opts.players[0]}`,
        `give ${opts.players[0]} minecraft:diamond_sword 1`,
        `give ${opts.players[0]} minecraft:shield 1`,
        `give ${opts.players[0]} minecraft:golden_apple 4`,
        `give ${opts.players[0]} minecraft:cooked_beef 16`,
        `give ${opts.players[0]} minecraft:torch 32`
      ]
    });

    await sendMinecraftTitle(rcon, '@a', '✦ TIẾP TẾ & DỰNG TRẠI', 'green', `Quản gia ${opts.players[0]} đang chạy tới hỗ trợ ${humanTarget}`, 'yellow');

    if (leader?.entity) {
      await delay(300);
      await lookAtHuman(leader, humanTarget);
      leader.setControlState('forward', true);
      await delay(850);
      stopBotMotion(leader);
      leader.setControlState('sneak', true);
      try { leader.swingArm('right'); } catch {}
      await delay(350);
      stopBotMotion(leader);

      // Dựng trạm lửa trại ấm áp + bàn chế tạo + thùng tiếp tế + đèn lồng ngay cạnh người chơi
      await runLocalRconCommands({
        ...rcon,
        commands: [
          `execute at ${atSelector} run setblock ~3 ~ ~2 minecraft:campfire[lit=true]`,
          `execute at ${atSelector} run setblock ~4 ~ ~2 minecraft:crafting_table`,
          `execute at ${atSelector} run setblock ~2 ~ ~2 minecraft:barrel`,
          `execute at ${atSelector} run setblock ~2 ~1 ~2 minecraft:lantern`,
          `execute at ${atSelector} run setblock ~-3 ~ ~2 minecraft:torch`,
          `execute at ${atSelector} run setblock ~3 ~ ~-3 minecraft:torch`,
          `execute at ${atSelector} run effect give ${atSelector} minecraft:regeneration 25 0 true`,
          `execute at ${atSelector} run playsound minecraft:entity.player.levelup master @a ~ ~ ~ 0.85 1.2`,
          `execute at ${atSelector} run particle minecraft:happy_villager ~2 ~1 ~2 2 1 2 0.1 45 force`
        ]
      });

      // Linh_Builder cầm từng món đồ trên tay 3D và ném trực tiếp về phía người chơi
      await delay(400);
      const itemsToToss = [...(leader.inventory?.items?.() || [])];
      let tossedCount = 0;
      for (const item of itemsToToss) {
        if (shuttingDown) break;
        try {
          await lookAtHuman(leader, humanTarget);
          await leader.equip(item, 'hand');
          await delay(180);
          leader.swingArm('right');
          await leader.tossStack(item);
          tossedCount += 1;
          await delay(320);
        } catch {}
      }
      // Dự phòng nếu khoảng cách xa hoặc chunk chưa kịp đồng bộ túi đồ bot
      if (tossedCount === 0 && isSafePlayerName(humanTarget)) {
        await runLocalRconCommands({
          ...rcon,
          commands: [
            `give ${humanTarget} minecraft:diamond_sword 1`,
            `give ${humanTarget} minecraft:shield 1`,
            `give ${humanTarget} minecraft:golden_apple 4`,
            `give ${humanTarget} minecraft:cooked_beef 16`,
            `give ${humanTarget} minecraft:torch 32`
          ]
        });
      }
      if (!opts.silent) {
        try {
          leader.chat(`Mình đã dựng trạm lửa trại và ném trang bị tiếp tế tận tay cho ${humanTarget} rồi nhé!`);
        } catch {}
      }
      botBusyUntil.delete(leader.username);
    }
    return;
  }

  if (action === 'challenge') {
    await runLocalRconCommands({
      ...rcon,
      commands: [
        'difficulty easy',
        'time set 13000',
        'weather clear 900',
        ...(isSafePlayerName(humanTarget)
          ? [
              `effect give ${humanTarget} minecraft:resistance 180 1 true`,
              `effect give ${humanTarget} minecraft:regeneration 60 0 true`,
              `effect give ${humanTarget} minecraft:strength 180 0 true`,
              `give ${humanTarget} minecraft:iron_sword 1`,
              `give ${humanTarget} minecraft:shield 1`,
              `give ${humanTarget} minecraft:golden_apple 3`
            ]
          : []),
        // 4 cột đèn linh hồn xanh đánh dấu đấu trường quanh người chơi
        `execute at ${atSelector} run setblock ~6 ~ ~6 minecraft:oak_fence`,
        `execute at ${atSelector} run setblock ~6 ~1 ~6 minecraft:soul_lantern`,
        `execute at ${atSelector} run setblock ~-6 ~ ~6 minecraft:oak_fence`,
        `execute at ${atSelector} run setblock ~-6 ~1 ~6 minecraft:soul_lantern`,
        `execute at ${atSelector} run setblock ~6 ~ ~-6 minecraft:oak_fence`,
        `execute at ${atSelector} run setblock ~6 ~1 ~-6 minecraft:soul_lantern`,
        `execute at ${atSelector} run setblock ~-6 ~ ~-6 minecraft:oak_fence`,
        `execute at ${atSelector} run setblock ~-6 ~1 ~-6 minecraft:soul_lantern`,
        // Triệu hồi 4 quái đấu trường có viền phát sáng + 1 Iron Golem hộ vệ sát cánh cùng người chơi
        `execute at ${atSelector} run summon minecraft:zombie ~6 ~ ~2 {Tags:["sune_event_mob"]}`,
        `execute at ${atSelector} run summon minecraft:zombie ~-6 ~ ~2 {Tags:["sune_event_mob"]}`,
        `execute at ${atSelector} run summon minecraft:zombie ~2 ~ ~6 {Tags:["sune_event_mob"]}`,
        `execute at ${atSelector} run summon minecraft:zombie ~2 ~ ~-6 {Tags:["sune_event_mob"]}`,
        'item replace entity @e[tag=sune_event_mob] armor.head with minecraft:chainmail_helmet',
        'effect give @e[tag=sune_event_mob] minecraft:glowing 180 0 true',
        `execute at ${atSelector} run summon minecraft:iron_golem ~-3 ~ ~2 {Tags:["sune_event_ally"],PlayerCreated:1b}`,
        `execute at ${atSelector} run playsound minecraft:event.raid.horn master @a ~ ~ ~ 0.9 1.0`,
        `execute at ${atSelector} run particle minecraft:soul_fire_flame ~ ~1 ~ 4 1 4 0.05 70 force`
      ]
    });
    await sendMinecraftTitle(rcon, '@a', '⚔ SỰ KIỆN THỬ THÁCH SUNE', 'red', 'Iron Golem đang hộ vệ bạn! Gõ !ai dọn quái để kết thúc', 'gold');
    if (leader && !opts.silent) {
      try {
        leader.chat(`Thử thách bắt đầu! Mình và Iron Golem sẽ yểm trợ ${humanTarget} — khi xong hãy gõ !ai dọn dẹp và hồi phục nhé!`);
      } catch {}
    }
    return;
  }

  if (action === 'cleanup') {
    await runLocalRconCommands({
      ...rcon,
      commands: [
        'tp @e[tag=sune_event_mob] ~ -128 ~',
        'kill @e[tag=sune_event_mob]',
        'tp @e[tag=sune_event_ally] ~ -128 ~',
        'kill @e[tag=sune_event_ally]',
        'difficulty peaceful',
        'weather clear 1800',
        'time set 1000',
        ...(isSafePlayerName(humanTarget)
          ? [
              `effect give ${humanTarget} minecraft:instant_health 1 2 true`,
              `effect give ${humanTarget} minecraft:saturation 5 5 true`,
              `give ${humanTarget} minecraft:diamond 3`
            ]
          : []),
        `execute at ${atSelector} run particle minecraft:totem_of_undying ~ ~1.3 ~ 1.5 1.2 1.5 0.2 80 force`,
        `execute at ${atSelector} run summon minecraft:firework_rocket ~2 ~1 ~2 {LifeTime:20}`,
        `execute at ${atSelector} run summon minecraft:firework_rocket ~-2 ~1 ~2 {LifeTime:24}`,
        `execute at ${atSelector} run playsound minecraft:ui.toast.challenge_complete master @a ~ ~ ~ 1 1.1`
      ]
    });
    await sendMinecraftTitle(rcon, '@a', '✔ ĐÃ DỌN SẠCH & HỒI PHỤC', 'green', 'Thế giới trở lại an toàn — Thưởng 3 Kim cương!', 'aqua');
    if (leader && !opts.silent) {
      try {
        leader.chat(`Đã dọn sạch quái thử thách, hồi đầy máu và tặng 3 Kim cương chiến thắng cho ${humanTarget}!`);
      } catch {}
    }
    return;
  }

  // celebrate (mặc định)
  await runLocalRconCommands({
    ...rcon,
    commands: [
      `execute at ${atSelector} run summon minecraft:firework_rocket ~2 ~1 ~2 {LifeTime:20}`,
      `execute at ${atSelector} run summon minecraft:firework_rocket ~-2 ~1 ~-2 {LifeTime:24}`,
      `execute at ${atSelector} run particle minecraft:totem_of_undying ~ ~1.3 ~ 1.2 1 1.2 0.15 55 force`,
      `execute at ${atSelector} run playsound minecraft:entity.player.levelup master @a ~ ~ ~ 0.9 1.15`
    ]
  });
  await sendMinecraftTitle(rcon, '@a', '★ SUNE AI THÔNG BÁO', 'gold', 'Thao tác đã được Admin phê duyệt trên Sune', 'aqua');
}

async function startAgentEventWatcher() {
  let offset = 0;
  try {
    const st = await stat(agentEventsFile);
    offset = st.size;
  } catch {
    offset = 0;
  }
  let remainder = '';

  const poll = async () => {
    if (shuttingDown) return;
    try {
      const st = await stat(agentEventsFile);
      if (st.size < offset) {
        offset = 0;
        remainder = '';
      }
      if (st.size > offset) {
        const fh = await open(agentEventsFile, 'r');
        try {
          const len = st.size - offset;
          const buf = Buffer.alloc(len);
          await fh.read(buf, 0, len, offset);
          offset = st.size;
          const lines = (remainder + buf.toString('utf8')).split(/\r?\n/);
          remainder = lines.pop() || '';
          const leader = activeBots[0];
          for (const line of lines) {
            if (!line.trim()) continue;
            let ev;
            try { ev = JSON.parse(line); } catch { continue; }
            if (!leader?.entity || opts.silent) continue;
            if (ev.type === 'proposal_created') {
              try {
                leader.chat(`✔ Sune AI đã tạo yêu cầu chờ duyệt (${ev.summary || ev.action})! Hãy mở trang Quyền truy cập trên Sune để bấm Duyệt.`);
              } catch {}
            } else if (ev.type === 'proposal_rejected') {
              try {
                leader.chat('✖ Admin đã TỪ CHỐI yêu cầu trên Sune Dashboard. Thế giới được giữ nguyên an toàn!');
              } catch {}
            } else if (ev.type === 'agent_revoked_401') {
              try {
                leader.chat('✖ BỊ CHẶN TỨC THÌ (401 Unauthorized)! Admin đã Thu hồi quyền trên Sune nên AI không thể tác động vào thế giới!');
              } catch {}
            } else if (ev.type === 'agent_error' && ev.message) {
              try {
                leader.chat(`⚠ Sune AI báo lỗi: ${String(ev.message).slice(0, 140)}`);
              } catch {}
            }
          }
        } finally {
          await fh.close();
        }
      }
    } catch {}
    schedule(poll, 700);
  };
  schedule(poll, 700);
}

console.log('============================================================');
console.log('🌍 SUNE DEMO — NGƯỜI CHƠI ẢO & WORLD DIRECTOR TRONG MINECRAFT');
console.log(`🔗 Máy chủ đích : ${opts.host}:${opts.port} (Minecraft ${opts.version})`);
console.log(`👥 Người chơi ảo: ${opts.players.join(', ')}`);
console.log('🎮 Bạn có thể mở Minecraft Launcher (1.21.11) -> Multiplayer -> 127.0.0.1:' + opts.port);
console.log('💬 Gõ trực tiếp trong game: !ai <yêu cầu> (hoặc !scene storm để dựng cảnh)');
console.log('💡 Nhấn Ctrl+C để đưa toàn bộ người chơi ảo rời thế giới.');
console.log('============================================================');

opts.players.forEach((username, index) => {
  schedule(() => {
    console.log(`[${stamp()}] ⏳ Đang kết nối ${username} vào thế giới...`);
    const bot = mineflayer.createBot({
      host: opts.host,
      port: opts.port,
      username,
      version: opts.version,
      auth: 'offline',
      hideErrors: true
    });
    activeBots.push(bot);

    bot.once('spawn', () => {
      const pos = bot.entity?.position;
      const coords = pos ? `(${pos.x.toFixed(1)}, ${pos.y.toFixed(1)}, ${pos.z.toFixed(1)})` : '';
      console.log(`[${stamp()}] ✅ ${username} đã vào thế giới Minecraft! Vị trí: ${coords}`);
      startLifeLoop(bot, index);

      if (index === 0) {
        const existingHuman = findHumanInBot(bot);
        if (existingHuman && !welcomedHumans.has(existingHuman)) {
          welcomedHumans.add(existingHuman);
          schedule(() => {
            gatherCompanionsNearHuman(existingHuman, true).catch(() => {});
          }, 2200);
        }
      }
    });

    if (index === 0) {
      bot.on('playerJoined', (player) => {
        const joinedName = player?.username;
        if (!joinedName || botNameSet.has(joinedName.toLowerCase()) || !isSafePlayerName(joinedName)) return;
        lastHumanPlayer = joinedName;
        if (!welcomedHumans.has(joinedName)) {
          welcomedHumans.add(joinedName);
          console.log(`[${stamp()}] 🎮 Người chơi thật "${joinedName}" vừa vào thế giới! Đang đưa nhóm NPC tới chào đón...`);
          schedule(() => {
            gatherCompanionsNearHuman(joinedName, true).catch(() => {});
          }, 2400);
        }
      });

      bot.on('chat', async (speaker, message) => {
        if (!speaker || botNameSet.has(speaker.toLowerCase()) || !isSafePlayerName(speaker)) return;
        lastHumanPlayer = speaker;
        const trimmed = String(message || '').trim();

        const sceneMatch = /^!scene(?:\s+(.*))?$/i.exec(trimmed);
        if (sceneMatch) {
          handleSceneStaging(speaker, sceneMatch[1] || 'storm').catch((err) => {
            console.error(`[${stamp()}] ⚠️ Lỗi dựng cảnh !scene: ${err.message}`);
          });
          return;
        }

        const aiMatch = /^!ai(?:\s+(.*))?$/i.exec(trimmed);
        if (aiMatch) {
          const prompt = (aiMatch[1] || '').trim() || 'hỗ trợ thế giới';
          console.log(`[${stamp()}] 📨 [${speaker} -> Sune AI] Yêu cầu từ trong game: "${prompt}"`);
          lookAtHuman(bot, speaker).catch(() => {});
          try { bot.swingArm('right'); } catch {}
          await appendJsonLine(requestsFile, {
            id: randomUUID(),
            ts: Date.now(),
            player: speaker,
            prompt
          });
        }
      });
    }

    bot.on('messagestr', async (message) => {
      const text = String(message || '').trim();
      if (!text) return;

      if (index === 0) {
        console.log(`[${stamp()}] 💬 [Chat trong game] ${text}`);
        await refreshDemoConfig();
        const verified = await verifyServerBroadcastTag(text, demoConfig?.directorSecret, opts.demoDir);
        if (verified && !executedNonces.has(verified.nonce)) {
          executedNonces.add(verified.nonce);
          await markNonceExecuted(opts.demoDir, verified.nonce, 'director').catch(() => {});
          executeApprovedWorldAction(verified).catch((err) => {
            console.error(`[${stamp()}] ❌ Lỗi thực thi (${verified.action || 'cmd'}): ${err.message}`);
          });
          return;
        }
      }

      // Phản hồi tự nhiên cho các tin nhắn broadcast thông thường (không gắn thẻ hành động 3D hoặc lệnh /cmd)
      if (!opts.silent && /^\[(Server|Rcon)\]\s+(?!\/|\[cmd\])/i.test(text) && !/\[sune:[a-z]+:/.test(text)) {
        stopBotMotion(bot);
        bot.look(bot.entity?.yaw ?? 0, 0.35, false).catch(() => {});
        const now = Date.now();
        if (index === 0) lastBroadcastReplyAt = now;
        if (index <= 1 && now - lastBroadcastReplyAt < 5000) {
          const reply = plainServerReplies[(index + Math.floor(now / 1000)) % plainServerReplies.length];
          schedule(() => {
            if (!shuttingDown) {
              try { bot.chat(reply); } catch {}
            }
          }, 1300 + index * 1200);
        }
      }
    });

    bot.on('kicked', (reason) => {
      console.log(`[${stamp()}] ⚠️ ${username} bị ngắt kết nối:`, typeof reason === 'string' ? reason : JSON.stringify(reason));
    });

    bot.on('error', (err) => {
      console.error(`[${stamp()}] ❌ Lỗi kết nối ${username}: ${err.message}`);
    });
  }, index * 1600);
});

startAgentEventWatcher().catch(() => {});

function shutdown() {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log(`\n[${stamp()}] 👋 Đang đưa các người chơi ảo rời thế giới...`);
  for (const id of timers) clearTimeout(id);
  timers.clear();
  for (const bot of activeBots) {
    try {
      stopBotMotion(bot);
      bot.quit('Tạm biệt thế giới!');
    } catch {}
  }
  setTimeout(() => process.exit(0), 600);
}

process.once('SIGINT', shutdown);
process.once('SIGTERM', shutdown);
