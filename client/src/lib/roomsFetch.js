import { api } from './api.js';

// 채팅방 목록 GET /api/rooms 를 여러 곳(왼쪽 채널 목록 useRooms · 채팅 팝업 RoomList · 안 읽은 수 UnreadProvider)이 같이 씀
// 거의 동시에 부르면 요청 하나를 같이 기다리고, 끝난 뒤 잠깐(FRESH_MS)은 그 결과를 그대로 돌려줌
//   (예전엔 화면을 열 때 같은 목록을 3~5번 따로 받았고, 배포 환경에선 한 번에 0.8초씩 걸렸다)
// 방이 바뀐 걸 알고 다시 받을 때는 fresh: true (기억한 결과를 쓰지 않음)
const FRESH_MS = 2000;
let shared = null; // { token, at, promise }

export function fetchRooms(token, { fresh = false } = {}) {
  const now = Date.now();
  if (!fresh && shared && shared.token === token && (shared.pending || now - shared.at < FRESH_MS)) return shared.promise;
  const entry = { token, at: now, pending: true };
  entry.promise = api('/rooms', { token }).then(
    (d) => {
      entry.pending = false;
      entry.at = Date.now();
      return d;
    },
    (err) => {
      entry.pending = false;
      if (shared === entry) shared = null; // 실패한 결과는 기억하지 않음
      throw err;
    },
  );
  shared = entry;
  return entry.promise;
}
