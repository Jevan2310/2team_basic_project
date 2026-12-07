import { registerTool } from './registry.js';
import { apiAs, ToolError } from '../internal.js';
import { FILE_KINDS } from '../../drive/fileKinds.js';
import { fileLabel, folderLabel, userLabel, fileBrief, kindTarget } from './helpers.js';

// 공유 드라이브 도구. 모두 기존 /api/drive API 를 요청한 사람으로 부른다 (권한·기록·실시간 알림 그대로)
const KIND = { type: 'string', enum: ['file', 'folder'], description: 'file(파일) 또는 folder(폴더)' };
const DATE = (what) => ({ type: 'string', description: `${what} (YYYY-MM-DD, 한국 시간)` });

// ── 보기 (확인 없이) ──
registerTool({
  name: 'search_files',
  description: '드라이브에서 내가 볼 수 있는 파일을 이름·날짜(바뀐 날)·폴더(하위 포함)·종류로 찾아요. 파일 내용 검색은 아니에요. "지난주 올린 회의록 찾아줘" 등.',
  params: {
    q: { type: 'string', description: '파일 이름에 들어간 글자 (선택)' },
    from: DATE('이 날부터'),
    to: DATE('이 날까지'),
    folderId: { type: 'integer', description: '이 폴더 안에서만 (선택, list_folders 로 id 확인)' },
    kind: { type: 'string', enum: FILE_KINDS, description: '종류: doc 문서(워드·한글), sheet 표, slides 발표, pdf, image, video, audio, archive 압축, code, text' },
  },
  async run({ user }, args) {
    const qs = new URLSearchParams(Object.entries({ ...args, limit: 10 }).filter(([, v]) => v !== undefined).map(([k, v]) => [k, String(v)]));
    const { files, total } = await apiAs(user, 'GET', `/drive/search?${qs}`);
    return { data: { total, files: files.map(fileBrief) }, files: files.map((f) => f.id) };
  },
});

registerTool({
  name: 'list_folders',
  description: '내가 볼 수 있는 드라이브 폴더 전체 목록(id·이름·위 폴더·내 권한 view/edit/manage). 폴더 id 를 찾을 때 먼저 써요.',
  async run({ user }) {
    const { folders, canCreateRoot } = await apiAs(user, 'GET', '/drive/tree');
    return { data: { canCreateRoot, folders: folders.map((f) => ({ id: f.id, name: f.name, parentId: f.parentId, level: f.level })) } };
  },
});

registerTool({
  name: 'folder_contents',
  description: '폴더 안의 하위 폴더와 파일 목록. folderId 를 비우면 맨 위.',
  params: { folderId: { type: 'integer', description: '폴더 id (비우면 맨 위)' } },
  async run({ user }, { folderId }) {
    const r = await apiAs(user, 'GET', `/drive/folders/${folderId ?? 'root'}/contents`);
    return {
      data: { path: r.path, myLevel: r.myLevel, folders: r.folders.map((f) => ({ id: f.id, name: f.name })), files: r.files.map(fileBrief) },
      files: r.files.slice(0, 10).map((f) => f.id),
    };
  },
});

registerTool({
  name: 'open_file',
  description: '파일 하나를 카드로 보여 줘요 (사용자가 눌러서 열거나 내려받음). "그 파일 열어줘/불러와줘".',
  params: { fileId: { type: 'integer', description: '파일 id' } },
  required: ['fileId'],
  async run({ user }, { fileId }) {
    const { file } = await apiAs(user, 'GET', `/drive/files/${fileId}`);
    return { data: file, files: [file.id] };
  },
});

registerTool({
  name: 'list_trash',
  description: '드라이브 휴지통 목록 (내가 편집 권한이 있는 곳에서 지운 것).',
  async run({ user }) {
    const r = await apiAs(user, 'GET', '/drive/trash');
    return { data: r };
  },
});

registerTool({
  name: 'get_folder_permissions',
  description: '폴더 권한 보기 (관리 권한 필요): 상속 여부, 봇 허용, 권한 목록.',
  params: { folderId: { type: 'integer', description: '폴더 id' } },
  required: ['folderId'],
  async run({ user }, { folderId }) {
    return { data: await apiAs(user, 'GET', `/drive/folders/${folderId}/permissions`) };
  },
});

registerTool({
  name: 'list_google_shares',
  description: '구글 문서 파일의 공유 목록 (만든 사람만). 공유 id(permissionId) 확인용.',
  params: { fileId: { type: 'integer', description: '파일 id' } },
  required: ['fileId'],
  async run({ user }, { fileId }) {
    return { data: await apiAs(user, 'GET', `/drive/files/${fileId}/google/shares`) };
  },
});

