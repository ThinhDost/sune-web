# Gia hạn credential và phục hồi connector

Ngày 2026-10-10. Đây là **bản source mới, chưa deploy**. Production vẫn dùng migrations 001–004 và artifact trước đây. Bản này cần migration `005_connector_credential_rotation.sql`, cấp lại column grants cho `sune_runtime`, deploy Worker rồi mới phân phối connector mới. Không có lệnh quản trị hoặc thu phí.

## Kiến trúc và hợp đồng API

Artifact rotation 16,693 bytes ghi ở mốc này là bằng chứng lịch sử. Source hiện có thêm [approved operations 006](APPROVED_OPERATIONS.md), mặc định vẫn tắt ghi; hash/kích thước candidate mới ở tài liệu đó và LIVE_WORKSPACE.md. Cả 005/006 chưa triển khai, production vẫn chỉ đọc.

Giữ Worker stateless, PostgreSQL là nơi quyết định credential/binding hiện hành, Node connector giữ secret ở host. Không thêm queue, Durable Object hay dịch vụ mới cho một giao dịch đổi credential ngắn. Credential 256 bit do connector tạo; API chỉ lưu SHA256, không gửi lại secret mới trong response.

| Route | Xác thực và dữ liệu | Kết quả |
| --- | --- | --- |
| `GET /api/v1/connectors/{id}/identity` | Machine bearer hiện hành | Connector/connection/deployment/binding, generation, expiresAt, pollSeconds; không secret |
| `POST /api/v1/connectors/{id}/credential-rotations` | Machine bearer + `{rotationId,deploymentId,nextCredential}` | Metadata giống identity, generation + 1, hạn mới 7 ngày |
| `POST /api/v1/connectors/{id}/reports` | Chỉ machine bearer hiện hành | Giữ nguyên sequence tăng, 204; bearer cũ bị từ chối ngay |

Discord cookie và Agent OAuth token không được dùng thay machine bearer. Mọi route kiểm tra credential hết hạn, connection revoke, deployment và binding. `nextCredential` là 43 ký tự base64url được tạo từ 32 byte ngẫu nhiên, không nằm trong URL. Enroll response thêm deploymentId/generation theo cách tương thích với driver cũ.

## Giao dịch và phục hồi

1. Connector lưu `pendingRotation` gồm rotationId/credential mới vào settings riêng trước khi gọi API.
2. Worker khóa hàng connector/connection, kiểm tra bằng đồng hồ database sau khi lấy khóa.
3. Trong cùng giao dịch: đổi hash, tăng generation, đặt expiry, ghi receipt và sự kiện machine. Nếu một bước lỗi, tất cả rollback.
4. Receipt chỉ giữ hash cũ/mới và ý định hiện hành, một hàng cho mỗi connector. Trong 10 phút, bearer cũ được phép gửi lại **đúng rotationId, deploymentId và credential mới** để nhận cùng metadata. Không kéo dài expiry hoặc ghi thêm event. Bearer cũ không được report/identity/tạo rotation khác.
5. Connector xác minh metadata rồi lưu credential mới, bỏ pendingRotation. Nếu restart sau khi response bị mất, thử identity bằng credential mới trước. Khi đã được server chấp nhận, có thể phục hồi ngay cả sau khi receipt 10 phút hết hạn.
6. Nếu credential mới chưa được nhận, thử identity bằng credential cũ và gửi lại đúng pending intent. Nếu cả hai bị từ chối, dừng; không tự tái đăng ký hoặc làm sống lại connection bị revoke.

Hai request cùng ý định đồng thời trả cùng kết quả với một event. Hai ý định khác nhau dùng cùng bearer chỉ có một winner. Rotation tiếp theo thay receipt cũ và chặn retry thế hệ trước. Tối đa một rotation mới mỗi phút/connector; 429 có `Retry-After: 60`. Generation không đổi deployment, binding, report sequence hay Agent grant.

`connector_credential_events` là nhật ký append-only, actor là connector_id, không gán cho người đã enroll một hành động do machine thực hiện. Runtime được UPDATE đúng các cột credential cần thiết và receipt, không sửa deployment/state/tenant, audit hoặc DDL. Receipt có dung lượng giới hạn; retention của lịch sử events vẫn thuộc phần vận hành sau.

## Chạy và xử lý lỗi

Connector tự gia hạn khi còn không quá 24 giờ, hạn mỗi lần là 7 ngày. Settings cũ có connectorId/credential/deploymentId/sequence được nâng metadata bằng identity khi khởi động. Settings đã enrolled mà thiếu deploymentId bị từ chối; không tự tạo identity khác.

```powershell
# Trong backend, với settings ở thư mục riêng có ACL phù hợp.
node dist/scripts/connector.js .local/connector/settings.json
# Đổi credential chủ động và gửi một báo cáo.
node dist/scripts/connector.js .local/connector/settings.json --rotate --once
# Chỉ phục hồi lock còn sót khi PID sở hữu đã chết; PID sống/không rõ bị chặn.
node dist/scripts/connector.js .local/connector/settings.json --recover-lock --once
```

