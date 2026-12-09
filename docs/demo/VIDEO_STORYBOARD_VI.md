# Kịch bản & Phân cảnh Video Demo Cuộc thi — Sune MCP (Góc nhìn Người chơi thật trong Minecraft + HyperFrames)

- **Định dạng đầu ra:** MP4 (H.264), **1920×1080 (Full HD 16:9)**, **30 fps**
- **Ngôn ngữ hiển thị:** **Tiếng Việt** (sử dụng bộ font WOFF2 Tiếng Việt gốc của Sune: `M PLUS Rounded 1c`, `Chakra Petch`, `Geist Mono`)
- **Thời lượng mục tiêu:** **~80 giây** (nằm gọn trong khung vàng 60–90 giây của cuộc thi)
- **Âm nhạc & Hiệu ứng:** Nhạc nền gốc trong `sune-preview/assets/music/` (`Snow Globe.mp3` hoặc `1.-Mad-Trick.mp3`) phối cùng tiếng pháo hoa/sấm chớp/nhặt đồ thật từ trong Minecraft và hiệu ứng chuyển cảnh theo nhịp frame của **HyperFrames**.
- **Thông điệp cốt lõi duy nhất (The One Thing):** *Bạn đang trực tiếp chơi trong thế giới Minecraft của mình — AI Agent có thể thay đổi bầu trời, điều phối NPC tiếp tế và tạo sự kiện sống động quanh bạn qua Sune MCP, nhưng mọi tác động đều nằm dưới nút Duyệt và Thu hồi của bạn.*

---

## Phần 1: Ba hướng Storyline theo chuẩn HyperFrames (`story.md`)

### ⭐ Phương án A (Khuyên dùng nhất khi bạn trực tiếp vào game chơi) — *"Trực tiếp trong thế giới: Gọi AI ngay lúc đang chơi, Duyệt 1 chạm ngoài đời thực"*
- **Device & Form:** *First-person live gameplay + Split-screen causal proof* (Góc nhìn thứ nhất / F5 của chính nhân vật bạn đang đứng giữa cơn mưa bão trong Minecraft → bạn gõ `!ai` ngay trong game → khung Sune Web trượt vào bên cạnh hiện thẻ **Chờ duyệt** → bạn bấm **Duyệt** → thế giới 3D bùng nổ thay đổi ngay trước mắt).
- **2 giây đầu tiên (Frame 0 / Thumbnail):** Nhân vật của bạn đang đứng giữa đêm mưa bão tối đen trong Minecraft bên cạnh các người chơi ảo, dòng chữ lớn hiện lên: **"Đang chơi Minecraft và muốn AI điều khiển thế giới giúp bạn?"** → **"Nhưng không bao giờ giao thẳng mật khẩu RCON."**
- **Vì sao cực kỳ cuốn hút giám khảo:** Khán giả không phải đọc log khô khan — họ **nhìn thấy tận mắt** bầu trời đêm mưa bão biến thành bình minh, thấy NPC `Linh_Builder` chạy lại ném Kiếm Kim Cương + dựng lửa trại sát chân bạn, thấy Iron Golem & quái phát sáng lao vào đấu trường, và thấy AI bị khóa cứng `401` ngay khi bạn bấm **Thu hồi**!

### Phương án B — *"Trước và Sau khi có Sune"*
- **Device & Form:** *Life before and after + Cut on the beat* (Đối lập cảnh mở port RCON rủi ro mất trắng map với kiến trúc Outbound Connector + Scoped MCP của Sune).

### Phương án C — *"Hành trình của một lệnh `!ai` xuyên qua Cổng End Portal"*
- **Device & Form:** *One continuous camera flight + BMO companion guide* (Theo chân một câu chat `!ai` của bạn bay từ khung chat Minecraft → Sune MCP Control Layer → Nút Duyệt của Admin → quay ngược về biến đổi thế giới 3D).

---

## Phần 2: Phân cảnh chi tiết từng giây (Theo Phương án A — 80 giây)

