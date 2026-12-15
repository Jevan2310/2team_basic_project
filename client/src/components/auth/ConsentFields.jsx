import { useState } from 'react';
import Dialog from '../common/Dialog.jsx';
import { CONSENT_ITEMS } from '../../../../shared/legal.js';
import { LEGAL_DOCS } from '../../legal/LegalTexts.jsx';
import { FieldError } from './AuthFields.jsx';

// 회원가입 동의 칸 (2026-12-15): [전체 동의] + 항목별 체크 + [보기](전문 창)
// agreements = { terms: bool, privacy: bool }, onChange(next). error = 보여 줄 안내 (제출했는데 필수가 빠졌을 때)
// 전문은 창으로 띄운다 → 가입 화면을 떠나지 않아서 입력하던 값이 그대로 남는다 (공개 페이지 /terms · /privacy 도 같은 내용)
export default function ConsentFields({ agreements, onChange, error }) {
  const [viewing, setViewing] = useState(null); // 'terms' | 'privacy' | null
  const allChecked = CONSENT_ITEMS.every((i) => agreements[i.id]);
  const setAll = (checked) => onChange(Object.fromEntries(CONSENT_ITEMS.map((i) => [i.id, checked])));
  const setOne = (id, checked) => onChange({ ...agreements, [id]: checked });
  const doc = viewing ? LEGAL_DOCS[viewing] : null;

  return (
    <fieldset className="consent-box" aria-invalid={error ? true : undefined} aria-describedby={error ? 'err-consent' : undefined}>
      <legend className="sr-only">약관 동의</legend>
      <label className="consent-row consent-all">
        <input type="checkbox" checked={allChecked} onChange={(e) => setAll(e.target.checked)} />
        <span>전체 동의</span>
      </label>
      {CONSENT_ITEMS.map((item) => (
        <div key={item.id} className="consent-row">
          <label className="consent-check">
            <input
              type="checkbox"
              name={`agree-${item.id}`}
              checked={Boolean(agreements[item.id])}
              onChange={(e) => setOne(item.id, e.target.checked)}
              aria-invalid={error && item.required && !agreements[item.id] ? true : undefined}
            />
            <span>
              {item.label} 동의 <small className={item.required ? 'consent-required' : undefined}>{item.required ? '(필수)' : '(선택)'}</small>
            </span>
          </label>
          <button type="button" className="consent-view" onClick={() => setViewing(item.id)} aria-label={`${item.label} 전문 보기`}>
            보기
          </button>
        </div>
      ))}
      <FieldError id="err-consent">{error}</FieldError>
      {doc && (
        <Dialog title={doc.title} onClose={() => setViewing(null)} wide className="legal-dialog">
          <doc.Body />
          <div className="legal-dialog-actions">
            <button
              type="button"
              className="consent-agree"
              onClick={() => {
                setOne(viewing, true);
                setViewing(null);
              }}
            >
              동의하고 닫기
            </button>
          </div>
        </Dialog>
      )}
    </fieldset>
  );
}
