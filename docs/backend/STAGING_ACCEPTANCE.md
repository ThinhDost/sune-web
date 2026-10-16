# Hồ sơ staging — 2026-10-16

## Mốc mã nguồn đã kiểm chứng

- Build TypeScript đạt; 136/136 hồi quy backend/PostgreSQL đạt.
- 51/51 kiểm thử mới đạt: release target 13, database 5, nâng schema 3, Cloudflare 14, artifact 8, operations staging 8.
- 17/17 kiểm tra gateway/đóng gói/audio đạt; bộ audio trong đó bao phủ 11 trường hợp.
- API và operations Worker dry-run với cấu hình staging đạt.
- Diễn tập004→008 dùng dữ liệu tổng hợp, archive đã lưu/restore quarantine, giữ dữ liệu cũ và MCP client qua rotation.
- Giữ nguyên frontend layout và playlist chưa commit. Gói staging dùng playlist HEAD đã commit.

## Hạ tầng thực tế

Đã provision Pages project, OAuth KV, Hyperdrive và database sune_staging với 30 bảng/8 migrations. Runtime role sune_runtime_staging; Hyperdrive tắt cache, TLS verify-full, connection limit 5. Người dùng đã tạo app Discord Sune Staging/callback và lưu secret riêng; cấu hình deploy đã qua guard input/hash.

Reader sune_ops_staging_reader kết nối Neon qua TLS xác minh, status ok, không có connector hoặc operation. Không cấp quyền kết nối production; không bật retention apply. Cấu hình Cron mới được build, chưa có bằng chứng invocation cloud.

Đọc lại production: sune_production vẫn 23 bảng/4 migrations 001–004, một workspace/một connector còn hiệu lực; Worker production chưa thay đổi.

## Đang chờ ở thời điểm commit mốc mã nguồn

Publish API/Pages/operations staging và kiểm tra HTTP/Cron thật; người dùng tự Discord staging consent, connector/Agent staging và write approval. Đây chưa là cổng B hoàn tất, chưa là nâng production.

Production migration còn chờ backup thật đã phục hồi thử và bản archive/key ngoài máy. Chưa triển khai alert delivery, backup tự động, remote DR cutover hoặc nhiều host độc lập.

Hồ sơ chi tiết/hash/resource proof riêng ở backend/.local/releases, không chứa raw secret trong tài liệu công khai. Xem [runbook](STAGING_RELEASE.md), [custody](BACKUP_CUSTODY.md) và [tiến độ](PROGRESS.md); private beta vẫn khoảng 88%.

## Publish và chấp nhận staging

- API version f2db27d1-c3a6-481d-83b8-3029c5ca56c7; Pages ae3016be-fa5c-4b5b-b9fb-8de2ab145c4c tại https://sune-web-staging.pages.dev. Source release e42ddc1.
- GET tài nguyên Cloudflare thật đã khớp origin, service binding, KV và Hyperdrive/database/role staging. Production Worker vẫn 730cbcdb-aaf7-411d-90ea-2216fafc8699.
- HTTP health/readiness/providers 200, anonymous session 401, Discord start 302 đúng callback/scope và cookie Secure/HttpOnly, preview API 403, audio range 206. Chrome desktop 1440×900 và phone 390×844: Discord CTA hiện, không overflow/pageerror.
- Người dùng đã xác nhận Discord staging sign-in, logout và sign-in lại thành công.
- Backup staging thật được capture mã hóa và đọc lại từ tệp đã lưu; restore 30 bảng/9 hàng tại thời điểm chụp, sourceContentVerified=true, quarantined=true. Nguồn chụp trước xác nhận đăng nhập thật; không sao dữ liệu production.
- Phát hiện/sửa pg-cloudflare thiếu getPeerCertificate khi bật SCRAM-PLUS. Scheduler focused 10/10 đạt; workerd với Neon staging thật đạt observe/health ok, retention dry-run, deleted rỗng. Chưa tính đó là invocation Cron cloud.
- Worker operations bản đầu đã publish observe; bản sửa tương thích chờ publish và Cron thật. Connector/Agent staging chưa được xác nhận.

## Tối ưu observe trước chốt Cron

Cron cloud version 2c64286b đã kết nối được Neon nhưng hai lượt chạm deadline 20 giây. Không tăng deadline: gộp 9 retention COUNT thành 1 query, giữ operationsdue riêng và nguyên nhánh apply/checks. Build và 20/20 focused đạt; workerd→Neon thật đạt observe/health ok, duration 3653 ms, deleted rỗng. Bản tối ưu chờ publish/Cron xác nhận.

## Bổ sung giảm roundtrip cấu hình

Fullsuite tại 4e82489: 188/188 đạt. Tối ưu COUNT chưa đủ trên cloud; giữ 20s và thêm cache statement_timeout≤min(5s,remaining), invalidation khi SQL settings/transaction có thể đổi; 12/12 focused đạt. Workerd thật 2249 ms, phase complete, health ok, một connector fresh và 0 deleted. Log phase/timing để đọc được nơi nghẽn. Chờ Cron bản mới.

