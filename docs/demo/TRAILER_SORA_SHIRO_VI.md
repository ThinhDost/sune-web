# Kịch bản Trailer Sune MCP — "1/20 Online" (Sora & Shiro Edition)

- **Định dạng đầu ra:** MP4 (H.264), **1920×1080 (Full HD 16:9)**, **30 fps**
- **Thời lượng mục tiêu:** **~70 giây** (nhịp bùng nổ, hợp Discord / mạng xã hội / cuộc thi)
- **Âm thanh:** **Voice AI Tiếng Nhật** + **Phụ đề / Khung thoại Tiếng Việt** (dùng bộ font WOFF2 Tiếng Việt của Sune: `M PLUS Rounded 1c`, `Chakra Petch`, `Geist Mono`) + SFX Minecraft thật + nhạc nền Sune (`sune-preview/assets/music/`)
- **Ý tưởng cốt lõi:** Khởi đầu bằng nỗi cô đơn đặc sản Minecraft (*trời mưa đêm + zoom phím Tab `1/20 Online`*) → 2 AI Player đối lập tính cách (**Sora** tăng động ngố tàu × **Shiro** điềm tĩnh thông minh) chạy lại → mở ra **Sune Zero-Trust MCP Control Plane** (*cắm AI bất kỳ, không mở port, không lộ mật khẩu RCON, đọc tự do, ghi phải chờ chủ duyệt, thu hồi quyền 1 chạm `401` không tắt server*).

---

## 1. Style Bible — Bộ luật Art Style "OffScript × StyleThamKhao × OMORI"

Tất cả asset đồ họa nhân vật đã được chuẩn hóa và lưu sẵn tại [`trailer-assets/`](trailer-assets/):

| Nhân vật | Master Outfit | Bảng 9 biểu cảm (3×3) | Skin Minecraft `64×64` (Slim 3px) |
| :--- | :--- | :--- | :--- |
| **Sora** *(Hồng Dâu Phấn `#FDA4AF`)* | [`sora_master_outfit.jpg`](trailer-assets/sora/sora_master_outfit.jpg) | [`sora_emotion_chart.jpg`](trailer-assets/sora/sora_emotion_chart.jpg) | [`sora_minecraft_skin_64x64.png`](trailer-assets/sora/sora_minecraft_skin_64x64.png) |
| **Shiro** *(Xanh Tím Periwinkle `#93A8FF`)* | [`shiro_master_outfit.jpg`](trailer-assets/shiro/shiro_master_outfit.jpg) | [`shiro_emotion_chart.jpg`](trailer-assets/shiro/shiro_emotion_chart.jpg) | [`shiro_minecraft_skin_64x64.png`](trailer-assets/shiro/shiro_minecraft_skin_64x64.png) |

### 5 Luật cứng giữ đồng bộ tuyệt đối (0% AI Slop, không copy nhân vật mẫu)
1. **Tóc phồng nguệch ngoạc tô màu phẳng:** Tóc là khối phồng xù nét mực đứt quãng phóng khoáng, tô phẳng 1 màu pastel + vài vệt sáng trắng rời (không tỉa sợi anime đại trà).
2. **Mắt mí nặng sắc sảo xuyên suốt cả 18 ô:** Mi trên gạch mực đậm ngang, chấm mi dưới siêu nhỏ, tròng mắt đậm sâu (**đỏ berry** cho Sora, **xanh chàm** cho Shiro) — **tuyệt đối không biến thành mắt tròn mở to kiểu hoạt hình**, giữ nguyên lông mày oval trắng rỗng nổi trên mái, **không mũi, không kính**.
3. **Trang phục đen–trắng tối giản (không áo khoác, không gile):**
   - **Sora:** Áo 2 dây trắng phác nếp mực đen + chân váy xếp ly đen vẽ nếp nét trắng.
   - **Shiro:** Đồng phục học sinh tối giản (sơ mi trắng form rộng cổ bẻ + chân váy xếp ly đen vẽ nếp nét trắng).
