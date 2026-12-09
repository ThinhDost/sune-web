import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { appendFile, mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { createConnection } from 'node:net';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const scriptsDir = dirname(fileURLToPath(import.meta.url));
export const DEFAULT_DEMO_DIR = resolve(scriptsDir, '..', '.local', 'minecraft-demo');

export const WORLD_ACTIONS = ['dawn', 'storm', 'camp', 'challenge', 'cleanup', 'celebrate'];
const SAFE_PLAYER_RE = /^[A-Za-z0-9_]{3,16}$/;
const TAG_RE = /\[sune:(dawn|storm|camp|challenge|cleanup|celebrate):([A-Za-z0-9_]{3,16}|all):([0-9a-f]{8}):([0-9a-f]{12})\]/;

export function isSafePlayerName(name) {
  return typeof name === 'string' && SAFE_PLAYER_RE.test(name);
}

export function stripAccents(input) {
  return String(input || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toLowerCase()
    .trim();
}

export async function loadOrEnsureDemoConfig(demoDir = DEFAULT_DEMO_DIR) {
  const configPath = join(demoDir, 'config.private.json');
  let cfg = {};
  try {
    cfg = JSON.parse(await readFile(configPath, 'utf8'));
  } catch {
    return null;
  }
  if (!cfg.directorSecret || typeof cfg.directorSecret !== 'string' || cfg.directorSecret.length < 32) {
    cfg.directorSecret = randomBytes(32).toString('hex');
    const tmpPath = `${configPath}.${process.pid}.tmp`;
    await writeFile(tmpPath, JSON.stringify(cfg, null, 2) + '\n', 'utf8');
    await rename(tmpPath, configPath);
  }
  return cfg;
}

export function computeActionSig(secret, action, target, nonce) {
  return createHmac('sha256', secret)
    .update(`${action}:${target}:${nonce}`)
    .digest('hex')
    .slice(0, 12);
}

export function buildProposalMessage({ action, target = 'all', secret, customNote = '' }) {
  if (!WORLD_ACTIONS.includes(action)) {
    throw new Error(`Hành động không hợp lệ: ${action}`);
  }
  const safeTarget = isSafePlayerName(target) ? target : 'all';
  const who = safeTarget === 'all' ? 'người chơi' : safeTarget;
  const nonce = randomBytes(4).toString('hex');
  const sig = computeActionSig(secret, action, safeTarget, nonce);
  const tag = `[sune:${action}:${safeTarget}:${nonce}:${sig}]`;

  const templates = {
    dawn: `☀ [Sune AI] Đổi bầu trời sang Bình minh nắng đẹp & Quang mây cho ${who}`,
    storm: `⚡ [Sune AI] Chuyển bầu trời sang Đêm mưa bão sấm sét quanh ${who}`,
    camp: `✦ [Sune AI] Quản gia Linh_Builder chạy tới ${who}, tặng đồ tiếp tế & dựng trạm lửa trại`,
    challenge: `⚔ [Sune AI] Mở Sự kiện Thử thách Sinh tồn (trang bị + đấu trường + Golem hộ vệ) quanh ${who}`,
    cleanup: `✔ [Sune AI] Kết thúc Thử thách, dọn sạch quái, hồi đầy máu & trao thưởng cho ${who}`,
    celebrate: `★ [Sune AI] ${customNote ? customNote.slice(0, 160) : `Bắn pháo hoa & chúc mừng ${who} trong thế giới`}`
  };

  const prefix = templates[action].replace(/[\r\n\t]+/g, ' ').trim();
  const maxPrefix = 295 - tag.length;
  const trimmedPrefix = [...prefix].slice(0, maxPrefix).join('');
  return {
    message: `${trimmedPrefix} ${tag}`,
    nonce,
    action,
    target: safeTarget
  };
}

export function verifyServerBroadcastTag(rawChatLine, secret) {
  if (!secret || typeof rawChatLine !== 'string') return null;
  const trimmed = rawChatLine.trim();
  // Chỉ chấp nhận dòng phát từ RCON /say ([Server] hoặc [Rcon]), tuyệt đối bỏ qua chat <Player> giả mạo
  if (!/^\[(Server|Rcon)\]\s+/i.test(trimmed)) return null;

  const match = TAG_RE.exec(trimmed);
  if (!match) return null;
  const [, action, target, nonce, sig] = match;
  const expected = computeActionSig(secret, action, target, nonce);
  const a = Buffer.from(sig, 'utf8');
  const b = Buffer.from(expected, 'utf8');
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
  return { action, target, nonce };
}

export function classifyPlayerPrompt(rawPrompt) {
  const norm = stripAccents(rawPrompt);

  if (/\b(luu map|luu the gioi|luu du lieu|save world|backup|save)\b/.test(norm)) {
    return {
      kind: 'save_world',
      action: 'save',
      descriptionVi: 'Lưu dữ liệu thế giới an toàn (save_world)'
    };
  }
  if (/\b(don dep|don quai|xoa quai|ket thuc|hoi phuc|hoi mau|cuu minh|cuu voi|dung thu thach|hoa binh|peaceful|cleanup|heal)\b/.test(norm)) {
    return {
      kind: 'world_action',
      action: 'cleanup',
      descriptionVi: 'Kết thúc sự kiện thử thách, dọn quái, hồi phục máu & trao thưởng'
    };
  }
  if (/\b(thu thach|su kien|chien dau|dau truong|quai vat|trieu hoi quai|zombie|combat|arena|challenge|event)\b/.test(norm)) {
    return {
      kind: 'world_action',
      action: 'challenge',
      descriptionVi: 'Mở Sự kiện Thử thách Sinh tồn (cấp giáp + triệu hồi đấu trường & Iron Golem hộ vệ)'
    };
  }
  if (/\b(tiep te|lua trai|cam trai|ho tro|tang do|cho do|trang bi|thap duoc|do an|kiem|linh|quan gia|npc|camp|supply|kit|gift)\b/.test(norm)) {
    return {
      kind: 'world_action',
      action: 'camp',
      descriptionVi: 'Quản gia NPC Linh_Builder chạy tới tặng đồ tiếp tế tận tay & dựng trạm lửa trại'
    };
  }
  if (/\b(binh minh|ban ngay|troi sang|troi nang|nang dep|quang may|tanh mua|het mua|troi toi|toi qua|mua qua|xoa mua|dawn|sunrise|sunny|day|clear)\b/.test(norm)) {
    return {
      kind: 'world_action',
      action: 'dawn',
      descriptionVi: 'Đổi bầu trời sang Bình minh nắng đẹp & dẹp mưa bão'
    };
  }
  if (/\b(mua bao|sam set|sam chop|ban dem|nua dem|troi mua|bong toi|storm|thunder|midnight|night)\b/.test(norm)) {
    return {
      kind: 'world_action',
      action: 'storm',
      descriptionVi: 'Chuyển bầu trời sang Đêm mưa bão sấm sét kịch tính'
    };
  }
  return {
    kind: 'world_action',
    action: 'celebrate',
    customNote: String(rawPrompt || '').trim(),
    descriptionVi: 'Phát thông báo & bắn pháo hoa tương tác quanh người chơi'
  };
}

export async function appendJsonLine(filePath, payload) {
  await mkdir(dirname(filePath), { recursive: true });
  await appendFile(filePath, JSON.stringify(payload) + '\n', 'utf8');
}

function encodeRconPacket(id, type, body) {
  const bodyBuf = Buffer.from(body, 'utf8');
  const length = 4 + 4 + bodyBuf.length + 2;
  const buf = Buffer.alloc(4 + length);
  buf.writeInt32LE(length, 0);
  buf.writeInt32LE(id, 4);
  buf.writeInt32LE(type, 8);
  bodyBuf.copy(buf, 12);
  buf[12 + bodyBuf.length] = 0;
  buf[13 + bodyBuf.length] = 0;
  return buf;
}

export async function runLocalRconCommands({ host = '127.0.0.1', port, password, commands, timeoutMs = 6000 }) {
  if (host !== '127.0.0.1') {
    throw new Error('Local World Director RCON chỉ cho phép kết nối tới 127.0.0.1.');
  }
  if (!commands || commands.length === 0) return [];

  return new Promise((resolvePromise, rejectPromise) => {
    const socket = createConnection({ host, port });
    let buffer = Buffer.alloc(0);
    let finished = false;
    let authenticated = false;
    let cmdIndex = 0;
    const replies = [];

    const done = (err, result) => {
      if (finished) return;
      finished = true;
      clearTimeout(timer);
      socket.destroy();
      if (err) rejectPromise(err);
      else resolvePromise(result);
    };

    const timer = setTimeout(() => done(new Error('RCON local timeout')), timeoutMs);
    socket.on('error', (err) => done(err));
    socket.on('connect', () => {
      socket.write(encodeRconPacket(1, 3, password));
    });

    socket.on('data', (chunk) => {
      buffer = Buffer.concat([buffer, chunk]);
      while (buffer.length >= 4) {
        const len = buffer.readInt32LE(0);
        if (len < 10 || len > 32768) return done(new Error('Invalid RCON frame'));
        if (buffer.length < len + 4) return;
        const frame = buffer.subarray(0, len + 4);
        buffer = buffer.subarray(len + 4);
        const id = frame.readInt32LE(4);
        const type = frame.readInt32LE(8);
        const payload = frame.subarray(12, len + 2).toString('utf8');

        if (!authenticated) {
          if (id === -1) return done(new Error('RCON authentication rejected'));
          if (id === 1 && type === 2) {
            authenticated = true;
            socket.write(encodeRconPacket(10 + cmdIndex, 2, commands[cmdIndex]));
          }
        } else if (id === 10 + cmdIndex) {
          replies.push({ command: commands[cmdIndex], reply: payload });
          cmdIndex += 1;
          if (cmdIndex >= commands.length) {
            return done(null, replies);
          }
          socket.write(encodeRconPacket(10 + cmdIndex, 2, commands[cmdIndex]));
        }
      }
    });
  });
}

export async function sendMinecraftTitle(rconOpts, selector, titleText, titleColor, subtitleText, subColor = 'aqua') {
  const esc = (s) => String(s).replace(/\\/g, '\\\\').replace(/"/g, '\\"');
  const snbtCmds = [
    `title ${selector} times 10 70 20`,
    `title ${selector} subtitle {text:"${esc(subtitleText)}",color:"${esc(subColor)}"}`,
    `title ${selector} title {text:"${esc(titleText)}",color:"${esc(titleColor)}",bold:true}`
  ];
  const res = await runLocalRconCommands({ ...rconOpts, commands: snbtCmds });
  const failed = res.some((r) => /Unknown or incomplete|Invalid chat component|Expected/i.test(r.reply));
  if (failed) {
    await runLocalRconCommands({
      ...rconOpts,
      commands: [
        `title ${selector} times 10 70 20`,
        `title ${selector} subtitle "${esc(subtitleText)}"`,
        `title ${selector} title "${esc(titleText)}"`
      ]
    });
  }
}
