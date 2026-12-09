// 불러오는 동안 보여 주는 회색 자리 (실제 모양을 닮게). 0.25초 뒤에 나타나서 빨리 끝나면 아예 안 보임 (index.css .sk)
//   variant: 'row' 목록 한 줄 (분류 · 제목 · 정보) / 'card' 카드 / 'chat' 대화 말풍선 / 'detail' 자세히 (제목 + 칸)
export default function Skeleton({ count = 5, variant = 'row', className = '' }) {
  return (
    <div className={`sk sk-${variant} ${className}`} role="status" aria-label="불러오는 중">
      {variant === 'detail' ? (
        <div className="sk-item">
          <span className="sk-line w30" />
          <span className="sk-line big w70" />
          <span className="sk-block" />
          <span className="sk-line w90" />
          <span className="sk-line w80" />
          <span className="sk-line w60" />
        </div>
      ) : (
        Array.from({ length: count }, (_, i) => (
          <div key={i} className={`sk-item ${variant === 'chat' && i % 3 === 1 ? 'mine' : ''}`}>
            {variant === 'chat' ? (
              <>
                {i % 3 !== 1 && <span className="sk-avatar" />}
                <span className="sk-bubble-wrap">
                  {i % 3 !== 1 && <span className="sk-line w20" />}
                  <span className={`sk-bubble ${['w60', 'w40', 'w70', 'w50', 'w30'][i % 5]}`} />
                </span>
              </>
            ) : (
              <>
                <span className="sk-line w30" />
                <span className={`sk-line big ${['w70', 'w50', 'w60', 'w80'][i % 4]}`} />
                <span className="sk-line w40" />
              </>
            )}
          </div>
        ))
      )}
    </div>
  );
}
