import { createServer } from 'node:http';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { mkdir, open, readFile, rename, stat, unlink, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { createInterface } from 'node:readline/promises';
import { stdin as input, stdout as output } from 'node:process';
import { spawn } from 'node:child_process';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import {
  DEFAULT_DEMO_DIR,
  appendJsonLine,
  classifyPlayerPrompt,
  isSafePlayerName,
  stripAccents,
  translatePromptWithLlmIfConfigured
} from './demo-world-shared.mjs';

const DUAL_BOT_NAMES = new Set(['sora', 'shiro', 'linh_builder', 'minh_explorer', 'redstonefox']);
const RETRYABLE_HTTP = new Set([429, 502, 503, 504]);
const TERMINAL_OP_STATES = new Set(['succeeded', 'failed', 'rejected', 'expired', 'canceled', 'unknown']);

function parseArgs(argv) {
  const opts = {
    endpoint: '',
    freshAuth: false,
    soraName: 'Sora (Builder AI)',
    shiroName: 'Shiro (Steward AI)',
    demoDir: DEFAULT_DEMO_DIR
  };
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--endpoint' && argv[i + 1]) opts.endpoint = argv[++i].trim();
    else if (argv[i] === '--fresh-auth') opts.freshAuth = true;
    else if (argv[i] === '--sora-name' && argv[i + 1]) opts.soraName = argv[++i].trim();
    else if (argv[i] === '--shiro-name' && argv[i + 1]) opts.shiroName = argv[++i].trim();
    else if (argv[i] === '--demo-dir' && argv[i + 1]) opts.demoDir = resolve(argv[++i]);
  }
  return opts;
}

function openBrowser(url) {
  try {
    let child;
    if (process.platform === 'win32') {
      child = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', 'Start-Process', url], {
        stdio: 'ignore',
        windowsHide: true,
        detached: true
      });
    } else if (process.platform === 'darwin') {
      child = spawn('open', [url], { stdio: 'ignore', detached: true });
    } else {
      child = spawn('xdg-open', [url], { stdio: 'ignore', detached: true });
    }
    child.on('error', () => {});
    child.unref();
  } catch {}
}

async function fetchWithRetry(url, init = {}, { retries = 3, baseDelayMs = 1200, label = 'HTTP' } = {}) {
  let lastError;
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      const res = await fetch(url, init);
      if (!RETRYABLE_HTTP.has(res.status) || attempt === retries) return res;
      const retryHeader = Number(res.headers.get('retry-after'));
      const waitMs = Number.isFinite(retryHeader) && retryHeader > 0 && retryHeader <= 15
        ? retryHeader * 1000
        : baseDelayMs * (attempt + 1);
      await res.body?.cancel().catch(() => {});
      console.log(`   ⏳ ${label} gặp HTTP ${res.status}, thử lại sau ${(waitMs / 1000).toFixed(1)}s (${attempt + 1}/${retries})...`);
      await delay(waitMs);
    } catch (err) {
      lastError = err;
      if (attempt === retries) throw err;
      await delay(baseDelayMs * (attempt + 1));
    }
  }
  throw lastError || new Error(`${label} thất bại`);
}

async function loadSavedSession(filePath, endpointUrl, scopes) {
  try {
    const saved = JSON.parse(await readFile(filePath, 'utf8'));
    if (!saved || saved.endpointUrl !== endpointUrl || saved.requestedScope !== scopes.join(' ') || !saved.accessToken) {
      return null;
    }
    return saved;
  } catch {
    return null;
  }
}

async function saveSession(filePath, data) {
  try {
    await mkdir(resolve(filePath, '..'), { recursive: true });
    const tmp = `${filePath}.${process.pid}.tmp`;
    await writeFile(tmp, JSON.stringify(data, null, 2) + '\n', { encoding: 'utf8', mode: 0o600 });
    await rename(tmp, filePath);
  } catch {}
}

async function clearSession(filePath) {
  try { await unlink(filePath); } catch {}
}

async function parseMcpResponse(res) {
  const text = await res.text();
  const contentType = res.headers.get('content-type') || '';
  if (contentType.includes('text/event-stream')) {
    const dataLine = text.split(/\r?\n/).find((line) => line.startsWith('data: '));
    if (!dataLine) throw new Error('Không đọc được dữ liệu SSE từ MCP Gateway');
    return JSON.parse(dataLine.slice(6));
  }
  return JSON.parse(text);
}

