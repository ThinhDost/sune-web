# Quy tắc làm việc của dự án

## Chế độ làm việc

- Dùng một tác nhân chính để trực tiếp lập kế hoạch, thực hiện, kiểm tra và trả lời người dùng.
- Không sử dụng sub-agent hoặc ủy thác công việc. Chỉ thay đổi chế độ này khi người dùng yêu cầu rõ ràng.
- Không tự tạo chat riêng để thực hiện nhiệm vụ.
- Các tài liệu trong `docs/agents/` ghi lại kiến trúc đa tác nhân trước đây, chỉ dùng để tham khảo lịch sử; không còn là quy trình áp dụng.
- Áp dụng các hướng dẫn mặc định của phiên làm việc và skill phù hợp với nhiệm vụ thực tế.

## Quy tắc thực thi

- Giữ nguyên các thay đổi hiện có của người dùng. Không reset Git, hoàn tác hoặc xóa tệp ngoài phạm vi nhiệm vụ.
- Sau mỗi công việc hoàn tất và được kiểm chứng, commit và push các thay đổi thuộc nhiệm vụ theo yêu cầu đã có của người dùng. Không đưa thay đổi không liên quan vào commit.
- Không tự triển khai hoặc gửi tin nhắn ra bên ngoài khi chưa có yêu cầu tương ứng.
- Trao đổi tiến độ và báo kết quả thực tế, cách kiểm chứng cùng giới hạn còn lại.

## Bối cảnh dự án

- `sune-preview/`: frontend Sune bằng HTML, CSS và JavaScript; đọc README và FRONTEND_QA.md trong thư mục này để nắm trạng thái triển khai.
- `Antimetal/` và `Atlas/`: tài liệu, ảnh tham chiếu thiết kế.
- `.agents/skills/`: các skill hỗ trợ công việc khi phù hợp.
