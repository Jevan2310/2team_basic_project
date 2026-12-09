import Dialog from '../components/common/Dialog.jsx';

// 주간보고 사용법 (제목 옆 ❔ 버튼으로만 — 공지·캘린더·회의실과 같은 방식)
export default function ReportGuide({ onClose }) {
  return (
    <Dialog title="주간보고 사용법" onClose={onClose} wide>
      <div className="tt-guide-body">
        <section>
          <h3>쓰기 · 제출</h3>
          <ul>
            <li>
              맨 위 <strong>내 보고</strong> 카드를 누르면 펼쳐져요. <strong>이번 주 한 일 · 다음 주 할 일</strong>을 적고 <strong>제출</strong>해요. 이슈 · 도움 필요는 선택이에요.
            </li>
            <li>
              마감은 그 주 <strong>금요일 18:00</strong>이에요. 늦게 내면 &quot;늦게 냄&quot;으로 보여요.
            </li>
            <li>임시 저장한 보고는 나만 봐요. 제출하면 같은 부서 사람과 관리자가 볼 수 있어요.</li>
            <li>제출한 뒤에도 고칠 수 있어요. 팀장이 확인하기 전이면 제출을 취소할 수도 있어요.</li>
            <li>
              채팅 입력칸에 <strong>/주간보고</strong>를 치면 그 자리에서 쓰고, 제출하면서 그 방에 보고 카드를 보낼 수 있어요.
            </li>
          </ul>
        </section>
        <section>
          <h3>쓰기 도우미</h3>
          <ul>
            <li>
              <strong>이번 주 활동 불러오기</strong>: 이번 주 내 회의(회의실 예약) · 캘린더 일정 · 결재 · 쓴 공지를 모아 보여 줘요. 골라서 &quot;한 일&quot;에 넣어요.
            </li>
            <li>
              <strong>지난주 계획 가져오기</strong>: 지난주에 적은 &quot;다음 주 할 일&quot;을 이번 주 &quot;한 일&quot;에 넣어요.
            </li>
            <li>
              <strong>봇 초안</strong>: 위 기록으로 봇이 초안을 써 줘요. 꼭 읽고 고친 뒤 제출해요. 마음에 안 들면 &quot;초안 되돌리기&quot;.
            </li>
          </ul>
        </section>
        <section>
          <h3>팀별 현황</h3>
          <ul>
            <li>모든 팀의 제출률을 순위로 보여 줘요. 같은 비율이면 먼저 다 낸 팀이 앞이에요.</li>
            <li>팀 카드를 누르면 펼쳐져서 누가 냈는지 보여요. 보고 내용은 같은 부서 사람과 관리자만 열 수 있어요.</li>
          </ul>
        </section>
        <section>
          <h3>팀장 · 관리자</h3>
          <ul>
            <li>내 팀 카드에서 이름을 누르면 그 사람 보고를 보고, <strong>확인</strong>과 한 줄 의견을 남길 수 있어요 (쓴 사람에게 알림).</li>
            <li>확인한 뒤 쓴 사람이 내용을 고치면 확인이 풀려요 (의견은 남아요).</li>
            <li>
              <strong>안 낸 사람에게 알리기</strong>: 아직 안 낸 부서 사람에게 알림을 보내요 (10분에 한 번).
            </li>
            <li>관리자는 모든 팀의 보고를 열어 확인하고 알릴 수 있어요.</li>
          </ul>
        </section>
      </div>
    </Dialog>
  );
}