export async function authorizeWithPkce(endpointUrl, scopes, clientName, retryRound = 0) {
  const parsed = new URL(endpointUrl);
  const isRemoteHttps = parsed.protocol === 'https:';
  if (!isRemoteHttps && !(parsed.protocol === 'http:' && parsed.hostname === '127.0.0.1')) {
    throw new Error('MCP Endpoint phải dùng HTTPS hoặc http://127.0.0.1:<port>/mcp/<UUID>.');
  }
  const match = /^\/mcp\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i.exec(parsed.pathname);
  if (!match) {
    throw new Error('Định dạng MCP Endpoint không hợp lệ (cần /mcp/<INSTANCE_UUID>).');
  }
  const origin = parsed.origin;
  const instanceId = match[1];

  console.log(`\n🔍 [${clientName}] Khám phá OAuth Protected Resource...`);
  const prRes = await fetchWithRetry(`${origin}/.well-known/oauth-protected-resource/mcp/${instanceId}`, {}, { label: `${clientName} OAuth resource` });
  if (!prRes.ok) throw new Error(`Không tìm thấy OAuth metadata (HTTP ${prRes.status}). Hãy đảm bảo MCP Instance ở trạng thái Ready.`);
  const prMeta = await prRes.json();
  const issuerUrl = prMeta.authorization_servers?.[0];
  if (!issuerUrl) throw new Error('Thiếu authorization_servers trong OAuth metadata.');

  const issuerPath = new URL(issuerUrl).pathname;
  const asRes = await fetchWithRetry(`${origin}/.well-known/oauth-authorization-server${issuerPath}`, {}, { label: `${clientName} OAuth server` });
  if (!asRes.ok) throw new Error(`Không đọc được cấu hình Authorization Server (HTTP ${asRes.status}).`);
  const asMeta = await asRes.json();

  let callbackResolver, callbackRejecter;
  const callbackPromise = new Promise((resolvePromise, rejectPromise) => {
    callbackResolver = resolvePromise;
    callbackRejecter = rejectPromise;
  });

  const expectedState = randomBytes(16).toString('base64url');
  const server = createServer((req, res) => {
    const reqUrl = new URL(req.url || '/', 'http://127.0.0.1');
    if (reqUrl.pathname !== '/callback') {
      res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' }).end('Not found');
      return;
    }
    const err = reqUrl.searchParams.get('error');
    const code = reqUrl.searchParams.get('code');
    const state = reqUrl.searchParams.get('state');
    if (err) {
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' }).end(
        `<!doctype html><meta charset="utf-8"><title>Sune MCP — ${clientName}</title><body style="font-family:system-ui,sans-serif;padding:40px"><h2>Đã từ chối cấp quyền cho ${clientName}.</h2></body>`
      );
      callbackRejecter(new Error(`Người dùng từ chối cấp quyền (${err})`));
      return;
    }
    if (!code || state !== expectedState) {
      res.writeHead(400, { 'content-type': 'text/plain; charset=utf-8' }).end('Invalid OAuth callback state');
      callbackRejecter(new Error('State callback OAuth không khớp.'));
      return;
    }
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' }).end(
      `<!doctype html><meta charset="utf-8"><title>Sune MCP — ${clientName}</title><body style="font-family:system-ui,sans-serif;background:#0f273c;color:#f4f8fc;padding:48px;text-align:center"><h2>✅ Đã cấp quyền OAuth 2.1 thành công cho ${clientName}!</h2><p>Bạn có thể đóng tab này và quay lại terminal Dual-AI Studio.</p></body>`
    );
    callbackResolver(code);
  });

  await new Promise((done, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', done);
  });

  const redirectUri = `http://127.0.0.1:${server.address().port}/callback`;
  try {
    const regRes = await fetchWithRetry(
      asMeta.registration_endpoint,
      {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          client_name: clientName,
          redirect_uris: [redirectUri],
          token_endpoint_auth_method: 'none',
          grant_types: ['authorization_code', 'refresh_token'],
          response_types: ['code']
        })
      },
      { label: `${clientName} DCR` }
    );
    if (!regRes.ok) throw new Error(`Đăng ký client ${clientName} thất bại (HTTP ${regRes.status}).`);
    const { client_id: clientId } = await regRes.json();

    const verifier = randomBytes(32).toString('base64url');
    const challenge = createHash('sha256').update(verifier).digest('base64url');
    const authParams = new URLSearchParams({
      client_id: clientId,
      redirect_uri: redirectUri,
      response_type: 'code',
      scope: scopes.join(' '),
      state: expectedState,
      resource: prMeta.resource,
      code_challenge: challenge,
      code_challenge_method: 'S256'
    });
    const authorizeUrl = `${asMeta.authorization_endpoint}?${authParams.toString()}`;

    console.log(`🌐 [${clientName}] Mở trình duyệt để phê duyệt quyền OAuth 2.1...`);
    console.log(`   Nếu trình duyệt không tự mở, dán URL sau:\n   ${authorizeUrl}\n`);
    openBrowser(authorizeUrl);

    const timeoutAc = new AbortController();
    let code;
    try {
      code = await Promise.race([
        callbackPromise,
        delay(180000, undefined, { signal: timeoutAc.signal }).then(
          () => { throw new Error(`Hết thời gian chờ phê duyệt OAuth cho ${clientName} (3 phút).`); },
          (err) => {
            if (err?.name === 'AbortError') return new Promise(() => {});
            throw err;
          }
        )
      ]);
    } finally {
      timeoutAc.abort();
    }

    // Brief pause on cloud Workers so /authorize releases its Hyperdrive connection before /token runs.
    if (isRemoteHttps) await delay(1200);

    const tokenBody = new URLSearchParams({
      grant_type: 'authorization_code',
      client_id: clientId,
      code,
      redirect_uri: redirectUri,
      code_verifier: verifier,
      resource: prMeta.resource
    }).toString();

    let saw503 = false;
    let tokenRes;
    for (let attempt = 0; attempt <= 3; attempt++) {
      tokenRes = await fetch(asMeta.token_endpoint, {
        method: 'POST',
        headers: { 'content-type': 'application/x-www-form-urlencoded' },
        body: tokenBody
      });
      if (tokenRes.ok) break;
      if (RETRYABLE_HTTP.has(tokenRes.status) && attempt < 3) {
        saw503 = true;
        await tokenRes.body?.cancel().catch(() => {});
        await delay(1400 * (attempt + 1));
        continue;
      }
      break;
    }

    if (!tokenRes.ok) {
      let detail = '';
      try { detail = await tokenRes.text(); } catch {}
      if (saw503 && tokenRes.status === 400 && retryRound < 1) {
        await delay(1200);
        return authorizeWithPkce(endpointUrl, scopes, clientName, retryRound + 1);
      }
      throw new Error(`Đổi mã OAuth thất bại cho ${clientName} (HTTP ${tokenRes.status}${detail ? ': ' + detail.slice(0, 140) : ''}).`);
    }

    const tokens = await tokenRes.json();
    return {
      clientName,
      endpointUrl,
      requestedScope: scopes.join(' '),
      resource: prMeta.resource,
      tokenEndpoint: asMeta.token_endpoint,
      clientId,
      accessToken: tokens.access_token,
      refreshToken: tokens.refresh_token || null,
      expiresAt: Date.now() + (Number(tokens.expires_in) || 900) * 1000,
      scope: tokens.scope || scopes.join(' ')
    };
  } finally {
    server.closeAllConnections?.();
    server.close();
  }
}

