# Kịch bản Trailer Sune MCP — "1/20 Online" (Sora & Shiro — Dual-Layer Edition)

- **Định dạng đầu ra:** MP4 (H.264), **1920×1080 (Full HD 16:9)**, **30 fps**
- **Thời lượng mục tiêu:** **~70 giây** (nhịp bùng nổ, hợp Discord / mạng xã hội / cuộc thi)
- **Âm thanh:** **Voice AI Tiếng Nhật** + **Phụ đề / Khung thoại Tiếng Việt** (dùng bộ font WOFF2 Tiếng Việt của Sune: `M PLUS Rounded 1c`, `Chakra Petch`, `Geist Mono`) + SFX Minecraft thật + tiếng bíp thoại RPG + nhạc nền Sune (`sune-preview/assets/music/`)
- **Kiến trúc hình ảnh 2 lớp (Dual-Layer Art-Shift):**
  - **Trong game Minecraft 3D (`In-Game`):** Dùng **hộp thoại đen viền trắng kiểu Deltarune** ở đáy màn hình kèm **chân dung Pixel Art chuẩn lưới `48×48`** (phóng nguyên lần `Nearest-Neighbor`, có màu khóa cứng 6 mã Hex, nhấp nháy miệng 2 frame theo nhịp nói). Player thoại dạng `* ...` không avatar giống Kris để giữ trọn cảm giác nhập vai và không che cảnh 3D.
  - **Ngoài game (`Out-of-Game` — Sune Control Plane, Sơ đồ MCP, cú đập Khiên `CHỜ DUYỆT`, Twist `401`, End Card):** Cắt giật **Art-Shift** bung toàn bộ **nhân vật 2D vẽ tay phong cách OffScript × `StyleThamKhao` × OMORI** (Master Outfit + 18 ô biểu cảm) tạo cú nhấn thị giác cực mạnh!

---

## 1. Style Bible & Kho Tài Nguyên Nhân Vật (`trailer-assets/`)

### A. Lớp 1 — Ngoài game (`Out-of-Game`: OffScript × StyleThamKhao × OMORI)

| Nhân vật | Master Outfit | Bảng 9 biểu cảm (3×3) | Skin Minecraft `64×64` (Slim 3px) |
| :--- | :--- | :--- | :--- |
| **Sora** *(Hồng Dâu Phấn `#FDA4AF`)* | [`sora_master_outfit.jpg`](trailer-assets/sora/sora_master_outfit.jpg) | [`sora_emotion_chart.jpg`](trailer-assets/sora/sora_emotion_chart.jpg) | [`sora_minecraft_skin_64x64.png`](trailer-assets/sora/sora_minecraft_skin_64x64.png) |
| **Shiro** *(Xanh Tím Periwinkle `#93A8FF`)* | [`shiro_master_outfit.jpg`](trailer-assets/shiro/shiro_master_outfit.jpg) | [`shiro_emotion_chart.jpg`](trailer-assets/shiro/shiro_emotion_chart.jpg) | [`shiro_minecraft_skin_64x64.png`](trailer-assets/shiro/shiro_minecraft_skin_64x64.png) |

- **18 file PNG vuông đã cắt sẵn:**
  - `trailer-assets/sora/`: `sora_neutral.png` · `sora_happy.png` · `sora_ecstatic.png` · `sora_manic.png` · `sora_sad.png` · `sora_panic.png` · `sora_angry.png` · `sora_blocked.png` · `sora_revoked.png`
  - `trailer-assets/shiro/`: `shiro_neutral.png` · `shiro_happy.png` · `shiro_smug.png` · `shiro_tired.png` · `shiro_sad.png` · `shiro_depressed.png` · `shiro_annoyed.png` · `shiro_enraged.png` · `shiro_serious.png`

### B. Lớp 2 — Trong game Minecraft 3D (`In-Game`: Deltarune Box + Pixel Art `48×48`)

