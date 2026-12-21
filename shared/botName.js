// AI 비서 이름 (2026-12-21): 사람마다 자기 비서 이름을 지을 수 있고 (나에게만 보임), 안 정하면 기본 이름.
// 화면(설정 · 봇 방 · 패널)과 서버(이름 저장 검사 · AI 지시문 · 첫 인사)가 같이 쓴다
export const DEFAULT_BOT_NAME = 'TAVO AI';
export const BOT_NAME_MAX = 20;

// 저장할 값: 앞뒤 빈칸 · 줄바꿈 정리. 비우면 null (= 기본 이름)
export function cleanBotName(raw) {
  const name = String(raw ?? '').replace(/\s+/g, ' ').trim();
  return name || null;
}

// 틀린 값이면 안내 문구, 괜찮으면 null
export function botNameError(raw) {
  if (raw != null && typeof raw !== 'string') return '이름은 글자로 적어 주세요.';
  const name = cleanBotName(raw);
  if (name && [...name].length > BOT_NAME_MAX) return `이름은 ${BOT_NAME_MAX}자까지예요.`;
  return null;
}

// 이 사람의 비서 이름 (user.botName 이 없으면 기본 이름)
export const botNameOf = (user) => cleanBotName(user?.botName) ?? DEFAULT_BOT_NAME;

// 봇 방 첫 인사. 서버가 처음 한 번 저장하고, 화면은 이름을 바꿔도 맞게 이 문구로 다시 그린다 (metadata.mode = 'hello')
// "민준이에요" / "TAVO AI예요" — 마지막 글자가 받침 있는 한글이면 '이에요'
const hasBatchim = (name) => {
  const code = name.charCodeAt(name.length - 1) - 0xac00;
  return code >= 0 && code <= 11171 && code % 28 !== 0;
};
export const botHello = (name) =>
  `안녕하세요, ${name}${hasBatchim(name) ? '이에요' : '예요'}.\n` +
  '공유 드라이브 문서에서 찾아 답하고, 결재 · 회의실 · 일정 같은 업무도 도와드려요. 예) "연차 신청 어떻게 해?"\n' +
  '채팅방 오른쪽 아래 🤖 를 누르면 언제든 이 대화를 열 수 있어요 (나만 보여요). 내가 볼 수 있고 봇 사용을 허용한 폴더의 문서만 읽어요.';
