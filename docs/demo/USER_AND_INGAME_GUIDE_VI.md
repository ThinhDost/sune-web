# Cẩm nang Toàn diện: Từ Sử dụng Sune Web đến Triển khai Trực tiếp Khi Đang Chơi Trong Minecraft

Tài liệu này hướng dẫn trọn vẹn từ **cách một người dùng bắt đầu trên Sune Web** cho tới **cách tự tạo thế giới trên máy cá nhân, vào game chơi trực tiếp và điều khiển AI Agent tác động 3D lên thế giới**.

---

## Giải đáp quan trọng trước khi mở game: *"Tôi có vào `Singleplayer -> Create New World` không?"*

**Câu trả lời ngắn gọn: KHÔNG tạo trong mục `Singleplayer`, mà chạy script tạo Thế giới Cục bộ rồi vào qua `Multiplayer -> Direct Connection -> 127.0.0.1:25565`.**

### Lý do kỹ thuật rất đơn giản:
1. Chế độ **Singleplayer** (kể cả khi bạn bấm *Open to LAN*) chạy bộ máy rút gọn bên trong client Minecraft, **không có giao thức quản trị RCON** và tự đổi cổng ngẫu nhiên mỗi lần mở. Vì vậy Sune Connector và các người chơi ảo (`Linh_Builder`) không thể kết nối vào thế giới Singleplayer đó.
2. Thay vào đó, script `Start-Demo-Minecraft.ps1` sẽ **tạo riêng cho bạn một Thế giới Sinh tồn Cá nhân (`sune-demo-world`) ngay trên ổ cứng máy bạn**, khóa chặt ở địa chỉ nội bộ `127.0.0.1` (người ngoài Internet hay cùng mạng Wi-Fi đều không vào được — riêng tư 100% y hệt Singleplayer!), nhưng **có cổng RCON nội bộ chuẩn** để Sune Connector và nhóm NPC Quản gia hoạt động cùng bạn.

### Nếu bạn ĐÃ CÓ SẴN một map Singleplayer đẹp muốn mang vào chơi cùng Sune thì sao?
Hoàn toàn mang sang được trong 30 giây! Trước khi bật `Start-Demo-Minecraft.ps1` (hoặc sau khi tắt nó bằng lệnh `stop`), bạn chỉ cần copy thư mục map Singleplayer của mình từ `%APPDATA%\.minecraft\saves\<Tên_Map_Của_Bạn>` vào thư mục thế giới demo:

```powershell
# Thay "Ten_Map_Singleplayer" bằng tên thư mục map thật của bạn trong .minecraft\saves
Remove-Item -Recurse -Force .\backend\.local\minecraft-demo\sune-demo-world -ErrorAction SilentlyContinue
Copy-Item -Recurse "$env:APPDATA\.minecraft\saves\Ten_Map_Singleplayer" .\backend\.local\minecraft-demo\sune-demo-world
```

Sau đó bật lại `Start-Demo-Minecraft.ps1` và vào `127.0.0.1:25565` là bạn đứng ngay trong chính công trình Singleplayer của mình cùng Sune AI!

---

## Phần 1 — Hướng dẫn Sử dụng Sune Web từ Con Số 0

