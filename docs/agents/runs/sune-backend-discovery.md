# Sune backend discovery — 2026-10-05

## Mục tiêu và ranh giới

Đọc AGENTS.md, README gốc, README frontend và FRONTEND_QA.md; khảo sát mã nguồn; đề xuất backend/MCP và hợp đồng API thay dữ liệu mô phỏng. Đợt đầu là đặc tả, chưa triển khai runtime hoặc sửa frontend. Người dùng cho phép kiểm tra, commit và push sau mỗi phần hoàn tất.

Thay đổi có sẵn: `sune-preview/assets/music/playlist.js`. Ghi nhận hash SHA-256 toàn bộ frontend trước công việc ở file tạm ngoài repo; kiểm tra lại trước commit. Chỉ stage tệp thuộc đợt này.

## Điều phối

| ID | Nhiệm vụ | Chủ sở hữu | Phụ thuộc | Phạm vi ghi | Trạng thái |
| --- | --- | --- | --- | --- | --- |
| T01 | Khảo sát dữ liệu và hành vi frontend | frontend_inventory | Nguồn frontend và tài liệu đã đọc | docs/backend/SOURCE_SURVEY.md | accepted |
| T02 | Rà soát kiến trúc backend/MCP và nguồn official | backend_architecture | Nguồn frontend và tài liệu đã đọc | Chỉ đọc | accepted |
| T03 | Tích hợp kiến trúc và hợp đồng API | main | T01/T02 đã được đánh giá | docs/backend trừ SOURCE_SURVEY.md, .gitignore, README.md, log này | accepted |
| T04 | Rà soát hợp đồng độc lập và re-review | backend_architecture | T03 draft sẵn sàng | Chỉ đọc | accepted |

Không tác nhân con nào được đổi branch/worktree, commit/push hoặc tạo thêm tác nhân. Mỗi tệp chỉ có một chủ sở hữu ghi tại một thời điểm. Truyền mục tiêu/đầu ra/phạm vi/tiêu chí và nhận báo cáo theo các mẫu của dự án.

## Kiểm chứng dự kiến

- Đối chiếu các field/action/permission và cơ chế async với nguồn thật.
- Rà soát tenant scope, freshness, unsupported capabilities, approval replay, idempotency, timeout sau dispatch và cancellation.
- Kiểm tra link nội bộ, diff và hash frontend; xác nhận playlist vẫn dirty, không staged.
- Commit chỉ tài liệu và whitelist cần thiết; push lên origin/main, xác minh SHA remote.

## Kết quả thực tế

- T01 tạo SOURCE_SURVEY.md; main đối chiếu line evidence và đọc nội dung thật. T02 là khảo sát chỉ đọc, không thay file.
- T04 nêu 6 findings: MCP write idempotency, worker crash sau dispatch, default policy chưa rõ, approval invalidation transition, intent digest canonicalization và capability feature flags. Main sửa trong tệp sở hữu; re-review xác nhận cả 6 đã giải quyết, không còn finding bắt buộc trong phạm vi proposal.
- Kiểm tra Node.js trên 4 tài liệu backend + README gốc: 37 liên kết local tồn tại và thuộc tập tệp được publish; một fenced JSON example parse thành công. Example là projection các field chính, chưa có schema executable để validate DTO đầy đủ.
- Kiểm tra SHA-256 và số lượng: toàn bộ 88 tệp frontend giống baseline, bao gồm playlist đang dirty. `git diff --check` không có lỗi whitespace.
- Whitelist chỉ thêm docs/backend; ảnh tham chiếu, skills và tài liệu agents local khác tiếp tục ignored. Log này được stage bằng đường dẫn exact với `git add -f`, không đưa các run cũ vào repo. SOURCE_SURVEY dùng code paths cho AGENTS/architecture local, tránh link hỏng khi publish.
- Không chạy lại browser QA vì không sửa frontend. Không có runtime/schema executable, DB migrations, adapter thật, identity provider hoặc MCP client test; không báo backend live đã hoàn tất.
- Đầu ra đợt 0 đủ để review và dùng làm đầu vào milestone skeleton/OpenAPI. Các quyết định host, adapter, provider auth và deployment còn dành cho milestone tương ứng.

Main chỉ commit tập 7 tệp của đợt khảo sát, với message `Document Sune backend architecture and API contract`, rồi push origin/main theo yêu cầu. SHA và kết quả push được xác nhận qua Git và báo trong câu trả lời bàn giao, không ghi hash tự tham chiếu vào log.
