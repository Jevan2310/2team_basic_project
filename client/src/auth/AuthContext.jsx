import { useCallback, useEffect, useState } from 'react';
import { AuthContext } from './useAuth.js';
import { api } from '../lib/api.js';
import { socket } from '../lib/socket.js';
import { setCompany, clearCompany } from '../lib/company.js';
import { getTrust, setTrust, clearTrust, touchDue, markTouched } from './trustStore.js'; // 기억된 브라우저 (로그인 2차 인증 건너뛰기, 2026-12-18)

const TOKEN_KEY = 'chat.token';

// ── 로그인 유지 (2026-12-17) ──
// 로그인 화면의 "로그인 유지" 체크 → 서버가 토큰에 rem: 1 을 넣고 30일짜리로 준다 (worker auth.service signToken).
//   체크 안 함: 브라우저를 닫으면 로그아웃 (아래 세션 쿠키). 켜 둔 동안은 아무것도 안 해도 유지
//   체크함:     브라우저를 닫아도 유지. 7일 동안 아무 동작이 없으면 로그아웃, 계속 써도 30일(토큰 기간)이 지나면 다시 로그인
// 예전(2026-12-11~)의 "1시간 동안 동작이 없으면 로그아웃"은 뺐다 — 채팅 앱이라 창을 띄워 두고 다른 일을 하는 게 보통이고,
// 로그아웃되면 그사이 온 메시지 알림을 못 받음. 자리 비움은 컴퓨터 화면 잠금이 맡을 일

// ── 체크 안 함: 브라우저를 완전히 닫으면 로그아웃 (2026-12-11) ──
// 토큰은 그대로 localStorage 에 둔다 → 같은 브라우저의 새 탭·탭 전환에서는 로그인이 유지된다.
// 대신 "브라우저가 켜져 있는 동안만" 살아 있는 세션 쿠키(만료일 없는 쿠키)를 표시로 같이 둔다.
//   - 세션 쿠키는 같은 브라우저의 모든 탭이 같이 쓰고, 브라우저를 완전히 끄면 브라우저가 지운다.
//   - 앱을 열 때 토큰은 있는데 이 쿠키가 없다 = 브라우저를 껐다 켠 것 → 저장된 토큰을 지우고 로그인 화면으로.
// 한계: 크롬 "중단한 위치에서 계속하기" 처럼 브라우저가 세션을 복원하는 설정이면 세션 쿠키도 되살아나서 안 풀린다 (웹에서 막을 수 없음).
// 서버로 보내는 쿠키가 아니라 화면에서만 읽는 표시라서 값에는 아무 정보도 없다 ('1').
const ALIVE_COOKIE = 'tt_alive';

function hasAliveCookie() {
  try {
    return document.cookie.split('; ').some((c) => c === `${ALIVE_COOKIE}=1`);
  } catch {
    return true; // 쿠키를 못 읽는 환경이면 예전처럼 (로그인 유지) 동작
  }
}

function setAliveCookie(on) {
  try {
    const secure = location.protocol === 'https:' ? '; Secure' : '';
    // Expires/Max-Age 를 안 주면 세션 쿠키 (브라우저 종료 시 삭제). 지울 때는 Max-Age=0
    document.cookie = on ? `${ALIVE_COOKIE}=1; Path=/; SameSite=Lax${secure}` : `${ALIVE_COOKIE}=; Path=/; Max-Age=0; SameSite=Lax${secure}`;
  } catch {
    // 쿠키가 막힌 브라우저면 표시를 못 남김 → 다음에 열 때 hasAliveCookie 가 false 라 다시 로그인하게 된다
  }
}