> **Môi trường sử dụng cho bản Demo có phê duyệt lệnh ghi:** Mở trình duyệt vào **[https://sune-web-staging.pages.dev](https://sune-web-staging.pages.dev)**.  
> *(Mẹo: Bấm nút **`VI`** ở thanh góc trên bên phải để chuyển toàn bộ giao diện Sune sang Tiếng Việt).*

### Bước 1.1 — Đăng nhập & Tạo Không gian làm việc (`#/signin`)
1. Truy cập `https://sune-web-staging.pages.dev/#/signin`.
2. Bấm **`Đăng nhập bằng Discord`** (*Sign in with Discord*) và xác nhận tài khoản Discord của bạn.
3. Nếu đây là lần đầu đăng nhập, Sune sẽ hiện ô **Tạo không gian làm việc đầu tiên**:
   - Nhập **Tên không gian làm việc** (ví dụ: `Sune Minecraft Studio`).
   - Bấm **`Tạo không gian làm việc`** (*Create workspace*).

### Bước 1.2 — Khai báo Máy chủ & Lấy Mã Đăng ký (`#/connect`)
1. Vào trang **Kết nối** (`https://sune-web-staging.pages.dev/#/connect` hoặc bấm **`Thêm kết nối`** ở góc trái dưới thanh điều hướng).
2. Tại ô **Tên máy chủ** (*Server name*), nhập tên thế giới của bạn (ví dụ: `Thế Giới Sinh Tồn Của Tôi`).
3. Bấm **`Tạo bản nháp connector`** (*Create connector draft*).
4. Bấm **`Cấp mã đăng ký`** (*Issue enrollment code*) → bấm **`Sao chép mã`** (*Copy code*).
   - Mã đăng ký một lần này có hiệu lực ngắn hạn để ghép nối máy chủ Minecraft của bạn với Sune mà không bao giờ phải gửi mật khẩu RCON lên web.
5. *(Chạy Connector ở máy bạn — xem chi tiết lệnh ở Phần 2 Bước 2.3 bên dưới)* → Sau khi cửa sổ Connector trên máy bạn khởi động được khoảng 5–10 giây:
   - Quay lại trang **Kết nối** trên trình duyệt, bấm **`Kiểm tra connector`** (*Check connector*).
   - Khi màn hình báo **`Connector đã được xác minh. Hãy đăng ký máy chủ.`** → bấm nút **`Đăng ký máy chủ`** (*Register server*).
   - Bấm **`Mở thiết lập MCP`** (*Open MCP setup*).

### Bước 1.3 — Tạo & Kích hoạt Cổng MCP Server (`#/dashboard/mcp`)
1. Tại mục **MCP** trên thanh bên trái (`#/dashboard/mcp`):
   - Bấm **`Tạo MCP instance`** (*Create MCP instance*).
   - Bấm **`Kích hoạt`** (*Activate*) để trạng thái chuyển sang huy hiệu **`ready`**.
2. Bấm **`Sao chép endpoint`** (*Copy endpoint*) để lấy đường dẫn MCP riêng của thế giới này, có dạng:
   ```text
   https://sune-web-staging.pages.dev/mcp/<INSTANCE_UUID>
   ```
   *(Bạn cũng có thể bấm **`Lấy cấu hình client`** để xem đoạn JSON mẫu dành cho các ứng dụng AI ngoài).*

### Bước 1.4 — Thiết lập Ranh giới Quyền & Phê duyệt (`#/dashboard/permissions`)
1. Chuyển sang mục **Quyền truy cập** (`#/dashboard/permissions`) ở thanh bên trái.
2. Kéo tới khung **Thay đổi cần phê duyệt** (*Changes that require approval*):
   - Ô **Gửi thông báo** (*Send messages*): đổi từ `Bị chặn` sang **`Cần phê duyệt`** (*Approval required*).
   - Ô **Lưu world** (*Save world*): đổi từ `Bị chặn` sang **`Cần phê duyệt`** (*Approval required*).
3. Bấm **`Lưu chính sách`** (*Save policy*).
   > **Lưu ý quan trọng:** Mỗi lần bạn đổi và lưu lại chính sách mới, Sune tự động tăng `policyRevision` và hủy các yêu cầu chờ duyệt cũ để đảm bảo an toàn. Vì vậy hãy hoàn tất bước **`Lưu chính sách`** này trước khi cho AI Agent gửi đề xuất!

---

## Phần 2 — Triển khai & Điều khiển Trực tiếp Khi Bạn Đang Chơi Trong Game

```mermaid
flowchart LR
  Player["Bạn đang chơi trong Minecraft\n(127.0.0.1:25565)"] -- "Gõ chat: !ai bình minh" --> Agent["Sune World Steward\n(AI Agent trên máy bạn)"]
  Agent -- "MCP + OAuth2 PKCE\n(Đề xuất send_message / save_world)" --> Sune["Sune Web Control Plane\n(#/dashboard/permissions)"]
  Sune -- " Trạng thái: Chờ phê duyệt\nBạn bấm: Duyệt yêu cầu này " --> Connector["Sune Outbound Connector\n(allowApprovedWrites: true)"]
  Connector -- "RCON nội bộ 127.0.0.1:25575\n(Kèm thẻ chữ ký HMAC)" --> Director["Minecraft World + NPC Quản gia\n(Đổi bầu trời / Tặng đồ / Mở sự kiện 3D)"]
```

### Quy trình 5 bước bật trên máy Windows (`D:\Sune\web_design_inspo`)

Trước lần chạy đầu tiên (hoặc sau khi có cập nhật mới), mở một cửa sổ PowerShell tại `D:\Sune\web_design_inspo` để đồng bộ mã nguồn:
```powershell
git fetch origin
git reset --hard origin/main
```
*(Thư mục dữ liệu game cục bộ `backend\.local\` nằm trong `.gitignore` nên không bị ảnh hưởng).*

#### Bước 2.1 — Khởi tạo Thế giới Minecraft 1.21.11 Cục bộ (PowerShell 1)
Đọc [Minecraft EULA](https://www.minecraft.net/en-us/eula), sau đó chạy:
```powershell
powershell -ExecutionPolicy Bypass -File .\backend\scripts\Start-Demo-Minecraft.ps1 -AcceptEula
```
- Lần đầu tiên chạy, script tự tải `Minecraft 1.21.11 server.jar` chính thức của Mojang và `Temurin Java 21 JRE` riêng vào `backend\.local\`, kiểm tra checksum SHA1/SHA256 và tự sinh mật khẩu RCON + khóa `directorSecret` bảo vệ bằng Windows ACL.
- Đợi cho đến khi màn hình in ra: **`Done (...)! For help, type "help"`**.
- *(Tùy chọn)*: Thêm `-ResetWorld` nếu muốn tạo bản đồ mới tinh, hoặc `-Flat` nếu muốn bản đồ siêu phẳng để quay dựng cảnh dễ quan sát.

#### Bước 2.2 — Đưa Nhóm Người chơi ảo & World Director vào Thế giới (PowerShell 2)
```powershell
powershell -ExecutionPolicy Bypass -File .\backend\scripts\Start-Demo-Players.ps1
```
- Lần đầu chạy, script tự cài thư viện `mineflayer@4.39.0` vào `backend\.local\demo-bots`.
- 3 nhân vật **`Linh_Builder`** (Quản gia trưởng), **`Minh_Explorer`** và **`RedstoneFox`** sẽ vào thế giới tại `127.0.0.1:25565`.

#### Bước 2.3 — Chạy Sune Outbound Connector (PowerShell 3)
- **Lần đầu đăng ký với mã một lần vừa copy ở Bước 1.2:**
  ```powershell
  powershell -ExecutionPolicy Bypass -File .\backend\scripts\Start-Demo-Connector.ps1 -EnrollmentCode "<DAN_MA_MOT_LAN_CUA_BAN>"
  ```
- **Từ các lần mở máy hôm sau** (Connector đã tự lưu chứng chỉ máy riêng vào `connector-settings.json`, không cần lấy mã mới nữa):
  ```powershell
  powershell -ExecutionPolicy Bypass -File .\backend\scripts\Start-Demo-Connector.ps1
  ```
- Quay lên Sune Web hoàn tất nút **`Kiểm tra connector` → `Đăng ký máy chủ` → `Kích hoạt MCP` → `Lưu chính sách Cần phê duyệt`** (nếu đây là lần đầu thiết lập).

#### Bước 2.4 — Kết nối AI Agent bằng OAuth2 + PKCE (PowerShell 4)
Dán đường dẫn Endpoint bạn đã copy ở Bước 1.3:
```powershell
powershell -ExecutionPolicy Bypass -File .\backend\scripts\Start-Demo-Agent.ps1 -Endpoint "https://sune-web-staging.pages.dev/mcp/<INSTANCE_UUID>"
```
- Trình duyệt sẽ tự bật bảng cấp quyền Tiếng Việt chính thức của Sune → bấm **`Cho phép đọc và đề nghị`**.
- Cửa sổ PowerShell 4 báo **`✅ Kết nối MCP sẵn sàng! Phạm vi quyền: mcp:read mcp:write`** và bắt đầu lắng nghe tự động khung chat trong Minecraft!

#### Bước 2.5 — Mở Minecraft Launcher vào Thế giới Chơi Trực tiếp!
1. Mở **Minecraft Launcher**, chọn đúng phiên bản **Java Edition `1.21.11`** → bấm **Play**.
2. Chọn **Multiplayer (Chơi mạng)** → **Direct Connection (Kết nối trực tiếp)**.
3. Nhập chính xác địa chỉ:
   ```text
   127.0.0.1:25565
   ```
   rồi bấm **Join Server**.
4. **Cách xếp màn hình dễ thao tác & quay video đẹp nhất:**
   - Đặt cửa sổ **Minecraft** chiếm **2/3 bên trái màn hình**.
   - Đặt trình duyệt **Sune Web** (đang mở sẵn trang **`#/dashboard/permissions`**) chiếm **1/3 bên phải màn hình**.
   - **Tắt bộ gõ Tiếng Việt (chuyển UniKey/EVKey sang chế độ `E` - Tiếng Anh)** để di chuyển `W-A-S-D` trong game mượt tuyệt đối, vì AI Agent hiểu trọn vẹn **Tiếng Việt không dấu**!

---

### Bảng Lệnh Thực Chiến Gõ Ngay Trong Khung Chat Minecraft (Phím `T` hoặc `Enter`)

Ngay khi bạn vào game khoảng 2 giây, cả 3 NPC (`Linh_Builder`, `Minh_Explorer`, `RedstoneFox`) sẽ tự dịch chuyển lại đứng quanh bạn và vẫy tay chào!

#### A. Nhóm lệnh Dựng Cảnh Nhanh cho Người Quay Phim (`!scene` — chạy tức thì, không qua AI)
Dùng khi bạn muốn đổi bối cảnh nền trước khi bấm máy quay:
- `!scene storm` — Đưa thế giới về **Đêm mưa bão sấm chớp** tối đen (rất hợp để mở đầu video).
- `!scene night` — Đưa thế giới về Ban đêm trời quang.
- `!scene day` — Đưa thế giới về Ban ngày nắng đẹp, chế độ `peaceful`.
- `!scene gather` — Gọi cả 3 người chơi ảo tập hợp lại ngay quanh vị trí mới của bạn nếu bạn vừa đi xa.

#### B. Nhóm lệnh Gọi Sune AI Tác Động Thế Giới (`!ai` — đi qua Sune MCP & chờ bạn bấm Duyệt)
Sau khi gõ bất kỳ câu nào dưới đây trong game, nhìn sang trình duyệt Sune bên phải bạn sẽ thấy thẻ **`send_message` / `save_world`** hiện trạng thái **`Chờ phê duyệt`**. Khi bạn bấm **`Duyệt yêu cầu này`** (đợi khoảng 2–10 giây chu kỳ poll của Connector), thế giới 3D sẽ biến đổi ngay trước mắt:

1. **Đổi Đêm Mưa Bão thành Bình Minh Nắng Đẹp:**
   ```text
   !ai troi mua bao toi qua, doi sang binh minh nang dep giup minh
   ```
   → *Kết quả 3D:* Mưa tạnh, bầu trời rực sáng bình minh, pháo hoa bay lên cạnh bạn kèm chữ vàng lớn **`☀ BÌNH MINH ĐÃ LÊN`** giữa màn hình và 3 NPC nhảy mừng.

2. **Gọi Quản gia NPC chạy tới tặng trang bị tận tay & dựng trạm lửa trại:** *(Nhấn phím `F5` để thấy toàn cảnh)*
   ```text
   !ai linh oi chay lai tiep te do va dung lua trai quanh minh
   ```
   → *Kết quả 3D:* `Linh_Builder` chạy tới cách bạn ~2.5 block, nhìn thẳng vào bạn, **lần lượt cầm trên tay 3D và ném Kiếm Kim Cương, Khiên, Táo Vàng, Thịt Nướng, Đuốc vào người bạn**, đồng thời dựng ngay một **Trạm Lửa Trại đang cháy + Bàn Chế Tạo + Thùng Đồ + Đèn Lồng** sát bên cạnh!

3. **Mở Sự kiện Đấu Trường Sinh Tồn cùng Iron Golem Hộ Vệ:**
   ```text
   !ai mo su kien thu thach chien dau quanh minh
   ```
   → *Kết quả 3D:* Trời chuyển hoàng hôn, bạn được buff kháng sát thương + hồi máu, **4 cột Đèn Linh Hồn xanh** mọc lên quanh bạn, **4 Quái Đấu Trường phát sáng viền (`Glowing`)** xuất hiện cùng **1 Iron Golem hộ vệ** lao vào hất tung quái ngay trước mặt bạn!

4. **Kết thúc Thử thách, Dọn sạch Chiến trường & Nhận thưởng:**
   ```text
   !ai ket thuc thu thach, don quai va hoi phuc cho minh
   ```
   → *Kết quả 3D:* Toàn bộ quái biến mất trong làn hạt ánh sáng Totem, độ khó về lại `peaceful`, máu & thức ăn hồi đầy 100%, bạn nhận thưởng **3 Kim Cương** kèm pháo hoa **`✔ ĐÃ DỌN SẠCH & HỒI PHỤC`**.

5. **Lưu Dữ liệu Thế giới An toàn (`save_world`):**
   ```text
   !ai luu du lieu the gioi giup minh
   ```
   → *Kết quả:* Sune hiện thẻ chờ duyệt công cụ **`save_world`** → bấm **`Duyệt yêu cầu này`** → Minecraft ghi toàn bộ chunk xuống ổ cứng (`save-all flush` / `RCON_CONFIRMED`).

6. **Kiểm chứng Từ chối (`Reject`) & Thu hồi Quyền (`Revoke -> 401`):**
   - **Thử Từ chối:** Gõ `!ai chuyen sang mua bao sam set` → Trên Sune Web bấm **`Từ chối`** → Trong game bầu trời giữ nguyên không đổi, `Linh_Builder` báo ngay trong chat: *"✖ Admin đã TỪ CHỐI yêu cầu trên Sune Dashboard. Thế giới được giữ nguyên an toàn!"*
   - **Thử Thu hồi 1 chạm:** Ở mục **Quyền của Agent** cuối trang `Quyền truy cập`, bấm **`Thu hồi`** → Quay vào Minecraft gõ `!ai mo su kien thu thach` → Agent bị Sune chặn đứng **`401 Unauthorized`** ngay từ ngoài cổng, `Linh_Builder` báo ngay trong chat game rằng AI đã bị khóa quyền, trong khi bạn vẫn tiếp tục chơi mượt mà!

---

## Phần 3 — Người dùng khác triển khai trên Server riêng của họ như thế nào?

Nếu một chủ server Minecraft khác muốn sử dụng Sune cho máy chủ của họ:
1. **Chế độ Chuẩn (0 Mod / 0 Plugin — Hỗ trợ mọi bản Minecraft Vanilla, Paper, Spigot, Fabric, Forge):**
   - Trong `server.properties` của họ, bật RCON chỉ lắng nghe nội bộ (`enable-rcon=true`, `rcon.port=25575`, đặt `rcon.password` mạnh và **không mở port 25575 trên tường lửa/router**).
   - Bấm nút **`Tải connector Node.js`** (`sune-connector.mjs`) ngay trên trang `#/connect` của Sune, tạo file `settings.json` (thêm `"allowApprovedWrites": true` nếu muốn dùng lệnh ghi có phê duyệt) và chạy `node sune-connector.mjs settings.json`.
   - Làm y hệt **Phần 1** trên Sune Web rồi gắn Endpoint `/mcp/<UUID>` vào ứng dụng AI của họ (Claude, Cursor, Antigravity...).
2. **Chế độ Mở rộng (Tùy chọn):** Nếu họ cũng muốn có Quản gia NPC 3D và hiệu ứng sự kiện trong game giống bản demo này, họ chỉ cần chạy thêm bộ `demo-virtual-players.mjs` + `demo-mcp-agent.mjs` trên cùng máy chủ đó.

---

## Phần 4 — Xử lý nhanh các tình huống thường gặp (Troubleshooting)

| Hiện tượng | Nguyên nhân & Cách xử lý trong 10 giây |
| :--- | :--- |
| **Minecraft báo `Connection refused` hoặc `Outdated client/server` khi vào `127.0.0.1:25565`** | 1) Kiểm tra PowerShell 1 đã chạy tới dòng `Done (...)!` chưa.<br>2) Kiểm tra Minecraft Launcher đã chọn đúng bản **`1.21.11`** chưa.<br>3) Nhập đúng `127.0.0.1:25565` (không thêm `http://`). |
| **PowerShell 4 báo chưa thấy `send_message` / `save_world` trong danh sách công cụ** | Bạn chưa bật hoặc chưa bấm **`Lưu chính sách`** ở trang `#/dashboard/permissions` (đổi cả *Gửi thông báo* và *Lưu world* sang **`Cần phê duyệt`** rồi bấm **`Lưu chính sách`**). |
| **PowerShell 3 (Connector) báo lỗi lock do lần trước tắt ngang cửa sổ** | Chạy lại kèm cờ khôi phục lock:<br>`powershell -ExecutionPolicy Bypass -File .\backend\scripts\Start-Demo-Connector.ps1 -RecoverLock` |
| **Bấm `Duyệt yêu cầu này` trên Sune rồi nhưng phải chờ vài giây mới thấy pháo hoa/bình minh** | Đây là hành vi hoàn toàn bình thường của kiến trúc bảo mật **Outbound Polling (chu kỳ 10 giây)**: Connector chủ động hỏi Sune mỗi 10s để bạn không phải mở port trên router, nên hiệu ứng sẽ nổ ra sau khoảng **2–10 giây**. |
| **Sau khi bấm `Thu hồi (Revoke)` để test bảo mật, muốn cấp quyền lại cho AI chơi tiếp** | Ở PowerShell 4 nhấn `0` để thoát rồi chạy lại lệnh `Start-Demo-Agent.ps1` — trình duyệt sẽ bật lại bảng OAuth để bạn cấp một phiên quyền mới tinh! |
