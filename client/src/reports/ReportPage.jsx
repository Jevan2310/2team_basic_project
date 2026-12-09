import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useAuth } from '../auth/useAuth.js';
import Icon from '../calendar/Icon.jsx';
import { useReportOverview, reportApi, weekTitle, weekRange, deadlineText, addDays, mondayOf, stamp, todayStr } from './reportStore.js';
import ReportEditor from './ReportEditor.jsx';
import ReportView from './ReportView.jsx';
import ReportGuide from './ReportGuide.jsx';
import './reports.css';

// 주간보고 (실제 저장, /api/reports)
// - 위: 주 넘기기 (‹ 12월 2주차 ›) + 마감 (그 주 금요일 18:00)
// - 왼쪽: 내 보고 쓰기 (임시 저장 · 제출 · 고치기 · 제출 취소, 활동 불러오기 · 지난주 계획 · 봇 초안)
// - 오른쪽: 부서 제출 현황 (누가 냈는지, 늦게 냄, 팀장 확인). 누르면 그 사람 보고 (팀장·관리자는 확인 + 의견)
//   팀장·관리자: 안 낸 사람에게 다시 알리기, 관리자는 부서 고르기
// ?id=보고번호 로 열면 그 보고 (채팅 카드에서), ?week= 로 그 주
export default function ReportPage({ rooms: chatRooms, toast }) {
  const { token } = useAuth();
  const [params, setParams] = useSearchParams();
  // 보는 주는 주소(?week=)에 둠 → 알림을 눌러 다른 주로 와도, 뒤로 가기에도 맞음
  const weekParam = params.get('week');
  const week = weekParam && /^\d{4}-\d{2}-\d{2}$/.test(weekParam) ? mondayOf(weekParam) : '';
  const setWeek = (w) => {
    const next = new URLSearchParams(params);
    if (w) next.set('week', w);
    else next.delete('week');
    setParams(next, { replace: true });
  };
  const [dept, setDept] = useState('');
  const { data, error } = useReportOverview(week, dept);
  const [viewing, setViewing] = useState(null); // 보고 id
  const [guide, setGuide] = useState(false);
  const [busy, setBusy] = useState(false);

  // ?id= → 그 보고를 열고 그 주로 (한 번 쓰고 주소에서 뺌)
  const linkId = params.get('id');
  useEffect(() => {
    if (!linkId || !token) return undefined;
    let alive = true;
    reportApi
      .get(token, linkId)
      .then((r) => {
        if (!alive) return;
        const next = new URLSearchParams(params);
        next.delete('id');
        next.set('week', r.week);
        setParams(next, { replace: true });
        if (!r.mine) setViewing(r.id);
      })
      .catch((err) => {
        if (!alive) return;
        toast(err.message);
        const next = new URLSearchParams(params);
        next.delete('id');
        setParams(next, { replace: true });
      });
    return () => {
      alive = false;
    };
  }, [linkId, token, params, setParams, toast]);

  if (!data) {
    return (
      <div className="tt-page rp-page">
        <h1 className="rp-title">주간보고</h1>
        {error ? <p className="form-error">{error}</p> : <p className="muted">불러오는 중…</p>}
      </div>
    );
  }

  const shown = data.week;
  const isThis = shown === data.thisWeek;
  const team = data.team;
  const mine = data.mine;
  const statusOf = mine ? (mine.status === 'submitted' ? (mine.checked ? 'checked' : 'submitted') : 'draft') : 'none';
  const STATUS = { none: '아직 안 씀', draft: '임시 저장', submitted: mine?.late ? '제출 · 늦게 냄' : '제출함', checked: '팀장 확인' };
  const notYet = team ? team.members.filter((m) => m.status !== 'submitted' && !m.me).length : 0;

  const remind = async () => {
    setBusy(true);
    try {
      const { sent } = await reportApi.remind(token, shown, team.department);
      toast(sent ? `아직 안 낸 ${sent}명에게 알렸어요.` : '모두 냈어요.');
    } catch (err) {
      toast(err.message);
    }
    setBusy(false);
  };

  return (
    <div className="tt-page rp-page">
      <header className="rp-head">
        <h1 className="rp-title">주간보고</h1>
        <button type="button" className="rp-iconbtn" onClick={() => setGuide(true)} aria-label="주간보고 사용법" data-tip="사용법">
          <Icon name="help" size={20} />
        </button>
        <div className="rp-weeknav">
          <button type="button" className="rp-arrow" onClick={() => setWeek(addDays(shown, -7))} aria-label="지난주">
            <Chevron d="M15 6l-6 6 6 6" />
          </button>
          <div className="rp-week">
            <strong>{weekTitle(shown)}</strong>
            <small>{weekRange(shown)}</small>
          </div>
          <button type="button" className="rp-arrow" onClick={() => setWeek(addDays(shown, 7))} aria-label="다음 주" disabled={shown >= data.thisWeek}>
            <Chevron d="M9 6l6 6-6 6" />
          </button>
          {!isThis && (
            <button type="button" className="rp-thisweek" onClick={() => setWeek('')}>
              이번 주
            </button>
          )}
        </div>
      </header>

      <div className="rp-grid">
        <section className="rp-card rp-mine" aria-labelledby="rp-mine-title">
          <div className="rp-card-head">
            <h2 id="rp-mine-title">내 보고</h2>
            <span className={`rp-status ${statusOf}`}>{STATUS[statusOf]}</span>
            <span className={`rp-deadline ${data.closed ? 'closed' : ''}`}>{deadlineText(data.deadline, data.closed, todayStr())}</span>
          </div>
          <ReportEditor key={`${shown}:${mine?.id ?? 'new'}`} data={data} chatRooms={chatRooms} onSaved={toast} />
        </section>

        <aside className="rp-card rp-team" aria-labelledby="rp-team-title">
          <div className="rp-card-head">
            <h2 id="rp-team-title">{team ? `${team.department} 현황` : '부서 현황'}</h2>
            {data.departments && (
              <select className="rp-dept" value={team?.department ?? ''} onChange={(e) => setDept(e.target.value)} aria-label="부서 고르기">
                {data.departments.map((d) => (
                  <option key={d} value={d}>
                    {d}
                  </option>
                ))}
              </select>
            )}
          </div>
          {!team ? (
            <p className="muted rp-empty">부서가 없어요. 프로필에서 부서를 정하면 같은 부서 사람들의 보고를 볼 수 있어요.</p>
          ) : (
            <>
              <div className="rp-progress" aria-label={`${team.total}명 중 ${team.submitted}명 제출`}>
                <div className="rp-progress-text">
                  <strong>{team.submitted}</strong> / {team.total}명 제출
                  {team.toCheck > 0 && <span className="rp-tocheck">확인할 보고 {team.toCheck}</span>}
                </div>
                <div className="rp-bar">
                  <span style={{ width: `${team.total ? (team.submitted / team.total) * 100 : 0}%` }} />
                </div>
              </div>
              <ul className="rp-members">
                {team.members.map((m) => {
                  const st = m.status === 'submitted' ? (m.checked ? 'checked' : 'submitted') : m.status;
                  const label = { none: '아직', draft: '임시 저장', submitted: m.late ? '늦게 냄' : '제출', checked: '확인 ✓' }[st];
                  const body = (
                    <>
                      <span className="rp-avatar" aria-hidden="true">
                        {m.nickname.slice(0, 1)}
                      </span>
                      <span className="rp-member-name">
                        {m.nickname}
                        {m.position === '팀장' && <em>팀장</em>}
                        {m.me && <em className="me">나</em>}
                      </span>
                      <span className={`rp-pill ${st} ${m.late ? 'late' : ''}`}>{label}</span>
                      {m.submittedAt && <small className="rp-when">{stamp(m.submittedAt)}</small>}
                    </>
                  );
                  return (
                    <li key={m.id}>
                      {m.reportId && !m.me ? (
                        <button type="button" className="rp-member" onClick={() => setViewing(m.reportId)}>
                          {body}
                        </button>
                      ) : (
                        <div className="rp-member static">{body}</div>
                      )}
                    </li>
                  );
                })}
              </ul>
              {team.canRemind && notYet > 0 && (
                <div className="rp-remind">
                  <button type="button" className="rp-btn small" onClick={remind} disabled={busy}>
                    안 낸 {notYet}명에게 알리기
                  </button>
                  {team.remindedAt && <small className="muted">마지막 알림 {stamp(team.remindedAt)}</small>}
                </div>
              )}
            </>
          )}
        </aside>
      </div>

      {viewing && <ReportView id={viewing} onClose={() => setViewing(null)} onOpen={setViewing} toast={toast} />}
      {guide && <ReportGuide onClose={() => setGuide(false)} />}
    </div>
  );
}

const Chevron = ({ d }) => (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d={d} />
  </svg>
);
