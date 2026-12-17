import Dialog from '../components/common/Dialog.jsx';

// 공지 사용법 (화면에 설명을 늘어놓지 않고 제목 옆 ❔ 버튼으로만 — 캘린더 사용법과 같은 방식)
export default function NoticeGuide({ onClose }) {
  return (
    <Dialog title="공지 사용법" onClose={onClose} wide>
      <div className="tt-guide-body">
        <section>
          <h3>누가 쓰나요</h3>
          <ul>
            <li>
              <strong>전체 공지</strong>는 관리자가, <strong>부서 공지</strong>는 그 부서 사람이 써요. 다른 부서에 쓰는 건 최종 관리자만 할 수 있어요.
            </li>
            <li>고치기·지우기·다시 알리기는 쓴 사람과 관리자만 할 수 있어요.</li>
            <li>
              채팅 입력칸에 <strong>/공지</strong>를 쳐도 공지를 쓰고, 그 방에 공지 카드를 보낼 수 있어요.
            </li>
          </ul>
        </section>
        <section>
          <h3>필독 · 고정</h3>
          <ul>
            <li>
              <strong>필독</strong>: 누가 아직 안 읽었는지 보고, 안 읽은 사람에게 <strong>다시 알리기</strong>를 보낼 수 있어요 (같은 공지는 10분에 한 번).
            </li>
            <li>
              <strong>고정</strong>: 게시판 맨 앞에 계속 보여요.
            </li>
          </ul>
        </section>
        <section>
          <h3>일시 · 캘린더</h3>
          <ul>
            <li>
              공지를 쓸 때 <strong>일시</strong>(날짜, 시각은 선택)를 넣으면 공지 대상자의 <strong>캘린더</strong>에 주황색 공지로 보여요. 누르면 이 공지가 열려요.
            </li>
            <li>
              공지 화면의 <strong>Google 캘린더에 추가</strong>로 내 구글 캘린더에도 넣을 수 있어요 (구글 계정을 연결했으면 바로, 아니면 구글 화면에서 저장).
            </li>
          </ul>
        </section>
        <section>
          <h3>카드 크기 · 중요 표시</h3>
          <ul>
            <li>안 읽은 필독·고정 공지는 큰 카드, 안 읽은 공지는 보통 카드, 읽은 공지는 작은 카드로 보여요.</li>
            <li>
              카드 오른쪽 위 <strong>☆</strong>를 누르면 <strong>중요 표시</strong>가 돼요. 나만 보이고, 읽은 뒤에도 큰 카드로 남아요. <strong>중요</strong> 탭에서 모아 볼 수 있어요.
            </li>
            <li>올린 지 3일이 안 된 공지에는 NEW가 붙어요.</li>
          </ul>
        </section>
        <section>
          <h3>지난 공지 찾기</h3>
          <ul>
            <li>
              위쪽 <strong>검색칸</strong>에서 제목·내용·쓴 사람으로 찾아요. 오래된 공지까지 찾아요.
            </li>
            <li>
              검색칸 옆 <strong>☰</strong>를 누르면 모든 공지를 한 줄씩 볼 수 있어요 (15개씩 페이지).
            </li>
            <li>공지를 열면 오른쪽 목록에서 다른 공지로 바로 넘어갈 수 있어요.</li>
          </ul>
        </section>
      </div>
    </Dialog>
  );
}
