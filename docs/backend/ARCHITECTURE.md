# Kiến trúc backend/MCP đề xuất

Trạng thái: domain proposal v0.3, cập nhật hướng triển khai 2026-10-09. Sune là SaaS cung cấp MCP Server cho các host Minecraft. Frontend hiện trên Cloudflare Pages; đã có backend nền Node/PostgreSQL local. Người dùng chọn **Workers + PostgreSQL** cho production; [WORKERS_POSTGRES_PLAN.md](WORKERS_POSTGRES_PLAN.md) là quyết định runtime/database hiện hành. Tài liệu này giữ cơ chế domain/policy/operation và nền [API_CONTRACT.md](API_CONTRACT.md); các tính năng tương lai phải đối chiếu [IMPLEMENTATION_STATUS.md](IMPLEMENTATION_STATUS.md). PikaMC là upstream host đã có, chưa coi là hạ tầng SaaS.

## Quyết định đề xuất

Giữ modular monolith TypeScript và PostgreSQL; target HTTP/MCP chạy trên Cloudflare Workers. Nền Node/Fastify đã có dùng phát triển/kiểm thử và quản trị migrations trực tiếp; adapter HTTP production Workers còn cần xây/kiểm chứng. Các module domain dùng chung contract/authorization; durable consumers/scheduler dùng runtime Cloudflare ở milestone riêng. Dùng schema validation ở boundary và migration SQL có version, không chạy migration trong request Worker. Foundation schema đã được tạo trên Neon trong database phát triển của người dùng; [NEON_DATABASE_SETUP.md](NEON_DATABASE_SETUP.md) ghi kết quả và giới hạn.

PostgreSQL giữ cấu hình, policy, approval, operation, idempotency và audit; dùng transactional outbox cùng bảng jobs có lease cho worker. Chưa cần Redis hoặc microservices. Adapter gần Minecraft là boundary riêng vì nó cần quyền host và mạng khác với web application. Bắt đầu bằng read-only adapter cho một máy chủ thật do người dùng chọn; adapter giả lập chỉ chạy trong test/development, luôn có provenance riêng.

Với MCP PikaMC đã có, Sune làm MCP client outbound qua mapping canonical và HTTPS/private route. MCP inbound `/mcp/{instanceId}` là dịch vụ Sune cung cấp cho khách hàng, mỗi resource bind một server/workspace, gateway dùng chung. Giữ frontend trên Cloudflare Pages và bổ sung routing tới Worker API trong advanced-mode audio Worker khi tích hợp. Không cần Node/VPS SaaS riêng hoặc Docker cho target này. Quyền cài dịch vụ ở PikaMC chỉ cần xác minh khi chuẩn bị secure connector/tunnel phía host. Metadata Antigravity báo cáo `ping` và raw RCON `minecraft_command`; xem [đánh giá upstream](PIKAMC_MCP_REVIEW.md).

```mermaid
flowchart LR
  Web[Frontend hiện có] -->|REST /api/v1 + cookie| API[HTTP API]
  Client[MCP client] -->|OAuth token /mcp/instance| MCP[MCP facade]
  API --> Domain[Identity scope / policy / operation services]
  MCP --> Domain
  Domain --> DB[(PostgreSQL + outbox)]
  DB --> Worker[Worker + telemetry poller]
  Worker -->|TLS + credential riêng| Adapter[Adapter giới hạn một server]
  Adapter --> MC[Minecraft / panel / RCON]
  API -->|Discord OAuth2 code flow| Identity[Discord]
```

Frontend không gọi MCP hoặc panel/RCON trực tiếp. API và MCP dùng chung authorization, typed tool registry, operation state machine và audit. Browser không nhận adapter token, RCON password hoặc quyền thực thi tùy ý. Không đưa dữ liệu thật vào public landing/workflow/marketing charts đang mô phỏng.

## Các module và dữ liệu

| Module | Trách nhiệm | Dữ liệu chính |
| --- | --- | --- |
| identity/workspaces | Session, OIDC identity, membership và role | users, identities, sessions, workspaces, memberships |
| connections | Đăng ký adapter, kiểm tra khả năng và binding | connections, credential_refs, connection_checks |
| servers/telemetry | Server registry, snapshot, players, lịch sử | servers, status_samples, player_samples |
| tools/policies | Tool registry có version, capability và quyết định quyền | server_policies, policy_versions |
| operations/approvals | Chuẩn hóa yêu cầu, phê duyệt, worker dispatch | operations, approvals, idempotency_keys, jobs, outbox |
| audit/console | Log runtime đọc được và audit nghiệp vụ độc lập | console_entries, audit_events |
| automations | Trigger, điều kiện, run, cooldown, pause | automations, automation_runs |
| companion | Read intents hoặc proposal có evidence | companion_messages, proposal references |

