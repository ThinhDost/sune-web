# Scheduled operations Worker

Trạng thái ngày 2026-10-15: đã có mã nguồn và kiểm thử local; chưa deploy Worker này, chưa tạo secret/role/cron production và chưa gửi cảnh báo ra bên ngoài.

## Mục đích và dataflow

Worker riêng chạy mỗi 5 phút để quan sát sức khỏe connector/công việc và kiểm tra dữ liệu đã quá thời gian giữ lại:

```mermaid
flowchart LR
  Cron[Cloudflare Cron Trigger] --> W[Worker operations riêng]
  W --> C[Kiểm tra cấu hình và database đích]
  C --> TLS[Kết nối trực tiếp Neon qua TLS]
  TLS --> S[Kiểm tra checksum migrations và quyền thực tế]
  S --> L[Thử khóa một lượt chạy]
  L --> H[Đọc số lượng và tình trạng tổng hợp]
  H --> R[Retention dry-run hoặc apply có giới hạn]
  R --> Log[JSON status và health đã lọc]
```

Không có HTTP fetch handler, route phục hồi, quyền đọc secret của API, Discord OAuth hoặc quyền điều khiển Minecraft trong Worker này. Nó không chạy RCON và không gửi thông báo đến Discord/webhook.

## Vì sao dùng kết nối trực tiếp

