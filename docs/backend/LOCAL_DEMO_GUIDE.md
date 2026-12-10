# Hướng dẫn chạy Demo Trực Tiếp Trong Game Minecraft (Bạn trực tiếp chơi + NPC Quản gia + Sune AI Agent)

> 📘 **Cẩm nang đầy đủ từ A–Z (bao gồm từng nút trên Sune Web, giải đáp về Singleplayer vs Thế giới Cục bộ `127.0.0.1`, cách mang map Singleplayer có sẵn vào chơi & xử lý lỗi):** Xem tại [`docs/demo/USER_AND_INGAME_GUIDE_VI.md`](../demo/USER_AND_INGAME_GUIDE_VI.md).

Tài liệu này hướng dẫn nhanh cách vận hành trọn bộ demo thực tế ngay trên máy cá nhân Windows (`D:\Sune\web_design_inspo`) mà **không cần thuê VPS hay mở port**, nơi **chính bạn mở Minecraft vào chơi trực tiếp** và người xem thấy rõ từng tác động 3D sống động của AI Agent lên thế giới sau khi bạn phê duyệt trên Sune Web:

- **Thế giới Minecraft Java 1.21.11 cục bộ** (`127.0.0.1:25565`, RCON nội bộ `127.0.0.1:25575`, tự tải Java 21 riêng biệt, không chạm PATH hay tường lửa hệ thống).
- **Nhóm Người chơi ảo + Local World Director (`Mineflayer`)**:
  - Tự động tập hợp chào đón nhân vật của bạn ngay khi bạn đăng nhập vào thế giới.
  - Cho phép bạn **gõ trực tiếp `!ai <yêu cầu>` ngay trong khung chat Minecraft** lúc đang điều khiển nhân vật (hỗ trợ cả Tiếng Việt có dấu lẫn **không dấu** để không bị kẹt phím `WASD` với bộ gõ Tiếng Việt!).
  - Chỉ thực thi hiệu ứng 3D khi lệnh đi qua **Sune Staging (`https://sune-web-staging.pages.dev`)**, được bạn bấm **Duyệt**, được `sune-connector.mjs` phát xuống RCON `[Server]` và khớp chữ ký mật mã `HMAC-SHA256` cục bộ (người chơi gõ chat giả mạo không thể kích hoạt).

---

## Yêu cầu chuẩn bị

