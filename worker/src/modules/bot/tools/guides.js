import { registerTool } from './registry.js';
import { apiAs, apiRawAs, ToolError } from '../internal.js';
import { topicGuide, folderGuide } from '../guides.js';
import { checkApi, assertBody } from '../apiPolicy.js';
import { findFile, assertCanCreate } from '../../drive/drive.service.js';
import { isGoogleStored } from '../../drive/googleKinds.js';
import { folderLabel, fileLabel } from './helpers.js';

// ── 지침서 + API 직접 쓰기 (설계: "AI봇-지침서-설계", 2026-12-14) ──
// read_guide: 기능별 지침(봇 지침/<주제>.md) 또는 세부 폴더 지침(3차) 하나 읽기 — 글은 AI 에게만
// api_get: 보기 (허용 목록 안, 바로 실행) / api_call: 바꾸기 (허용 목록 안, 확인 카드 → 실행)
// save_md: md 파일 새로 만들기 · 고치기 (확인 카드). 1차 · 2차 지침서도 이걸로 — 권한(owner · 팀장)은 드라이브 서버가 확인

registerTool({
  name: 'read_guide',
  description:
    '지침 읽기. topic: 기능별 지침 이름(지시의 "기능별 지침" 목록 중 하나, 예: 결재) — 그 기능 API 를 쓰기 전에 먼저 읽으세요. folderId: 그 폴더에서 일할 때 그 폴더의 지침(있으면). 읽은 내용은 사용자에게 그대로 보여 주지 마세요.',
  params: {
    topic: { type: 'string', description: '기능별 지침 이름 (예: 결재, 공문, 회의실)' },
    folderId: { type: 'integer', description: '세부 폴더 id (그 폴더 지침)' },
  },
  async run({ user }, { topic, folderId }) {
    if (topic) {
      const text = await topicGuide(topic);
      if (!text) throw new ToolError(`"${topic}" 지침이 없어요. 지시에 적힌 기능별 지침 이름 중에서 고르세요.`);
      return { data: { topic, guide: text } };
    }
    if (folderId) {
      const g = await folderGuide(user, folderId);
      return { data: g ? { folder: g.folder, guide: g.text } : { guide: null, note: '이 폴더에는 따로 지침이 없어요.' } };
    }
    throw new ToolError('topic 이나 folderId 중 하나를 주세요.');
  },
});

registerTool({
  name: 'api_get',
  description: '앱 API 로 보기 (GET). 먼저 read_guide 로 그 기능 지침을 읽고 지침에 적힌 주소만 쓰세요. 예: /api/approvals?box=todo',
  params: { path: { type: 'string', description: '/api/… 주소 (쿼리 포함)' } },
  required: ['path'],
  async run({ user }, { path }) {
    const { url } = await checkApi('GET', path);
    return { data: await apiAs(user, 'GET', url) };
  },
});

const pretty = (body) =>
  Object.entries(body ?? {})
    .slice(0, 12)
    .map(([k, v]) => `${k}: ${typeof v === 'string' ? v.slice(0, 120) : JSON.stringify(v).slice(0, 120)}`);

registerTool({
  name: 'api_call',
  description:
    '앱 API 로 바꾸기 (POST · PUT · PATCH · DELETE). 먼저 read_guide 로 그 기능 지침을 읽고 지침에 적힌 주소 · 값만 쓰세요. summary 에 사람이 읽을 한 줄 설명 (예: "이서연 연차 신청 승인").',
  params: {
    method: { type: 'string', description: 'POST · PUT · PATCH · DELETE' },
    path: { type: 'string', description: '/api/… 주소' },
    body: { type: 'object', description: '보낼 값 (JSON). 없으면 생략' },
    summary: { type: 'string', description: '무엇을 하는지 한 줄' },
  },
  required: ['method', 'path', 'summary'],
  write: true,
  async confirm(_ctx, { method, path, body, summary }) {
    const { method: m, path: p, url } = await checkApi(method, path); // 막힌 주소면 확인 카드도 안 띄움
    assertBody(m, p, body); // 꼭 필요한 값이 빠졌으면 카드 대신 AI 에게 되돌림
    return { title: summary, lines: [`${m} /api${url}`, ...pretty(body)] };
  },
  async run({ user }, { method, path, body }) {
    const { method: m, url } = await checkApi(method, path); // 실행 직전에 다시
    const data = await apiAs(user, m, url, body && Object.keys(body).length ? body : undefined);
    return { text: '처리했어요.', data };
  },
});

