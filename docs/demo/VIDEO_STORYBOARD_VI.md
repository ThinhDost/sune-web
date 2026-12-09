# Kịch bản & Phân cảnh Video Demo Cuộc thi — Sune MCP (HyperFrames)

- **Định dạng đầu ra:** MP4 (H.264), **1920×1080 (Full HD 16:9)**, **30 fps**
- **Ngôn ngữ hiển thị:** **Tiếng Việt** (sử dụng chính bộ font WOFF2 Tiếng Việt của Sune: `M PLUS Rounded 1c` cho tiêu đề/UI, `Chakra Petch` cho số liệu, `Geist Mono` cho lệnh MCP & log)
- **Thời lượng mục tiêu:** **~75 giây** (nằm gọn trong khung vàng 60–90 giây của cuộc thi)
- **Âm nhạc & Hiệu ứng:** Sử dụng trực tiếp nhạc nền có sẵn trong `sune-preview/assets/music/` (ví dụ `Snow Globe.mp3` hoặc `1.-Mad-Trick.mp3`) kết hợp hiệu ứng click/chuyển cảnh đồng bộ theo nhịp frame của **HyperFrames**.
- **Thông điệp cốt lõi duy nhất (The One Thing):** *Cho phép AI Agent chăm sóc thế giới Minecraft đang sống của bạn qua giao thức MCP — mà không lộ mật khẩu RCON, mọi thay đổi đều qua tay bạn duyệt và thu hồi quyền chỉ bằng một cú nhấp chuột.*

---

## Phần 1: Ba hướng Storyline theo chuẩn HyperFrames (`story.md`)

Trước khi code project HyperFrames, dưới đây là 3 hướng kể chuyện khác nhau về **cấu trúc thị giác (Form)** và **thủ pháp dẫn chuyện (Device)**:

### ⭐ Phương án A (Khuyên dùng nhất cho cuộc thi) — *"Một thế giới đang sống, một lớp kiểm soát an toàn"*
- **Device & Form:** *The worked example + Split-screen to one & Object-to-object chain* (Một nhiệm vụ bảo trì thực tế đi xuyên suốt từ thế giới Minecraft có người chơi ảo → AI Agent → Sune Dashboard phê duyệt → kết quả nổ ra trực tiếp trong game).
- **2 giây đầu tiên (Frame 0 / Thumbnail):** Mở ngay vào cảnh thế giới Minecraft đang nắng đẹp với 3 người chơi ảo (`Linh_Builder`, `Minh_Explorer`, `RedstoneFox`) đang đi lại xây dựng, góc trên nổi bật dòng chữ lớn: **"Muốn AI phụ quản lý server Minecraft?"** rồi lập tức cắt sang nỗi đau: **"Nhưng giao thẳng RCON thì quá rủi ro"**.
- **Chuỗi nhịp:** `Hook (Thế giới đang sống & rủi ro RCON) → Reveal (Cổng End Portal hút chữ Sune mở ra MCP Control Layer) → Proof 1 (Kết nối Outbound & OAuth PKCE không lộ key) → Proof 2 (AI đọc đúng tên 3 người chơi ảo) → Payoff (AI xin thông báo & lưu world → Admin bấm Duyệt trên Sune → Người chơi ảo phản hồi ngay trong game!) → Security Proof (1-click Revoke → 401 tức thì) → End Card`.
- **Vì sao thắng giải:** Giám khảo thấy **bằng chứng sống (Real Proof)** ngay lập tức — không phải slide lý thuyết, mà thấy rõ tác động qua lại theo thời gian thực giữa **AI ↔ Sune Web ↔ Thế giới Minecraft có người chơi**.

### Phương án B — *"Trước và Sau khi có Sune"*
- **Device & Form:** *Life before and after + Cut on the beat* (Đối lập nhịp cắt dồn dập giữa cách cũ: dán mật khẩu RCON vào file JSON / mở port public / lo AI chạy lệnh `stop` nhầm — với sự bình thản khi đi qua Sune MCP).
- **2 giây đầu tiên:** Cận cảnh một file `mcp.json` chứa `rconPassword: "..."` bị gạch đỏ cảnh báo **"Đừng giao chìa khóa gốc cho AI"**.
- **Phù hợp khi:** Cuộc thi thiên nặng về chủ đề **An toàn thông tin / Cybersecurity cho AI Agent**.

