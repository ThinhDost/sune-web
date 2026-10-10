# Connection/server/MCP instance APIs — mốc 1

Ngày: 2026-10-10. Mã đã kiểm thử local và deploy production theo yêu cầu triển khai bản MCP chỉ đọc; migration 002 đã áp dụng. OpenAPI tại `backend/openapi.json` là hợp đồng thực. Frontend đã nối API theo mốc 4, giữ thiết kế hiện có. Không có thu phí, payment gateway hoặc subscription. Xem [bằng chứng rollout](PRODUCTION_DEPLOYMENT.md).

## Luồng hiện có

1. Admin đăng nhập và chọn workspace.
2. `POST /api/v1/workspaces/{workspaceId}/connections` tạo draft. Connector body: `{hostType:"rcon",mode:"connector"}`. Existing-MCP body thêm HTTPS `endpoint` và `credentialRef` UUID thuộc workspace.
3. `POST …/connections/{connectionId}/checks` với `{}`, `If-Match` của connection và key mới. Request chạy một kiểm tra có deadline 5 giây rồi trả **201 Check**, Location và ETag của check. Retry cùng key trả check hiện hành, không chạy lại adapter. `GET …/checks/{checkId}` đọc kết quả; `POST …/checks/{checkId}/cancel` dùng ETag của check để hủy kiểm tra đang chạy.
4. `POST …/servers` với `{name,connectionId,checkId}` chỉ nhận proof thành công còn hạn 5 phút, đúng binding. Backend xác minh host thêm lần nữa trước khi commit server/policy/audit. Không chấp nhận external server ID hoặc capability do browser khai.
5. `POST …/mcp-instances` với `{serverId}` tạo **draft**. `PATCH /api/v1/mcp-instances/{instanceId}` với `{state:"suspended"}` hoặc `{state:"revoked"}` cần ETag và key. `state:"ready"` cần Worker MCP/OAuth feature gate, KV binding, connection ready, original binding/capability và active entitlement; nếu gate tắt trả 503 `MCP_NOT_READY`. Xem [mốc 2](AGENT_OAUTH_MCP.md).

Tất cả các route ghi trên yêu cầu session, Origin chính xác, CSRF và `Idempotency-Key` 16–128 ASCII không có khoảng trắng. Các thao tác đổi binding/revoke/check/cancel/rename/chuyển state cần `If-Match: "<revision>"`. Thiếu revision trả 428, cũ trả 412; key cũ với body/revision khác trả 409. Replay trả tài nguyên hiện tại sau khi kiểm tra lại quyền; không phải cached response chứa quyền cũ. Role owner/admin được quản lý kết nối và instance; người ngoài workspace nhận 404.

## Route bổ sung

| Route | Kết quả |
| --- | --- |
| `GET …/connections` | Signed pagination, admin-only, không trả credential |
| `GET …/connections/{connectionId}` | Connection + ETag |
| `PATCH …/connections/{connectionId}` | Existing-MCP `{endpoint,credentialRef}`; đổi binding và vô hiệu proof cũ |
| `POST …/connections/{connectionId}/revoke` | Thu hồi terminal; không gọi hoặc xóa Minecraft host |
| `GET …/connections/{connectionId}/checks/{checkId}` | Check + ETag |
| `PATCH …/servers/{serverId}` | `{name}` 1–48 ký tự hiển thị, trim/NFC; unique trong workspace theo lowercase name |
| `GET …/servers/{serverId}`, `GET /api/v1/mcp-instances/{instanceId}` | Nay trả ETag cho resource |

Connection DTO chứa `id,workspaceId,hostType,mode,endpoint,state,revision,bindingVersion,capabilities,source,createdAt,updatedAt`. Endpoint metadata cấm userinfo/query/fragment, HTTP, IP literal, private-looking hostname và custom port. **Chưa có network fetch adapter**: kiểm tra URL này không đủ chứng minh SSRF an toàn. Adapter tương lai vẫn cần allowlist, kiểm tra DNS/IP, reject redirect và TLS verification.

Check DTO chứa `id,workspaceId,connectionId,bindingVersion,revision,state,externalServerId,capabilities,source,errorCode,startedAt,finishedAt,validUntil`. State checking/succeeded/failed/cancelled. Mã lỗi adapter được giới hạn; raw provider error/secret không trả cho browser. Lease checking quá 30 giây có thể được thay bằng kiểm tra mới sau Worker crash. Kết quả đến muộn sau cancel/revoke/đổi binding/mất role không được chuyển connection thành ready.

Credential reference là metadata do adapter tin cậy provision, **chưa có public API nhận secret**. UUID không phải bearer token và phải thuộc đúng workspace, còn active. Không có credential PikaMC trong code/test/DTO.

## Ranh giới với các mốc sau

`HostVerifier` là interface phía backend, nhận binding và AbortSignal, trả external identity/canonical read capabilities/provenance. Tests inject double có `source:"fixture"`; production cấm fixture provenance. Mặc định không có adapter: Check kết thúc failed với `HOST_ADAPTER_NOT_CONFIGURED`, connection unreachable. Server registration bị chặn. Không có route để browser tự gửi kết quả kiểm tra.

Quyền read capability lấy từ kết quả được xác minh, không suy ra từ host type. Không tạo observations khi verify/register. Snapshot chưa có sample trả unavailable và metric null; players unsupported khác với danh sách người chơi rỗng. Write tools vẫn disabled. MCP transport/client authorization đã xây ở [mốc 2](AGENT_OAUTH_MCP.md); connector enrollment/observations ở mốc 3. Production chưa deploy các extension này.

Hạn mức một non-revoked instance/workspace là **giới hạn kỹ thuật private beta**, không phải gói tính tiền. Transaction khóa workspace để kiểm tra quota và tạo instance; cả draft và suspended đều chiếm hạn mức. Revoke giải phóng hạn mức; instance mới có ID/endpoint khác. Đổi binding suspend mọi instance liên quan; instance lưu binding version ban đầu, không tự nhận quyền từ binding mới.

Migration `002_connection_lifecycle.sql` thêm revisions/timestamps/capabilities, checks, credential references và audit resource IDs. Foundation không đổi. Migration tool xác minh applied history là prefix hợp lệ có checksum và đúng tập bảng của phiên bản đã áp dụng trước khi nâng cấp. Runtime privilege module chỉ dùng bởi migration tool; kiểm thử bằng role hạn chế xác minh lifecycle hoạt động nhưng không sửa audit, migration hoặc provision credential.

## Kiểm chứng

Chạy `rtk npm test` và `rtk npm run worker:test` trong `backend/`. Tests dùng PostgreSQL tạm riêng và mock adapters/Discord; không đọc `.env.*`, không gọi Minecraft hoặc Neon. Workerd kiểm tra canonical routing, compiled schemas, draft/check/revoke và quyền tenant. `worker:test` chỉ tạo bundle bằng `wrangler deploy --dry-run`, không publish. Các tests này chưa chứng minh dữ liệu Minecraft thật hoặc Antigravity consent.