4. **Hiệu ứng chuyển động tiết kiệm công (Boiling Line):** Chạy lặp 2–3 frame rung nét nhẹ ở **6–8 fps** hoặc hiệu ứng nhún nhẹ theo nhịp voice Nhật.
5. **Khung cảm xúc 3 tầng kiểu OMORI gắn trực tiếp với trạng thái Sune:**
   - **Đen–Trắng nhiễu hạt (`NEUTRAL`)**: Trạng thái chờ / quan sát.
   - **Vàng–Hồng halftone (`HAPPY / ECSTATIC / MANIC / SMUG`)**: Hào hứng, nảy ý tưởng quậy, được duyệt lệnh.
   - **Xanh Dương–Cyan halftone (`SAD / PANIC / TIRED / DEPRESSED`)**: Lo lắng, thở dài cạn lời, soi log.
   - **Cam–Đỏ & Xám tối bóng đổ mặt (`ANGRY / BLOCKED / REVOKED / ANNOYED / ENRAGED / SERIOUS`)**: Bị khiên Sune chặn lệnh, khóa quyền `401`, hoặc chuẩn bị bấm `Revoke`.

---

## 2. Danh sách 18 file PNG biểu cảm đã cắt sẵn

- **Sora (`trailer-assets/sora/`):**
  `sora_neutral.png` · `sora_happy.png` · `sora_ecstatic.png` · `sora_manic.png` · `sora_sad.png` · `sora_panic.png` · `sora_angry.png` · `sora_blocked.png` · `sora_revoked.png`
- **Shiro (`trailer-assets/shiro/`):**
  `shiro_neutral.png` · `shiro_happy.png` · `shiro_smug.png` · `shiro_tired.png` · `shiro_sad.png` · `shiro_depressed.png` · `shiro_annoyed.png` · `shiro_enraged.png` · `shiro_serious.png`

---

## 3. Kịch bản chi tiết từng giây (~70 giây — 5 Hồi)

