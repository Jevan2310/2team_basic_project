import { useEffect, useState } from 'react';
import Dialog from '../components/common/Dialog.jsx';
import DatePicker from '../components/common/DatePicker.jsx';
import FileCard from '../components/messages/FileCard.jsx';
import ShareFileDialog from '../chat/ShareFileDialog.jsx';
import { useAuth } from '../auth/useAuth.js';
import { api } from '../lib/api.js';
import { emitAck } from '../lib/socket.js';
import { cleanName } from '../chat/roomTitle.js';
import { useDepartments } from '../lib/useDepartments.js';
import { canRead, extractText } from '../bot/extractText.js';
import { COMPANY } from '../workspace/approvalPdf.js';
import { todayKey } from '../workspace/demoData.js';
import { useDocList, docApi, docCard, DOC_LIMITS, DIR_LABEL } from './docStore.js';
import './documents.css';

// 공문 등록 · 고치기 창
//   dir: 'in' 수신 등록 / 'out' 발신 작성 (고칠 때는 doc.dir), doc: 고칠 공문, replyTo: 회신할 수신 공문 (회신 쓰기)
//   chatRooms: 등록하면서 카드로 알릴 방, onSaved(doc, 안내 글)
// 수신: 공문 파일을 붙이고 "첨부 읽고 채우기" → 제목 · 보낸 곳 · 상대 문서번호 · 날짜 · 회신 기한 · 요약을 채워 줌 (사람이 확인)
const L = DOC_LIMITS;