401/403/409 và lỗi schema/cấu hình kết thúc tiến trình để operator xử lý. Mất mạng, timeout, 408/429/5xx thử lại với exponential backoff và jitter, tối đa 120 giây; numeric Retry-After cũng được giới hạn 120 giây. Mỗi lần report mới lấy observation mới và sequence mới. SIGINT/SIGTERM hủy HTTP/wait; RCON có timeout 5 giây. Dữ liệu cũ vẫn stale/unavailable, không thay bằng mẫu hoặc suy ra Minecraft offline.

Settings được ghi qua file tạm cùng thư mục, sync rồi rename. Đường settings được canonicalize để alias không tạo lock thứ hai. `.lock` dùng exclusive create. Phục hồi explicit được serialize riêng; chỉ xóa lock khi PID không tồn tại, PID reuse/permission-denied đều fail closed. Nếu process crash đúng lúc recovery còn để lại `.lock.recovery`, cần operator kiểm tra/dọn file đó thủ công; không tự xóa lock chưa biết chủ. Normal exit dọn lock.

Node mode 0600 có ý nghĩa trên POSIX; Windows vẫn cần ACL thư mục. Temp files có thể còn sau crash và cũng chứa secret. Cơ chế này kiểm chứng **process crash/lost response**, không cam kết chống mọi mất điện/filesystem/hardware failure. Không sao chép settings để chạy hai connector; lock chỉ có phạm vi file/máy, không phải distributed lock.

## Giới hạn bảo mật và phát hành

Rotation không sửa một host đã bị chiếm quyền: người có credential hiện hành có thể tự gia hạn. Nếu nghi lộ, admin revoke connection trước; bảo vệ/đổi credential RCON ở host và enroll một draft mới. Rotation không xác thực vật lý thế giới Minecraft và không cấp quyền mới cho Agent.

Không gia hạn sau expiry, kể cả để phục hồi: host nghỉ quá 7 ngày cần admin enroll lại draft mới. Initial enrollment vẫn là single-use, credential do server trả một lần; mất response claim trước khi settings lưu được credential cũng cần draft/code mới. Cơ chế phục hồi mới xử lý rotation, không thay đổi hạn chế này.

Thứ tự rollout khi được yêu cầu: backup/restore hiện tại → migration 005 + grants → Worker mới → kiểm tra API/revoke → Pages với artifact mới → nâng connector trong private settings → kiểm thử host/Agent thật. Driver cũ vẫn report bằng credential hiện hành nhưng không tự renew. Không rollback Worker về code cũ sau khi đã phân phối driver cần identity/rotation routes. Git push không deploy, không tự gọi Neon production.

## Kiểm chứng

**Kết quả:** 80/80 Node/PostgreSQL tests đạt. Bộ workerd đầy đủ đạt 13, bỏ qua một ca Minecraft thật; ca đó chạy riêng với artifact và Minecraft Java 1.21.11/Java 21 và đạt. Chrome consent regression nằm trong 13 ca, không bị skip. Worker dry-run biên dịch 21 validators/28 serializers, không publish. Pages candidate có 137 files, hash artifact khớp, không có private settings/database files.

Ca PostgreSQL kiểm tra upgrade từ 004 giữ nguyên dữ liệu, tenant/binding/expiry/revoke, retry/races, rate limit, sequence và rollback nếu event insert thất bại. Ca subprocess cố ý commit rotation rồi cắt socket trước response; một ca khác **SIGKILL đúng process connector sau commit** để giữ lại lock thật. Restart sau khi receipt hết hạn vẫn xác minh credential mới và phục hồi dead-PID lock; auto-renew, live locks, pending bị revoke và log không chứa secret cũng đạt. Fixture freshness dùng thời gian trên API clock lùi 1 giây để tránh timestamp tương lai do lệch nhỏ với PostgreSQL; không nới quy tắc freshness production.

workerd/MCP kiểm tra schema biên dịch và Agent grant còn dùng được sau machine rotation. Ca Minecraft thật chạy file standalone SHA256 `75b746190705339a0b1a426c6f46cad17c2ea0f36500bee0afce20ee0b0e45ff`: enroll → RCON list → upload → register/activate → OAuth/MCP → đổi credential → đọc tiếp bằng cùng Agent token → revoke chặn upload/MCP. Minecraft có 0 người chơi; process thử được dừng bằng stdin, world giữ lại. Không dùng production credentials, không kiểm chứng rotation trên cloud/Antigravity thật, nhiều host, tải, người chơi join hoặc mất điện.

Nguồn: [PostgreSQL row locks](https://www.postgresql.org/docs/18/explicit-locking.html), [clock_timestamp và thời gian giao dịch](https://www.postgresql.org/docs/18/functions-datetime.html#FUNCTIONS-DATETIME-CURRENT), [Node FileHandle.sync](https://nodejs.org/docs/latest-v24.x/api/fs.html#filehandlesync).