| Hồi & Thời gian | Hình ảnh (Minecraft 3D + UI Sune) | File PNG biểu cảm sử dụng | Thoại Tiếng Nhật (JP & Romaji) | Phụ đề Tiếng Việt & SFX |
| :--- | :--- | :--- | :--- | :--- |
| **Hồi 1: Cô đơn `1/20` & Cú chạy tới**<br>`00:00 – 00:05` | Quay thật Minecraft: Đêm mưa bão tối, Player đứng một mình trước nhà gỗ nhỏ. | *(Ẩn khung nhân vật để giữ cảm giác trống trải)* | **Player:** せっかくサーバー立てたのに…今日も誰もいないのか。<br>*(Sekkaku saabaa tateta noni... kyou mo dare mo inai no ka.)* | *Cất công mở server riêng… mà hôm nay cũng chẳng có ai.*<br>*(SFX: Mưa rơi + sấm xa + tiếng thở dài)* |
| `00:05 – 00:07` | Player bấm **Tab** → Camera **zoom giật cực gắt** vào bảng danh sách chỉ có đúng **`1/20`**. | *(Chữ nhỏ góc màn hình: `1/20`)* | *(Im lặng 1.8 giây)* | *(SFX: Phím Tab "tách!" + tiếng gió trống rỗng)* |
| `00:07 – 00:11` | Chat góc trái nhảy `Sora joined the game`, `Shiro joined the game`. Từ màn mưa, **2 AI player (skin Sora & Shiro)** chạy ùa lại vẫy tay! | `sora_ecstatic.png` (trái)<br>`shiro_tired.png` (phải) | **Sora:** やっほー！一緒に遊ぶ人、足りてないって聞いたよ！ さあ、ゲーム始めよっか！<br>*(Yahhoo! Issho ni asobu hito, taritenai tte kiita yo! Saa, geemu hajimeyokka!)*<br>**Shiro:** …ソラ、うるさい。今つながったばかり。<br>*(...Sora, urusai. Ima tsunagatta bakari.)* | **Sora:** *Yahho~! Nghe bảo đang thiếu người chơi chung hả! Vào game thôi nào!*<br>**Shiro:** *…Sora, ồn quá. Tụi mình mới kết nối vào thôi.*<br>*(SFX: Tiếng join game + nhạc nền Sune drop nhẹ)* |
| **Hồi 2: End Portal & Zero-Trust MCP**<br>`00:11 – 00:14` | Hiệu ứng **End Portal 12 khối** của Sune hút vào giữa màn hình → **LOGO SLAM: `SUNE`** trên nền Navy `#102B41`. | *(Toàn màn hình Logo + Tagline)* | *(Không thoại — dành trọn 3 giây cho nhạc drop)* | **Text:** `SUNE — Đưa AI vào Minecraft. Quyền quyết định vẫn thuộc về bạn.`<br>*(SFX: End Portal whoosh + bass drop)* |
| `00:14 – 00:22` | Sơ đồ **Bring Your Own AI**: thẻ **Antigravity · Claude · ChatGPT · Gemini · Ollama** nối vào `/mcp/<UUID>` → **Outbound Connector** → Server nội bộ. Bật 3 badge: **`0 mở port`** · **`0 lộ RCON`** · **`0 cài Mod`**. | `shiro_neutral.png` → `shiro_smug.png` | **Shiro:** 好きなAIをMCPでつなぐだけ。ポート開放なし。RCONのパスワードも、外には出ない。<br>*(Suki na AI o MCP de tsunagu dake. Pooto kaihou nashi. RCON no pasuwaado mo, soto ni wa denai.)* | *Cắm AI bất kỳ qua MCP. Không mở port. Mật khẩu RCON cũng không bao giờ rời khỏi máy cậu.*<br>*(SFX: 3 tiếng pop nhẹ theo 3 badge)* |
| **Hồi 3: Đọc tự do — Ghi phải duyệt!**<br>`00:22 – 00:27` | Chia đôi màn hình: trái là Minecraft mưa bão, phải là **Sune Dashboard** chạy 3 tool đọc (`get_server_status` 19.9 TPS ✓, `get_online_players` ✓, `read_console_logs` ✓). | `shiro_neutral.png` → `shiro_tired.png` | **Shiro:** TPS 19.9。天気は嵐。オーナー、ぼっち確定。<br>*(TPS juukyuu-ten-kyuu. Tenki wa arashi. Oonaa, bocchi kakutei.)* | *TPS 19.9. Trời đang bão. Chủ nhà xác nhận đang cô đơn.*<br>*(SFX: Tiếng gõ log nhẹ)* |
| `00:27 – 00:36` | Sora nảy ý tưởng quậy → trên UI hiện cảnh báo không có `run_command` ❌ và thẻ **`CHỜ PHÊ DUYỆT`**. Chuột Player di tới bấm **`Từ chối`**. | **Sora:** `sora_manic.png` → `sora_blocked.png` → `sora_sad.png`<br>**Shiro:** `shiro_annoyed.png` → `shiro_smug.png` | **Sora:** えへへ、任せて！クリーパー50体と `/stop` でサプライズにしよーっと—<br>*(Ehehe, makasete! Kuriipaa gojuttai to `/stop` de sapuraizu ni shiyoo tto—)*<br>**Sora:** あれれー！？ なんで押せないのー！？<br>*(Areree!? Nande osenai noo!?)*<br>**Shiro:** 読み取りは自由。でも書き込みは、オーナーの承認が必要。<br>*(Yomitori wa jiyuu. Demo kakikomi wa, oonaa no shounin ga hitsuyou.)* | **Sora:** *Ehehe, để mình lo! Thả 50 con Creeper với `/stop` tạo bất ngờ nha—*<br>*(SFX: RẦM! Còi chặn rào chắn)*<br>**Sora:** *Ơ kìa?! Sao bấm hoài không được vậy nè?!*<br>**Shiro:** *Đọc thì tự do. Nhưng ghi thì phải có chủ nhà duyệt.* |
| `00:36 – 00:46` | Player gõ chat `!ai doi sang binh minh nang dep & dung lua trai`. Trên Sune Web nổi thẻ đề xuất → Player bấm **`Duyệt yêu cầu này`**. **BÙM:** Mưa tạnh, bầu trời 3D bừng sáng **Bình minh**, pháo hoa + chữ vàng **`☀ BÌNH MINH ĐÃ LÊN`**; góc `F5` Sora & Shiro chạy tới dựng lửa trại, ném Kiếm Kim Cương + Táo Vàng! | **Sora:** `sora_happy.png` → `sora_ecstatic.png`<br>**Shiro:** `shiro_happy.png` | **Sora:** わぁっ、承認された！やったー！朝だー！<br>*(Waa, shounin sareta! Yattaa! Asa daa!)*<br>**Shiro:** 朝焼け、きれい…。<br>*(Asayake, kirei...)* | **Sora:** *Oa, được duyệt rồi! Tuyệt vời! Trời sáng rồi kìa!*<br>**Shiro:** *Bình minh… đẹp thật.*<br>*(SFX: Tiếng bấm Duyệt "ting!" + pháo hoa + nhạc bừng sáng)* |
| **Hồi 4: Thực chiến & Kết cấu đối xứng `3/20`**<br>`00:46 – 00:52` | Montage 3 nhịp cắt theo beat nhạc:<br>1. Đấu trường mini 4 cột đèn xanh + Iron Golem sát cánh.<br>2. Quái biến mất trong hạt Totem, rơi thưởng Kim Cương.<br>3. Thẻ **`save_world` → Đã duyệt ✓** + **Audit Log** trên Sune Dashboard. | **Sora:** `sora_happy.png`<br>**Shiro:** `shiro_neutral.png` → `shiro_happy.png` | **Sora:** ねえねえ、今の連携すごかったよね！<br>*(Nee nee, ima no renkei sugokatta yo ne!)*<br>**Shiro:** ワールド保存、完了。ログも全部記録済み。<br>*(Waarudo hozon, kanryou. Rogu mo zenbu kirokuzumi.)* | **Sora:** *Nè nè, nãy phối hợp đỉnh ghê luôn á!*<br>**Shiro:** *Lưu world xong. Nhật ký đã ghi đầy đủ.*<br>*(SFX: Chiến đấu gọn + nhặt XP + tiếng tích xanh)* |
| `00:52 – 00:57` | Cảnh ấm áp ngồi quanh lửa trại bình minh. Player bấm **Tab** lần nữa → zoom gọn vào bảng danh sách giờ đã là **`3/20`** (Player + Sora + Shiro). | *(Ẩn khung để trọn cảnh lửa trại + Tab `3/20`)* | **Player:** …もう、ひとりじゃないな。<br>*(...Mou, hitori ja nai na.)* | *…Giờ thì hết một mình rồi.*<br>*(SFX: Tiếng lửa trại tí tách + bấm Tab nhẹ)* |
| **Hồi 5: Twist `401` & End Card**<br>`00:57 – 01:03` | Sora cười gian giơ khối TNT. Góc phải hiện chuột Player bình tĩnh bấm **`Thu hồi (Revoke)`** trên Sune Web → bật badge đỏ **`401 UNAUTHORIZED`**. Trong game, kết nối Sora bị chặn ngay trong khi Player & Shiro vẫn ngồi bên lửa trại mượt mà! | **Sora:** `sora_manic.png` → `sora_revoked.png`<br>**Shiro:** `shiro_serious.png` → `shiro_smug.png` | **Sora:** えへへ…今なら巨大TNTもバレないよねっ—<br>*(Ehehe... ima nara kyodai TNT mo barenai yo ne—)*<br>**Shiro:** 401。ワンクリックで権限剥奪。サーバーは止まらない。<br>*(Yon-maru-ichi. Wan kurikku de kengen hakudatsu. Saabaa wa tomaranai.)* | **Sora:** *Ehehe… giờ lén thả cục TNT siêu to chắc không bị phát hiện đâu ha—*<br>*(SFX: Click chuột + tiếng tắt nguồn "bíp!" `401`)*<br>**Shiro:** *401. Thu hồi quyền 1 chạm. Server vẫn chạy mượt.* |
| `01:03 – 01:10` | Thu về nền Navy Sune `#102B41`, Logo **`SUNE`**, URL `sune-web.pages.dev`, BMO nhảy nhỏ góc dưới. | `sora_panic.png` hoặc `sora_revoked.png` (trái)<br>`shiro_happy.png` (phải) | **Shiro:** ねえ…一緒に、遊ぼ？<br>*(Nee... issho ni, asobo?)* | *Này… chơi chung nhé?*<br>**Text:** `Thế giới của bạn. Ranh giới do bạn định đoạt.` |

