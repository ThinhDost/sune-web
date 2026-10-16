# Lộ trình hoàn thành dịch vụ MCP Sune

Ngày: 2026-10-10. Đây là lộ trình; [IMPLEMENTATION_STATUS.md](IMPLEMENTATION_STATUS.md) là nguồn trạng thái mã thực. Các API vòng đời mốc 1 đã được xây, xem [CONNECTION_LIFECYCLE.md](CONNECTION_LIFECYCLE.md); adapter thật và activation/client config đi cùng mốc 2–3. Client đầu tiên người dùng chọn là **Antigravity/Gemini đang dùng**; phải xác nhận sản phẩm/phiên bản khi kiểm thử, không mặc định Antigravity và Gemini CLI có cấu hình giống nhau. Người dùng yêu cầu hoãn thu phí: không xây payment/subscription ở đợt này.

## Mục tiêu và phần nền giữ lại

Admin đăng nhập Sune, kết nối một Minecraft server trong phạm vi quyền được cấp, tạo MCP endpoint của Sune và cho AI Agent của mình sử dụng những công cụ được phép. Không yêu cầu admin đứng tên thuê VPS, nhưng quyền quản trị server không tự cấp quyền cài phần mềm hoặc đổi mạng trên host.

Giữ Cloudflare Pages cho frontend, Workers cho API/MCP gateway và Hyperdrive + Neon PostgreSQL cho dữ liệu. Mốc 1–3 và dashboard dùng API đã deploy sau yêu cầu triển khai bản MCP chỉ đọc. Connector đã enroll/upload observations Minecraft thật qua HTTPS; người dùng xác nhận instance ready. Người dùng xác nhận Antigravity OAuth/đọc/thu hồi và dashboard khớp trên host thử. Multi-host integration còn cần thử riêng; dispatch ở mốc 5, vận hành ở mốc 6; billing hoãn. Giữ nguyên thay đổi frontend không thuộc từng mốc.

PikaMC là một nhánh existing-MCP tùy chọn. Người dùng được cấp hướng dẫn/SFTP, không sở hữu tài khoản hosting. Endpoint hiện chỉ được kiểm tra mạng không credential; chưa có HTTPS/private route đã xác minh. Không để quyền cấu hình host này chặn xây sản phẩm độc lập.

```mermaid
flowchart LR
  Admin[Admin hoặc người được ủy quyền] --> Web[Cloudflare Pages]
  Web --> API[Workers REST API]
  AI[Antigravity: AI client đầu tiên] --> Gateway[Workers MCP gateway]
  API --> Domain[Membership / grants / policy / operations]
  Gateway --> Domain
  Domain --> DB[(Neon qua Hyperdrive)]
  Connector[Sune connector cạnh Minecraft] -->|HTTPS outbound: enroll và observations| API
  Connector -->|RCON private hoặc loopback| MC[Minecraft thử nghiệm]
  Domain -. adapter tùy chọn: HTTPS đã xác minh .-> Existing[MCP host có sẵn]
  Existing -.-> OtherMC[Minecraft của host]
```

Mũi tên operations/existing-MCP còn là thiết kế đích; gateway/Agent OAuth và connector chỉ đọc đã deploy. Instance là binding logic trong gateway dùng chung, không phải một VPS/container mới cho mỗi khách hàng. Người dùng báo Antigravity CLI 1.3.2; binary đang cài báo 1.3.3. Minecraft thử riêng trên Windows đã được dùng ở mốc 3 và enrollment production.

## Mốc 1 — vòng đời kết nối và server

Xây API tạo draft connection, kiểm tra kết nối, đăng ký server qua kết quả kiểm tra đã xác minh, tạo/suspend/revoke MCP instance và cấu hình client. Dùng migrations mới, không sửa migration foundation đã áp dụng. Bổ sung dữ liệu enrollment/connector identities/client grants khi từng module cần.

Connection và server luôn thuộc một workspace. Mọi mutation kiểm tra membership/role, CSRF/Origin, idempotency và revision theo hợp đồng hiện hành. Creation/quota/binding/audit phải nhất quán trong transaction; không tin actor/role/server identity do request tự khai. Không activate instance chỉ vì có một URL hoặc SFTP credential. Quyền được cấp tiếp cho Agent phải nằm trong phạm vi admin đã được ủy quyền.

**Hoàn tất khi:** hai workspace không đọc/ghi chéo tài nguyên; retry không tạo bản sao; draft chưa xác minh không cấp endpoint hoạt động; revoke/đổi binding làm mất hiệu lực quyền tương ứng. Tests dùng doubles/fixtures phải có provenance rõ, không tạo host live giả trong production.

