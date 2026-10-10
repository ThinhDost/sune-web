# Dashboard dùng API thật — 2026-10-10

Đã publish frontend/backend sau yêu cầu triển khai bản MCP chỉ đọc. Migrations 001–004 và OAuth KV đã cấu hình production; người dùng enroll/check/register host thử, xác nhận instance ready rồi Authenticate/đọc trạng thái và 0 người chơi bằng Antigravity CLI thật. Người dùng cũng xác nhận thu hồi grant chặn request Agent mới và dashboard vẫn hiện đúng server/0 người chơi/dữ liệu mới. Luồng chính một host đã đạt; xem [kết quả và giới hạn](READONLY_ACCEPTANCE.md). Xem [bằng chứng rollout](PRODUCTION_DEPLOYMENT.md).

## Luồng và nguồn dữ liệu

Routes `#/dashboard/*` và `#/connect` mặc định dùng session/API. Tài khoản chưa đăng nhập thấy sign-in, workspace rỗng thấy tạo workspace, server rỗng thấy kết nối host. Các nút demo công khai dùng `?demo=1`; mode này giữ nguyên mô phỏng và mẫu thiết kế cũ, không nhập vào cache live. Không fallback sang Boreal/TPS/players/logs mẫu sau lỗi API.

`session.js` giữ CSRF trong closure, exposes session/membership DTO và request helper same-origin/no-store/no-redirect. Browser không nhận RCON password, Discord token hay MCP bearer. `live-workspace.js` quản lý workspace/server/connection/instance/grant cache riêng, chọn đúng scope và đọc snapshot/player/policy. Session hết hạn hoặc logout xóa cache, profile và enrollment code; response cũ không ghi lại dữ liệu sau đó. Role ở session memberships, không suy từ workspace DTO/name.

| Màn hình | API / hành vi đã nối |
| --- | --- |
| Workspace | GET session/workspaces, POST workspace; loading/anonymous/unavailable/empty |
| Servers | GET scoped servers, selected server; admin revoke connection với GET revision + If-Match/CSRF/key |
| Overview / Status / Players | Snapshot/player reads, provenance/timestamp, null/unsupported, count zero, stale/unreachable; không chart/history số liệu tự tạo |
| Connect | Tạo connector draft, cấp mã một lần, check thật, register server; resume unregistered draft; không nhập host password/token |
| MCP | Create/activate/suspend/revoke instance, endpoint từ DTO, profile từ API, clipboard-denied selection recovery |
| Permissions | Effective tools read-only display, admin grant list/revoke; không giả lưu policy chưa có write API |
| Console / Logs / Automations | Thông báo connector hiện chưa hỗ trợ; không lệnh, log, AI reply hoặc automation mẫu trong live mode |

Reads có AbortController/generation guard khi đổi workspace/server/user, dữ liệu server cũ được bỏ khỏi màn hình khi đổi lựa chọn. Dashboard refresh theo nhịp 10 giây; không poll form Connect khi đang cấu hình. Freshness cũng xét tuổi observation phía UI để cache cũ không tiếp tục báo fresh khi mạng lỗi. Collection dùng cursor tới giới hạn hiển thị 1000 items; vượt giới hạn báo lỗi thay vì giả collection đầy đủ.

Mutation dùng CSRF, Idempotency-Key và revision khi contract yêu cầu. Key giữ qua lỗi mất response, xóa sau khi nhận kết quả thành công để một hành động mới tạo key mới. Buttons chặn khi đang ghi/loading; server vẫn enforce quyền/quota/revision. Confirmation chỉ là UX cho revoke, không thay authorization ở backend.

## Phân phối connector

