# Hướng dẫn quay Video Demo Dual-AI (Sora × Shiro) với Sune Local Full-Stack Studio

Tài liệu này hướng dẫn cách dựng toàn bộ hạ tầng **Sune + Minecraft 1.21.11 + 2 nhân vật AI (Sora & Shiro)** chạy 100% thật trên máy Windows của bạn để quay 6 clip 3D khớp kịch bản [`TRAILER_SORA_SHIRO_VI.md`](TRAILER_SORA_SHIRO_VI.md), không phụ thuộc vào hạn mức Neon đám mây.

Mọi thao tác trong quá trình quay đều đi qua **OAuth 2.1 PKCE thật**, **MCP Gateway thật**, **Phê duyệt Hanko thật**, **Outbound Connector thật**, **Actionbar vàng có tên Agent (`✦ Sune [Sora]` / `✦ Sune [Shiro]`)**, và **Thu hồi quyền `401` độc lập**.

---

## 1. Kiến trúc 4 cửa sổ (hoặc 1 lệnh gộp)

| Thành phần | Lệnh PowerShell | Vai trò |
| :--- | :--- | :--- |
| **1. Local Studio** | `.\backend\scripts\Start-Demo-Studio.ps1` | Chạy Sune Web + Fastify API + Embedded Postgres + OAuth 2.1 + MCP tại `http://127.0.0.1:4300` |
| **2. Minecraft Server** | `.\backend\scripts\Start-Demo-Minecraft.ps1 -AcceptEula` | Máy chủ Minecraft 1.21.11 cục bộ (`127.0.0.1:25565`, RCON `127.0.0.1:25575`) |
| **3. Connector (Gói A)** | `.\backend\scripts\Start-Demo-Connector.ps1 -LocalStudio -EnrollmentCode "<MÃ>"` | Thu thập AI Eyes (TPS, MSPT, Console Logs, Plugins) & thực thi lệnh đã duyệt |
| **4. Cast Sora & Shiro** | `.\backend\scripts\Start-Demo-Players.ps1 -Cast sora-shiro` | Đưa 2 nhân vật `Sora` và `Shiro` vào game để diễn hoạt theo kết quả MCP thật |
| **5. Dual-AI Director** | `.\backend\scripts\Start-Demo-Dual-Agents.ps1 -Endpoint "http://127.0.0.1:4300/mcp/<UUID>"` | Mở 2 phiên OAuth 2.1 độc lập (`Sora (Builder AI)` & `Shiro (Steward AI)`) + bảng phím `[a]`, `[1]`–`[6]` |

> **Chạy gọn bằng 1 lệnh duy nhất:**
> ```powershell
> .\backend\scripts\Start-Demo-All.ps1 -AcceptEula -LocalStudio -DualAI
> ```
> Khi Production Neon reset hạn mức đầu tháng, bạn chỉ cần **bỏ cờ `-LocalStudio`** để chạy thẳng với `https://sune-web.pages.dev` (credential Production và Local Studio được tách riêng thành `connector-settings.json` và `connector-settings.studio.json`).

---

## 2. Thiết lập ban đầu trong 2 phút (chỉ làm 1 lần, dữ liệu tự lưu bền vững)

1. Kéo code mới nhất và mở Local Studio:
   ```powershell
   git pull origin main
   .\backend\scripts\Start-Demo-Studio.ps1
   ```
2. Mở trình duyệt tại `http://127.0.0.1:4300/auth/login` (đăng nhập 1 chạm vào workspace **Sune Dual-AI Studio**, không cần Discord).
3. Vào mục **Connect (`#/connect`)**:
   - Tạo Connector mới → bấm **Issue enrollment code** → copy mã 1 lần.
   - Bật Minecraft & Connector (ở cửa sổ PowerShell khác):
     ```powershell
     .\backend\scripts\Start-Demo-Minecraft.ps1 -AcceptEula
     .\backend\scripts\Start-Demo-Connector.ps1 -LocalStudio -EnrollmentCode "<MÃ_VỪA_COPY>"
     ```
   - Đợi ~10 giây cho báo cáo AI Eyes đầu tiên gửi lên → trên trang Connect bấm **Verify connection** → **Register server** → **Activate MCP Instance**.
   - Copy **MCP Endpoint** dạng `http://127.0.0.1:4300/mcp/<INSTANCE_UUID>`.
