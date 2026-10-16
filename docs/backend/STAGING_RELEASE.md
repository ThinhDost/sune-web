# Staging Sune — 2026-10-16

Mốc A–B của [kế hoạch](NEXT_RELEASE_PLAN.md). Staging dùng database mới rỗng; production tiếp tục bản chỉ đọc 001–004.

| Thành phần | Staging |
| --- | --- |
| Origin | https://sune-web-staging.pages.dev |
| API / Pages | sune-api-staging / sune-web-staging |
| Database / runtime role | sune_staging / sune_runtime_staging |
| Hyperdrive / OAuth KV | sune-staging / sune-agent-oauth-staging |
| Discord application | Sune Staging |
| Operations Worker / LOGIN | sune-operations-staging / sune_ops_staging_reader |

Database staging có migrations 001–008, 30 bảng, không sao tài khoản/session/grant/connector production. Cùng tài khoản Cloudflare và Neon project vẫn dùng chung một số hạn mức/hạ tầng và quyền quản trị.

## Chuẩn bị

Sau build, chạy từ backend:

```powershell
node dist/scripts/release-database.js --environment staging --database sune_staging --prepare
node dist/scripts/release-cloudflare.js --environment staging --prepare
```

Công cụ chỉ nhận target staging tường minh. Database dùng input quản trị riêng trong .env.setup, lưu runtime/signing keys ở .env.staging và giữ Discord người dùng đang điền. Mật khẩu được lưu trước CREATE ROLE; không tự xoay role đã tồn tại. Quyền runtime không bao gồm sở hữu schema/database hoặc tạo/migrate.

Cloudflare helper đối chiếu tài nguyên hiện có, tạo những resource staging còn thiếu, không sửa resource sai target hoặc publish Worker. Hyperdrive tắt query cache, giới hạn 5 kết nối origin, TLS verify-full/CA fingerprint. Discord callback là https://sune-web-staging.pages.dev/auth/callback; secret chỉ điền file riêng.

Thiếu input hoặc input đổi trong lúc chuẩn bị: readiness=false, không tạo placeholder để publish. Journal hash cho phép chạy lại sau ghi dở; tệp lạ bị từ chối. Trước deploy phải đọc lại input và hash config/secrets, không tin cờ sẵn sàng cũ.

## Build và publish

1. Build, kiểm thử hồi quy và Worker dry-run. Đối chiếu schema/checksum, role và resource/bindings thật; syntax ID/config chưa đủ bằng chứng.
2. Ghi hash bytes artifact thật cùng Git revision. Giữ playlist chưa commit của người dùng; gói thử dùng bản playlist đã commit, không sửa tệp nguồn.
3. API: dùng cấu hình sinh riêng dưới backend/.local/releases và Wrangler deploy --secrets-file để upload đúng code/secret staging cùng lượt.
4. Pages: Prepare-Pages.ps1 -Environment staging -Destination <fresh-directory>. Sidecar <directory>.release.json nằm ngoài upload directory.
5. Wrangler Pages phiên bản pin không nhận --config: dùng control directory riêng chứa wrangler.jsonc, chọn bằng --cwd, project sune-web-staging, branch main, và artifact directory tuyệt đối. SUNE_API phải bind sune-api-staging. Không tự dò cấu hình production.

Gateway đóng origin/API theo môi trường và chặn preview/cross-environment. Không đổi thiết kế giao diện hoặc đưa secret vào JavaScript trình duyệt.

## Chấp nhận

- HTTP: health/readiness/providers/session, OAuth start/callback recovery, audio range và preview rejection; chỉ ghi status/header an toàn.
- Người dùng tự Discord staging sign-in/logout/login, tạo workspace/connector/instance thử riêng.
- Antigravity consent staging riêng: đọc trạng thái/người chơi, rotation/retry, thu hồi. Write cần grant mới, đúng policy và người dùng tự phê duyệt payload.
- Operations observe dùng reader riêng và Neon trực tiếp. Cấu hình Cron chưa chứng minh lượt thật: cần log status/TLS thành công trên cloud.
- Diễn tập prefix 004→008 dùng dữ liệu tổng hợp, archive lưu thật/restore quarantine riêng, so dữ liệu cũ/grants/MCP/rotation. Đây không phải backup production.

## Production và phục hồi

Giữ cổng production đóng đến khi archive thật đã phục hồi thử và archive/key có bản ngoài máy được bảo vệ riêng. [Chuẩn bị nơi giữ backup](BACKUP_CUSTODY.md).

Connector mới cần API có identity/rotation; không phân phối rồi rollback API về004. Rollback code không trả database/KV/credential về thời điểm cũ. Không phục hồi settings/journal cũ sau rotation hoặc tự retry lệnh unknown.

Xem [targets/preflight](RELEASE_TARGETS.md), [scheduler](SCHEDULED_OPERATIONS.md), [trạng thái](IMPLEMENTATION_STATUS.md) và [knowledge](../../knowledge.md). Kết quả cloud thực tế được ghi ở STAGING_ACCEPTANCE.md sau từng mốc; không suy ra hoàn tất từ công cụ hoặc checklist.

Dùng --outdir tuyệt đối khi build/deploy Worker. Kiểm tra entrypoint JavaScript có mặt và hash code/map thực tế; README timestamp của công cụ không thay thế bundle. Scheduler chọn runtime cloudflare tường minh để dùng SCRAM qua TLS xác minh; Node giữ channel binding.
