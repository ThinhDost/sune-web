export function parsePuppetEventLine(line) {
  if (typeof line !== 'string') return null;
  const trimmed = line.trim();
  if (!trimmed) return null;
  let parsed;
  try {
    parsed = JSON.parse(trimmed);
  } catch {
    return null;
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
  const kind = typeof parsed.event === 'string'
    ? parsed.event
    : typeof parsed.type === 'string'
      ? parsed.type
      : null;
  if (!kind) return null;
  return {
    kind,
    sceneId: typeof parsed.sceneId === 'string' ? parsed.sceneId : null,
    title: typeof parsed.title === 'string' ? parsed.title : null,
    theme: typeof parsed.theme === 'string' ? parsed.theme : null,
    actor: typeof parsed.actor === 'string' ? parsed.actor : null,
    caption: typeof parsed.caption === 'string' ? parsed.caption : null,
    reason: typeof parsed.reason === 'string' ? parsed.reason : null,
    disconnect: Boolean(parsed.disconnect)
  };
}

export function planPuppetReaction(ev) {
  if (!ev || typeof ev.kind !== 'string') return null;
  if (ev.kind === 'scene.started') {
    const title = ev.title || 'Live Event';
    return {
      speaker: 'sora',
      motion: 'jump_wave',
      particle: 'minecraft:cherry_leaves ~ ~1.4 ~ 0.6 0.6 0.6 0.04 20 force',
      chat: `Sự kiện "${title}" đã được đóng dấu Hanko! Bắt đầu diễn cục bộ (0 token AI)!`,
      followUpSpeaker: 'shiro',
      followUpChat: 'Mình đã bật khóa mobGriefing và sẵn sàng hoàn tác 1 chạm nếu cần.'
    };
  }
  if (ev.kind === 'scene.rolled_back') {
    const reason = ev.reason ? ` (${ev.reason})` : '';
    return {
      speaker: 'shiro',
      motion: 'nod_confirm',
      particle: 'minecraft:happy_villager ~ ~1.2 ~ 0.5 0.5 0.5 0.04 16 force',
      chat: `Đã dừng sự kiện và hoàn tác thế giới an toàn${reason}. BossBar và quái sự kiện đã dọn sạch.`
    };
  }
  if (ev.kind === 'scene.completed') {
    const title = ev.title || 'Live Event';
    return {
      speaker: 'shiro',
      motion: 'nod_confirm',
      particle: 'minecraft:end_rod ~ ~1.4 ~ 0.5 0.5 0.5 0.03 14 force',
      chat: `Sự kiện "${title}" đã kết thúc trọn vẹn. Thời tiết và quy tắc thế giới đã khôi phục.`
    };
  }
  if (ev.kind === 'agent.revoked') {
    return {
      speaker: 'sora',
      motion: 'panic_vanish',
      particle: 'minecraft:poof ~ ~1.1 ~ 0.5 0.6 0.5 0.05 28 force',
      chat: 'Ơ kìa?! Quyền Sora bị thu hồi 401 ngay giữa sự kiện rồi!!',
      disconnectSora: Boolean(ev.disconnect),
      followUpSpeaker: 'shiro',
      followUpChat: '401. Sora đã bị ngắt tức thì. Mình (Shiro) tiếp quản và giữ thế giới an toàn.'
    };
  }
  if (ev.kind === 'schematic.staged') {
    const title = ev.title || 'New Schematic';
    return {
      speaker: 'sora',
      motion: 'jump_wave',
      particle: 'minecraft:end_rod ~ ~1.5 ~ 0.6 0.6 0.6 0.04 20 force',
      chat: `Bản vẽ "${title}" đã xuất xong (.litematic/.schem/.nbt) và thả thẳng vào máy chủ rồi đó!`,
      followUpSpeaker: 'shiro',
      followUpChat: 'Mình đã xác thực Hanko và kiểm tra Mod Allowlist cho bản vẽ này.'
    };
  }
  return null;
}
