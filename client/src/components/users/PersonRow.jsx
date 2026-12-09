import Avatar from './Avatar.jsx';
import { useProfileCard } from './useProfileCard.js';

// 프로필 + 이름 + 부서 한 줄 (읽은 사람 목록, 참여자 목록, 오른쪽 참여자 탭)
// 누르면 프로필 카드 (부서·내선번호·1:1 대화). profile={false} 면 누를 수 없는 줄로
// (읽은 사람 창처럼 가운데 창 안에서는 카드가 창 뒤로 가거나 창이 같이 닫힐 수 있어서 끔)
export default function PersonRow({ user, size = 36, profile = true }) {
  const openProfile = useProfileCard();
  const body = (
    <>
      <Avatar user={user} size={size} />
      <div className="person-text">
        <div className="person-name">{user.nickname}</div>
        {user.department && <div className="person-dept">{user.department}</div>}
      </div>
    </>
  );
  if (!profile || !openProfile || user.role === 'bot') return <div className="person">{body}</div>;
  return (
    <button
      type="button"
      className="person person-button"
      onClick={(e) => openProfile(user, e.currentTarget)}
      title={`${user.nickname} 프로필 보기`}
      aria-haspopup="dialog"
    >
      {body}
    </button>
  );
}
