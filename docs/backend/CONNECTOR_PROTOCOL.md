# Sune connector chỉ đọc — 2026-10-10

Đã xây và kiểm chứng trên Minecraft Java **1.21.11**, Java **21**, Windows x64; API/migration 004 và artifact connector đã deploy. Artifact public đã enroll và gửi observations RCON thật qua HTTPS production, người dùng xác nhận instance ready. Connector không phụ thuộc PikaMC và chưa thực thi lệnh quản trị. Billing ngoài phạm vi. Xem [bằng chứng rollout](PRODUCTION_DEPLOYMENT.md).

## Luồng và ranh giới tin cậy

**Source mới ngày 2026-10-12, chưa publish:** [rotation 005](CONNECTOR_ROTATION.md) và [approved operations 006](APPROVED_OPERATIONS.md). `writeTools` là trường report tùy chọn, chỉ gồm `send_message`/`save_world`; connector bỏ trường đó khi `allowApprovedWrites` không phải true. Mặc định tiếp tục chỉ đọc. Khi operator bật, connector poll job đã được admin duyệt, lưu journal trước start/RCON và báo receipt; không có shell/raw console/lifecycle. Các route job yêu cầu credential machine hiện hành. Artifact mới chỉ phân phối sau migration/grants và Worker tương ứng; protocol chỉ đọc production dưới đây vẫn giữ nguyên.

```mermaid
sequenceDiagram
  participant Admin as Admin Sune
  participant API as Workers API / PostgreSQL
  participant C as Node connector cạnh Minecraft
  participant M as Minecraft RCON private
  participant AI as AI client OAuth
  Admin->>API: Tạo draft và mã enrollment
  C->>API: Claim mã một lần + deploymentId
  API-->>C: Credential riêng, chỉ trả một lần
  C->>M: RCON authenticate, command cố định list
  M-->>C: Số lượng / tên người chơi
  C->>API: HTTPS report, sequence tăng, binding version
  Admin->>API: Check, register server, activate instance
  AI->>API: OAuth consent / PKCE, MCP read
  API-->>AI: Observation đã lưu + provenance / freshness
```

Connector mở kết nối HTTPS **đi ra** Sune, polling 10 giây; RCON chỉ tới IPv4 private/loopback hoặc `::1`, không DNS/public IP. Password RCON nằm ở host, không gửi Sune. Backend không mở socket RCON tới URL khách hàng và không nhận shell/raw console command. Node 24 chạy bên cạnh Minecraft; panel chỉ có SFTP không tự chứng minh có quyền chạy Node. Docker không cần cho bản này.

`deploymentId` là UUID lưu bền của **cài đặt connector**, kết hợp credential/mã enrollment do workspace admin cấp. External identity là `connector:<deploymentId>`. Đây là dữ liệu do connector đã xác thực báo cáo; không phải chứng thực mật mã rằng một thế giới Minecraft cụ thể là duy nhất. Người giữ credential/settings có thể báo sai dữ liệu hoặc đổi đích RCON. Việc chuyển host phải là hành động quản trị được phép, tạo binding mới và cấp quyền Agent lại; plugin attestation là mở rộng tương lai.

## Wire contract thực

Xem [OpenAPI](../../backend/openapi.json); JSON không nhận field ngoài schema, request/response tối đa 16 KiB. Machine routes không dùng cookie/CSRF của dashboard; Origin khác canonical bị chặn khi có header. Không đặt credential trong URL.

