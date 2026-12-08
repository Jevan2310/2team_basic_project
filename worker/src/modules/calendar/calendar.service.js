import { pool, batch, queryIn } from '../../lib/db.js';
import { getIo } from '../../realtime/io.js';
import { MAX_EVENTS_PER_USER, badRequest, checkRange, cleanEvent } from './calendar.rules.js';

// 캘린더 일정 다루기. 화면(REST, calendar.routes.js)과 나중에 AI 봇이 같은 함수를 쓴다.
// 모든 함수는 "누가 하는지(userId)"를 받는다 → 봇도 묻는 사람 권한을 넘지 못함
//   listEvents(userId, from, to)          → [event]  내 일정 + 나에게 공개된 남의 일정
//   getEvent(userId, id)                  → event | null  (내 일정만)
//   createEvent(userId, input)            → event
//   updateEvent(userId, id, input)        → event (없거나 남의 것이면 404)
//   deleteEvent(userId, id)               → true  (없거나 남의 것이면 404)
// event = { id, title, date, endDate, allDay, start, end, color, memo, visibility, owner: { id, nickname, department }, mine, updatedAt,
//           (내 일정만) shareUsers: [{ id, nickname, department }], shareTeams: ['개발팀', …] }
// input = { title, date, allDay, endDate | start, end, color, memo, visibility, shareUsers?: [id], shareTeams?: [부서 이름] }
//
// 바뀌면 볼 수 있는 사람들 화면에 소켓 calendar:changed (아래 announce) → 새로고침 없이 반영
// 공개 범위: private = 만든 사람만 / people = 고른 직원 / teams = 고른 팀(부서)에 지금 속한 사람 / all = 모두
// 고치기·지우기는 언제나 만든 사람만. 누구에게 공개했는지(shareUsers·shareTeams)는 만든 사람에게만 보여 준다

// D1 은 날짜를 'YYYY-MM-DD' 글자로 저장 → 그대로 내보냄
const SELECT = `SELECT e.id, e.title, e.start_date AS date, e.end_date AS endDate,
  e.all_day AS allDay, e.start_time AS start, e.end_time AS end, e.color, e.memo, e.visibility, e.updated_at AS updatedAt,
  o.id AS ownerId, o.nickname AS ownerName, o.department AS ownerDept
  FROM calendar_events e JOIN users o ON o.id = e.user_id`;

// 나에게 보이는 일정인지 (? 하나: 내 id. e_me = 나)
const VISIBLE = `(e.user_id = ?
  OR e.visibility = 'all'
  OR (e.visibility = 'people' AND EXISTS (SELECT 1 FROM calendar_event_users s WHERE s.event_id = e.id AND s.user_id = e_me.id))
  OR (e.visibility = 'teams' AND e_me.department IS NOT NULL AND EXISTS (SELECT 1 FROM calendar_event_departments d WHERE d.event_id = e.id AND d.department = e_me.department)))`;

// ── 실시간: 일정이 바뀌면 그 일정을 볼 수 있는 사람들 화면에 calendar:changed ──
// 내용은 보내지 않고 "다시 불러와"만 → 화면이 자기 권한으로 다시 받으니 볼 수 없는 일정이 새지 않음
// 바꾸기 전·후 둘 다의 대상에게 보낸다 (공개 범위를 줄이면 빠진 사람 화면에서도 사라지게)
async function audienceOf(eventId) {
  const [[e]] = await pool.query('SELECT user_id AS ownerId, visibility FROM calendar_events WHERE id = ?', [eventId]);
  if (!e) return new Set();
  if (e.visibility === 'all') return 'all';
  const ids = new Set([e.ownerId]);
  if (e.visibility === 'people') {
    const [rows] = await pool.query('SELECT user_id AS id FROM calendar_event_users WHERE event_id = ?', [eventId]);
    rows.forEach((r) => ids.add(r.id));
  }
  if (e.visibility === 'teams') {
    const [rows] = await pool.query('SELECT u.id FROM users u JOIN calendar_event_departments d ON d.department = u.department WHERE d.event_id = ?', [eventId]);
    rows.forEach((r) => ids.add(r.id));
  }
  return ids;
}

function announce(...audiences) {
  const io = getIo();
  if (audiences.includes('all')) return io.emit('calendar:changed', {});
  const rooms = [...new Set(audiences.flatMap((a) => [...a]))].map((id) => `user:${id}`);
  if (rooms.length) io.to(rooms).emit('calendar:changed', {});
}

export const notFound = () => Object.assign(new Error('없는 일정이에요.'), { status: 404 });

function shape(row) {
  const { ownerId, ownerName, ownerDept, ...rest } = row;
  return { ...rest, allDay: Boolean(rest.allDay), owner: { id: ownerId, nickname: ownerName, department: ownerDept } };
}

// 내 일정들에 "누구에게 공개했는지" 붙이기
async function attachShares(events, userId) {
  const mine = events.filter((e) => e.owner.id === userId);
  for (const e of events) e.mine = e.owner.id === userId;
  if (mine.length === 0) return events;
  const ids = mine.map((e) => e.id);
  // 내 일정이 100개를 넘을 수 있어서 나눠 물음 (D1 값 100개 한도)
  const people = await queryIn(
    'SELECT s.event_id AS eventId, u.id, u.nickname, u.department FROM calendar_event_users s JOIN users u ON u.id = s.user_id WHERE s.event_id IN (?) ORDER BY u.nickname',
    ids,
  );
  const teams = await queryIn('SELECT event_id AS eventId, department FROM calendar_event_departments WHERE event_id IN (?) ORDER BY department', ids);
  for (const e of mine) {
    e.shareUsers = people.filter((p) => p.eventId === e.id).map(({ eventId, ...u }) => u);
    e.shareTeams = teams.filter((t) => t.eventId === e.id).map((t) => t.department);
  }
  return events;
}

