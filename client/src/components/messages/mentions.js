// 멘션 (2026-12-21 홈 개편 2차): 채팅 글 속 "@이름" 찾기
//   - 이름에 띄어쓰기가 있어도 되고, "@김테스트님"처럼 뒤에 글자가 붙어도 된다 → 그 자리에서 가장 긴 이름을 고른다
//     (예: "김테" 와 "김테스트" 가 둘 다 있으면 "@김테스트" 는 김테스트)
//   - 서버에는 이름이 아니라 사용자 id 를 보낸다 (이름이 바뀌어도, 같은 이름이 있어도 사람을 정확히)

// text 의 i 번째 '@' 뒤에 오는 가장 긴 이름. 없으면 null
function longestAt(text, i, names) {
  let best = null;
  for (const n of names) if (n && text.startsWith(n, i + 1) && (!best || n.length > best.length)) best = n;
  return best;
}
// '@' 는 글 맨 앞이나 띄어쓰기 · 줄바꿈 · 괄호 뒤에서만 멘션 (메일 주소 a@b 는 아님)
const canStart = (text, i) => i === 0 || /[\s([{"'“‘]/.test(text[i - 1]);

// 글에서 부른 사람 id 목록 (people: [{ id, nickname }])
export function findMentions(text, people) {
  const names = people.map((p) => p.nickname);
  const ids = new Set();
  for (let i = text.indexOf('@'); i !== -1; i = text.indexOf('@', i + 1)) {
    if (!canStart(text, i)) continue;
    const name = longestAt(text, i, names);
    if (name) for (const p of people) if (p.nickname === name) ids.add(p.id);
  }
  return [...ids];
}

// 화면에 그리기: [{ text, mention }] 조각으로 (names: 그 메시지에서 부른 사람 이름들)
export function splitMentions(text, names) {
  if (!names.length || !text.includes('@')) return [{ text, mention: false }];
  const out = [];
  let from = 0;
  for (let i = text.indexOf('@'); i !== -1; i = text.indexOf('@', i + 1)) {
    if (!canStart(text, i)) continue;
    const name = longestAt(text, i, names);
    if (!name) continue;
    if (i > from) out.push({ text: text.slice(from, i), mention: false });
    out.push({ text: `@${name}`, mention: true });
    from = i + 1 + name.length;
    i = from - 1;
  }
  if (from < text.length) out.push({ text: text.slice(from), mention: false });
  return out;
}

// 입력칸: 커서 바로 앞이 "@글자" 이면 { start, query } (start = '@' 자리). 이름 고르는 목록을 띄울 때
export function mentionQuery(text, caret) {
  const before = text.slice(0, caret);
  const at = before.lastIndexOf('@');
  if (at === -1 || !canStart(text, at)) return null;
  const query = before.slice(at + 1);
  if (/[\n@]/.test(query) || query.length > 20) return null;
  return { start: at, query };
}
