# Release targets và preflight — 2026-10-16

## Phạm vi

`backend/scripts/release-target.ts` là lõi kiểm tra thuần: không đọc `.env`, không tự kết nối database/Cloudflare, không tạo tài nguyên, không migrate và không deploy. Việc chọn môi trường bắt buộc được caller truyền tường minh. Thiếu tên môi trường hoặc dùng `preview` sẽ bị từ chối; không có fallback production.

| Thuộc tính | Production | Staging |
| --- | --- | --- |
| API Worker | `sune-api` | `sune-api-staging` |
| Pages project | `sune-web` | `sune-web-staging` |
| Origin | `https://sune-web.pages.dev` | `https://sune-web-staging.pages.dev` |
| Database | `sune_production` | `sune_staging` |
| Runtime role | `sune_runtime` | `sune_runtime_staging` |
| Operations Worker | `sune-operations` | `sune-operations-staging` |
| Hyperdrive name | `sune-production` | `sune-staging` |

Các tên staging là target an toàn dự kiến, chưa chứng minh tài nguyên tồn tại hoặc tên còn trống. Khi tên không dùng được, dừng để chốt/cập nhật cấu hình tường minh và kiểm thử; không tự đổi tên hoặc dùng production. Origin phải đúng chuỗi HTTPS chính thức, không nhận hostname preview, đường dẫn, query hoặc dấu slash cuối.

## Các hàm chính

- `releaseTarget(environment)`: lấy target cố định sau khi kiểm tra `production | staging`.
- `validateTarget(target)`: mọi trường target cung cấp phải khớp target cố định; từ chối trường lạ.
- `releaseSecretMetadata(values)`: nhận riêng ba giá trị `CURSOR_SIGNING_KEY`, `OIDC_FLOW_KEY`, `DISCORD_CLIENT_SECRET`. Kiểm tra key base64 chuẩn 32 byte, chỉ trả metadata hiện diện và SHA-256 key. Đây là metadata riêng, không xuất vào manifest công khai.
- `validateReleaseConfig(input)`: kiểm tra target, resource IDs, service binding, Discord Client ID và runtime Neon URL. Trả cấu hình đã kiểm chứng, không trả lại raw URL hay secret.
- `assertReleaseIsolation(production, staging)`: từ chối chung database/role/origin/tên Worker/Pages/service binding/Hyperdrive/OAuth KV hoặc bất kỳ cursor/flow key nào được dùng chéo. Hai môi trường có thể cùng tài khoản Cloudflare.
- `assertObservedResources(config, observed)`: đối chiếu bằng chứng đọc từ Cloudflare với target: account, Worker, Pages subdomain, service binding, OAuth KV ID và Hyperdrive ID/name/origin DB/user/host. Hyperdrive phải tắt query cache và dùng `verify-full`.
- `validateSchemaPreflight(target, inventory, applied, manifest, options?)`: kiểm tra bằng chứng database/migration trước hành động.
- `hashArtifactEntries(entries)`: hash xác định của tập path tương đối + bytes, độc lập thứ tự đầu vào.
- `createReleaseManifest(config, input)`: chỉ đưa các trường công khai được chọn vào hồ sơ release.

Các resource ID do caller đọc từ tài khoản thật và truyền vào; không có ID staging giả hoặc ID production mặc định. Kiểm tra cú pháp ID không chứng minh tài nguyên tồn tại. Cần đối chiếu `assertObservedResources` với kết quả GET thật; không tự coi một config do mình viết là bằng chứng cloud.

## Luồng dữ liệu và ranh giới secret

