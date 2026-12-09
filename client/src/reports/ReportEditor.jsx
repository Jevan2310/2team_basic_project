import { useState } from 'react';
import { useAuth } from '../auth/useAuth.js';
import { emitAck } from '../lib/socket.js';
import { cleanName } from '../chat/roomTitle.js';
import { reportApi, reportCard, REPORT_LIMITS, addDays, stamp } from './reportStore.js';

// 내 주간보고 쓰기 (주간보고 화면 · 채팅 /주간보고 창이 같이 씀)
//   data: 서버 overview (week, thisWeek, mine, lastNext …) — 부르는 쪽이 key={week} 로 주가 바뀌면 새로 그림
//   chatRooms: 제출한 보고를 카드로 알릴 수 있는 방 (주간보고 화면) / chatRoomId: 이 방에 카드 (채팅, 제출할 때 기본 켬)
//   onSaved(안내 글) → 부른 쪽이 토스트, onDone(): 채팅 창에서 제출 뒤 닫기
// 쓰기 도우미: 이번 주 활동 불러오기(회의·일정·결재·공지 골라 넣기) · 지난주 계획 가져오기 · 봇 초안(AI, 되돌리기 가능)
const L = REPORT_LIMITS;
const md = (key) => `${Number(key.slice(5, 7))}/${Number(key.slice(8, 10))}`;

// 활동 → "한 일"에 넣을 한 줄
function activityLines(a) {
  return [
    ...a.meetings.map((m) => ({ key: `m${m.date}${m.start}${m.title}`, group: '회의', line: `- ${m.title}${/회의|미팅|회고|리뷰|면접|교육/.test(m.title) ? '' : ' 회의'} ${m.role === '예약' ? '진행' : '참석'} (${md(m.date)}, ${m.room})` })),
    ...a.events.map((e) => ({ key: `e${e.date}${e.title}`, group: '일정', line: `- ${e.title} (${md(e.date)})` })),
    ...a.approvals.map((x) => ({ key: `a${x.date}${x.title}${x.action}`, group: '결재', line: `- ${x.title} ${x.action} (${md(x.date)})` })),
    ...a.notices.map((n) => ({ key: `n${n.date}${n.title}`, group: '공지', line: `- 공지 작성: ${n.title} (${md(n.date)})` })),
  ];
}
// 이미 있는 줄은 빼고 뒤에 붙이기
function appendLines(text, lines) {
  const have = new Set(text.split('\n').map((l) => l.trim()));
  const add = lines.map((l) => l.trim()).filter((l) => l && !have.has(l));
  if (!add.length) return text;
  return [text.trimEnd(), ...add].filter(Boolean).join('\n');
}

