import { useEffect, useRef, useState } from 'react';
import { startAuthentication } from '@simplewebauthn/browser';
import { useAuth } from '../../auth/useAuth.js';
import { api } from '../../lib/api.js';
import { passkeyErrorText } from '../../lib/passkey.js';
import { FormError } from './AuthFields.jsx';
import AuthHelp from './AuthHelp.jsx';
import { getLastMethod, setLastMethod } from '../../auth/trustStore.js';

// 로그인 2차 인증 단계 (2026-12-18, 부팀장 기기 인증)
// 아이디 · 비밀번호가 맞았는데 본인 확인 수단을 등록한 사람이면 로그인 화면이 이 단계로 바뀐다 (LoginPage).
//   challenge = 서버가 준 { ticket(5분), methods: ['email'|'otp'|'passkey' 중 등록한 것], emailTo(가린 주소), username }
// 등록한 방법만 보여 주고 그중 하나로 확인 → 통과하면 AuthContext.verifyTwoFactor 가 로그인까지 마침
// "이 브라우저 기억하기": 체크하면 이 브라우저에서는 한동안 2차 인증을 건너뜀 (7일 안 쓰면 풀림 · 최대 30일)
//   기본은 꺼짐. 로그인 화면의 "로그인 유지"(로그인 상태를 붙잡아 두는 것)와는 다른 것이라 이 단계에 따로 둔다

const LABEL = { otp: 'OTP 앱', email: '이메일', passkey: '패스키' };
// 탭 순서 · 처음 고르는 방법: OTP → 패스키 → 이메일 (메일은 보내고 기다려야 해서 마지막)
// 단, 이 브라우저에서 이 아이디로 마지막에 통과한 방법이 있으면 그 탭을 먼저 연다 (2026-12-18, trustStore getLastMethod)
const FIRST = ['otp', 'passkey', 'email'];

