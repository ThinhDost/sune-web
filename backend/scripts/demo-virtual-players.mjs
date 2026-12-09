import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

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
    silent: false,
    calm: false
  };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--port' && argv[i + 1]) {
      options.port = Number(argv[++i]);
    } else if (arg === '--players' && argv[i + 1]) {
      options.players = argv[++i].split(',').map(s => s.trim()).filter(Boolean);
    } else if (arg === '--version' && argv[i + 1]) {
      options.version = argv[++i];
    } else if (arg === '--silent') {
      options.silent = true;
    } else if (arg === '--calm') {
      options.calm = true;
    }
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
  if (!/^[A-Za-z0-9_]{3,16}$/.test(name)) {
    throw new Error(`Tên người chơi không hợp lệ (3-16 ký tự chữ/số/_): ${name}`);
  }
}

const serverReplies = [
  'Đã nhận thông báo từ Admin! Mình đứng yên chờ lưu thế giới nhé.',
  'Ok Sune AI, lưu map xong báo tụi mình nha!',
  'Cảm ơn Admin đã báo trước, thế giới đang rất mượt!'
];

const stamp = () => new Date().toLocaleTimeString('vi-VN', { hour12: false });
const activeBots = [];
const timers = new Set();
let shuttingDown = false;
let lastBroadcastReplyAt = 0;

function schedule(fn, ms) {
  const id = setTimeout(() => {
    timers.delete(id);
    if (!shuttingDown) fn();
  }, ms);
  timers.add(id);
  return id;
}

function stopBotMotion(bot) {
  for (const state of ['forward', 'back', 'left', 'right', 'jump', 'sneak']) {
    try { bot.setControlState(state, false); } catch {}
  }
}

function startLifeLoop(bot, index) {
  const step = () => {
    if (shuttingDown || !bot.entity) return;
    stopBotMotion(bot);
    const roll = Math.random();
    const yaw = (Math.random() * Math.PI * 2) - Math.PI;
    const pitch = (Math.random() * 0.5) - 0.25;
    bot.look(yaw, pitch, false).catch(() => {});

    if (!opts.calm && roll < 0.55) {
      bot.setControlState('forward', true);
      if (Math.random() < 0.35) bot.setControlState('jump', true);
      schedule(() => {
        stopBotMotion(bot);
        if (bot.entity && Math.random() < 0.5) {
          try { bot.swingArm('right'); } catch {}
        }
      }, 900 + Math.floor(Math.random() * 900));
    } else if (roll < 0.8) {
      try { bot.swingArm('right'); } catch {}
    } else {
      bot.setControlState('sneak', true);
      schedule(() => stopBotMotion(bot), 600);
    }

    schedule(step, 2600 + (index * 450) + Math.floor(Math.random() * 2200));
  };
  schedule(step, 1500 + index * 700);
}

console.log('============================================================');
console.log('🌍 SUNE DEMO — NGƯỜI CHƠI ẢO TRONG THẾ GIỚI MINECRAFT');
console.log(`🔗 Máy chủ đích : ${opts.host}:${opts.port} (Minecraft ${opts.version})`);
console.log(`👥 Người chơi   : ${opts.players.join(', ')}`);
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
      if (!opts.silent && index === 0) {
        schedule(() => {
          if (!shuttingDown) {
            try { bot.chat('Chào mọi người! Hôm nay thời tiết đẹp để xây dựng quá.'); } catch {}
          }
        }, 1800);
      }
      startLifeLoop(bot, index);
    });

    bot.on('messagestr', (message) => {
      if (index === 0 && message.trim()) {
        console.log(`[${stamp()}] 💬 [Chat trong game] ${message}`);
      }
      // Phản hồi tự nhiên khi Sune Connector thực thi lệnh send_message (Minecraft /say -> [Server] ...)
      if (!opts.silent && /^\[Server\]\s+/i.test(message.trim())) {
        stopBotMotion(bot);
        bot.look(bot.entity?.yaw ?? 0, 0.35, false).catch(() => {});
        const now = Date.now();
        if (index === 0) lastBroadcastReplyAt = now;
        if (index <= 1 && now - lastBroadcastReplyAt < 5000) {
          const reply = serverReplies[(index + Math.floor(now / 1000)) % serverReplies.length];
          schedule(() => {
            if (!shuttingDown) {
              try { bot.chat(reply); } catch {}
            }
          }, 1400 + index * 1300);
        }
      }
    });

    bot.on('kicked', (reason) => {
      console.log(`[${stamp()}] ⚠️ ${username} bị ngắt kết nối:`, typeof reason === 'string' ? reason : JSON.stringify(reason));
    });

    bot.on('error', (err) => {
      console.error(`[${stamp()}] ❌ Lỗi kết nối ${username}: ${err.message}`);
    });
  }, index * 1800);
});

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
