import { fileKind } from '../../lib/fileKind.js';

// 드라이브 아이콘: 색 없는 선 아이콘 (글자색을 따라감 → 기본은 흐린 회색, 고른 줄은 강조색)
// 구글 문서·시트·슬라이드는 같은 모양에 오른쪽 아래 작은 "G" 표시로 구분
// 폴더는 아이콘 없이 펼침 표시(›)만 (탐색기 Explorer.jsx)

const S = { fill: 'none', stroke: 'currentColor', strokeWidth: 1.6, strokeLinecap: 'round', strokeLinejoin: 'round' };
const PAGE = 'M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z';
const FOLD = 'M14 3v5h5';

// 파일 종류별 안쪽 그림 (종이 모양 위에)
const INNER = {
  doc: <path d="M9 12.5h6M9 15.5h6M9 9.5h2" />,
  sheet: (
    <>
      <rect x="8.5" y="11" width="7" height="6.5" rx="0.6" />
      <path d="M8.5 14.25h7M12 11v6.5" />
    </>
  ),
  slides: (
    <>
      <rect x="8" y="11.5" width="8" height="5" rx="0.6" />
      <path d="M12 16.5v1.5" />
    </>
  ),
  pdf: <path d="M9.5 17.5v-5h1.75a1.6 1.6 0 0 1 0 3.2H9.5M14.5 12.5v5" />,
  image: (
    <>
      <circle cx="10" cy="11.5" r="1.1" />
      <path d="M8 17.5l2.6-2.8 1.8 1.8 1.5-1.6 2.1 2.6z" />
    </>
  ),
  video: <path d="M10.5 11.5v5.5l4.5-2.75z" />,
  audio: (
    <>
      <path d="M11.5 16.5v-5l3.5-1v4.5" />
      <circle cx="10.4" cy="16.6" r="1.1" />
      <circle cx="13.9" cy="15.1" r="1.1" />
    </>
  ),
  archive: <path d="M11 5h1M12 7h1M11 9h1M12 11h1M11 13h2v3h-2z" />,
  code: <path d="M10.5 12l-2 2.5 2 2.5M13.5 12l2 2.5-2 2.5" />,
  text: <path d="M9 11.5h6M9 14.5h6M9 17.5h4" />,
  file: null,
};

export function FileIcon({ name, size = 16 }) {
  const { kind, google } = fileKind(name);
  return (
    <span className={`drive-icon${google ? ' is-google' : ''}`} style={{ width: size, height: size }} aria-hidden="true">
      <svg viewBox="0 0 24 24" width={size} height={size} {...S}>
        <path d={PAGE} />
        <path d={FOLD} />
        {INNER[kind] ?? null}
      </svg>
      {google && <span className="drive-icon-g">G</span>}
    </span>
  );
}

// 탐색기 맨 위 "드라이브"·"휴지통", 권한 끊긴 폴더 자물쇠, 펼침 표시
const GLYPH = {
  home: <path d="M4 11l8-6.5 8 6.5M6 9.5V19h4.5v-5h3v5H18V9.5" />,
  trash: <path d="M4.5 7h15M10 11v5.5M14 11v5.5M6.5 7l.8 12a1.5 1.5 0 0 0 1.5 1.4h6.4a1.5 1.5 0 0 0 1.5-1.4l.8-12M9.5 7V4.5h5V7" />,
  lock: (
    <>
      <rect x="5.5" y="11" width="13" height="9" rx="2" />
      <path d="M8.5 11V8a3.5 3.5 0 0 1 7 0v3" />
    </>
  ),
  chevron: <path d="M9.5 6.5l5.5 5.5-5.5 5.5" />,
};

export function Glyph({ name, size = 16, className = '' }) {
  return (
    <svg className={`drive-glyph ${className}`} viewBox="0 0 24 24" width={size} height={size} {...S} aria-hidden="true">
      {GLYPH[name]}
    </svg>
  );
}