```mermaid
flowchart LR
  Choice[Môi trường được chọn tường minh] --> Target[Target cố định]
  Private[Input riêng theo môi trường] --> Validate[Kiểm tra URL và secret metadata]
  Target --> Validate
  Prod[Production đã kiểm tra] --> Isolation[Kiểm tra cách ly hai môi trường]
  Validate --> Isolation
  Cloud[GET tài nguyên Cloudflare thật] --> Observe[Đối chiếu bindings và Hyperdrive]
  Validate --> Observe
  DB[Inventory và applied checksums chỉ đọc] --> Schema[Kiểm tra schema prefix]
  Target --> Schema
  Repo[Manifest migrations trong repo] --> Schema
  Artifacts[Path tương đối và bytes artifact] --> Digest[SHA-256 xác định]
  Validate --> Public[Public release manifest]
  Schema --> Public
  Digest --> Public
```

Input gồm đúng `{target, resources, runtimeDatabaseUrl, secretMetadata, discordClientId}`; `resources` gồm đúng `{accountId, hyperdriveId, oauthKvId, serviceBindingWorker}`. Trường secret ngoài hợp đồng hoặc trường lạ đều bị từ chối để giảm nguy cơ truyền nhầm input riêng vào hồ sơ công khai. Caller phải chọn ba giá trị secret cần thiết từ file riêng, không truyền toàn bộ `process.env`.

Runtime URL phải dùng endpoint Neon trực tiếp, database và role đúng môi trường; pooler, host ngoài Neon, TLS downgrade, cổng lạ, option lạ/trùng và encoding sai bị từ chối. Cách kết nối vẫn phải dùng `connectNeon` để thực sự kiểm tra chứng chỉ/TLS/channel binding. Parse URL không tự kiểm tra kết nối.

Metadata key chỉ hỗ trợ so sánh cách ly khi caller tạo từ giá trị thật. Kiểm tra độ dài/encoding không chứng minh entropy, bảo quản key hay việc secret đã được upload đúng Worker. Bước cấp secret phải dùng input riêng của đúng môi trường; không dùng key giả, không sao chép secret giữa môi trường.

Mọi lỗi của lõi dùng mã `RELEASE_...` cố định; không ghép input, URL, password hoặc response body cloud vào thông báo lỗi. Không log raw config hoặc secret metadata. Secret Discord có thể thuộc application hiện có nếu được chọn tường minh; việc tách application staging vẫn được khuyến nghị, nhưng không được ghi là đã cấu hình chỉ vì Client ID hợp lệ.

## Schema preflight

Caller đọc inventory và applied `name,checksum` từ database thật. `manifest` phải lấy từ migrations trong repository candidate. Lõi so sánh prefix và checksum tương ứng, kiểm tra đúng database, đúng tập bảng/identity sequence và PostgreSQL major có định dạng hỗ trợ.

- Prefix production bốn migrations được nhận diện theo checksum thật.
- Candidate dùng toàn bộ manifest hiện tại; số bảng/migration được tính từ manifest, không hardcode tám cho mọi release tương lai.
- `expectedMigrationCount` giúp buộc preflight đúng checkpoint dự kiến.
- Schema rỗng chỉ được phép khi staging và `allowEmpty:true` được truyền tường minh; database có bảng nhưng không có lịch sử không được coi là rỗng.
- Schema/quan hệ/routine/type ngoài tập nhận diện, lịch sử đổi checksum/sai thứ tự hoặc sequence lạ bị từ chối.
- Hàm chỉ trả trạng thái và danh sách migration pending. Nó không áp migration, không sinh tùy chọn CLI `--to`. `migrateNeon` hiện áp mọi migration còn thiếu trong transaction.

Inventory hiện tại không chứa mọi thuộc tính an ninh: preflight này không tự chứng minh quyền hiệu lực của runtime/operator, RLS/trigger, fingerprint DDL hay hành vi artifact. Caller cần kết hợp kiểm tra role/grants và `supportedSchema`/fingerprint khi phù hợp trước rollout. Không coi table count đúng là toàn bộ schema đã an toàn. Preflight và deploy cũng có khoảng thời gian giữa hai bước: đọc lại revision/checksum/binding ngay trước hành động nếu trạng thái có thể đổi.