### Phương án C — *"Hành trình của một gói tin MCP (BMO dẫn chuyện)"*
- **Device & Form:** *A character does the work + One continuous camera flight* (Trợ lý cầu 3D **BMO** và con trỏ chuột cỡ lớn dẫn máy quay bay xuyên qua sơ đồ 4 nút `AI Agent → Sune MCP → Outbound Connector → Minecraft World`).
- **2 giây đầu tiên:** Quả cầu 3D BMO xoay nhìn thẳng vào người xem bên cạnh cổng End Portal 12 khối đang phát sáng: **"Một máy chủ Minecraft. Một cổng MCP có ranh giới."**
- **Phù hợp khi:** Muốn khoe tối đa chất lượng thiết kế **Anime SaaS / Motion UI** của trang web Sune.

---

## Phần 2: Phân cảnh chi tiết từng giây ( theo Phương án A — 75 giây )

| Cảnh | Thời gian | Nội dung trên màn hình (Visual & Motion trong HyperFrames) | Chữ hiển thị (Tiếng Việt ngắn gọn, rõ ở 1080p) | Nguồn hình ảnh sử dụng |
| :--- | :---: | :--- | :--- | :--- |
| **01. Hook & Tension** | `00:00 – 00:09` *(9s)* | Mở thẳng bằng cảnh thế giới Minecraft có 3 người chơi ảo đang di chuyển. Ở giây `00:04`, một khung cấu hình RCON thô kèm cảnh báo đỏ trượt qua bị khóa lại bằng biểu tượng khiên của Sune. | `00:00` **Thế giới của bạn đang sống**<br>`00:04` **Giao thẳng RCON cho AI? Quá mạo hiểm** | **Clip quay thật #1** (trong game Minecraft có bot đi lại) + đồ họa vector Sune |
| **02. Reveal (Sune & End Portal)** | `00:09 – 00:17` *(8s)* | Tái hiện cảnh **Anime Hero** & cú hút chữ **SUNE** vào cổng **Minecraft End Portal 12 khối** (`End_Portal_29.webp`), xuyên qua không gian sao mở ra sơ đồ định tuyến 4 bước cùng trợ lý **BMO**. | `00:10` **Sune — Lớp điều khiển MCP cho Minecraft**<br>`00:14` **Giữ nguyên host · Không mở port · Không lộ mật khẩu** | Tài nguyên gốc từ `sune-preview/assets/` (`fubuki-hero-v2.webp`, `End_Portal_29.webp`, `bmo-smile.jpg`) |
| **03. Proof 1: Kết nối & Cấp quyền OAuth** | `00:17 – 00:30` *(13s)* | Con trỏ lớn bấm cấp Endpoint `/mcp/<UUID>` trên Sune Dashboard → chuyển mượt sang màn hình trình duyệt xác nhận **OAuth2 + PKCE** Tiếng Việt, con trỏ bấm **`Cho phép đọc và đề nghị`**. | `00:18` **1. Kết nối Outbound & Cấp Endpoint riêng**<br>`00:24` **2. Xác thực AI qua OAuth2 + PKCE** | UI thật của `#/dashboard/mcp` + **Clip quay thật #2** (bấm nút *Cho phép đọc và đề nghị*) |
| **04. Proof 2: AI nhận diện người chơi ảo** | `00:30 – 00:41` *(11s)* | Màn hình chia đôi tinh gọn: Bên trái là AI Agent gọi `get_server_status` & `get_online_players`; bên phải là thế giới Minecraft & Sune Dashboard khớp chính xác 3 cái tên `Linh_Builder`, `Minh_Explorer`, `RedstoneFox`. | `00:31` **3. AI đọc trạng thái trực tiếp qua MCP**<br>`00:36` **Nhận diện chính xác từng người chơi trong thế giới** | **Clip quay thật #3** (Terminal Agent / Antigravity đọc danh sách 3 bot khớp với trong game) |
| **05. Payoff: Con người phê duyệt — Thế giới phản hồi** | `00:41 – 00:59` *(18s)* | **Cao trào của video:** AI đề xuất `send_message` chào người chơi và `save_world` → Trạng thái hiện **Chờ duyệt** màu hổ phách (Amber) trên Sune Web → Con trỏ phóng lớn bấm **`Duyệt yêu cầu này`** → Lập tức trong cửa sổ Minecraft hiện `[Server] Sune AI chào Linh_Builder...`, các người chơi ảo dừng lại chat đáp lời và thế giới lưu thành công (`RCON_CONFIRMED`)! | `00:42` **4. AI chỉ đề xuất — Quyền quyết định thuộc về bạn**<br>`00:49` **Duyệt 1 chạm trên Sune Dashboard**<br>`00:54` **Thực thi an toàn & lưu nhật ký kiểm toán** | **Clip quay thật #4** (Bấm *Duyệt yêu cầu này* trên Sune Web + cảnh trong game hiện thông báo & bot trả lời) |
| **06. Security: Thu hồi quyền tức thì** | `00:59 – 01:08` *(9s)* | Zoom cận vào mục **Quyền của Agent** trên Sune Web → bấm **`Thu hồi (Revoke)`** → Cửa sổ Agent lập tức báo **`401 Unauthorized`**, trong khi thế giới Minecraft phía sau vẫn chạy mượt mà. | `01:00` **5. Thu hồi quyền AI bất kỳ lúc nào**<br>`01:04` **Chặn tức thì (401) · Máy chủ không gián đoạn** | **Clip quay thật #5** (hoặc nối cuối Clip #4: bấm *Thu hồi* → Terminal hiện `401 Unauthorized`) |
| **07. Claim & End Card** | `01:08 – 01:15` *(7s)* | Màn hình thu về nền Navy đặc trưng của Sune (`#102B41`), logo Sune (`logo01-small.png`) và BMO nhảy (`bmo-dancing.gif`) xuất hiện có trọng lượng ở trung tâm cùng thông điệp kết và địa chỉ trải nghiệm. | `01:08` **Thế giới của bạn. Giới hạn do bạn chọn.**<br>`01:11` **Sune — Scoped MCP Servers for Minecraft**<br>`sune-web.pages.dev` | Tài nguyên thương hiệu gốc từ `sune-preview/assets/brand/` & `companions/` |

