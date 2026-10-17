# Kế hoạch đưa Sune từ source candidate tới private beta — 2026-10-16

Cập nhật 17/10: reader production riêng, capture mã hóa và rehearsal file thật đã đạt (23 bảng/53 hàng, schema 001–004). Drive/Bitwarden đã được người dùng chuẩn bị; lưu/lấy lại archive/key và rehearsal hai bản lấy lại đang chờ. Cổng C chưa đóng; 88% giữ nguyên và chưa rollout production. Xem [hồ sơ backup](PRODUCTION_BACKUP_ACCEPTANCE.md) và [bước người dùng thực hiện](PRODUCTION_BACKUP_HANDOFF.md).

Cập nhật thực hiện 16/10: A–B đã được kiểm chứng theo [hồ sơ staging](STAGING_ACCEPTANCE.md). Production vẫn 001–004. C là bước tiếp theo: chuẩn bị reader backup production riêng, guard quyền capture, archive/restore thật và custody/key ngoài máy; chưa có custody và chưa thực hiện thay đổi production.

## Mục tiêu và trạng thái xuất phát

Mốc source đã xác minh: e7a9328, khoảng 88% phạm vi private beta, 30 bảng/8 migrations; 136 Node/PostgreSQL, 14 main workerd/Chrome và 3 scheduled workerd đạt. Hồ sơ triển khai gần nhất là API/Pages chỉ đọc với migrations 001–004; phải xác minh lại phiên bản đang chạy trước mọi rollout.

Mục tiêu: đưa 005–008 lên môi trường thật có kiểm soát; xác nhận đọc/rotation/thu hồi và hai lệnh có phê duyệt bằng Antigravity; vận hành có backup phục hồi được, lịch kiểm tra thật, cảnh báo tới người nhận và bằng chứng nhiều host. Billing, Google, raw console/lifecycle, adapter PikaMC và mọi loại panel tiếp tục ngoài phạm vi.

Yêu cầu hiện tại chỉ lập kế hoạch. Tài liệu không cấp lệnh migrate/deploy/provision tài nguyên hay bật lịch. Các bước cloud sẽ được trình với artifact, database đích, thay đổi và cách dừng cụ thể khi có yêu cầu thực hiện tương ứng.

## Thứ tự và cổng hoàn thành

| Mốc | Việc chính | Hoàn thành khi |
| --- | --- | --- |
| A | Chuẩn bị release và staging tách biệt | Build/chọn đúng môi trường; nhầm target bị từ chối |
| B | Diễn tập nâng schema, restore và tương thích trên staging | 001–004 → 001–008 giữ dữ liệu; API/connector cũ/mới được kiểm chứng |
| C | Chuẩn bị backup và quyền operator production | Archive đã restore thử, khóa/bản sao ngoài máy sẵn sàng; role đúng quyền |
| D | Rollout production giới hạn, tiếp tục chỉ đọc | Schema/grants → API → Pages/artifact → một connector thử đạt |
| E | Thử hai lệnh có phê duyệt bằng Agent thật | Scope/approval/execution/revoke có bằng chứng; unknown không bị chạy lại |
| F | Scheduler observe và cảnh báo | Cron/TLS/log thật đạt, người nhận nhận được cảnh báo thử/mất nhịp chạy |
| G | Retention apply, backup định kỳ và DR | Batch/cutoff được duyệt; phục hồi sang hạ tầng cô lập có quarantine |
| H | Nhiều host và tải dài | Hai host độc lập, có player join/leave, không lẫn quyền/dữ liệu; baseline tải đạt |

A–B có thể chuẩn bị mã, kiểm thử và tài liệu trước. C–H phụ thuộc quyền cloud, cấu hình riêng và những bước người dùng tự thao tác. Không tăng phần trăm chỉ vì đã viết kế hoạch.

## A. Làm công cụ phát hành và staging trước

**Khoảng trống thực tế:** `backend/wrangler.jsonc`, `sune-preview/wrangler.jsonc`, gateway và các script `production-database.ts`/`cloudflare-prepare.mjs` hiện gắn tên/origin/binding/database production. Một preview Page không tự là môi trường staging an toàn.

Công việc mã nguồn:

1. Thêm cấu hình release theo môi trường với target dự kiến rõ ràng: Pages/Worker/origin, database/role, Hyperdrive, OAuth KV và operations Worker.
2. Tách cấu hình staging, file secret riêng và session/cursor/flow keys riêng; cấu hình callback Discord staging, ưu tiên application Discord thử riêng.
3. Gateway staging chỉ gọi API staging; preview lạ vẫn bị từ chối. Giữ kiểm tra Origin, IP do gateway đặt, private service binding và không fallback fixtures trong live mode. Không sửa thiết kế/frontend hiện tại.
4. Làm preflight chỉ đọc: kiểm tra target, applied checksums, quyền hiệu lực, artifact hash, phiên bản đang chạy và chi phí/quota tài khoản trước khi tạo tài nguyên. Không in secret.
5. Ghi manifest release: commit, hash API/Pages/connector, schema cần có, bindings cần có, cấu hình scheduler và release tương thích dùng khi sự cố.

**Kiểm chứng:** cấu hình staging thiếu/sai không fallback production; staging session/token/connector không dùng được ở production; private files không vào Pages. Dùng database/branch staging riêng khởi tạo dữ liệu thử. Nếu clone production, phải xử lý/quarantine credential/session/job trước khi phục vụ clone, không coi copy database là đã cách ly credential.

Neon có branch cô lập và lựa chọn schema-only; khi thực hiện sẽ kiểm tra quota tài khoản và chọn cách không phát sinh nâng gói ngoài yêu cầu. Không mặc định branch mới là miễn phí hay là bản backup ngoài tài khoản.

**Cổng A:** candidate staging dry-run, test tách môi trường và tài liệu target/secret inventory đã qua kiểm tra; commit/push mã công cụ thuộc mốc.

## B. Diễn tập nâng cấp và client trên staging

1. Dựng schema prefix 001–004 với dữ liệu thử có quan hệ thực tế, session/grant/connector/observation; diễn tập nâng đủ 005–008.
2. Kiểm tra số migration/checksum, dữ liệu giữ nguyên, FK và quyền runtime. CLI hiện áp **toàn bộ migrations còn thiếu** trong transaction; không có tùy chọn chọn riêng `--to 005`.
3. Migrate và cấp runtime grants là các bước khác nhau. Diễn tập cả lỗi grant: chưa publish API mới cho tới khi grant được kiểm chứng.
4. Chạy Discord → workspace → enroll → reports → register/activate → Antigravity OAuth/read → dashboard → revoke ở staging.
5. Thử connector cũ còn credential hợp lệ đọc/report vào API mới; thử connector candidate identity/rotation/report và giữ cùng grant Agent. Credential cũ hết hạn/revoked phải báo cần enroll đúng luồng.
6. Chạy operations Worker staging với operator riêng, TLS Neon trực tiếp, observe; chứng minh lịch cloud và quyền từ chối tài khoản owner/runtime, không chỉ workerd mô phỏng.

**Cổng B:** có bằng chứng staging thật, upgrade rehearsal và release tương thích. Test local/workerd đã có vẫn là lớp kiểm tra riêng, không thay bằng chứng TLS/cloud/client thật.

## C. Backup và operator trước rollout production

1. Đọc lại version Worker/Pages, schema/checksum, PostgreSQL major, cấu hình/bindings hiện tại và khả năng dùng quota.
2. Tạo archive application mã hóa bằng reader/operator được cấp đúng quyền, đọc lại từ file đã lưu rồi rehearsal restore. PostgreSQL restore runtime phải cùng major; nếu runtime local chưa khớp, chuẩn bị runtime phù hợp, không bỏ guard.
3. Giữ archive mã hóa ở nơi ngoài máy; giữ bản phục hồi khóa ở nơi được bảo vệ tách biệt. Cùng ổ đĩa khác thư mục chưa là bảo vệ mất máy.
4. Lập inventory recovery cho OAuth KV, Worker bindings/secrets, connector settings/journal và world Minecraft: archive SQL không chứa những phần này.
5. Tạo NOLOGIN group và LOGIN riêng cho backup/observe/maintenance; cấp CONNECT, USAGE/SELECT cần thiết. Production hiện đã thu hồi PUBLIC CONNECT nên chỉ grant bảng là chưa đủ. Không đưa owner, migration hay runtime credential cho scheduler.
6. Xác định ai có thể khôi phục khóa, ai thực hiện cutover và thời điểm chụp dữ liệu.