export async function listEvents(userId, from, to) {
  checkRange(from, to);
  const [rows] = await pool.query(
    `${SELECT} JOIN users e_me ON e_me.id = ?
     WHERE e.start_date <= ? AND e.end_date >= ? AND ${VISIBLE}
     ORDER BY e.start_date, e.all_day DESC, e.start_time, e.id LIMIT 2000`,
    [userId, to, from, userId],
  );
  return attachShares(rows.map(shape), userId);
}

export async function getEvent(userId, id) {
  const [[row]] = await pool.query(`${SELECT} WHERE e.id = ? AND e.user_id = ?`, [id, userId]);
  return row ? (await attachShares([shape(row)], userId))[0] : null;
}

// 고른 직원·팀이 진짜 있는지 확인 (나 자신·봇은 빼고)
async function checkShares(userId, v) {
  if (v.visibility === 'people') {
    const others = v.shareUsers.filter((id) => id !== userId);
    if (others.length === 0) throw badRequest('나 말고 다른 직원을 한 명 이상 골라 주세요.');
    const [rows] = await pool.query("SELECT id FROM users WHERE id IN (?) AND role <> 'bot'", [others]);
    if (rows.length !== others.length) throw badRequest('없는 직원이 섞여 있어요. 다시 골라 주세요.');
    v.shareUsers = others;
  }
  if (v.visibility === 'teams') {
    const [rows] = await pool.query('SELECT name FROM departments WHERE name IN (?)', [v.shareTeams]);
    if (rows.length !== v.shareTeams.length) throw badRequest('없는 팀이 섞여 있어요. 다시 골라 주세요.');
  }
}

// 공개 대상 줄 바꾸기 (batch 에 넣을 쿼리 목록). idSql: 일정 번호 자리 (SQL 조각), idParams: 그 조각의 ? 값
function shareSteps(idSql, idParams, v) {
  const steps = [
    [`DELETE FROM calendar_event_users WHERE event_id = ${idSql}`, idParams],
    [`DELETE FROM calendar_event_departments WHERE event_id = ${idSql}`, idParams],
  ];
  if (v.visibility === 'people') {
    for (const u of v.shareUsers) steps.push([`INSERT INTO calendar_event_users (event_id, user_id) VALUES (${idSql}, ?)`, [...idParams, u]]);
  }
  if (v.visibility === 'teams') {
    for (const d of v.shareTeams) steps.push([`INSERT INTO calendar_event_departments (event_id, department) VALUES (${idSql}, ?)`, [...idParams, d]]);
  }
  return steps;
}

const COLUMNS = (v) => [v.title, v.start_date, v.end_date, v.all_day, v.start_time, v.end_time, v.color, v.memo, v.visibility];

export async function createEvent(userId, input) {
  const v = cleanEvent(input);
  await checkShares(userId, v);
  const [[{ n }]] = await pool.query('SELECT COUNT(*) AS n FROM calendar_events WHERE user_id = ?', [userId]);
  if (n >= MAX_EVENTS_PER_USER) throw badRequest(`일정은 한 사람당 ${MAX_EVENTS_PER_USER}개까지예요.`);
  // 일정 + 공개 대상을 batch 하나로 (한 트랜잭션). 같은 batch 안에서는 다른 쓰기가 끼어들 수 없어서
  // "이 사람의 가장 큰 일정 번호" = 방금 만든 일정 (last_insert_rowid 는 공개 대상을 넣는 순간 바뀌어서 못 씀)
  const results = await batch([
    [
      'INSERT INTO calendar_events (user_id, title, start_date, end_date, all_day, start_time, end_time, color, memo, visibility) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
      [userId, ...COLUMNS(v)],
    ],
    ...shareSteps('(SELECT MAX(id) FROM calendar_events WHERE user_id = ?)', [userId], v),
  ]);
  const id = results[0].meta.last_row_id;
  announce(await audienceOf(id));
  return getEvent(userId, id);
}

export async function updateEvent(userId, id, input) {
  const v = cleanEvent(input);
  await checkShares(userId, v);
  const before = await audienceOf(id);
  const [[own]] = await pool.query('SELECT id FROM calendar_events WHERE id = ? AND user_id = ?', [id, userId]);
  if (!own) throw notFound(); // 없거나 남의 일정
  await batch([
    [
      'UPDATE calendar_events SET title = ?, start_date = ?, end_date = ?, all_day = ?, start_time = ?, end_time = ?, color = ?, memo = ?, visibility = ? WHERE id = ? AND user_id = ?',
      [...COLUMNS(v), id, userId],
    ],
    ...shareSteps('?', [id], v),
  ]);
  announce(before, await audienceOf(id));
  return getEvent(userId, id);
}

export async function deleteEvent(userId, id) {
  const before = await audienceOf(id);
  const [r] = await pool.query('DELETE FROM calendar_events WHERE id = ? AND user_id = ?', [id, userId]);
  if (r.affectedRows === 0) throw notFound();
  announce(before);
  return true;
}