---

## Phần 3: Checklist 4–5 đoạn Clip ngắn bạn cần quay trên máy Windows

Để HyperFrames dựng thành video 1080p chân thực và thuyết phục tuyệt đối (đúng nguyên tắc *"Real UI, never a mockup"* của HyperFrames), bạn chỉ cần bật OBS (hoặc `Win + Shift + S` chế độ quay video màn hình ở độ phân giải `1920×1080`, tắt thanh Taskbar hoặc quay gọn cửa sổ) và quay **4–5 đoạn ngắn không cần thu âm giọng nói** (mỗi đoạn 6–15 giây):

1. **`clip-01-world.mp4` (~8 giây):** Cảnh trong Minecraft (`127.0.0.1:25565`) thấy các người chơi ảo `Linh_Builder`, `Minh_Explorer`, `RedstoneFox` đang đi lại vung tay dưới trời nắng đẹp (hoặc bấm phím `Tab` thấy danh sách 3 người chơi online).
2. **`clip-02-oauth.mp4` (~8 giây):** Cảnh trang trình duyệt Sune hiện bảng xác nhận Tiếng Việt *"Cho phép Sune World Steward (AI Agent) đọc và đề nghị thay đổi..."* và bạn bấm nút **`Cho phép đọc và đề nghị`**.
3. **`clip-03-inspect.mp4` (~10 giây):** Cảnh cửa sổ AI Agent (`Start-Demo-Agent.ps1` hoặc `Antigravity CLI`) chạy kiểm tra và in ra trạng thái `online` cùng đúng tên 3 người chơi ảo `Linh_Builder, Minh_Explorer, RedstoneFox`, khớp với trang `Players / Overview` trên Sune Web.
4. **`clip-04-approve-and-game.mp4` (~15 giây):** Chia đôi màn hình trên Windows (Trái: trình duyệt Sune mục **Quyền truy cập / Permissions**; Phải: cửa sổ game Minecraft). Bạn bấm **`Duyệt yêu cầu này`** cho `send_message` (và `save_world`) → bên phải trong game Minecraft hiện ngay dòng chữ `[Server] Sune AI chào Linh_Builder...` và các bot người chơi ảo chat trả lời!
5. **`clip-05-revoke.mp4` (~8 giây):** Bạn bấm nút **`Thu hồi`** ở mục *Quyền của Agent* trên Sune Web → bên cửa sổ Agent thử gọi lại và hiện ngay dòng **`⛔ BỊ CHẶN TỨC THÌ: 401 Unauthorized`**.

### Cách ghép vào HyperFrames ngay sau khi quay xong
- Bạn có thể tải 4–5 file `.mp4` đó lên phiên chat này (hoặc bỏ vào thư mục project HyperFrames trên máy Windows của bạn sau khi `git pull`, vì bộ 6 Core Skills của HyperFrames đã có sẵn trong `.agents/skills/`!), và bảo tôi:
  > *"Tôi đã có các clip quay thực tế (hoặc dựng cho tôi project HyperFrames theo Phương án A)"*
- Tôi sẽ khởi tạo project HyperFrames (`1920×1080`, `30fps`), nhúng trực tiếp font Tiếng Việt, nhạc nền, mascot/End Portal của Sune cùng các đoạn clip quay thật của bạn, kiểm tra từng frame bằng `hyperframes check` + `hyperframes snapshot --review` và xuất ra file `.mp4` hoàn chỉnh để nộp dự thi!
