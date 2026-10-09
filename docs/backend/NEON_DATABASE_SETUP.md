# Neon: kiểm tra kết nối và migration Sune

Ngày: 2026-10-09. Đã kết nối PostgreSQL 18 trên Neon và tạo foundation schema cho môi trường phát triển mà người dùng xác nhận dành cho Sune. Đây là database thật; backend Worker, Hyperdrive và đăng nhập web vẫn chưa triển khai.

## Kết quả đã kiểm chứng

- TLS 1.3 với certificate/hostname được xác minh; credential yêu cầu channel binding và kết nối đã dùng SCRAM-SHA-256-PLUS.
- 16 bảng trong `public`: 15 bảng ứng dụng và `schema_migrations`.
- Migration `001_foundation.sql` được ghi đúng một lần, checksum khớp file trong repo.
- Các bảng Neon Auth trong `neon_auth` được giữ nguyên. Không đọc nội dung user/session của Neon Auth để thực hiện migration.
- Không seed fixtures hoặc tạo tài khoản/workspace/server giả trên cloud; các bảng ứng dụng được kiểm tra đang rỗng.
- 40 tests local đạt tại milestone database; suite hiện có 53 tests sau phần Discord. Guard tests gồm khởi tạo public mới cạnh schema auth, replay migration, từ chối database sai/bảng lạ và bảo toàn dữ liệu có sẵn.

Các kết quả trên không chứng minh đăng nhập Discord, API Workers hoặc MCP live đã hoạt động.

## Công cụ trong repo

Từ thư mục `backend`, biên dịch và kiểm tra chỉ đọc:

```powershell
npm run build
npm run neon:check
```

`neon:check` đọc `NEON_DATABASE_URL` từ `.env.setup`, xác minh TLS và inventory metadata trong transaction read-only. Output không chứa URL/password, không đọc dữ liệu tài khoản và không ghi database. File `.env.setup` bị Git ignore; tests không nạp credential từ đó.

Migration là lệnh riêng `npm run neon:migrate -- --database TEN_DATABASE`. Thay `TEN_DATABASE` bằng tên database thực đã xác nhận cho Sune phát triển; công cụ yêu cầu tên khớp `current_database()` trước DDL. Không chạy lại chỉ để xem bảng: dùng check hoặc Console. Input phải là URL direct Neon, không pooled URL/`psql` command. Cấu hình TLS yếu, duplicate/unknown query options và endpoint ngoài Neon bị từ chối.

Tool chuyển các query TLS đã xác minh sang cấu hình driver rõ ràng với `rejectUnauthorized:true`; không để `sslmode` trong URI ghi đè SSL object. Nếu input yêu cầu channel binding, tool kiểm tra cơ chế đã thương lượng trước mọi truy vấn. Cách ghi nhận cơ chế SASL dùng internals của `pg` 8 đã pin, phải kiểm tra lại khi đổi driver. [node-postgres SSL](https://node-postgres.com/features/ssl).

Migration dùng direct administration connection, transaction và advisory lock; chỉ đặt search path `public, pg_catalog` trong transaction. Tool hiện nhận diện foundation schema: public phải trống hoặc có đầy đủ bảng Sune đã được đóng dấu migration; bảng/view/sequence/routine/type lạ làm nó từ chối. Generated sequence chỉ được miễn trừ khi được sở hữu bởi bảng Sune. Khi mở rộng migrations/schema, phải cập nhật/test guard cùng thay đổi. Không sửa migration đã áp dụng, không reset/drop dữ liệu và không seed qua tool này.

## Xem bảng trong Neon

Mở project → chọn đúng branch/database → **Tables** → chọn schema **public**. Bảng `users`, `workspaces`, `servers`… ở đây thuộc Sune. Schema `neon_auth` là phần đăng nhập được Neon quản lý; nó không tự nối backend Sune với Neon Auth.

Trong **SQL Editor**, có thể chạy truy vấn chỉ đọc:

```sql
SELECT current_database(), current_user;
SELECT name, applied_at FROM public.schema_migrations ORDER BY name;
SELECT id, name FROM public.workspaces LIMIT 20;
```

Danh sách workspace rỗng là đúng khi chưa tạo workspace qua đăng nhập/API. Không nhập dữ liệu demo bằng tay để làm giao diện trông online. [Neon SQL Editor](https://neon.com/docs/get-started-with-neon/query-with-neon-sql-editor), [Tables](https://neon.com/docs/guides/tables).

## Phần tiếp theo

Role quản trị trong `.env.setup` chỉ dùng migration. Cần tạo và kiểm chứng runtime role giới hạn quyền vào dữ liệu Sune trước Hyperdrive/Worker; không đưa owner credential vào Worker. Người dùng đã chọn Discord trực tiếp và thử thật bằng database local riêng; Neon Auth không tham gia flow, tài khoản thử không được ghi vào Neon. Giữ frontend demo tới khi runtime/auth/live reads đã được kiểm chứng; xem [Discord setup](DISCORD_OAUTH_SETUP.md).
