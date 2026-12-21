import { useCallback, useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useAuth } from '../../auth/useAuth.js';
import { api } from '../../lib/api.js';
import Dialog from '../../components/common/Dialog.jsx';
import { columnLabel, formatCell, rowTitle, filterColumn, isInternalColumn, isLessColumn, TABLE_DESC } from './dataLabels.js';

// 관리자 페이지 '데이터' 탭 (/admin/data, 최종 관리자만, 2026-12-11) — 현황 + 보기 + 정해 둔 정리
//   현황: DB 크기 · 표 수 · 줄 수, 드라이브 저장소(R2) 사용량 · 오늘 쓰기 횟수 (추가 요금 상한 대비)
//   정리: 서버가 정해 둔 작업만 (지울 줄 수를 먼저 보여 주고 확인 창)
//   데이터 상세(표 보기): 왼쪽 묶음별 표 목록 + 오른쪽 내용 (2026-12-21), 읽기 전용, 최근 줄부터. 비밀 칸(해시 · 토큰)은 •••, 본인만 보는 연락처는 (본인만), 메시지 본문은 (대화 내용)
//     칸 이름 · 값은 한국어로(dataLabels.js), 번호는 이름으로, 줄을 누르면 자세히 보기 (2026-12-16)
//   고치기 · 지우기는 각 기능 화면에서 (연결된 데이터가 어긋나지 않게)
//   주소로 바로 열기: /admin/data?table=ops_errors&q=drive — 대시보드 탭에서 칸을 누르면 이렇게 들어옴
const fmtBytes = (n) => {
  if (n == null) return '-';
  if (n < 1024) return `${n}B`;
  if (n < 1024 ** 2) return `${(n / 1024).toFixed(1)}KB`;
  if (n < 1024 ** 3) return `${(n / 1024 ** 2).toFixed(1)}MB`;
  return `${(n / 1024 ** 3).toFixed(2)}GB`;
};
const num = (n) => Number(n ?? 0).toLocaleString('ko-KR');