- **Bảng xem trước:** [`deltarune_pixel_preview.png`](trailer-assets/deltarune-pixel/deltarune_pixel_preview.png)
- **Khung hộp thoại trong suốt `1920×1080` đặt đè trực tiếp lên cảnh quay game:** [`deltarune_box_overlay_1920x1080.png`](trailer-assets/deltarune-pixel/deltarune_box_overlay_1920x1080.png)
- **Bộ 16 sprite pixel nói 2 frame (`_idle` ↔ `_talk`, 0% mixel, 0% AI slop):**
  - **Bản dựng sẵn `384×384` (phóng `×8` `Nearest-Neighbor`):**
    - `trailer-assets/deltarune-pixel/sora/`: `sora_px_neutral(.png / _talk.png)` · `sora_px_happy(.png / _talk.png)` · `sora_px_manic(.png / _talk.png)` · `sora_px_panic(.png / _talk.png)`
    - `trailer-assets/deltarune-pixel/shiro/`: `shiro_px_neutral(.png / _talk.png)` · `shiro_px_tired(.png / _talk.png)` · `shiro_px_happy(.png / _talk.png)` · `shiro_px_smug(.png / _talk.png)`
  - **Bản gốc chuẩn lưới `48×48` (để chỉnh tay bằng Aseprite/Piskel nếu cần):** `trailer-assets/deltarune-pixel/native_48x48/`

### 5 Luật cứng giữ đồng bộ tuyệt đối (0% AI Slop)
1. **Lớp OffScript (Ngoài game):** Tóc khối phồng nét mực đứt quãng tô màu phẳng + vệt sáng trắng rời; mắt mí nặng sắc sảo (đỏ berry / xanh chàm) giữ nguyên qua cả 18 ô; lông mày oval trắng rỗng nổi trên mái; **không mũi, không kính**; trang phục đen–trắng tối giản (**Sora** áo 2 dây trắng, **Shiro** sơ mi đồng phục trắng + váy đen xếp ly vẽ nếp trắng).
2. **Lớp Deltarune Pixel (Trong game):** Vẽ thủ công từng điểm ảnh trên **lưới thật `48×48`** với tóc mượt gọn (bỏ răng cưa tóc xù), khóa tối đa 6 màu Hex/nhân vật, phóng nguyên lần `Nearest-Neighbor` để tuyệt đối không xuất hiện mixel hay viền mờ.
3. **Animation tiết kiệm công nhưng siêu sống động:** Lớp Pixel dùng lặp **2 frame đóng/mở miệng** theo nhịp tiếng bíp; lớp OffScript dùng hiệu ứng rung nét nhẹ (**boiling line 6–8 fps**) hoặc bật scale nhẹ theo nhịp voice.

---

## 2. Video Direction Spec (Đã chốt)

### A. Đường cong nhịp độ 4 chặng (4-Phase Pacing Curve)
Không nén dồn dập 100% từ đầu đến cuối như REWIND; trailer đi theo đường cong **Chậm → Bùng nổ kiểu REWIND → Thở/Cảm xúc → Chốt gắt `401`** để câu chuyện cô đơn `1/20` → ấm áp `3/20` có sức nặng:

