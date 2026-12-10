# Hướng dẫn demo Sune trên máy của bạn (dành cho người quay hộ)

Bạn sẽ dùng Sune như một khách hàng thật: tạo tài khoản, kết nối một server Minecraft chạy ngay trên máy bạn, cấp quyền cho AI, rồi **duyệt / từ chối / thu hồi** các thao tác của AI trên web. Phần bạn quay là **màn hình web Sune**. Không cần mở game Minecraft.

- Thời gian: khoảng **30–40 phút** cho lần đầu (phần lớn là chờ tải Java và server).
- Máy yêu cầu: **Windows 10/11**, còn trống ~2 GB RAM và ~1 GB ổ đĩa, có Internet.
- Cần có: một **tài khoản Discord** (để đăng nhập Sune) và trình duyệt Chrome / Edge / Brave.

> Mọi thứ chạy ở địa chỉ nội bộ `127.0.0.1`, không mở cổng ra Internet. Server Minecraft chỉ phục vụ cho bài demo và xoá được bất cứ lúc nào.

---

## Sơ đồ tổng quan

```
Máy của bạn                                                   Sune Cloud
┌─────────────────────────┐   (1) chỉ gọi ra ngoài    ┌───────────────────────┐
│ Cửa sổ 1: Minecraft     │◄──┐                       │  Sune Web / Dashboard │
│ Cửa sổ 2: Connector  ───┼───┴── báo trạng thái ────►│  (bạn thao tác ở đây) │
│ Cửa sổ 3: AI Agent   ───┼── MCP + OAuth ──────────►│  Duyệt / Từ chối      │
└─────────────────────────┘                           └───────────────────────┘
```

AI chỉ **đề xuất** thao tác ghi. Thao tác chỉ chạy sau khi bạn bấm **Duyệt** trên web.

---

## Bước 0 — Cài sẵn (làm một lần)

1. **Node.js 24 LTS**: tải ở <https://nodejs.org> (bản "LTS" mới nhất, phải là 24 trở lên) rồi cài mặc định.
2. **Git** (nếu nhận mã nguồn bằng git): <https://git-scm.com/download/win>.
3. Mở **PowerShell** mới, kiểm tra:
   ```powershell
   node --version
   ```
   Kết quả phải là `v24.x.x`. Nếu báo không nhận lệnh `node`, đóng PowerShell, mở lại; vẫn lỗi thì cài lại Node.js.
4. Đăng nhập sẵn Discord trên trình duyệt sẽ giúp bước đăng nhập nhanh hơn.

## Bước 1 — Lấy mã nguồn

Chọn **một** cách:

- **Cách A (git).** Chủ dự án sẽ thêm tài khoản GitHub của bạn vào repo `ThinhDost/sune-web` (repo riêng tư). Sau khi chấp nhận lời mời:
  ```powershell
  cd $HOME
  git clone https://github.com/ThinhDost/sune-web.git
  cd sune-web
  ```
- **Cách B (file zip).** Nếu được gửi file `.zip`, giải nén vào `C:\sune-web`, rồi:
  ```powershell
  cd C:\sune-web
  ```

Từ đây, **mọi lệnh đều chạy từ thư mục gốc `sune-web`** (nơi có thư mục `backend` và `sune-preview`). Kiểm tra bằng `dir` — phải thấy `backend`.

> Nếu máy chặn chạy script, mỗi lệnh bên dưới đã có `-ExecutionPolicy Bypass` nên bạn không cần chỉnh gì thêm.

---

## Bước 2 — Cửa sổ 1: bật server Minecraft thử nghiệm

