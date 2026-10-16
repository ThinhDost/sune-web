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
