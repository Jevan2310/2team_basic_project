// 전자결재: 양식 정의 · 입력 확인 · 상세 항목 · 결재선 표시 · 채팅 카드 (화면 쪽 공통)
// 문서 저장 · 차례 · 권한 · 전결 확인은 서버가 한다 (worker/src/modules/approval, 화면 연결: approvalApi.js)
//
// 서버가 주는 문서 모양
// { id: 'A-20261207-001', form: 양식 키, title, drafter, drafterId, date: 'YYYY-MM-DD',
//   status: '임시' | '진행' | '승인' | '반려' | '회수', final: '최종 승인' | '전결' (승인일 때),
//   line: [기안자, 1차 결재자, 2차 결재자 …] (이름), lineUsers: [{ id, name, dept, title }],
//   step: 지금 결재할 사람의 line 번호 (1부터, 끝나면 line.length), skipped: [전결로 생략된 결재자], values: 양식 입력값,
//   history: [{ step, who, title, action, at, comment, signature?, rule? }], can: { edit, submit, remove, withdraw, approve, delegate, reject } }
// signature 는 처리할 때의 서명 이미지를 그대로 복사해 둔다 → 나중에 서명을 바꾸거나 지워도 그 문서에는 당시 서명이 남는다.

import { todayKey, shiftDay } from './demoData.js';