API Sune vẫn dùng Hyperdrive. Scheduler có kết nối PostgreSQL riêng vì cơ chế chống chạy trùng dùng advisory lock của PostgreSQL. [Cloudflare công bố Hyperdrive chưa hỗ trợ advisory locks và khuyến nghị kết nối trực tiếp cho chức năng đó](https://developers.cloudflare.com/hyperdrive/reference/supported-databases-and-features/). Không dùng session lock thông qua connection pool theo transaction.

[Scheduled handler của Workers](https://developers.cloudflare.com/workers/runtime-apis/handlers/scheduled/) chờ Promise trả về từ hàm `scheduled()`. Mã nguồn dùng trực tiếp `await`, không chạy công việc nền bị bỏ quên khi handler kết thúc.

Secret riêng `OPERATIONS_DATABASE_URL` chỉ chấp nhận hostname Neon trực tiếp dạng `ep-….neon.tech`, cổng mặc định/5432; không chấp nhận `-pooler`, localhost hoặc URL của host tùy ý. Driver luôn xác minh chứng chỉ TLS bằng `rejectUnauthorized: true`. Không có chế độ bỏ kiểm tra chứng chỉ để chạy production.

URL phải có database trùng cấu hình dự kiến và tên login có giới hạn độ dài. Khuyến nghị tạo group quyền NOLOGIN (`sune_backup_reader` hoặc `sune_maintenance`) và LOGIN riêng chỉ là thành viên group tương ứng; quyền hiệu lực sau khi kết nối quyết định có được chạy hay không. Có thể bỏ query string hoặc dùng `sslmode=verify-full`; `channel_binding=prefer` được hỗ trợ. `channel_binding=require` bị từ chối vì hiện không có kiểm tra bắt buộc cơ chế SCRAM-PLUS sau bắt tay trong workerd. Không âm thầm bỏ qua yêu cầu này.

## Cấu hình và quyền

`backend/wrangler.operations.jsonc` mặc định `OPERATIONS_ENABLED=false`: cron trong tệp chỉ là cấu hình nguồn, mọi lượt thực thi local mặc định sẽ dừng trước khi mở database. Không có binding ID giả hoặc tái sử dụng Hyperdrive API.

| Biến | Ý nghĩa |
| --- | --- |
| OPERATIONS_ENABLED | Chỉ chuỗi `true` mới bật tác vụ. Mặc định `false`. |
| OPERATIONS_DATABASE | Tên database dự kiến; bắt buộc khi bật. Không được ghi vào sự kiện. |
| OPERATIONS_ROLE | `sune_backup_reader` cho observe, `sune_maintenance` cho apply. |
| OPERATIONS_DATABASE_URL | Secret kết nối riêng, có LOGIN giới hạn quyền thuộc group tương ứng; không để trong Git/chat. |
| OPERATIONS_RETENTION_APPLY | Mặc định `false`. Đổi sang `true` cần role và secret maintenance phù hợp. |
| OPERATIONS_BATCH | Mặc định 100, từ 1 đến 200 hàng trên mỗi bảng retention và tối đa cùng số operation cần hòa giải. |
| OPERATIONS_DEADLINE_MS | Mặc định 20000 ms, từ 1000 đến 30000 ms cho một lượt. |

Kiểm tra quyền dựa trên effective login của PostgreSQL, quyền thừa kế, quyền PUBLIC và quyền ghi từng cột. Tài khoản owner/superuser/role có quyền tạo role, database hoặc schema bị từ chối. Reader không được cấp DELETE chỉ để chạy dry-run; apply không được sửa audit trail, payload phê duyệt hoặc tùy ý tạo câu lệnh quản trị.

Mỗi lượt xác minh database đích, schema nhận diện được và prefix checksum migrations từ bản build. Manifest được đóng gói thành CJS metadata trong `backend/.local/operations/manifest.cjs`; không cần đọc thư mục migrations qua filesystem trong workerd. Không chạy DDL/migrate tự động.

## Giới hạn và tính nhất quán

- Advisory session lock chỉ giữ trên một kết nối trực tiếp do lượt chạy sở hữu; nếu đã có scheduler khác thì lượt sau trả `busy`.
- Apply còn dùng advisory transaction lock của maintenance CLI hiện có; khi CLI đang giữ khóa, event ghi `busy` thay vì báo đã dọn xong.
- Mỗi câu SQL, kể cả câu lồng trong reconcile, bị giới hạn bởi ngân sách thời gian còn lại. Đến hạn, kết nối riêng bị đóng để ngắt SQL và giải phóng khóa; không dùng Promise.race để bỏ SQL tiếp tục chạy.
- Retention giữ các cửa sổ replay/idempotency và không xóa grant còn được operation tham chiếu. Không xóa lịch sử audit hay operation.
- Batch là giới hạn mỗi bảng, không phải tổng tất cả bảng. Tổng số hàng của một lượt có thể lớn hơn giá trị batch; thời gian toàn lượt vẫn có giới hạn. Nếu transaction lỗi/đến hạn trước COMMIT, các thay đổi trong transaction đó được rollback.
- Status được đọc trước maintenance, vì vậy một operation vừa được hòa giải có thể chỉ thay đổi số liệu sức khỏe ở lần quan sát kế tiếp.
- Đây là quan sát toàn dịch vụ theo lịch, không thay thế kiểm thử server thực hoặc cảnh báo thời gian thực.

## Sự kiện và cảnh báo

Mỗi lượt hoạt động thành công ghi JSON `sune.operations.scheduled` với số lượng tổng hợp và `sune.operations.health`:

- `status=degraded, alert=active`: connector stale/expired/binding bị chặn hoặc operation chậm/không rõ kết quả.
- `status=ok, alert=clear`: các điều kiện được kiểm tra không phát hiện vấn đề ở lượt đó.
- `status=error, alert=active`: cấu hình, role, schema hoặc truy vấn gặp lỗi; chỉ có mã lỗi được cho phép.
- `mode=busy`: bỏ qua lượt bị trùng, không báo khỏe giả.
- `mode=disabled`: không mở database và không có kết quả sức khỏe.

`clear` được ghi ở MỌI lần khỏe. Nó là mẫu trạng thái để hệ thống quan sát diễn giải phục hồi, không phải sự kiện chuyển trạng thái đã khử trùng lặp. Chưa lưu trạng thái cảnh báo lâu dài, chưa có người nhận và chưa cấu hình gửi cảnh báo/nhắc việc. Nếu lịch ngừng chạy hoàn toàn thì sẽ không có event; cần giám sát nhịp chạy độc lập khi vận hành thực tế.

Event không chứa workspace/user/connector ID, tên database, role, URL, token, payload, nội dung RCON hoặc raw driver error. Lỗi throw ra runtime cũng chỉ là mã cố định.

## Kiểm chứng local

Chạy từ `D:\Sune\web_design_inspo\backend`:

```powershell
npm run build
node --test dist/test/operations-schedule.test.js
npm run operations:worker:test
```

Bộ PostgreSQL dùng database local sở hữu riêng và dữ liệu tổng hợp: sai database/checksum/role bị từ chối; observe không xóa; apply giới hạn batch; khóa trùng; degraded rồi clear; lọc dữ liệu nhạy cảm; timeout ngắt SQL. Bộ workerd chạy bundle scheduled thực để kiểm chứng disabled và từ chối cấu hình/URL không an toàn mà không kết nối ra ngoài. Chưa có phép thử bắt tay TLS Neon thật từ scheduled Worker trên production.

## Trước một lần triển khai được yêu cầu riêng

1. Xác nhận backup/restore và migration production tương ứng với mã nguồn (bao gồm migration mới cho capacity nếu triển khai cùng).
2. Tạo login operator riêng trên database thử/staging, giới hạn role theo `grantOperationsPrivileges`; không lấy credential API, owner hoặc migration làm secret của scheduler.
3. Kiểm chứng observe với Neon staging và TLS thật. Bật logs, xem event; xác nhận cron vẫn phát sinh đều.
4. Cấu hình secret riêng bằng Wrangler và bật `OPERATIONS_ENABLED=true` trên bản cấu hình được kiểm tra. Giữ retention apply=false cho đợt quan sát đầu.
5. Chỉ bật apply sau khi xem kết quả due và xác nhận chính sách giữ dữ liệu; chuyển cả role lẫn secret sang maintenance. Có thể tắt Worker hoặc đặt enabled=false để dừng lịch; việc tắt không hoàn tác dữ liệu đã được xóa hợp lệ.

Tài liệu này là hướng dẫn chuẩn bị, không phải bằng chứng các bước production đã được thực hiện.



## Bằng chứng chốt 2026-10-16

Bộ Node/PostgreSQL toàn dự án đạt 136/136, gồm 9 ca scheduler và 6 ca role/ownership. Worker vận hành đóng gói dry-run và 3/3 ca workerd scheduled đạt; main Worker có 14 ca đạt với Chrome consent. Không thực hiện cloud invocation, kết nối Neon thật bằng credential scheduler, retention production hoặc cảnh báo tới người nhận.