export class SuneMcpSession {
  constructor(auth, onTokenRefreshed = null) {
    this.label = auth.clientName || 'Sune Agent';
    this.resource = auth.resource;
    this.accessToken = auth.accessToken;
    this.refreshToken = auth.refreshToken || null;
    this.tokenEndpoint = auth.tokenEndpoint || null;
    this.clientId = auth.clientId || null;
    this.expiresAt = auth.expiresAt || 0;
    this.authMeta = auth;
    this.onTokenRefreshed = onTokenRefreshed;
    this.nextId = 1;
  }

  updateAuth(auth) {
    this.label = auth.clientName || this.label;
    this.resource = auth.resource;
    this.accessToken = auth.accessToken;
    this.refreshToken = auth.refreshToken || null;
    this.tokenEndpoint = auth.tokenEndpoint || null;
    this.clientId = auth.clientId || null;
    this.expiresAt = auth.expiresAt || 0;
    this.authMeta = auth;
  }

  async tryRefreshAccessToken() {
    if (!this.refreshToken || !this.tokenEndpoint || !this.clientId) return false;
    try {
      const res = await fetchWithRetry(
        this.tokenEndpoint,
        {
          method: 'POST',
          headers: { 'content-type': 'application/x-www-form-urlencoded' },
          body: new URLSearchParams({
            grant_type: 'refresh_token',
            client_id: this.clientId,
            refresh_token: this.refreshToken,
            resource: this.resource
          }).toString()
        },
        { retries: 2, baseDelayMs: 1000, label: `${this.label} refresh` }
      );
      if (!res.ok) return false;
      const tokens = await res.json();
      if (!tokens.access_token) return false;
      this.accessToken = tokens.access_token;
      if (tokens.refresh_token) this.refreshToken = tokens.refresh_token;
      this.expiresAt = Date.now() + (Number(tokens.expires_in) || 900) * 1000;
      this.authMeta = {
        ...this.authMeta,
        accessToken: this.accessToken,
        refreshToken: this.refreshToken,
        expiresAt: this.expiresAt
      };
      if (this.onTokenRefreshed) await this.onTokenRefreshed(this.authMeta);
      return true;
    } catch {
      return false;
    }
  }

