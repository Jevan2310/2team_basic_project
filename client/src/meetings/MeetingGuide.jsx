import Dialog from '../components/common/Dialog.jsx';

// 회의실 예약 사용법 (화면에는 설명을 늘어놓지 않고 제목 옆 ❔ 버튼으로만 — 공지·캘린더와 같은 방식)
export default function MeetingGuide({ onClose }) {
  return (
    <Dialog title="회의실 예약 사용법" onClose={onClose} wide>
      <div className="tt-guide-body">
        <section>
          <h3>예약하기</h3>
          <ul>
            <li>
              시간표의 <strong>빈 칸을 누르면 1시간</strong>, <strong>옆으로 끌면 끈 만큼</strong> 예약 창이 열려요. 위의 <strong>＋ 예약하기</strong>도 같아요.
            </li>
            <li>08:00~20:00, 30분 단위로 예약해요. 같은 회의실에 시간이 겹치는 예약은 할 수 없어요.</li>
            <li>예약 창에서 회의실마다 그 시간에 비었는지 바로 보여요. 인원보다 좁은 회의실은 알려 줘요.</li>
            <li>
              채팅 입력칸에 <strong>/회의실</strong>을 쳐도 예약하고 그 방에 예약 카드를 보낼 수 있어요.
            </li>
          </ul>
        </section>
        <section>
          <h3>참석자 · 반복</h3>
          <ul>
            <li>
              <strong>참석자 초대</strong>: 초대한 사람에게 알림이 가고, 그 사람의 캘린더·홈 &quot;오늘 일정&quot;에도 보여요. 초대받은 사람은 <strong>참석 빠지기</strong>를 할 수 있어요.
            </li>
            <li>
              <strong>매주 반복</strong>: 같은 요일·시간으로 12주까지. 겹치는 주가 있으면 알려 주고, 그 주만 빼고 예약할 수도 있어요.
            </li>
            <li>반복 예약을 취소할 때는 &quot;이 예약만&quot; 또는 &quot;이 예약부터 반복 모두&quot;를 골라요.</li>
          </ul>
        </section>
        <section>
          <h3>고치기 · 취소</h3>
          <ul>
            <li>예약한 사람과 관리자만 고치거나 취소할 수 있어요. 시간이 바뀌거나 취소되면 참석자에게 알림이 가요.</li>
            <li>이미 끝난 예약은 고칠 수 없어요.</li>
          </ul>
        </section>
        <section>
          <h3>그 밖에</h3>
          <ul>
            <li>
              입력칸 <strong>🤖 AI 봇</strong>에게 &quot;내일 2시 빈 회의실?&quot;, &quot;금요일 회의실 언제 비어?&quot;처럼 물어볼 수 있어요 (예약은 직접).
            </li>
            <li>관리자는 <strong>회의실 관리</strong>에서 회의실을 추가·고치고, 공사 같은 때 잠시 닫을 수 있어요.</li>
          </ul>
        </section>
      </div>
    </Dialog>
  );
}