// ── 체크함: 7일 동안 아무 동작이 없으면 로그아웃 ──
// "마지막 동작 시각"을 localStorage 에 적어 두고 모든 탭이 같이 본다 → 어느 탭에서든 움직이면 전체가 연장된다.
// 동작 = 마우스 움직임·클릭·키보드·휠·터치. 가만히 열어 두기만 한 탭이나 알림·소켓 같은 백그라운드 통신은 동작으로 치지 않는다.
// 앱을 열 때(readToken) + 30초마다 + 탭으로 돌아왔을 때 확인. 토큰 기간(30일)이 지난 것도 같이 본다 (expired)
// ※ "동작 없음"을 서버가 아니라 화면에서 재는 이유: 서버가 재려면 쓰는 중에 토큰을 자꾸 새로 받아야 하고,
//   그때마다 토큰을 쓰는 화면들이 다시 불러와서 깜빡인다
export const IDLE_LIMIT_MS = 7 * 24 * 60 * 60 * 1000;
const ACTIVE_KEY = 'tt.lastActive';
const ACTIVE_WRITE_GAP_MS = 15 * 1000; // 마우스를 움직일 때마다 저장하지 않게 15초에 한 번만
const IDLE_CHECK_MS = 30 * 1000;
// 로그아웃 이유는 탭마다 (sessionStorage): 새로고침해도 로그인 화면의 안내 문구가 남아 있게
const REASON_KEY = 'tt.logoutReason';
export const IDLE_MESSAGE = '7일 동안 쓰지 않아 로그아웃되었어요. 다시 로그인해 주세요.';
// 토큰 기간이 끝남 (로그인 유지는 30일, 아니면 7일)
export const EXPIRED_MESSAGE = '로그인 기간이 끝났어요. 다시 로그인해 주세요.';
// 같은 종류(PC · 모바일)의 다른 기기에서 같은 아이디로 로그인하면 여기는 로그아웃 (2026-12-18: 한 계정 PC 1대 · 모바일 1대)
export const REPLACED_MESSAGE = '다른 기기에서 같은 계정으로 로그인해서 로그아웃되었어요. (PC 1대 · 모바일 1대까지)';
// 관리자 페이지 '사용자' 탭의 강제 로그아웃 (2026-12-17)
export const FORCED_MESSAGE = '관리자가 로그아웃시켰어요. 다시 로그인해 주세요.';
// 설정 › 보안 › 로그인된 기기에서 본인이 이 로그인을 끝냄 (2026-12-18, 중복 로그인 허용)
export const REVOKED_MESSAGE = '다른 기기에서 이 로그인을 끝냈어요. 다시 로그인해 주세요.';
const REASON_MESSAGES = { idle: IDLE_MESSAGE, expired: EXPIRED_MESSAGE, replaced: REPLACED_MESSAGE, forced: FORCED_MESSAGE, revoked: REVOKED_MESSAGE };

// 서버에도 로그아웃을 알린다 (2026-12-17) → 세션을 끝내고, 관리자 페이지의 접속 상태 · 로그인 기록이 맞게 남는다.
//   reason: logout 버튼 · idle 로그인 유지 중 7일 동안 안 씀 · closed 브라우저를 껐다 켬
// 답은 기다리지 않는다: 실패해도(네트워크 끊김 등) 이 브라우저에서는 이미 로그아웃됨. keepalive: 바로 창을 닫아도 보내지게.
// api() 를 안 쓰는 이유: 이미 끝난 세션이라는 401 이 "로그아웃 안내"로 이어지지 않게
function tellLogout(token, reason) {
  if (!token) return;
  try {
    fetch('/api/auth/logout', {
      method: 'POST',
      keepalive: true,
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ reason }),
    }).catch(() => {});
  } catch {
    // 못 보내도 로그아웃은 그대로
  }
}

// 토큰 안의 값 꺼내기 → { sid, rem, exp }. 서명 확인은 서버가 하고, 화면은 "내 세션인지 · 로그인 유지인지 · 기간"만 본다
function tokenClaims(token) {
  try {
    const part = token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
    return JSON.parse(atob(part)) ?? {};
  } catch {
    return {};
  }
}
const tokenSid = (token) => tokenClaims(token).sid ?? null;
const isKept = (token) => tokenClaims(token).rem === 1; // 로그인 유지로 받은 토큰
// 토큰 기간이 지났나 (exp 는 초). 값이 없으면 지나지 않은 것으로 (서버가 최종 판단)
function isExpired(token, now = Date.now()) {
  const { exp } = tokenClaims(token);
  return typeof exp === 'number' && exp * 1000 <= now;
}

function readLastActive() {
  try {
    return Number(localStorage.getItem(ACTIVE_KEY)) || 0;
  } catch {
    return 0;
  }
}

function markActive(now = Date.now()) {
  try {
    localStorage.setItem(ACTIVE_KEY, String(now));
  } catch {
    // 저장이 막혀 있으면 동작 시각을 못 남김 → isIdle 이 "기록 없음"으로 보고 로그아웃시키지 않는다
  }
}

