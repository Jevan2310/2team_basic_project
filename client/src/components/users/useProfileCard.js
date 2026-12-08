import { createContext, useContext } from 'react';

// 프로필 카드를 여는 함수를 나눠 주는 통로 (ProfileCard.jsx 의 ProfileCardProvider 가 값을 넣음).
// 화면 빠른 새로고침(Fast Refresh)이 깨지지 않게 컴포넌트 파일과 따로 둔다.
export const ProfileCardContext = createContext(null);

// 누를 곳에서 쓰는 함수: openProfile(user, 누른 요소). Provider 가 없거나 로그인 전이면 null
export function useProfileCard() {
  return useContext(ProfileCardContext);
}