| Cảnh | Thời gian | Hình ảnh & Tác động 3D trực tiếp trong Minecraft (HyperFrames) | Chữ hiển thị Tiếng Việt (1080p) | Nguồn hình ảnh sử dụng |
| :--- | :---: | :--- | :--- | :--- |
| **01. Hook trong Đêm Mưa Bão** | `00:00 – 00:09` *(9s)* | Mở thẳng vào góc nhìn của bạn đang đứng dưới **đêm mưa bão sấm chớp** trong Minecraft cùng 3 NPC (`Linh_Builder`, `Minh_Explorer`, `RedstoneFox`). Một khung cảnh báo đỏ về rủi ro lộ `rcon.password` lướt qua rồi bị khóa lại bởi khiên Sune. | `00:00` **Muốn AI trực tiếp chăm sóc thế giới Minecraft?**<br>`00:04` **Nhưng giao chìa khóa RCON thô thì quá rủi ro** | **Clip quay thật #1** (bạn đứng trong cảnh `!scene storm` cùng 3 NPC) |
| **02. Reveal Sune MCP** | `00:09 – 00:17` *(8s)* | Hiệu ứng **Anime Hero** & chữ **SUNE** xoáy vào **Cổng End Portal 12 khối** (`End_Portal_29.webp`), mở ra sơ đồ `Minecraft Local ↔ Outbound Connector ↔ Sune MCP ↔ AI Agent` và nhanh cảnh bấm **`Cho phép đọc và đề nghị`** (OAuth2 PKCE). | `00:10` **Sune — Cổng MCP có kiểm soát cho Minecraft**<br>`00:14` **Không cần mở port · Xác thực OAuth2 + PKCE** | Tài nguyên `sune-preview/assets/` + **Clip quay thật #2** (bấm cấp quyền OAuth) |
| **03. Tác động 3D #1: Đổi Đêm Bão thành Bình Minh** | `00:17 – 00:32` *(15s)* | Ngay trong game, bạn gõ: `!ai troi mua bao toi qua, doi sang binh minh nang dep`. Màn hình chia 70/30: Bên trái bạn vẫn đang đứng dưới mưa (chứng minh AI chưa tự ý chạy!), bên phải Sune Web nổi thẻ **Chờ duyệt**. Bạn bấm **`Duyệt`** → Bầu trời 3D hửng sáng **Bình minh**, mưa tạnh, pháo hoa nổ kèm Title vàng **`☀ BÌNH MINH ĐÃ LÊN`**! | `00:18` **Gõ yêu cầu `!ai` ngay lúc đang chơi**<br>`00:24` **AI đề xuất — Thế giới chờ bạn bấm Duyệt**<br>`00:28` **Bình minh bừng sáng ngay trước mắt!** | **Clip quay thật #3** (Gõ `!ai` đổi bình minh → bấm Duyệt trên Sune → bầu trời trong game hửng nắng + pháo hoa) |
| **04. Tác động 3D #2: Quản gia NPC chạy tới tặng đồ & dựng trại** | `00:32 – 00:48` *(16s)* | Bạn gõ `!ai linh oi chay lai tiep te va dung lua trai quanh minh` → bấm **Duyệt** trên Sune → Cận cảnh 3D cực đẹp: **`Linh_Builder` chạy thẳng tới trước mặt bạn, cầm Kiếm Kim Cương, Khiên, Táo Vàng ném vào tay bạn**, đồng thời dựng ngay **Lửa trại ấm áp + Đèn lồng + Bàn chế tạo** sát cạnh bạn! | `00:33` **Điều phối NPC Quản gia tương tác vật lý**<br>`00:40` **Ném trang bị tận tay & dựng trạm lửa trại 3D** | **Clip quay thật #4** (Bấm F5 hoặc góc nhìn thứ nhất đón `Linh_Builder` chạy tới ném đồ & dựng lửa trại) |
| **05. Tác động 3D #3: Sự kiện Đấu trường & Dọn dẹp hồi phục** | `00:48 – 01:03` *(15s)* | Bạn gọi `!ai mo su kien thu thach` → Duyệt → **4 cột Đèn Linh Hồn xanh**, **4 Quái phát sáng** và **Iron Golem hộ vệ** xuất hiện, bạn vung kiếm chiến đấu vài giây cùng Golem! Ngay sau đó cắt nhanh sang lệnh `!ai don quai va hoi phuc` → Duyệt → Quái tan biến trong hạt ánh sáng Totem, hồi đầy máu & nhận **3 Kim Cương**! | `00:49` **Tạo Sự kiện Thử thách Sinh tồn có kiểm soát**<br>`00:57` **1 lệnh dọn sạch chiến trường & hồi phục 100%** | **Clip quay thật #5** (Cảnh chiến đấu cùng Iron Golem + cảnh quái tan biến & nhận Kim cương) |
| **06. Chốt hạ Bảo mật: Thu hồi quyền 1 chạm (`401`)** | `01:03 – 01:13` *(10s)* | Trên Sune Web, bạn bấm nút **`Thu hồi (Revoke)`** ở mục *Quyền của Agent*. Quay vào game bạn gõ `!ai mo thu thach` → Cả cửa sổ Agent lẫn thông báo của `Linh_Builder` trong game báo ngay **`✖ BỊ CHẶN TỨC THÌ (401 Unauthorized)`** — thế giới hoàn toàn an toàn, không cần tắt server! | `01:04` **Thu hồi quyền AI bất cứ lúc nào**<br>`01:08` **Chặn tức thì (401) ngay từ lớp điều khiển Sune** | **Clip quay thật #6** (Bấm *Thu hồi* trên Sune → gõ `!ai` trong game bị chặn 401 ngay) |
| **07. End Card** | `01:13 – 01:20` *(7s)* | Kết trên nền Navy Sune (`#102B41`), logo Sune + BMO nhảy + dòng slogan cuộc thi. | `01:13` **Thế giới của bạn. Giới hạn do bạn chọn.**<br>`01:16` **Sune — Scoped MCP Control Layer for Minecraft** | Tài nguyên gốc `sune-preview/assets/` |

