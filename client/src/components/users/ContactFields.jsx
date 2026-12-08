// 연락처 칸 4개 (회원가입·내 프로필 같이 씀). 서버 규칙: worker/src/modules/users/users.rules.js (checkContact)
//   회사 메일(필수) · 구글 메일(선택, 구글 문서 공유용) · 사내 전화번호(필수, 내선 가능) · 핸드폰 번호(선택)
// 핸드폰·구글 메일은 다른 사람에게 보이지 않는다 (구글 메일은 나에게 구글 문서를 공유하는 사람에게만 보임).
// 회사 메일·사내 전화번호는 채팅·조직도에서 누르면 뜨는 프로필 카드에 보인다 (사람 목록에는 안 나옴, 2026-12-08)
export default function ContactFields({ form, onChange }) {
  return (
    <>
      <label>
        회사 메일 <small>필수</small>
        <input name="workEmail" type="email" value={form.workEmail} onChange={onChange} maxLength={254} placeholder="예) name@company.com" autoComplete="email" required />
      </label>
      <label>
        구글 메일 <small>선택</small>
        <input name="googleEmail" type="email" value={form.googleEmail} onChange={onChange} maxLength={254} placeholder="예) name@gmail.com" />
        <small className="field-hint">
          드라이브의 <strong>구글 문서·시트·슬라이드</strong>를 공유받을 때 쓰는 구글 계정이에요. 회사 메일이 구글 계정이 아니면 gmail 주소를 넣어 주세요.
          비워 두면 구글 문서를 공유받을 수 없어요. (드라이브에서 구글 계정을 연결했다면 그 계정이 먼저 쓰여요. 문서를 공유하는 사람에게 이 주소가 보여요)
        </small>
      </label>
      <label>
        사내 전화번호 <small>필수 · 내선 번호도 돼요</small>
        <input name="officePhone" type="tel" value={form.officePhone} onChange={onChange} maxLength={20} placeholder="예) 02-123-4567 또는 1234" required />
      </label>
      <label>
        핸드폰 번호 <small>선택</small>
        <input name="mobilePhone" type="tel" value={form.mobilePhone} onChange={onChange} maxLength={20} placeholder="예) 010-1234-5678" autoComplete="tel" />
      </label>
    </>
  );
}
