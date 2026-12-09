import { createServer } from 'node:http';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { createInterface } from 'node:readline/promises';
import { stdin as input, stdout as output } from 'node:process';
import { spawn } from 'node:child_process';
import { setTimeout as delay } from 'node:timers/promises';

function parseArgs(argv) {
  const opts = { endpoint: '', readOnly: false, clientName: 'Sune World Steward (AI Agent)' };
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--endpoint' && argv[i + 1]) opts.endpoint = argv[++i].trim();
    else if (argv[i] === '--read-only') opts.readOnly = true;
    else if (argv[i] === '--client-name' && argv[i + 1]) opts.clientName = argv[++i].trim();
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
    const dataLine = text.split(/\r?\n/).find(line => line.startsWith('data: '));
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
  const callbackPromise = new Promise((resolve, reject) => {
    callbackResolver = resolve;
    callbackRejecter = reject;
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
      '<!doctype html><meta charset="utf-8"><title>Sune MCP — Đã cấp quyền</title><body style="font-family:system-ui,sans-serif;background:#0f273c;color:#f4f8fc;padding:48px;text-align:center"><h2>✅ Đã cấp quyền MCP thành công cho Sune World Steward!</h2><p>Hãy quay lại cửa sổ Terminal của AI Agent để bắt đầu quản lý thế giới Minecraft.</p></body>'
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
      clientInfo: { name: 'Sune World Steward', version: '1.0.0' }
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

async function waitForOperation(session, operationId) {
  console.log(`   🆔 Mã thao tác: ${operationId}`);
  console.log('   ⏳ Đang chờ Admin xem xét và bấm "Duyệt yêu cầu này" trên Sune Dashboard (mục Quyền truy cập / Permissions)...');
  let lastState = 'pending';
  for (let attempt = 0; attempt < 150; attempt++) {
    await delay(2000);
    const op = await session.callTool('get_operation', { operationId });
    if (op.state !== lastState) {
      lastState = op.state;
      if (op.state === 'approved') {
        console.log('   👍 Admin đã phê duyệt! Sune Connector đang chuyển lệnh an toàn xuống Minecraft...');
      } else if (op.state === 'executing') {
        console.log('   ⚙️ Connector đang thực thi lệnh trên RCON nội bộ...');
      }
    }
    if (['succeeded', 'failed', 'rejected', 'expired', 'canceled', 'unknown'].includes(op.state)) {
      if (op.state === 'succeeded') {
        console.log(`   ✅ HOÀN TẤT THÀNH CÔNG! Kết quả xác nhận từ host: ${op.resultCode || 'RCON_CONFIRMED'}`);
      } else if (op.state === 'rejected') {
        console.log('   🚫 Admin đã TỪ CHỐI yêu cầu này trên Sune Dashboard. Lệnh không được gửi tới Minecraft.');
      } else {
        console.log(`   ⚠️ Trạng thái kết thúc: ${op.state} (${op.resultCode || 'no_code'})`);
      }
      return op;
    }
  }
  throw new Error('Quá thời gian chờ phê duyệt thao tác.');
}

async function inspectWorld(session) {
  console.log('\n🤖 [AI Agent] Đang đọc trạng thái thế giới qua Sune MCP...');
  const [status, players] = await Promise.all([
    session.callTool('get_server_status', {}),
    session.callTool('get_online_players', {})
  ]);
  const onlineNames = (players.items || []).map(p => p.name);
  console.log(`   🟢 Trạng thái máy chủ : ${status.serverState} (Độ tươi dữ liệu: ${status.freshness?.state})`);
  console.log(`   👥 Người chơi online  : ${onlineNames.length} / ${status.metrics?.maxPlayers ?? '?'} ${onlineNames.length ? '→ ' + onlineNames.join(', ') : '(Đang trống)'}`);
  console.log(`   🕒 Thời điểm quan sát : ${status.observedAt || 'chưa có'}`);
  return { status, players, onlineNames };
}

async function proposeBroadcast(session, message) {
  console.log(`\n🤖 [AI Agent] Đề xuất gửi thông báo vào thế giới: "${message}"`);
  const proposal = await session.callTool('send_message', {
    requestId: randomUUID(),
    message,
    target: { kind: 'broadcast' }
  });
  return waitForOperation(session, proposal.id);
}

async function proposeWorldSave(session) {
  console.log('\n🤖 [AI Agent] Đề xuất lưu dữ liệu thế giới an toàn (save-all flush)...');
  const proposal = await session.callTool('save_world', {
    requestId: randomUUID()
  });
  return waitForOperation(session, proposal.id);
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  const rl = createInterface({ input, output });

  try {
    console.log('============================================================');
    console.log('🤖 SUNE WORLD STEWARD — AI AGENT QUẢN LÝ THẾ GIỚI MINECRAFT');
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
    console.log(`🧰 Công cụ Sune cấp cho phiên này: ${availableTools.map(t => t.name).join(', ')}`);
    if (!opts.readOnly && !availableTools.some(t => t.name === 'send_message' || t.name === 'save_world')) {
      console.log('💡 Lưu ý: Hiện chưa thấy send_message / save_world trong danh sách công cụ.');
      console.log('   Hãy chắc chắn Connector đang chạy với allowApprovedWrites=true VÀ bạn đã bật chính sách "Cần phê duyệt (Approval)" cho Tin nhắn & Lưu thế giới trong mục Quyền truy cập trên Sune!');
    }

    while (true) {
      console.log('\n------------------------------------------------------------');
      console.log('Chọn hành động cho AI Agent (phục vụ quay video demo):');
      console.log('  [1] Kiểm tra trạng thái thế giới & người chơi ảo đang online');
      console.log('  [2] Đề xuất gửi thông báo vào thế giới (chờ Admin duyệt trên Sune)');
      console.log('  [3] Đề xuất lưu dữ liệu thế giới save_world (chờ Admin duyệt trên Sune)');
      console.log('  [4] 🎬 Chạy trọn luồng AI Quản lý Thế giới (Đọc người chơi -> Thông báo -> Lưu map)');
      console.log('  [5] 🛡️ Kiểm chứng sau khi Admin bấm "Thu hồi (Revoke)" quyền trên Sune');
      console.log('  [0] Thoát');
      const choice = (await rl.question('Lựa chọn của bạn [1-5, 0]: ')).trim();

      if (choice === '0') break;
      try {
        if (choice === '1' || choice === '5') {
          await inspectWorld(session);
          if (choice === '5') {
            console.log('   ℹ️ Quyền hiện vẫn còn hiệu lực. Hãy bấm "Thu hồi / Revoke" trên trang Quyền truy cập của Sune rồi chọn lại [5]!');
          }
        } else if (choice === '2') {
          const custom = (await rl.question('Nội dung thông báo (Enter để dùng câu mẫu): ')).trim();
          const msg = custom || 'Thông báo từ Sune AI: Máy chủ sắp lưu dữ liệu thế giới, chúc mọi người chơi vui!';
          await proposeBroadcast(session, msg);
        } else if (choice === '3') {
          await proposeWorldSave(session);
        } else if (choice === '4') {
          const { onlineNames } = await inspectWorld(session);
          const greeting = onlineNames.length
            ? `Sune AI chào ${onlineNames.join(', ')}! Hệ thống chuẩn bị lưu dữ liệu thế giới định kỳ.`
            : 'Sune AI thông báo: Hệ thống chuẩn bị lưu dữ liệu thế giới định kỳ.';
          const broadcastResult = await proposeBroadcast(session, greeting);
          if (broadcastResult.state === 'succeeded') {
            await proposeWorldSave(session);
            console.log('\n🎉 Chu trình bảo trì thế giới có người phê duyệt đã hoàn tất trọn vẹn!');
          }
        }
      } catch (err) {
        if (err.status === 401) {
          console.log(`\n⛔ BỊ CHẶN TỨC THÌ: ${err.message}`);
          console.log('   → Bằng chứng bảo mật: Sune MCP Control Layer đã cắt quyền của AI ngay lập tức mà không cần tắt Minecraft Server!');
        } else {
          console.error(`\n⚠️ Không thực hiện được: ${err.message}`);
        }
      }
    }
  } finally {
    rl.close();
    input.pause();
  }
}

main().catch((err) => {
  console.error(`\n❌ Lỗi khởi chạy Sune Demo Agent: ${err.message}`);
  process.exitCode = 1;
});
