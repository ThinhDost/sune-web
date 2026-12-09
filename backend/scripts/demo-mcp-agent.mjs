import { createServer } from 'node:http';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { open, stat } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { createInterface } from 'node:readline/promises';
import { stdin as input, stdout as output } from 'node:process';
import { spawn } from 'node:child_process';
import { setTimeout as delay } from 'node:timers/promises';
import {
  DEFAULT_DEMO_DIR,
  appendJsonLine,
  buildProposalMessage,
  classifyPlayerPrompt,
  isSafePlayerName,
  loadOrEnsureDemoConfig,
  stripAccents
} from './demo-world-shared.mjs';

const DEFAULT_BOT_NAMES = new Set(['linh_builder', 'minh_explorer', 'redstonefox']);

function parseArgs(argv) {
  const opts = {
    endpoint: '',
    readOnly: false,
    clientName: 'Sune World Steward (AI Agent)',
    demoDir: DEFAULT_DEMO_DIR
  };
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--endpoint' && argv[i + 1]) opts.endpoint = argv[++i].trim();
    else if (argv[i] === '--read-only') opts.readOnly = true;
    else if (argv[i] === '--client-name' && argv[i + 1]) opts.clientName = argv[++i].trim();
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

async function authorizeWithPkce(endpointUrl, scopes, clientName) {
  const parsed = new URL(endpointUrl);
  if (parsed.protocol !== 'https:' && !(parsed.protocol === 'http:' && parsed.hostname === '127.0.0.1')) {
    throw new Error('MCP Endpoint phải sử dụng HTTPS (ví dụ https://sune-web-staging.pages.dev/mcp/<UUID>).');
  }
  const match = /^\/mcp\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i.exec(parsed.pathname);
  if (!match) {
    throw new Error('Định dạng MCP Endpoint không hợp lệ. Hãy sao chép đúng URL dạng https://.../mcp/<INSTANCE_UUID> từ mục MCP Servers.');
  }
  const origin = parsed.origin;
  const instanceId = match[1];

  console.log('\n🔍 [1/4] Đang khám phá cấu hình OAuth2 Protected Resource từ Sune...');
  const prRes = await fetch(`${origin}/.well-known/oauth-protected-resource/mcp/${instanceId}`);
  if (!prRes.ok) throw new Error(`Không tìm thấy metadata OAuth của MCP instance (HTTP ${prRes.status}). Hãy chắc chắn Instance đã ở trạng thái Ready.`);
  const prMeta = await prRes.json();
  const issuerUrl = prMeta.authorization_servers?.[0];
  if (!issuerUrl) throw new Error('Thiếu authorization_servers trong metadata.');

  const issuerPath = new URL(issuerUrl).pathname;
  const asRes = await fetch(`${origin}/.well-known/oauth-authorization-server${issuerPath}`);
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
        '<!doctype html><meta charset="utf-8"><title>Sune MCP — Đã từ chối</title><body style="font-family:sans-serif;padding:40px"><h2>❌ Yêu cầu cấp quyền đã bị từ chối.</h2><p>Bạn có thể đóng tab này.</p></body>'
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
      '<!doctype html><meta charset="utf-8"><title>Sune MCP — Đã cấp quyền</title><body style="font-family:system-ui,sans-serif;background:#0f273c;color:#f4f8fc;padding:48px;text-align:center"><h2>✅ Đã cấp quyền MCP thành công cho Sune World Steward!</h2><p>Bây giờ bạn có thể vào trực tiếp Minecraft và gõ <b>!ai ...</b> trong khung chat để xem AI tác động thế giới!</p></body>'
    );
    callbackResolver(code);
  });

  await new Promise((done, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', done);
  });

  const port = server.address().port;
  const redirectUri = `http://127.0.0.1:${port}/callback`;

  try {
    console.log('📝 [2/4] Đang đăng ký phiên client động (Dynamic Client Registration)...');
    const regRes = await fetch(asMeta.registration_endpoint, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        client_name: clientName,
        redirect_uris: [redirectUri],
        token_endpoint_auth_method: 'none',
        grant_types: ['authorization_code', 'refresh_token'],
        response_types: ['code']
      })
    });
    if (!regRes.ok) throw new Error(`Đăng ký client thất bại (HTTP ${regRes.status}).`);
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

    console.log(`🌐 [3/4] Đang mở trình duyệt để bạn xác nhận quyền (${scopes.join(' ')}) trên Sune...`);
    console.log('   Nếu trình duyệt chưa tự mở, hãy mở đường dẫn sau (trong cùng trình duyệt đã đăng nhập Sune):');
    console.log(`   ${authorizeUrl}\n`);
    openBrowser(authorizeUrl);

    const timeoutAc = new AbortController();
    let code;
    try {
      code = await Promise.race([
        callbackPromise,
        delay(180000, undefined, { signal: timeoutAc.signal }).then(
          () => {
            throw new Error('Hết thời gian chờ phê duyệt OAuth trên trình duyệt (3 phút).');
          },
          (err) => {
            if (err?.name === 'AbortError') return new Promise(() => {});
            throw err;
          }
        )
      ]);
    } finally {
      timeoutAc.abort();
    }

    console.log('🔐 [4/4] Đang trao đổi mã PKCE lấy phiên truy cập MCP trong bộ nhớ...');
    const tokenRes = await fetch(asMeta.token_endpoint, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'authorization_code',
        client_id: clientId,
        code,
        redirect_uri: redirectUri,
        code_verifier: verifier,
        resource: prMeta.resource
      })
    });
    if (!tokenRes.ok) {
      throw new Error(`Đổi mã OAuth thất bại (HTTP ${tokenRes.status}).`);
    }
    const tokens = await tokenRes.json();
    return { resource: prMeta.resource, accessToken: tokens.access_token, scope: tokens.scope || scopes.join(' ') };
  } finally {
    server.closeAllConnections?.();
    server.close();
  }
}

