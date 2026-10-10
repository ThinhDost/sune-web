# Đánh giá metadata MCP từ Antigravity

Ngày: 2026-10-09, cập nhật 2026-10-10. Nguồn metadata là `mcp_integration_guide.md` người dùng cung cấp từ Antigravity. Đã đọc bản local với các dòng credential/endpoint được che; không copy nguyên file vào repo. Catalog dưới đây là **metadata được báo cáo**, chưa phải kiểm chứng live/source MCP. Mục kiểm tra mạng ghi riêng kết quả mới; chưa chạy tool Minecraft.

## Những gì đã có

| Thuộc tính | Thông tin từ hướng dẫn | Giới hạn |
| --- | --- | --- |
| Client identifier | `pikamc-agent` | Alias trong cấu hình client; không phải `serverInfo.name` đã xác minh |
| Software/protocol | `serverInfo.name`, version, protocol version chưa biết | Cần discovery phù hợp revision qua HTTPS/private hoặc source/version |
| Transport | Được gọi HTTP SSE / StreamHTTP, POST + SSE | Accept SSE không đủ phân biệt Streamable HTTP với legacy HTTP+SSE |
| Authentication/reachability | Bearer, ví dụ HTTP public | Cần TLS/private và credential server-side trước live integration |
| Tool `ping` | Input object rỗng; sample text `PIKAMC_AGENT_OK` | Chỉ là liveness MCP; sample không phải response mới, không chứng minh Minecraft online |
| Tool `minecraft_command` | Input có `command: string`, minLength 1; RCON console output dạng text | Không có outputSchema cấu trúc hoặc server binding đã xác minh; có khả năng thực thi nhiều loại lệnh |

Client metadata ghi hai tool; không coi đó là danh sách mọi tool mà server có thể cấp cho credential khác. Schema/mô tả là dữ liệu đầu vào để thiết kế mapping, không thay evidence capability và quyền.

## Kiểm tra mạng không có credential — 2026-10-10

Người dùng yêu cầu xác minh kết nối PikaMC. Đã kiểm tra đúng endpoint trong hướng dẫn từ máy phát triển, không gửi Authorization/token, không theo redirect và không đọc/lưu response body. Chỉ kiểm tra DNS, HTTP GET và TLS trên cổng đã được cung cấp; không dò quét cổng khác.

| Kiểm tra | Kết quả | Ý nghĩa và giới hạn |
| --- | --- | --- |
| DNS | Phân giải được IPv4 public | Xác định địa chỉ mạng; không xác minh danh tính Minecraft |
| HTTP GET không credential | 401, `Content-Type: text/plain` | Dịch vụ phản hồi và yêu cầu xác thực; chưa chứng minh đó là MCP tương thích hoặc token còn hợp lệ |
| TLS trên chính cổng được hướng dẫn | `ERR_SSL_WRONG_VERSION_NUMBER` | Chưa có TLS hoạt động ở địa chỉ/cổng đã thử; không kết luận host không có endpoint HTTPS khác |

Chưa discovery có xác thực, chưa gọi `ping`/`minecraft_command`, chưa kiểm tra Minecraft binding và chưa thử kết nối từ Cloudflare Worker. HTTP public hiện tại chưa phù hợp để gửi bearer token quản trị. Thay `http` bằng `https` đơn thuần chưa tạo được TLS; cần endpoint TLS do host cung cấp hoặc đường riêng/tunnel được cấu hình đúng.

Người dùng xác nhận có SFTP và từng cấp thông tin SFTP cho Agent trước. Cập nhật 2026-10-10: người dùng không sở hữu tài khoản đăng ký VPS PikaMC; họ được bên khác cung cấp hướng dẫn và credential SFTP để Agent truy cập/điều khiển Minecraft. SFTP chứng minh khả năng truy cập tệp, không chứng minh quyền quản trị VPS, SSH shell, root/sudo hoặc khả năng chạy tiến trình bổ sung. Không yêu cầu gửi lại mật khẩu SFTP trong chat. Những thay đổi hạ tầng phải phối hợp với chủ tài khoản hoặc người vận hành MCP có quyền tương ứng.

### Bước tiếp theo với quyền truy cập hiện biết

Nếu muốn tiếp tục thử trên host này, có thể hỏi người đã cấp hướng dẫn/quyền truy cập; họ hoặc chủ tài khoản có thể trao đổi với hỗ trợ PikaMC (người dùng tự gửi, không gửi tự động):

> Tôi được cấp hướng dẫn kết nối MCP và SFTP để quản lý Minecraft, không phải chủ tài khoản thuê VPS. Endpoint MCP đang dùng HTTP. Người vận hành có thể cung cấp endpoint HTTPS hoặc đường riêng, giữ xác thực và hỗ trợ transport MCP/streaming đang dùng không? Ai có quyền quản lý tiến trình MCP và cấu hình mạng/TLS? Nếu cần Tunnel/connector, chủ tài khoản có thể xác nhận và tổ chức cài đặt không? Vui lòng không gửi token/mật khẩu trong câu trả lời.