export default function DocumentEditor({ dir: dirProp, doc, replyTo, chatRooms, onClose, onSaved }) {
  const { token, user } = useAuth();
  const dir = doc?.dir ?? dirProp;
  const departments = useDepartments();
  const [people, setPeople] = useState([]);
  const [v, setV] = useState(() =>
    doc
      ? {
          title: doc.title,
          org: doc.org,
          orgRef: doc.orgRef,
          docDate: doc.docDate,
          dueDate: doc.dueDate ?? '',
          body: doc.body,
          department: doc.department ?? '',
          assigneeId: doc.assignee?.id ? String(doc.assignee.id) : '',
          replyTo: doc.replyTo ? String(doc.replyTo) : '',
          cc: doc.cc,
          signer: doc.signer,
          fileIds: doc.fileIds,
        }
      : {
          title: replyTo ? `${replyTo.title.replace(/^\s*(회신|RE)\s*[:：]?\s*/i, '')} 회신` : '',
          org: replyTo?.org ?? '',
          orgRef: '',
          docDate: todayKey(),
          dueDate: '',
          body: replyTo ? `1. 관련: ${replyTo.org} ${replyTo.orgRef || replyTo.docNo} (${replyTo.docDate.replaceAll('-', '. ')}.)\n2. ` : '',
          department: replyTo?.department ?? user.department ?? '',
          assigneeId: replyTo?.assignee?.id ? String(replyTo.assignee.id) : dirProp === 'out' ? String(user.id) : '',
          replyTo: replyTo ? String(replyTo.id) : '',
          cc: '',
          signer: `${COMPANY.name} 대표이사`,
          fileIds: [],
        },
  );
  const [names, setNames] = useState({}); // 파일 id → 이름 (첨부 읽기)
  const [picking, setPicking] = useState(false);
  const [roomId, setRoomId] = useState('');
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [filled, setFilled] = useState('');
  const set = (key) => (e) => setV((p) => ({ ...p, [key]: e?.target ? e.target.value : e }));

  // 담당자 고르기용 직원 목록
  useEffect(() => {
    let alive = true;
    api('/users', { token })
      .then((d) => alive && setPeople(d.users))
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [token]);

  // 붙인 파일 이름 (읽을 수 있는 파일인지)
  useEffect(() => {
    let alive = true;
    for (const id of v.fileIds) {
      if (names[id]) continue;
      api(`/drive/files/${id}`, { token })
        .then((d) => alive && setNames((p) => ({ ...p, [id]: d.file.name })))
        .catch(() => {});
    }
    return () => {
      alive = false;
    };
  }, [v.fileIds, names, token]);

  // 회신 대상으로 고를 수 있는 수신 공문 (처리 안 끝난 것 + 지금 고른 것)
  const openIn = useDocList(dir === 'out' ? { dir: 'in', status: 'open' } : { dir: 'skip' }).data?.docs ?? [];
  const replyOptions = [...(replyTo && !openIn.some((d) => d.id === replyTo.id) ? [replyTo] : []), ...(doc?.original && !openIn.some((d) => d.id === doc.original.id) ? [doc.original] : []), ...openIn];

  const deptPeople = people.filter((p) => !v.department || p.department === v.department);
  const readable = v.fileIds.filter((id) => names[id] && canRead(names[id]));

  // 첨부 읽고 채우기: 브라우저에서 글을 뽑아 서버에 → 빈 칸만 채움 (이미 적은 건 그대로), 본문이 비었으면 요약
  const fillFromFile = async () => {
    setBusy('read');
    setError('');
    setFilled('');
    try {
      const id = readable[0];
      const { url } = await api(`/drive/files/${id}/link`, { method: 'POST', token, body: { inline: true } });
      const res = await fetch(url);
      if (!res.ok) throw new Error('파일을 받지 못했어요.');
      const text = await extractText(await res.blob(), names[id]);
      if (!text) throw new Error('이 파일에서는 글을 읽지 못했어요.');
      const { fields, ai, note } = await docApi.parse(token, text);
      const got = [];
      const next = { ...v };
      const fill = (key, label) => {
        if (fields[key] && !String(v[key] ?? '').trim()) {
          next[key] = fields[key];
          got.push(label);
        }
      };
      fill('title', '제목');
      fill('org', '보낸 곳');
      fill('orgRef', '상대 문서번호');
      if (fields.docDate && fields.docDate !== v.docDate) {
        next.docDate = fields.docDate;
        got.push('받은 날');
      }
      fill('dueDate', '회신 기한');
      if (!v.body.trim() && fields.summary) {
        next.body = fields.summary;
        got.push('내용');
      }
      setV(next);
      setFilled(got.length ? `${ai ? '봇이' : '공문 서식을 읽어'} 채웠어요: ${got.join(' · ')}${note ? ` (${note})` : ''} — 맞는지 확인해 주세요` : '채울 수 있는 빈 칸이 없거나 찾은 내용이 없어요.');
    } catch (err) {
      setError(err.message);
    }
    setBusy('');
  };

  const submit = async (e) => {
    e.preventDefault();
    setBusy('save');
    setError('');
    const payload = {
      dir,
      title: v.title,
      org: v.org,
      orgRef: dir === 'in' ? v.orgRef : '',
      docDate: v.docDate,
      dueDate: dir === 'in' ? v.dueDate || null : null,
      body: v.body,
      department: v.department || null,
      assigneeId: v.assigneeId ? Number(v.assigneeId) : null,
      replyTo: dir === 'out' && v.replyTo ? Number(v.replyTo) : null,
      cc: v.cc,
      signer: v.signer,
      fileIds: v.fileIds,
    };
    try {
      const saved = doc ? await docApi.update(token, doc.id, payload) : await docApi.create(token, payload);
      let msg = doc ? '공문을 고쳤어요.' : `${saved.docNo} 으로 ${dir === 'in' ? '등록' : '작성'}했어요.`;
      if (!doc && roomId) {
        const r = await emitAck('message:send-card', { roomId: Number(roomId), card: docCard(saved, user) });
        if (!r.ok) msg += ` (채팅방 카드는 못 보냈어요: ${r.message})`;
      }
      onSaved?.(saved, msg);
      onClose();
    } catch (err) {
      setError(err.message);
      setBusy('');
    }
  };

  const title = doc ? `${doc.docNo} 고치기` : replyTo ? '회신 공문 쓰기' : dir === 'in' ? '수신 공문 등록' : '발신 공문 쓰기';
  return (
    <Dialog title={title} onClose={onClose} wide className="dc-dialog">
      <form className="dc-form" onSubmit={submit}>
        {dir === 'in' && (
          <div className="dc-field">
            <span>
              공문 파일 <small>받은 PDF · 문서를 붙이면 내용을 읽어 칸을 채울 수 있어요</small>
            </span>
            <FileList ids={v.fileIds} onRemove={(id) => setV((p) => ({ ...p, fileIds: p.fileIds.filter((x) => x !== id) }))} />
            <div className="dc-filebar">
              {v.fileIds.length < L.files && (
                <button type="button" className="dc-btn ghost" onClick={() => setPicking(true)}>
                  ＋ 파일 붙이기
                </button>
              )}
              {readable.length > 0 && (
                <button type="button" className="dc-btn soft" onClick={fillFromFile} disabled={Boolean(busy)}>
                  {busy === 'read' ? '읽는 중…' : '첨부 읽고 채우기'}
                </button>
              )}
            </div>
            {filled && <p className="dc-filled">{filled}</p>}
          </div>
        )}

        <label className="dc-field">
          <span>
            제목 <small>{v.title.length} / {L.title}</small>
          </span>
          <input value={v.title} onChange={set('title')} maxLength={L.title} autoFocus={dir === 'out'} placeholder={dir === 'in' ? '예: 정보보호 실태 점검 결과 통보' : '예: 점검 결과 조치 계획 회신'} />
        </label>
        <div className="dc-row">
          <label className="dc-field">
            <span>{dir === 'in' ? '보낸 곳' : '받는 곳 (수신)'}</span>
            <input value={v.org} onChange={set('org')} maxLength={L.org} placeholder="예: 새솔시, 한별시스템(주)" />
          </label>
          {dir === 'in' ? (
            <label className="dc-field">
              <span>
                상대 문서번호 <small>선택</small>
              </span>
              <input value={v.orgRef} onChange={set('orgRef')} maxLength={L.orgRef} placeholder="예: 정보통신과-1234" />
            </label>
          ) : (
            <label className="dc-field">
              <span>
                참조 <small>선택</small>
              </span>
              <input value={v.cc} onChange={set('cc')} maxLength={L.cc} placeholder="예: 정보통신과장" />
            </label>
          )}
        </div>
        <div className="dc-row">
          <div className="dc-field">
            <span>{dir === 'in' ? '받은 날' : '시행일'}</span>
            <DatePicker value={v.docDate} onChange={(d) => d && set('docDate')(d)} ariaLabel={dir === 'in' ? '받은 날' : '시행일'} />
          </div>
          {dir === 'in' ? (
            <div className="dc-field">
              <span>
                회신 기한 <small>선택 · 하루 전 · 당일 알림</small>
              </span>
              <DatePicker value={v.dueDate} onChange={set('dueDate')} min={v.docDate} allowEmpty placeholder="기한 없음" ariaLabel="회신 기한" />
            </div>
          ) : (
            <label className="dc-field">
              <span>
                회신 대상 <small>선택 · 받은 공문에 대한 회신이면</small>
              </span>
              <select value={v.replyTo} onChange={set('replyTo')}>
                <option value="">없음</option>
                {replyOptions.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.docNo} · {d.org} · {d.title}
                  </option>
                ))}
              </select>
            </label>
          )}
        </div>
        <div className="dc-row">
          <label className="dc-field">
            <span>담당 부서</span>
            <select
              value={v.department}
              onChange={(e) => {
                const dept = e.target.value;
                setV((p) => ({ ...p, department: dept, assigneeId: people.find((x) => String(x.id) === p.assigneeId)?.department === dept ? p.assigneeId : '' }));
              }}
            >
              <option value="">정하지 않음</option>
              {departments.map((d) => (
                <option key={d.id} value={d.name}>
                  {d.name}
                </option>
              ))}
            </select>
          </label>
          <label className="dc-field">
            <span>
              담당자 <small>정하면 알림이 가요</small>
            </span>
            <select value={v.assigneeId} onChange={set('assigneeId')}>
              <option value="">{v.department ? `${v.department} 누구나` : '정하지 않음'}</option>
              {deptPeople.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.nickname}
                  {p.id === user.id ? ' (나)' : ''}
                  {!v.department && p.department ? ` · ${p.department}` : ''}
                </option>
              ))}
            </select>
          </label>
        </div>
        <label className="dc-field">
          <span>
            {dir === 'in' ? '내용 · 요약' : '본문'} <small>{v.body.length} / {L.body}</small>
          </span>
          <textarea value={v.body} onChange={set('body')} maxLength={L.body} rows={dir === 'in' ? 6 : 10} placeholder={dir === 'in' ? '무엇을 요청하는 공문인지 적어 두면 찾기 쉬워요' : '1. 귀 기관의 무궁한 발전을 기원합니다.\n2. …'} />
        </label>
        {dir === 'out' && (
          <>
            <label className="dc-field">
              <span>
                발신 명의 <small>공문 서식 맨 아래</small>
              </span>
              <input value={v.signer} onChange={set('signer')} maxLength={L.signer} />
            </label>
            <div className="dc-field">
              <span>
                붙임 <small>선택 · 최대 {L.files}개</small>
              </span>
              <FileList ids={v.fileIds} onRemove={(id) => setV((p) => ({ ...p, fileIds: p.fileIds.filter((x) => x !== id) }))} />
              {v.fileIds.length < L.files && (
                <div className="dc-filebar">
                  <button type="button" className="dc-btn ghost" onClick={() => setPicking(true)}>
                    ＋ 파일 붙이기
                  </button>
                </div>
              )}
            </div>
          </>
        )}

        {!doc && chatRooms?.length > 0 && (
          <label className="dc-field">
            <span>
              채팅방에 카드로 알리기 <small>선택</small>
            </span>
            <select value={roomId} onChange={(e) => setRoomId(e.target.value)}>
              <option value="">알리지 않음</option>
              {chatRooms.map((r) => (
                <option key={r.id} value={r.id}>
                  # {cleanName(r.name)}
                </option>
              ))}
            </select>
          </label>
        )}

        {error && <p className="form-error">{error}</p>}
        <div className="dc-footer">
          <button type="button" className="dc-btn ghost" onClick={onClose}>
            취소
          </button>
          <button type="submit" className="dc-btn primary" disabled={Boolean(busy)}>
            {busy === 'save' ? '저장하는 중…' : doc ? '고치기' : `${DIR_LABEL[dir]} ${dir === 'in' ? '등록' : '저장'}`}
          </button>
        </div>
      </form>
      {picking && (
        <ShareFileDialog
          title={dir === 'in' ? '공문 파일 붙이기' : '붙임 파일 고르기'}
          verb="붙이기"
          onClose={() => setPicking(false)}
          onShare={async (fileId) => {
            setV((p) => ({ ...p, fileIds: p.fileIds.includes(fileId) ? p.fileIds : [...p.fileIds, fileId].slice(0, L.files) }));
            return { ok: true };
          }}
        />
      )}
    </Dialog>
  );
}

function FileList({ ids, onRemove }) {
  if (!ids.length) return null;
  return (
    <ul className="dc-files">
      {ids.map((id) => (
        <li key={id}>
          <FileCard fileId={id} />
          <button type="button" className="dc-file-remove" onClick={() => onRemove(id)} aria-label="첨부 빼기">
            빼기
          </button>
        </li>
      ))}
    </ul>
  );
}