| Chặng | Mốc thời gian | Tốc độ cắt cảnh | Kỹ thuật đạo diễn & SFX chủ đạo |
| :--- | :--- | :--- | :--- |
| **1. Hook Cô đơn** | `00:00 – 00:07` | Chậm (`3.5–5s/shot`) | Mưa bão + thoại trống trải. Khi bấm **Tab** → **Whip-Zoom cực gắt** vào `1/20` + **cắt tiếng hoàn toàn 0.5 giây** tạo khoảng hẫng. |
| **2. Bùng nổ kiểu REWIND** | `00:07 – 00:36` | Rất nhanh (`1.0–2.5s/shot`) | 2 bot ùa tới → nhạc drop → End Portal Logo Slam → Sơ đồ MCP Washi Light bắn 3 badge pop-in → Split-screen Read xanh → Sora gõ `/stop` bị **Freeze Frame 0.3s + Camera Shake + Đóng dấu Torii Hanko `却下`**. |
| **3. Thở & Cao trào ấm áp** | `00:36 – 00:57` | Vừa (`2.5–3s`) → Montage (`1.8s×3`) → Chậm (`5s`) | Đóng dấu `承認` → bầu trời 3D bừng sáng bình minh (để trọn 2.5–3s cho người xem ngắm) → Montage 3 nhịp đấu trường/Totem/`save_world` ăn khớp beat → giữ trọn **5 giây** cảnh lửa trại & Tab `3/20`. |
| **4. Twist `401` & End Card** | `00:57 – 01:10` | Cắt giật (`Hard-Cut`) → Dịu nhẹ | Sora lén thả TNT → **cắt nhạc đột ngột 0.4s** đúng tiếng ***BÍP! `401`*** + đóng dấu **`401 剥奪`** → chuyển êm về End Card Obsidian Dark + câu kết nhẹ của Shiro. |

### B. Bảng màu toàn cục (Global Video Color Set — lấy chuẩn từ [`sune-preview/flat-ui.css`](../../sune-preview/flat-ui.css))
Chủ đạo **Obsidian Dark** xuyên suốt các cảnh UI, Logo, Split-screen & End Card, kết hợp **cú chuyển tương phản sang Washi Light** đúng 6–8 giây ở Hồi 2 (Sơ đồ MCP *Bring Your Own AI*) để tạo cảm giác sạch sẽ, kỹ thuật và đậm bản sắc *Kitsune Sanctuary × Voxel Command Deck*:

| Vai trò trong Video | Theme / Mã Hex | Mục đích sử dụng |
| :--- | :--- | :--- |
| **Nền chính (Obsidian Dark)** | `#0A131F` (bg) · `#122030` (surface) · `#24394D` (border) | Logo Slam, Split-screen Hồi 3, cú vỡ `BLOCKED` / `401`, End Card. |
| **Nền tương phản Hồi 2 (Washi Light)** | `#F5F4F0` (bg) · `#FFFFFF` (surface) · `#13202D` (ink) · `#0E7490` (action) | Độc quyền cho **6–8 giây sơ đồ MCP "Bring Your Own AI"** (`00:14–00:22`), tạo nhịp sáng-tối cực bắt mắt. |
| **Chữ & điểm nhấn hệ thống (Dark)** | `#F0F6FC` (ink) · `#A4BACB` (muted) · `#7AE7FF` (Ice Cyan) | Tiêu đề, đường nối MCP, viền khung focus UI Sune. |
| **Màu trạng thái (Semantic)** | `#4ADE80` (Online/Read ✓) · `#F5C369` (Chờ duyệt/Bình minh) · `#FF8E9B` (Error/401) | Badge trạng thái, từ khóa nổi bật trong phụ đề/khung thoại Deltarune (`50 con Creeper`, `401`, `BÌNH MINH`, `3/20`). |
| **Dấu mộc đỏ Torii Hanko** | `#B83623` (trên Washi) · `#F27B68` (trên Obsidian) | Chỉ dùng duy nhất cho hiệu ứng đóng dấu phê duyệt/chặn/thu hồi (`.hanko-seal`). |
| **Màu đại diện 2 nhân vật** | **Sora:** `#FDA4AF` (Hồng Dâu Phấn) · **Shiro:** `#93A8FF` (Xanh Tím Periwinkle) | Viền tên nhân vật, màu bíp/nhấn thoại, giữ đồng bộ tuyệt đối với bộ sprite OffScript & Pixel `48×48`. |

