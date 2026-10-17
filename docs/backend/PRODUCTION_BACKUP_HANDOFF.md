# Backup production 17/10/2026 — lưu và lấy lại

Đã chụp production lúc **17:50:37 ngày 17/10/2026 (giờ Việt Nam)**. Diễn tập local đạt: 23 bảng, 53 hàng, schema 001–004; nội dung khớp rồi bản phục hồi được quarantine. Chưa xác nhận bản ngoài máy. Production chưa nâng schema/deploy.

Chỉ cần dùng tài khoản Drive và Bitwarden bạn đã chuẩn bị. Không gửi mật khẩu, key hay nội dung tệp cho Agent.

## 1. Lưu archive lên Drive

Trong Google Drive → **Sune Backups → production** → **Mới → Tải tệp lên**, chọn:

[application.sune-backup](D:/Sune/web_design_inspo/backend/.local/backups/run-D6LHSq/application.sune-backup)

Đường dẫn để dán vào cửa sổ chọn tệp:
~~~text
D:\Sune\web_design_inspo\backend\.local\backups\run-D6LHSq\application.sune-backup
~~~

Giữ quyền chia sẻ **Hạn chế**. Đây là tệp dữ liệu đã mã hóa; không tải key hoặc cả thư mục .local lên Drive.

## 2. Lưu khóa vào Bitwarden

Tự mở tệp sau bằng Notepad trên máy, chọn tất cả rồi sao chép **toàn bộ JSON**:

~~~text
D:\Sune\web_design_inspo\backend\.local\backup-keys\run-I3XEB4\key.private.json
~~~

Trong Bitwarden → Secure Note **Sune production — recovery key — 2026-10-17**, dán toàn bộ JSON vào phần Notes và **Save**. Dữ liệu cần giữ gồm cả trường format và key, không chỉ chuỗi key. Không dùng master password Bitwarden để thay khóa Sune.

## 3. Lấy lại archive từ Drive

Sau khi upload xong, tải chính tệp trên Drive về. Đưa bản tải xuống vào thư mục đã tạo sẵn:

~~~text
D:\Sune\web_design_inspo\backend\.local\custody-recovery\production-2026-10-17\archive-from-drive
~~~

Tên tệp phải là **application.sune-backup**. Tải từ Drive để kiểm chứng bản ngoài máy; không copy bản gốc trong thư mục backups vào đây. Nếu trình duyệt tự tải về Downloads, chuyển bản vừa tải xuống vào thư mục trên và giữ đúng tên/đuôi tệp.

## 4. Lấy lại khóa từ Bitwarden

Đóng tệp key gốc. Mở lại Secure Note **đã lưu** trong Bitwarden, sao chép phần JSON từ ghi chú. Tự mở tệp trống đã chuẩn bị bằng Notepad, dán JSON rồi **Ctrl+S**:

~~~text
D:\Sune\web_design_inspo\backend\.local\custody-recovery\production-2026-10-17\key-from-bitwarden\key.recovered.private.json
~~~

Phải lấy nội dung từ Bitwarden, không copy trực tiếp giữa hai tệp local. Đừng lưu thêm đuôi .txt; chỉnh ngay tệp có sẵn giúp giữ đúng tên và ACL.

Sau bốn bước, chỉ báo **“Đã lưu và lấy lại cả archive lẫn key”**. Tôi sẽ đối chiếu SHA-256 và phục hồi thử bằng hai bản vừa lấy lại; không cần bạn chạy lệnh hoặc gửi secret.

## Bằng chứng kỹ thuật

- Source công cụ: commit 229aa5c; reader production riêng đã kết nối và kiểm tra đúng quyền.
- PostgreSQL nguồn 18.6; runtime phục hồi cùng major 18.
- SHA-256 archive: 1aea38efd2bd142abb64b13209ca0be4093375ecd3bb889bac86c5dd7f5acb5b.
- Local rehearsal: sourceContentVerified=true, quarantined=true, 23 bảng/53 hàng.
- Chưa bật maintenance, scheduler production, migrations 005–008 hay quyền ghi Minecraft.
- Archive SQL không gồm world Minecraft, RCON/settings/journal, OAuth KV và Worker bindings/secrets. Phục hồi local chưa là chuyển hạ tầng production.