4. Vào mục **Permissions (`#/dashboard/permissions`)**:
   - Chỉnh chính sách server: **Messages = Approval**, **Commands = Approval**, **Moderation = Approval** (hoặc bật Auto-Approve cho Tier-1 nếu muốn test chế độ mượt).
5. Bật 2 nhân vật trong game và Dual-AI Director:
   ```powershell
   .\backend\scripts\Start-Demo-Players.ps1 -Cast sora-shiro
   .\backend\scripts\Start-Demo-Dual-Agents.ps1 -Endpoint "http://127.0.0.1:4300/mcp/<INSTANCE_UUID>"
   ```
   - Trình duyệt sẽ tự mở **2 tab OAuth Consent lần lượt** cho `Sora (Builder AI)` và `Shiro (Steward AI)` → bấm **Approve** cả 2.
6. Quay lại **Permissions (`#/dashboard/permissions`)**, mục **Agent Grants**:
   - Đổi tên & vai trò cho 2 dòng vừa xuất hiện rồi bấm **Save**:
     - **Sora** → vai trò **Builder (`world` + `operator <= 4,096`)**
     - **Shiro** → vai trò **Steward (`world`)**

> Dữ liệu Studio lưu tại `backend/.local/studio-data/`. Khi khởi động lại giữa các lần quay, server, MCP instance, và token Sora/Shiro vẫn giữ nguyên. Nếu muốn xóa trắng làm lại từ đầu, chạy `.\backend\scripts\Start-Demo-Studio.ps1 -Reset`.

---

## 3. Gắn Skin Sora & Shiro trong 1 phút (Minecraft Offline)

Do máy chủ demo chạy nội bộ (`online-mode=false`), game mặc định hiển thị skin Steve/Alex nếu không nạp skin cục bộ. Hai file skin Slim 3px chuẩn đã có sẵn trong repo:
- [`docs/demo/trailer-assets/sora/sora_minecraft_skin_64x64.png`](trailer-assets/sora/sora_minecraft_skin_64x64.png)
- [`docs/demo/trailer-assets/shiro/shiro_minecraft_skin_64x64.png`](trailer-assets/shiro/shiro_minecraft_skin_64x64.png)

### Cách 1 (Khuyên dùng — 0 chỉnh server, 100% chuẩn cho quay F5 & OBS)
1. Cài **Fabric Loader 1.21.11** (hoặc dùng Prism Launcher) và thêm mod **CustomSkinLoader** (hoặc **OfflineSkins**).
2. Mở thư mục `.minecraft/CustomSkinLoader/LocalSkin/skins/` (hoặc thư mục skin local tương ứng của mod).
3. Copy 2 file skin vào và đổi tên đúng theo tên nhân vật trong game:
   - `Sora.png` (từ `sora_minecraft_skin_64x64.png`)
   - `Shiro.png` (từ `shiro_minecraft_skin_64x64.png`)
4. Vào `Multiplayer -> Direct Connect -> 127.0.0.1:25565`. Cả hai nhân vật sẽ hiển thị đúng tóc hồng dâu (`Sora`) và xanh tím (`Shiro`) ở mọi góc máy.

### Cách 2 (Phía Server — Paper + SkinsRestorer)
- Nếu bạn dùng Paper 1.21.11 thay cho Vanilla jar tại `backend/.local/minecraft-demo/`, thả `SkinsRestorer.jar` vào `backend/.local/minecraft-demo/plugins/`.
- Connector Gói A sẽ tự động đọc danh sách plugin trong `plugins/` và hiển thị luôn trên Sune AI Eyes Dashboard!

---

## 4. Bảng điều phối quay 6 Clip thật (OBS / Split-Screen)

Vào Minecraft `127.0.0.1:25565`, đứng trước căn nhà gỗ hoặc khu đất thoáng, mở sẵn Sune Dashboard (`http://127.0.0.1:4300/#/dashboard/permissions`) ở cửa sổ bên cạnh.

