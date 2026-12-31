// scripts/connector.ts
import { resolve as resolve2 } from "node:path";

// src/connector-client.ts
import { readFile, rename, open as open2, unlink, realpath, stat as stat2 } from "node:fs/promises";
import { setTimeout as pause } from "node:timers/promises";
import { dirname as dirname3 } from "node:path";
import { randomUUID, randomBytes } from "node:crypto";

// src/rcon-reader.ts
import { createConnection, isIP } from "node:net";
function stripMcFormatting(raw) {
  return raw.replace(/§[0-9a-fk-orx]/gi, "");
}
function parsePlayerList(raw) {
  const match = /^There are (\d{1,6}) of a max of (\d{1,6}) players online:\s*([\s\S]*)$/.exec(raw);
  if (!match) throw new Error("RCON_RESPONSE_UNSUPPORTED");
  const playersOnline = Number(match[1]), maxPlayers = Number(match[2]);
  if (maxPlayers < 1 || maxPlayers > 1e5 || playersOnline > maxPlayers) throw new Error("RCON_RESPONSE_UNSUPPORTED");
  const names = match[3].trim() ? match[3].trim().split(/,\s*/) : [];
  const complete = playersOnline <= 100 && names.length === playersOnline && new Set(names).size === names.length && names.every((name) => /^[A-Za-z0-9_]{1,16}$/.test(name));
  return { playersOnline, maxPlayers, players: complete ? names : null };
}
function parseTickQuery(raw) {
  const clean = stripMcFormatting(raw);
  const match = /(?:Average time per tick|Mean tick time):\s*([0-9]+(?:\.[0-9]+)?)\s*ms/i.exec(clean);
  if (!match) return null;
  const mspt = Math.round(Number(match[1]) * 100) / 100;
  if (!Number.isFinite(mspt) || mspt < 0 || mspt > 1e4) return null;
  const tps = Math.min(20, Math.round(1e3 / Math.max(mspt, 50) * 100) / 100);
  return { tps, mspt };
}
function parsePaperTps(raw) {
  const clean = stripMcFormatting(raw);
  const match = /TPS from last 1m, 5m, 15m:\s*\*?([0-9]+(?:\.[0-9]+)?)/i.exec(clean);
  if (!match) return null;
  const tps = Math.round(Number(match[1]) * 100) / 100;
  if (!Number.isFinite(tps) || tps < 0) return null;
  return Math.min(20, tps);
}
function privateAddress(host) {
  if (host === "::1") return true;
  if (isIP(host) !== 4) return false;
  const parts = host.split(".").map(Number);
  return parts[0] === 127 || parts[0] === 10 || parts[0] === 172 && parts[1] >= 16 && parts[1] <= 31 || parts[0] === 192 && parts[1] === 168;
}
function packet(id, type, value) {
  const body = Buffer.from(value, "utf8"), bytes = Buffer.alloc(body.length + 14);
  bytes.writeInt32LE(body.length + 10, 0);
  bytes.writeInt32LE(id, 4);
  bytes.writeInt32LE(type, 8);
  body.copy(bytes, 12);
  return bytes;
}
function validateRconOptions(options) {
  if (!privateAddress(options.host) || !Number.isInteger(options.port) || options.port < 1 || options.port > 65535 || !options.password || Buffer.byteLength(options.password) > 512 || /[\u0000\r\n]/.test(options.password)) throw new Error("RCON_CONFIGURATION_INVALID");
}
async function readRconPlayers(options) {
  validateRconOptions(options);
  return new Promise((resolve3, reject) => {
    const socket = createConnection({ host: options.host, port: options.port });
    let buffer = Buffer.alloc(0), received = 0, authenticated = false, ended = false;
    const finish = (error, value) => {
      if (ended) return;
      ended = true;
      clearTimeout(timer);
      socket.destroy();
      if (error) reject(new Error(error));
      else resolve3(value);
    };
    const timer = setTimeout(() => finish("RCON_TIMEOUT"), options.timeoutMs ?? 5e3);
    socket.on("error", () => finish("RCON_UNREACHABLE"));
    socket.on("end", () => finish("RCON_UNREACHABLE"));
    socket.on("connect", () => socket.write(packet(1, 3, options.password)));
    socket.on("data", (chunk) => {
      received += chunk.length;
      if (received > 16384) return finish("RCON_RESPONSE_TOO_LARGE");
      buffer = Buffer.concat([buffer, chunk]);
      while (buffer.length >= 4) {
        const length = buffer.readInt32LE(0);
        if (length < 10 || length > 4096) return finish("RCON_INVALID_PACKET");
        if (buffer.length < length + 4) return;
        const frame = buffer.subarray(0, length + 4);
        buffer = buffer.subarray(length + 4);
        if (frame[length + 2] !== 0 || frame[length + 3] !== 0) return finish("RCON_INVALID_PACKET");
        const id = frame.readInt32LE(4), type = frame.readInt32LE(8);
        if (id === -1) return finish("RCON_UNAUTHORIZED");
        if (!authenticated && id === 1 && type === 2) {
          authenticated = true;
          socket.write(packet(2, 2, "list"));
        } else if (authenticated && id === 2 && type === 0) {
          try {
            return finish(void 0, parsePlayerList(frame.subarray(12, length + 2).toString("utf8")));
          } catch {
            return finish("RCON_RESPONSE_UNSUPPORTED");
          }
        }
      }
    });
  });
}
async function readRconObservation(options) {
  if (!options.collectDiagnostics) return readRconPlayers(options);
  validateRconOptions(options);
  return new Promise((resolve3, reject) => {
    const socket = createConnection({ host: options.host, port: options.port });
    let buffer = Buffer.alloc(0), received = 0, authenticated = false, ended = false;
    let base = null;
    const finish = (error, value) => {
      if (ended) return;
      ended = true;
      clearTimeout(timer);
      socket.destroy();
      if (error) reject(new Error(error));
      else resolve3(value);
    };
    const fallbackOrFail = (code) => {
      if (base) finish(void 0, base);
      else finish(code);
    };
    const timer = setTimeout(() => fallbackOrFail("RCON_TIMEOUT"), options.timeoutMs ?? 5e3);
    socket.on("error", () => fallbackOrFail("RCON_UNREACHABLE"));
    socket.on("end", () => fallbackOrFail("RCON_UNREACHABLE"));
    socket.on("connect", () => socket.write(packet(1, 3, options.password)));
    socket.on("data", (chunk) => {
      received += chunk.length;
      if (received > 16384) return fallbackOrFail("RCON_RESPONSE_TOO_LARGE");
      buffer = Buffer.concat([buffer, chunk]);
      while (buffer.length >= 4) {
        const length = buffer.readInt32LE(0);
        if (length < 10 || length > 4096) return fallbackOrFail("RCON_INVALID_PACKET");
        if (buffer.length < length + 4) return;
        const frame = buffer.subarray(0, length + 4);
        buffer = buffer.subarray(length + 4);
        if (frame[length + 2] !== 0 || frame[length + 3] !== 0) return fallbackOrFail("RCON_INVALID_PACKET");
        const id = frame.readInt32LE(4), type = frame.readInt32LE(8);
        if (id === -1) return finish("RCON_UNAUTHORIZED");
        const body = frame.subarray(12, length + 2).toString("utf8");
        if (!authenticated && id === 1 && type === 2) {
          authenticated = true;
          socket.write(packet(2, 2, "list"));
        } else if (authenticated && id === 2 && type === 0) {
          try {
            base = parsePlayerList(body);
          } catch {
            return finish("RCON_RESPONSE_UNSUPPORTED");
          }
          socket.write(packet(3, 2, "tick query"));
        } else if (authenticated && id === 3 && type === 0 && base) {
          const tick = parseTickQuery(body);
          if (tick) return finish(void 0, { ...base, tps: tick.tps, mspt: tick.mspt });
          socket.write(packet(4, 2, "tps"));
        } else if (authenticated && id === 4 && type === 0 && base) {
          const tps = parsePaperTps(body);
          return finish(void 0, { ...base, tps, mspt: null });
        }
      }
    });
  });
}

// src/log-reader.ts
import { open, readdir } from "node:fs/promises";
var ipv4Pattern = /\b(?:\d{1,3}\.){3}\d{1,3}(?::\d{1,5})?\b/g;
var ipv6BracketPattern = /\[[0-9a-fA-F:]{2,}\](?::\d{1,5})?/g;
var mcColorPattern = /§[0-9a-fk-orx]/gi;
var controlPattern = /[\u0000-\u001f\u007f-\u009f\u2028\u2029]/g;
var linePattern = /^\[(\d{2}):(\d{2}):(\d{2})\]\s+\[[^/\]]+\/([A-Z]+)\]:\s*(.*)$/;
function scrubLogText(raw, maxLength = 240) {
  const cleaned = raw.replace(mcColorPattern, "").replace(ipv6BracketPattern, "[redacted-ip]").replace(ipv4Pattern, "[redacted-ip]").replace(controlPattern, " ").replace(/\s+/g, " ").trim();
  return [...cleaned].slice(0, maxLength).join("");
}
function mapLevel(level) {
  if (level === "WARN" || level === "WARNING") return "WARNING";
  if (level === "ERROR" || level === "FATAL" || level === "SEVERE") return "ERROR";
  return "INFO";
}
function resolveLogTimestamp(hours, minutes, seconds, now) {
  const candidate = new Date(now.getTime());
  candidate.setHours(hours, minutes, seconds, 0);
  if (candidate.getTime() > now.getTime() + 6e4) {
    candidate.setDate(candidate.getDate() - 1);
  }
  return candidate.toISOString();
}
function parseLogLines(raw, maxLines = 30, now = /* @__PURE__ */ new Date()) {
  const lines = raw.replace(/\r\n/g, "\n").split("\n");
  const entries = [];
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    const match = linePattern.exec(trimmed);
    if (match) {
      const text = scrubLogText(match[5] ?? "");
      if (!text) continue;
      entries.push({
        occurredAt: resolveLogTimestamp(Number(match[1]), Number(match[2]), Number(match[3]), now),
        type: mapLevel(match[4]),
        text
      });
    } else if (entries.length > 0 && /^(\t|Caused by:|at |java\.|net\.|org\.)/.test(trimmed)) {
      const text = scrubLogText(trimmed);
      if (text) {
        entries.push({ occurredAt: entries.at(-1).occurredAt, type: "ERROR", text });
      }
    }
  }
  return entries.slice(-maxLines);
}
async function readRecentLogs(logFilePath, maxLines = 30, maxBytes = 16384) {
  try {
    const handle = await open(logFilePath, "r");
    try {
      const info = await handle.stat();
      if (!info.isFile()) return null;
      const size = Math.min(info.size, maxBytes);
      if (size === 0) return [];
      const offset = Math.max(0, info.size - size);
      const buffer = Buffer.alloc(size);
      const { bytesRead } = await handle.read(buffer, 0, size, offset);
      let text = buffer.subarray(0, bytesRead).toString("utf8");
      if (offset > 0) {
        const firstBreak = text.indexOf("\n");
        text = firstBreak >= 0 ? text.slice(firstBreak + 1) : "";
      }
      return parseLogLines(text, maxLines);
    } finally {
      await handle.close();
    }
  } catch {
    return null;
  }
}
async function readPluginList(pluginsDir, maxItems = 50) {
  try {
    const entries = await readdir(pluginsDir, { withFileTypes: true });
    const names = entries.filter((entry) => entry.isFile() && /\.jar$/i.test(entry.name)).map((entry) => entry.name.replace(/\.jar$/i, "").replace(controlPattern, "").trim().slice(0, 60)).filter(Boolean).sort((a, b) => a.localeCompare(b));
    return [...new Set(names)].slice(0, maxItems);
  } catch {
    return null;
  }
}

// src/rcon-writer.ts
import { createConnection as createConnection2 } from "node:net";

// src/operation-contract.ts
import { createHash } from "node:crypto";

