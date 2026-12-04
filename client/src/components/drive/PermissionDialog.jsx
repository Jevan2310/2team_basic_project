import { useEffect, useState } from 'react';
import Dialog from '../common/Dialog.jsx';
import { Glyph } from './DriveIcon.jsx';
import { api } from '../../lib/api.js';
import { useDepartments } from '../../lib/useDepartments.js';
import { driveApi, LEVEL_LABELS } from '../../lib/drive.js';

// 폴더 권한 창 (관리 권한이 있는 사람만 열 수 있음) — 구글 문서 공유 창과 같은 모양
// 위에서 이어받는 권한은 흐리게 보여 주고, 이 폴더에 직접 준 권한만 고친다. 저장하면 통째로 바뀜
//   보기: 목록·내려받기 / 편집: + 올리기·이름 바꾸기·옮기기·휴지통 / 관리: + 권한 바꾸기·영구 삭제
const LEVEL_HINT = { view: '목록·내려받기', edit: '+ 올리기·이름·옮기기·휴지통', manage: '+ 권한 바꾸기·영구 삭제' };
const REMOVE = '__remove__';

const keyOf = (g) => (g.type === 'all' ? 'all' : g.type === 'department' ? `dept:${g.department}` : `user:${g.user?.id}`);
const nameOf = (g) => (g.type === 'all' ? '전체 직원' : g.type === 'department' ? g.department : (g.user?.nickname ?? '(알 수 없음)'));
const subOf = (g) => (g.type === 'all' ? '모든 직원' : g.type === 'department' ? '부서 전체' : (g.user?.department ?? '부서 없음'));

function SubjectIcon({ g }) {
  if (g.type === 'all') return <span className="gshare-avatar"><Glyph name="groups" size={18} /></span>;
  if (g.type === 'department') return <span className="gshare-avatar"><Glyph name="dept" size={18} /></span>;
  return <span className="gshare-avatar">{nameOf(g)[0]}</span>;
}

