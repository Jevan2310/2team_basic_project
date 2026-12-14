import { ToolError } from '../internal.js';

// ── 봇 도구 레지스트리 (DB 없이 코드로) ──
// 새 기능을 봇에 연결하려면 tools/ 에 registerTool({...}) 하나를 추가하고 tools/index.js 에 import 한 줄.
// AI 에게 주는 도구 목록·확인 카드·실행은 모두 여기 정의로 자동으로 된다.
//
// registerTool({
//   name: 'search_files',                 영어 소문자_밑줄 (AI 가 부르는 이름)
//   description: '…',                     AI 가 언제 쓸지 고르는 설명 (한국어 OK)
//   params: { prop: { type, description, enum? } },  required: ['prop']
//   write: false,                         데이터가 바뀌면 true → 실행 전에 사람에게 확인 카드
//   final: false,                         true 면 이 도구 결과를 그대로 봇 답으로 (요약·문서 답처럼 글을 만드는 도구)
//   confirm: async (ctx, args) => ({ title, lines }),   write 도구의 확인 카드 내용 (없으면 기본 문구)
//   run: async (ctx, args) => ({ data?, text?, files?, sources?, action? }),
// })
// ctx = { user(요청한 사람), room(지금 방), attachments(붙인 파일 이름·크기), attachKey }
// run 은 반드시 요청한 사람 권한으로 (internal.js 의 apiAs / socketAs 또는 user 를 받는 기존 서비스 함수)

const tools = new Map();

export function registerTool(def) {
  if (!/^[a-z][a-z0-9_]{1,40}$/.test(def.name) || typeof def.run !== 'function' || !def.description) throw new Error(`도구 정의가 잘못됐어요: ${def.name}`);
  if (tools.has(def.name)) throw new Error(`같은 이름의 도구가 있어요: ${def.name}`);
  tools.set(def.name, { params: {}, required: [], write: false, final: false, ...def });
}

// 쓰지 않는 도구 (2026-12-14 결정): 구글 드라이브 · 캘린더 연동, 폴더 권한 바꾸기 → 봇은 못 함 (사람이 화면에서 직접)
const DISABLED = new Set([
  'set_folder_permissions',
  'create_google_file', 'convert_to_google', 'add_google_share', 'update_google_share', 'list_google_shares', 'set_google_link', 'google_status', 'add_google_event',
]);
export const getTool = (name) => (DISABLED.has(name) ? null : (tools.get(name) ?? null));
export const allTools = () => [...tools.values()].filter((t) => !DISABLED.has(t.name));

// AI 에게 줄 모양
export const specsOf = (list) =>
  list.map((t) => ({
    name: t.name,
    description: t.write ? `${t.description} (실행 전에 사용자 확인을 받아요)` : t.description,
    parameters: { type: 'object', properties: t.params, required: t.required },
  }));

// AI 가 보낸 값 검사·정리 (모르는 칸은 버림). 빠진 필수 값은 ToolError → AI 가 사용자에게 되물음
export function checkArgs(tool, raw) {
  const args = {};
  const input = raw && typeof raw === 'object' ? raw : {};
  for (const [key, spec] of Object.entries(tool.params)) {
    let v = input[key];
    if (v === undefined || v === '') continue;
    if (v === null) {
      if (spec.nullable) args[key] = null;
      continue;
    }
    if (spec.type === 'integer') {
      v = Number(v);
      if (!Number.isInteger(v)) throw new ToolError(`${key} 값은 정수여야 해요.`);
    } else if (spec.type === 'number') {
      v = Number(v);
      if (!Number.isFinite(v)) throw new ToolError(`${key} 값은 숫자여야 해요.`);
    } else if (spec.type === 'string') {
      v = String(v).trim();
      if (spec.enum && !spec.enum.includes(v)) throw new ToolError(`${key} 값은 ${spec.enum.join(', ')} 중 하나예요.`);
    } else if (spec.type === 'boolean') {
      v = v === true || v === 'true';
    } else if (spec.type === 'array' && !Array.isArray(v)) {
      throw new ToolError(`${key} 값은 목록이어야 해요.`);
    } else if (spec.type === 'object') {
      if (typeof v === 'string') {
        try {
          v = JSON.parse(v);
        } catch {
          throw new ToolError(`${key} 값은 JSON 객체여야 해요.`);
        }
      }
      if (!v || typeof v !== 'object' || Array.isArray(v)) throw new ToolError(`${key} 값은 JSON 객체여야 해요.`);
    }
    args[key] = v;
  }
  const missing = tool.required.filter((k) => args[k] === undefined);
  if (missing.length) throw new ToolError(`필요한 값이 빠졌어요: ${missing.join(', ')}. 사용자에게 물어보세요.`);
  return args;
}
