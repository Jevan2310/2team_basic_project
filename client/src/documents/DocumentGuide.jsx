import Dialog from '../components/common/Dialog.jsx';

// 공문 사용법 (제목 옆 ❔ 버튼으로만 — 공지 · 회의실 · 주간보고와 같은 방식)
export default function DocumentGuide({ onClose }) {
  return (
    <Dialog title="공문 사용법" onClose={onClose} wide>
      <div className="tt-guide-body">
        <section>
          <h3>등록 · 작성</h3>
          <ul>
            <li>
              <strong>수신 등록</strong>: 외부 기관 · 협력사에서 받은 공문을 대장에 올려요. 문서번호(수신-2026-001)는 자동으로 붙어요.
            </li>
            <li>
              받은 공문 파일(PDF · 문서)을 붙이고 <strong>첨부 읽고 채우기</strong>를 누르면 제목 · 보낸 곳 · 상대 문서번호 · 날짜 · 회신 기한을 찾아 빈 칸을 채워 줘요. 꼭 확인하고 등록해요 (그림으로 스캔한 PDF 는 못 읽어요).
            </li>
            <li>
              <strong>발신 쓰기</strong>: 우리가 보낼 공문을 써요. <strong>공문 서식 PDF</strong>로 미리 보고 내려받을 수 있어요.
            </li>
          </ul>
        </section>
        <section>
          <h3>담당 · 회신 기한</h3>
          <ul>
            <li>담당 부서 · 담당자를 정하면 그 사람(담당자가 없으면 그 부서)에게 알림이 가요.</li>
            <li>회신 기한을 넣으면 목록에 D-3 · D-day · 지남이 보이고, 기한 하루 전과 당일에 담당에게 알림이 가요. 캘린더 · 홈 &quot;지금 할 일&quot;에도 보여요.</li>
            <li>상태는 위의 단계를 눌러 바꿔요: 수신 접수 → 검토중 → 처리완료, 발신 작성중 → 발송완료.</li>
            <li>
              보낸 공문을 고쳐야 하면 <strong>발송 취소</strong>(작성중으로), 거둬들이려면 <strong>철회</strong>를 눌러요. 받은 공문을 보낸 곳이 철회했으면 <strong>철회됨으로</strong>. 모두 사유가 기록에 남고, 철회한 공문은 단계를 다시 눌러 되돌릴 수 있어요.
            </li>
          </ul>
        </section>
        <section>
          <h3>회신 · 검토 의견</h3>
          <ul>
            <li>
              받은 공문에서 <strong>회신 쓰기</strong>를 누르면 그 공문에 이어진 발신 공문을 써요. 회신을 &quot;발송완료&quot;로 바꾸면 원문은 자동으로 처리완료가 돼요.
            </li>
            <li>검토 의견을 남기면 담당자 · 등록한 사람에게 알림이 가요. 등록 · 상태 · 담당 바뀜도 아래에 기록돼요.</li>
          </ul>
        </section>
        <section>
          <h3>누가 무엇을</h3>
          <ul>
            <li>공문 대장은 직원 누구나 봐요.</li>
            <li>고치기 · 상태 바꾸기: 등록한 사람 · 담당자 · 담당 부서 사람 · 관리자. 지우기: 등록한 사람 · 관리자.</li>
            <li>발송한 공문은 고칠 수 없어요. 고치려면 단계에서 &quot;작성중&quot;을 눌러 발송을 취소해요.</li>
            <li>
              입력칸 <strong>🤖 AI 봇</strong>에게 &quot;내 담당 공문 뭐 있어?&quot;, &quot;새솔시 공문 찾아줘&quot;처럼 물어볼 수 있어요.
            </li>
          </ul>
        </section>
      </div>
    </Dialog>
  );
}
