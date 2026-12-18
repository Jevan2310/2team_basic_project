import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../../auth/useAuth.js';
import { api } from '../../lib/api.js';
import { isAdmin, isOwner, roleLabel } from '../../lib/roles.js';
import Avatar from '../../components/users/Avatar.jsx';
import Dialog from '../../components/common/Dialog.jsx';
import SignupRequests from './SignupRequests.jsx';
import './usersPanel.css';

// 관리자 페이지 '사용자' 탭 (/admin/users, 관리자 이상) — 2026-12-17 포너
//   목록: 접속 상태 · 마지막 로그인(시각 · 기기 · IP). 줄을 누르면 그 사람의 로그인 기록과 강제 로그아웃
//   서버: GET /api/admin/sessions, GET /api/admin/users/:id/sessions, POST /api/admin/users/:id/logout (admin.sessions.js)
//   강제 로그아웃은 지금 로그인을 끝낼 뿐이라 본인이 다시 로그인할 수 있다. 못 들어오게 하는 '차단'은 다음 단계
const STATES = {
  online: { label: '접속 중', tone: 'green', hint: '지금 화면을 열어 두고 있어요.' },
  signed_in: { label: '로그인됨', tone: 'blue', hint: '로그아웃하지 않았지만 지금 열어 둔 화면은 없어요.' },
  out: { label: '로그아웃', tone: '', hint: '지금 로그인한 곳이 없어요.' },
  unknown: { label: '기록 없음', tone: '', hint: '최근 90일 로그인 기록이 없어요. 기록을 남기기 전에 로그인한 사람도 여기에 보여요.' },
};
const FILTERS = [
  { key: 'all', label: '전체' },
  { key: 'online', label: '접속 중' },
  { key: 'signed_in', label: '로그인됨' },
];
const RESULTS = {
  ok: ['로그인', 'green'],
  wrong_password: ['비밀번호 틀림', 'red'],
  blocked: ['시도 초과로 잠김', 'red'],
  no_user: ['없는 아이디', 'amber'], // 그때는 없던 아이디로 시도한 기록 (나중에 그 아이디로 가입)
};
const END_REASONS = { logout: '로그아웃', idle: '오래 쓰지 않아 로그아웃', closed: '브라우저를 닫아 로그아웃', replaced: '새로 로그인해서 끝남', forced: '관리자가 로그아웃시킴', revoked: '본인이 다른 기기에서 끝냄' };
const REFRESH_MS = 30_000; // 접속 상태는 계속 바뀌니까 화면을 보고 있는 동안 30초마다 다시 받음

const when = (at) => (at ? `${at.slice(5, 7)}/${at.slice(8, 10)} ${at.slice(11, 16)}` : '');
const ipText = (ip) => (ip === 'local' ? '내 컴퓨터(개발)' : ip);

export default function UsersPanel() {
  const { token, user: me } = useAuth();
  const [data, setData] = useState(null); // { users, onlineKnown }
  const [error, setError] = useState('');
  const [filter, setFilter] = useState('all');
  const [keyword, setKeyword] = useState('');
  const [openId, setOpenId] = useState(null); // 자세히 볼 사람

  const load = useCallback(
    () =>
      api('/admin/sessions', { token })
        .then((d) => {
          setData(d);
          setError('');
        })
        .catch((e) => setError(e.message)),
    [token],
  );
  useEffect(() => {
    load();
    const timer = setInterval(() => document.visibilityState === 'visible' && load(), REFRESH_MS);
    return () => clearInterval(timer);
  }, [load]);

  const users = data?.users ?? [];
  const word = keyword.trim().toLowerCase();
  const shown = users.filter(
    (u) => (filter === 'all' || u.state === filter) && (!word || `${u.nickname} ${u.username} ${u.department ?? ''} ${u.lastIp ?? ''}`.toLowerCase().includes(word)),
  );
  const count = (key) => (key === 'all' ? users.length : users.filter((u) => u.state === key).length);

  // 위: 가입 요청 (2026-12-18 포너 — 팀 논의로 사용자 탭 위쪽에) / 아래: 사용자 목록. 승인하면 목록을 바로 다시 불러옴
  return (
    <div className="usr-stack">
      <SignupRequests onApproved={load} />
      <section className="adm-card" aria-label="사용자">
      <header className="adm-card-head">
        <div className="adm-seg" role="group" aria-label="상태로 걸러 보기">
          {FILTERS.map((f) => (
            <button key={f.key} type="button" aria-pressed={filter === f.key} className={filter === f.key ? 'on' : ''} onClick={() => setFilter(f.key)}>
              {f.label} {data && count(f.key)}
            </button>
          ))}
        </div>
        <input className="adm-search" value={keyword} onChange={(e) => setKeyword(e.target.value)} placeholder="이름 · 아이디 · 부서 · IP로 찾기" aria-label="사람 찾기" />
      </header>
      {error && <p className="form-error adm-pad" role="alert">{error}</p>}
      {data && !data.onlineKnown && <p className="muted adm-pad">지금은 누가 접속 중인지 확인할 수 없어요. 잠시 뒤 다시 확인할게요.</p>}
      {!data && !error && <p className="muted adm-pad">불러오는 중…</p>}
      {data && shown.length === 0 && <p className="muted adm-pad">{word ? '찾는 사람이 없어요.' : '지금은 해당하는 사람이 없어요.'}</p>}
      {shown.length > 0 && (
        <div className="adm-table">
          <div className="adm-tr adm-th usr-row" aria-hidden="true">
            <span>사람</span>
            <span>상태</span>
            <span>마지막 로그인</span>
            <span>기기 · IP</span>
          </div>
          {shown.map((u) => (
            <button key={u.id} type="button" className="adm-tr usr-row" onClick={() => setOpenId(u.id)}>
              <Person u={u} mine={u.id === me.id} />
              <span><StateChip state={u.state} /></span>
              <span className="usr-when">{when(u.lastLoginAt) || '—'}</span>
              <span className="usr-where">
                <span>{u.lastDevice || '—'}</span>
                <small className="muted">{ipText(u.lastIp)}</small>
              </span>
            </button>
          ))}
        </div>
      )}
      {openId && <PersonDialog key={openId} userId={openId} onClose={() => setOpenId(null)} onChanged={load} />}
      </section>
    </div>
  );
}

