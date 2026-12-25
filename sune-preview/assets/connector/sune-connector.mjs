// scripts/connector.ts
import { resolve } from "node:path";

// src/connector-client.ts
import { readFile, rename, open, unlink, realpath, stat } from "node:fs/promises";
import { setTimeout as pause } from "node:timers/promises";
import { dirname } from "node:path";
import { randomUUID, randomBytes } from "node:crypto";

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

// src/rcon-writer.ts
import { createConnection as createConnection2 } from "node:net";

// src/operation-contract.ts
import { createHash } from "node:crypto";
var writeTools = ["send_message", "save_world"];
var uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
function canonicalArguments(tool, input) {
  if (!input || typeof input !== "object" || Array.isArray(input)) throw new Error("OPERATION_ARGUMENTS_INVALID");
  const args = input;
  if (tool === "save_world" && Object.keys(args).length === 0) return {};
  if (tool !== "send_message" || Object.keys(args).sort().join(",") !== "message,target" || typeof args.message !== "string" || [...args.message].length < 1 || [...args.message].length > 300 || /[\u0000-\u001f\u007f-\u009f\u2028\u2029]/.test(args.message) || !args.target || typeof args.target !== "object" || Array.isArray(args.target) || Object.keys(args.target).join(",") !== "kind" || args.target.kind !== "broadcast") throw new Error("OPERATION_ARGUMENTS_INVALID");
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
  if (![job.operationId, job.serverId, job.connectorId, job.connectionId, job.deploymentId].every((id) => typeof id === "string" && uuidPattern.test(id)) || job.connectorId !== identity2.connectorId || job.connectionId !== identity2.connectionId || job.deploymentId !== identity2.deploymentId || job.bindingVersion !== identity2.bindingVersion || !Number.isSafeInteger(job.policyRevision) || job.policyRevision < 1 || !writeTools.includes(job.tool) || typeof job.expiresAt !== "string" || !Number.isFinite(Date.parse(job.expiresAt)) || job.payloadHash !== jobHash(job)) throw new Error("OPERATION_JOB_INVALID");
  canonicalArguments(job.tool, job.arguments);
  return job;
}

