import { config } from '../../env.js';

// 구글 로그인(OAuth 2.0)으로 "내 캘린더를 TeamTalk 이 봐도 된다"는 허락을 받는 부분.
// 라이브러리 없이 fetch 로 구글 주소 3개만 부른다: 허락 화면, 표 받기(token), 허락 취소(revoke)
//
// 흐름: 화면 "Google 연결" → 서버가 만든 허락 화면 주소로 이동 → 사용자가 허락
//      → 구글이 /api/google/callback?code=… 로 돌려보냄 → 서버가 code 를 표(token)로 바꿔 DB 에 저장

const AUTH_URL = 'https://accounts.google.com/o/oauth2/v2/auth';
const TOKEN_URL = 'https://oauth2.googleapis.com/token';
const REVOKE_URL = 'https://oauth2.googleapis.com/revoke';

// 허락받을 범위: 내 구글 이메일(누구 계정인지 보여 주기) + 캘린더 일정 보기·추가 + TeamTalk 이 만든 구글 문서만
// (calendar.events 는 일정만. 캘린더 자체를 지우거나 공유 설정을 바꾸는 권한은 받지 않는다)
// (drive.file 은 "이 앱이 만든 파일만". 사용자의 다른 구글 드라이브 파일은 보지도 못한다)
// 허락 화면에서 사용자가 둘 중 하나만 체크할 수 있다 → 받은 범위(scope)를 저장해 두고 기능마다 확인
export const CALENDAR_SCOPE = 'https://www.googleapis.com/auth/calendar.events';
export const DRIVE_SCOPE = 'https://www.googleapis.com/auth/drive.file';
const SCOPES = ['openid', 'email', CALENDAR_SCOPE, DRIVE_SCOPE];
export const hasScope = (scopeText, scope) => String(scopeText ?? '').split(' ').includes(scope);

export const isConfigured = () => Boolean(config.google.clientId && config.google.clientSecret);

// 상태 코드·안내 글·구분 코드(code)가 붙은 오류. 라우터가 그대로 화면에 돌려준다
export function googleError(status, message, code) {
  return Object.assign(new Error(message), { status, code });
}
export const reconnectError = () => googleError(409, '구글 연결이 끊겼거나 권한이 모자라요. 구글 계정을 다시 연결해 주세요.', 'google_reconnect');

// 허락 화면 주소. state: 누가 시작했는지 (돌아왔을 때 그 사람에게 저장하려고, 서버가 서명한 값)
// redirectUri: 구글이 돌려보낼 주소 (google.routes.js 가 정함). 콘솔의 "승인된 리디렉션 URI"와 글자 하나까지 같아야 함
export function buildAuthUrl(state, redirectUri) {
  const params = new URLSearchParams({
    client_id: config.google.clientId,
    redirect_uri: redirectUri,
    response_type: 'code',
    scope: SCOPES.join(' '),
    access_type: 'offline', // refresh token 도 달라 (1시간 뒤에도 다시 로그인 없이 쓰려고)
    prompt: 'consent', // 다시 연결할 때도 refresh token 을 꼭 받게 허락 화면을 매번 띄움
    include_granted_scopes: 'true',
    state,
  });
  return `${AUTH_URL}?${params}`;
}

async function postForm(url, params) {
  let res;
  try {
    res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams(params),
      signal: AbortSignal.timeout(10_000),
    });
  } catch {
    throw googleError(502, '구글 서버에 연결하지 못했어요. 잠시 뒤 다시 시도해 주세요.', 'google_unreachable');
  }
  const data = await res.json().catch(() => ({}));
  return { ok: res.ok, data };
}

// id_token(구글이 준 서명된 신분증)의 가운데 부분에서 이메일만 꺼낸다.
// 방금 구글 서버에서 https 로 직접 받은 값이라 서명 검사는 생략한다 (화면에 보여 주는 용도만)
function emailFromIdToken(idToken) {
  try {
    const part = idToken.split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
    const payload = JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(part.padEnd(Math.ceil(part.length / 4) * 4, '=')), (ch) => ch.charCodeAt(0))));
    return typeof payload.email === 'string' ? payload.email.slice(0, 255) : null;
  } catch {
    return null;
  }
}

// 돌아온 code → { accessToken, expiresIn, refreshToken, scope, email }
export async function exchangeCode(code, redirectUri) {
  const { ok, data } = await postForm(TOKEN_URL, {
    code,
    client_id: config.google.clientId,
    client_secret: config.google.clientSecret,
    redirect_uri: redirectUri,
    grant_type: 'authorization_code',
  });
  if (!ok || !data.access_token) throw googleError(502, '구글에서 연결 허락을 받아 오지 못했어요.', 'google_exchange');
  return {
    accessToken: data.access_token,
    expiresIn: Number(data.expires_in) || 3600,
    refreshToken: data.refresh_token ?? null,
    scope: String(data.scope ?? ''),
    email: data.id_token ? emailFromIdToken(data.id_token) : null,
  };
}

// refresh token → 새 access token (1시간짜리). 사용자가 구글에서 허락을 취소했거나 만료됐으면 다시 연결해야 함
export async function refreshAccessToken(refreshToken) {
  const { ok, data } = await postForm(TOKEN_URL, {
    refresh_token: refreshToken,
    client_id: config.google.clientId,
    client_secret: config.google.clientSecret,
    grant_type: 'refresh_token',
  });
  if (!ok) {
    if (data.error === 'invalid_grant') throw reconnectError();
    throw googleError(502, '구글에서 출입증을 새로 받지 못했어요. 잠시 뒤 다시 시도해 주세요.', 'google_refresh');
  }
  return { accessToken: data.access_token, expiresIn: Number(data.expires_in) || 3600, refreshToken: data.refresh_token ?? null };
}

// 연결 끊기: 구글 쪽 허락도 취소 (실패해도 우리 DB 에서는 지운다)
export async function revokeToken(token) {
  try {
    await postForm(REVOKE_URL, { token });
  } catch {
    // 구글에 못 닿아도 괜찮음. 사용자는 https://myaccount.google.com/permissions 에서 직접 지울 수 있다
  }
}