export default function DataPanel() {
  const { token } = useAuth();
  const [overview, setOverview] = useState(null);
  const [cleanups, setCleanups] = useState(null);
  const [error, setError] = useState('');
  const [note, setNote] = useState(null);
  const [confirm, setConfirm] = useState(null); // 정리 확인 창
  const [params] = useSearchParams();
  const [open, setOpen] = useState(() => params.get('table')); // 보고 있는 표 이름 (주소의 ?table= 로 처음부터 열 수 있음)
  // 주소로 열린 표의 처음 조건 (?q= 찾기 글자 · ?days= 기간 · ?f= 'status:진행' 걸러 보기)
  const [first] = useState(() => ({ q: params.get('q') ?? '', days: params.get('days'), mins: params.get('mins'), f: params.get('f') ?? '', row: params.get('row') }));
  const [listQ, setListQ] = useState(''); // 표 목록 찾기 (표 이름 + 데이터 내용)
  const [hits, setHits] = useState(null); // 데이터에서 찾음 { q, results } (2026-12-21, 2글자부터)
  const [openQ, setOpenQ] = useState(''); // '데이터에서 찾음'으로 연 표 → 오른쪽 '이 표에서 찾기'에 그 말을 채움
  const [showEmpty, setShowEmpty] = useState(false); // 빈 표(0줄)도 보기
  const [showCleanups, setShowCleanups] = useState(false); // 지울 게 없어도 정리 목록 펼치기

  const load = useCallback(() => {
    Promise.all([api('/admin/data', { token }), api('/admin/data/cleanups', { token })])
      .then(([o, c]) => {
        setOverview(o);
        setCleanups(c.cleanups);
        setError('');
      })
      .catch((e) => setError(e.message));
  }, [token]);
  useEffect(() => {
    load();
  }, [load]);
  // 왼쪽 찾기 칸: 표 이름은 화면에서 바로, 데이터 내용은 서버에서 (0.35초 기다렸다가 — 칠 때마다 모든 표를 세지 않게)
  useEffect(() => {
    const w = listQ.trim();
    if ([...w].length < 2) return undefined;
    let alive = true;
    const id = setTimeout(() => {
      api(`/admin/data/search?${new URLSearchParams({ q: w })}`, { token })
        .then((d) => alive && setHits({ q: w, results: d.results }))
        .catch((e) => alive && setHits({ q: w, results: [], error: e.message }));
    }, 350);
    return () => {
      alive = false;
      clearTimeout(id);
    };
  }, [listQ, token]);
  useEffect(() => {
    if (!note) return undefined;
    const id = setTimeout(() => setNote(null), 3000);
    return () => clearTimeout(id);
  }, [note]);

  const runCleanup = async (c) => {
    setConfirm(null);
    try {
      const r = await api(`/admin/data/cleanups/${c.key}`, { method: 'POST', token });
      setNote({ text: `${r.label}: ${num(r.deleted)}줄을 지웠어요.` });
      load();
    } catch (e) {
      setNote({ text: e.message, bad: true });
    }
  };

  const totalRows = overview?.tables.reduce((n, t) => n + t.rows, 0) ?? 0;
  const s = overview?.storage;
  const usedPct = s ? Math.min(100, (s.bytes / s.maxBytes) * 100) : 0;
  // 표 목록: 찾기 글자(이름 · 설명 · DB 이름) + 빈 표는 접어 둠 (찾을 때 · 열어 둔 표는 보임)
  const word = listQ.trim().toLowerCase();
  const matches = (t) => !word || `${t.area} ${t.label} ${t.name} ${TABLE_DESC[t.name] ?? ''}`.toLowerCase().includes(word);
  const listed = overview ? overview.tables.filter((t) => matches(t) && (showEmpty || word || t.rows > 0 || t.name === open)) : [];
  const empties = overview ? overview.tables.filter((t) => matches(t) && t.rows === 0 && t.name !== open) : [];
  const emptyCount = empties.length;
  const cleanTotal = cleanups ? cleanups.reduce((n, c) => n + c.count, 0) : 0;
  const areas = [...new Set(listed.map((t) => t.area))];
  // 데이터에서 찾음: 지금 찾는 말의 결과만 (아직 안 왔으면 '찾는 중', 2글자 미만이면 없음)
  const found = [...listQ.trim()].length >= 2 ? (hits?.q === listQ.trim() ? hits : { q: listQ.trim(), results: null }) : null;
  // 오른쪽에 보일 표: 고른 표 → 없으면 줄이 있는 첫 표 (2026-12-21 왼쪽 목록 + 오른쪽 내용)
  const shownTable = overview?.tables.some((t) => t.name === open) ? open : (overview?.tables.find((t) => t.rows > 0) ?? overview?.tables[0])?.name;

  return (
    <>
      {error && <p className="form-error" role="alert">{error}</p>}
      {note && (
        <p className={`adm-note ${note.bad ? 'bad' : ''}`} role="status">
          {note.text}
        </p>
      )}

      {/* 현황 */}
      <div className="adm-stats">
        <div className="adm-stat">
          <span className="adm-stat-label">데이터베이스</span>
          <strong>{overview ? fmtBytes(overview.db.bytes) : '…'}</strong>
          <small className="muted">{overview ? `표 ${overview.tables.length}개 · ${num(totalRows)}줄` : ''}</small>
        </div>
        <div className="adm-stat">
          <span className="adm-stat-label">드라이브 저장소</span>
          <strong>
            {s ? fmtBytes(s.bytes) : '…'} <small className="muted">/ {s ? fmtBytes(s.maxBytes) : ''}</small>
          </strong>
          <span className="adm-meter" aria-hidden="true">
            <i style={{ width: `${Math.max(usedPct, s?.bytes ? 1 : 0)}%` }} />
          </span>
          <small className="muted">{s ? `파일 ${num(s.files)}개 · 휴지통 ${num(s.trashed)}개` : ''}</small>
        </div>
        <div className="adm-stat">
          <span className="adm-stat-label">오늘 저장소 쓰기</span>
          <strong>
            {s ? num(s.writesToday) : '…'} <small className="muted">/ {s ? num(s.maxWritesPerDay) : ''}번</small>
          </strong>
          <small className="muted">넘으면 그날은 올리기가 막혀요 (추가 요금 방지)</small>
        </div>
      </div>

      {/* 정리 */}
      <section className="adm-card" aria-labelledby="adm-cleanups">
        <header className="adm-card-head">
          <h2 id="adm-cleanups">정리</h2>
          <span className="muted">오래된 기록을 지워 데이터베이스를 가볍게 해요</span>
          {cleanups && cleanTotal === 0 && (
            <button type="button" className="adm-link adm-head-note" onClick={() => setShowCleanups(!showCleanups)} aria-expanded={showCleanups}>
              {showCleanups ? '접기' : `정리 목록 ${cleanups.length}개 보기`}
            </button>
          )}
        </header>
        {!cleanups && !error && <p className="muted adm-pad">불러오는 중…</p>}
        {/* 지울 게 없으면 한 줄로 접음. 있으면 지울 줄이 있는 것부터 */}
        {cleanups && cleanTotal === 0 && !showCleanups && <p className="muted adm-clean-none">지금은 정리할 기록이 없어요.</p>}
        {(cleanTotal > 0 || showCleanups) && (
        <ul className="adm-depts">
          {(cleanTotal > 0 || showCleanups ? [...(cleanups ?? [])].sort((a, b) => (b.count > 0) - (a.count > 0)) : []).map((c) => (
            <li key={c.key}>
              <span className="adm-clean-text">
                <strong>{c.label}</strong>
                <small className="muted">{c.desc}</small>
              </span>
              <span className="adm-dept-count">{num(c.count)}줄</span>
              <button type="button" className="adm-btn danger" onClick={() => setConfirm(c)} disabled={c.count === 0} title={c.count === 0 ? '지울 것이 없어요' : undefined}>
                정리
              </button>
            </li>
          ))}
        </ul>
        )}
        <p className="adm-hint muted adm-auto-note">운영 기록(서버 오류 · 로그인 실패 · 연결 끊김 · 예약 실행)은 2시간마다 자동으로 정리돼요 (30 · 90일 지난 것).</p>
      </section>

      {/* 데이터 상세 (2026-12-21): 왼쪽 묶음별 표 목록 (회의실 › 예약 …) + 오른쪽 엑셀처럼 그 표의 내용. 표를 고르면 바로 바뀜 */}
      <section className="adm-card adm-data" aria-labelledby="adm-tables">
        <header className="adm-card-head">
          <h2 id="adm-tables">데이터 상세</h2>
          <span className="muted">왼쪽에서 표를 고르면 오른쪽에 내용이 보여요 (읽기 전용)</span>
        </header>
        {!overview && !error && <p className="muted adm-pad">불러오는 중…</p>}
        {overview && (
          <div className="adm-board">
            <nav className="adm-nav" aria-label="표 목록">
              <input className="adm-nav-search" type="search" value={listQ} onChange={(e) => setListQ(e.target.value)} placeholder="표 · 데이터 찾기 (예: 결재, 연차)" aria-label="표 · 데이터 찾기" />
              {areas.map((area) => (
                <div key={area} className="adm-nav-group">
                  <h3>{area}</h3>
                  {listed
                    .filter((t) => t.area === area)
                    .map((t) => (
                      <button
                        key={t.name}
                        type="button"
                        className={`adm-nav-item ${t.name === shownTable ? 'on' : ''} ${t.rows === 0 ? 'empty' : ''}`}
                        onClick={() => {
                          setOpen(t.name);
                          setOpenQ('');
                        }}
                        title={TABLE_DESC[t.name] ? `${TABLE_DESC[t.name]} (${t.name})` : t.name}
                        aria-current={t.name === shownTable ? 'true' : undefined}
                      >
                        <span>{t.label}</span>
                        <small>{num(t.rows)}</small>
                      </button>
                    ))}
                </div>
              ))}
              {word && listed.length === 0 && (!found || found.results?.length === 0) && <p className="muted adm-nav-none">찾는 표 · 데이터가 없어요.</p>}
              {/* 데이터에서 찾음: 찾는 말이 들어간 줄이 있는 표 + 줄 수. 누르면 그 표를 열고 '이 표에서 찾기'에 같은 말 */}
              {found && (found.results === null || found.results.length > 0) && (
                <div className="adm-nav-group adm-nav-hits">
                  <h3>데이터에서 찾음{found.results ? ` · 표 ${found.results.length}개` : ''}</h3>
                  {found.results === null && <p className="muted adm-nav-none">찾는 중…</p>}
                  {found.results?.map((h) => (
                    <button
                      key={h.name}
                      type="button"
                      className={`adm-nav-item ${h.name === shownTable && openQ === found.q ? 'on' : ''}`}
                      onClick={() => {
                        setOpen(h.name);
                        setOpenQ(found.q);
                      }}
                      title={`${h.name} — '${found.q}' 이(가) 들어간 줄`}
                    >
                      <span>
                        <em>{h.area} ›</em> {h.label}
                      </span>
                      <small>{num(h.count)}줄</small>
                    </button>
                  ))}
                </div>
              )}
              {found?.error && <p className="form-error adm-nav-none">{found.error}</p>}
              {!word && emptyCount > 0 && (
                <button type="button" className="adm-nav-more" onClick={() => setShowEmpty(!showEmpty)} aria-expanded={showEmpty}>
                  {showEmpty ? '빈 표 접기' : `빈 표 ${emptyCount}개 보기`}
                </button>
              )}
            </nav>
            {shownTable && <TableViewer key={`${shownTable}|${openQ}`} name={shownTable} initial={openQ ? { q: openQ } : shownTable === params.get('table') ? first : null} token={token} />}
          </div>
        )}
      </section>

      {confirm && (
        <Dialog title="데이터 정리" className="admin-dialog" onClose={() => setConfirm(null)}>
          <p>
            <strong>{confirm.label}</strong> {num(confirm.count)}줄을 지울까요?
            <br />
            <small className="muted">{confirm.desc} · 되돌릴 수 없어요. 관리자 작업 기록에 남아요.</small>
          </p>
          <div className="dialog-buttons">
            <button type="button" onClick={() => setConfirm(null)}>
              취소
            </button>
            <button type="button" className="danger-fill" onClick={() => runCleanup(confirm)}>
              지우기
            </button>
          </div>
        </Dialog>
      )}
    </>
  );
}

