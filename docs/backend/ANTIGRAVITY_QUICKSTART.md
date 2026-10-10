# Kết nối Antigravity CLI vào Sune chỉ đọc

Ngày 2026-10-10. Binary đã kiểm tra: Antigravity CLI 1.3.3. Người dùng đã xác nhận Authenticate và đọc trạng thái/danh sách người chơi qua production, với 0 người chơi trên host thử. Người dùng cũng xác nhận thu hồi grant chặn tool request mới, trong khi dashboard vẫn đọc dữ liệu mới. Chỉ thêm endpoint chưa cấp quyền; mỗi client cần consent riêng.

1. Đăng nhập Discord trên [Sune](https://sune-web.pages.dev/#/connect), chọn workspace và enroll connector trên host bạn được phép quản lý. Connector cần Node 24 và RCON private/loopback; bảo vệ settings, không gửi file/token vào chat.
2. Kiểm tra connector, đăng ký server, rồi tạo/kích hoạt MCP instance. Chỉ instance ready mới có profile hoạt động.
3. Trong Thiết lập MCP, lấy endpoint của instance. Thêm bằng CLI, thay phần ví dụ bằng URL thật:

   ```powershell
   agy mcp add --type http sune-readonly https://sune-web.pages.dev/mcp/INSTANCE_UUID
   ```

4. Mở `/mcp`, tải lại danh sách và Authenticate cho đúng tên vừa thêm. Trên trang Sune, kiểm tra server, tên client và địa chỉ nhận kết quả; chỉ bấm “Cho phép đọc” khi bạn vừa khởi tạo kết nối. Tên client tự đăng ký chưa chứng minh danh tính nhà phát hành. Nếu CLI yêu cầu thao tác hoàn tất callback, làm theo ngay trong CLI; không đưa authorization code vào chat.
5. Yêu cầu Agent chỉ dùng MCP đó để đọc trạng thái và người chơi. RCON connector hiện cung cấp `get_server_status` và `get_online_players`; TPS/RAM/log không được suy ra từ dữ liệu chưa có. So sánh server và timestamp với dashboard. Không yêu cầu lệnh quản trị.
6. Trong Quyền truy cập của workspace, thu hồi đúng Agent grant thử. Yêu cầu đọc mới phải bị từ chối hoặc yêu cầu cấp quyền lại. Không Authenticate lại nếu đang kiểm tra quyền đã thu hồi. Thu hồi Agent grant khác thu hồi connector: connector vẫn có thể báo dữ liệu sau khi Agent mất quyền.

Nếu gặp `csrf_rejected`, bắt đầu Authenticate mới và đóng trang lỗi/consent cũ. Không tắt CSRF hoặc thêm bearer cố định vào config để vượt qua lỗi. `invalid_grant` có thể do code đã dùng/hết hạn; `INSTANCE_NOT_READY` cần kiểm tra instance/connector. Dữ liệu stale sau khi host test dừng là đúng hành vi; không chứng minh server đang online.

Nguồn: [Antigravity MCP chính thức](https://www.antigravity.google/docs/mcp), [hợp đồng Sune](AGENT_OAUTH_MCP.md), [bằng chứng rollout](PRODUCTION_DEPLOYMENT.md).