Đọc [Minecraft EULA](https://www.minecraft.net/en-us/eula). Nếu đồng ý, mở **PowerShell thứ nhất** tại thư mục `sune-web` và chạy:

```powershell
powershell -ExecutionPolicy Bypass -File .\backend\scripts\Start-Demo-Minecraft.ps1 -AcceptEula
```

- Lần đầu script tự tải Java 21 và server Minecraft (vài phút). Cứ để chạy.
- Windows có thể hiện hộp thoại Firewall: chọn **Allow** hoặc **Cancel** đều được (server chỉ dùng địa chỉ nội bộ).
- **Chờ đến khi thấy dòng** `Done (...)! For help, type "help"`.
- **Giữ nguyên cửa sổ này mở suốt buổi demo.** Không bấm gì thêm.

> Mã đăng ký ở bước sau chỉ sống **10 phút**. Vì vậy hãy chờ server báo `Done` rồi mới sang bước 3.

## Bước 3 — Đăng nhập và tạo server trên Sune web

Dùng trình duyệt mở: **<https://sune-web-staging.pages.dev/#/signin>**

> Bấm nút **VI / EN** ở góc trên phải để đổi ngôn ngữ giao diện. Hướng dẫn này dùng tên nút tiếng Việt, kèm tiếng Anh trong ngoặc.

1. Bấm **Đăng nhập bằng Discord** (*Sign in with Discord*) và đồng ý cấp quyền.
2. Nếu là lần đầu, nhập **Tên không gian làm việc** (ví dụ `Sune Minecraft Studio`) → **Tạo không gian làm việc** (*Create workspace*).
3. Vào trang **Kết nối**: <https://sune-web-staging.pages.dev/#/connect>
4. Ô **Tên máy chủ** (*Server name*): nhập ví dụ `Thế Giới Sinh Tồn Sune` → **Tạo bản nháp connector** (*Create connector draft*).
5. Bấm **Cấp mã đăng ký** (*Issue enrollment code*) → **Sao chép mã** (*Copy code*).
   - Mã dùng **một lần**, hết hạn sau **10 phút**.
   - Đừng đóng hoặc tải lại trang Kết nối (mã chỉ lưu tạm trong trang này).

## Bước 4 — Cửa sổ 2: chạy Connector

Mở **PowerShell thứ hai** tại thư mục `sune-web`, dán mã vừa sao chép thay cho `<MA_DANG_KY>`:

```powershell
powershell -ExecutionPolicy Bypass -File .\backend\scripts\Start-Demo-Connector.ps1 -EnrollmentCode "<MA_DANG_KY>"
```

- Thành công khi thấy khung `Sune Outbound Connector Running`. **Giữ cửa sổ mở.**
- Đợi khoảng 5–10 giây, quay lại trang web:
  1. Bấm **Kiểm tra connector** (*Check connector*).
  2. Khi báo "Connector đã được xác minh", bấm **Đăng ký máy chủ** (*Register server*).
  3. Bấm **Mở thiết lập MCP** (*Open MCP setup*).

## Bước 5 — Tạo cổng MCP và lấy Endpoint

Ở trang **MCP** (<https://sune-web-staging.pages.dev/#/dashboard/mcp>):

1. **Tạo MCP instance** (*Create MCP instance*) → **Kích hoạt** (*Activate*) cho đến khi trạng thái là **ready**.
2. Bấm **Sao chép endpoint** (*Copy endpoint*). Dạng của nó:
   ```
   https://sune-web-staging.pages.dev/mcp/<UUID>
   ```
   Dán tạm vào Notepad. Đây là địa chỉ riêng của bạn. Đừng đăng công khai.

## Bước 6 — Bật chế độ "cần phê duyệt" (quan trọng)

Vào **Quyền truy cập** (*Permissions*): <https://sune-web-staging.pages.dev/#/dashboard/permissions>

1. Khung **Thay đổi cần phê duyệt** (*Changes that require approval*):
   - **Gửi thông báo** (*Send messages*) → **Cần phê duyệt** (*Approval required*)
   - **Lưu world** (*Save world*) → **Cần phê duyệt** (*Approval required*)
2. Bấm **Lưu chính sách** (*Save policy*).
3. Khung **Chế độ Tự động Duyệt** (*Auto-Approve*) phải để **Đang tắt**. Nếu bật, mọi yêu cầu sẽ tự duyệt và bạn không quay được cảnh bấm Duyệt.

> Làm bước này **trước** khi chạy Agent. Đổi chính sách sau sẽ huỷ các yêu cầu đang chờ.

## Bước 7 — Cửa sổ 3: chạy AI Agent

Mở **PowerShell thứ ba** tại thư mục `sune-web`:

```powershell
powershell -ExecutionPolicy Bypass -File .\backend\scripts\Start-Demo-Agent.ps1 -Endpoint "https://sune-web-staging.pages.dev/mcp/<UUID>"
```

1. Trình duyệt tự mở trang xin quyền của Sune (OAuth). Bấm **Cho phép đọc và đề nghị**. Hãy dùng đúng trình duyệt đang đăng nhập Sune. Nếu trình duyệt không tự mở, sao chép đường link trong cửa sổ PowerShell và dán vào trình duyệt.
2. Cửa sổ hiện `Kết nối MCP sẵn sàng` cùng danh sách công cụ (có `send_message`, `save_world`) và một **menu số**. Nếu thiếu hai công cụ này, xem phần **Xử lý lỗi**.

**(Tuỳ chọn, nên làm) Cửa sổ 4 — người chơi ảo**, giúp thế giới có người để thông báo:
```powershell
powershell -ExecutionPolicy Bypass -File .\backend\scripts\Start-Demo-Players.ps1
```
Lần đầu sẽ tải thêm một thư viện nhỏ, mất khoảng 1 phút.

---

## Bước 8 — Quay phần web (kịch bản gợi ý, khoảng 60–90 giây)

Bố cục: trình duyệt ở trang **Quyền truy cập → Thao tác** (*Permissions → Operations*) và cửa sổ Agent nằm cạnh nhau. Bấm **Làm mới** (*Refresh*) nếu chưa thấy thẻ mới (trang tự cập nhật mỗi 10 giây).

| # | Việc bạn làm | Điều cần hiện trên màn hình |
|---|---|---|
| 1 | Quay trang chủ <https://sune-web-staging.pages.dev>, trang **Kết nối**, rồi trang **MCP** có trạng thái `ready` | Sune là gì và cách kết nối |
| 2 | Trang **Quyền truy cập**: chỉ vào hai ô "Cần phê duyệt" và mục **Quyền của Agent** | AI chỉ được đề xuất |
| 3 | Ở cửa sổ Agent gõ **`2`** rồi Enter | Terminal báo đã gửi đề xuất, đang chờ duyệt |
| 4 | Trên web xuất hiện thẻ **Chờ duyệt** (*Pending*). Dừng 2 giây cho người xem đọc, rồi bấm **Duyệt yêu cầu này** | Trạng thái chuyển sang thành công sau 2–10 giây |
| 5 | Agent gõ **`6`** (tạo đề xuất mới) → bấm **Từ chối** (*Reject*) | Thao tác bị từ chối, không có gì thay đổi |
| 6 | Ở mục **Quyền của Agent**, bấm **Thu hồi** (*Revoke*) và xác nhận | Quyền chuyển sang `revoked` |
| 7 | Agent gõ **`8`** rồi Enter | Terminal báo `BỊ CHẶN TỨC THÌ (401 Unauthorized)` |

Các mục khác của menu Agent: `1` xem trạng thái thế giới, `3`–`5` là các màn dựng cảnh (cần người chơi ảo), `7` thông báo rồi lưu thế giới (hai lần duyệt), `9` cấp lại quyền sau khi thu hồi.

> Nếu một thao tác báo thất bại, thử lại bằng phím `7` hoặc `1`, và xem ghi chú ở phần **Xử lý lỗi**.

**Mẹo quay:** dùng OBS hoặc `Win + G` (Xbox Game Bar), độ phân giải 1080p, phóng to trình duyệt 110–125% cho dễ đọc. Quay mỗi bước thành một đoạn ngắn để dựng. Che mã đăng ký và endpoint khi chúng xuất hiện trên màn hình.

---

## Kết thúc và dọn dẹp

1. Cửa sổ Agent: gõ `0`, hoặc `Ctrl + C`.
2. Cửa sổ Connector: `Ctrl + C`.
3. Cửa sổ Minecraft: gõ `stop` rồi Enter.
4. (Tuỳ chọn) Trên Sune, vào trang Kết nối hoặc MCP để thu hồi kết nối nếu không dùng nữa.
5. Xoá toàn bộ dữ liệu demo nếu muốn: xoá thư mục `backend\.local`.

Không gửi cho người khác: mã đăng ký, URL endpoint, các tệp trong `backend\.local`.

---

## Xử lý lỗi thường gặp

| Triệu chứng | Cách xử lý |
|---|---|
| `node` không được nhận dạng | Cài Node.js 24 LTS, đóng và mở lại PowerShell. |
| Server Minecraft thoát ngay, nhắc EULA | Chạy lại với `-AcceptEula` (sau khi bạn đã đọc EULA). |
| Báo cổng `25565` hoặc `25575` đã được dùng | Có Minecraft khác đang chạy. Đóng nó hoặc khởi động lại máy. |
| `Missing ... config.private.json` | Chưa chạy bước 2. Chạy Start-Demo-Minecraft trước. |
| Connector: "Connector is not enrolled yet" | Chạy lại kèm `-EnrollmentCode "<mã>"`. |
| Mã đăng ký hết hạn hoặc đã dùng | Trên trang Kết nối, bấm **Cấp mã đăng ký** để lấy mã mới. |
| Connector báo đang bị khoá (lock) | Thêm cờ `-RecoverLock` vào lệnh Connector (sau khi đảm bảo không còn cửa sổ Connector nào khác). |
| "Kiểm tra connector" chưa xác minh | Đợi thêm 10–20 giây rồi bấm lại. Xem cửa sổ Connector có lỗi đỏ không. |
| Agent không thấy `send_message` / `save_world` | Chưa làm bước 6 hoặc quên **Lưu chính sách**. Làm lại bước 6, rồi trong Agent bấm `9` để cấp quyền lại. Đảm bảo Connector không chạy với `-ReadOnly`. |
| Không thấy thẻ **Chờ duyệt** | Bấm **Làm mới**. Kiểm tra bạn đã chọn đúng máy chủ ở thanh trên và Auto-Approve đang tắt. |
| Thao tác đã duyệt nhưng chưa chạy | Connector kiểm tra mỗi ~10 giây, hãy đợi. Nếu quá 1 phút, kiểm tra cửa sổ Connector còn chạy không. |
| Agent báo `401` ngoài ý muốn | Quyền đã bị thu hồi hoặc hết hạn: bấm `9` để cấp lại. |
| Trình duyệt không mở trang cấp quyền | Sao chép link trong cửa sổ Agent, dán vào trình duyệt đã đăng nhập Sune. |
| Cần dọn tiến trình còn sót | Chỉ khi bạn không chạy ứng dụng Node/Java nào khác: `Stop-Process -Name java,node -Force -ErrorAction SilentlyContinue` |

Nếu vẫn lỗi, chụp ảnh **cả cửa sổ PowerShell** đang báo lỗi và gửi cho người phụ trách. Có thể gửi thêm file log trong `backend\.local`, nhưng nhớ **xoá mã và mật khẩu** trước khi gửi.
