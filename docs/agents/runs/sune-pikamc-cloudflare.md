# Sune PikaMC/Cloudflare — 2026-10-05

## Mục tiêu

Tham khảo local `Antimetal/README_Example.md`, đối chiếu MCP PikaMC đã setup với kiến trúc Sune và kế hoạch host web Cloudflare. Giữ nguyên frontend và thay đổi chưa commit ở playlist. Chỉ cập nhật proposal trong đợt này, không dùng credential hoặc gọi live tools qua HTTP, không deploy/cài dịch vụ trên host.

## Điều phối

| ID | Chủ sở hữu | Đầu ra | Phạm vi ghi | Trạng thái |
| --- | --- | --- | --- | --- |
| P01 | pikamc_review | Facts/unknowns MCP upstream, mapping needs | Chỉ đọc, credential không được echo/use | accepted |
| P02 | cloudflare_review | Official CF research + topology options | Chỉ đọc | accepted |
| P03 | main | Tích hợp deployment proposal/contract context | docs/backend/ARCHITECTURE.md, API_CONTRACT.md, README.md, PIKAMC_CLOUDFLARE.md và log này | accepted |
| P04 | cloudflare_review tái sử dụng | Rà soát draft thật và re-review | Chỉ đọc, chờ draft P03 | accepted |

Không subagent nào được tạo agent cấp tiếp, sửa branch/worktree, commit/push/deploy. Source README chứa secret tiếp tục ignored; không copy token hoặc hostname nội bộ vào public docs. Mỗi file một chủ sở hữu, main giữ quyền sửa toàn bộ docs ở đợt này.

## Quan sát và quyết định

- Người dùng đã xác nhận Minecraft/MCP trên host PikaMC và muốn Cloudflare cho web; chưa xác nhận SSH/service permissions, domain/zone, MCP protocol/tool schemas hoặc vị trí backend.
- README mô tả public HTTP Bearer; transport dùng tên mơ hồ; ping/setup idempotence không chứng minh read Minecraft/capability/command dedupe. Không gọi endpoint/token.
- Sune cần outbound MCP client adapter riêng với canonical mapping; public facade inbound là milestone khác. Browser không giữ upstream credential.
- Phương án A có điều kiện: Workers Static Assets + Worker same-origin proxy + Access/Tunnel → Node/Fastify/PostgreSQL/durable worker trên host có quyền. Phương án B: native Workers backend cần thiết kế lại runtime/job/persistence trước skeleton.
- Đã hỏi async người dùng về quyền host và backend placement; chưa suy ra consent từ thời gian không có phản hồi. Proposal giữ cả hai phương án cho tới câu trả lời.
- Đã kiểm tra count/kích thước asset local: 88 frontend files, max 14,482,457 bytes; chưa chạy Cloudflare deployment/browser regression.

## Kiểm chứng

- P01/P02 trả kết quả chỉ đọc; main đọc các báo cáo và đối chiếu source/official docs trước tích hợp.
- P04 review đề nghị explicit redirect manual và đồng nhất version title v0.2; main sửa và re-review xác nhận pass. Link asset limits đổi thành page hỗ trợ trực tiếp claim. Không còn finding trong phạm vi proposal.
- Node check 5 backend docs + root README + run log: 42 link local tồn tại/thuộc publish set, một JSON example parse thành công; credential literal và hostname nội bộ lấy từ reference không có trong các tệp này. Không xuất giá trị secret trong kiểm chứng.
- SHA-256 và count: toàn bộ 88 frontend files giữ nguyên baseline, gồm playlist dirty. `git diff --check` không có lỗi whitespace.
- README reference tiếp tục ignored và không có trong `git ls-files`; frontend không được stage. Main chỉ stage 5 tệp thuộc đợt này, kiểm tra cached diff trước commit/push.
- Chưa chạy gateway/auth/SSE/Cloudflare hoặc MCP live; chưa có secure upstream route/tool catalog. Hai câu hỏi host permissions/backend placement vẫn dành cho người dùng, không được suy ra đã chốt.

Main commit phần hoàn tất với message `Refine Sune deployment for PikaMC MCP and Cloudflare`, push origin/main và đối chiếu SHA remote. Kết quả Git được báo trong câu trả lời bàn giao, không ghi hash tự tham chiếu vào tài liệu.
