import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useAuth } from '../../auth/useAuth.js';
import { api } from '../../lib/api.js';
import BannedWordsDialog from './BannedWordsDialog.jsx';
import FlagReviewDialog from './FlagReviewDialog.jsx';
import OpsReportDialog from './OpsReportDialog.jsx';
import './opsDashboard.css';

// 관리자 페이지 · 대시보드 탭 (/admin/ops, 관리자 이상, 2026-12-16)
//   서버 GET /api/admin/ops (admin.ops.js) 의 요약을 보여 주고 1분마다 다시 읽음
//   맨 위: 놓치면 안 되는 경고 · 서비스 상태 → 지표 → 채팅 · 결재 → 봇 · 보안 → 오류 신고
//   칸을 누르면: 데이터 탭의 그 표(최종 관리자만) · 결재 문서 · 드라이브 폴더 · 계정/로그 탭
//   🧪 표시: 운영 기록 표(ops_*)는 아직 기록 코드가 없어 시험 데이터(worker: npm run seed:ops)
//   경고의 '확인'은 이 브라우저에만 기억 (내용이 바뀌면 다시 보임)

const STATE = {
  ok: { label: '정상', icon: '✓' },
  warn: { label: '주의', icon: '!' },
  critical: { label: '장애', icon: '✕' },
};
const ISSUE_STATE = { new: '확인 전', doing: '처리 중', done: '처리 완료' };
const ACK_KEY = 'tt.opsAck';
const REFRESH_MS = 60_000;

// 서버가 준 link 키 → 주소. 데이터 탭은 최종 관리자만 (아니면 null = 누를 수 없음)
// 'A||B': A 로 못 가면(데이터 탭은 최종 관리자만) B 로
//   accounts · logs[:종류[:찾기]] · org[:찾기] → 그 탭을 찾기 조건과 함께 (?kind= · ?q=)
function linkTo(link, owner) {
  if (!link) return null;
  if (link.includes('||')) {
    const [first, ...alt] = link.split('||');
    return linkTo(first, owner) ?? linkTo(alt.join('||'), owner);
  }
  // 'data:표:찾기?days=0&f=state:new' — 찾기 글자 뒤 '?' 는 기간(days) · 걸러 보기(f) (데이터 탭 주소 그대로)
  const [head, extra = ''] = link.split('?');
  const [kind, table, ...rest] = head.split(':');
  if (kind === 'data') {
    if (!owner) return null;
    if (!table) return '/admin/data';
    const qs = new URLSearchParams(extra);
    qs.set('table', table);
    if (rest.length) qs.set('q', rest.join(':'));
    return `/admin/data?${qs}`;
  }
  // 결재: 최종 관리자는 데이터 탭 '결재 문서' (진행 중만), 그 밖의 관리자는 로그 '업무 처리'
  if (kind === 'approval') return owner ? `/admin/data?${new URLSearchParams({ table: 'approval_docs', f: 'status:진행' })}` : '/admin/logs?kind=work';
  const tab = (path, params) => {
    const qs = new URLSearchParams(Object.entries(params).filter(([, v]) => v));
    return qs.size ? `${path}?${qs}` : path;
  };
  if (kind === 'accounts') return '/admin/accounts';
  if (kind === 'org') return tab('/admin/org', { q: [table, ...rest].filter(Boolean).join(':') });
  if (kind === 'logs') return tab('/admin/logs', { kind: table, q: rest.join(':') });
  return null;
}

function readAck() {
  try {
    return JSON.parse(localStorage.getItem(ACK_KEY)) ?? {};
  } catch {
    return {};
  }
}