## Mốc 2 — MCP gateway và quyền của AI client

Thay route 501 bằng MCP transport trên Workers, ưu tiên Streamable HTTP và canonical typed tools hiện có trong `registry.ts`. Chỉ công bố tool đã có capability/provider thực; `tools/call` kiểm tra lại quyền dù tool đã được liệt kê. Tách handler MCP khỏi REST web session nhưng tái sử dụng domain/policy/database.

Bổ sung routing cố định cho `/mcp`, discovery và OAuth endpoints qua Pages service binding tới Worker, theo canonical origin đã cấu hình. Giữ đường asset/audio byte ranges, không buffer MCP stream hoặc nhận upstream URL tùy ý từ request. Pages preview không được dùng binding/credential production. Có thể tái sử dụng origin hiện có; domain riêng không phải điều kiện viết phần nền.

Discord xác thực người dùng dashboard. Luồng cấp quyền MCP xác thực AI client riêng: admin đăng nhập, chọn đúng instance/scopes, đồng ý rồi cấp grant/token có expiry và khả năng thu hồi. Discord token, web cookie và credential của host không trở thành token Agent. Token phải bound đúng resource/instance; gateway recheck membership/grant/policy hiện hành, không chỉ tin claim lúc phát hành.

Chọn/pin SDK MCP và OAuth implementation sau khi kiểm tra protocol/client matrix trên workerd; đánh giá thư viện chính thức thay vì tự viết cơ chế mật mã/OAuth. Cloudflare có Workers OAuth Provider Library và handler MCP; storage/bindings bổ sung của thư viện phải được quyết định và kiểm chứng khi tích hợp. Không coi ví dụ SDK là bằng chứng tương thích runtime hoặc revocation.

Antigravity docs mô tả remote `serverUrl`, OAuth discovery/DCR và custom headers. Mục tiêu là config chứa endpoint Sune và luồng OAuth Sune, không copy bearer token PikaMC. Kiểm thử client/phiên bản thực; Gemini CLI có profile khác (`httpUrl`) nếu cần hỗ trợ sau. Không đọc hoặc sao chép kho token của client để kiểm thử.

**Hoàn tất khi:** thiếu token/binding sai/hết hạn/bị revoke bị từ chối; không dùng token instance A cho B; consent/code không replay; discovery/scopes và công cụ đọc hoạt động với client test. Qua mocks mới chứng minh phần gateway, chưa chứng minh Minecraft integration.