### C. Motif đóng dấu Nhật Bản — Torii Hanko Stamp (`.hanko-seal`)
Dùng đúng ngôn ngữ thiết kế `.hanko-seal` của Sune (viền đỏ son sắc cạnh, bo góc `5px`, góc nghiêng `-6°` đến `-10°`, hiệu ứng **Scale `2.2 → 1.0` trong 4 frame + rung nhẹ 2 frame + SFX cộp mộc**):
1. **Hồi 3 (`00:27–00:36` — Reject):** **`却下 · TỪ CHỐI`** (đóng sầm vào thẻ `/stop` & 50 Creeper khi Sora bị chặn).
2. **Hồi 3 (`00:36–00:46` — Approve):** **`承認 · ĐÃ DUYỆT`** (đóng gọn khi Player bấm Duyệt mở bình minh + lửa trại).
3. **Hồi 4 (`00:46–00:52` — Save):** Con dấu nhỏ **`承認 ✓`** đóng cạnh thẻ `save_world` trong Audit Log.
4. **Hồi 5 (`00:57–01:03` — Revoke):** **`401 剥奪 · THU HỒI`** (đóng chéo màn hình ngay cú cắt nhạc `0.4s` khi Sora đang lén đặt TNT).

### D. Định hướng nhạc nền & Âm thanh (dùng sẵn kho [`sune-preview/assets/music/`](../../sune-preview/assets/music/))
- **Hồi 1 (`00:00–00:07`):** Không nhạc (chỉ SFX mưa rơi, sấm xa, phím Tab + 0.5s im lặng tuyệt đối).
- **Hồi 2–4 (`00:07–00:52`):** Drop vào đoạn cao trào giàu năng lượng từ `1.-Mad-Trick.mp3` (hoặc chuyển sang `Snow Globe.mp3` ở đoạn bình minh/lửa trại để đổi sắc thái ấm áp).
- **Hồi 5 (`00:57–01:10`):** Ngắt nhạc tức thì (`0.4s` silence) ngay cú ***BÍP! `401`***, rồi fade-in đoạn piano/lofi dịu nhẹ (`5.-Someday.mp3` hoặc `Snow Globe.mp3`) cho End Card.

---

## 3. Kịch bản chi tiết từng giây (~70 giây — 5 Hồi, phân rõ 2 Lớp hình ảnh)