## Artifact và manifest

`hashArtifactEntries` hash theo path được sắp xếp; mỗi path và nội dung đều được đóng khung bằng độ dài, tránh mơ hồ do nối chuỗi. Thay tên file hoặc bytes sẽ đổi hash. Path tuyệt đối, drive Windows, backslash, `.`, `..`, segment rỗng và path trùng bị từ chối.

Hàm không đọc filesystem nên không tự chứng minh symlink/reparse point hay tệp được đọc thuộc thư mục artifact. Caller chịu trách nhiệm duyệt thư mục đã chốt, kiểm tra đường dẫn thực, không đọc/copy secret, rồi truyền path tương đối và bytes. Hash thư mục theo thuật toán này khác hash raw một file; ghi rõ cách tạo digest khi đối chiếu artifact.

Input manifest gồm `{commit, artifacts:{api,pages,connector}, schema, manifest, scheduler?, createdAt?}`. Commit phải là Git object ID đầy đủ; digest phải là SHA-256 hợp lệ kèm file/byte count. Manifest trả về:

- Target môi trường và binding names/IDs công khai.
- Commit và digest API/Pages/connector.
- Số migration hiện có, tập checksum cần có, table count cần có và PostgreSQL major quan sát được.
- Operations Worker và cờ enabled/apply; mặc định cả hai false.
- Danh sách tên secret, không có raw secret, fingerprint key, database URL hoặc hostname database.
- `compatibilityEvidence:'pending'`: chỉ viết manifest chưa chứng minh rollback/client compatibility hay release đã deploy.

Manifest không tự hoàn thành cổng A hoặc B. Cần build/dry-run, kiểm thử tách môi trường và bằng chứng tài nguyên thật; tương thích API/connector và upgrade rehearsal thuộc mốc B. Lưu hồ sơ riêng dưới ignored `backend/.local/releases/`; chỉ công bố bản tóm tắt đã loại bỏ thông tin nhạy cảm khi cần.

## Dùng lại provisioning hiện có

Không import `production-database.ts` hoặc `cloudflare-prepare.mjs` làm thư viện staging: hai script có `main()` tự chạy và gắn target production. Giữ lối chạy production cũ nếu cần tái hiện lịch sử; wrapper mới phải chọn `releaseTarget(environment)` trước mọi URL/SQL/API.

Có thể dùng lại các helper thấp hơn `parseNeonInput`, `connectNeon`, `migrateNeon` và logic grants được tham số hóa bằng role đã kiểm tra. `grantRuntimePrivileges` cũ gắn `sune_runtime`; không dùng nguyên trạng cho staging rồi coi đó là đã cấp quyền `sune_runtime_staging`. Tên SQL chỉ lấy từ allowlist target, giá trị/password dùng tham số hoặc quoting phù hợp; không log SQL chứa credential.

Provision, migration, grants, upload secrets và publish là các bước khác nhau. Lỗi target/preflight dừng trước mutation; lỗi grants sau migration không tự rollback dữ liệu bằng restore. Tài liệu này không ghi nhận tài nguyên mới, deployment hay backup production nào đã được thực hiện.

## Kiểm chứng local

`backend/test/release-target.test.ts` dùng metadata/secret tổng hợp và manifest thật trong repository. Các trường hợp bao gồm thiếu/sai môi trường, production fallback, wrong DB/role/preview origin, key/resource sharing, quan sát resource sai, checksum prefix, schema rỗng có điều kiện, artifact path/hash, whitelist public manifest và lỗi không lộ secret. Không cần credential thật, network hoặc PostgreSQL đang chạy.

## Triển khai staging

Xem [runbook staging](STAGING_RELEASE.md). Database/Pages/KV/Hyperdrive staging đã được provision ngày 2026-10-16; publish và chấp nhận client thật cần bằng chứng riêng.
