import Dialog from '../components/common/Dialog.jsx';

// 전자결재 사용법 (제목 옆 ❔ 버튼으로만 — 공지 · 회의실 · 주간보고 · 공문과 같은 방식)
export default function ApprovalGuide({ onClose }) {
  return (
    <Dialog title="전자결재 사용법" onClose={onClose} wide>
      <div className="tt-guide-body">
        <section>
          <h3>기안 · 상신</h3>
          <ul>
            <li>
              <strong>＋ 기안 작성</strong>에서 양식(인사 · 총무 · 회계 · 영업 · 관리)을 고르고 결재선을 정해 <strong>상신</strong>해요. 결재선 1차는 내 팀장이 자동으로 들어가요.
            </li>
            <li>임시저장한 문서는 나만 봐요. 상신하면 결재선 사람이 차례대로 결재해요.</li>
            <li>
              채팅 입력칸에 <strong>/휴가</strong>를 치면 휴가신청서를 내 팀장에게 바로 상신해요. 최종 승인되면 내 캘린더에 휴가가 들어가요.
            </li>
          </ul>
        </section>
        <section>
          <h3>결재</h3>
          <ul>
            <li>
              <strong>결재할 문서</strong> 함에서 내 차례인 문서를 열어 승인 · 반려해요. 반려할 때는 의견이 꼭 필요해요.
            </li>
            <li>
              팀장은 <strong>전결</strong>로 남은 단계를 건너뛰고 바로 끝낼 수 있어요 (사유 필요).
            </li>
            <li>
              <strong>내 서명</strong>을 등록해 두면 승인할 때 자동으로 들어가고, 출력(PDF)에도 찍혀요.
            </li>
          </ul>
        </section>
        <section>
          <h3>회수 · 멈춘 결재</h3>
          <ul>
            <li>기안자는 진행 중인 문서를 언제든 회수할 수 있어요. 결재가 이미 시작됐으면 회수 사유를 적어요.</li>
            <li>결재자가 자리를 비워 멈춘 문서는 관리자가 사유를 적고 <strong>강제 회수</strong>할 수 있어요 (기안자 · 결재자에게 알림).</li>
            <li>회수 · 반려된 문서는 고쳐서 다시 상신하면 1차부터 다시 결재해요.</li>
          </ul>
        </section>
        <section>
          <h3>찾기</h3>
          <ul>
            <li>위 검색칸에 제목 · 기안자 · 문서번호를 치거나, 양식 · 기간으로 걸러 볼 수 있어요.</li>
            <li>관리자는 진행 중 · 완료 · 반려 함에서 모든 문서를 봐요.</li>
          </ul>
        </section>
      </div>
    </Dialog>
  );
}