// ── 바꾸기 (확인 카드 → 실행) ──
registerTool({
  name: 'save_attached_files',
  description: '사용자가 이번 메시지에 붙인 파일을 드라이브 폴더에 저장해요 (그 폴더에 편집 권한 필요, 파일 하나 50MB까지). "드라이브에 저장해줘".',
  params: { folderId: { type: 'integer', description: '저장할 폴더 id (list_folders 에서 level 이 edit·manage 인 폴더)' } },
  required: ['folderId'],
  write: true,
  async confirm({ user, attachments }, { folderId }) {
    if (!attachments?.length) throw new ToolError('붙인 파일이 없어요. 사용자에게 파일을 붙여 달라고 하세요.');
    const r = await apiAs(user, 'GET', `/drive/folders/${folderId}/contents`);
    if (!r.canCreateHere) throw new ToolError('그 폴더에는 올릴 권한이 없어요. 편집 권한이 있는 폴더를 고르세요.');
    return { title: '드라이브에 저장', lines: [`폴더: ${r.path.map((p) => p.name).join('/')}`, ...attachments.map((a) => `· ${a.name}`)] };
  },
  async run({ user, attachKey, attachments }, { folderId }) {
    const r = await apiAs(user, 'GET', `/drive/folders/${folderId}/contents`); // 확인하는 사이 권한이 바뀌었을 수 있어서 다시
    if (!r.canCreateHere) throw new ToolError('그 폴더에 올릴 권한이 없어요.');
    if (!attachKey || !attachments?.length) throw new ToolError('붙인 파일 정보가 없어요. 파일을 다시 붙여 주세요.');
    // 파일 내용은 서버·AI 를 거치지 않고, 파일을 가진 브라우저가 기존 올리기 API 로 올린다
    return { text: `📁 ${r.path.map((p) => p.name).join('/')} 에 ${attachments.length}개 파일을 올릴게요.`, action: { type: 'upload', folderId, attachKey } };
  },
});

registerTool({
  name: 'create_folder',
  description: '드라이브에 새 폴더 만들기 (위 폴더에 편집 권한, 맨 위는 관리자만).',
  params: { parentId: { type: 'integer', description: '위 폴더 id (비우면 맨 위)', nullable: true }, name: { type: 'string', description: '폴더 이름' } },
  required: ['name'],
  write: true,
  async confirm({ user }, { parentId, name }) {
    return { title: '폴더 만들기', lines: [`위치: ${await folderLabel(user, parentId ?? null)}`, `이름: ${name}`] };
  },
  async run({ user }, { parentId, name }) {
    const { folder } = await apiAs(user, 'POST', '/drive/folders', { parentId: parentId ?? null, name });
    return { text: `📁 "${folder.name}" 폴더를 만들었어요.`, data: folder };
  },
});

registerTool({
  name: 'update_folder',
  description: '폴더 이름 바꾸기·옮기기. 맨 위로 옮기려면 toTop=true.',
  params: {
    folderId: { type: 'integer', description: '폴더 id' },
    name: { type: 'string', description: '새 이름 (선택)' },
    parentId: { type: 'integer', description: '옮길 위 폴더 id (선택)' },
    toTop: { type: 'boolean', description: '맨 위로 옮기기 (관리자만)' },
  },
  required: ['folderId'],
  write: true,
  async confirm({ user }, a) {
    const lines = [`폴더: ${await folderLabel(user, a.folderId)}`];
    if (a.name) lines.push(`새 이름: ${a.name}`);
    if (a.toTop) lines.push('옮길 곳: 맨 위');
    else if (a.parentId) lines.push(`옮길 곳: ${await folderLabel(user, a.parentId)}`);
    if (lines.length === 1) throw new ToolError('바꿀 이름이나 옮길 곳을 사용자에게 물어보세요.');
    return { title: '폴더 바꾸기', lines };
  },
  async run({ user }, a) {
    const body = {};
    if (a.name) body.name = a.name;
    if (a.toTop) body.parentId = null;
    else if (a.parentId) body.parentId = a.parentId;
    const { folder } = await apiAs(user, 'PATCH', `/drive/folders/${a.folderId}`, body);
    return { text: `📁 폴더를 바꿨어요: ${folder.name}`, data: folder };
  },
});

registerTool({
  name: 'update_file',
  description: '파일 이름 바꾸기·다른 폴더로 옮기기.',
  params: { fileId: { type: 'integer', description: '파일 id' }, name: { type: 'string', description: '새 이름 (선택)' }, folderId: { type: 'integer', description: '옮길 폴더 id (선택)' } },
  required: ['fileId'],
  write: true,
  async confirm({ user }, a) {
    const lines = [`파일: ${await fileLabel(user, a.fileId)}`];
    if (a.name) lines.push(`새 이름: ${a.name}`);
    if (a.folderId) lines.push(`옮길 곳: ${await folderLabel(user, a.folderId)}`);
    if (lines.length === 1) throw new ToolError('바꿀 이름이나 옮길 폴더를 사용자에게 물어보세요.');
    return { title: '파일 바꾸기', lines };
  },
  async run({ user }, a) {
    const body = {};
    if (a.name) body.name = a.name;
    if (a.folderId) body.folderId = a.folderId;
    const { file } = await apiAs(user, 'PATCH', `/drive/files/${a.fileId}`, body);
    return { text: `📄 파일을 바꿨어요: ${file.name}`, files: [file.id] };
  },
});