function StateChip({ state }) {
  const s = STATES[state];
  return <span className={`adm-chip ${s.tone}`} title={s.hint}>{s.label}</span>;
}

function Person({ u, mine }) {
  return (
    <span className="adm-person">
      <Avatar user={u} size={32} />
      <span className="adm-person-text">
        <strong>
          {u.nickname}
          {mine && <span className="adm-me">나</span>}
        </strong>
        <small className="muted">
          @{u.username}
          {u.department ? ` · ${u.department}` : ''}
          {isAdmin(u) ? ` · ${roleLabel(u.role)}` : ''}
        </small>
      </span>
    </span>
  );
}

// 한 사람: 상태 · 기억된 브라우저(해제) · 최근 로그인 기록 30개 · 강제 로그아웃 (누르면 창 안에서 한 번 더 확인)
function PersonDialog({ userId, onClose, onChanged }) {
  const { token, user: me } = useAuth();
  const [data, setData] = useState(null); // { user, logs, trusted }
  const [error, setError] = useState('');
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);

  const load = useCallback(
    () =>
      api(`/admin/users/${userId}/sessions`, { token })
        .then(setData)
        .catch((e) => setError(e.message)),
    [userId, token],
  );
  useEffect(() => {
    load();
  }, [load]);

  const u = data?.user;
  // 왜 못 누르는지 (서버도 같은 규칙으로 막음)
  const denied = !u ? '' : u.id === me.id ? '나는 로그아웃 버튼으로 로그아웃해요.' : isAdmin(u) && !isOwner(me) ? '관리자 계정은 최종 관리자만 로그아웃시킬 수 있어요.' : u.state === 'out' ? '이미 로그아웃한 상태예요.' : '';

  // 기억된 브라우저 해제 (2026-12-18, 로그인 2차 인증): 노트북 분실 · 퇴사 때 바로 끊기. b 가 없으면 전부
  // 관리자 계정 것은 최종 관리자만 (서버도 같은 규칙). 로그인돼 있는 화면은 그대로 — 끊으려면 강제 로그아웃도 같이
  const [trustBusy, setTrustBusy] = useState(false);
  const trustDenied = u && u.id !== me.id && isAdmin(u) && !isOwner(me) ? '관리자 계정은 최종 관리자만 해제할 수 있어요.' : '';
  const revokeTrust = async (b) => {
    setTrustBusy(true);
    setError('');
    try {
      await api(b ? `/admin/users/${userId}/trusted-browsers/${b.id}` : `/admin/users/${userId}/trusted-browsers`, { method: 'DELETE', token });
      await load();
    } catch (e) {
      setError(e.message);
    } finally {
      setTrustBusy(false);
    }
  };

  const forceLogout = async () => {
    setBusy(true);
    setError('');
    try {
      await api(`/admin/users/${userId}/logout`, { method: 'POST', token });
      setDone(true);
      setAsking(false);
      await Promise.all([load(), onChanged()]);
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog title="로그인 정보" className="usr-dialog" onClose={onClose}>
      {!data && !error && <p className="muted">불러오는 중…</p>}
      {u && (
        <>
          <div className="usr-top">
            <Person u={u} mine={u.id === me.id} />
            <StateChip state={u.state} />
          </div>
          <p className="muted usr-hint">{STATES[u.state].hint}</p>

          {/* 인증된 기기 (2026-12-18): 2차 인증을 한 번 통과한 기기 — PC 1대 · 모바일 1대, 기간 없음 (새 기기가 인증하면 바뀜). 해제하면 그 기기는 다음 로그인 때 다시 확인 */}
          <div className="usr-logs-head">
            <h3>인증된 기기</h3>
            {data.trusted?.length > 1 && (
              <button type="button" className="adm-link usr-trust-all" onClick={() => revokeTrust(null)} disabled={trustBusy || Boolean(trustDenied)} title={trustDenied || undefined}>
                모두 해제
              </button>
            )}
          </div>
          {!data.trusted?.length ? (
            <p className="muted usr-hint">없어요. 본인 확인 수단을 등록했다면 새 기기에서 로그인할 때 확인해요.</p>
          ) : (
            <ul className="usr-logs usr-trust">
              {data.trusted.map((b) => (
                <li key={b.id}>
                  <time title={b.createdAt}>{when(b.lastUsedAt)}</time>
                  <span className="usr-log-text">
                    <span>{[b.kind === 'mobile' ? '모바일' : b.kind === 'pc' ? 'PC' : null, b.device || '알 수 없는 기기', ipText(b.ip)].filter(Boolean).join(' · ')}</span>
                    {/* 기간 없음(2026-12-18 뒤 인증)은 날짜를 안 보임. 예전 규칙으로 인증한 것만 "○까지" */}
                    <small className="muted">
                      {String(b.createdAt).slice(0, 10)} 인증{String(b.expiresAt).startsWith('9999') ? '' : ` · ${String(b.expiresAt).slice(0, 10)}까지`}
                    </small>
                  </span>
                  <button type="button" className="adm-btn" onClick={() => revokeTrust(b)} disabled={trustBusy || Boolean(trustDenied)} title={trustDenied || undefined}>
                    해제
                  </button>
                </li>
              ))}
            </ul>
          )}

          <div className="usr-logs-head">
            <h3>최근 로그인 기록</h3>
            <Link className="adm-link" to={`/admin/logs?kind=login&q=${encodeURIComponent(`@${u.username}`)}`}>로그 탭에서 보기</Link>
          </div>
          {data.logs.length === 0 && <p className="muted usr-hint">아직 기록이 없어요.</p>}
          <ul className="usr-logs">
            {data.logs.map((l) => {
              const [label, tone] = RESULTS[l.result] ?? [l.result, ''];
              return (
                <li key={l.id}>
                  <time title={l.at}>{when(l.at)}</time>
                  <span className={`adm-chip ${tone}`}>{label}</span>
                  <span className="usr-log-text">
                    {/* keep: 로그인 화면에서 "로그인 유지"를 체크한 로그인 (2026-12-17) */}
                    <span>{[l.device, ipText(l.ip), l.keep && '로그인 유지'].filter(Boolean).join(' · ')}</span>
                    {l.endedAt && <small className="muted">{when(l.endedAt)} {END_REASONS[l.endReason]}</small>}
                  </span>
                </li>
              );
            })}
          </ul>
        </>
      )}
      {error && <p className="form-error" role="alert">{error}</p>}
      {done && <p className="usr-done" role="status">로그아웃시켰어요.</p>}
      {u && !done && (asking ? (
        <div className="usr-ask">
          <p>
            <strong>{u.nickname}</strong>님을 로그아웃시킬까요?
            <br />
            <small className="muted">열려 있는 화면이 바로 로그인 화면으로 바뀌고, 저장하지 않은 내용은 사라질 수 있어요. 본인이 다시 로그인할 수는 있어요.</small>
          </p>
          <div className="dialog-buttons">
            <button type="button" onClick={() => setAsking(false)} disabled={busy} autoFocus>취소</button>
            <button type="button" className="danger-fill" onClick={forceLogout} disabled={busy}>{busy ? '로그아웃시키는 중…' : '로그아웃시키기'}</button>
          </div>
        </div>
      ) : (
        <div className="usr-foot">
          {denied && <small className="muted">{denied}</small>}
          <button type="button" className="adm-btn danger" onClick={() => setAsking(true)} disabled={Boolean(denied)}>강제 로그아웃</button>
        </div>
      ))}
    </Dialog>
  );
}