// 기록이 없으면(이 기능 전에 로그인해 둔 사람) 동작 없음으로 치지 않는다. 로그인 유지 토큰에만 쓴다
function isIdle(now = Date.now()) {
  const last = readLastActive();
  return last > 0 && now - last >= IDLE_LIMIT_MS;
}

function saveReason(reason) {
  try {
    if (reason) sessionStorage.setItem(REASON_KEY, reason);
    else sessionStorage.removeItem(REASON_KEY);
  } catch {
    // 못 남기면 안내 문구만 안 보임 (로그아웃은 그대로)
  }
}

// 탭끼리 나누는 로그아웃 이유 (localStorage, 몇 초만 유효). 한 탭이 이유가 있는 로그아웃을 하면
// 토큰이 지워져서 다른 탭들에 storage 이벤트가 가는데, 그 탭들이 이걸 보고 같은 안내를 띄운다
const SHARED_REASON_KEY = 'tt.logoutReasonShared';
function shareReason(reason) {
  try {
    localStorage.setItem(SHARED_REASON_KEY, JSON.stringify({ reason, at: Date.now() }));
  } catch {
    // 못 남기면 다른 탭은 안내 없이 로그아웃만
  }
}
function sharedReason() {
  try {
    const { reason, at } = JSON.parse(localStorage.getItem(SHARED_REASON_KEY) ?? 'null') ?? {};
    return Date.now() - at < 10_000 ? reason : null;
  } catch {
    return null;
  }
}

function takeReason() {
  try {
    return REASON_MESSAGES[sessionStorage.getItem(REASON_KEY)] ?? '';
  } catch {
    return '';
  }
}

// 저장된 토큰을 그대로 (검사 없이) 읽기
function readStoredToken() {
  try {
    return localStorage.getItem(TOKEN_KEY);
  } catch {
    return null;
  }
}

function readToken() {
  try {
    const token = localStorage.getItem(TOKEN_KEY);
    // 토큰 기간이 끝났으면 → 로그아웃 + 안내 (서버에 알릴 수 없음: 만료된 토큰이라 누구인지 모름)
    if (token && isExpired(token)) {
      writeToken(null);
      saveReason('expired');
      return null;
    }
    const kept = token && isKept(token);
    // 로그인 유지가 아닌데 "켜져 있음" 표시가 없으면 브라우저를 껐다 켠 것 → 로그아웃
    if (token && !kept && !hasAliveCookie()) {
      localStorage.removeItem(TOKEN_KEY);
      clearOpenFiles();
      tellLogout(token, 'closed');
      return null;
    }
    // 로그인 유지인데 마지막 동작에서 7일이 지났으면 → 로그아웃 + 안내 문구
    if (kept && isIdle()) {
      writeToken(null);
      saveReason('idle');
      tellLogout(token, 'idle');
      return null;
    }
    if (token && !readLastActive()) markActive(); // 예전에 로그인해 둔 사람: 지금부터 잰다
    return token;
  } catch {
    return null;
  }
}

// 드라이브에서 열어 둔 파일(탭 · 나눈 칸) 기록 지우기 (2026-12-16).
// 이 기록(drive.layout.<사용자 번호>, editors/useEditorLayout.js)은 새로고침해도 탭이 그대로 있으라고 localStorage 에 두는 것이라,
// 지우지 않으면 로그아웃했다가 다시 로그인해도 열려 있던 파일이 전부 남는다. 파일 이름도 들어 있어서 같이 쓰는 컴퓨터에 남지 않게 사람 구분 없이 다 지운다.
// 폴더 펼침 · 탐색기 너비(drive.tree · drive.sidebar)는 화면 취향이라 남겨 둔다
const OPEN_FILES_PREFIX = 'drive.layout.';
function clearOpenFiles() {
  try {
    Object.keys(localStorage)
      .filter((key) => key.startsWith(OPEN_FILES_PREFIX))
      .forEach((key) => localStorage.removeItem(key));
  } catch {
    // 저장소가 막힌 브라우저면 남은 기록도 없음
  }
}

