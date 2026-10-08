# Khảo sát mã nguồn Sune cho backend

Ngày khảo sát: 2026-10-05. Phạm vi: đọc mã frontend và tài liệu để xác định dữ liệu mô phỏng, hành động nghiệp vụ, vòng đời bất đồng bộ và điểm tích hợp. Chưa thay đổi hoặc kết nối frontend tới backend.

Đây là snapshot lịch sử; số dòng và trạng thái UI dưới đây tại ngày khảo sát ban đầu. Khảo sát và cập nhật mới ngày 2026-10-08 nằm trong [FRONTEND_SAAS_REVIEW.md](FRONTEND_SAAS_REVIEW.md), với định hướng [SaaS MCP Server](SAAS_BLUEPRINT.md). Quy trình đa tác nhân ghi ở đây không còn áp dụng theo AGENTS.md hiện hành.

## Căn cứ và trạng thái hiện tại

- [README gốc](../../README.md), [README frontend](../../sune-preview/README.md) và [FRONTEND_QA.md](../../sune-preview/FRONTEND_QA.md) đã được đọc trước khi khảo sát. Hướng dẫn local `AGENTS.md` và `docs/agents/architecture.md` cũng đã được đọc; hai tệp này đang ignored, không được theo dõi trong Git nên không có liên kết xuất bản.
- Frontend là HTML/CSS/JavaScript thuần. Các module dùng IIFE và global `window.Sune*`; `app.js:146` công bố `SunePreview={state,api,render}`. `api` tại `app.js:41` là helper của giao diện, chưa phải HTTP client.
- [index.html](../../sune-preview/index.html):39–46 tải script core; [app.js](../../sune-preview/app.js):88–103 tải các module dashboard/account/connect/resources theo route.
- Tìm toàn bộ JavaScript bằng `rg -n -g '*.js' 'fetch\(|XMLHttpRequest|WebSocket|EventSource' sune-preview` không tìm thấy lời gọi network nghiệp vụ. Asset/module/audio loading vẫn có HTTP của trình duyệt; kết quả này không có nghĩa trang không tải tài sản.
- Mọi trạng thái nghiệp vụ được mô phỏng trong bộ nhớ, mất khi reload. LocalStorage hiện giữ các preference giao diện/nhạc/chuyển động, không có session backend hoặc host credential.
- README và FRONTEND_QA mô tả rõ: chưa có live Minecraft, authentication, AI execution, billing hoặc deployment. Những kiểm chứng UI trong FRONTEND_QA là kết quả frontend trước đây, không phải kết quả backend mới.

## Dữ liệu và đường chạy nghiệp vụ

Vị trí dòng dưới đây thuộc phiên mã tại thời điểm khảo sát. Đường dẫn liên kết mở tệp nguồn; dòng được ghi trong cột căn cứ.