class SuneMcpSession {
  constructor(resource, accessToken) {
    this.resource = resource;
    this.accessToken = accessToken;
    this.nextId = 1;
  }

  async rpc(method, params = {}) {
    const res = await fetch(this.resource, {
      method: 'POST',
      headers: {
        authorization: `Bearer ${this.accessToken}`,
        'content-type': 'application/json',
        accept: 'application/json, text/event-stream',
        'mcp-protocol-version': '2025-11-25'
      },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: this.nextId++,
        method,
        params
      })
    });
    if (res.status === 401) {
      const err = new Error('401 Unauthorized — Quyền truy cập MCP của Agent đã bị thu hồi hoặc hết hạn!');
      err.status = 401;
      throw err;
    }
    if (res.status === 403) {
      const www = res.headers.get('www-authenticate') || '';
      const err = new Error(`403 Forbidden — Thiếu quyền hoặc chính sách chặn (${www || 'insufficient_scope'})`);
      err.status = 403;
      throw err;
    }
    if (!res.ok) {
      throw new Error(`MCP HTTP ${res.status}`);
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
      clientInfo: { name: 'Sune World Steward', version: '1.1.0' }
    });
  }

  async listTools() {
    const result = await this.rpc('tools/list', {});
    return result.tools || [];
  }

  async callTool(name, args = {}) {
    const result = await this.rpc('tools/call', { name, arguments: args });
    const raw = result?.content?.[0]?.text;
    const parsed = raw ? JSON.parse(raw) : result;
    if (result?.isError || parsed?.error) {
      const code = parsed?.error?.code || 'TOOL_ERROR';
      const msg = parsed?.error?.message || raw;
      const err = new Error(`[${code}] ${msg}`);
      err.code = code;
      throw err;
    }
    return parsed;
  }
}

async function emitAgentEvent(demoDir, payload) {
  try {
    await appendJsonLine(join(demoDir, 'agent-events.jsonl'), {
      ts: Date.now(),
      ...payload
    });
  } catch {}
}