| Hồi & Thời gian | Lớp hình ảnh | Hình ảnh (Minecraft 3D + UI Sune) | File Asset nhân vật sử dụng | Thoại Tiếng Nhật (JP & Romaji) | Phụ đề Tiếng Việt & SFX |
| :--- | :---: | :--- | :--- | :--- | :--- |
| **Hồi 1: Cô đơn `1/20` & Cú chạy tới**<br>`00:00 – 00:05` | **In-Game**<br>*(Deltarune Box)* | Quay thật Minecraft: Đêm mưa bão tối, Player đứng một mình trước nhà gỗ nhỏ. | `deltarune_box_overlay_1920x1080.png`<br>*(Không avatar — chuẩn Kris)* | **Player:** せっかくサーバー立てたのに…今日も誰もいないのか。<br>*(Sekkaku saabaa tateta noni... kyou mo dare mo inai no ka.)* | `* Cất công mở server riêng… mà hôm nay cũng chẳng có ai.`<br>*(SFX: Mưa rơi + sấm xa + tiếng thở dài)* |
| `00:05 – 00:07` | **In-Game** | Player bấm **Tab** → Camera **Whip-Zoom cực gắt** vào bảng danh sách chỉ có đúng **`1/20`** + cắt tiếng `0.5s`. | *(Ẩn hộp thoại để trọn khung Tab `1/20`)* | *(Im lặng 1.8 giây)* | *(SFX: Phím Tab "tách!" + 0.5s silence tuyệt đối)* |
| `00:07 – 00:11` | **In-Game**<br>*(Deltarune Box)* | Chat nhảy `Sora joined`, `Shiro joined`. Từ màn mưa, **2 AI player (skin Sora & Shiro)** chạy ùa lại vẫy tay! | **Sora:** `sora_px_happy` ↔ `_talk`<br>**Shiro:** `shiro_px_tired` ↔ `_talk` | **Sora:** やっほー！一緒に遊ぶ人、足りてないって聞いたよ！ さあ、ゲーム始めよっか！<br>*(Yahhoo! Issho ni asobu hito, taritenai tte kiita yo! Saa, geemu hajimeyokka!)*<br>**Shiro:** …ソラ、うるさい。今つながったばかり。<br>*(...Sora, urusai. Ima tsunagatta bakari.)* | **Sora:** `* Yahho~! Nghe bảo đang thiếu người chơi chung hả! Vào game thôi nào!`<br>**Shiro:** `* …Sora, ồn quá. Tụi mình mới kết nối vào thôi.`<br>*(SFX: Tiếng join game + bíp thoại + nhạc Sune drop)* |
| **Hồi 2: End Portal & Zero-Trust MCP**<br>`00:11 – 00:14` | **Art-Shift**<br>*(Logo Slam)* | Hiệu ứng **End Portal 12 khối** của Sune hút vào giữa màn hình → **LOGO SLAM: `SUNE`** trên nền **Obsidian Dark `#0A131F`** + nhấn Ice Cyan `#7AE7FF`. | *(Toàn màn hình Logo + Tagline)* | *(Không thoại — dành trọn 3 giây cho nhạc drop)* | **Text:** `SUNE — Đưa AI vào Minecraft. Quyền quyết định vẫn thuộc về bạn.`<br>*(SFX: End Portal whoosh + bass drop)* |
| `00:14 – 00:22` | **Out-of-Game**<br>*(OffScript · Washi Light)* | Chuyển sáng **Washi Light `#F5F4F0`**: Sơ đồ **Bring Your Own AI** (thẻ **Antigravity · Claude · ChatGPT · Gemini · Ollama** nối vào `/mcp/<UUID>` → **Outbound Connector** → Server nội bộ). Bật 3 badge: **`0 mở port`** · **`0 lộ RCON`** · **`0 cài Mod`**. | `shiro_master_outfit.jpg` hoặc khung `shiro_neutral.png` → `shiro_smug.png` | **Shiro:** 好きなAIをMCPでつなぐだけ。ポート開放なし。RCONのパスワードも、外には出ない。<br>*(Suki na AI o MCP de tsunagu dake. Pooto kaihou nashi. RCON no pasuwaado mo, soto ni wa denai.)* | *Cắm AI bất kỳ qua MCP. Không mở port. Mật khẩu RCON cũng không bao giờ rời khỏi máy cậu.*<br>*(SFX: 3 tiếng pop nhẹ theo 3 badge)* |
| **Hồi 3: Đọc tự do — Ghi phải duyệt!**<br>`00:22 – 00:27` | **Out-of-Game**<br>*(OffScript + UI Dark)* | Quay về **Obsidian Dark `#0A131F`**, chia đôi màn hình: trái là Minecraft mưa bão, phải là **Sune Dashboard** chạy 3 tool đọc (`get_server_status` 19.9 TPS ✓, `get_online_players` ✓, `read_console_logs` ✓). | `shiro_neutral.png` → `shiro_tired.png` | **Shiro:** TPS 19.9。天気は嵐。オーナー、ぼっち確定。<br>*(TPS juukyuu-ten-kyuu. Tenki wa arashi. Oonaa, bocchi kakutei.)* | *TPS 19.9. Trời đang bão. Chủ nhà xác nhận đang cô đơn.*<br>*(SFX: Tiếng gõ log nhẹ)* |
| `00:27 – 00:36` | **In-Game → VỠ SANG Out-of-Game!** | Câu đầu Sora rủ rê trong game bằng **Deltarune Box** → ngay cú **RẦM!** (`Freeze Frame 0.3s + Camera Shake`) đóng dấu đỏ **Torii Hanko `却下 · TỪ CHỐI`** lên thẻ `run_command` ❌, cắt giật phóng to khung **OffScript** cùng Sune Dashboard bấm **`Từ chối`**! | • Trong game: `sora_px_manic` ↔ `_talk`<br>• Cú **RẦM!** vỡ sang OffScript: `sora_blocked.png` → `sora_sad.png` + `shiro_annoyed.png` → `shiro_smug.png` | **Sora:** えへへ、任せて！クリーパー50体と `/stop` でサプライズにしよーっと—<br>*(Ehehe, makasete! Kuriipaa gojuttai to `/stop` de sapuraizu ni shiyoo tto—)*<br>**Sora:** あれれー！？ なんで押せないのー！？<br>*(Areree!? Nande osenai noo!?)*<br>**Shiro:** 読み取りは自由。でも書き込みは、オーナーの承認が必要。<br>*(Yomitori wa jiyuu. Demo kakikomi wa, oonaa no shounin ga hitsuyou.)* | **Sora:** `* Ehehe, để mình lo! Thả 50 con Creeper với /stop tạo bất ngờ nha—`<br>*(SFX: RẦM! Đóng mộc Hanko + còi chặn)*<br>**Sora:** *Ơ kìa?! Sao bấm hoài không được vậy nè?!*<br>**Shiro:** *Đọc thì tự do. Nhưng ghi thì phải có chủ nhà duyệt.* |
| `00:36 – 00:46` | **In-Game**<br>*(Deltarune Box)* | Player gõ chat `!ai doi sang binh minh nang dep & dung lua trai` → Sune bấm **`Duyệt`** + đóng dấu **Torii Hanko `承認 · ĐÃ DUYỆT`** → Mưa tạnh, bầu trời 3D bừng sáng **Bình minh** (giữ 2.5–3s), pháo hoa + chữ vàng **`☀ BÌNH MINH ĐÃ LÊN`**; góc `F5` Sora & Shiro chạy tới dựng lửa trại, ném Kiếm Kim Cương + Táo Vàng! | **Sora:** `sora_px_happy` ↔ `_talk`<br>**Shiro:** `shiro_px_happy` ↔ `_talk` | **Sora:** わぁっ、承認された！やったー！朝だー！<br>*(Waa, shounin sareta! Yattaa! Asa daa!)*<br>**Shiro:** 朝焼け、きれい…。<br>*(Asayake, kirei...)* | **Sora:** `* Oa, được duyệt rồi! Tuyệt vời! Trời sáng rồi kìa!`<br>**Shiro:** `* Bình minh… đẹp thật.`<br>*(SFX: Cộp mộc Duyệt "ting!" + pháo hoa + nhạc bừng sáng)* |
| **Hồi 4: Thực chiến & Kết cấu đối xứng `3/20`**<br>`00:46 – 00:52` | **In-Game**<br>*(Deltarune Box)* | Montage 3 nhịp (`1.8s × 3`) cắt theo beat nhạc:<br>1. Đấu trường mini 4 cột đèn xanh + Iron Golem sát cánh.<br>2. Quái biến mất trong hạt Totem, rơi thưởng Kim Cương.<br>3. Thẻ **`save_world` → Đã duyệt ✓** (dấu nhỏ `承認 ✓`) + **Audit Log**. | **Sora:** `sora_px_happy` ↔ `_talk`<br>**Shiro:** `shiro_px_neutral` → `shiro_px_happy` | **Sora:** ねえねえ、今の連携すごかったよね！<br>*(Nee nee, ima no renkei sugokatta yo ne!)*<br>**Shiro:** ワールド保存、完了。ログも全部記録済み。<br>*(Waarudo hozon, kanryou. Rogu mo zenbu kirokuzumi.)* | **Sora:** `* Nè nè, nãy phối hợp đỉnh ghê luôn á!`<br>**Shiro:** `* Lưu world xong. Nhật ký đã ghi đầy đủ.`<br>*(SFX: Chiến đấu gọn + nhặt XP + tiếng tích xanh)* |
| `00:52 – 00:57` | **In-Game**<br>*(Deltarune Box)* | Cảnh ấm áp giữ nhịp chậm (`5s`) ngồi quanh lửa trại bình minh. Player bấm **Tab** lần nữa → zoom gọn vào bảng danh sách giờ đã là **`3/20`** (Player + Sora + Shiro). | `deltarune_box_overlay_1920x1080.png`<br>*(Không avatar — đối xứng Hồi 1)* | **Player:** …もう、ひとりじゃないな。<br>*(...Mou, hitori ja nai na.)* | `* …Giờ thì hết một mình rồi.`<br>*(SFX: Tiếng lửa trại tí tách + bấm Tab nhẹ)* |
| **Hồi 5: Twist `401` & End Card**<br>`00:57 – 01:03` | **In-Game → CẮT GIẬT Out-of-Game!** | Sora lén thả TNT bên lửa trại bằng **Deltarune Box** → chuột Player bình tĩnh bấm **`Thu hồi (Revoke)`** trên Sune Web → **cắt nhạc 0.4s** + **BÍP `401 UNAUTHORIZED`!** + đóng dấu đỏ **Torii Hanko `401 剥奪`** cắt giật sang khung **OffScript** hóa đá trong khi server vẫn chạy mượt! | • Trong game: `sora_px_manic` ↔ `_talk`<br>• Cú **BÍP `401`!** sang OffScript: `sora_revoked.png` + `shiro_serious.png` → `shiro_smug.png` | **Sora:** えへへ…今なら巨大TNTもバレないよねっ—<br>*(Ehehe... ima nara kyodai TNT mo barenai yo ne—)*<br>**Shiro:** 401。ワンクリックで権限剥奪。サーバーは止まらない。<br>*(Yon-maru-ichi. Wan kurikku de kengen hakudatsu. Saabaa wa tomaranai.)* | **Sora:** `* Ehehe… giờ lén thả cục TNT siêu to chắc không bị phát hiện đâu ha—`<br>*(SFX: Click chuột + cắt nhạc + "BÍP!" + đóng mộc `401 剥奪`)*<br>**Shiro:** *401. Thu hồi quyền 1 chạm. Server vẫn chạy mượt.* |
| `01:03 – 01:10` | **Out-of-Game**<br>*(OffScript End Card)* | Thu về nền **Obsidian Dark `#0A131F`**, Logo **`SUNE`**, URL `sune-web.pages.dev`, BMO nhảy nhỏ góc dưới. | `sora_panic.png` hoặc `sora_revoked.png` (trái) + `shiro_happy.png` (phải) | **Shiro:** ねえ…一緒に、遊ぼ？<br>*(Nee... issho ni, asobo?)* | *Này… chơi chung nhé?*<br>**Text:** `Thế giới của bạn. Ranh giới do bạn định đoạt.` |

