# Sune backend — đề xuất trước triển khai

Ngày khảo sát: 2026-10-05. Trạng thái: **đặc tả đề xuất**, chưa có backend runtime, database, tài khoản thật hoặc kết nối Minecraft thật.

- [Khảo sát mã nguồn](SOURCE_SURVEY.md): dữ liệu mô phỏng, điểm nối và các bất biến cần giữ.
- [Kiến trúc backend/MCP](ARCHITECTURE.md): ranh giới dịch vụ, dữ liệu, phân quyền và lộ trình.
- [Hợp đồng API v1](API_CONTRACT.md): DTO, endpoint, trạng thái nghiệp vụ, lỗi và cách thay dữ liệu mẫu.
- [PikaMC và Cloudflare](PIKAMC_CLOUDFLARE.md): tận dụng MCP upstream đã có, chọn topology Cloudflare và các đầu vào còn thiếu.

Đợt này giữ nguyên toàn bộ `sune-preview/`, kể cả thay đổi chưa commit. Hợp đồng mô tả hành vi tương lai; những URL trong tài liệu chưa hoạt động. Các phần triển khai tiếp theo cần được kiểm chứng, commit và push riêng khi hoàn tất, không đưa thay đổi có sẵn của người dùng vào commit.