// src/rcon-writer.ts
function typedCommand(tool, args) {
  const value = canonicalArguments(tool, args);
  return tool === "save_world" ? "save-all flush" : "say " + value.message;
}
async function executeRconOperation(options, tool, args) {
  const command = typedCommand(tool, args);
  if (!privateAddress(options.host) || !Number.isInteger(options.port) || options.port < 1 || options.port > 65535 || !options.password || Buffer.byteLength(options.password) > 512 || /[\u0000\r\n]/.test(options.password)) throw new Error("RCON_CONFIGURATION_INVALID");
  return new Promise((resolve2) => {
    const socket = createConnection2({ host: options.host, port: options.port });
    let buffer = Buffer.alloc(0), received = 0, authenticated = false, sent = false, ended = false, sentinel = false, reply = "";
    const finish = (outcome) => {
      if (ended) return;
      ended = true;
      clearTimeout(timer);
      socket.destroy();
      resolve2(outcome);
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
          const normalized = reply.replace(/\r\n/g, "\n").replace(/\n+$/, "");
          const message = tool === "send_message" ? canonicalArguments(tool, args).message : "";
          const saves = ["Saved the game", "Saving the game\nSaved the game", "Saving the game (this may take a moment!)Saved the game", "Saving the game (this may take a moment!)\nSaved the game"];
          const success = tool === "save_world" ? saves.includes(normalized) : ["", "[Server] " + message, "[Rcon] " + message].includes(normalized);
          if (success) return finish({ state: "succeeded", code: "RCON_CONFIRMED" });
          if (/Unknown or incomplete command|Incorrect argument|Unknown command|No player was found|not allowed|permission/i.test(normalized)) return finish({ state: "failed", code: "RCON_REJECTED" });
          return uncertain();
        }
      }
    });
  });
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
  const temporary = file + "." + randomUUID() + ".tmp", handle = await open(temporary, "wx", 384);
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
    const directory = await open(dirname(file), "r");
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
async function load(file) {
  if ((await stat(file)).size > 65536) throw failure("CONNECTOR_SETTINGS_INVALID");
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
  if (settings.pendingOperation) {
    const pending = settings.pendingOperation;
    if (!settings.connectorId || !settings.connectionId || !settings.bindingVersion || !uuid.test(pending.executionId) || !["intent", "executing", "receipt"].includes(pending.phase) || pending.phase === "receipt" && (!pending.outcome || !["succeeded", "failed", "unknown"].includes(pending.outcome.state) || !["RCON_CONFIRMED", "RCON_REJECTED", "RCON_NOT_SENT", "RCON_OUTCOME_UNKNOWN", "CONNECTOR_RECOVERY_UNKNOWN"].includes(pending.outcome.code))) throw failure("CONNECTOR_SETTINGS_INVALID");
    validateJob(pending.job, { connectorId: settings.connectorId, connectionId: settings.connectionId, deploymentId: settings.deploymentId, bindingVersion: settings.bindingVersion });
  }
  return settings;
}
async function approvedOperation(file, settings, signal) {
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
    pending.outcome = freshPermit && deadline > Date.now() && !signal.aborted ? await executeRconOperation({ host: settings.rconHost, port: settings.rconPort, password: settings.rconPassword }, pending.job.tool, pending.job.arguments) : { state: "unknown", code: "CONNECTOR_RECOVERY_UNKNOWN" };
    pending.phase = "receipt";
    await save(file, settings);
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
        report.sample = await readRconPlayers({ host: settings.rconHost, port: settings.rconPort, password: settings.rconPassword });
        report.connectionState = "connected";
        report.observedAt = (/* @__PURE__ */ new Date()).toISOString();
      } catch (error) {
        if (error instanceof Error && error.message === "RCON_CONFIGURATION_INVALID") throw error;
        console.log("Minecraft observation unavailable");
      }
      if (options.signal.aborted) break;
      if (settings.allowApprovedWrites === true) report.writeTools = ["send_message", "save_world"];
      let hasJobs = null;
      await request(settings.origin, "/api/v1/connectors/" + settings.connectorId + "/reports", options.signal, settings.credential, report, (headers) => {
        hasJobs = headers.get("x-sune-has-jobs");
      });
      const shouldCheckJobs = Boolean(settings.pendingOperation) || settings.allowApprovedWrites === true && report.connectionState === "connected" && hasJobs !== "0";
      if (shouldCheckJobs && await approvedOperation(file, settings, options.signal)) delay = 2e3;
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
    const guard = await open(lockPath + ".recovery", "wx", 384);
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
  const lock = await open(lockPath, "wx", 384);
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
  const flags = process.argv.slice(3);
  if (flags.some((flag) => !["--once", "--rotate", "--recover-lock"].includes(flag)) || new Set(flags).size !== flags.length) throw new Error("CONNECTOR_ARGUMENT_INVALID");
  await runLockedConnector(resolve(process.argv[2] ?? ".local/connector/settings.json"), { once: flags.includes("--once"), rotate: flags.includes("--rotate"), recoverLock: flags.includes("--recover-lock"), signal: controller.signal });
}
main().catch((error) => {
  const code = error instanceof Error && /^(CONNECTOR_[A-Z_]+|CREDENTIAL_REJECTED|ENROLLMENT_CODE_REQUIRED|SUNE_[A-Z_]+|SEQUENCE_EXHAUSTED|RCON_CONFIGURATION_INVALID)$/.test(error.message) ? error.message : "CONNECTOR_START_FAILED";
  console.error(code + "; check private settings, connection authorization and process lock");
  process.exitCode = 1;
});
