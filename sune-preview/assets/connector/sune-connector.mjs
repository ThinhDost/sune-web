// scripts/connector.ts
import { readFile, writeFile, rename, mkdir, open, unlink } from "node:fs/promises";
import { setTimeout as pause } from "node:timers/promises";
import { resolve, dirname } from "node:path";
import { randomUUID } from "node:crypto";

// src/rcon-reader.ts
import { createConnection, isIP } from "node:net";
function parsePlayerList(raw) {
  const match = /^There are (\d{1,6}) of a max of (\d{1,6}) players online:\s*([\s\S]*)$/.exec(raw);
  if (!match) throw new Error("RCON_RESPONSE_UNSUPPORTED");
  const playersOnline = Number(match[1]), maxPlayers = Number(match[2]);
  if (maxPlayers < 1 || maxPlayers > 1e5 || playersOnline > maxPlayers) throw new Error("RCON_RESPONSE_UNSUPPORTED");
  const names = match[3].trim() ? match[3].trim().split(/,\s*/) : [];
  const complete = playersOnline <= 100 && names.length === playersOnline && new Set(names).size === names.length && names.every((name) => /^[A-Za-z0-9_]{1,16}$/.test(name));
  return { playersOnline, maxPlayers, players: complete ? names : null };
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
async function readRconPlayers(options) {
  if (!privateAddress(options.host) || !Number.isInteger(options.port) || options.port < 1 || options.port > 65535 || !options.password || Buffer.byteLength(options.password) > 512 || /[\u0000\r\n]/.test(options.password)) throw new Error("RCON_CONFIGURATION_INVALID");
  return new Promise((resolve2, reject) => {
    const socket = createConnection({ host: options.host, port: options.port });
    let buffer = Buffer.alloc(0), received = 0, authenticated = false, ended = false;
    const finish = (error, value) => {
      if (ended) return;
      ended = true;
      clearTimeout(timer);
      socket.destroy();
      if (error) reject(new Error(error));
      else resolve2(value);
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

// scripts/connector.ts
var file = resolve(process.argv[2] ?? ".local/connector/settings.json");
var once = process.argv[3] === "--once";
if (process.argv.length > 4 || process.argv[3] && !once) throw new Error("CONNECTOR_ARGUMENT_INVALID");
async function save(settings) {
  await mkdir(dirname(file), { recursive: true });
  await writeFile(file + ".tmp", JSON.stringify(settings, null, 2) + "\n", { mode: 384 });
  await rename(file + ".tmp", file);
}
async function post(origin, path, body, credential) {
  const response = await fetch(origin + path, { method: "POST", redirect: "error", signal: AbortSignal.timeout(8e3), headers: { "content-type": "application/json", ...credential ? { authorization: "Bearer " + credential } : {} }, body: JSON.stringify(body) });
  if (!response.ok) {
    await response.body?.cancel();
    throw new Error(response.status === 401 ? "CREDENTIAL_REJECTED" : response.status === 409 ? "REPORT_OR_ENROLLMENT_CONFLICT" : "SUNE_REQUEST_FAILED");
  }
  if (response.status === 204) return void 0;
  if (!response.body || Number(response.headers.get("content-length")) > 16384) {
    await response.body?.cancel();
    throw new Error("SUNE_RESPONSE_INVALID");
  }
  const reader = response.body.getReader(), chunks = [];
  let size = 0;
  try {
    while (true) {
      const part = await reader.read();
      if (part.done) break;
      size += part.value.byteLength;
      if (size > 16384) throw new Error("SUNE_RESPONSE_INVALID");
      chunks.push(part.value);
    }
  } finally {
    await reader.cancel().catch(() => {
    });
    reader.releaseLock();
  }
  return JSON.parse(Buffer.concat(chunks, size).toString("utf8")).data;
}
async function main() {
  const settings = JSON.parse(await readFile(file, "utf8")), url = new URL(settings.origin);
  if (url.username || url.password || url.pathname !== "/" || url.search || url.hash || url.protocol !== "https:" && !(process.env.SUNE_CONNECTOR_LOCAL_TEST === "true" && url.protocol === "http:" && ["127.0.0.1", "[::1]"].includes(url.hostname))) throw new Error("SUNE_ORIGIN_INVALID");
  settings.origin = url.origin;
  if (!settings.deploymentId) {
    settings.deploymentId = randomUUID();
    await save(settings);
  }
  if (!settings.credential) {
    if (!settings.enrollmentCode) throw new Error("ENROLLMENT_CODE_REQUIRED");
    const enrollment = await post(settings.origin, "/api/v1/connectors/enroll", { code: settings.enrollmentCode, deploymentId: settings.deploymentId });
    settings.connectorId = enrollment.connectorId;
    settings.credential = enrollment.credential;
    settings.sequence = "0";
    delete settings.enrollmentCode;
    await save(settings);
  }
  const controller = new AbortController();
  process.once("SIGINT", () => controller.abort());
  process.once("SIGTERM", () => controller.abort());
  while (!controller.signal.aborted) {
    settings.sequence = (BigInt(settings.sequence ?? "0") + 1n).toString();
    await save(settings);
    const report = { version: 1, sequence: settings.sequence, deploymentId: settings.deploymentId, connectionState: "unreachable", observedAt: null, sample: null };
    try {
      report.sample = await readRconPlayers({ host: settings.rconHost, port: settings.rconPort, password: settings.rconPassword });
      report.connectionState = "connected";
      report.observedAt = (/* @__PURE__ */ new Date()).toISOString();
    } catch {
      console.log("Minecraft observation unavailable");
    }
    try {
      await post(settings.origin, "/api/v1/connectors/" + settings.connectorId + "/reports", report, settings.credential);
    } catch (error) {
      const code = error instanceof Error ? error.message : "";
      console.log(["CREDENTIAL_REJECTED", "REPORT_OR_ENROLLMENT_CONFLICT"].includes(code) ? code : "Observation delivery unavailable");
      if (["CREDENTIAL_REJECTED", "REPORT_OR_ENROLLMENT_CONFLICT"].includes(code)) {
        process.exitCode = 1;
        break;
      }
      if (once) {
        process.exitCode = 1;
        break;
      }
    }
    if (once) break;
    await pause(1e4, void 0, { signal: controller.signal }).catch(() => {
    });
  }
}
async function lockedMain() {
  await mkdir(dirname(file), { recursive: true });
  const lock = await open(file + ".lock", "wx", 384);
  try {
    await lock.writeFile(String(process.pid));
    await main();
  } finally {
    await lock.close();
    await unlink(file + ".lock");
  }
}
lockedMain().catch(() => {
  console.error("Connector could not start; check private settings, enrollment and process lock");
  process.exitCode = 1;
});
