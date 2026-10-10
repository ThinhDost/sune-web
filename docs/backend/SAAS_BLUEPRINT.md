# Sune SaaS — thiết kế backend cho MCP Server Minecraft

Ngày: 2026-10-08, cập nhật 2026-10-10. Trạng thái: SaaS target design; Workers + PostgreSQL API/Discord đã chạy production, live MCP/Minecraft chưa triển khai. Người dùng đã chọn **Workers + PostgreSQL**; [WORKERS_POSTGRES_PLAN.md](WORKERS_POSTGRES_PLAN.md) chốt runtime/database hiện hành, [IMPLEMENTATION_STATUS.md](IMPLEMENTATION_STATUS.md) ghi phần thực đã có. [MCP_DELIVERY_PLAN.md](MCP_DELIVERY_PLAN.md) cập nhật thứ tự triển khai độc lập với PikaMC và client đầu tiên Antigravity. Cơ chế operation/approval/idempotency trong [API_CONTRACT.md](API_CONTRACT.md) vẫn áp dụng.

## Sản phẩm và đối tượng

Sune là SaaS cung cấp MCP Server cho người quản lý host Minecraft: tạo workspace, kết nối một hoặc nhiều server đang được host, nhận endpoint MCP có phạm vi riêng, cấp quyền AI client và kiểm soát công cụ. Giả định MVP phục vụ chủ server/nhóm quản trị; mô hình B2B cho nhà cung cấp hosting có thể mở rộng sau. Sune không cần cung cấp gameplay hosting hoặc bán kèm một mô hình AI trong MVP.

MCP PikaMC người dùng đã có là một upstream ở phía host. SaaS cần một **MCP resource server public của Sune** để khách hàng dùng. Không lấy token của upstream làm token khách hàng, không đưa địa chỉ hay credential thật trong tài liệu ví dụ vào frontend hoặc Git. Khả năng chạy dịch vụ ngoài container Minecraft trên PikaMC vẫn chưa xác nhận; hạ tầng backend SaaS phải là môi trường Sune quản lý độc lập với host khách hàng.

Chọn một gateway dùng chung, mỗi Minecraft server có một **MCP instance logic**, endpoint `/mcp/{instanceId}`. Một instance là resource/configuration có binding, policy và client grants trong DB, không phải một process/container cho mỗi khách hàng. Backend cấp opaque ID, giữ endpoint ổn định khi đổi tên; đổi binding/capability phải tăng version và invalidate approval như hợp đồng hiện tại. Giai đoạn MVP unique `(workspace_id, server_id)` cho instance chưa revoked, một instance chỉ bind một server.

Frontend mới `#/dashboard/mcp` chỉ mô phỏng instance từ ID server mẫu. URL `.example`, capability mẫu và JSON client chỉ mô tả trải nghiệm; chưa cấp instance, token, quyền hoặc chứng nhận tương thích client. Các tên `demo-*` không phải schema ID production.

## Kiến trúc triển khai đề xuất

Giữ HTML/CSS/JS trên **Cloudflare Pages hiện có**. Backend TypeScript production chạy trên **Cloudflare Workers + managed PostgreSQL** qua Hyperdrive với query caching tắt; modular domain và API contracts được giữ. Runtime role/Hyperdrive và database production Neon đã cấu hình, Discord web identity đã hoạt động. Node/Fastify là nền local hiện có. Durable dispatch/scheduler, MCP resource authorization và connector còn cần xây/chốt; không cần Kubernetes/Docker/VPS SaaS cho hướng đã chọn.

```mermaid
flowchart LR
  Browser[Web khách hàng] --> Pages[Cloudflare Pages + edge proxy]
  Pages --> API[Workers REST + web sessions]
  AI[AI client của khách hàng] --> Edge[MCP hostname HTTPS]
  Edge --> Gateway[Workers MCP resource gateway]
  API --> Domain[Workspace / policy / operations / entitlements]
  Gateway --> Domain
  Domain --> DB[(PostgreSQL + jobs + usage ledger)]
  DB --> Worker[Cloudflare durable consumers + scheduler]
  Worker --> Bridge[Connector registry]
  Bridge --> Existing[MCP upstream có sẵn]
  Bridge --> Connector[Sune connector ở host]
  Existing --> MC[Minecraft server]
  Connector --> MC
  API --> Auth[Identity / authorization provider]
  Gateway --> Auth
```

