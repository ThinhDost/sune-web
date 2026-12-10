# Sune

**Sune là dịch vụ MCP (Model Context Protocol) cho server Minecraft: để AI agent hỗ trợ quản trị server, còn quyền quyết định luôn thuộc về admin.**

*An anime-inspired SaaS that gives each Minecraft server its own scoped MCP endpoint. AI agents read server state and propose changes; nothing is written until a human approves it.*

🌐 Website: <https://sune-web.pages.dev> · 🧪 Staging (có thao tác ghi có phê duyệt): <https://sune-web-staging.pages.dev>

---

## Giới thiệu

Giao việc quản trị server Minecraft cho AI rất hấp dẫn, nhưng cũng đáng ngại: AI có thể chạy nhầm lệnh, và việc đưa mật khẩu RCON hay mở cổng ra Internet là rủi ro lớn. Sune đứng giữa AI và server của bạn để giải quyết đúng điểm đó.

### Điểm nổi bật

- **MCP endpoint riêng cho từng server.** Mỗi server có một địa chỉ MCP riêng. Các client hỗ trợ MCP (ví dụ Antigravity CLI) có thể kết nối vào.
- **Connector chỉ gọi ra ngoài (outbound).** Chương trình nhỏ chạy trên máy host, nói chuyện với Minecraft qua RCON nội bộ rồi báo dữ liệu lên Sune. Bạn không cần mở cổng, và mật khẩu RCON không bao giờ rời khỏi máy.
- **Đọc thì tự do, ghi thì phải duyệt.** Agent đọc được trạng thái và danh sách người chơi. Các thao tác ghi (gửi thông báo, lưu thế giới) chỉ là *đề xuất* và chạy sau khi admin bấm **Duyệt** trên Dashboard.
- **Chính sách quyền theo từng nhóm thao tác.** Mỗi nhóm có thể đặt *Chặn* hoặc *Cần phê duyệt*. Đổi chính sách sẽ làm mất hiệu lực các phê duyệt cũ.
- **Thu hồi tức thì.** Thu hồi quyền của agent trên Dashboard thì yêu cầu kế tiếp của agent bị chặn ngay (`401`), không cần tắt server.
- **OAuth 2 + PKCE cho agent.** Mỗi agent phải được cấp quyền riêng. Khi cần, bạn xem rõ nó đang xin quyền gì.
- **Nhật ký và kiểm soát.** Mỗi đề xuất ghi lại công cụ, tham số, trạng thái và thời hạn.
- **Giao diện** song ngữ Anh – Việt, sáng/tối, phong cách anime, có trình phát nhạc.

### Cách hoạt động

```mermaid
flowchart LR
  Agent["AI Agent<br/>(MCP client)"] -- "MCP + OAuth2 PKCE" --> Sune["Sune Cloud<br/>(Cloudflare Workers + PostgreSQL)"]
  Sune -- "Đề xuất ghi: chờ duyệt" --> Admin["Admin<br/>(Dashboard)"]
  Admin -- "Duyệt / Từ chối / Thu hồi" --> Sune
  Connector["Sune Connector<br/>(trên máy host, chỉ gọi ra)"] -- "Báo trạng thái, nhận việc đã duyệt" --> Sune
  Connector -- "RCON nội bộ" --> MC["Server Minecraft"]
```

### Công nghệ

| Lớp | Công nghệ |
|---|---|
| Frontend | HTML, CSS, JavaScript thuần (không cần build), GSAP, Phosphor Icons, Cloudflare Pages |
| Backend | Node.js 24, TypeScript, Fastify, Zod, Cloudflare Workers |
| Dữ liệu | PostgreSQL (Neon), Hyperdrive |
| Xác thực | Discord OAuth2 (đăng nhập), OAuth2 + PKCE (agent) |
| Giao thức | Model Context Protocol, RCON |

### Công cụ MCP (tên chuẩn)