export default function PermissionDialog({ folderId, token, onClose, onSaved }) {
  const departments = useDepartments();
  const [data, setData] = useState(null); // 서버에서 받은 권한
  const [users, setUsers] = useState([]);
  const [inherit, setInherit] = useState(true);
  const [botEnabled, setBotEnabled] = useState(false);
  const [botFromParent, setBotFromParent] = useState(false);
  const [grants, setGrants] = useState([]); // [{ type, user?, department?, level }]
  const [query, setQuery] = useState('');
  const [listOpen, setListOpen] = useState(false);
  const [picked, setPicked] = useState(null); // 추가하려고 고른 대상
  const [level, setLevel] = useState('view');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let cancelled = false;
    Promise.all([driveApi.permissions(folderId, token), api('/users', { token })])
      .then(([p, u]) => {
        if (cancelled) return;
        setData(p);
        setInherit(p.folder.inherit);
        setBotEnabled(p.folder.botEnabled);
        setBotFromParent(Boolean(p.folder.botFromParent));
        setGrants(p.grants);
        setUsers(u.users);
      })
      .catch((err) => !cancelled && setError(err.message));
    return () => {
      cancelled = true;
    };
  }, [folderId, token]);

  // 고를 수 있는 대상: 전체 직원 · 부서 · 사람 (이미 준 대상은 빼고, 검색어로 거름)
  const given = new Set(grants.map(keyOf));
  const q = query.trim().toLowerCase();
  const options = [
    { type: 'all' },
    ...departments.map((d) => ({ type: 'department', department: d.name })),
    ...users.map((u) => ({ type: 'user', user: u })),
  ].filter((o) => !given.has(keyOf(o)) && (!q || `${nameOf(o)} ${subOf(o)}`.toLowerCase().includes(q)));

  const pick = (o) => {
    setPicked(o);
    setLevel('view');
    setQuery('');
    setListOpen(false);
  };
  const addPicked = () => {
    setGrants((prev) => [...prev.filter((x) => keyOf(x) !== keyOf(picked)), { ...picked, level }]);
    setPicked(null);
  };
  const changeLevel = (g, next) =>
    setGrants((prev) => (next === REMOVE ? prev.filter((x) => keyOf(x) !== keyOf(g)) : prev.map((x) => (keyOf(x) === keyOf(g) ? { ...x, level: next } : x))));

  const save = async () => {
    setBusy(true);
    setError('');
    try {
      const body = {
        inherit,
        botEnabled,
        grants: grants.map((g) => ({ type: g.type, userId: g.user?.id, department: g.department, level: g.level })),
      };
      await driveApi.setPermissions(folderId, body, token);
      onSaved();
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  };

  return (
    <Dialog title="권한" onClose={onClose} wide className="gshare-dialog">
      {!data ? (
        error ? <p className="form-error">{error}</p> : <p className="muted">불러오는 중…</p>
      ) : (
        <>
          <p className="gshare-file">{data.folder.name}</p>

          {/* 대상 추가 */}
          {picked ? (
            <div className="gshare-picked">
              <span className="gshare-chip">
                <SubjectIcon g={picked} />
                {nameOf(picked)}
                <button type="button" aria-label="다시 고르기" onClick={() => setPicked(null)}>
                  <Glyph name="close" size={16} />
                </button>
              </span>
              <LevelSelect value={level} onChange={setLevel} />
              <button type="button" className="gshare-primary perm-add-btn" onClick={addPicked}>
                추가
              </button>
            </div>
          ) : (
            <div className="gshare-search">
              <Glyph name="search" size={20} />
              <input
                value={query}
                onChange={(e) => {
                  setQuery(e.target.value);
                  setListOpen(true);
                }}
                onFocus={() => setListOpen(true)}
                onBlur={() => setTimeout(() => setListOpen(false), 150)}
                placeholder="사람·부서 추가"
                aria-label="사람·부서 추가"
              />
              {listOpen && (
                <ul className="gshare-results" role="listbox">
                  {options.length === 0 && <li className="gshare-empty">추가할 대상이 없어요</li>}
                  {options.map((o) => (
                    <li key={keyOf(o)}>
                      <button type="button" role="option" aria-selected="false" onMouseDown={(e) => e.preventDefault()} onClick={() => pick(o)}>
                        <SubjectIcon g={o} />
                        <span className="gshare-who">
                          <strong>{nameOf(o)}</strong>
                          <small>{subOf(o)}</small>
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}

          {/* 이 폴더에 준 권한 */}
          <h3 className="gshare-h">이 폴더에 준 권한</h3>
          {grants.length === 0 ? (
            <p className="perm-empty">{inherit ? '없음 — 위 폴더 권한만 적용돼요' : '없음 — 이대로면 관리자만 볼 수 있어요'}</p>
          ) : (
            <ul className="gshare-people">
              {grants.map((g) => (
                <li key={keyOf(g)}>
                  <SubjectIcon g={g} />
                  <span className="gshare-who">
                    <strong>{nameOf(g)}</strong>
                    <small>{subOf(g)}</small>
                  </span>
                  <LevelSelect value={g.level} onChange={(next) => changeLevel(g, next)} removable />
                </li>
              ))}
            </ul>
          )}

          {/* 위 폴더 권한 이어받기 */}
          {!data.folder.isRoot && (
            <>
              <h3 className="gshare-h">위 폴더 권한</h3>
              <label className="perm-switch">
                <span className="gshare-who">
                  <strong>이어받기</strong>
                  <small>{inherit ? '위 폴더에서 볼 수 있는 사람은 여기도 볼 수 있어요' : '위 목록에 있는 사람만 볼 수 있어요 (🔒)'}</small>
                </span>
                <input type="checkbox" role="switch" checked={inherit} onChange={(e) => setInherit(e.target.checked)} />
              </label>
              {inherit && data.inherited.length > 0 && (
                <ul className="gshare-people perm-inherited">
                  {data.inherited.flatMap((block) =>
                    block.grants.map((g) => (
                      <li key={`${block.folderId}-${g.id}`}>
                        <SubjectIcon g={g} />
                        <span className="gshare-who">
                          <strong>{nameOf(g)}</strong>
                          <small>{block.folderName}에서</small>
                        </span>
                        <span className="gshare-fixed">{LEVEL_LABELS[g.level]}</span>
                      </li>
                    )),
                  )}
                </ul>
              )}
            </>
          )}

          {/* AI 봇 */}
          <h3 className="gshare-h">AI 봇</h3>
          <label className="perm-switch">
            <span className="gshare-who">
              <strong>이 폴더 문서를 봇이 읽기</strong>
              <small>
                {botFromParent
                  ? '위 폴더에서 이미 허용돼 있어요'
                  : '질문한 사람이 볼 수 있는 문서만 참고해요 · 문서 일부가 외부 AI(Anthropic)로 전송돼요'}
              </small>
            </span>
            <input type="checkbox" role="switch" checked={botEnabled || botFromParent} disabled={botFromParent} onChange={(e) => setBotEnabled(e.target.checked)} />
          </label>

          {error && <p className="gshare-msg error">{error}</p>}
          <div className="gshare-footer perm-footer">
            <button type="button" className="perm-cancel" onClick={onClose}>
              취소
            </button>
            <button type="button" className="gshare-primary" onClick={save} disabled={busy}>
              저장
            </button>
          </div>
        </>
      )}
    </Dialog>
  );
}

// 글자처럼 보이는 등급 고르기 (removable: 맨 아래 "삭제"). 할 수 있는 일은 마우스를 올리면 (title)
function LevelSelect({ value, onChange, removable = false }) {
  return (
    <select className="gshare-select" value={value} onChange={(e) => onChange(e.target.value)} aria-label="등급" title={LEVEL_HINT[value]}>
      {Object.entries(LEVEL_LABELS).map(([v, l]) => (
        <option key={v} value={v}>
          {l}
        </option>
      ))}
      {removable && (
        <>
          <option disabled>───</option>
          <option value={REMOVE}>삭제</option>
        </>
      )}
    </select>
  );
}
