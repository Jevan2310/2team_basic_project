// 비밀번호 규칙 — 화면(client)과 서버(worker)가 이 파일 하나를 같이 쓴다 (2026-12-15)
//   · 화면: 입력하는 동안 규칙마다 맞았는지 + 지금 몇 자인지 표시 (checkPasswordRules)
//   · 서버: 회원가입 · 비밀번호 변경에서 다시 검사 (passwordError)
// 새 비밀번호를 "정할 때"만 쓴다. 로그인은 이 규칙을 보지 않으므로 예전 규칙으로 만든 비밀번호도 그대로 로그인된다.
// 이 파일은 브라우저 · Workers 양쪽에서 돌아야 해서 다른 파일을 import 하지 않는다.
//
// 규칙 (2026-12-15 팀 결정):
//   1. 8~20자 이내
//   2. 영문 대/소문자, 숫자, 특수문자 중 2가지 이상 조합 (영문은 대 · 소문자를 합쳐 한 가지. 한글은 특수문자로 셈)
//   3. 공백(띄어쓰기) 사용 불가
//   4. 아이디 및 3자 이상 연속 · 반복되는 문자/숫자 사용 불가 (예: abc, 123, aaa — 거꾸로 cba, 321 도 연속으로 봄)

export const PASSWORD_MIN = 8;
export const PASSWORD_MAX = 20;
const RUN = 3; // 연속 · 반복으로 보는 글자 수

const LETTER = /[A-Za-z]/;
const DIGIT = /[0-9]/;
// 특수문자 = 영문 · 숫자 · 공백이 아닌 글자. 한글도 여기에 든다
const SPECIAL = /[^A-Za-z0-9\s]/u;
const SPACE = /\s/u;

// 글자 수는 코드포인트로 센다 (이모지 같은 글자를 2로 세지 않게)
export const passwordLength = (pw) => [...(typeof pw === 'string' ? pw : '')].length;

// 3자 이상 같은 글자 반복 (aaa, 111, !!!) — 대소문자 무시
function hasRepeat(chars) {
  for (let i = 0; i + RUN <= chars.length; i += 1) {
    if (chars.slice(i, i + RUN).every((ch) => ch === chars[i])) return true;
  }
  return false;
}

// 3자 이상 연속 영문 · 숫자 (abc, xyz, 123, 789, 거꾸로 cba, 321) — 대소문자 무시. 영문과 숫자를 섞은 줄(9ab 등)은 아님
function hasSequence(chars) {
  const kindOf = (ch) => (/[a-z]/.test(ch) ? 'a' : /[0-9]/.test(ch) ? '0' : null);
  for (let i = 0; i + RUN <= chars.length; i += 1) {
    const run = chars.slice(i, i + RUN);
    const kind = kindOf(run[0]);
    if (!kind || !run.every((ch) => kindOf(ch) === kind)) continue;
    const codes = run.map((ch) => ch.charCodeAt(0));
    const steps = codes.slice(1).map((c, k) => c - codes[k]);
    if (steps.every((s) => s === 1) || steps.every((s) => s === -1)) return true;
  }
  return false;
}

// 규칙마다 { id, label(화면에 늘 보이는 설명), message(어긋났을 때 안내), ok }. 길이 규칙에는 count(지금 글자 수)도
// ctx.username: 아이디 (회원가입 화면에선 입력 중인 값, 서버에선 그 사람 아이디). 비어 있으면 아이디 검사는 통과로 본다
export function checkPasswordRules(password, ctx = {}) {
  const pw = typeof password === 'string' ? password : '';
  const len = passwordLength(pw);
  const kinds = [LETTER, DIGIT, SPECIAL].filter((re) => re.test(pw)).length;
  const username = String(ctx.username ?? '').trim().toLowerCase();
  const chars = [...pw.toLowerCase()];
  const hasUsername = username !== '' && pw.toLowerCase().includes(username);
  const repeat = hasRepeat(chars);
  const sequence = hasSequence(chars);
  return [
    {
      id: 'length',
      label: `${PASSWORD_MIN}~${PASSWORD_MAX}자 이내`,
      count: len,
      message: len < PASSWORD_MIN ? `비밀번호는 ${PASSWORD_MIN}자 이상이에요.` : `비밀번호는 ${PASSWORD_MAX}자 이하예요.`,
      ok: len >= PASSWORD_MIN && len <= PASSWORD_MAX,
    },
    {
      id: 'kinds',
      label: '영문 대/소문자, 숫자, 특수문자 중 2가지 이상 조합',
      message: '영문 대/소문자, 숫자, 특수문자 중 2가지 이상을 섞어 주세요.',
      ok: kinds >= 2,
    },
    {
      id: 'space',
      label: '공백(띄어쓰기) 사용 불가',
      message: '비밀번호에 공백(띄어쓰기)은 쓸 수 없어요.',
      ok: pw !== '' && !SPACE.test(pw),
    },
    {
      id: 'pattern',
      label: '아이디 및 3자 이상 연속·반복되는 문자/숫자 사용 불가 (예: abc, 123, aaa)',
      // 한 줄 규칙이지만 안내는 어긋난 부분을 콕 집어서
      message: hasUsername
        ? '비밀번호에 아이디를 넣을 수 없어요.'
        : repeat
          ? '같은 문자/숫자를 3번 이상 반복할 수 없어요. (예: aaa, 111)'
          : '3자 이상 연속되는 문자/숫자는 쓸 수 없어요. (예: abc, 123)',
      ok: pw !== '' && !hasUsername && !repeat && !sequence,
    },
  ];
}

// 어긋난 첫 규칙의 안내 글, 다 맞으면 null
export function passwordError(password, ctx = {}) {
  if (typeof password !== 'string' || password === '') return '비밀번호를 넣어 주세요.';
  const failed = checkPasswordRules(password, ctx).find((r) => !r.ok);
  return failed ? failed.message : null;
}