// src/schematic-compiler.ts
var MAX_SCHEMATIC_WIDTH = 96;
var MAX_SCHEMATIC_HEIGHT = 64;
var MAX_SCHEMATIC_LENGTH = 96;
var MIN_SCHEMATIC_DIM = 3;
var MAX_SCHEMATIC_VOLUME = 25e4;
var MAX_SCHEMATIC_OPS = 96;
var SLUG_PATTERN = /^[a-z0-9][a-z0-9_-]{1,47}$/;
var ROLE_PATTERN = /^[a-z][a-z0-9_]{0,31}$/;
var BLOCK_STATE_PATTERN = /^[a-z][a-z0-9_-]{0,31}:[a-z0-9_./-]+(?:\[[a-z0-9_]+=[a-z0-9_]+(?:,[a-z0-9_]+=[a-z0-9_]+)*\])?$/;
var VALID_OPS = /* @__PURE__ */ new Set([
  "box",
  "hollow_box",
  "cylinder",
  "hollow_cylinder",
  "dome",
  "arch",
  "pitched_roof",
  "pagoda_roof",
  "torii_gate",
  "staircase",
  "spiral_stairs",
  "battlements",
  "pillar_ring",
  "lantern_line",
  "carve"
]);
var VALID_THEMES = /* @__PURE__ */ new Set(["sakura", "nordic", "blood_moon", "classic", "custom"]);
function invalid() {
  throw new Error("OPERATION_ARGUMENTS_INVALID");
}
function asInt(value, min, max) {
  if (typeof value !== "number" || !Number.isInteger(value) || value < min || value > max) invalid();
  return value;
}
function parseVec3(raw, maxX, maxY, maxZ, minVal = 0) {
  if (!Array.isArray(raw) || raw.length !== 3) invalid();
  return [
    asInt(raw[0], minVal, maxX),
    asInt(raw[1], minVal, maxY),
    asInt(raw[2], minVal, maxZ)
  ];
}
function validateSchematicBlueprint(raw) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) invalid();
  const obj = raw;
  if (typeof obj.slug !== "string" || !SLUG_PATTERN.test(obj.slug)) invalid();
  if (typeof obj.title !== "string") invalid();
  const title = obj.title.replace(/[\u0000-\u001f\u007f-\u009f]/g, "").trim();
  if (!title || title.length > 64) invalid();
  let description;
  if (obj.description !== void 0) {
    if (typeof obj.description !== "string") invalid();
    description = obj.description.replace(/[\u0000-\u001f\u007f-\u009f]/g, "").trim().slice(0, 160);
  }
  let theme = "custom";
  if (obj.theme !== void 0) {
    if (typeof obj.theme !== "string" || !VALID_THEMES.has(obj.theme)) invalid();
    theme = obj.theme;
  }
  if (!Array.isArray(obj.size) || obj.size.length !== 3) invalid();
  const width = asInt(obj.size[0], MIN_SCHEMATIC_DIM, MAX_SCHEMATIC_WIDTH);
  const height = asInt(obj.size[1], MIN_SCHEMATIC_DIM, MAX_SCHEMATIC_HEIGHT);
  const length = asInt(obj.size[2], MIN_SCHEMATIC_DIM, MAX_SCHEMATIC_LENGTH);
  if (width * height * length > MAX_SCHEMATIC_VOLUME) invalid();
  if (!obj.palette || typeof obj.palette !== "object" || Array.isArray(obj.palette)) invalid();
  const rawPalette = obj.palette;
  const paletteEntries = Object.entries(rawPalette);
  if (paletteEntries.length === 0 || paletteEntries.length > 48) invalid();
  const palette = {};
  for (const [role, block] of paletteEntries) {
    if (!ROLE_PATTERN.test(role) || typeof block !== "string" || !BLOCK_STATE_PATTERN.test(block)) invalid();
    palette[role] = block;
  }
  if (!Array.isArray(obj.ops) || obj.ops.length === 0 || obj.ops.length > MAX_SCHEMATIC_OPS) invalid();
  const ops = obj.ops.map((entry) => {
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) invalid();
    const o = entry;
    if (typeof o.type !== "string" || !VALID_OPS.has(o.type)) invalid();
    const type = o.type;
    const from = parseVec3(o.from, width - 1, height - 1, length - 1);
    const parsed = { type, from };
    if (o.to !== void 0) parsed.to = parseVec3(o.to, width - 1, height - 1, length - 1);
    if (type !== "carve") {
      if (typeof o.role !== "string" || !(o.role in palette)) invalid();
      parsed.role = o.role;
    }
    if (o.axis !== void 0) {
      if (o.axis !== "x" && o.axis !== "z") invalid();
      parsed.axis = o.axis;
    }
    if (o.radius !== void 0) parsed.radius = asInt(o.radius, 1, 48);
    if (o.height !== void 0) parsed.height = asInt(o.height, 1, height);
    if (o.step !== void 0) parsed.step = asInt(o.step, 1, 24);
    if (o.thickness !== void 0) parsed.thickness = asInt(o.thickness, 1, 8);
    if (typeof o.floor === "boolean") parsed.floor = o.floor;
    if (typeof o.ceiling === "boolean") parsed.ceiling = o.ceiling;
    if (typeof o.mirrorX === "boolean") parsed.mirrorX = o.mirrorX;
    if (typeof o.mirrorZ === "boolean") parsed.mirrorZ = o.mirrorZ;
    if (o.repeatY !== void 0) {
      if (!o.repeatY || typeof o.repeatY !== "object" || Array.isArray(o.repeatY)) invalid();
      const ry = o.repeatY;
      parsed.repeatY = {
        count: asInt(ry.count, 1, 16),
        stepY: asInt(ry.stepY, 1, 32)
      };
    }
    return parsed;
  });
  return {
    slug: obj.slug,
    title,
    ...description ? { description } : {},
    theme,
    size: [width, height, length],
    palette,
    ops
  };
}
function stripBlockProps(blockState) {
  const idx = blockState.indexOf("[");
  return idx >= 0 ? blockState.slice(0, idx) : blockState;
}
function stairBlock(blockState, facing) {
  const base = stripBlockProps(blockState);
  if (base.endsWith("_stairs")) {
    return `${base}[facing=${facing},half=bottom]`;
  }
  return blockState;
}
function compileSchematic(input) {
  const blueprint = validateSchematicBlueprint(input);
  const [width, height, length] = blueprint.size;
  const volume = width * height * length;
  const blocks = new Uint16Array(volume);
  const palette = ["minecraft:air"];
  const roleByPaletteIndex = ["air"];
  const paletteIndex = /* @__PURE__ */ new Map([["minecraft:air", 0]]);
  const intern = (blockState, role) => {
    const existing = paletteIndex.get(blockState);
    if (existing !== void 0) return existing;
    const idx = palette.length;
    palette.push(blockState);
    roleByPaletteIndex.push(role);
    paletteIndex.set(blockState, idx);
    return idx;
  };
  const setVoxel = (x, y, z, blockState, role) => {
    const ix = Math.round(x), iy = Math.round(y), iz = Math.round(z);
    if (ix < 0 || ix >= width || iy < 0 || iy >= height || iz < 0 || iz >= length) return;
    const idx = blockState === "minecraft:air" ? 0 : intern(blockState, role);
    blocks[(iy * length + iz) * width + ix] = idx;
  };
  const placeWithSymmetry = (op, x, y, z, blockState, role) => {
    const xs = op.mirrorX ? [x, width - 1 - x] : [x];
    const zs = op.mirrorZ ? [z, length - 1 - z] : [z];
    for (const px of xs) {
      for (const pz of zs) {
        setVoxel(px, y, pz, blockState, role);
      }
    }
  };
  const runOpOnce = (op, yOffset) => {
    const role = op.role ?? "air";
    const block = op.type === "carve" ? "minecraft:air" : blueprint.palette[role];
    const [fx, fy0, fz] = op.from;
    const [tx, ty0, tz] = op.to ?? op.from;
    const fy = fy0 + yOffset;
    const ty = ty0 + yOffset;
    const minX = Math.min(fx, tx), maxX = Math.max(fx, tx);
    const minY = Math.min(fy, ty), maxY = Math.max(fy, ty);
    const minZ = Math.min(fz, tz), maxZ = Math.max(fz, tz);
    switch (op.type) {
      case "box":
      case "carve": {
        for (let y = minY; y <= maxY; y++)
          for (let z = minZ; z <= maxZ; z++)
            for (let x = minX; x <= maxX; x++)
              placeWithSymmetry(op, x, y, z, block, role);
        break;
      }
      case "hollow_box": {
        const hasFloor = op.floor === true;
        const hasCeiling = op.ceiling === true;
        for (let y = minY; y <= maxY; y++) {
          for (let z = minZ; z <= maxZ; z++) {
            for (let x = minX; x <= maxX; x++) {
              const onWall = x === minX || x === maxX || z === minZ || z === maxZ;
              const onCap = hasFloor && y === minY || hasCeiling && y === maxY;
              if (onWall || onCap) placeWithSymmetry(op, x, y, z, block, role);
            }
          }
        }
        break;
      }
      case "cylinder":
      case "hollow_cylinder": {
        const r = op.radius ?? Math.max(1, Math.floor((maxX - minX) / 2));
        const h = op.height ?? Math.max(1, maxY - minY + 1);
        const thick = op.thickness ?? 1;
        const innerR = Math.max(0, r - thick);
        for (let dy = 0; dy < h; dy++) {
          for (let dz = -r; dz <= r; dz++) {
            for (let dx = -r; dx <= r; dx++) {
              const distSq = dx * dx + dz * dz;
              if (distSq <= r * r + r * 0.4) {
                if (op.type === "cylinder" || distSq >= innerR * innerR) {
                  placeWithSymmetry(op, fx + dx, fy + dy, fz + dz, block, role);
                }
              }
            }
          }
        }
        break;
      }
      case "dome": {
        const r = op.radius ?? Math.max(2, Math.floor((maxX - minX) / 2));
        const thick = op.thickness ?? 1;
        const innerR = Math.max(0, r - thick);
        for (let dy = 0; dy <= r; dy++) {
          for (let dz = -r; dz <= r; dz++) {
            for (let dx = -r; dx <= r; dx++) {
              const distSq = dx * dx + dy * dy + dz * dz;
              if (distSq <= r * r + r * 0.35 && distSq >= innerR * innerR) {
                placeWithSymmetry(op, fx + dx, fy + dy, fz + dz, block, role);
              }
            }
          }
        }
        break;
      }
      case "arch": {
        const axis = op.axis ?? "x";
        const span = axis === "x" ? maxX - minX : maxZ - minZ;
        const archH = Math.max(2, maxY - minY);
        const half = span / 2;
        const thick = op.thickness ?? 1;
        for (let i = 0; i <= span; i++) {
          const norm = half === 0 ? 0 : (i - half) / half;
          const curveY = Math.round(minY + archH * Math.sqrt(Math.max(0, 1 - norm * norm)));
          for (let t = 0; t < thick; t++) {
            for (let y = curveY; y <= maxY; y++) {
              if (axis === "x") placeWithSymmetry(op, minX + i, y, minZ + t, block, role);
              else placeWithSymmetry(op, minX + t, y, minZ + i, block, role);
            }
          }
        }
        break;
      }
      case "pitched_roof": {
        const axis = op.axis ?? "z";
        const span = axis === "z" ? maxX - minX : maxZ - minZ;
        const half = Math.floor(span / 2);
        const layers2 = Math.min(half + 1, Math.max(1, maxY - minY + 1));
        for (let layer = 0; layer < layers2; layer++) {
          const y = minY + layer;
          if (axis === "z") {
            const leftX = minX + layer;
            const rightX = maxX - layer;
            for (let z = minZ; z <= maxZ; z++) {
              placeWithSymmetry(op, leftX, y, z, stairBlock(block, "east"), role);
              placeWithSymmetry(op, rightX, y, z, stairBlock(block, "west"), role);
              if (layer === layers2 - 1 && leftX + 1 <= rightX - 1) {
                for (let x = leftX + 1; x < rightX; x++) placeWithSymmetry(op, x, y, z, block, role);
              }
            }
          } else {
            const frontZ = minZ + layer;
            const backZ = maxZ - layer;
            for (let x = minX; x <= maxX; x++) {
              placeWithSymmetry(op, x, y, frontZ, stairBlock(block, "south"), role);
              placeWithSymmetry(op, x, y, backZ, stairBlock(block, "north"), role);
              if (layer === layers2 - 1 && frontZ + 1 <= backZ - 1) {
                for (let z = frontZ + 1; z < backZ; z++) placeWithSymmetry(op, x, y, z, block, role);
              }
            }
          }
        }
        break;
      }
      case "pagoda_roof": {
        const roofH = Math.max(2, maxY - minY + 1);
        for (let layer = 0; layer < roofH; layer++) {
          const inset = layer === 0 ? 0 : Math.min(layer, Math.floor(Math.min(maxX - minX, maxZ - minZ) / 2));
          const x0 = minX + inset, x1 = maxX - inset;
          const z0 = minZ + inset, z1 = maxZ - inset;
          if (x0 > x1 || z0 > z1) break;
          const y = minY + layer;
          const isTop = layer === roofH - 1 || x1 - x0 <= 2 || z1 - z0 <= 2;
          for (let z = z0; z <= z1; z++) {
            for (let x = x0; x <= x1; x++) {
              const onEdge = x === x0 || x === x1 || z === z0 || z === z1;
              if (!onEdge && !isTop) continue;
              const isCorner = (x === x0 || x === x1) && (z === z0 || z === z1);
              const flareY = layer === 0 && isCorner ? y + 1 : y;
              let b = block;
              if (!isCorner && !isTop) {
                if (x === x0) b = stairBlock(block, "east");
                else if (x === x1) b = stairBlock(block, "west");
                else if (z === z0) b = stairBlock(block, "south");
                else if (z === z1) b = stairBlock(block, "north");
              }
              placeWithSymmetry(op, x, flareY, z, b, role);
            }
          }
        }
        break;
      }
      case "torii_gate": {
        const axis = op.axis ?? "x";
        const span = Math.max(5, axis === "x" ? maxX - minX : maxZ - minZ);
        const gateH = Math.max(6, maxY - minY);
        const inset = Math.max(1, Math.floor(span * 0.2));
        const p1 = inset;
        const p2 = span - inset;
        const put = (along, dy, cross = 0) => {
          if (axis === "x") placeWithSymmetry(op, minX + along, minY + dy, minZ + cross, block, role);
          else placeWithSymmetry(op, minX + cross, minY + dy, minZ + along, block, role);
        };
        for (let dy = 0; dy <= gateH - 1; dy++) {
          put(p1, dy);
          put(p2, dy);
        }
        const nukiY = Math.max(3, gateH - 3);
        for (let a = Math.max(0, p1 - 1); a <= Math.min(span, p2 + 1); a++) put(a, nukiY);
        const mid = Math.floor(span / 2);
        put(mid, nukiY + 1);
        for (let a = 0; a <= span; a++) {
          const isTip = a === 0 || a === span;
          put(a, gateH - 1 + (isTip ? 1 : 0));
          if (a >= 1 && a <= span - 1) put(a, gateH);
        }
        break;
      }
      case "staircase": {
        const axis = op.axis ?? "z";
        const steps = Math.max(1, maxY - minY + 1);
        const dir = axis === "z" ? tz >= fz ? 1 : -1 : tx >= fx ? 1 : -1;
        const facing = axis === "z" ? dir > 0 ? "south" : "north" : dir > 0 ? "east" : "west";
        const sb = stairBlock(block, facing);
        const widthSpan = axis === "z" ? maxX - minX + 1 : maxZ - minZ + 1;
        for (let s = 0; s < steps; s++) {
          const y = minY + s;
          for (let w = 0; w < widthSpan; w++) {
            if (axis === "z") placeWithSymmetry(op, minX + w, y, fz + dir * s, sb, role);
            else placeWithSymmetry(op, fx + dir * s, y, minZ + w, sb, role);
          }
        }
        break;
      }
      case "spiral_stairs": {
        const r = op.radius ?? 3;
        const h = op.height ?? Math.max(4, maxY - minY + 1);
        for (let dy = 0; dy < h; dy++) {
          const angle = dy * Math.PI / 4;
          const dx = Math.round(Math.cos(angle) * r);
          const dz = Math.round(Math.sin(angle) * r);
          placeWithSymmetry(op, fx + dx, fy + dy, fz + dz, block, role);
          const dxIn = Math.round(Math.cos(angle) * Math.max(1, r - 1));
          const dzIn = Math.round(Math.sin(angle) * Math.max(1, r - 1));
          placeWithSymmetry(op, fx + dxIn, fy + dy, fz + dzIn, block, role);
        }
        break;
      }
      case "battlements": {
        const step = Math.max(2, op.step ?? 2);
        for (let x = minX; x <= maxX; x++) {
          placeWithSymmetry(op, x, minY, minZ, block, role);
          placeWithSymmetry(op, x, minY, maxZ, block, role);
          if ((x - minX) % step === 0) {
            placeWithSymmetry(op, x, minY + 1, minZ, block, role);
            placeWithSymmetry(op, x, minY + 1, maxZ, block, role);
          }
        }
        for (let z = minZ; z <= maxZ; z++) {
          placeWithSymmetry(op, minX, minY, z, block, role);
          placeWithSymmetry(op, maxX, minY, z, block, role);
          if ((z - minZ) % step === 0) {
            placeWithSymmetry(op, minX, minY + 1, z, block, role);
            placeWithSymmetry(op, maxX, minY + 1, z, block, role);
          }
        }
        break;
      }
      case "pillar_ring": {
        const step = Math.max(2, op.step ?? 4);
        const placePillar = (px, pz) => {
          for (let y = minY; y <= maxY; y++) placeWithSymmetry(op, px, y, pz, block, role);
        };
        if (op.radius) {
          const count = Math.max(4, Math.round(2 * Math.PI * op.radius / step));
          for (let i = 0; i < count; i++) {
            const a = i / count * Math.PI * 2;
            placePillar(fx + Math.round(Math.cos(a) * op.radius), fz + Math.round(Math.sin(a) * op.radius));
          }
        } else {
          for (let x = minX; x <= maxX; x += step) {
            placePillar(x, minZ);
            placePillar(x, maxZ);
          }
          placePillar(maxX, minZ);
          placePillar(maxX, maxZ);
          for (let z = minZ + step; z < maxZ; z += step) {
            placePillar(minX, z);
            placePillar(maxX, z);
          }
        }
        break;
      }
      case "lantern_line": {
        const step = Math.max(2, op.step ?? 4);
        const dx = tx - fx, dy = ty - fy, dz = tz - fz;
        const dist = Math.max(Math.abs(dx), Math.abs(dy), Math.abs(dz));
        if (dist === 0) {
          placeWithSymmetry(op, fx, fy, fz, block, role);
        } else {
          for (let i = 0; i <= dist; i += step) {
            const t = i / dist;
            placeWithSymmetry(op, fx + dx * t, fy + dy * t, fz + dz * t, block, role);
          }
        }
        break;
      }
    }
  };
  for (const op of blueprint.ops) {
    const count = op.repeatY?.count ?? 1;
    const stepY = op.repeatY?.stepY ?? 0;
    for (let i = 0; i < count; i++) {
      runOpOnce(op, i * stepY);
    }
  }
  const totalCounts = /* @__PURE__ */ new Map();
  const layers = [];
  let totalBlocks = 0;
  for (let y = 0; y < height; y++) {
    const layerCounts = /* @__PURE__ */ new Map();
    let layerTotal = 0;
    const yBase = y * length * width;
    for (let i = 0; i < length * width; i++) {
      const pIdx = blocks[yBase + i];
      if (pIdx === 0) continue;
      layerTotal++;
      totalBlocks++;
      const blockId = stripBlockProps(palette[pIdx]);
      const role = roleByPaletteIndex[pIdx] ?? "block";
      const cur = totalCounts.get(blockId);
      if (cur) cur.count++;
      else totalCounts.set(blockId, { role, count: 1 });
      const lCur = layerCounts.get(blockId);
      if (lCur) lCur.count++;
      else layerCounts.set(blockId, { role, count: 1 });
    }
    layers.push({
      y,
      totalBlocks: layerTotal,
      materials: [...layerCounts.entries()].map(([blockId, info]) => ({ blockId, role: info.role, count: info.count })).sort((a, b) => b.count - a.count)
    });
  }
  const materials = [...totalCounts.entries()].map(([blockId, info]) => ({
    blockId,
    role: info.role,
    count: info.count,
    stacks: Math.floor(info.count / 64),
    remainder: info.count % 64,
    shulkers: Number((info.count / (64 * 27)).toFixed(2))
  })).sort((a, b) => b.count - a.count);
  return {
    slug: blueprint.slug,
    title: blueprint.title,
    description: blueprint.description ?? "",
    width,
    height,
    length,
    palette,
    roleByPaletteIndex,
    blocks,
    totalBlocks,
    materials,
    layers
  };
}
var SCHEMATIC_THEMES = {
  sakura: {
    foundation: "minecraft:cobblestone",
    floor: "minecraft:oak_planks",
    wall: "minecraft:cherry_planks",
    pillar: "minecraft:stripped_spruce_log",
    trim: "minecraft:stone_bricks",
    roof: "minecraft:deepslate_tile_stairs",
    roof_accent: "minecraft:crimson_planks",
    glass: "minecraft:white_stained_glass",
    light: "minecraft:lantern",
    accent: "minecraft:cherry_leaves"
  },
  nordic: {
    foundation: "minecraft:cobblestone",
    floor: "minecraft:spruce_planks",
    wall: "minecraft:stripped_oak_log",
    pillar: "minecraft:spruce_log",
    trim: "minecraft:stone_bricks",
    roof: "minecraft:dark_oak_stairs",
    roof_accent: "minecraft:polished_andesite",
    glass: "minecraft:light_gray_stained_glass",
    light: "minecraft:lantern",
    accent: "minecraft:spruce_leaves"
  },
  blood_moon: {
    foundation: "minecraft:deepslate_bricks",
    floor: "minecraft:polished_blackstone",
    wall: "minecraft:blackstone",
    pillar: "minecraft:obsidian",
    trim: "minecraft:red_nether_bricks",
    roof: "minecraft:polished_blackstone_brick_stairs",
    roof_accent: "minecraft:crying_obsidian",
    glass: "minecraft:red_stained_glass",
    light: "minecraft:soul_lantern",
    accent: "minecraft:crimson_hyphae"
  },
  classic: {
    foundation: "minecraft:stone_bricks",
    floor: "minecraft:oak_planks",
    wall: "minecraft:white_concrete",
    pillar: "minecraft:oak_log",
    trim: "minecraft:chiseled_stone_bricks",
    roof: "minecraft:spruce_stairs",
    roof_accent: "minecraft:bricks",
    glass: "minecraft:glass",
    light: "minecraft:lantern",
    accent: "minecraft:oak_leaves"
  }
};
var SCHEMATIC_PRESETS = {
  sakura_cottage: {
    slug: "sakura_cottage",
    title: "Sakura Survival Cottage",
    description: "Two-story Japanese survival starter home with stone base, curved eaves, porch, and lantern lighting.",
    theme: "sakura",
    size: [17, 14, 15],
    palette: { ...SCHEMATIC_THEMES.sakura },
    ops: [
      { type: "box", from: [1, 0, 1], to: [15, 0, 13], role: "foundation" },
      { type: "box", from: [2, 0, 2], to: [14, 0, 12], role: "floor" },
      { type: "hollow_box", from: [2, 1, 2], to: [14, 4, 12], role: "wall" },
      { type: "pillar_ring", from: [2, 1, 2], to: [14, 5, 12], step: 4, role: "pillar" },
      { type: "box", from: [2, 5, 2], to: [14, 5, 12], role: "trim" },
      { type: "hollow_box", from: [3, 6, 3], to: [13, 8, 11], role: "wall" },
      { type: "pillar_ring", from: [3, 6, 3], to: [13, 8, 11], step: 5, role: "pillar" },
      { type: "carve", from: [7, 1, 2], to: [9, 3, 2] },
      { type: "box", from: [4, 2, 2], to: [5, 3, 2], role: "glass", mirrorX: true },
      { type: "box", from: [5, 7, 3], to: [11, 7, 3], role: "glass", mirrorZ: true },
      { type: "box", from: [2, 2, 5], to: [2, 3, 9], role: "glass", mirrorX: true },
      { type: "staircase", from: [11, 1, 7], to: [11, 5, 11], axis: "z", role: "floor" },
      { type: "pagoda_roof", from: [0, 5, 0], to: [16, 6, 14], role: "roof" },
      { type: "pagoda_roof", from: [1, 9, 1], to: [15, 13, 13], role: "roof" },
      { type: "box", from: [5, 13, 6], to: [11, 13, 8], role: "roof_accent" },
      { type: "lantern_line", from: [2, 4, 1], to: [14, 4, 1], step: 4, role: "light" },
      { type: "box", from: [1, 1, 1], to: [1, 2, 1], role: "accent", mirrorX: true }
    ]
  },
  moonshadow_shrine: {
    slug: "moonshadow_shrine",
    title: "Moonshadow Torii Sanctuary",
    description: "Grand Japanese shrine courtyard with double-tier pagoda hall, crimson Torii entrance, and lantern path.",
    theme: "sakura",
    size: [45, 26, 45],
    palette: {
      ...SCHEMATIC_THEMES.sakura,
      wall: "minecraft:white_concrete",
      roof_accent: "minecraft:red_nether_bricks",
      trim: "minecraft:polished_deepslate"
    },
    ops: [
      { type: "box", from: [2, 0, 2], to: [42, 1, 42], role: "foundation" },
      { type: "box", from: [4, 1, 4], to: [40, 1, 40], role: "trim" },
      { type: "box", from: [19, 1, 2], to: [25, 1, 34], role: "floor" },
      { type: "torii_gate", from: [14, 2, 4], to: [30, 13, 4], axis: "x", role: "roof_accent" },
      { type: "box", from: [10, 2, 16], to: [34, 3, 38], role: "foundation" },
      { type: "hollow_box", from: [12, 4, 18], to: [32, 10, 36], role: "wall", floor: true },
      { type: "pillar_ring", from: [11, 4, 17], to: [33, 10, 37], step: 4, role: "pillar" },
      { type: "carve", from: [19, 4, 18], to: [25, 8, 18] },
      { type: "box", from: [15, 6, 18], to: [17, 8, 18], role: "glass", mirrorX: true },
      { type: "pagoda_roof", from: [8, 10, 14], to: [36, 13, 40], role: "roof" },
      { type: "hollow_box", from: [15, 14, 21], to: [29, 18, 33], role: "wall", floor: true },
      { type: "pillar_ring", from: [15, 14, 21], to: [29, 18, 33], step: 4, role: "pillar" },
      { type: "pagoda_roof", from: [11, 18, 17], to: [33, 24, 37], role: "roof" },
      { type: "box", from: [19, 24, 25], to: [25, 25, 29], role: "roof_accent" },
      { type: "hollow_box", from: [4, 2, 10], to: [9, 6, 15], role: "pillar", mirrorX: true },
      { type: "pagoda_roof", from: [3, 6, 9], to: [10, 9, 16], role: "roof", mirrorX: true },
      { type: "lantern_line", from: [17, 3, 6], to: [17, 3, 16], step: 3, role: "light", mirrorX: true },
      { type: "box", from: [5, 2, 34], to: [8, 5, 37], role: "accent", mirrorX: true }
    ]
  },
  nordic_watchtower: {
    slug: "nordic_watchtower",
    title: "Nordic Watchtower Keep",
    description: "Four-story fortified survival tower with spiral staircase, stone battlements, and timber lookout roof.",
    theme: "nordic",
    size: [21, 34, 21],
    palette: { ...SCHEMATIC_THEMES.nordic },
    ops: [
      { type: "cylinder", from: [10, 0, 10], radius: 9, height: 2, role: "foundation" },
      { type: "hollow_cylinder", from: [10, 2, 10], radius: 8, height: 18, thickness: 2, role: "trim" },
      { type: "cylinder", from: [10, 2, 10], radius: 6, height: 1, role: "floor", repeatY: { count: 4, stepY: 5 } },
      { type: "pillar_ring", from: [10, 2, 10], to: [10, 21, 10], radius: 8, step: 6, role: "pillar" },
      { type: "spiral_stairs", from: [10, 2, 10], radius: 4, height: 20, role: "floor" },
      { type: "carve", from: [9, 2, 2], to: [11, 5, 4] },
      { type: "box", from: [9, 8, 2], to: [11, 10, 3], role: "glass", repeatY: { count: 2, stepY: 6 }, mirrorZ: true },
      { type: "box", from: [2, 20, 2], to: [18, 21, 18], role: "trim" },
      { type: "battlements", from: [2, 22, 2], to: [18, 22, 18], step: 2, role: "foundation" },
      { type: "hollow_box", from: [5, 22, 5], to: [15, 26, 15], role: "wall" },
      { type: "pillar_ring", from: [5, 22, 5], to: [15, 26, 15], step: 5, role: "pillar" },
      { type: "box", from: [7, 23, 5], to: [13, 25, 5], role: "glass", mirrorZ: true },
      { type: "pagoda_roof", from: [3, 27, 3], to: [17, 33, 17], role: "roof" },
      { type: "lantern_line", from: [3, 24, 3], to: [17, 24, 3], step: 7, role: "light", mirrorZ: true }
    ]
  },
  blood_moon_arena: {
    slug: "blood_moon_arena",
    title: "Blood Moon Boss Arena",
    description: "Obsidian colosseum with grand arches, spectator tiers, crimson pillars, and central ritual altar.",
    theme: "blood_moon",
    size: [57, 22, 57],
    palette: { ...SCHEMATIC_THEMES.blood_moon },
    ops: [
      { type: "cylinder", from: [28, 0, 28], radius: 27, height: 2, role: "foundation" },
      { type: "cylinder", from: [28, 1, 28], radius: 20, height: 1, role: "floor" },
      { type: "hollow_cylinder", from: [28, 2, 28], radius: 27, height: 12, thickness: 3, role: "wall" },
      { type: "hollow_cylinder", from: [28, 2, 28], radius: 24, height: 3, thickness: 3, role: "trim" },
      { type: "hollow_cylinder", from: [28, 5, 28], radius: 26, height: 2, thickness: 2, role: "foundation" },
      { type: "pillar_ring", from: [28, 2, 28], to: [28, 17, 28], radius: 25, step: 7, role: "pillar" },
      { type: "pillar_ring", from: [28, 2, 28], to: [28, 12, 28], radius: 18, step: 9, role: "trim" },
      { type: "hollow_cylinder", from: [28, 14, 28], radius: 27, height: 3, thickness: 2, role: "roof_accent" },
      { type: "carve", from: [25, 2, 0], to: [31, 9, 8], mirrorZ: true },
      { type: "carve", from: [0, 2, 25], to: [8, 9, 31], mirrorX: true },
      { type: "arch", from: [24, 5, 1], to: [32, 13, 3], axis: "x", thickness: 3, role: "trim", mirrorZ: true },
      { type: "arch", from: [1, 5, 24], to: [3, 13, 32], axis: "z", thickness: 3, role: "trim", mirrorX: true },
      { type: "cylinder", from: [28, 2, 28], radius: 6, height: 1, role: "trim" },
      { type: "cylinder", from: [28, 3, 28], radius: 3, height: 1, role: "roof_accent" },
      { type: "pillar_ring", from: [28, 3, 28], to: [28, 8, 28], radius: 5, step: 5, role: "accent" },
      { type: "lantern_line", from: [23, 9, 23], to: [33, 9, 23], step: 5, role: "light", mirrorZ: true },
      { type: "dome", from: [28, 14, 28], radius: 8, thickness: 1, role: "glass" }
    ]
  }
};

