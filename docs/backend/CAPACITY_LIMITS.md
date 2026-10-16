# Giới hạn kỹ thuật cho private beta

## Mục đích và phạm vi

Sune sử dụng PostgreSQL đang có để điều phối lượng request đã xác thực giữa các Cloudflare Worker isolate hoặc tiến trình Node. Đây là hàng rào bảo vệ tài nguyên, không phải bảng giá, hạn mức trả tiền hay hệ thống billing.

Giới hạn theo IP ở đầu vào vẫn cần cho request chưa xác thực. Bộ admission này chỉ nhận workspace/instance đã được backend xác thực và phân quyền; không lấy trực tiếp ID từ URL, header hoặc nội dung do client khai báo. Một UUID đúng định dạng chưa chứng minh người gọi có quyền với tài nguyên đó.

## Hợp đồng mã nguồn

`backend/src/capacity.ts` xuất:

- `acquireCapacity(pool, { kind, workspaceId?, instanceId? })` trả về `{ release(): Promise<void> }`.
- `kind` là `api`, `mcp` hoặc `connector`.
- `instanceId` chỉ dùng với `mcp` và bắt buộc có `workspaceId`.
- `CapacityError` kế thừa `ApiError`: 429/`CAPACITY_LIMITED` khi hết hạn mức, 503/`CAPACITY_UNAVAILABLE` khi không thể kiểm chứng quota.
- `retryAfter` là số giây nguyên dương, dùng cho HTTP `Retry-After`; lỗi công khai không chứa credential, ID tài nguyên hoặc chẩn đoán database.

Bộ admission không thay thế việc xác thực lại grant, membership, policy, binding hoặc credential trong nghiệp vụ. Khóa ngoại kiểm chứng tài nguyên tồn tại/đúng workspace, không chứng minh quyền của người gọi.

## Hạn mức mặc định

Mỗi loại công việc được bảo vệ có ngân sách toàn dịch vụ riêng. Ví dụ MCP quá tải không trực tiếp dùng hết ngân sách tải báo cáo connector.

| Loại | Phạm vi | Request / cửa sổ 60 giây | Request đồng thời |
| --- | --- | ---: | ---: |
| API dashboard | Toàn dịch vụ | 1.200 | 40 |
| API dashboard | Mỗi workspace | 240 | 8 |
| MCP tool call | Toàn dịch vụ | 600 | 30 |
| MCP tool call | Mỗi workspace | 120 | 6 |
| MCP tool call | Mỗi instance | 60 | 4 |
| Connector | Toàn dịch vụ | 1.200 | 40 |
| Connector | Mỗi workspace | 240 | 8 |

Trong tích hợp hiện tại, ngân sách MCP chỉ tính phần thực thi callback của tool được chấp nhận qua `tools/call`, sau khi xác thực quyền và policy. Các request `initialize`, `tools/list`, `ping`, discovery, tên tool không tồn tại hoặc tham số bị SDK từ chối không dùng ngân sách tool này; chúng vẫn chịu giới hạn theo IP ở edge. Đây chưa phải quota PostgreSQL cho mọi request giao thức MCP.

API dashboard dùng phạm vi global và workspace. Route có `instanceId` vẫn xác thực instance và suy ra workspace thật, nhưng không dùng thêm quota instance dành riêng cho MCP tool. API logout, thu hồi/hủy quyền, từ chối proposal và đình chỉ/thu hồi instance được miễn admission này để còn đường phục hồi khi hết quota; kiểm tra session/CSRF/quyền/nghiệp vụ vẫn áp dụng. Connector tính báo cáo và job poll; identity, rotation, job start/result giữ luồng xác thực riêng và không dùng ngân sách này.

Khi MCP tool hết quota, SDK trả kết quả tool `isError` với `CAPACITY_LIMITED`, `retryable` và `retryAfterSeconds`; đó không phải cam kết transport luôn trả HTTP 429. API dashboard/connector trả 429/503 và HTTP `Retry-After`.
Cửa sổ bắt đầu ở lần admission đầu tiên và được đặt lại khi lần admission tiếp theo thấy đã đủ 60 giây. Đây là fixed window, có thể cho phép burst gần ranh giới hai cửa sổ; không phải sliding-window chính xác cho mọi khoảng 60 giây bất kỳ.

Release không hoàn lại số request đã dùng trong cửa sổ: request đã đi qua admission vẫn tiêu thụ tài nguyên dù nghiệp vụ trả lỗi. Request bị admission từ chối không tiêu thụ quota ở bất kỳ phạm vi nào.

Quota được định nghĩa trong `CAPACITY_LIMITS`, không cho khách hàng tự truyền số lượng hay thời gian lease. Các tiến trình phải dùng cùng phiên bản cấu hình để có hành vi nhất quán.

## Dataflow

1. Backend kiểm chứng danh tính và quyền truy cập, rồi tự xác định workspace/instance.
2. Admission mở transaction ngắn, tạo counter nếu cần và khóa theo thứ tự toàn dịch vụ → workspace → instance.
3. Sau khi lấy đủ khóa, đọc `clock_timestamp()` của database. Không dùng `now()` vì thời điểm đó bị giữ ở lúc mở transaction và có thể sai sau khi chờ khóa.
4. Xóa lease hết hạn trong các phạm vi này, đặt lại cửa sổ đã hết hạn, rồi kiểm tra cả tốc độ và số lease đang hoạt động.
5. Nếu bất kỳ phạm vi nào hết quota, rollback toàn bộ. Nếu hợp lệ, tăng mọi counter và ghi một lease ID ngẫu nhiên chung vào từng phạm vi.
6. Commit và trả kết nối PostgreSQL về pool trước khi chạy nghiệp vụ.
7. Handler chạy xong thì gọi `release()` trong `finally` để xóa lease; không giữ transaction/kết nối database trong suốt thời gian handler chạy.