Repo hiện có `Prepare-Pages.ps1` tạo `_worker.js` từ `Cloudflare-Audio-Worker.mjs` để hỗ trợ byte range cho nhạc. Khi thêm same-origin `/api` và `/auth`, phải hợp nhất routing vào Worker đó hoặc chuyển topology có kiểm chứng. Đừng chỉ thêm `/functions` rồi kỳ vọng nó chạy: Pages advanced mode bỏ qua `/functions` khi có `_worker.js`. Đường không thuộc API/auth phải tiếp tục phục vụ asset và byte range. Đợt này không thay Worker hoặc triển khai: [Cloudflare Pages advanced mode](https://developers.cloudflare.com/pages/functions/advanced-mode/).

Pages routing tới Worker API dùng binding/destination cố định, không nhận origin URL từ request; không cache API/auth/SSE, không buffer stream và xử lý redirect có kiểm soát. Giữ nhiều `Set-Cookie` và canonical public app origin; chống CSRF/kiểm tra membership ở backend. MCP hostname dùng resource authorization, không đặt màn hình đăng nhập web Cloudflare Access trước AI client. Tunnel có thể cần cho secure upstream PikaMC, nhưng không bắt buộc cho Worker backend.

Workers + PostgreSQL đã được chọn; runtime, durable scheduling và persistence phải được kiểm chứng riêng thay cho Node daemon. Node compatibility không phải toàn bộ Node runtime. Chưa cần đổi khỏi Pages; không coi nền local đã tự trở thành Worker deployment: [Workers Node compatibility](https://developers.cloudflare.com/workers/runtime-apis/nodejs/).

## Kết nối tới host

| Chế độ | Thiết kế production | Giới hạn MVP |
| --- | --- | --- |
| Existing MCP bridge | Backend làm MCP client tới HTTPS endpoint đã kiểm duyệt; discovery xác thực, map tool/schema vào registry canonical và một Minecraft identity | Không proxy arbitrary tools; không giả định upstream cùng revision/receipt/dedupe với Sune |
| Sune connector | Connector chạy gần Minecraft dưới service account hạn chế; enroll workspace/server; kết nối outbound tới Sune bằng identity riêng, heartbeat/capability và receipt | Chỉ phát hành package/installer sau khi chọn runtime host, có version, signing/checksum và update/revoke flow; frontend chưa cài được |
| Panel bridge | Adapter phía Sune hoặc connector gọi panel API cho đúng server với credential riêng | Chọn một panel có API đã xác minh trước; không hứa mọi hosting tương thích |
| RCON bridge | RCON ở private network phía connector; typed allowlist | Không public RCON; không suy ra CPU/RAM/TPS/start/stop từ việc có RCON |

Connector connection bắt đầu draft chưa có serverId; enrollment và handshake/read check xác nhận external Minecraft identity, rồi tạo Server qua connection/checkId như API nền. Enrollment không phụ thuộc một server đã verified trước khi connector tồn tại.

Enroll connector: admin tạo mã dùng một lần, lưu hash, bound workspace/draft connection/mode, hết hạn 10 phút, consume atomically; server binding được chốt sau read check. Connector nhận credential riêng có expiry/rotation/revocation; reconnect phải xác thực lại, không dùng shared master token. Mã và credential không vào URL/log/Git. Mọi message/job mang operation ID và binding version; connector chỉ thực hiện tool được cấp, không nhận shell/code tùy ý. Public egress destination cố định; không phải generic reverse tunnel cho khách hàng.

Lộ trình hiện hành ưu tiên connector outbound và Minecraft test server do dự án kiểm soát, vì người dùng không sở hữu tài khoản hosting PikaMC và chưa có đường upstream bảo mật. Existing MCP là adapter tùy chọn khi có đủ quyền/binding/HTTPS, không phải điều kiện xây Sune. URL khách hàng nhập không được fetch trước xác thực/admin review và SSRF guard. DNS pinning, redirect deny, metadata/link-local/private filtering vẫn theo kiến trúc hiện tại; private route được enroll theo network profile quản trị riêng. Không gọi discovery trên endpoint HTTP Bearer public hiện có trước khi chuyển HTTPS/private. Không suy đoán quyền host từ tên nhà cung cấp.

## Data model bổ sung

| Bảng | Dữ liệu/quan hệ |
| --- | --- |
| mcp_instances | workspace_id, server_id, connection_id, opaque ID, endpoint resource URI, state, revision, binding_version, tool_registry_version |
| connectors / connector_enrollments | bound workspace/connection, server_id nullable trước activate, identity/secret reference, version, last_seen_at; enrollment hash/expiry/consumed_at |
| client_grants | principal/authorized client, instance, scopes, expiry, revoked_at; token/audience verified by gateway |
| plans / workspace_entitlements | effective plan version, instance limit, rate/concurrency limits, usage window, source/version; values configured server-side |
| usage_events / usage_rollups | workspace, instance, principal, canonical tool, accepted_at, outcome, metering unit, operation/request reference; unique write operation unit |
| subscriptions / billing_events | external customer/subscription refs, state, provider-event uniqueness, processed_at; only needed before paid launch |

Giữ `workspace_id` trên mọi tenant-owned row và composite FK tới đúng workspace/server/instance. Dùng DB constraints và authorization layer; PostgreSQL RLS có thể bổ sung nếu transaction set context, không dùng DB role bypass RLS và đã có tests. Tenant lookup cho MCP lấy từ instance/resource binding và verified principal; client gửi workspaceId/serverId không tự tạo scope. Game player role không phải SaaS workspace role.

Credential encryption dùng key riêng secret manager, quyền đọc chỉ adapter/worker cần thiết; DB chứa reference hoặc ciphertext có key version. UI trả metadata mask, không credentialRef có khả năng đổi thành quyền truy cập. Capability và dữ liệu quan sát phải có provenance/time/freshness. Unreachable không đồng nghĩa Minecraft offline; không fallback sang demo trong live mode.

## Auth và vòng đời endpoint

Web đã chọn Discord OAuth2 trực tiếp và backend session cookie; managed OIDC là phương án thay thế trong mã nền. Client MCP dùng resource authorization, audience bound **đúng canonical instance URI**, issuer/expiry/scopes; publish protected-resource metadata đúng path và discovery của authorization server. Đăng nhập dashboard không tự cấp MCP client token hoặc làm Discord thành authorization server cho các resource Sune; phải kiểm tra provider/client matrix trước chọn SDK MCP authorization.

Baseline proposal vẫn là MCP 2026-07-28, được `latest` trỏ tới khi kiểm tra ngày 2026-10-08. Chốt SDK/client thực tế trước runtime, tách compatibility cho upstream cũ. Không dùng dashboard SSE thay transport MCP: [MCP authorization](https://modelcontextprotocol.io/specification/2026-07-28/basic/authorization), [MCP transports](https://modelcontextprotocol.io/specification/2026-07-28/basic/transports).

Instance state: draft → provisioning → ready; lỗi kiểm tra giữ provisioning với error/retry reference; admin/entitlement có thể suspended; revoke là terminal. `ready` nghĩa cấu hình đã activate sau read verification, không đảm bảo host luôn reachable. Connection health và snapshot freshness trả riêng. Suspend/revoke/đổi binding phải invalidate approval chưa dispatch và worker recheck ngay trước dispatch. Operation đã dispatch tiếp tục reconcile/audit, không bị ghi lại là chưa thực hiện. Revoke client grant khóa yêu cầu mới và các write queue chưa gửi, không hứa rollback host.

Tool registry giữ canonical typed inputs, read allow/block, write approval/block, restore/delete không expose. Gateway `tools/list` lọc scope/policy/capability, `tools/call` kiểm tra lại membership/grant/entitlement/instance/server. Một tool bị ẩn vẫn không thể được gọi bằng tên trực tiếp. Write luôn tạo operation qua domain service; không bypass approval khi gọi qua MCP. Audit ghi source/client/principal/instance/tool/operation.

## Entitlements, usage và billing

MVP miễn phí/private beta dùng entitlement cấu hình server-side; chưa hứa gói giá cụ thể. Giới hạn số instance, rate theo tenant/principal/tool và concurrency theo server. Chặn tăng tài nguyên vượt hạn mức trong transaction, không đếm rồi insert ngoài transaction. Lưu usage ledger trước paid launch; telemetry dashboard riêng với MCP calls, không tự gọi dữ liệu demo là doanh thu/usage thật.

Đề xuất metering có định nghĩa rõ: mỗi read `tools/call` được chấp nhận tính một read unit, kể cả client retry như request mới; write tính một unit theo operation ID, replay cùng idempotency key không tăng unit. `tools/list`, denied requests và dispatch retries không tính unit thương mại, nhưng có security/operational counters. Reserve write quota cùng transaction tạo operation; cập nhật outcome bằng append event khi hoàn tất/unknown. Công bố quy tắc charge/refund đối với decline/failed/unknown trước thu phí; chưa quyết định giá hoặc tính tiền cho những trạng thái này.

Payment provider qua webhook có signature verification, event dedupe, out-of-order reconciliation và authoritative provider state; frontend checkout return không tự bật gói. Downgrade/quota không tùy ý xóa Minecraft server hoặc cắt reconcile đang chạy. Tách mất quyền cấp dịch vụ khỏi giữ audit và cho owner xem/tải dữ liệu theo retention. Chưa cần checkout UI trước nền tenant/auth/MCP ổn định.

## Hợp đồng API bổ sung

Các API dưới đây là proposal mở rộng, kế thừa envelopes, CSRF, Idempotency-Key, pagination, If-Match, lỗi và authorization trong [API_CONTRACT.md](API_CONTRACT.md). Thao tác admin owner/admin; read theo membership và server policy. ID sai tenant trả 404. Không trả secret trong instance/config/usage response.

| API | Request / response và điều kiện |
| --- | --- |
| `GET /api/v1/workspaces/{workspaceId}/mcp-instances` | Scoped list `MCPInstance`; viewer chỉ thấy server được phép đọc |
| `POST /api/v1/workspaces/{workspaceId}/mcp-instances` | `{serverId}`; server có verified connection cùng workspace, quota check; 202 `MCPInstance` + provisioning job reference; dedupe creation |
| `GET /api/v1/mcp-instances/{instanceId}` | `MCPInstance` + connection health/freshness; no token |
| `GET /api/v1/mcp-instances/{instanceId}/client-config` | `{endpoint,authentication:"oauth",example,compatibility}`; client-specific examples chỉ enabled sau conformance check |
| `PATCH /api/v1/mcp-instances/{instanceId}` | `{state:"suspended"\|"ready"}` + If-Match; resume revalidates binding/entitlement/read check; revoked cannot resume |
| `POST /api/v1/mcp-instances/{instanceId}/revoke` | Immutable revocation; invalidates pending/queued authorization, preserves audit/reconciliation |
| `GET /api/v1/mcp-instances/{instanceId}/client-grants` | Metadata `{id,clientId,principalId,scopes,createdAt,expiresAt,revokedAt}`; issuance qua OAuth consent, không tự mint bearer từ browser form |
| `POST /api/v1/client-grants/{grantId}/revoke` | Same-tenant admin hoặc principal sở hữu grant; idempotent audit, worker recheck |
| `POST /api/v1/workspaces/{workspaceId}/connector-enrollments` | `{connectionId}`; admin của draft connector connection trong workspace, expected host binding; one-time `{enrollmentId,code,expiresAt}` response no-store/redact; không gửi qua query |
| `GET /api/v1/workspaces/{workspaceId}/usage` | `{windowStart,windowEnd,asOf,units,limits,planVersion}`; số liệu ledger thực, no fixture in live |
| `GET /api/v1/workspaces/{workspaceId}/entitlements` | Effective server-side limits, status và feature flags; no payment secret |
| `POST /mcp/{instanceId}` | MCP transport, resource-bound client token; REST session cookie không đủ; canonical instance-bound tool inputs; gateway inject bound server vào domain validators, không có `serverId` client để redirect sang server khác |

`MCPInstance`: `{id,workspaceId,serverId,connectionId,endpoint,state,revision,bindingVersion,toolRegistryVersion,createdAt,updatedAt}`. Endpoint là canonical absolute HTTPS resource URI. Instance path routes lấy scope từ DB, không từ display name; example frontend chưa có đủ DTO production. Thêm lỗi `INSTANCE_NOT_READY`, `INSTANCE_SUSPENDED`, `ENTITLEMENT_REQUIRED`, `QUOTA_EXCEEDED`, `CLIENT_GRANT_REVOKED`, `CONNECTOR_UNREACHABLE`, `UPSTREAM_INCOMPATIBLE`. Rate limit trả 429 và Retry-After; instance/plan conflict 409; authorization errors 401/403 chỉ khi không tiết lộ object tenant khác.

Protocol enrollment/heartbeat/dispatch giữa connector và backend là transport riêng, không trộn browser REST hoặc user OAuth credentials. Định nghĩa wire contract, durable receipts, replay protection và backpressure khi phát hành connector; chưa coi đường outbound là đã được triển khai.

## Thứ tự xây dựng và thay demo

Danh sách dưới đây giữ các nhóm chức năng; thứ tự thực thi chi tiết được cập nhật ở [MCP_DELIVERY_PLAN.md](MCP_DELIVERY_PLAN.md). Connector read-only được đưa lên trước frontend live reads để có nguồn dữ liệu thật không phụ thuộc PikaMC; packaging đa môi trường/commercial readiness vẫn ở giai đoạn sau.

1. **Tenant foundation:** backend skeleton, migrations, OIDC web session, memberships, server/connection registry, entitlement config, contract schemas. Verify tenant isolation, denied access, empty lists, If-Match và quota races.
2. **Read-only product slice:** connection/instance provisioning, MCP OAuth/gateway và connector outbound trên Minecraft test server được kiểm soát; một existing MCP HTTPS/private là adapter bổ sung khi sẵn sàng. Status/players/logs chỉ bật theo nguồn/capability đã xác minh; client đầu tiên Antigravity. Chỉ đọc trước, no writes. Verify audience instance A không dùng được cho B, revoke, binding mismatch và null/stale/unreachable.
3. **Frontend live reads:** async repository thay local state cho host/instance/config/snapshot; loading/error/empty/auth flows, selected-server race protection. Demo là chế độ explicit riêng, không live fallback. Marketing/workflow vẫn dùng minh họa có nhãn.
4. **Writes:** operations/approval/outbox/worker, canonical typed registry và receipts/reconcile. Verify duplicate approvals, revoke trước dispatch, policy change, worker crash và unknown locks; không auto retry write thiếu durable upstream dedupe.
5. **Connector và commercial readiness:** package enrollment/revoke/update, usage ledger/limits; payment provider/webhooks sau khi chọn gói. Thử tối thiểu hai workspace và hai host, abuse limits và restore-from-backup cho DB; không xóa host khi hủy gói.

Mỗi phần do tác nhân chính trực tiếp làm, kiểm tra, commit và push tệp đúng phạm vi. `docs/agents/` chỉ là lịch sử; không áp dụng quy trình đa tác nhân cũ. Không tự deploy hoặc gọi host live từ việc chấp nhận tài liệu thiết kế.

Đầu vào cần trước read-only live: tool catalog/schema/transport/revision upstream đã redact, Minecraft identity và quyền đọc, HTTPS/private reachability. Trước auth public cần domain/identity + OAuth provider và client mục tiêu; trước connector cần quyền host/runtime; trước billing cần plan limits và payment provider. Có thể bắt đầu skeleton/contracts/fixtures với mặc định compute Sune riêng trong lúc chốt các đầu vào này. Không cần credential thật để viết phần nền.
