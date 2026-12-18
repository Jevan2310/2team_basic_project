import { Navigate, NavLink, useParams } from 'react-router-dom';
import { useAuth } from '../../auth/useAuth.js';
import { useResetCount } from '../../lib/useResetCount.js';
import { useSignupCount } from '../../lib/useSignupCount.js';
import { isAdmin, isOwner, roleLabel } from '../../lib/roles.js';
import OrgPanel from './OrgPanel.jsx';
import AccountsPanel from './AccountsPanel.jsx';
import UsersPanel from './UsersPanel.jsx';
import LogsPanel from './LogsPanel.jsx';
import DataPanel from './DataPanel.jsx';
import OpsDashboardPanel from './OpsDashboardPanel.jsx';
import SecurityPolicyCard from './SecurityPolicyCard.jsx';

// 관리자 페이지 (/admin/:tab, 관리자 이상) — 2026-12-11 틀
//   탭마다 담당이 나눠 채운다 (12/11 팀 회의): 탭 하나 = 파일 하나 (pages/admin/○○Panel.jsx)
//   org      조직 — 부서 · 직책 · 권한 (OrgPanel)
//   accounts 계정 — 비밀번호 찾기 요청 · 임시 비밀번호 (AccountsPanel, 12/09) · 구글 연결 유지기간 (GoogleExpiryCard, 12/17)
//   users    사용자 — 접속 상태 · 로그인 기록 · 강제 로그아웃 (UsersPanel, 12/17). 차단은 다음 단계
//   logs     로그 — 관리자 작업 · 드라이브 활동 · 업무 처리 · 로그인 (LogsPanel)
//   data     데이터 — DB · 저장소 현황, 표 보기(읽기 전용), 정해 둔 정리 (최종 관리자만, DataPanel)
//   ops      대시보드 — 운영 경고 · 서비스 상태 · 지표 · 채팅 문제 · 결재 막힘 · 봇 · 보안 · 오류 신고 (OpsDashboardPanel, 운영 기록은 아직 시험 데이터)
//   policy   정책 — 약관 버전 · 비밀번호 정책 (최종 관리자만, 준비 중)
// 새 탭은 TABS 에 한 줄 + Panel 파일 하나
const TABS = [
  { key: 'ops', label: '대시보드', desc: '놓치면 안 되는 경고와 서비스 상태, 채팅 · 봇 · 결재 지표를 한눈에 봐요. 칸을 누르면 자세한 기록으로 가요.', preview: true },
  { key: 'org', label: '조직', desc: '부서를 만들고 사람의 부서 · 직책 · 권한을 정해요.' },
  { key: 'accounts', label: '계정', desc: '비밀번호를 잊은 사람에게 임시 비밀번호를 만들어 주고, 구글 연결 유지기간을 정해요.' },
  { key: 'users', label: '사용자', desc: '가입 요청을 승인하고, 누가 접속 중인지, 언제 어디서 로그인했는지 보고, 필요하면 로그아웃시켜요.' },
  { key: 'logs', label: '로그', desc: '누가 언제 무엇을 했는지 기록을 봐요. 관리자 작업은 모두 여기에 남아요.' },
  { key: 'data', label: '데이터', desc: '데이터베이스 · 저장소 현황을 보고, 표 내용을 확인하고, 오래된 기록을 정리해요.', ownerOnly: true },
  { key: 'policy', label: '정책', desc: '보안 등록 필수 · 약관 · 비밀번호 규칙을 정해요.', ownerOnly: true },
];

export default function AdminPage() {
  const { user, token } = useAuth();
  const { tab } = useParams();
  const resetCount = useResetCount(token, isAdmin(user));
  const signupCount = useSignupCount(token, isOwner(user)); // 가입 요청 (2026-12-18 포너): '사용자' 탭 빨간 숫자 — 승인할 수 있는 최종 관리자에게만

  if (!isAdmin(user)) return <Navigate to="/" replace />;
  const tabs = TABS.filter((t) => !t.ownerOnly || isOwner(user));
  const current = tabs.find((t) => t.key === tab); // /admin 처럼 탭이 없거나 모르는 탭이면 '대시보드'로 (탭 표시가 맞게 주소도 바꿈)
  if (!current) return <Navigate to="/admin/ops" replace />;

  return (
    <main className="page adm-page">
      <header className="adm-head">
        <h1>관리자 페이지</h1>
        <span className={`adm-role-tag ${user.role}`}>{roleLabel(user.role)}</span>
      </header>
      <nav className="adm-tabs" aria-label="관리자 메뉴">
        {tabs.map((t) => (
          <NavLink key={t.key} to={`/admin/${t.key}`} className={({ isActive }) => (isActive ? 'on' : '')}>
            {t.label}
            {t.key === 'accounts' && resetCount > 0 && <span className="adm-tab-badge">{resetCount}</span>}
            {t.key === 'users' && signupCount > 0 && <span className="adm-tab-badge">{signupCount}</span>}
            {t.ownerOnly && <span className="adm-tab-owner">최종</span>}
            {t.preview && <span className="adm-tab-owner">시험 중</span>}
          </NavLink>
        ))}
      </nav>
      <p className="muted adm-desc">{current.desc}</p>
      <div className="adm-body" key={current.key}>
        {current.key === 'ops' && <OpsDashboardPanel />}
        {current.key === 'org' && <OrgPanel />}
        {current.key === 'accounts' && <AccountsPanel />}
        {current.key === 'logs' && <LogsPanel />}
        {current.key === 'data' && <DataPanel />}
        {current.key === 'users' && <UsersPanel />}
        {/* 정책: 보안 등록 필수 스위치 (2026-12-18) + 아직 준비 중인 것 */}
        {current.key === 'policy' && (
          <div className="adm-policy">
            <SecurityPolicyCard />
            <ComingSoon what="약관 버전 관리 · 비밀번호 규칙 (조합 · 변경 주기)" />
          </div>
        )}
      </div>
    </main>
  );
}

// 아직 기능이 들어오지 않은 탭 (담당 PR 이 들어오면 Panel 로 바꿈)
function ComingSoon({ what }) {
  return (
    <section className="adm-card adm-soon">
      <span className="adm-soon-icon" aria-hidden="true">
        <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
          <circle cx="12" cy="12" r="9" />
          <path d="M12 7v5l3 2" />
        </svg>
      </span>
      <strong>준비 중이에요</strong>
      <p className="muted">{what}</p>
    </section>
  );
}