Đọc: `get_server_status`, `get_online_players`, `read_console_logs`. Ghi có phê duyệt: `send_message`, `save_world`. Công cụ nào hiện ra với agent phụ thuộc vào khả năng của connector và chính sách của server. Chi tiết trong [API contract](docs/backend/API_CONTRACT.md) và [kiến trúc](docs/backend/ARCHITECTURE.md).

### Trạng thái hiện tại

- Bản production (`sune-web.pages.dev`) đang ở chế độ **chỉ đọc**. Các thao tác ghi có phê duyệt đã hoàn thiện trong mã nguồn và chạy trên môi trường **staging**.
- Dự án đang ở giai đoạn private beta, chưa phải sản phẩm production hoàn chỉnh. Thanh toán và đăng nhập Google chưa làm. Xem [tiến độ](docs/backend/PROGRESS.md).
- Không có license chung cho dự án. Giấy phép font nằm trong `sune-preview/assets/fonts/`.

---

## Hướng dẫn sử dụng

Hướng dẫn dưới đây dành cho người dùng muốn kết nối server Minecraft của mình. Dùng địa chỉ staging nếu bạn cần thao tác ghi có phê duyệt, địa chỉ production nếu chỉ cần đọc.

### Bạn cần chuẩn bị

- Một tài khoản **Discord**.
- Một server Minecraft có bật **RCON** (chỉ cần địa chỉ nội bộ), và quyền quản trị máy host.
- **Node.js 24** trên máy host để chạy connector.
- Một AI client hỗ trợ MCP qua HTTP, ví dụ Antigravity CLI.

### Bước 1. Đăng nhập và tạo workspace

Mở trang `#/signin`, chọn **Đăng nhập bằng Discord**. Lần đầu, tạo một **không gian làm việc** (workspace).

### Bước 2. Khai báo server và lấy mã đăng ký

Vào trang **Kết nối** (`#/connect`):

1. Nhập tên máy chủ và bấm **Tạo bản nháp connector**.
2. Bấm **Cấp mã đăng ký**. Mã chỉ dùng **một lần** và hết hạn sau **10 phút**.
3. Tải connector (`sune-connector.mjs`) từ chính trang này.

### Bước 3. Chạy connector trên máy host

Tạo file cấu hình chứa mã đăng ký và thông tin RCON nội bộ theo mẫu trên trang Kết nối, đặt trong thư mục riêng tư, rồi chạy:

```sh
node sune-connector.mjs .local/connector/settings.json
```

Giữ chương trình chạy. Sau đó quay lại web: **Kiểm tra connector** → **Đăng ký máy chủ**. File cấu hình chứa bí mật, đừng chia sẻ hay đưa lên Git. Chi tiết: [giao thức connector](docs/backend/CONNECTOR_PROTOCOL.md).

### Bước 4. Tạo và kích hoạt cổng MCP

Trong **Dashboard → MCP** (`#/dashboard/mcp`), bấm **Tạo MCP instance** rồi **Kích hoạt** đến khi trạng thái là `ready`. Sao chép **endpoint** (dạng `https://<tên-miền>/mcp/<UUID>`).

### Bước 5. Đặt quyền

Trong **Dashboard → Quyền truy cập** (`#/dashboard/permissions`):

- Đặt **Gửi thông báo** và **Lưu world** là **Cần phê duyệt** rồi bấm **Lưu chính sách**. Mặc định hai thao tác này bị chặn.
- Host cần bật thao tác ghi đã phê duyệt (với bản connector có hỗ trợ).
- Tuỳ chọn: bật **Tự động Duyệt** khi bạn muốn bỏ qua bước duyệt tay trong một phiên chơi. Mọi yêu cầu vẫn được ghi nhật ký.

### Bước 6. Kết nối AI agent

Ví dụ với Antigravity CLI:

```sh
agy mcp add --type http sune https://<tên-miền>/mcp/<INSTANCE_UUID>
```