| Domain | Shape quan sát được | Căn cứ và hành động |
| --- | --- | --- |
| Workspace/account | `state.workspaceName`; danh tính Frostbyte/Admin viết cứng, chưa có user/session/membership | [auth.js](../../sune-preview/auth.js):119–126 ghi workspace name khi signup rồi điều hướng `/connect`; signin điều hướng dashboard. [dashboard.js](../../sune-preview/dashboard.js):88–90 dựng account/role bằng nhãn cố định. |
| Server | `{id,name,online,status,players,maxPlayers,tps,memoryUsed,memoryTotal,cpu,ping,uptime,version,world,restart}` | [app.js](../../sune-preview/app.js):7–20 seed ba server; :48–64 tạo connection sample. Server mới có thêm `hostType,source:'demo'`, endpoint không được lưu vào server. [dashboard.js](../../sune-preview/dashboard.js):175–176 chọn server, :206 đổi tên. |
| Player | `{name,role,session,ping}`; chưa có UUID hoặc session ID | [app.js](../../sune-preview/app.js):7–10. [dashboard.js](../../sune-preview/dashboard.js):75 search client-side; :185–188 kick/ban bằng `playerOverrides[serverId]`, whitelist chỉ ghi log. Role ở đây là nhãn game, không phải quyền workspace. |
| Snapshot/telemetry | TPS numeric; memory GB; CPU %; ping ms hoặc null; uptime/restart là chuỗi trình bày | [dashboard.js](../../sune-preview/dashboard.js):66 render metrics; :159 health đọc sample và log; :73 chart/times viết cứng, không lấy lịch sử từ state. |
| Console và audit | `dashboard.logs[serverId]:[{time,type,text,actor}]`; types INPUT/INFO/SUCCESS/ERROR; time chỉ HH:mm:ss | [dashboard.js](../../sune-preview/dashboard.js):48–54 seed/append; :138–154 submit command; :164–165 copy/clear local; :67 console lấy 8/80 dòng; :208 command history lấy INPUT. Chưa có event ID, ISO timestamp hoặc sequence. |
| Policies | `serverPolicies[serverId]`, keys `status,players,logs,messages,commands,restart,moderate,stop,restore,delete`; values allow/approval/block | [dashboard.js](../../sune-preview/dashboard.js):10,16–20 khởi tạo/clone per server; :179 dropdown đổi policy ngay; :170 nút Save chỉ log/toast. |
| Connection wizard | `{step,hostType,name,endpoint,testOutcome,testStatus,permissions:{messages,commands},complete,submitted,errors,completedServerId?}` | [connect.js](../../sune-preview/connect.js):7–10 model; :119–137 config; :139–150 timer test; :196–212 hoàn tất. [app.js](../../sune-preview/app.js):48–64 `completeConnection()` đồng bộ, trả boolean. |
| Operation | `dashboard.operation:{serverId,status:'starting'}`; một startup đang chạy trong toàn dashboard | [dashboard.js](../../sune-preview/dashboard.js):161 start dùng policy restart; :232–238 timer 900 ms; :141 stop đổi offline và xóa players; :137 restart chỉ ghi log. |
| Automation | `dashboard.automation:boolean`, dùng chung mọi server; chưa có ID/rule/schedule/run | [dashboard.js](../../sune-preview/dashboard.js):79 UI workflow; :168 toggle; :169 Test kiểm tra enabled/player count/online rồi mở confirmation restart. Không có worker nền. |
| Companion | `{hidden,threads:{[serverId]:{intent,question}},drafts,errors,focus?}`; intents welcome/health/players/backup/unsupported | [dashboard.js](../../sune-preview/dashboard.js):24–35 dựng reply từ snapshot; :190–201 regex phân loại; chưa có LLM, tool planning hoặc transcript nhiều lượt. |
| Landing workflow | `livingWorkflow:{phase,remaining,approved}`; phases idle/reading/proposing/waiting/running/complete/cancelled | [living-workflow.js](../../sune-preview/living-workflow.js):4–12 model; :33,48–50 snapshot Boreal 19.9 TPS/3 players viết cứng; :175–180 save/cancel mô phỏng; :156–164 audit là chữ tĩnh. Không sửa dashboard data. |
| Auth draft | Module state `{route,values,passwordVisible}` chứa các input trong bộ nhớ | [auth.js](../../sune-preview/auth.js):24 signup name/email/password/workspace/terms, signin email/password/remember, forgot email; :69–88 draft; :90–128 validate/timer; :203–213 cleanup. Chưa tạo account/session/email thật. |
| Preferences | EN/VI, light/dark/system, companion hidden, motion, music preferences | [app.js](../../sune-preview/app.js):3–5,13–14,46–47; [dashboard.js](../../sune-preview/dashboard.js):13,119; [living-motion.js](../../sune-preview/living-motion.js):12,70; [music-player.js](../../sune-preview/music-player.js):5–6. Không phải quyền host. |

## Commands, tool names và chính sách

