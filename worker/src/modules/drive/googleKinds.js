// 구글 문서 파일 종류 (드라이브 서비스·구글 연동이 같이 씀)
// ext: TeamTalk 드라이브에 보이는 이름 끝 (편집기 고르기·아이콘용, 실제 파일은 구글에 있음)
// path: 구글 편집 주소 docs.google.com/<path>/d/<id>/edit
// export: 내려받기 때 바꿀 형식 (구글 → 오피스 파일)
export const GOOGLE_KINDS = {
  document: {
    ext: 'gdoc',
    mime: 'application/vnd.google-apps.document',
    path: 'document',
    exportExt: 'docx',
    exportMime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  },
  spreadsheet: {
    ext: 'gsheet',
    mime: 'application/vnd.google-apps.spreadsheet',
    path: 'spreadsheets',
    exportExt: 'xlsx',
    exportMime: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  },
  presentation: {
    ext: 'gslides',
    mime: 'application/vnd.google-apps.presentation',
    path: 'presentation',
    exportExt: 'pptx',
    exportMime: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  },
};

export const GOOGLE_EXTS = new Set(Object.values(GOOGLE_KINDS).map((k) => k.ext));
export const GOOGLE_PREFIX = 'google:'; // files.stored_name 앞머리
export const isGoogleStored = (storedName) => String(storedName ?? '').startsWith(GOOGLE_PREFIX);
// 구글 문서 이름 끝(.gdoc 등) 떼기 (TeamTalk 이름 → 구글 이름·내려받기 이름)
export const stripGoogleExt = (name) => String(name ?? '').replace(/\.(gdoc|gsheet|gslides)$/i, '');
