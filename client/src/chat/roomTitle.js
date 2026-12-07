// 방 이름 앞 이모지(📢 💬 등)는 화면에서 뺀다 (2026-12-07 점검: "이모지 다 삭제"). DB 의 이름은 그대로
export function cleanName(name = '') {
  return name.replace(/^[\p{Extended_Pictographic}️‍\s]+/u, '') || name;
}

// 화면에 보이는 방 제목. 채널(단체방)은 #, 1:1 방(상대 이름)·봇 방·부서방은 이름 그대로
export function roomTitle(room) {
  const name = cleanName(room.name);
  return room.type === 'group' ? `# ${name}` : name;
}
