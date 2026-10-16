# Hồ sơ staging — 2026-10-16

## Mốc mã nguồn đã kiểm chứng

- Build TypeScript đạt; 136/136 hồi quy backend/PostgreSQL đạt.
- 51/51 kiểm thử mới đạt: release target 13, database 5, nâng schema 3, Cloudflare 14, artifact 8, operations staging 8.
- 17/17 kiểm tra gateway/đóng gói/audio đạt; bộ audio trong đó bao phủ 11 trường hợp.
- API và operations Worker dry-run với cấu hình staging đạt.
- Diễn tập004→008 dùng dữ liệu tổng hợp, archive đã lưu/restore quarantine, giữ dữ liệu cũ và MCP client qua rotation.
- Giữ nguyên frontend layout và playlist chưa commit. Gói staging dùng playlist HEAD đã commit.

## Hạ tầng thực tế

Đã provision Pages project, OAuth KV, Hyperdrive và database sune_staging với 30 bảng/8 migrations. Runtime role sune_runtime_staging; Hyperdrive tắt cache, TLS verify-full, connection limit 5. Người dùng đã tạo app Discord Sune Staging/callback và lưu secret riêng; cấu hình deploy đã qua guard input/hash.

Reader sune_ops_staging_reader kết nối Neon qua TLS xác minh, status ok, không có connector hoặc operation. Không cấp quyền kết nối production; không bật retention apply. Cấu hình Cron mới được build, chưa có bằng chứng invocation cloud.

Đọc lại production: sune_production vẫn 23 bảng/4 migrations 001–004, một workspace/một connector còn hiệu lực; Worker production chưa thay đổi.

## Đang chờ ở thời điểm commit mốc mã nguồn

Publish API/Pages/operations staging và kiểm tra HTTP/Cron thật; người dùng tự Discord staging consent, connector/Agent staging và write approval. Đây chưa là cổng B hoàn tất, chưa là nâng production.

Production migration còn chờ backup thật đã phục hồi thử và bản archive/key ngoài máy. Chưa triển khai alert delivery, backup tự động, remote DR cutover hoặc nhiều host độc lập.

Hồ sơ chi tiết/hash/resource proof riêng ở backend/.local/releases, không chứa raw secret trong tài liệu công khai. Xem [runbook](STAGING_RELEASE.md), [custody](BACKUP_CUSTODY.md) và [tiến độ](PROGRESS.md); private beta vẫn khoảng 88%.