// 양식 출력 예시(샘플 PDF)에만 쓰는 가상의 사람들
const PEOPLE = [
  { name: '나', team: '개발팀', title: '사원' },
  { name: '김하늘', team: '개발팀', title: '팀장' },
  { name: '박서준', team: '총무팀', title: '팀장' },
  { name: '윤가영', team: '경영지원팀', title: '부장' },
  { name: '정우진', team: '경영지원팀', title: '이사' },
  { name: '한지호', team: '프론트엔드팀', title: '사원' },
  { name: '오세린', team: '디자인팀', title: '사원' },
];
const DEFAULT_LINE = ['김하늘', '윤가영'];
export const personOf = (name) => PEOPLE.find((x) => x.name === name);
// 문서 안의 사람 정보 (기안 · 지정 당시 부서 · 직책). 샘플 문서는 가상의 사람에서 찾는다
export function personInfo(doc, name) {
  const u = doc?.lineUsers?.find((x) => x.name === name);
  if (u) return { name: u.name, team: u.dept ?? '', title: u.title ?? '' };
  return personOf(name);
}
const personTitle = (name) => {
  const p = personOf(name);
  return p ? `${p.team} ${p.title}` : '';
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

export const won = (n) => `${Number(n || 0).toLocaleString('ko-KR')}원`;
const md = (key) => {
  const [, m, d] = String(key).split('-').map(Number);
  return `${m}/${d}`;
};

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

// ── 결재함 ──
export const BOXES = [
  { key: 'todo', label: '결재할 문서' },
  { key: 'mine', label: '내 기안' },
  { key: 'draft', label: '임시 · 회수' },
  { key: 'progress', label: '진행 중' },
  // 완료와 반려를 나눠서 본다 (2026-12-07 점검)
  { key: 'done', label: '완료' },
  { key: 'rejected', label: '반려' },
];
// 문서가 어느 결재함에 있는지 (카드 · 홈에서 ?doc= 로 열 때 그 결재함으로)
export function boxOf(doc, myId) {
  if (doc.can?.approve) return 'todo';
  if (doc.drafterId === myId && ['임시', '회수'].includes(doc.status)) return 'draft';
  if (doc.status === '승인') return 'done';
  if (doc.status === '반려') return 'rejected';
  if (doc.drafterId === myId) return 'mine';
  return 'progress';
}

// 화면에 보여 줄 상태 이름: 승인은 "최종 승인" / "전결 완료" 로 나눈다
export const statusLabel = (doc) => (doc.status === '승인' ? (doc.final === '전결' ? '전결 완료' : '최종 승인') : doc.status);

// 양식 출력 예시의 전결 규칙 이름 (가상)
const SAMPLE_RULE = '구매요청서 50만 원 이하 · 총무팀장 전결';

// 결재선 칸마다 결과 (상세 화면 · PDF 공통)
// → [{ who, role, result, at, comment, signature, state: 'done'|'now'|'rejected'|'skipped'|'' }]
export function lineResults(doc) {
  // 반려 · 회수 뒤 재상신했으면 마지막 상신부터만 본다
  const start = doc.history.findLastIndex((h) => h.action === '상신' || h.action === '재상신');
  const round = start >= 0 ? doc.history.slice(start) : doc.history;
  const at = (h, i, who) => (h.step != null ? h.step === i : h.who === who);
  return doc.line.map((who, i) => {
    const role = i === 0 ? '기안' : `${i}차 결재`;
    const info = personInfo(doc, who);
    const base = { who, role, title: info?.title ?? '', team: info?.team ?? '', step: i };
    if (doc.skipped?.includes(who) && i > 0) return { ...base, result: '전결로 생략', at: '', comment: '', signature: null, state: 'skipped' };
    const did = i === 0
      ? round.find((h) => h.action === '상신' || h.action === '재상신')
      : round.findLast((h) => at(h, i, who) && ['승인', '최종 승인', '전결', '반려'].includes(h.action));
    const rejected = doc.status === '반려' && i === doc.step;
    const finished = (i < doc.step && doc.status !== '임시' && doc.status !== '회수') || rejected;
    if (did && finished) {
      return { ...base, result: i === 0 ? '기안' : did.action, at: did.at, comment: did.comment, signature: did.signature ?? null, state: rejected ? 'rejected' : 'done' };
    }
    if (i === doc.step && doc.status === '진행') return { ...base, result: '대기 중', at: '', comment: '', signature: null, state: 'now' };
    return { ...base, result: '-', at: '', comment: '', signature: null, state: '' };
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
        { who: s.approver, title: personTitle(s.approver), action: '전결', at: `${t} 10:22`, comment: s.comment, rule: SAMPLE_RULE, signature: SAMPLE_SIGNATURE },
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
// 카드(WorkCard)가 그 번호로 결재 화면 이동 + 서버에서 지금 상태를 받아 보여 준다 (볼 수 있는 사람에게만).
export const DOC_FIELD = '문서번호';
// 카드는 간단히 (2026-12-11 A안): 요청자 · 상태 + 핵심 한 줄. 결재선 · 나머지 내용은 문서를 열어서
const KEY_FIELDS = ['기간', '총액', '금액'];
// 문서 내용 줄들 중 카드에 남길 한 줄: 기간(휴가) · 총액(구매) · 금액(지출), 없으면 첫 줄
export const cardKeyField = (pairs) => pairs.find(([k]) => KEY_FIELDS.includes(k)) ?? pairs[0] ?? null;
export function approvalCard(doc, me) {
  const who = (n) => (n === '나' ? me.nickname : n);
  const key = cardKeyField(docFields(doc.form, doc.values));
  return {
    kind: 'approval',
    title: `[${FORMS[doc.form].label}] ${doc.title}`.slice(0, 60),
    fields: [
      [DOC_FIELD, doc.id],
      ['요청자', who(doc.drafter)],
      ['상태', statusLabel(doc)],
      ...(key ? [key] : []),
    ],
  };
}
// 예전에 보낸 결재 카드(결재선 · 내용 4줄 · 안내 문장)도 같은 모양으로 보이게 줄인다
export function slimApprovalFields(fields) {
  const head = fields.filter(([k]) => k === '요청자' || k === '상태');
  const key = cardKeyField(fields.filter(([k]) => ![DOC_FIELD, '요청자', '상태', '결재선'].includes(k)));
  return key ? [...head, key] : head;
}
export const docIdOf = (card) => (Array.isArray(card?.fields) ? card.fields.find((f) => f?.[0] === DOC_FIELD)?.[1] : null) ?? null;