async function waitForOperation(session, demoDir, operationId, summary) {
  console.log(`   🆔 Mã thao tác: ${operationId}`);
  console.log('   ⏳ Đang chờ Admin xem xét và bấm "Duyệt" trên Sune Dashboard (mục Quyền truy cập / Permissions)...');
  await emitAgentEvent(demoDir, { type: 'proposal_created', operationId, summary });

  let lastState = 'pending';
  for (let attempt = 0; attempt < 150; attempt++) {
    await delay(2000);
    const op = await session.callTool('get_operation', { operationId });
    if (op.state !== lastState) {
      lastState = op.state;
      if (op.state === 'approved') {
        console.log('   👍 Admin đã phê duyệt! Sune Connector đang chuyển lệnh xuống thế giới Minecraft...');
      } else if (op.state === 'executing') {
        console.log('   ⚙️ Connector đang thực thi lệnh trên RCON nội bộ...');
      }
    }
    if (['succeeded', 'failed', 'rejected', 'expired', 'canceled', 'unknown'].includes(op.state)) {
      if (op.state === 'succeeded') {
        console.log(`   ✅ ĐÃ THỰC THI TRONG MINECRAFT! Mã xác nhận: ${op.resultCode || 'RCON_CONFIRMED'}`);
      } else if (op.state === 'rejected') {
        console.log('   🚫 Admin đã TỪ CHỐI yêu cầu này trên Sune Dashboard. Thế giới không bị thay đổi.');
        await emitAgentEvent(demoDir, { type: 'proposal_rejected', operationId, summary });
      } else {
        console.log(`   ⚠️ Trạng thái kết thúc: ${op.state} (${op.resultCode || 'no_code'})`);
      }
      return op;
    }
  }
  throw new Error('Quá thời gian chờ phê duyệt thao tác.');
}

async function inspectWorld(session) {
  console.log('\n🤖 [AI Agent] Đang quan sát thế giới qua Sune MCP...');
  const [status, players] = await Promise.all([
    session.callTool('get_server_status', {}),
    session.callTool('get_online_players', {})
  ]);
  const onlineNames = (players.items || []).map((p) => p.name);
  const humanPlayers = onlineNames.filter((n) => !DEFAULT_BOT_NAMES.has(String(n).toLowerCase()) && isSafePlayerName(n));
  console.log(`   🟢 Trạng thái máy chủ : ${status.serverState} (Độ tươi dữ liệu: ${status.freshness?.state})`);
  console.log(`   👥 Người chơi online  : ${onlineNames.length} / ${status.metrics?.maxPlayers ?? '?'} ${onlineNames.length ? '→ ' + onlineNames.join(', ') : '(Đang trống)'}`);
  if (humanPlayers.length) {
    console.log(`   🎮 Người chơi thật    : ${humanPlayers.join(', ')}`);
  }
  return { status, players, onlineNames, humanPlayers };
}

async function proposeWorldImpact(session, demoDir, action, explicitTarget = '', customNote = '') {
  const { humanPlayers, onlineNames } = await inspectWorld(session);
  const target = isSafePlayerName(explicitTarget)
    ? explicitTarget
    : (humanPlayers[0] || 'all');

  const cfg = await loadOrEnsureDemoConfig(demoDir);
  const secret = cfg?.directorSecret || 'sune-demo-fallback-secret-key-local-only';
  const built = buildProposalMessage({ action, target, secret, customNote });

  console.log(`\n🤖 [AI Agent] Đề xuất tác động 3D "${action}" cho ${target === 'all' ? (onlineNames.join(', ') || 'thế giới') : target}:`);
  console.log(`   📨 Nội dung gửi lên Sune: "${built.message}"`);

  const proposal = await session.callTool('send_message', {
    requestId: randomUUID(),
    message: built.message,
    target: { kind: 'broadcast' }
  });
  return waitForOperation(session, demoDir, proposal.id, action);
}

async function proposeWorldSave(session, demoDir) {
  console.log('\n🤖 [AI Agent] Đề xuất lưu dữ liệu thế giới an toàn (save-all flush)...');
  const proposal = await session.callTool('save_world', {
    requestId: randomUUID()
  });
  return waitForOperation(session, demoDir, proposal.id, 'save_world');
}

async function handleInGamePrompt(session, demoDir, player, prompt) {
  console.log('\n============================================================');
  console.log(`🎮 [YÊU CẦU TỪ TRONG GAME] <${player}> !ai ${prompt}`);
  const intent = classifyPlayerPrompt(prompt);
  console.log(`🧠 [AI Agent Phân tích] Ý định: ${intent.descriptionVi}`);
  console.log('============================================================');

  if (intent.kind === 'save_world') {
    await inspectWorld(session);
    return proposeWorldSave(session, demoDir);
  }
  return proposeWorldImpact(session, demoDir, intent.action, player, intent.customNote || '');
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
      if (offset === null) {
        offset = st.size;
        return;
      }
      if (st.size < offset) {
        offset = 0;
        remainder = '';
      }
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
      if (offset === null) {
        offset = 0;
      }
    } finally {
      busy = false;
    }
  };
}

