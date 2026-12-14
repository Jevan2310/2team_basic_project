import { Fragment } from 'react';
import { parseBlocks, parseInline } from '../../lib/markdown.js';

// 마크다운 글을 보기 좋게 (공지 본문) — 해석은 lib/markdown.js, 여기서는 React 요소로만 그림 (HTML 을 끼워 넣지 않음)
//   <Markdown text={notice.body} className="nt-article-body" />
// 링크는 새 탭으로 (rel=noopener noreferrer)

function Inline({ nodes }) {
  return nodes.map((n, i) => {
    if (n.t === 'text') return <Fragment key={i}>{n.text}</Fragment>;
    if (n.t === 'br') return <br key={i} />;
    if (n.t === 'code') return <code key={i}>{n.text}</code>;
    const kids = <Inline nodes={n.children} />;
    if (n.t === 'strong') return <strong key={i}>{kids}</strong>;
    if (n.t === 'em') return <em key={i}>{kids}</em>;
    if (n.t === 'del') return <del key={i}>{kids}</del>;
    return (
      <a key={i} href={n.href} target="_blank" rel="noopener noreferrer">
        {kids}
      </a>
    );
  });
}

const text = (s) => <Inline nodes={parseInline(s)} />;

function List({ block }) {
  const Tag = block.ordered ? 'ol' : 'ul';
  const isTask = block.items.some((it) => it.task !== null);
  return (
    <Tag className={isTask ? 'md-tasks' : undefined} start={block.ordered && block.start !== 1 ? block.start : undefined}>
      {block.items.map((it, i) => (
        <li key={i} className={it.task ? 'done' : undefined}>
          {it.task !== null && (
            <span className="md-check" aria-label={it.task ? '완료' : '할 일'}>
              {it.task ? '☑' : '☐'}
            </span>
          )}
          {text(it.text)}
          {it.children.length > 0 && <Blocks blocks={it.children} />}
        </li>
      ))}
    </Tag>
  );
}

function Blocks({ blocks }) {
  return blocks.map((b, i) => {
    if (b.type === 'heading') {
      const Tag = b.level <= 2 ? 'h3' : 'h4'; // 공지 제목(h1)보다 작게
      return <Tag key={i} className={`md-h${b.level}`}>{text(b.text)}</Tag>; // md-h1~6: 드라이브 문서 보기에서 단계별 크기
    }
    if (b.type === 'para') return <p key={i}>{text(b.text)}</p>;
    if (b.type === 'rule') return <hr key={i} />;
    if (b.type === 'code') {
      return (
        <pre key={i}>
          <code>{b.text}</code>
        </pre>
      );
    }
    if (b.type === 'quote') {
      return (
        <blockquote key={i}>
          <Blocks blocks={b.blocks} />
        </blockquote>
      );
    }
    if (b.type === 'table') {
      return (
        <div key={i} className="md-table">
          <table>
            <thead>
              <tr>
                {b.head.map((c, k) => (
                  <th key={k}>{text(c)}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {b.rows.map((r, k) => (
                <tr key={k}>
                  {b.head.map((_, j) => (
                    <td key={j}>{text(r[j] ?? '')}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      );
    }
    return <List key={i} block={b} />;
  });
}

export default function Markdown({ text: source, className = '' }) {
  return (
    <div className={`md ${className}`}>
      <Blocks blocks={parseBlocks(source)} />
    </div>
  );
}