export default function OpsDashboardPanel() {
  const { token } = useAuth();
  const [d, setD] = useState(null);
  const [error, setError] = useState('');
  const [showSources, setShowSources] = useState(false);
  const [ack, setAck] = useState(readAck);
  const navigate = useNavigate();

  const load = useCallback(() => {
    api('/admin/ops', { token })
      .then((data) => {
        setD(data);
        setError('');
      })
      .catch((e) => setError(e.message));
  }, [token]);
  // 채팅 신고 · 금칙어 '확인하기' 창 (2026-12-18): 정상 · 주의 · 경고 + 사유 → 처리 끝, 다시 불러오면 목록에서 빠짐
  const [reviewing, setReviewing] = useState(null); // 창을 연 줄
  const [handling, setHandling] = useState(null); // 오류 신고 '처리하기' 창을 연 줄 (2026-12-18)
  const [wordsOpen, setWordsOpen] = useState(false); // 금칙어 관리 창
  useEffect(() => {
    load();
    const id = setInterval(load, REFRESH_MS);
    return () => clearInterval(id);
  }, [load]);

  const toggleAck = (a) => {
    const next = { ...ack };
    if (next[a.key] === a.detail) delete next[a.key];
    else next[a.key] = a.detail;
    setAck(next);
    localStorage.setItem(ACK_KEY, JSON.stringify(next));
  };

  if (error && !d) return <p className="form-error adm-pad">{error}</p>;
  if (!d) return <p className="muted adm-pad">불러오는 중…</p>;

  const owner = d.owner;
  const isAcked = (a) => ack[a.key] === a.detail;
  const alerts = [...d.alerts.filter((a) => !isAcked(a)), ...d.alerts.filter(isAcked)];
  const maxWeek = Math.max(1, ...d.week.map((x) => x.count));

  return (
    <div className={`ops ${showSources ? 'show-src' : ''}`}>
      <div className="ops-banner">
        <strong>시험 중</strong>
        <span>🧪 표시가 붙은 칸은 시험 데이터예요. 나머지는 실제 값이에요.</span>
        <span className="ops-banner-time">
          기준 {d.at.slice(5, 16)} · 1분마다 새로고침
          <button type="button" className="ops-link-btn" onClick={load}>지금</button>
        </span>
        <label className="ops-src-toggle">
          <input type="checkbox" checked={showSources} onChange={(e) => setShowSources(e.target.checked)} />
          데이터 출처 보기
        </label>
      </div>
      {error && <p className="adm-note bad">{error} (이전 값을 보여 주는 중)</p>}

      {/* ① 경고 */}
      <section className="adm-card">
        <div className="adm-card-head">
          <h2>놓치면 안 되는 경고</h2>
          <span className="muted">{d.alerts.length ? `${d.alerts.length}건 · 급한 순서` : '지금은 없어요'}</span>
          {!owner && <span className="muted adm-head-note">자세히 보기(데이터 탭)는 최종 관리자만</span>}
        </div>
        {alerts.length === 0 ? (
          <p className="muted adm-pad">모두 정상이에요.</p>
        ) : (
          <ul className="ops-alerts">
            {alerts.map((a) => {
              const to = linkTo(a.link, owner);
              const acked = isAcked(a);
              return (
                // 줄 어디를 눌러도 그 기록으로 ('확인' 버튼은 확인 표시만)
                <li key={a.key} className={`ops-alert ${a.level} ${acked ? 'acked' : ''} ${to ? 'go' : ''}`} onClick={to ? () => navigate(to) : undefined}>
                  <StateDot state={a.level} />
                  <span className="ops-alert-area">{a.area}</span>
                  <div className="ops-alert-text">
                    {to ? <Link to={to}><strong>{a.title}</strong></Link> : <strong>{a.title}</strong>}
                    <small className="muted">{a.detail}</small>
                  </div>
                  {a.at && <time className="muted">{a.at}</time>}
                  <button
                    type="button"
                    className="adm-btn"
                    onClick={(e) => {
                      e.stopPropagation();
                      toggleAck(a);
                    }}
                    aria-pressed={acked}
                  >
                    {acked ? '확인함' : '확인'}
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      {/* ② 서비스 상태 */}
      <section className="adm-card">
        <div className="adm-card-head">
          <h2>서비스 상태</h2>
        </div>
        <div className="ops-services">
          {d.services.map((s) => (
            <Cell key={s.key} to={linkTo(s.link, owner)} className={`ops-service ${s.state}`}>
              <div className="ops-service-top">
                <span>{s.label}</span>
                <StateChip state={s.state} />
              </div>
              <small className="muted">{s.detail}</small>
              <Src>{s.source}</Src>
            </Cell>
          ))}
        </div>
      </section>

      {/* ③ 핵심 지표 */}
      <section className="ops-kpis" aria-label="핵심 지표">
        {d.kpis.map((k) => (
          <Cell key={k.key} to={linkTo(k.link, owner)} className="ops-kpi">
            <span className="ops-kpi-label">{k.label}</span>
            <span className="ops-kpi-value">
              {typeof k.value === 'number' ? k.value.toLocaleString() : k.value}
              <small>{k.unit}</small>
            </span>
            <span className="ops-kpi-delta muted">{k.delta}</span>
            <Src>{k.source}</Src>
          </Cell>
        ))}
      </section>

      {/* ④ 채팅 사용량 */}
      <div className="ops-row">
        <section className="adm-card">
          <div className="adm-card-head">
            <h2>최근 7일 메시지</h2>
            <span className="muted">하루 메시지 수</span>
          </div>
          <WeekBars data={d.week} max={maxWeek} />
        </section>
        <section className="adm-card">
          <div className="adm-card-head">
            <h2>오늘 대화가 많은 방</h2>
          </div>
          {d.topRooms.length === 0 ? (
            <p className="muted adm-pad">오늘은 아직 대화가 없어요.</p>
          ) : (
            <ol className="ops-rank">
              {d.topRooms.map((r, i) => (
                <li key={r.id}>
                  <span className="ops-rank-no">{i + 1}</span>
                  <span className="ops-rank-name">{r.name}</span>
                  <span className="ops-tag">{r.kind}</span>
                  <span className="ops-rank-count">{r.count.toLocaleString()}건</span>
                </li>
              ))}
            </ol>
          )}
        </section>
      </div>

      {/* ⑤ 채팅 문제 · 결재 막힘 */}
      <div className="ops-row">
        <section className="adm-card">
          <div className="adm-card-head">
            <h2>채팅에서 확인할 것</h2>
            <span className="muted">금칙어 · 신고된 메시지</span>
            <button type="button" className="adm-btn ops-head-btn" onClick={() => setWordsOpen(true)}>
              금칙어 관리
            </button>
          </div>
          <p className="adm-hint muted">
            확인 중인 것만 보여요{d.chatFlagsOpen > d.chatFlags.length ? ` (최근 ${d.chatFlags.length}건 / 모두 ${d.chatFlagsOpen}건)` : ''}. 대화 본문은 가리고, 사용자가 신고한 메시지만 신고한 때의 글을 보여 줘요.
            {owner && (
              <>
                {' '}
                <Link to={linkTo('data:ops_chat_flags', owner)} className="ops-hint-link">
                  확인한 기록 보기
                </Link>
              </>
            )}
          </p>
          {d.chatFlags.length === 0 ? (
            <p className="muted adm-pad">확인할 메시지가 없어요.</p>
          ) : (
            <ul className="ops-list">
              {d.chatFlags.map((c) => (
                <li key={c.id} className="ops-flag">
                  <Cell to={linkTo(`data:ops_chat_flags?row=${c.id}`, owner)} className="ops-row-in">
                    <div className="ops-list-main">
                      <strong>
                        {c.kind} <span className="muted">· {c.room ?? '지운 방'} · {c.who}</span>
                      </strong>
                      <small className="muted">
                        {c.reason}
                        {c.reporter && ` · 신고: ${c.reporter}`}
                      </small>
                      {c.excerpt && <q className="ops-flag-text">{c.excerpt}</q>}
                    </div>
                    <time className="muted">{c.at}</time>
                    <span className="ops-issue f-new">확인 중</span>
                  </Cell>
                  <button type="button" className="adm-btn" onClick={() => setReviewing(c)}>
                    확인하기
                  </button>
                </li>
              ))}
            </ul>
          )}
          <Src pad>✅ ops_chat_flags — 신고 (메시지 메뉴 '신고') · 금칙어 (보내거나 고칠 때 검사, 목록은 '금칙어 관리')</Src>
          {wordsOpen && <BannedWordsDialog onClose={() => setWordsOpen(false)} />}
          {reviewing && <FlagReviewDialog flag={reviewing} onClose={() => setReviewing(null)} onDone={load} />}
        </section>
        <section className="adm-card">
          <div className="adm-card-head">
            <h2>멈춘 결재</h2>
            <span className="muted">3일 넘게 기다리는 문서</span>
          </div>
          {d.approvalsStuck.length === 0 ? (
            <p className="muted adm-pad">멈춘 결재가 없어요.</p>
          ) : (
            <ul className="ops-list">
              {d.approvalsStuck.map((a) => (
                <Row key={a.id} to={owner ? `/admin/data?${new URLSearchParams({ table: 'approval_docs', q: a.docNo, row: a.id })}` : `/admin/logs?${new URLSearchParams({ kind: 'work', q: a.docNo })}`}>
                  <div className="ops-list-main">
                    <strong>{a.title}</strong>
                    <small className="muted">
                      {a.docNo} · 기안 {a.drafter} · 기다리는 곳 {a.waitingOn}
                    </small>
                  </div>
                  <span className={`ops-days ${a.days >= 7 ? 'critical' : 'warn'}`}>{a.days}일째</span>
                </Row>
              ))}
            </ul>
          )}
          <Src pad>✅ approval_docs · approval_lines · approval_history</Src>
        </section>
      </div>

      {/* ⑥ 봇 · 보안 */}
      <div className="ops-row">
        <section className="adm-card">
          <div className="adm-card-head">
            <h2>봇 색인 · 예약 실행</h2>
            <span className="muted">{d.bot.lastIndexAt ? `마지막 색인 ${d.bot.lastIndexAt}` : '색인 기록 없음'}</span>
          </div>
          <div className="ops-bot-nums">
            <Cell to={linkTo('data:bot_index', owner)}><strong>{d.bot.ok}</strong><small className="muted">봇이 읽은 파일</small></Cell>
            <Cell to={linkTo('data:files', owner)}><strong>{d.bot.notIndexed}</strong><small className="muted">아직 안 읽은 파일</small></Cell>
            <Cell to={linkTo('data:bot_index?f=status:error|unsupported||logs:drive', owner)} className={d.bot.failed ? 'bad' : ''}><strong>{d.bot.failed}</strong><small className="muted">읽기 실패</small></Cell>
          </div>
          {d.bot.failedFiles.length > 0 && (
            <ul className="ops-list ops-list-tight">
              {d.bot.failedFiles.map((f) => (
                <Row key={f.fileId} to={f.folderId ? `/drive/${f.folderId}` : null}>
                  <div className="ops-list-main">
                    <strong>{f.name}</strong>
                    <small className="muted">{f.reason} · {f.at}</small>
                  </div>
                </Row>
              ))}
            </ul>
          )}
          <h3 className="ops-sub">예약 실행 (2시간마다)</h3>
          {d.jobs.length === 0 ? (
            <p className="muted adm-pad">실행 기록이 없어요.</p>
          ) : (
            <ul className="ops-list ops-list-tight">
              {d.jobs.map((j) => (
                <Row key={j.job} to={linkTo(`data:ops_job_runs:${j.job}`, owner)}>
                  <StateDot state={j.state} />
                  <div className="ops-list-main">
                    <strong>{j.name}</strong>
                    <small className="muted">{j.at} · {j.detail}</small>
                  </div>
                </Row>
              ))}
            </ul>
          )}
          <details className="ops-help">
            <summary>봇 색인 · 예약 실행 확인하는 법</summary>
            <ol>
              <li>드라이브에 올린 파일은 편집 권한이 있는 사람이 화면을 열 때 브라우저가 글을 뽑아 봇에게 넘겨요. '아직 안 읽은 파일'은 그 차례를 기다리는 파일이에요.</li>
              <li>'읽기 실패'는 봇이 답할 때 쓰지 못해요. 암호가 걸렸거나 읽을 수 없는 형식이면 풀어서 다시 올려요.</li>
              <li>예약 실행은 2시간마다 돌아요. 3시간 넘게 기록이 없거나 주의가 뜨면 내용을 보고 담당자에게 알려 줘요.</li>
            </ol>
          </details>
          <Src pad>✅ bot_index · files · 🧪 ops_job_runs</Src>
        </section>
        <section className="adm-card">
          <div className="adm-card-head">
            <h2>보안 · 로그인 기록</h2>
            <span className="muted">최근 하루</span>
          </div>
          {d.security.length === 0 ? (
            <p className="muted adm-pad">눈여겨볼 기록이 없어요.</p>
          ) : (
            <ul className="ops-list">
              {d.security.map((s, i) => (
                <Row key={i} to={linkTo(s.link, owner)}>
                  <StateDot state={s.level} />
                  <div className="ops-list-main">
                    <strong>{s.event}</strong>
                    <small className="muted">{s.who}{s.detail ? ` · ${s.detail}` : ''}</small>
                  </div>
                  <time className="muted">{s.at}</time>
                </Row>
              ))}
            </ul>
          )}
          <p className="adm-hint muted">
            <Link to="/admin/accounts" className="ops-hint-link">비밀번호를 90일 넘게 안 바꾼 사람: {d.pwOld}명 →</Link>
          </p>
          <Src pad>🧪 ops_login_failures · ✅ password_reset_requests · admin_audit · users</Src>
        </section>
      </div>

      {/* ⑦ 오류 신고 · 서버 오류 */}
      <section className="adm-card">
        <div className="adm-card-head">
          <h2>오류 신고</h2>
          <span className="muted">사용자가 설정 › 문제 신고로 보낸 것 · 처리 완료 전인 것만</span>
          {owner && (
            <Link to={linkTo('data:ops_reports', owner)} className="ops-head-link">
              처리한 기록 보기
            </Link>
          )}
        </div>
        {d.reports.length === 0 ? (
          <p className="muted adm-pad">처리할 신고가 없어요.</p>
        ) : (
          <div className="ops-reports">
            <div className="ops-reports-th">
              <span>번호</span><span>내용</span><span>화면</span><span>보낸 사람</span><span>받은 때</span><span>상태</span><span />
            </div>
            {d.reports.map((r) => (
              <div key={r.id} className="ops-reports-tr">
                <span className="muted">#{r.id}</span>
                <strong title={r.body || r.title}>{r.title}</strong>
                <span className="ops-tag">{r.page}</span>
                <span>{r.who}</span>
                <span className="muted">{r.at}</span>
                <span className={`ops-issue ${r.state}`}>{ISSUE_STATE[r.state]}</span>
                <button type="button" className="adm-btn" onClick={() => setHandling(r)}>
                  처리하기
                </button>
              </div>
            ))}
          </div>
        )}
        {handling && <OpsReportDialog report={handling} onClose={() => setHandling(null)} onDone={load} />}
        {d.errors.length > 0 && (
          <>
            <h3 className="ops-sub">오늘 서버 오류가 난 곳</h3>
            <ul className="ops-list ops-list-tight">
              {d.errors.map((e) => (
                <Row key={`${e.method} ${e.path}`} to={linkTo(`data:ops_errors:${e.path}?days=0`, owner)}>
                  <code className="ops-code">{e.method}</code>
                  <div className="ops-list-main">
                    <strong>{e.path}</strong>
                  </div>
                  <span className="ops-days critical">{e.count}번</span>
                  <time className="muted">{e.at}</time>
                </Row>
              ))}
            </ul>
          </>
        )}
        <Src pad>✅ ops_reports (설정 › 문제 신고) · 🧪 ops_errors (오류 기록 코드는 다음 단계)</Src>
      </section>
    </div>
  );
}

function StateDot({ state }) {
  const s = STATE[state] ?? STATE.ok;
  return (
    <span className={`ops-dot ${state}`} title={s.label} aria-label={s.label}>
      {s.icon}
    </span>
  );
}

function StateChip({ state }) {
  const s = STATE[state] ?? STATE.ok;
  return (
    <span className={`ops-chip ${state}`}>
      <span aria-hidden="true">{s.icon}</span> {s.label}
    </span>
  );
}

// 갈 곳이 있으면 링크, 없으면 그냥 칸
function Cell({ to, className = '', children }) {
  if (!to) return <div className={className}>{children}</div>;
  return (
    <Link to={to} className={`${className} ops-go`}>
      {children}
    </Link>
  );
}
function Row({ to, children }) {
  return (
    <li>
      <Cell to={to} className="ops-row-in">
        {children}
      </Cell>
    </li>
  );
}

// '데이터 출처 보기'를 켰을 때만 보이는 작은 글씨 (✅ 실제 값 / 🧪 시험 데이터)
function Src({ children, pad }) {
  return <small className={`ops-src ${pad ? 'pad' : ''}`}>{children}</small>;
}

// 막대 하나 = 하루. 오늘 막대에만 숫자, 나머지는 마우스를 올리면 보여요. 표로 보기도 있어요.
function WeekBars({ data, max }) {
  return (
    <div className="ops-week">
      <div className="ops-bars" role="img" aria-label={`최근 7일 메시지 수, 가장 많은 날 ${max.toLocaleString()}건`}>
        {data.map((x) => (
          <div key={x.date} className={`ops-bar-col ${x.today ? 'today' : ''}`} tabIndex={0}>
            <div className="ops-bar-track">
              {x.today && <span className="ops-bar-label">{x.count.toLocaleString()}</span>}
              <div className="ops-bar" style={{ height: `${Math.max(2, (x.count / max) * 100)}%` }} />
            </div>
            <span className="ops-bar-day">
              {x.day}
              <small>{x.today ? '오늘' : x.dow}</small>
            </span>
            <span className="ops-tip" role="tooltip">
              {x.day} ({x.dow}) · {x.count.toLocaleString()}건
            </span>
          </div>
        ))}
      </div>
      <details className="ops-help">
        <summary>표로 보기</summary>
        <table className="ops-table">
          <thead><tr><th>날짜</th><th>메시지</th></tr></thead>
          <tbody>
            {data.map((x) => (
              <tr key={x.date}><td>{x.day} ({x.dow})</td><td>{x.count.toLocaleString()}건</td></tr>
            ))}
          </tbody>
        </table>
      </details>
    </div>
  );
}
