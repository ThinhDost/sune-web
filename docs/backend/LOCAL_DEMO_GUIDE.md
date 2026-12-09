# Hướng dẫn chạy Demo thực tế trên máy Windows (Local Minecraft + Người chơi ảo + AI Agent)

Tài liệu này hướng dẫn cách vận hành trọn bộ demo thực tế ngay trên máy cá nhân Windows (`D:\Sune\web_design_inspo`) mà **không cần thuê VPS bên ngoài**, sử dụng:
- **Thế giới Minecraft Java 1.21.11 cục bộ** (`127.0.0.1:25565`, RCON nội bộ `127.0.0.1:25575`, tự tải Java 21 riêng biệt, không chạm PATH hay tường lửa hệ thống).
- **Người chơi ảo sống động (`Mineflayer`)** tự động đi lại, tương tác và phản hồi trong chat khi nhận thông báo từ máy chủ.
- **Sune Staging (`https://sune-web-staging.pages.dev`)** — nơi đã triển khai đầy đủ cả 8 migrations (`001–008`), hỗ trợ **đăng nhập Discord thật**, **OAuth2 + PKCE**, **AI đề xuất lệnh ghi (`send_message`, `save_world`) chờ con người bấm Duyệt** và **Thu hồi quyền (Revoke) tức thì**.

---

## Yêu cầu chuẩn bị

