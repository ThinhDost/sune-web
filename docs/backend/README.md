# Tài liệu backend Sune

Mục lục các tài liệu kỹ thuật của backend (Cloudflare Workers + PostgreSQL/Neon). Mã nguồn nằm ở [`backend/`](../../backend/README.md), hợp đồng API dạng máy đọc ở [`backend/openapi.json`](../../backend/openapi.json).

## Thiết kế và hợp đồng

- [Kiến trúc backend/MCP](ARCHITECTURE.md): ranh giới dịch vụ, dữ liệu, phân quyền.
- [Hợp đồng API v1](API_CONTRACT.md): DTO, endpoint, trạng thái nghiệp vụ, lỗi.
- [API vòng đời kết nối](CONNECTION_LIFECYCLE.md): draft, check, register, server, MCP instance.
- [Agent OAuth/MCP](AGENT_OAUTH_MCP.md): OAuth2 + PKCE, consent, grants và thu hồi.
- [Connector](CONNECTOR_PROTOCOL.md) và [xoay vòng credential](CONNECTOR_ROTATION.md): enrollment, báo cáo, RCON nội bộ.
- [Thao tác có phê duyệt](APPROVED_OPERATIONS.md): write scope riêng, duyệt thủ công, outbox.
- [Hạn mức dùng chung](CAPACITY_LIMITS.md) và [scheduler](SCHEDULED_OPERATIONS.md).
- [Workspace/API trên frontend](LIVE_WORKSPACE.md).

## Cài đặt và triển khai

- [Neon database](NEON_DATABASE_SETUP.md)
- [Discord OAuth](DISCORD_OAUTH_SETUP.md)
- [Mục tiêu release](RELEASE_TARGETS.md), [staging](STAGING_RELEASE.md) và [production](PRODUCTION_DEPLOYMENT.md)

## Dùng thử

- [Kết nối Antigravity CLI](ANTIGRAVITY_QUICKSTART.md)
- [Chạy demo cục bộ trên Windows](LOCAL_DEMO_GUIDE.md)
- Tài liệu demo khác nằm ở [`docs/demo/`](../demo/).
