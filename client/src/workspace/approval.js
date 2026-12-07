// 전자결재 (시연 프로토타입): 양식 · 결재선 · 상태 바꾸기 · 전결 · 서명 · 결재함 분류 · 채팅 카드
// 데이터는 DemoProvider 의 state (브라우저 메모리, 새로고침하면 처음으로).
//   state.approvals  결재 문서 목록
//   state.signatures { 이름: 'data:image/png;base64,…' } 사람마다 저장한 서명 (투명 PNG)
// 실제 서버 연동 때는 여기의 "상태 바꾸기" 함수들이 API 호출로 바뀌고, 같은 검사를 서버가 한다.
//
// 문서 모양
// { id: 'A-123456', form: 양식 키, title, drafter, date: 'YYYY-MM-DD',
//   status: '임시' | '진행' | '승인' | '반려', final: '최종 승인' | '전결' (승인일 때),
//   line: [기안자, 1차 결재자, 2차 결재자 …], step: 지금 결재할 사람의 line 번호 (1부터, 끝나면 line.length),
//   skipped: [전결로 생략된 결재자], values: 양식 입력값,
//   history: [{ who, title, action, at, comment, signature?, rule? }] }
// signature 는 처리할 때의 서명 이미지를 그대로 복사해 둔다 → 나중에 서명을 바꾸거나 지워도 그 문서에는 당시 서명이 남는다.

import { todayKey, shiftDay } from './demoData.js';

// 시연 사람들 ('나' = 로그인한 나). 결재 화면 위쪽 "보는 사람"으로 바꿔 가며 시연한다
export const PEOPLE = [
  { name: '나', team: '개발팀', title: '사원' },
  { name: '김하늘', team: '개발팀', title: '팀장' },
  { name: '박서준', team: '총무팀', title: '팀장' },
  { name: '윤가영', team: '경영지원팀', title: '부장' },
  { name: '정우진', team: '경영지원팀', title: '이사' },
  { name: '한지호', team: '프론트엔드팀', title: '사원' },
  { name: '오세린', team: '디자인팀', title: '사원' },
];
export const VIEWERS = ['나', '김하늘', '박서준', '윤가영'];
export const DEFAULT_LINE = ['김하늘', '윤가영'];
export const personOf = (name) => PEOPLE.find((x) => x.name === name);
export const personTitle = (name) => {
  const p = personOf(name);
  return p ? `${p.team} ${p.title}` : '';
};
export const personLabel = (name) => {
  const p = personOf(name);
  return p ? `${p.name} · ${p.team} ${p.title}` : name;
};

