# Hợp đồng API Sune v1 — proposal v0.4

Cập nhật: 2026-10-08. Đây là hợp đồng mục tiêu; chỉ một phần nền đã có runtime. [Kiến trúc](ARCHITECTURE.md), [khảo sát nguồn](SOURCE_SURVEY.md) và [PikaMC/Cloudflare](PIKAMC_CLOUDFLARE.md) là phần liên quan. v1 là namespace; v0.3 là mức trưởng thành của tài liệu. Phần runtime có OpenAPI 3.1 và JSON Schema riêng; mỗi bước tiếp theo cần chuyển DTO/endpoint tương ứng thành schema, kiểm chứng request/response và dùng chung validators với MCP khi transport đó được xây.

Phần mở rộng SaaS instance/client grants/enrollment/usage nằm trong [SAAS_BLUEPRINT.md](SAAS_BLUEPRINT.md). MCP inbound dùng `/mcp/{instanceId}` bound một Minecraft server; endpoint MCP global trong ví dụ nền dưới đây chỉ là namespace, không cấp quyền vượt instance. Gateway resolve server từ binding thay vì tin `serverId` client gửi.

**Triển khai 2026-10-08:** một phần nền đã có runtime; xem [IMPLEMENTATION_STATUS.md](IMPLEMENTATION_STATUS.md) và [OpenAPI thực](../../backend/openapi.json). Tài liệu này vẫn là hợp đồng mục tiêu, không ngụ ý mọi route đã hoạt động. Runtime dùng UUID; console sequence là decimal string để giữ chính xác bigint. Logout cần phiên hợp lệ và không yêu cầu Idempotency-Key; sau thu hồi, gọi lại trả 401.

**Runtime bổ sung 2026-10-10:** [Connection lifecycle](CONNECTION_LIFECYCLE.md) ghi hợp đồng draft/check/cancel/revoke, đăng ký/rename server và instance. Check chạy bounded trong request và trả 201 state cuối. [Agent OAuth/MCP](AGENT_OAUTH_MCP.md) bổ sung feature-gated activation/client profile, grant list/revoke và SDK transport riêng REST. [Connector protocol](CONNECTOR_PROTOCOL.md) bổ sung enrollment/report chỉ đọc với machine credential và RCON private, đã thử Minecraft thật. Các phần này chưa deploy; existing-MCP credential ingestion/adapter vẫn chưa có. Các phần tương lai bên dưới không thay thế OpenAPI thực. Billing được hoãn theo yêu cầu người dùng.

## Quy ước chung

**Source bổ sung 2026-10-12:** [approved operations](APPROVED_OPERATIONS.md) và OpenAPI thực ghi các route policy/decision/history và machine job poll/start/result. Đề nghị được tạo bằng MCP tool có `requestId` UUID, không bằng generic raw-command REST endpoint. Chỉ broadcast/lưu world, human approval riêng, outbox/journal và unknown. Source 005/006 chưa deploy; production 001–004/chỉ đọc đã deploy và được người dùng xác nhận. Các ví dụ mục tiêu dưới đây không thay thế hợp đồng runtime này.

- REST base `/api/v1`, JSON UTF-8, same-origin. Browser dùng session cookie; không dùng adapter/MCP bearer token. Discord/OIDC entry/callback ngoài base API; provider chỉ bật một hướng cấu hình.
- ID opaque string do backend cấp, timestamp RFC3339 UTC, đơn vị bytes/seconds/ms/% rõ trong tên. Các ID minh họa không phải ID tồn tại.
- Success một object: `{"data":{...},"meta":{"requestId":"req_01"}}`. List: `{"data":{"items":[],"nextCursor":null},"meta":{"requestId":"req_01"}}`. Collection rỗng là thành công, không fallback server mẫu.
- Error: `{"error":{"code":"POLICY_BLOCKED","message":"Action is blocked","retryable":false,"details":{"tool":"save_world"}},"meta":{"requestId":"req_01"}}`. `message` an toàn, frontend localize theo code; không trả stack/secret/raw host error.
- Authenticated response `Cache-Control: no-store`; request ID và correlation IDs không chứa secret. Mọi object được kiểm tra membership/workspace/server; object ngoài scope trả 404, thiếu session trả 401.
- Mutation dùng `X-CSRF-Token` và Origin check. POST tạo resource/operation/decision/cancel/run dùng `Idempotency-Key` 16–128 ký tự ASCII opaque. Namespace `(workspace, principal, method, canonical path, key)`; retention tối thiểu 24 giờ; cùng key/body trả cùng resource ID với trạng thái hiện tại, khác body trả 409. Replay phải xác thực và kiểm tra object scope hiện tại trước trả dữ liệu, không trả cached response sau khi caller mất quyền. Worker dùng operation ID riêng để dedupe; không tự retry write bằng key mới.
- PATCH/PUT dùng `If-Match: "<revision>"`; GET resource trả `ETag`; thiếu precondition trả 428, revision sai trả 412. Update transaction tăng revision. Không dùng Last-Modified để kiểm soát race.
- List query: `cursor` opaque được backend scope-bound, `limit` 1–100, mặc định 50; `nextCursor=null` khi hết. Filter/time range có allowlist. Server không chấp nhận `actor`, `workspace role`, `approved:true` hoặc `testOutcome` để quyết định nghiệp vụ.

