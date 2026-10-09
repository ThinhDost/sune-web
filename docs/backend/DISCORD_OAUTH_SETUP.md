# Discord OAuth2 trực tiếp cho Sune

Ngày: 2026-10-09. Người dùng đã chọn **Discord trực tiếp**, thay hướng broker trước đây; Google làm sau. Flow Authorization Code lấy danh tính Discord và cấp phiên Sune. Backend hiện chạy production trên Workers/Hyperdrive/Neon và frontend đã có nút Discord tại [trang đăng nhập](https://sune-web.pages.dev/#/signin). 53 tests Node và 6 tests workerd đạt với Discord giả lập. Người dùng đã kiểm chứng consent thật local, rồi consent production, thấy tên Discord, đăng xuất và đăng nhập lại thành công. Tài khoản local trước đó không được copy lên Neon.

## Application và callback local

1. Vào [Discord Developer Portal](https://discord.com/developers/applications), mở application `Sune` đã tạo. Application ID/Client ID là định danh công khai.
2. Trong **OAuth2**, lấy **Client Secret**; secret khác Bot Token. Không gửi vào chat, Git, frontend hoặc ảnh chụp. Nếu đã có secret, dùng giá trị hiện có; chỉ reset khi cần thay/thu hồi.
3. Trong **Redirects**, thêm chính xác `http://127.0.0.1:4300/auth/callback`, lưu thay đổi. `localhost` và `127.0.0.1` không phải cùng redirect URI; dùng đúng địa chỉ này cho lệnh local bên dưới.
4. Điền và lưu `DISCORD_CLIENT_ID`, `DISCORD_CLIENT_SECRET` vào **`backend/.env.discord`**. File riêng này bị Git ignore; không phải `.env.example`. Tác nhân đã tạo file với Client ID người dùng cung cấp, không copy secret vào tài liệu.

Chỉ cần scope **`identify`** cho đăng nhập. Không yêu cầu Bot Token, cài bot vào guild hoặc quyền Administrator. Discord nhận authorization request rồi trả `code` về callback; backend dùng secret để đổi code qua HTTPS và gọi `/users/@me`. [Discord OAuth2](https://docs.discord.com/developers/topics/oauth2), [User resource](https://docs.discord.com/developers/resources/user).

## Chạy thử mà không cần deploy

Trong terminal, từ thư mục `backend`:

```powershell
npm run dev:discord
```

Lệnh build mã, đọc riêng `.env.discord`, tạo PostgreSQL local mới, áp dụng migration và chạy API ở `127.0.0.1:4300`. Không nạp `.env`/`.env.setup`, không dùng Neon hoặc shell `DATABASE_URL`, không seed tài khoản giả, không mở dev-login và không thay frontend. Native PostgreSQL là công cụ phát triển, không cần Docker; chạy Node 24 với development dependencies đã cài.

Mở [thử đăng nhập local](http://127.0.0.1:4300/auth/login?returnTo=%2Fapi%2Fv1%2Fsession), tự đăng nhập/đồng ý trên Discord. Thành công trả về `/api/v1/session`, hiển thị JSON với user Sune, danh sách workspace và CSRF token. Workspace rỗng là đúng với user mới. CSRF token là dữ liệu phiên riêng, không gửi toàn bộ JSON vào chat.

Lệnh dùng database mới cho mỗi lần chạy; dừng bằng Ctrl+C. Dữ liệu thử không được chuyển lên Neon. Thư mục database dưới `.local/` được giữ lại nhưng không được tự tái sử dụng. Nếu đã có process dùng port 4300, dừng đúng process đó trước khi chạy, không đóng server khác tùy tiện.

## Hợp đồng backend

| Route | Hành vi |
| --- | --- |
| `GET /auth/providers` | Danh sách provider được cấu hình; Discord có `{id:"discord",loginUrl:"/auth/login"}`; chưa cấu hình trả mảng rỗng |
| `GET /auth/login?returnTo=...` | 302 tới Discord, scope `identify`, state ngẫu nhiên và flow cookie 5 phút |
| `GET /auth/callback` | Xác minh flow, đổi code và lấy profile server-side; 303 tới đích local cho phép, cấp cookie Sune |
| `GET /api/v1/session` | 200 user/workspaces/expiry/CSRF; 401 khi chưa có phiên hợp lệ |
| `POST /api/v1/session/logout` | Body `{}`, Origin và `X-CSRF-Token` đúng phiên; 204, thu hồi phiên Sune |

`returnTo` chỉ nhận `/`, `/#/dashboard/overview`, `/#/dashboard/mcp`, `/#/connect`, `/api/v1/session`. API Node local không phục vụ frontend; đích `/api/v1/session` dùng để kiểm tra local. Production Pages phục vụ dashboard cùng canonical origin và chuyển `/auth`, `/api` qua private Worker binding.

Callback sai/hết hạn/dùng lại trả `AUTH_CALLBACK_INVALID` (400); người dùng từ chối consent trả `AUTH_CANCELLED` (400); Discord timeout/5xx/429 hoặc response vượt giới hạn trả `AUTH_PROVIDER_UNAVAILABLE` (503). Flow đã tiêu thụ thì bắt đầu login mới, không gửi lại callback cũ. Các lỗi không phản chiếu code, error description, secret hoặc provider body.

## Cơ chế bảo vệ đã kiểm thử

- State và cookie trình duyệt được hash trong bảng `oidc_flows`; tên bảng được giữ từ nền OIDC. Payload mã hóa AES-256-GCM ghi provider, Client ID, callback và return path; không có token Discord. Flow đúng được tiêu thụ atomically một lần trước token exchange.
- Cookie Sune là token ngẫu nhiên 32 byte; database lưu hash và expiry 8 giờ. HTTPS dùng `__Host-`, `Secure`, `HttpOnly`, `SameSite=Lax`, path `/`, không Domain. HTTP chỉ cho local development.
- User được nối theo `(https://discord.com, Discord user ID)`; snowflake giữ kiểu string. Username/display name/email/role trong profile không cấp quyền workspace, không tự merge theo email. Display name được lưu lúc tạo tài khoản; chưa đồng bộ mọi lần đổi tên Discord.
- Tạo user/identity/phiên mới và thu hồi phiên cũ cùng transaction; lỗi giữa chừng rollback, giữ phiên cũ. Logout Sune không thu hồi authorization trên Discord; token Discord không được lưu để refresh/revoke nền.
- Token/profile dùng endpoint Discord cố định qua HTTPS, cấm redirects, timeout 8 giây mỗi request, body JSON tối đa 16 KiB, không tự retry. Local giới hạn login/callback 10 request/phút/IP/process. Production dùng binding Cloudflare giới hạn 120 request/phút/IP và 10/phút cho mỗi route OAuth; đây là giới hạn gần đúng theo điểm mạng, không phải quota toàn cầu.

Flow Discord dùng Authorization Code với confidential client secret và state gắn trình duyệt theo web OAuth2 docs. Không coi nó là OIDC: không discovery hoặc yêu cầu ID token. Tài liệu web Discord hiện không mô tả PKCE; bản này **không quảng cáo PKCE cho Discord**. Nhánh managed OIDC cũ vẫn có PKCE/nonce; cần xác minh hỗ trợ/enforcement của Discord trước thay đổi giao thức.

## Cấu hình runtime và kiểm tra production

Runtime Node bình thường đọc `DISCORD_CLIENT_ID` và `DISCORD_CLIENT_SECRET` từ ignored `.env`/secret store; `.env.discord` chỉ do lệnh thử local đọc. Để bật Discord, để ba `OIDC_*` trống; cấu hình đồng thời hai hướng bị từ chối. `PUBLIC_ORIGIN` quyết định callback chính xác `PUBLIC_ORIGIN/auth/callback`, không lấy từ Host/forwarded headers. Production cần HTTPS, runtime DB role, `CURSOR_SIGNING_KEY` và `OIDC_FLOW_KEY` bền; tên key cũ được giữ để tương thích.

Worker/Hyperdrive, runtime role giới hạn quyền, persistent secret store, cùng-origin gateway, edge limits và nút Discord đã triển khai. Thêm chính xác `https://sune-web.pages.dev/auth/callback` trong Discord Portal → Sune → OAuth2 → Redirects và lưu. Mở trang đăng nhập production, tự consent, xác nhận tên Discord ở mục tài khoản cuối menu dashboard rồi đăng xuất/thử đăng nhập lại. Không gửi cookie/CSRF/OAuth code hoặc toàn bộ session JSON. Session/flow housekeeping, monitoring đã lọc và backup restore drill còn là phần vận hành tiếp theo. Xem [PRODUCTION_DEPLOYMENT.md](PRODUCTION_DEPLOYMENT.md) để biết tài nguyên và cách xem bảng Neon. Neon Auth không tham gia flow này; schema `neon_auth` được giữ nguyên. Google cần tích hợp riêng và chiến lược nối tài khoản được xác minh.
