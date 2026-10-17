# Kiến thức từ dự án Sune

Cập nhật: 2026-10-10. Tài liệu dành cho người mới, giải thích **mã đã xây** và phần còn trong kế hoạch. Sune là SaaS cung cấp MCP Server cho các host Minecraft. Backend Node/PostgreSQL chạy local; production dùng Cloudflare Workers + Hyperdrive + Neon PostgreSQL. Website đã nối Discord OAuth2 và API tài khoản thật. Dữ liệu Minecraft còn mô phỏng; kết nối host và dịch vụ MCP cho AI client chưa hoạt động thực tế.

## 1. Frontend, backend và database là gì?

Frontend là giao diện bạn nhìn thấy: nút, biểu đồ, danh sách server. Backend nhận yêu cầu, xác minh người dùng, kiểm tra quyền và xử lý dữ liệu. Database lưu dữ liệu qua các lần khởi động. Một nút bị ẩn trên frontend không bảo vệ được server: người khác vẫn có thể gửi yêu cầu trực tiếp tới backend.

Kiến trúc hiện tại có một ứng dụng backend chia thành các module. Cách này gọi là **modular monolith**: đăng nhập, phân quyền, workspace và đọc dữ liệu nằm trong cùng dịch vụ, nhưng có ranh giới mã riêng. Nó giúp học và kiểm tra dễ hơn khi dự án còn nhỏ. Khi có worker xử lý lệnh Minecraft, worker sẽ là tiến trình riêng; phần đó chưa được xây.

```mermaid
flowchart LR
  Local[Client thử API local] --> LocalAPI[Node + Fastify]
  LocalAPI --> LocalDB[(PostgreSQL local)]
  Web[Frontend Cloudflare Pages] --> API[Sune API: Cloudflare Worker]
  Login[Discord OAuth2 trực tiếp: đã thử production] --> API
  API --> Hyperdrive[Hyperdrive]
  Hyperdrive --> DB[(Neon PostgreSQL)]
  API -. adapter chưa xây .-> Host[MCP của host Minecraft]
  AI[AI client của khách hàng] -. MCP authorization chưa xây .-> API
```

Mũi tên liền là phần đã kiểm tra chạy được. Mũi tên nét đứt là phần cần làm tiếp. VPS/host Minecraft chạy trò chơi; nó không tự trở thành máy chạy SaaS Sune. Cần xác nhận nhà cung cấp cho phép chạy thêm dịch vụ trước khi dùng chung máy.

## 2. Tech stack đang dùng

| Công nghệ | Vai trò trong Sune | Điều nên hiểu |
| --- | --- | --- |
| Node.js 24 | Chạy JavaScript backend ngoài trình duyệt | Phù hợp tác vụ API và chờ dữ liệu qua mạng. Công việc CPU nặng cần xử lý riêng. Node 24 là dòng LTS; phiên bản minor có thể được cập nhật. |
| TypeScript 7 | Kiểm tra kiểu khi biên dịch | Giúp phát hiện lỗi nối các module. Không tự xác minh JSON từ Internet: vẫn cần kiểm tra khi nhận request. |
| Fastify 5 | Định tuyến HTTP, hooks và response schemas | Hooks dùng cho session/CSRF. Quyền workspace do Sune tự kiểm tra; framework không biết server nào thuộc khách hàng nào. |
| PostgreSQL | Lưu tài khoản, workspace, membership, cache và audit | Khóa ngoại và transaction giúp giữ dữ liệu nhất quán. Vận hành thật cần backup và tài khoản database giới hạn quyền. |
| `pg` | Gửi truy vấn SQL từ Node | Dữ liệu đi qua tham số `$1`, `$2`; transaction dùng cùng một connection. |
| `openid-client` 6 | Xử lý OAuth2 Discord và nhánh OIDC thay thế | Discord dùng Authorization Code và API profile; OIDC có PKCE/nonce/ID token. Cùng thư viện không có nghĩa hai giao thức trả cùng loại dữ liệu. |
| `@fastify/cookie` | Đọc/ghi cookie phiên | Cookie chứa mã phiên ngẫu nhiên, không chứa token quản trị Minecraft. |
| `@fastify/rate-limit` | Giới hạn số request theo IP | Hiện giới hạn riêng mỗi tiến trình; chưa phải giới hạn chung cho nhiều máy backend. |
| JSON Schema / Ajv | Kiểm tra cấu trúc dữ liệu | Từ chối trường lạ và kiểu sai. Schema là mã do dự án định nghĩa; không thực thi schema tùy ý do khách hàng đưa vào. |
| OpenAPI 3.1 / `@fastify/swagger` | Hợp đồng API sinh từ route thực | Frontend có thể dựa vào đó khi bỏ dữ liệu mẫu. OpenAPI của phần nền không bao gồm mọi tính năng trong thiết kế tương lai. |
| `node:test`, `embedded-postgres` | Kiểm thử với PostgreSQL tạm thật | Chỉ là công cụ phát triển. Không dùng PostgreSQL tạm làm database production. |
| Cloudflare Workers / Hyperdrive | Runtime backend production và pooling PostgreSQL | Đã deploy Worker qua Pages service binding. Hyperdrive kết nối tới DB có sẵn; không phải database. Query caching đã tắt để kiểm tra quyền hiện hành. |
| Neon PostgreSQL | Database cloud cho phát triển và production Sune | Production có database/role runtime riêng; hai database còn chung branch/compute. Tài khoản thuộc người dùng; có Console, SQL Editor và Tables để truy cập. |