function startInGameChatWatcher({ demoDir, enqueueAction }) {
  const recentDedupe = new Map();
  const shouldProcess = (player, prompt) => {
    const key = `${String(player).toLowerCase()}:${stripAccents(prompt)}`;
    const now = Date.now();
    const prev = recentDedupe.get(key) || 0;
    if (now - prev < 4000) return false;
    recentDedupe.set(key, now);
    return true;
  };

  const pollRequestsJsonl = createTailReader(join(demoDir, 'player-requests.jsonl'), async (line) => {
    let req;
    try { req = JSON.parse(line); } catch { return; }
    if (!req?.player || !isSafePlayerName(req.player) || !req?.prompt) return;
    if (!shouldProcess(req.player, req.prompt)) return;
    enqueueAction(req.player, String(req.prompt));
  });

  // Dự phòng đọc trực tiếp logs/latest.log phòng trường hợp người chơi vào test một mình chưa bật bot
  const logChatRe = /:\s+(?:\[Not Secure\]\s+)?<([A-Za-z0-9_]{3,16})>\s+!ai(?:\s+(.*))?$/i;
  const pollLatestLog = createTailReader(join(demoDir, 'logs', 'latest.log'), async (line) => {
    const m = logChatRe.exec(line.trim());
    if (!m) return;
    const [, speaker, rawPrompt] = m;
    if (DEFAULT_BOT_NAMES.has(speaker.toLowerCase())) return;
    const prompt = (rawPrompt || '').trim() || 'hỗ trợ thế giới';
    if (!shouldProcess(speaker, prompt)) return;
    enqueueAction(speaker, prompt);
  });

  const timer = setInterval(() => {
    pollRequestsJsonl().catch(() => {});
    pollLatestLog().catch(() => {});
  }, 650);
  timer.unref?.();

  // Khởi tạo offset ở cuối file hiện tại ngay khi bắt đầu
  pollRequestsJsonl().catch(() => {});
  pollLatestLog().catch(() => {});

  return () => clearInterval(timer);
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  const rl = createInterface({ input, output });
  let stopWatcher = () => {};

  try {
    console.log('============================================================');
    console.log('🤖 SUNE WORLD STEWARD — AI AGENT TÁC ĐỘNG THẾ GIỚI MINECRAFT');
    console.log('============================================================');

    let endpoint = opts.endpoint;
    if (!endpoint) {
      endpoint = (await rl.question('Dán MCP Endpoint của bạn (từ mục MCP Servers trên Sune): ')).trim();
    }
    const scopes = opts.readOnly ? ['mcp:read'] : ['mcp:read', 'mcp:write'];
    const auth = await authorizeWithPkce(endpoint, scopes, opts.clientName);

    const session = new SuneMcpSession(auth.resource, auth.accessToken);
    await session.initialize();
    const availableTools = await session.listTools();
    console.log(`\n✅ Kết nối MCP sẵn sàng! Phạm vi quyền: ${auth.scope}`);
    console.log(`🧰 Công cụ Sune cấp cho phiên này: ${availableTools.map((t) => t.name).join(', ')}`);
    if (!opts.readOnly && !availableTools.some((t) => t.name === 'send_message' || t.name === 'save_world')) {
      console.log('💡 Lưu ý: Hiện chưa thấy send_message / save_world trong danh sách công cụ.');
      console.log('   Hãy chắc chắn Connector đang chạy với allowApprovedWrites=true VÀ bạn đã bật chính sách "Cần phê duyệt (Approval)" cho Tin nhắn & Lưu thế giới trong mục Quyền truy cập trên Sune!');
    }

    let queueChain = Promise.resolve();
    const runExclusive = (taskFn) => {
      const next = queueChain.then(taskFn, taskFn);
      queueChain = next.catch(() => {});
      return next;
    };

    const handleAgentError = async (err) => {
      if (err.status === 401) {
        console.log(`\n⛔ BỊ CHẶN TỨC THÌ: ${err.message}`);
        console.log('   → Bằng chứng bảo mật: Sune MCP Control Layer đã cắt quyền của AI ngay lập tức mà không cần tắt Minecraft Server!');
        await emitAgentEvent(opts.demoDir, { type: 'agent_revoked_401' });
      } else {
        console.error(`\n⚠️ Không thực hiện được: ${err.message}`);
        await emitAgentEvent(opts.demoDir, { type: 'agent_error', message: err.message });
      }
    };

    stopWatcher = startInGameChatWatcher({
      demoDir: opts.demoDir,
      enqueueAction: (player, prompt) => {
        runExclusive(async () => {
          try {
            await handleInGamePrompt(session, opts.demoDir, player, prompt);
          } catch (err) {
            await handleAgentError(err);
          }
          console.log('\n👉 (Đang lắng nghe !ai trong Minecraft — hoặc nhập lựa chọn menu bên dưới):');
        });
      }
    });

    while (true) {
      console.log('\n------------------------------------------------------------');
      console.log('💬 TRONG GAME MINECRAFT: Gõ thẳng "!ai bình minh", "!ai tiếp tế lửa trại", "!ai mở thử thách", "!ai dọn quái hồi máu"');
      console.log('Chọn hành động cho AI Agent (menu dự phòng ngoài Terminal):');
      console.log('  [1] Kiểm tra trạng thái thế giới & người chơi (thật + ảo) đang online');
      console.log('  [2] ☀ Đổi bầu trời sang Bình minh nắng đẹp & Quang mây (chờ Duyệt trên Sune)');
      console.log('  [3] ✦ Quản gia Linh_Builder chạy tới tặng trang bị & dựng lửa trại (chờ Duyệt)');
      console.log('  [4] ⚔ Mở Sự kiện Thử thách Sinh tồn + Iron Golem hộ vệ (chờ Duyệt)');
      console.log('  [5] ✔ Kết thúc Thử thách, dọn quái, hồi máu & thưởng Kim cương (chờ Duyệt)');
      console.log('  [6] ⚡ Chuyển bầu trời sang Đêm mưa bão sấm sét (chờ Duyệt)');
      console.log('  [7] 💾 Lưu dữ liệu thế giới save_world + thông báo (chờ Duyệt)');
      console.log('  [8] 🛡 Kiểm chứng bị chặn 401 ngay sau khi bấm "Thu hồi (Revoke)" trên Sune');
      console.log('  [0] Thoát');
      const choice = (await rl.question('Lựa chọn của bạn [1-8, 0]: ')).trim();

      if (choice === '0') break;
      await runExclusive(async () => {
        try {
          if (choice === '1' || choice === '8') {
            await inspectWorld(session);
            if (choice === '8') {
              console.log('   ℹ️ Quyền hiện vẫn còn hiệu lực. Hãy bấm "Thu hồi / Revoke" trên trang Quyền truy cập của Sune rồi chọn lại [8] (hoặc gõ !ai trong game)!');
            }
          } else if (choice === '2') {
            await proposeWorldImpact(session, opts.demoDir, 'dawn');
          } else if (choice === '3') {
            await proposeWorldImpact(session, opts.demoDir, 'camp');
          } else if (choice === '4') {
            await proposeWorldImpact(session, opts.demoDir, 'challenge');
          } else if (choice === '5') {
            await proposeWorldImpact(session, opts.demoDir, 'cleanup');
          } else if (choice === '6') {
            await proposeWorldImpact(session, opts.demoDir, 'storm');
          } else if (choice === '7') {
            const { onlineNames } = await inspectWorld(session);
            const broadcastResult = await proposeWorldImpact(
              session,
              opts.demoDir,
              'celebrate',
              '',
              `Chào ${onlineNames.join(', ') || 'mọi người'}! Hệ thống chuẩn bị lưu thế giới định kỳ`
            );
            if (broadcastResult.state === 'succeeded') {
              await proposeWorldSave(session, opts.demoDir);
              console.log('\n🎉 Chu trình thông báo + lưu thế giới có người phê duyệt đã hoàn tất!');
            }
          }
        } catch (err) {
          await handleAgentError(err);
        }
      });
    }
  } finally {
    stopWatcher();
    rl.close();
    input.pause();
  }
}

main().catch((err) => {
  console.error(`\n❌ Lỗi khởi chạy Sune Demo Agent: ${err.message}`);
  process.exitCode = 1;
});
