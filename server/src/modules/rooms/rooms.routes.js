import { Router } from 'express';
import { requireAuth } from '../../middleware/requireAuth.js';
import { getIo } from '../../socket/io.js';
import { listRooms, findRoom, listMembers, findMember, createRoom, joinRoom, leaveRoom, isMember, canSeeRoom, listViewerIds } from './rooms.service.js';
import { canChatWith, getOrCreateDirectRoom, withPartner } from './direct.service.js';
import { syncDepartmentRoom } from './department.service.js';
import { leaveBlockedReason } from './rooms.access.js';
import { publicProfile } from '../auth/auth.service.js';
import { listMessages, listMessagesAfter, saveMessage } from '../messages/messages.service.js';
import { toId, toIntInRange } from '../../lib/validate.js';

const router = Router();
router.use(requireAuth); // 이 아래 API는 모두 로그인 필요

// 주소의 :roomId 를 숫자로 바꾸고, 없는 방이면 404
// 볼 수 없는 방(남의 봇 방·1:1 방, 다른 부서방)도 404 (있는지도 알려 주지 않음, 들어갈 수도 없음)
async function loadRoom(req, res, next) {
  const roomId = toId(req.params.roomId);
  const room = roomId ? await findRoom(roomId) : null;
  if (!room || !(await canSeeRoom(room.id, req.user.id))) return res.status(404).json({ message: '없는 채팅방이에요.' });
  req.room = room;
  next();
}

// 참여·나가기 소식 보내기: 단체방은 접속한 모두에게, 나머지는 그 방을 볼 수 있는 사람에게만
async function emitMembers(room, data) {
  const io = getIo();
  if (room.type === 'group') return io.emit('room:members', data);
  const viewers = (await listViewerIds(room.id)).map((id) => `user:${id}`);
  if (viewers.length) io.to(viewers).emit('room:members', data); // 빈 목록으로 to() 하면 모두에게 가므로 꼭 확인
}

// GET /api/rooms → { rooms: [...] }
router.get('/', async (req, res) => {
  // 부서방을 지금 부서에 맞춘다. 실패해도 나머지 방 목록은 보여 준다
  await syncDepartmentRoom(req.user).catch((err) => console.error('[부서방]', err));
  res.json({ rooms: await withPartner(await listRooms(req.user.id), req.user.id) });
});

// POST /api/rooms { name } → 201 { room }
router.post('/', async (req, res) => {
  const name = String(req.body?.name ?? '').trim();
  if (!name || name.length > 30) return res.status(400).json({ message: '방 이름은 1~30자예요.' });

  const room = await createRoom(name, req.user.id);
  getIo().emit('room:created', { ...room, memberCount: 1 }); // 접속한 모두의 방 목록에 바로 추가
  res.status(201).json({ room });
});

// POST /api/rooms/direct { userId } → { room }  상대와의 1:1 방 (없으면 만든다)
router.post('/direct', async (req, res) => {
  const partnerId = toId(req.body?.userId);
  if (partnerId === req.user.id) return res.status(400).json({ message: '나와는 1:1 대화를 할 수 없어요.' });
  if (!partnerId || !(await canChatWith(partnerId))) return res.status(404).json({ message: '없는 사용자예요.' });

  const { room, isNew } = await getOrCreateDirectRoom(req.user.id, partnerId);
  // 새 방이면 두 사람에게만 알린다. 방 이름(상대 이름)이 서로 달라서 한 명씩 따로 보낸다
  if (isNew) {
    for (const id of [req.user.id, partnerId]) {
      const [mine] = await withPartner([room], id);
      getIo().to(`user:${id}`).emit('room:created', { ...mine, memberCount: 2 });
    }
  }
  const [mine] = await withPartner([room], req.user.id);
  res.status(isNew ? 201 : 200).json({ room: mine });
});

// GET /api/rooms/:roomId → { room, members, joined }
router.get('/:roomId', loadRoom, async (req, res) => {
  const members = await listMembers(req.room.id);
  const [room] = await withPartner([req.room], req.user.id);
  res.json({ room, members, joined: members.some((m) => m.id === req.user.id) });
});

// POST /api/rooms/:roomId/join → { joined: true, isNew }
router.post('/:roomId/join', loadRoom, async (req, res) => {
  const isNew = await joinRoom(req.room.id, req.user.id);
  if (isNew) {
    const io = getIo();
    // 4. 실제 책갈피(들어온 순간의 마지막 메시지)도 같이 → 다른 사람 화면의 노란 숫자가 정확해짐
    const member = await findMember(req.room.id, req.user.id);
    await emitMembers(req.room, { roomId: req.room.id, change: 'join', user: { ...publicProfile(req.user), ...member } });
    const notice = await saveMessage({ roomId: req.room.id, type: 'system', content: `${req.user.nickname}님이 들어왔어요.` });
    io.to(`room:${req.room.id}`).emit('message:new', notice);
  }
  res.json({ joined: true, isNew });
});

// POST /api/rooms/:roomId/leave → { left }
router.post('/:roomId/leave', loadRoom, async (req, res) => {
  const blocked = leaveBlockedReason(req.room); // 봇 방·1:1 방·부서방은 나갈 수 없음
  if (blocked) return res.status(400).json({ message: blocked });
  const left = await leaveRoom(req.room.id, req.user.id);
  if (left) {
    const io = getIo();
    // 이 사람의 모든 소켓(탭)을 방 소켓 그룹에서 빼서 더 이상 메시지를 받지 않게
    io.in(`user:${req.user.id}`).socketsLeave(`room:${req.room.id}`);
    await emitMembers(req.room, { roomId: req.room.id, change: 'leave', user: publicProfile(req.user) });
    const notice = await saveMessage({ roomId: req.room.id, type: 'system', content: `${req.user.nickname}님이 나갔어요.` });
    io.to(`room:${req.room.id}`).emit('message:new', notice);
  }
  res.json({ left });
});

// GET /api/rooms/:roomId/messages?before=<id>&limit=50 → { messages, hasMore }  (최근 것부터 거꾸로, 이전 대화 불러오기)
// GET /api/rooms/:roomId/messages?after=<id>&limit=100 → { messages, hasMore }  (그 뒤로 온 것, 다시 연결됐을 때 빈틈 채우기)
router.get('/:roomId/messages', loadRoom, async (req, res) => {
  if (!(await isMember(req.room.id, req.user.id))) {
    return res.status(403).json({ message: '참여한 방의 메시지만 볼 수 있어요.' });
  }
  const limit = toIntInRange(req.query.limit, { min: 1, max: 100, fallback: 50 });
  const after = toId(req.query.after);
  if (after) return res.json(await listMessagesAfter(req.room.id, { after, limit }));
  res.json(await listMessages(req.room.id, { before: toId(req.query.before), limit }));
});

export default router;
