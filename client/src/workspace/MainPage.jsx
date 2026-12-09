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

export default function MainPage() {
  const { roomId: roomParam, menu } = useParams();
  const roomId = roomParam ? Number(roomParam) : null;
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const roomsApi = useRooms();
  const { setInlineRoomId } = useChatWidget();
  // 대화 오른쪽 패널: 'shared'(최근 공유) | 'info' | 'drive' | null(닫힘).
  // 처음엔 최근 공유 탭(공유된 파일·폴더·카드 타임라인) — 2026-12-08 드라이브 → 정보 → 최근 공유로 (공유된 자료가 정보 탭에서 이 탭으로 옮겨 옴).
  // 방을 옮겨도 마지막에 고른 탭이 유지되고, 메인 화면에 새로 들어오면 다시 정보 탭부터.
  // 단, 좁은 화면(휴대폰)에서는 패널이 아래에서 올라와 대화를 60% 가리는 시트라서 처음엔 닫아 두고
  // 다른 방으로 옮길 때도 닫는다 (필요하면 헤더의 ⓘ·📁 버튼이나 물풍선으로 연다) — 2026-12-08
  const [panel, setPanel] = useState(() => (isNarrow() ? null : 'shared'));
  // 마지막으로 본 방 번호. effect 대신 그리는 중에 바로 맞춰서, 방을 옮길 때 시트가 한 번 번쩍 보이지 않게
  const [panelRoom, setPanelRoom] = useState(roomId);
  if (panelRoom !== roomId) {
    setPanelRoom(roomId);
    if (isNarrow()) setPanel(null);
  }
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
  const onProto = useCallback((name) => toast(`"${name}" — 화면만 있는 다음 단계 기능이에요`), [toast]);

  // 업무 카드를 "알릴 채널" 목록. 봇 방과 1:1 방은 뺀다 (공지 등이 개인 대화로 잘못 가지 않게)
  const joinedChannels = roomsApi.rooms.filter((r) => r.joined && r.type !== 'bot' && r.type !== 'direct');
  const room = roomsApi.rooms.find((r) => r.id === roomId);
  const isBot = room?.type === 'bot';
  const Page = menu ? PAGES[menu] : null;
  const menuLabel = MENUS.find((m) => m.key === menu)?.label ?? { notice: '공지', calendar: '캘린더', org: '조직도' }[menu];

  let center;
  if (roomId) {
    // 정보 / 드라이브 패널 켜고 끄기 (예전엔 헤더 가운데, 2026-12-08 부터 오른쪽 버튼들 앞)
    const extra = (
      <div className="tt-room-tools">
        {!isBot && (
          <>
            <button type="button" className={panel === 'info' ? 'active' : ''} onClick={() => setPanel(panel === 'info' ? null : 'info')} aria-pressed={panel === 'info'} title="참여자" aria-label="참여자">
              <Icon name="info" />
            </button>
            <button type="button" className={panel === 'drive' ? 'active' : ''} onClick={() => setPanel(panel === 'drive' ? null : 'drive')} aria-pressed={panel === 'drive'} title="드라이브" aria-label="드라이브">
              <Icon name="folder" className="tt-drawn" />
            </button>
          </>
        )}
      </div>
    );
    // 오른쪽: 알림 센터(시연). 내 프로필 사진은 왼쪽 아이콘 줄 아래·사이드바 아래에 이미 있어서 여기서는 뺐다.
    // 휴대폰에서는 헤더 한 줄에 버튼이 다 안 들어가서 시연 버튼인 알림은 숨긴다 (tt-head-bell)
    const right = (
      <button type="button" className="tt-circle-btn tt-head-bell" onClick={() => onProto('알림 센터')} title="알림 센터" aria-label="알림 센터">
        <Icon name="bell" />
      </button>
    );
    center = (
      <div className="tt-chat">
        {/* 휴대폰: 위쪽 "☰ 방 이름" 줄을 따로 두지 않고 대화 헤더 맨 왼쪽에 ☰ 를 넣어 한 줄로 (방 이름이 두 번 보이던 것) */}
        <ChatRoom
          key={roomId}
          id={roomId}
          embedded
          headerExtra={extra}
          headerRight={right}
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
          <button type="button" className="tt-bubble" onClick={() => setPanel('drive')} title="드라이브 열기 — 파일·폴더를 끌어다 공유">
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
    <div className={`tt-app ${roomId ? 'in-room' : ''} ${roomId && panel && !isBot ? 'with-panel' : ''} ${!roomId && !menu ? 'side-hidden' : ''}`}>
      <button type="button" className="tt-nav-toggle" onClick={() => setNavOpen(true)} aria-label="메뉴 열기">
        <Icon name="list" size={20} /> {room ? roomTitle(room) : (menuLabel ?? '오늘')}
      </button>
      {navOpen && <div className="tt-scrim" onClick={() => setNavOpen(false)} />}
      <Sidebar roomsApi={roomsApi} open={navOpen} onClose={() => setNavOpen(false)} />
      <main className="tt-main">{center}</main>
      {roomId && panel && !isBot && (
        <aside className="tt-panel" aria-label={PANEL_LABELS[panel]}>
          <header>
            <div className="tt-tabs small">
              {/* 첫 탭 = 최근 공유 (B안 · 2026-12-08 ch1) */}
              <button type="button" className={panel === 'shared' ? 'active' : ''} onClick={() => setPanel('shared')}>최근 공유</button>
              {/* 탭 이름 "정보" → "참여자" (2026-12-09 포너: 안에 참여자 목록만 있어서) — 내부 이름은 그대로 info */}
              <button type="button" className={panel === 'info' ? 'active' : ''} onClick={() => setPanel('info')}>참여자</button>
              <button type="button" className={panel === 'drive' ? 'active' : ''} onClick={() => setPanel('drive')}>드라이브</button>
            </div>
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
      )}
      {toastText && (
        <div className="tt-toast" role="status">
          {toastText}
        </div>
      )}
    </div>
  );
}
