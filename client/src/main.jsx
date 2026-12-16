import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import './index.css';
import App from './App.jsx';
import { AuthProvider } from './auth/AuthContext.jsx';
import PerUser from './auth/PerUser.jsx';
import LogoutRedirect from './auth/LogoutRedirect.jsx';
import { applyTheme, watchTheme } from './lib/theme.js';

// 화면 테마(밝게 · 어둡게 · 시스템) 걸기 + 컴퓨터 설정 · 다른 탭 변경 따라가기
applyTheme();
watchTheme();

// 새로고침할 때 브라우저가 예전 스크롤 위치를 되살리지 않게 한다.
// 화면 높이는 창에 딱 맞고 스크롤은 메시지 목록 안에서만 하므로, 되살리면 상단 메뉴가 잠깐 가려진다.
try {
  window.history.scrollRestoration = 'manual';
} catch {
  // 지원하지 않는 브라우저면 무시
}

// 페이지 자체는 스크롤하지 않는다 (스크롤은 앱 칸 #root 와 그 안의 목록에서만, index.css).
// overflow: hidden 이어도 포커스 이동·확장 프로그램이 붙인 요소 때문에 페이지가 밀려 올라갈 수 있어서, 밀리면 바로 맨 위로 되돌린다
window.addEventListener('scroll', () => {
  if (window.scrollX || window.scrollY) window.scrollTo(0, 0);
});

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <BrowserRouter>
      <AuthProvider>
        <LogoutRedirect />
        <PerUser>
          <App />
        </PerUser>
      </AuthProvider>
    </BrowserRouter>
  </StrictMode>,
);
