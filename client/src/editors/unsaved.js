// [편집기 시험판 A] 저장 안 한 탭이 있는지 — 위쪽 메뉴(프로필·상태·로그아웃)로 드라이브를 떠날 때 한 번 묻기 위해
// (BrowserRouter 라서 react-router 의 useBlocker 를 쓸 수 없음 → 메뉴를 누를 때 직접 확인)
let unsavedCount = 0;

export function setUnsavedCount(n) {
  unsavedCount = n;
}

export function confirmLeave() {
  return unsavedCount === 0 || window.confirm('저장하지 않은 내용이 있어요. 이 화면을 떠나면 사라져요. 그래도 갈까요?');
}
