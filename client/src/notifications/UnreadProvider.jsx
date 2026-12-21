import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { socket } from '../lib/socket.js';
import { fetchRooms } from '../lib/roomsFetch.js';
import { useAuth } from '../auth/useAuth.js';
import { botNameOf } from '../../../shared/botName.js';
import { UnreadContext } from './useUnread.js';
import { useChatWidget } from '../chat/useChatWidget.js';
import { sideViewing } from './sideViewing.js'; // 오른쪽 AI 봇 패널처럼 옆에 열린 방

const TOAST_MS = 4000;
const MAX_QUEUE = 20;
const BASE_TITLE = 'TAVO';

// 지금 이 방을 보고 있나? (메인 화면 가운데나 채팅 팝업에 그 방이 떠 있고 탭이 화면에 보일 때)
function isViewing(activeRoomId, roomId) {
  return (activeRoomId === roomId || sideViewing.has(roomId)) && document.visibilityState === 'visible';
}

export function UnreadProvider({ children }) {
  const { token, user } = useAuth();
  const botNameRef = useRef(botNameOf(user)); // 봇 답 알림에 쓸 내 AI 비서 이름 (알림 구독을 이름 바뀔 때마다 다시 하지 않게 ref)
  useEffect(() => {
    botNameRef.current = botNameOf(user);
  }, [user]);
  const myId = user?.id;
  const { activeRoomId } = useChatWidget();
  const activeRef = useRef(activeRoomId);
  const [counts, setCounts] = useState({}); // { 방 id: 안 읽은 개수 }
  const [toasts, setToasts] = useState([]); // 알림 줄 (2026-12-16): 한 번에 하나만 보이고, 사라지면 다음 것 — 맨 앞이 지금 보이는 알림

  useEffect(() => {
    activeRef.current = activeRoomId;
  }, [activeRoomId]);

  // 방 목록을 받으면 개수 맞추기 (로그인할 때, 채팅 팝업의 방 목록을 열 때)
  const syncFromRooms = useCallback((rooms) => {
    setCounts(Object.fromEntries(rooms.map((r) => [r.id, r.unreadCount ?? 0])));
  }, []);

  // 로그인할 때, 그리고 끊겼다 다시 연결될 때(그사이 놓친 알림이 있을 수 있음) 서버 기준으로 다시 맞춘다
  // 임시 비밀번호 상태에서는 안 부름 (서버가 403 으로 막음). 새 비밀번호를 정하면 locked 가 풀리며 그때 받는다
  const locked = Boolean(user?.mustChangePassword);
  useEffect(() => {
    if (!token || locked) return;
    const resync = (fresh = false) =>
      fetchRooms(token, { fresh: fresh === true })
        .then((data) => syncFromRooms(data.rooms))
        .catch(() => {});
    resync();
    const again = () => resync(true);
    socket.io.on('reconnect', again); // 첫 연결 때는 안 함 (방금 받았음)
    return () => socket.io.off('reconnect', again);
  }, [token, locked, syncFromRooms]);

  const dismiss = useCallback((id) => setToasts((prev) => prev.filter((t) => t.id !== id)), []);
  // 알림 넣기: 줄 맨 뒤에 (같은 id 는 한 번만, 너무 쌓이면 오래된 것부터 버림). ms = 화면에 떠 있는 시간
  const enqueue = useCallback((toast, ms = TOAST_MS) => {
    setToasts((prev) => (prev.some((t) => t.id === toast.id) ? prev : [...prev, { ...toast, ms }].slice(-MAX_QUEUE)));
  }, []);
  // 앱 안 다른 곳(전달 완료 · 결재 알림 등)도 같은 줄로: notify({ content, kind?, link?, ms? })
  const notify = useCallback((t) => enqueue({ id: `info-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`, kind: 'info', ...t }, t.ms ?? 2600), [enqueue]);
  // 맨 앞 알림만 시간을 잰다 → 끝나면 빼고 다음 것
  const head = toasts[0];
  useEffect(() => {
    if (!head) return;
    const timer = setTimeout(() => dismiss(head.id), head.ms ?? TOAST_MS);
    return () => clearTimeout(timer);
  }, [head, dismiss]);

  useEffect(() => {
    // 새 메시지 알림: 그 방을 보고 있지 않으면 개수 +1, 토스트 띄우기
    const onNotify = ({ roomId, roomName, message }) => {
      if (isViewing(activeRef.current, roomId)) return;
      setCounts((prev) => ({ ...prev, [roomId]: (prev[roomId] ?? 0) + 1 }));
      // 봇 답 알림은 방 이름 · 보낸 이 모두 내가 지어 준 AI 비서 이름으로 (2026-12-21)
      const bot = message.user?.role === 'bot' ? botNameRef.current : null;
      // 나를 부른 글 (멘션, 2026-12-21): 제목에 표시하고 조금 더 오래
      const mentioned = Boolean(message.metadata?.mentions?.includes(myId));
      const toast = { id: message.id, roomId, roomName: bot ?? (mentioned ? `@ 나를 언급 · ${roomName}` : roomName), author: bot ?? message.user?.nickname, content: message.content };
      enqueue(toast, mentioned ? TOAST_MS * 2 : TOAST_MS);
    };
    // 파일 알림 (11단계): 내가 볼 수 있는 폴더에 누가 파일을 올림 (서버가 볼 수 있는 사람에게만 보냄)
    const onFileAdded = ({ folder, files, by }) => {
      if (!files?.length) return;
      const first = files[0];
      const toast = {
        id: `file-${first.id}`,
        kind: 'file',
        roomName: `📁 ${folder.name}`,
        author: by?.nickname ?? '누군가',
        content: `${first.name}${files.length > 1 ? ` 외 ${files.length - 1}개` : ''}을(를) 올렸어요`,
        link: `/drive/${folder.id}?file=${first.id}`,
      };
      enqueue(toast, TOAST_MS);
    };
    // 공지 (실제): 새 공지 · 안 읽은 사람에게 다시 알림 → 누르면 그 공지로. 내가 쓴 공지는 알리지 않음
    const onNotice = (kind) => ({ id, title, must, by }) => {
      if (by?.id === myId) return;
      const toast = {
        id: `notice-${kind}-${id}-${Date.now()}`,
        kind: 'notice',
        roomName: kind === 'remind' ? `📢 ${must ? '필독 공지를 아직 안 읽었어요' : '공지를 아직 안 읽었어요'}` : `📢 ${must ? '새 필독 공지' : '새 공지'}`,
        author: by?.nickname ?? '누군가',
        content: title,
        link: `/w/notice?id=${id}`,
      };
      enqueue(toast, kind === 'remind' ? TOAST_MS * 2 : TOAST_MS);
    };
    // 회의실 예약 (실제): 초대 · 시간 바뀜 · 취소 · (내 회의에서) 참석 빠짐 → 누르면 회의실 화면의 그 예약 (취소는 그날 시간표)
    const MEETING_HEAD = { invite: '📅 회의에 초대됐어요', update: '📅 회의 시간·장소가 바뀌었어요', cancel: '📅 회의가 취소됐어요', leave: '📅 참석에서 빠졌어요' };
    const onMeeting = (kind) => ({ id, title, date, start, end, room, by, weeks, removed }) => {
      if (by?.id === myId) return;
      const when = `${Number(date.slice(5, 7))}/${Number(date.slice(8, 10))} ${start}~${end} · ${room}`;
      const toast = {
        id: `meeting-${kind}-${id}-${Date.now()}`,
        kind: 'meeting',
        roomName: removed ? '📅 회의 참석자에서 빠졌어요' : MEETING_HEAD[kind],
        author: by?.nickname ?? '누군가',
        content: `${title} · ${when}${weeks > 1 ? ` (매주 ${weeks}번)` : ''}`,
        link: kind === 'cancel' || removed ? '/w/meeting' : `/w/meeting?id=${id}`,
      };
      enqueue(toast, TOAST_MS);
    };
    const onMeetingInvite = onMeeting('invite');
    const onMeetingUpdate = onMeeting('update');
    const onMeetingCancel = onMeeting('cancel');
    const onMeetingLeave = onMeeting('leave');
    // 주간보고 (실제): 팀장이 내 보고를 확인함 · 팀장이 "안 낸 사람에게 알리기" → 누르면 주간보고 화면
    const onReport = (kind) => ({ id, week, feedback, deadline, by }) => {
      if (by?.id === myId) return;
      const toast = {
        id: `report-${kind}-${id ?? week}-${Date.now()}`,
        kind: 'report',
        roomName: kind === 'checked' ? '📝 주간보고를 확인했어요' : '📝 주간보고를 아직 안 냈어요',
        author: by?.nickname ?? '누군가',
        content: kind === 'checked' ? feedback || '의견 없이 확인했어요' : `마감 ${Number(deadline.slice(5, 7))}/${Number(deadline.slice(8, 10))}(금) ${deadline.slice(11)}`,
        link: kind === 'checked' ? `/w/report?week=${week}` : '/w/report',
      };
      enqueue(toast, kind === 'remind' ? TOAST_MS * 2 : TOAST_MS);
    };
    // 마감이 지나 내 임시 저장 보고가 자동 제출됨
    const onReportAuto = ({ week }) => {
      const toast = { id: `report-auto-${week}-${Date.now()}`, kind: 'report', roomName: '📝 주간보고를 자동 제출했어요', content: '마감이 지나 임시 저장한 내용으로 냈어요. 필요하면 고쳐 주세요', link: `/w/report?week=${week}` };
      enqueue(toast, TOAST_MS);
    };
    // 공문 (실제): 담당 배정 · 상태 바뀜 · 검토 의견 · 회신 기한 (하루 전 · 당일) → 누르면 그 공문
    const DOC_HEAD = { assigned: '📄 공문 담당이 됐어요', status: '📄 공문 상태가 바뀌었어요', note: '📄 공문에 검토 의견', due: '📄 공문 회신 기한이 다가와요' };
    const onDoc = (kind) => ({ id, docNo, title, org, by, status, note, dueIn }) => {
      if (by?.id === myId) return;
      const content = kind === 'status' ? `${docNo} ${title} → ${status}` : kind === 'note' ? `${title}: ${note}` : kind === 'due' ? `${docNo} ${title} (${org}) · ${dueIn === 0 ? '오늘까지' : '내일까지'}` : `${docNo} ${title} (${org})`;
      const toast = { id: `doc-${kind}-${id}-${Date.now()}`, kind: 'document', roomName: DOC_HEAD[kind], author: by?.nickname, content, link: `/w/request?id=${id}` };
      enqueue(toast, kind === 'due' ? TOAST_MS * 2 : TOAST_MS);
    };
    const onDocAssigned = onDoc('assigned');
    const onDocStatus = onDoc('status');
    const onDocNote = onDoc('note');
    const onDocDue = onDoc('due');
    // 문제 신고 (2026-12-18): 관리자가 내 신고를 처리 완료 → 누르면 설정 › 문제 신고 (답변)
    const onOpsReportDone = ({ id, title, reply, by }) =>
      enqueue({ id: `opsreport-${id}-${Date.now()}`, kind: 'opsreport', roomName: '🚩 문제 신고를 처리했어요', author: by?.nickname ?? '관리자', content: `${title} — ${reply}`, link: '/settings/report' }, TOAST_MS * 2);
    const onReportChecked = onReport('checked');
    const onReportRemind = onReport('remind');
    const onNoticeNew = onNotice('new');
    const onNoticeRemind = onNotice('remind');
    // 내가(다른 탭 포함) 그 방을 읽음 → 0
    const onRead = ({ roomId }) => setCounts((prev) => ({ ...prev, [roomId]: 0 }));

    socket.on('notify:message', onNotify);
    // 방이 삭제됨 / 내가 방에서 나감 → 그 방 개수를 지운다
    const onDeleted = ({ roomId }) =>
      setCounts((prev) => {
        if (!(roomId in prev)) return prev;
        const next = { ...prev };
        delete next[roomId];
        return next;
      });
    socket.on('room:read', onRead);
    socket.on('room:deleted', onDeleted);
    const onMembers = ({ roomId, change, user: who }) => {
      if (change === 'leave' && who?.id === myId) onDeleted({ roomId });
    };
    socket.on('room:members', onMembers);
    socket.on('drive:file-added', onFileAdded);
    socket.on('notice:new', onNoticeNew);
    socket.on('notice:remind', onNoticeRemind);
    socket.on('meeting:invite', onMeetingInvite);
    socket.on('meeting:update', onMeetingUpdate);
    socket.on('meeting:cancel', onMeetingCancel);
    socket.on('meeting:leave', onMeetingLeave);
    socket.on('report:checked', onReportChecked);
    socket.on('ops-report:done', onOpsReportDone);
    socket.on('report:remind', onReportRemind);
    socket.on('report:auto', onReportAuto);
    socket.on('document:assigned', onDocAssigned);
    socket.on('document:status', onDocStatus);
    socket.on('document:note', onDocNote);
    socket.on('document:due', onDocDue);
    return () => {
      socket.off('notify:message', onNotify);
      socket.off('room:read', onRead);
      socket.off('room:deleted', onDeleted);
      socket.off('room:members', onMembers);
      socket.off('drive:file-added', onFileAdded);
      socket.off('notice:new', onNoticeNew);
      socket.off('notice:remind', onNoticeRemind);
      socket.off('meeting:invite', onMeetingInvite);
      socket.off('meeting:update', onMeetingUpdate);
      socket.off('meeting:cancel', onMeetingCancel);
      socket.off('meeting:leave', onMeetingLeave);
      socket.off('report:checked', onReportChecked);
      socket.off('ops-report:done', onOpsReportDone);
      socket.off('report:remind', onReportRemind);
      socket.off('report:auto', onReportAuto);
      socket.off('document:assigned', onDocAssigned);
      socket.off('document:status', onDocStatus);
      socket.off('document:note', onDocNote);
      socket.off('document:due', onDocDue);
    };
  }, [enqueue, myId]);

  const total = useMemo(() => Object.values(counts).reduce((a, b) => a + b, 0), [counts]);

  // 브라우저 탭 제목에 안 읽은 개수
  const shownTotal = token ? total : 0;
  useEffect(() => {
    document.title = shownTotal > 0 ? `(${shownTotal}) ${BASE_TITLE}` : BASE_TITLE;
  }, [shownTotal]);

  const value = useMemo(
    () => ({ counts: token ? counts : {}, total: token ? total : 0, toasts, dismiss, notify, syncFromRooms }),
    [token, counts, total, toasts, dismiss, notify, syncFromRooms],
  );
  return <UnreadContext.Provider value={value}>{children}</UnreadContext.Provider>;
}