Nguồn: [MCP authorization](https://modelcontextprotocol.io/specification/2026-07-28/basic/authorization), [MCP transport](https://modelcontextprotocol.io/specification/2026-07-28/basic/transports), [Cloudflare MCP authorization](https://developers.cloudflare.com/agents/model-context-protocol/protocol/authorization/), [Antigravity MCP](https://www.antigravity.google/docs/mcp), [Gemini CLI MCP](https://geminicli.com/docs/tools/mcp-server/).

## Mốc 3 — connector và một Minecraft server thử nghiệm thật

**Trạng thái:** Node connector/enrollment/report đã xây, hợp đồng ở [CONNECTOR_PROTOCOL.md](CONNECTOR_PROTOCOL.md). Đã kiểm chứng Minecraft Java 1.21.11 thật trên Windows qua RCON → binary connector → workerd/PostgreSQL → MCP; mốc này đạt 72 Node và 13 workerd tests. Server thử có 0 người chơi và được dừng sau test. Renewal/rotation đã được bổ sung trong source ở bước vận hành dưới đây, chưa rollout; PikaMC adapter chưa xây. Không deploy cloud trong mốc này.

Ưu tiên connector do Sune kiểm soát để triển khai nhánh khách hàng chưa có MCP. Thiết kế package Node/TypeScript chạy dưới tài khoản hạn chế cạnh Minecraft, trước hết trong môi trường phát triển do dự án kiểm soát. Package/runtime này còn là đề xuất; không mặc định mọi panel cho cài Node hoặc chạy tiến trình. Plugin Minecraft/panel adapter sẽ là các lựa chọn sau khi có target cụ thể.

Connector enroll bằng mã dùng một lần, bound workspace/draft connection, hết hạn và consume atomically. Nó nhận identity riêng có rotation/revocation; không dùng Discord session hay shared master token. Bước xác minh bind credential/enrollment với deployment Minecraft cụ thể; game display name không tự chứng minh identity. Định nghĩa wire schema/version, timeout, payload bounds và lỗi trước implementation.

MVP chỉ đọc: connector thu thập observations rồi gửi HTTPS outbound tới Sune. RCON chỉ private/loopback; mật khẩu RCON giữ ở host. Không cần mở cổng RCON/MCP public cho cách này. Gateway đọc observations có provenance/timestamp và fresh/stale/unavailable; dữ liệu gần thời gian thực theo nhịp thu thập, không hứa mỗi tool call chạm server tức thì. Chọn polling interval/freshness budget khi kiểm tra tải và hợp đồng read hiện hành.

Ban đầu xác minh status và danh sách người chơi trong runtime Minecraft đã chọn. TPS/CPU/RAM/logs chỉ có khi adapter hỗ trợ nguồn thật; RCON response không phải console history. Log tail cần quyền đọc đúng tệp đã cấu hình và giới hạn byte/dòng; không cấp filesystem/shell tùy ý cho AI. Capability thiếu giữ unsupported/null thay vì dữ liệu mẫu.

Nếu có một existing MCP HTTPS/private được chủ thể có quyền cung cấp, có thể thêm adapter thứ hai: bounded discovery, verify server binding và exact typed mapping. Không proxy `minecraft_command` raw hoặc fetch URL khách hàng tùy ý; giữ SSRF guard, DNS/redirect/TLS checks theo blueprint.

**Hoàn tất khi:** dữ liệu từ Minecraft thật xuất hiện đúng workspace/server qua API và MCP; host ngắt kết nối phản ánh stale/unavailable; sai credential/binding/replay bị từ chối; revoke connector chặn upload tiếp. Chỉ thử trên môi trường được phép, không dùng host PikaMC làm mặc định. Windows test host đã dùng theo lựa chọn của người dùng; một host mới khác vẫn cần xác định quyền chạy connector/runtime/tài nguyên trước khi cài.

## Mốc 4 — nối dashboard vào dữ liệu thật và chốt MVP chỉ đọc

**Trạng thái:** [Workspace](LIVE_WORKSPACE.md) đã nối API, qua browser mock flow/56 layout cases và publish cùng backend/migrations/OAuth KV. Artifact đã enroll/upload observations thật qua HTTPS production; người dùng xác nhận instance ready. Người dùng đã xác nhận Antigravity OAuth/status/0 người chơi, thu hồi grant chặn request mới và dashboard vẫn khớp/dữ liệu mới. Luồng chính một host đã đạt; hai host production độc lập chưa kiểm chứng. Xem [kết quả và giới hạn](READONLY_ACCEPTANCE.md); rollout evidence ở [PRODUCTION_DEPLOYMENT.md](PRODUCTION_DEPLOYMENT.md).

Thay nguồn mẫu trong luồng thêm server/MCP configuration/status/players bằng API đã hoàn thành, giữ thiết kế frontend hiện tại. Hiển thị loading, empty, expired session, unavailable/stale và lỗi kết nối rõ ràng. Khi đổi selected server, không để response cũ ghi đè server mới. Không fallback sang fixtures trong live mode. Logs và tính năng không hỗ trợ phải có trạng thái đúng capability.

**MVP chỉ đọc hoàn tất khi:** admin đăng nhập Discord → đăng ký connector/server → activate endpoint → cho Antigravity quyền đọc → Agent đọc đúng Minecraft server → dashboard hiện cùng observations → admin thu hồi quyền và các yêu cầu mới bị chặn. Chạy với ít nhất hai workspace để chứng minh isolation; chưa quảng bá thao tác quản trị hoặc thanh toán chưa xây.

## Mốc 5 — thao tác quản trị có kiểm soát

**Đã xây trong source ngày 2026-10-12, chưa deploy:** migration 006, typed `send_message`/`save_world`, OAuth write scope riêng, policy/decision APIs, giao diện phê duyệt, SQL transactional outbox, outbound job polling, start permit một lần và local recovery journal/receipt. [Hợp đồng và giới hạn](APPROVED_OPERATIONS.md). Kiểm chứng Node/PostgreSQL, workerd/Chrome, crash thật và hai lệnh trên Minecraft local; không mở lệnh lifecycle/raw console. Production vẫn migrations 001–004/chỉ đọc; cần rollout riêng cho 005/006 và xác nhận write consent bằng Antigravity thật.

Thêm operation/approval, transactional outbox và durable dispatch/reconciliation. Chọn dispatch mechanism phù hợp Workers ở mốc này; connector có thể nhận typed jobs qua HTTPS outbound, không dùng browser token để authenticate jobs. Approval bind đúng tool/arguments/server/binding/policy revision; worker và connector recheck ngay trước thực thi. AI không tự approve operation của nó.

Chỉ bật một số write tools được adapter hỗ trợ và đã kiểm thử; không mở shell/raw console. Restart/start/stop cần integration lifecycle phù hợp, không suy ra từ quyền RCON. Có operation IDs, connector receipt/journal và audit. Mất kết nối hoặc crash quanh RCON execution có thể tạo kết quả unknown: không hứa exactly-once và không auto retry write khi chưa có bằng chứng dedupe/receipt an toàn.

**Hoàn tất khi:** duplicate approval/job không gây thực thi lặp ở các tình huống đã xác minh; thay quyền/binding/policy trước dispatch bị chặn; crash/timeout được reconcile hoặc giữ unknown trung thực; outcome và người/client yêu cầu truy vết được. Thử write trên test server trước khi bật cho host thật.

## Mốc 6 — vận hành và phát hành SaaS

**Đã xây trước mốc write:** [connector credential rotation và phục hồi](CONNECTOR_ROTATION.md), migration 005; source có auto-renew, pending-intent recovery, machine audit, clock/lock guards và bounded backoff. Chưa deploy. Retention, restore, monitoring, nhiều host thật và global limits vẫn chưa hoàn tất.

**Bổ sung source 2026-10-12:** [công cụ vận hành](OPERATIONS_RUNBOOK.md), migration 007, bao phủ backup mã hóa các bảng Sune theo migration prefix, diễn tập restore từ file đã lưu với quarantine, role riêng, retention dry-run/batch/reconciliation và status tổng hợp. Đã kiểm chứng bằng PostgreSQL riêng và compiled Worker; chưa thực hiện production backup/deletion/restore/deploy. Mốc 6 vẫn chưa hoàn tất: còn lịch/cảnh báo, custody backup/key ngoài máy, diễn tập dữ liệu/cutover thật, global limits/usage và nhiều host/tải. [Tiến độ và trọng số](PROGRESS.md).

Hoàn thiện tenant/instance rate/concurrency limits, usage ledger, secret rotation, session/grant retention, monitoring đã lọc dữ liệu và diễn tập restore database. Chứng minh hai host độc lập không chia sẻ credential/scope. Global commercial quota không đồng nghĩa per-location IP rate limit hiện có.

**Source 2026-10-15:** migration 008 thêm [hạn mức chung](CAPACITY_LIMITS.md) và [scheduler riêng](SCHEDULED_OPERATIONS.md). PostgreSQL/workerd đã kiểm chứng; chưa provision/deploy/bật lịch hay chuyển cảnh báo ra ngoài. Còn đo tải/nhiều host, archive/key ngoài máy và DR thật.

Thanh toán/subscriptions/webhooks nằm ngoài phạm vi hiện tại. Nếu sau này người dùng quyết định thu phí, mới chốt gói/metering và kiểm thử billing signature/deduplication/reconciliation. Google login, automation, nhiều panel và plugin installer là mở rộng theo nhu cầu, không chặn private beta chỉ đọc.

## Đầu vào và cách thực hiện

- **Có thể xây ngay:** connection/instance APIs, MCP gateway/auth contracts, connector wire contracts, fake providers và tests bằng local PostgreSQL/workerd; không cần credential PikaMC mới.
- **Trước kiểm thử client thật:** xác nhận Antigravity IDE/CLI và phiên bản, người dùng tự thực hiện consent; không gửi client token/cookie/code trong chat.
- **Trước kiểm thử Minecraft thật:** môi trường local hoặc host có quyền cài/chạy connector, runtime Minecraft và tài nguyên đủ. Máy phát triển là lựa chọn cần đánh giá trước, không mặc định phải thuê VPS mới hoặc dùng Docker.
- **Trước adapter PikaMC:** bên vận hành cung cấp HTTPS/private route, server binding và credential riêng phù hợp phạm vi; nhánh này không chặn connector MVP.

Tác nhân chính thực hiện từng mốc, cập nhật API contract/implementation status/knowledge, chạy kiểm tra phù hợp và commit/push đúng phạm vi sau mỗi phần hoàn tất. Chỉ deploy khi có yêu cầu tương ứng. Plan này không tự provision tài nguyên, cài Minecraft hoặc đổi host hiện có.

## Kế hoạch phát hành cụ thể sau e7a9328

Thực hiện theo [NEXT_RELEASE_PLAN.md](NEXT_RELEASE_PLAN.md): A staging/preflight → B rehearsal → C backup/operator → D rollout chỉ đọc → E write consent/approval thật → F observe/cảnh báo → G retention/backup/DR → H nhiều host/tải. Cổng kiểm chứng, dữ liệu cần người dùng cung cấp và ranh giới rollback được ghi rõ; phần trăm hiện tại vẫn 88%.