---

## 4. Checklist sản xuất & Phân chia công việc

### A. Phần của bạn: Chỉ cần quay **5 Clip Minecraft 3D thuần** (`1920×1080`, 30/60fps, Full-Screen — không cần quay Web Sune)
*(Xem mẹo cài đặt quay & lệnh demo tại [`USER_AND_INGAME_GUIDE_VI.md`](USER_AND_INGAME_GUIDE_VI.md); ưu tiên tắt chữ thừa, để GUI Scale 3, giữ góc nhìn thoáng nửa dưới màn hình cho khung Deltarune.)*

1. **`mc-01-rain-tab-1.mp4` (~8–10s):** Chạy `!scene storm`, đứng một mình trước nhà gỗ dưới mưa bão 4–5 giây, sau đó giữ phím **Tab** rõ ràng 2.5–3 giây (hiển thị đúng `1/20` online).
2. **`mc-02-ai-join-run.mp4` (~8–10s):** Vẫn dưới mưa bão, cho 2 tài khoản/bot mang tên và skin `Sora` & `Shiro` (dùng 2 file `64×64` trong `trailer-assets/`) join game (`Sora joined`, `Shiro joined`), chạy từ xa lại gần vẫy tay/nhảy nhẹ trước mặt bạn.
3. **`mc-03-dawn-fireworks-camp.mp4` (~12–15s):** Gõ `!ai troi mua bao toi qua, doi sang binh minh nang dep giup minh` và `!ai linh oi chay lai tiep te do va dung lua trai quanh minh` (hoặc gộp 1 cảnh sau khi duyệt) → mưa tạnh, bầu trời bừng sáng bình minh, pháo hoa + tiêu đề vàng, góc `F5` thấy Sora & Shiro chạy tới dựng lửa trại và ném Kiếm Kim Cương + Táo Vàng.
4. **`mc-04-arena-totem-montage.mp4` (~10–12s):** Quay 2 pha chiến đấu gọn cho Montage:
   - Mở sự kiện đấu trường mini 4 cột đèn xanh + Iron Golem sát cánh (`!ai mo su kien thu thach chien dau quanh minh`).
   - Kết thúc thử thách, quái nổ hạt Totem và rơi thưởng Kim Cương (`!ai ket thuc thu thach, don quai va hoi phuc cho minh`).