Nếu có HTTPS/private route, kiểm tra certificate/hostname trước, sau đó lấy metadata và tool schemas qua transport phù hợp bằng credential server-side. Nếu host cho chạy thêm tiến trình, có thể thiết kế Tunnel đặt cùng môi trường với MCP hoặc truy cập MCP qua mạng riêng. `cloudflared` phải chạy ở phía host có quyền truy cập dịch vụ; đặt nó ở máy khác rồi nối tới HTTP public không bảo vệ đoạn mạng đó. Tunnel không thay xác thực/phân quyền của MCP. [Cloudflare Tunnel](https://developers.cloudflare.com/cloudflare-one/networks/connectors/cloudflare-tunnel/).

Agent đã kết nối trước cũng có thể cung cấp metadata cached và vị trí/configuration MCP đã che bí mật. Không yêu cầu nó gọi Minecraft tools, sửa cấu hình hoặc gửi token qua HTTP public để kiểm tra.

PikaMC là môi trường kiểm thử nhánh existing MCP, không phải nhà cung cấp bắt buộc của Sune. Việc chờ quyền/HTTPS ở host này không ngăn xây gateway MCP, xác thực AI client, quản lý kết nối hoặc connector riêng. Có thể kiểm thử logic bằng fixtures và xác minh luồng thật trên Minecraft server do dự án kiểm soát hoặc một host khác đã xác minh quyền/kết nối. Những môi trường đó hiện chưa được provision; không gọi fixtures là tích hợp Minecraft thành công.

## Thiết kế adapter Sune

Không expose `minecraft_command` raw tới browser/AI client SaaS. API canonical dùng typed actions và kiểm tra workspace/server/policy; adapter ánh xạ duy nhất sang lệnh cụ thể được phép.

| Canonical read | Cách có thể đánh giá | Evidence còn cần |
| --- | --- | --- |
| `get_online_players` | Lệnh cố định `list`, output được parse bounded | Sample thật cho có/không có player; language/plugin formatting; binding đúng server. Tên người chơi không tự chứng minh UUID/ping/role |
| `get_server_status` | Lệnh cố định `tps` nếu host hỗ trợ | Sample thật và units/timestamp; plugin/runtime/version hỗ trợ. Không suy ra CPU/RAM hoặc lifecycle từ RCON |
| `read_console_logs` | Chưa có nguồn phù hợp trong catalog báo cáo | Tool/resource log riêng hoặc connector/panel đã xác minh; RCON response không phải console history |

Chưa có outputSchema không được điền metric mẫu vào DTO. Unknown fields giữ `null`/unsupported. MCP reachable và trạng thái Minecraft là hai tín hiệu khác nhau. Cần xác minh server identity trước provision/binding SaaS.

Không chạy `spark profiler start/stop` như thao tác chỉ đọc: chúng thay đổi trạng thái profiler. Tool description cảnh báo thao tác phá hoại chưa chứng minh server enforce quyền. Write vẫn tắt đến khi có approval/policy, server binding và recovery/deduplication phù hợp.

## Vì sao không copy proxy mẫu trong hướng dẫn?

Mã Express/FastAPI mẫu chưa có kiểm tra phiên, workspace/server binding hoặc policy trên từng request. Allowlist dùng `startsWith` chấp nhận command/arguments ngoài danh sách chính xác; Sune phải dùng exact typed mapping, không prefix filter. JSON-RPC POST riêng lẻ và `res.json()` không thay client MCP có protocol metadata/discovery phù hợp revision, JSON/SSE parsing và error/time/size limits. Legacy revisions còn cần initialization/session handling; revision 2026-07-28 dùng metadata theo request và `server/discover`, không bắt buộc handshake initialize. Mẫu còn trả raw upstream data/error, chưa phải DTO/log policy của Sune.

Sune sẽ dùng client transport tương thích revision thực đã pin và validated mapping profile. Không giả protocol upstream giống facade Sune và không coi guide là chứng nhận an toàn. [MCP versioning](https://modelcontextprotocol.io/specification/2026-07-28/basic/versioning), [Transports](https://modelcontextprotocol.io/specification/latest/basic/transports), [Tools](https://modelcontextprotocol.io/specification/latest/server/tools).

## Đầu vào còn thiếu

1. HTTPS/private endpoint hoạt động và credential riêng cho Sune qua secret config, không chat/frontend.
2. `serverInfo`, negotiated protocol version và transport thực; source/SDK version nếu có.
3. Identity Minecraft instance được credential này quản lý; read capabilities có scope phù hợp.
4. Sau khi đường kết nối an toàn: bounded discovery và sample read-only đã được phép để thiết kế parser. Chưa cần/quyền chạy lệnh write.

Đã có đủ metadata để chuẩn bị adapter interface/test fixture. Chưa có đủ bằng chứng để kết nối HTTP public, bật MCP SaaS live hoặc cấp quyền console tùy ý.