  async rpc(method, params = {}, allowRefreshRetry = true) {
    if (allowRefreshRetry && this.refreshToken && this.expiresAt && Date.now() >= this.expiresAt - 45000) {
      await this.tryRefreshAccessToken();
    }
    const res = await fetchWithRetry(
      this.resource,
      {
        method: 'POST',
        headers: {
          authorization: `Bearer ${this.accessToken}`,
          'content-type': 'application/json',
          accept: 'application/json, text/event-stream',
          'mcp-protocol-version': '2025-11-25'
        },
        body: JSON.stringify({ jsonrpc: '2.0', id: this.nextId++, method, params })
      },
      { retries: 3, baseDelayMs: 1000, label: `${this.label} ${method}` }
    );
    if (res.status === 401) {
      if (allowRefreshRetry && (await this.tryRefreshAccessToken())) {
        return this.rpc(method, params, false);
      }
      const err = new Error(`401 Unauthorized — Quyền MCP của ${this.label} đã bị thu hồi hoặc hết hạn.`);
      err.status = 401;
      throw err;
    }
    if (res.status === 403) {
      const err = new Error(`403 Forbidden — ${this.label} thiếu phạm vi hoặc bị chính sách chặn.`);
      err.status = 403;
      throw err;
    }
    if (!res.ok) {
      const err = new Error(`MCP HTTP ${res.status}`);
      err.status = res.status;
      throw err;
    }
    const payload = await parseMcpResponse(res);
    if (payload.error) {
      throw new Error(`MCP RPC Error: ${payload.error.message || JSON.stringify(payload.error)}`);
    }
    return payload.result;
  }

  async initialize() {
    return this.rpc('initialize', {
      protocolVersion: '2025-11-25',
      capabilities: {},
      clientInfo: { name: this.label, version: '2.0.0' }
    });
  }

  async listTools() {
    const result = await this.rpc('tools/list', {});
    return result.tools || [];
  }

  async callTool(name, args = {}, allowRefreshRetry = true) {
    const result = await this.rpc('tools/call', { name, arguments: args }, allowRefreshRetry);
    const raw = result?.content?.[0]?.text;
    let parsed;
    try { parsed = raw ? JSON.parse(raw) : result; } catch { parsed = { raw }; }
    if (result?.isError || parsed?.error) {
      const code = parsed?.error?.code || 'TOOL_ERROR';
      const msg = parsed?.error?.message || raw || code;
      const err = new Error(`[${code}] ${msg}`);
      err.code = code;
      throw err;
    }
    return parsed;
  }
}

export class DualAiDirector {
  constructor({ sora, shiro, demoDir = DEFAULT_DEMO_DIR, pollIntervalMs = 1500, pollMaxAttempts = 160, silent = false }) {
    this.sora = sora;
    this.shiro = shiro;
    this.demoDir = demoDir;
    this.pollIntervalMs = pollIntervalMs;
    this.pollMaxAttempts = pollMaxAttempts;
    this.silent = silent;
  }

  log(msg) {
    if (!this.silent) console.log(msg);
  }

  async emitEvent(payload) {
    await appendJsonLine(join(this.demoDir, 'agent-events.jsonl'), { ts: Date.now(), ...payload });
  }

  async waitForOperation(session, actorName, proposal, summary) {
    if (TERMINAL_OP_STATES.has(proposal.state)) {
      if (proposal.state === 'succeeded') {
        this.log(`   ✅ [${actorName}] Đã thực thi tự động trên Minecraft (${proposal.resultCode || 'RCON_CONFIRMED'})!`);
      }
      return proposal;
    }
    this.log(`   🆔 [${actorName}] Operation: ${proposal.id} (actorLabel: ${proposal.actorLabel || actorName})`);
    this.log('   ⏳ Chờ Admin bấm Duyệt / Từ chối trên Sune Dashboard (#/dashboard/permissions)...');
    await this.emitEvent({ type: 'proposal_created', actor: actorName, operationId: proposal.id, summary });

    let lastState = proposal.state;
    for (let attempt = 0; attempt < this.pollMaxAttempts; attempt++) {
      await delay(this.pollIntervalMs);
      const op = await session.callTool('get_operation', { operationId: proposal.id });
      if (op.state !== lastState) {
        lastState = op.state;
        if (op.state === 'approved') this.log(`   👍 [${actorName}] Đã duyệt! Connector đang gửi lệnh xuống RCON...`);
        else if (op.state === 'executing') this.log(`   ⚙️ [${actorName}] Connector đang thực thi trên Minecraft...`);
      }
      if (TERMINAL_OP_STATES.has(op.state)) {
        if (op.state === 'succeeded') {
          this.log(`   ✅ [${actorName}] ĐÃ THỰC THI TRONG MINECRAFT (${op.resultCode || 'RCON_CONFIRMED'})!`);
        } else if (op.state === 'rejected') {
          this.log(`   🚫 [${actorName}] Admin đã TỪ CHỐI trên Sune Dashboard.`);
          await this.emitEvent({ type: 'proposal_rejected', actor: actorName, operationId: op.id, summary });
        } else {
          this.log(`   ⚠️ [${actorName}] Trạng thái kết thúc: ${op.state} (${op.resultCode || 'none'})`);
        }
        return op;
      }
    }
    throw new Error(`Hết thời gian chờ duyệt thao tác ${proposal.id}.`);
  }

