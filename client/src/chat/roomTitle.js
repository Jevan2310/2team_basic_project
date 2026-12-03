// 화면에 보이는 방 제목. 채널(단체방)은 #, 부서방은 🏢 를 붙이고, 1:1 방(상대 이름)·봇 방은 이름 그대로
export function roomTitle(room) {
  if (room.type === 'department') return `🏢 ${room.name}`;
  return room.type === 'direct' || room.type === 'bot' ? room.name : `# ${room.name}`;
}