## DTO canonical

| DTO | Field bắt buộc và ngữ nghĩa |
| --- | --- |
| Session | `user:{id,displayName}`, `workspaces:[{id,name,role}]`, `expiresAt`, `csrfToken`; role owner/admin/operator/viewer. Không có password/provider token |
| Workspace | `id,name,revision,createdAt`; membership được backend xác định |
| Server | `id,workspaceId,name,connectionId,hostType,externalServerId,revision,createdAt`; hostType panel/vps/rcon chỉ là đường kết nối, không là capability |
| Capability | `tool`, `supported:boolean`, `reason:null\|string`, `revision`, `features:string[]`; feature allowlist như atomic_empty_players, broadcast, direct_message, durable_operation_dedupe; không tự trust adapter schema |
| Connection | `id,workspaceId,hostType,mode,endpoint,connectorId,credentialRef,bindingVersion,revision,state,capabilities`; state draft/checking/ready/unreachable/revoked; mode existing_mcp/connector; endpoint và credentialRef chỉ có cho existing_mcp, null cho connector; connectorId nullable trước enrollment; credentialRef chỉ opaque reference, không secret |
| ConnectionCheck | `id,connectionId,revision,state,startedAt,finishedAt,validUntil,capabilities,boundServer:{externalServerId,software}\|null,errorCode:null\|string`; state queued/checking/succeeded/failed/cancelled. Bound identity chỉ đáng tin khi succeeded |
| Snapshot | `serverId,observedAt,receivedAt,source,connectionState,serverState,freshness,metrics,software,world,lastRestartAt,capabilities`; chi tiết dưới đây |
| Player | `uuid:null\|string,name,gameRole:null\|string,sessionStartedAt:null\|timestamp,pingMs:null\|number`; không dùng gameRole làm workspace role. UUID có thể thiếu ở adapter read nhưng moderation yêu cầu identity đã resolve |
| ConsoleEntry | `id,serverId,sequence,occurredAt,type,text,operationId:null\|string`; type INPUT/INFO/WARNING/SUCCESS/ERROR; nội dung untrusted đã redact, frontend escape |
| AuditEvent | `id,workspaceId,serverId,sequence,occurredAt,actor:{principalId,displayName},source,type,tool:null\|string,operationId:null\|string,requestId,summary`; source web/mcp/automation/system; summary đã redact |
| Policy | `serverId,revision,rules:{status,players,logs,messages,commands,restart,moderate,stop,restore,delete},effectiveTools:[{tool,mode,supported,reason}]`; frontend keys là grouping compatibility, backend canonical theo tool |
| Operation | `id,workspaceId,serverId,requesterId,source,action,arguments,status,revision,createdAt,updatedAt,approvalId:null\|string,policyRevision,bindingVersion,toolRegistryVersion,cancellable:boolean,result:null\|object,errorCode:null\|string`; immutable action/arguments sau tạo |
| Approval | `id,operationId,workspaceId,serverId,intent:{action,arguments,digest},policyRevision,bindingVersion,toolRegistryVersion,status,createdAt,expiresAt,decidedAt:null\|timestamp,deciderId:null\|string`; status pending/approved/declined/expired/invalidated |
| Automation | `id,serverId,revision,enabled,kind,condition,action,cooldownSeconds,lastRunAt:null\|timestamp`; MVP kind restart_when_empty, không nhận cron/freeform code |
| AutomationRun | `id,automationId,serverId,status,checkedAt,snapshotObservedAt:null\|timestamp,operationId:null\|string,reason:null\|string`; status waiting/paused/proposed/skipped/failed |
| CompanionReply | `id,serverId,intent,text,evidence:[{kind,observedAt,referenceId}],operationId:null\|string,generatedBy`; generatedBy preset trong MVP, không giả nhận model đã chạy |