export default function ReportEditor({ data, chatRooms, chatRoomId, onSaved, onDone }) {
  const { token, user } = useAuth();
  const { week, thisWeek, mine, lastNext } = data;
  const [v, setV] = useState({ done: mine?.done ?? '', next: mine?.next ?? '', issue: mine?.issue ?? '' });
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [savedAt, setSavedAt] = useState('');
  const [acts, setActs] = useState(null); // 활동 목록 (열었을 때 받음)
  const [picked, setPicked] = useState(() => new Set());
  const [undo, setUndo] = useState(null); // 봇 초안 넣기 전 글
  const [shareRoom, setShareRoom] = useState(chatRoomId ? String(chatRoomId) : '');

  const submitted = mine?.status === 'submitted';
  const oldest = addDays(thisWeek, -7 * L.pastWeeks);
  const writable = week <= thisWeek && week >= oldest;
  const dirty = v.done !== (mine?.done ?? '') || v.next !== (mine?.next ?? '') || v.issue !== (mine?.issue ?? '');
  const set = (key) => (e) => setV((p) => ({ ...p, [key]: e.target.value }));

  const run = async (label, fn) => {
    setBusy(label);
    setError('');
    try {
      return await fn();
    } catch (err) {
      setError(err.message);
      return null;
    } finally {
      setBusy('');
    }
  };

  const sendCard = async (report) => {
    if (!shareRoom) return '';
    const res = await emitAck('message:send-card', { roomId: Number(shareRoom), card: reportCard(report, user) });
    return res.ok ? '' : ` (채팅방 카드는 못 보냈어요: ${res.message})`;
  };

  const save = (submit) =>
    run(submit ? 'submit' : 'save', async () => {
      const first = submit && !submitted;
      const report = await reportApi.save(token, week, v, submit);
      setSavedAt(stamp(report.updatedAt));
      const cardNote = first || (chatRoomId && submit) ? await sendCard(report) : '';
      onSaved?.((first ? `주간보고를 제출했어요${report.late ? ' (마감 뒤 제출)' : ''}` : submitted ? '고친 보고를 저장했어요' : '임시 저장했어요') + cardNote);
      if (submit && onDone) onDone(); // 채팅 창: 제출(또는 고쳐 저장)하면 닫기
      return report;
    });

  const openActivity = () =>
    run('acts', async () => {
      if (acts) return setActs(null);
      const a = await reportApi.activity(token, week);
      const lines = activityLines(a);
      setActs(lines);
      setPicked(new Set(lines.filter((x) => !v.done.includes(x.line.slice(2))).map((x) => x.key)));
    });

  const aiDraft = () =>
    run('ai', async () => {
      const d = await reportApi.draft(token, week, { done: v.done, next: v.next });
      setUndo(v);
      setV((p) => ({ ...p, done: d.done || p.done, next: d.next || p.next }));
    });

  if (!writable) {
    return (
      <div className="rp-editor">
        {mine ? <ReportBody r={mine} /> : <p className="muted rp-empty">{week > thisWeek ? '다음 주 보고는 그 주가 되면 쓸 수 있어요.' : '이 주에는 쓴 보고가 없어요.'}</p>}
      </div>
    );
  }

  return (
    <form
      className="rp-editor"
      onSubmit={(e) => {
        e.preventDefault();
        save(true);
      }}
    >
      {mine?.feedback && (
        <div className={`rp-feedback ${mine.checked ? '' : 'stale'}`}>
          <strong>{mine.checked ? `${mine.checked.by} 확인 · 의견` : '이전 확인 의견 (고친 뒤 다시 확인 전)'}</strong>
          <p>{mine.feedback}</p>
        </div>
      )}

      {!submitted && (
        <p className={`rp-note ${data.closed ? 'warn' : ''}`}>
          <NoteIcon />
          {data.closed
            ? `마감이 지난 보고예요. 지금 제출하면 ${week < thisWeek ? '"사후 작성"' : '"늦게 냄"'}으로 표시돼요.`
            : '한 일 · 다음 주 할 일을 적어 임시 저장해 두면 마감(금 18:00)에 자동으로 제출돼요.'}
        </p>
      )}
      {mine?.auto && <p className="rp-note"><NoteIcon />마감이 지나 임시 저장한 내용으로 자동 제출됐어요. 고쳐서 저장할 수 있어요.</p>}

      <div className="rp-helpers">
        <button type="button" className={`rp-chip ${acts ? 'on' : ''}`} onClick={openActivity} disabled={Boolean(busy)}>
          {busy === 'acts' ? '불러오는 중…' : '이번 주 활동 불러오기'}
        </button>
        {lastNext && (
          <button type="button" className="rp-chip" onClick={() => setV((p) => ({ ...p, done: appendLines(p.done, lastNext.split('\n')) }))} title="지난주 보고의 '다음 주 할 일'을 이번 주 '한 일'에 넣어요">
            지난주 계획 가져오기
          </button>
        )}
        <button type="button" className="rp-chip ai" onClick={aiDraft} disabled={Boolean(busy)} title="이번 주 회의·일정·결재·공지와 지난주 계획으로 봇이 초안을 써요 (고쳐서 제출)">
          {busy === 'ai' ? '봇이 쓰는 중…' : '봇 초안'}
        </button>
        {undo && (
          <button
            type="button"
            className="rp-chip ghost"
            onClick={() => {
              setV(undo);
              setUndo(null);
            }}
          >
            초안 되돌리기
          </button>
        )}
      </div>

      {acts && (
        <div className="rp-acts">
          {acts.length === 0 ? (
            <p className="muted">이번 주 회의·일정·결재·공지 기록이 없어요.</p>
          ) : (
            <>
              <ul>
                {acts.map((x) => (
                  <li key={x.key}>
                    <label>
                      <input
                        type="checkbox"
                        checked={picked.has(x.key)}
                        onChange={() =>
                          setPicked((p) => {
                            const n = new Set(p);
                            if (n.has(x.key)) n.delete(x.key);
                            else n.add(x.key);
                            return n;
                          })
                        }
                      />
                      <span className="rp-act-tag">{x.group}</span>
                      <span>{x.line.slice(2)}</span>
                    </label>
                  </li>
                ))}
              </ul>
              <div className="rp-acts-foot">
                <button
                  type="button"
                  className="rp-btn primary small"
                  disabled={!picked.size}
                  onClick={() => {
                    setV((p) => ({ ...p, done: appendLines(p.done, acts.filter((x) => picked.has(x.key)).map((x) => x.line)) }));
                    setActs(null);
                  }}
                >
                  고른 {picked.size}개를 &quot;한 일&quot;에 넣기
                </button>
              </div>
            </>
          )}
        </div>
      )}

      <div className="rp-two">
      <label className="rp-field">
        <span>
          이번 주 한 일 <small>{v.done.length} / {L.done}</small>
        </span>
        <textarea value={v.done} onChange={set('done')} maxLength={L.done} rows={7} placeholder={'- 로그인 화면 완성\n- 채팅 기능 회의 참석'} />
      </label>
      <label className="rp-field">
        <span>
          다음 주 할 일 <small>{v.next.length} / {L.next}</small>
        </span>
        <textarea value={v.next} onChange={set('next')} maxLength={L.next} rows={7} placeholder="- 회원가입 화면" />
      </label>
      </div>
      <label className="rp-field">
        <span>
          이슈 · 도움 필요 <small>선택</small>
        </span>
        <textarea value={v.issue} onChange={set('issue')} maxLength={L.issue} rows={2} placeholder="막힌 것, 팀장님께 부탁할 것" />
      </label>

      {(chatRoomId || (chatRooms?.length > 0 && !submitted)) && (
        <label className="rp-share">
          {chatRoomId ? (
            <>
              <input type="checkbox" checked={Boolean(shareRoom)} onChange={(e) => setShareRoom(e.target.checked ? String(chatRoomId) : '')} />
              <span>제출하면서 이 방에 보고 카드 보내기</span>
            </>
          ) : (
            <>
              <span>제출하면서 채팅방에 카드로 공유</span>
              <select value={shareRoom} onChange={(e) => setShareRoom(e.target.value)}>
                <option value="">공유하지 않음</option>
                {chatRooms.map((r) => (
                  <option key={r.id} value={r.id}>
                    # {cleanName(r.name)}
                  </option>
                ))}
              </select>
            </>
          )}
        </label>
      )}

      {error && <p className="form-error">{error}</p>}
      <div className="rp-actions">
        <span className="muted rp-saved">{savedAt ? `저장됨 · ${savedAt}` : mine ? `마지막 저장 · ${stamp(mine.updatedAt)}` : ''}</span>
        {submitted && !mine.checked && (
          <button
            type="button"
            className="rp-btn ghost"
            disabled={Boolean(busy)}
            onClick={() =>
              run('unsubmit', async () => {
                await reportApi.unsubmit(token, mine.id);
                onSaved?.('제출을 취소했어요. 임시 저장 상태예요.');
              })
            }
          >
            제출 취소
          </button>
        )}
        {!submitted && (
          <button type="button" className="rp-btn" disabled={Boolean(busy) || !dirty} onClick={() => save(false)}>
            {busy === 'save' ? '저장하는 중…' : '임시 저장'}
          </button>
        )}
        <button type="submit" className="rp-btn primary" disabled={Boolean(busy) || (submitted && !dirty)}>
          {busy === 'submit' ? '저장하는 중…' : submitted ? '고쳐서 저장' : '제출하기'}
        </button>
      </div>
    </form>
  );
}

// 안내 한 줄 앞의 작은 아이콘 (i)
const NoteIcon = () => (
  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <circle cx="12" cy="12" r="9" />
    <path d="M12 11v5M12 8h.01" />
  </svg>
);

// 읽기 전용 보고 본문 (지난 보고 · 남의 보고)
export function ReportBody({ r }) {
  return (
    <div className="rp-body">
      <section>
        <h4>이번 주 한 일</h4>
        <p>{r.done || '—'}</p>
      </section>
      <section>
        <h4>다음 주 할 일</h4>
        <p>{r.next || '—'}</p>
      </section>
      {r.issue && (
        <section>
          <h4>이슈 · 도움 필요</h4>
          <p>{r.issue}</p>
        </section>
      )}
    </div>
  );
}
