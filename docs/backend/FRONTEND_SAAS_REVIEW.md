# Khảo sát frontend Sune và điểm tích hợp SaaS

Ngày: 2026-10-08. Đã đọc AGENTS.md hiện hành, README gốc, README frontend và FRONTEND_QA.md trước chỉnh sửa. Thực hiện bằng một tác nhân chính; tài liệu đa tác nhân cũ chỉ là lịch sử. Thay đổi chưa commit trước nhiệm vụ: `sune-preview/assets/music/playlist.js`, được giữ nguyên byte và loại khỏi commit.

## Kết luận từ mã nguồn

Frontend hiện là SPA hash routes bằng HTML/CSS/JavaScript thuần, không build framework. Landing, portal, console theo scroll, BMO, music, font Việt/Anh và layout responsive đã có nhiều đợt QA. Nên giữ hệ thống này trong MVP; việc chuyển React/Next không cần thiết để kết nối API. Theo README và tài liệu deployment hiện có, frontend đã publish trên Cloudflare Pages; đợt này chỉ sửa local và push Git, không redeploy hay kiểm tra bản public có mã mới.

| Nguồn | Quan sát và ý nghĩa cho backend |
| --- | --- |
| [app.js](../../sune-preview/app.js) | `state.data.servers`, `api.server`, `completeConnection` quản lý sample trong memory; `api` là helper giao diện, chưa HTTP client. Reload reset server; ID dựa Date.now chỉ dùng demo |
| [dashboard.js](../../sune-preview/dashboard.js) | `current`/`allServers` merge fallback mẫu; log được seed local; thao tác mutate state và timer. Không dùng những fallback này cho dữ liệu live null/unavailable/empty |
| [connect.js](../../sune-preview/connect.js) | Check success/timeout/denied là timer local do người dùng chọn, không discovery. Wizard không thu credential hoặc cài connector |
| [mcp-preview.js](../../sune-preview/mcp-preview.js) | Endpoint `.example` theo selected server, JSON cấu hình không chứa secret, tool catalog theo policy local; chưa tạo resource MCP hoặc OAuth grant |
| [auth.js](../../sune-preview/auth.js) | Form và signup workspace là preview, không có session/account/recovery thật. Live integration cần provider auth và API workspace |
| [resources.js](../../sune-preview/resources.js) | Public docs/pricing/about có nhãn preview, chưa có checkout hoặc giá. Cần chốt entitlement/metering trước bật thương mại |
| [marketing.js](../../sune-preview/marketing.js), [living-workflow.js](../../sune-preview/living-workflow.js) | Illustration/maintenance simulation; giữ sample public riêng, không dùng telemetry hoặc consent thật của khách hàng |
| [Prepare-Pages.ps1](../../sune-preview/Prepare-Pages.ps1), [Cloudflare-Audio-Worker.mjs](../../sune-preview/Cloudflare-Audio-Worker.mjs) | Release đóng gói HTML/CSS/JS/assets và advanced-mode Worker cho audio range. Backend proxy sau này phải hợp nhất routing, giữ range/asset behavior |

Không có backend runtime, database schema, live business API, durable approval/audit, usage ledger hoặc payment integration. Trạng thái online/TPS/player role hiện tại không phải dữ liệu PikaMC. Game role và workspace permission là hai khái niệm cần tách trong live DTO.

## Frontend đã cập nhật

- Định vị Sune là SaaS cung cấp MCP Server cho các host Minecraft trên hero, metadata, workspace preview, docs và about; giữ scene/artwork/animation hiện có.
- Thêm `#/dashboard/mcp` và navigation, module tải khi cần: endpoint riêng cho selected server, workspace/binding, ví dụ client và copy recovery, mười hai canonical tools cùng mức quyền.
- Setup có Sune connector và existing MCP bridge. Connector preview không đòi host URL public, không cấp enrollment code; existing MCP yêu cầu HTTPS example và giữ URL host khác endpoint Sune.
- Messages/save default block trên mọi server mẫu, khi bật chỉ approval; read allow/block, lifecycle/moderation approval/block; restore/delete blocked. Tên công cụ chỉ rõ save/start/restart/kick/ban/whitelist, bỏ tên generic khỏi policy UI.
- Giữ EN/VI, themes, music, portal/BMO behavior; không đổi asset hoặc playlist đã có. Không thêm billing giả, token demo có vẻ thật hay nút provisioning khẳng định thành công production.

## Contract mapping để thay dữ liệu mô phỏng

| UI / local state | Nguồn production dự kiến | Điều cần xử lý khi nối thật |
| --- | --- | --- |
| Workspace/account | Session + workspaces/memberships | 401 login flow, empty workspace, backend role, revoke |
| Server switcher/list | Scoped `GET servers` | Empty list; selected server bị thu hồi/xóa; không fallback first-server khi ID ngoài scope |
| Connection wizard | Connection draft/check + connector enrollment | `mode=connector` hoặc `existing_mcp`; actual checkId/binding/freshness; không nhận testOutcome |
| MCP page | MCPInstance/client-config/client-grants | Dùng endpoint do backend trả, không xây URI từ tên/ID demo; provisioning/error/suspended/revoked; authorization riêng |
| Health/players | Snapshot/player observation | Unit projection, null unsupported, stale/unreachable khác offline; timestamp và provenance |
| Policies/catalog | Policy.effectiveTools + instance capabilities | Unsupported tool không executable; danh sách và call đều enforce server-side; version/If-Match |
| Console/action confirmation | Operation/Approval | 202 chưa thành công; waiting/queued/running/unknown; chuyển route không cancel server operation |
| Logs/history | ConsoleEntry + AuditEvent | Tách console runtime và business audit, pagination/redaction; clear local view không xóa audit |
| Plan status | Entitlements/usage | Số liệu ledger thực và asOf; không suy ra quota từ UI hoặc localStorage |

Nên thêm async repository layer có explicit demo/live mode, abort/generation guard cho read/subscription và DTO projections ở boundary; giữ render modules ít thay đổi. Không chuyển global sample object thành cache của API thật. Khi live thất bại hiển thị error/stale, tuyệt đối không tạo online/TPS mẫu. Không lưu host secret/token OAuth trong localStorage; browser chỉ nhận session/CSRF hoặc grant metadata theo contract.

## Kiểm chứng và giới hạn

Chi tiết ở [FRONTEND_QA.md](../../sune-preview/FRONTEND_QA.md): 64 layout/route cases, desktop/mobile, EN/VI/light/dark; setup hai mode, escape tên, copy/clipboard recovery, endpoint/server/policy isolation, confirmation, deep links/404, animation cleanup và playlist silent-open/Escape đạt. Không phát sinh JavaScript errors, HTTP failures ngoài dự kiến hoặc external endpoint request. Syntax mọi JS, whitespace và release packaging (132 files) đạt; module MCP mới có trong bundle. Playlist SHA-256 vẫn bằng giá trị đầu nhiệm vụ.

Chưa có kết quả live host/MCP/auth, account isolation thực trên database, billing, production deployment, physical-device performance hoặc Safari/Firefox. Backend đề xuất ở [SAAS_BLUEPRINT.md](SAAS_BLUEPRINT.md), với acceptance tests cho những ranh giới đó trước khi bật live.
