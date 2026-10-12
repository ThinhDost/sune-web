# Tiến độ Sune — 2026-10-12

**Trước phần vận hành đợt này: khoảng 75% / 100%. Sau phần vận hành đã kiểm chứng: khoảng 85% / 100%.** Đây là ước lượng có trọng số theo mốc cho **private beta**, không phải phần trăm số dòng code, độ bao phủ test hay cam kết production sẵn sàng. Trạng thái chi tiết ở [IMPLEMENTATION_STATUS.md](IMPLEMENTATION_STATUS.md).

Phạm vi: admin đăng nhập, kết nối host có quyền chạy connector, cấp MCP cho Agent đọc và đề nghị broadcast/lưu world, tự duyệt từng yêu cầu, xem kết quả và thu hồi quyền. Billing, Google OAuth, lifecycle/moderation, automation, adapter PikaMC và hỗ trợ mọi loại panel không thuộc mẫu số 100% này.

| Nhóm | Trọng số | Trạng thái |
| --- | ---: | --- |
| Frontend, Discord, phiên và workspace | 15 | Đã deploy/kiểm chứng luồng chính |
| MCP OAuth, cô lập workspace/instance, thu hồi | 15 | Chỉ đọc đã deploy, Antigravity thật xác nhận |
| Connector, Minecraft observations, dashboard | 20 | Một host đã kiểm chứng production; nhiều host còn cần thử |
| Rotation, retry và phục hồi connector | 10 | Source/kiểm thử đạt; chưa rollout |
| Typed writes và human approval | 15 | Source/kiểm thử Minecraft thật đạt; chưa rollout/consent quyền ghi CLI thật |
| Công cụ backup/restore, retention và aggregate status | 10 | Source/diễn tập database riêng đạt; chưa áp dụng production |
| Rollout các phần mới và xác nhận client thật | 7 | Chưa hoàn tất |
| Nhiều host/tải, hạn mức toàn hệ thống, lịch vận hành/cảnh báo, DR thật và custody backup/key | 8 | Còn cần hoàn thiện/kiểm chứng |

Tổng source đã hoàn thành theo các nhóm trên là 85 điểm. Những nhóm đã deploy mới chỉ bao phủ luồng một host/chỉ đọc; **85% không có nghĩa production đã bật 85% tính năng**. Production hiện vẫn migrations 001–004, Worker/Pages bản chỉ đọc. Source có 005–007; commit/push không tự publish hoặc áp dụng migration.

Bằng chứng nguồn mới: 102 bài Node/PostgreSQL đạt, gồm 10 bài vận hành; diễn tập từ file archive mã hóa đã lưu và phục hồi cả 28 bảng/7 migrations, cùng schema production cũ 23 bảng/4 migrations. Mốc write trước đó đã kiểm chứng cả hai typed commands trên Minecraft thật; không lấy diễn tập database làm bằng chứng host/network production. Các kết quả Worker được ghi ở implementation status/runbook.

Ước lượng có thể đổi khi phát hiện giới hạn hoặc mở rộng phạm vi. Không lấy “còn 15%” để suy ra số ngày: rollout, nhiều host, tải và phục hồi thật có thể chiếm nhiều thời gian hơn việc thêm code.