| Route | Yêu cầu và kết quả |
| --- | --- |
| `POST /api/v1/workspaces/{wid}/connections/{cid}/enrollments` | Admin session/CSRF/Origin, `Idempotency-Key`, `If-Match`, `{}`. Chỉ connector draft chưa enroll. Trả id, bindingVersion, expiresAt và code; retry sau consume/expiry/revoke trả code null |
| `POST /api/v1/connectors/enroll` | `{code,deploymentId}`; code 43 ký tự base64url, UUID. Claim atomically một lần, recheck current role/binding. Trả connectorId, connectionId, bindingVersion, credential, expiresAt, pollSeconds=10 |
| `GET /api/v1/connectors/{id}/identity` | Bản source cần migration 005: machine bearer hiện hành; metadata không có secret, gồm deploymentId và generation |
| `POST /api/v1/connectors/{id}/credential-rotations` | Bản source cần migration 005: machine bearer và `{rotationId,deploymentId,nextCredential}`; đổi hash/hạn/generation atomically, receipt retry có giới hạn |
| `POST /api/v1/connectors/{id}/reports` | `Authorization: Bearer <machine credential>`; report dưới đây. Thành công 204; sai/expired/revoked credential/binding 401, replay/time regression 409 |

```json
{
  "version": 1,
  "sequence": "1",
  "deploymentId": "00000000-0000-4000-8000-000000000001",
  "connectionState": "connected",
  "observedAt": "2026-10-10T07:00:00.000Z",
  "sample": {"playersOnline": 0, "maxPlayers": 20, "players": []}
}
```

Sequence là decimal string tăng đơn điệu, tối đa PostgreSQL signed bigint; không nhất thiết liên tiếp. Connector lưu sequence trước khi gửi, nên response mất không làm gửi lại cùng số. Sample thành công phải mới trong 30 giây và không vượt tương lai quá 5 giây; timestamp thành công không được lùi kể cả đã có report lỗi xen giữa. Counts phải nhất quán. Tối đa 100 tên Java; danh sách thiếu/khác định dạng trả `players:null`, capability players không được quảng bá. `players:[]` chỉ chứng minh không có người chơi khi count bằng 0.

Report lỗi có `connectionState:"unreachable"`, `observedAt:null`, `sample:null`. Nó giữ nguyên sample/thời điểm thành công cũ và đánh stale/unreachable. Mất RCON không chứng minh Minecraft offline. TPS, RAM, CPU, software, world, UUID/ping/role player và logs chưa có nguồn thật nên unsupported/null. Server registration không tự tạo observation; report tiếp theo mới cập nhật server đã bound đúng deployment/version.

## Credentials và quyền

Migration `004_connector_observations.sql` thêm enrollment, machine identity và latest report; observation lưu binding version. Mã enrollment ngẫu nhiên 256 bit sống 10 phút, được hash để lookup và mã hóa bằng key riêng dẫn xuất từ flow key để retry admin có kiểm soát. Claim xóa ciphertext. Machine credential ngẫu nhiên 256 bit chỉ lưu hash ở PostgreSQL, sống 7 ngày và chỉ có quyền report cho connection/deployment của nó.

Connection revoke chặn upload và MCP ngay khi database được kiểm tra; thay binding chặn credential/observation cũ. Issuer phải còn admin lúc claim; sau claim, machine identity độc lập với phiên Discord của issuer. **Production vẫn ở migration 004**, chưa tự renew và cần draft mới khi hết hạn/mất response enroll. **Source mới có migration 005** và [gia hạn/rotation có phục hồi](CONNECTOR_ROTATION.md): tự đổi khi còn ≤24 giờ, bearer cũ mất quyền report ngay, retry đúng ý định không kéo dài hạn. Runtime được UPDATE đúng cột credential cần thiết, không sửa tenant/deployment/state hoặc audit. Chưa có retention/monitoring/backup đầy đủ.

## Chạy connector

Build trong `backend` với Node 24: `npm ci --ignore-scripts`, `npm run build`. Tạo file riêng trong thư mục được bảo vệ, **ngoài Git**:

```json
{
  "origin": "https://YOUR_SUNE_ORIGIN",
  "rconHost": "127.0.0.1",
  "rconPort": 25575,
  "rconPassword": "YOUR_PRIVATE_RCON_PASSWORD",
  "enrollmentCode": "YOUR_SHORT_LIVED_ENROLLMENT_CODE"
}
```