`source` của snapshot là `{kind:"adapter"|"fixture",connectionId,adapterVersion}`. `fixture` chỉ được bật trong backend test/dev explicit, không làm live fallback. `connectionState`: connected/unreachable/unauthorized/revoked. `serverState`: online/offline/starting/stopping/unknown. `freshness:{state:"fresh"|"stale"|"unavailable",maxAgeSeconds:30}`; observedAt/receivedAt nullable chỉ khi chưa bao giờ có sample. Một read lỗi giữ sample trước và đánh stale, không chuyển server thành offline.

`metrics` có `tps`, `memoryUsedBytes`, `memoryTotalBytes`, `cpuPercent`, `pingMs`, `uptimeSeconds`, `playersOnline`, `maxPlayers`: từng field number hoặc null. TPS 0–20, CPU 0–100, còn lại không âm; null có lý do trong `metricAvailability` map `{field:"unsupported"|"no_sample"|"stale"}`. Snapshot có `metricAvailability` bắt buộc (empty object khi toàn bộ fresh). Stale numeric được giữ cùng freshness stale; unavailable không ghi 0 giả. `software`, `world`, `lastRestartAt` nullable khi unsupported/unknown.

Players response bổ sung `serverId,observedAt,freshness,availability:"available"|"unsupported"|"unavailable",items`. `items=[]` chỉ chứng minh zero players nếu availability available và freshness fresh; một danh sách rỗng do unsupported không thỏa điều kiện automation.

Policy groups: status → get_server_status; players → get_online_players; logs → read_console_logs; messages → send_message; commands → save_world; restart → start_server/restart_server; moderate → kick/ban/whitelist; stop → stop_server. restore/delete block và không có executable tool v1. Read allow/block, writes approval/block. Connection mới mặc định read allow, messages/commands block, lifecycle/moderate approval khi supported; unsupported vẫn không executable. UI demo `run_safe_command`/`moderate_player` sẽ map thành typed action; không expose các tên generic này ở MCP v1.

## Auth và workspace

| Method/path | Request / response | Quyền và hành vi |
| --- | --- | --- |
| GET `/auth/providers` (ngoài API) | 200 `{providers:[{id,loginUrl}]}` trong envelope | Chỉ provider được cấu hình; mảng rỗng trước setup; no secrets |
| GET `/auth/login` (ngoài API) | `returnTo` local allowlisted path; 302 provider redirect | Discord Code + browser-bound state; managed OIDC thêm PKCE/nonce; reject absolute/open redirect |
| GET `/auth/callback` (ngoài API) | Provider code/state/issuer, 303 returnTo | Single-use browser-bound flow; Discord lấy profile server-side, OIDC xác minh ID token/PKCE/nonce; không đưa token vào URL/browser storage |
| GET `/auth/signup`, GET `/auth/recovery` (ngoài API) | 302 tới flow provider hỗ trợ | Chưa bật nếu provider không hỗ trợ; không phải endpoint nhận password |
| GET `/api/v1/session` | 200 Session; 401 nếu anonymous | User có thể chưa có workspace |
| POST `/api/v1/session/logout` | `{}` → 204, thu hồi session/cookie | Session + CSRF; thao tác idempotent, không bắt key tenant |
| POST `/api/v1/workspaces` | `{name}` → 201 Workspace + Location | Authenticated, tạo owner membership atomically; name 1–80; key scope principal khi chưa có workspace |
| GET `/api/v1/workspaces/{workspaceId}` | 200 Workspace + ETag | Workspace member |
| PATCH `/api/v1/workspaces/{workspaceId}` | `{name}` → 200 Workspace + ETag | owner/admin + If-Match |

