import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { appendFile, mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { createConnection } from 'node:net';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const scriptsDir = dirname(fileURLToPath(import.meta.url));
export const DEFAULT_DEMO_DIR = resolve(scriptsDir, '..', '.local', 'minecraft-demo');

export const WORLD_ACTIONS = ['dawn', 'night', 'storm', 'camp', 'challenge', 'cleanup', 'celebrate'];
const SAFE_PLAYER_RE = /^[A-Za-z0-9_]{3,16}$/;
const ACTION_TAG_RE = /\[sune:(dawn|night|storm|camp|challenge|cleanup|celebrate):([A-Za-z0-9_]{3,16}|all):([0-9a-f]{8}):([0-9a-f]{12})\]/;
const CMD_TAG_RE = /\[sune:cmd:([A-Za-z0-9_-]{1,180}):([A-Za-z0-9_]{3,16}|all):([0-9a-f]{8}):([0-9a-f]{12})\]/;

const BLOCKED_SERVER_CMDS_RE = /^(stop|restart|ban-ip|save-off)\b/i;
const DIRECT_MC_VERBS_RE = /^(op|deop|gamemode|gamerule|give|clear|tp|teleport|time|weather|summon|kill|fill|setblock|clone|effect|enchant|xp|experience|difficulty|spawnpoint|setworldspawn|worldborder|particle|playsound|title|scoreboard|team|tag|attribute|ride|damage|place|locate|seed|execute|tellraw|say|msg|whitelist|kick|ban|pardon|spreadplayers|loot|item|data|function|schedule)\b/i;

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

export function computeCmdSig(secret, encodedPayload, target, nonce) {
  return createHmac('sha256', secret)
    .update(`cmd:${encodedPayload}:${target}:${nonce}`)
    .digest('hex')
    .slice(0, 12);
}

export function sanitizeMinecraftCommand(rawCmd) {
  const cleaned = String(rawCmd || '')
    .replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029]+/g, ' ')
    .trim()
    .replace(/^\/+/, '')
    .trim();
  if (!cleaned) return null;
  if (BLOCKED_SERVER_CMDS_RE.test(cleaned)) {
    throw new Error(`Lệnh "${cleaned.split(/\s+/)[0]}" bị khóa an toàn để tránh làm tắt tiến trình Minecraft Server khi đang demo.`);
  }
  return cleaned;
}

export function prepareCommandsForTarget(commands, target = 'all') {
  const hasPlayer = isSafePlayerName(target);
  const out = [];
  for (const raw of commands || []) {
    let cmd = sanitizeMinecraftCommand(raw);
    if (!cmd) continue;
    if (hasPlayer) {
      cmd = cmd.replace(/\{player\}/gi, target);
      if (/^(op|deop)$/i.test(cmd)) {
        cmd = `${cmd} ${target}`;
      } else if (/^gamemode\s+(survival|creative|adventure|spectator)$/i.test(cmd)) {
        cmd = `${cmd} ${target}`;
      } else if (!/^execute\b/i.test(cmd) && !/^(op|deop|whitelist|ban|pardon|kick|save-all|difficulty|gamerule|seed|list)\b/i.test(cmd)) {
        if (/(^|\s)(@s|@p)(\s|$)|[~^]/.test(cmd)) {
          cmd = `execute as ${target} at ${target} run ${cmd}`;
        }
      }
    }
    out.push(cmd);
  }
  return out;
}

async function storePendingCommandBatch(demoDir, nonce, commands) {
  await mkdir(demoDir, { recursive: true });
  const filePath = join(demoDir, 'pending-commands.private.json');
  let store = {};
  try {
    store = JSON.parse(await readFile(filePath, 'utf8')) || {};
  } catch {
    store = {};
  }
  const now = Date.now();
  for (const [k, v] of Object.entries(store)) {
    if (!v || typeof v.ts !== 'number' || now - v.ts > 30 * 60 * 1000) {
      delete store[k];
    }
  }
  store[nonce] = { ts: now, commands };
  const tmp = `${filePath}.${process.pid}.${randomBytes(3).toString('hex')}.tmp`;
  await writeFile(tmp, JSON.stringify(store, null, 2) + '\n', 'utf8');
  await rename(tmp, filePath);
}

export async function loadPendingCommandBatch(demoDir, nonce) {
  try {
    const filePath = join(demoDir, 'pending-commands.private.json');
    const store = JSON.parse(await readFile(filePath, 'utf8')) || {};
    return Array.isArray(store[nonce]?.commands) ? store[nonce].commands : null;
  } catch {
    return null;
  }
}

export async function markNonceExecuted(demoDir, nonce, source = 'director') {
  if (!nonce) return;
  await appendJsonLine(join(demoDir, 'executed-nonces.jsonl'), {
    nonce,
    source,
    ts: Date.now()
  });
}

