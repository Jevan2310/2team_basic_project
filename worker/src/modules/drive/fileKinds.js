// 파일 종류 → 확장자 (드라이브 검색 GET /api/drive/search?kind=…, 봇 파일 찾기)
// 화면 client/src/lib/fileKind.js 의 분류와 같게 (바꿀 때 둘 다)
export const KIND_EXTS = {
  doc: ['docx', 'doc', 'hwp', 'hwpx', 'rtf', 'odt', 'pages', 'gdoc'],
  sheet: ['xlsx', 'xls', 'csv', 'tsv', 'ods', 'numbers', 'gsheet'],
  slides: ['pptx', 'ppt', 'odp', 'key', 'gslides'],
  pdf: ['pdf'],
  image: ['png', 'jpg', 'jpeg', 'gif', 'webp', 'svg', 'bmp', 'heic', 'ai', 'psd'],
  video: ['mp4', 'mov', 'avi', 'mkv', 'webm'],
  audio: ['mp3', 'wav', 'm4a', 'aac', 'flac'],
  archive: ['zip', '7z', 'rar', 'tar', 'gz'],
  code: ['jsx', 'ts', 'tsx', 'json', 'html', 'css', 'xml', 'yml', 'yaml', 'java', 'py', 'sql'],
  text: ['txt', 'md', 'log'],
};
export const FILE_KINDS = Object.keys(KIND_EXTS);