1. **Node.js 24** trên Windows (`node -v` hiển thị `v24.x`).
2. Trình duyệt đã đăng nhập tài khoản Discord trên **[https://sune-web-staging.pages.dev](https://sune-web-staging.pages.dev/#/signin)** (chuyển ngôn ngữ sang **VI** ở góc trên bên phải nếu muốn quay giao diện Tiếng Việt).
3. *(Tùy chọn rất nên có khi quay video)* Mở sẵn **Minecraft Java Launcher (phiên bản 1.21.11)** để vào địa chỉ `127.0.0.1:25565` quay trực tiếp góc nhìn trong thế giới nơi các người chơi ảo đang hoạt động.
4. Toàn bộ dữ liệu runtime, mật khẩu RCON ngẫu nhiên và thư viện bot đều nằm cô lập trong `backend\.local\` (đã được bảo vệ ACL Windows và loại khỏi Git).

---

## Quy trình 4 cửa sổ PowerShell (chạy từ `D:\Sune\web_design_inspo`)

### Bước 1 — Bật Thế giới Minecraft Local (PowerShell 1)

Đọc điều khoản [Minecraft EULA](https://www.minecraft.net/en-us/eula), sau đó chạy:

```powershell
.\backend\scripts\Start-Demo-Minecraft.ps1 -AcceptEula
```

- Lần đầu tiên, nếu máy chưa có sẵn `server.jar` và `java21` từ `minecraft-test`, script sẽ tự tải bản chính thức từ Mojang & Adoptium và kiểm tra mã băm SHA1/SHA256.
- Thế giới mặc định là **Overworld tự nhiên (`minecraft:normal`)**, chế độ `peaceful` (không bị quái tấn công lúc đang quay demo). Nếu muốn tạo lại thế giới mới tinh, thêm `-ResetWorld`.
- Chờ tới khi cửa sổ hiện dòng: `Done (...)! For help, type "help"`.
- *(Mẹo quay đẹp)*: Trong cửa sổ server Minecraft, bạn có thể gõ `time set day` và `weather clear` để trời nắng đẹp; nếu bạn dùng Minecraft Launcher của mình vào `127.0.0.1:25565`, gõ `gamemode creative <TênBạn>` để bay quay góc rộng.

---

### Bước 2 — Thả Người chơi ảo vào thế giới (PowerShell 2)

Mở cửa sổ PowerShell thứ 2 tại thư mục gốc dự án và chạy:

```powershell
.\backend\scripts\Start-Demo-Players.ps1
```

- Lần đầu chạy, script tự cài đặt cô lập `mineflayer@4.39.0` vào `backend\.local\demo-bots` (không ảnh hưởng `backend\package.json`).
- Mặc định 3 người chơi ảo **`Linh_Builder`**, **`Minh_Explorer`** và **`RedstoneFox`** sẽ lần lượt đăng nhập vào `127.0.0.1:25565`, tự động xoay đầu, đi dạo, vung tay xây dựng và trò chuyện.
- Bạn có thể đổi tên người chơi ảo tùy ý:
  ```powershell
  .\backend\scripts\Start-Demo-Players.ps1 -Players "Thinh_Admin,Linh_Builder,RedstoneFox"
  ```
- Khi Sune thực thi lệnh `send_message` (`[Server] ...`), các người chơi ảo sẽ tự dừng lại ngước nhìn và trả lời xác nhận trong khung chat Minecraft!

---

### Bước 3 — Kết nối Sune Connector bật quyền Đề xuất Ghi (PowerShell 3)

1. Mở trình duyệt vào **[https://sune-web-staging.pages.dev/#/connect](https://sune-web-staging.pages.dev/#/connect)**:
   - Chọn hoặc tạo một **Workspace** (ví dụ: `Sune Minecraft Studio`).
   - Đặt tên máy chủ (ví dụ: `Thế Giới Sinh Tồn Sune`) → bấm **Tạo bản nháp connector (Create connector draft)**.
   - Bấm **Cấp mã đăng ký (Issue enrollment code)** và sao chép mã một lần.
2. Mở cửa sổ PowerShell thứ 3 và chạy lệnh đăng ký lần đầu:

   ```powershell
   .\backend\scripts\Start-Demo-Connector.ps1 -EnrollmentCode "<DÁN_MÃ_MỘT_LẦN_VÀO_ĐÂY>"
   ```
   *(Các lần bật sau không cần truyền `-EnrollmentCode` nữa; nếu lần trước tắt ngang cửa sổ thì thêm `-RecoverLock`).*

3. Quay lại trình duyệt trên trang **Connect**:
   - Đợi khoảng 5–10 giây để Connector gửi bản tin đầu tiên, sau đó bấm **Kiểm tra connector (Check connector)** → **Đăng ký máy chủ (Register server)**.
   - Bấm **Mở thiết lập MCP (Open MCP setup)** (`#/dashboard/mcp`) → tạo và kích hoạt (**Activate / Ready**) MCP Instance cho máy chủ vừa đăng ký → **Sao chép URL Endpoint** (`https://sune-web-staging.pages.dev/mcp/<INSTANCE_UUID>`).
4. **Quan trọng — Bật chính sách Phê duyệt lệnh ghi:**
   - Vào mục **Quyền truy cập (`#/dashboard/permissions`)** trên Sune Dashboard.
   - Đổi chính sách của **Tin nhắn (`messages`)** và **Lệnh / Lưu thế giới (`commands`)** từ `Chặn (block)` sang **`Cần phê duyệt (approval)`** rồi lưu lại.
   - Kiểm tra mục **Tổng quan (`Overview`)** hoặc **Người chơi (`Players`)**: bạn sẽ thấy ngay danh sách 3 người chơi ảo `Linh_Builder`, `Minh_Explorer`, `RedstoneFox` đang trực tuyến!

---

### Bước 4 — Cho AI Agent quản lý thế giới & Phê duyệt trực tiếp (PowerShell 4)

Bạn có thể trình diễn bằng **AI Agent CLI tích hợp sẵn của dự án** (hỗ trợ đầy đủ giao diện Tiếng Việt và xin quyền `mcp:read mcp:write` chuẩn OAuth2 PKCE) hoặc kết hợp cùng **Antigravity CLI (`agy`)**:

#### Cách A: Chạy Sune World Steward Agent (Khuyên dùng khi quay video Tiếng Việt)

```powershell
.\backend\scripts\Start-Demo-Agent.ps1 -Endpoint "https://sune-web-staging.pages.dev/mcp/<INSTANCE_UUID>"
```

1. Trình duyệt sẽ tự động bật trang xác nhận OAuth chính thức của Sune:
   > **Cho phép Sune World Steward (AI Agent) đọc và đề nghị thay đổi Thế Giới Sinh Tồn Sune?**
   - Bấm nút **`Cho phép đọc và đề nghị`**.
2. Quay lại cửa sổ PowerShell 4:
   - Bấm phím **`4`** (*Chạy trọn luồng AI Quản lý Thế giới*):
     1. **Đọc thế giới:** Agent gọi `get_server_status` & `get_online_players`, phát hiện đúng `Linh_Builder, Minh_Explorer, RedstoneFox` đang chơi trong thế giới.
     2. **Đề xuất thông báo (`send_message`):** Agent gửi lời chào kèm tên từng người chơi ảo đang online và chờ phê duyệt.
     3. **Con người phê duyệt:** Trên trang **Quyền truy cập (`Permissions`)** của Sune Web, một thẻ `send_message` trạng thái **Chờ duyệt** hiện ra kèm nguyên văn nội dung. Bạn bấm **`Duyệt yêu cầu này`** → trong vài giây, trong game Minecraft hiện thông báo `[Server] Sune AI chào Linh_Builder...` và các người chơi ảo chat đáp lại!
     4. **Đề xuất lưu thế giới (`save_world`):** Agent tự động đề xuất bước tiếp theo `save_world` → bạn bấm **`Duyệt yêu cầu này`** trên Sune Web → Minecraft chạy `save-all flush` (`Saved the game`) và mục **Nhật ký (`Logs`)** ghi nhận toàn bộ lịch sử kiểm toán (`RCON_CONFIRMED`).
   - **Trình diễn Thu hồi quyền tức thì:**
     - Trên trang **Quyền truy cập (`Permissions`)** của Sune Web, ở mục **Quyền của Agent (`Agent access`)**, bấm **`Thu hồi (Revoke)`**.
     - Quay lại PowerShell 4, bấm phím **`5`** → Agent lập tức bị chặn với **`401 Unauthorized`**, trong khi thế giới Minecraft và Dashboard của bạn vẫn hoạt động bình thường!

#### Cách B: Kết nối thêm Antigravity CLI (`agy`)

```powershell
agy mcp add --type http sune-world https://sune-web-staging.pages.dev/mcp/<INSTANCE_UUID>
```
Sau đó mở `/mcp` trong Antigravity, bấm **Authenticate**, và ra lệnh bằng Tiếng Việt cho Agent kiểm tra tình trạng server cùng danh sách người chơi ảo trực tiếp trong phiên chat!
