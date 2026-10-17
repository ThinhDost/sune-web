# Tiến độ Sune — 2026-10-16

Cập nhật 17/10: reader production riêng, capture mã hóa và rehearsal file thật đã đạt (23 bảng/53 hàng, schema 001–004). Drive/Bitwarden đã được người dùng chuẩn bị; lưu/lấy lại archive/key và rehearsal hai bản lấy lại đang chờ. Cổng C chưa đóng; 88% giữ nguyên và chưa rollout production. Xem [hồ sơ backup](PRODUCTION_BACKUP_ACCEPTANCE.md) và [bước người dùng thực hiện](PRODUCTION_BACKUP_HANDOFF.md).

Cập nhật staging 16/10: API/Pages/Neon 001–008 đã deploy tách biệt, Discord login/logout và connector thật đạt; Cron observe có hai lượt cloud khỏe. Người dùng xác nhận Antigravity Authenticate và đọc online/0 người chơi; rotation staging 1→2 đạt API/report và Agent đọc tiếp bằng cùng phiên, revoke đã chặn tool mới và connector cũ tương thích API mới; dashboard sau revoke cũng được xác nhận mới/0 người chơi. A–B đã chốt trong phạm vi bằng chứng; tiếp theo là reader/backup/custody production ở cổng C. Ước lượng 88% và production 001–004 giữ nguyên; xem [bằng chứng staging](STAGING_ACCEPTANCE.md).

**Trước đợt này: khoảng 85% / 100%. Sau nền hạn mức và scheduler đã kiểm chứng: khoảng 88% / 100%.** Ước lượng có trọng số cho **private beta**, không phải phần trăm code, test coverage hay cam kết production sẵn sàng. Xem [trạng thái triển khai](IMPLEMENTATION_STATUS.md).

Phạm vi: admin đăng nhập, kết nối host có quyền chạy connector, cấp MCP cho Agent đọc và đề nghị broadcast/lưu world, tự duyệt từng yêu cầu, xem kết quả và thu hồi quyền. Billing, Google OAuth, lifecycle/moderation, automation lệnh Minecraft, adapter PikaMC và mọi loại panel không thuộc mẫu số 100%.

| Nhóm | Trọng số | Trạng thái |
| --- | ---: | --- |
| Frontend, Discord, phiên và workspace | 15 | Đã deploy/kiểm chứng luồng chính |
| MCP OAuth, cô lập workspace/instance, thu hồi | 15 | Chỉ đọc đã deploy, Antigravity thật xác nhận |
| Connector, observations, dashboard | 20 | Một host production đã kiểm chứng; nhiều host còn cần thử |
| Rotation, retry và phục hồi connector | 10 | Source/kiểm thử đạt; chưa rollout |
| Typed writes và human approval | 15 | Source/Minecraft thật đạt; chưa rollout/write consent CLI thật |
| Backup/restore, retention và aggregate status | 10 | Source/diễn tập database riêng đạt; chưa áp dụng production |
| Hạn mức dùng chung và nền scheduler/status an toàn | 3 | Source/PostgreSQL/workerd đạt; scheduler mặc định tắt, chưa chạy cloud |
| Rollout các phần mới và xác nhận client thật | 7 | Chưa hoàn tất |
| Nhiều host/tải, cảnh báo tới người nhận, DR thật và custody backup/key | 5 | Còn cần hoàn thiện/kiểm chứng |

Tổng source đã đạt 88 điểm. Ba điểm mới thuộc nhóm vận hành/tải 8 điểm trước đây; năm điểm còn lại chưa hoàn thành. **88% không có nghĩa production đã bật 88% tính năng.** Hồ sơ production gần nhất vẫn 001–004, Worker/Pages chỉ đọc. Source có 005–008; commit/push không tự publish hay áp migration.

Mới thêm admission giữa Worker, kiểm thử callback MCP chậm/SSE, bảo vệ revoke/rotation/receipt khi hết quota và scheduler quan sát/dọn có kiểm soát. Chưa provision credential, bật lịch cloud hoặc gửi cảnh báo. Backup/restore trên database riêng hỗ trợ source 30 bảng/8 migrations và schema cũ 23 bảng/4 migrations. Xem [hạn mức](CAPACITY_LIMITS.md), [scheduler](SCHEDULED_OPERATIONS.md) và [runbook](OPERATIONS_RUNBOOK.md) cho phạm vi bằng chứng.

Ước lượng có thể thay đổi. “Còn 12%” không biểu thị số ngày: rollout, nhiều host, tải và phục hồi thật có thể tốn nhiều thời gian hơn thêm code.

Bằng chứng chốt đợt 15–16/10: 136/136 Node/PostgreSQL, 14 main workerd có Chrome consent/SSE (một ca Minecraft thật skip), 3/3 scheduled workerd; bổ sung kiểm tra restore với lease/counter đã có dữ liệu. Không áp migration hoặc publish production.
