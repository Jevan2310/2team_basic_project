import { useEffect, useRef, useState } from 'react';
import Markdown from '../components/common/Markdown.jsx';

const isMarkdown = (name) => /\.(md|markdown)$/i.test(name ?? '');

// 글 파일(txt·md·json …): 라이브러리 없이 textarea 로 편집
// 저장할 때 원래 모양을 지킨다: UTF-8 BOM 이 있었으면 붙이고, 윈도우 줄바꿈(CRLF)이었으면 CRLF 로
// (textarea 는 줄바꿈을 LF 로 바꿔서 돌려줌)
// UTF-8 이 아닌 옛 한글(EUC-KR·CP949) 파일은 읽어서 보여만 준다 (브라우저는 UTF-8 로만 저장할 수 있어 저장하면 바뀜)
// .md 는 [보기 | 편집] 두 모드 (2026-12-14): 내용이 있으면 보기로 열림(공지와 같은 마크다운 그리기), 빈 새 파일은 편집으로
//   ⌘/Ctrl + E 로 바꾸기. 보기 중에도 고친 내용은 그대로 (저장 전이면 저장 표시 유지)
export default function TextEditor({ blob, file, readOnly, saverRef, onDirty }) {
  const [doc, setDoc] = useState(null); // { text, legacy }
  const md = isMarkdown(file?.name);
  const [mode, setMode] = useState(null); // 'view' | 'edit' (md 만)
  const [shown, setShown] = useState(''); // 모드를 바꿀 때의 내용 (보기 화면 · 편집 칸 처음 값)
  const areaRef = useRef(null); // 편집 칸 (보기로 바꿀 때 지금 글을 읽음)
  const switchTo = (next) => {
    if (next === 'view' && areaRef.current) setShown(areaRef.current.value);
    setMode(next);
  };
  const textRef = useRef('');
  const formatRef = useRef({ bom: false, crlf: false });

  useEffect(() => {
    let cancelled = false;
    blob.arrayBuffer().then((buf) => {
      if (cancelled) return;
      const bytes = new Uint8Array(buf);
      const bom = bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf;
      let text;
      let legacy = false;
      try {
        text = new TextDecoder('utf-8', { fatal: true }).decode(bytes); // BOM 은 읽으면서 빠짐
      } catch {
        text = new TextDecoder('euc-kr').decode(bytes);
        legacy = true;
      }
      formatRef.current = { bom, crlf: text.includes('\r\n') };
      textRef.current = text;
      setDoc({ text, legacy });
      setShown(text);
      setMode(text.trim() ? 'view' : 'edit');
    });
    return () => {
      cancelled = true;
    };
  }, [blob]);

  useEffect(() => {
    saverRef.current = async () => {
      const { bom, crlf } = formatRef.current;
      const body = crlf ? textRef.current.replace(/\r?\n/g, '\r\n') : textRef.current;
      return new Blob(bom ? ['﻿', body] : [body], { type: 'text/plain' });
    };
    return () => {
      saverRef.current = null;
    };
  }, [saverRef]);

  if (doc === null) return <p className="muted viewer-message">여는 중…</p>;
  const viewing = md && mode === 'view';
  return (
    <>
      {doc.legacy && <p className="viewer-banner">옛 한글(EUC-KR) 파일이라 보기만 돼요. 고치려면 UTF-8 로 저장해서 다시 올려 주세요.</p>}
      {md && (
        <div className="md-modebar" role="tablist" aria-label="문서 보기 방식">
          {[['view', '보기'], ['edit', readOnly || doc.legacy ? '원문' : '편집']].map(([k, label]) => (
            <button key={k} type="button" role="tab" aria-selected={mode === k} className={mode === k ? 'on' : ''} title="⌘/Ctrl + E" onClick={() => switchTo(k)}>
              {label}
            </button>
          ))}
        </div>
      )}
      {viewing ? (
        <div
          className="md-view"
          tabIndex={0}
          onKeyDown={(e) => {
            if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'e') {
              e.preventDefault();
              switchTo('edit');
            }
          }}
        >
          {shown.trim() ? <Markdown text={shown} className="md-doc" /> : <p className="muted">빈 문서예요. [편집]을 눌러 써 보세요.</p>}
        </div>
      ) : (
      <textarea
        className="text-editor"
        readOnly={readOnly || doc.legacy}
        spellCheck={false}
        aria-label="파일 내용"
        ref={areaRef}
        defaultValue={shown}
        autoFocus={md}
        onKeyDown={(e) => {
          if (md && (e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'e') {
            e.preventDefault();
            switchTo('view');
          }
        }}
        onChange={(e) => {
          textRef.current = e.target.value;
          onDirty();
        }}
      />
      )}
    </>
  );
}
