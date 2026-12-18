import { useEffect, useState } from 'react';
import { api } from './api.js';
import { socket } from './socket.js';

// 승인을 기다리는 가입 요청 수 (2026-12-18 포너) — 관리자 페이지 '사용자' 탭 · 아이콘 줄의 빨간 숫자
// 처음에 한 번 묻고, 그 뒤로는 서버가 요청이 생기거나 처리될 때 보내는 'admin:signups' { count } 로 맞춘다 (useResetCount 와 같은 방식).
// owner: 최종 관리자일 때만 숫자를 보여 줌 — 승인 · 거절은 최종 관리자만 할 수 있어서, 관리자에게 빨간 숫자는 "할 일"이 아님
//        (관리자도 사용자 탭에서 목록은 볼 수 있음)
export function useSignupCount(token, owner) {
  const [count, setCount] = useState(0);
  useEffect(() => {
    if (!owner) return undefined;
    let cancelled = false;
    api('/admin/signup-requests/count', { token })
      .then((d) => !cancelled && setCount(d.count))
      .catch(() => {}); // 숫자는 보조 정보라 실패해도 조용히
    const onCount = (d) => setCount(Number(d?.count ?? 0));
    socket.on('admin:signups', onCount);
    return () => {
      cancelled = true;
      socket.off('admin:signups', onCount);
    };
  }, [token, owner]);
  return owner ? count : 0;
}