// src/operation-contract.ts
var writeTools = ["send_message", "save_world", "run_command", "stage_event_scene", "rollback_scene", "stage_schematic"];
var commandTiers = ["world", "moderation", "operator"];
var MAX_FILL_VOLUME = 4096;
var MAX_SCENE_BEATS = 24;
var MAX_SCENE_DURATION_SEC = 300;
var MIN_SCENE_DURATION_SEC = 10;
var MAX_SCENE_SUMMONS = 12;
var tier1World = /* @__PURE__ */ new Set(["time", "weather", "difficulty", "gamerule", "save-all"]);
var tier2Moderation = /* @__PURE__ */ new Set(["kick", "ban", "pardon", "whitelist"]);
var tier3Operator = /* @__PURE__ */ new Set(["gamemode", "tp", "teleport", "give", "summon", "effect", "enchant", "xp", "experience", "title", "playsound", "particle", "setblock", "fill", "bossbar", "tellraw"]);
var sceneThemes = /* @__PURE__ */ new Set(["festival", "boss", "mystery", "rescue", "custom"]);
var modRefVerbs = /* @__PURE__ */ new Set(["summon", "give", "setblock", "fill", "particle", "playsound", "effect", "enchant"]);
var controlPattern2 = /[\u0000-\u001f\u007f-\u009f\u2028\u2029]/;
var suneBossbarId = /^sune:[a-z0-9_.-]{1,48}$/;
var safeTargetPattern = /^(?:@[aprs](?:\[[^\]]{1,64}\])?|[A-Za-z0-9_]{1,16})$/;
var modNamespaceToken = /^([a-z][a-z0-9_-]{1,31}):[a-z0-9_./-]+$/i;
var modSlugPattern = /^[a-z][a-z0-9_-]{1,31}$/;
function parseCoord(token) {
  if (token === "~") return { rel: true, value: 0 };
  const rel = /^~(-?\d+)$/.exec(token);
  if (rel) {
    const n = Number(rel[1]);
    return Number.isSafeInteger(n) && Math.abs(n) <= 3e7 ? { rel: true, value: n } : null;
  }
  if (/^-?\d+$/.test(token)) {
    const n = Number(token);
    return Number.isSafeInteger(n) && Math.abs(n) <= 3e7 ? { rel: false, value: n } : null;
  }
  return null;
}
function validateFillBounds(tokens) {
  if (tokens.length < 8) throw new Error("OPERATION_ARGUMENTS_INVALID");
  const coords = tokens.slice(1, 7).map(parseCoord);
  if (coords.some((c) => !c)) throw new Error("OPERATION_ARGUMENTS_INVALID");
  const [x1, y1, z1, x2, y2, z2] = coords;
  if (x1.rel !== x2.rel || y1.rel !== y2.rel || z1.rel !== z2.rel) throw new Error("OPERATION_ARGUMENTS_INVALID");
  const dx = Math.abs(x2.value - x1.value) + 1, dy = Math.abs(y2.value - y1.value) + 1, dz = Math.abs(z2.value - z1.value) + 1;
  if (dx > MAX_FILL_VOLUME || dy > MAX_FILL_VOLUME || dz > MAX_FILL_VOLUME || dx * dy * dz > MAX_FILL_VOLUME) throw new Error("OPERATION_ARGUMENTS_INVALID");
}
function assertSafeJsonTextNode(node, depth = 0) {
  if (depth > 10) throw new Error("OPERATION_ARGUMENTS_INVALID");
  if (typeof node === "string" || typeof node === "number" || typeof node === "boolean") return;
  if (Array.isArray(node)) {
    for (const item of node) assertSafeJsonTextNode(item, depth + 1);
    return;
  }
  if (!node || typeof node !== "object") throw new Error("OPERATION_ARGUMENTS_INVALID");
  const record = node;
  for (const [key, val] of Object.entries(record)) {
    const lower = key.toLowerCase();
    if (lower === "clickevent" || lower === "click_event") {
      const action = val && typeof val === "object" && !Array.isArray(val) ? String(val.action ?? "").toLowerCase() : "";
      if (!action || ["run_command", "suggest_command", "open_file", "change_page", "copy_to_clipboard"].includes(action)) {
        throw new Error("OPERATION_ARGUMENTS_INVALID");
      }
    }
    if (val !== null && val !== void 0) assertSafeJsonTextNode(val, depth + 1);
  }
}
function validateJsonTextPayload(rawJson) {
  let parsed;
  try {
    parsed = JSON.parse(rawJson);
  } catch {
    throw new Error("OPERATION_ARGUMENTS_INVALID");
  }
  assertSafeJsonTextNode(parsed);
}
function validateBossbarCommand(tokens) {
  const sub = tokens[1]?.toLowerCase();
  if (!sub) throw new Error("OPERATION_ARGUMENTS_INVALID");
  if (sub === "list") {
    if (tokens.length !== 2) throw new Error("OPERATION_ARGUMENTS_INVALID");
    return;
  }
  if (!["add", "set", "remove", "get"].includes(sub)) throw new Error("OPERATION_ARGUMENTS_INVALID");
  const id = tokens[2];
  if (!id || !suneBossbarId.test(id)) throw new Error("OPERATION_ARGUMENTS_INVALID");
  if (sub === "add") {
    if (tokens.length < 4) throw new Error("OPERATION_ARGUMENTS_INVALID");
    validateJsonTextPayload(tokens.slice(3).join(" "));
  } else if (sub === "set") {
    if (tokens.length < 4) throw new Error("OPERATION_ARGUMENTS_INVALID");
    if (tokens[3]?.toLowerCase() === "name") {
      if (tokens.length < 5) throw new Error("OPERATION_ARGUMENTS_INVALID");
      validateJsonTextPayload(tokens.slice(4).join(" "));
    }
  }
}
function validateTellrawCommand(tokens) {
  if (tokens.length < 3 || !safeTargetPattern.test(tokens[1])) throw new Error("OPERATION_ARGUMENTS_INVALID");
  validateJsonTextPayload(tokens.slice(2).join(" "));
}
function extractModNamespaces(rawCommand) {
  const command = rawCommand.trim().replace(/^\/+/, "");
  const tokens = command.split(/\s+/);
  const verb = tokens[0]?.toLowerCase() ?? "";
  if (!modRefVerbs.has(verb)) return [];
  const found = /* @__PURE__ */ new Set();
  for (const tok of tokens.slice(1)) {
    const clean = tok.replace(/[\[{].*$/, "");
    const match = modNamespaceToken.exec(clean);
    if (!match) continue;
    const ns = match[1].toLowerCase();
    if (ns !== "minecraft" && ns !== "sune") found.add(ns);
  }
  return [...found].sort();
}
function classifyMinecraftCommand(raw) {
  if (typeof raw !== "string" || controlPattern2.test(raw) || raw.includes(";")) throw new Error("OPERATION_ARGUMENTS_INVALID");
  let command = raw.trim();
  if (command.startsWith("/")) command = command.slice(1).trim();
  const length = [...command].length;
  if (length < 1 || length > 250) throw new Error("OPERATION_ARGUMENTS_INVALID");
  const tokens = command.split(/\s+/);
  const verb = tokens[0].toLowerCase();
  if (!verb || verb.includes(":")) throw new Error("OPERATION_ARGUMENTS_INVALID");
  if (tier1World.has(verb)) return { tier: "world", command };
  if (tier2Moderation.has(verb)) {
    if ((verb === "kick" || verb === "ban") && (!tokens[1] || /^@[ae](\[|$)/i.test(tokens[1]))) throw new Error("OPERATION_ARGUMENTS_INVALID");
    return { tier: "moderation", command };
  }
  if (tier3Operator.has(verb)) {
    if (verb === "fill") validateFillBounds(tokens);
    if (verb === "bossbar") validateBossbarCommand(tokens);
    if (verb === "tellraw") validateTellrawCommand(tokens);
    return { tier: "operator", command };
  }
  throw new Error("OPERATION_ARGUMENTS_INVALID");
}
var uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
function canonicalSceneBlueprint(args) {
  const allowedKeys = /* @__PURE__ */ new Set(["sceneId", "title", "theme", "durationSec", "guardMobGriefing", "restoreWeather", "modNamespaces", "beats"]);
  if (Object.keys(args).some((k) => !allowedKeys.has(k))) throw new Error("OPERATION_ARGUMENTS_INVALID");
  if (typeof args.sceneId !== "string" || !uuidPattern.test(args.sceneId)) throw new Error("OPERATION_ARGUMENTS_INVALID");
  if (typeof args.title !== "string" || controlPattern2.test(args.title)) throw new Error("OPERATION_ARGUMENTS_INVALID");
  const title = args.title.trim();
  if ([...title].length < 1 || [...title].length > 64) throw new Error("OPERATION_ARGUMENTS_INVALID");
  if (typeof args.theme !== "string" || !sceneThemes.has(args.theme)) throw new Error("OPERATION_ARGUMENTS_INVALID");
  if (typeof args.durationSec !== "number" || !Number.isInteger(args.durationSec) || args.durationSec < MIN_SCENE_DURATION_SEC || args.durationSec > MAX_SCENE_DURATION_SEC) throw new Error("OPERATION_ARGUMENTS_INVALID");
  const guardMobGriefing = args.guardMobGriefing === void 0 ? true : args.guardMobGriefing;
  const restoreWeather = args.restoreWeather === void 0 ? true : args.restoreWeather;
  if (typeof guardMobGriefing !== "boolean" || typeof restoreWeather !== "boolean") throw new Error("OPERATION_ARGUMENTS_INVALID");
  const declaredMods = /* @__PURE__ */ new Set();
  if (args.modNamespaces !== void 0) {
    if (!Array.isArray(args.modNamespaces) || args.modNamespaces.length > 12) throw new Error("OPERATION_ARGUMENTS_INVALID");
    for (const item of args.modNamespaces) {
      if (typeof item !== "string" || !modSlugPattern.test(item) || item === "minecraft" || item === "sune") throw new Error("OPERATION_ARGUMENTS_INVALID");
      declaredMods.add(item);
    }
  }
  if (!Array.isArray(args.beats) || args.beats.length < 1 || args.beats.length > MAX_SCENE_BEATS) throw new Error("OPERATION_ARGUMENTS_INVALID");
  let summonCount = 0;
  const normalizedBeats = [];
  for (let idx = 0; idx < args.beats.length; idx++) {
    const rawBeat = args.beats[idx];
    if (!rawBeat || typeof rawBeat !== "object" || Array.isArray(rawBeat)) throw new Error("OPERATION_ARGUMENTS_INVALID");
    const b = rawBeat;
    if (Object.keys(b).some((k) => !["atSec", "command", "caption"].includes(k))) throw new Error("OPERATION_ARGUMENTS_INVALID");
    if (typeof b.atSec !== "number" || !Number.isInteger(b.atSec) || b.atSec < 0 || b.atSec > args.durationSec) throw new Error("OPERATION_ARGUMENTS_INVALID");
    const classified = classifyMinecraftCommand(b.command);
    if (classified.tier === "moderation") throw new Error("OPERATION_ARGUMENTS_INVALID");
    if (classified.command.split(/\s+/)[0].toLowerCase() === "summon") summonCount += 1;
    for (const ns of extractModNamespaces(classified.command)) declaredMods.add(ns);
    let caption;
    if (b.caption !== void 0) {
      if (typeof b.caption !== "string" || controlPattern2.test(b.caption)) throw new Error("OPERATION_ARGUMENTS_INVALID");
      const trimmed = b.caption.trim();
      if ([...trimmed].length < 1 || [...trimmed].length > 80) throw new Error("OPERATION_ARGUMENTS_INVALID");
      caption = trimmed;
    }
    normalizedBeats.push({ order: idx, beat: { atSec: b.atSec, command: classified.command, ...caption ? { caption } : {} } });
  }
  if (summonCount > MAX_SCENE_SUMMONS) throw new Error("OPERATION_ARGUMENTS_INVALID");
  normalizedBeats.sort((a, b) => a.beat.atSec - b.beat.atSec || a.order - b.order);
  return {
    sceneId: args.sceneId.toLowerCase(),
    title,
    theme: args.theme,
    durationSec: args.durationSec,
    guardMobGriefing,
    restoreWeather,
    modNamespaces: [...declaredMods].sort(),
    beats: normalizedBeats.map((entry) => entry.beat)
  };
}
function canonicalRollbackScene(args) {
  if (Object.keys(args).some((k) => !["sceneId", "reason"].includes(k))) throw new Error("OPERATION_ARGUMENTS_INVALID");
  if (typeof args.sceneId !== "string" || !uuidPattern.test(args.sceneId)) throw new Error("OPERATION_ARGUMENTS_INVALID");
  if (args.reason !== void 0) {
    if (typeof args.reason !== "string" || controlPattern2.test(args.reason)) throw new Error("OPERATION_ARGUMENTS_INVALID");
    const reason = args.reason.trim();
    if ([...reason].length < 1 || [...reason].length > 120) throw new Error("OPERATION_ARGUMENTS_INVALID");
    return { sceneId: args.sceneId.toLowerCase(), reason };
  }
  return { sceneId: args.sceneId.toLowerCase() };
}
function canonicalArguments(tool, input) {
  if (!input || typeof input !== "object" || Array.isArray(input)) throw new Error("OPERATION_ARGUMENTS_INVALID");
  const args = input;
  if (tool === "save_world" && Object.keys(args).length === 0) return {};
  if (tool === "run_command") {
    if (Object.keys(args).join(",") !== "command") throw new Error("OPERATION_ARGUMENTS_INVALID");
    return { command: classifyMinecraftCommand(args.command).command };
  }
  if (tool === "stage_event_scene") return canonicalSceneBlueprint(args);
  if (tool === "rollback_scene") return canonicalRollbackScene(args);
  if (tool === "stage_schematic") return validateSchematicBlueprint(args);
  if (tool !== "send_message" || Object.keys(args).sort().join(",") !== "message,target" || typeof args.message !== "string" || [...args.message].length < 1 || [...args.message].length > 300 || controlPattern2.test(args.message) || !args.target || typeof args.target !== "object" || Array.isArray(args.target) || Object.keys(args.target).join(",") !== "kind" || args.target.kind !== "broadcast") throw new Error("OPERATION_ARGUMENTS_INVALID");
  return { message: args.message, target: { kind: "broadcast" } };
}
function jobHash(job) {
  return createHash("sha256").update(JSON.stringify([
    job.operationId,
    job.connectorId,
    job.connectionId,
    job.deploymentId,
    job.serverId,
    job.bindingVersion,
    job.policyRevision,
    job.tool,
    canonicalArguments(job.tool, job.arguments)
  ])).digest("hex");
}
function validateJob(value, identity2) {
  if (!value || typeof value !== "object") throw new Error("OPERATION_JOB_INVALID");
  const job = value;
  if (![job.operationId, job.serverId, job.connectorId, job.connectionId, job.deploymentId].every((id) => typeof id === "string" && uuidPattern.test(id)) || job.connectorId !== identity2.connectorId || job.connectionId !== identity2.connectionId || job.deploymentId !== identity2.deploymentId || job.bindingVersion !== identity2.bindingVersion || !Number.isSafeInteger(job.policyRevision) || job.policyRevision < 1 || !writeTools.includes(job.tool) || typeof job.expiresAt !== "string" || !Number.isFinite(Date.parse(job.expiresAt)) || job.payloadHash !== jobHash(job) || job.actorLabel !== void 0 && (typeof job.actorLabel !== "string" || job.actorLabel.length < 1 || job.actorLabel.length > 24 || controlPattern2.test(job.actorLabel) || /["\\]/.test(job.actorLabel))) throw new Error("OPERATION_JOB_INVALID");
  canonicalArguments(job.tool, job.arguments);
  return job;
}

// src/rcon-writer.ts
function typedCommand(tool, args) {
  const value = canonicalArguments(tool, args);
  if (tool === "save_world") return "save-all flush";
  if (tool === "run_command") return value.command;
  return "say " + value.message;
}
async function executeRconOperation(options, tool, args, allowedCommandTiers) {
  const command = typedCommand(tool, args);
  if (tool === "run_command" && allowedCommandTiers) {
    const { tier } = classifyMinecraftCommand(command);
    if (!allowedCommandTiers.includes(tier)) return { state: "failed", code: "RCON_NOT_SENT" };
  }
  if (!privateAddress(options.host) || !Number.isInteger(options.port) || options.port < 1 || options.port > 65535 || !options.password || Buffer.byteLength(options.password) > 512 || /[\u0000\r\n]/.test(options.password)) throw new Error("RCON_CONFIGURATION_INVALID");
  return new Promise((resolve3) => {
    const socket = createConnection2({ host: options.host, port: options.port });
    let buffer = Buffer.alloc(0), received = 0, authenticated = false, sent = false, ended = false, sentinel = false, reply = "";
    const finish = (outcome) => {
      if (ended) return;
      ended = true;
      clearTimeout(timer);
      socket.destroy();
      resolve3(outcome);
    };
    const uncertain = () => finish(sent ? { state: "unknown", code: "RCON_OUTCOME_UNKNOWN" } : { state: "failed", code: "RCON_NOT_SENT" });
    const timer = setTimeout(uncertain, options.timeoutMs ?? 5e3);
    socket.on("error", uncertain);
    socket.on("end", uncertain);
    socket.on("connect", () => socket.write(packet(1, 3, options.password)));
    socket.on("data", (chunk) => {
      received += chunk.length;
      if (received > 16384) return uncertain();
      buffer = Buffer.concat([buffer, chunk]);
      while (buffer.length >= 4) {
        const length = buffer.readInt32LE(0);
        if (length < 10 || length > 4096) return uncertain();
        if (buffer.length < length + 4) return;
        const frame = buffer.subarray(0, length + 4);
        buffer = buffer.subarray(length + 4);
        if (frame[length + 2] !== 0 || frame[length + 3] !== 0) return uncertain();
        const id = frame.readInt32LE(4), type = frame.readInt32LE(8);
        if (id === -1) return uncertain();
        if (!authenticated && id === 1 && type === 2) {
          authenticated = true;
          sent = true;
          socket.write(packet(2, 2, command));
        } else if (authenticated && id === 2 && type === 0) {
          reply += frame.subarray(12, length + 2).toString("utf8");
          if (!sentinel) {
            sentinel = true;
            socket.write(packet(3, 2, "list"));
          }
        } else if (authenticated && id === 3 && type === 0) {
          try {
            parsePlayerList(frame.subarray(12, length + 2).toString("utf8"));
          } catch {
            return uncertain();
          }
          const normalized = stripMcFormatting(reply).replace(/\r\n/g, "\n").replace(/\n+$/, "");
          const rejected = /Unknown or incomplete command|Incorrect argument|Unknown command|No player was found|No entity was found|Nothing changed|Unable to|not allowed|permission|Expected|Invalid|Too many blocks|out of the world/i.test(normalized);
          if (tool === "run_command") {
            if (rejected) return finish({ state: "failed", code: "RCON_REJECTED" });
            return finish({ state: "succeeded", code: "RCON_CONFIRMED" });
          }
          const message = tool === "send_message" ? canonicalArguments(tool, args).message : "";
          const saves = ["Saved the game", "Saving the game\nSaved the game", "Saving the game (this may take a moment!)Saved the game", "Saving the game (this may take a moment!)\nSaved the game"];
          const success = tool === "save_world" ? saves.includes(normalized) : ["", "[Server] " + message, "[Rcon] " + message].includes(normalized);
          if (success) return finish({ state: "succeeded", code: "RCON_CONFIRMED" });
          if (rejected) return finish({ state: "failed", code: "RCON_REJECTED" });
          return uncertain();
        }
      }
    });
  });
}
async function sendRconFeedback(options, label) {
  if (!privateAddress(options.host) || !Number.isInteger(options.port) || options.port < 1 || options.port > 65535 || !options.password) return;
  const safe = label.replace(/[\u0000-\u001f\u007f-\u009f"\\]/g, "").trim().slice(0, 60);
  if (!safe) return;
  const titleCmd = `title @a actionbar ${JSON.stringify({ text: "\u2726 Sune: " + safe, color: "gold" })}`;
  const soundCmd = "playsound minecraft:block.note_block.chime master @a ~ ~ ~ 0.6 1.2";
  return new Promise((resolve3) => {
    const socket = createConnection2({ host: options.host, port: options.port });
    let buffer = Buffer.alloc(0), authenticated = false, step = 0, ended = false;
    const done = () => {
      if (ended) return;
      ended = true;
      clearTimeout(timer);
      socket.destroy();
      resolve3();
    };
    const timer = setTimeout(done, options.timeoutMs ?? 2e3);
    socket.on("error", done);
    socket.on("end", done);
    socket.on("connect", () => socket.write(packet(1, 3, options.password)));
    socket.on("data", (chunk) => {
      buffer = Buffer.concat([buffer, chunk]);
      while (buffer.length >= 4) {
        const length = buffer.readInt32LE(0);
        if (length < 10 || length > 4096) return done();
        if (buffer.length < length + 4) return;
        const frame = buffer.subarray(0, length + 4);
        buffer = buffer.subarray(length + 4);
        const id = frame.readInt32LE(4), type = frame.readInt32LE(8);
        if (id === -1) return done();
        if (!authenticated && id === 1 && type === 2) {
          authenticated = true;
          step = 1;
          socket.write(packet(2, 2, titleCmd));
        } else if (authenticated && step === 1 && id === 2 && type === 0) {
          step = 2;
          socket.write(packet(3, 2, soundCmd));
        } else if (authenticated && step === 2 && id === 3 && type === 0) {
          return done();
        }
      }
    });
  });
}
async function runRawRconCommand(options, command) {
  if (!privateAddress(options.host) || !Number.isInteger(options.port) || options.port < 1 || options.port > 65535 || !options.password || Buffer.byteLength(options.password) > 512 || /[\u0000\r\n]/.test(options.password)) throw new Error("RCON_CONFIGURATION_INVALID");
  return new Promise((resolve3, reject) => {
    const socket = createConnection2({ host: options.host, port: options.port });
    let buffer = Buffer.alloc(0), authenticated = false, ended = false, reply = "";
    const done = (err) => {
      if (ended) return;
      ended = true;
      clearTimeout(timer);
      socket.destroy();
      if (err) reject(err);
      else resolve3(stripMcFormatting(reply));
    };
    const timer = setTimeout(() => done(new Error("RCON_TIMEOUT")), options.timeoutMs ?? 4e3);
    socket.on("error", () => done(new Error("RCON_ERROR")));
    socket.on("end", () => done(new Error("RCON_CLOSED")));
    socket.on("connect", () => socket.write(packet(1, 3, options.password)));
    socket.on("data", (chunk) => {
      buffer = Buffer.concat([buffer, chunk]);
      while (buffer.length >= 4) {
        const length = buffer.readInt32LE(0);
        if (length < 10 || length > 4096) return done(new Error("RCON_INVALID_FRAME"));
        if (buffer.length < length + 4) return;
        const frame = buffer.subarray(0, length + 4);
        buffer = buffer.subarray(length + 4);
        const id = frame.readInt32LE(4), type = frame.readInt32LE(8);
        if (id === -1) return done(new Error("RCON_AUTH_FAILED"));
        if (!authenticated && id === 1 && type === 2) {
          authenticated = true;
          socket.write(packet(2, 2, command));
        } else if (authenticated && id === 2 && type === 0) {
          reply += frame.subarray(12, length + 2).toString("utf8");
          return done();
        }
      }
    });
  });
}

// src/server-capabilities.ts
import { readdir as readdir2 } from "node:fs/promises";
import { join } from "node:path";
var MOD_SLUG_RULES = [
  {
    pattern: /cataclysm/i,
    prop: { namespace: "cataclysm", label: "L_Ender's Cataclysm", entityPrefix: "cataclysm:", itemPrefix: "cataclysm:", griefWarning: true }
  },
  {
    pattern: /cobblemon/i,
    prop: { namespace: "cobblemon", label: "Cobblemon", entityPrefix: "cobblemon:", itemPrefix: "cobblemon:", griefWarning: false }
  },
  {
    pattern: /iceandfire|ice_and_fire/i,
    prop: { namespace: "iceandfire", label: "Ice and Fire", entityPrefix: "iceandfire:", itemPrefix: "iceandfire:", griefWarning: true }
  },
  {
    pattern: /mowziesmobs|mowzie/i,
    prop: { namespace: "mowziesmobs", label: "Mowzie's Mobs", entityPrefix: "mowziesmobs:", itemPrefix: "mowziesmobs:", griefWarning: true }
  },
  {
    pattern: /twilightforest|twilight_forest/i,
    prop: { namespace: "twilightforest", label: "The Twilight Forest", entityPrefix: "twilightforest:", itemPrefix: "twilightforest:", griefWarning: true }
  },
  {
    pattern: /mythicmobs|mythic_mobs/i,
    prop: { namespace: "mythicmobs", label: "MythicMobs", entityPrefix: "mythicmobs:", itemPrefix: "mythicmobs:", griefWarning: true }
  }
];
var CURATED_MOD_PROPS = MOD_SLUG_RULES.map((rule) => rule.prop);
var slugPattern = /^[a-z][a-z0-9_-]{1,31}$/;
function normalizeModSlug(raw) {
  const base = raw.replace(/\.jar$/i, "").trim();
  for (const rule of MOD_SLUG_RULES) {
    if (rule.pattern.test(base)) return rule.prop.namespace;
  }
  const token = base.toLowerCase().replace(/-(?:fabric|forge|neoforge|quilt|paper|spigot|mc\d[\d.]*|v?\d[\d.+_-]*).*$/i, "").replace(/[^a-z0-9_-]+/g, "_").replace(/^[^a-z]+/, "").replace(/_+$/, "").slice(0, 32);
  return slugPattern.test(token) ? token : null;
}
function detectLoader(software, rootFiles, hasModsDir, hasPluginsDir) {
  const joined = `${software ?? ""} ${rootFiles.join(" ")}`.toLowerCase();
  if (joined.includes("neoforge")) return "neoforge";
  if (joined.includes("fabric")) return "fabric";
  if (joined.includes("forge")) return "forge";
  if (joined.includes("paper") || joined.includes("purpur") || joined.includes("spigot") || joined.includes("bukkit")) return "paper";
  if (joined.includes("vanilla")) return "vanilla";
  if (hasModsDir) return "fabric";
  if (hasPluginsDir) return "paper";
  return "vanilla";
}
function extractMcVersion(software) {
  if (!software) return null;
  const match = /\b(1\.\d{1,2}(?:\.\d{1,2})?|2\d\.\d{1,2}(?:\.\d{1,2})?)\b/.exec(software);
  return match ? match[1] : null;
}
async function listJarNames(dirPath) {
  try {
    const entries = await readdir2(dirPath, { withFileTypes: true });
    return entries.filter((e) => e.isFile() && /\.jar$/i.test(e.name)).map((e) => e.name);
  } catch {
    return null;
  }
}
async function scanServerCapabilities(options) {
  let rootFiles = [];
  let modsJars = null;
  let pluginsJars = null;
  if (options.serverDir) {
    try {
      const entries = await readdir2(options.serverDir, { withFileTypes: true });
      rootFiles = entries.map((e) => e.name);
    } catch {
      rootFiles = [];
    }
    modsJars = await listJarNames(join(options.serverDir, "mods"));
    pluginsJars = await listJarNames(join(options.serverDir, "plugins"));
  }
  if (!pluginsJars && options.pluginsDir) {
    pluginsJars = await listJarNames(options.pluginsDir);
  }
  const rawNames = [
    ...modsJars ?? [],
    ...pluginsJars ?? [],
    ...options.plugins ?? []
  ];
  const installedSet = /* @__PURE__ */ new Set();
  for (const raw of rawNames) {
    const slug = normalizeModSlug(raw);
    if (slug && slug !== "minecraft" && slug !== "sune") installedSet.add(slug);
  }
  const installedMods = [...installedSet].sort().slice(0, 80);
  const curatedProps = CURATED_MOD_PROPS.filter((prop) => installedSet.has(prop.namespace));
  const loader = detectLoader(options.software, rootFiles, modsJars !== null, pluginsJars !== null || Boolean(options.plugins?.length));
  return {
    loader,
    mcVersion: extractMcVersion(options.software),
    installedMods,
    curatedProps
  };
}

// src/scene-runner.ts
import { appendFile, mkdir } from "node:fs/promises";
import { dirname } from "node:path";
function sceneEntityTag(sceneId) {
  return "sune_scene_" + sceneId.replace(/-/g, "").slice(0, 10);
}
function tagSummonCommand(command, sceneTag) {
  const trimmed = command.trim();
  if (!/^summon\s+/i.test(trimmed)) return trimmed;
  const nbtIdx = trimmed.indexOf("{");
  if (nbtIdx >= 0 && trimmed.endsWith("}")) {
    const head = trimmed.slice(0, nbtIdx).trimEnd();
    const nbt = trimmed.slice(nbtIdx);
    const existingTags = /Tags\s*:\s*\[([^\]]*)\]/i.exec(nbt);
    if (existingTags) {
      const inner = existingTags[1].trim();
      const updatedTags = inner.length ? `Tags:["${sceneTag}",${inner}]` : `Tags:["${sceneTag}"]`;
      return `${head} ${nbt.replace(existingTags[0], updatedTags)}`;
    }
    const innerNbt = nbt.slice(1, -1).trim();
    return innerNbt.length ? `${head} {Tags:["${sceneTag}"],${innerNbt}}` : `${head} {Tags:["${sceneTag}"]}`;
  }
  const tokens = trimmed.split(/\s+/);
  if (tokens.length === 2) return `${trimmed} ~ ~ ~ {Tags:["${sceneTag}"]}`;
  return `${trimmed} {Tags:["${sceneTag}"]}`;
}
function extractBossbarIds(beats) {
  const ids = /* @__PURE__ */ new Set();
  for (const beat of beats) {
    const match = /^bossbar\s+(?:add|set)\s+(sune:[a-z0-9_.-]{1,48})\b/i.exec(beat.command.trim());
    if (match) ids.add(match[1]);
  }
  return [...ids];
}
var SceneRunner = class {
  active = /* @__PURE__ */ new Map();
  sendCommand;
  eventsLogPath;
  timeScaleMs;
  constructor(options) {
    this.sendCommand = options.sendCommand;
    this.eventsLogPath = options.eventsLogPath;
    this.timeScaleMs = options.timeScaleMs ?? 1e3;
  }
  activeSceneIds() {
    return [...this.active.keys()];
  }
  async emit(event) {
    if (!this.eventsLogPath) return;
    try {
      await mkdir(dirname(this.eventsLogPath), { recursive: true });
      await appendFile(this.eventsLogPath, JSON.stringify(event) + "\n", "utf8");
    } catch {
    }
  }
  clearHandle(sceneId) {
    const handle = this.active.get(sceneId);
    if (!handle) return void 0;
    for (const timer of handle.timers) clearTimeout(timer);
    handle.timers.clear();
    this.active.delete(sceneId);
    return handle;
  }
  async runCleanup(handle, removeEntities) {
    for (const id of handle.bossbarIds) {
      await this.sendCommand(`bossbar remove ${id}`).catch(() => {
      });
    }
    if (removeEntities) {
      await this.sendCommand(`kill @e[tag=${handle.sceneTag}]`).catch(() => {
      });
    }
    if (handle.guardMobGriefing) {
      await this.sendCommand("gamerule mobGriefing true").catch(() => {
      });
    }
    if (handle.restoreWeather) {
      await this.sendCommand("weather clear").catch(() => {
      });
    }
  }
  async startScene(blueprint, actorLabel) {
    const sceneId = blueprint.sceneId.toLowerCase();
    this.clearHandle(sceneId);
    const sceneTag = sceneEntityTag(sceneId);
    const bossbarIds = extractBossbarIds(blueprint.beats);
    const handle = {
      sceneId,
      title: blueprint.title,
      sceneTag,
      bossbarIds,
      guardMobGriefing: blueprint.guardMobGriefing,
      restoreWeather: blueprint.restoreWeather,
      timers: /* @__PURE__ */ new Set()
    };
    try {
      if (blueprint.guardMobGriefing) {
        await this.sendCommand("gamerule mobGriefing false");
      }
      const immediateBeats = blueprint.beats.filter((b) => b.atSec === 0);
      for (const beat of immediateBeats) {
        await this.sendCommand(tagSummonCommand(beat.command, sceneTag));
      }
    } catch {
      await this.runCleanup(handle, true);
      return { state: "failed", code: "RCON_NOT_SENT" };
    }
    this.active.set(sceneId, handle);
    await this.emit({
      at: (/* @__PURE__ */ new Date()).toISOString(),
      event: "scene.started",
      sceneId,
      title: blueprint.title,
      theme: blueprint.theme,
      ...actorLabel ? { actor: actorLabel } : {}
    });
    const delayedBeats = blueprint.beats.filter((b) => b.atSec > 0);
    for (const beat of delayedBeats) {
      const delayMs = Math.max(1, beat.atSec * this.timeScaleMs);
      const timer = setTimeout(() => {
        handle.timers.delete(timer);
        if (this.active.get(sceneId) !== handle) return;
        void this.sendCommand(tagSummonCommand(beat.command, sceneTag)).catch(() => {
        });
        void this.emit({
          at: (/* @__PURE__ */ new Date()).toISOString(),
          event: "scene.beat",
          sceneId,
          ...actorLabel ? { actor: actorLabel } : {},
          ...beat.caption ? { caption: beat.caption } : {}
        });
      }, delayMs);
      timer.unref?.();
      handle.timers.add(timer);
    }
    const endMs = Math.max(1, blueprint.durationSec * this.timeScaleMs);
    const endTimer = setTimeout(() => {
      if (this.active.get(sceneId) !== handle) return;
      this.clearHandle(sceneId);
      void this.runCleanup(handle, false).then(
        () => this.emit({
          at: (/* @__PURE__ */ new Date()).toISOString(),
          event: "scene.completed",
          sceneId,
          title: blueprint.title,
          ...actorLabel ? { actor: actorLabel } : {}
        })
      );
    }, endMs);
    endTimer.unref?.();
    handle.timers.add(endTimer);
    return { state: "succeeded", code: "RCON_CONFIRMED" };
  }
  async rollbackScene(args, actorLabel) {
    const sceneId = args.sceneId.toLowerCase();
    const existing = this.clearHandle(sceneId);
    const cleanupTarget = existing ?? {
      sceneTag: sceneEntityTag(sceneId),
      bossbarIds: [`sune:scene_${sceneId.replace(/-/g, "").slice(0, 10)}`],
      guardMobGriefing: true,
      restoreWeather: true
    };
    await this.runCleanup(cleanupTarget, true);
    await this.emit({
      at: (/* @__PURE__ */ new Date()).toISOString(),
      event: "scene.rolled_back",
      sceneId,
      ...existing?.title ? { title: existing.title } : {},
      ...actorLabel ? { actor: actorLabel } : {},
      ...args.reason ? { reason: args.reason } : {}
    });
    return { state: "succeeded", code: "RCON_CONFIRMED" };
  }
  dispose() {
    for (const id of [...this.active.keys()]) {
      this.clearHandle(id);
    }
  }
};

// src/schematic-writer.ts
import { appendFile as appendFile2, mkdir as mkdir2, stat, writeFile } from "node:fs/promises";
import { dirname as dirname2, relative, resolve } from "node:path";

// src/schematic-nbt.ts
import { gzipSync } from "node:zlib";
var MINECRAFT_DATA_VERSION = 3955;
var TAG_END = 0;
var TAG_BYTE = 1;
var TAG_SHORT = 2;
var TAG_INT = 3;
var TAG_LONG = 4;
var TAG_BYTE_ARRAY = 7;
var TAG_STRING = 8;
var TAG_LIST = 9;
var TAG_COMPOUND = 10;
var TAG_LONG_ARRAY = 12;
var NbtWriter = class {
  chunks = [];
  pushU8(v) {
    const b = Buffer.allocUnsafe(1);
    b.writeUInt8(v, 0);
    this.chunks.push(b);
  }
  pushI16(v) {
    const b = Buffer.allocUnsafe(2);
    b.writeInt16BE(v, 0);
    this.chunks.push(b);
  }
  pushI32(v) {
    const b = Buffer.allocUnsafe(4);
    b.writeInt32BE(v, 0);
    this.chunks.push(b);
  }
  pushI64(v) {
    const b = Buffer.allocUnsafe(8);
    b.writeBigInt64BE(v, 0);
    this.chunks.push(b);
  }
  pushStrPayload(str) {
    const bytes = Buffer.from(str, "utf8");
    const len = Buffer.allocUnsafe(2);
    len.writeUInt16BE(bytes.length, 0);
    this.chunks.push(len, bytes);
  }
  pushHeader(tag, name) {
    this.pushU8(tag);
    this.pushStrPayload(name);
  }
  startCompound(name) {
    this.pushHeader(TAG_COMPOUND, name);
  }
  endCompound() {
    this.pushU8(TAG_END);
  }
  byte(name, value) {
    this.pushHeader(TAG_BYTE, name);
    this.pushU8(value & 255);
  }
  short(name, value) {
    this.pushHeader(TAG_SHORT, name);
    this.pushI16(value);
  }
  int(name, value) {
    this.pushHeader(TAG_INT, name);
    this.pushI32(value);
  }
  long(name, value) {
    this.pushHeader(TAG_LONG, name);
    this.pushI64(value);
  }
  string(name, value) {
    this.pushHeader(TAG_STRING, name);
    this.pushStrPayload(value);
  }
  byteArray(name, data) {
    this.pushHeader(TAG_BYTE_ARRAY, name);
    this.pushI32(data.length);
    this.chunks.push(Buffer.from(data));
  }
  longArray(name, data) {
    this.pushHeader(TAG_LONG_ARRAY, name);
    this.pushI32(data.length);
    const buf = Buffer.allocUnsafe(data.length * 8);
    for (let i = 0; i < data.length; i++) buf.writeBigInt64BE(data[i], i * 8);
    this.chunks.push(buf);
  }
  intList(name, values) {
    this.pushHeader(TAG_LIST, name);
    this.pushU8(TAG_INT);
    this.pushI32(values.length);
    for (const v of values) this.pushI32(v);
  }
  emptyCompoundList(name) {
    this.pushHeader(TAG_LIST, name);
    this.pushU8(TAG_COMPOUND);
    this.pushI32(0);
  }
  compoundList(name, count, writeItem) {
    this.pushHeader(TAG_LIST, name);
    this.pushU8(TAG_COMPOUND);
    this.pushI32(count);
    for (let i = 0; i < count; i++) {
      writeItem(this, i);
      this.endCompound();
    }
  }
  toGzipBuffer() {
    return gzipSync(Buffer.concat(this.chunks));
  }
};
function parseBlockState(raw) {
  const bracket = raw.indexOf("[");
  if (bracket < 0) return { name: raw, properties: null };
  const name = raw.slice(0, bracket);
  const inner = raw.slice(bracket + 1, raw.endsWith("]") ? -1 : void 0);
  const props = {};
  for (const part of inner.split(",")) {
    const eq = part.indexOf("=");
    if (eq > 0) props[part.slice(0, eq)] = part.slice(eq + 1);
  }
  return { name, properties: Object.keys(props).length ? props : null };
}
function writePaletteEntry(w, blockState) {
  const parsed = parseBlockState(blockState);
  w.string("Name", parsed.name);
  if (parsed.properties) {
    w.startCompound("Properties");
    for (const [k, v] of Object.entries(parsed.properties)) w.string(k, v);
    w.endCompound();
  }
}
function encodeSpongeSchem(compiled) {
  const w = new NbtWriter();
  w.startCompound("Schematic");
  w.int("Version", 2);
  w.int("DataVersion", MINECRAFT_DATA_VERSION);
  w.short("Width", compiled.width);
  w.short("Height", compiled.height);
  w.short("Length", compiled.length);
  w.int("PaletteMax", compiled.palette.length);
  w.startCompound("Palette");
  for (let i = 0; i < compiled.palette.length; i++) {
    w.int(compiled.palette[i], i);
  }
  w.endCompound();
  const varintBytes = [];
  for (let i = 0; i < compiled.blocks.length; i++) {
    let val = compiled.blocks[i];
    while (val >= 128) {
      varintBytes.push(val & 127 | 128);
      val >>>= 7;
    }
    varintBytes.push(val);
  }
  w.byteArray("BlockData", Uint8Array.from(varintBytes));
  w.startCompound("Metadata");
  w.string("Name", compiled.title);
  w.string("Author", "Sune Schematic Architect");
  w.long("Date", BigInt(Date.now()));
  w.endCompound();
  w.endCompound();
  return w.toGzipBuffer();
}
function encodeLitematic(compiled) {
  const volume = compiled.width * compiled.height * compiled.length;
  const bits = Math.max(2, Math.ceil(Math.log2(Math.max(2, compiled.palette.length))));
  const totalLongs = Math.ceil(volume * bits / 64);
  const packed = new Array(totalLongs).fill(0n);
  for (let idx = 0; idx < volume; idx++) {
    const val = BigInt(compiled.blocks[idx]);
    if (val === 0n) continue;
    const bitIndex = idx * bits;
    const startLong = Math.floor(bitIndex / 64);
    const startOffset = bitIndex % 64;
    packed[startLong] = BigInt.asIntN(64, BigInt.asUintN(64, packed[startLong]) | val << BigInt(startOffset));
    if (startOffset + bits > 64) {
      const spill = val >> BigInt(64 - startOffset);
      packed[startLong + 1] = BigInt.asIntN(64, BigInt.asUintN(64, packed[startLong + 1]) | spill);
    }
  }
  const now = BigInt(Date.now());
  const w = new NbtWriter();
  w.startCompound("");
  w.int("Version", 6);
  w.int("SubVersion", 1);
  w.int("MinecraftDataVersion", MINECRAFT_DATA_VERSION);
  w.startCompound("Metadata");
  w.string("Author", "Sune Schematic Architect");
  w.string("Name", compiled.title);
  w.string("Description", compiled.description || "Generated by Sune Parametric Architect");
  w.int("RegionCount", 1);
  w.int("TotalBlocks", compiled.totalBlocks);
  w.int("TotalVolume", volume);
  w.long("TimeCreated", now);
  w.long("TimeModified", now);
  w.startCompound("EnclosingSize");
  w.int("x", compiled.width);
  w.int("y", compiled.height);
  w.int("z", compiled.length);
  w.endCompound();
  w.endCompound();
  w.startCompound("Regions");
  w.startCompound("Main");
  w.startCompound("Position");
  w.int("x", 0);
  w.int("y", 0);
  w.int("z", 0);
  w.endCompound();
  w.startCompound("Size");
  w.int("x", compiled.width);
  w.int("y", compiled.height);
  w.int("z", compiled.length);
  w.endCompound();
  w.compoundList("BlockStatePalette", compiled.palette.length, (writer, i) => {
    writePaletteEntry(writer, compiled.palette[i]);
  });
  w.longArray("BlockStates", packed);
  w.emptyCompoundList("Entities");
  w.emptyCompoundList("TileEntities");
  w.emptyCompoundList("PendingBlockTicks");
  w.emptyCompoundList("PendingFluidTicks");
  w.endCompound();
  w.endCompound();
  w.endCompound();
  return w.toGzipBuffer();
}
function encodeStructureSubVolume(compiled, x0, y0, z0, wSize, hSize, lSize) {
  const localPalette = [];
  const localIndex = /* @__PURE__ */ new Map();
  const entries = [];
  for (let dy = 0; dy < hSize; dy++) {
    const y = y0 + dy;
    for (let dz = 0; dz < lSize; dz++) {
      const z = z0 + dz;
      for (let dx = 0; dx < wSize; dx++) {
        const x = x0 + dx;
        const pIdx = compiled.blocks[(y * compiled.length + z) * compiled.width + x];
        if (pIdx === 0) continue;
        let state = localIndex.get(pIdx);
        if (state === void 0) {
          state = localPalette.length;
          localPalette.push(compiled.palette[pIdx]);
          localIndex.set(pIdx, state);
        }
        entries.push({ x: dx, y: dy, z: dz, state });
      }
    }
  }
  const w = new NbtWriter();
  w.startCompound("");
  w.int("DataVersion", MINECRAFT_DATA_VERSION);
  w.intList("size", [wSize, hSize, lSize]);
  w.compoundList("palette", localPalette.length, (writer, i) => {
    writePaletteEntry(writer, localPalette[i]);
  });
  w.compoundList("blocks", entries.length, (writer, i) => {
    const item = entries[i];
    writer.intList("pos", [item.x, item.y, item.z]);
    writer.int("state", item.state);
  });
  w.emptyCompoundList("entities");
  w.endCompound();
  return w.toGzipBuffer();
}
function encodeStructureNbt(compiled) {
  return encodeStructureSubVolume(compiled, 0, 0, 0, compiled.width, compiled.height, compiled.length);
}
function encodeTiledStructureNbt(compiled, maxTile = 48) {
  if (compiled.width <= maxTile && compiled.height <= maxTile && compiled.length <= maxTile) {
    return [{ suffix: "", offset: [0, 0, 0], buffer: encodeStructureNbt(compiled) }];
  }
  const tiles = [];
  let ty = 0;
  for (let y0 = 0; y0 < compiled.height; y0 += maxTile, ty++) {
    let tz = 0;
    for (let z0 = 0; z0 < compiled.length; z0 += maxTile, tz++) {
      let tx = 0;
      for (let x0 = 0; x0 < compiled.width; x0 += maxTile, tx++) {
        const wSize = Math.min(maxTile, compiled.width - x0);
        const hSize = Math.min(maxTile, compiled.height - y0);
        const lSize = Math.min(maxTile, compiled.length - z0);
        tiles.push({
          suffix: `_x${tx}_y${ty}_z${tz}`,
          offset: [x0, y0, z0],
          buffer: encodeStructureSubVolume(compiled, x0, y0, z0, wSize, hSize, lSize)
        });
      }
    }
  }
  return tiles;
}

// src/schematic-writer.ts
var SAFE_SLUG = /^[a-z0-9][a-z0-9_-]{1,47}$/;
async function dirExists(path) {
  try {
    return (await stat(path)).isDirectory();
  } catch {
    return false;
  }
}
function assertContained(rootDir, targetPath) {
  const root = resolve(rootDir);
  const resolved = resolve(root, targetPath);
  const rel = relative(root, resolved);
  if (!rel || rel.startsWith("..") || rel.includes("..")) {
    throw new Error("SCHEMATIC_PATH_TRAVERSAL_BLOCKED");
  }
  return resolved;
}
async function safeWrite(rootDir, relPath, data, written) {
  const fullPath = assertContained(rootDir, relPath);
  await mkdir2(dirname2(fullPath), { recursive: true });
  await writeFile(fullPath, data);
  written.push(relPath.replace(/\\/g, "/"));
}
async function writeStagedSchematicFiles(serverDir, rawBlueprint, options) {
  const blueprint = validateSchematicBlueprint(rawBlueprint);
  if (!SAFE_SLUG.test(blueprint.slug)) throw new Error("SCHEMATIC_SLUG_INVALID");
  const compiled = compileSchematic(blueprint);
  const schemBuf = encodeSpongeSchem(compiled);
  const litematicBuf = encodeLitematic(compiled);
  const nbtBuf = encodeStructureNbt(compiled);
  const tiledNbt = encodeTiledStructureNbt(compiled);
  const fileStem = `sune_${compiled.slug}`;
  const writtenFiles = [];
  const loadHints = [];
  await safeWrite(serverDir, `sune-schematics/${fileStem}.schem`, schemBuf, writtenFiles);
  await safeWrite(serverDir, `sune-schematics/${fileStem}.litematic`, litematicBuf, writtenFiles);
  await safeWrite(serverDir, `sune-schematics/${fileStem}.nbt`, nbtBuf, writtenFiles);
  if (await dirExists(resolve(serverDir, "plugins/WorldEdit")) || await dirExists(resolve(serverDir, "plugins/FastAsyncWorldEdit"))) {
    const weFolder = await dirExists(resolve(serverDir, "plugins/FastAsyncWorldEdit")) ? "plugins/FastAsyncWorldEdit/schematics" : "plugins/WorldEdit/schematics";
    await safeWrite(serverDir, `${weFolder}/${fileStem}.schem`, schemBuf, writtenFiles);
    loadHints.push(`//schem load ${fileStem} && //paste`);
  } else if (await dirExists(resolve(serverDir, "config/worldedit"))) {
    await safeWrite(serverDir, `config/worldedit/schematics/${fileStem}.schem`, schemBuf, writtenFiles);
    loadHints.push(`//schem load ${fileStem} && //paste`);
  }
  if (await dirExists(resolve(serverDir, "schematics"))) {
    await safeWrite(serverDir, `schematics/${fileStem}.nbt`, nbtBuf, writtenFiles);
    await safeWrite(serverDir, `schematics/${fileStem}.litematic`, litematicBuf, writtenFiles);
    loadHints.push(`Litematica/Create: ${fileStem}`);
  }
  if (await dirExists(resolve(serverDir, "world"))) {
    for (const tile of tiledNbt) {
      await safeWrite(serverDir, `world/generated/sune/structures/${compiled.slug}${tile.suffix}.nbt`, tile.buffer, writtenFiles);
    }
    loadHints.push(
      tiledNbt.length === 1 ? `Structure Block: sune:${compiled.slug}` : `Structure Block (${tiledNbt.length} tiles): sune:${compiled.slug}_x0_y0_z0`
    );
  }
  if (!loadHints.length) {
    loadHints.push(`sune-schematics/${fileStem}.litematic`);
  }
  if (options?.eventsLogPath) {
    await mkdir2(dirname2(options.eventsLogPath), { recursive: true });
    await appendFile2(
      options.eventsLogPath,
      JSON.stringify({
        ts: (/* @__PURE__ */ new Date()).toISOString(),
        event: "schematic.staged",
        slug: compiled.slug,
        title: compiled.title,
        totalBlocks: compiled.totalBlocks,
        dimensions: [compiled.width, compiled.height, compiled.length],
        actor: options.actorLabel ?? "Sora",
        hint: loadHints[0]
      }) + "\n",
      "utf8"
    ).catch(() => {
    });
  }
  return {
    slug: compiled.slug,
    title: compiled.title,
    dimensions: [compiled.width, compiled.height, compiled.length],
    totalBlocks: compiled.totalBlocks,
    writtenFiles,
    loadHints
  };
}

// src/connector-client.ts
var secret = /^[A-Za-z0-9_-]{43}$/;
var uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
var failure = (code) => new Error(code);
var DeliveryError = class extends Error {
  constructor(status, retryAfter = 0) {
    super(status === 401 ? "CREDENTIAL_REJECTED" : status === 409 ? "CONNECTOR_CONFLICT" : status === 429 ? "SUNE_RATE_LIMITED" : "SUNE_REQUEST_REJECTED");
    this.status = status;
    this.retryAfter = retryAfter;
  }
  status;
  retryAfter;
  get transient() {
    return this.status === 408 || this.status === 429 || this.status >= 500;
  }
};
function retryDelay(failures, retryAfter = 0, random = Math.random) {
  const ceiling = Math.min(12e4, 1e4 * 2 ** Math.min(Math.max(failures - 1, 0), 4));
  return Math.max(Math.floor(ceiling * (0.5 + random() * 0.5)), Math.min(12e4, Math.max(0, retryAfter)));
}
async function save(file, settings) {
  const temporary = file + "." + randomUUID() + ".tmp", handle = await open2(temporary, "wx", 384);
  try {
    await handle.writeFile(JSON.stringify(settings, null, 2) + "\n");
    await handle.sync();
  } finally {
    await handle.close();
  }
  try {
    await rename(temporary, file);
  } finally {
    await unlink(temporary).catch(() => {
    });
  }
  if (process.platform !== "win32") {
    const directory = await open2(dirname3(file), "r");
    try {
      await directory.sync();
    } finally {
      await directory.close();
    }
  }
}
async function request(origin, path, signal, credential, body, onHeaders) {
  const response = await fetch(origin + path, {
    method: body === void 0 ? "GET" : "POST",
    redirect: "error",
    signal: AbortSignal.any([signal, AbortSignal.timeout(8e3)]),
    headers: { ...body === void 0 ? {} : { "content-type": "application/json" }, ...credential ? { authorization: "Bearer " + credential } : {} },
    ...body === void 0 ? {} : { body: JSON.stringify(body) }
  });
  if (!response.ok) {
    const header = response.headers.get("retry-after"), seconds = header && /^\d{1,6}$/.test(header) ? Number(header) : 0;
    await response.body?.cancel();
    throw new DeliveryError(response.status, seconds * 1e3);
  }
  onHeaders?.(response.headers);
  if (response.status === 204) return void 0;
  if (!response.body || Number(response.headers.get("content-length")) > 16384) {
    await response.body?.cancel();
    throw failure("SUNE_RESPONSE_INVALID");
  }
  const reader = response.body.getReader(), chunks = [];
  let size = 0;
  try {
    while (true) {
      const part = await reader.read();
      if (part.done) break;
      size += part.value.byteLength;
      if (size > 16384) throw failure("SUNE_RESPONSE_INVALID");
      chunks.push(part.value);
    }
  } finally {
    await reader.cancel().catch(() => {
    });
    reader.releaseLock();
  }
  try {
    return JSON.parse(Buffer.concat(chunks, size).toString("utf8")).data;
  } catch {
    throw failure("SUNE_RESPONSE_INVALID");
  }
}
function identity(value, settings) {
  if (!value || typeof value !== "object") throw failure("SUNE_RESPONSE_INVALID");
  const row = value;
  if (!uuid.test(row.connectorId ?? "") || !uuid.test(row.connectionId ?? "") || row.deploymentId !== settings.deploymentId || row.pollSeconds !== 10 || !Number.isInteger(row.bindingVersion) || row.bindingVersion < 1 || !Number.isInteger(row.generation) || row.generation < 1 || typeof row.expiresAt !== "string" || !Number.isFinite(Date.parse(row.expiresAt)) || Date.parse(row.expiresAt) <= Date.now() || settings.connectorId && row.connectorId !== settings.connectorId || settings.connectionId && row.connectionId !== settings.connectionId || settings.bindingVersion && row.bindingVersion !== settings.bindingVersion || settings.generation && row.generation < settings.generation) throw failure("SUNE_RESPONSE_INVALID");
  return row;
}
function metadata(settings, row) {
  settings.connectorId = row.connectorId;
  settings.connectionId = row.connectionId;
  settings.bindingVersion = row.bindingVersion;
  settings.generation = row.generation;
  settings.expiresAt = row.expiresAt;
}
async function maintainCredential(file, settings, signal, refresh, forceRotate) {
  const path = "/api/v1/connectors/" + settings.connectorId;
  if (settings.pendingRotation) {
    const pending = settings.pendingRotation;
    let result;
    try {
      result = identity(await request(settings.origin, path + "/identity", signal, pending.nextCredential), settings);
    } catch (error) {
      if (!(error instanceof DeliveryError) || error.status !== 401) throw error;
    }
    if (!result) {
      identity(await request(settings.origin, path + "/identity", signal, settings.credential), settings);
      result = identity(await request(settings.origin, path + "/credential-rotations", signal, settings.credential, { ...pending, deploymentId: settings.deploymentId }), settings);
    }
    metadata(settings, result);
    settings.credential = pending.nextCredential;
    delete settings.pendingRotation;
    await save(file, settings);
    return true;
  }
  if (refresh || !settings.expiresAt) {
    metadata(settings, identity(await request(settings.origin, path + "/identity", signal, settings.credential), settings));
    await save(file, settings);
  }
  if (forceRotate || Date.parse(settings.expiresAt) - Date.now() <= 864e5) {
    settings.pendingRotation = { rotationId: randomUUID(), nextCredential: randomBytes(32).toString("base64url") };
    await save(file, settings);
    return maintainCredential(file, settings, signal, false, false);
  }
  return false;
}
function configuredCommandTiers(settings) {
  if (settings.allowApprovedWrites !== true) return [];
  if (settings.allowedCommandTiers === void 0) return ["world"];
  return [...new Set(settings.allowedCommandTiers)];
}
async function load(file) {
  if ((await stat2(file)).size > 65536) throw failure("CONNECTOR_SETTINGS_INVALID");
  const settings = JSON.parse(await readFile(file, "utf8"));
  if (!settings || typeof settings !== "object" || typeof settings.origin !== "string" || typeof settings.rconHost !== "string" || !Number.isInteger(settings.rconPort) || settings.rconPort < 1 || settings.rconPort > 65535 || typeof settings.rconPassword !== "string" || !settings.rconPassword || settings.credential !== void 0 && !secret.test(settings.credential) || settings.connectorId !== void 0 && !uuid.test(settings.connectorId) || settings.enrollmentCode !== void 0 && !secret.test(settings.enrollmentCode) || settings.deploymentId !== void 0 && !uuid.test(settings.deploymentId) || settings.sequence !== void 0 && (!/^(0|[1-9][0-9]{0,18})$/.test(settings.sequence) || BigInt(settings.sequence) > 9223372036854775807n) || settings.pendingRotation !== void 0 && (!settings.credential || !settings.connectorId || !uuid.test(settings.pendingRotation?.rotationId ?? "") || !secret.test(settings.pendingRotation?.nextCredential ?? ""))) throw failure("CONNECTOR_SETTINGS_INVALID");
  const url = new URL(settings.origin);
  if (url.username || url.password || url.pathname !== "/" || url.search || url.hash || url.protocol !== "https:" && !(process.env.SUNE_CONNECTOR_LOCAL_TEST === "true" && url.protocol === "http:" && ["127.0.0.1", "[::1]"].includes(url.hostname))) throw failure("SUNE_ORIGIN_INVALID");
  settings.origin = url.origin;
  if (settings.credential && !settings.connectorId) throw failure("CONNECTOR_SETTINGS_INVALID");
  if (settings.connectionId !== void 0 && !uuid.test(settings.connectionId) || settings.bindingVersion !== void 0 && (!Number.isInteger(settings.bindingVersion) || settings.bindingVersion < 1) || settings.generation !== void 0 && (!Number.isInteger(settings.generation) || settings.generation < 1) || settings.expiresAt !== void 0 && (typeof settings.expiresAt !== "string" || !Number.isFinite(Date.parse(settings.expiresAt)))) throw failure("CONNECTOR_SETTINGS_INVALID");
  if (!settings.deploymentId) {
    if (settings.credential) throw failure("CONNECTOR_SETTINGS_INVALID");
    settings.deploymentId = randomUUID();
    await save(file, settings);
  }
  if (settings.allowApprovedWrites !== void 0 && typeof settings.allowApprovedWrites !== "boolean") throw failure("CONNECTOR_SETTINGS_INVALID");
  if (settings.collectDiagnostics !== void 0 && typeof settings.collectDiagnostics !== "boolean") throw failure("CONNECTOR_SETTINGS_INVALID");
  if (settings.inGameFeedback !== void 0 && typeof settings.inGameFeedback !== "boolean") throw failure("CONNECTOR_SETTINGS_INVALID");
  if (settings.logFilePath !== void 0 && (typeof settings.logFilePath !== "string" || settings.logFilePath.length > 512)) throw failure("CONNECTOR_SETTINGS_INVALID");
  if (settings.pluginsDir !== void 0 && (typeof settings.pluginsDir !== "string" || settings.pluginsDir.length > 512)) throw failure("CONNECTOR_SETTINGS_INVALID");
  if (settings.serverDir !== void 0 && (typeof settings.serverDir !== "string" || settings.serverDir.length > 512)) throw failure("CONNECTOR_SETTINGS_INVALID");
  if (settings.eventsLogPath !== void 0 && (typeof settings.eventsLogPath !== "string" || settings.eventsLogPath.length > 512)) throw failure("CONNECTOR_SETTINGS_INVALID");
  if (settings.allowedCommandTiers !== void 0 && (!Array.isArray(settings.allowedCommandTiers) || settings.allowedCommandTiers.some((tier) => !commandTiers.includes(tier)))) throw failure("CONNECTOR_SETTINGS_INVALID");
  if (settings.pendingOperation) {
    const pending = settings.pendingOperation;
    if (!settings.connectorId || !settings.connectionId || !settings.bindingVersion || !uuid.test(pending.executionId) || !["intent", "executing", "receipt"].includes(pending.phase) || pending.phase === "receipt" && (!pending.outcome || !["succeeded", "failed", "unknown"].includes(pending.outcome.state) || !["RCON_CONFIRMED", "RCON_REJECTED", "RCON_NOT_SENT", "RCON_OUTCOME_UNKNOWN", "CONNECTOR_RECOVERY_UNKNOWN"].includes(pending.outcome.code))) throw failure("CONNECTOR_SETTINGS_INVALID");
    validateJob(pending.job, { connectorId: settings.connectorId, connectionId: settings.connectionId, deploymentId: settings.deploymentId, bindingVersion: settings.bindingVersion });
  }
  return settings;
}
async function approvedOperation(file, settings, signal, sceneRunner, serverDir, eventsLogPath) {
  const path = "/api/v1/connectors/" + settings.connectorId;
  if (!settings.pendingOperation && settings.allowApprovedWrites === true) {
    const value = await request(settings.origin, path + "/jobs/poll", signal, settings.credential, { deploymentId: settings.deploymentId });
    if (value === null) return false;
    const job = validateJob(value, { connectorId: settings.connectorId, connectionId: settings.connectionId, deploymentId: settings.deploymentId, bindingVersion: settings.bindingVersion });
    settings.pendingOperation = { job, executionId: randomUUID(), phase: "intent" };
    await save(file, settings);
  }
  const pending = settings.pendingOperation;
  if (!pending) return false;
  const jobPath = path + "/jobs/" + pending.job.operationId;
  let freshPermit = false, deadline = 0;
  if (pending.phase === "intent") {
    const started = Date.now();
    const result = await request(settings.origin, jobPath + "/start", signal, settings.credential, { deploymentId: settings.deploymentId, executionId: pending.executionId, payloadHash: pending.job.payloadHash });
    if (!result || typeof result.execute !== "boolean" || typeof result.state !== "string") throw failure("OPERATION_PERMIT_INVALID");
    if (result.execute) {
      deadline = Date.parse(result.deadline ?? "");
      freshPermit = settings.allowApprovedWrites === true && !signal.aborted && Date.now() - started < 5e3 && deadline > Date.now() && deadline <= Date.now() + 35e3;
      pending.phase = "executing";
      await save(file, settings);
    } else if (["executing", "unknown"].includes(result.state)) pending.phase = "executing";
    else if (["expired", "rejected", "canceled", "succeeded", "failed"].includes(result.state)) {
      delete settings.pendingOperation;
      await save(file, settings);
      return true;
    } else throw failure("OPERATION_PERMIT_INVALID");
  }
  if (pending.phase === "executing") {
    const tiers = configuredCommandTiers(settings);
    if (!(freshPermit && deadline > Date.now() && !signal.aborted)) {
      pending.outcome = { state: "unknown", code: "CONNECTOR_RECOVERY_UNKNOWN" };
    } else if (pending.job.tool === "stage_event_scene") {
      pending.outcome = tiers.includes("operator") ? await sceneRunner.startScene(pending.job.arguments, pending.job.actorLabel) : { state: "failed", code: "RCON_NOT_SENT" };
    } else if (pending.job.tool === "rollback_scene") {
      pending.outcome = await sceneRunner.rollbackScene(pending.job.arguments, pending.job.actorLabel);
    } else if (pending.job.tool === "stage_schematic") {
      if (!tiers.includes("operator")) {
        pending.outcome = { state: "failed", code: "RCON_NOT_SENT" };
      } else {
        try {
          const targetRoot = serverDir ?? dirname3(file);
          const staged = await writeStagedSchematicFiles(targetRoot, pending.job.arguments, {
            ...eventsLogPath ? { eventsLogPath } : {},
            ...pending.job.actorLabel ? { actorLabel: pending.job.actorLabel } : {}
          });
          pending.outcome = { state: "succeeded", code: "RCON_CONFIRMED" };
          const hint = staged.loadHints[0] ?? `sune_${staged.slug}.litematic`;
          await sendRconFeedback(
            { host: settings.rconHost, port: settings.rconPort, password: settings.rconPassword },
            `[Sune Schematic] ${staged.title} (${staged.totalBlocks} blocks) -> ${hint}`
          ).catch(() => {
          });
        } catch {
          pending.outcome = { state: "failed", code: "RCON_REJECTED" };
        }
      }
    } else {
      pending.outcome = await executeRconOperation({ host: settings.rconHost, port: settings.rconPort, password: settings.rconPassword }, pending.job.tool, pending.job.arguments, tiers);
    }
    pending.phase = "receipt";
    await save(file, settings);
    if (settings.inGameFeedback === true && pending.outcome?.state === "succeeded" && pending.job.tool !== "send_message" && pending.job.tool !== "stage_schematic") {
      const cmdLabel = pending.job.tool === "save_world" ? "save-all" : pending.job.tool === "stage_event_scene" ? pending.job.arguments.title : pending.job.tool === "rollback_scene" ? "rollback scene" : pending.job.arguments.command ?? pending.job.tool;
      const label = pending.job.actorLabel ? `[${pending.job.actorLabel}] ${cmdLabel}` : cmdLabel;
      await sendRconFeedback({ host: settings.rconHost, port: settings.rconPort, password: settings.rconPassword }, label).catch(() => {
      });
    }
  }
  if (pending.phase === "receipt") {
    const result = await request(settings.origin, jobPath + "/result", signal, settings.credential, { deploymentId: settings.deploymentId, executionId: pending.executionId, outcome: pending.outcome });
    if (result?.id !== pending.job.operationId || result.state !== pending.outcome?.state || result.resultCode !== pending.outcome?.code) throw failure("OPERATION_RECEIPT_INVALID");
    delete settings.pendingOperation;
    await save(file, settings);
  }
  return true;
}
async function run(file, options) {
  const settings = await load(file);
  let failures = 0, refresh = true, forceRotate = options.rotate === true;
  const serverDir = options.serverDir ?? settings.serverDir ?? process.env.SUNE_SERVER_DIR;
  const eventsLogPath = options.eventsLogPath ?? settings.eventsLogPath ?? process.env.SUNE_EVENTS_LOG;
  const sceneRunner = new SceneRunner({
    sendCommand: async (cmd) => {
      await runRawRconCommand({ host: settings.rconHost, port: settings.rconPort, password: settings.rconPassword }, cmd);
    },
    ...eventsLogPath ? { eventsLogPath } : {}
  });
  try {
    while (!options.signal.aborted) {
      let delay = 18e3;
      try {
        if (!settings.credential) {
          if (!settings.enrollmentCode) throw failure("ENROLLMENT_CODE_REQUIRED");
          const value = await request(settings.origin, "/api/v1/connectors/enroll", options.signal, void 0, { code: settings.enrollmentCode, deploymentId: settings.deploymentId });
          const row = identity(value, settings), credential = value.credential;
          if (!credential || !secret.test(credential)) throw failure("SUNE_RESPONSE_INVALID");
          metadata(settings, row);
          settings.credential = credential;
          settings.sequence = "0";
          delete settings.enrollmentCode;
          await save(file, settings);
          refresh = false;
        }
        if (await maintainCredential(file, settings, options.signal, refresh, forceRotate)) forceRotate = false;
        refresh = false;
        const next = BigInt(settings.sequence ?? "0") + 1n;
        if (next > 9223372036854775807n) throw failure("SEQUENCE_EXHAUSTED");
        settings.sequence = next.toString();
        await save(file, settings);
        const report = { version: 1, sequence: settings.sequence, deploymentId: settings.deploymentId, connectionState: "unreachable", observedAt: null, sample: null };
        try {
          const obs = await readRconObservation({ host: settings.rconHost, port: settings.rconPort, password: settings.rconPassword, collectDiagnostics: settings.collectDiagnostics === true });
          const [recentLogs, plugins] = await Promise.all([
            settings.logFilePath ? readRecentLogs(settings.logFilePath, 30) : Promise.resolve(null),
            settings.pluginsDir ? readPluginList(settings.pluginsDir, 50) : Promise.resolve(null)
          ]);
          const caps = serverDir || settings.collectDiagnostics === true ? await scanServerCapabilities({ ...serverDir ? { serverDir } : {}, ...settings.pluginsDir ? { pluginsDir: settings.pluginsDir } : {}, ...obs.software !== void 0 ? { software: obs.software } : {}, plugins }) : null;
          report.sample = {
            playersOnline: obs.playersOnline,
            maxPlayers: obs.maxPlayers,
            players: obs.players,
            ...obs.tps !== void 0 ? { tps: obs.tps } : {},
            ...obs.mspt !== void 0 ? { mspt: obs.mspt } : {},
            ...obs.software !== void 0 ? { software: obs.software } : {},
            ...plugins !== null ? { plugins } : {},
            ...recentLogs !== null ? { recentLogs } : {},
            ...caps !== null ? { capabilities: caps } : {}
          };
          report.connectionState = "connected";
          report.observedAt = (/* @__PURE__ */ new Date()).toISOString();
        } catch (error) {
          if (error instanceof Error && error.message === "RCON_CONFIGURATION_INVALID") throw error;
          console.log("Minecraft observation unavailable");
        }
        if (options.signal.aborted) break;
        if (settings.allowApprovedWrites === true) {
          const tiers = configuredCommandTiers(settings);
          const extraTools = [];
          if (tiers.length) extraTools.push("run_command");
          if (tiers.includes("operator")) extraTools.push("stage_event_scene", "stage_schematic");
          if (tiers.includes("world")) extraTools.push("rollback_scene");
          report.writeTools = ["send_message", "save_world", ...extraTools];
          if (tiers.length) report.commandTiers = tiers;
        }
        let hasJobs = null;
        await request(settings.origin, "/api/v1/connectors/" + settings.connectorId + "/reports", options.signal, settings.credential, report, (headers) => {
          hasJobs = headers.get("x-sune-has-jobs");
        });
        const shouldCheckJobs = Boolean(settings.pendingOperation) || settings.allowApprovedWrites === true && report.connectionState === "connected" && hasJobs !== "0";
        if (shouldCheckJobs && await approvedOperation(file, settings, options.signal, sceneRunner, serverDir, eventsLogPath)) delay = 2e3;
        failures = 0;
      } catch (error) {
        if (options.signal.aborted) break;
        if (error instanceof DeliveryError && !error.transient) throw error;
        if (!(error instanceof DeliveryError) && !(error instanceof TypeError) && !(error instanceof DOMException)) throw error;
        console.log("Sune connection unavailable; retrying with bounded backoff");
        if (options.once) throw failure("SUNE_DELIVERY_UNAVAILABLE");
        delay = retryDelay(++failures, error instanceof DeliveryError ? error.retryAfter : 0);
      }
      if (options.once) break;
      await pause(delay, void 0, { signal: options.signal }).catch(() => {
      });
    }
  } finally {
    sceneRunner.dispose();
  }
}
async function recover(lockPath) {
  const stored = await readFile(lockPath, "utf8");
  const pid = /^\d+$/.test(stored) ? Number(stored) : JSON.parse(stored).pid;
  if (!pid || !Number.isInteger(pid) || pid <= 0) throw failure("CONNECTOR_LOCK_INVALID");
  try {
    process.kill(pid, 0);
    throw failure("CONNECTOR_LOCK_ACTIVE");
  } catch (error) {
    if (error.code !== "ESRCH") throw failure("CONNECTOR_LOCK_ACTIVE");
  }
  if (await readFile(lockPath, "utf8") !== stored) throw failure("CONNECTOR_LOCK_CHANGED");
  await unlink(lockPath);
}
async function runLockedConnector(settingsPath, options) {
  const file = await realpath(settingsPath), lockPath = file + ".lock";
  if (options.recoverLock) {
    const guard = await open2(lockPath + ".recovery", "wx", 384);
    try {
      await guard.writeFile(String(process.pid));
      try {
        await recover(lockPath);
      } catch (error) {
        if (error.code !== "ENOENT") throw error;
      }
    } finally {
      await guard.close();
      await unlink(lockPath + ".recovery");
    }
  }
  const lock = await open2(lockPath, "wx", 384);
  try {
    await lock.writeFile(JSON.stringify({ pid: process.pid, nonce: randomUUID() }));
    await lock.sync();
    await run(file, options);
  } finally {
    await lock.close();
    await unlink(lockPath);
  }
}

// scripts/connector.ts
var controller = new AbortController();
process.once("SIGINT", () => controller.abort());
process.once("SIGTERM", () => controller.abort());
async function main() {
  const args = process.argv.slice(3);
  let once = false, rotate = false, recoverLock = false;
  let serverDir, eventsLogPath;
  for (let i = 0; i < args.length; i++) {
    const flag = args[i];
    if (flag === "--once" && !once) once = true;
    else if (flag === "--rotate" && !rotate) rotate = true;
    else if (flag === "--recover-lock" && !recoverLock) recoverLock = true;
    else if (flag === "--server-dir" && !serverDir && args[i + 1]) serverDir = resolve2(args[++i]);
    else if (flag === "--events-log" && !eventsLogPath && args[i + 1]) eventsLogPath = resolve2(args[++i]);
    else throw new Error("CONNECTOR_ARGUMENT_INVALID");
  }
  await runLockedConnector(resolve2(process.argv[2] ?? ".local/connector/settings.json"), { once, rotate, recoverLock, ...serverDir ? { serverDir } : {}, ...eventsLogPath ? { eventsLogPath } : {}, signal: controller.signal });
}
main().catch((error) => {
  const code = error instanceof Error && /^(CONNECTOR_[A-Z_]+|CREDENTIAL_REJECTED|ENROLLMENT_CODE_REQUIRED|SUNE_[A-Z_]+|SEQUENCE_EXHAUSTED|RCON_CONFIGURATION_INVALID)$/.test(error.message) ? error.message : "CONNECTOR_START_FAILED";
  console.error(code + "; check private settings, connection authorization and process lock");
  process.exitCode = 1;
});