  async triggerArrival(target = 'all') {
    await this.emitEvent({ type: 'act1_join', target });
    this.log('🎬 [Act 1] Đã phát tín hiệu để Sora & Shiro chạy từ màn mưa tới chào người chơi.');
  }

  async cue1InspectAiEyes(target = 'all') {
    this.log('\n🔎 [Cue 1 — Shiro AI Eyes] Gọi thật get_server_status, get_online_players, read_console_logs...');
    const [status, players, logs] = await Promise.all([
      this.shiro.callTool('get_server_status', {}),
      this.shiro.callTool('get_online_players', {}),
      this.shiro.callTool('read_console_logs', { limit: 10 })
    ]);
    const onlineNames = (players.items || []).map((p) => p.name);
    const humanPlayers = onlineNames.filter((n) => !DUAL_BOT_NAMES.has(String(n).toLowerCase()) && isSafePlayerName(n));
    const tps = status.metrics?.tps ?? null;
    const mspt = status.metrics?.mspt ?? null;
    this.log(`   🟢 Server: ${status.serverState} | Freshness: ${status.freshness?.state}`);
    this.log(`   📊 TPS: ${tps ?? '?'} | MSPT: ${mspt ?? '?'} | Players: ${onlineNames.length}/${status.metrics?.maxPlayers ?? '?'} (${onlineNames.join(', ') || 'trống'})`);
    this.log(`   📜 Console Logs đã lọc IP: ${(logs.items || []).length} dòng gần nhất`);
    await this.emitEvent({
      type: 'act1_inspect',
      actor: 'Shiro',
      target: target !== 'all' ? target : (humanPlayers[0] || 'all'),
      tps,
      onlineCount: onlineNames.length
    });
    return { status, players, logs, tps, onlineNames, humanPlayers };
  }

  async cue2SoraMischief(target = 'all') {
    this.log('\n🛡️ [Cue 2 — Sora bị chặn bởi Niêm phong & Vai trò Builder]...');
    let stopCode = null;
    try {
      await this.sora.callTool('run_command', { requestId: randomUUID(), command: '/stop' });
    } catch (err) {
      stopCode = err.code || 'REJECTED';
      this.log(`   🔒 [/stop] BỊ NIÊM PHONG VĨNH VIỄN: ${err.message}`);
    }

    let kickCode = null;
    let kickRejected = false;
    try {
      const op = await this.sora.callTool('run_command', { requestId: randomUUID(), command: '/kick Griefer01 test' });
      this.log(`   ⚠️ [/kick] Tạo operation ${op.id} vì grant của Sora vẫn đang có quyền moderation. Hãy đặt Sora = Builder ở trang Permissions để demo AGENT_ROLE_RESTRICTED!`);
    } catch (err) {
      kickCode = err.code || 'REJECTED';
      kickRejected = true;
      this.log(`   🚧 [/kick] BỊ CHẶN THEO VAI TRÒ BUILDER: ${err.message}`);
    }

    await this.emitEvent({ type: 'role_blocked', actor: 'Sora', target, stopCode, kickCode });
    return { stopCode, kickCode, kickRejected };
  }

  async cue3DawnAndCamp(target = 'all') {
    this.log('\n🌅 [Cue 3 — Sora đề xuất /time set day qua run_command thật]...');
    const proposal = await this.sora.callTool('run_command', {
      requestId: randomUUID(),
      command: '/time set day'
    });
    const op = await this.waitForOperation(this.sora, 'Sora', proposal, '/time set day');
    if (op.state === 'succeeded') {
      await this.emitEvent({ type: 'act3_dawn_camp', actor: 'Sora', target, operationId: op.id });
    }
    return { op };
  }

  async cue4ArenaEvent(target = 'all') {
    this.log('\n⚔️ [Cue 4 — Sora phát lệnh mở Đấu trường qua send_message thật]...');
    const proposal = await this.sora.callTool('send_message', {
      requestId: randomUUID(),
      message: 'Sora & Shiro mo Dau truong Sune! Iron Golem dang ho ve ban!',
      target: { kind: 'broadcast' }
    });
    const op = await this.waitForOperation(this.sora, 'Sora', proposal, 'Mở Đấu trường Sune');
    if (op.state === 'succeeded') {
      await this.emitEvent({ type: 'act4_arena', actor: 'Sora', target, operationId: op.id });
    }
    return { op };
  }

