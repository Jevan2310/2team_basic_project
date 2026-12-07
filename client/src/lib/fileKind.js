// 파일 이름 → 아이콘 종류 (components/drive/DriveIcon.jsx). 서버 드라이브 검색의 종류 worker/src/modules/drive/fileKinds.js 와 같게
// google: 구글 문서·시트·슬라이드 (.gdoc·.gsheet·.gslides) — 같은 모양에 "G" 표시
const KINDS = [
  ['doc', ['docx', 'doc', 'hwp', 'hwpx', 'rtf', 'odt', 'pages']],
  ['sheet', ['xlsx', 'xls', 'csv', 'tsv', 'ods', 'numbers']],
  ['slides', ['pptx', 'ppt', 'odp', 'key']],
  ['pdf', ['pdf']],
  ['image', ['png', 'jpg', 'jpeg', 'gif', 'webp', 'svg', 'bmp', 'heic', 'ai', 'psd']],
  ['video', ['mp4', 'mov', 'avi', 'mkv', 'webm']],
  ['audio', ['mp3', 'wav', 'm4a', 'aac', 'flac']],
  ['archive', ['zip', '7z', 'rar', 'tar', 'gz']],
  ['code', ['js', 'jsx', 'ts', 'tsx', 'json', 'html', 'css', 'xml', 'yml', 'yaml', 'java', 'py', 'sql']],
  ['text', ['txt', 'md', 'log']],
];
const GOOGLE = { gdoc: 'doc', gsheet: 'sheet', gslides: 'slides' };

export function fileKind(name) {
  const ext = (/\.([^.]+)$/.exec(String(name ?? ''))?.[1] ?? '').toLowerCase();
  if (GOOGLE[ext]) return { kind: GOOGLE[ext], google: true };
  return { kind: KINDS.find(([, exts]) => exts.includes(ext))?.[0] ?? 'file', google: false };
}

// 화면에 보일 이름: 구글 문서는 꼬리(.gdoc·.gsheet·.gslides)를 숨김 ("G" 표시로 구분하니까)
export const displayName = (name) => String(name ?? '').replace(/\.(gdoc|gsheet|gslides)$/i, '');
export const isGoogleName = (name) => /\.(gdoc|gsheet|gslides)$/i.test(String(name ?? ''));
