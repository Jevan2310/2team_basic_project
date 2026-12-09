import Dialog from '../components/common/Dialog.jsx';
import { useReportOverview, weekTitle, deadlineText, todayStr } from './reportStore.js';
import ReportEditor from './ReportEditor.jsx';
import './reports.css';

// 채팅 /주간보고: 이번 주 내 보고를 그 자리에서 쓰고 제출 (제출하면서 그 방에 보고 카드, 기본 켬)
export default function ReportDialog({ chatRoomId, onClose, onSaved }) {
  const { data, error } = useReportOverview('');
  return (
    <Dialog title={data ? `주간보고 · ${weekTitle(data.week)}` : '주간보고'} onClose={onClose} wide className="rp-dialog">
      {error && <p className="form-error">{error}</p>}
      {!data && !error && <p className="muted">불러오는 중…</p>}
      {data && (
        <>
          <p className={`rp-deadline inline ${data.closed ? 'closed' : ''}`}>
            {deadlineText(data.deadline, data.closed, todayStr())}
            {data.mine?.status === 'submitted' && ' · 이미 제출했어요 (고쳐서 저장할 수 있어요)'}
          </p>
          <ReportEditor key={data.mine?.id ?? 'new'} data={data} chatRoomId={chatRoomId} onSaved={onSaved} onDone={onClose} />
        </>
      )}
    </Dialog>
  );
}