Không thiết kế password login/register/reset API ở v1. Các form hiện hữu giữ demo đến đợt integration. Workspace signup dùng identity provider trước, rồi POST workspace; không nhận `terms:true` của demo làm consent production. Membership invitations/billing ngoài private beta; SaaS blueprint bổ sung commercial milestones trước paid launch; không có endpoint giả thanh toán.

## Connections và servers

Các path sau có prefix `/api/v1/workspaces/{workspaceId}`.

| Method/path | Input → success | Ghi chú |
| --- | --- | --- |
| POST `/connections` | `{hostType,mode,endpoint?,credentialRef?}` → 201 Connection state draft | owner/admin; existing_mcp yêu cầu HTTPS endpoint max 240/egress allowlist và credentialRef đúng tenant; connector cấm endpoint/credentialRef client gửi, tạo draft cho enrollment trước check |
| GET `/connections/{connectionId}` | 200 Connection + ETag | owner/admin; URL không chứa credential; không log secret |
| PATCH `/connections/{connectionId}` | `{endpoint?,credentialRef?}` → 200 Connection | owner/admin + If-Match; endpoint/credentialRef update chỉ cho existing_mcp, mode immutable; connector rotation qua provisioning riêng; bindingVersion tăng, checks và approvals invalidated; không tự dispatch |
| POST `/connections/{connectionId}/checks` | `{}` → 202 ConnectionCheck + Location | owner/admin; discovery/auth + bounded read; kết quả không từ testOutcome client |
| GET `/connections/{connectionId}/checks/{checkId}` | 200 ConnectionCheck | owner/admin, check phải thuộc connection/workspace |
| POST `/connections/{connectionId}/checks/{checkId}/cancel` | `{}` → 200 ConnectionCheck | queued/checking chỉ read; terminal conflict trừ đã cancelled cùng intent |
| POST `/servers` | `{name,connectionId,checkId,permissions:{messages:boolean,commands:boolean}}` → 201 Server + Location | owner/admin; check succeeded ≤5 phút, cùng binding; final read verify; default policies atomic |
| GET `/servers` | 200 paged Server list | member; lọc objects có server scope; rỗng không phải lỗi |
| GET `/servers/{serverId}` | 200 Server + ETag | member |
| PATCH `/servers/{serverId}` | `{name}` → 200 Server + ETag | owner/admin + If-Match; name trim/NFC/casefold unique workspace, 1–48 ký tự |
| GET `/servers/{serverId}/snapshot` | 200 Snapshot, kể cả stale/unavailable | status policy allow; không làm write health check/log success giả |
| GET `/servers/{serverId}/players` | 200 player observation, paged nếu cần | players policy allow; các page cùng observation token để tránh trộn samples |
| GET `/servers/{serverId}/metrics` | `from,to,stepSeconds` → `{serverId,items:[{observedAt,tps}],nextCursor}` | status allow; window tối đa 24h, step 10–3600s; null gaps, không sinh điểm giả |
| GET `/servers/{serverId}/console` | `cursor,limit,type?` → paged ConsoleEntry | logs policy allow; clear view chỉ reset cursor local |
| GET `/servers/{serverId}/audit` | `cursor,limit,type?,from?,to?` → paged AuditEvent | owner/admin; audit API không delete/clear; thời gian tối đa 30 ngày/request |
| GET `/servers/{serverId}/policies` | 200 Policy + ETag | member; effectiveTools cho renderer; GET không chỉnh policy |
| PUT `/servers/{serverId}/policies` | `{rules:{...toàn bộ keys...}}` → 200 Policy + ETag | owner/admin + If-Match; safety floor validate, invalidates pending approvals |

Connector enrollment bound một draft connection (workspace/connectionId) trước khi có Server; authenticated handshake + read check xác nhận Minecraft identity, sau đó POST servers bind connection. Endpoint/credentialRef không bắt buộc cho connector.

Credential provisioning là thao tác vận hành server-side ở milestone adapter, không thu thập host password qua wizard hiện tại. Connection check concurrent giới hạn một/connection; check khác cùng binding đang chạy trả 409 `CHECK_IN_PROGRESS` với resource ID. Tạo server chỉ bind một lần/connection: cùng binding/name/grants trả existing Server (200), intent khác trả 409 `CONNECTION_ALREADY_BOUND`. Idempotent reopen không tạo server khác dù HTTP retry.