// 로그인(토큰 있음) · 로그아웃(null) 이 모두 여기를 거친다 → 열린 파일 기록도 여기서 지운다 (새로고침은 여기를 안 거쳐서 탭이 유지됨)
function writeToken(token) {
  clearOpenFiles();
  setAliveCookie(Boolean(token)); // 로그인하면 표시를 남기고, 로그아웃하면 지운다
  if (token) markActive(); // 막 로그인했으면 지금이 마지막 동작
  try {
    if (token) localStorage.setItem(TOKEN_KEY, token);
    else localStorage.removeItem(TOKEN_KEY);
  } catch {
    // 저장이 막힌 브라우저(시크릿 모드 등)면 새로고침 때 로그인이 풀린다
  }
}

// 로그인 상태(토큰·사용자)를 앱 전체에 나눠 준다. 소켓 연결도 로그인 상태를 따라간다.
export function AuthProvider({ children }) {
  const [token, setToken] = useState(readToken);
  // 로그인 화면에 띄울 안내 (예: 7일 동안 안 씀). readToken 이 먼저 불려서 이유를 남긴 뒤에 읽어야 하므로 token 다음 줄
  const [logoutNotice, setLogoutNotice] = useState(takeReason);
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(Boolean(readToken())); // 저장된 토큰이 있으면 확인하는 동안 로딩

  // 이유가 있는 로그아웃 (idle = 로그인 유지 중 7일 동안 안 씀, expired = 토큰 기간 끝, replaced = 다른 곳에서 로그인, forced = 관리자가 로그아웃시킴, ended = 다른 탭에서 로그아웃 — 안내 없음) → 로그인 화면에 안내 문구.
  // 이유를 localStorage 에도 잠깐 남겨서, 같이 로그아웃되는 다른 탭들도 같은 안내를 띄우게 (아래 storage effect)
  const kickOut = useCallback((reason) => {
    shareReason(reason);
    writeToken(null);
    saveReason(reason);
    setLogoutNotice(REASON_MESSAGES[reason] ?? '');
    setToken(null);
    setUser(null);
  }, []);

  // "다른 곳에서 로그인" 신호를 받았는데, 그 "다른 곳"이 같은 브라우저의 다른 탭이면 로그아웃 대신 새 토큰을 이어받는다
  // (그 탭이 localStorage 에 새 토큰을 이미 써 뒀음. 여기서 지워 버리면 방금 로그인한 탭까지 풀려 버림)
  // reason: 서버가 알려 준 이유 (replaced · forced · ended)
  const sessionOver = useCallback((myToken, reason = 'replaced') => {
    const stored = readStoredToken();
    if (stored && stored !== myToken) {
      setToken(stored);
      setUser(null);
      setLoading(true);
      return;
    }
    kickOut(reason);
  }, [kickOut]);

  const [retry, setRetry] = useState(0); // 서버·네트워크 문제로 내 정보를 못 받았을 때 다시 시도한 횟수

  // 새로고침 후: 저장된 토큰으로 내 정보 다시 받기
  // 토큰이 틀렸거나 만료(401)일 때만 로그아웃. 서버가 잠깐 꺼졌거나 네트워크 문제면 로그인을 유지한 채 3초 뒤 다시 시도
  useEffect(() => {
    if (!token || user) return;
    let timer;
    api('/auth/me', { token })
      .then((data) => {
        setUser(data.user);
        setLoading(false);
      })
      .catch((err) => {
        if (err.status === 401) {
          writeToken(null);
          setToken(null);
          setLoading(false);
        } else {
          timer = setTimeout(() => setRetry((n) => n + 1), 3000);
        }
      });
    return () => clearTimeout(timer);
  }, [token, user, retry]);

  // 로그인돼 있으면 소켓 연결, 로그아웃하면 끊기
  // 보안 등록 필수에 걸려 있는 동안은 연결하지 않음 → 등록해서 풀리면(securityLocked false) 다시 연결 (2026-12-18)
  const securityLocked = Boolean(user?.securityLocked);
  useEffect(() => {
    if (!token || securityLocked) return;
    socket.auth = { token };
    socket.connect();
    // 서버가 연결을 거절했을 때: 토큰 문제면 로그아웃, 서버 문제(server_busy)면 3초 뒤 다시 연결
    // (네트워크가 끊긴 경우는 socket.io 가 알아서 다시 연결한다)
    let timer;
    const onConnectError = (err) => {
      if (err.message === 'session_replaced') {
        sessionOver(token, 'replaced'); // 다른 곳에서 로그인 → 안내와 함께 로그아웃 (같은 브라우저 다른 탭이면 새 토큰 이어받기)
      } else if (err.message === 'session_forced' || err.message === 'session_revoked') {
        sessionOver(token, err.message.slice('session_'.length)); // 끊겨 있는 동안 관리자가 · 다른 기기에서 로그아웃시켰으면 다시 연결할 때 알게 됨
      } else if (err.message === 'security_required') {
        setUser((prev) => (prev ? { ...prev, securityLocked: true } : prev));
      } else if (err.message === 'unauthorized') {
        writeToken(null);
        setToken(null);
        setUser(null);
      } else if (!socket.active) {
        timer = setTimeout(() => socket.connect(), 3000);
      }
    };
    socket.on('connect_error', onConnectError);
    return () => {
      clearTimeout(timer);
      socket.off('connect_error', onConnectError);
      socket.disconnect();
    };
  }, [token, sessionOver, securityLocked]);

  const saveLogin = useCallback((data) => {
    saveReason(null); // 다시 로그인했으면 "동작 없음" 안내는 끝
    setLogoutNotice('');
    writeToken(data.token);
    setToken(data.token);
    setUser(data.user);
    setLoading(false);
  }, []);

  // remember: 로그인 화면의 "로그인 유지" 체크 (2026-12-17) → 브라우저를 닫아도 유지, 7일 안 쓰면 · 30일이 지나면 로그아웃
  // 2차 인증 (2026-12-18): 본인 확인 수단을 등록한 사람은 서버가 토큰 대신 { twoFactor } 를 준다
  //   → 여기서는 로그인하지 않고 그대로 돌려줌. 로그인 화면이 2차 인증 단계를 보여 주고 verifyTwoFactor 로 마침
  //   이 브라우저가 기억된 브라우저면(trustStore) 기억표를 같이 보내서 2차 인증을 건너뜀
  // 반환: 바로 로그인했으면 null, 2차 인증이 필요하면 { ticket, methods, emailTo, username }
  const login = useCallback(
    async (username, password, remember = false) => {
      const data = await api('/auth/login', { method: 'POST', body: { username, password, remember: Boolean(remember), trustToken: getTrust(username) ?? undefined } });
      if (data.twoFactor) return { ...data.twoFactor, username };
      saveLogin(data);
      return null;
    },
    [saveLogin],
  );

  // 2차 인증 확인 → 통과하면 로그인. 서버가 준 기억표(이 기기 = 인증된 기기, 2026-12-18 항상)를 이 아이디로 저장
  // body: { ticket, method, code? | response?, trust }
  const verifyTwoFactor = useCallback(
    async (username, body) => {
      const data = await api('/auth/2fa/verify', { method: 'POST', body });
      if (data.trustToken) setTrust(username, data.trustToken);
      saveLogin(data);
    },
    [saveLogin],
  );

  // 인증된 기기 "아직 쓰는 중" 알림 (2026-12-18): 기기 관리의 마지막 사용 · 이 로그인과 인증을 같은 기기로 묶기에 씀 (예전에는 7일 규칙 때문).
  // 12시간에 한 번쯤 서버에 알려 7일 시계를 다시 0부터 (로그인 유지의 "7일 안 쓰면 로그아웃"과 같은 기준).
  // 서버가 이미 풀렸다고 하면(7일 · 30일 지남, 해제됨) 기억표를 지움 → 다음 로그인 때 2차 인증
  const trustUser = user && !user.securityLocked && !user.mustChangePassword ? user.username : null;
  useEffect(() => {
    if (!token || !trustUser) return;
    const touch = () => {
      const trustToken = getTrust(trustUser);
      if (!trustToken || !touchDue(trustUser)) return;
      markTouched(trustUser); // 답을 기다리는 동안 다른 탭이 또 보내지 않게 먼저 표시
      api('/auth/trust/touch', { method: 'POST', token, headers: { 'X-Trust-Token': trustToken } })
        .then((r) => {
          if (r.valid === false) clearTrust(trustUser);
        })
        .catch(() => {}); // 네트워크 문제면 다음 기회에 (다음 확인까지 12시간 — 7일 규칙에는 충분)
    };
    touch();
    const timer = setInterval(touch, 60 * 60 * 1000); // 한 시간마다 "알릴 때가 됐나" 확인
    return () => clearInterval(timer);
  }, [token, trustUser]);

  // 가입 승인 (2026-12-18 포너): 보통 가입은 서버가 "요청"만 받고 토큰을 주지 않는다 (202 { pending: true, nickname })
  //   → 로그인하지 않고 { pending, nickname } 를 돌려줘서 가입 화면이 "승인을 기다려요" 안내로 바뀜.
  //   토큰이 오면(예전 방식 · 회사 만들기) 그대로 로그인
  const signup = useCallback(
    async (form) => {
      const res = await api('/auth/signup', { method: 'POST', body: form });
      if (res.pending) return { pending: true, nickname: res.nickname };
      saveLogin(res);
      return { pending: false };
    },
    [saveLogin],
  );

  // 새 회사 만들기 (멀티 테넌시, 2026-12-18): 회사 + 최종 관리자 계정을 한 번에 (회사 메일 인증 코드와 같이) → 이 브라우저의 회사를 바꾸고 바로 로그인
  const createCompany = useCallback(
    async (company, owner, emailCode) => {
      const data = await api('/platform/companies', { method: 'POST', body: { company, owner, emailCode } });
      setCompany(data.company);
      return saveLogin(data);
    },
    [saveLogin],
  );

  // 회사 코드가 없거나(예전 화면에서 쓰던 브라우저) 없어진 회사 → 로그아웃하고 로그인 화면의 회사 코드 입력으로 (lib/api.js 가 알림)
  useEffect(() => {
    const onMissing = (e) => {
      if (e.detail?.code === 'COMPANY_NOT_FOUND') clearCompany();
      writeToken(null);
      setToken(null);
      setUser(null);
      setLoading(false);
    };
    window.addEventListener('company:missing', onMissing);
    return () => window.removeEventListener('company:missing', onMissing);
  }, []);

  // 프로필을 바꿨을 때 (이 탭에서)
  const updateUser = useCallback((next) => setUser((prev) => (prev ? { ...prev, ...next } : prev)), []);

  // 다른 탭·기기에서 내 프로필을 바꿨을 때도 맞춘다
  const myId = user?.id;
  useEffect(() => {
    if (!myId) return;
    const onUserUpdated = (changed) => {
      if (changed.id === myId) updateUser(changed);
    };
    socket.on('user:updated', onUserUpdated);
    return () => socket.off('user:updated', onUserUpdated);
  }, [myId, updateUser]);

  // 서버가 "보안 설정부터"(403 SECURITY_REQUIRED)라고 하면 → securityLocked 를 켜서 RequireAuth 가 설정 › 보안으로 (2026-12-18)
  useEffect(() => {
    const onSecurity = () => updateUser({ securityLocked: true });
    window.addEventListener('auth:security-required', onSecurity);
    return () => window.removeEventListener('auth:security-required', onSecurity);
  }, [updateUser]);

  // 서버가 "새 비밀번호부터"(403 MUST_CHANGE_PASSWORD)라고 하면 → mustChangePassword 를 켜서 RequireAuth 가 /password 로 보내게 (lib/api.js 가 알림)
  useEffect(() => {
    const onMustChange = () => updateUser({ mustChangePassword: true });
    window.addEventListener('auth:must-change-password', onMustChange);
    // 내가 로그인해 있는 동안 관리자가 임시 비밀번호를 발급하면 서버가 바로 알려 줌 (recovery.service issueTempPassword)
    socket.on('account:must-change-password', onMustChange);
    return () => {
      window.removeEventListener('auth:must-change-password', onMustChange);
      socket.off('account:must-change-password', onMustChange);
    };
  }, [updateUser]);

  const logout = useCallback(() => {
    tellLogout(token, 'logout');
    shareReason(null); // 직접 누른 로그아웃은 안내 없음 → 조금 전(10초 안) 다른 이유가 남아 있으면 다른 탭에 그 안내가 뜨므로 비움
    writeToken(null);
    setToken(null);
    setUser(null);
  }, [token]);

  // 토큰 기간 끝 · (로그인 유지일 때) 7일 동작 없음 → 로그아웃 + 안내 (위 IDLE_LIMIT_MS 설명 참고)
  const loggedIn = Boolean(token);
  const kept = Boolean(token) && isKept(token);
  useEffect(() => {
    if (!loggedIn) return;
    const idleLogout = () => {
      if (!kept) return; // 로그인 유지가 아니면 동작 없음으로는 로그아웃하지 않음 (브라우저를 닫을 때만)
      tellLogout(readStoredToken(), 'idle'); // 탭이 여러 개면 먼저 알아챈 탭이 보냄 (나머지는 토큰이 이미 지워져 있음)
      kickOut('idle');
    };
    const check = () => {
      const stored = readStoredToken();
      if (stored && isExpired(stored)) return kickOut('expired');
      if (kept && isIdle()) idleLogout();
    };
    // 동작이 있으면 마지막 동작 시각을 갱신 (15초에 한 번만 저장)
    let lastWrite = 0;
    const onActivity = () => {
      const now = Date.now();
      if (now - lastWrite < ACTIVE_WRITE_GAP_MS) return;
      // 노트북을 덮어 둔 사이 7일이 지났다면, 깨어나자마자 움직인 걸로 연장되기 전에 먼저 로그아웃
      if (kept && isIdle(now)) return idleLogout();
      lastWrite = now;
      markActive(now);
    };
    const onVisible = () => document.visibilityState === 'visible' && check();
    const events = ['pointerdown', 'pointermove', 'keydown', 'wheel', 'touchstart'];
    events.forEach((e) => window.addEventListener(e, onActivity, { passive: true }));
    window.addEventListener('focus', check);
    document.addEventListener('visibilitychange', onVisible);
    const timer = setInterval(check, IDLE_CHECK_MS);
    return () => {
      events.forEach((e) => window.removeEventListener(e, onActivity));
      window.removeEventListener('focus', check);
      document.removeEventListener('visibilitychange', onVisible);
      clearInterval(timer);
    };
  }, [loggedIn, kept, kickOut]);

  // 중복 로그인: 다른 곳에서 같은 아이디로 로그인했을 때
  //  - 서버가 바로 알려 줌 (소켓 account:session-replaced { sid }) → sid 가 내 토큰 것과 다르면 로그아웃.
  //    방금 로그인한 쪽에도 같은 이벤트가 갈 수 있는데, sid 가 같으니 무시
  //  - 놓쳤더라도 다음 API 요청이 401 SESSION_REPLACED(· _FORCED · _ENDED) → lib/api.js 가 알림 → 로그아웃
  useEffect(() => {
    if (!token) return;
    const mySid = tokenSid(token);
    const onReplaced = (d) => {
      if (d?.sid && d.sid === mySid) return;
      sessionOver(token, 'replaced');
    };
    // 로그아웃 · 강제 로그아웃 (2026-12-17): 서버가 바로 그 세션의 화면에만 보냄 { sid, reason: 'forced' | 'ended' }
    const onEnded = (d) => {
      if ((d?.sid ?? null) === mySid) sessionOver(token, d?.reason);
    };
    const onApiOver = (e) => {
      if (!e.detail.token || e.detail.token === token) sessionOver(token, e.detail.reason);
    };
    socket.on('account:session-replaced', onReplaced);
    socket.on('account:session-ended', onEnded);
    window.addEventListener('auth:session-over', onApiOver);
    return () => {
      socket.off('account:session-replaced', onReplaced);
      socket.off('account:session-ended', onEnded);
      window.removeEventListener('auth:session-over', onApiOver);
    };
  }, [token, sessionOver]);

  // 다른 탭에서 로그아웃하면(직접 눌렀거나 동작 없음 · 기간 끝) 이 탭도 같이 로그아웃.
  // storage 이벤트는 "다른 탭"이 localStorage 를 바꿨을 때만 온다
  useEffect(() => {
    const onStorage = (e) => {
      if (e.key !== TOKEN_KEY) return;
      // 같은 브라우저의 다른 탭에서 새로 로그인했으면 그 토큰을 같이 쓴다 (예전 토큰은 서버에서 무효가 되니까)
      if (e.newValue) {
        setToken(e.newValue);
        setUser(null); // 새 토큰으로 내 정보 다시 받기 (위 /auth/me effect)
        setLoading(true);
        return;
      }
      // 다른 탭이 이유가 있는 로그아웃을 했으면 같은 안내
      const reason = sharedReason();
      if (reason) {
        saveReason(reason);
        setLogoutNotice(REASON_MESSAGES[reason] ?? '');
      }
      setToken(null);
      setUser(null);
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, []);

  return (
    <AuthContext.Provider value={{ token, user, loading, login, verifyTwoFactor, signup, createCompany, logout, updateUser, logoutNotice }}>
      {children}
    </AuthContext.Provider>
  );
}
