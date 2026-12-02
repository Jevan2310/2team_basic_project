import { useCallback, useMemo, useState } from 'react';
import { DemoContext, initialDemo } from './demoData.js';
import { applyToDemo } from './cards.js';

// 업무 메뉴 시연 데이터를 앱 전체에서 같이 쓴다 (메인·채팅 팝업 어디서 "/휴가" 를 해도 결재함·캘린더에 보이게)
export default function DemoProvider({ children }) {
  const [state, setState] = useState(initialDemo);
  const apply = useCallback((kind, values, me) => setState((s) => applyToDemo(s, kind, values, me)), []);
  const value = useMemo(() => ({ state, setState, apply }), [state, apply]);
  return <DemoContext.Provider value={value}>{children}</DemoContext.Provider>;
}
