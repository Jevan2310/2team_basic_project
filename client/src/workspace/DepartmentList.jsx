import { useEffect, useState } from 'react';
import { NavLink } from 'react-router-dom';
import { useUnread } from '../notifications/useUnread.js';
import { api } from '../lib/api.js';
import { useAuth } from '../auth/useAuth.js';
import { hoverPrefetch } from '../lib/fetchCache.js';
import { prefetchRoom } from '../chat/useRoomMessages.js';
import { roomTitle } from '../chat/roomTitle.js';
import GroupHead, { Collapse } from './GroupHead.jsx';
import Icon from '../components/common/Icon.jsx';

// 왼쪽 메뉴의 "부서" 칸: 내 부서방(들어갈 수 있음) + 다른 부서(접어 두고, 펼치면 이름만 🔒)
// 다른 부서는 부서 이름 목록만 쓴다. 방 번호나 대화 내용은 서버가 주지 않는다 (rooms.access.js)
// 최종 관리자 (2026-12-18): 서버가 모든 부서방을 준다 → 참여한 다른 부서방은 내 부서방 아래에 늘 보이고,
//   아직 안 들어간 방은 "다른 부서"를 펼치면 잠금 없이 보임 (열면 참여)
export default function DepartmentList({ rooms, loading }) {
  const { token, user } = useAuth();
  const { counts } = useUnread();
  const [departments, setDepartments] = useState([]);
  const [showOthers, setShowOthers] = useState(false); // 다른 부서 펼침 (처음에는 접힘)
  const [open, setOpen] = useState(true); // 묶음 접기 (▾)

  useEffect(() => {
    let cancelled = false;
    api('/departments')
      .then((d) => !cancelled && setDepartments(d.departments))
      .catch(() => {}); // 못 받아도 내 부서방은 보인다
    return () => {
      cancelled = true;
    };
  }, []);

  const deptRooms = rooms.filter((r) => r.type === 'department');
  // 최종 관리자가 아니면 서버가 주는 부서방은 내 부서방뿐 → 화면의 내 부서 값이 잠깐 늦어도 그대로 내 방으로
  const isMine = (r) => user.role !== 'owner' || r.department === user.department;
  const own = deptRooms.filter(isMine);
  const mine = [...own, ...deptRooms.filter((r) => !isMine(r) && r.joined)];
  const openOthers = deptRooms.filter((r) => !isMine(r) && !r.joined); // 최종 관리자만 생김
  // 신규 입사자 안내 (2026-12-18): 부서가 없는 사람 · 인사팀 · 관리자에게만 오는 방 — 부서 묶음 맨 위에
  const onboarding = rooms.filter((r) => r.type === 'onboarding');
  const others = departments.filter((d) => !deptRooms.some((r) => r.department === d.name));
  // 방 목록을 받기 전에는 내 부서도 🔒 로 잠깐 보일 수 있어서 기다린다
  if (loading || (deptRooms.length === 0 && onboarding.length === 0 && others.length === 0)) return null;

  return (
    <section>
      <GroupHead title="부서" count={`${mine.length + onboarding.length}개`} open={open} onToggle={() => setOpen((v) => !v)} />
      <Collapse open={open}>
      {onboarding.map((r) => (
        <NavLink key={r.id} to={`/rooms/${r.id}`} className={({ isActive }) => `tt-nav ${isActive ? 'active' : ''}`} {...hoverPrefetch(() => prefetchRoom(token, r.id))}>
          <span className="tt-room tt-room-dept tt-room-onboarding">
            <span className="tt-room-mark" aria-hidden="true">
              <Icon name="user-plus" size={14} />
            </span>
            {roomTitle(r)}
          </span>
          {counts[r.id] > 0 && <span className="badge-unread">{counts[r.id] > 99 ? '99+' : counts[r.id]}</span>}
        </NavLink>
      ))}
      {mine.map((r) => (
        <NavLink key={r.id} to={`/rooms/${r.id}`} className={({ isActive }) => `tt-nav ${isActive ? 'active' : ''}`} {...hoverPrefetch(() => prefetchRoom(token, r.id))}>
          <span className="tt-room tt-room-dept">
            <span className="tt-room-mark" aria-hidden="true">
              <Icon name="building" size={14} />
            </span>
            {roomTitle(r)}
          </span>
          {counts[r.id] > 0 && <span className="badge-unread">{counts[r.id] > 99 ? '99+' : counts[r.id]}</span>}
        </NavLink>
      ))}
      {others.length + openOthers.length > 0 && (
        // 휴대폰에서는 왼쪽 메뉴의 button.tt-nav 를 누르면 메뉴가 닫힌다 → 펼치기만 하는 버튼이라 그 동작을 막는다
        <button
          type="button"
          className="tt-nav tt-more"
          onClick={(e) => {
            e.stopPropagation();
            setShowOthers((v) => !v);
          }}
          aria-expanded={showOthers}
        >
          <span className="tt-more-label">
            <span className={`tt-group-caret ${showOthers ? '' : 'closed'}`} aria-hidden="true">
              <Icon name="chevron-down" size={12} />
            </span>
            다른 부서 {others.length + openOthers.length}
          </span>
        </button>
      )}
      {showOthers &&
        openOthers.map((r) => (
          <NavLink key={r.id} to={`/rooms/${r.id}`} className={({ isActive }) => `tt-nav ${isActive ? 'active' : ''}`} title="최종 관리자 · 열면 참여해요">
            <span className="tt-room tt-room-dept">
              <span className="tt-room-mark" aria-hidden="true">
                <Icon name="building" size={14} />
              </span>
              {roomTitle(r)}
            </span>
          </NavLink>
        ))}
      {showOthers &&
        others.map((d) => (
          <div key={d.id} className="tt-nav tt-locked" title="그 부서 사람만 들어갈 수 있어요">
            <span>{d.name}</span>
            <span>잠김</span>
          </div>
        ))}
      </Collapse>
    </section>
  );
}