Duplicate name trả 409 `NAME_CONFLICT` có `details.field="name"`. Create name và rename đều dùng 48; frontend hiện lệch 48/50, cần thống nhất khi tích hợp. Final verify thất bại trả 409 `STALE_CONNECTION_CHECK` hoặc 503 adapter error, không trả server online giả.

## Typed actions, operations và approval

Prefix `/api/v1/workspaces/{workspaceId}`. Operator hoặc owner/admin có thể tạo operation; viewer bị từ chối write. Read tools cũng có thể tạo operation khi đi qua MCP, nhưng REST GET thường trả observation trực tiếp.

| Method/path | Input → success | Quyền/hành vi |
| --- | --- | --- |
| POST `/servers/{serverId}/operations` | `{action,arguments}` → 202 `{operation,approval:null\|Approval}` | Validate action/policy/capability; denied trả 403/422, không queue |
| GET `/operations/{operationId}` | 200 Operation | requester hoặc owner/admin, cùng workspace/server scope |
| POST `/operations/{operationId}/cancel` | `{}` → 200 Operation | requester hoặc owner/admin; chỉ awaiting_approval/queued trước dispatch, atomic với worker claim |
| GET `/approvals/{approvalId}` | 200 Approval | requester hoặc owner/admin; đủ intent để review |
| POST `/approvals/{approvalId}/decisions` | `{decision:"approve"|"decline",intentDigest,expectedRevision}` → 200 `{approval,operation}` | owner/admin, user web session + CSRF; pending single-use, decision sai/race/expired trả 409 |
| POST `/servers/{serverId}/console-commands` | `{text}` → 200 read result hoặc 202 `{operation,approval}` | Parser server-side; list/tps/help là reads; say/save-all/restart/stop gọi cùng typed services |

Approval `expectedRevision` là operation revision hiện trong GET; operation arguments không được edit. Revision/policy/binding đổi hoặc expiry qua hạn sẽ invalidated/expired, trả `APPROVAL_STALE`, không dispatch. Retry quyết định với cùng Idempotency-Key trả result cũ; key mới không thể tiêu thụ approval lần nữa. Decline/cancel ghi audit và kết thúc operation, không chỉ đóng dialog.