Tên tool bên dưới là nội dung UI, chưa phải MCP đã triển khai. Căn cứ: [dashboard.js](../../sune-preview/dashboard.js):81,138–154,185–204.

| Hành động UI | Policy key hiện có | Tool name UI |
| --- | --- | --- |
| Health / `tps` | status | `get_server_status()` |
| Player list / `list` | players | `get_online_players()` |
| Read logs / `help` | logs | `read_console_logs()` |
| `say <message>` / nhắn người chơi | messages | `send_message()` |
| `save-all` / command khác | commands | `run_safe_command()` |
| Start/restart | restart | `restart_server()`; log startup dùng `start_server()` dù chưa có policy riêng |
| Kick/ban/whitelist | moderate | `moderate_player()` |
| Stop | stop | `stop_server()` |
| Restore | restore | `restore_backup()`; có policy dropdown, chưa có execution flow |
| Delete | delete | `delete_files()`; bị khóa, chưa có execution flow |

`resources.js:49` dùng `get_console_logs(limit:20)`, còn dashboard dùng `read_console_logs()`. Cần chốt tên canonical trong hợp đồng trước khi triển khai; đây chưa phải hai tool backend độc lập.

Default policy cho các server sample cho phép messages/commands (`dashboard.js:10`), nhưng connection mới dùng mặc định thận trọng hơn (`app.js:61`): status/players/logs allow; messages/commands block hoặc approval nếu người dùng bật; restart/moderate/stop/restore approval; delete block. Không sao chép default của sample thành default production.

Các keys restart/moderate/stop/restore không có option allow và delete select bị disabled (`dashboard.js:82`). Những hạn chế này hiện chỉ nằm trong UI; dịch vụ phải tự thực thi quyền và policy.

## Invariants và vòng đời cần bảo toàn

1. **Confirmation và double-submit.** `app.js:113–115` đóng dialog và xóa handlers ở mỗi render, kể cả theme/language/server change. `app.js:78–79` chống nhấn confirm nhiều lần. Backend cần approval gắn với principal, server, action, arguments và phiên bản policy cụ thể; một boolean từ client không thay thế approval record.
2. **Callback đúng server và route.** `dashboard.js:133,137,141,188` kiểm tra selected server/route trước khi chạy callback. Không để response cũ đổi server đang xem hoặc approval của server A thực thi trên server B.
3. **Connection stale response.** `connect.js:94–106,145–147` dùng generation/disposed; cleanup :225–227 hủy timer, đánh dấu interrupted. Async client tương lai cần request generation và AbortController để bảo toàn hành vi này.
4. **Lazy module load.** `app.js:120–129` chỉ render kết quả/error load khi route vẫn khớp. Loading callback cũ không được thay trang mới.
5. **Startup cancellation.** `dashboard.js:234` guard route/server; cleanup :241–243 log cancellation vào đúng server. Trong backend thật, rời trang hoặc abort request chỉ hủy việc chờ ở UI, không chứng minh host operation đã dừng. Cần trạng thái dispatch/cancellable/result rõ ràng.
6. **Auth lifecycle.** `auth.js:69–88,203–207` giữ draft qua render cùng route, xóa khi navigation/complete và cleanup timer. Network callback không được điều hướng route mới. Nếu server đã tạo session, abort UI không tự thu hồi session đó.
7. **Approval trong landing demo.** `living-workflow.js:198–202` không suy ra approval từ snapshot cũ. Timer pause ngoài viewport/hidden tab, reduced motion nhảy phase (:80–113); đây là behavior của mô phỏng. Không dùng motion/visibility để dừng hoặc tuyên bố hoàn tất tác vụ host thật.
8. **Người chơi online và restart.** Landing ghi restart bị chặn vì ba người chơi; automation chờ zero players; nút restart dashboard vẫn có thể được approve khi có players (`dashboard.js:137,169`). Chưa có invariant toàn sản phẩm “restart chỉ khi zero players”. Cần chốt policy/behavior riêng, không coi bản demo đã enforce điều đó.
9. **Clear view và audit.** `dashboard.js:165` xóa mảng dùng chung console/audit. Khi nối backend, Clear view chỉ nên đổi cursor/visibility local; audit bền vững không bị xóa bằng nút này.

