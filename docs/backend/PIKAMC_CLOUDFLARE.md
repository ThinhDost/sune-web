# PikaMC MCP và Cloudflare — topology đề xuất

Ngày: 2026-10-05. Người dùng xác nhận Minecraft và MCP server đã setup trên host PikaMC; muốn host web bằng Cloudflare. Tài liệu này cập nhật [kiến trúc](ARCHITECTURE.md), không xác nhận live connection hoặc deployment đã chạy. Cloudflare cho frontend là ý định đã có; vị trí backend và quyền chạy dịch vụ trên host còn chờ xác nhận.

Cập nhật 2026-10-09: frontend hiện đã host trên Cloudflare Pages. Người dùng đã chọn **Workers + PostgreSQL**, theo [WORKERS_POSTGRES_PLAN.md](WORKERS_POSTGRES_PLAN.md); PikaMC là upstream, không mặc định là hạ tầng SaaS. Phương án A bên dưới là tham khảo hybrid cũ; B là hướng đã chọn nhưng chưa có Worker deployment. Metadata bổ sung từ Antigravity được đánh giá trong [PIKAMC_MCP_REVIEW.md](PIKAMC_MCP_REVIEW.md).

## Những gì biết từ tài liệu và những gì chưa biết

Đã đọc local `Antimetal/README_Example.md`. File này có credential nên tiếp tục nằm ngoài tập publish; không copy vào repo công khai. Tài liệu published chỉ ghi các fact đã lược bỏ hostname/token:

| Quan sát | Căn cứ local | Giới hạn kết luận |
| --- | --- | --- |
| Endpoint `/mcp` dùng HTTP công khai, port không tiêu chuẩn | README bảng endpoint dòng 19 | Chưa xác nhận reachable, TLS/private alternative hoặc sở hữu hostname |
| Authentication Bearer | Dòng 21 và các cấu hình CLI/JSON | Không suy ra quyền read-only, scope một instance hoặc expiry/rotation |
| Transport được gọi StreamHTTP / HTTP SSE | Dòng 20 | Chưa phân biệt Streamable HTTP và legacy HTTP+SSE, chưa biết revision |
| Hướng dẫn kiểm tra bằng `ping` | Dòng 44, 68 | Chưa chạy tool hoặc chứng minh tool catalog Minecraft |
| Script setup được gọi idempotent | Dòng 78 | Chỉ nói đăng ký CLI, không chứng minh host command dedupe |

README không kèm source MCP server, SDK version, `tools/list`, input/output schemas, Minecraft instance identity, execution receipts hoặc quyền SSH/root. Không gọi endpoint hoặc gửi token trong đợt này. Người dùng xác nhận ngày 2026-10-08 đây là VPS thuê hàng tháng chạy Minecraft/MCP, hiện sử dụng panel và chưa rõ quyền SSH/root/sudo. Cần xác minh quyền cài dịch vụ ở hệ điều hành và tài nguyên CPU/RAM trước khi đánh giá chạy Node/PostgreSQL/cloudflared cùng máy. File hướng dẫn vẫn có tại đường dẫn local, không cần gửi lại trừ khi đã thay đổi; kiểm tra chỉ trích xuất facts đã bỏ secret.

Token literal được coi là secret nếu còn hiệu lực. Không chuyển credential vào frontend, Worker asset bundle, tool arguments AI, Git hoặc log. Trước live integration cần credential mới nếu token trong README đang dùng, cất trong secret store và đường TLS/private. Không gửi Bearer qua public HTTP; HTTP loopback chỉ được dùng bởi connector cùng host qua cấu hình server-managed explicit, không qua wizard tùy ý.

## A — đề xuất hybrid, nếu có host cho chạy backend

