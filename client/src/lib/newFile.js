// 새 파일 만들기: 빈 파일을 브라우저에서 만들어 (기존 "올리기"로) 폴더에 넣는다
// → 권한 확인·활동 기록·다른 사람 화면 갱신·봇 검색이 올리기와 똑같이 따라온다
import JSZip from 'jszip';

export const NEW_FILE_KINDS = [
  { key: 'md', label: '문서', ext: '.md', desc: '제목·목록·표를 쓰는 글 (마크다운)', defaultName: '제목 없는 문서' },
  { key: 'txt', label: '텍스트', ext: '.txt', desc: '꾸밈 없는 메모', defaultName: '새 메모' },
  { key: 'xlsx', label: '엑셀', ext: '.xlsx', desc: '표·수식 (여러 시트)', defaultName: '제목 없는 시트' },
  // 구글: 만든 사람의 구글 드라이브에 생기고, 팀원과 실시간으로 같이 편집 (구글 계정 연결 필요, 서버 googleFiles.js)
  { key: 'gdoc', google: 'document', label: '구글 문서', ext: '.gdoc', desc: '구글 문서 — 여러 명이 동시에 편집 (내 구글 드라이브에 저장)', defaultName: '제목 없는 문서' },
  { key: 'gsheet', google: 'spreadsheet', label: '구글 시트', ext: '.gsheet', desc: '구글 시트 — 여러 명이 동시에 편집 (내 구글 드라이브에 저장)', defaultName: '제목 없는 스프레드시트' },
  { key: 'gslides', google: 'presentation', label: '구글 슬라이드', ext: '.gslides', desc: '구글 슬라이드 — 여러 명이 동시에 편집 (내 구글 드라이브에 저장)', defaultName: '제목 없는 프레젠테이션' },
];

// 시트 하나짜리 빈 엑셀 (.xlsx 는 XML 파일 몇 개를 zip 으로 묶은 것)
async function blankXlsx() {
  const zip = new JSZip();
  zip.file(
    '[Content_Types].xml',
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>',
  );
  zip.file(
    '_rels/.rels',
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>',
  );
  zip.file(
    'xl/workbook.xml',
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Sheet1" sheetId="1" r:id="rId1"/></sheets></workbook>',
  );
  zip.file(
    'xl/_rels/workbook.xml.rels',
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>',
  );
  zip.file(
    'xl/worksheets/sheet1.xml',
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetFormatPr defaultRowHeight="15"/><sheetData/></worksheet>',
  );
  zip.file(
    'xl/styles.xml',
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><fonts count="1"><font><sz val="11"/><name val="Calibri"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/></cellXfs></styleSheet>',
  );
  return zip.generateAsync({ type: 'blob', mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
}

// 이름(확장자 없이 적어도 됨) + 종류 → 올릴 File
export async function makeBlankFile(kindKey, name) {
  const kind = NEW_FILE_KINDS.find((k) => k.key === kindKey);
  const base = name.trim().replace(/\.(md|txt|xlsx)$/i, '');
  const fileName = `${base}${kind.ext}`;
  if (kind.key === 'xlsx') {
    return new File([await blankXlsx()], fileName, { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
  }
  const text = kind.key === 'md' ? `# ${base}\n\n` : '';
  return new File([text], fileName, { type: kind.key === 'md' ? 'text/markdown' : 'text/plain' });
}

// 폴더에 같은 이름이 있으면 "이름 (2)" 처럼 비어 있는 이름 찾기
export function freeName(base, ext, takenNames) {
  const taken = new Set(takenNames.map((n) => n.toLowerCase()));
  if (!taken.has(`${base}${ext}`.toLowerCase())) return base;
  for (let i = 2; i < 100; i += 1) if (!taken.has(`${base} (${i})${ext}`.toLowerCase())) return `${base} (${i})`;
  return `${base} ${Date.now()}`;
}