## Điểm tích hợp và rủi ro migration

Đây là các đề xuất cho đợt tích hợp sau; không phải thay đổi frontend đã thực hiện.

- Giữ HTML/CSS/artwork/render, thêm một service client/projection có chủ sở hữu rõ ràng. Backend canonical có IDs, timestamps, units và capabilities; projection chuyển về fields renderer đang dùng. Phân biệt demo/live để không hiển thị sample như live.
- Chỉ hydrate `state.data.servers` không thay được nghiệp vụ: bind handlers vẫn tự sửa state và log SUCCESS. `connect.js:206–207` kiểm tra boolean đồng bộ; đổi `completeConnection` thành Promise mà không đổi handler sẽ coi Promise là thành công. Tích hợp bất đồng bộ cần một đợt riêng cho app/dashboard/connect/auth.
- `dashboard.js:37–47` fallback dữ liệu Boreal và sample server nếu nguồn thiếu/empty. Chế độ live cần biểu diễn unavailable/unsupported thay vì tự lấp sample. Hiện renderer metrics chủ yếu mong numeric/string; RCON thiếu memory/lifecycle cần DTO và presentation được bàn giao rõ ràng.
- Server IDs hiện có `boreal`, `connected-<time>`, `demo-<time>`; players chỉ name. Backend không dùng những nhãn này làm authorization principal hoặc khóa player duy nhất.
- Endpoint wizard chỉ nhận HTTPS, không userinfo/query/hash (`connect.js:21–27`, `app.js:52`). Đây là validation UI, chưa phải kiểm soát backend egress, địa chỉ nội bộ, redirects hoặc credential handling.
- Wizard name giới hạn 48 (`connect.js:123`), completeConnection 50 (`app.js:49`), rename 50 (`dashboard.js:78`). Cần chốt giới hạn canonical; hiện có khác biệt thật giữa paths.
- Policies dropdown hiện sửa ngay, Save chỉ log. Tích hợp cần editable draft và persisted version để tránh báo “đã lưu” khi request thất bại và xử lý concurrent edits.
- Existing sample logs có actor viết cứng và không ghi declined dialog. Backend cần request/decision/dispatch/result correlation, actor thật, timestamp đầy đủ và trạng thái timeout/unknown thay vì giả định success/failure.
- Authentication là form demo. Định hướng kiến trúc hiện tại do tác nhân chính chốt là external OIDC; giữ các form demo nguyên trạng tới đợt integration. Khảo sát này không quyết định xây password storage hoặc endpoints đăng ký/mật khẩu riêng.
- Automation chưa chạy nền; chart chưa live; backup companion chỉ checklist; restore/delete mới có policy UI. Không đánh dấu các chức năng này đã triển khai backend.
- Commercial pricing chưa công bố và không có billing flow (`resources.js:78`). Không suy ra yêu cầu payment từ trang pricing.

## Kiểm chứng và giới hạn

Đã đọc trực tiếp mã nguồn, tìm symbols/network/preferences bằng `rg`, đối chiếu shapes và vòng đời bằng dòng mã. Các tài liệu bắt buộc đã được đọc. Tài liệu này được kiểm tra liên kết relative tồn tại và diff/status sau khi tạo.

Không chạy lại browser QA, không mở host endpoint và không chạy MCP/auth/backend trong nhiệm vụ này. FRONTEND_QA ghi nhận headless Chrome trước đây; Safari/Firefox, screen reader thật và production hosting vẫn chưa được xác nhận. Thay đổi chưa commit ở `sune-preview/assets/music/playlist.js` được giữ nguyên.