Mọi hàng tenant-owned có `workspace_id`; mọi query và foreign key liên quan phải giữ cùng workspace/server. ID không đoán được không thay thế authorization. Membership xác định từ session/token, không từ `actor` trong request. Unique `(workspace_id, normalized_server_name)` và unique connection binding ngăn tạo trùng; tên canonical trim + Unicode NFC + casefold, dài 1–48 ký tự Unicode. ID opaque do backend cấp, không dùng Date.now hay tên display làm identity.

Policy version tăng khi thay policy, capability binding hoặc credential binding. Approval giữ immutable normalized arguments, digest, requester, server, workspace, tool registry version, policy version, adapter binding version và expiry. Audit có actor thật, nguồn web/MCP/automation, request ID, operation ID và timestamp UTC; app role chỉ append, không sửa/xóa qua API. PostgreSQL không tự đảm bảo audit bất biến trước DB administrator; production cần backup và export audit sang lưu trữ có retention độc lập.

Giới hạn retention đề xuất: raw telemetry 7 ngày, aggregates 30 ngày, console 7 ngày, audit 90 ngày; cần chốt dung lượng/riêng tư với host trước production. Không lưu password, token, nội dung secret hoặc raw adapter authorization headers trong log. Credential giữ ở secret store; DB chỉ giữ reference và metadata. Development có thể dùng secret file ngoài repo với quyền file hạn chế, không browser storage.

## Identity và quyền

Người dùng đã chọn Discord trực tiếp: Authorization Code, state gắn trình duyệt, profile lấy server-side qua endpoint cố định; backend bỏ provider tokens và cấp cookie phiên Sune `HttpOnly`, `Secure`, `SameSite=Lax`, có rotation/revocation. Identity gắn `(https://discord.com, user ID)`, không theo email/tên. Nhánh managed OIDC với PKCE/nonce giữ làm phương án thay thế, không bật đồng thời. Không quảng cáo PKCE trên Discord khi web flow chưa được xác minh hỗ trợ. REST mutation kiểm tra Origin và CSRF token; same-origin proxy tránh cấu hình CORS rộng. Local development chỉ loopback. Không tự xây kho password/recovery email trong MVP; xem [Discord setup](DISCORD_OAUTH_SETUP.md).

Các form email/password hiện tại chỉ là demo. Khi tích hợp web thật, nút Discord chuyển tới `/auth/login`, web đọc session và xử lý logout/CSRF theo hợp đồng; giữ layout và điều hướng, thay copy đang cam kết không tạo tài khoản. Không gửi password của form demo lên endpoint Sune. Đăng ký/khôi phục tài khoản Discord thực hiện tại Discord; Sune chưa có `/auth/signup` hoặc `/auth/recovery` riêng.

Role đề xuất: owner/admin quản lý connection, membership và policy, quyết định approval; operator tạo yêu cầu thao tác; viewer chỉ đọc khi policy cho phép. Quyền hiệu lực là giao của membership, server policy, adapter capability, token scope và safety floor. `block` thắng mọi grant. Read mặc định allow; messages/save mặc định block, khi admin bật thì approval; lifecycle/moderation mặc định approval nếu supported; restore/delete luôn block trong MVP. Read policy v1 chỉ allow/block, writes chỉ approval/block. Chế độ live không bê nguyên default demo cho phép messages/commands và không cho policy UI hạ safety floor.

Khởi động có tool riêng `start_server`, dù UI hiện dùng policy restart. Lệnh console được parser chuẩn hóa thành typed action trước khi kiểm tra policy: `list` → players, `tps` → status, `say` → broadcast, `save-all` → save, `restart`/`stop` → lifecycle. `help` đọc registry nội bộ. Lệnh không nhận diện hoặc dấu xuống dòng bị từ chối; không có generic shell, raw arbitrary console, file path hoặc tool do AI tự đặt tên. Tin nhắn và moderation dùng argument có schema, adapter encode an toàn; không nội suy string vào shell.

## Vòng đời thao tác