1. **Node.js 24** trên Windows (`node -v` hiển thị `v24.x`).
2. **Minecraft Java Launcher (phiên bản `1.21.11`)** để bạn trực tiếp vào chơi ở địa chỉ **`127.0.0.1:25565`** (*Multiplayer → Direct Connection*).
3. Trình duyệt đăng nhập Discord trên **[https://sune-web-staging.pages.dev/#/signin](https://sune-web-staging.pages.dev/#/signin)** (chuyển ngôn ngữ sang **VI** ở góc trên bên phải nếu muốn quay giao diện Tiếng Việt).

---

## Cách nhanh: chỉ 1 cửa sổ

Thay cho 4 cửa sổ bên dưới, chạy một lệnh (hoặc nhấp đúp `backend\scripts\Start-Demo.bat`):

```powershell
powershell -ExecutionPolicy Bypass -File .\backend\scripts\Start-Demo-All.ps1 -AcceptEula -EnrollmentCode "<MA>" -Endpoint "<URL_MCP>"
```

Minecraft, người chơi ảo và connector chạy nền (log ở `backend\.local\demo-logs`), Agent chạy ngay cửa sổ này; Ctrl+C tắt tất cả. Lần đầu chưa có mã/endpoint thì bỏ qua tham số đó; script sẽ hỏi Endpoint sau khi connector chạy. Chưa kiểm thử trên Windows thật.

## Quy trình khởi chạy (4 cửa sổ PowerShell + Cửa sổ Game Minecraft của bạn)

Chạy tất cả lệnh từ thư mục gốc `D:\Sune\web_design_inspo`:

### Bước 1 — Bật Thế giới Minecraft 1.21.11 Local (PowerShell 1)

Đọc điều khoản [Minecraft EULA](https://www.minecraft.net/en-us/eula), sau đó chạy:

```powershell
powershell -ExecutionPolicy Bypass -File .\backend\scripts\Start-Demo-Minecraft.ps1 -AcceptEula
```

- Chờ tới khi cửa sổ hiện dòng: `Done (...)! For help, type "help"`.
- Nếu muốn làm mới hoàn toàn bản đồ trước buổi quay, thêm cờ `-ResetWorld`.

---

### Bước 2 — Thả Người chơi ảo & Bật World Director (PowerShell 2)

```powershell
powershell -ExecutionPolicy Bypass -File .\backend\scripts\Start-Demo-Players.ps1
```

- 3 người chơi ảo **`Linh_Builder`** (Quản gia trưởng), **`Minh_Explorer`** và **`RedstoneFox`** sẽ vào thế giới tại `127.0.0.1:25565`.

---

### Bước 3 — Kết nối Sune Connector bật quyền Đề xuất Ghi (PowerShell 3)

1. Mở trình duyệt vào **[https://sune-web-staging.pages.dev/#/connect](https://sune-web-staging.pages.dev/#/connect)**:
   - Chọn hoặc tạo một **Workspace** (ví dụ: `Sune Minecraft Studio`).
   - Đặt tên máy chủ (ví dụ: `Thế Giới Sinh Tồn Sune`) → bấm **Tạo bản nháp connector (Create connector draft)**.
   - Bấm **Cấp mã đăng ký (Issue enrollment code)** và sao chép mã một lần.
2. Ở PowerShell 3, chạy lệnh đăng ký lần đầu:

   ```powershell
   powershell -ExecutionPolicy Bypass -File .\backend\scripts\Start-Demo-Connector.ps1 -EnrollmentCode "<DAN_MA_MOT_LAN_VAO_DAY>"
   ```
   *(Các lần chạy sau không cần `-EnrollmentCode` nữa; nếu lần trước đóng ngang cửa sổ thì thêm `-RecoverLock`).*

3. Quay lại trang **Connect** trên trình duyệt:
   - Đợi ~5–10 giây rồi bấm **Kiểm tra connector (Check connector)** → **Đăng ký máy chủ (Register server)**.
   - Mở **Thiết lập MCP (`#/dashboard/mcp`)** → kích hoạt (**Activate / Ready**) MCP Instance → **Sao chép URL Endpoint** (`https://sune-web-staging.pages.dev/mcp/<INSTANCE_UUID>`).
4. **Bật chính sách Phê duyệt lệnh ghi (`Approval`):**
   - Vào mục **Quyền truy cập (`#/dashboard/permissions`)** trên Sune Dashboard.
   - Chuyển chính sách của **Tin nhắn (`messages`)** và **Lệnh / Lưu thế giới (`commands`)** từ `Chặn (block)` sang **`Cần phê duyệt (approval)`** rồi lưu lại.

---

### Bước 4 — Khởi động Sune World Steward AI Agent (PowerShell 4)

```powershell
powershell -ExecutionPolicy Bypass -File .\backend\scripts\Start-Demo-Agent.ps1 -Endpoint "https://sune-web-staging.pages.dev/mcp/<INSTANCE_UUID>"
```

- Trình duyệt tự động mở bảng xác nhận OAuth2 + PKCE của Sune → bấm **`Cho phép đọc và đề nghị`**.
- Ngay lập tức Agent chuyển sang chế độ **tự động lắng nghe lệnh `!ai` bạn gõ trực tiếp trong Minecraft** (kèm menu phím tắt dự phòng `[1..8]` ngoài Terminal).

---

## Bước 5 — Vào trực tiếp Minecraft để chơi & Trình diễn 4 màn tác động 3D!

1. Mở **Minecraft Launcher (`1.21.11`)** → **Multiplayer** → **Direct Connection** → nhập **`127.0.0.1:25565`** → **Join Server**.
2. Sau ~2 giây khi bạn vừa vào map, cả 3 người chơi ảo (`Linh_Builder`, `Minh_Explorer`, `RedstoneFox`) sẽ **tự động tập hợp ngay trước mặt bạn**, quay sang vẫy tay chào bạn!
3. **Mẹo cực hữu ích khi chơi WASD:** Bạn có thể **tắt UniKey / để chế độ gõ Tiếng Anh** để di chuyển `WASD` mượt mà không bị kẹt chữ `ư/ă/s`, vì AI Agent hiểu trọn vẹn **cả Tiếng Việt không dấu lẫn có dấu**!

### Bảng câu lệnh gõ ngay trong khung chat Minecraft (`T` hoặc `Enter`)

| Màn trình diễn khi đang chơi | Câu gõ trong chat Minecraft | Điều người xem thấy trên Sune Web & trong Thế giới 3D |
| :--- | :--- | :--- |
| **0. Dựng cảnh nền trước khi quay** *(tức thì, không qua AI)* | `!scene storm` *(hoặc `!scene day`, `!scene gather`)* | Trời tối sầm sang **Đêm mưa bão sấm chớp** ngay lập tức để bạn có bối cảnh tương phản cực mạnh trước khi gọi AI cứu nguy. |
| **1. Điều khiển Bầu trời, Thời gian & Thời tiết** | `!ai troi mua bao toi qua, doi sang binh minh nang dep giup minh` | Sune Web hiện thẻ **Chờ duyệt**. Chưa duyệt thì trời vẫn mưa tối. Khi bạn bấm **Duyệt** (chờ ~2–10s nhịp poll của Connector): mưa tạnh, bầu trời bừng sáng **Bình minh**, pháo hoa bay lên kèm chữ vàng lớn **`☀ BÌNH MINH ĐÃ LÊN`** giữa màn hình và nhóm NPC nhảy mừng! |
| **2. Quản gia NPC chạy tới tặng đồ tận tay & dựng trại** | `!ai linh oi chay lai tiep te do va dung lua trai quanh minh` | Sau khi bấm **Duyệt** trên Sune: Quản gia **`Linh_Builder` chạy thẳng tới trước mặt nhân vật của bạn**, nhìn vào mắt bạn, **lần lượt cầm trên tay 3D và ném Kiếm Kim Cương, Khiên, Táo Vàng, Thịt Nướng, Đuốc vào người bạn**, đồng thời dựng ngay một **Trạm Lửa Trại đang cháy + Bàn Chế Tạo + Thùng Đồ + Đèn Lồng** sát cạnh chỗ bạn đứng! |
| **3. Mở Sự kiện / Thử thách Sinh tồn có hộ vệ** | `!ai mo su kien thu thach chien dau quanh minh` | Sau khi bấm **Duyệt**: Trời chuyển hoàng hôn kịch tính, nhân vật của bạn được buff giáp kháng sát thương + hồi máu, **4 cột Đèn Linh Hồn xanh** mọc lên tạo đấu trường, **4 Quái Đấu Trường có viền phát sáng (Glowing)** xuất hiện cùng **1 Iron Golem hộ vệ** lao vào hất tung quái ngay trước ống kính! |
| **4. AI dọn dẹp chiến trường, hồi phục & trao thưởng** | `!ai ket thuc thu thach, don quai va hoi phuc cho minh` | Sau khi bấm **Duyệt**: Toàn bộ quái biến mất trong làn hạt ánh sáng Totem, trời sáng đẹp trở lại (`peaceful`), thanh máu & thức ăn của bạn hồi đầy 100%, nhận thưởng **3 Kim Cương** kèm pháo hoa ăn mừng **`✔ ĐÃ DỌN SẠCH & HỒI PHỤC`**! |
| **5. Chốt hạ Bảo mật: Từ chối & Thu hồi quyền (`401`)** | 1) `!ai chuyen sang mua bao` → Bấm **Từ chối (Reject)** trên Sune.<br>2) Bấm **Thu hồi (Revoke)** trên Sune → vào game gõ tiếp `!ai mo thu thach` | 1) Khi **Từ chối**: `Linh_Builder` báo trong game *"✖ Admin đã TỪ CHỐI yêu cầu trên Sune. Thế giới giữ nguyên!"*<br>2) Khi **Thu hồi**: Agent bị chặn đứng **`401 Unauthorized`** ngay từ cửa Sune MCP, và `Linh_Builder` báo ngay trong game *"✖ BỊ CHẶN TỨC THÌ (401 Unauthorized)!"* — bạn vẫn tiếp tục chơi bình thường không cần tắt server! |
