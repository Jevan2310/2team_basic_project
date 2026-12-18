import { pullGoogleChanges } from '../modules/drive/googleFiles.js';
import { autoSubmitDue } from '../modules/reports/reports.service.js';
import { expireDue } from '../modules/google/google.expiry.js';
import { remindDue } from '../modules/documents/documents.service.js';
import { autoCleanupOps } from '../modules/admin/admin.data.js';

// 예약 실행 (2시간마다) — 회사마다 그 회사 객체 안에서 돈다 (멀티 테넌시, 2026-12-18. 예전에는 index.js 의 scheduled 안)
// 구글에서 지우거나 되살린 구글 문서를 드라이브에 맞춤 + 주간보고 마감 자동 제출 + 공문 회신 기한 알림 + 유지기간이 지난 구글 연결 끊기 + 오래된 운영 기록 정리
// 일마다 따로 잡음 — 하나가 실패해도 나머지는 돌게. 로그 앞에 회사 코드를 붙임
export async function runScheduledTasks(slug) {
  const log = (tag, value) => console.log(`[${slug}] [${tag}]`, typeof value === 'string' ? value : JSON.stringify(value));
  const fail = (tag) => (err) => (console.error(`[${slug}] [${tag}]`, err), null);
  const result = await pullGoogleChanges().catch(fail('google pull'));
  if (result && (result.trashed || result.restored || result.skipped)) log('google pull', result);
  const auto = await autoSubmitDue().catch(fail('report auto')); // 주간보고: 마감(금 18:00)이 지난 임시 저장을 자동 제출
  if (auto) log('report auto', auto);
  const due = await remindDue().catch(fail('document due')); // 공문: 회신 기한 하루 전 · 당일 알림
  if (due) log('document due', due);
  const expired = await expireDue().catch(fail('google expiry')); // 구글 연결: 관리자가 정한 유지기간이 지났으면 끊고 본인에게 알림
  if (expired) log('google expiry', expired);
  const ops = await autoCleanupOps().catch(fail('ops cleanup')); // 운영 기록(ops_*): 오래된 것 자동 정리
  if (ops) log('ops cleanup', ops);
}
