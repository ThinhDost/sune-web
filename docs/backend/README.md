# Sune backend — thiết kế và trạng thái triển khai

Ngày cập nhật: 2026-10-10. Backend đã chạy **production Workers + Hyperdrive + Neon PostgreSQL**, cung cấp session và API theo workspace. Frontend có đăng nhập Discord trực tiếp; người dùng đã xác nhận consent, đăng xuất và đăng nhập lại thật trên website public. 53 tests Node và 6 tests workerd đạt. Sune là SaaS cung cấp MCP Server cho các host Minecraft; live MCP/Minecraft vẫn là phần tiếp theo.

- [Trạng thái triển khai](IMPLEMENTATION_STATUS.md): route thực, cách kiểm chứng, giới hạn và đầu vào còn cần.
- [API vòng đời kết nối](CONNECTION_LIFECYCLE.md): phần mới đã xây, kiểm thử local; draft/check/register/server/instance, chưa deploy hoặc kết nối Minecraft thật.
- [Agent OAuth/MCP](AGENT_OAUTH_MCP.md): gateway chỉ đọc, consent/PKCE, replay guards và quản lý grants; đã kiểm thử local, chưa deploy.
- [Connector chỉ đọc](CONNECTOR_PROTOCOL.md): enrollment/report, RCON private và cách chạy lại kiểm thử Minecraft thật trên Windows; 72 Node và 13 workerd tests đạt, chưa deploy cloud.
- [Workspace/API và phân phối connector](LIVE_WORKSPACE.md): source frontend nối API, explicit demo, 56 Chrome layout cases và file Node độc lập đã thử Minecraft thật; chưa publish hoặc xác minh Antigravity CLI.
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