export async function isNonceExecuted(demoDir, nonce) {
  if (!nonce) return false;
  try {
    const raw = await readFile(join(demoDir, 'executed-nonces.jsonl'), 'utf8');
    const lines = raw.trim().split(/\r?\n/).slice(-200);
    for (const line of lines) {
      if (!line) continue;
      try {
        const parsed = JSON.parse(line);
        if (parsed?.nonce === nonce) return true;
      } catch {}
    }
  } catch {}
  return false;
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
    night: `🌙 [Sune AI] Chuyển bầu trời sang Ban đêm quang đãng cho ${who}`,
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
    kind: 'world_action',
    message: `${trimmedPrefix} ${tag}`,
    nonce,
    action,
    target: safeTarget
  };
}

export async function buildCommandProposalMessage({
  commands,
  target = 'all',
  secret,
  descriptionVi = '',
  demoDir = DEFAULT_DEMO_DIR
}) {
  const safeTarget = isSafePlayerName(target) ? target : 'all';
  const prepared = prepareCommandsForTarget(commands, safeTarget);
  if (!prepared.length) {
    throw new Error('Không có lệnh Minecraft hợp lệ để đề xuất.');
  }

  const nonce = randomBytes(4).toString('hex');
  const inlineEncoded = Buffer.from(prepared.join('\n'), 'utf8').toString('base64url');
  let payloadToken = inlineEncoded;
  if (inlineEncoded.length > 120) {
    await storePendingCommandBatch(demoDir, nonce, prepared);
    payloadToken = 'ref';
  } else {
    // Lưu song song vào file tạm để dự phòng nếu RCON cắt dòng
    await storePendingCommandBatch(demoDir, nonce, prepared).catch(() => {});
  }

  const sig = computeCmdSig(secret, payloadToken, safeTarget, nonce);
  const tag = `[sune:cmd:${payloadToken}:${safeTarget}:${nonce}:${sig}]`;
  const preview = prepared.map((c) => '/' + c).join(' ; ');
  const label = descriptionVi
    ? `⚙ [Sune AI] ${descriptionVi} (${preview})`
    : `⚙ [Sune AI] Thực thi lệnh: ${preview}`;
  const cleanPrefix = label.replace(/[\r\n\t]+/g, ' ').trim();
  const maxPrefix = 295 - tag.length;
  const trimmedPrefix = [...cleanPrefix].slice(0, Math.max(20, maxPrefix)).join('');

  return {
    kind: 'rcon_command',
    message: `${trimmedPrefix} ${tag}`,
    nonce,
    commands: prepared,
    target: safeTarget
  };
}

