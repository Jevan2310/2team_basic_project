import { aiEnabled, complete } from '../bot/llm.js';
import { BudgetError } from '../bot/budget.js';
import { createLimiter } from '../../lib/rateLimit.js';
import { isDate } from '../calendar/calendar.rules.js';
import { LIMITS } from './documents.rules.js';

// 첨부(공문 PDF·문서)에서 뽑은 글 → 등록 칸 채우기 { title, org, orgRef, docDate, dueDate, summary }
// 글자 뽑기는 브라우저가 (bot/extractText.js — 서버는 PDF 해석을 못 함), 여기서는 글만 받음
// 1) 규칙으로: 한국 공문 서식 ("제목", "시행 ○○과-123 (2026. 12. 3.)", 마지막 줄 "○○시장", "~까지 회신") — AI 없이도 됨
// 2) AI 가 켜져 있으면 다듬기 (10분에 10번, 하루 AI 한도 안에서). 사람이 확인하고 등록
const limiter = createLimiter({ windowMs: 10 * 60_000, max: 10 });
const MAX_TEXT = 12_000;
const pad = (n) => String(n).padStart(2, '0');

// "2026. 12. 3." · "2026-12-03" · "2026년 12월 3일" → 'YYYY-MM-DD'
const DATE_RE = /(20\d{2})\s*[.\-/년]\s*(\d{1,2})\s*[.\-/월]\s*(\d{1,2})\s*[.일]?/g;
function dates(text) {
  const out = [];
  for (const m of text.matchAll(DATE_RE)) {
    const key = `${m[1]}-${pad(m[2])}-${pad(m[3])}`;
    if (isDate(key)) out.push({ key, at: m.index, end: m.index + m[0].length });
  }
  return out;
}

const SIGNER_RE = /(시장|군수|구청장|도지사|청장|장관|원장|이사장|총장|본부장|대표이사|대표|회장|센터장|사장)\s*$/;

export function parseByRules(raw) {
  const text = String(raw ?? '').replace(/\r\n?/g, '\n').slice(0, MAX_TEXT);
  const lines = text.split('\n').map((l) => l.trim()).filter(Boolean);
  const pick = (re) => {
    for (const l of lines) {
      const m = l.match(re);
      if (m) return m[1].trim();
    }
    return '';
  };
  const title = pick(/^제\s*목\s*[:：]?\s*(.+)$/);
  // 보낸 곳: 끝부분의 발신 명의 ("새솔시장" → "새솔시"), 없으면 첫 줄
  let org = '';
  for (const l of [...lines].reverse().slice(0, 15)) {
    if (SIGNER_RE.test(l) && l.length <= 30 && !/^(수\s*신|제\s*목|참\s*조)/.test(l)) {
      org = l.replace(/\s*(시장|군수|구청장|도지사)$/, (m, t) => ({ 시장: '시', 군수: '군', 구청장: '구', 도지사: '도' })[t]).replace(/\s*(청장|장관|원장|이사장|총장|본부장|대표이사|대표|회장|센터장|사장)$/, '').trim();
      break;
    }
  }
  if (!org) org = lines.find((l) => !/^(수\s*신|제\s*목|참\s*조|경\s*유)/.test(l) && l.length <= 30) ?? '';
  // 상대 문서번호: "시행 정보통신과-1234 (2026. 12. 3.)" 또는 "문서번호: …"
  const orgRef = pick(/^(?:시행|문서\s*번호)\s*[:：]?\s*([^\s(]+-\s*\d+)/).replace(/\s+/g, '');
  const all = dates(text);
  const sentLine = lines.find((l) => /^시행/.test(l));
  const docDate = (sentLine && dates(sentLine)[0]?.key) || all[0]?.key || '';
  // 회신 기한: "까지" · "기한" 가까이에 있는 날짜
  let dueDate = '';
  for (const d of all) {
    const near = text.slice(Math.max(0, d.at - 15), d.end + 12);
    if (/까지|기한|마감|회신/.test(near) && d.key >= (docDate || d.key)) {
      dueDate = d.key;
      break;
    }
  }
  // 요약 대신 본문: 제목 다음 줄부터 "끝." 까지 (서식 머리 · 꼬리 빼고)
  const ti = lines.findIndex((l) => /^제\s*목/.test(l));
  const endI = lines.findIndex((l, i) => i > ti && /끝\.?\s*$/.test(l));
  const bodyLines = lines.slice(ti >= 0 ? ti + 1 : 0, endI > ti ? endI + 1 : undefined).filter((l) => !/^(수\s*신|참\s*조|경\s*유)/.test(l));
  const summary = bodyLines.join('\n').slice(0, 1500);
  return { title: title.slice(0, LIMITS.title), org: org.slice(0, LIMITS.org), orgRef: orgRef.slice(0, LIMITS.orgRef), docDate, dueDate, summary };
}

const SYSTEM = `당신은 회사의 공문 접수 도우미입니다. 받은 공문(한국어)의 글을 읽고 등록 칸을 채웁니다.
- 반드시 JSON 한 개만: {"title": "", "org": "", "orgRef": "", "docDate": "YYYY-MM-DD", "dueDate": "YYYY-MM-DD 또는 빈칸", "summary": ""}
- title: 공문의 "제목" 그대로. org: 공문을 보낸 기관·회사 이름 (발신 명의에서 직함은 빼고, 예: "새솔시장" → "새솔시").
- orgRef: 보낸 쪽 문서번호 (예: "정보통신과-1234"). docDate: 시행일·공문 날짜. dueDate: 회신·제출 기한이 있으면, 없으면 "".
- summary: 무엇을 요청하는지 2~4줄 개조식 ("- "로 시작). 글에 없는 내용은 지어내지 마세요. 모르면 빈칸.`;

function parseJson(text) {
  const m = String(text ?? '').match(/\{[\s\S]*\}/);
  if (!m) return null;
  try {
    return JSON.parse(m[0]);
  } catch {
    return null;
  }
}

export async function parseDocText(user, raw) {
  const text = String(raw ?? '').slice(0, MAX_TEXT);
  if (text.trim().length < 20) throw Object.assign(new Error('첨부에서 읽을 글이 거의 없어요. 스캔한 그림 PDF 는 읽지 못해요.'), { status: 400 });
  const rules = parseByRules(text);
  if (!aiEnabled()) return { fields: rules, ai: false };
  const key = `doc-parse:${user.id}`;
  if (limiter.blockedFor(key)) return { fields: rules, ai: false, note: 'AI 는 10분에 10번까지라 규칙으로만 채웠어요.' };
  limiter.hit(key);
  try {
    const j = parseJson(await complete({ system: SYSTEM, prompt: text.slice(0, 8000), maxTokens: 700 }));
    if (!j) return { fields: rules, ai: false };
    const str = (v, max) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
    const ai = {
      title: str(j.title, LIMITS.title) || rules.title,
      org: str(j.org, LIMITS.org) || rules.org,
      orgRef: str(j.orgRef, LIMITS.orgRef) || rules.orgRef,
      docDate: isDate(j.docDate) ? j.docDate : rules.docDate,
      dueDate: isDate(j.dueDate) ? j.dueDate : rules.dueDate,
      summary: str(j.summary, 1500) || rules.summary,
    };
    return { fields: ai, ai: true };
  } catch (err) {
    if (!(err instanceof BudgetError)) console.error('[doc parse]', err);
    return { fields: rules, ai: false, note: err instanceof BudgetError ? err.message : 'AI 가 답하지 못해 규칙으로만 채웠어요.' };
  }
}
