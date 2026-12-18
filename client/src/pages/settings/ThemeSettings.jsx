import { useState } from 'react';
import { THEMES, getTheme, setTheme } from '../../lib/theme.js';

// 설정 › 화면: 테마 (다크 모드, 2026-12-14). 누르면 바로 바뀌고 이 브라우저에 저장 — 예전 프로필 화면 맨 아래에서 옮겨 옴 (2026-12-18)
export default function ThemeSettings() {
  const [theme, setThemeState] = useState(getTheme);
  const pick = (value) => {
    setTheme(value);
    setThemeState(value);
  };
  return (
    <section className="profile-group" aria-labelledby="pg-theme">
      <h2 id="pg-theme" className="profile-group-title">테마</h2>
      <div className="theme-seg" role="group" aria-label="화면 테마">
        {THEMES.map((t) => (
          <button key={t.value} type="button" aria-pressed={theme === t.value} onClick={() => pick(t.value)}>
            {t.label}
          </button>
        ))}
      </div>
      <small className="muted">이 브라우저에만 저장돼요. '시스템 따라가기'는 컴퓨터의 밝게 · 어둡게 설정을 따라가요.</small>
    </section>
  );
}