| Clip | Mục tiêu hình ảnh | Thao tác cần làm |
| :--- | :--- | :--- |
| **Clip 1** (`clip-01-rain-tab-lonely.mp4`) | Đêm mưa bão + giữ phím **Tab** hiện `1/20` | Chưa bật `Start-Demo-Players.ps1`. Gõ `!scene storm` (hoặc `/time set 18000` + `/weather thunder`). Đứng một mình giữ phím **Tab** 2 giây. |
| **Clip 2** (`clip-02-ai-join-run.mp4`) | `Sora` & `Shiro` chạy từ màn mưa tới vẫy tay | Bật `Start-Demo-Players.ps1 -Cast sora-shiro` (hoặc nhấn phím **`[a]`** trong Dual-AI Director để diễn lại cú chạy tới bất cứ lúc nào). |
| **Clip 3** (`clip-03-dashboard-reject.mp4`) | AI Eyes đọc TPS + Sora bị chặn `/stop` & `/kick` | Nhấn **`[1]`** để Shiro gọi thật `get_server_status` + `read_console_logs` (không cần duyệt). Sau đó nhấn **`[2]`** để Sora thử `/stop` (bị niêm phong `OPERATION_ARGUMENTS_INVALID`) và `/kick` (bị chặn vai trò Builder `AGENT_ROLE_RESTRICTED`). |
| **Clip 4** (`clip-04-approve-dawn-camp.mp4`) | Duyệt Hanko `Agent: Sora` → Bình minh + Lửa trại + Ném đồ | Nhấn **`[3]`** (hoặc gõ trong chat game: `!ai doi sang binh minh & dung lua trai`). Trên Dashboard nổi thẻ chờ duyệt gắn nhãn **`Agent: Sora`** → bấm **Duyệt** → hiện Actionbar vàng `✦ Sune [Sora]: time set day`, trời hửng nắng, Sora & Shiro dựng lửa trại và ném Kiếm Kim Cương + Táo Vàng. |
| **Clip 5** (`clip-05-arena-save-tab3.mp4`) | Đấu trường Iron Golem + Shiro `save_world` + Tab `3/20` | Nhấn **`[4]`** rồi bấm **Duyệt** để mở đấu trường 4 cột đèn linh hồn + Iron Golem. Xong trận nhấn **`[5]`** rồi bấm **Duyệt** để dọn quái, nhận 3 Kim cương và Shiro thực thi `save_world` (Actionbar vàng `✦ Sune [Shiro]: save-all`). Đứng bên lửa trại bấm **Tab** hiện **`3/20`**. |
| **Clip 6** (`clip-06-revoke-401.mp4`) | Sora giơ TNT → Thu hồi `401` 1 chạm → Shiro vẫn chạy | Nhấn **`[6]`**: Sora cầm khối TNT lén lút quanh lửa trại. Trên Dashboard trang **Permissions**, bấm **Thu hồi (Revoke)** đúng dòng của **Sora**, rồi nhấn **Enter** ở terminal. Sora nhận ngay **`401 Unauthorized`**, đứng khựng làm rơi TNT, trong khi **Shiro** vẫn gọi `get_server_status` trả **`200 OK`** bên lửa trại! |

> Muốn quay lại take khác của Clip 6? Nhấn phím **`[r]`** trong Dual-AI Director để cấp lại phiên OAuth mới cho Sora mà không cần tắt Minecraft hay Studio.

---

## 5. Kết nối thêm AI ngoài (BYO-AI, `$0` phụ phí)

- Trong khi Studio đang chạy, bạn vẫn có thể dán `http://127.0.0.1:4300/mcp/<INSTANCE_UUID>` (hoặc URL Production sau khi Neon reset) vào **Antigravity, Claude Code, Codex, Cursor** để dùng thẳng gói AI cá nhân của mình.
- Nếu muốn chat `!ai <câu tự do bất kỳ>` trong game tự dịch sang lệnh Minecraft qua LLM cá nhân, đặt thêm 1 trong 2 biến môi trường trong PowerShell trước khi chạy `Start-Demo-Dual-Agents.ps1`:
  ```powershell
  $env:GEMINI_API_KEY = "<YOUR_KEY>"
  # Hoặc: $env:OPENAI_API_KEY = "<YOUR_KEY>"
  ```
