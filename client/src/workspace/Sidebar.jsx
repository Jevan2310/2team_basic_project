import { useState } from 'react';
import { NavLink, Link, useNavigate } from 'react-router-dom';
import { useAuth } from '../auth/useAuth.js';
import { useUnread } from '../notifications/useUnread.js';
import Avatar from '../components/users/Avatar.jsx';
import Logo from '../components/common/Logo.jsx';
import GroupHead, { Collapse } from './GroupHead.jsx';
import DepartmentList from './DepartmentList.jsx';
import DirectList from './DirectList.jsx';
import { STATUSES, useDemo } from './demoData.js';
import { MENUS } from './menus.js';
import { hoverPrefetch } from '../lib/fetchCache.js';
import { prefetchPage } from './prefetchPages.js';
import { prefetchRoom } from '../chat/useRoomMessages.js';
import { useApprovalCounts } from './approvalApi.js';
import { cleanName } from '../chat/roomTitle.js';
import { useNotices } from '../notices/noticeStore.js';

// 메인 화면 왼쪽 사이드바 (240px, 아이콘 없이 글자만): 이름 · 맨 위 고정(공지 · AI 봇) · 업무 · 부서 · 단체 채팅(＋ 만들기) · 1:1 대화 · 내 프로필
// (화면 이름 "단체 채팅" = 예전 "채널". 코드·API 에서는 방 종류 group)
// 오늘·캘린더·조직도·드라이브는 왼쪽 아이콘 줄에서. 전체 검색(시연)은 2026-12-04 점검 때 바로가기와 함께 뺐다
// "전체 공지" 방은 맨 위 공지와 겹쳐서 단체 채팅 목록에서만 숨긴다 (2026-12-07 점검. DB 의 방은 그대로)
const NOTICE_CHANNEL = '전체 공지';
// ✅ 진짜로 동작: 단체 채팅 목록·만들기·안 읽은 수, 부서방(DepartmentList), 1:1 대화(DirectList), AI 봇, 드라이브·편집기
// 시연: 업무 메뉴(공지·결재·회의실·캘린더·주간보고·요청)는 예시 데이터, 검색·상태는 화면만
export default function Sidebar({ roomsApi, open, onClose }) {
  const { user, token } = useAuth();
  const { counts } = useUnread();
  const demo = useDemo();
  const navigate = useNavigate();
  const { rooms, loading, create, openBot } = roomsApi;
  const [adding, setAdding] = useState(false);
  const [newName, setNewName] = useState('');
  const [error, setError] = useState('');
  const [showOthers, setShowOthers] = useState(false);
  const [showWork, setShowWork] = useState(true); // 묶음 접기 (▾)
  const [showChannels, setShowChannels] = useState(true);

  const channels = rooms.filter((r) => r.type === 'group' && cleanName(r.name) !== NOTICE_CHANNEL);
  const joined = channels.filter((r) => r.joined);
  const others = channels.filter((r) => !r.joined);
  const botRoom = rooms.find((r) => r.type === 'bot');

  const { unread: noticeCount } = useNotices(); // 내가 대상인데 안 읽은 공지 (실제)
  const approvalCounts = useApprovalCounts();
  const badge = { approval: approvalCounts.todo }; // 내 결재 대기 (실제, 서버)

  const onCreate = async (e) => {
    e.preventDefault();
    const name = newName.trim();
    if (!name) return;
    setError('');
    try {
      const room = await create(name);
      setNewName('');
      setAdding(false);
      navigate(`/rooms/${room.id}`);
    } catch (err) {
      setError(err.message);
    }
  };

  const goBot = async () => {
    try {
      navigate(`/rooms/${botRoom?.id ?? (await openBot())}`);
    } catch (err) {
      setError(err.message);
    }
  };

  const link = ({ isActive }) => `tt-nav ${isActive ? 'active' : ''}`;
  const status = STATUSES.find((s) => s.id === demo.state.status) ?? STATUSES[0];

  return (
    <aside className={`tt-sidebar ${open ? 'open' : ''}`} onClick={(e) => e.target.closest('a,button.tt-nav') && onClose()}>
      <div className="tt-ws">
        <Logo size={30} icon={false} />
      </div>

      <nav className="tt-nav-scroll">
        {/* 맨 위 고정: 공지 · AI 봇 (2026-12-07 점검) */}
        <section className="tt-pinned">
          <NavLink to="/w/notice" className={link}>
            <span>공지</span>
            {noticeCount > 0 && <span className="tt-count">{noticeCount}</span>}
          </NavLink>
          <button type="button" className="tt-nav" onClick={goBot}>
            <span>AI 봇</span>
            {botRoom && counts[botRoom.id] > 0 && <span className="badge-unread">{counts[botRoom.id]}</span>}
          </button>
        </section>

        <section>
          <GroupHead title="업무" open={showWork} onToggle={() => setShowWork((v) => !v)} />
          <Collapse open={showWork}>
            {MENUS.map((m) => (
              <NavLink key={m.key} to={`/w/${m.key}`} className={link} {...hoverPrefetch(() => prefetchPage(token, m.key))}>
                <span>{m.label}</span>
                {badge[m.key] > 0 && <span className="tt-count">{badge[m.key]}</span>}
              </NavLink>
            ))}
          </Collapse>
        </section>

        {/* 대화 칸 순서: 부서방 → 단체 채팅 → 1:1 대화 (회사에서 가장 자주 쓰는 내 부서를 맨 위로) */}
        <DepartmentList rooms={rooms} loading={loading} />

        <section>
          <GroupHead title="단체 채팅" count={`${joined.length}개`} open={showChannels} onToggle={() => setShowChannels((v) => !v)}>
            <button
              type="button"
              className="tt-icon-btn small"
              onClick={() => {
                setAdding((v) => !v);
                setShowChannels(true);
              }}
              title="단체 채팅 만들기"
              aria-label="단체 채팅 만들기"
              aria-expanded={adding}
            >
              ＋
            </button>
          </GroupHead>
          {adding && (
            <form className="tt-add" onSubmit={onCreate}>
              <input value={newName} onChange={(e) => setNewName(e.target.value)} placeholder="새 단체 채팅 이름" maxLength={30} autoFocus aria-label="새 단체 채팅 이름" />
              <button type="submit" disabled={!newName.trim()}>만들기</button>
            </form>
          )}
          {error && <p className="form-error tt-side-error">{error}</p>}
          {loading && <p className="muted tt-side-note">불러오는 중…</p>}
          <Collapse open={showChannels}>
              {joined.map((r) => (
                <NavLink key={r.id} to={`/rooms/${r.id}`} className={link} {...hoverPrefetch(() => prefetchRoom(token, r.id))}>
                  <span className={counts[r.id] > 0 ? 'tt-strong' : ''}># {cleanName(r.name)}</span>
                  {counts[r.id] > 0 && <span className="badge-unread">{counts[r.id] > 99 ? '99+' : counts[r.id]}</span>}
                </NavLink>
              ))}
              {others.length > 0 && (
                <>
                  <button type="button" className="tt-nav tt-more" onClick={(e) => { e.stopPropagation(); setShowOthers((v) => !v); }} aria-expanded={showOthers}>
                    <span>{showOthers ? '▾' : '▸'} 참여할 수 있는 단체 채팅 {others.length}</span>
                  </button>
                  {showOthers &&
                    others.map((r) => (
                      <NavLink key={r.id} to={`/rooms/${r.id}`} className={link}>
                        <span className="muted"># {cleanName(r.name)}</span>
                        <span className="tt-nav-go">{r.memberCount}명</span>
                      </NavLink>
                    ))}
                </>
              )}
          </Collapse>
        </section>

        <DirectList roomsApi={roomsApi} />
      </nav>

      {/* 피그마 시안의 "Upgrade Plan" 자리: 내 프로필 · 상태 */}
      <div className="tt-me">
        <Link to="/profile" title="내 프로필">
          <Avatar user={user} size={36} />
        </Link>
        <span className="tt-me-text">
          <strong>{user.nickname}</strong>
          <label className="tt-status" title="상태 (시연)">
            <span className="tt-dot" style={{ background: status.dot }} />
            <select value={status.id} onChange={(e) => demo.setState((s) => ({ ...s, status: e.target.value }))} aria-label="내 상태">
              {STATUSES.map((s) => (
                <option key={s.id}>{s.id}</option>
              ))}
            </select>
            {user.department && <small>· {user.department}</small>}
          </label>
        </span>
      </div>
    </aside>
  );
}