Phiên bản dependency cụ thể nằm trong `backend/package.json` và `package-lock.json`. `npm ci` cài theo lockfile. Lựa chọn stack ưu tiên cùng ngôn ngữ với frontend và giao dịch dữ liệu rõ ràng. Node/Fastify phục vụ phát triển local; production dùng Fetch adapter trên Workers và PostgreSQL do Neon quản lý. Chúng ta vẫn chịu trách nhiệm cấu hình quyền, migration, backup và monitoring. [Node release schedule](https://nodejs.org/en/about/previous-releases), [Fastify schemas](https://fastify.dev/docs/latest/Reference/Validation-and-Serialization/), [pg transactions](https://node-postgres.com/features/transactions).

## 3. Xác thực khác phân quyền

**Authentication — xác thực:** “Bạn là ai?” Với hướng đã chọn, Discord xác minh tài khoản; Sune đổi code và lấy profile từ API Discord rồi tạo phiên riêng. Nhánh OIDC thay thế nhận ID token của nhà cung cấp.

**Authorization — phân quyền:** “Bạn được làm gì với tài nguyên này?” Sau đăng nhập, backend vẫn phải kiểm tra membership của workspace và policy của server. Người dùng A đăng nhập hợp lệ không được xem Minecraft của khách hàng B. Đây là nguyên tắc kiểm tra quyền trên từng request. [OWASP Authorization](https://cheatsheetseries.owasp.org/cheatsheets/Authorization_Cheat_Sheet.html).

Workspace là không gian quản lý của một khách hàng/nhóm. Membership nối người dùng với workspace, kèm role `owner`, `admin`, `operator` hoặc `viewer`. Hiện role áp dụng cho tất cả server trong workspace; quyền riêng từng server cho từng người chưa có.

Trong mã hiện tại, API lấy user từ phiên trong database, không tin `X-User-ID` hay `role` do client gửi. Tài nguyên ngoài workspace trả 404 để không xác nhận nó tồn tại cho người ngoài. Thiếu phiên trả 401; thành viên viewer muốn đổi tên workspace trả 403. UUID khó đoán là định danh; nó không thay bước kiểm tra quyền.

**BOLA/IDOR** là lỗi đọc/sửa tài nguyên bằng cách đổi ID mà server không kiểm tra quyền. Ví dụ thay `serverId` trong URL rồi thấy server của người khác. Sune có kiểm thử dùng tài khoản workspace B để gọi snapshot, console, policy và MCP instance của A; các request bị từ chối. Khóa ngoại ghép `(workspace_id, connection_id)` còn ngăn database gắn server A vào connection của B do lỗi lập trình.

## 4. Discord OAuth2, OIDC và phiên đăng nhập

Hướng hiện hành là **Discord OAuth2 trực tiếp**. OAuth dùng để cấp quyền truy cập API; Sune xin `identify` để gọi API profile, đọc Discord user ID và cấp phiên Sune. **OpenID Connect (OIDC)** bổ sung giao thức danh tính với ID token; Discord web OAuth2 không được coi là OIDC và không đưa Discord Secret vào `OIDC_CLIENT_SECRET`. Thư viện `openid-client` xử lý cả OAuth2 và OIDC trong các nhánh riêng. [openid-client](https://github.com/panva/openid-client), [Discord OAuth2](https://docs.discord.com/developers/topics/oauth2).

Ưu tiên đã chọn: **Discord trước, Google sau**. Backend Discord đã có 53 tests đạt; bạn đã tự consent trên Discord và xác nhận `/api/v1/session` có `data.user` trong lần thử local. Lệnh `npm run dev:discord` dùng file riêng `.env.discord` và database local mới, không đưa tài khoản thử lên Neon. Frontend vẫn demo; Worker và đăng nhập public chưa triển khai. Google sau này cần một nhánh tích hợp và quy tắc nối tài khoản được kiểm chứng.

Hướng dẫn thao tác portal ở [DISCORD_OAUTH_SETUP.md](docs/backend/DISCORD_OAUTH_SETUP.md). Application ID/Client ID là định danh công khai; OAuth Client Secret và Bot Token có mục đích khác nhau. Đăng nhập web cần OAuth credential, không cần quyền bot Administrator. Scope `identify` lấy danh tính; `email` chỉ thêm khi cần. **Least privilege** nghĩa là chỉ xin/cấp quyền cần cho chức năng hiện tại, kể cả với Discord, database và MCP.

### Callback trực tiếp và phương án dịch vụ trung gian

Với Discord trực tiếp, portal đăng ký callback của Sune: **`PUBLIC_ORIGIN/auth/callback`**. Bài thử dùng `http://127.0.0.1:4300/auth/callback`; public cần origin HTTPS đã có route backend thật. Callback không nằm trong phần hash `#/signin` của frontend vì fragment không được gửi tới HTTP server.

Muốn dùng credential OAuth riêng cho Google, tạo project trong Google Cloud Console, cấu hình consent screen và tạo OAuth client loại Web application. Với Discord, tạo application trong Developer Portal và cấu hình OAuth2. Mỗi nhà cung cấp cấp Client ID và Client Secret riêng. Client ID nhận diện ứng dụng; Client Secret xác thực ứng dụng và phải giữ bí mật. [Google OAuth setup](https://developers.google.com/identity/protocols/oauth2/web-server), [Discord OAuth2](https://docs.discord.com/developers/topics/oauth2).

Nhánh managed OIDC cũ vẫn được giữ như phương án thay thế, không bật đồng thời với Discord. Nếu sau này chọn dịch vụ trung gian, có hai lượt quay về cần phân biệt:

- **Google/Discord → dịch vụ tài khoản:** redirect URI do dịch vụ tài khoản cung cấp; credential Google/Discord được cấu hình ở dịch vụ đó. Ví dụ hướng dẫn Google của Auth0 dùng callback trên domain Auth0; đây chỉ là ví dụ về cơ chế, chưa chọn Auth0 cho Sune. [Managed Google connection](https://auth0.com/docs/authenticate/identity-providers/social-identity-providers/google).
- **Dịch vụ tài khoản → Sune:** đăng ký ứng dụng Sune ở dịch vụ tài khoản với callback `PUBLIC_ORIGIN/auth/callback`. Issuer, Client ID và Client Secret của ứng dụng này là các giá trị đưa vào cấu hình OIDC của backend Sune.

Callback là địa chỉ nhận kết quả sau khi đăng nhập. URL phải khớp cấu hình, gồm protocol, hostname, port và path. Discord trực tiếp dùng `DISCORD_CLIENT_ID`/`DISCORD_CLIENT_SECRET`; cấu hình managed OIDC dùng credential của ứng dụng trên broker. Backend từ chối bật đồng thời hai nhánh để tránh cấu hình nhầm.

Flow Discord hiện tại:

1. Sune tạo state ngẫu nhiên và cookie trình duyệt, lưu hash cùng payload mã hóa có hạn 5 phút. State gắn kết quả quay về với chính trình duyệt bắt đầu login.
2. Browser chuyển tới Discord với scope `identify`, code flow và callback đã pin từ cấu hình; secret không đi qua browser.
3. Callback đúng state/cookie tiêu thụ flow một lần, đổi code qua HTTPS bằng confidential client secret rồi lấy `/users/@me`. Replay, flow hết hạn hoặc sai provider/callback bị từ chối.
4. Identity gắn `(https://discord.com, user ID)`; snowflake giữ kiểu string để tránh mất chính xác số lớn. Display name là dữ liệu hiển thị, không cấp quyền. Không merge tài khoản theo email.
5. User/identity, phiên mới và thu hồi phiên cũ cùng transaction. Database lỗi giữa chừng giữ phiên cũ và không để lại user mồ côi.

Discord token chỉ dùng trong bộ nhớ cho lượt xác minh profile; không lưu access/refresh token. Logout Sune thu hồi phiên Sune, không xóa tài khoản hoặc hủy authorization trên Discord. Response provider tối đa 16 KiB, mỗi request có timeout 8 giây, endpoint cố định HTTPS, cấm redirects và không tự retry code exchange. Code, cookie và token không vào application logs.

Flow managed OIDC thay thế đã viết:

1. Sune tạo `state`, `nonce` và PKCE verifier, lưu flow có hạn 5 phút và cookie ràng buộc trình duyệt.
2. Người dùng chuyển tới dịch vụ đăng nhập cùng PKCE challenge. `returnTo` chỉ được là đường nội bộ trong allowlist.
3. Callback tiêu thụ flow một lần, kiểm tra `state`/`nonce`/PKCE và ID token.
4. Danh tính `(issuer, subject)` tìm ra tài khoản Sune. Không tự nhập hai tài khoản làm một chỉ vì email giống nhau.
5. Sune cấp phiên mới, thu hồi phiên cũ nếu có, rồi chuyển về giao diện.

Verifier/nonce được mã hóa bằng **AES-256-GCM** trước khi lưu. Mã hóa cho phép đọc lại khi biết key; GCM còn phát hiện sửa ciphertext. Key lưu riêng trong cấu hình bí mật. Đây là bảo vệ nội dung flow trong database, không thay TLS hoặc bảo vệ máy backend.

Cookie phiên là chuỗi ngẫu nhiên 32 byte. Database chỉ lưu **SHA-256 hash** của mã phiên; hash không phải mã hóa và không có bước giải mã. Backend hash cookie nhận được rồi tra phiên chưa hết hạn/chưa thu hồi. Phiên hiện có hạn 8 giờ. Đây là token ngẫu nhiên, khác mật khẩu dễ đoán: nếu tự quản mật khẩu trong tương lai, phải dùng cơ chế chuyên cho password, không áp dụng SHA-256 đơn giản này.

Cookie đặt `HttpOnly` để JavaScript không đọc trực tiếp, `SameSite=Lax` để hạn chế gửi cookie trong ngữ cảnh khác site và `Secure` khi public origin là HTTPS. Production dùng tiền tố `__Host-`, path `/`, không đặt domain. Các thuộc tính này giảm rủi ro; frontend vẫn cần phòng XSS vì mã độc chạy trong trang có thể gửi request dưới danh nghĩa người dùng.

Direct Discord đã được cấu hình và thử thật local. Nhánh managed OIDC chưa cấu hình; API chạy không có provider trả 503 rõ ràng. `/auth/providers` chỉ báo provider đang bật, không trả secret. `/auth/dev-login` là lối thử fixture riêng chỉ khi bật flags trên loopback; lệnh `dev:discord` không bật nó và production từ chối bật nó.

PKCE ràng buộc authorization code với verifier của client; nonce ràng buộc ID token trong OIDC. Nhánh OIDC có cả hai. Web OAuth2 docs Discord hiện không mô tả PKCE, nên bản Discord trực tiếp dùng flow confidential-client/state đã được kiểm tra thực tế, không quảng cáo có PKCE hoặc ID token. Muốn bổ sung PKCE cần kiểm chứng provider có thực sự enforce verifier; gửi tham số rồi bị bỏ qua không tạo bảo vệ.

## 5. CSRF, Origin và CORS

**CSRF** xảy ra khi một trang khác dụ trình duyệt đang có cookie gửi thao tác tới ứng dụng. Với request sửa dữ liệu, Sune yêu cầu cả `Origin` đúng với public origin và `X-CSRF-Token` đúng phiên. Thử từ origin lạ hoặc bỏ token trả 403. SameSite là một lớp bổ sung, không thay toàn bộ kiểm tra. [OWASP CSRF](https://cheatsheetseries.owasp.org/cheatsheets/Cross-Site_Request_Forgery_Prevention_Cheat_Sheet.html).

**CORS** là quy tắc trình duyệt về truy cập response giữa các origin. Nó không xác thực người dùng và không chặn chương trình ngoài trình duyệt gửi request. Thiết kế Sune chọn API cùng origin với web qua edge proxy; hiện chưa mở cross-origin cho frontend đang chạy ở port khác. Đăng nhập local và API thử dùng origin backend `http://127.0.0.1:4300`.

## 6. Validation, SQL injection và dữ liệu không đáng tin

JSON Schema kiểm tra ID, tên, kiểu dữ liệu và trường cho phép trước handler. Gửi thêm `approved:true` hoặc `role:owner` vào body tạo workspace sẽ bị từ chối, không được âm thầm chấp nhận. Request body có giới hạn 16 KiB; list tối đa 100 bản ghi.

**SQL injection** là lỗi khiến dữ liệu người dùng trở thành cú pháp SQL. Sune dùng truy vấn có tham số, ví dụ:

```sql
SELECT w.* FROM workspaces w
JOIN memberships m ON m.workspace_id = w.id
WHERE w.id = $1 AND m.user_id = $2;
```

Giá trị `$1`, `$2` được truyền riêng. Không ghép tên workspace vào chuỗi SQL. Kiểm thử lưu tên trông như lệnh `DROP TABLE` và xác nhận nó chỉ là văn bản, bảng users vẫn tồn tại.

Log Minecraft và tên người chơi cũng là dữ liệu không đáng tin. API trả JSON/text; khi tích hợp frontend phải render text an toàn, không gán vào HTML tùy ý. Registry đã định nghĩa 12 tool với arguments cụ thể; chưa có dispatcher. Lệnh shell/console tùy ý không phải cách cấp quyền quản lý Minecraft.

## 7. Transaction, idempotency và ETag

**Transaction** gom nhiều bước thành một thay đổi: tạo workspace, owner membership, entitlement, idempotency và audit phải cùng thành công hoặc cùng rollback. Kiểm thử cố ý làm bước audit thất bại và xác nhận workspace không bị tạo dở.

**Idempotency** giúp xử lý request bị gửi lại do mạng chậm hoặc bấm hai lần. `Idempotency-Key` giống nhau và body giống nhau trả cùng workspace; body khác trả 409. Key có hạn 24 giờ. Khi phát lại, backend vẫn kiểm tra quyền hiện tại; người đã mất membership không được lấy dữ liệu từ kết quả cũ. Năm request tạo đồng thời đã được kiểm tra chỉ tạo một workspace và một audit.

Để chuẩn bị Hyperdrive, API tạo workspace đã chuyển từ advisory lock sang khóa hàng user `FOR NO KEY UPDATE`; các lần tạo của cùng user chờ nhau trong transaction. Đăng nhập đầu dùng unique `(issuer, subject)` quyết định request thắng và **savepoint** để rollback user tạm của request thua. Savepoint là điểm quay lại bên trong transaction, không phải backup database. Tám lần đăng nhập đầu đồng thời được kiểm tra chỉ tạo một user; lỗi ở transaction ngoài cũng rollback user/identity. Migration và fixture seed vẫn chạy trực tiếp ở môi trường quản trị/local, không qua Hyperdrive.

**ETag/If-Match** ngăn lưu đè bản mới. Bạn đọc revision 1; người khác đã đổi thành revision 2. Gửi `If-Match: "1"` bị trả 412 để bạn tải lại. Thiếu header trả 428. Đây là kiểm soát xung đột; không thay phân quyền.

Cursor phân trang được ký HMAC và ràng buộc với người dùng/workspace/collection. Chỉnh cursor hoặc dùng cursor của console cho danh sách server bị từ chối. HMAC chống sửa; nội dung cursor không được mã hóa và không chứa secret. Không dùng cursor làm token đăng nhập.

## 8. Dữ liệu thật, dữ liệu cũ và dữ liệu mẫu

`source.kind=fixture` đánh dấu mẫu local. Fixtures/dev-login mặc định tắt, chỉ được bật rõ trong dev/test loopback. Seed yêu cầu database trống, không ghi đè dữ liệu có sẵn. Khi tắt fixtures, server và instance fixture không được API đưa ra như host thật.

Snapshot có `observedAt`, `receivedAt`, `freshness` và trạng thái connection riêng trạng thái Minecraft. Không có mẫu thì metric là `null`, kèm `no_sample`; metric không hỗ trợ có lý do `unsupported`. Mẫu quá 30 giây hoặc connection lỗi thành stale và giữ giá trị cũ. Không đổi `null` thành `0`, và không suy ra Minecraft offline chỉ vì mất đường kết nối.

Danh sách player có availability: rỗng do chưa có dữ liệu không chứng minh zero players. Vì vậy automation “restart khi không có ai” phải chờ dữ liệu thật đủ mới và điều kiện được kiểm tra lúc thực thi; automation chưa có ở bản nền.

## 9. MCP, upstream và SSRF — phần tiếp theo

Sune sẽ có hai vai trò: **MCP server** phục vụ AI client của khách hàng; **MCP client/adapter** gọi MCP của host Minecraft. Credential của hai hướng là riêng biệt. Token của PikaMC không gửi xuống browser và không copy vào cấu hình AI client của khách hàng.

Đăng nhập Google/Discord cho dashboard chưa tạo ra hệ thống OAuth phù hợp cho MCP. Inbound gateway còn cần token có audience đúng instance, scopes, client consent, expiry và revoke; nó chưa được xây. Các URL instance hiện chỉ là metadata và trả lỗi rõ ràng khi gọi transport.

**SSRF** là lỗi backend bị dụ gọi địa chỉ mạng do người tấn công chọn, ví dụ dịch vụ nội bộ hoặc metadata cloud. Khi xây adapter, cần kiểm tra HTTPS, địa chỉ IP/DNS thực tế, redirects, allowlist, kích thước response và timeout; kiểm tra chuỗi URL đơn thuần chưa đủ. Hiện backend nền không gọi URL MCP của khách hàng. [OWASP SSRF](https://cheatsheetseries.owasp.org/cheatsheets/Server_Side_Request_Forgery_Prevention_Cheat_Sheet.html).

Write Minecraft cần approval gắn với đúng hành động, arguments, policy revision và binding, rồi worker kiểm tra lại quyền lúc dispatch. AI không tự phê duyệt yêu cầu của nó. Nếu mất kết nối sau khi gửi restart, kết quả có thể chưa biết; không tự gửi lại cho đến khi có bằng chứng dedupe/receipt. Đây còn là kế hoạch, chưa phải chức năng của bản hiện tại.

### Lấy thông tin từ Agent đã kết nối MCP

Agent/client đã kết nối có thể có sẵn danh sách tool và kết quả khởi tạo MCP. Cần lấy `serverInfo` (tên/phiên bản phần mềm), protocol version đã thương lượng, transport nếu biết, và danh sách tool với `name`, `description`, `inputSchema`, `outputSchema` nếu có. Schema giải thích mỗi tool nhận và trả dữ liệu gì; nó giúp Sune ánh xạ đúng chức năng. `tools/list` dùng để khám phá danh sách, còn `tools/call` thực thi tool. Danh sách chỉ phản ánh quyền của credential đang dùng; thiếu tool không chứng minh server không hỗ trợ tool đó. [MCP tools](https://modelcontextprotocol.io/specification/latest/server/tools).

Có thể đưa yêu cầu này cho Agent cũ:

> Hãy báo cáo metadata MCP Minecraft đã có trong client: serverInfo, protocol version đã thương lượng, transport nếu biết và danh sách tool đầy đủ kèm name, description, inputSchema, outputSchema nếu có. Ghi rõ phần nào chưa biết và nguồn metadata. Che token, mật khẩu, Authorization headers và credential trong URL. Không gọi tools/call, không chạy lệnh, sửa file hoặc restart Minecraft. Ưu tiên metadata đã có; nếu cần tools/list mới, chỉ thực hiện qua HTTPS hoặc đường riêng đã xác minh. Nếu kết nối hiện chỉ là HTTP public, dừng discovery mới và báo phần còn thiếu.

Không cần đưa lại hướng dẫn cũ hoặc gửi token trong chat. Ví dụ kết nối trong README dùng HTTP public, nên cần chuẩn bị HTTPS/đường riêng trước khi Sune gọi upstream thật. Kết nối Agent từng thành công chứng minh đã truy cập được dịch vụ ở thời điểm đó; chưa chứng minh hợp đồng status/player/log, quyền theo Minecraft instance hay khả năng xử lý lệnh trùng.

Đã đọc hướng dẫn Antigravity bạn cung cấp: client ghi hai tool `ping` và `minecraft_command` (gửi console command qua RCON). Server name/version và protocol version còn chưa biết; `pikamc-agent` chỉ là alias client. Không có outputSchema cấu trúc hay binding instance đã xác minh. Sune sẽ ánh xạ typed reads vào lệnh cố định nếu host hỗ trợ, không mở raw console cho khách hàng. Prefix filter `startsWith` trong code mẫu không thay exact mapping, phân quyền và MCP transport đúng. `spark profiler start/stop` thay đổi trạng thái profiler, không phải chỉ đọc. Chi tiết ở [PIKAMC_MCP_REVIEW.md](docs/backend/PIKAMC_MCP_REVIEW.md).

### Phân biệt SFTP, kết nối mạng và kết nối MCP — 2026-10-10

Bạn xác nhận dùng **SFTP**: giao thức truyền tệp qua SSH. Nó cho phép đọc/ghi các tệp được cấp quyền, nhưng tài khoản có thể bị giới hạn chỉ vào SFTP; chưa chắc có terminal, root/sudo hoặc quyền chạy thêm dịch vụ. Agent trước có thể dùng SFTP để xem cấu hình rồi dùng endpoint MCP để gọi công cụ. Đây là hai đường truy cập khác nhau.

Bạn cũng làm rõ rằng **không sở hữu tài khoản thuê VPS PikaMC**: người khác cấp hướng dẫn và credential SFTP để Agent quản lý Minecraft. Chủ tài khoản hosting, người vận hành Minecraft và thành viên workspace Sune là các vai trò khác nhau. Một admin được ủy quyền vẫn có thể dùng Sune trong phạm vi được cấp; quyền điều khiển Minecraft không tự mở rộng thành quyền quản trị hệ điều hành, cài dịch vụ hay đổi firewall/TLS. Quyền kết nối tài nguyên vào Sune và cấp quyền tiếp cho AI client cũng cần nằm trong phạm vi được ủy quyền, không chỉ dựa vào việc đăng nhập SFTP thành công.

**PikaMC là môi trường kiểm thử tùy chọn, không phải phụ thuộc bắt buộc của sản phẩm.** Sune chạy trên Workers/Neon và hướng tới VPS của nhiều nhà cung cấp hoặc máy tự host. Với PikaMC hiện tại, muốn thay đổi hạ tầng cần phối hợp với người cấp quyền/chủ tài khoản/người vận hành MCP. Trong lúc đó có thể xây phần backend độc lập và chuẩn bị một Minecraft test server do dự án kiểm soát. Fixtures chỉ kiểm tra logic; cần server thật để chứng minh Agent thực hiện được công cụ Minecraft. Môi trường test mới chưa được dựng.

Đã thử đúng endpoint PikaMC trong hướng dẫn, không gửi token: DNS phân giải được IPv4 public, HTTP trả **401**, và TLS trên cùng cổng báo `ERR_SSL_WRONG_VERSION_NUMBER`. **401** cho biết dịch vụ phản hồi và yêu cầu xác thực; không cho biết token đúng hay sai vì chưa gửi token. Lỗi TLS cho biết chưa tạo được kết nối TLS ở địa chỉ/cổng đã thử; host vẫn có thể có HTTPS ở endpoint khác.

Một **bearer token** cho phép người giữ nó sử dụng các quyền mà token cấp. Gửi token qua HTTP public làm thiếu bảo vệ mã hóa trên đường truyền. Đổi chữ `http` thành `https` trong cấu hình không tự cài certificate hoặc TLS cho dịch vụ. Cần host cung cấp HTTPS hoặc thiết lập đường riêng/tunnel trước khi Sune dùng credential.

Cloudflare Tunnel dùng tiến trình **`cloudflared`** ở phía host để chủ động kết nối ra Cloudflare. Nó cần quyền chạy tiến trình ở nơi truy cập được MCP. Chỉ đặt proxy HTTPS ở máy khác rồi tiếp tục nối tới HTTP public vẫn để đoạn mạng phía sau thiếu bảo vệ. Với connector cùng máy, chặng HTTP loopback có phạm vi khác HTTP qua Internet. Tunnel bảo vệ đường kết nối; token, phân quyền và ràng buộc đúng Minecraft server vẫn cần được kiểm tra riêng. [Cloudflare Tunnel](https://developers.cloudflare.com/cloudflare-one/networks/connectors/cloudflare-tunnel/).

Kiểm tra kết nối nên đi từng lớp: **mạng → TLS → credential → metadata/tool schemas MCP → đúng Minecraft instance → công cụ đọc được phép**. Có thể dừng ở một lớp và vẫn ghi lại phần đã xác minh; chưa gọi tool Minecraft trong lần kiểm tra này. Chi tiết và mẫu hỏi hỗ trợ host: [PIKAMC_MCP_REVIEW.md](docs/backend/PIKAMC_MCP_REVIEW.md).

### Lộ trình MCP và các thành phần mới — 2026-10-10

Client đầu tiên bạn chọn là **Antigravity/Gemini đang dùng**. Tài liệu Antigravity hỗ trợ remote MCP qua `serverUrl` và OAuth, nhưng phải thử đúng sản phẩm/phiên bản của bạn trước khi công bố tương thích. Gemini CLI dùng profile khác; không mặc định cấu hình hai client giống nhau. **DCR** là đăng ký ứng dụng client tự động với dịch vụ OAuth; việc đăng ký không tự cấp quyền Minecraft. Người dùng vẫn cần đồng ý cấp quyền vào đúng endpoint. [Antigravity MCP](https://www.antigravity.google/docs/mcp), [Gemini CLI MCP](https://geminicli.com/docs/tools/mcp-server/).

**MCP gateway** là cửa vào cho AI client; **connector** là chương trình cạnh Minecraft để lấy dữ liệu/thực hiện công cụ được cấp. Connector Sune được đề xuất bằng Node/TypeScript và HTTPS outbound, chưa được cài hay phát hành. Nó khác AI Agent của khách hàng: connector không phải mô hình AI và không nhận yêu cầu shell tùy ý. Mật khẩu RCON ở host, identity connector và token của AI client có phạm vi riêng. Quyền web session Discord không thay ba loại credential này.

Luồng đọc đầu tiên sẽ cho connector gửi observations về backend, rồi API/MCP đọc dữ liệu có timestamp và freshness. Vì vậy "dữ liệu thật" không đồng nghĩa "tức thì": khi host mất kết nối phải báo stale/unavailable. MCP dùng Streamable HTTP; SDK và OAuth library cho Workers còn cần chọn/pin/kiểm thử, không phải dependency đã cài trong backend. [MCP transport](https://modelcontextprotocol.io/specification/2026-07-28/basic/transports), [Cloudflare MCP authorization](https://developers.cloudflare.com/agents/model-context-protocol/protocol/authorization/).

Thứ tự tiếp theo: quản lý connection/server/instance → MCP gateway và quyền AI client → connector + Minecraft test server thật → dashboard dữ liệu thật → write operations có approval/audit → vận hành/usage/billing. Mốc đầu tiên không cần quyền root hay token PikaMC mới. Một MVP chỉ đọc chứng minh được kết nối và cách ly khách hàng; chưa có nghĩa tính năng restart hoặc thu phí đã sẵn sàng. [Lộ trình và tiêu chí hoàn tất từng mốc](docs/backend/MCP_DELIVERY_PLAN.md).

## 10. HTTPS, Cloudflare và bí mật

**TLS/HTTPS** bảo vệ dữ liệu trên đường truyền và xác minh đích bằng certificate. Production public origin bắt buộc HTTPS. PostgreSQL remote yêu cầu TLS với kiểm tra certificate; cấu hình không cho dùng query URL để âm thầm tắt kiểm tra. HTTP loopback chỉ được dùng cho bài thử local.

Cloudflare Pages tiếp tục phục vụ frontend. **Cloudflare Workers có thể chạy backend API; không bắt buộc thuê thêm VPS cho Sune.** Cloudflare vận hành môi trường thực thi, còn chúng ta vẫn chịu trách nhiệm mã, quyền truy cập và dữ liệu. Database là dịch vụ lưu trữ riêng: có thể dùng PostgreSQL do nhà cung cấp quản lý, hoặc Cloudflare D1. “Dịch vụ riêng” không có nghĩa bạn phải sở hữu/quản trị một máy riêng. [Cloudflare Workers](https://developers.cloudflare.com/workers/), [D1](https://developers.cloudflare.com/d1/).

Workers + PostgreSQL đã được người dùng chọn; các phương án còn lại trong bảng dùng để hiểu sự đánh đổi.

| Phương án | Lợi ích | Phần phải làm |
| --- | --- | --- |
| Workers + PostgreSQL được quản lý | Giữ mô hình dữ liệu PostgreSQL, giảm vận hành máy | Điều chỉnh runtime, kết nối, khóa đồng thời và kiểm thử Workers; cần dịch vụ DB ngoài Workers |
| Workers + D1 | Backend và database trong hệ sinh thái Cloudflare | D1 dùng SQLite semantics, cần chuyển SQL/migration và thiết kế lại transaction/concurrency; không thay trực tiếp PostgreSQL |
| Backend Node + PostgreSQL được quản lý | Gần mã nền hiện đã kiểm tra nhất | Chọn dịch vụ hosting Node hoặc VPS có quyền; không bắt buộc dùng VPS Minecraft |

Workers có API tương thích Node nhưng không tương đương máy Node thông thường; native PostgreSQL của bài thử không chạy như vậy trên Workers. Đánh giá Workers cần kiểm thử riêng handler/dependencies, session/OAuth/crypto, database, MCP transport và background jobs. 53 kiểm thử hiện tại xác nhận nền Node/PostgreSQL local, Discord giả lập và guard của công cụ setup Neon; lần consent thật local không chứng minh runtime Workers. [Cloudflare Node compatibility](https://developers.cloudflare.com/workers/runtime-apis/nodejs/).

**Hyperdrive** giúp Workers kết nối/pool tới PostgreSQL có sẵn; nó không cung cấp database PostgreSQL. Hyperdrive không hỗ trợ advisory locks: hai luồng runtime đã chuyển sang unique constraints/savepoint và row lock như mục 7; migration/seed dùng direct connection ngoài Workers. Cần kiểm thử runtime thật, không chỉ thay connection string. Query caching mặc định bật: chọn caching tắt cho binding Sune ban đầu để session, membership và thu hồi quyền đọc dữ liệu hiện hành. [Hyperdrive](https://developers.cloudflare.com/hyperdrive/), [Unsupported features](https://developers.cloudflare.com/hyperdrive/reference/supported-databases-and-features/), [Query caching](https://developers.cloudflare.com/hyperdrive/concepts/query-caching/).

Hướng đã chọn là Workers + PostgreSQL được quản lý để giữ mô hình dữ liệu đã xây và giảm quản trị máy. Bạn đã cung cấp kết nối Neon và xác nhận database `users` dành cho phát triển; migration đã tạo foundation schema ở đó. Production hiện dùng database riêng `sune_production`, Worker và Hyperdrive đã triển khai ở mục 12. Bạn dùng **Neon Console → project → chọn branch/database → Tables → public** hoặc **SQL Editor** để xem dữ liệu, không cần SSH. Có thể dùng client PostgreSQL với role/password và TLS; connection string chứa password là secret. Xem [kết quả development](docs/backend/NEON_DATABASE_SETUP.md), [production và cách xem bảng](docs/backend/PRODUCTION_DEPLOYMENT.md), [Neon SQL Editor](https://neon.com/docs/get-started-with-neon/query-with-neon-sql-editor), [Tables](https://neon.com/docs/guides/tables).

Phân biệt **tài khoản Neon Console**, **role PostgreSQL** và **tài khoản Sune**: tài khoản Console quản lý project; DB role quyết định truy vấn nào được phép; user Sune được backend giới hạn theo workspace. Role owner/migration có thể đổi schema nên không đưa vào Worker runtime. Role chỉ đọc phù hợp khi bạn muốn xem dữ liệu; runtime role chỉ cấp quyền ứng dụng cần. Role `sune_runtime` đã tạo và kiểm chứng trên DB production theo nguyên tắc least privilege ở mục 12.

### Database, schema, bảng và migration trên Neon

**Database** là nơi chứa dữ liệu; **schema** là không gian đặt tên bên trong database; **table/bảng** chứa các hàng dữ liệu. Database bạn cung cấp tên `users`, còn `public.users` là bảng người dùng Sune nằm trong database đó. Trùng tên không có nghĩa đây là cùng một đối tượng. `public.workspaces` lưu workspace; `neon_auth.user` thuộc phần auth của Neon. Có schema Neon Auth sẵn không tự làm đăng nhập Discord của Sune hoạt động: cần chọn và kiểm chứng tích hợp danh tính riêng.

**Migration** là file SQL có version để thay đổi cấu trúc database có kiểm soát. Migration `001_foundation.sql` đã tạo 15 bảng ứng dụng và bảng `schema_migrations` ghi tên/checksum/thời điểm áp dụng. Checksum là dấu vân tay SHA-256 của file; lần chạy sau phát hiện file đã bị sửa thì dừng. Khi cần đổi cấu trúc, thêm migration mới và cập nhật guard/test, không sửa file đã áp dụng hoặc xóa bảng để chạy lại. Transaction giúp các thay đổi SQL cùng hoàn tất hoặc cùng rollback.

Công cụ `neon:check` chỉ đọc metadata; `neon:migrate` yêu cầu tên database rõ ràng và từ chối public chứa đối tượng lạ. Trước khi ghi cloud, đã xác nhận mục đích database và kiểm thử việc giữ schema auth cạnh các bảng Sune. Migration thật giữ nguyên 9 bảng `neon_auth`, không seed fixtures; bảng ứng dụng còn rỗng. Trống là đúng khi đăng nhập/API chưa nối, không phải lỗi triển khai.

Kết nối setup đã xác minh TLS certificate/hostname và dùng **SCRAM-SHA-256-PLUS** theo yêu cầu channel binding trong credential. TLS mã hóa đường truyền và xác minh máy chủ; channel binding ràng buộc xác thực mật khẩu vào kênh TLS đó. Không dùng `rejectUnauthorized:false` để bỏ lỗi certificate. Driver `pg` có thể để query SSL trong connection string ghi đè SSL object, nên CLI chỉ nhận các tùy chọn đã kiểm tra rồi đặt TLS rõ ràng. [node-postgres SSL](https://node-postgres.com/features/ssl).

Credential setup nằm trong `.env.setup` bị Git ignore, không được tests nạp và không xuất hiện trong output CLI. Đây là credential quản trị để migration; runtime role production giới hạn quyền đã được tạo ở bước 12. Các tests dùng database tạm local độc lập, không chạy với password Neon của bạn. Cách chạy công cụ và truy vấn xem bảng ở [NEON_DATABASE_SETUP.md](docs/backend/NEON_DATABASE_SETUP.md).

### Có cần Docker không?

Docker đóng gói ứng dụng và dependency vào image, rồi chạy thành container; nó không tự cung cấp hosting. Với backend Workers thông thường, không cần Docker. Backend Node trên VPS có thể dùng Docker để cài/chạy nhất quán, nhưng cũng có thể chạy trực tiếp; Docker là lựa chọn triển khai, không phải điều kiện để tiếp tục viết backend. Bài kiểm thử local hiện đã dùng PostgreSQL tạm thật mà không cần Docker daemon. Nếu sau này tự chạy PostgreSQL trong container, dữ liệu cần lưu bền và backup riêng. [Docker overview](https://docs.docker.com/get-started/docker-overview/).

Cập nhật bối cảnh PikaMC — 2026-10-10: thông tin trước đây rằng bạn trực tiếp thuê/quản lý VPS được thay bằng xác nhận mới: bạn được bên khác cấp hướng dẫn và credential SFTP, không sở hữu tài khoản hosting. Chưa có bằng chứng về quyền cài thêm dịch vụ hoặc quản lý mạng. Sune production hiện chạy độc lập trên Cloudflare Workers và Neon; không dùng VPS PikaMC làm máy backend/database. PikaMC chỉ là một mục tiêu tích hợp có sẵn để thử nhánh existing MCP. Chưa cần cung cấp credential SSH hay SFTP trong chat.

Worker hiện có xử lý byte ranges cho nhạc. Khi thêm `/api` và `/auth`, phải giữ routing asset/nhạc và không cache API, bảo toàn cookie và canonical origin. Worker được mở rộng ở bước 12. Token edge→origin bảo vệ đường truyền dịch vụ; nó không thay quyền của khách hàng.

Secret gồm client secret, mật khẩu database, token upstream và key mã hóa/ký. Không đặt chúng trong Git, HTML/JavaScript frontend, screenshot hay log. `.env` bị Git ignore; `.env.example` chỉ có placeholder. Nếu secret đã lộ, cần thu hồi/thay mới; xóa đoạn văn không làm token cũ hết hiệu lực.

Log Sune ở Node local chỉ ghi method, mẫu route, status và request ID. Nó bỏ query OAuth code, cookie, body và nội dung lỗi database; điều này đã được kiểm thử. Worker production hiện tắt application logs/observability tự động và cần bổ sung monitoring đã lọc như mục 12. Cần dùng request ID khi điều tra, thay vì bật ghi toàn bộ credential.

## 11. Cách học và giới hạn hiện tại

Đọc theo thứ tự: `backend/README.md` để chạy local; `backend/openapi.json` để xem hợp đồng thực; `backend/src/sessions.ts` và `reads.ts` để hiểu quyền; `backend/test/foundation.test.ts` để xem cả request được phép và bị từ chối.

Một kiểm thử đạt chứng minh tình huống đó hoạt động trong môi trường thử, không chứng minh tất cả cấu hình production đều đúng. Discord thật đã được bạn kiểm tra local và production; mục 12 ghi chi tiết. MCP OAuth/gateway đã xây và kiểm thử local ở mục 14, chưa deploy. Upstream discovery thật, connector, worker/approval và billing vẫn chưa có. Audit đã được ghi cùng transaction, runtime role production không sửa/xóa audit, nhưng database owner vẫn có quyền quản trị. Retention, thử restore backup, monitoring đã lọc và kiểm soát lạm dụng toàn cục còn cần hoàn thiện.

Không cần gửi asset hoặc credential trong chat. Discord credential đã chuẩn bị trong file riêng và Worker secret store; không dùng database owner làm runtime credential. Runtime role, Hyperdrive, routing và consent production đã kiểm chứng ở mục 12. Phần MCP tiếp theo cần metadata/schema đã bỏ secret cùng đường HTTPS/private tới host.

## 13. Vòng đời kết nối và chống race — 2026-10-10

Đợt này thêm API connection/server/MCP instance bằng TypeScript, Fastify và PostgreSQL, dùng chung trên Workers. Mã đã qua 67 tests Node/PostgreSQL và 7 tests workerd; chưa deploy hoặc migrate cloud. Frontend giữ nguyên. Không làm thu phí; hạn mức một instance/workspace hiện là giới hạn kỹ thuật để thử dịch vụ.

**Draft khác ready:** URL tồn tại không chứng minh server hoạt động hay bạn có quyền quản lý. Connection bắt đầu draft; backend phải nhận kết quả từ adapter tin cậy. Khi chưa cài adapter, check trả failed `HOST_ADAPTER_NOT_CONFIGURED`. Browser không được gửi `testOutcome`, external server ID hay capability để tự xác nhận host. Kết quả mock trong tests có provenance fixture; production từ chối fixture. Xác minh host không tự tạo TPS/RAM hoặc trạng thái online giả.

**Idempotency** giúp retry mạng không tạo hai tài nguyên. Backend lưu key, hash của body đã normalize và resource ID trong cùng transaction với dữ liệu/audit. Cùng key/body trả tài nguyên hiện hành; cùng key/body khác trả 409. Đây không phải quyền truy cập: retry vẫn kiểm tra membership/role mới nhất. Khi mất quyền workspace, key cũ không mở lại dữ liệu.

**Revision/ETag** giúp tránh ghi đè chỉnh sửa của người khác. Ví dụ GET trả ETag `"1"`; PATCH phải gửi `If-Match: "1"`. Sau lần sửa đầu, revision là 2; request vẫn dùng 1 nhận 412 và cần refresh. CSRF/Origin kiểm tra người gửi; revision kiểm tra dữ liệu có đổi hay chưa. Hai cơ chế giải quyết hai vấn đề khác nhau.

**Transaction và row lock** giúp hạn mức nhất quán. Nếu hai request cùng tạo instance khi chỉ còn một chỗ, backend khóa workspace trong lúc đếm/tạo; một request thành công, request còn lại báo limit. Không gọi host chậm trong khi giữ transaction: check/reverification diễn ra bên ngoài, rồi backend đọc lại binding/quyền/proof trước commit. Nếu admin revoke khi host đang trả lời, kết quả cũ không được làm connection ready. Đây là ví dụ lỗi TOCTOU: điều kiện đúng lúc đầu có thể đã sai khi đến lúc sử dụng.

**Binding version** là phiên bản quan hệ giữa Sune và deployment Minecraft. Đổi endpoint/credential làm tăng version, hủy proof và suspend instance cũ. Instance lưu version ban đầu; nó không tự được cấp quyền trên một host mới. Revoke là terminal; tạo instance mới có ID/endpoint mới. Endpoint dài/khó đoán vẫn không thay thế authentication cho Agent ở mốc sau.

**Credential reference** là ID metadata, không phải password/token. Backend chỉ chấp nhận reference active thuộc workspace; chưa có public ingestion API cho host secret. Endpoint HTTPS bị cấm userinfo/query/fragment/IP literal/custom port ở bước metadata. Quy tắc này chưa đủ chống SSRF: khi thêm adapter thực, còn phải kiểm soát destination/DNS/IP/redirect/TLS. Không cho browser chọn một URL rồi backend fetch tùy ý với credential.

**Migration bất biến:** không sửa `001_foundation.sql` đã chạy. `002_connection_lifecycle.sql` là bước nâng cấp mới. CLI kiểm tra checksum, thứ tự history và đúng tập bảng theo phiên bản đã áp dụng; test upgrade giữ nguyên dữ liệu. Runtime role được cấp riêng các quyền SQL cần cho API, không được sửa migration/audit hoặc provision credential. Database owner vẫn là quyền quản trị mạnh, cần giữ khỏi Worker.

**Khác biệt runtime:** serializer có thể sửa JSON Schema khi compile. Đợt này test workerd phát hiện nullable types bị sắp xếp lại khiến hash build/runtime khác nhau; build đã compile bản sao để tránh sửa schema gốc. Kiểm thử Node đạt chưa đủ để khẳng định Workers đạt. Xem hợp đồng và luồng thực ở [CONNECTION_LIFECYCLE.md](docs/backend/CONNECTION_LIFECYCLE.md).

## 12. Triển khai production trên Cloudflare — 2026-10-09

Frontend ở Cloudflare Pages (`sune-web.pages.dev`); backend ở Worker `sune-api`. **Service binding** là đường gọi nội bộ giữa hai dịch vụ Cloudflare. Backend không có URL public riêng; trình duyệt gọi `/auth` và `/api` trên chính tên miền web. Cookie `__Host-` chỉ thuộc tên miền HTTPS đó, không có Domain và dùng Path=/; `HttpOnly` ngăn JavaScript đọc cookie, `Secure` yêu cầu HTTPS, `SameSite=Lax` hỗ trợ quay lại sau OAuth. CSRF vẫn cần kiểm tra Origin và token cho thao tác ghi.

**Production và development:** database `users` dùng phát triển, database mới `sune_production` dùng website thật. Chúng cùng nhánh/compute Neon, nên chưa độc lập về hạ tầng hay backup. Role `sune_runtime` chỉ được cấp các quyền SQL cần thiết; tài khoản owner dùng migration, không đưa vào Worker. Audit được phép INSERT, không UPDATE/DELETE bằng runtime. Owner vẫn có thể sửa audit, vì vậy đây chưa phải hệ thống audit bất biến tuyệt đối. Trong Neon Console → SQL Editor, chọn database `sune_production` để xem bảng.

**Hyperdrive** giữ pool kết nối tới PostgreSQL. Backend mở kết nối trong từng request và đóng sau đó. Query cache bị tắt: nếu logout rồi cache vẫn trả phiên cũ, tài khoản có thể còn được coi là đăng nhập. Kết nối tới Neon dùng `verify-full` và CA công khai ISRG Root X1; chứng chỉ giúp xác minh máy chủ, không phải mật khẩu. TLS xác minh khác với chỉ mã hóa mà không kiểm tra chứng chỉ.

**Runtime và build time:** Node/Fastify vẫn chạy local. Cloudflare chạy Fetch adapter dùng chung route/domain; không mở server Node. Ajv và serializer được biên dịch lúc build (8 validator, 18 serializer), thay vì chạy sinh mã ở từng request. Workerd là runtime để kiểm thử sát Workers. Sáu ca workerd kiểm tra OAuth giả lập, cookie, CSRF, quyền tenant, workspace, đồng thời, logout và giới hạn request; 53 ca Node/PostgreSQL vẫn đạt. Bạn đã kiểm chứng consent thật, thấy tên Discord, đăng xuất và đăng nhập lại thành công trên website production ngày 2026-10-09. Đây là bằng chứng cho luồng đăng nhập hiện tại, chưa chứng minh các chức năng MCP tương lai.

**Redirect:** Workers không hỗ trợ fetch redirect:error. Backend dùng manual và từ chối mọi 3xx từ token/profile endpoint, nên không chuyển credential sang URL khác. Redirect của trình duyệt đến Discord vẫn được giữ nguyên. Callback lỗi trở về màn hình đăng nhập với mã lỗi cố định, không mang theo code/state.

**Frontend:** nút Discord mở đăng nhập thật; tên hồ sơ luôn được escape khi hiển thị. Session/CSRF chỉ giữ trong bộ nhớ trang, không ghi localStorage. Logout yêu cầu backend thu hồi phiên trước khi UI báo thành công. Dữ liệu Minecraft/MCP vẫn là minh họa; đăng nhập không tự cấp quyền thao tác host.

**Kiểm tra public:** health/readiness/providers trả 200, phiên chưa đăng nhập trả 401, OAuth start trả 302 với cookie bảo mật, callback lỗi trở về trang tài khoản, API preview trả 403, nhạc trả 206 cho byte range. Nội dung frontend đã publish khớp source. Chrome desktop/điện thoại và fixtures lỗi mạng/logout đã kiểm tra riêng. Server Python local không proxy backend nên nút đăng nhập báo chưa khả dụng ở bản preview; thử tài khoản thật trên website production.

**Vận hành:** giới hạn Cloudflare hiện tính gần đúng theo từng điểm mạng, không phải quota toàn cầu. Preview không có service binding production. Logs tự động của Worker và application được tắt để tránh lưu URL chứa OAuth code; cần bổ sung monitoring đã lọc dữ liệu, retention cho session hết hạn và thử phục hồi backup trong phần vận hành tiếp theo. Deploy dùng Wrangler; push Git không tự publish. Không cần Docker/VPS riêng cho kiến trúc này. Hướng dẫn và SQL xem dữ liệu: [PRODUCTION_DEPLOYMENT.md](docs/backend/PRODUCTION_DEPLOYMENT.md).

**Dependency và công cụ:** thư viện phụ thuộc có thể mang lỗi dù mã của mình không đổi. Kiểm tra cả dependency runtime lẫn công cụ build/test. Đợt này `npm audit` phát hiện cảnh báo qua `sharp` trong bộ công cụ Miniflare/Wrangler; đã cập nhật bản cố định Wrangler `4.149.0` và Miniflare `5.20261006.1-alpha`. Đây là dependency công cụ, không phải chức năng xử lý ảnh của backend Sune. [Advisory của sharp](https://github.com/advisories/GHSA-wq5f-xc86-pv6w). Sau cập nhật, audit báo 0 lỗ hổng đã biết và cả 6 kiểm thử workerd/PostgreSQL chạy lại đều đạt; điều này chỉ phản ánh tình huống kiểm thử và dữ liệu advisory tại thời điểm kiểm tra, không chứng minh phần mềm hoàn toàn an toàn. Lockfile giúp lần cài sau dùng đúng phiên bản đã kiểm thử; không dùng `audit fix --force` để đổi phiên bản lớn mà chưa kiểm chứng.

## 14. Quyền của AI Agent và cổng MCP — 2026-10-10

**Hai lần đăng nhập khác nhau:** Discord giúp Sune biết admin là ai. OAuth của MCP giúp biết AI client nào được admin cho phép đọc server nào. Cookie dashboard và Discord access token không trở thành token MCP; Agent phải xin quyền riêng cho đúng instance.

**Tech stack bổ sung:** `@modelcontextprotocol/server` 2.3.1 xử lý MCP Fetch/Streamable HTTP và legacy stateless; Zod 4.6.5 định nghĩa input tool chặt chẽ; Cloudflare `workers-oauth-provider` 1.2.3 xử lý OAuth/DCR/code/token và browser-bound consent. Client SDK 2.3.1 chỉ dùng kiểm thử. Dùng validator phù hợp Workers, không sinh mã từ schema client. Không bật lệnh Minecraft thô, shell hoặc write tools.

**PKCE:** Agent tạo chuỗi bí mật ngẫu nhiên, chỉ gửi hash S256 khi xin quyền. Khi đổi code nó phải trình chuỗi gốc. Người lấy được code vẫn thiếu chuỗi này. PKCE không thay thế consent, redirect validation hay kiểm tra membership.

**Resource binding:** Token chỉ dùng cho URL MCP của một instance. Trên mỗi request/tool call Sune kiểm tra database: grant, user, client, workspace, instance, binding version, thời hạn, role, trạng thái và policy. Token server A không dùng được ở server B. Thay binding host làm quyền cũ mất hiệu lực; token được mã hóa hợp lệ chưa đủ chứng minh quyền còn hiệu lực.

**KV và PostgreSQL:** Thư viện dùng Workers KV cho thông tin OAuth với props mã hóa. KV có thể cập nhật chậm giữa các điểm mạng. Sune bổ sung hash và row lock/transaction PostgreSQL để chặn dùng lại code, refresh và consent. Admin grant-revoke chặn request mới qua database ngay. Bảng guard không lưu token/code/consent handle nguyên bản. Access token sống 15 phút; grant/refresh tối đa 7 ngày. Refresh retry cùng token bị chặn; mất response có thể cần cấp quyền lại. Cleanup guard/phiên hết hạn và quota lạm dụng toàn cầu còn ở mốc vận hành.

**Consent an toàn:** Tên client DCR tự khai được escape và ghi rõ chưa xác minh. Form cần session CSRF, exact Origin và cookie ràng buộc browser; có CSP/no-frame/no-referrer/no-store. Discord login không tự đồng ý cho Agent. API grant list/revoke dùng revision, idempotency và audit; admin không cần biết bearer token để revoke.

**Bằng chứng:** 67 kiểm thử Node/PostgreSQL và 11 kiểm thử workerd/PostgreSQL đạt, gồm SDK, legacy transport, runtime SQL role hạn chế, replay đồng thời, cross-instance và thay role/policy/binding. npm audit báo 0 advisory đã biết lúc kiểm tra. Đây là kiểm thử phần mềm với dữ liệu adapter thử riêng, chưa phải Minecraft thật hoặc chứng nhận an toàn toàn hệ thống.

**Mã nguồn khác production:** Migrations 002/003 và gateway mới chưa deploy. Repo để `MCP_ENABLED=false`; cần KV binding thật và rollout được yêu cầu trước khi bật. Người dùng chọn Antigravity CLI 1.3.2 và Minecraft thử riêng trên Windows. Bước tiếp theo là connector outbound HTTPS với RCON private; không cần Docker. Xem [hợp đồng OAuth/MCP](docs/backend/AGENT_OAUTH_MCP.md).

## 15. Connector và Minecraft thật — 2026-10-10

**Stack:** connector là chương trình Node.js 24/TypeScript, chạy cạnh Minecraft; dùng TCP của Node cho RCON và `fetch` cho HTTPS. Không thêm thư viện chạy shell/SSH hoặc Docker. Workers nhận report, PostgreSQL lưu identity/binding và observation; MCP đọc bản đã lưu. Server thử là Minecraft Java 1.21.11 với JRE Java 21 riêng trong `.local`, không đổi Java hệ thống. Người dùng đã tự đọc EULA và lưu `eula=true` trước download/chạy.

**Outbound nghĩa là gì?** Connector chủ động gọi HTTPS tới Sune, giống ứng dụng máy bạn gọi một website. Vì vậy không cần mở RCON/MCP công khai cho Sune gọi vào host. RCON đọc `list` trên private/loopback; mật khẩu ở file riêng tại host. Bản thân RCON không mã hóa đường truyền: private address giúp hạn chế phạm vi, nhưng mạng private không tự trở thành TLS. Nếu vượt qua mạng không đáng tin, cần tunnel/private transport an toàn; không dùng RCON public. Panel chỉ có SFTP chưa chắc cho chạy thêm Node.

**Ba loại quyền:** cookie Discord/Sune là phiên admin; OAuth bearer là quyền của AI client trên một instance; machine credential là quyền connector gửi report cho một deployment. Không đổi qua lại ba loại này và không gửi token AI xuống Minecraft. Mã enroll giống vé dùng một lần do admin cấp: sống 10 phút, claim chỉ một lần trong transaction. Machine credential sống 7 ngày, chỉ trả nguyên bản lúc claim; database lưu hash. Mã enroll cần retry còn được mã hóa riêng, ciphertext bị xóa sau consume.

**Hash khác encryption:** hash dùng so sánh credential mà không phải lưu bản gốc có thể đọc lại. Encryption giúp trả lại mã enrollment ngắn hạn cho đúng admin khi retry. Cả hai vẫn cần quyền database và quản lý key. Credential ngẫu nhiên 256 bit khó đoán, nhưng ai đọc được file settings vẫn có thể dùng nó; không đưa vào Git/chat/frontend. Trên Windows, mode `0600` của Node không thay thế ACL. Thư mục thử đã có ACL riêng; triển khai connector khác phải bảo vệ file/directory tương ứng.

**Chống replay:** mỗi report có sequence tăng, lưu bền trước khi gửi. Ví dụ 7 thành công, 8 mất response, lần tiếp theo dùng 9; không phải gửi lại 8. Database khóa đúng connector khi kiểm tra/cập nhật. Timestamp thành công không được lùi sau lỗi kết nối. Giới hạn payload, packet và timeout giúp một host lỗi không giữ tài nguyên vô hạn. Lock file ngăn chạy hai connector trên cùng settings; crash có thể để lại lock nên cần xác minh process trước khi dọn.

**Dữ liệu và bằng chứng:** command cố định `list` cho count và tên, không cho TPS/RAM/console history. Zero players là dữ liệu thật khi count bằng 0, còn thiếu danh sách thì `players:null`/unsupported. Lỗi RCON giữ sample cũ và báo stale/unreachable, không kết luận server offline. Binding version ngăn observation host cũ xuất hiện fresh sau khi đổi host. Deployment UUID chứng minh một cài đặt connector đã được enroll bằng credential; chưa phải attestation mật mã của thế giới Minecraft. Chủ credential có thể báo sai; Sune phải giữ đúng tenant và không mở rộng quyền từ một report.

**Bằng chứng kiểm thử:** 72 Node/PostgreSQL và 13 workerd/PostgreSQL ca đạt. Server Minecraft thật có 0 người chơi; binary connector enroll, đọc RCON, upload vào workerd, rồi OAuth/MCP trả status/players cùng nguồn. Revoke chặn cả upload và MCP. Server thử được dừng bằng stdin của đúng process đã tạo; config/world được giữ trong `.local`. Test dùng HTTP loopback để nối workerd, nên không chứng minh TLS cloud hoặc Antigravity CLI consent thật. Chưa có người join để kiểm thử tải.

**Giới hạn tiếp theo:** migrations 002–004/gateway/connector chưa deploy; dashboard Minecraft còn mẫu. Cần nối UI, thử Antigravity CLI OAuth và triển khai được yêu cầu. Credential renewal/rotation, retention, restore/monitoring và typed operations/approval vẫn ở các mốc sau; billing tiếp tục hoãn. Hướng dẫn tái hiện và wire schema: [CONNECTOR_PROTOCOL.md](docs/backend/CONNECTOR_PROTOCOL.md).

## 16. Nối frontend vào backend và phân phối connector — 2026-10-10

**Stack frontend giữ lại:** HTML/CSS/JavaScript thuần và hệ thống giao diện hiện có; không chuyển framework hoặc thay artwork/nhạc. Source mới dùng `fetch`, session helper và cache workspace riêng cho API. Mẫu tương tác còn ở mode `?demo=1`; khi API lỗi không lấy TPS/player/log mẫu để thay. Source đã nối, nhưng website public vẫn ở bản trước cho tới rollout đồng bộ.

**Race condition:** bạn chọn server B khi request A chưa trả. Nếu chỉ nhận response nào đến cuối, dữ liệu A có thể xuất hiện dưới tên B. UI bỏ dữ liệu cũ khi đổi lựa chọn, abort request và kiểm tra generation/scope trước khi cập nhật. Backend vẫn phải kiểm tra workspace/server ở mọi request; UI guard chỉ bảo vệ trải nghiệm, không tạo quyền truy cập. Sau logout/401, cache/profile/mã enrollment bị xóa, response trễ không được phục hồi chúng.

**Browser không phải nơi giữ credential host:** cookie là HttpOnly; CSRF ở closure memory, không localStorage. Mã enrollment admin cần xem nên có trong memory tạm của màn hình, sống ngắn hạn và bị bỏ khi rời trang. Nó khác RCON password hoặc OAuth bearer dài hạn. HttpOnly không giải quyết mọi XSS: mã độc trong trang vẫn có thể gọi API với cookie. Vì vậy tên client/server/player phải escape, không chèn HTML được cung cấp từ bên ngoài.

**Retry có ý nghĩa:** request tạo draft có thể thành công ở server dù browser mất response. Client giữ cùng Idempotency-Key khi retry ý định đó. Sau khi đã nhận kết quả, hành động mới tạo key mới; không dùng key cũ để tạo lại một instance đã revoke. Revision/If-Match giúp tránh ghi đè thay đổi đồng thời. Nút disabled/confirmation là UX; quyền thật nằm ở backend/database.

**Artifact khác source:** esbuild 0.28.1 đóng gói connector thành `sune-connector.mjs` 8,343 bytes, chỉ dùng Node built-ins. Khách hàng có Node 24 không phải cài toàn bộ Fastify/PostgreSQL hay Docker. Build có root cố định; SHA256 giúp nhận diện đúng file đã kiểm thử, không thay thế sự tin cậy vào nguồn tải. File phân phối đã được chạy với Minecraft thật, không chỉ `node --check`. Không nhúng credential vào artifact; chương trình đọc settings riêng tại host.

**RCON là quyền mạnh:** giới hạn `list` trong code Sune không biến mật khẩu RCON thành credential chỉ đọc của Minecraft. Người có mật khẩu có thể có quyền console rộng. Giữ RCON private/loopback, bảo vệ settings/ACL và đổi password khi cần. Connector credential trên Sune chỉ có quyền report; nó không được dùng để đăng nhập Discord hoặc gọi MCP.

**Packaging và deploy:** gateway biết route OAuth chưa đủ; Pages `_routes.json` còn phải chuyển discovery/authorize/token tới Worker. Đã sửa manifest và kiểm tra artifact/routes trong gói 137 files. Git push không publish. Worker bundle gần 4 MiB raw/716 KiB gzip; [Cloudflare đã chuyển giới hạn lên 64 MiB uncompressed](https://developers.cloudflare.com/changelog/post/2026-09-04-increased-worker-size-limit/). Kích thước vừa giới hạn không chứng minh CPU/startup, quota KV hay tải production đã đạt; phải đo khi rollout/vận hành, không tự đổi sang gói trả phí.

**Bằng chứng hiện tại:** 56 layout cases Chrome và luồng UI với API giả lập đạt; kiểm thử backend/Minecraft thật là bằng chứng riêng. Đã kiểm tra null/zero/stale, cross-selection, viewer, empty workspace, unavailable, mất response/phiên, revoke và clipboard lỗi; desktop/mobile ảnh đại diện đã xem. Chưa có Antigravity CLI consent/call thật, cloud deployment mới, player join/tải lớn hoặc Safari/Firefox. Xem [LIVE_WORKSPACE.md](docs/backend/LIVE_WORKSPACE.md). Typed writes/approvals, renewal/rotation và vận hành còn ở mốc 5–6; billing hoãn.

## 17. Deploy bản MCP chỉ đọc — 2026-10-10

Các mục trước ghi lại trạng thái từng mốc. Sau khi bạn yêu cầu triển khai, migrations 001–004, Worker và Pages đã lên production. Dashboard mặc định gọi API; dữ liệu mẫu chỉ còn khi chủ động chọn demo. Artifact connector public đã enroll và gửi dữ liệu Minecraft thật qua HTTPS; bạn đã xác nhận instance ready. Sau bản sửa OAuth, bạn đã xác nhận Antigravity CLI đăng nhập/đọc thật, thu hồi grant chặn yêu cầu mới và dashboard vẫn có dữ liệu mới khớp. Luồng chính một host đã đạt; multi-host/tải/vận hành còn ở các mốc sau.

**Deploy khác Git push:** commit/push lưu và chia sẻ mã nguồn. Với cấu hình hiện tại, Wrangler mới đưa mã lên Cloudflare. Worker và Pages là hai bản phát hành riêng: API phải sẵn sàng trước khi frontend gọi route mới. Database cần migrations có checksum, áp dụng đúng thứ tự. Không sửa migration đã chạy hoặc xóa database để sửa một lỗi giao diện/OAuth.

**Nơi dữ liệu sống:** Neon quản lý PostgreSQL `sune_production`; Hyperdrive giúp Worker dùng các kết nối đến đó. Vào Neon Console → SQL Editor → chọn đúng database để xem bảng. Worker dùng role hạn chế `sune_runtime`, không credential owner. KV riêng chứa thông tin OAuth của AI client; database giữ quyền hiện hành và replay guards. Discord session, Agent grant và connector credential vẫn là ba quyền khác nhau.

**Backup phải thử khôi phục:** trước migration, snapshot foundation được lưu trong thư mục có ACL riêng, rồi đọc lại file và khôi phục vào PostgreSQL tạm trên loopback. So sánh 16 bảng/6 dòng đã thành công. Điều này chứng minh dữ liệu ứng dụng foundation trong snapshot có thể phục hồi; chưa thay thế kế hoạch backup liên tục/offsite hoặc toàn bộ cấu hình Neon. Script này từ chối database đã có migrations sau 001. Không khôi phục snapshot cũ đè lên production để rollback code vì sẽ mất dữ liệu mới.

**Máy test và cloud:** Minecraft thử chạy trên Windows với RCON loopback, connector gửi ra HTTPS; Sune không cần mở RCON ra Internet. Kết thúc chương trình thử thì dữ liệu phải thành stale/unavailable, không tiếp tục giả trạng thái fresh. Quyền host PikaMC chưa được xác minh không ảnh hưởng luồng này. Docker chưa cần cho runtime đang dùng. Thu phí và lệnh quản trị chưa được bật.

## 18. Vì sao OAuth thật gặp lỗi CSRF — 2026-10-10

**CSRF là gì?** Một website khác có thể dụ trình duyệt gửi yêu cầu trong khi cookie đăng nhập của bạn còn tồn tại. Sune kiểm tra `Origin` — nguồn trang gửi yêu cầu — và một token gắn với session để ngăn việc đồng ý quyền ngoài ý muốn. PKCE bảo vệ bước đổi code của Agent; nó không thay thế bảo vệ form đồng ý của admin.

**Lỗi lần này:** trang cấp quyền dùng `Referrer-Policy: no-referrer`. Với form HTML, trình duyệt có thể gửi `Origin: null` theo [Fetch Standard](https://fetch.spec.whatwg.org/), dù trang là Sune. Backend đòi đúng origin nên trả `csrf_rejected`. Kiểm thử cũ tự điền header Origin đã bỏ sót hành vi thật này; Chrome đã tái hiện lỗi.

**Cách sửa:** riêng HTML consent dùng `same-origin`, giữ Origin khi form gửi về Sune và không gửi Referer sang client bên ngoài. Redirect/token/lỗi vẫn `no-referrer`. Không chấp nhận Origin null, không bỏ CSRF token và không tự đồng ý cho Agent. CSP còn giới hạn nơi form được đi tới: Chrome kiểm tra cả redirect, nên cho phép thêm origin của callback đã được OAuth xác minh. Các URL khác vẫn không được tự do dùng làm callback. Xem [CSP Standard](https://www.w3.org/TR/CSP/).

**Kiểm chứng:** Chrome tự bấm form, tự tạo Origin, nhận code tại HTTP loopback thật, rồi client thử đổi code bằng PKCE và đọc MCP. Không chèn Origin bằng tay để làm bài kiểm thử qua. Bộ cuối đạt 13 ca workerd/PostgreSQL; yêu cầu thiếu/null/nguồn lạ hoặc token sai vẫn bị từ chối. Sau deploy bản sửa, bạn đã xác nhận chính Antigravity CLI Authenticate và đọc trạng thái/0 người chơi thành công. Đây là bằng chứng từ client thật, tách riêng với bài test tự động; không thu thập cookie/token/code của bạn.

## 19. Luồng đọc thật và ý nghĩa thu hồi quyền — 2026-10-10

Luồng đã xác nhận: Minecraft thử → RCON private → connector → HTTPS Sune → observations trong PostgreSQL → MCP → Antigravity đã được admin cấp quyền. Đăng nhập Discord xác định admin, OAuth MCP cấp quyền cho Agent; Sune không đưa mật khẩu RCON cho Agent. Kết quả 0 người chơi là một kết quả hợp lệ của server thử, không chứng minh tải nhiều người hoặc hoạt động trên mọi host.

**Đăng nhập thành công chưa kiểm chứng thu hồi:** access token có thể còn thời hạn, nhưng admin phải có cách chặn các request mới ngay. Sune kiểm tra grant và membership trong PostgreSQL trên mỗi request/tool call, thay vì chỉ chờ token hết hạn. Kiểm thử phần mềm đã xác nhận; bạn cũng đã thu hồi Agent grant và xác nhận request Antigravity mới bị chặn/yêu cầu Authenticate lại. Dashboard sau đó vẫn cho bạn xem đúng server/0 người chơi/dữ liệu mới, phù hợp với hai loại quyền độc lập.

**Thu hồi Agent khác thu hồi connector:** Agent mất quyền đọc, trong khi connector vẫn có thể gửi dữ liệu cho dashboard. Thu hồi connector chặn machine credential của host và khiến grant liên quan mất hiệu lực theo binding/state. Thu hồi không xóa dữ liệu đã trả cho Agent và không hủy ngược một response đang trên đường về. Để kiểm tra, cần request/tool call mới, tránh dùng câu trả lời đã lưu trong hội thoại.

## 20. Gia hạn credential, luồng phục hồi và kiến trúc vận hành — 2026-10-10

Phần này đã được xây trong source với migration 005; **chưa triển khai production**. Website public hiện vẫn ở bản MCP chỉ đọc với migrations 001–004. Git commit/push không tự cập nhật Worker, Pages hoặc Neon. Hợp đồng và cách tái hiện ở [CONNECTOR_ROTATION.md](docs/backend/CONNECTOR_ROTATION.md).

**Tech stack tiếp tục dùng:** TypeScript để kiểm tra kiểu khi build; Node.js 24 chạy connector tại host và có API mạng/file; esbuild đóng gói thành một file `.mjs` chỉ import Node built-ins; Cloudflare Workers xử lý API ngắn; Hyperdrive nối Worker với Neon PostgreSQL. Fastify vẫn là runtime local và nguồn schema chung cho Worker. Không cần Docker, queue hoặc máy backend mới cho bước đổi credential này. Docker có thể hữu ích cho đóng gói vận hành sau, nhưng không phải điều kiện để Node chạy cạnh Minecraft.

**Vì sao kiến trúc này:** host chủ động gửi HTTPS ra Sune nên không phải công khai RCON hoặc cấp SSH cho web. Worker không giữ tiến trình lâu dài; mọi Worker instance kiểm tra cùng credential/binding trong PostgreSQL. Giao dịch database đảm bảo đổi hash, expiry và nhật ký cùng thành công hoặc cùng thất bại. Đây là công việc ngắn, không có bước chạy lệnh Minecraft, nên row lock/giao dịch đủ để serialize một connector. Queue/outbox sẽ phù hợp cho các tác vụ quản trị ở bước sau, khi có thời gian chờ và kết quả thực thi cần theo dõi.

```mermaid
sequenceDiagram
  participant C as Connector tại host
  participant F as Settings riêng trên host
  participant W as Sune Worker
  participant D as PostgreSQL
  C->>F: Lưu credential mới và rotationId đang chờ
  C->>W: HTTPS POST rotation, bearer cũ
  W->>D: Khóa binding/connector, kiểm tra thời hạn
  W->>D: Transaction: hash mới, generation, expiry, receipt, machine event
  D-->>W: Commit
  W-->>C: Metadata, không trả secret mới
  C->>F: Dùng credential mới, xóa trạng thái chờ
  Note over C,W: Nếu mất phản hồi hoặc restart
  C->>W: GET identity bằng credential mới đã lưu
  W->>D: Kiểm tra credential/binding hiện hành
  W-->>C: Metadata hợp lệ hoặc từ chối
```

**Credential là gì?** Nó là bằng chứng cho một connector được enroll; người cầm nó có thể báo dữ liệu cho connection đó. Nó khác cookie Discord của admin và token OAuth của Agent. Connector tạo credential mới từ 32 byte ngẫu nhiên. Database chỉ giữ hash SHA256 để so sánh, không có plaintext có thể lấy lại. Credential mới vẫn phải được lưu riêng tại host để gửi trong Authorization header. Hash không bảo vệ được file settings bị đọc trộm; HTTPS, ACL và quyền tài khoản host vẫn cần thiết.

**Gia hạn khác mở rộng quyền:** mỗi lần đổi tạo generation mới và hạn 7 ngày; tự đổi khi còn không quá 24 giờ. Workspace, deployment, binding version và quyền Agent không đổi. Sequence báo cáo vẫn tăng qua các thế hệ credential. Bearer cũ mất quyền report ngay khi commit, nên không tồn tại khoảng cùng hai token được phép gửi dữ liệu. Nếu host đã hết hạn hoặc bị revoke, không tự gia hạn/tái enroll để vượt quyết định của admin.

**Mất response không có nghĩa chưa thành công:** server có thể đã commit rồi mạng ngắt. Connector lưu ý định/secret mới trước khi gọi để có thể kiểm tra nó sau restart. Database giữ một receipt cho mỗi connector: bearer cũ được thử lại đúng ý định trong 10 phút và chỉ nhận metadata cũ, không kéo dài hạn. Nếu receipt đã hết thời hạn nhưng credential mới còn hợp lệ, GET identity vẫn xác minh được kết quả. Hai ý định khác nhau cùng dùng credential cũ chỉ có một ý định thành công. Nếu lỗi ghi machine event, transaction rollback cả thay đổi credential.

**Nhật ký phải ghi đúng chủ thể:** đổi credential là hành động của machine, không tự gán cho admin đã enroll. `connector_credential_events` ghi connector, generation, expiry và thời điểm; không ghi token/password/request body. Runtime được INSERT nhưng không UPDATE/DELETE nhật ký. Do cần đổi hash, role `sune_runtime` được bổ sung quyền UPDATE đúng cột credential; nó vẫn không sửa connector tenant/deployment/state, audit người dùng hoặc tạo bảng. Giảm quyền SQL giúp hạn chế thiệt hại nếu code có lỗi, dù không thay thế kiểm tra quyền trong API.

**Đồng hồ và giao dịch:** PostgreSQL `now()` giữ thời điểm bắt đầu giao dịch, còn `clock_timestamp()` đọc thời gian hiện tại. Nếu chờ khóa lâu, dùng now() có thể kiểm tra bằng thời gian cũ; dùng đồng hồ Worker lại có thể lệch database. Vì vậy kiểm tra expiry sau khi lấy khóa dùng clock_timestamp() của PostgreSQL. Bài test đã phát hiện lỗi ranh giới hết hạn giữa Windows/Node và database. Máy host vẫn nên có giờ đúng vì dùng giờ đó để quyết định khi nào renew và ghi observation. Xem [tài liệu PostgreSQL về thời gian](https://www.postgresql.org/docs/18/functions-datetime.html#FUNCTIONS-DATETIME-CURRENT).

**Backoff/jitter giúp gì?** Mạng lỗi mà mọi connector gọi lại liên tục sẽ gây thêm tải lúc Sune đang phục hồi. Khi timeout, 429 hoặc 5xx, thời gian chờ tăng và thêm độ ngẫu nhiên, tối đa 120 giây. 401/403/409 và lỗi schema dừng để operator xử lý; không thử mãi một credential bị thu hồi. Không thay dữ liệu mất kết nối bằng mẫu. Mỗi báo cáo mới lấy sample và sequence mới; trạng thái cũ vẫn stale/unavailable theo hợp đồng.

**File và process crash:** ghi file tạm cùng thư mục → sync dữ liệu → rename giúp tránh settings bị ghi dở. [Node FileHandle.sync](https://nodejs.org/docs/latest-v24.x/api/fs.html#filehandlesync) đồng bộ dữ liệu file, nhưng không cam kết mọi filesystem/phần cứng chịu được mất điện. Lock file ngăn hai process dùng cùng settings; đường dẫn được canonicalize. `--recover-lock` chỉ xóa lock có PID đã chết, từ chối PID đang chạy/không xác minh được. Lock recovery cũng được serialize để hai process cứu hộ không xóa lock mới của nhau. Mode 0600 không thay thế Windows ACL; temp file sau crash cũng có thể chứa secret. Lock này không ngăn người sao chép settings chạy trên máy khác.

**Rotation không chữa được host bị xâm nhập:** người đã lấy credential hiện hành có thể tự renew trước khi hết hạn. Khi nghi lộ, admin phải revoke connection, bảo vệ host/đổi RCON password rồi enroll một draft mới. Hết hạn quá 7 ngày cũng cần enroll lại; không có grace period để sống lại credential cũ. Initial enrollment vẫn trả credential một lần: nếu mất response trước khi lưu, cần draft/code mới. Luồng phục hồi mới xử lý đổi credential, không giải quyết mọi lỗi enrollment.

**Phần còn lại:** typed operations/approval, dispatch/outbox và kết quả unknown khi mất liên lạc; global technical quotas, retention, monitoring đã lọc dữ liệu, backup/restore đầy đủ và nhiều host thật. Thu phí vẫn ngoài phạm vi. Triển khai migration 005/Worker/artifact mới chỉ khi có yêu cầu rollout tương ứng.

**Bằng chứng phần mới:** 80/80 kiểm thử Node/PostgreSQL đạt; 13 ca workerd đạt, gồm Chrome consent thật với session thử. Ca Minecraft thật chạy riêng với file standalone mới 16,693 bytes: enroll, đọc list, upload, OAuth/MCP, đổi credential, Agent tiếp tục đọc bằng token cũ và revoke chặn cả machine/Agent. Một bài test SIGKILL đúng process connector ngay sau database commit, rồi phục hồi secret đã lưu và lock của PID chết sau khi receipt hết hạn; không in token/password. Minecraft vẫn có 0 người chơi, được dừng sau test. Package Pages 137 files không chứa settings/database files; không publish hoặc sửa database production. Chưa chứng minh cloud rotation, multi-host, tải hoặc khả năng chịu mất điện. Một fixture freshness được đặt bằng API clock lùi 1 giây để tránh test lệch đồng hồ; quy tắc freshness production giữ nguyên.

## 21. Thao tác quản trị có phê duyệt, dataflow và hàng đợi bền vững — 2026-10-12

**Phê duyệt nghĩa là gì?** Agent có thể nói “hãy gửi thông báo này tới mọi người” hoặc “lưu world”. Sune tạo một **đề nghị** có ID, máy chủ và nội dung rõ ràng. Đề nghị chưa chạy. Admin mở mục Quyền trên web, đọc đúng nội dung và quyết định duyệt hoặc từ chối. Chỉ yêu cầu đã duyệt và vẫn đủ quyền mới được connector nhận để chạy. Agent không có công cụ tự duyệt và token của Agent không thay thế cookie/CSRF của admin. Admin cấp quyền Agent và người duyệt có thể là cùng một người; đây chưa phải quy trình bắt buộc hai người độc lập.

**Ba lớp cho phép khác nhau:** chủ host bật `allowApprovedWrites: true` trong settings riêng; admin đặt chính sách gửi thông báo/lưu world là `approval`; người dùng đồng ý thêm OAuth `mcp:write` cho client. Mặc định host không bật ghi, chính sách chặn ghi và grant cũ chỉ đọc. Consent OAuth cho phép Agent **đề nghị**, còn phê duyệt trên web quyết định **từng yêu cầu**. Có thêm quyền ghi không tự duyệt mọi yêu cầu về sau. Client hỗ trợ có thể xin thêm scope sau HTTP 403 `insufficient_scope`; cơ chế này theo [MCP authorization](https://github.com/modelcontextprotocol/modelcontextprotocol/blob/main/docs/specification/2025-11-25/basic/authorization.mdx). Tương thích bước xin quyền ghi với Antigravity thật cần kiểm chứng sau rollout.

**Tech stack và lý do:** giữ TypeScript, Fastify/schema chung, Cloudflare Workers, Neon PostgreSQL qua Hyperdrive, và connector Node.js 24/esbuild. Không cần thuê máy backend mới, Docker, Redis hay dịch vụ hàng đợi mới cho mốc này. Worker nhận request ngắn; Node tại host giữ tiến trình chạy lâu và chủ động gọi HTTPS ra ngoài. RCON vẫn ở mạng private của host, mật khẩu không đi lên Sune hay Agent. Database quản lý state và hàng đợi SQL vì ta đã dùng nó để kiểm tra quyền. Ưu điểm là ít dịch vụ phải vận hành và trạng thái có thể giao dịch cùng nhau; nhược điểm là độ trễ poll khoảng 10 giây và thêm tải/khóa trên database. Khi có nhiều host/tác vụ cần đánh giá queue, scheduler, retention và monitoring phù hợp.

```mermaid
flowchart LR
  A[Agent có OAuth scope ghi] -->|Đề nghị có requestId| W[Worker kiểm tra quyền]
  W -->|pending + sự kiện| D[(PostgreSQL)]
  H[Admin xem nội dung trên Sune] -->|Duyệt đúng hash / revision| W
  W -->|Transaction: approval + outbox| D
  C[Connector tại host] -->|HTTPS poll / xin start| W
  W -->|Kiểm tra lại; cấp permit một lần| C
  C -->|Lưu journal trước khi chạy| F[Settings riêng đã sync]
  C -->|Lệnh cố định qua RCON private| M[Minecraft]
  M -->|Acknowledgement / mất kết nối| C
  C -->|Receipt có trạng thái; không gửi secret| W
  W -->|Kết quả + sự kiện| D
  D -->|get_operation / dashboard| A
```

**Transactional outbox là gì?** Trong một giao dịch PostgreSQL, Sune lưu quyết định duyệt và một dòng “cần chuyển việc này tới connector”. Hoặc cả hai cùng commit, hoặc cả hai cùng rollback. Nếu web bị tắt sau khi admin duyệt, dòng việc vẫn nằm trong database để host lấy sau. Ta không dựa vào một biến JavaScript trong bộ nhớ Worker; request tiếp theo có thể chạy ở máy Worker khác. Xem [PostgreSQL transactions](https://www.postgresql.org/docs/18/tutorial-transactions.html).

**Ràng buộc phê duyệt:** hash SHA256 của job gắn operation ID, connector/connection/deployment/server, tool, arguments, binding và phiên bản policy. Requester/grant/client được lưu bất biến trong cùng operation. Admin gửi hash của nội dung đã xem và If-Match của revision. Chỉnh policy, thu hồi grant, mất vai trò admin, thay server binding, instance bị suspend hoặc host không còn dữ liệu mới đều có thể chặn job trước permit. Điều này giảm lỗi **TOCTOU**: trạng thái lúc đề nghị không chắc còn đúng lúc thực thi. Không coi tên client tự đăng ký là chứng nhận một ứng dụng đáng tin.

**Idempotency khác exactly-once:** Agent giữ cùng `requestId` khi thử lại đúng đề nghị; backend trả cùng operation. Hai lần duyệt cùng key chỉ tạo một outbox. Start chỉ cấp `execute:true` cho lần commit đầu tiên; retry không cấp permit thứ hai. Nhưng PostgreSQL và Minecraft không chia sẻ transaction. Mạng có thể ngắt sau khi Minecraft đã chạy lệnh, nên không thể hứa “luôn thực thi đúng một lần”. Sune ưu tiên không lặp một tác động chưa biết, kể cả đôi khi phải bỏ lỡ thao tác và báo chưa xác định.

**Journal và receipt để làm gì?** Connector lưu job/executionId/phase `intent` trước khi xin start, lưu `executing` trước khi gửi RCON và lưu kết quả `receipt` trước khi báo Sune. File được sync và rename như cơ chế đổi credential. Sau restart: một receipt đã lưu chỉ được gửi lại; một phase executing hoặc response start bị mất tạo kết quả `unknown`, không gửi lại lệnh. Mỗi settings giữ một tác vụ đang phục hồi; PostgreSQL lưu lịch sử lâu hơn. Xóa/sao chép settings phá bằng chứng local; mode 0600 không thay Windows ACL và không cam kết chịu mọi sự cố mất điện.

**Các trạng thái có ý nghĩa thật:** `pending` chờ người duyệt; `approved` đã duyệt nhưng chưa chạy; `executing` đã cấp permit; `succeeded` có receipt nhận diện acknowledgement; `failed` có bằng chứng lệnh chưa gửi hoặc bị từ chối; `unknown` có thể đã chạy nhưng chưa đủ bằng chứng. Ví dụ thấy unknown sau gửi thông báo thì kiểm tra Minecraft trước khi đề nghị thông báo lại. Không biến timeout thành success hay tự retry. Proposal hết hạn sau 10 phút tính từ lúc tạo; thiếu receipt sau 30 giây được reconcile khi có poll/read. Không có cron đảm bảo database đổi state đúng giây thứ 30 khi chẳng ai gọi API.

**Hạn mức kỹ thuật khác thu phí:** tối đa 12 đề nghị mới/phút cho một grant và 32 đề nghị còn hạn hoặc đang thực thi trong workspace, nhằm tránh tích tụ quá nhiều việc. Đề nghị pending/approved đã hết hạn không còn chiếm chỗ, kể cả chưa ai mở lịch sử để cập nhật state. Các job executing cần receipt hoặc poll/read để giải quyết timeout. Một kiểm thử tạo 32 đề nghị hết hạn rồi chứng minh vẫn tạo được đề nghị mới, trong khi giới hạn 12/phút vẫn hoạt động. Đây chưa thay thế kiểm soát lạm dụng và hạn mức toàn hệ thống.

**Giới hạn thu hồi:** nếu thu hồi commit trước start permit thì dispatch bị chặn. Nếu permit đã cấp và lệnh đang chạy, thu hồi không thể quay ngược tác động trong Minecraft. Connector còn kiểm tra identity, hash, loại lệnh, quyền ghi local và deadline ngắn trước khi gửi. Đây là giới hạn thực tế của hệ thống phân tán, không phải bảo đảm thu hồi liên tục bên trong game.

**Giảm rủi ro command injection:** chỉ tạo `say <text>`, tối đa 300 ký tự và cấm ký tự điều khiển/ngắt dòng; hoặc `save-all flush` cố định. Agent chỉ chọn đích broadcast; không cung cấp biểu thức chọn đích khác. Minecraft vẫn xử lý text theo ngữ nghĩa lệnh `say`. Không có shell, raw RCON, click event JSON, restart/stop hay xóa tệp. Gửi broadcast được xác nhận chỉ nghĩa là server chấp nhận command, chưa chứng minh từng người chơi nhận tin. Save world không phải bản backup độc lập. Reply/plugin/ngôn ngữ chưa nhận diện giữ unknown. Mật khẩu RCON và raw reply không xuất hiện trong operation events.

**Bài học từ kiểm thử Minecraft thật:** TCP chuyển một luồng byte; một lần gửi của client không nhất thiết là một gói đọc riêng của server. Ghép lệnh ghi và lệnh `list` kết thúc trong cùng lần gửi đã làm luồng RCON thật mất acknowledgement kết thúc. Connector nay đợi response đầu rồi mới gửi `list`. Lệnh save có thể nối hai thông báo tiếng Anh mà không có xuống dòng; `say` có thể trả response RCON rỗng. Ta nhận diện đúng các trường hợp đã kiểm chứng, kiểm tra response `list` hợp lệ và vẫn giữ unknown cho trường hợp khác. Mock phải mô phỏng cả hạn chế đọc từng request, không chỉ đường đi thuận lợi. Đây cũng là lý do test phần mềm không thay thế kiểm thử giao thức với ứng dụng thật.

**Least privilege và nhật ký:** role runtime chỉ sửa các cột quyết định/state/result, không sửa payload, người yêu cầu, tenant/binding hoặc scopes của grant; nhật ký chỉ SELECT/INSERT. Ghi riêng người/client đề nghị, người duyệt và connector báo kết quả. Tuy vậy, credential host bị đánh cắp có thể dùng để giả báo dữ liệu/receipt trong phạm vi host đó: HTTPS không chứng minh việc thực thi bằng mật mã. Chủ host vẫn phải bảo vệ tài khoản/file và thu hồi kết nối khi nghi bị xâm nhập.

**Trạng thái triển khai:** phần mới là source với migration 006; 005/006 đều chưa lên production. Hợp đồng API, state machine, dataflow và giới hạn chi tiết ở [APPROVED_OPERATIONS.md](docs/backend/APPROVED_OPERATIONS.md). Git push không tự deploy. Không có thu phí trong phần này. Vận hành tiếp theo cần retention, backup/restore toàn schema, monitoring, hạn mức toàn hệ thống và ít nhất hai host độc lập; rollout cần yêu cầu riêng.

**Bằng chứng kiểm chứng:** 92/92 bài kiểm thử Node/PostgreSQL đạt, gồm scope/role/CSRF, cô lập workspace, quyết định đồng thời, thay đổi quyền trước dispatch, receipt gửi lại và SIGKILL connector sau khi gửi RCON mà không lặp lệnh. Một lần khởi tạo PostgreSQL native bị reset kết nối trong lượt chạy song song; chạy lại toàn bộ tuần tự đạt 92 bài, không còn lỗi. Bundle workerd đạt 13 bài, gồm consent OAuth bằng Chrome; ca Minecraft thật được bật riêng và đạt cả gửi thông báo/lưu world với artifact standalone 26,301 bytes. Java thử đã được dừng. Chrome UI dùng API giả lập đạt 1 bài: escape nội dung, xác nhận trước POST, đúng hash/revision, chặn phê duyệt từ màn hình cũ, đổi policy, chuyển mục Logs và không tràn ngang ở 390×844/1365×900. Worker dry run đạt; gói Pages có 137 files, không chứa `.env`, settings hoặc database. Không publish, không dùng credential PikaMC và không thay đổi CSDL production. Consent quyền ghi với Antigravity thật, cloud dispatch, nhiều host, tải và khả năng chịu mất điện còn cần kiểm chứng riêng.

## 22. Vận hành: backup, restore, retention và monitoring — 2026-10-12

**Tiến độ có nghĩa gì?** Dự án khoảng 75% trước đợt này và khoảng 85% sau khi công cụ vận hành được kiểm chứng, tính theo private beta đã thống nhất, không gồm thu phí. Đây là ước lượng theo các mốc, không tính số dòng code. [Bảng trọng số và phạm vi](docs/backend/PROGRESS.md) giải thích mẫu số 100%; production vẫn chỉ đọc. Phần còn lại gồm rollout, quyền ghi CLI thật, nhiều host/tải, hạn mức toàn hệ thống và vận hành/khôi phục thực tế.

**Tech stack phần mới:** vẫn Node.js 24/TypeScript + thư viện `pg` đã có; dùng PostgreSQL transactions/cursors/catalog và Node `crypto`/filesystem. Không thêm SDK backup, Redis, Docker, dịch vụ trả phí hoặc server riêng. CLI là công cụ cho người vận hành; Workers vẫn phục vụ API/MCP. Lý do tách CLI là backup/restore cần đọc dữ liệu nhạy cảm, DDL và xử lý dài hơn request web: không nên đưa quyền đó vào token Agent hoặc Worker runtime. Nhược điểm là hiện cần người chạy thủ công, máy đủ RAM/dung lượng và PostgreSQL local cùng major version; chưa có lịch/cảnh báo hay kho backup cloud tự động.

```mermaid
flowchart LR
  O[Người vận hành] --> C[CLI riêng và credential riêng]
  C -->|TLS đã xác minh| N[(Neon: bảng Sune)]
  N --> R[Snapshot nhất quán trong bộ nhớ]
  K[Khóa bí mật lưu riêng] --> E[Mã hóa AES-256-GCM]
  R --> E
  E --> F[File backup mã hóa]
  F --> D[Xác thực và giải mã]
  D --> P[(PostgreSQL thử riêng)]
  P --> V[So schema và từng row]
  V --> Q[Thu hồi credential; chặn phát lại job]
  Q --> B[Bằng chứng diễn tập; dừng database do CLI tạo]
  C --> M[Dry-run/apply retention và số liệu tổng hợp]
```

**Backup đầy đủ là đầy đủ cái gì?** Công cụ mới bao phủ toàn bộ bảng ứng dụng Sune trong schema public: source hiện có 28 bảng/7 migrations, production cũ có 23 bảng/4 migrations. Nó từ chối schema lạ thay vì bỏ qua. Chưa bao gồm OAuth KV của Cloudflare, Worker secrets/bindings, tài khoản database, file settings/RCON password của connector hoặc world Minecraft. Các thứ đó cần kế hoạch khôi phục riêng. `save-all flush` chỉ lưu world vào đĩa, không tạo một bản backup độc lập. Backup nền cũ chỉ phục hồi được migration 001; nay có công cụ mới, vẫn giữ bằng chứng cũ.

**Snapshot nhất quán:** hãy hình dung một thông tin được chuyển giữa hai bảng trong lúc backup. Đọc mỗi bảng ở một thời điểm khác nhau có thể lấy nửa trước/nửa sau của giao dịch. `REPEATABLE READ READ ONLY` đọc theo cùng snapshot, còn access-share lock chặn DDL xung đột trên bảng đã chọn. Test sửa user/workspace trong transaction khác giữa lúc capture và chứng minh backup vẫn thấy cả hai giá trị trước đó. Một nguyên tắc quan trọng: sequence không rollback cùng giao dịch dữ liệu; chấp nhận khoảng trống nhưng khi phục hồi không để nextval đứng sau row đã có. Xem [PostgreSQL isolation](https://www.postgresql.org/docs/18/transaction-iso.html) và [sequence](https://www.postgresql.org/docs/18/functions-sequence.html).

**Vì sao không parse mọi row thành số JavaScript?** `bigint` PostgreSQL có thể vượt mức nguyên JavaScript biểu diễn chính xác. Row được giữ thành JSON text, rồi PostgreSQL tự chuyển lại theo kiểu bảng; test giữ đúng sequence `9007199254740993` và nextval tiếp theo. Fingerprint schema so columns/constraints/indexes với DDL dựng từ migrations, checksum chặn migration bị sửa, và restore so từng row trước khi vô hiệu hóa quyền. Có giới hạn kích thước/row/deadline; vượt hạn thì fail, không tạo bản backup bị cắt mà vẫn báo thành công. Đây là giải pháp logical snapshot cho private beta, chưa thay thế công cụ streaming ở quy mô lớn.

**Mã hóa không phải hash:** SHA-256 nhận diện file backup, không che dữ liệu và không có bước giải mã. AES-256-GCM dùng khóa ngẫu nhiên 32 byte để mã hóa và tag để phát hiện nội dung bị đổi. Mỗi archive có nonce mới; chương trình chỉ sử dụng plaintext sau khi GCM xác thực hoàn tất. Sai khóa hoặc sửa một byte bị từ chối. Dùng [Node crypto](https://nodejs.org/docs/latest-v24.x/api/crypto.html#class-decipheriv), không tự thiết kế thuật toán mã hóa. Khóa không được in ra chat/console hay nhét cùng archive.

**Khóa và ACL:** Windows không dùng `mode: 0600` như POSIX. CLI tạo thư mục riêng mới, bỏ ACL kế thừa và chỉ cho tài khoản hiện tại, SYSTEM và Administrators truy cập; file thừa kế ACL đó. Paths phải nằm trong `.local`, không dùng symlink ra ngoài. `.env.operations` cũng phải riêng tư. Đặt khóa và archive ở hai thư mục trên cùng máy chưa chống được mất máy hoặc chiếm máy: cần bản archive mã hóa ngoài máy và một bản khóa được bảo vệ riêng. Chưa cấu hình upload/escrow/lịch backup tự động. Nếu mất bản khóa cuối cùng thì không giải mã được archive.

**Vì sao phải quarantine khi restore?** Snapshot cũ có thể chứa grant còn active trong khi sau đó bạn đã thu hồi nó. Nó cũng có job pending/approved mà Minecraft đã thực hiện sau timestamp backup. Phục hồi nguyên trạng vào hệ thống sống có thể hồi sinh quyền cũ và tạo lệnh trùng. Do đó CLI chỉ diễn tập trên database mới/loopback; sau so dữ liệu nguyên bản, trước commit, nó thu hồi sessions/Agent/connector/enrollment, đổi binding và suspend instance. Các job chưa kết thúc chuyển thành `unknown / RECOVERY_QUARANTINE`, outbox bị chặn và thêm event. Kết quả đã kết thúc giữ như bằng chứng lịch sử. Cần đăng nhập/cấp quyền/enroll mới và kiểm tra Minecraft trước khi đề nghị việc khác. Database source không bị thay đổi; chưa có tự động cutover production.

**RPO và RTO cho người mới:** RPO là lượng thay đổi có thể mất vì backup chưa có phần mới; RTO là thời gian cần để đưa dịch vụ trở lại. Backup thủ công chưa bảo đảm RPO cố định. Thời gian restore fixture không chứng minh RTO của production. Backup lưu ở cùng ổ mất theo ổ; restore database không quay ngược world Minecraft hay khôi phục lịch sử phát sinh sau capture. Trước rollout cần diễn tập với dữ liệu thật được phép, bản lưu ngoài máy, custody khóa và quy trình dừng dispatch/cutover riêng.

**Retention là dọn dữ liệu hết hạn có quy tắc:** mặc định CLI chỉ dry-run, báo số row đủ điều kiện; phải thêm `--apply` mới xóa trên database đã chọn. Sessions quá hạn/thu hồi 7 ngày; web OAuth flow quá hạn 1 ngày; idempotency/replay guards/enrollment giữ thêm 7 ngày sau TTL; receipt rotation giữ thêm 1 ngày; console log giữ 30 ngày; grant quá hạn 30 ngày chỉ xóa nếu không được operation tham chiếu. Không xóa audit, credential/operation events, operations, users hay workspace. Mỗi lượt giới hạn batch và transaction rollback khi lỗi, recheck để không xóa receipt vừa được đổi mới. Các deadline lấy từ database, không tin đồng hồ client. History và archive vẫn cần chính sách dung lượng/retention riêng; đây chưa là hệ thống xóa dữ liệu cá nhân đầy đủ.

**Tránh tranh chấp với request thật:** maintenance apply dùng advisory lock không chờ khi đã có một lượt khác. Reconcile lấy lock workspace trước operation giống luồng approve/start, bỏ qua workspace đang bận. Pending/approved hết hạn chuyển expired; executing thiếu receipt quá deadline chuyển unknown, không phát lại RCON. Cơ chế này chỉ hoạt động khi operator chạy CLI; chưa có cron chạy tự động trong production.

**Role và monitoring:** backup-reader/maintenance tách khỏi API runtime; role vận hành là global và đáng tin, không phải quyền tenant của khách hàng. Nó có thể đọc dữ liệu nhạy cảm, và DELETE privilege SQL không tự biết row nào đã hết hạn: chương trình áp điều kiện, người vận hành phải bảo vệ account. Maintenance không được cấp quyền phê duyệt/sửa payload/grant scope/tạo job hay xóa audit. Status chỉ xuất số liệu tổng hợp về connector cũ/hết hạn/binding sai, approval chậm, execution quá hạn và unknown gần đây; không in UUID tenant/user, token, URL, payload hay raw RCON. `healthz` chỉ chứng minh API sống, `readyz` là DB check tối thiểu; không chứng minh host hoặc backup phục hồi được. Chưa gửi cảnh báo qua email/Discord và chưa cài collector/scheduler.

**Bằng chứng:** 102/102 bài Node/PostgreSQL đạt, gồm 10 bài mới. Có diễn tập CLI từ archive đã lưu, phục hồi toàn bộ 28 bảng/7 migrations và schema 23 bảng/4 migrations, kiểm tra `bigint`, schema drift, target có dữ liệu, mã hóa bị sửa, role boundaries, dry-run/batch/replay-window, lock đồng thời và output không chứa dữ liệu nhạy cảm. Đã xử lý cách biểu diễn IP PostgreSQL và trường hợp hook `beforeExit` của helper native có thể kết thúc CLI trước promise cleanup: giữ lifecycle CLI sống tới khi dừng cluster. Không dùng credential production/PikaMC; không deploy hoặc xóa dữ liệu production. [Runbook](docs/backend/OPERATIONS_RUNBOOK.md) ghi phạm vi, lệnh và gate trước rollout.


## 23. Hạn mức dùng chung giữa các Worker — 2026-10-15

**Vấn đề:** Cloudflare chạy nhiều Worker ở nhiều nơi. Biến đếm trong RAM chỉ thấy lưu lượng của một bản; giới hạn theo IP cũng không biểu thị tổng công việc của workspace. Sune cần quản lý tần suất và số việc đang chạy bằng trạng thái dùng chung. Đây là hạn mức kỹ thuật private beta, không phải thu phí.

**Stack và lý do chọn:** giữ TypeScript/Node 24, Workers và PostgreSQL; migration 008 thêm `capacity_counters` và `capacity_leases`. Transaction, khóa hàng và đồng hồ database giúp mọi Worker thống nhất việc nhận việc, chưa cần Redis/Durable Objects. Đổi lại, mỗi yêu cầu có thêm truy vấn và hàng khóa chung cho mỗi loại lưu lượng là điểm tranh chấp; phải đo tải/độ trễ thực tế trước khi mở rộng. Đây chưa là bộ lập lịch công bằng giữa mọi khách hàng.

```mermaid
flowchart LR
  Client[Web / tool MCP / connector] --> Auth[Kiểm tra session, grant hoặc machine credential]
  Auth --> Scope[Lấy workspace/instance từ dữ liệu đã xác thực]
  Scope --> Admission[Transaction nhận việc]
  Admission --> Counters[(Counter và lease PostgreSQL)]
  Counters -->|Được nhận| Work[Chạy handler hoặc callback tool]
  Counters -->|Đạt giới hạn| Retry[Lỗi và thời gian nên chờ]
  Work --> Release[Giải phóng lease]
```

**Dataflow:** khóa hàng theo thứ tự global → workspace → instance; đọc thời gian database sau khi lấy khóa; kiểm tra mọi hạn mức rồi ghi nhận trong cùng transaction. Bị từ chối ở một phạm vi thì không tiêu hạn mức ở phạm vi khác. Transaction trả kết nối trước khi chạy nghiệp vụ, không giữ khóa suốt tác vụ. Tách ngân sách API, thực thi tool MCP và báo cáo/poll connector để các luồng không tiêu lẫn nhau; MCP có thêm phạm vi instance. Xem các giá trị cố định trong [CAPACITY_LIMITS.md](docs/backend/CAPACITY_LIMITS.md).

**Bảo mật:** UUID trong URL không chứng minh quyền sở hữu. Backend xác minh membership/grant/credential trước khi tính vào workspace; UUID người khác không được tiêu hạn mức của họ. Không tin đồng hồ client. Runtime chỉ sửa các cột đếm cần thiết, không đổi tenant/instance của counter. Thiếu migration hoặc không kiểm tra được hạn mức thì trả lỗi, không bỏ qua lớp bảo vệ. API không có workspace vẫn chịu ngân sách chung; chưa có hạn mức riêng theo người dùng/chống mọi kiểu lạm dụng tạo workspace.

Web nhận HTTP 429 và `Retry-After`; lỗi kiểm tra hệ thống trả 503. MCP tool trả `isError`, mã lỗi và `retryAfterSeconds` theo giao thức SDK, không giả định mọi lỗi tool đều là HTTP 429. Metadata như initialize/tools/list/ping, discovery và OAuth tiếp tục chịu giới hạn edge, không tính vào ngân sách thực thi tool. Hạn mức không thay thế xác thực hay kiểm tra quyền chạy lệnh.

**Giữ đường phục hồi:** quota thường không khóa revoke/reject/cancel/logout. Connector giữ đường identity, rotation, start permit và receipt kết quả, vẫn chịu edge limit và kiểm tra credential/binding/quyền cũ. Retry rotation có thể dùng credential trước đó thông qua receipt hợp lệ; một outer hook chỉ chấp nhận credential hiện tại sẽ vô tình phá phục hồi khi mất phản hồi.

**Lease:** bản ghi “đang giữ chỗ”, không phải quyền chạy lệnh Minecraft. Xong thì xóa; release lặp không xóa slot của request khác, cũng không hoàn lại lượt rate đã dùng. Lease hết hạn sau 120 giây để phục hồi khi Worker chết. Tiến trình treo lâu hơn TTL rồi chạy tiếp có thể làm số việc thực vượt lease còn hiệu lực; không hứa concurrency tuyệt đối khi tiến trình treo vô hạn. Cửa sổ rate 60 giây có thể tạo burst ở biên.

**SSE:** SDK có thể trả Response trước khi callback tool hoàn tất. Lease được giữ bên trong callback và giải phóng ở finally của callback, không giải phóng chỉ vì handler.fetch đã trả về. Kiểm thử workerd chủ động khóa truy vấn observation để chứng minh callback chậm vẫn giữ slot ở giao thức mới và SSE cũ.

Snapshot bao gồm cả hai bảng mới, nhưng restore quarantine xóa counter/lease cũ để không hồi sinh trạng thái đang chạy. Retention xóa lease hết hạn quá một phút; counter chỉ giữ một hàng cho mỗi phạm vi tài nguyên đã xác thực, không tạo hàng cho từng request.

## 24. Worker vận hành riêng và lịch bảo trì — 2026-10-15

**Vấn đề và stack:** công cụ retention/status thủ công chỉ chạy khi người vận hành nhớ. Worker riêng `sune-operations` dùng Cloudflare Cron định nghĩa mỗi 5 phút. Cấu hình mặc định tắt; bật lên mặc định observe, chưa xóa dữ liệu. Chưa deploy hay kích hoạt lịch Cloudflare.

```mermaid
flowchart LR
  Cron[Cloudflare Cron] --> Ops[Worker vận hành riêng]
  Manifest[Manifest migration đóng gói] --> Ops
  Secret[Credential operator riêng] --> Ops
  Ops -->|TLS xác minh / kết nối trực tiếp| Neon[(Neon PostgreSQL)]
  Neon --> Guard[Đúng database, schema, checksum và quyền]
  Guard --> Lock[Khóa chống chạy chồng]
  Lock --> Status[Số liệu tổng hợp]
  Status --> Retention[Quan sát hoặc dọn theo batch]
  Retention --> Events[Status / health active hoặc clear]
```

**Vì sao kết nối khác API:** API tiếp tục dùng Hyperdrive. Scheduler dùng Neon trực tiếp vì khóa session cần cùng một phiên database. Tài liệu [Hyperdrive](https://developers.cloudflare.com/hyperdrive/reference/supported-databases-and-features/) liệt kê advisory locks không hỗ trợ; không giữ khóa session qua pool của Hyperdrive. Lịch chạy dùng [Cron Triggers](https://developers.cloudflare.com/workers/configuration/cron-triggers/). Không cần máy riêng hay Docker chỉ để chạy scheduler này.

**Tách quyền:** credential operator không dùng lại credential API. Observe dùng profile `sune_backup_reader`; dọn cần `sune_maintenance`. Có thể tạo LOGIN riêng thuộc group NOLOGIN phù hợp. Kiểm tra quyền thực tế, quyền kế thừa và PUBLIC, không chỉ so tên role. API/Agent không có endpoint chạy backup, restore hay maintenance.

Một kiến thức PostgreSQL quan trọng: chủ bảng vẫn có thể ALTER/DROP hoặc tự cấp quyền dù đã tự REVOKE UPDATE/DELETE. Vì vậy operator không được sở hữu database, schema, bảng/sequence ứng dụng; cũng từ chối superuser, CREATE DATABASE/ROLE, BYPASSRLS, REPLICATION và membership vượt profile. Test dựng tình huống tự REVOKE chứng minh chỉ kiểm tra ACL là chưa đủ.

**Dataflow có giới hạn:** xác nhận database, migration/checksum và schema; manifest đóng gói giúp Worker không đọc SQL từ filesystem khi chạy và không áp migration. Khóa trực tiếp chống scheduler chạy chồng; khóa bảo trì ngăn xung đột với CLI. Cả lượt có deadline, mỗi truy vấn dùng thời gian còn lại và kết nối riêng bị đóng khi quá hạn. Bị khóa phải báo busy, không báo đã dọn xong.

Observe không xóa. Explicit apply mới dọn dữ liệu đủ điều kiện theo batch: mặc định 100, tối đa 200 mỗi bảng; reconcile operation có giới hạn riêng. Không xóa audit/phê duyệt hoặc tự chạy lại lệnh có kết quả unknown. Backup database không đồng nghĩa backup world Minecraft.

**Quan sát an toàn:** xuất aggregate status và health active/clear; không log tenant/user ID, token, URL database, nội dung lệnh hay lỗi driver thô. Clear là mẫu healthy của từng lượt, chưa phải sự kiện recovered có lưu trạng thái/dedup. Chưa gửi Discord/email, chưa chọn người nhận hoặc nơi lưu archive/key ngoài máy. Có log event không có nghĩa ai đó đã nhận cảnh báo.

**Giới hạn kiểm chứng:** PostgreSQL riêng kiểm tra race/isolation/recovery/role/scheduler; workerd kiểm tra bundle và OAuth/MCP. Chưa xác nhận TLS scheduler tới Neon production, lịch cloud thật, hai host độc lập/tải dài hoặc DR production. Source hiện 30 bảng/8 migrations; hồ sơ production vẫn 001–004 tới khi rollout riêng. Xem [SCHEDULED_OPERATIONS.md](docs/backend/SCHEDULED_OPERATIONS.md).

**Chốt kiểm chứng 2026-10-16:** 136/136 bài Node/PostgreSQL, 14 bài main workerd có Chrome consent và callback SSE chậm, 3/3 bài scheduled workerd. Một bài Minecraft thật được skip vì đợt này không đổi RCON/connector artifact. Kiểm tra phục hồi bổ sung lease/counter có dữ liệu: bản phục hồi phải rỗng trạng thái admission, trong khi slot ở database nguồn không bị xóa. Chưa deploy hoặc bật lịch thật.


## 25. Vì sao bước tiếp theo là staging và diễn tập phát hành — 2026-10-16

Mã nguồn đã qua kiểm thử local chưa chứng minh mọi binding, quyền Neon, chứng chỉ TLS, callback Discord và client thật khớp nhau trên cloud. Kế hoạch tiếp theo nằm trong [NEXT_RELEASE_PLAN.md](docs/backend/NEXT_RELEASE_PLAN.md). Đây là kế hoạch, chưa là triển khai.

**Staging** là môi trường thử đầy đủ tách production: database, Worker/Pages, OAuth KV, khóa phiên và connector thử có target riêng. Không đổi vài tên rồi tái dùng credential production. Cấu hình Sune hiện còn target production cố định, nên công cụ tách môi trường là công việc mã nguồn đầu tiên. Branch database mới cũng cần xử lý dữ liệu/credential đã copy; “cô lập dữ liệu ghi” không tự biến token cũ thành an toàn.

**Thứ tự khác nhau có hậu quả:** source mới dùng capacity tables/grants. Publish API trước schema/quyền khiến request bị từ chối có chủ đích. Vì vậy diễn tập rồi mới migrate đầy đủ 005–008, kiểm tra grants, publish API và cuối cùng phân phối connector mới. CLI migration hiện áp mọi file còn thiếu; không tự suy ra một flag chọn từng migration.

**Rollback và restore khác nhau:** rollback đổi bản code; nó không quay lại database/KV/credential bên ngoài. Connector mới cần route identity/rotation nên không rollback API về bản004 sau khi nâng connector. Restore từ backup là quy trình phục hồi riêng, có thể mất thay đổi từ sau thời điểm chụp; phải quarantine credential/jobs trước cutover.

**Canary** là thử một host được kiểm soát trước, giữ chỉ đọc rồi mới opt-in hai lệnh có phê duyệt. Tắt gateway MCP không hủy mọi job đã approve; start permit/receipt và host state phải được kiểm tra khi có sự cố. Kết quả unknown là điều chưa biết, không phải bằng chứng được phép gửi lại lệnh.

**Vận hành gồm nhiều lớp:** Cron chạy status/retention chưa là backup định kỳ hay cảnh báo đã đến người nhận. Cần nơi giữ archive/key ngoài máy, người nhận, khử trùng lặp cảnh báo và bộ theo dõi nhịp chạy độc lập. RPO là lượng dữ liệu chấp nhận mất theo thời gian; RTO là thời gian muốn phục hồi. Hai giá trị phải được thống nhất rồi kiểm chứng bằng diễn tập.

Hai server local giúp thử scope/recovery nhưng không chứng minh độc lập mạng/hệ điều hành. Mốc nhiều host cần máy thứ hai có quyền chạy connector; PikaMC/SFTP không phải yêu cầu bắt buộc của nền tảng. Phần trăm private beta vẫn 88% cho tới khi các cổng kế hoạch có bằng chứng, không tăng chỉ vì đã viết kế hoạch.

## 26. Môi trường staging và phát hành có kiểm chứng — 2026-10-16

**Mục đích:** staging là nơi kiểm tra toàn bộ đường đi trên cloud trước khi nâng dịch vụ khách đang dùng. Production hiện giữ schema 001–004. Staging dùng database mới rỗng, không clone tài khoản, session, grant hay credential của production.

**Stack giữ nguyên:** TypeScript/Node 24 để dùng chung kiểu dữ liệu, kiểm thử và connector; Cloudflare Workers chạy API; Pages phục vụ giao diện và gateway; Neon PostgreSQL giữ quan hệ/transaction; Hyperdrive quản lý kết nối API; OAuth KV lưu trạng thái của lớp Agent OAuth. Giữ stack hiện có giảm số hệ thống cần học và vận hành. Đổi lại, hai môi trường trong cùng tài khoản cloud/Neon project vẫn dùng chung một phần hạ tầng, hạn mức và quyền quản trị: đây chưa là cách ly khỏi mọi sự cố ở cấp tài khoản.

```mermaid
flowchart LR
  Browser[Trình duyệt staging] --> Pages[Pages staging / origin cố định]
  Pages -->|Service binding riêng| API[Worker API staging]
  API --> HD[Hyperdrive staging / TLS xác minh]
  HD --> DB[(sune_staging / role runtime riêng)]
  API --> KV[OAuth KV staging]
  Discord[Discord app Sune Staging] -->|Callback staging| Pages
  Cron[Cron staging] --> Ops[Worker vận hành observe]
  Ops -->|Neon trực tiếp / reader riêng| DB
```

**Tách môi trường bằng hợp đồng:** target cố định chứa tên Worker, Pages, origin, database, role và bindings. Thiếu môi trường, tên lạ, preview origin hoặc credential trỏ sai database bị từ chối. Chỉ kiểm tra chuỗi ID chưa chứng minh binding thật đúng: phải đọc lại tài nguyên Cloudflare. Cursor/flow key mới cho staging; không dùng lại khóa production. Discord application riêng giúp tránh nhầm callback/secret và dễ thu hồi riêng.

**Ít quyền:** tài khoản runtime staging chỉ có quyền nghiệp vụ, không sở hữu schema hay database, không tạo role/migrate. Role reader vận hành chỉ quan sát. Mật khẩu lưu riêng trước khi tạo role để tránh sự cố tạo tài khoản rồi mất bản mật khẩu. Tệp mới được hạn chế quyền hệ điều hành trước khi ghi secret; không log connection string hoặc lỗi provider thô. File .env và .local không thuộc artifact/Git.

**Tránh cấu hình cũ:** chuẩn bị hạ tầng có thể mất vài chục giây; người dùng có thể sửa Discord trong thời gian đó. Công cụ cần đọc lại input, đối chiếu hash và đánh dấu chưa sẵn sàng khi input đổi. Cờ deployReady phải gắn với đúng config/secrets đã tạo, không chỉ là một checkbox từng thành công. Hash giúp phát hiện thay đổi, không tự chứng minh mã an toàn hoặc quản lý secret đúng.

**Diễn tập nâng schema:** kiểm thử tạo dữ liệu tổng hợp ở prefix 004, lưu archive mã hóa, phục hồi/cách ly bản riêng rồi nâng nguồn thử lên008. So sánh dữ liệu cũ, quyền runtime, client MCP và rotation. Cách này kiểm tra ranh giới giữa các phiên bản thay vì chỉ thử database rỗng. Không dùng dữ liệu thật của production để thay thế fixture.

**Gateway không tự chọn theo hostname:** gói Pages được đóng với origin và API service đúng môi trường. URL preview không được dùng auth/API production hay staging. Giao diện/asset hiện có được giữ; sửa gateway/đóng gói là thay đổi đường kết nối. Secret vẫn ở Worker, không ở JavaScript tải xuống trình duyệt.

**Backup trước production:** archive mã hóa cần nằm ngoài máy hiện tại và khóa phục hồi được giữ riêng. Hai thư mục trên cùng ổ không bảo vệ khỏi mất máy. Đọc [hướng dẫn custody](docs/backend/BACKUP_CUSTODY.md); chưa có nơi giữ thì tiếp tục staging và giữ cổng production đóng. Không tăng phần trăm hoàn thiện chỉ vì đã tạo thêm môi trường; client thật, phê duyệt thật, cảnh báo và phục hồi vẫn cần bằng chứng.

Tham khảo: [target/preflight](docs/backend/RELEASE_TARGETS.md), [Cloudflare secrets](https://developers.cloudflare.com/workers/configuration/secrets/), [Neon roles](https://neon.com/docs/manage/roles).

**Bằng chứng mốc staging:** 136 hồi quy và 51 bài mới đạt; dry-run API/scheduler đạt. Database staging thật có 30 bảng/8 migrations, role runtime/reader riêng; reader đã xác minh Neon TLS/status. Production vẫn 001–004. Publish/Discord/Agent/Cron cloud cần hồ sơ tiếp theo tại [STAGING_ACCEPTANCE.md](docs/backend/STAGING_ACCEPTANCE.md).

## 27. Vì sao phải thử Worker với database thật — 2026-10-16

Build TypeScript và PostgreSQL test trên Node chưa chứng minh driver hoạt động giống nhau trong Cloudflare. Kiểm thử bundle workerd với Neon staging thật phát hiện driver chọn SCRAM-SHA-256-PLUS nhưng adapter pg-cloudflare không có API đọc chứng chỉ để tạo channel binding. Công cụ Node trên máy vẫn kết nối được, nên chỉ chạy unit test sẽ bỏ sót lỗi tích hợp này.

**Hai lớp khác nhau:** TLS mã hóa đường truyền và xác thực chứng chỉ máy chủ. SCRAM xác thực tài khoản database; biến thể PLUS còn gắn lần xác thực với chứng chỉ của kết nối TLS. Không tắt kiểm tra chứng chỉ để chữa lỗi xác thực tài khoản. Worker được chọn runtime tường minh và dùng SCRAM-SHA-256 thường qua TLS; Node giữ channel binding khi server hỗ trợ. URL yêu cầu binding bắt buộc vẫn bị từ chối, không âm thầm hạ yêu cầu đó. Hai runtime đều giữ rejectUnauthorized=true.

**Luồng vận hành:** Cron → Worker riêng → TLS tới Neon trực tiếp → xác minh database/schema/role → khóa chống chồng → status/retention dry-run → log tổng hợp. Lượt workerd với Neon thật sau sửa đã trả observe và health ok, không xóa hàng. Vẫn cần phân biệt workerd local gọi Neon thật với invocation Cron trên cloud.

**Artifact cũng cần kiểm tra đúng đối tượng:** CLI có thể giải đường dẫn tương đối theo nơi đặt cấu hình. Cần dùng output path tuyệt đối, kiểm tra có JavaScript entrypoint thực tế rồi mới hash. Hash một README build thành công không chứng minh code đã được đóng gói đúng. Hồ sơ được sửa để chọn bundle JavaScript/map thực tế; secret/config riêng không nằm trong artifact public.

**Diễn tập phục hồi staging:** archive mã hóa đã lưu được đọc lại, phục hồi đủ 30 bảng vào PostgreSQL local mới, so nội dung rồi quarantine credential/tác vụ. Mốc này không là backup production, không có bản ngoài máy và chưa chứng minh cutover từ xa. Người dùng đã xác nhận Discord staging đăng nhập, đăng xuất và đăng nhập lại thành công.

Tham khảo: [node-postgres SSL/channel binding](https://node-postgres.com/features/ssl), [Cloudflare TCP/startTls](https://developers.cloudflare.com/workers/runtime-apis/tcp-sockets/), [hồ sơ staging](docs/backend/STAGING_ACCEPTANCE.md).

**Độ trễ cũng là một phần của kiến trúc:** Cron cloud sau sửa xác thực đã kết nối được nhưng hết deadline 20 giây. Nhiều roundtrip mạng có thể chậm dù mỗi truy vấn rất nhẹ. Chế độ observe nay gộp 9 phép đếm retention thành một UNION ALL, dùng cùng mốc thời gian database và predicates cố định. Giữ đủ kiểm tra schema/role, transaction chỉ đọc, deadline và nhánh apply/recheck cũ. Focused maintenance/scheduler 20/20 đạt; sample workerd→Neon sau tối ưu 3,7 giây, không phải cam kết latency cho mọi vùng/tải. Cron cloud phải được đo riêng.


**Giảm roundtrip mà vẫn giữ deadline:** trên connection riêng, scheduler giữ giá trị statement_timeout đã biết và chỉ gửi lại khi cần giới hạn chặt hơn. Mỗi câu lệnh vẫn kiểm tra thời gian còn lại, có trần 5 giây và timer tổng 20 giây đóng connection. SET/RESET, thay đổi timeout, ranh giới transaction và query không nhận diện làm cache mất hiệu lực. Log có thời gian từng giai đoạn cố định để phân biệt chi phí schema, quyền, khóa, status và retention mà không ghi SQL/tenant/token. Build và 12/12 focused đạt; workerd→Neon sample 2249 ms/observe/health ok. Cần lượt cloud xác nhận riêng.


### Ngân sách thời gian và độ trễ giữa Cloudflare–Neon trên staging

Cần phân biệt **CPU time** (thời gian Worker tính toán) với **wall time** (tổng thời gian, gồm chờ mạng và CSDL). Cron staging đo CPU 61 ms nhưng gần 20 giây wall time, hết hạn ở bước đếm retention. Gộp query và tránh SET statement_timeout lặp đã giảm roundtrip nhưng không loại bỏ độ trễ đường mạng. Vì vậy chỉ cấu hình staging được nâng tổng ngân sách từ 20 lên 30 giây để kiểm chứng tiếp; mặc định chung vẫn 20 giây, mỗi SQL tối đa 5 giây và deadline tổng vẫn đóng kết nối khi hết giờ.

Đây là điều chỉnh dựa trên số đo, không mở thời gian vô hạn. Scheduler tiếp tục dùng tài khoản chỉ đọc, không bật xóa retention, không thay production. Chỉ một invocation Cron cloud đúng version chạy thành công mới chứng minh cấu hình phù hợp; kết quả workerd trên máy không thay thế bằng chứng này.


### Chẩn đoán OAuth mà không ghi bí mật vào log

Luồng Agent gồm: đăng ký client → chuyển trình duyệt sang Sune → admin cho phép → Sune trả authorization code → CLI gửi code cùng PKCE verifier để đổi access token → gọi MCP. Nhận code chỉ chứng minh đã qua bước cho phép; chưa chứng minh đổi token hay đọc server thành công.

PKCE buộc mã được đổi bởi đúng phiên CLI đã bắt đầu đăng nhập. Mã sai, đã dùng, sai redirect, không khớp verifier hoặc quyền bị thu hồi đều có thể bị từ chối; không nên tắt các kiểm tra này để làm đăng nhập chạy được. Phản hồi công khai dùng lỗi chung, còn chẩn đoán nội bộ staging ghi một nhóm lỗi cố định từ SDK. Chỉ lấy các trường có trong danh sách cho phép, không log toàn bộ Error/request: URL OAuth có thể chứa code, header chứa cookie/token và detail có định danh người dùng. Hook này bị khóa vào origin staging và mặc định production tắt; logger hỏng cũng không được đổi kết quả giao dịch OAuth.


### Đối chiếu bằng chứng chạy thật

Cron staging đã hoàn tất một lượt cloud: khoảng 20,6 giây tổng, 80 ms CPU, health ok; không có hàng nào bị xóa vì retention còn dry-run. Điều này kiểm chứng lý do cần ngân sách staging 30 giây nhưng chưa chứng minh vận hành ổn định lâu dài. Bản API chẩn đoán đã publish và Chrome với dữ liệu thử hoàn tất consent/PKCE; OAuth của Antigravity thật vẫn cần theo dõi lần đổi mã để xác định lỗi. Kiểm thử phần mềm, bằng chứng cloud và xác nhận của người dùng là ba lớp bổ sung cho nhau, không thay thế nhau.

Lượt Authenticate Antigravity mới đã được người dùng xác nhận thành công; CSDL cũng có exchange guard đã dùng. Điều này chứng minh bước đổi mã lấy token của lượt mới. Chưa đủ bằng chứng để kết luận nguyên nhân invalid_grant ở lượt cũ, vì vậy không quy lỗi cho người dùng hoặc tuyên bố một thay đổi chẩn đoán đã sửa cơ chế OAuth. Phải kiểm thêm tool đọc và thu hồi để chốt toàn luồng.


### Vì sao đổi khóa connector vẫn giữ đăng nhập Agent?

Sune có ba loại thông tin xác thực với nhiệm vụ khác nhau: phiên Discord cho admin dùng web; machine credential cho connector gửi dữ liệu host; OAuth token cho Agent sử dụng quyền của admin trên một MCP instance. Xoay machine credential chỉ đổi secret và tăng generation. Connector/connection/deployment/binding không đổi, nên quyền Agent hiện có vẫn có thể hợp lệ. Nếu host bị revoke hoặc binding thay đổi, backend phải từ chối ngay dù token chưa hết hạn.

Connector tạo secret ngẫu nhiên mới, lưu pendingRotation vào settings trước khi gọi API. PostgreSQL khóa hàng liên quan và đổi hash trong một transaction, ghi receipt để retry đúng ý định không làm đổi khóa hai lần. Bearer cũ bị chặn ở identity/report; trong cửa sổ phục hồi nó chỉ được gửi lại đúng rotationId, deployment và secret mới đã khai báo. Đây là giới hạn hẹp để xử lý mất response, không phải cho khóa cũ tiếp tục thao tác bình thường.

Canary staging đã chứng minh generation 1→2, khóa cũ trả 401, khóa mới 200, retry giữ generation và chỉ một event mới, report Minecraft vẫn mới với 0 người chơi, các grant trong CSDL không đổi. Xác nhận Agent dùng lại token cũ là một bước riêng, không được suy từ việc connector report thành công.

Settings chứa credential và mật khẩu RCON dưới dạng rõ để tiến trình đọc được; trên Windows cần ACL bảo vệ cả thư mục cha vì ghi file dùng temp rồi rename. Không sao settings sang host khác hoặc xóa journal/lock đang có tiến trình sở hữu. Lượt thử này chỉ dừng đúng process connector staging đã kiểm tra PID/lệnh/thời điểm tạo; Minecraft tiếp tục chạy và quyền ghi giữ tắt.


Người dùng tiếp tục xác nhận Antigravity gọi tool mới thành công bằng cùng phiên sau rotation, không cần đăng nhập lại. Đây là bằng chứng tách biệt giữa machine credential và quyền OAuth của Agent. Kiểm thử thu hồi sẽ kiểm tra chiều ngược lại: dừng quyền Agent nhưng connector và phiên web của admin vẫn hoạt động.


### Thu hồi quyền Agent và tương thích khi nâng backend

Lượt thử staging đã chặn yêu cầu đọc mới của Agent bằng 401 sau khi admin thu hồi; cả ba grant thử đều revoked. Connector vẫn ready và gửi report mới vì machine credential không bị thu hồi. Backend kiểm tra grant hiện hành trong PostgreSQL mỗi lần dùng MCP; không chỉ tin token còn hạn hoặc chờ bản cache OAuth thay đổi. Nhờ vậy admin có thể dừng một Agent mà không phải ngắt Minecraft hoặc dừng thu thập dữ liệu cho dashboard.

Artifact connector cũ thật cũng đã chạy một lượt trên API staging mới với cùng settings thế hệ 2 và giữ nguyên các trường mới. Đây là kiểm thử tương thích tiến: triển khai API mới trước rồi nâng từng connector. Kết quả này không chứng minh API cũ hỗ trợ connector mới; không được suy ngược thành quyền rollback API về bản thiếu rotation. Chỉ dừng đúng connector thử, không sao journal/settings hoặc chạy hai process cùng một credential.

```mermaid
flowchart LR
  Admin["Admin trên web"] -->|"session cookie + CSRF"|API["API Sune"]
  Agent["Antigravity"] -->|"OAuth token"|MCP["MCP gateway"]
  Minecraft["Minecraft / RCON nội bộ"] -->|"kết quả list"|Connector["Connector tại host"]
  Connector -->|"machine credential + report"|API
  API -->|"kiểm hash / lưu report"|DB["PostgreSQL"]
  MCP -->|"kiểm grant / đọc observation"|DB
```

Mật khẩu RCON ở lại host. Đổi machine credential không đổi grant Agent; thu hồi grant Agent không thu hồi phiên web của admin. Các đường xác thực dùng chung dữ liệu ràng buộc trong PostgreSQL nhưng có phạm vi riêng.


### 401 có thể là kết quả kiểm thử thành công

Sau khi admin thu hồi grant, Agent gửi yêu cầu mới và nhận 401 là hành vi mong đợi. Trái lại, Worker crash hoặc quá giới hạn runtime là lỗi vận hành cần điều tra. Không gộp hai loại này khi đọc số liệu. Cloudflare tách invocation status với HTTP status: một Worker chạy xong bình thường vẫn có thể trả 401 để từ chối truy cập. Vì vậy mốc 723 invocations success/errors=0 trong cửa sổ canary không thay được kiểm tra nội dung server/player hoặc test từ chối sau revoke. [Giải thích chính thức về invocation statuses](https://developers.cloudflare.com/workers/observability/metrics-and-analytics/#invocation-statuses).


### Hoàn thành staging rồi mới chuẩn bị backup production

Admin đã xác nhận dashboard vẫn đọc dữ liệu mới/0 người chơi trong khi Agent bị 401 sau revoke. Staging đã kiểm chứng các đường xác thực riêng hoạt động đúng, nhưng dữ liệu staging không phải dữ liệu production. Preflight chỉ đọc vẫn thấy production 23 bảng/001–004; chưa nâng schema.

Backup có hai thành phần: archive mã hóa là dữ liệu, recovery key là khả năng mở dữ liệu. Giữ cả hai trên cùng máy không giúp phục hồi sau khi mất máy; người đọc được cả archive và key có thể giải mã. Cần một nơi ngoài máy cho archive và nơi được bảo vệ riêng cho key, rồi thực sự lấy lại để thử phục hồi. Ví dụ phù hợp khi đã có thiết bị là cloud cá nhân cho archive và USB cất riêng cho key; xem [hướng dẫn chuẩn bị từng bước](docs/backend/BACKUP_CUSTODY.md#hướng-dẫn-từng-bước-cho-lần-đầu). Chưa tạo/upload backup production hoặc chọn dịch vụ thay người dùng.

Phần source tiếp theo là chuẩn bị reader production riêng và chặn dùng nhầm owner/runtime credential khi capture. Core mã hóa/restore đã có; không cần viết lại một hệ thống backup khác. Helper staging phải tiếp tục từ chối production. Custody bên ngoài máy và cổng duyệt rollout vẫn cần hoàn tất trước khi nâng production.

### Custody không cần USB ở bước đầu

Người dùng hiện chưa có cloud hoặc ổ rời. Phương án được đề xuất là archive mã hóa trên Google Drive và bản nội dung recovery key trong Bitwarden Free Secure Note, dùng mật khẩu chính riêng và 2FA. Đây mới là đề xuất chờ người dùng tự chuẩn bị, chưa là thành phần backend đang vận hành hoặc đã được cấp quyền upload. Secure Note lưu văn bản key JSON; không cần tính năng đính kèm tệp trả phí. [Gói Bitwarden](https://bitwarden.com/help/password-manager-plans/), [Vault items](https://bitwarden.com/help/managing-items/).

Phải phân biệt khóa AES của backup Sune, master password mở vault và mã khôi phục 2FA của vault: mỗi thứ có mục đích khác nhau. Khi lấy lại archive/key để rehearsal, cần dùng đúng bản recovery đã lưu ngoài máy; bản gốc còn trên máy không chứng minh custody đã hoạt động. [Hướng dẫn từ đầu](docs/backend/BACKUP_CUSTODY.md#phương-án-bắt-đầu-khi-chưa-có-cloud-và-usb).

## 28. Backup production bằng tài khoản chỉ đọc — 2026-10-17

Người dùng đã chuẩn bị Google Drive và Bitwarden. Đây là nơi lưu dự kiến; việc tạo tài khoản chưa chứng minh archive/khóa đã được chuyển đi hoặc lấy lại được.

**Vì sao tách tài khoản backup?** API runtime cần ghi session/report, còn tài khoản migration có thể đổi schema. Công cụ chụp dữ liệu chỉ cần đọc. Sune dùng LOGIN riêng sune_ops_production_reader và nhóm NOLOGIN sune_backup_reader. Nhóm giữ quyền USAGE schema, SELECT các bảng và SELECT sequence để đọc trạng thái hiện tại. Không cấp USAGE/UPDATE sequence vì chúng cho phép nextval/setval làm đổi bộ đếm dù không có quyền UPDATE bảng. CONNECT cấp trực tiếp cho LOGIN theo database; cấp CONNECT cho nhóm dùng chung sẽ làm mất cách ly staging–production.

**Dataflow:** quản trị viên chạy helper chuẩn bị quyền một lần → ghi credential riêng có ACL trước khi CREATE ROLE → cấp quyền đọc → kết nối bằng chính reader để kiểm tra danh tính/quyền → backup CLI kiểm tra lại → giao dịch REPEATABLE READ READ ONLY → snapshot giới hạn trong bộ nhớ → AES-256-GCM → archive riêng trên đĩa → đọc lại tệp để phục hồi vào PostgreSQL local mới cùng major → đối chiếu nội dung → quarantine phiên/grant/connector/tác vụ → proof tổng hợp. Không áp migrations vào production trong luồng này.

Guard production yêu cầu cả session_user và current_user là LOGIN dự kiến; tài khoản owner SET ROLE thành reader vẫn bị từ chối. Kiểm tra cả quyền hiệu lực qua kế thừa/PUBLIC, sở hữu đối tượng, membership có ADMIN OPTION, quyền đọc thiếu, quyền ghi/DDL và CONNECT chéo môi trường. Chỉ chấp nhận schema đã kiểm chứng ở prefix 004 hoặc 008 với checksum đúng. Helper staging tiếp tục từ chối production; helper production chỉ cấp reader, không cấp maintenance hoặc bật scheduler.

Lưu credential trước khi tạo role giúp tiếp tục an toàn nếu tiến trình bị ngắt giữa tạo LOGIN và cấp SELECT. Lượt sau phải xác thực được bằng mật khẩu đã lưu; không tự nhận một role có sẵn hoặc đổi mật khẩu khi không biết ai sở hữu. Trên Windows hạn chế ACL của tệp tạm rỗng trước khi ghi secret rồi rename. Credential đọc vẫn có thể thấy dữ liệu nhạy cảm toàn hệ thống, nên không đưa cho trình duyệt hay Agent khách hàng.

**Lỗi vận hành cũng phải kiểm thử:** kiểm thử CLI thực tế phát hiện dependency PostgreSQL local có beforeExit hook ép exit code 0, làm mất mã thất bại. Entrypoint nay giữ event loop sống tới khi main cleanup xong; khi lỗi, đợi ghi xong JSON an toàn ra stderr rồi thoát tường minh với mã 1. Ca dùng owner URL không kèm key phải trả lỗi quyền trước khi đọc key hoặc tạo archive; không được im lặng exit 0.

~~~mermaid
flowchart LR
  Reader["Reader production riêng"] -->|"TLS xác minh + chỉ đọc"|DB["Neon production"]
  DB --> Snapshot["Snapshot trong bộ nhớ"]
  Snapshot --> Encrypt["AES-256-GCM"]
  Key["Khóa ngẫu nhiên riêng"] --> Encrypt
  Encrypt --> Archive["Archive mã hóa"]
  Archive --> Drive["Google Drive — người dùng tự lưu"]
  Key --> Vault["Bitwarden Secure Note — người dùng tự lưu"]
  Drive --> Retrieved["Bản archive tải lại"]
  Vault --> RecoveryKey["Bản key lấy lại"]
  Retrieved --> Rehearse["PostgreSQL local cô lập"]
  RecoveryKey --> Rehearse
  Rehearse --> Proof["Đối chiếu nội dung + quarantine"]
~~~

Mã SHA-256 giúp nhận đúng archive, còn GCM xác thực nội dung khi giải mã. Lượt restore bằng file/key gốc chỉ chứng minh backup local. Để chứng minh custody, phải tải archive từ Drive và lấy toàn bộ key JSON từ Bitwarden vào tệp mới, so hash rồi rehearsal bằng hai bản lấy lại này. SQL backup không chứa world Minecraft, RCON/settings/journal, Cloudflare OAuth KV hoặc bindings/secrets; phục hồi local chưa phải cutover production. Xem [runbook](docs/backend/OPERATIONS_RUNBOOK.md) và [custody](docs/backend/BACKUP_CUSTODY.md).
Build TypeScript đạt. Các focused suite đã đạt: preparation reader 10/10, guard/CLI production 5/5, backup/maintenance 10/10 và operator-role 6/6. Kiểm thử dùng PostgreSQL tạm/synthetic; bằng chứng production thật và custody được ghi riêng sau khi thực hiện.


### Bằng chứng backup production thật

Sau source commit 229aa5c, helper đã chuẩn bị reader production đúng quyền; snapshot chụp lúc 2026-10-17T10:50:37.617Z có 23 bảng/4 migrations. Đọc lại archive đã lưu và phục hồi local cùng PostgreSQL major 18 đạt 23 bảng/53 hàng; sourceContentVerified=true và quarantined=true. SHA-256 archive là 1aea38efd2bd142abb64b13209ca0be4093375ecd3bb889bac86c5dd7f5acb5b. Production vẫn 001–004 và API/Pages cũ; chỉ chuẩn bị quyền đọc, không thay dữ liệu ứng dụng hoặc bật maintenance.

Lượt này dùng file/key gốc tại máy, nên custody ngoài máy vẫn chưa đạt. Người dùng sẽ tự lưu archive vào Drive, toàn bộ key JSON vào Bitwarden, rồi lấy lại vào tệp khác để thử tiếp. Hướng dẫn đường dẫn cụ thể tại [PRODUCTION_BACKUP_HANDOFF.md](docs/backend/PRODUCTION_BACKUP_HANDOFF.md); phạm vi bằng chứng và inventory phục hồi tại [PRODUCTION_BACKUP_ACCEPTANCE.md](docs/backend/PRODUCTION_BACKUP_ACCEPTANCE.md).

Preflight thấy connector production thử đã hết hạn, không có grant Agent active. Backup không cấp lại credential; canary production sau này phải enroll theo luồng chính thức. Đây cũng là lý do không suy “database phục hồi được” thành “toàn bộ dịch vụ/Minecraft đã hoạt động lại”.
