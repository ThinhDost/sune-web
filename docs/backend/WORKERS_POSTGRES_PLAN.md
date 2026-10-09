# Workers + PostgreSQL — hướng triển khai đã chọn

Ngày: 2026-10-09. Workers + PostgreSQL đã được triển khai cho production. Worker `sune-api` dùng Fetch adapter với các route/domain chung; Node/Fastify dùng local. Neon có database `sune_production` và role giới hạn `sune_runtime`, qua Hyperdrive tắt cache và xác minh TLS. Database phát triển `users` được giữ nguyên. Xem [cấu hình triển khai thực tế](PRODUCTION_DEPLOYMENT.md); các bước dưới đây là kế hoạch gốc để đối chiếu.

## Kiến trúc đích

```mermaid
flowchart LR
  Browser[Trình duyệt] --> Pages[Cloudflare Pages hiện tại]
  Pages -->|API/auth cùng origin| API[Sune API trên Workers]
  AI[AI client khách hàng] -. MCP OAuth còn cần xây .-> Gateway[Sune MCP gateway trên Workers]
  API --> Domain[Session / workspace / quyền / policy]
  Gateway --> Domain
  Domain --> Hyperdrive[Hyperdrive: pooling, query caching tắt]
  Hyperdrive --> PG[(PostgreSQL được quản lý)]
  Login[Discord trực tiếp] -. OAuth2 Authorization Code .-> API
  API -. MCP client qua HTTPS/private .-> Upstream[MCP hiện có tại PikaMC]
  Upstream --> RCON[RCON nội bộ tới Minecraft]
```

Frontend tiếp tục ở Pages. Khi tích hợp, advanced-mode audio Worker phải bảo toàn assets/Range và chuyển `/api`/`/auth` tới Sune Worker qua service binding được cấu hình, hoặc routing cùng origin đã kiểm chứng. Không thêm Functions song song rồi giả định chúng chạy cạnh `_worker.js`. MCP hostname public có cơ chế authorization riêng, không dùng token PikaMC hoặc cookie dashboard làm credential cho AI client.