const MD_MAX = 200_000;
const bytes = (s) => new TextEncoder().encode(s).length;

registerTool({
  name: 'save_md',
  description:
    '드라이브에 md 문서 저장. 새로 만들기: folderId + name(…md) + text. 있는 md 고치기: fileId + text(전체 내용). 지침서(_지침서.md)는 권한 있는 사람만 (서버가 확인).',
  params: {
    folderId: { type: 'integer', description: '새로 만들 폴더 id' },
    name: { type: 'string', description: '새 파일 이름 (.md)' },
    fileId: { type: 'integer', description: '고칠 md 파일 id' },
    text: { type: 'string', description: '파일 전체 내용 (마크다운)' },
    summary: { type: 'string', description: '무엇을 하는지 한 줄' },
  },
  required: ['text', 'summary'],
  write: true,
  async confirm({ user }, { folderId, name, fileId, text, summary }) {
    // 권한 먼저 (못 할 일이면 확인 카드도 안 띄움): 고치기 = 그 파일 편집 권한 · 새로 = 그 폴더에 그 이름으로 올릴 권한
    if (fileId) await findFile(user, fileId, 'edit');
    else if (folderId && name) await assertCanCreate(user, folderId, /\.md$/i.test(name) ? name : `${name}.md`);
    const where = fileId ? `고칠 파일: ${await fileLabel(user, fileId)}` : `새 파일: ${await folderLabel(user, folderId)} / ${name}`;
    const preview = String(text).split('\n').slice(0, 6).map((l) => `  ${l.slice(0, 80)}`);
    return { title: summary, lines: [where, `${String(text).length}자`, ...preview] };
  },
  async run({ user }, { folderId, name, fileId, text }) {
    const body = String(text ?? '');
    if (!body.trim()) throw new ToolError('저장할 내용이 없어요.');
    if (body.length > MD_MAX) throw new ToolError('너무 길어요. 20만 자까지예요.');
    const headers = { 'Content-Type': 'text/markdown; charset=utf-8', 'Content-Length': String(bytes(body)) };
    if (fileId) {
      const file = await findFile(user, fileId, 'edit'); // 권한 (2차 지침서면 팀장만)
      if (isGoogleStored(file.storedName)) throw new ToolError('구글 문서 파일은 봇이 다룰 수 없어요.', 403);
      if (!/\.md$/i.test(file.name)) throw new ToolError('md 파일만 고칠 수 있어요.');
      await apiRawAs(user, 'PUT', `/drive/files/${fileId}/content`, body, { ...headers, 'X-Base-Version': file.version });
      return { text: `${file.name} 을(를) 저장했어요.` };
    }
    if (!folderId || !name) throw new ToolError('새 파일은 폴더와 이름이 필요해요.');
    const fileName = /\.md$/i.test(name) ? name : `${name}.md`;
    const r = await apiRawAs(user, 'POST', `/drive/folders/${folderId}/files`, body, { ...headers, 'X-File-Name': encodeURIComponent(fileName) });
    const made = r.files?.[0];
    if (made?.id) await apiAs(user, 'PUT', `/bot/index/${made.id}`, { version: made.version, text: body }).catch(() => {}); // 봇 허용 폴더면 바로 검색되게
    return { text: `${made?.name ?? fileName} 을(를) 만들었어요.` };
  },
});