---

## 4. Checklist sản xuất nhanh

### A. 6 Clip Minecraft 3D cần quay thật (theo hướng dẫn tại [`USER_AND_INGAME_GUIDE_VI.md`](USER_AND_INGAME_GUIDE_VI.md))
1. **`clip-01-rain-tab-lonely.mp4` (~8s):** Chạy `!scene storm`, đứng trước nhà gỗ, giữ phím **Tab** 2 giây (chỉ 1 người online).
2. **`clip-02-ai-join-run.mp4` (~6s):** Bật 2 bot với tên/skin `Sora` & `Shiro` (dùng 2 file skin `64×64` trong `trailer-assets/`) chạy từ màn mưa lại vẫy tay trước mặt bạn.
3. **`clip-03-dashboard-reject.mp4` (~8s):** Quay Sune Web (`#/dashboard/permissions`) đang hiện 3 chỉ số Read xanh + thẻ đề xuất `Chờ phê duyệt` và bấm **`Từ chối`**.
4. **`clip-04-approve-dawn-camp.mp4` (~12s):** Gõ `!ai doi sang binh minh nang dep & dung lua trai` → bấm **`Duyệt`** → trời bừng sáng bình minh + pháo hoa + 2 bot dựng lửa trại & ném đồ.
5. **`clip-05-arena-save-tab3.mp4` (~12s):** Mở sự kiện Iron Golem 4 cột đèn xanh → dọn quái nhận Kim cương → duyệt `save_world` → đứng bên lửa trại bấm **Tab** hiện **`3/20`**.
6. **`clip-06-revoke-401.mp4` (~7s):** Bấm **`Thu hồi`** trên Sune Web → hiện `401 Unauthorized` bị chặn tức thì trong khi nhân vật vẫn đứng bên lửa trại bình thường.

### B. Gợi ý Voice AI Tiếng Nhật
- **Player (Nam trẻ, trầm nhẹ ở đầu → ấm áp ở cuối):** VOICEVOX (*Aoyama Ryusei* nhẹ) hoặc Fish Audio / ElevenLabs giọng nam anime chill.
- **Sora (Nữ, tông cao, nhanh, líu lo, hơi ngố):** VOICEVOX (*Kasukabe Tsumugi / Shikoku Metan*) hoặc Fish Audio giọng *genki girl*.
- **Shiro (Nữ, tông thấp-trung, chậm, đều đều, điềm tĩnh):** VOICEVOX (*Meimei Himari / WhiteCUL / Amehare Hau*) hoặc Fish Audio giọng *kuudere / whispery calm girl*.