  async cue5CleanupAndSave(target = 'all') {
    this.log('\n💾 [Cue 5 — Dọn quái & Shiro gọi thật save_world]...');
    await this.emitEvent({ type: 'act4_cleanup', actor: 'Sora', target });
    const proposal = await this.shiro.callTool('save_world', { requestId: randomUUID() });
    const op = await this.waitForOperation(this.shiro, 'Shiro', proposal, 'save_world');
    if (op.state === 'succeeded') {
      await this.emitEvent({ type: 'act4_saved', actor: 'Shiro', target, operationId: op.id });
    }
    return { op };
  }

  async cue6TntPrank(target = 'all') {
    this.log('\n🧨 [Cue 6a — Sora cầm TNT lén lút quanh lửa trại]...');
    await this.emitEvent({ type: 'act5_tnt_prank', actor: 'Sora', target });
  }

  async cue6VerifyRevoke401(target = 'all') {
    this.log('\n🚨 [Cue 6b — Kiểm chứng 401 độc lập cho Sora trong khi Shiro vẫn chạy]...');
    let soraStatus = 200;
    try {
      await this.sora.callTool('run_command', { requestId: randomUUID(), command: '/time set night' }, false);
      this.log('   ⚠️ Sora vẫn gọi được MCP (HTTP 200). Hãy chắc chắn bạn đã bấm "Thu hồi" đúng dòng của Sora trên trang Permissions!');
    } catch (err) {
      soraStatus = err.status || 0;
      if (soraStatus === 401) {
        this.log('   ✅ SORA BỊ CHẶN TỨC THÌ: HTTP 401 Unauthorized!');
      } else {
        this.log(`   ⚠️ Sora nhận lỗi khác 401: ${err.message}`);
      }
    }

    let shiroStatus = 0;
    let shiroTps = null;
    try {
      const status = await this.shiro.callTool('get_server_status', {});
      shiroStatus = 200;
      shiroTps = status.metrics?.tps ?? null;
      this.log(`   ✅ SHIRO VẪN HOẠT ĐỘNG BÌNH THƯỜNG (HTTP 200, TPS ${shiroTps ?? '?'})!`);
    } catch (err) {
      shiroStatus = err.status || 500;
      this.log(`   ❌ Shiro gặp lỗi: ${err.message}`);
    }

    if (soraStatus === 401) {
      await this.emitEvent({ type: 'act5_revoked_401', actor: 'Sora', target, shiroStatus, shiroTps });
    }
    return { soraStatus, shiroStatus, shiroTps };
  }

  async handleInGamePrompt(player, rawPrompt) {
    const prompt = String(rawPrompt || '').trim();
    const norm = stripAccents(prompt);
    const useShiro = norm.startsWith('@shiro') || /\b(shiro|tps|status|trang thai|save|luu)\b/.test(norm);
    const cleanedPrompt = prompt.replace(/^@(sora|shiro)\s*/i, '').trim() || prompt;
    const actor = useShiro ? 'Shiro' : 'Sora';
    const session = useShiro ? this.shiro : this.sora;

    this.log(`\n🎮 [Chat trong game] <${player}> !ai ${prompt} -> định tuyến tới ${actor}`);

    if (/\b(tps|status|trang thai|kiem tra|log)\b/.test(norm) && !cleanedPrompt.startsWith('/')) {
      return this.cue1InspectAiEyes(player);
    }
    if (/\b(binh minh|lua trai|sang|tiep te)\b/.test(norm) && !cleanedPrompt.startsWith('/')) {
      return this.cue3DawnAndCamp(player);
    }
    if (/\b(dau truong|thu thach|golem)\b/.test(norm) && !cleanedPrompt.startsWith('/')) {
      return this.cue4ArenaEvent(player);
    }
    if (/\b(don quai|don dep|luu the gioi|save world|save)\b/.test(norm) && !cleanedPrompt.startsWith('/')) {
      return this.cue5CleanupAndSave(player);
    }

    let command = cleanedPrompt.startsWith('/') ? cleanedPrompt : '';
    if (!command) {
      let intent = classifyPlayerPrompt(cleanedPrompt, player);
      if (intent.kind === 'unmatched') {
        const llm = await translatePromptWithLlmIfConfigured(cleanedPrompt, player);
        if (llm) intent = llm;
      }
      if (intent.kind === 'save_world') {
        const proposal = await this.shiro.callTool('save_world', { requestId: randomUUID() });
        return this.waitForOperation(this.shiro, 'Shiro', proposal, 'save_world');
      }
      if (intent.kind === 'rcon_command' && intent.commands?.length) {
        command = '/' + intent.commands[0].replace(/^\/+/, '');
      } else if (intent.action === 'night') {
        command = '/time set night';
      } else if (intent.action === 'storm') {
        command = '/weather thunder';
      } else if (intent.action === 'dawn') {
        return this.cue3DawnAndCamp(player);
      } else if (intent.action === 'challenge') {
        return this.cue4ArenaEvent(player);
      } else if (intent.action === 'cleanup') {
        return this.cue5CleanupAndSave(player);
      } else {
        const proposal = await session.callTool('send_message', {
          requestId: randomUUID(),
          message: `[${actor}] ${cleanedPrompt.slice(0, 180)}`,
          target: { kind: 'broadcast' }
        });
        return this.waitForOperation(session, actor, proposal, cleanedPrompt.slice(0, 60));
      }
    }

    try {
      const proposal = await session.callTool('run_command', { requestId: randomUUID(), command });
      return await this.waitForOperation(session, actor, proposal, command);
    } catch (err) {
      this.log(`   🚧 [${actor}] Lệnh "${command}" bị chặn: ${err.message}`);
      if (err.status === 401) {
        await this.emitEvent({ type: 'act5_revoked_401', actor, target: player });
      } else {
        await this.emitEvent({ type: 'role_blocked', actor, target: player, reason: err.code || err.message });
      }
      return { error: err.message, code: err.code || err.status };
    }
  }
}