```mermaid
sequenceDiagram
    participant C as Client đã xác thực
    participant B as Backend Sune
    participant D as PostgreSQL
    C->>B: Request trong phạm vi được phép
    B->>D: Transaction admission, khóa các phạm vi
    alt Hết quota hoặc DB lỗi
        D-->>B: Rollback / không xác minh được
        B-->>C: 429 hoặc 503 + Retry-After
    else Được nhận
        D-->>B: Commit counter và lease
        Note over B,D: Đã trả connection; chạy nghiệp vụ bên ngoài transaction
        B->>B: Xử lý request
        B->>D: finally: xóa lease
        B-->>C: Kết quả nghiệp vụ
    end
```

## Lease, timeout và tính đúng đắn

Lease hết hạn sau 120 giây theo đồng hồ database để tự phục hồi slot khi Worker/tiến trình chết trước khi release. Không tự retry thao tác Minecraft chỉ vì lease hết hạn.

TTL là giới hạn phục hồi cho phép ước lượng request đang chạy. Nếu một handler hoặc tiến trình bị treo lâu hơn 120 giây, slot có thể được dùng lại trong khi công việc cũ chưa kết thúc. Vì vậy số lease là hàng rào đồng thời trong điều kiện request hoàn tất trong TTL, không phải cam kết số công việc thực tế luôn tuyệt đối thấp hơn quota khi tiến trình treo vô hạn. Các timeout database/adapter ngắn và việc theo dõi request bị treo vẫn cần thiết.

Không dùng `Promise.race` với timeout rồi release ngay khi công việc phía sau vẫn tiếp tục chạy. Chỉ release khi phần xử lý được bảo vệ đã thực sự kết thúc hoặc bị hủy hoàn toàn. Nếu release lỗi, giữ nguyên kết quả/lỗi nghiệp vụ phù hợp, ghi nhận bằng log đã loại bỏ secret; lease còn lại tự hết hạn. `release()` có thể thử lại, các lời gọi lặp/đồng thời là an toàn và không xóa lease của request khác.

Transaction admission có `lock_timeout=2s`; timeout/thiếu migration/lỗi kết nối không được biến thành bỏ qua quota. API trả 503, không lộ lỗi PostgreSQL cho client. Khóa counter toàn dịch vụ tuần tự hóa admission cho cùng loại request, phù hợp quy mô private beta; cần đo latency/thông lượng thực tế trước khi tăng quy mô. Một workspace vẫn có thể liên tục chiếm phần được phép của mình; đây là quota tách tenant, chưa phải hàng đợi fair scheduling.

## Lưu trữ và quyền database

Migration `008_capacity_limits.sql` thêm:

- `capacity_counters`: một hàng cho mỗi loại request và phạm vi. Workspace/instance dùng khóa ngoại thật; global dùng một khóa cố định. Không tạo hàng theo token, UUID ngẫu nhiên từ request hoặc từng cửa sổ thời gian.
- `capacity_leases`: các lease đang chạy/chưa được dọn sau crash. Mỗi admission dọn lease hết hạn của các phạm vi sắp dùng; hạn mức đồng thời chặn số lease mới. Phạm vi không còn được truy cập có thể giữ một số lease cũ, giới hạn theo quota tại lần dùng cuối, để công việc maintenance dọn tiếp.
- Xóa workspace/instance qua quy trình quản trị sẽ cascade các counter/lease liên quan.

Runtime được SELECT/INSERT counter, UPDATE đúng hai cột `window_start,used`, và SELECT/INSERT/DELETE lease. Runtime không được xóa counter hoặc đổi ràng buộc workspace/instance. Đây là least privilege ở vai trò database, không phải RLS giữa các tenant: mã backend vẫn phải chọn đúng phạm vi và luôn kiểm tra quyền.

## Kiểm chứng

`backend/test/capacity.test.ts` chạy PostgreSQL thử riêng với runtime role, kiểm tra admission đồng thời qua nhiều pool, quota global/workspace/instance, tách tenant, rollback nhiều phạm vi, thu hồi slot, cửa sổ/lease hết hạn, thời gian sau chờ khóa, release lặp an toàn, kiểm soát quyền và lỗi database đóng luồng.

Các test sửa timestamp trong database thử để chứng minh TTL/cửa sổ; không chờ 120 giây, không gọi production và không dùng credential người dùng.

## Bằng chứng chốt 2026-10-16

Toàn backend đạt 136/136 ca Node/PostgreSQL, gồm 11 ca core capacity, 8 ca HTTP integration và 6 ca quyền operator. Main workerd đạt 14 ca có Chrome consent; ca mới giữ slot trong callback tool chậm ở giao thức mới/SSE cũ. Một ca Minecraft thật không chạy lại trong đợt này; không sửa RCON hay connector artifact. Đây không phải kiểm thử tải nhiều host/production.
