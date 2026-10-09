# Tạo Discord application cho đăng nhập Sune

Ngày: 2026-10-09. Ưu tiên Discord trước, Google sau. Tài liệu hướng dẫn tạo application; đăng nhập thật còn cần chọn/cấu hình dịch vụ tài khoản trung gian và kiểm thử backend.

## Các bước trên Discord

1. Mở [Discord Developer Portal](https://discord.com/developers/applications), đăng nhập bằng tài khoản của bạn.
2. Chọn **New Application**, đặt tên ví dụ `Sune Development`, xác nhận điều khoản nếu portal yêu cầu rồi chọn **Create**.
3. Trong **General Information**, có thể thêm mô tả và icon sau. **Application ID** nhận diện ứng dụng; không cần Interactions Endpoint URL cho đăng nhập web.
4. Mở mục **OAuth2**, tìm **Client ID** và **Client Secret**. Copy Client ID. Nếu secret chưa được tạo/hiển thị, dùng nút tạo hoặc **Reset Secret** mà portal cung cấp, xác nhận bằng tài khoản/2FA nếu được hỏi. Lưu secret trong password manager hoặc cấu hình riêng; không đưa vào chat, ảnh chụp, Git hoặc frontend.
5. **Redirects → Add Redirect**: nhập chính xác callback do dịch vụ tài khoản được chọn cung cấp rồi **Save Changes**. Đây là địa chỉ Discord trả người dùng về sau khi đồng ý đăng nhập. Chưa có dịch vụ tài khoản thì hoàn tất bước 1–4 trước và để bước callback chờ; không nhập URL phỏng đoán.
6. Khi cấu hình connection ở dịch vụ tài khoản, dùng Discord Client ID/Secret và authorization-code flow. Scope Discord tối thiểu `identify` lấy danh tính; thêm `email` chỉ khi cấu hình/sản phẩm cần email. Nếu dùng URL Generator, nó chỉ tạo URL minh họa; đăng nhập thật phải bắt đầu từ Sune/dịch vụ tài khoản để tạo và kiểm tra `state`.

Đăng nhập web không cần cài bot vào guild, lấy Bot Token hoặc cấp quyền Administrator. Portal có thể tự tạo bot user cho app; điều đó không biến Bot Token thành OAuth Client Secret. [Discord app creation](https://docs.discord.com/developers/quick-start/getting-started), [Discord OAuth2](https://docs.discord.com/developers/topics/oauth2).

## Vì sao chưa cung cấp một Redirect URI để dán ngay?

Backend nền đang dùng broker OIDC: **Discord → dịch vụ tài khoản → Sune**. Dịch vụ trung gian phải hỗ trợ Discord OAuth2 và cấp OIDC ID token cho Sune; không phải mọi dịch vụ đăng nhập đều cung cấp đúng chức năng này.

| Cấu hình ở đâu | Callback nào | Credential nào |
| --- | --- | --- |
| Discord Developer Portal | Callback Discord do broker cung cấp | Discord Client ID/Secret được cấu hình tại broker |
| Application Sune trong broker | `PUBLIC_ORIGIN/auth/callback` của Sune | Broker issuer/client ID/client secret được cấu hình tại backend Sune |

`PUBLIC_ORIGIN` là origin web canonical đã cấu hình, không phải một URL tự suy ra từ header. URL phải khớp protocol/host/port/path. Đừng đưa Client Secret Discord trực tiếp vào `OIDC_CLIENT_SECRET` của nền hiện tại. Google về sau sẽ thêm connection ở broker, vẫn dùng danh tính `(issuer, subject)` do broker cấp; không tự ghép tài khoản chỉ theo email.

Tạo Discord application xong, bạn có thể báo **Client ID và tên app** hoặc chỉ báo đã hoàn tất; Client ID là định danh công khai. Secret sẽ nhập vào cấu hình riêng khi broker được chọn. Không cần gửi credential Discord để tiếp tục phát triển Workers/PostgreSQL local.

## Kiểm chứng trước bật live

- Đăng nhập thực từ Sune, kiểm tra callback qua canonical origin, cookie Secure/HttpOnly và CSRF mutation.
- Từ chối flow thiếu/sai state, replay, flow hết hạn và redirect ra ngoài allowlist.
- Kiểm tra logout thu hồi phiên ở PostgreSQL; Hyperdrive không cache quyền/phiên cũ.
- Phân quyền workspace vẫn áp dụng sau đăng nhập. Discord OAuth không cấp quyền quản trị Minecraft cho mọi người dùng.
