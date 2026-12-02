// 메인(메신저) 화면 주소인지: / , /rooms/:id , /w/:메뉴
// 메인에서는 채팅이 가운데에 있으니 오른쪽 아래 채팅 팝업을 띄우지 않는다. 드라이브·편집기 페이지에서는 팝업.
export const isMessengerPath = (pathname) => pathname === '/' || pathname.startsWith('/rooms/') || pathname.startsWith('/w/');