Mở `/mcp`, chọn **Authenticate**. Trang Sune hiện tên client và quyền được xin. Kiểm tra rồi bấm **Cho phép**. Hướng dẫn đầy đủ nằm trong [Antigravity quickstart](docs/backend/ANTIGRAVITY_QUICKSTART.md).

### Bước 7. Duyệt hoặc thu hồi

- Khi agent đề xuất thao tác ghi, một thẻ **Chờ duyệt** hiện trong **Quyền truy cập → Thao tác**. Xem tham số rồi bấm **Duyệt yêu cầu này** hoặc **Từ chối**. Connector sẽ thực hiện lệnh đã duyệt trong vòng khoảng 10 giây.
- Để cắt quyền của một agent, bấm **Thu hồi** ở mục **Quyền của Agent**. Yêu cầu tiếp theo của agent sẽ bị từ chối.

---

## Chạy bản demo trên máy của bạn

Kịch bản demo đầy đủ (server Minecraft cục bộ, người chơi ảo, agent tương tác, chuỗi duyệt/từ chối/thu hồi) nằm trong tài liệu riêng:

- [Chạy demo đầy đủ trên Windows](docs/backend/LOCAL_DEMO_GUIDE.md)
- [Cẩm nang người dùng và trong game](docs/demo/USER_AND_INGAME_GUIDE_VI.md)
- [Hướng dẫn cho người quay web trên máy khác](docs/demo/FRIEND_WEB_DEMO_GUIDE_VI.md)
- [Storyboard video](docs/demo/VIDEO_STORYBOARD_VI.md)

Chỉ cần xem giao diện web (không có backend):

```sh
python sune-preview/preview-server.py --port 4173 --directory sune-preview
```

Mở <http://127.0.0.1:4173/>. Trên Windows có thể chạy `.\sune-preview\Start-Preview.ps1`. Bản xem trước cục bộ chỉ phục vụ giao diện và dữ liệu mẫu, không có đăng nhập thật. Xem thêm [tài liệu frontend](sune-preview/README.md).

---

## Cấu trúc dự án

| Thư mục | Nội dung |
|---|---|
| [`sune-preview/`](sune-preview/) | Website và Dashboard (HTML/CSS/JS thuần) |
| [`backend/`](backend/README.md) | API, connector, MCP, script demo (TypeScript, Cloudflare Workers) |
| [`docs/backend/`](docs/backend/README.md) | Kiến trúc, hợp đồng API, vận hành, bảo mật |
| [`docs/demo/`](docs/demo/) | Tài liệu demo và kịch bản video |

## Backend và tài liệu kỹ thuật

[Backend](backend/README.md) dùng Cloudflare Workers, PostgreSQL/Neon và Discord OAuth2 trực tiếp. Production hỗ trợ workspace theo phiên, đăng ký connector, quan sát Minecraft thật, đồng ý OAuth cho MCP, quyền đọc và thu hồi. Dữ liệu mẫu chỉ dùng ở chế độ demo rõ ràng. Pages chuyển API/auth qua service binding riêng, và Hyperdrive dùng role cơ sở dữ liệu bị hạn chế.

Mã nguồn còn có xoay vòng credential, hai thao tác có kiểu và cần người duyệt, sao lưu/khôi phục có mã hoá, giới hạn dùng chung và bộ lập lịch thao tác. Các phần này chưa triển khai lên production: production vẫn ở migration chỉ đọc 001–004, trong khi mã nguồn có 30 bảng và 8 migration (005–008 chờ rollout).

Đọc thêm: [kiến trúc và trạng thái](docs/backend/README.md), [triển khai](docs/backend/PRODUCTION_DEPLOYMENT.md), [cài Discord OAuth](docs/backend/DISCORD_OAUTH_SETUP.md), [staging](docs/backend/STAGING_RELEASE.md), [sao lưu](docs/backend/BACKUP_CUSTODY.md) và [knowledge.md](knowledge.md) (công nghệ, luồng dữ liệu, bảo mật).
