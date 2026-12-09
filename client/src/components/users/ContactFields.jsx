import { FieldError } from '../auth/AuthFields.jsx';

// 연락처 칸 4개 (회원가입·내 프로필 같이 씀). 서버 규칙: worker/src/modules/users/users.rules.js (checkContact)
//   회사 메일(필수) · 구글 메일(선택, 구글 문서 공유용) · 사내 전화번호(필수, 내선 가능) · 핸드폰 번호(선택)
// 핸드폰·구글 메일은 다른 사람에게 보이지 않는다 (구글 메일은 나에게 구글 문서를 공유하는 사람에게만 보임).
// 회사 메일·사내 전화번호는 채팅·조직도에서 누르면 뜨는 프로필 카드에 보인다 (사람 목록에는 안 나옴, 2026-12-08)
// 회사 메일·구글 메일은 사람마다 달라야 한다 — 남이 쓰는 주소면 서버가 "이미 다른 사람이 쓰는 …"으로 막음 (0011, 2026-12-09)
//
// 표시 규칙 (2026-12-09): 꼭 넣어야 하는 칸은 따로 표시하지 않고, 비워도 되는 칸에만 "선택" (회원가입 화면 맨 위에 안내)
// onBlur·errorOf 는 회원가입에서만: 칸을 떠나면 그 칸 안내를 보여 줌. errorOf(name) → 안내 글 | undefined
// part (2026-12-09): 'email' → 메일 두 칸만, 'phone' → 전화 두 칸만, 없으면 네 칸 다 (내 프로필은 이메일·연락처 묶음을 따로 그림)
export default function ContactFields({ form, onChange, onBlur, errorOf = () => undefined, part }) {
  const showEmail = part !== 'phone';
  const showPhone = part !== 'email';
  // 틀린 칸이면 aria-invalid + 아래 안내와 연결
  const a11y = (name) => ({ 'aria-invalid': errorOf(name) ? true : undefined, 'aria-describedby': errorOf(name) ? `err-${name}` : undefined });
  return (
    <>
      {showEmail && (
      <>
      <label>
        회사 메일
        <input name="workEmail" type="email" value={form.workEmail} onChange={onChange} onBlur={onBlur} maxLength={254} placeholder="예) name@company.com" autoComplete="email" autoCapitalize="none" spellCheck={false} required {...a11y('workEmail')} />
        <FieldError id="err-workEmail">{errorOf('workEmail')}</FieldError>
      </label>
      <label>
        구글 메일 <small>선택</small>
        <input name="googleEmail" type="email" value={form.googleEmail} onChange={onChange} onBlur={onBlur} maxLength={254} placeholder="예) name@gmail.com" autoCapitalize="none" spellCheck={false} {...a11y('googleEmail')} />
        <FieldError id="err-googleEmail">{errorOf('googleEmail')}</FieldError>
        {/* 긴 설명을 한 덩어리로 두면 읽기 힘들어서 한 문장씩 줄로 (2026-12-09). label 안이라 ul 대신 span 줄 (label 에는 글자 요소만 넣을 수 있음) */}
        <span className="hint-lines">
          <span>드라이브의 <strong>구글 문서·시트·슬라이드</strong>를 공유받을 때 써요.</span>
          <span>회사 메일이 구글 계정이 아니면 gmail 주소를 넣어 주세요.</span>
          <span>비워 두면 구글 문서를 공유받을 수 없어요.</span>
          <span>드라이브에서 구글 계정을 연결했다면 그 계정이 먼저 쓰여요.</span>
          <span>문서를 공유하는 사람에게 이 주소가 보여요.</span>
        </span>
      </label>
      </>
      )}
      {showPhone && (
      <>
      <label>
        사내 전화번호 <small>내선 번호도 돼요</small>
        <input name="officePhone" type="tel" value={form.officePhone} onChange={onChange} onBlur={onBlur} maxLength={20} placeholder="예) 02-123-4567 또는 1234" required {...a11y('officePhone')} />
        <FieldError id="err-officePhone">{errorOf('officePhone')}</FieldError>
      </label>
      <label>
        핸드폰 번호 <small>선택</small>
        <input name="mobilePhone" type="tel" value={form.mobilePhone} onChange={onChange} onBlur={onBlur} maxLength={20} placeholder="예) 010-1234-5678" autoComplete="tel" {...a11y('mobilePhone')} />
        <FieldError id="err-mobilePhone">{errorOf('mobilePhone')}</FieldError>
      </label>
      </>
      )}
    </>
  );
}