Connector staging đã enroll, generation 1, báo RCON thật 0 người, allowApprovedWrites=false. Minecraft/RCON lắng nghe 127.0.0.1 cổng 25570/25576; không chứng minh hai host độc lập. Người dùng đã xác nhận instance ready. Profile Antigravity CLI 1.3.5 sune-staging-readonly-dc1f3a5f đã thêm không bearer tĩnh; Authenticate sau nút Cho phép đọc đang lỗi gateway 503, chưa ghi nhậnread/grant thành công.


## Ngân sách thời gian Cron staging

Cron cloud đã chạy đúng version d9c8befd nhưng vẫn chạm deadline 20 giây tại pha retention: schema 1333 ms, role 4646 ms, lock 412 ms, status 4932 ms, retention 7325 ms; CPU chỉ 61 ms. Số liệu cho thấy thời gian chờ kết nối/query trên đường Cloudflare–Neon chiếm phần lớn. Cấu hình riêng staging chuyển sang tổng tối đa 30 giây đã được parser hỗ trợ, giữ từng SQL tối đa 5 giây, mặc định chung 20 giây và observe/không xóa. Build và 8/8 kiểm thử cấu hình đạt; chờ publish và invocation Cron của version mới.

Ở OAuth Agent staging, người dùng đã nhận mã sau khi cho phép đọc; CSDL xác nhận một quyền active và một consent hoàn tất. Antigravity đổi mã lấy token trả invalid_grant; chưa xác nhận MCP read thành công. Không xem bước tạo mã là kiểm thử toàn luồng đạt.


## Chẩn đoán lỗi đổi mã OAuth

Thêm hook SDK chỉ bật khi đồng thời OAUTH_DIAGNOSTICS=true và origin đúng https://sune-web-staging.pages.dev. Log chỉ gồm event/code/status/category/reason trong danh sách cố định; bỏ description, detail, URL, body, cookie, token và mọi ID. Production không bật được hook kể cả đặt nhầm flag. Lỗi trả client giữ nguyên nội dung chung; không đổi kiểm tra mã, PKCE, redirect hay thu hồi quyền. Bốn kiểm thử diagnostic đạt, gồm SDK thật trong workerd với mã tổng hợp sai; 22 kiểm thử release config/artifact đạt. Hồi quy Worker/PostgreSQL đạt 13/13 trường hợp chạy; hai trường hợp opt-in Minecraft thật/browser chưa chạy trong lượt này. Chờ publish và trace lần đổi mã thật.


## Bằng chứng cloud mới nhất

Ngày 2026-10-16, Cron staging version 157ef6a8-fc42-46e5-9e3e-d3540e0586a9 (source 94c60fb) thực sự chạy outcome=ok, mode=observe, health=ok/alert=clear, phase=complete, 8 migrations. Wall time 20608 ms, CPU 80 ms, runner 18765 ms; một connector active, không connector stale/expired, không operation unknown, retention dry-run/deleted={}. Đây là một invocation thành công, chưa chứng minh độ bền dài hạn hay alert delivery.

API staging version aa323d0d-5e20-44fd-8d2f-0a7a26cfadeb (source db18e75) đã deploy hook OAuth đã lọc. HTTP smoke đạt và tài nguyên thực khớp staging; production vẫn version 730cbcdb-aaf7-411d-90ea-2216fafc8699. Chrome/workerd kiểm riêng form consent thực, Origin, PKCE và referrer đạt 1/1; cộng với 13 Worker/PostgreSQL, 4 diagnostic và 22 release checks đã đạt. Chưa có kết quả Authenticate thật sau bản diagnostic; không tuyên bố sửa xong invalid_grant.

## Xác nhận Authenticate Antigravity thật

Người dùng đã xác nhận Authenticate mới thành công với profile staging sune-staging-readonly-dc1f3a5f sau deploy aa323d0d. Đọc tổng hợp CSDL staging ghi nhận một token exchange guard đã tiêu thụ, một connection ready và observation trong hai phút gần nhất. Không đọc code/token/cookie. Lỗi invalid_grant cũ chưa xác định được nguyên nhân chính xác; bản deploy chỉ thêm chẩn đoán, không nới kiểm tra PKCE/redirect/mã dùng một lần. Đang chờ kết quả tool đọc thật trước khi chốt MCP toàn luồng.

Cron cùng version 157ef6a8 đã có lượt thứ hai outcome ok/health ok, wall time 18184 ms, CPU 65 ms, runner 16570 ms, deleted={}. Hai lượt khỏe chưa chứng minh vận hành dài hạn.


## Đọc MCP thật và canary rotation staging

Người dùng xác nhận Antigravity profile sune-staging-readonly-dc1f3a5f đọc server online, 0 người chơi. Luồng Discord/Agent consent → đổi token → MCP → observation Minecraft thật đã có xác nhận, trước rotation.

