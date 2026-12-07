import { Hono } from 'hono';
import { requireAuth } from '../../middleware/requireAuth.js';
import { getIo } from '../../realtime/io.js';
import { listRooms, findRoom, listMembers, findMember, createRoom, joinRoom, leaveRoom, isMember, canSeeRoom, listViewerIds, deleteGroupRoom } from './rooms.service.js';
import { canChatWith, getOrCreateDirectRoom, withPartner } from './direct.service.js';
import { syncDepartmentRoom } from './department.service.js';
import { leaveBlockedReason } from './rooms.access.js';
import { publicProfile } from '../auth/auth.service.js';
import { listMessages, listMessagesAfter, saveMessage } from '../messages/messages.service.js';
import { toId, toIntInRange } from '../../lib/validate.js';

const router = new Hono();
router.use(requireAuth); // 이 아래 API 는 모두 로그인 필요

// 주소의 :roomId 를 숫자로 바꾸고, 없는 방·볼 수 없는 방이면 404 (있는지도 알려 주지 않음)
async function loadRoom(c, next) {
  const roomId = toId(c.req.param('roomId'));
  const room = roomId ? await findRoom(roomId) : null;
  if (!room || !(await canSeeRoom(room.id, c.get('user').id))) return c.json({ message: '없는 채팅방이에요.' }, 404);
  c.set('room', room);
  await next();
}

const body = (c) => c.req.json().catch(() => ({}));

// 참여·나가기 소식: 단체방은 접속한 모두에게, 나머지는 그 방을 볼 수 있는 사람에게만
async function emitMembers(room, data) {
  const io = getIo();
  if (room.type === 'group') return io.emit('room:members', data);
  const viewers = (await listViewerIds(room.id)).map((id) => `user:${id}`);
  if (viewers.length) io.to(viewers).emit('room:members', data);
}

// GET /api/rooms → { rooms: [...] }
router.get('/', async (c) => {
  const user = c.get('user');
  await syncDepartmentRoom(user).catch((err) => console.error('[부서방]', err)); // 실패해도 목록은 보여 줌
  return c.json({ rooms: await withPartner(await listRooms(user.id), user.id) });
});

// POST /api/rooms { name } → 201 { room }
router.post('/', async (c) => {
  const name = String((await body(c))?.name ?? '').trim();
  if (!name || name.length > 30) return c.json({ message: '방 이름은 1~30자예요.' }, 400);
  const room = await createRoom(name, c.get('user').id);
  getIo().emit('room:created', { ...room, memberCount: 1 });
  return c.json({ room }, 201);
});

// POST /api/rooms/direct { userId } → { room }  상대와의 1:1 방 (없으면 만든다)
router.post('/direct', async (c) => {
  const me = c.get('user');
  const partnerId = toId((await body(c))?.userId);
  if (partnerId === me.id) return c.json({ message: '나와는 1:1 대화를 할 수 없어요.' }, 400);
  if (!partnerId || !(await canChatWith(partnerId))) return c.json({ message: '없는 사용자예요.' }, 404);

  const { room, isNew } = await getOrCreateDirectRoom(me.id, partnerId);
  if (isNew) {
    // 방 이름(상대 이름)이 서로 달라서 한 명씩 따로 보낸다
    for (const id of [me.id, partnerId]) {
      const [mine] = await withPartner([room], id);
      getIo().to(`user:${id}`).emit('room:created', { ...mine, memberCount: 2 });
    }
  }
  const [mine] = await withPartner([room], me.id);
  return c.json({ room: mine }, isNew ? 201 : 200);
});

// GET /api/rooms/:roomId → { room, members, joined }
router.get('/:roomId', loadRoom, async (c) => {
  const me = c.get('user');
  const members = await listMembers(c.get('room').id);
  const [room] = await withPartner([c.get('room')], me.id);
  return c.json({ room, members, joined: members.some((m) => m.id === me.id) });
});