// ── 양식 ──
// fields 가 있는 양식은 항목 목록대로 입력칸·검사·상세가 자동으로 만들어진다.
//   type: text(기본) · date · number(원, 1원 이상) · percent(0 초과 100 이하) · multiline / min: number 최솟값 / optional: 선택 항목
// ranges: [[시작 key, 끝 key, 안내]] 끝이 시작보다 앞이면 막음 / notPast: [key] 오늘보다 앞이면 막음
// note: 양식 위쪽 안내 / sample: 양식 출력 예시에 넣을 값 (오늘 기준 날짜는 함수로)
export const FORM_CATEGORIES = ['인사', '총무', '회계', '영업', '관리'];
export const FORMS = {
  vacation: { category: '인사', label: '휴가신청서', icon: '' },
  attendance: {
    category: '인사', label: '근태정정신청서', icon: '',
    fields: [
      { key: 'date', label: '정정 대상일', type: 'date' },
      { key: 'correction', label: '정정 내용', maxLength: 100 },
      { key: 'reason', label: '정정 사유', maxLength: 150, multiline: true },
    ],
    sample: (t) => ({ date: shiftDay(t, -1), correction: '출근 09:00 → 08:40 (지문 인식 오류)', reason: '출입 기록 누락' }),
  },
  purchase: { category: '총무', label: '구매요청서', icon: '' },
  equipment: {
    category: '총무', label: '비품대여신청서', icon: '',
    fields: [
      { key: 'item', label: '대여 비품', maxLength: 60 },
      { key: 'start', label: '대여일', type: 'date' },
      { key: 'end', label: '반납 예정일', type: 'date' },
      { key: 'reason', label: '사용 목적', maxLength: 150, multiline: true },
    ],
    ranges: [['start', 'end', '반납 예정일은 대여일 이후로 골라 주세요.']],
    sample: (t) => ({ item: '노트북 (대여용 3번)', start: t, end: shiftDay(t, 5), reason: '외부 교육 발표' }),
  },
  expense: { category: '회계', label: '지출결의서', icon: '' },
  payment: {
    category: '회계', label: '대금지급요청서', icon: '',
    fields: [
      { key: 'payee', label: '지급처', maxLength: 60 },
      { key: 'amount', label: '지급 금액', type: 'number' },
      { key: 'date', label: '지급 요청일', type: 'date' },
      { key: 'reason', label: '지급 사유', maxLength: 150, multiline: true },
    ],
    sample: (t) => ({ payee: '한별시스템(주)', amount: 1650000, date: shiftDay(t, 3), reason: '12월 유지보수 대금' }),
  },
  quote: {
    category: '영업', label: '견적승인요청서', icon: '',
    fields: [
      { key: 'client', label: '거래처', maxLength: 60 },
      { key: 'item', label: '품목 · 서비스', maxLength: 80 },
      { key: 'amount', label: '견적 금액', type: 'number' },
      { key: 'validUntil', label: '견적 유효기간 (까지)', type: 'date' },
    ],
    notPast: ['validUntil'],
    sample: (t) => ({ client: '새솔상사', item: '사내 메신저 구축 1식', amount: 12000000, validUntil: shiftDay(t, 30) }),
  },
  discount: {
    category: '영업', label: '할인승인요청서', icon: '',
    fields: [
      { key: 'client', label: '거래처', maxLength: 60 },
      { key: 'baseAmount', label: '기준 금액', type: 'number' },
      { key: 'rate', label: '요청 할인율', type: 'percent' },
      { key: 'start', label: '적용 시작일', type: 'date' },
      { key: 'end', label: '적용 종료일', type: 'date' },
      { key: 'reason', label: '할인 사유', maxLength: 150, multiline: true },
    ],
    ranges: [['start', 'end', '적용 종료일은 시작일 이후로 골라 주세요.']],
    sample: (t) => ({ client: '새솔상사', baseAmount: 12000000, rate: 8, start: t, end: shiftDay(t, 30), reason: '연간 계약 조건' }),
  },
  partner: {
    category: '영업', label: '거래처등록요청서', icon: '',
    fields: [
      { key: 'name', label: '거래처명', maxLength: 60 },
      { key: 'dept', label: '담당 부서', maxLength: 30 },
      { key: 'purpose', label: '거래 목적', maxLength: 150, multiline: true },
    ],
    sample: () => ({ name: '다온테크', dept: '영업팀', purpose: '유지보수 협력사 등록' }),
  },
  plan: {
    category: '관리', label: '업무계획승인요청서', icon: '',
    fields: [
      { key: 'task', label: '업무명', maxLength: 60 },
      { key: 'start', label: '시작일', type: 'date' },
      { key: 'end', label: '종료일', type: 'date' },
      { key: 'owner', label: '담당자', maxLength: 30 },
      { key: 'goal', label: '목표', maxLength: 150, multiline: true },
      { key: 'cost', label: '예상 비용', type: 'number', min: 0 },
    ],
    ranges: [['start', 'end', '종료일은 시작일 이후로 골라 주세요.']],
    sample: (t) => ({ task: '메신저 2차 개발', start: t, end: shiftDay(t, 60), owner: '김하늘', goal: '전자결재 · 알림 연동', cost: 3000000 }),
  },
  policy: {
    category: '관리', label: '사내규정변경요청서', icon: '',
    fields: [
      { key: 'rule', label: '대상 규정', maxLength: 60 },
      { key: 'change', label: '변경 내용', maxLength: 200, multiline: true },
      { key: 'effective', label: '시행 예정일', type: 'date' },
      { key: 'reason', label: '변경 사유', maxLength: 150, multiline: true },
    ],
    notPast: ['effective'],
    sample: (t) => ({ rule: '재택근무 규정 제5조', change: '재택근무 가능 일수: 주 2회 → 주 3회', effective: shiftDay(t, 14), reason: '근무 만족도 조사 결과 반영' }),
  },
  access: {
    category: '관리', label: '계정·접근권한신청서', icon: '',
    note: '승인되면 결과만 기록돼요. 실제 계정·권한은 담당자(정보보안 담당)가 확인 후 처리해요.',
    fields: [
      { key: 'system', label: '대상 시스템', maxLength: 60 },
      { key: 'scope', label: '권한 범위', maxLength: 80 },
      { key: 'start', label: '사용 시작일', type: 'date' },
      { key: 'end', label: '사용 종료일', type: 'date' },
      { key: 'reason', label: '신청 사유', maxLength: 150, multiline: true },
    ],
    ranges: [['start', 'end', '사용 종료일은 시작일 이후로 골라 주세요.']],
    sample: (t) => ({ system: '사내 드라이브 (인사 폴더)', scope: '보기', start: t, end: shiftDay(t, 30), reason: '연말 평가 자료 확인' }),
  },
};
export const formsOf = (category) => Object.keys(FORMS).filter((k) => FORMS[k].category === category);
export const VACATION_TYPES = ['연차', '오전 반차', '오후 반차', '병가', '경조사'];
export const PAY_METHODS = ['법인카드', '개인카드 (정산)', '계좌이체', '현금'];
export const ACCESS_HANDLER = '정보보안 담당';