**Cổng C:** archive có proof restore, custody/key được xác nhận và role kiểm tra đúng quyền. Trước khi thay production sẽ có đề xuất rollout cụ thể để người dùng xem; chưa cần gửi secret trong chat.

## D. Rollout production có giới hạn, giữ chỉ đọc trước

Thứ tự bắt buộc:

1. Chốt backup và release manifest.
2. Áp toàn bộ pending 005 → 006 → 007 → 008 theo công cụ hiện có; xác minh checksum và 30 bảng.
3. Cấp/kiểm chứng runtime grants trước API mới. Thiếu capacity tables/grants phải dừng; API mới sẽ trả 503 có chủ đích nếu không kiểm tra được admission.
4. Publish API candidate, kiểm tra Discord/session/CSRF, instance/read/revoke và tương thích connector cũ.
5. Publish Pages và connector artifact đúng hash; giữ host `allowApprovedWrites=false`, policy ghi blocked và operations schedule disabled.
6. Nâng **một connector thử được phép**; giữ deployment, sequence, settings/journal hiện hành. Kiểm tra identity, reports, rotation, Agent đọc tiếp, dashboard stale/unavailable và thu hồi.
7. Mở rộng chỉ sau canary thành công; không nâng mọi host cùng lúc.

Nếu migrations thành công nhưng grant/deploy lỗi: giữ API cũ đã kiểm chứng tương thích trong lúc sửa, không tự restore database. Nếu tương thích không chứng minh được, dừng rollout và containment có chủ đích.

**Cổng D:** read-only production đi hết luồng với connector mới, không mở quyền ghi cho host khác và có bằng chứng rotation/revoke.

## E. Bật ghi thử bằng Antigravity thật

Chỉ dùng server thử thuộc quyền quản lý hoặc được chủ host cho phép:

1. Host opt-in hai typed tools và policy approval; tài khoản dùng Antigravity consent mới `mcp:write`. Grant read cũ không được tự nâng quyền.
2. Agent đề nghị broadcast và save world; người dùng xem payload rồi tự approve hoặc reject từng yêu cầu.
3. Xác nhận proposal/decision/outbox/start permit/receipt/history khớp; reject, hết hạn, policy đổi hoặc revoke trước dispatch phải bị chặn.
4. Thử lỗi kết nối/crash trên server thử; giữ outcome unknown khi không thể chứng minh. Không tự yêu cầu chạy lại lệnh unknown.
5. Thu hồi quyền và xác minh request mới bị từ chối.

**Cổng E:** người dùng xác nhận luồng Antigravity write/approval thật và không có thực thi lặp ở tình huống đã kiểm chứng. Không mở raw console, restart/stop hay tác vụ tự động.

## F. Lịch observe và cảnh báo tới người nhận

1. Deploy operations Worker riêng với secret Neon trực tiếp của LOGIN reader, đúng database và group; không dùng Hyperdrive/pooler hay credential API.
2. Bật observe trên cloud, xác minh Cron đều, TLS/schema/role đúng và log aggregate được lọc. Dành thời gian cho cấu hình Cron truyền tới mạng; không coi một lượt chưa xuất hiện ngay là đã hỏng.
3. Người dùng chọn kênh nhận cảnh báo, đề xuất Discord riêng cho vận hành vì đã quen dùng. Chưa tạo webhook hay gửi thông báo trước khi được yêu cầu.
4. Xây bộ nhận event/trạng thái cảnh báo: loại trùng, cooldown, active/recovered, gửi lại có giới hạn và kiểm thử không lộ secret/tenant/payload.
5. Thêm theo dõi nhịp chạy độc lập: nếu scheduler ngừng hoàn toàn, chính scheduler không thể tự phát event báo mất nhịp. Cần collector/healthcheck tách riêng được chọn sau khi biết kênh/quota.
6. Thử healthy → stale/degraded → phục hồi và mất nhịp có chủ đích; xác nhận người nhận thực sự thấy cảnh báo.

