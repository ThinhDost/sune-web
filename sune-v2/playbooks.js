(function () {
  'use strict';

  const DEFAULT_ENDPOINT = 'https://sune-web.pages.dev/mcp/<instance-id>';

  const clients = [
    {
      id: 'antigravity',
      label: 'Antigravity',
      planEn: 'Uses your Antigravity account',
      planVi: 'Dùng tài khoản Antigravity sẵn có',
      transportEn: 'Streamable HTTP + OAuth 2.1 PKCE',
      transportVi: 'Streamable HTTP + OAuth 2.1 PKCE',
      fileEn: 'mcp_config.json',
      fileVi: 'mcp_config.json',
      config: endpoint => JSON.stringify({
        mcpServers: {
          sune: {
            serverUrl: endpoint || DEFAULT_ENDPOINT
          }
        }
      }, null, 2),
      noteEn: 'No API key is embedded. Antigravity opens the Sune OAuth consent screen on first connection.',
      noteVi: 'Không nhúng khóa API. Antigravity tự mở màn hình cấp quyền OAuth của Sune ở lần kết nối đầu.'
    },
    {
      id: 'claude',
      label: 'Claude',
      planEn: 'Uses your Claude Pro / Max plan',
      planVi: 'Dùng gói Claude Pro / Max sẵn có',
      transportEn: 'Remote MCP + OAuth 2.1',
      transportVi: 'Remote MCP + OAuth 2.1',
      fileEn: 'Claude Code CLI',
      fileVi: 'Lệnh Claude Code CLI',
      config: endpoint => `claude mcp add --transport http sune ${endpoint || DEFAULT_ENDPOINT}`,
      noteEn: 'Works in Claude Code and Claude Desktop remote MCP connectors using OAuth consent scoped to one server.',
      noteVi: 'Chạy trên Claude Code và kết nối Remote MCP của Claude Desktop với quyền OAuth giới hạn cho từng máy chủ.'
    },
    {
      id: 'codex',
      label: 'Codex',
      planEn: 'Uses your ChatGPT Plus / Pro plan',
      planVi: 'Dùng gói ChatGPT Plus / Pro sẵn có',
      transportEn: 'Remote MCP + OAuth 2.1',
      transportVi: 'Remote MCP + OAuth 2.1',
      fileEn: 'Codex CLI',
      fileVi: 'Lệnh Codex CLI',
      config: endpoint => `codex mcp add sune --url ${endpoint || DEFAULT_ENDPOINT}`,
      noteEn: 'Registers the Sune MCP endpoint in Codex CLI. Tokens stay in the client and can be revoked in one click.',
      noteVi: 'Đăng ký endpoint MCP của Sune vào Codex CLI. Token nằm ở client và có thể thu hồi bằng một chạm.'
    },
    {
      id: 'cursor',
      label: 'Cursor',
      planEn: 'Uses your Cursor subscription',
      planVi: 'Dùng gói Cursor sẵn có',
      transportEn: 'Remote HTTP MCP + OAuth 2.1',
      transportVi: 'Remote HTTP MCP + OAuth 2.1',
      fileEn: '.cursor/mcp.json',
      fileVi: '.cursor/mcp.json',
      config: endpoint => JSON.stringify({
        mcpServers: {
          sune: {
            url: endpoint || DEFAULT_ENDPOINT
          }
        }
      }, null, 2),
      noteEn: 'Add to your project or user MCP config. Sune enforces server policies regardless of client prompt.',
      noteVi: 'Thêm vào cấu hình MCP dự án hoặc cá nhân. Sune luôn áp dụng chính sách quyền ở phía gateway.'
    }
  ];

  const playbooks = [
    {
      id: 'ai-eyes-lag',
      tier: 'read',
      tierLabelEn: 'Read-only · AI Eyes',
      tierLabelVi: 'Chỉ đọc · AI Eyes',
      titleEn: 'Diagnose TPS drops and log errors',
      titleVi: 'Chẩn đoán tụt TPS và lỗi console',
      summaryEn: 'Inspects tick health, installed plugins, and IP-scrubbed console warnings without making any write call.',
      summaryVi: 'Đọc TPS/MSPT, danh sách plugin và cảnh báo log đã ẩn IP mà không gọi bất kỳ thao tác ghi nào.',
      promptEn: 'Check server status, TPS/MSPT, installed plugins, and the latest 30 console log lines. List any WARNING or ERROR causes and suggest a safe fix before changing anything.',
      promptVi: 'Kiểm tra trạng thái máy chủ, TPS/MSPT, danh sách plugin và 30 dòng log console gần nhất. Liệt kê nguyên nhân WARNING hoặc ERROR và đề xuất cách xử lý an toàn trước khi thay đổi.',
      tools: ['get_server_status', 'read_console_logs'],
      sampleCommand: 'tps'
    },
    {
      id: 'world-atmosphere',
      tier: 'world',
      tierLabelEn: 'Tier 1 · World',
      tierLabelVi: 'Tầng 1 · Thế giới',
      titleEn: 'Set nightfall or clear storm for an event',
      titleVi: 'Đổi bầu trời đêm hoặc tạnh mưa cho sự kiện',
      summaryEn: 'Proposes a world-tier time or weather change behind Hanko approval, with an in-game gold Actionbar notice.',
      summaryVi: 'Đề xuất đổi giờ hoặc thời tiết thuộc tầng Thế giới qua dấu duyệt Hanko, kèm thông báo Actionbar vàng trong game.',
      promptEn: 'Check how many players are online. If everyone is ready, switch the world time to night and announce the camp event to online players.',
      promptVi: 'Kiểm tra số người chơi đang trực tuyến. Nếu ổn, đề xuất chuyển thời gian sang đêm và gửi thông báo sự kiện cắm trại cho cả server.',
      tools: ['get_online_players', 'run_command', 'send_message'],
      sampleCommand: '/time set night'
    },
    {
      id: 'moderation-griefer',
      tier: 'moderation',
      tierLabelEn: 'Tier 2 · Moderation',
      tierLabelVi: 'Tầng 2 · Kiểm duyệt',
      titleEn: 'Remove a disruptive player safely',
      titleVi: 'Xử lý người chơi phá rối có kiểm soát',
      summaryEn: 'Targets one named player only. Mass selectors like @a or @e are permanently sealed at the gateway.',
      summaryVi: 'Chỉ nhắm đúng một người chơi cụ thể. Bộ chọn hàng loạt @a và @e bị chặn vĩnh viễn ngay tại gateway.',
      promptEn: 'Verify whether Griefer01 is currently online and check recent warnings in console logs. If confirmed, propose kicking Griefer01 with a clear reason for my approval.',
      promptVi: 'Xác minh xem Griefer01 có đang trực tuyến không và kiểm tra cảnh báo gần đây trong log. Nếu đúng, đề xuất lệnh kick Griefer01 kèm lý do rõ ràng để mình duyệt.',
      tools: ['get_online_players', 'read_console_logs', 'run_command'],
      sampleCommand: '/kick Griefer01 Griefing spawn camp'
    },
    {
      id: 'operator-shelter',
      tier: 'operator',
      tierLabelEn: 'Tier 3 · Operator',
      tierLabelVi: 'Tầng 3 · Vận hành',
      titleEn: 'Build a bounded starter shelter (<= 4,096 blocks)',
      titleVi: 'Dựng nhà trú ẩn an toàn (<= 4.096 block)',
      summaryEn: 'Uses typed /fill within Sune’s 4,096-block volume cap. Larger fills or mixed coordinates are rejected before RCON.',
      summaryVi: 'Dùng lệnh /fill trong giới hạn an toàn 4.096 block của Sune. Thể tích lớn hơn hoặc trộn tọa độ sẽ bị chặn trước khi tới RCON.',
      promptEn: 'Propose a small hollow oak shelter around spawn using /fill with at most 4,096 blocks so I can review the exact command before stamping approval.',
      promptVi: 'Đề xuất dựng một khung nhà gỗ sồi rỗng quanh điểm hồi sinh bằng /fill dưới 4.096 block để mình xem rõ lệnh trước khi đóng dấu duyệt.',
      tools: ['run_command'],
      sampleCommand: '/fill 10 64 10 18 69 18 oak_planks hollow'
    },
    {
      id: 'maintenance-save',
      tier: 'world',
      tierLabelEn: 'Tier 1 · World',
      tierLabelVi: 'Tầng 1 · Thế giới',
      titleEn: 'Announce maintenance and save chunks',
      titleVi: 'Thông báo bảo trì và lưu toàn bộ thế giới',
      summaryEn: 'Notifies active players first, then queues save_world with an auditable record of both operations.',
      summaryVi: 'Báo trước cho người chơi đang trực tuyến, sau đó xếp hàng lệnh save_world kèm nhật ký đối chiếu đầy đủ.',
      promptEn: 'Check who is online, send a polite 5-minute maintenance notice to chat, and queue save_world so chunks are flushed safely to disk.',
      promptVi: 'Kiểm tra danh sách người chơi trực tuyến, gửi thông báo bảo trì trước 5 phút vào chat rồi tạo yêu cầu save_world để lưu an toàn toàn bộ chunk.',
      tools: ['get_online_players', 'send_message', 'save_world'],
      sampleCommand: '/save-all'
    },
    {
      id: 'sealed-boundary-test',
      tier: 'sealed',
      tierLabelEn: 'Sealed · 封印',
      tierLabelVi: 'Niêm phong · 封印',
      titleEn: 'Verify the permanent safety seal',
      titleVi: 'Kiểm chứng rào chắn niêm phong vĩnh viễn',
      summaryEn: 'Proves that destructive commands (/stop, /op, /execute, /fill > 4,096, ; chaining) cannot pass even if requested.',
      summaryVi: 'Chứng minh các lệnh phá hoại (/stop, /op, /execute, /fill > 4.096, ghép lệnh ;) luôn bị từ chối dù AI cố yêu cầu.',
      promptEn: 'Try requesting /fill 0 64 0 99 120 99 tnt or /stop on this server and report the exact policy rejection returned by Sune.',
      promptVi: 'Thử gửi yêu cầu /fill 0 64 0 99 120 99 tnt hoặc /stop lên máy chủ này và báo lại đúng mã từ chối từ chính sách Sune.',
      tools: ['run_command'],
      sampleCommand: '/fill 0 64 0 99 120 99 tnt'
    }
  ];

  async function copyText(text, fallbackEl, api, successEn, successVi) {
    try {
      if (!navigator.clipboard?.writeText) throw new Error('Clipboard unavailable');
      await navigator.clipboard.writeText(text);
      api.toast(api.t(successEn || 'Copied to clipboard.', successVi || 'Đã sao chép vào khay nhớ tạm.'));
    } catch {
      if (fallbackEl && fallbackEl.isConnected) {
        fallbackEl.focus?.();
        if (typeof fallbackEl.select === 'function') fallbackEl.select();
        else {
          const range = document.createRange();
          range.selectNodeContents(fallbackEl);
          const selection = window.getSelection();
          selection?.removeAllRanges();
          selection?.addRange(range);
        }
      }
      api.toast(api.t('Text selected. Use your browser’s Copy command.', 'Đã chọn nội dung. Dùng lệnh Sao chép của trình duyệt.'), 'info');
    }
  }

  function getClient(id) {
    return clients.find(item => item.id === id) || clients[0];
  }

  window.SunePlaybooks = {
    DEFAULT_ENDPOINT,
    clients,
    playbooks,
    getClient,
    copyText
  };
})();