Workers xử lý API và MCP; PostgreSQL giữ dữ liệu bền. Hyperdrive là lớp kết nối/pooling, không cung cấp database. Chọn query caching tắt cho binding Sune ở giai đoạn đầu, bảo đảm session, membership và revocation được đọc hiện hành. Không cần VPS SaaS hoặc Docker trong hướng này. [Workers](https://developers.cloudflare.com/workers/), [Hyperdrive](https://developers.cloudflare.com/hyperdrive/), [Query caching](https://developers.cloudflare.com/hyperdrive/concepts/query-caching/).

## Database tạo ở đâu và ai sở hữu?

Đã dùng **Neon managed PostgreSQL** trong tài khoản của người dùng để tạo foundation schema phát triển; Neon vận hành compute/storage. Project/database do người dùng cung cấp, Sune không tạo trong tài khoản cá nhân của tác nhân. Chưa đăng ký gói trả phí hoặc tạo Worker/Hyperdrive. Neon có Free plan để bắt đầu thử; xem mức sử dụng/giới hạn hiện hành tại [pricing](https://neon.com/pricing), không coi đó là miễn phí không giới hạn hoặc cam kết production.

Quy trình chuẩn bị dưới đây vẫn là hướng dẫn cho database mới. Database hiện có đã hoàn tất kết nối/migration ở bước 5; runtime role ở bước 6 còn cần làm:

1. Đăng ký/đăng nhập [Neon Console](https://console.neon.tech) bằng tài khoản của bạn.
2. Tạo project `sune-dev` chỉ dùng phát triển. Nếu phù hợp vị trí người dùng/backend, chọn AWS Singapore; region gắn với project, đổi region cần project mới và migration. Chọn PostgreSQL 18 nếu portal cung cấp, phù hợp dòng đã dùng trong kiểm thử local. [Neon regions](https://neon.com/docs/introduction/regions).
3. Dùng database `sune` hoặc tên mặc định được portal tạo; ghi lại tên thực, không giả định database đã tên `sune`. Ghi lại branch đang chọn vì mỗi branch có dữ liệu riêng.
4. **Connect** cho biết hostname, database, role và connection string. Connection string có password nên giữ ngoài Git/chat. Chọn direct connection cho migration; tạo Hyperdrive dựa trên thông tin origin database và runtime role ở bước provisioning sau. Không giả định cần nối hai lớp pooler. [Connection details](https://neon.com/docs/connect/connect-from-any-app).
5. Chạy migrations của repo bằng migration role từ môi trường quản trị được cấu hình; không tự tạo từng bảng bằng tay hoặc seed fixture trên cloud. Worker API không chạy DDL/migrations lúc nhận request.
6. Tạo runtime role chỉ có quyền cần thiết và cấu hình Hyperdrive binding; giữ role quản trị/migration ngoài Worker. Đây là bước cần thực hiện và kiểm chứng trước deploy, chưa có role cloud được tạo.

Để cung cấp connection string cho tác nhân local, nhập **chỉ URL** vào `NEON_DATABASE_URL="..."` trong `backend/.env.setup` trên máy bạn. File này bị Git ignore và không được API/demo tự động nạp. Chọn connection của branch/database phát triển, pooling tắt cho migration; không gửi password trong chat. Giữ nguyên query TLS trong input riêng này để tooling kiểm tra/chuyển cấu hình an toàn sau đó. Đây là dữ liệu setup, không phải `DATABASE_URL` dùng trực tiếp bởi `readConfig` hiện tại. Không cần chạy/dán câu lệnh `psql`, installer hay setup framework từ Neon để tạo bảng Sune: dùng migrations của repo. Không log/copy connection string vào tài liệu hoặc commit.

### Vào xem dữ liệu

Trong project Neon, chọn **Postgres database → SQL Editor** để chạy SQL, hoặc **Tables** để xem hàng/cột qua giao diện. SQL Editor dùng branch/database đang chọn; bảng Sune chỉ xuất hiện sau migrations. Bạn không cần SSH/root hay terminal trên server Neon. [SQL Editor](https://neon.com/docs/get-started-with-neon/query-with-neon-sql-editor), [Tables](https://neon.com/docs/guides/tables).

Ví dụ truy vấn chỉ đọc, sau khi migration đã chạy:

```sql
SELECT current_database(), current_user;
SELECT name, applied_at FROM schema_migrations ORDER BY name;
SELECT id, name, created_at FROM workspaces ORDER BY created_at DESC LIMIT 20;
```

Cũng có thể dùng client PostgreSQL trên máy bạn với thông tin Connect và TLS xác minh certificate. Quản trị database cho phép sửa trực tiếp dữ liệu ngoài policy/audit của Sune; dùng branch phát triển để học và một role chỉ đọc khi chỉ muốn xem. Tài khoản Neon Console và role PostgreSQL là hai lớp quyền khác nhau.

### Connection string và TLS của nền local

Neon thường cấp URL có query TLS. `backend/src/config.ts` hiện từ chối query parameters để tránh thư viện âm thầm ghi đè TLS. Không dán nguyên URL rồi tắt certificate checks để bỏ lỗi. Khi chuẩn bị migration local, dùng hostname/database/role/password đúng từ Connect để cấu hình URL không có query và `DATABASE_TLS=true`; password có ký tự đặc biệt phải URL-encode. Runtime Worker sẽ dùng binding Hyperdrive có cấu hình TLS origin được kiểm chứng, không dùng flags TLS của bài thử loopback.

## Thay đổi mã cần cho Workers

Các module domain/SQL/crypto tách khỏi Fastify được tái sử dụng khi phù hợp; adapter HTTP Workers phải được kiểm thử theo cùng hợp đồng OpenAPI. Fetch handler/router, validation và serialization cần phù hợp runtime; không mặc định schema compilation lúc chạy Fastify/Ajv sẽ hoạt động trên Workers. Các API Node được hỗ trợ là một tập tương thích, không phải một máy Node thường trú. [Node compatibility](https://developers.cloudflare.com/workers/runtime-apis/nodejs/).

Đã chuẩn bị hai luồng runtime không dùng advisory lock:

- Tạo workspace khóa hàng user bằng `FOR NO KEY UPDATE`, sau đó xử lý idempotency và các bản ghi trong cùng transaction. Cách này tuần tự hóa tạo workspace của cùng user; đánh đổi là các key khác nhau của cùng user cũng phải chờ nhau.
- Đăng nhập lần đầu dựa vào unique `(issuer, subject)`, `ON CONFLICT` và savepoint. Request thua rollback user tạm rồi lấy user thắng, tránh tài khoản mồ côi.

Migration và fixture seed vẫn dùng advisory lock trên kết nối quản trị/local trực tiếp; chúng không được bundle hoặc chạy qua Hyperdrive. Migration `001_foundation.sql` đã commit được giữ nguyên. Hyperdrive không hỗ trợ advisory locks; tests local không chứng minh compatibility của Worker/Hyperdrive thật. [Supported features](https://developers.cloudflare.com/hyperdrive/reference/supported-databases-and-features/).

Lộ trình các phần tiếp theo:

1. Worker runtime + request-scoped database connections, bounded transactions, API contract/security tests trong Workers runtime; giữ frontend demo tới khi kiểm chứng.
2. Direct Discord OAuth2 đã có trên Node với 53 tests và consent thật local do người dùng xác nhận; cần kiểm chứng runtime/login/callback/cookie/CSRF qua origin web thật khi có Worker. Google sau.
3. Discovery MCP an toàn, pin transport/protocol, mapping read-only, parsing bounded và ghi observations thật.
4. Provision MCP instance và inbound resource authorization/client tests trước khi phát config dùng thật.
5. Writes/approval và durable scheduling: thiết kế outbox PostgreSQL + consumers/scheduler Cloudflare. Queue có thể giao lại, nên không tự gửi lại lệnh Minecraft khi outcome unknown. Không dùng request timer làm job bền.

## Đầu vào còn cần để triển khai thật

- Neon development connection và foundation tables đã có; còn cần runtime role giới hạn quyền và Hyperdrive binding. Secret giữ local/secret store, không chat/Git.
- Cloudflare project/domain/routing và quyền provisioning khi đến bước deploy.
- Client Secret Discord, callback HTTPS thật và flow key trong secret store; người dùng đã chuẩn bị credential/callback thử local. Không cần broker cho hướng Discord trực tiếp đã chọn; xem [hướng dẫn Discord](DISCORD_OAUTH_SETUP.md).
- HTTPS/private route của PikaMC, server metadata/binding và tool result/schema đã xác minh; xem [đánh giá hướng dẫn Antigravity](PIKAMC_MCP_REVIEW.md).

Có thể viết và kiểm thử adapter/runtime local trước các credential còn lại. Database cloud có foundation schema đã xác minh; Discord đã có local tests và consent thật trên Node. Worker, login public và live MCP chưa hoạt động.