**Cổng F:** quan sát cloud và cảnh báo đến đúng người đã kiểm chứng. Event clear hiện tại chỉ là mẫu healthy, không tự được tính là hệ thống dedup/recovered đã làm xong.

## G. Retention apply, backup định kỳ và phục hồi thảm họa

- Xem số due/cutoff từ observe; thống nhất chính sách giữ dữ liệu. Chỉ bật apply khi đủ quyền/backup, bắt đầu batch nhỏ rồi đo, giữ nguyên cửa sổ replay/idempotency và audit.
- Bật apply bằng maintenance LOGIN riêng, không cấp DELETE cho reader. Kiểm tra lần chạy đầu, rollback transaction khi lỗi và dấu hiệu busy/deadline.
- Xây lịch backup riêng trên runtime thích hợp; operations Worker hiện **không tự backup**. Phải chọn nơi chạy và nơi lưu vẫn hoạt động khi máy Windows tắt; không mặc định máy cá nhân luôn bật hoặc phải mua VPS mới. Đề xuất ban đầu backup hằng ngày; thời gian giữ, storage và chi phí cần chốt trước khi bật.
- Thống nhất RPO (chấp nhận mất tối đa bao nhiêu dữ liệu) và RTO (cần phục hồi trong bao lâu), rồi đo bằng diễn tập thay vì hứa số chưa kiểm chứng.
- Tạo runbook/công cụ cutover riêng vào database cô lập. CLI restore hiện chỉ cho loopback mới do nó sở hữu; không có tùy chọn restore thẳng production để dùng lại.
- Diễn tập mất quyền truy cập máy chính: lấy archive/key từ nơi tách biệt, restore/quarantine, cấp credential mới, fresh Discord/Agent consent và connector enrollment, đối chiếu state/world trước khi cho phép lệnh.
- Đánh giá riêng world backups và credential/config không nằm trong SQL archive.

**Cổng G:** retention thật có bằng chứng; backup định kỳ và recovery được người chịu trách nhiệm thực hiện thành công. Tắt lịch không hoàn tác các hàng đã xóa; muốn lấy lại dữ liệu là quy trình recovery riêng.

## H. Hai host, người chơi và tải dài

1. Có thể làm ngay bộ thử hai Minecraft/connector/workspace tách riêng trên Windows để kiểm tra scope và lỗi; ghi rõ đây là một máy vật lý.
2. Để chốt host independence cần host thứ hai thực tế có quyền chạy Node 24 và RCON private/loopback; không bắt buộc PikaMC. SFTP/IP chơi game không đủ quyền cài connector.
3. Cho ít nhất một client thử hợp lệ vào/rời server, kiểm tra danh sách/count đúng server và stale sau mất mạng.
4. Kiểm thử nhiều Agent/pool, quota 429/retry, tenant bận không đọc/sửa được dữ liệu tenant khác, và các đường revoke/rotation/receipt còn dùng được.
5. Đo baseline độ trễ, lỗi, DB connections, contention của hàng quota chung; chốt ngưỡng chấp nhận trước bài tải. Có soak test ít nhất 24 giờ đề xuất, với tiêu chí dừng khi có dấu hiệu lỗi chéo tenant/credential/write.
6. Ghi báo cáo giới hạn host/runtime, cách cài/chạy lại sau reboot và lỗi chẩn đoán an toàn cho người dùng.

**Cổng H:** hai host độc lập và tải dài có số đo. Nếu chưa có quyền host thứ hai, ghi rõ mốc này còn mở; không suy ra từ hai process local rằng đã hỗ trợ mọi VPS/panel.

## Dừng, rollback và containment

| Tình huống | Hành động dự kiến |
| --- | --- |
| Target/migration/checksum/quyền không khớp | Dừng trước bước thay đổi; sửa staging/preflight, không bỏ guard |
| Grant/deploy lỗi sau migration | Giữ schema đã nâng; sửa grant/deploy theo release đã kiểm chứng, không tự chạy down migration |
| API/Pages regression | Chỉ rollback về release đã chứng minh tương thích schema và connector đang phân phối |
| Đã phát connector mới | Không rollback API về bản004 thiếu identity/rotation; giữ settings/journal hiện hành |
| Ghi hoặc receipt bất thường | Block policy/revoke connection bị ảnh hưởng để ngăn start permit mới; xử lý permit đã cấp/unknown riêng, không auto retry |
| Scheduler/retention bất thường | Đặt enabled=false/dừng lịch, quan sát propagation và transaction; không coi việc tắt là khôi phục dữ liệu |
| Sự cố mất database/hạ tầng | Recovery cô lập, quarantine, cấp credential mới và cutover riêng có kiểm chứng |

