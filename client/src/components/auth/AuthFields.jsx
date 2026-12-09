import { useState } from 'react';
import Icon from '../common/Icon.jsx';

// 로그인·회원가입·계정 찾기·비밀번호 바꾸기 화면이 같이 쓰는 입력 조각 (2026-12-09 포너)

// 비밀번호 칸 + 오른쪽 눈 모양 보기/숨기기 버튼 (2026-12-09 글자 → 눈 아이콘, 지금 상태가 아니라 누르면 될 상태를 그림: 숨김 중이면 눈, 보이는 중이면 빗금 눈).
// 버튼은 type="button" 이라 눌러도 폼이 제출되지 않고, 누를 때 입력칸 포커스를 뺏지 않게 mousedown 기본 동작을 막는다
export function PasswordInput({ id, invalid, describedBy, ...inputProps }) {
  const [shown, setShown] = useState(false);
  return (
    <span className="pw-input">
      <input
        id={id}
        type={shown ? 'text' : 'password'}
        aria-invalid={invalid || undefined}
        aria-describedby={describedBy}
        {...inputProps}
      />
      <button
        type="button"
        className="pw-toggle"
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => setShown((v) => !v)}
        aria-label={shown ? '비밀번호 숨기기' : '비밀번호 보기'}
        aria-pressed={shown}
        title={shown ? '비밀번호 숨기기' : '비밀번호 보기'}
      >
        <Icon name={shown ? 'eye-off' : 'eye'} size={20} />
      </button>
    </span>
  );
}

// 칸 안 이름표 (로그인 화면, 2026-12-09): 비어 있을 땐 칸 안에 "아이디"처럼 보이다가
// 칸을 누르거나(포커스) 글자가 있으면 테두리 위로 작게 올라간다.
//   · 올라가는 조건은 CSS: :focus-within, filled(값 있음), 브라우저 자동 완성(:-webkit-autofill — 값이 화면에만 들어가고 React 는 모름)
//   · children = 입력칸 하나 (input 또는 PasswordInput). id 를 같게 줘야 이름표를 눌러도 그 칸으로 커서가 간다
//   · 이름표가 칸 안에 있으니 입력칸 placeholder 는 비워 둔다
export function FloatField({ id, label, filled, children }) {
  return (
    <div className={`float-field ${filled ? 'filled' : ''}`}>
      {children}
      <label htmlFor={id} className="float-label">
        {label}
      </label>
    </div>
  );
}

// 칸 아래 빨간 한 줄 안내 (칸을 떠났을 때·제출했을 때 틀린 칸만). id 를 입력칸의 aria-describedby 로 연결해서
// 화면 읽기 프로그램이 그 칸에 들어가면 안내도 같이 읽어 준다
export function FieldError({ id, children }) {
  if (!children) return null;
  return (
    <small id={id} className="field-error">
      {children}
    </small>
  );
}

// 폼 전체 오류 (서버가 돌려준 안내 등). role="alert" → 나타나자마자 화면 읽기 프로그램이 읽어 줌
export function FormError({ children }) {
  if (!children) return null;
  return (
    <p className="form-error" role="alert">
      {children}
    </p>
  );
}

// 회원가입·비밀번호 바꾸기 입력 규칙 (서버 auth.routes.js · recovery.service.js 와 같게)
export const USERNAME_RULE = /^[a-z0-9_]{4,20}$/;
export const PASSWORD_MIN = 6;
export const EMAIL_RULE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