registerTool({
  name: 'trash_item',
  description: '파일이나 폴더를 휴지통으로 (나중에 복원 가능).',
  params: { kind: KIND, id: { type: 'integer', description: '파일·폴더 id' } },
  required: ['kind', 'id'],
  write: true,
  async confirm({ user }, { kind, id }) {
    return { title: '휴지통으로', lines: [kind === 'folder' ? `폴더: ${await folderLabel(user, id)} (안의 파일도 같이)` : `파일: ${await fileLabel(user, id)}`] };
  },
  async run({ user }, { kind, id }) {
    await apiAs(user, 'DELETE', `/drive/${kindTarget(kind)}/${id}`);
    return { text: '🗑 휴지통으로 옮겼어요. 휴지통에서 복원할 수 있어요.' };
  },
});

registerTool({
  name: 'restore_item',
  description: '휴지통의 파일이나 폴더를 원래 자리로 복원.',
  params: { kind: KIND, id: { type: 'integer', description: '파일·폴더 id (list_trash 로 확인)' } },
  required: ['kind', 'id'],
  write: true,
  async confirm(_ctx, { kind, id }) {
    return { title: '복원', lines: [`${kind === 'folder' ? '폴더' : '파일'} #${id} 를 원래 자리로`] };
  },
  async run({ user }, { kind, id }) {
    await apiAs(user, 'POST', `/drive/trash/${kindTarget(kind)}/${id}/restore`);
    return { text: '♻️ 복원했어요.' };
  },
});

registerTool({
  name: 'purge_item',
  description: '휴지통의 파일이나 폴더를 영구 삭제 (관리 권한, 되돌릴 수 없음. 구글 문서는 구글에서도 영구 삭제).',
  params: { kind: KIND, id: { type: 'integer', description: '휴지통에 있는 파일·폴더 id' } },
  required: ['kind', 'id'],
  write: true,
  async confirm(_ctx, { kind, id }) {
    return { title: '⚠️ 영구 삭제 (되돌릴 수 없어요)', lines: [`휴지통의 ${kind === 'folder' ? '폴더(안의 것 전부)' : '파일'} #${id}`] };
  },
  async run({ user }, { kind, id }) {
    await apiAs(user, 'DELETE', `/drive/trash/${kindTarget(kind)}/${id}`);
    return { text: '영구 삭제했어요.' };
  },
});

registerTool({
  name: 'set_folder_permissions',
  description: '폴더 권한을 통째로 바꿔요 (관리 권한). 먼저 get_folder_permissions 로 지금 값을 보고, 바꿀 부분만 고친 전체 목록을 보내세요.',
  params: {
    folderId: { type: 'integer', description: '폴더 id' },
    inherit: { type: 'boolean', description: '위 폴더 권한 이어받기' },
    botEnabled: { type: 'boolean', description: '봇이 이 폴더 문서를 읽어도 되는지' },
    grants: {
      type: 'array',
      description: "권한 목록 전체: [{ type: 'user'|'department'|'all', userId?, department?, level: 'view'|'edit'|'manage' }]",
      items: { type: 'object' },
    },
  },
  required: ['folderId', 'inherit', 'botEnabled', 'grants'],
  write: true,
  async confirm({ user }, a) {
    const lines = [`폴더: ${await folderLabel(user, a.folderId)}`, `위 폴더 권한 이어받기: ${a.inherit ? '예' : '아니오 🔒'}`, `봇 허용: ${a.botEnabled ? '예' : '아니오'}`];
    for (const g of a.grants.slice(0, 10)) {
      const who = g.type === 'all' ? '전체' : g.type === 'department' ? g.department : await userLabel(user, Number(g.userId));
      lines.push(`· ${who}: ${{ view: '보기', edit: '편집', manage: '관리' }[g.level] ?? g.level}`);
    }
    return { title: '폴더 권한 바꾸기', lines };
  },
  async run({ user }, a) {
    await apiAs(user, 'PUT', `/drive/folders/${a.folderId}/permissions`, { inherit: a.inherit, botEnabled: a.botEnabled, grants: a.grants });
    return { text: '🔐 폴더 권한을 바꿨어요.' };
  },
});

