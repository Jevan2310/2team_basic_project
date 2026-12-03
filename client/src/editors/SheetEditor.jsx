import { useEffect, useRef, useState } from 'react';
import { Workbook } from '@fortune-sheet/react';
import '@fortune-sheet/react/dist/index.css';
import { transformExcelToFortune, transformFortuneToExcel } from '@corbe30/fortune-excel';
import JSZip from 'jszip';
import { update as formatValue } from '@fortune-sheet/core';

// 엑셀(xlsx·csv): FortuneSheet (MIT) + FortuneExcel (MIT, 파일 읽기·만들기)
// 주의: 복잡한 서식(피벗·매크로·일부 차트)은 읽을 때 빠지거나 바뀔 수 있다 → 시험판에서 실제 파일로 확인할 것
// 계산값이 저장되지 않은 수식(엑셀이 아닌 프로그램이 만든 파일)은 열 때 빈칸 → 그 칸을 고치면 계산됨
const XLSX_TYPE = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

// 저장 전에 FortuneExcel 이 못 다루는 모양을 고쳐서 넘긴다 (라이브러리 버그 우회)
// 1) 한 번도 열지 않은 시트는 data 가 없고 celldata 만 있음 → 그대로면 빈 시트로 저장돼 내용이 사라짐
// 2) 글자 칸이 inlineStr 인데 조각(s)이 없으면 내보내기가 멈춤 → 일반 칸으로
// 3) 읽어 올 때 숫자가 글자("120")로 들어와서 그대로 저장하면 엑셀에서 글자 칸이 됨 → 일반 서식의 숫자 모양 글자는 숫자로
//    (텍스트 서식 '@' 칸과 0으로 시작하는 값 "0123" 은 그대로 둠)
//    단, 숫자로 바꿔도 글자가 똑같은 것만 ("1.50"·"1.0"·16자리 넘는 번호는 바꾸면 달라지므로 글자 그대로)
const NUMBER = /^-?(0|[1-9]\d*)(\.\d+)?$/;
const sameAsNumber = (v) => NUMBER.test(v) && String(Number(v)) === v && Math.abs(Number(v)) < 1e15;
// 4) 날짜·시간 칸: 내보내기가 화면 글자(m)로 날짜를 다시 만들어 시간대(한국 +9시간)만큼 밀릴 수 있음
//    → 엑셀이 실제로 저장하는 값(날짜 일련번호)을 숫자로 두고 날짜 서식만 붙여 내보냄 (엑셀에서 똑같이 날짜로 보임)
function fixCell(c) {
  if (!c) return c;
  if (c.ct?.t === 'd' && c.v !== '' && c.v != null && Number.isFinite(Number(c.v))) return { ...c, v: Number(c.v), ct: { fa: c.ct.fa, t: 'n' } };
  if (c.ct?.t === 'inlineStr' && !Array.isArray(c.ct.s)) return { ...c, ct: { fa: 'General', t: 'g' } };
  if (!c.f && typeof c.v === 'string' && sameAsNumber(c.v) && c.ct?.fa !== '@' && (c.ct?.t ?? 'g') !== 's') {
    return { ...c, v: Number(c.v), ct: { fa: c.ct?.fa ?? 'General', t: 'n' } };
  }
  return c;
}
function exportableRef(sheetRef) {
  const api = sheetRef.current;
  return {
    current: {
      getSheet: () => api.getSheet(),
      getAllSheets: () =>
        api.getAllSheets().map((sheet) => {
          const data = sheet.data ?? api.celldataToData(sheet.celldata ?? [], sheet.row, sheet.column) ?? [];
          return { ...sheet, data: data.map((row) => (row ?? []).map(fixCell)) };
        }),
    },
  };
}

