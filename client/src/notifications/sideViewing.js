// 가운데 방 말고도 지금 화면에 열려 있는 방 (예: 채팅방 오른쪽 AI 봇 패널, 2026-12-16)
// 그 방 새 글은 알림 띠 · 안 읽은 숫자를 안 띄운다 (UnreadProvider 가 읽고, MainPage 가 넣고 뺌)
export const sideViewing = new Set();