`MCP_ENABLED=false` chỉ ngắt gateway Agent, không tự hủy job đã approve hoặc ngăn mọi job route. Không dùng nó như kill switch toàn hệ thống. Permit đã được cấp có thể còn trong cửa sổ chạy; containment phải kiểm tra receipt/host state. Không downgrade connector khi pendingRotation/pendingOperation chưa được xử lý; không chép journal/credential giữa host hay khôi phục bản settings cũ sau rotation.

Rollback Worker không trả dữ liệu trong database, KV hay các dịch vụ khác về thời điểm cũ; cần kiểm tra tương thích binding/resource trước khi chọn phiên bản. [Giới hạn rollback của Cloudflare](https://developers.cloudflare.com/workers/versions-and-deployments/rollbacks/).

## Người dùng cần tham gia khi đến mốc tương ứng

| Đầu vào | Dùng khi nào | Cách cung cấp |
| --- | --- | --- |
| Quyền Cloudflare/Neon phù hợp | Provision staging, operator và rollout | Đăng nhập/cấp quyền đúng tài khoản; secret điền riêng khi được hướng dẫn |
| Discord application/callback staging | Xác thực staging | Tự cấu hình Portal; ưu tiên app thử riêng |
| Nơi giữ archive và recovery key ngoài máy | Trước production migration | Chọn nơi bạn kiểm soát, tách bảo vệ khóa; không gửi key/chat |
| Antigravity và client Minecraft thử | Chấp nhận OAuth/write/player test | Tự consent/approve, báo kết quả hoặc mã lỗi |
| Kênh/người nhận cảnh báo | Trước xây delivery thật | Chọn Discord/email hoặc kênh phù hợp; webhook/token lưu private |
| Quyền trên host thứ hai | Chốt nhiều host thực tế | Xác nhận được chạy connector; chưa cần đưa credential để lập kế hoạch |

Không cần credential PikaMC cho A–B hoặc công việc mã nguồn. Không mặc định phải thuê VPS mới, dùng Docker hay nâng gói Cloudflare/Neon. Bất kỳ tài nguyên/chi phí mới nào phải được kiểm tra và trình rõ trước khi tạo.

## Hồ sơ và cách ghi nhận

- Mỗi mốc mã nguồn: kiểm tra phù hợp → cập nhật contract/runbook/knowledge → commit/push đúng phạm vi; giữ playlist của người dùng.
- Mỗi thay đổi cloud: ghi target, thời gian, revision/hash, schema, bằng chứng, giới hạn và cách dừng; không lưu secret.
- Mốc hoàn thành đòi bằng chứng theo cổng, không chỉ code hoặc checkbox.
- Việc nên bắt đầu đầu tiên khi thực hiện kế hoạch: **A — công cụ release/preflight và staging tách production**.

## Nguồn đối chiếu

- [Trạng thái và tiến độ Sune](PROGRESS.md), [triển khai](PRODUCTION_DEPLOYMENT.md), [rotation](CONNECTOR_ROTATION.md), [approved operations](APPROVED_OPERATIONS.md), [scheduler](SCHEDULED_OPERATIONS.md), [backup/restore](OPERATIONS_RUNBOOK.md).
- [Cloudflare Wrangler environments](https://developers.cloudflare.com/workers/wrangler/environments/): vars/bindings/secrets phải cấu hình theo môi trường, không mặc định thừa kế.
- [Neon branching](https://neon.com/docs/introduction/branching): branch cô lập, dữ liệu mặc định được sao theo parent; có schema-only.
- [Cloudflare Cron Triggers](https://developers.cloudflare.com/workers/configuration/cron-triggers/): quản lý qua cấu hình và lưu ý thời gian propagation.
