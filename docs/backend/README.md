# Sune backend — thiết kế và trạng thái triển khai

Ngày cập nhật: 2026-10-10. Backend **production Workers + Hyperdrive + Neon PostgreSQL** đã có session, API theo workspace, lifecycle, OAuth/MCP chỉ đọc và connector enrollment/report. Frontend dùng API, mẫu chỉ ở explicit demo. Người dùng đã xác nhận Discord login/logout và instance ready sau enrollment Minecraft thử; người dùng đã xác nhận Antigravity OAuth/đọc thật, thu hồi grant chặn yêu cầu mới và dashboard khớp. Xem [kết quả và giới hạn](READONLY_ACCEPTANCE.md). Mốc connector đạt 72 Node và 13 workerd tests; xem [bằng chứng rollout](PRODUCTION_DEPLOYMENT.md) cho bản production và bản sửa CSRF.

Bản source tiếp theo có [gia hạn credential và phục hồi connector](CONNECTOR_ROTATION.md), migration 005, **chưa triển khai production**. Nhật ký học tập/kiến trúc/dataflow ở [knowledge.md](../../knowledge.md), mục 20.

Source mới còn có [approved operations](APPROVED_OPERATIONS.md), migration 006, và [công cụ vận hành](OPERATIONS_RUNBOOK.md), migration 007. Kiểm chứng mới nhất đạt 102 Node/PostgreSQL và 13 workerd cases; backup/restore được diễn tập trên database riêng, retention chưa chạy trên production. [Tiến độ private beta](PROGRESS.md) khoảng 85%; 005–007 chưa rollout. `knowledge.md` mục 21–22 giải thích kiến trúc, dataflow và kiến thức bảo mật cho người mới.

- [Trạng thái triển khai](IMPLEMENTATION_STATUS.md): route thực, cách kiểm chứng, giới hạn và đầu vào còn cần.
- [Tiến độ và phạm vi 100%](PROGRESS.md): trọng số các mốc, source khác production và việc còn lại.
- [Runbook vận hành](OPERATIONS_RUNBOOK.md): backup mã hóa, restore có quarantine, role riêng, retention và status tổng hợp; source chưa rollout.
- [Kiểm chứng MCP chỉ đọc](READONLY_ACCEPTANCE.md): Antigravity thật đọc/thu hồi, dashboard khớp và giới hạn của lần thử một host.
- [API vòng đời kết nối](CONNECTION_LIFECYCLE.md): draft/check/register/server/instance đã deploy và dùng với host thử.
- [Agent OAuth/MCP](AGENT_OAUTH_MCP.md): gateway chỉ đọc, consent/PKCE, replay guards và quản lý grants đã deploy; client thật đã xác nhận đọc và thu hồi quyền.
- [Connector chỉ đọc](CONNECTOR_PROTOCOL.md): enrollment/report, RCON private, artifact public và kiểm thử Minecraft thật trên Windows.
- [Thao tác có phê duyệt](APPROVED_OPERATIONS.md): source 006, write scope riêng, human approval, SQL outbox, local journal và unknown; chưa triển khai production.
- [Workspace/API và phân phối connector](LIVE_WORKSPACE.md): frontend API đã publish, explicit demo, 56 Chrome layout cases và artifact đã gửi report thật qua HTTPS.
- [Lộ trình hoàn thành MCP](MCP_DELIVERY_PLAN.md): sáu mốc từ connection APIs tới connector/MCP MVP và SaaS; client đầu tiên Antigravity, không phụ thuộc quyền quản lý PikaMC.
- [Chạy backend](../../backend/README.md), [OpenAPI 3.1 thực](../../backend/openapi.json), [kiến thức cho người mới](../../knowledge.md).
- [Workers + PostgreSQL](WORKERS_POSTGRES_PLAN.md): kiến trúc đã chọn, database Neon đề xuất, cách tạo và vào xem dữ liệu.
- [Neon database setup](NEON_DATABASE_SETUP.md): kết nối đã xác minh, 16 bảng đã tạo, CLI chỉ đọc/migration và ranh giới Neon Auth.
- [Discord OAuth setup](DISCORD_OAUTH_SETUP.md): đăng nhập trực tiếp đã xây, callback local, lệnh thử riêng, bảo vệ session và giới hạn trước public.
- [Production deployment](PRODUCTION_DEPLOYMENT.md): tài nguyên đã publish, runtime role, TLS, private gateway, kiểm chứng và cách xem database production.
- [MCP Antigravity review](PIKAMC_MCP_REVIEW.md): hai tool được báo cáo, giới hạn và mapping an toàn.

- [Khảo sát mã nguồn](SOURCE_SURVEY.md): dữ liệu mô phỏng, điểm nối và các bất biến cần giữ.
- [Kiến trúc backend/MCP](ARCHITECTURE.md): ranh giới dịch vụ, dữ liệu, phân quyền và lộ trình.
- [Hợp đồng API v1](API_CONTRACT.md): DTO, endpoint, trạng thái nghiệp vụ, lỗi và cách thay dữ liệu mẫu.
- [PikaMC và Cloudflare](PIKAMC_CLOUDFLARE.md): tận dụng MCP upstream đã có, chọn topology Cloudflare và các đầu vào còn thiếu.
- [SaaS blueprint](SAAS_BLUEPRINT.md): thiết kế hiện hành cho workspace, MCP instance, client grants, connector enrollment, quotas, usage và lộ trình.
- [Frontend SaaS review](FRONTEND_SAAS_REVIEW.md): khảo sát mã nguồn ngày 2026-10-08, phần đã cập nhật và điểm tích hợp backend.

Khảo sát ngày 2026-10-05 giữ nguyên frontend. Đợt ngày 2026-10-08 cập nhật frontend theo mô hình SaaS, gồm màn hình MCP Servers và hai cách kết nối host; toàn bộ dữ liệu vẫn mô phỏng. Playlist chưa commit của người dùng được giữ nguyên và loại khỏi commit. Hợp đồng mô tả hành vi tương lai; những URL ví dụ chưa hoạt động. SaaS blueprint cập nhật topology Cloudflare Pages hiện có và mở rộng hợp đồng v1; mỗi phần triển khai được tác nhân chính kiểm chứng, commit và push riêng.

## Source cập nhật 2026-10-15

[Hạn mức dùng chung](CAPACITY_LIMITS.md) và [scheduler riêng](SCHEDULED_OPERATIONS.md) bổ sung 008, tổng 30 bảng/8 migrations. Chưa rollout 005–008; scheduler mặc định tắt/observe, chưa gửi cảnh báo. Tiến độ source private beta khoảng 88%; knowledge mục 23–24 giải thích kiến trúc/dataflow/bảo mật. Phần trên ghi bằng chứng các mốc trước.

## Kế hoạch thực hiện tiếp theo

[NEXT_RELEASE_PLAN.md](NEXT_RELEASE_PLAN.md) chốt tám mốc từ công cụ staging/release, rehearsal/backup, rollout 005–008, Antigravity có phê duyệt tới scheduler/cảnh báo/DR/nhiều host. Điểm bắt đầu là tách staging khỏi target production cố định. Đây là kế hoạch, không làm tăng tiến độ hay tự kích hoạt triển khai.