Giữ TypeScript/Fastify/PostgreSQL và durable background worker đã đề xuất. Frontend giữ nguyên HTML/CSS/JS/assets và được serve bằng Workers Static Assets. Edge Worker proxy đường API/auth cùng origin đến Node backend qua origin hostname riêng và Cloudflare Tunnel. Static asset hosting và proxy routing có cơ chế riêng trong [Workers Static Assets](https://developers.cloudflare.com/workers/static-assets/) và [Worker-first routing](https://developers.cloudflare.com/workers/static-assets/routing/worker-script/).

```mermaid
flowchart LR
  Browser[Browser] --> Edge[Cloudflare Static Assets + Edge Worker]
  Edge -->|API/auth HTTPS + service credential| Access[Access-protected origin hostname]
  Access --> Tunnel[Cloudflare Tunnel]
  Tunnel --> Backend[Node/Fastify backend trên host có quyền]
  Backend --> DB[(PostgreSQL)]
  DB --> Jobs[Durable worker]
  Jobs --> Client[MCP client adapter Sune]
  Client -->|Loopback/private hoặc HTTPS| Upstream[MCP PikaMC hiện có]
  Upstream --> MC[Minecraft instance]
```

Cloudflare Tunnel dùng `cloudflared` ở môi trường có quyền truy cập origin; tunnel là kết nối outbound, không bắt mở inbound port origin. Cần khả năng chạy daemon, outbound network và cấu hình hostname/zone tương ứng. Chưa cài tunnel hoặc thay network trên VPS. Căn cứ: [Cloudflare Tunnel](https://developers.cloudflare.com/cloudflare-one/networks/connectors/cloudflare-tunnel/).

Nếu backend và MCP cùng một host có quyền, ưu tiên gọi MCP qua loopback/private route và credential scoped; kiểm tra địa chỉ thực sự bind, không tự suy ra public hostname có loopback tương ứng. Nếu backend trên host riêng, cần HTTPS upstream hoặc private tunnel/connector tới MCP. Tunnel cho API backend không tự bảo vệ đoạn backend → MCP ở host khác.

### Edge/origin contract

- Host web canonical ví dụ `sune.example.com`; origin tunnel ví dụ `sune-origin.example.com`, không dùng cùng Worker route để tránh recursion. Đây là placeholders, chưa có domain đã chọn.
- Worker-first cho `/api/*` và `/auth/*`; các method không supported trả lỗi, không fallback index.html hoặc static asset. Backend health/readiness nội bộ không cần public route. Optional facade `/mcp` chỉ route sau milestone riêng.
- Hash routing hiện tại không cần bật SPA catch-all cho mọi path. Matcher phải bao gồm bare `/api`, `/auth` và các reserved prefix, không để asset navigation fallback nuốt lỗi API. Facade MCP sau này cần route cả resource metadata discovery paths, không chỉ `/mcp`.
- Origin được Access policy kiểu Service Auth bảo vệ; Worker dùng service credential từ secret bindings. Đây là xác thực edge → origin, không cấp owner/admin Sune cho browser. Cookie session, CSRF và membership vẫn do backend enforce. Căn cứ cơ chế service token: [Cloudflare Access service tokens](https://developers.cloudflare.com/cloudflare-one/access-controls/service-credentials/service-tokens/).
- Worker không nhận origin URL từ request. Strip/rebuild các headers credential và forwarded identity từ client, thêm Access token nội bộ đúng origin, không forward token tới MCP. Không dùng header email/role từ browser làm Sune identity.
- Forward browser cookie chỉ tới origin allowlisted. Backend phát cookie host-only (không Domain origin), Secure/HttpOnly/SameSite; proxy bảo toàn nhiều Set-Cookie. Trusted proxy phải giới hạn theo boundary thật; canonical web origin/callback từ server config, không từ client-controlled Host/X-Forwarded-Host. Strip request `CF-Access-Client-Id/Secret`, Origin vẫn được backend validate theo web origin đã cấu hình.
- `/api/*`, `/auth/*`, approval và SSE không cache tại edge; response no-store. Auth redirects/Location dùng canonical web host; không rewrite bất kỳ Location tùy ý. Origin không có đường public bypass Access; backend chỉ listen loopback/private profile phù hợp.
- Fetch origin dùng redirect manual để Access service credential không bị forward sang host khác. Location chỉ được phép trỏ web origin hoặc identity provider đã allowlist; redirect auth và callback cần test qua proxy thật. Không tự follow redirect do untrusted upstream trả về.
- SSE proxy phải stream body không buffer; đóng connection chỉ hủy subscription. Revocation/filter vẫn kiểm tra tại backend. Khi deployment/runtime không giữ được stream ổn định, dùng REST polling/backoff; operation lifecycle không phụ thuộc edge request.
- MCP secret chỉ ở backend/connector secret store. Edge Worker chỉ giữ Access service credential; không cần biết host MCP token trong phương án A.

Port public hiện tại không thuộc nhóm HTTP(S) proxy thông thường của Cloudflare; chỉ bật orange-cloud DNS không biến arbitrary port thành origin HTTPS. Cần hostname HTTPS qua tunnel/reverse proxy được cấu hình đúng. Đây là nhận định về proxy thông thường, không về mọi dịch vụ mạng Cloudflare. Căn cứ: [Network ports](https://developers.cloudflare.com/fundamentals/reference/network-ports/).

## B — nếu muốn backend cũng chạy trên Workers

Có thể thiết kế backend native Workers, nhưng phải chốt khác biệt runtime/storage/job runner trước khi triển khai. Node compatibility của Workers hỗ trợ một tập APIs; không coi nó tự cung cấp process Node thường trú, daemon worker hoặc PostgreSQL server. Không khẳng định Fastify hoàn toàn không dùng được: cần kiểm thử tương thích dependency/adapter và execution model cụ thể. Căn cứ: [Node.js compatibility](https://developers.cloudflare.com/workers/runtime-apis/nodejs/).

| Thành phần | Phương án A | Điều cần thiết kế lại nếu chọn B |
| --- | --- | --- |
| HTTP handler | Fastify Node process | Workers Fetch handler/router hoặc framework adapter được kiểm chứng |
| Database | PostgreSQL trên host/managed service | PostgreSQL ngoài Workers qua Hyperdrive, hoặc D1 nếu đổi SQL/migration/transaction model |
| Durable jobs | DB outbox + Node worker có lease | Queue consumers/Workflows/Durable Objects và recovery; không giữ job trong request hoặc chỉ dùng in-memory timer |
| Telemetry/scheduler | Worker process poller | Scheduled/event-driven collection có interval/freshness phù hợp; strict-empty vẫn phải kiểm tra tại upstream |
| MCP outbound | Node SDK client adapter | SDK transport/runtime compatibility trên Workers, secure egress tới MCP hiện có |
| Session/auth | Backend session store | Cùng API contract nhưng store/crypto/expiry phải kiểm chứng trong runtime mới |

Giữ PostgreSQL bằng Hyperdrive vẫn cần database host và quyền truy cập DB; D1 không phải PostgreSQL. Queues có delivery at-least-once nên approval/idempotency/dispatch recovery vẫn bắt buộc, không loại bỏ unknown outcome. Căn cứ: [Hyperdrive](https://developers.cloudflare.com/hyperdrive/), [D1 overview](https://developers.cloudflare.com/d1/), [Queues delivery guarantees](https://developers.cloudflare.com/queues/reference/delivery-guarantees/).

Database host có thể là dịch vụ PostgreSQL được quản lý; người dùng không bắt buộc thuê hoặc quản trị VPS riêng. Workers có thể đảm nhiệm backend API và MCP transport, nhưng nền Node hiện tại chưa được kiểm thử trên Workers. Docker không bắt buộc cho triển khai Workers thông thường. Hướng cần đánh giá trước là Workers + managed PostgreSQL để giữ mô hình dữ liệu đã có; chưa quyết định chuyển runtime/storage hoặc tạo tài nguyên.

### Khoảng cách tương thích của mã đã xây

- `sessions.ts` và `workspaces.ts` đã chuyển khỏi advisory locks sang unique constraint/savepoint và row lock, được kiểm thử trên PostgreSQL local. `migrate.ts`/`fixtures.ts` vẫn dùng advisory lock, chỉ chạy trên connection quản trị/local trực tiếp, không qua Hyperdrive hoặc trong request Worker. Cần kiểm chứng concurrency/runtime trên Workers thật; không coi chỉ đổi connection string là đủ. [Hyperdrive supported features](https://developers.cloudflare.com/hyperdrive/reference/supported-databases-and-features/).
- Hyperdrive bật query caching mặc định. Thiết kế đường đọc session/membership/revocation với caching tắt để không dùng quyền cũ; kiểm thử thu hồi quyền trong runtime thực. [Query caching](https://developers.cloudflare.com/hyperdrive/concepts/query-caching/).
- Kiểm thử handler/dependencies, crypto/OIDC/cookies, request-scoped database connections/transactions, MCP transport và durable job recovery trong Workers. Test Node/PostgreSQL hiện tại không thay các kiểm chứng đó.
- D1 dùng SQLite semantics; nếu chọn D1 phải tạo kế hoạch chuyển SQL/migration/transaction và kiểm thử tenant constraints/concurrency riêng. Không sửa migration PostgreSQL đã commit như thể đó là migration D1.

Phương án B đã được người dùng chọn. Runtime/storage và thứ tự triển khai được ghi tại [kế hoạch Workers](WORKERS_POSTGRES_PLAN.md); còn cần adapter/runtime tests trước deployment. PostgreSQL đề xuất dùng managed service, không phải PostgreSQL trong Minecraft container.

## Mapping MCP upstream cần discovery read-only

Sune adapter là MCP client outbound. MCP facade Sune inbound ở milestone sau không được dùng làm proxy raw tool tới upstream. Revision facade 2026-07-28 trong kiến trúc không áp mặc định cho existing upstream: kiểm tra SDK/version từ source hoặc negotiation, rồi pin compatibility profile cho transport thực tế. Nếu dùng legacy fallback thì implement/test tách rõ.

| Canonical Sune tool | Evidence cần từ upstream |
| --- | --- |
| get_server_status | Minecraft process/instance status; TPS, RAM/CPU, đơn vị và timestamp. Host-wide CPU/RAM không tự là metrics process Minecraft |
| get_online_players | List/schema identity, nguồn, observation timestamp; missing UUID/ping/role/session nullable |
| read_console_logs | Nguồn log instance, giới hạn, cursor hoặc polling/dedupe strategy |
| send_message/save_world/moderation | Typed tool/argument/schema cụ thể, một Minecraft instance được bind, permission enforcement |
| start/restart/stop_server | Lifecycle đúng Minecraft instance, không restart host OS; acknowledgement/completion receipt |
| get_operation | Resource của Sune; nếu upstream có receipt/dedupe thì mapping reconciliation riêng |

Lấy tool catalog không tự grant tool. Adapter mapping profile versioned phải có canonical tool, upstream name, validated input/output schema, instance binding, verified features và argument encoding. Không expose generic shell/filesystem/raw console chỉ vì upstream advertise chúng. Tool annotations và CLI setup “idempotent” không chứng minh durable command dedupe hoặc atomic-empty support.

Agent đã kết nối có thể xuất metadata client đang có: `serverInfo`, negotiated protocol version, transport nếu biết và tool catalog/schema đầy đủ đã redact. Ghi rõ nguồn và trường chưa biết; catalog phản ánh credential hiện tại. Không cần gọi `tools/call` để lấy catalog. Nếu phải discovery mới bằng `tools/list`, chỉ dùng HTTPS/private route đã xác minh; không nối lại HTTP public với bearer token. Có prompt dành cho người dùng trong [knowledge.md](../../knowledge.md). [MCP tool discovery](https://modelcontextprotocol.io/specification/latest/server/tools).

Sune approval/policy chỉ kiểm soát traffic đi qua Sune. Claude/Antigravity hoặc các client khác kết nối trực tiếp upstream bằng credential riêng vẫn chịu quyền upstream; Sune không thu hồi hay kiểm soát các client ấy. Credential dành Sune cần scope riêng/read-only ban đầu nếu upstream cho phép; nếu không có isolation phù hợp thì dùng scoped bridge trước writes. Frontend vẫn mô phỏng tới milestone async integration.

## Điều cần chốt và cách bắt đầu

1. Xác nhận host PikaMC có SSH và cho chạy dịch vụ riêng/daemon hay chỉ panel/container Minecraft.
2. Workers + PostgreSQL (B) đã được chọn; Neon development schema đã tạo trong tài khoản người dùng, runtime role/Hyperdrive và kiểm thử Worker còn cần làm. Xem [NEON_DATABASE_SETUP.md](NEON_DATABASE_SETUP.md).
3. Cho biết source/version MCP server hoặc tool catalog/schema đã redact. Discovery live chỉ bắt đầu qua TLS/private với credential cấu hình server-side, không gửi token trong chat.
4. Trước deploy cần Cloudflare account/zone/domain, tunnel/service auth provisioning nếu chọn A, identity provider và tài nguyên DB. Không cần Cloudflare API token để viết skeleton local.

Trong lúc chốt có thể tiếp tục canonical DTO/schema, domain logic và MCP adapter interface/test fixtures. Đợt này chỉ cập nhật proposal; chưa đăng nhập Cloudflare, gọi host, chạy tool Minecraft, cài dịch vụ, deploy hoặc bật auth thật.

## Kiểm chứng hosting frontend hiện tại

Khảo sát local ghi nhận 88 tệp dưới `sune-preview/`; asset lớn nhất 14,482,457 bytes, nhỏ hơn giới hạn per-file 25 MiB của Workers Static Assets hiện được documented. Có thể serve nguyên thư mục hiện có; đây chỉ là kiểm tra kích thước/count, chưa xác nhận Range audio, headers, cache hoặc browser behavior sau deploy. Căn cứ giới hạn: [Static Assets limits](https://developers.cloudflare.com/workers/platform/limits/#static-assets).

Trước publish cần smoke test route hash, lazy modules/fonts, playlist/audio Range, theme/lang và no-store proxy; run QA liên quan theo FRONTEND_QA. Không đưa `Antimetal/` hoặc secret reference vào assets directory. Runtime build/deploy configurations được tạo ở milestone triển khai riêng.
