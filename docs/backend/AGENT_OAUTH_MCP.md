# Agent OAuth và MCP gateway — mốc 2

Ngày 2026-10-10. Phần này đã kiểm thử bằng workerd/PostgreSQL riêng và deploy production sau yêu cầu của người dùng. Discord vẫn đăng nhập dashboard. Agent có OAuth riêng và chỉ đọc observations đã lưu; [connector](CONNECTOR_PROTOCOL.md) đã gửi observations Minecraft thật qua HTTPS production. Người dùng xác nhận Antigravity CLI OAuth/status/0 người chơi, thu hồi grant chặn request mới và dashboard vẫn khớp/dữ liệu mới. Xem [kết quả và giới hạn](READONLY_ACCEPTANCE.md). Thu phí tiếp tục ngoài phạm vi.

## Đường đi của một yêu cầu

**Source tiếp nối ngày 2026-10-12, chưa deploy:** hỗ trợ `mcp:write` được người dùng đồng ý riêng và HTTP `insufficient_scope` để client xin thêm quyền. Scope này chỉ cho đề nghị; từng thao tác vẫn cần phê duyệt web và host/policy opt-in. Grant cũ được migration 006 giữ `mcp:read`; reauthorize tạo grant thay thế, không nâng token cũ. `get_operation` đọc tiến độ của chính grant theo policy status, không cần console log capability. Xem [APPROVED_OPERATIONS.md](APPROVED_OPERATIONS.md). Luồng production bên dưới vẫn là bản chỉ đọc đã được người dùng xác nhận.

1. Admin tạo instance từ server đã được adapter xác minh. Activation kiểm tra binding gốc, capability status và entitlement kỹ thuật đang active. Worker chỉ cho activate khi `MCP_ENABLED=true` và binding `OAUTH_KV` có thật.
2. Client mở `/mcp/{instanceId}`. Khi chưa có token, response 401 có `WWW-Authenticate` trỏ tới metadata của chính instance.
3. Client discovery, đăng ký OAuth dynamic client và dùng PKCE S256. Admin đăng nhập Discord nếu cần, xem tên client/server/quyền đọc và chủ đích đồng ý trên form. Tên client tự đăng ký chưa được xác minh; không dùng tên đó làm bằng chứng đáng tin.
4. Mã một lần đổi thành bearer access token cho đúng resource. MCP không chấp nhận Discord token, web session cookie hoặc credential Minecraft. Access token hết hạn sau 15 phút; grant/refresh giới hạn 7 ngày, sau đó cấp quyền lại.
5. Mỗi request và mỗi tool call kiểm tra PostgreSQL: grant active/chưa hết hạn, current owner/admin membership, instance/connection ready, entitlement active, binding version khớp và policy hiện tại. Chỉ tin token hợp lệ chưa đủ.

## Các endpoint thực

| Endpoint | Hành vi |
| --- | --- |
| `/.well-known/oauth-protected-resource/mcp/{id}` | Resource metadata, issuer theo instance |
| `/.well-known/oauth-authorization-server/oauth/{id}` | OAuth server metadata với issuer echo đúng path |
| `/oauth/{id}/register` | DCR do thư viện kiểm tra metadata/redirect; không fetch CIMD/jwks URL tùy ý |
| `/oauth/{id}/authorize` GET/POST | Browser-bound consent; POST cần exact Origin và CSRF của session |
| `/oauth/{id}/token` POST | Authorization code, refresh, và RFC 7009 token revocation theo thư viện |
| `/mcp/{id}` | SDK MCP Fetch handler, bearer-only, stateless |
| `GET /api/v1/mcp-instances/{id}/client-config` | Profile `mcpServers.sune.serverUrl`, OAuth; admin-only, instance ready, không token |
| `GET /api/v1/workspaces/{id}/agent-grants` | Admin-only, signed pagination, không bearer/refresh token |
| `POST /api/v1/workspaces/{id}/agent-grants/{grantId}/revoke` | Session/CSRF, Idempotency-Key, If-Match; audit và revoke trong transaction |

REST OpenAPI mô tả các route quản lý grant/profile; OAuth/MCP wire protocol do SDK và thư viện thực thi riêng. Node runner thông thường giữ MCP disabled: handler OAuth cần Workers KV và Fetch runtime.

## Bảo vệ và giới hạn