---

## Phần 3: Checklist quay màn hình thực tế cực gọn trên Windows (OBS / `1920×1080`)

Mẹo quay hình đẹp nhất trong Minecraft:
- Mở cửa sổ **Minecraft** chiếm ~2/3 bên trái màn hình (hoặc toàn màn hình rồi xếp cửa sổ trình duyệt Sune mục **Quyền truy cập** gọn ở góc phải để thấy khoảnh khắc bấm **Duyệt** và thế giới 3D biến đổi trên cùng một khung hình!).
- Nhấn phím **`F5`** trong Minecraft ở cảnh `Linh_Builder` chạy lại ném đồ & dựng lửa trại để người xem thấy rõ cả nhân vật của bạn lẫn Quản gia NPC trong cùng khung hình!

Danh sách 5–6 đoạn clip ngắn cần quay (mỗi đoạn 8–15 giây, không cần thu giọng nói):
1. **`clip-01-oauth.mp4`:** Bấm **`Cho phép đọc và đề nghị`** trên màn hình OAuth Tiếng Việt của Sune.
2. **`clip-02-storm-to-dawn.mp4`:** Đứng trong cảnh mưa bão (`!scene storm`), gõ `!ai troi mua bao toi qua, doi sang binh minh nang dep` → bấm **Duyệt** trên Sune → bầu trời hửng nắng bình minh + Title vàng + pháo hoa.
3. **`clip-03-npc-camp.mp4`:** Gõ `!ai linh oi chay lai tiep te va dung lua trai quanh minh` → bấm **Duyệt** → nhấn `F5` quay cảnh `Linh_Builder` chạy lại ném Kiếm Kim Cương, Khiên, Táo Vàng vào người bạn và dựng lửa trại sáng rực bên cạnh.
4. **`clip-04-challenge-and-cleanup.mp4`:** Gõ `!ai mo su kien thu thach` → Duyệt → cảnh 4 cột đèn xanh, quái viền sáng & Iron Golem hất tung quái cùng bạn → gõ `!ai don quai va hoi phuc` → Duyệt → quái biến mất, hạt Totem & pháo hoa nổ + nhận 3 Kim cương.
5. **`clip-05-revoke-401.mp4`:** Bấm **`Thu hồi`** trên Sune Web → vào game gõ `!ai mo thu thach` → hiện ngay thông báo bị chặn **`401 Unauthorized`** cả trên Terminal Agent lẫn trong khung chat game.
