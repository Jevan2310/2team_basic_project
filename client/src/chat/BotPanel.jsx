import { useEffect, useRef } from 'react';
import BotReplyBody from '../components/messages/BotReplyBody.jsx';

// 나만 보는 봇 대화 (챗봇 확장): 방 대화 아래, 입력칸 위에 따로 보여 준다 (방 사람들에게는 안 보임)
export default function BotPanel({ entries, onClear, onClose }) {
  const endRef = useRef(null);
  useEffect(() => {
    endRef.current?.scrollIntoView({ block: 'nearest' });
  }, [entries.length]);

  return (
    <section className="bot-panel" aria-label="나만 보는 봇 대화">
      <header className="bot-panel-head">
        <span>나만 보는 봇 대화</span>
        {entries.length > 0 && <button type="button" className="link-button" onClick={onClear}>지우기</button>}
        <button type="button" className="link-button" onClick={onClose} aria-label="봇 대화 닫기">닫기</button>
      </header>
      <div className="bot-panel-body">
        {entries.length === 0 && (
          <p className="muted bot-panel-empty">
            이 방에서 봇에게 물어보면 나에게만 답해요. 예) &quot;대화 내용 요약해줘&quot;, &quot;지난주 회의록 찾아줘&quot;, &quot;다음 주 월요일 연차 올려줘&quot;
            <br />
            파일을 올리기 버튼(위 화살표)으로 붙이고 &quot;드라이브에 저장해줘&quot; 라고 할 수도 있어요.
          </p>
        )}
        {entries.map((e) =>
          e.kind === 'q' ? (
            <div key={e.id} className="bot-panel-q">
              {e.content}
              {e.files?.length > 0 && <span className="bot-panel-files">{e.files.join(', ')}</span>}
            </div>
          ) : (
            <div key={e.id} className="bot-panel-a">
              <BotReplyBody reply={e} />
            </div>
          ),
        )}
        <div ref={endRef} />
      </div>
    </section>
  );
}
