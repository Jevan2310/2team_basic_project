import { getEnv, getStore, waitUntil } from '../env.js';

// Express 판 socket/io.js 의 getIo() 와 같은 모양:
//   getIo().emit('event', data)                    → 접속한 모두
//   getIo().to('user:3' | ['room:1', 'user:2']).emit(…) → 그 대상만
//   getIo().in('user:3').socketsLeave('room:1')     → 그 사람 탭들을 방 수신에서 뺌
// Worker(API) 에서 부르면 Durable Object 로 넘기고(응답 뒤에도 끝까지), Durable Object 안에서 부르면 바로 보낸다.

export const REALTIME_NAME = 'global'; // 지금은 Durable Object 하나가 모든 접속을 맡는다

export function realtimeStub(env = getEnv()) {
  return env.REALTIME.get(env.REALTIME.idFromName(REALTIME_NAME));
}

function send(targets, event, data) {
  const local = getStore()?.realtime; // Durable Object 안이면 그 객체
  if (local) return local.broadcast(targets, event, data);
  return waitUntil(realtimeStub().broadcast(targets, event, data));
}

// 어떤 사람(user:N)의 모든 탭을 방(room:N) 수신에서 빼기 (방을 나갔거나 부서가 바뀌었을 때)
function leave(target, room) {
  const userId = Number(String(target).replace('user:', ''));
  const roomId = Number(String(room).replace('room:', ''));
  const local = getStore()?.realtime;
  if (local) return local.leaveRoom(userId, roomId);
  return waitUntil(realtimeStub().leaveRoom(userId, roomId));
}

export function getIo() {
  return {
    emit: (event, data) => send('all', event, data),
    to: (target) => {
      const targets = (Array.isArray(target) ? target : [target]).filter(Boolean);
      return {
        // 빈 목록이면 아무에게도 보내지 않음 (Socket.IO 는 빈 to() 가 "모두"였던 것 주의 → 여기선 안전하게 아무도)
        emit: (event, data) => (targets.length ? send(targets, event, data) : Promise.resolve()),
      };
    },
    in: (target) => ({ socketsLeave: (room) => leave(target, room) }),
  };
}

// 지금 접속해 있는 사람 id 목록, 신호가 끊긴 소켓은 뺀 것 (관리자 페이지 '사용자' 탭)
export async function activeUserIds() {
  const local = getStore()?.realtime;
  return local ? local.activeUserIds() : realtimeStub().activeUserIds();
}

// 지금 접속해 있는 사람 id 목록 (Socket.IO 의 fetchSockets 대신)
export async function onlineUserIds() {
  const local = getStore()?.realtime;
  return local ? local.onlineUserIds() : realtimeStub().onlineUserIds();
}
