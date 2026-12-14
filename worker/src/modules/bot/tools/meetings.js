import { registerTool } from './registry.js';
import { ToolError } from '../internal.js';
import { freeRooms, freeTimes, listMine } from '../../meetings/meetings.service.js';
import { nowKst, addDays } from '../../meetings/meetings.rules.js';

// 회의실 도구 (보기). 예약 · 고치기 · 취소는 read_guide('회의실') 지침대로 api_call (2026-12-14 봇 지침서)
const DATE = (what) => ({ type: 'string', description: `${what} (YYYY-MM-DD)` });
const roomText = (r) => `${r.name}${r.location ? ` (${r.location})` : ''} · ${r.capacity}명${r.equipment ? ` · ${r.equipment}` : ''}`;
const HM = /^([01]\d|2[0-3]):[0-5]\d$/;

registerTool({
  name: 'find_free_rooms',
  description:
    '빈 회의실 찾기 (08:00~20:00). start·end 를 주면 그 시간에 통째로 빈 회의실, 안 주면 그날 회의실마다 빈 시간대. "내일 2시 빈 회의실?", "금요일 회의실 언제 비어?" 같은 질문에. 예약해 달라고 하면 read_guide("회의실") 를 읽고 api_call 로 예약.',
  params: {
    date: DATE('날짜'),
    start: { type: 'string', description: '시작 시각 HH:MM (선택)' },
    end: { type: 'string', description: '끝 시각 HH:MM (선택, start 만 주면 1시간)' },
    people: { type: 'integer', description: '참석 인원 (선택, 이 인원 이상 들어가는 회의실만)' },
  },
  required: ['date'],
  async run({ user }, { date, start, end, people }) {
    if (start) {
      if (!HM.test(start) || (end && !HM.test(end))) throw new ToolError('시각은 HH:MM 으로 주세요.');
      const finish = end ?? `${String(Math.min(Number(start.slice(0, 2)) + 1, 23)).padStart(2, '0')}:${start.slice(3)}`;
      const rooms = await freeRooms(user, { date, start, end: finish, people });
      return { data: { date, time: `${start}~${finish}`, freeRooms: rooms.map(roomText), howToBook: '예약해 달라고 하면 read_guide("회의실") → api_call POST /api/meetings' } };
    }
    const list = await freeTimes(user, date);
    return {
      data: {
        date,
        rooms: list.filter((x) => !people || x.room.capacity >= people).map((x) => ({ room: roomText(x.room), free: x.free.map(([a, b]) => `${a}~${b}`) })),
        howToBook: '예약해 달라고 하면 read_guide("회의실") → api_call POST /api/meetings',
      },
    };
  },
});

registerTool({
  name: 'list_my_meetings',
  description: '내 회의실 예약과 초대받은 회의 보기 (기본: 오늘부터 2주, 한 번에 62일까지).',
  params: { from: DATE('이 날부터 (선택, 기본 오늘)'), to: DATE('이 날까지 (선택, 기본 2주 뒤)') },
  async run({ user }, { from, to }) {
    const a = from ?? nowKst().date;
    const list = await listMine(user, a, to ?? addDays(a, 14));
    return {
      data: list.slice(0, 40).map((b) => ({
        id: b.id,
        title: b.title,
        when: `${b.date} ${b.start}~${b.end}`,
        room: b.room.name,
        role: b.mine ? '내가 예약' : '초대받음',
        owner: b.owner.nickname,
        attendees: b.attendees.map((p) => p.nickname),
        repeat: Boolean(b.seriesId),
        past: b.past,
      })),
    };
  },
});