`npm run connector:build` trong backend dùng esbuild đã pin để tạo [sune-connector.mjs](../../sune-preview/assets/connector/sune-connector.mjs). **Source candidate mới** có rotation, 16,693 bytes, SHA256 **75b746190705339a0b1a426c6f46cad17c2ea0f36500bee0afce20ee0b0e45ff**; cần backend migration 005 trước khi phân phối. **Bản public đang deploy** vẫn là artifact 8,343 bytes, SHA256 **6cd7eba0b2a857d1cbcb9e5d1cfdaf3d2548b7bfc88b81cf9316a151b58b5185**, không tự renew. Artifact chỉ import built-in Node; không cần npm/PostgreSQL/Docker trên host khi dùng bản tải này. Cần Node.js 24 và quyền cài/chạy của operator. Build từ vị trí làm việc khác vẫn dùng backend root cố định. Xem [rollout/rotation](CONNECTOR_ROTATION.md).

Connect có link download, example settings với password placeholder/mã enrollment ngắn hạn và lệnh `node sune-connector.mjs .local/connector/settings.json`. File settings cần ACL/private directory ở host. Mã enrollment chỉ giữ trong memory của màn hình Connect và bị bỏ khi rời màn hình; API owner có thể issue/retry theo hợp đồng. Chương trình thu thập chỉ `list` qua RCON private, không mở shell hoặc write command.

Pages packaging đưa `.mjs` vào assets và thêm `/oauth/*`, hai OAuth discovery prefixes vào `_routes.json`. Không chỉ sửa gateway handler: routes manifest phải chuyển các URL này tới Worker, nếu không discovery/consent không tới backend. Preview isolation, private binding và audio range giữ nguyên.

## Kiểm chứng

Chrome riêng với API giả lập kiểm tra live reads, count zero/null/stale, escape names, đổi workspace/server, retry draft mất response với cùng key, enrollment/check/register, create/activate/profile, clipboard denied, revoke grant/connection, viewer, workspace rỗng, unavailable, session loss và explicit demo navigation. Có **56 layout cases**: 1440×900/390×844, EN/VI, light/dark, 7 routes; một main/H1, không ID trùng hoặc horizontal overflow. Tám ảnh MCP đã được tạo, desktop/mobile ảnh đại diện đã xem. Không page JavaScript error. Browser mocks không chứng minh cloud OAuth/Minecraft; backend có bằng chứng riêng ở [CONNECTOR_PROTOCOL.md](CONNECTOR_PROTOCOL.md).

File connector phân phối đã chạy trong ca Minecraft thật riêng: enroll/read/upload/register/activate/OAuth/MCP và revoke đều đạt, process dọn lock, server thử được dừng. Đây là kiểm thử bổ sung trên artifact, sau bộ 72 Node + 13 workerd của mốc 3. Gateway tests và 11 audio cases đạt. Source JS parses; packaging kiểm tra route/artifact. Playlist của người dùng giữ nguyên hash và ngoài commit.

Tái hiện browser QA cần preview loopback và Playwright/Chrome đã cài:

```powershell
# Trong sune-preview, chạy preview-server.py ở terminal riêng.
$env:SUNE_FRONTEND_TEST_ORIGIN='http://127.0.0.1:4185'
# Nếu Playwright không nằm trong node_modules, trỏ SUNE_PLAYWRIGHT_MODULE tới module đã cài.
node --test Live-Workspace.test.cjs
```

Tái hiện artifact với Minecraft đã chuẩn bị/EULA tự chấp nhận: build Worker, `npm run connector:build`, rồi đặt `SUNE_CONNECTOR_RELEASE_TEST=true` và chạy `node scripts/Test-Minecraft-Connector.mjs` trong backend. Không dùng credential/database production trong bài test đó. Cloud deployment và Antigravity Authenticate/đọc thật của artifact 004 đã được kiểm chứng riêng; client revoke và dashboard matching đã được người dùng xác nhận. Candidate rotation mới cần rollout và nâng driver tương ứng. Người chơi join/tải lớn, physical devices và Safari/Firefox còn chưa kiểm chứng. Operations/approvals và các phần vận hành còn lại ở mốc 5–6; billing tiếp tục hoãn.
