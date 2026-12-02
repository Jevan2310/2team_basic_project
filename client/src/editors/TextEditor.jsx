import { useEffect, useRef, useState } from 'react';

// 글 파일(txt·md·json …): 라이브러리 없이 textarea 로 편집
// 저장할 때 원래 모양을 지킨다: UTF-8 BOM 이 있었으면 붙이고, 윈도우 줄바꿈(CRLF)이었으면 CRLF 로
// (textarea 는 줄바꿈을 LF 로 바꿔서 돌려줌)
// UTF-8 이 아닌 옛 한글(EUC-KR·CP949) 파일은 읽어서 보여만 준다 (브라우저는 UTF-8 로만 저장할 수 있어 저장하면 바뀜)
export default function TextEditor({ blob, readOnly, saverRef, onDirty }) {
  const [doc, setDoc] = useState(null); // { text, legacy }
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
  return (
    <>
      {doc.legacy && <p className="viewer-banner">옛 한글(EUC-KR) 파일이라 보기만 돼요. 고치려면 UTF-8 로 저장해서 다시 올려 주세요.</p>}
      <textarea
        className="text-editor"
        defaultValue={doc.text}
        readOnly={readOnly || doc.legacy}
        spellCheck={false}
        aria-label="파일 내용"
        onChange={(e) => {
          textRef.current = e.target.value;
          onDirty();
        }}
      />
    </>
  );
}
