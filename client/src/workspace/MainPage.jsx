import { useCallback, useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate, useParams } from 'react-router-dom';
import ChatRoom from '../chat/ChatRoom.jsx';
import { roomTitle } from '../chat/roomTitle.js';
import { useChatWidget } from '../chat/useChatWidget.js';
import Sidebar from './Sidebar.jsx';
import { MENUS } from './menus.js';
import { useApprovalAlerts } from './approvalApi.js';
import Home from './Home.jsx';
import DrivePanel from './DrivePanel.jsx';
import RoomInfo, { RecentShared } from './RoomInfo.jsx';
import { CalendarPage } from './FeaturePages.jsx';
import DocumentPage from '../documents/DocumentPage.jsx';
import ReportPage from '../reports/ReportPage.jsx';
import MeetingPage from '../meetings/MeetingPage.jsx';
import NoticePage from '../notices/NoticePage.jsx';
import ApprovalPage from './ApprovalPage.jsx';
import OrgPage from './OrgPage.jsx';
import { useRooms } from './useRooms.js';
import Icon from '../components/common/Icon.jsx';
import './workspace.css';

// 메인 페이지 = 메신저 (초안, TeamTalk 시안 구조): 왼쪽 메뉴 · 가운데 (오늘 / 채널 대화 / 업무 메뉴) · 오른쪽 패널
//   /            오늘 (홈 대시보드)
//   /rooms/:id   채널 대화 + 오른쪽 정보·📁 드라이브 패널
//   /w/:menu     업무 메뉴 (시연)
// 폴더 관리·편집기는 /drive 페이지 (거기서는 채팅이 오른쪽 아래 💬)
// 휴대폰 화면인지 (workspace.css 의 @media (max-width: 860px) 와 같은 기준)
const isNarrow = () => window.matchMedia('(max-width: 860px)').matches;

const PAGES = { notice: NoticePage, approval: ApprovalPage, meeting: MeetingPage, calendar: CalendarPage, report: ReportPage, request: DocumentPage, org: OrgPage };

const PANEL_LABELS = { shared: '최근 공유', info: '참여자', drive: '드라이브' };
// 대화 헤더 오른쪽 패널 버튼 순서 · 아이콘 (2026-12-14). 내부 이름 info = 참여자 (2026-12-09 "정보" → "참여자")
const PANEL_BUTTONS = [
  { key: 'shared', icon: 'clock' },
  { key: 'info', icon: 'users' },
  { key: 'drive', icon: 'folder' },
];