// POST /api/rooms/:roomId/join → { joined: true, isNew }
router.post('/:roomId/join', loadRoom, async (c) => {
  const me = c.get('user');
  const room = c.get('room');
  const isNew = await joinRoom(room.id, me.id);
  if (isNew) {
    const member = await findMember(room.id, me.id); // 들어온 순간의 책갈피도 같이 → 다른 사람 화면의 숫자가 정확해짐
    await emitMembers(room, { roomId: room.id, change: 'join', user: { ...publicProfile(me), ...member } });
    const notice = await saveMessage({ roomId: room.id, type: 'system', content: `${me.nickname}님이 들어왔어요.` });
    getIo().to(`room:${room.id}`).emit('message:new', notice);
  }
  return c.json({ joined: true, isNew });
});

// POST /api/rooms/:roomId/leave → { left }
router.post('/:roomId/leave', loadRoom, async (c) => {
  const me = c.get('user');
  const room = c.get('room');
  const blocked = leaveBlockedReason(room); // 봇 방·부서방은 나갈 수 없음 (1:1 방은 나가도 대화가 남음)
  if (blocked) return c.json({ message: blocked }, 400);
  const left = await leaveRoom(room.id, me.id);
  if (left) {
    const io = getIo();
    io.in(`user:${me.id}`).socketsLeave(`room:${room.id}`); // 이 사람의 모든 탭이 더 이상 이 방 메시지를 받지 않게
    const data = { roomId: room.id, change: 'leave', user: publicProfile(me) };
    await emitMembers(room, data);
    // 1:1 방은 나간 사람이 더 이상 "볼 수 있는 사람"이 아니라 위에서 빠진다 → 내 다른 탭 목록에서도 빠지게 따로 보냄
    if (room.type !== 'group') io.to(`user:${me.id}`).emit('room:members', data);
    const notice = await saveMessage({ roomId: room.id, type: 'system', content: `${me.nickname}님이 나갔어요.` });
    io.to(`room:${room.id}`).emit('message:new', notice);
  }
  return c.json({ left });
});

// DELETE /api/rooms/:roomId → { deleted: true }  단체 채팅 삭제 (만든 사람만)
// 대화·참여 기록이 모두 지워지고 되돌릴 수 없다. 화면은 삭제 전에 한 번 묻는다.
// 단체 채팅은 모두가 목록에서 보는 방이라 접속한 모두에게 room:deleted → 목록에서 빼고, 그 방을 보고 있던 화면은 목록으로
router.delete('/:roomId', loadRoom, async (c) => {
  const me = c.get('user');
  const room = c.get('room');
  if (room.type !== 'group') return c.json({ message: '단체 채팅만 삭제할 수 있어요.' }, 400);
  if (room.createdBy !== me.id) return c.json({ message: '채팅방을 만든 사람만 삭제할 수 있어요.' }, 403);
  if (!(await deleteGroupRoom(room.id))) return c.json({ message: '없는 채팅방이에요.' }, 404); // 그사이 이미 지워짐
  getIo().emit('room:deleted', { roomId: room.id });
  return c.json({ deleted: true });
});

// GET /api/rooms/:roomId/messages?before=<id>&limit=50  (이전 대화)  |  ?after=<id>&limit=100  (다시 연결됐을 때 빈틈 채우기)
router.get('/:roomId/messages', loadRoom, async (c) => {
  const room = c.get('room');
  if (!(await isMember(room.id, c.get('user').id))) return c.json({ message: '참여한 방의 메시지만 볼 수 있어요.' }, 403);
  const limit = toIntInRange(c.req.query('limit'), { min: 1, max: 100, fallback: 50 });
  const after = toId(c.req.query('after'));
  if (after) return c.json(await listMessagesAfter(room.id, { after, limit }));
  return c.json(await listMessages(room.id, { before: toId(c.req.query('before')), limit }));
});

export default router;
