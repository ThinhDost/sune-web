# Kiểm chứng luồng MCP chỉ đọc — 2026-10-10

Luồng chính đã được kiểm chứng trên **một Minecraft host thử** với Antigravity CLI thật và Sune production. Binary đã kiểm tra trên máy: Antigravity CLI 1.3.3. Đây là kết quả chức năng của bản chỉ đọc; không phải kiểm thử mọi host, tải nhiều người hay chứng nhận an toàn toàn hệ thống.

| Bước | Kết quả và nguồn bằng chứng |
| --- | --- |
| Discord/Sune session | Người dùng đã xác nhận đăng nhập, đăng xuất và đăng nhập lại production |
| Connector → HTTPS production | Artifact public đã enroll và upload observations RCON thật từ Minecraft Java 1.21.11/Java 21 trên Windows |
| Đăng ký host/activate instance | Người dùng thực hiện check/register/activate và xác nhận ready |
| Antigravity OAuth/MCP | Sau bản sửa CSRF/CSP, người dùng xác nhận Authenticate và đọc trạng thái/0 người chơi |
| Thu hồi Agent grant | Người dùng thu hồi grant trong dashboard; tool request mới của Antigravity bị từ chối hoặc yêu cầu Authenticate lại |
| Dashboard sau thu hồi grant | Người dùng xác nhận đúng server, 0 người chơi, dữ liệu mới; ảnh cho thấy “Dữ liệu mới” và danh sách rỗng |

Luồng dữ liệu: Minecraft → RCON loopback → connector → HTTPS Worker → observations PostgreSQL → MCP có grant → Antigravity. Dashboard dùng session admin độc lập; thu hồi Agent grant không thu hồi connector hoặc session admin. Không đọc/lưu token store của CLI, cookie, code hay credential trong hồ sơ này.

## Bằng chứng tự động riêng

- Mốc connector: 72 Node/PostgreSQL và 13 workerd/PostgreSQL ca đạt, gồm binary connector/Minecraft thật và thu hồi machine/Agent access.
- Bản sửa browser OAuth: 13 workerd/PostgreSQL ca đạt, thêm Chrome form → callback loopback thật → PKCE → MCP. Một ca Minecraft được skip trong lượt đó; đã chạy riêng ở mốc trước.
- Frontend: 56 layout cases và luồng API mocks; 10 anonymous production Chrome cases. Kiểm chứng dashboard đăng nhập thật ở bảng trên là do người dùng cung cấp.
- Cross-workspace/role/binding/replay isolation đã kiểm thử trên dữ liệu tạm; chưa chạy hai host thật độc lập trong production.

Worker bản sửa: `730cbcdb-aaf7-411d-90ea-2216fafc8699`; Pages `a77d72fa`, origin `https://sune-web.pages.dev`. Migrations 001–004 và dedicated OAuth KV đã triển khai. Xem [hồ sơ rollout](PRODUCTION_DEPLOYMENT.md) và [hướng dẫn CLI](ANTIGRAVITY_QUICKSTART.md).

## Giới hạn còn lại

Server/connector Windows là tiến trình thử có thời hạn, không hosting 24/7. Sau khi dừng, observation phải chuyển thành dữ liệu cũ/unavailable; grant thử đã thu hồi nên CLI cần consent mới để dùng lại. World/settings được giữ trong thư mục private ignored `.local`, không xuất bản credential.

Chưa kiểm chứng player join, nhiều host thật, sustained load, physical devices hoặc Safari/Firefox. Bản production ở đây chưa có renewal/rotation; [source tiếp theo đã xây và kiểm chứng](CONNECTOR_ROTATION.md), nhưng chưa rollout. Typed operations/approvals, retention, sanitized monitoring và backup/restore rộng hơn còn ở mốc 5–6. Existing-MCP PikaMC adapter chưa triển khai. Thu phí tiếp tục ngoài phạm vi; bản này không có lệnh quản trị.