Migration `003_agent_authorization.sql` thêm `agent_grants` và `auth_exchange_guards`. Workers KV của thư viện lưu client/grant/token với props mã hóa; PostgreSQL không lưu bearer, refresh, code hay consent handle thô. KV có eventual consistency, vì vậy mã/refresh/consent còn có replay gate bằng hash + transaction/row lock PostgreSQL. Code/refresh chỉ dùng một lần; refresh response bị mất cần cấp quyền lại thay vì thử cùng token. Guard giữ tối đa thời hạn cấu hình 8 ngày; cleanup tự động chưa có ở mốc này.

Grant admin-revoke chặn request mới ngay qua database, không đợi KV replication. RFC 7009 cũng lưu hash-denial cho token được gửi; khi access token hợp lệ thuộc client gửi revoke, Sune thu hồi cả PG grant. Thu hồi refresh token không tự hứa mọi access token liên quan bị hủy ngay: dùng API grant revoke để thu hồi cả client chắc chắn. Token không được chuyển tới host.

SDK `@modelcontextprotocol/server` 2.3.1 xử lý JSON-RPC/Streamable HTTP, legacy stateless và validation. Dùng `CfWorkerJsonSchemaValidator`; không sinh mã từ schema client trong Workers. OAuth dùng `@cloudflare/workers-oauth-provider` 1.2.3. JSON response cho các read call; SDK legacy SSE được chuyển tiếp dưới dạng stream, pool giữ tới hết/cancel với deadline 30 giây. Không bật sampling, notifications subscription hoặc reverse calls trong MVP này. Mỗi request 16 KiB; URL 8 KiB. Rate limit Cloudflare vẫn theo điểm mạng/IP, chưa phải quota toàn cầu.

Tools hiện chỉ `get_server_status`, `get_online_players`, `read_console_logs`, và chỉ hiện khi connection capability/policy cho phép. Logs là history đã lưu, không console command; raw `minecraft_command`, shell và write tools không được đăng ký. Không manufacture metrics/log/player observations. Freshness vẫn 30 giây; không có observation thì unavailable/null. Minecraft log/player text là dữ liệu không đáng tin và không phải chỉ dẫn cho Agent.

## Kiểm chứng và rollout

67 ca Node/PostgreSQL và 11 ca workerd/PostgreSQL đã qua, dùng runtime role hạn chế và database tạm. Bộ workerd có DCR/PKCE/consent, SDK client 2.3.1, protocol 2026-07-28, legacy 2025-11-25, replay đồng thời, resource isolation, CSRF, revoke, role loss, suspend, binding/policy changes. Gateway tests xác minh OAuth discovery proxy, preview isolation và không buffer SSE. Đây là bằng chứng phần mềm của mốc 2. Mốc sau kiểm chứng Minecraft thật và production client flow riêng, được ghi trong [hồ sơ acceptance](READONLY_ACCEPTANCE.md).

Người dùng báo Antigravity CLI **1.3.2**; binary cài trên máy khi kiểm tra báo **1.3.3**. Help xác nhận `agy mcp add --type http sune <MCP_URL>`; [tài liệu CLI chính thức](https://www.antigravity.google/docs/mcp?tab=cli) mô tả `serverUrl` và OAuth. Profile được giữ theo tài liệu; người dùng đã xác nhận consent/call và revoke denial bằng CLI thật sau bản sửa browser OAuth. Không dùng help thiếu OAuth flags làm bằng chứng rằng CLI không hỗ trợ OAuth. Gemini CLI có profile khác; không tự thay bằng `httpUrl` hoặc đưa bearer vào chat.

Production đã áp dụng migrations 001–004, cập nhật least-privilege grants, bind KV riêng `sune-agent-oauth`, bật `MCP_ENABLED=true` và publish Worker/Pages gateway với routing discovery/OAuth. Push Git không publish. Connector/observations thật đã qua HTTPS production; client onboarding/read/revoke và dashboard matching đã được người dùng xác nhận. Sau báo lỗi `csrf_rejected`, test Chrome tái hiện `Origin:null` do `no-referrer`. Trang consent dùng `same-origin`; các phản hồi chuyển hướng/token/lỗi vẫn `no-referrer`. CSP chỉ cho form đi tới Sune và origin của redirect URI đã được thư viện xác minh, để Chrome cho phép chuyển hướng về client. Exact Origin, CSRF, browser-bound handle và replay gates vẫn bắt buộc.

Nguồn: [MCP authorization](https://modelcontextprotocol.io/specification/2026-07-28/basic/authorization), [MCP transports](https://modelcontextprotocol.io/specification/2026-07-28/basic/transports), [Cloudflare OAuth provider](https://github.com/cloudflare/workers-oauth-provider), [Antigravity MCP](https://www.antigravity.google/docs/mcp).