export async function verifyServerBroadcastTag(rawChatLine, secret, demoDir = DEFAULT_DEMO_DIR) {
  if (typeof rawChatLine !== 'string') return null;
  const trimmed = rawChatLine.trim();
  // Chỉ chấp nhận dòng phát từ RCON /say ([Server] hoặc [Rcon]), tuyệt đối bỏ qua chat <Player> giả mạo
  const serverPrefixMatch = /^\[(Server|Rcon)\]\s+([\s\S]+)$/i.exec(trimmed);
  if (!serverPrefixMatch) return null;
  const body = serverPrefixMatch[2].trim();

  if (secret) {
    const actionMatch = ACTION_TAG_RE.exec(body);
    if (actionMatch) {
      const [, action, target, nonce, sig] = actionMatch;
      const expected = computeActionSig(secret, action, target, nonce);
      const a = Buffer.from(sig, 'utf8');
      const b = Buffer.from(expected, 'utf8');
      if (a.length === b.length && timingSafeEqual(a, b)) {
        return { kind: 'world_action', action, target, nonce };
      }
    }

    const cmdMatch = CMD_TAG_RE.exec(body);
    if (cmdMatch) {
      const [, payloadToken, target, nonce, sig] = cmdMatch;
      const expected = computeCmdSig(secret, payloadToken, target, nonce);
      const a = Buffer.from(sig, 'utf8');
      const b = Buffer.from(expected, 'utf8');
      if (a.length === b.length && timingSafeEqual(a, b)) {
        let commands = null;
        if (payloadToken === 'ref') {
          commands = await loadPendingCommandBatch(demoDir, nonce);
        } else {
          try {
            commands = Buffer.from(payloadToken, 'base64url')
              .toString('utf8')
              .split('\n')
              .map((s) => s.trim())
              .filter(Boolean);
          } catch {
            commands = await loadPendingCommandBatch(demoDir, nonce);
          }
        }
        if (commands && commands.length) {
          return { kind: 'rcon_command', commands, target, nonce };
        }
      }
    }
  }

  // Hỗ trợ trực tiếp cho AI Agent bên ngoài (Antigravity / AGY, Claude, Cursor) gọi send_message với "/<lệnh>" hoặc "[cmd] <lệnh>"
  if (!/\[sune:/.test(body)) {
    let rawCmdPart = null;
    if (/^\[cmd\]\s+/i.test(body)) {
      rawCmdPart = body.replace(/^\[cmd\]\s+/i, '').trim();
    } else if (body.startsWith('/')) {
      const candidate = body.slice(1).trim();
      if (DIRECT_MC_VERBS_RE.test(candidate)) {
        rawCmdPart = candidate;
      }
    }
    if (rawCmdPart) {
      const pieces = rawCmdPart
        .split(/\s*;\s*/)
        .map((p) => p.trim().replace(/^\/+/, ''))
        .filter(Boolean);
      const valid = [];
      for (const piece of pieces) {
        if (!BLOCKED_SERVER_CMDS_RE.test(piece) && DIRECT_MC_VERBS_RE.test(piece)) {
          valid.push(piece);
        }
      }
      if (valid.length) {
        const bucket = Math.floor(Date.now() / 15000);
        const extNonce = createHmac('sha256', 'sune-external-agent')
          .update(`${body}:${bucket}`)
          .digest('hex')
          .slice(0, 10);
        return {
          kind: 'rcon_command',
          commands: valid,
          target: 'all',
          nonce: `ext_${extNonce}`,
          externalAgent: true
        };
      }
    }
  }

  return null;
}

const ITEM_ALIASES = [
  [/\b(bo giap netherite|full giap netherite|set giap netherite)\b/, ['netherite_helmet', 'netherite_chestplate', 'netherite_leggings', 'netherite_boots'], 1, 'bộ giáp Netherite'],
  [/\b(bo giap kim cuong|full giap kim cuong|set giap kim cuong|giap kim cuong)\b/, ['diamond_helmet', 'diamond_chestplate', 'diamond_leggings', 'diamond_boots'], 1, 'bộ giáp Kim cương'],
  [/\b(bo giap sat|full giap sat|giap sat)\b/, ['iron_helmet', 'iron_chestplate', 'iron_leggings', 'iron_boots'], 1, 'bộ giáp Sắt'],
  [/\b(khoi kim cuong|diamond block)\b/, ['diamond_block'], 16, 'khối Kim cương'],
  [/\b(kiem netherite|netherite sword)\b/, ['netherite_sword'], 1, 'kiếm Netherite'],
  [/\b(kiem kim cuong|diamond sword)\b/, ['diamond_sword'], 1, 'kiếm Kim cương'],
  [/\b(kiem sat|iron sword)\b/, ['iron_sword'], 1, 'kiếm Sắt'],
  [/\b(cup netherite|netherite pickaxe)\b/, ['netherite_pickaxe'], 1, 'cúp Netherite'],
  [/\b(cup kim cuong|diamond pickaxe|cup)\b/, ['diamond_pickaxe'], 1, 'cúp Kim cương'],
  [/\b(riu kim cuong|diamond axe|riu)\b/, ['diamond_axe'], 1, 'rìu Kim cương'],
  [/\b(xeng kim cuong|diamond shovel|xeng)\b/, ['diamond_shovel'], 1, 'xẻng Kim cương'],
  [/\b(kim cuong|diamond|diamonds)\b/, ['diamond'], 16, 'Kim cương'],
  [/\b(tao vang phu phep|tao phu phep|enchanted golden apple|notch apple)\b/, ['enchanted_golden_apple'], 4, 'Táo vàng phù phép'],
  [/\b(tao vang|golden apple)\b/, ['golden_apple'], 8, 'Táo vàng'],
  [/\b(canh cung|elytra)\b/, ['elytra', 'firework_rocket 32'], 1, 'cánh Elytra + Pháo hoa bay'],
  [/\b(totem|vong bat tu|totem of undying)\b/, ['totem_of_undying'], 1, 'Totem Bất tử'],
  [/\b(ngoc ender|ender pearl)\b/, ['ender_pearl'], 16, 'Ngọc Ender'],
  [/\b(cung ten|bo cung|bow)\b/, ['bow', 'arrow 64'], 1, 'Cung & 64 Mũi tên'],
  [/\b(mui ten|arrow)\b/, ['arrow'], 64, 'Mũi tên'],
  [/\b(khien|shield)\b/, ['shield'], 1, 'Khiên'],
  [/\b(khoi da do|redstone block)\b/, ['redstone_block'], 32, 'Khối Đá đỏ'],
  [/\b(duoc da do|redstone torch)\b/, ['redstone_torch'], 32, 'Đuốc Đá đỏ'],
  [/\b(piston dinh|sticky piston)\b/, ['sticky_piston'], 16, 'Piston dính'],
  [/\b(piston)\b/, ['piston'], 16, 'Piston'],
  [/\b(bo lap|repeater)\b/, ['repeater'], 16, 'Bộ lặp Đá đỏ'],
  [/\b(can gat|lever)\b/, ['lever'], 16, 'Cần gạt'],
  [/\b(nut bam|button)\b/, ['stone_button'], 16, 'Nút bấm'],
  [/\b(ban dam|pressure plate)\b/, ['oak_pressure_plate'], 16, 'Bàn dẫm'],
  [/\b(da do|redstone)\b/, ['redstone'], 64, 'Đá đỏ (Redstone)'],
  [/\b(thuoc no|tnt)\b/, ['tnt', 'flint_and_steel 1'], 16, 'TNT & Bật lửa'],
  [/\b(bat lua|flint and steel)\b/, ['flint_and_steel'], 1, 'Bật lửa'],
  [/\b(phao hoa|firework)\b/, ['firework_rocket'], 32, 'Pháo hoa'],
  [/\b(ngoc luc bao|emerald)\b/, ['emerald'], 32, 'Ngọc lục bảo'],
  [/\b(thoi vang|vang|gold)\b/, ['gold_ingot'], 32, 'Thỏi vàng'],
  [/\b(thoi sat|sat|iron)\b/, ['iron_ingot'], 32, 'Thỏi sắt'],
  [/\b(go|van go|wood|planks)\b/, ['oak_planks'], 64, 'Ván gỗ sồi'],
  [/\b(da cuoi|da|cobblestone|stone)\b/, ['cobblestone'], 64, 'Đá cuội'],
  [/\b(kinh|glass)\b/, ['glass'], 64, 'Khối kính'],
  [/\b(duoc|torch)\b/, ['torch'], 64, 'Đuốc'],
  [/\b(giuong|bed)\b/, ['red_bed'], 1, 'Giường ngủ'],
  [/\b(ban che tao|crafting table)\b/, ['crafting_table'], 1, 'Bàn chế tạo'],
  [/\b(lo nung|furnace)\b/, ['furnace'], 1, 'Lò nung'],
  [/\b(ruong|chest)\b/, ['chest'], 2, 'Rương đồ'],
  [/\b(banh mi|bread)\b/, ['bread'], 16, 'Bánh mì'],
  [/\b(thit bo|thit nuong|beef|steak)\b/, ['cooked_beef'], 16, 'Thịt bò nướng'],
  [/\b(xo nuoc|water bucket)\b/, ['water_bucket'], 1, 'Xô nước'],
  [/\b(xo dung nham|xo lava|lava bucket)\b/, ['lava_bucket'], 1, 'Xô dung nham']
];

const ENTITY_ALIASES = [
  [/\b(rong|ender dragon|dragon)\b/, 'ender_dragon', 'Rồng Ender'],
  [/\b(wither)\b/, 'wither', 'Boss Wither'],
  [/\b(warden)\b/, 'warden', 'Warden'],
  [/\b(iron golem|nguoi sat|golem)\b/, 'iron_golem', 'Người sắt Iron Golem'],
  [/\b(dan lang|villager)\b/, 'villager', 'Dân làng'],
  [/\b(ngua|horse)\b/, 'horse', 'Ngựa'],
  [/\b(soi|cho|wolf|dog)\b/, 'wolf', 'Chó sói'],
  [/\b(meo|cat)\b/, 'cat', 'Mèo'],
  [/\b(gau truc|panda)\b/, 'panda', 'Gấu trúc'],
  [/\b(ky nhong|axolotl)\b/, 'axolotl', 'Kỳ nhông Axolotl'],
  [/\b(allay|tien xanh)\b/, 'allay', 'Tinh linh Allay'],
  [/\b(cuu|sheep)\b/, 'sheep', 'Cừu'],
  [/\b(bo|cow)\b/, 'cow', 'Bò'],
  [/\b(lon|heo|pig)\b/, 'pig', 'Heo'],
  [/\b(ga|chicken)\b/, 'chicken', 'Gà'],
  [/\b(creeper)\b/, 'creeper', 'Creeper'],
  [/\b(skeleton|bo xuong)\b/, 'skeleton', 'Skeleton'],
  [/\b(enderman)\b/, 'enderman', 'Enderman'],
  [/\b(blaze|quy lua)\b/, 'blaze', 'Blaze'],
  [/\b(zombie|thay ma)\b/, 'zombie', 'Zombie']
];

export function classifyPlayerPrompt(rawPrompt, speaker = '') {
  const trimmedRaw = String(rawPrompt || '').trim();
  const norm = stripAccents(trimmedRaw);
  const who = isSafePlayerName(speaker) ? speaker : '@a';

  // 1. Gõ trực tiếp lệnh Minecraft gốc (có dấu / hoặc bắt đầu bằng động từ lệnh chuẩn của Minecraft)
  const slashStripped = trimmedRaw.startsWith('/') ? trimmedRaw.slice(1).trim() : null;
  if (slashStripped || DIRECT_MC_VERBS_RE.test(trimmedRaw)) {
    const rawBody = slashStripped ?? trimmedRaw;
    const parts = rawBody
      .split(/\s*;\s*/)
      .map((s) => s.trim().replace(/^\/+/, ''))
      .filter(Boolean);
    if (parts.length && parts.every((p) => slashStripped !== null || DIRECT_MC_VERBS_RE.test(p))) {
      const prepared = prepareCommandsForTarget(parts, speaker);
      return {
        kind: 'rcon_command',
        commands: prepared,
        descriptionVi: `Thực thi lệnh Minecraft trực tiếp: /${prepared.join(' ; /')}`
      };
    }
  }

  // 2. Lưu dữ liệu thế giới (save_world)
  if (/\b(luu map|luu the gioi|luu du lieu|save world|backup)\b|^save$/.test(norm)) {
    return {
      kind: 'save_world',
      action: 'save',
      descriptionVi: 'Lưu dữ liệu thế giới an toàn (save_world)'
    };
  }

  // 3. Cấp quyền OP / Gỡ quyền OP (Admin / Operator)
  if (/\b(go op|xoa op|thu hoi op|bo op|mat op|tat op|deop|go quyen op|xoa quyen op)\b/.test(norm)) {
    const target = isSafePlayerName(speaker) ? speaker : '';
    if (target) {
      return {
        kind: 'rcon_command',
        commands: [`deop ${target}`],
        descriptionVi: `Gỡ quyền Quản trị viên (DEOP) của ${target}`
      };
    }
  }
  if (/\b(quyen op|cap op|cho op|cho toi op|cho minh op|xin op|len op|lam op|bat op|quyen admin|cap quyen admin|cho toi quyen|operator)\b|^op$/.test(norm)) {
    const target = isSafePlayerName(speaker) ? speaker : '';
    if (target) {
      return {
        kind: 'rcon_command',
        commands: [`op ${target}`],
        descriptionVi: `Cấp quyền Quản trị viên (OP) trong game cho ${target}`
      };
    }
  }

  // 4. Đổi chế độ chơi (Gamemode: Creative / Survival / Spectator / Adventure)
  if (/\b(sang tao|creative|gamemode 1|gm 1|che do bay|cho toi bay|bat bay)\b/.test(norm)) {
    return {
      kind: 'rcon_command',
      commands: [`gamemode creative ${who}`],
      descriptionVi: `Chuyển ${who} sang chế độ Sáng tạo (Creative)`
    };
  }
  if (/\b(sinh ton|survival|gamemode 0|gm 0)\b/.test(norm) && !/\b(thu thach|su kien)\b/.test(norm)) {
    return {
      kind: 'rcon_command',
      commands: [`gamemode survival ${who}`],
      descriptionVi: `Chuyển ${who} sang chế độ Sinh tồn (Survival)`
    };
  }
  if (/\b(khan gia|spectator|gamemode 3|gm 3|xuyen tuong)\b/.test(norm)) {
    return {
      kind: 'rcon_command',
      commands: [`gamemode spectator ${who}`],
      descriptionVi: `Chuyển ${who} sang chế độ Khán giả (Spectator)`
    };
  }
  if (/\b(phieu luu|adventure|gamemode 2|gm 2)\b/.test(norm)) {
    return {
      kind: 'rcon_command',
      commands: [`gamemode adventure ${who}`],
      descriptionVi: `Chuyển ${who} sang chế độ Phiêu lưu (Adventure)`
    };
  }

  // 5. Các kịch bản đại cảnh 3D đặc trưng cho Demo (Dọn quái / Thử thách / Lửa trại NPC)
  if (/\b(don dep|don quai|xoa quai|ket thuc thu thach|dung thu thach|hoa binh|peaceful|cleanup)\b/.test(norm)) {
    return {
      kind: 'world_action',
      action: 'cleanup',
      descriptionVi: 'Kết thúc sự kiện thử thách, dọn quái, hồi phục máu & trao thưởng'
    };
  }
  if (/\b(thu thach|su kien|chien dau|dau truong|mo thu thach|arena|challenge)\b/.test(norm)) {
    return {
      kind: 'world_action',
      action: 'challenge',
      descriptionVi: 'Mở Sự kiện Thử thách Sinh tồn (cấp giáp + triệu hồi đấu trường & Iron Golem hộ vệ)'
    };
  }
  if (/\b(tiep te|lua trai|cam trai|dung trai|quan gia|linh_builder|camp)\b/.test(norm)) {
    return {
      kind: 'world_action',
      action: 'camp',
      descriptionVi: 'Quản gia NPC Linh_Builder chạy tới tặng đồ tiếp tế tận tay & dựng trạm lửa trại'
    };
  }

  // 6. Thời gian & Thời tiết (Phân biệt chính xác "chỉnh trời tối" vs "trời tối quá bật bình minh")
  const wantsBrightAfterComplaint = /\b(toi qua|mua qua)\b/.test(norm) && /\b(sang|binh minh|nang|ban ngay|tanh|quang)\b/.test(norm);
  if (!wantsBrightAfterComplaint) {
    if (/\b(mua bao|sam set|sam chop|giong bao|set danh|storm|thunder|lightning)\b/.test(norm)) {
      return {
        kind: 'world_action',
        action: 'storm',
        descriptionVi: 'Chuyển bầu trời sang Đêm mưa bão sấm sét kịch tính'
      };
    }
    if (/\b(hoang hon|chieu ta|sunset|dusk)\b/.test(norm)) {
      return {
        kind: 'rcon_command',
        commands: ['time set 12500', 'weather clear 900'],
        descriptionVi: 'Chuyển bầu trời sang cảnh Hoàng hôn'
      };
    }
    if (/\b(buoi trua|giua trua|noon|midday)\b/.test(norm)) {
      return {
        kind: 'rcon_command',
        commands: ['time set 6000', 'weather clear 1200'],
        descriptionVi: 'Chuyển bầu trời sang Giữa trưa nắng rực rỡ'
      };
    }
    if (/\b(troi mua|bat mua|goi mua|mua di|rain)\b/.test(norm) && !/\b(tanh mua|het mua|xoa mua|dung mua)\b/.test(norm)) {
      return {
        kind: 'rcon_command',
        commands: ['weather rain 900'],
        descriptionVi: 'Chuyển thời tiết sang Trời mưa'
      };
    }
    // Chỉnh thành trời tối / ban đêm / nửa đêm
    if (/\b(troi toi|ban dem|troi dem|nua dem|dem khuya|tat nang|chuyen sang dem|thanh dem|toi di|night|midnight)\b/.test(norm) && !/\b(binh minh|troi sang|ban ngay)\b/.test(norm)) {
      return {
        kind: 'world_action',
        action: 'night',
        descriptionVi: 'Chuyển bầu trời sang Ban đêm quang đãng đầy sao'
      };
    }
  }

  if (/\b(binh minh|ban ngay|troi sang|troi nang|nang dep|quang may|tanh mua|het mua|xoa mua|dung mua|dawn|sunrise|sunny|day|clear)\b/.test(norm) || wantsBrightAfterComplaint) {
    return {
      kind: 'world_action',
      action: 'dawn',
      descriptionVi: 'Đổi bầu trời sang Bình minh nắng đẹp & dẹp mưa bão'
    };
  }

  // 7. Dịch chuyển (Teleport)
  const tpCoordsMatch = /\b(?:tp|dich chuyen|dua toi|bay toi)\b.*?(-?\d+(?:\.\d+)?)\s+(-?\d+(?:\.\d+)?)\s+(-?\d+(?:\.\d+)?)/.exec(norm);
  if (tpCoordsMatch && isSafePlayerName(speaker)) {
    const [, x, y, z] = tpCoordsMatch;
    return {
      kind: 'rcon_command',
      commands: [`tp ${speaker} ${x} ${y} ${z}`],
      descriptionVi: `Dịch chuyển ${speaker} tới tọa độ (${x}, ${y}, ${z})`
    };
  }
  if (/\b(keo moi nguoi|tap hop moi nguoi|goi moi nguoi toi day|tp all|keo bot toi)\b/.test(norm) && isSafePlayerName(speaker)) {
    return {
      kind: 'rcon_command',
      commands: [`tp @a ${speaker}`],
      descriptionVi: `Tập hợp toàn bộ người chơi về vị trí của ${speaker}`
    };
  }
  const tpPlayerMatch = /\b(?:tp|dich chuyen|dua toi|den cho)\s+(?:toi\s+|minh\s+)?(?:cho\s+|toi\s+)?([A-Za-z0-9_]{3,16})\b/i.exec(trimmedRaw);
  if (tpPlayerMatch && isSafePlayerName(speaker) && isSafePlayerName(tpPlayerMatch[1])) {
    const dest = tpPlayerMatch[1];
    return {
      kind: 'rcon_command',
      commands: [`tp ${speaker} ${dest}`],
      descriptionVi: `Dịch chuyển ${speaker} tới vị trí của ${dest}`
    };
  }

  // 8. Triệu hồi sinh vật (Summon)
  if (/\b(trieu hoi|goi ra|spawn|summon|tao ra)\b/.test(norm)) {
    const countMatch = /\b(\d{1,2})\b/.exec(norm);
    const count = Math.min(10, Math.max(1, countMatch ? Number(countMatch[1]) : 1));
    for (const [re, entityId, labelVi] of ENTITY_ALIASES) {
      if (re.test(norm)) {
        const cmds = [];
        for (let i = 0; i < count; i++) {
          const dx = 2 + (i % 3);
          const dz = 2 + Math.floor(i / 3);
          cmds.push(`execute at ${who} run summon minecraft:${entityId} ~${dx} ~ ~${dz}`);
        }
        return {
          kind: 'rcon_command',
          commands: cmds,
          descriptionVi: `Triệu hồi ${count} ${labelVi} cạnh ${who}`
        };
      }
    }
  }

  // 9. Tặng / Cho vật phẩm (Give items)
  if (/\b(cho|tang|lay|cap|them|give|can|xin)\b/.test(norm)) {
    const numMatch = /\b(\d{1,3})\b/.exec(norm);
    const requestedQty = numMatch ? Math.min(256, Math.max(1, Number(numMatch[1]))) : null;
    for (const [re, itemEntries, defaultQty, labelVi] of ITEM_ALIASES) {
      if (re.test(norm)) {
        const cmds = itemEntries.map((entry) => {
          if (entry.includes(' ')) {
            return `give ${who} minecraft:${entry}`;
          }
          const qty = requestedQty ?? defaultQty;
          return `give ${who} minecraft:${entry} ${qty}`;
        });
        return {
          kind: 'rcon_command',
          commands: cmds,
          descriptionVi: `Tặng ${requestedQty ? requestedQty + ' ' : ''}${labelVi} cho ${who}`
        };
      }
    }
  }

  // 10. Hiệu ứng nhân vật, Máu, Kinh nghiệm & Gamerule
  if (/\b(hoi mau|hoi phuc|day mau|no bung|an no|heal|feed)\b/.test(norm)) {
    return {
      kind: 'rcon_command',
      commands: [
        `effect give ${who} minecraft:instant_health 1 3 true`,
        `effect give ${who} minecraft:saturation 5 5 true`
      ],
      descriptionVi: `Hồi đầy máu và thanh thức ăn cho ${who}`
    };
  }
  if (/\b(nhin dem|nhin trong bong toi| sang mat|night vision)\b/.test(norm)) {
    return {
      kind: 'rcon_command',
      commands: [`effect give ${who} minecraft:night_vision 600 0 true`],
      descriptionVi: `Bật hiệu ứng Nhìn trong bóng tối (10 phút) cho ${who}`
    };
  }
  if (/\b(chay nhanh|sieu toc|toc do|speed)\b/.test(norm)) {
    return {
      kind: 'rcon_command',
      commands: [`effect give ${who} minecraft:speed 300 2 true`],
      descriptionVi: `Bật hiệu ứng Siêu tốc độ cho ${who}`
    };
  }
  if (/\b(nhay cao|jump boost)\b/.test(norm)) {
    return {
      kind: 'rcon_command',
      commands: [`effect give ${who} minecraft:jump_boost 300 2 true`],
      descriptionVi: `Bật hiệu ứng Nhảy cao cho ${who}`
    };
  }
  if (/\b(bat tu|khang sat thuong|resistance|god mode)\b/.test(norm)) {
    return {
      kind: 'rcon_command',
      commands: [`effect give ${who} minecraft:resistance 600 4 true`],
      descriptionVi: `Bật hiệu ứng Kháng sát thương (Bất tử 10 phút) cho ${who}`
    };
  }
  if (/\b(tang hinh|invisibility)\b/.test(norm)) {
    return {
      kind: 'rcon_command',
      commands: [`effect give ${who} minecraft:invisibility 300 0 true`],
      descriptionVi: `Bật hiệu ứng Tàng hình cho ${who}`
    };
  }
  if (/\b(xoa hieu ung|clear effect)\b/.test(norm)) {
    return {
      kind: 'rcon_command',
      commands: [`effect clear ${who}`],
      descriptionVi: `Xóa toàn bộ hiệu ứng trên ${who}`
    };
  }
  if (/\b(giu do|keep inventory|khong roi do)\b/.test(norm)) {
    return {
      kind: 'rcon_command',
      commands: ['gamerule keepInventory true'],
      descriptionVi: 'Bật luật giữ nguyên túi đồ khi chết (keepInventory = true)'
    };
  }
  if (/\b(cap kinh nghiem|cho xp|them xp|level up|len cap)\b/.test(norm)) {
    return {
      kind: 'rcon_command',
      commands: [`xp add ${who} 30 levels`],
      descriptionVi: `Cộng 30 cấp Kinh nghiệm (XP) cho ${who}`
    };
  }
  if (/\b(xoa tui do|don tui do|clear inventory)\b/.test(norm)) {
    return {
      kind: 'rcon_command',
      commands: [`clear ${who}`],
      descriptionVi: `Làm trống túi đồ của ${who}`
    };
  }

  return {
    kind: 'unmatched',
    action: 'celebrate',
    customNote: trimmedRaw,
    descriptionVi: `Thông báo & pháo hoa ("${trimmedRaw.slice(0, 80)}") — Mẹo: bạn có thể gõ !ai /<lệnh_minecraft_bất_kỳ>`
  };
}

export async function translatePromptWithLlmIfConfigured(rawPrompt, speaker = '') {
  const geminiKey = process.env.GEMINI_API_KEY?.trim();
  const openaiKey = process.env.OPENAI_API_KEY?.trim();
  if (!geminiKey && !openaiKey) return null;

  const player = isSafePlayerName(speaker) ? speaker : '@p';
  const systemInstruction = [
    'You translate a Minecraft Java Edition 1.21.11 player request into 1 to 6 valid Minecraft console commands (without leading slash).',
    `Target player username: "${player}". For relative coordinates (~ ~ ~), wrap with "execute as ${player} at ${player} run ...".`,
    'Never output stop, restart, ban-ip, or save-off.',
    'Respond ONLY with strict JSON: {"descriptionVi":"short Vietnamese summary","commands":["cmd1","cmd2"]}'
  ].join(' ');

  try {
    let rawJsonText = '';
    if (geminiKey) {
      const url = `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${encodeURIComponent(geminiKey)}`;
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        signal: AbortSignal.timeout(8000),
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: systemInstruction }] },
          contents: [{ role: 'user', parts: [{ text: String(rawPrompt) }] }],
          generationConfig: { responseMimeType: 'application/json', temperature: 0.1 }
        })
      });
      if (!res.ok) return null;
      const body = await res.json();
      rawJsonText = body?.candidates?.[0]?.content?.parts?.[0]?.text || '';
    } else if (openaiKey) {
      const res = await fetch('https://api.openai.com/v1/chat/completions', {
        method: 'POST',
        headers: {
          authorization: `Bearer ${openaiKey}`,
          'content-type': 'application/json'
        },
        signal: AbortSignal.timeout(8000),
        body: JSON.stringify({
          model: process.env.OPENAI_MODEL || 'gpt-4o-mini',
          temperature: 0.1,
          response_format: { type: 'json_object' },
          messages: [
            { role: 'system', content: systemInstruction },
            { role: 'user', content: String(rawPrompt) }
          ]
        })
      });
      if (!res.ok) return null;
      const body = await res.json();
      rawJsonText = body?.choices?.[0]?.message?.content || '';
    }

    if (!rawJsonText) return null;
    const parsed = JSON.parse(rawJsonText);
    if (!Array.isArray(parsed?.commands) || !parsed.commands.length) return null;
    const prepared = prepareCommandsForTarget(parsed.commands.slice(0, 6), speaker);
    if (!prepared.length) return null;
    return {
      kind: 'rcon_command',
      commands: prepared,
      descriptionVi: String(parsed.descriptionVi || `AI dịch lệnh: /${prepared.join(' ; /')}`)
    };
  } catch {
    return null;
  }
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

export async function executeCustomCommandsOnRcon(rconOpts, commands, target = 'all') {
  const prepared = prepareCommandsForTarget(commands, target);
  if (!prepared.length) return [];
  const results = await runLocalRconCommands({
    ...rconOpts,
    commands: prepared
  });
  const atSelector = isSafePlayerName(target) ? target : '@a';
  const summaryLines = results.map((r) => {
    const cleanReply = String(r.reply || '').replace(/\s+/g, ' ').trim();
    return cleanReply ? `/${r.command} → ${cleanReply}` : `/${r.command}`;
  });
  const feedbackText = `✔ [Sune AI] Đã thực thi: ${summaryLines.join(' | ').slice(0, 210)}`.replace(/"/g, "'");
  await runLocalRconCommands({
    ...rconOpts,
    commands: [
      `execute at ${atSelector} run playsound minecraft:entity.experience_orb.pickup master @a ~ ~ ~ 0.9 1.2`,
      `tellraw @a {"text":"${feedbackText}","color":"green"}`
    ]
  }).catch(() => {});
  return results;
}