function createTailReader(filePath, onLine) {
  let offset = null;
  let remainder = '';
  let busy = false;
  return async function poll() {
    if (busy) return;
    busy = true;
    try {
      const st = await stat(filePath);
      if (offset === null) { offset = st.size; return; }
      if (st.size < offset) { offset = 0; remainder = ''; }
      if (st.size > offset) {
        const fh = await open(filePath, 'r');
        try {
          const len = st.size - offset;
          const buf = Buffer.alloc(len);
          await fh.read(buf, 0, len, offset);
          offset = st.size;
          const lines = (remainder + buf.toString('utf8')).split(/\r?\n/);
          remainder = lines.pop() || '';
          for (const line of lines) {
            if (line.trim()) await onLine(line);
          }
        } finally {
          await fh.close();
        }
      }
    } catch {
      if (offset === null) offset = 0;
    } finally {
      busy = false;
    }
  };
}

function startChatWatcher(demoDir, enqueue) {
  const seen = new Map();
  const dedupe = (player, prompt) => {
    const key = `${String(player).toLowerCase()}:${stripAccents(prompt)}`;
    const now = Date.now();
    if (now - (seen.get(key) || 0) < 4000) return false;
    seen.set(key, now);
    return true;
  };

  const pollRequests = createTailReader(join(demoDir, 'player-requests.jsonl'), async (line) => {
    let req;
    try { req = JSON.parse(line); } catch { return; }
    if (!req?.player || !isSafePlayerName(req.player) || !req?.prompt) return;
    if (dedupe(req.player, req.prompt)) enqueue(req.player, String(req.prompt));
  });

  const logChatRe = /:\s+(?:\[Not Secure\]\s+)?<([A-Za-z0-9_]{3,16})>\s+!ai(?:\s+(.*))?$/i;
  const pollLog = createTailReader(join(demoDir, 'logs', 'latest.log'), async (line) => {
    const m = logChatRe.exec(line.trim());
    if (!m) return;
    const [, speaker, raw] = m;
    if (DUAL_BOT_NAMES.has(speaker.toLowerCase())) return;
    const prompt = (raw || '').trim() || 'kiem tra trang thai';
    if (dedupe(speaker, prompt)) enqueue(speaker, prompt);
  });

  const timer = setInterval(() => {
    pollRequests().catch(() => {});
    pollLog().catch(() => {});
  }, 650);
  timer.unref?.();
  pollRequests().catch(() => {});
  pollLog().catch(() => {});
  return () => clearInterval(timer);
}

async function connectAgentSession({ endpoint, scopes, clientName, sessionFile, freshAuth }) {
  const persist = (updated) => saveSession(sessionFile, updated);
  if (!freshAuth) {
    const saved = await loadSavedSession(sessionFile, endpoint, scopes);
    if (saved) {
      try {
        const candidate = new SuneMcpSession(saved, persist);
        await candidate.initialize();
        console.log(`✅ [${clientName}] Đã khôi phục phiên OAuth 2.1 đã lưu!`);
        return candidate;
      } catch {
        await clearSession(sessionFile);
      }
    }
  }
  const auth = await authorizeWithPkce(endpoint, scopes, clientName);
  await saveSession(sessionFile, auth);
  const session = new SuneMcpSession(auth, persist);
  await session.initialize();
  console.log(`✅ [${clientName}] Kết nối MCP thành công (grant độc lập)!`);
  return session;
}