5. **`mc-05-campfire-tab-3.mp4` (~12–15s):** Đứng/ngồi thư giãn cùng Sora & Shiro quanh lửa trại bình minh (~5s) → bấm giữ **Tab** 2.5 giây hiện rõ **`3/20`** → đoạn cuối cho Sora cầm khối TNT lén bước lại gần lửa trại (để làm cảnh chuyển sang cú twist `401`).

### B. Phần Agent tự xử lý 100% (từ mã nguồn local [`sune-preview/`](../../sune-preview/))
- **Toàn bộ footage giao diện Sune Web:** Tự dựng/quay mượt ở chuẩn `1920×1080` bằng mã nguồn thật của `sune-preview/` (Landing/End Portal Logo Slam, Sơ đồ MCP Washi Light, Dashboard Read xanh 3 tool, thẻ `Chờ phê duyệt` bấm `Từ chối` & `Duyệt`, Audit Log `save_world`, nút `Thu hồi` bật `401 Unauthorized`, End Card).
- **Toàn bộ lớp đồ họa & hậu kỳ:** Đóng dấu **Torii Hanko** (`.hanko-seal`), hộp thoại **Deltarune Pixel 2-frame** (lớp In-Game), hiệu ứng rung nét **OffScript** (lớp Out-of-Game), Whip-Zoom Tab `1/20` & `3/20`, phụ đề font WOFF2 Tiếng Việt, đồng bộ nhạc nền và SFX.

### C. Gợi ý Voice AI Tiếng Nhật & Tiếng bíp Deltarune
- **Player (Nam trẻ, trầm nhẹ ở đầu → ấm áp ở cuối):** VOICEVOX (*Aoyama Ryusei* nhẹ) hoặc Fish Audio / ElevenLabs giọng nam anime chill.
- **Sora (Nữ, tông cao, nhanh, líu lo, hơi ngố):** VOICEVOX (*Kasukabe Tsumugi / Shikoku Metan*) hoặc Fish Audio giọng *genki girl*.
- **Shiro (Nữ, tông thấp-trung, chậm, đều đều, điềm tĩnh):** VOICEVOX (*Meimei Himari / WhiteCUL / Amehare Hau*) hoặc Fish Audio giọng *kuudere / whispery calm girl*.
- **Mẹo âm thanh khi chuyển 2 lớp:** Ở các cảnh **In-Game (Deltarune Box)**, lót thêm tiếng bíp chữ gõ cực nhỏ (volume khoảng `-18dB`) dưới voice Nhật để ra đúng chất game RPG; khi **vỡ sang Out-of-Game (OffScript)** thì ngắt tiếng bíp và thả SFX đập khiên / cộp mộc Hanko / nhạc drop cực sạch!

