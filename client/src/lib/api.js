// 서버 REST API 호출 도우미. 주소는 /api/... 만 쓰면 Vite 프록시가 서버로 넘겨 준다.
// body 가 파일(Blob)이면 그대로, 아니면 JSON 으로 보낸다.
export async function api(path, { method = 'GET', body, token } = {}) {
  const isFile = body instanceof Blob;
  const res = await fetch(`/api${path}`, {
    method,
    headers: {
      ...(body ? { 'Content-Type': isFile ? body.type : 'application/json' } : {}),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: isFile ? body : body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  // status 를 붙여 둔다 → 부른 쪽이 "로그인 만료(401)"와 "서버·네트워크 문제"를 구분할 수 있게
  // code: 서버가 붙여 준 구분 값이 있으면 (예: google_reconnect → "다시 연결" 안내)
  // 임시 비밀번호 상태(403 MUST_CHANGE_PASSWORD)면 앱 전체에 알림 → AuthContext 가 새 비밀번호 화면으로 보냄 (2026-12-09).
  // 화면마다 빨간 오류 글을 띄우는 대신 한 곳에서 처리
  if (res.status === 403 && data.code === 'MUST_CHANGE_PASSWORD') window.dispatchEvent(new Event('auth:must-change-password'));
  if (!res.ok) throw Object.assign(new Error(data.message ?? `요청 실패 (${res.status})`), { status: res.status, code: data.code });
  return data;
}