Backend tính `intent.digest = "sha256:" + lowercaseHex(SHA256(UTF8(JCS(intentDocument))))`. intentDocument có đúng keys `operationId,workspaceId,serverId,requesterId,action,arguments,policyRevision,bindingVersion,toolRegistryVersion,expiresAt`; arguments đã validate và normalize theo action schema trước lưu, không sửa sau tạo. Serialization dùng [JSON Canonicalization Scheme RFC 8785](https://datatracker.ietf.org/doc/html/rfc8785), không dùng string concatenation hoặc JSON property order từ client. Digest chỉ để đối chiếu intent, không là credential/cấp quyền; API tự load authoritative record và kiểm tra session/role/policy, UI chỉ echo digest đã nhận.

| Action | arguments chính xác | Policy / precondition |
| --- | --- | --- |
| get_server_status | `{}` | status allow, returns Snapshot |
| get_online_players | `{}` | players allow, returns player observation |
| read_console_logs | `{limit:1..100,cursor?:string}` | logs allow, returns paged ConsoleEntry |
| send_message | `{target:{kind:"broadcast"}\|{kind:"player",uuid:string},message:string}` | messages approval; 1–300 ký tự, không newline/control chars; player identity resolved; capability riêng broadcast/direct |
| save_world | `{}` | commands approval; live online, adapter capability |
| start_server | `{}` | restart approval; lifecycle supported, fresh server offline |
| restart_server | `{requireEmpty:boolean}` | restart approval; fresh online; explicit empty precondition khi requested |
| stop_server | `{}` | stop approval; fresh online; warning players disconnect trong intent summary |
| kick_player | `{uuid:string,reason?:string}` | moderate approval; resolve đúng online player, reason max 300 |
| ban_player | `{uuid:string,reason?:string}` | moderate approval; adapter resolve profile chính xác, reason max 300 |
| whitelist_player | `{uuid:string}` | moderate approval; adapter capability |

Mọi arguments strict object: reject unknown keys, wrong types và registry action ngoài danh sách. Console `text` 1–500 ký tự; reject newline/control chars, lệnh chain/unknown command. `list`/`tps`/`help` không ghi log “host success” nếu chỉ đọc cached observation; output nêu source/freshness. Lookup name → UUID phải từ adapter resolution đáng tin, không nhận tên người chơi làm tùy ý câu lệnh. MVP chưa có offline arbitrary name moderation từ console.

`restart_server` thủ công có thể `requireEmpty:false` sau approval rõ players disconnect, khớp nút restart hiện có. Automation bắt buộc true. Không suy ra global “không restart khi có người” từ landing demo. Empty condition kiểm tra snapshot fresh ≤5s ngay trước dispatch; nếu adapter không có atomic condition thì vẫn có race người chơi join sau read. Adapter phải khai khả năng atomic precondition; thiếu capability strict-empty thì automation dừng `CAPABILITY_UNAVAILABLE`, không hứa an toàn tuyệt đối từ polling.

Operation status: `awaiting_approval → queued → dispatching → running → succeeded|failed|unknown`. Read có thể đi `queued → running → succeeded|failed`. `awaiting_approval` có nhánh declined/expired/cancelled; queued có nhánh cancelled/failed. `dispatching` là ranh giới từ đó không còn cancellable; worker phải claim/check trong transaction trước ranh giới này. Unknown chỉ reconcile → succeeded/failed khi có evidence xác định; không có evidence thì giữ unknown và chặn write mới trên server.

Invalidated approval đưa operation awaiting_approval sang failed với `POLICY_CHANGED`, `BINDING_CHANGED`, `TOOL_REGISTRY_CHANGED` hoặc `MEMBERSHIP_REVOKED`. Cùng thay đổi ở queued đưa failed trước dispatch. Sau dispatch không giả hủy host: operation tiếp tục track/reconcile kết quả thật; ghi audit về quyền/binding bị đổi và không retry bằng binding mới. Expired pending approval đưa operation expired; declined đưa declined; cancellation explicit đưa cancelled và invalidates pending approval.

Approval và operation status không giống nhau: approved có thể đi cùng operation failed do precondition/revoke ngay trước dispatch. Adapter “accepted” đưa running; succeeded yêu cầu receipt completion hoặc read verification phù hợp action. Operation ID phải tồn tại bền vững trước khi dispatch; 202 chỉ xác nhận backend đã nhận.

Worker ghi durable dispatch-attempt trước host call. Recovery của lease expired ở dispatching/running phải reconcile receipt/state theo operation ID; không reset queued rồi gửi lại tự động. Redispatch chỉ khi capability durable_operation_dedupe đã kiểm chứng và adapter retention vẫn bao phủ attempt. Không có dedupe/evidence thì unknown và block write mới/queued tới khi reconcile, kể cả worker crash trước khi kịp ghi acknowledgement. Outbox redelivery giữ nguyên operation ID.

Ví dụ save request, không có boolean approval:

```http
POST /api/v1/workspaces/ws_01/servers/srv_01/operations
Idempotency-Key: 7f5be742-e85f-48a0-9c84-91c4d70cb752
X-CSRF-Token: <session-csrf-token>
Content-Type: application/json

{"action":"save_world","arguments":{}}
```

Response 202 (projection các field chính, DTO đầy đủ theo bảng ở trên):

```json
{
  "data": {
    "operation": {
      "id": "op_01",
      "serverId": "srv_01",
      "action": "save_world",
      "arguments": {},
      "status": "awaiting_approval",
      "revision": 1,
      "approvalId": "apr_01",
      "cancellable": true
    },
    "approval": {
      "id": "apr_01",
      "operationId": "op_01",
      "status": "pending",
      "intent": {"action":"save_world","arguments":{},"digest":"sha256:<canonical-intent-digest>"},
      "expiresAt": "2026-10-05T10:05:00Z"
    }
  },
  "meta": {"requestId":"req_01"}
}
```

## Automation, companion và events

Các path có prefix workspace như trên; server-bound resource luôn xác minh server/workspace.

| Method/path | Input → success | Hành vi |
| --- | --- | --- |
| GET `/servers/{serverId}/automations` | 200 paged Automation | member |
| POST `/servers/{serverId}/automations` | `{kind:"restart_when_empty",enabled:false,cooldownSeconds:600}` → 201 Automation | owner/admin; condition/action do server gán zero players + restart requireEmpty true |
| PATCH `/servers/{serverId}/automations/{automationId}` | `{enabled?,cooldownSeconds?}` → 200 Automation | owner/admin + If-Match; cooldown 60–86400; enabled không cấp quyền auto approve |
| POST `/servers/{serverId}/automations/{automationId}/evaluations` | `{}` → 200 AutomationRun | operator/admin; đọc fresh condition; paused trả paused; đủ điều kiện tạo awaiting approval operation |
| GET `/servers/{serverId}/automations/{automationId}/runs` | 200 paged AutomationRun | member; worker background và Test dùng cùng evaluator |
| POST `/servers/{serverId}/companion/messages` | `{intent:"health"|"players"|"backup_checklist",question?:string}` → 200 CompanionReply | member + read policy tương ứng; max question 300; preset có evidence, checklist không tạo backup |
| GET `/servers/{serverId}/events` | `Last-Event-ID` hoặc `after` cursor → 200 text/event-stream | member; mỗi event kiểm tra effective read scope; approval/operation events chỉ requester/admin |

Automation actor là service principal ràng buộc creator/workspace; audit ghi creator và run ID. Khi creator mất quyền, workflow pause và pending proposals invalidated. Interval đề xuất 30s; cooldown tính từ successful dispatch, dedupe một active run/automation và một write/server. Repeated evaluation phải trả existing proposal, không tạo approval mỗi tick. Pause chặn run mới và cancel proposal đang chờ của workflow; không rollback dispatch đang chạy. Worker recheck enabled và fresh-empty ngay trước dispatch.

App SSE có `id` cursor workspace/server scope, `event` status.updated/players.updated/console.appended/operation.updated/approval.updated/policy.updated, JSON `data:{eventId,serverId,sequence,occurredAt,resourceId,revision}`. Đây là invalidation notice, client refetch authorized REST resource; không broadcast secret/console content cho người không có logs permission. Snapshot/player notifications cũng lọc đúng policy. Reconnect replay cursor giữ 15 phút; cursor cũ trả 410 `CURSOR_EXPIRED` trước mở stream, client lấy snapshot/list mới rồi subscribe. Event at-least-once, dedupe eventId, dùng revision để bỏ event cũ. Revoke membership/session đóng stream; thay policy cập nhật filter ngay, không đợi tab reload. HTTP polling có backoff là fallback. App SSE này hoàn toàn độc lập với transport MCP.

## MCP mapping

MCP mapping bên dưới mô tả **facade inbound Sune**, không phải names/schema đã xác minh ở MCP PikaMC. Với upstream hiện có, backend dùng MCP client adapter, discovery qua đường TLS/private, rồi explicit allowlist mapping từng tool. `ping` trong README tham chiếu không chứng minh đủ capability status/players/logs; transport và revision upstream phải pin riêng. Xem [kế hoạch discovery](PIKAMC_CLOUDFLARE.md). Token upstream không xuất hiện trong DTO/API response/browser; không đưa public HTTP endpoint vào wizard HTTPS.

MCP tool input bổ sung `workspaceId,serverId` vào typed arguments; caller token vẫn phải có scope objects ấy. Tool write bắt buộc thêm `idempotencyKey` cùng constraints như REST, namespace `(workspace, principal, tool, key)`, fingerprint gồm server + canonical arguments. Retry cùng key/intent trả operation ID cũ, intent khác trả conflict; JSON-RPC request ID không là dedupe key. Tool schema phải hướng dẫn client giữ key qua retry; không tạo key mới khi outcome chưa rõ. Domain check auth/scope trước replay như REST. `get_operation` nhận `workspaceId,operationId`. Tools read trả cùng DTO REST, write trả operation/approval reference + đường dẫn app relative `/approvals/{approvalId}` (frontend approval route cần xây ở milestone integration). Request ID, policy, freshness và provenance giữ nguyên qua facade. Không có tool decide approval.

`tools/call` thất bại nghiệp vụ trả tool error/result theo MCP SDK/schema, phân biệt protocol error invalid tool/input với policy/host failure. `awaiting_approval` là kết quả request hợp lệ, không giả `succeeded`. Native structuredContent phải thỏa outputSchema; text chỉ tóm tắt. Baseline version/transport/auth theo [ARCHITECTURE.md](ARCHITECTURE.md); REST/OpenAPI không định nghĩa JSON-RPC transport.

## Mã lỗi và xử lý client

| HTTP | Code chính | Client xử lý |
| --- | --- | --- |
| 400 | INVALID_CURSOR, INVALID_QUERY | Không retry input cũ |
| 401 | UNAUTHENTICATED, SESSION_EXPIRED | Dừng live reads/stream, mở auth; không fallback demo |
| 403 | FORBIDDEN, POLICY_BLOCKED, CSRF_INVALID, ORIGIN_DENIED | Hiển thị quyền bị chặn; không tự xin grant |
| 404 | RESOURCE_NOT_FOUND | Resource absent hoặc ngoài tenant scope |
| 409 | NAME_CONFLICT, IDEMPOTENCY_CONFLICT, CONNECTION_ALREADY_BOUND, CHECK_IN_PROGRESS, APPROVAL_STALE, PRECONDITION_FAILED, OPERATION_NOT_CANCELLABLE, SERVER_BUSY, STALE_CONNECTION_CHECK | Refetch conflict context; không gửi write mới tự động |
| 410 | CURSOR_EXPIRED | Refetch baseline rồi subscribe lại |
| 412/428 | REVISION_CONFLICT / PRECONDITION_REQUIRED | Giữ draft, refetch ETag và cho review lại |
| 422 | VALIDATION_FAILED, UNSUPPORTED_ACTION, CAPABILITY_UNAVAILABLE | Chi tiết field/tool an toàn; không fake result |
| 429 | RATE_LIMITED | Retry-After; đề xuất 60 reads/min/user/server, 10 proposals/min/user/server, một active check/connection |
| 503/504 | ADAPTER_UNREACHABLE, ADAPTER_UNAUTHORIZED / ADAPTER_TIMEOUT | Chỉ retry read với backoff; sau accepted write xem Operation |

Failed/unknown operation được trả GET 200 cùng status và errorCode `EXECUTION_FAILED`, `EXECUTION_OUTCOME_UNKNOWN`, `POLICY_CHANGED`, `MEMBERSHIP_REVOKED` hoặc `PRECONDITION_FAILED`; không dùng HTTP 500 để giấu operation ID đã tạo. Snapshot đọc cache unavailable trả 200 có null/freshness; connection check final lỗi nằm trong check. 503/504 cho yêu cầu chưa tạo operation hoặc read trực tiếp thất bại.

## Hợp đồng tích hợp frontend tương lai

1. Repository/client async là seam mới; chọn mode demo/live explicit. Giữ local language/theme/music/motion/companion visibility và artwork/CSS. Không đổi frontend trong đợt proposal này.
2. Session/workspace/server ID từ backend; GET list rỗng có empty state. Remove fallback `defaults` riêng live path tại dashboard; không điền sample players/metrics hoặc hardcoded user/Admin khi thiếu data.
3. Projection chuyển bytes → GB, seconds → locale uptime/session, timestamp → time label, gameRole null → nhãn unknown; renderer cần placeholder khi unsupported/null. Metric memoryTotal null/0 không chia để tạo NaN/Infinity. Không đồng nhất unknown/unreachable với offline.
4. Form submit cần await API rồi cập nhật state theo response. `completeConnection` không thể giữ boolean đồng bộ khi gọi live API; promise phải được await. Policy dropdown dùng local draft; Save PUT + If-Match, không mutate effective state trước server response.
5. Bound request token gồm workspaceId/serverId/route/generation; cleanup abort reads và subscriptions. Response tới muộn không ghi đè server mới. Dùng revision chống event/out-of-order; theme/language rerender không tạo lại write/idempotency key.
6. Dialog phải hiển thị immutable server/action/arguments/expiry từ Approval; submit decision backend và theo dõi operation. Đóng dialog chỉ hủy hiển thị; cần explicit decline/cancel để thay nghiệp vụ. Route change không cancel host đang chạy.
7. Clear console là visibility/cursor local; audit vẫn bền vững. Chart dashboard lấy metrics thật; landing/workflow/MCP marketing chart giữ sample có nhãn. Companion là preset có evidence tới khi model được triển khai rõ.
8. Kiểm chứng runtime trước bật live: tenant scope, policy floor, null/freshness, concurrent approval, idempotency/body mismatch, cancel/dispatch race, revoked access SSE, connection binding stale, unknown outcome và async frontend regression. Không coi các trường hợp này đã test bởi FRONTEND_QA.md (chỉ kiểm chứng demo).
