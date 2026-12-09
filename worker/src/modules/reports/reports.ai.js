import { aiEnabled, complete } from '../bot/llm.js';
import { BudgetError } from '../bot/budget.js';
import { createLimiter } from '../../lib/rateLimit.js';
import { activity } from './reports.service.js';
import { listMine } from '../meetings/meetings.service.js';
import { addDays } from '../meetings/meetings.rules.js';
import { DONE_MAX, NEXT_MAX } from './reports.rules.js';

// 봇이 주간보고 초안 쓰기: 그 주 내 활동(회의·일정·결재·공지) + 지난주 "다음 주 할 일" + 지금 적어 둔 글 → { done, next }
// 사람이 읽고 고쳐서 제출 (자동 제출 없음). 한 사람 10분에 5번까지, 하루 AI 사용량 한도 안에서
const limiter = createLimiter({ windowMs: 10 * 60_000, max: 5 });
const unavailable = (message, status = 503) => Object.assign(new Error(message), { status });

const SYSTEM = `당신은 회사 메신저의 주간보고 도우미입니다. 사용자의 이번 주 활동 기록을 보고 주간보고 초안을 씁니다.
- 한국어, 짧은 개조식 문장(명사형 끝맺음: "~ 완료", "~ 진행", "~ 참석"). 한 줄에 하나, 줄 앞에 "- ".
- 기록에 있는 사실만 쓰세요. 없는 성과·숫자·이름을 지어내지 마세요.
- 비슷한 일은 한 줄로 묶고, 중요한 것(결재·주요 회의) 먼저. 각 칸 3~8줄.
- "이미 적어 둔 내용"이 있으면 그 내용을 살리고 빠진 활동만 보태세요.
- "다음 주 할 일"은 지난주 계획 중 이번 주에 끝나지 않은 것, 이번 주 활동에서 이어질 일, 다음 주 일정으로 쓰세요. 근거가 적으면 짧게.
- 반드시 JSON 한 개만 답하세요: {"done": "...", "next": "..."} (줄바꿈은 \\n)`;

const lines = (title, list) => (list.length ? `[${title}]\n${list.join('\n')}` : '');

function promptOf(a, current, nextWeekMeetings) {
  return [
    `주간: ${a.week} (월) ~ 그 주 일요일`,
    lines('회의 (회의실 예약)', a.meetings.map((m) => `${m.date} ${m.start}~${m.end} ${m.title} (${m.room}, ${m.role})`)),
    lines('캘린더 일정', a.events.map((e) => `${e.date} ${e.time} ${e.title}`)),
    lines('결재', a.approvals.map((x) => `${x.date} ${x.action}: ${x.title}`)),
    lines('쓴 공지', a.notices.map((n) => `${n.date} ${n.title}`)),
    lines('다음 주 잡힌 회의', nextWeekMeetings.map((m) => `${m.date} ${m.start} ${m.title}`)),
    a.lastNext ? `[지난주에 적은 "다음 주 할 일"]\n${a.lastNext}` : '',
    current.done || current.next ? `[이미 적어 둔 내용]\n한 일:\n${current.done || '(없음)'}\n다음 주 할 일:\n${current.next || '(없음)'}` : '',
  ]
    .filter(Boolean)
    .join('\n\n');
}

function parse(text) {
  const raw = String(text ?? '');
  const m = raw.match(/\{[\s\S]*\}/);
  if (m) {
    try {
      const j = JSON.parse(m[0]);
      if (typeof j.done === 'string' || typeof j.next === 'string') return { done: String(j.done ?? ''), next: String(j.next ?? '') };
    } catch {
      // 아래에서 글로 나눠 봄
    }
  }
  // 끝이 잘린 JSON: "done": "…" 칸만이라도 꺼냄
  const field = (name) => {
    const f = raw.match(new RegExp(`"${name}"\\s*:\\s*"((?:[^"\\\\]|\\\\.)*)`));
    if (!f) return null;
    try {
      return JSON.parse(`"${f[1].replace(/\\$/, '')}"`);
    } catch {
      return f[1];
    }
  };
  if (field('done') !== null) return { done: field('done'), next: field('next') ?? '' };
  const [a, b] = raw.split(/다음\s*주\s*할\s*일\s*[:：]?/);
  return { done: a.replace(/^[\s\S]*?한\s*일\s*[:：]?/, '').trim(), next: (b ?? '').trim() };
}

export async function aiDraft(user, week, current = {}) {
  if (!aiEnabled()) throw unavailable('AI 봇이 꺼져 있어서 초안을 쓸 수 없어요. "활동 불러오기"로 직접 넣어 주세요.');
  const key = `report-ai:${user.id}`;
  const wait = limiter.blockedFor(key);
  if (wait) throw unavailable(`초안은 10분에 5번까지예요. ${Math.ceil(wait / 60)}분 뒤에 다시 해 주세요.`, 429);
  limiter.hit(key);
  const a = await activity(user, week);
  const nextWeek = await listMine(user, addDays(a.week, 7), addDays(a.week, 13));
  const empty = !a.meetings.length && !a.events.length && !a.approvals.length && !a.notices.length && !a.lastNext && !current.done && !current.next;
  if (empty) throw unavailable('이번 주 활동 기록이 없어서 초안을 쓸 수 없어요. 한두 줄 적은 뒤 다시 눌러 주세요.', 400);
  let text;
  try {
    text = await complete({ system: SYSTEM, prompt: promptOf(a, { done: String(current.done ?? '').slice(0, DONE_MAX), next: String(current.next ?? '').slice(0, NEXT_MAX) }, nextWeek), maxTokens: 1200 });
  } catch (err) {
    if (err instanceof BudgetError) throw unavailable(err.message, 429);
    console.error('[report ai]', err);
    throw unavailable('초안을 만들지 못했어요. 잠시 후 다시 해 주세요.');
  }
  const out = parse(text);
  return { done: out.done.slice(0, DONE_MAX).trim(), next: out.next.slice(0, NEXT_MAX).trim() };
}
