# Chuẩn bị nơi giữ backup và khóa phục hồi

Cập nhật 2026-10-16. Người dùng chọn tiếp tục staging trước; chưa có nơi lưu ngoài máy. Chưa nâng database production hoặc tự tải dữ liệu/khóa lên dịch vụ khác.

## Bạn cần chuẩn bị gì?

Có hai thứ khác nhau:

| Thứ cần giữ | Ý nghĩa | Nơi dự kiến |
| --- | --- | --- |
| Archive đã mã hóa | Bản dữ liệu tại một thời điểm; mất máy vẫn lấy lại được | Tài khoản lưu trữ do bạn kiểm soát, hoặc ổ rời giữ ở nơi khác |
| Recovery key | Khóa ngẫu nhiên giúp giải mã archive | Trình quản lý mật khẩu cho phép giữ tệp riêng, hoặc thiết bị ngoại tuyến riêng được bảo vệ |

Không chỉ chia hai thư mục trên ổ D:. Hỏng/mất máy có thể làm mất cả hai. Không để người có quyền đọc thư mục archive tự động đọc được khóa. Một ổ rời luôn cắm vào chính máy này cũng chưa đáp ứng mục tiêu tách khỏi máy.

Một cách phù hợp để bắt đầu là lưu **archive đã mã hóa** trong tài khoản cloud riêng có xác thực hai bước; giữ bản recovery key trong kho riêng hoặc thiết bị ngoại tuyến. Bạn chọn dịch vụ mình đã có và hiểu cách khôi phục tài khoản. Chưa cần mua dịch vụ, cấp quyền upload hoặc gửi thông tin đăng nhập cho Agent.

## Các bước khi sẵn sàng nâng production

1. Chốt nơi lưu archive, người có quyền truy cập và cách bảo vệ bản khóa. Chỉ cần báo tên nơi lưu/đường dẫn; không gửi khóa hoặc mật khẩu.
2. Công cụ tạo khóa và archive ở vùng riêng dưới `backend/.local/`. Lệnh chỉ báo đường dẫn/hash, không in khóa. Không tự tạo khóa bằng mật khẩu dễ nhớ.
3. Diễn tập bằng **tệp archive đã lưu** với đúng PostgreSQL major. Chụp xong chưa được coi là phục hồi được.
4. Tự chuyển archive đã mã hóa và bản khóa tới hai nơi đã chọn. Không copy toàn bộ `.env`, thư mục Git hoặc dữ liệu Minecraft để thay cho quy trình này.
5. Lấy lại archive từ nơi ngoài máy, xác thực và diễn tập với bản khóa phục hồi; ghi nhận thời gian, hash và kết quả đã che thông tin riêng.
6. Sau đó mới xem xét cổng nâng schema production. Sune hiện chưa có công cụ cutover database từ xa; phục hồi local thành công chưa chứng minh cutover production thành công.

Không đưa archive, khóa, connection string, cookie hoặc token vào chat/Git/frontend assets. Báo “đã lấy lại và diễn tập thành công” cùng mã lỗi nếu có là đủ.

## Những gì SQL backup không chứa

Minecraft world, mật khẩu RCON, connector settings/journal, Cloudflare OAuth KV, bindings/secrets và quyền tài khoản cloud có quy trình phục hồi riêng. Sau phục hồi Sune sẽ cách ly session, grant, connector và tác vụ để tránh dùng credential cũ hoặc chạy lại lệnh không rõ kết quả.

Cần chốt thêm thời gian chấp nhận mất dữ liệu (RPO), thời gian muốn khôi phục (RTO), lịch backup và hạn giữ. Chưa bật lịch upload/backup hay gửi cảnh báo trong mốc staging này. Xem [runbook thực thi](OPERATIONS_RUNBOOK.md) và [kế hoạch release](NEXT_RELEASE_PLAN.md).


## Hướng dẫn từng bước cho lần đầu

Hiện đã chốt kiểm thử staging. **Chưa có archive production để tải lên.** Chuẩn bị nơi lưu trước; sau đó mới tạo đúng bản backup production và kiểm chứng phục hồi. Tệp staging đã thử không thay thế backup production.

Nếu bạn sẵn có Google Drive và một USB/ổ rời, có thể dùng cách sau:

1. Mở [Google Drive](https://drive.google.com), tạo thư mục **Sune Backups**, rồi thư mục con **production** qua Mới → Thư mục. Đây là nơi dự kiến cho archive mã hóa. [Hướng dẫn tạo thư mục](https://support.google.com/drive/answer/2375091?hl=en).
2. Trong Chia sẻ, để quyền truy cập chung **Hạn chế** và kiểm tra danh sách người có quyền truy cập. [Quyền chia sẻ Drive](https://support.google.com/drive/answer/2494822?hl=vi).
3. Bật Xác minh 2 bước cho tài khoản Google: Tài khoản Google → Bảo mật và đăng nhập → Xác minh 2 bước. Giữ phương án khôi phục tài khoản của bạn. [Hướng dẫn Google](https://support.google.com/accounts/answer/185839?hl=vi).
4. Chọn thư mục riêng trên USB/ổ rời cho **bản recovery key**. Giữ thiết bị ở nơi an toàn, rút khỏi máy khi không sử dụng; không format/xóa dữ liệu sẵn có trên thiết bị. [CISA: bảo vệ dữ liệu và ổ sao lưu rời](https://www.cisa.gov/resources-tools/training/how-protect-data-stored-your-devices).
5. Chỉ báo mô tả nơi lưu hoặc đường dẫn USB dự kiến. Khóa Sune sẽ được công cụ sinh ngẫu nhiên; không dùng mật khẩu tài khoản để tự đặt khóa và không gửi key vào chat.
6. Khi reader production, archive và restore rehearsal đã sẵn sàng, dùng Mới → Tải tệp lên để đưa **đúng tệp .sune-backup** được chỉ định lên Drive. Bản recovery key chuyển riêng tới nơi đã chọn. Không tải nguyên backend/.local, .env hoặc thư mục dự án. [Hướng dẫn tải tệp lên Drive](https://support.google.com/drive/answer/2424368?hl=en).
7. Tải lại archive từ Drive và dùng bản recovery key đã lưu riêng để diễn tập. Đối chiếu hash và kết quả restore/quarantine trước khi chốt cổng production.

Nếu chưa có USB/ổ rời, hãy cho biết bạn hiện dùng kho mật khẩu riêng nào có thể giữ tệp hoặc ghi chú bí mật để chọn phương án phù hợp. Chưa mặc định mua thiết bị, nâng gói cloud hay cấp quyền upload. Lưu archive và key trong hai thư mục cùng ổ D: không giải quyết rủi ro mất máy; hai thư mục Drive cùng quyền truy cập cũng chưa tạo được sự tách biệt khóa mong muốn.

Công cụ giữ bản làm việc trong vùng private có ACL. Bản recovery ngoài máy là để phục hồi khi không còn máy hiện tại; không tự xóa khóa làm việc hoặc archive cho tới khi việc lấy lại và phục hồi đã được kiểm chứng.