// 안전: FortuneSheet 는 "=" 로 시작하는 값·서식 있는 글자 조각을 HTML 그대로 화면에 넣는다 (다른 사람이 올린 파일이면 스크립트 실행 위험)
// → 읽은 직후 태그가 시작될 수 있는 "<글자" 사이에 빈칸을 넣어 태그가 되지 못하게 한다 (수식 =A1<B2 → =A1< B2, 계산 결과는 같음)
//   보통 글자 칸은 라이브러리가 이미 막으므로 건드리지 않는다. 칸 링크는 http·https·mailto 만 남긴다
const TAG_START = /<(?=[a-zA-Z!/?])/g;
const defang = (v) => (typeof v === 'string' ? v.replace(TAG_START, '< ') : v);
const rawPrefix = (v) => typeof v === 'string' && (v.trimStart().startsWith('=') || v.startsWith('<span'));
const noQuotes = (v) => (typeof v === 'string' ? v.replace(/['"<>]/g, '') : v);
function safeCell(c) {
  if (!c || typeof c !== 'object') return c;
  const out = { ...c, f: defang(c.f) };
  if (rawPrefix(c.v)) out.v = defang(c.v);
  if (rawPrefix(c.m)) out.m = defang(c.m);
  if (Array.isArray(c.ct?.s)) {
    out.ct = { ...c.ct, s: c.ct.s.map((run) => Object.fromEntries(Object.entries(run ?? {}).map(([k, v]) => [k, k === 'v' ? defang(v) : noQuotes(v)]))) };
  }
  return out;
}
// 숫자 칸: 읽기 라이브러리가 값을 글자("46354")로 넘겨서 날짜·시간·통화 서식이 안 먹고 숫자 그대로 보임
// → 숫자로 바꾸고 화면 글자(m)를 서식대로 만들어 둔다. (표 라이브러리는 1 미만 시간(10:30 = 0.4375)을 "#####"로 그려서
//    화면 글자만 하루를 더해 만든다 — 시간 서식에는 날짜가 안 보이므로 같은 글자, 저장되는 값은 그대로)
function withNumbers(c) {
  if (!c || c.ct?.t !== 'n' || typeof c.v !== 'string' || c.v.trim() === '' || !Number.isFinite(Number(c.v))) return c;
  const v = Number(c.v);
  let m = c.m;
  if (m == null || m === c.v) {
    try {
      m = String(formatValue(c.ct.fa ?? 'General', v >= 0 && v < 1 && c.ct.fa && c.ct.fa !== 'General' ? v + 1 : v));
    } catch {
      m = c.v;
    }
  }
  return { ...c, v, m };
}

function safeSheets(sheets) {
  return (sheets ?? []).map((sh) => {
    const hyperlink = Object.fromEntries(
      Object.entries(sh.hyperlink ?? {}).filter(([, link]) => link?.linkType !== 'webpage' || /^(https?:|mailto:)/i.test(String(link.linkAddress ?? '').trim())),
    );
    return {
      ...sh,
      // 기본 줄 높이·칸 너비가 없는 파일(빈 엑셀 등)은 칸 크기가 0으로 읽혀 격자가 안 보임 → 편집기 기본값으로
      defaultRowHeight: Number(sh.defaultRowHeight) || 19,
      defaultColWidth: Number(sh.defaultColWidth) || 73,
      // 줄·칸 개수가 없는 파일(빈 엑셀)은 칸 이름이 "A1:NaN"처럼 나옴 → 엑셀처럼 100줄 · 26칸(A~Z)
      ...(Number(sh.row) > 0 ? {} : { row: 100 }),
      ...(Number(sh.column) > 0 ? {} : { column: 26 }),
      celldata: sh.celldata?.map((cell) => ({ ...cell, v: withNumbers(safeCell(cell.v)) })),
      data: sh.data?.map((row) => row?.map((c) => withNumbers(safeCell(c)))),
      ...(sh.hyperlink ? { hyperlink } : {}),
    };
  });
}

// 이 편집기로 저장하면 빠지는 것: 원본 xlsx 안을 들여다보고 미리 알려 줌 (라이브러리가 아직 못 다루는 것들)
const LOSSY_CHECKS = [
  ['조건부 서식', (x) => x.sheets.includes('<conditionalFormatting')],
  ['틀 고정', (x) => /<pane[^>]*state="frozen/.test(x.sheets)],
  ['메모', (x) => x.names.some((n) => /^xl\/(comments|threadedComments)/.test(n))],
  ['차트', (x) => x.names.some((n) => n.startsWith('xl/charts/'))],
  ['피벗', (x) => x.names.some((n) => n.startsWith('xl/pivotTables/'))],
  ['이름 정의', (x) => /<definedName (?![^>]*_xlnm\.)/.test(x.workbook)],
  ['숨긴 시트', (x) => /<sheet [^>]*state="(hidden|veryHidden)"/.test(x.workbook)],
  ['시트 보호', (x) => x.sheets.includes('<sheetProtection') || x.workbook.includes('<workbookProtection')],
  ['필터', (x) => x.sheets.includes('<autoFilter')],
  ['칸 안의 부분 서식', (x) => /<si>\s*<r>/.test(x.strings)],
];
async function findLossy(blob) {
  try {
    const zip = await JSZip.loadAsync(blob);
    const names = Object.keys(zip.files);
    const read = async (re) => (await Promise.all(names.filter((n) => re.test(n)).map((n) => zip.file(n).async('string')))).join('\n');
    const x = { names, sheets: await read(/^xl\/worksheets\/[^/]+\.xml$/), workbook: await read(/^xl\/workbook\.xml$/), strings: await read(/^xl\/sharedStrings\.xml$/) };
    return LOSSY_CHECKS.filter(([, test]) => test(x)).map(([label]) => label);
  } catch {
    return [];
  }
}

// 칸 링크는 window.open 으로 열리는데 noopener 가 없음 → 열린 페이지가 우리 화면을 다른 곳으로 보낼 수 있음
// 엑셀 편집기가 열려 있는 동안만 window.open 에 noopener 를 붙인다 (여러 개 열려도 한 번만 감쌈)
let openGuards = 0;
let originalOpen = null;
function useSafeWindowOpen() {
  useEffect(() => {
    if (openGuards++ === 0) {
      originalOpen = window.open;
      window.open = (url, target, features) => originalOpen.call(window, url, target || '_blank', features ? `${features},noopener,noreferrer` : 'noopener,noreferrer');
    }
    return () => {
      if (--openGuards === 0) window.open = originalOpen;
    };
  }, []);
}

// 보고 있던 시트 표시(status 1)가 없는 파일(우리 편집기가 저장한 파일 등)은 FortuneSheet 가 "sheet not found" 로 멈춤 → 첫 시트를 보이게
function withActiveSheet(sheets) {
  if (!sheets?.length || sheets.some((sh) => Number(sh.status) === 1)) return sheets;
  return sheets.map((sh, i) => ({ ...sh, status: i === 0 ? 1 : 0 }));
}

export default function SheetEditor({ blob, file, readOnly, saverRef, onDirty }) {
  const [sheets, setSheets] = useState(null);
  const [key, setKey] = useState(0);
  const [error, setError] = useState('');
  const sheetRef = useRef(null);
  // 열면서 라이브러리가 열 너비·줄 높이를 맞추는 동작은 "고침"으로 치지 않음 → 사람이 표를 누르거나 키를 친 뒤부터 셈
  const readyRef = useRef(false);
  const [lossy, setLossy] = useState([]);
  const lossyRef = useRef([]);
  const lossyOkRef = useRef(false);
  const isCsv = /\.csv$/i.test(file.name);
  useSafeWindowOpen();

  useEffect(() => {
    let cancelled = false;
    readyRef.current = false;
    lossyOkRef.current = false;
    if (!isCsv) {
      findLossy(blob).then((list) => {
        if (cancelled) return;
        lossyRef.current = list;
        setLossy(list);
      });
    }
    const asFile = new File([blob], file.name, { type: isCsv ? 'text/csv' : XLSX_TYPE });
    // 넷째 인자(ref)를 비워 둔다: 라이브러리가 읽은 직후 타이머로 열 너비를 다시 맞추는데, 표가 준비되기 전이면 "sheet not found" 로 멈춤
    // (열 너비·줄 높이는 시트 정보 config 에 이미 들어 있어 표가 그릴 때 반영됨)
    transformExcelToFortune(asFile, (s) => !cancelled && setSheets(withActiveSheet(safeSheets(s))), setKey, { current: null })
      .catch((err) => !cancelled && setError(`이 파일을 읽지 못했어요. (${err?.message ?? err})`));
    return () => {
      cancelled = true;
    };
  }, [blob, file.name, isCsv]);

  useEffect(() => {
    saverRef.current = async () => {
      // 저장하면 빠지는 것이 있으면 처음 한 번 묻는다
      if (lossyRef.current.length && !lossyOkRef.current) {
        const ok = window.confirm(`저장하면 이 파일의 ${lossyRef.current.join(', ')}이(가) 빠져요.\n원본이 필요하면 취소하고 ⬇ 로 먼저 받아 두세요.\n그래도 저장할까요?`);
        if (!ok) throw Object.assign(new Error('저장을 취소했어요.'), { cancelled: true });
        lossyOkRef.current = true;
      }
      const out = await transformFortuneToExcel(exportableRef(sheetRef), isCsv ? 'csv' : 'xlsx', false);
      return new Blob([out], { type: isCsv ? 'text/csv' : XLSX_TYPE });
    };
    return () => {
      saverRef.current = null;
    };
  }, [saverRef, isCsv]);

  if (error) return <p className="form-error viewer-message">{error}</p>;
  if (!sheets) return <p className="muted viewer-message">표를 읽는 중…</p>;
  return (
    <div className="sheet-editor" onPointerDownCapture={() => (readyRef.current = true)} onKeyDownCapture={() => (readyRef.current = true)}>
      {lossy.length > 0 && !readOnly && (
        <p className="viewer-banner">저장하면 빠지는 것: {lossy.join(', ')} — 원본이 필요하면 ⬇ 로 먼저 받아 두세요.</p>
      )}
      <div className="sheet-host">
        <Workbook
          key={key}
          ref={sheetRef}
          data={sheets}
          allowEdit={!readOnly}
          showToolbar={!readOnly}
          // onOp: 사람이 실제로 고칠 때만 옴 (onChange 는 열 때·계산할 때도 와서 "고침" 판단에 못 씀)
          onOp={() => readyRef.current && onDirty()}
        />
      </div>
    </div>
  );
}
