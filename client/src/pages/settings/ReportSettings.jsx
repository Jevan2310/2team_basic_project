import { useCallback, useEffect, useState } from 'react';
import { api } from '../../lib/api.js';

// 설정 › 문제 신고 (2026-12-18) — 쓰다가 안 되거나 이상한 곳을 관리자에게 알림 (ops_reports)
//   위: 새 신고 (화면 · 제목 · 내용) / 아래: 내가 보낸 신고 (상태 + 관리자 답변)
//   관리자는 대시보드 '오류 신고'의 '처리하기'에서 처리 중 · 처리 완료 + 답변 → 처리 완료면 알림 + 설정 목록에 '새 답변'
//   이 화면을 열면 '새 답변' 표시를 지움 (onUnread(0))
//   서버: worker/src/modules/opsReports/ (POST /api/ops-reports, GET /mine, POST /mine/read)
const PAGES = ['홈', '드라이브', '채팅', '결재', '공문', '공지', '캘린더', '회의실', '주간보고', '설정', '기타'];
const STATE = { new: '확인 전', doing: '처리 중', done: '처리 완료' };
const TITLE_MAX = 60;
const BODY_MAX = 1000;
const when = (s) => (s ? `${Number(s.slice(5, 7))}/${Number(s.slice(8, 10))} ${s.slice(11, 16)}` : '');

export default function ReportSettings({ token, onUnread }) {
  const [page, setPage] = useState('드라이브');
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
  const [sent, setSent] = useState(false);
  const [list, setList] = useState(null); // { reports, unread }
  const [listError, setListError] = useState('');

  const load = useCallback(
    (alive = () => true) =>
      api('/ops-reports/mine', { token })
        .then((d) => {
          if (!alive()) return;
          setList(d);
          if (d.unread) api('/ops-reports/mine/read', { method: 'POST', token }).then(() => onUnread?.(0)).catch(() => {});
        })
        .catch((err) => alive() && setListError(err.message)),
    [token, onUnread],
  );
  useEffect(() => {
    let alive = true;
    load(() => alive);
    return () => {
      alive = false;
    };
  }, [load]);

  const submit = async (e) => {
    e.preventDefault();
    if (!title.trim() || sending) return;
    setSending(true);
    setError('');
    setSent(false);
    try {
      await api('/ops-reports', { method: 'POST', token, body: { page, title: title.trim(), body: body.trim() } });
      setTitle('');
      setBody('');
      setSent(true);
      await load();
    } catch (err) {
      setError(err.message);
    } finally {
      setSending(false);
    }
  };

  const reports = list?.reports ?? [];
  return (
    <>
      <p className="settings-desc">쓰다가 안 되거나 이상한 곳을 관리자에게 알려요. 관리자가 보고 답변을 남겨요.</p>

      <form className="profile-group or-form" onSubmit={submit} aria-labelledby="pg-or-new">
        <h2 id="pg-or-new" className="profile-group-title">새 신고</h2>
        <div className="or-row">
          <label className="or-field or-page">
            <span>화면</span>
            <select value={page} onChange={(e) => setPage(e.target.value)}>
              {PAGES.map((p) => (
                <option key={p}>{p}</option>
              ))}
            </select>
          </label>
          <label className="or-field">
            <span>
              제목 <small className="or-must">(꼭 적어 주세요)</small>
            </span>
            <input value={title} onChange={(e) => setTitle(e.target.value.slice(0, TITLE_MAX))} placeholder="예: 파일 올리기가 멈춰요" maxLength={TITLE_MAX} />
          </label>
        </div>
        <label className="or-field">
          <span>
            내용 <small className="muted">· 무엇을 하다가 어떻게 됐는지</small>
          </span>
          <textarea value={body} onChange={(e) => setBody(e.target.value.slice(0, BODY_MAX))} rows={4} placeholder="예: 20MB 넘는 PDF 를 올리면 90%에서 멈춰요" />
          <small className="or-count">
            {body.length}/{BODY_MAX}
          </small>
        </label>
        {error && <p className="form-error" role="alert">{error}</p>}
        {sent && <p className="or-sent" role="status">보냈어요. 처리되면 알려 드릴게요.</p>}
        <div className="or-foot">
          <small className="muted">하루 10건까지 보낼 수 있어요.</small>
          <button type="submit" className="fw-send" disabled={!title.trim() || sending}>
            {sending ? '보내는 중…' : '보내기'}
          </button>
        </div>
      </form>

      <section className="profile-group or-list" aria-labelledby="pg-or-mine">
        <h2 id="pg-or-mine" className="profile-group-title">
          내가 보낸 신고 {list && <small className="muted">{reports.length}건</small>}
        </h2>
        {listError && <p className="form-error" role="alert">{listError}</p>}
        {list && reports.length === 0 && <p className="muted">아직 보낸 신고가 없어요.</p>}
        {reports.map((r) => (
          <article key={r.id} className={`or-item ${r.unread ? 'unread' : ''}`}>
            <div className="or-item-head">
              <span className={`or-state ${r.state}`}>{STATE[r.state] ?? r.state}</span>
              <strong>{r.title}</strong>
              <span className="or-tag">{r.page}</span>
              <time className="muted">{when(r.at)} 보냄</time>
            </div>
            {r.body && <p className="or-body">{r.body}</p>}
            {r.reply && (
              <div className={`or-reply ${r.state}`}>
                <small>
                  관리자 답변{r.handledAt ? ` · ${when(r.handledAt)}` : ''}
                  {r.unread && <b className="or-new">새 답변</b>}
                </small>
                <p>{r.reply}</p>
              </div>
            )}
          </article>
        ))}
      </section>
    </>
  );
}