export default function MainPage() {
  const { roomId: roomParam, menu } = useParams();
  const roomId = roomParam ? Number(roomParam) : null;
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const roomsApi = useRooms();
  const { setInlineRoomId } = useChatWidget();
  // 대화 오른쪽 패널: 'shared'(최근 공유) | 'info'(참여자) | 'drive' | null(닫힘).
  // 2026-12-14: 패널 안의 탭 줄을 없애고 대화 헤더 오른쪽 버튼 셋(최근 공유 · 참여자 · 드라이브)으로만 고름 — 같은 버튼을 다시 누르면 닫힘.
  // 처음엔 최근 공유 탭(공유된 파일·폴더·카드 타임라인) — 2026-12-08 드라이브 → 정보 → 최근 공유로 (공유된 자료가 정보 탭에서 이 탭으로 옮겨 옴).
  // 방을 옮겨도 마지막에 고른 탭이 유지되고, 메인 화면에 새로 들어오면 다시 정보 탭부터.
  // 단, 좁은 화면(휴대폰)에서는 패널이 아래에서 올라와 대화를 60% 가리는 시트라서 처음엔 닫아 두고
  // 다른 방으로 옮길 때도 닫는다 (필요하면 헤더의 패널 버튼으로 연다) — 2026-12-08
  const [panel, setPanel] = useState(() => (isNarrow() ? null : 'shared'));
  // 마지막으로 본 방 번호. effect 대신 그리는 중에 바로 맞춰서, 방을 옮길 때 시트가 한 번 번쩍 보이지 않게
  const [panelRoom, setPanelRoom] = useState(roomId);
  if (panelRoom !== roomId) {
    setPanelRoom(roomId);
    if (isNarrow()) setPanel(null);
  }
  const [panelEnter, setPanelEnter] = useState(false); // 패널을 버튼으로 막 열었을 때만 true (등장 효과용)
  const [navOpen, setNavOpen] = useState(false); // 휴대폰: 왼쪽 메뉴 열림
  const [toastText, setToastText] = useState('');
  const timer = useRef(null);

  // 가운데에 떠 있는 방 → 알림·안 읽은 수 계산에서 "보고 있는 방"
  useEffect(() => {
    setInlineRoomId(roomId);
    if (roomId) roomsApi.markJoined(roomId);
    return () => setInlineRoomId(null);
  }, [roomId, setInlineRoomId, roomsApi.markJoined]); // eslint-disable-line react-hooks/exhaustive-deps

  // /chat = 아이콘 줄 "채팅" 버튼: 내 팀 채팅방(부서방 → 없으면 참여한 채널 → 없으면 홈)으로.
  // 같은 메인 화면 안에서 넘어가야 사이드바가 다른 버튼처럼 왼쪽에서 밀려 나온다 (따로 화면을 거치면 새로 그려져서 안 움직임)
  const isTeamChat = pathname === '/chat';
  useEffect(() => {
    if (!isTeamChat || roomsApi.loading) return;
    const team = roomsApi.rooms.find((r) => r.type === 'department') ?? roomsApi.rooms.find((r) => r.type === 'group' && r.joined);
    navigate(team ? `/rooms/${team.id}` : '/', { replace: true });
  }, [isTeamChat, roomsApi.loading, roomsApi.rooms, navigate]);

  const toast = useCallback((text) => {
    setToastText(text);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setToastText(''), 2600);
  }, []);
  useApprovalAlerts(toast); // 결재 차례 · 내 기안 결과 알림 (어느 화면에 있든)

  // 업무 카드를 "알릴 채널" 목록. 봇 방과 1:1 방은 뺀다 (공지 등이 개인 대화로 잘못 가지 않게)
  const joinedChannels = roomsApi.rooms.filter((r) => r.joined && r.type !== 'bot' && r.type !== 'direct');
  const room = roomsApi.rooms.find((r) => r.id === roomId);
  const isBot = room?.type === 'bot';
  const Page = menu ? PAGES[menu] : null;
  const menuLabel = MENUS.find((m) => m.key === menu)?.label ?? { notice: '공지', calendar: '캘린더', org: '조직도' }[menu];

  let center;
  if (roomId) {
    // 오른쪽 패널 켜고 끄기 버튼 셋 (2026-12-14 포너: 패널 안 탭 줄 대신 여기서 고름).
    // 누르면 그 내용으로 패널이 열리고, 이미 그 내용이 열려 있으면 닫힘. 열린 버튼은 색이 칠해짐 (aria-pressed).
    // 봇 방은 패널이 없어서 버튼도 없음. 초대 · 나가기 · 삭제는 바로 뒤 ⋯ 메뉴 안 (ChatRoom)
    // (시연용 "알림 센터" 🔔 버튼은 뺌 — 알림은 홈 화면, 채팅 알림은 왼쪽 채팅 목록에서 봄)
    const toggle = (key) => {
      if (!panel) setPanelEnter(true); // 닫혀 있다 열 때만 미끄러져 들어오는 효과
      setPanel(panel === key ? null : key);
    };
    // 오른쪽 패널 — 대화 헤더 "아래"에 붙도록 ChatRoom 에 넘김 (2026-12-14: 열고 닫을 때 헤더 버튼이 안 움직이게).
    // ChatRoom 은 방마다 새로 그려져서(key=roomId) 패널도 새로 생기는데, 방을 옮길 때마다 미끄러지는 효과가 반복되지 않게
    // 버튼으로 열었을 때만 enter 클래스를 붙이고 효과가 끝나면 뗀다
    const side = !isBot && panel && (
      <aside className={`tt-panel ${panelEnter ? 'enter' : ''}`} aria-label={PANEL_LABELS[panel]} onAnimationEnd={() => setPanelEnter(false)}>
        {/* 탭 줄 대신 지금 보고 있는 패널 이름만 (2026-12-14) — 고르기는 대화 헤더의 버튼 셋으로 */}
        <header>
          <h2 className="tt-panel-title">{PANEL_LABELS[panel]}</h2>
          <button type="button" className="tt-icon-btn" onClick={() => setPanel(null)} aria-label="패널 닫기"><Icon name="close" size={20} /></button>
        </header>
        {panel === 'drive' ? (
          <DrivePanel roomId={roomId} roomName={room ? roomTitle(room) : ''} />
        ) : panel === 'shared' ? (
          <RecentShared roomId={roomId} />
        ) : (
          <RoomInfo roomId={roomId} />
        )}
      </aside>
    );
    const extra = (
      <div className="tt-room-tools">
        {!isBot &&
          PANEL_BUTTONS.map(({ key, icon }) => (
            <button key={key} type="button" className={panel === key ? 'active' : ''} onClick={() => toggle(key)} aria-pressed={panel === key} title={PANEL_LABELS[key]} aria-label={PANEL_LABELS[key]}>
              <Icon name={icon} className="tt-drawn" />
            </button>
          ))}
      </div>
    );
    center = (
      <div className="tt-chat">
        {/* 휴대폰: 위쪽 "☰ 방 이름" 줄을 따로 두지 않고 대화 헤더 맨 왼쪽에 ☰ 를 넣어 한 줄로 (방 이름이 두 번 보이던 것) */}
        <ChatRoom
          key={roomId}
          id={roomId}
          embedded
          headerExtra={extra}
          sidePanel={side || null}
          headerLead={
            <button type="button" className="tt-head-menu" onClick={() => setNavOpen(true)} aria-label="메뉴 열기">
              <Icon name="list" size={22} />
            </button>
          }
          onBack={() => navigate('/')}
          onMinimize={() => navigate('/')}
        />
        {/* 물풍선: 패널이 닫혀 있을 때 대화 오른쪽 아래에 떠 있다 → 누르면 드라이브 패널이 옆에 붙어 열림 (메시지를 가리지 않음) */}
        {!isBot && !panel && (
          <button type="button" className="tt-bubble" onClick={() => { setPanelEnter(true); setPanel('drive'); }} title="드라이브 열기 — 파일·폴더를 끌어다 공유">
            <Icon name="folder" size={26} className="tt-drawn" />
          </button>
        )}
      </div>
    );
  } else if (isTeamChat) {
    center = <p className="tt-page muted">팀 채팅방을 여는 중…</p>;
  } else if (Page) {
    center = <Page rooms={joinedChannels} roomsApi={roomsApi} toast={toast} />;
  } else if (menu) {
    center = <p className="tt-page muted">없는 메뉴예요.</p>;
  } else {
    center = <Home rooms={roomsApi.rooms} />;
  }

  return (
    <div className={`tt-app ${roomId ? 'in-room' : ''} ${!roomId && !menu ? 'side-hidden' : ''}`}>
      <button type="button" className="tt-nav-toggle" onClick={() => setNavOpen(true)} aria-label="메뉴 열기">
        <Icon name="list" size={20} /> {room ? roomTitle(room) : (menuLabel ?? '오늘')}
      </button>
      {navOpen && <div className="tt-scrim" onClick={() => setNavOpen(false)} />}
      <Sidebar roomsApi={roomsApi} open={navOpen} onClose={() => setNavOpen(false)} />
      <main className="tt-main">{center}</main>
      {toastText && (
        <div className="tt-toast" role="status">
          {toastText}
        </div>
      )}
    </div>
  );
}