1. Xác thực caller; resolve workspace/server; validate/canonicalize arguments; kiểm tra capability/policy; ghi operation và audit trong transaction. `block` trả lỗi và audit, không queue.
2. Yêu cầu write hợp lệ vào `awaiting_approval`; API trả operation và approval có hạn 5 phút. AI/MCP chỉ nhận reference/link để người dùng xem, không có tool tự phê duyệt.
3. Owner/admin phê duyệt đúng immutable intent qua web. Transaction khóa approval, chống replay, kiểm tra membership hiện tại, phiên bản và expiry. MVP cho phép requester cũng là approver nếu có role; two-person approval có thể bổ sung theo deployment.
4. Quyết định approve chuyển operation sang queued cùng outbox trong transaction. Worker claim lease, khóa write theo server, kiểm tra quyền requester và approver còn hiệu lực, policy/capability/binding và precondition ngay trước dispatch.
5. Adapter nhận operation ID làm dedupe key và bounded timeout. Ghi result/audit/event; client theo dõi operation, không coi HTTP 202 là thành công.

Idempotency HTTP và dedupe adapter là hai lớp khác nhau. Outbox có thể giao lại khi worker crash; không hứa exactly-once cho RCON/panel không hỗ trợ dedupe. Mất kết nối sau khi đã dispatch một write đưa operation vào `unknown`; không tự retry. Reconcile bằng adapter receipt hoặc quan sát đáng tin cậy; nếu không xác định được, cần operator kiểm tra host. Không cho restart mới chạy khi còn write unknown trên server.

Ghi durable dispatch-attempt trước gửi adapter. Khi lease hết hạn hoặc worker crash ở dispatching/running, worker phục hồi chỉ reconcile bằng operation ID trước; không mặc định gửi lại job. Chỉ redispatch cùng operation ID nếu adapter đã được xác minh dedupe bền vững và thời hạn dedupe còn hiệu lực; nếu không có evidence xác định thì unknown, chặn write mới kể cả job đang queue. Lease hết hạn không chứng minh host chưa nhận command.

Cancel trước dispatch là thao tác backend explicit và có thể đảm bảo không gửi lệnh. Sau dispatch không cam kết rollback; yêu cầu cancel bị conflict. Đổi route/theme/server, đóng tab hoặc abort fetch chỉ dừng subscription/read, không hủy thao tác đã được chấp nhận. Đây là thay đổi ngữ nghĩa cần hiển thị trong đợt live integration, so với timer startup demo bị hủy khi rời màn hình.

## Connection và khả năng thực tế

Đăng ký URL không tự tạo server online. Connection check thực hiện discovery đã xác thực và read health, trả capabilities, bound server identity, timestamp và lỗi có cấu trúc. Completion phải dùng check thành công chưa quá 5 phút và cùng endpoint/credential/binding; verify lại read-only khi activate. Binding một connection vào một server; thay binding làm mất hiệu lực approval đang chờ.

MVP chỉ cho endpoint HTTPS đã có trong allowlist deployment hoặc private connector được enroll bởi admin. Https syntactic validation của demo chưa đủ chống SSRF. Chặn userinfo/query/fragment, port ngoài cấu hình, redirect, loopback/link-local/metadata/private targets trên đường public; resolve và pin địa chỉ tại lần gọi để chống DNS rebinding. Private LAN/loopback chỉ được đi qua server-managed connector/network profile riêng với explicit allowlist, không qua URL tùy ý hoặc wizard user input. HTTP loopback là lựa chọn nội bộ khi connector chạy cùng host có quyền, không là ngoại lệ cho public HTTP Bearer endpoint. Cùng quy tắc áp dụng với URLs lấy từ discovery/auth metadata; không forward app/MCP bearer token sang adapter.

RCON chỉ có command/status hạn chế tùy host, không mặc định TPS/RAM/CPU/lifecycle/log stream. Bất kỳ field không có capability đều null/unsupported, không điền số liệu demo. Phân biệt Minecraft offline với adapter unreachable; freshness có timestamp, không biến lần đọc lỗi thành offline giả. UI live cần bỏ fallback mẫu, handle server list rỗng, thiếu số liệu và null player roles/ping/session.

## MCP facade