Ví dụ dùng placeholder, cần thay bằng Sune origin và settings riêng thực tế. Chạy `node dist/scripts/connector.js .local/connector/settings.json`; thêm `--once` để gửi một report rồi thoát. Source mới cần backend migration 005, thêm `--rotate` để đổi chủ động, `--recover-lock` để kiểm tra PID đã chết trước khi dọn lock. File lưu atomically deploymentId, credential, sequence, expiry/generation và pendingRotation khi cần; enrollment code bị xóa. Chỉ chạy một process cho mỗi file. Đọc [quy trình phục hồi và giới hạn](CONNECTOR_ROTATION.md) trước khi nâng driver.

HTTPS bắt buộc, không redirect. Loopback HTTP chỉ dùng trong test với `SUNE_CONNECTOR_LOCAL_TEST=true`, không dùng cho host public. Timeout RCON 5 giây, HTTP 8 giây, RCON frame/response bị giới hạn. Connector không log password/token/raw RCON response. Mode `0600` bảo vệ POSIX; **Windows cần ACL thư mục riêng**, không dựa vào mode bits. Không upload settings/password vào frontend, chat hoặc repo.

## Tái hiện kiểm thử Minecraft trên Windows

Trong `backend`:

```powershell
.\scripts\Initialize-Minecraft-Test.ps1
# Tự đọc EULA, tự sửa .local/minecraft-test/eula.txt nếu đồng ý.
.\scripts\Initialize-Minecraft-Test.ps1 -Download
npm run minecraft:test
```

Script tạo cấu hình riêng nếu chưa có, không ghi đè file hiện có; download chỉ sau EULA do người dùng chấp nhận. Minecraft lấy từ manifest Mojang, SHA1 khớp metadata; Java JRE 21 từ Adoptium, SHA256 khớp metadata. Download dùng timeout/checksum; file partial khác checksum được giữ để điều tra, không chạy. Java nằm trong `.local/minecraft-test/java21`, không đổi Java hệ thống/PATH. Directory ACL chỉ cấp user hiện tại, SYSTEM và Administrators. Minecraft game/RCON dùng loopback 25570/25576, không thêm firewall rule.

Test script kiểm tra port trống, checksum server và cấu hình loopback trước khi chạy; giới hạn RAM 1 GiB. Nó gửi `stop` qua stdin của đúng Java process do nó tạo sau test. World/config/runtime được giữ trong ignored `.local`, không phải dữ liệu production. Native PostgreSQL trong tests cũng là cluster tạm độc lập, không đọc credential Neon.

**Bằng chứng ngày 2026-10-10:** 72/72 Node/PostgreSQL tests; 13/13 workerd/PostgreSQL tests khi chạy Minecraft thật. Ca thật chạy binary connector Node ở chế độ once hai lần, claim code, đọc RCON `list`, gửi qua relay HTTP loopback vào bundle workerd, register/activate/consent và đọc status/players bằng MCP. Sau revoke, cả upload và MCP bị từ chối; connector process dọn lock và không in secret. Server thật có 0 người chơi lúc thử, không kiểm chứng một phiên join hay tải nhiều người. Tests khác kiểm tra packet fragmentation, auth failure, malformed frame, timeout, count/schema/credential/tenant/binding/replay/expiry và stale semantics.

Relay local phục vụ kiểm thử workerd, không phải bằng chứng TLS production. Sau rollout được yêu cầu, artifact 004 đã enroll/report qua HTTPS cloud và người dùng xác nhận Antigravity CLI thật Authenticate/đọc status/0 người chơi. Frontend live đã nối API; client revoke và dashboard matching cũng được người dùng xác nhận. Luồng chính một host đã đạt. Rotation mới đã có trong source, chưa rollout; vận hành còn các phần ở mốc 6. Existing-MCP PikaMC còn cần HTTPS/private route và binding rõ; connector này không gửi bearer tới HTTP PikaMC.

Nguồn artifact: [Minecraft server](https://www.minecraft.net/en-us/download/server), [Mojang version manifest](https://piston-meta.mojang.com/mc/game/version_manifest_v2.json), [Adoptium API](https://api.adoptium.net/).