// 표 하나 보기 (읽기 전용, 데이터 상세의 오른쪽 칸): 엑셀처럼 줄 번호 + 칸 이름 줄, 최근 줄부터 50줄씩 (2026-12-21)
//   칸 이름 · 값은 dataLabels.js 로 읽기 쉽게 (원래 DB 이름은 칸 머리 아래 작은 글씨),
//   다른 표를 가리키는 번호는 이름으로 (서버 refs), 줄을 누르면 오른쪽에 그 줄 전체 (자세히 보기)
//   2차: 칸 머리를 누르면 정렬 (내림 → 오름 → 처음대로) · 기간(오늘 · 7일 · 30일) · 상태 같은 칸으로 걸러 보기 · 칸 고르기(표마다 이 브라우저에 기억)
const LIMIT = 50;
const COLS_KEY = 'tt.dataCols';
const PERIODS = [
  [null, '전체'],
  ['0', '오늘'],
  ['7', '7일'],
  ['30', '30일'],
];
function readCols() {
  try {
    return JSON.parse(localStorage.getItem(COLS_KEY)) ?? {};
  } catch {
    return {};
  }
}
function TableViewer({ name, initial, token }) {
  const [offset, setOffset] = useState(0);
  const [keyword, setKeyword] = useState(initial?.q ?? '');
  const [q, setQ] = useState((initial?.q ?? '').trim());
  const [days, setDays] = useState(initial?.days ?? null);
  const [mins, setMins] = useState(initial?.mins ?? null); // 대시보드에서 '최근 10분'으로 들어올 때
  const [f, setF] = useState(initial?.f ?? '');
  const [sort, setSort] = useState(null); // { col, dir }
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [sel, setSel] = useState(initial?.row ? Number(initial.row) : null); // 자세히 보는 줄의 rowid (대시보드 '멈춘 결재'는 그 문서를 열어 둠)
  const [pref, setPref] = useState(() => readCols()[name] ?? {}); // { 칸: true(보임) | false(숨김) }
  const [picker, setPicker] = useState(false);
  const pickRef = useRef(null);

  // 칸 고르기: 바깥을 누르거나 Esc 면 닫기
  useEffect(() => {
    if (!picker) return undefined;
    const onDown = (e) => !pickRef.current?.contains(e.target) && setPicker(false);
    const onKey = (e) => e.key === 'Escape' && setPicker(false);
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [picker]);

  useEffect(() => {
    const id = setTimeout(() => {
      setQ(keyword.trim());
      setOffset(0);
    }, 300);
    return () => clearTimeout(id);
  }, [keyword]);
  useEffect(() => {
    let alive = true;
    const qs = new URLSearchParams({ offset: String(offset), limit: String(LIMIT) });
    if (q) qs.set('q', q);
    if (days != null) qs.set('days', days);
    if (mins) qs.set('mins', mins);
    if (f) qs.set('f', f);
    if (sort) {
      qs.set('sort', sort.col);
      qs.set('dir', sort.dir);
    }
    api(`/admin/data/tables/${name}?${qs}`, { token })
      .then((d) => {
        if (!alive) return;
        setData(d);
        setError('');
      })
      .catch((e) => alive && setError(e.message));
    return () => {
      alive = false;
    };
  }, [name, offset, q, days, mins, f, sort, token]);

  const savePref = (next) => {
    setPref(next);
    const all = readCols();
    if (Object.keys(next).length) all[name] = next;
    else delete all[name];
    localStorage.setItem(COLS_KEY, JSON.stringify(all));
  };
  const changeFilter = (setter) => (v) => {
    setter(v);
    setOffset(0);
    setSel(null);
  };
  const toggleSort = (col) => {
    setOffset(0);
    setSort((s) => (s?.col !== col ? { col, dir: 'desc' } : s.dir === 'desc' ? { col, dir: 'asc' } : null));
  };

  // 보일 칸: 고른 것 → 아니면 내부용 칸 · 이 쪽에서 전부 비어 있는 칸은 숨김
  const cols = data?.columns ?? [];
  const emptyCol = (i) => data.rows.length > 0 && data.rows.every((r) => r[i] == null);
  const names = cols.map((c) => c.name);
  const less = (c) => isLessColumn(name, c.name, names);
  const shown = cols.map((c, i) => pref[c.name] ?? !(isInternalColumn(c.name) || less(c) || (data && emptyCol(i))));
  const hiddenCount = shown.filter((x) => !x).length;
  const filter = data ? filterColumn(name, cols) : null;
  const from = data ? Math.min(data.total, offset + 1) : 0;
  const to = data ? Math.min(data.total, offset + LIMIT) : 0;
  const narrowed = q || days != null || mins || f;

  return (
    <section className="adm-sheet adm-viewer" aria-label={`${data?.label ?? name} 표`}>
      <header className="adm-sheet-head">
        <h2>{data ? `${data.area ?? '기타'} › ${data.label}` : '…'}</h2>
        <code className="adm-code">{name}</code>
        <span className="muted">{data ? (data.all !== undefined && data.all !== data.total ? `${num(data.all)}줄 중 ${num(data.total)}줄` : `${num(data.total)}줄`) : ''}</span>
        <input className="adm-search" value={keyword} onChange={(e) => setKeyword(e.target.value)} placeholder="이 표에서 찾기" aria-label="표에서 찾기" />
      </header>
      {data && (
        <div className="adm-viewer-tools">
          {data.dateColumn && (
            <div className="adm-seg" role="group" aria-label={`기간 (${columnLabel(name, data.dateColumn)})`} title={`${columnLabel(name, data.dateColumn)} 기준`}>
              {PERIODS.map(([v, label]) => (
                <button key={label} type="button" className={!mins && days === v ? 'on' : ''} aria-pressed={!mins && days === v} onClick={() => { setMins(null); changeFilter(setDays)(v); }}>
                  {label}
                </button>
              ))}
            </div>
          )}
          {filter && (
            <div className="adm-seg" role="group" aria-label={`${columnLabel(name, filter.col)}로 걸러 보기`}>
              <button type="button" className={!f ? 'on' : ''} aria-pressed={!f} onClick={() => changeFilter(setF)('')}>
                {columnLabel(name, filter.col)} 전체
              </button>
              {filter.options.map(([v, label]) => {
                const key = `${filter.col}:${v}`;
                return (
                  <button key={v} type="button" className={f === key ? 'on' : ''} aria-pressed={f === key} onClick={() => changeFilter(setF)(key)}>
                    {label}
                  </button>
                );
              })}
            </div>
          )}
          {mins && <span className="adm-chip blue">최근 {mins}분</span>}
          {narrowed && (
            <button
              type="button"
              className="adm-link"
              onClick={() => {
                setKeyword('');
                setQ('');
                setDays(null);
                setMins(null);
                setF('');
                setOffset(0);
              }}
            >
              조건 지우기
            </button>
          )}
          <div className="adm-picker-wrap" ref={pickRef}>
            <button type="button" className={`adm-btn ${picker ? 'on' : ''}`} onClick={() => setPicker(!picker)} aria-expanded={picker}>
              칸 고르기{hiddenCount > 0 ? ` (${hiddenCount}개 숨김)` : ''} ▾
            </button>
            {picker && (
              <div className="adm-picker" role="dialog" aria-label="보일 칸 고르기">
                <div className="adm-picker-head">
                  <b>보일 칸</b>
                  <button type="button" className="adm-link" onClick={() => savePref({})}>
                    처음대로
                  </button>
                </div>
                {cols.map((c, i) => (
                  <label key={c.name}>
                    <input type="checkbox" checked={shown[i]} onChange={() => savePref({ ...pref, [c.name]: !shown[i] })} />
                    {columnLabel(name, c.name)}
                    <i>{isInternalColumn(c.name) ? '내부용' : emptyCol(i) ? '비어 있음' : less(c) ? `덜 중요 · ${c.name}` : c.name}</i>
                  </label>
                ))}
                <p className="muted">처음에는 내부용 · 덜 중요 · 비어 있는 칸을 숨겨요. 숨긴 칸도 줄을 누르면 자세히 보기에서 보여요. 고른 칸은 이 표에서 기억해요.</p>
              </div>
            )}
          </div>
        </div>
      )}
      {error && <p className="form-error adm-pad">{error}</p>}
      {!data && !error && <p className="muted adm-pad">불러오는 중…</p>}
      {data && data.rows.length === 0 && <p className="muted adm-pad">{narrowed ? '조건에 맞는 줄이 없어요.' : '비어 있어요.'}</p>}
      {data?.rows.length > 0 && (
        <div className={`adm-viewer-body ${sel != null ? 'with-detail' : ''}`}>
          <div className="adm-grid-wrap">
            <table className="adm-grid">
              <thead>
                <tr>
                  <th className="rn" aria-label="순번" />
                  {cols.map((c, i) =>
                    shown[i] ? (
                      <th key={c.name} title={`${c.name} ${c.type}`} aria-sort={sort?.col === c.name ? (sort.dir === 'asc' ? 'ascending' : 'descending') : undefined}>
                        {c.hidden ? (
                          <span>{columnLabel(name, c.name)}</span>
                        ) : (
                          <button type="button" className={`adm-sort ${sort?.col === c.name ? 'on' : ''}`} onClick={() => toggleSort(c.name)}>
                            {columnLabel(name, c.name)}
                            {sort?.col === c.name && <span aria-hidden="true">{sort.dir === 'asc' ? ' ▲' : ' ▼'}</span>}
                          </button>
                        )}
                        <span className="adm-grid-raw">{c.name}</span>
                      </th>
                    ) : null,
                  )}
                </tr>
              </thead>
              <tbody>
                {data.rows.map((r, i) => {
                  const rowid = data.rowids?.[i];
                  return (
                    <tr key={rowid ?? i} className={sel === rowid ? 'on' : ''} onClick={() => setSel(sel === rowid ? null : rowid)} tabIndex={0} onKeyDown={(e) => e.key === 'Enter' && setSel(sel === rowid ? null : rowid)} aria-selected={sel === rowid}>
                      <th className="rn">{offset + i + 1}</th>
                      {r.map((v, j) =>
                        shown[j] ? (
                          <td key={j} title={v ?? ''}>
                            <CellView cell={formatCell(name, cols[j], v, data.refs, { note: data.notes?.[cols[j].name]?.[rowid] })} />
                          </td>
                        ) : null,
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          {sel != null && <RowDetail key={sel} name={name} rowid={sel} token={token} onClose={() => setSel(null)} />}
        </div>
      )}
      {data && data.total > LIMIT && (
        <div className="adm-pager">
          <button type="button" className="adm-btn" onClick={() => setOffset(Math.max(0, offset - LIMIT))} disabled={offset === 0}>
            ‹ {sort ? '앞' : '더 최근'}
          </button>
          <span className="muted">
            {num(from)}–{num(to)} / {num(data.total)}
          </span>
          <button type="button" className="adm-btn" onClick={() => setOffset(offset + LIMIT)} disabled={to >= data.total}>
            {sort ? '뒤' : '더 오래된'} ›
          </button>
        </div>
      )}
    </section>
  );
}

// 칸 하나 (표 · 자세히 보기 공통)
function CellView({ cell }) {
  if (cell.kind === 'null') return <span className="adm-v-null">{cell.text}</span>;
  if (cell.kind === 'hidden') return <span className="adm-v-hidden">{cell.text}</span>;
  if (cell.kind === 'chip') {
    return (
      <>
        <span className={`adm-chip ${cell.tone}`} title={cell.raw}>
          {cell.text}
        </span>
        {cell.sub && <small className="adm-v-raw">({cell.sub})</small>}
      </>
    );
  }
  if (cell.kind === 'ref') {
    return (
      <span className="adm-v-ref">
        {cell.text}
        {cell.sub && <small>{cell.sub}</small>}
      </span>
    );
  }
  if (cell.kind === 'json' && cell.lines) {
    return (
      <dl className="adm-v-json">
        {cell.lines.map(([k, v], i) => (
          <div key={i}>
            <dt>{k}</dt>
            <dd>{v}</dd>
          </div>
        ))}
      </dl>
    );
  }
  if (cell.kind === 'json') return <span className="adm-v-json-short">{cell.text}</span>;
  if (cell.kind === 'date') {
    return (
      <span className="adm-v-date">
        {cell.text}
        {cell.sub && <small>{cell.sub}</small>}
      </span>
    );
  }
  return cell.text;
}

// 자세히 보기: 그 줄을 서버에서 다시 받아 (값을 자르지 않고) 칸마다 위에서 아래로
function RowDetail({ name, rowid, token, onClose }) {
  const [d, setD] = useState(null);
  const [error, setError] = useState('');
  useEffect(() => {
    let alive = true;
    api(`/admin/data/tables/${name}/rows/${rowid}`, { token })
      .then((x) => alive && setD(x))
      .catch((e) => alive && setError(e.message));
    return () => {
      alive = false;
    };
  }, [name, rowid, token]);
  useEffect(() => {
    const onKey = (e) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const title = d ? rowTitle(d.columns, d.row) : null;
  return (
    <aside className="adm-detail" aria-label="자세히 보기">
      <div className="adm-detail-head">
        <span className="muted">자세히 보기 · {rowid}번 줄</span>
        <button type="button" className="adm-icon" onClick={onClose} aria-label="자세히 보기 닫기" title="닫기 (Esc)">
          ✕
        </button>
      </div>
      {error && <p className="form-error">{error}</p>}
      {!d && !error && <p className="muted">불러오는 중…</p>}
      {d && (
        <>
          {title && <h3>{title}</h3>}
          <dl className="adm-detail-list">
            {d.columns.map((c, i) => (
              <div key={c.name}>
                <dt title={c.name}>
                  {columnLabel(name, c.name)}
                  <small>{c.name}</small>
                </dt>
                <dd>
                  <CellView cell={formatCell(name, c, d.row[i], d.refs, { full: true, note: d.notes?.[c.name]?.[rowid] })} />
                </dd>
              </div>
            ))}
          </dl>
        </>
      )}
    </aside>
  );
}
