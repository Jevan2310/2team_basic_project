// 시험 사용자 넣기: (worker 폴더) npm run dev 를 켜 둔 채로 npm run seed:users
// ⚠️ 개발용. 비밀번호는 모두 test1234. 가입 API 로 넣어서 비밀번호 해시는 Worker 와 똑같이 만들어진다
// admin = 관리자, test1 = 개발팀 폴더 관리자(팀장 역할)
// 배포 DB 에 넣을 때: BASE=https://<배포 주소> REMOTE=1 npm run seed:users
import { execFileSync } from 'node:child_process';

const BASE = process.env.BASE ?? 'http://127.0.0.1:8787';
const where = process.env.REMOTE ? '--remote' : '--local';

const users = [
  { username: 'test1', workEmail: 'test1@teamtalk.test', officePhone: '1001', nickname: '김테스트', department: '개발팀' },
  { username: 'test2', workEmail: 'test2@teamtalk.test', officePhone: '1002', nickname: '이테스트', department: '디자인팀' },
  { username: 'test3', workEmail: 'test3@teamtalk.test', officePhone: '1003', nickname: '박테스트', department: '인사팀' },
  { username: 'admin', workEmail: 'admin@teamtalk.test', officePhone: '1000', nickname: '관리자', department: '경영지원팀' },
];

for (const u of users) {
  const res = await fetch(`${BASE}/api/auth/signup`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ ...u, password: 'test1234' }),
  });
  if (res.status === 201) console.log('추가:', u.username);
  else if (res.status === 409) console.log('이미 있음:', u.username);
  else throw new Error(`${u.username}: ${res.status} ${await res.text()}`);
}

// 역할·폴더 권한은 SQL 로 (가입 API 로는 못 바꾸는 값)
const sql = `
UPDATE users SET role = 'admin' WHERE username = 'admin';
INSERT OR IGNORE INTO folder_permissions (folder_id, subject_type, user_id, subject_key, level)
  SELECT f.id, 'user', u.id, 'user:' || u.id, 'manage' FROM folders f JOIN users u ON u.username = 'test1' WHERE f.id = 3 AND f.name = '개발팀';
`;
execFileSync('npx', ['wrangler', 'd1', 'execute', 'teamtalk', where, '--command', sql], { stdio: ['ignore', 'ignore', 'inherit'] });
console.log('admin 역할, test1 개발팀 폴더 관리자 설정 끝');