export const won = (n) => `${Number(n || 0).toLocaleString('ko-KR')}원`;
const md = (key) => {
  const [, m, d] = String(key).split('-').map(Number);
  return `${m}/${d}`;
};
// 처리 시각 (감사 기록용으로 연월일까지)
export const nowLabel = () => {
  const d = new Date();
  return `${todayKey()} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
};
let seq = 0; // 같은 순간에 두 번 만들어도 번호가 겹치지 않게
export const newDocId = () => `A-${String(Date.now()).slice(-6)}${(seq = (seq + 1) % 100)}`;

// 휴가 일수 (반차 0.5일)
export function vacationDays(v) {
  if (String(v.type).includes('반차')) return 0.5;
  return Math.round((new Date(v.to) - new Date(v.from)) / 86400000) + 1;
}
export const purchaseTotal = (v) => (Number(v.qty) || 0) * (Number(v.unitPrice) || 0);

// 양식별 처음 값
export function emptyForm(form) {
  const fields = FORMS[form].fields;
  const t = todayKey();
  if (fields) return Object.fromEntries(fields.map(({ key, type }) => [key, type === 'date' ? t : ''])); // 날짜 칸은 오늘부터
  return {
    vacation: { type: '연차', from: t, to: t, reason: '', proxy: '' },
    purchase: { item: '', qty: 1, unitPrice: '', reason: '', vendor: '' },
    expense: { purpose: '', amount: '', spentOn: t, method: PAY_METHODS[0], detail: '' },
  }[form];
}

// 양식 출력 예시에 넣을 샘플 값
export function sampleValues(form) {
  const t = todayKey();
  if (FORMS[form].sample) return FORMS[form].sample(t);
  return {
    vacation: { type: '연차', from: shiftDay(t, 7), to: shiftDay(t, 8), reason: '가족 행사', proxy: '한지호' },
    purchase: { item: '27인치 모니터', qty: 2, unitPrice: 240000, reason: '신규 입사자 장비', vendor: '다온전자' },
    expense: { purpose: '고객사 미팅 식대', amount: 86000, spentOn: t, method: '법인카드', detail: '참석 4명' },
  }[form];
}

// 상신할 때 필수 입력 확인 → 안내 글 또는 null (임시저장은 확인하지 않음)
export function checkForm(form, v, line) {
  const def = FORMS[form];
  for (const { key, label, type, optional, min = 1 } of def.fields ?? []) {
    const value = String(v[key] ?? '').trim();
    if (!value) {
      if (optional) continue;
      return `${label} 항목을 입력해 주세요.`;
    }
    const n = Number(value);
    if (type === 'number' && (!Number.isSafeInteger(n) || n < min)) return `${label}은 ${min}원 이상의 정수로 입력해 주세요.`;
    if (type === 'percent' && !(n > 0 && n <= 100)) return `${label}은 0 초과 100 이하로 입력해 주세요.`;
  }
  for (const [from, to, message] of def.ranges ?? []) {
    if (v[from] && v[to] && v[to] < v[from]) return message;
  }
  for (const key of def.notPast ?? []) {
    if (v[key] && v[key] < todayKey()) return `${def.fields.find((f) => f.key === key).label}은 오늘 이후로 골라 주세요.`;
  }
  if (form === 'vacation') {
    if (!v.from || !v.to) return '휴가 기간을 골라 주세요.';
    if (v.to < v.from) return '끝나는 날이 시작하는 날보다 앞이에요.';
    if (String(v.type).includes('반차') && v.from !== v.to) return '반차는 하루만 고를 수 있어요.';
  }
  if (form === 'purchase') {
    if (!String(v.item).trim()) return '구매할 품목을 적어 주세요.';
    if (!(Number(v.qty) >= 1) || !Number.isInteger(Number(v.qty))) return '수량은 1 이상의 정수로 적어 주세요.';
    if (!(Number(v.unitPrice) > 0)) return '단가를 적어 주세요.';
    if (!String(v.reason).trim()) return '구매 사유를 적어 주세요.';
  }
  if (form === 'expense') {
    if (!String(v.purpose).trim()) return '지출 내용을 적어 주세요.';
    if (!(Number(v.amount) > 0)) return '금액을 적어 주세요.';
    if (!v.spentOn) return '사용한 날을 골라 주세요.';
  }
  if (!line || line.length < 2) return '결재자를 한 명 이상 골라 주세요.';
  return null;
}

// 문서 제목 (따로 안 적으면 자동)
export function autoTitle(form, v) {
  const s = (x, empty) => String(x ?? '').trim() || empty;
  switch (form) {
    case 'vacation': return `${v.type} 신청 (${md(v.from)}${v.from === v.to ? '' : ` ~ ${md(v.to)}`})`;
    case 'purchase': return `${s(v.item, '품목 미정')} 구매 요청`;
    case 'expense': return `${s(v.purpose, '지출')} 지출 결의`;
    case 'attendance': return `${v.date ? md(v.date) : '날짜 미정'} 근태 정정`;
    case 'equipment': return `${s(v.item, '비품')} 대여 신청`;
    case 'payment': return `${s(v.payee, '지급처 미정')} 대금 지급`;
    case 'quote': return `${s(v.client, '거래처 미정')} 견적 승인`;
    case 'discount': return `${s(v.client, '거래처 미정')} 할인 승인`;
    case 'partner': return `${s(v.name, '신규 거래처')} 거래처 등록`;
    case 'plan': return `${s(v.task, '업무')} 계획 승인`;
    case 'policy': return `${s(v.rule, '사내 규정')} 변경`;
    case 'access': return `${s(v.system, '시스템')} 접근 권한 신청`;
    default: return FORMS[form].label;
  }
}

// 상세 화면·카드·PDF 에 보여 줄 항목 [[이름, 값]]
export function docFields(form, v) {
  if (form === 'vacation') {
    return [
      ['휴가 종류', v.type],
      ['기간', `${v.from} ~ ${v.to} (${vacationDays(v)}일)`],
      ['사유', v.reason || '개인 사유'],
      ...(v.proxy ? [['업무 대행', v.proxy]] : []),
    ];
  }
  if (form === 'purchase') {
    return [
      ['품목', v.item],
      ['수량', `${Number(v.qty) || 0}개`],
      ['단가', won(v.unitPrice)],
      ['총액', won(purchaseTotal(v))],
      ['사유', v.reason],
      ...(v.vendor ? [['구매처', v.vendor]] : []),
    ];
  }
  if (form === 'expense') {
    return [
      ['지출 내용', v.purpose],
      ['금액', won(v.amount)],
      ['사용일', v.spentOn],
      ['결제 수단', v.method],
      ...(v.detail ? [['상세', v.detail]] : []),
    ];
  }
  return (FORMS[form].fields ?? []).map(({ key, label, type }) => {
    const value = v[key];
    if (value === '' || value === undefined || value === null) return [label, '-'];
    if (type === 'number') return [label, won(value)];
    if (type === 'percent') return [label, `${value}%`];
    return [label, String(value)];
  });
}

// ── 전결 ──
// 규칙: 어떤 양식을, 얼마까지, 어느 직책이 전결할 수 있는지. 실제 운영에서는 관리자 화면·DB 에서 관리한다.
export const DELEGATION_RULES = [
  {
    id: 'R-01',
    label: '구매요청서 50만 원 이하 · 총무팀장 전결',
    forms: ['purchase'],
    maxAmount: 500000,
    amountOf: (doc) => purchaseTotal(doc.values),
    team: '총무팀',
    title: '팀장',
  },
];

// 전결할 수 있는지 → { rule } 또는 { error } (화면과 상태 바꾸기가 같이 쓴다)
export function delegationCheck(doc, viewer) {
  if (!doc || doc.status !== '진행') return { error: '진행 중인 문서만 전결할 수 있어요.' };
  if (doc.line[doc.step] !== viewer) return { error: '지금 결재할 차례가 아니에요.' };
  if (doc.step >= doc.line.length - 1) return { error: '마지막 결재자는 전결 대신 최종 승인하면 돼요.' };
  const rules = DELEGATION_RULES.filter((r) => r.forms.includes(doc.form));
  if (rules.length === 0) return { error: '전결 규칙이 없는 양식이에요.' };
  const p = personOf(viewer);
  const byRole = rules.filter((r) => p && p.team === r.team && p.title === r.title);
  if (byRole.length === 0) return { error: `전결 권한이 있는 직책이 아니에요 (${rules.map((r) => `${r.team} ${r.title}`).join(', ')}만 가능).` };
  const rule = byRole.find((r) => r.amountOf(doc) <= r.maxAmount);
  if (!rule) return { error: `전결 한도를 넘어요 (${won(byRole[0].amountOf(doc))} > ${won(byRole[0].maxAmount)}). 승인으로 다음 결재자에게 넘겨 주세요.` };
  return { rule };
}

// ── 결재함 분류 (viewer = 지금 보는 사람) ──
export const isMyTurn = (doc, viewer) => doc.status === '진행' && doc.line[doc.step] === viewer;
const involved = (doc, viewer) => doc.drafter === viewer || doc.line.includes(viewer);
export const BOXES = [
  { key: 'todo', label: '내 결재 대기', test: (d, v) => isMyTurn(d, v) },
  { key: 'mine', label: '내 기안', test: (d, v) => d.drafter === v && d.status !== '임시' },
  { key: 'draft', label: '임시저장', test: (d, v) => d.drafter === v && d.status === '임시' },
  { key: 'progress', label: '진행 중', test: (d, v) => d.status === '진행' && involved(d, v) },
  // 완료와 반려를 나눠서 본다 (2026-12-07 점검)
  { key: 'done', label: '완료', test: (d, v) => d.status === '승인' && involved(d, v) },
  { key: 'rejected', label: '반려', test: (d, v) => d.status === '반려' && involved(d, v) },
];
export const boxList = (docs, key, viewer) => docs.filter((d) => BOXES.find((b) => b.key === key).test(d, viewer));
export const todoFor = (state) => boxList(state.approvals, 'todo', state.approvalAs ?? '나');

// 화면에 보여 줄 상태 이름: 승인은 "최종 승인" / "전결 완료" 로 나눈다
export const statusLabel = (doc) => (doc.status === '승인' ? (doc.final === '전결' ? '전결 완료' : '최종 승인') : doc.status);

// ── 상태 바꾸기 (state → 새 state) ──
const replaceDoc = (state, doc) => ({ ...state, approvals: state.approvals.map((d) => (d.id === doc.id ? doc : d)) });
const entry = (who, action, comment = '', extra = {}) => ({ who, title: personTitle(who), action, at: nowLabel(), comment: String(comment ?? '').trim(), ...extra });

// 새 문서 또는 임시 문서를 저장 (submit 이면 상신)
export function saveDoc(state, { id, form, title, values, line }, viewer, submit) {
  const old = state.approvals.find((d) => d.id === id);
  const doc = {
    id: old?.id ?? id ?? newDocId(),
    form,
    title: String(title ?? '').trim() || autoTitle(form, values),
    drafter: viewer,
    date: todayKey(),
    status: submit ? '진행' : '임시',
    line: [viewer, ...line.filter((n) => n !== viewer)],
    step: submit ? 1 : 0,
    values,
    history: [...(old?.history ?? []), entry(viewer, submit ? '상신' : '임시저장')],
  };
  // 상신만으로는 캘린더에 넣지 않는다 (최종 승인 때 syncVacationEvents 가 넣음). 예전 방식으로 들어간 일정이 있으면 정리
  const next = old ? replaceDoc(state, doc) : { ...state, approvals: [doc, ...state.approvals] };
  return { state: syncVacationEvents(next, doc.id), doc };
}

export function deleteDraft(state, id) {
  return syncVacationEvents({ ...state, approvals: state.approvals.filter((d) => !(d.id === id && d.status === '임시')) }, id);
}

// ── 휴가 → 캘린더 (시연) ──
// 최종 승인(전결 포함)된 휴가신청서만 캘린더에 종일 일정으로 보인다. 문서 하나 = 범위 일정 하나
// id 는 'v-문서번호' 로 고정 → 다시 처리해도 같은 일정을 바꿀 뿐 늘어나지 않는다
// date ~ endDate 는 양 끝 포함 (팀 캘린더의 spreadByDay 와 같은 규칙). 반차는 신청일 하루
const VACATION_EVENT = 'v-';
export function vacationEvent(doc) {
  const v = doc.values;
  const half = String(v.type).includes('반차');
  const endDate = half || !v.to || v.to < v.from ? v.from : v.to;
  const range = endDate === v.from ? md(v.from) : `${md(v.from)}~${md(endDate)}`;
  return {
    id: `${VACATION_EVENT}${doc.id}`,
    docId: doc.id,
    date: v.from,
    endDate,
    time: '종일',
    title: `${doc.drafter} ${v.type} (${range})`,
    kind: 'vacation',
  };
}
// 결재 상태에 맞춰 캘린더의 휴가 일정을 맞춘다. ids 를 주면 그 문서들만, 없으면 전부
// 'v-' 로 시작하지 않는 일정(직접 넣은 시연 일정 등)은 건드리지 않는다
export function syncVacationEvents(state, ids) {
  const only = ids == null ? null : new Set([].concat(ids));
  const isVac = (e) => typeof e.id === 'string' && e.id.startsWith(VACATION_EVENT);
  const mine = (e) => isVac(e) && (!only || only.has(e.id.slice(VACATION_EVENT.length)));
  const keep = state.events.filter((e) => !mine(e));
  const add = state.approvals.filter((d) => d.form === 'vacation' && d.status === '승인' && (!only || only.has(d.id))).map(vacationEvent);
  return { ...state, events: [...keep, ...add] };
}

// 문서가 완료됐을 때 공통 처리 (연차 차감, 권한 신청은 담당자에게 넘김)
function onComplete(state, doc) {
  let s = state;
  let d = doc;
  if (d.form === 'vacation' && d.drafter === '나') {
    s = { ...s, leave: { ...s.leave, used: s.leave.used + vacationDays(d.values) } };
  }
  if (d.form === 'access') {
    d = { ...d, history: [...d.history, { who: ACCESS_HANDLER, title: '', action: '처리 요청', at: nowLabel(), comment: '승인 결과를 전달했어요. 실제 계정·권한은 담당자가 처리해요 (시연: 권한은 바뀌지 않음).' }] };
  }
  return { state: syncVacationEvents(replaceDoc(s, d), d.id), doc: d };
}

// 승인: 지금 차례인 사람만. 마지막 결재자면 완료. signature: 그 순간의 서명 이미지 (없으면 null)
export function approve(state, id, viewer, comment = '', signature = null) {
  const doc = state.approvals.find((d) => d.id === id);
  if (!doc || !isMyTurn(doc, viewer)) return { state, error: '지금 결재할 차례가 아니에요.' };
  const step = doc.step + 1;
  const done = step >= doc.line.length;
  const next = {
    ...doc,
    step,
    status: done ? '승인' : '진행',
    ...(done ? { final: '최종 승인' } : {}),
    history: [...doc.history, entry(viewer, done ? '최종 승인' : '승인', comment, signature ? { signature } : {})],
  };
  if (!done) return { state: replaceDoc(state, next), doc: next };
  return onComplete(replaceDoc(state, next), next);
}

// 전결: 지금 차례 + 규칙(양식·한도·직책) + 사유 필수. 남은 단계는 생략하고 바로 완료 (생략된 사람의 승인·서명은 만들지 않음)
export function delegate(state, id, viewer, comment, signature = null) {
  const doc = state.approvals.find((d) => d.id === id);
  const { rule, error } = delegationCheck(doc, viewer);
  if (error) return { state, error };
  if (!String(comment ?? '').trim()) return { state, error: '전결 사유를 적어 주세요.' };
  const next = {
    ...doc,
    step: doc.line.length,
    status: '승인',
    final: '전결',
    skipped: doc.line.slice(doc.step + 1),
    history: [...doc.history, entry(viewer, '전결', comment, { rule: rule.label, ...(signature ? { signature } : {}) })],
  };
  return onComplete(replaceDoc(state, next), next);
}

// 반려: 지금 차례인 사람만, 의견 필수. 처리 끝
export function reject(state, id, viewer, comment) {
  const doc = state.approvals.find((d) => d.id === id);
  if (!doc || !isMyTurn(doc, viewer)) return { state, error: '지금 결재할 차례가 아니에요.' };
  if (!String(comment ?? '').trim()) return { state, error: '반려 의견을 적어 주세요.' };
  const next = { ...doc, status: '반려', history: [...doc.history, entry(viewer, '반려', comment)] };
  return { state: syncVacationEvents(replaceDoc(state, next), id), doc: next };
}

// 서명 저장·삭제 (본인 것만: 화면에서 viewer 로만 부른다)
export function setSignature(state, name, dataUrl) {
  const signatures = { ...(state.signatures ?? {}) };
  if (dataUrl) signatures[name] = dataUrl;
  else delete signatures[name];
  return { ...state, signatures };
}

// 결재선 칸마다 결과 (상세 화면 · PDF 공통)
// → [{ who, role, result, at, comment, signature, state: 'done'|'now'|'rejected'|'skipped'|'' }]
export function lineResults(doc) {
  return doc.line.map((who, i) => {
    const role = i === 0 ? '기안' : `${i}차 결재`;
    if (doc.skipped?.includes(who)) return { who, role, result: '전결로 생략', at: '', comment: '', signature: null, state: 'skipped' };
    const did = i === 0
      ? doc.history.findLast((h) => h.who === who && h.action === '상신')
      : doc.history.findLast((h) => h.who === who && ['승인', '최종 승인', '전결', '반려'].includes(h.action));
    const rejected = doc.status === '반려' && i === doc.step;
    const finished = i < doc.step || rejected;
    if (did && finished) {
      return { who, role, result: i === 0 ? '기안' : did.action, at: did.at, comment: did.comment, signature: did.signature ?? null, state: rejected ? 'rejected' : 'done' };
    }
    if (i === doc.step && doc.status === '진행') return { who, role, result: '결재 대기', at: '', comment: '', signature: null, state: 'now' };
    return { who, role, result: '-', at: '', comment: '', signature: null, state: '' };
  });
}

// 양식 출력 예시용 문서 (state 에 저장하지 않음)
// 서명 자리에는 SAMPLE_SIGNATURE 를 넣고, PDF 쪽에서 예시 서명을 그려 넣는다 (실제 사람 서명이 아님)
export const SAMPLE_SIGNATURE = 'sample:signature';
const SAMPLE_PURCHASE_DEFAULT = {
  // 구매요청서 출력 예시 (Codex 요청 데이터, 1차 전결자는 전결 규칙에 맞게 총무팀장)
  id: 'A-1208',
  values: { item: '27인치 모니터', qty: 2, unitPrice: 175000, reason: '신규 입사자 업무 장비 지급', vendor: '' },
  approver: '박서준',
  skipped: '윤가영',
  comment: '시연용 소액 구매 전결 한도인 500,000원 이내',
};
export function sampleDoc(form, viewer, line = DEFAULT_LINE) {
  const t = todayKey();
  if (form === 'purchase') {
    const s = SAMPLE_PURCHASE_DEFAULT;
    return {
      id: s.id,
      form,
      title: autoTitle(form, s.values),
      drafter: '나', // 보는 사람과 상관없이 로그인한 나(예: 김테스트)가 기안한 예시
      date: t,
      status: '승인',
      final: '전결',
      line: ['나', s.approver, s.skipped],
      step: 3,
      skipped: [s.skipped],
      values: s.values,
      history: [
        { who: '나', title: personTitle('나'), action: '상신', at: `${t} 09:40`, comment: '' },
        { who: s.approver, title: personTitle(s.approver), action: '전결', at: `${t} 10:22`, comment: s.comment, rule: DELEGATION_RULES[0].label, signature: SAMPLE_SIGNATURE },
      ],
      sample: true,
    };
  }
  const values = sampleValues(form);
  const approvers = line.filter((n) => n !== viewer);
  const at = `${t} 10:00`;
  return {
    id: 'SAMPLE-0001',
    form,
    title: autoTitle(form, values),
    drafter: viewer,
    date: t,
    status: '승인',
    final: '최종 승인',
    line: [viewer, ...approvers],
    step: approvers.length + 1,
    values,
    history: [
      { who: viewer, title: personTitle(viewer), action: '상신', at, comment: '' },
      ...approvers.map((who, i) => ({ who, title: personTitle(who), action: i === approvers.length - 1 ? '최종 승인' : '승인', at, comment: i === 0 ? '검토했습니다. (샘플 의견)' : '', signature: SAMPLE_SIGNATURE })),
    ],
    sample: true,
  };
}

// ── 채팅 카드 ──
// 서버(cleanCard)는 kind·title·fields(8줄)·note 만 저장하므로 문서번호를 fields 에 넣고,
// 카드(WorkCard)가 그 번호로 결재 화면 이동 + 시연 데이터의 지금 상태를 보여 준다.
export const DOC_FIELD = '문서번호';
export function approvalCard(doc, me) {
  const who = (n) => (n === '나' ? me.nickname : n);
  return {
    kind: 'approval',
    title: `[${FORMS[doc.form].label}] ${doc.title}`.slice(0, 60),
    fields: [
      [DOC_FIELD, doc.id],
      ['요청자', who(doc.drafter)],
      ['상태', statusLabel(doc)],
      ['결재선', doc.line.slice(1).map(who).join(' → ')],
      ...docFields(doc.form, doc.values).slice(0, 4),
    ],
    note: '승인·반려·전결은 결재 화면에서 해요 (시연)',
  };
}
export const docIdOf = (card) => (Array.isArray(card?.fields) ? card.fields.find((f) => f?.[0] === DOC_FIELD)?.[1] : null) ?? null;