export default function TwoFactorStep({ challenge, onCancel }) {
  const { verifyTwoFactor } = useAuth();
  const methods = FIRST.filter((m) => challenge.methods.includes(m));
  // 처음 열 탭: 마지막에 쓴 방법 (아직 등록돼 있을 때만) → 없으면 순서상 첫 번째
  const [method, setMethod] = useState(() => {
    const last = getLastMethod(challenge.username);
    return methods.includes(last) ? last : methods[0];
  });
  const [code, setCode] = useState('');
  const [trust, setTrust] = useState(false);
  const [sent, setSent] = useState(null); // 이메일: { sentTo, demo, demoCode? } — 보낸 뒤에만 코드 칸이 열림
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const codeRef = useRef(null);

  // 코드를 넣는 방법이면 칸에 바로 커서 (처음 · 방법을 바꿨을 때 · 메일을 보낸 뒤)
  useEffect(() => {
    if (method === 'otp' || (method === 'email' && sent)) codeRef.current?.focus();
  }, [method, sent]);

  // 방법을 바꾸면 넣던 코드 · 오류는 지움
  const pick = (m) => {
    setMethod(m);
    setCode('');
    setError('');
  };

  // 표(5분)가 끝났으면 처음(아이디 · 비밀번호)으로 → 로그인 화면이 안내를 띄움
  const fail = (err) => {
    if (err.code === 'TICKET_EXPIRED') return onCancel(err.message);
    setError(err.status ? err.message : passkeyErrorText(err)); // status 가 없으면 브라우저 · 기기 쪽 오류 (패스키 창 취소 등)
  };

  const verify = async (extra) => {
    setBusy(true);
    setError('');
    try {
      await verifyTwoFactor(challenge.username, { ticket: challenge.ticket, method, trust, ...extra });
      setLastMethod(challenge.username, method); // 통과한 방법 → 다음 로그인 때 이 탭부터
      // 성공하면 AuthContext 가 로그인 → LoginPage 가 홈으로 보냄 (이 화면은 사라짐)
    } catch (err) {
      fail(err);
      setBusy(false);
    }
  };

  // 이메일: 코드 보내기 (다시 보내기는 서버가 1분 뒤부터 허락)
  const sendEmail = async () => {
    setBusy(true);
    setError('');
    try {
      setSent(await api('/auth/2fa/email', { method: 'POST', body: { ticket: challenge.ticket } }));
    } catch (err) {
      fail(err);
    } finally {
      setBusy(false);
    }
  };

  // 패스키: 옵션 받기 → 기기 확인 창(지문 · 얼굴 · 화면 잠금) → 바로 확인
  const checkPasskey = async () => {
    setBusy(true);
    setError('');
    try {
      const optionsJSON = await api('/auth/2fa/passkey', { method: 'POST', body: { ticket: challenge.ticket } });
      const response = await startAuthentication({ optionsJSON });
      await verify({ response });
    } catch (err) {
      fail(err);
      setBusy(false);
    }
  };

  const onSubmit = (e) => {
    e.preventDefault();
    if (method === 'passkey') return checkPasskey();
    if (method === 'email' && !sent) return sendEmail();
    if (!code.trim()) {
      setError(method === 'otp' ? '앱에 뜬 6자리를 넣어 주세요.' : '메일로 받은 6자리를 넣어 주세요.');
      codeRef.current?.focus();
      return;
    }
    verify({ code: code.trim() });
  };

  const submitLabel = busy ? '확인 중…' : method === 'passkey' ? '패스키로 확인' : method === 'email' && !sent ? '코드 받기' : '확인';

  return (
    <form className="auth-form tf-form" onSubmit={onSubmit} noValidate>
      <div className="tf-head">
        <h2>본인 확인</h2>
        <p>등록한 방법으로 한 번 더 확인해 주세요.</p>
      </div>

      {/* 등록한 방법이 둘 이상이면 고르는 버튼 */}
      {methods.length > 1 && (
        <div className="tf-methods" role="tablist" aria-label="확인 방법">
          {methods.map((m) => (
            <button key={m} type="button" role="tab" aria-selected={method === m} className={method === m ? 'on' : ''} onClick={() => pick(m)} disabled={busy}>
              {LABEL[m]}
            </button>
          ))}
        </div>
      )}

      {method === 'otp' && (
        <label className="tf-field">
          <span>인증 앱의 6자리</span>
          <input
            ref={codeRef}
            value={code}
            onChange={(e) => setCode(e.target.value)}
            inputMode="text"
            autoComplete="one-time-code"
            autoCapitalize="characters"
            spellCheck={false}
            maxLength={16}
            placeholder="123456"
          />
          <small>휴대폰을 잃어버렸다면 복구 코드도 넣을 수 있어요.</small>
        </label>
      )}

      {method === 'email' &&
        (sent ? (
          <label className="tf-field">
            {/* 메일 주소는 길이가 제각각이라 따로 한 줄 → 주소가 길어도 문장이 어색하게 밀리지 않음 */}
            <span>메일로 받은 6자리</span>
            <span className="tf-email">{sent.sentTo}</span>
            <input ref={codeRef} value={code} onChange={(e) => setCode(e.target.value)} inputMode="numeric" autoComplete="one-time-code" maxLength={6} placeholder="123456" />
            {/* 시연 모드: 메일 설정이 없어서 실제로 보내지 않음 → 코드를 화면에 보여 줌 (설정 › 이메일 인증과 같음) */}
            {sent.demo && <small className="tf-demo">시연 모드라 메일을 보내지 않았어요. 코드: <b>{sent.demoCode}</b></small>}
            <button type="button" className="link-button tf-resend" onClick={sendEmail} disabled={busy}>
              코드 다시 받기
            </button>
          </label>
        ) : (
          <p className="tf-desc">
            인증한 회사 메일로 6자리 코드를 보내요.
            <b className="tf-email">{challenge.emailTo}</b>
          </p>
        ))}

      {method === 'passkey' && <p className="tf-desc">이 기기의 지문 · 얼굴 · 화면 잠금으로 확인해요. 휴대폰의 패스키를 쓰려면 뜨는 창의 QR을 휴대폰으로 찍어 주세요.</p>}

      <div className="auth-keep-row">
        <label className="auth-keep">
          <input type="checkbox" checked={trust} onChange={(e) => setTrust(e.target.checked)} disabled={busy} />
          <span>이 브라우저 기억하기</span>
        </label>
        <AuthHelp label="이 브라우저 기억하기 설명">
          {/* 문장마다 줄을 나눔 (좁은 창에서 단어 중간이 끊기지 않게 CSS keep-all 도 같이) */}
          다음 로그인부터 이 브라우저에서는
          <br />
          <b>본인 확인을 건너뛰어요.</b>
          <br />
          <b>7일 동안 쓰지 않으면</b> 풀리고,
          <br />
          계속 써도 <b>30일이 지나면</b> 다시 확인해요.
          <br />
          <span className="auth-help-sub">해제는 설정 › 보안에서 할 수 있어요.</span>
        </AuthHelp>
        <small>공용 PC에서는 체크하지 마세요</small>
      </div>

      <FormError>{error}</FormError>
      <button type="submit" className="auth-submit" disabled={busy}>
        {submitLabel}
      </button>
      <p className="auth-find">
        <button type="button" className="link-button" onClick={() => onCancel('')} disabled={busy}>
          다른 계정으로 로그인
        </button>
      </p>
    </form>
  );
}