registerTool({
  name: 'create_google_file',
  description: '드라이브 폴더에 구글 문서·시트·슬라이드 새로 만들기 (구글 계정 연결 필요).',
  params: {
    folderId: { type: 'integer', description: '폴더 id' },
    kind: { type: 'string', enum: ['document', 'spreadsheet', 'presentation'], description: '문서/시트/슬라이드' },
    name: { type: 'string', description: '이름' },
  },
  required: ['folderId', 'kind', 'name'],
  write: true,
  async confirm({ user }, a) {
    return { title: '구글 문서 만들기', lines: [`폴더: ${await folderLabel(user, a.folderId)}`, `종류: ${{ document: '문서', spreadsheet: '시트', presentation: '슬라이드' }[a.kind]}`, `이름: ${a.name}`] };
  },
  async run({ user }, a) {
    const { file } = await apiAs(user, 'POST', `/drive/folders/${a.folderId}/google`, { kind: a.kind, name: a.name });
    return { text: '구글 문서를 만들었어요.', files: [file.id] };
  },
});

registerTool({
  name: 'convert_to_google',
  description: '워드·엑셀·PPT·CSV 파일을 구글 문서 사본으로 (같은 폴더, 원본 그대로).',
  params: { fileId: { type: 'integer', description: '파일 id' } },
  required: ['fileId'],
  write: true,
  async confirm({ user }, { fileId }) {
    return { title: '구글 문서 사본 만들기', lines: [`파일: ${await fileLabel(user, fileId)}`] };
  },
  async run({ user }, { fileId }) {
    const { file } = await apiAs(user, 'POST', `/drive/files/${fileId}/to-google`);
    return { text: '구글 문서 사본을 만들었어요.', files: [file.id] };
  },
});

const ROLE = { type: 'string', enum: ['reader', 'commenter', 'writer'], description: 'reader 보기 / commenter 댓글 / writer 편집' };
registerTool({
  name: 'add_google_share',
  description: '구글 문서를 TeamTalk 사람에게 공유 (만든 사람만).',
  params: { fileId: { type: 'integer', description: '파일 id' }, userId: { type: 'integer', description: '사람 id (find_people)' }, role: ROLE, notify: { type: 'boolean', description: '구글 알림 메일 보내기' } },
  required: ['fileId', 'userId', 'role'],
  write: true,
  async confirm({ user }, a) {
    return { title: '구글 문서 공유', lines: [`파일: ${await fileLabel(user, a.fileId)}`, `사람: ${await userLabel(user, a.userId)}`, `권한: ${a.role}`] };
  },
  async run({ user }, a) {
    const r = await apiAs(user, 'POST', `/drive/files/${a.fileId}/google/shares`, { userId: a.userId, role: a.role, notify: Boolean(a.notify) });
    return { text: `${r.nickname}님에게 공유했어요.` };
  },
});

registerTool({
  name: 'update_google_share',
  description: '구글 문서 공유 권한 바꾸기 또는 빼기 (만든 사람만). permissionId 는 list_google_shares 에서.',
  params: { fileId: { type: 'integer', description: '파일 id' }, permissionId: { type: 'string', description: '공유 id' }, role: { ...ROLE, enum: [...ROLE.enum, 'remove'], description: '새 권한, 빼려면 remove' } },
  required: ['fileId', 'permissionId', 'role'],
  write: true,
  async confirm({ user }, a) {
    return { title: '구글 문서 공유 바꾸기', lines: [`파일: ${await fileLabel(user, a.fileId)}`, `공유 ${a.permissionId}: ${a.role === 'remove' ? '빼기' : a.role}`] };
  },
  async run({ user }, a) {
    const path = `/drive/files/${a.fileId}/google/shares/${encodeURIComponent(a.permissionId)}`;
    if (a.role === 'remove') await apiAs(user, 'DELETE', path);
    else await apiAs(user, 'PATCH', path, { role: a.role });
    return { text: '공유를 바꿨어요.' };
  },
});

registerTool({
  name: 'set_google_link',
  description: '구글 문서 일반 액세스(링크가 있는 모든 사용자) 바꾸기. role 비우면 제한됨.',
  params: { fileId: { type: 'integer', description: '파일 id' }, role: { ...ROLE, enum: [...ROLE.enum, 'none'], description: 'none 제한됨 / reader / commenter / writer' } },
  required: ['fileId', 'role'],
  write: true,
  async confirm({ user }, a) {
    return { title: '구글 문서 링크 공유', lines: [`파일: ${await fileLabel(user, a.fileId)}`, `링크가 있는 모든 사용자: ${a.role === 'none' ? '제한됨' : a.role}`] };
  },
  async run({ user }, a) {
    await apiAs(user, 'PUT', `/drive/files/${a.fileId}/google/link`, { role: a.role === 'none' ? null : a.role });
    return { text: '링크 공유를 바꿨어요.' };
  },
});