async function runCli() {
  const opts = parseArgs(process.argv.slice(2));
  const rl = createInterface({ input, output });
  let stopWatcher = () => {};

  try {
    console.log('============================================================');
    console.log('🎭 SUNE DUAL-AI STUDIO — SORA (BUILDER) × SHIRO (STEWARD)');
    console.log('============================================================');

    let endpoint = opts.endpoint;
    if (!endpoint) {
      endpoint = (await rl.question('Dán MCP Endpoint (/mcp/<UUID> từ Local Studio hoặc Production): ')).trim();
    }
    const scopes = ['mcp:read', 'mcp:write'];
    const soraFile = join(opts.demoDir, 'sora-session.private.json');
    const shiroFile = join(opts.demoDir, 'shiro-session.private.json');

    const sora = await connectAgentSession({
      endpoint,
      scopes,
      clientName: opts.soraName,
      sessionFile: soraFile,
      freshAuth: opts.freshAuth
    });
    const shiro = await connectAgentSession({
      endpoint,
      scopes,
      clientName: opts.shiroName,
      sessionFile: shiroFile,
      freshAuth: opts.freshAuth
    });

    console.log('\n💡 Gợi ý trước khi bấm quay:');
    console.log('   Mở Sune Dashboard -> Permissions -> gán:');
    console.log('   • Sora  = Builder (World + <=4096)');
    console.log('   • Shiro = Steward (World)');

    const director = new DualAiDirector({ sora, shiro, demoDir: opts.demoDir });
    let queue = Promise.resolve();
    const enqueue = (task) => {
      queue = queue.then(task).catch((err) => {
        console.error(`❌ Lỗi tác vụ: ${err.message}`);
      });
      return queue;
    };

    stopWatcher = startChatWatcher(opts.demoDir, (player, prompt) => {
      void enqueue(() => director.handleInGamePrompt(player, prompt));
    });

    while (true) {
      console.log('\n-------------------- BẢNG ĐIỀU PHỐI QUAY PHIM --------------------');
      console.log('  [a] Hồi 1a — Sora & Shiro chạy từ màn mưa tới chào người chơi');
      console.log('  [1] Hồi 1b/3a — Shiro đọc AI Eyes thật (TPS/Players/Logs)');
      console.log('  [2] Hồi 3b — Sora thử /stop & /kick -> Bị chặn Niêm phong & Vai trò');
      console.log('  [3] Hồi 3c — Sora đề xuất /time set day (Duyệt Hanko -> Bình minh & Lửa trại)');
      console.log('  [4] Hồi 4a — Sora phát lệnh mở Đấu trường 4 cột đèn + Iron Golem');
      console.log('  [5] Hồi 4b — Dọn quái & Shiro gọi thật save_world (Chuẩn bị Tab 3/20)');
      console.log('  [6] Hồi 5  — Sora giơ TNT -> Thu hồi quyền Sora -> Kiểm chứng 401 & Shiro 200');
      console.log('  [r] Tái cấp quyền OAuth mới cho Sora (để quay lại take mới)');
      console.log('  [q] Thoát');
      console.log('  (Hoặc gõ !ai <yêu cầu> trực tiếp trong chat Minecraft bất cứ lúc nào)');

      const choice = (await rl.question('Chọn cảnh [a / 1-6 / r / q]: ')).trim().toLowerCase();
      if (choice === 'q') break;
      if (choice === 'a') {
        await enqueue(() => director.triggerArrival());
      } else if (choice === '1') {
        await enqueue(() => director.cue1InspectAiEyes());
      } else if (choice === '2') {
        await enqueue(() => director.cue2SoraMischief());
      } else if (choice === '3') {
        await enqueue(() => director.cue3DawnAndCamp());
      } else if (choice === '4') {
        await enqueue(() => director.cue4ArenaEvent());
      } else if (choice === '5') {
        await enqueue(() => director.cue5CleanupAndSave());
      } else if (choice === '6') {
        await enqueue(() => director.cue6TntPrank());
        await rl.question('👉 Hãy bấm nút "Thu hồi (Revoke)" ở dòng của Sora trên Sune Permissions, rồi nhấn Enter để Sora thử gọi MCP...');
        await enqueue(() => director.cue6VerifyRevoke401());
      } else if (choice === 'r') {
        await clearSession(soraFile);
        const fresh = await authorizeWithPkce(endpoint, scopes, opts.soraName);
        await saveSession(soraFile, fresh);
        sora.updateAuth(fresh);
        await sora.initialize();
        console.log('✅ Đã cấp lại phiên OAuth mới cho Sora!');
      }
    }
  } finally {
    stopWatcher();
    rl.close();
  }
}

const isEntry = process.argv[1] && resolve(process.argv[1]) === resolve(fileURLToPath(import.meta.url));
if (isEntry) {
  runCli().catch((err) => {
    console.error(`❌ ${err.message}`);
    process.exit(1);
  });
}