Pin baseline protocol **2026-07-28**, được `/specification/latest` trỏ tới khi khảo sát. Streamable HTTP hiện dùng POST vào một endpoint, JSON hoặc SSE theo request, metadata/version theo từng request; mô hình này khác các revision dùng initialize/session. Không dùng app SSE làm MCP transport. Khi tạo skeleton phải kiểm tra SDK và client thực tế hỗ trợ revision này; nếu chọn compatibility cho 2025-11-25 thì tách version adapter và test riêng, không trộn hai vòng đời. Căn cứ: [transport overview](https://modelcontextprotocol.io/specification/2026-07-28/basic/transports).

Public `/mcp/{instanceId}` là OAuth protected resource bound một instance, publish resource metadata và xác minh audience/resource, issuer, expiry và scopes. Identity web và authorization MCP dùng cùng membership nhưng có credential boundary riêng; không biến session cookie thành bearer token. Dùng authorization server phù hợp trước khi bật remote clients. Căn cứ: [MCP authorization](https://modelcontextprotocol.io/specification/2026-07-28/basic/authorization).

Canonical tools: `get_server_status`, `get_online_players`, `read_console_logs`, `send_message`, `save_world`, `start_server`, `restart_server`, `stop_server`, `kick_player`, `ban_player`, `whitelist_player`, `get_operation`. Input/output JSON Schema được chia sẻ với domain validators; output structured content và text tóm tắt không chứa secret. `tools/list` lọc theo scope/capability nhưng `tools/call` vẫn kiểm tra quyền. Annotations mô tả read-only/destructive/idempotent không phải lớp cấp quyền. `get_console_logs` trong docs demo là tên lệch với `read_console_logs` ở dashboard; chỉ canonical được expose, có thể thêm alias migration sau nếu có client dùng tên cũ. Căn cứ: [MCP tools](https://modelcontextprotocol.io/specification/2026-07-28/server/tools).

Tool write trả operation `awaiting_approval`/status, không hứa command đã chạy và không giữ request mở trong lúc người dùng quyết định. Approval nằm ở Sune domain, không phụ thuộc MCP elicitation. Không expose tool approve, policy admin, restore hoặc delete trong MVP. `/mcp/{instanceId}` chỉ được bật sau khi domain approval/audit có kiểm chứng, không được bypass API service qua adapter trực tiếp.

## Lộ trình và tiêu chí hoàn tất từng phần

| Phần | Đầu ra | Tiêu chí kiểm chứng trước commit/push |
| --- | --- | --- |
| 0 — khảo sát hiện tại | Inventory, architecture, API contract | Đối chiếu nguồn; review độc lập; frontend hash không đổi |
| 1 — nền backend | Skeleton, migrations, session boundary, workspace scope, read APIs và test adapter riêng | Migrations trên DB sạch; unauthorized/tenant isolation; null/freshness; contract validation; frontend nguyên trạng |
| 2 — read-only live | Một adapter thật read-only, instance provisioning và MCP OAuth + một client; status/players/console | Secret redaction, allowlist/SSRF, capability mismatch, offline/unreachable; kiểm tra read trên host test |
| 3 — writes có approval | Operation/approval/outbox/worker + adapter dedupe | Race approvals, replay, stale policy, requester revoke, timeout sau dispatch, worker crash, cancel boundary, command parser |
| 4 — SaaS extension | Client grants, connector enrollment, entitlements/usage | Grant revoke, quota races, enrollment replay/expiry, usage dedupe; conformance mở rộng |
| 5 — tích hợp dữ liệu frontend | Async repository + live mode + DTO projection | Route/server race, reconnect, no sample fallback, auth journey; rerun QA liên quan và visual layout |
| 6 — automation/companion | Durable trigger + preset evidence replies; model chỉ khi cần | Paused workflow không chạy; fresh condition recheck; cooldown; model không bypass policy; không tạo backup giả |

Mỗi phần hoàn thành contract predecessor trước khi viết phần phụ thuộc; một tác nhân chính quản lý manifest/lockfile/schema. Tác nhân chính trực tiếp review diff và stage tệp cụ thể theo AGENTS.md hiện hành; không dùng sub-agent. Từng phần hoàn tất kiểm chứng được commit/push riêng, giữ các thay đổi sẵn có ngoài commit. Runtime không thuộc các đợt khảo sát/thiết kế này. Lộ trình SaaS blueprint đưa read-only MCP vào sớm; bảng này giữ dependency domain chung.

Đầu vào đã có: Minecraft/MCP upstream trên PikaMC, catalog báo cáo hai tool, frontend Cloudflare Pages và lựa chọn Workers + PostgreSQL. Đầu vào còn cần trước read-only live: transport/revision thực, output samples/binding, quyền đọc đã xác minh, HTTPS/private route và credential provisioning. Cần tài khoản/project managed PostgreSQL, identity/authorization provider và domain/routing trước public hosting. Có thể xây Worker adapter/domain tests local trong lúc chuẩn bị tài nguyên; xem [kế hoạch hiện hành](WORKERS_POSTGRES_PLAN.md).
