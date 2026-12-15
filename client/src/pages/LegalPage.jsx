import { Link } from 'react-router-dom';
import { LEGAL_DOCS } from '../legal/LegalTexts.jsx';

// 이용약관 (/terms) · 개인정보 수집·이용 (/privacy) 공개 페이지 (2026-12-15)
// 로그인하지 않아도 볼 수 있다 (개인정보처리방침은 늘 공개해 두어야 해서). 가입 화면의 [보기] 창과 같은 내용
export default function LegalPage({ doc }) {
  const { title, Body } = LEGAL_DOCS[doc];
  return (
    <main className="page legal-page">
      <h1>{title}</h1>
      <Body />
      <p className="auth-switch">
        <Link to="/signup">회원가입으로</Link>
      </p>
    </main>
  );
}