Canary 2026-10-16T15:51:59Z trên duy nhất connector staging: xác minh PID/lệnh/thời điểm tạo process sở hữu, ACL thư mục, không pending rotation/operation, allowApprovedWrites=false; dừng connector, chạy CLI --recover-lock --rotate --once rồi khởi động lại cùng settings. Generation 1→2, credential đổi; connector/connection/deployment/binding giữ nguyên, sequence tăng, report fresh/connected/0 người chơi. Khóa cũ GET identity=401, khóa mới=200; retry đúng rotationId/deployment/credential mới bằng bearer cũ=200, không thêm event hoặc generation (chỉ một event mới). Ba grant Agent giữ nguyên ID/revision/state/scopes trong CSDL. Sau restart process lock đúng chủ và report mới thế hệ 2 đạt. Không đổi RCON password, không chạy write, không mutate production.

Đang chờ người dùng gọi tool mới bằng cùng phiên Antigravity, không Authenticate lại, để xác nhận token Agent còn dùng sau rotation; sau đó còn kiểm thử thu hồi và dashboard staging. Proof riêng trong backend/.local/releases/staging-rotation-proof.json không chứa credential.


Người dùng đã gọi tool mới bằng cùng phiên/profile Antigravity sau rotation, không Authenticate/cấp quyền lại, và xác nhận vẫn online/0 người chơi. Như vậy canary rotation đã có bằng chứng Agent thật, bổ sung cho so sánh grant CSDL. Đang chờ kiểm thử thu hồi quyền Agent và dashboard staging.


## Thu hồi Agent và tương thích connector cũ

Người dùng yêu cầu tool đọc mới sau khi tự thu hồi trên staging và báo MCP Gateway 401 Unauthorized / invalid_token. Đối chiếu CSDL: 0 quyền active, 3 quyền revoked; connection vẫn ready, credential generation 2 và report fresh/connected/0 người chơi. Phần mô tả refresh trong câu trả lời của Agent chưa được coi là một trace refresh riêng; bằng chứng lần này là yêu cầu đọc mới bị chặn và trạng thái grant trong CSDL. Chưa có xác nhận dashboard từ người dùng.

Artifact chỉ đọc production c44c48b được tải và đối chiếu đúng bytes với Git: 8343 bytes, SHA256 6cd7eba0b2a857d1cbcb9e5d1cfdaf3d2548b7bfc88b81cf9316a151b58b5185. Sau audit, canary dùng cùng settings canonical trên staging, tạm dừng đúng process candidate, phục hồi lock chết bằng CLI hiện hành, chạy artifact cũ --once rồi chạy lại candidate. Legacy report được API mới chấp nhận: sequence tăng đúng một, generation 2 và toàn bộ field settings mới được giữ, deployment/binding không đổi, không thêm rotation event, Minecraft connected/0 người chơi/report mới. Candidate sau restart tiếp tục báo dữ liệu mới; quyền Agent vẫn revoked, host writes vẫn false. Không chạy hai connector đồng thời hoặc khôi phục settings cũ. Proof riêng ở staging-legacy-compatibility-proof.json và staging-revocation-proof.json.


## Quan sát tài nguyên trong cửa sổ canary

Lần đọc GraphQL lúc kiểm tra mới nhất, cửa sổ từ 2026-10-16T15:00:00Z tới thời điểm truy vấn: Cloudflare báo 723 invocations status success, errors=0. Đây là trạng thái thực thi Worker, không có nghĩa mọi HTTP response là 2xx; các 401 do thu hồi được xử lý có chủ đích vẫn cần kiểm riêng. Chưa phải soak/load test 24 giờ hoặc chứng minh nhiều host. Thống kê lịch sử trong khung chẩn đoán trước đó có 26 exceededResources; chưa có trace đủ để gắn nguyên nhân cho từng request, không coi số 0 gần đây là đã xử lý triệt để mọi giới hạn runtime.


## Chốt phạm vi A–B

Người dùng đã xác nhận dashboard staging vẫn hiển thị dữ liệu mới và 0 người chơi sau khi thu hồi quyền Agent. Các mốc A–B đã có bằng chứng trong phạm vi ghi nhận: target/artifact/isolation và source upgrade rehearsal; Discord/connector/Agent đọc thật; rotation cùng phiên Agent; legacy artifact tương thích API mới; revoke chặn tool mới trong khi dashboard tiếp tục đọc; encrypted saved-file restore rehearsal; Cron observe cloud. Đây không phải kiểm chứng write consent/approval qua Agent thật, hai host độc lập, soak 24 giờ hoặc phục hồi production từ ngoài máy.

Preflight production chỉ đọc sau canary: PostgreSQL 18.6, 23 bảng, migrations 001–004, một connector còn hạn; TLS xác minh. Không migrate production, không cấp role backup production và không tạo/upload archive production. Người dùng chưa có nơi giữ archive/key ngoài máy và yêu cầu hướng dẫn; bước tiếp theo là C. Mã nguồn backup core đã có, còn chuẩn bị reader production riêng và bắt buộc kiểm quyền đúng profile trước capture.
