// 공지 본문용 작은 마크다운 해석기 (노션에서 복사해 붙인 글을 보기 좋게)
//   parseBlocks(text) → 블록 목록, parseInline(text) → 글 조각 목록 — 그리기는 components/common/Markdown.jsx
//   stripMarkdown(text) → 기호를 뺀 글 (카드·채팅 미리보기·Google 캘린더 설명)
// HTML 로 바꾸지 않고 React 요소로만 그림 → 본문에 <script> 같은 글이 있어도 글자로만 보임
// 지원: # 제목, 굵게(**·__), 기울임(*·_), ~~취소선~~, `코드`, ```코드 블록```, [글](주소), 그냥 주소,
//       - · * · + 목록(들여쓰기로 겹침), 1. 번호 목록, - [ ] 할 일, > 인용, --- 줄, | 표 |
// 링크는 http·https·mailto 만 (javascript: 같은 주소는 글자로만)

const SAFE_URL = /^(https?:\/\/|mailto:)/i;
export const safeUrl = (u) => (SAFE_URL.test(u.trim()) ? u.trim() : null);

const HEADING = /^ {0,3}(#{1,6})\s+(.*?)\s*#*\s*$/;
const RULE = /^ {0,3}([-*_])(\s*\1){2,}\s*$/;
const FENCE = /^ {0,3}(```|~~~)\s*([\w+-]*)\s*$/;
const QUOTE = /^ {0,3}>\s?(.*)$/;
const LIST = /^(\s*)([-*+]|\d{1,9}[.)])\s+(.*)$/;
const TASK = /^\[([ xX])\]\s+(.*)$/;
const TABLE_ROW = /^\s*\|.*\|\s*$/;
const TABLE_SEP = /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/;

const indentOf = (s) => s.replace(/\t/g, '    ').length;
const cells = (line) => line.trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map((c) => c.trim());

// 목록 줄들 → 겹친 목록 { type: 'list', ordered, start, items: [{ text, task, children }] }
function buildList(lines) {
  const root = { indent: -1, children: [] };
  const stack = [root];
  for (const { indent, marker, text } of lines) {
    while (stack.length > 1 && indent <= stack[stack.length - 1].indent) stack.pop();
    const parent = stack[stack.length - 1];
    const ordered = /\d/.test(marker);
    let list = parent.children[parent.children.length - 1];
    if (!list || list.type !== 'list' || list.ordered !== ordered) {
      list = { type: 'list', ordered, start: ordered ? Number.parseInt(marker, 10) : 1, items: [] };
      parent.children.push(list);
    }
    const task = TASK.exec(text);
    const item = { text: task ? task[2] : text, task: task ? task[1] !== ' ' : null, children: [], indent };
    list.items.push(item);
    stack.push(item);
  }
  return root.children;
}

export function parseBlocks(text = '') {
  const lines = String(text).replace(/\r\n?/g, '\n').split('\n');
  const blocks = [];
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    if (!line.trim()) {
      i += 1;
      continue;
    }
    const fence = FENCE.exec(line);
    if (fence) {
      const code = [];
      i += 1;
      while (i < lines.length && !lines[i].trim().startsWith(fence[1])) code.push(lines[i++]);
      i += 1; // 닫는 ``` (없으면 끝까지)
      blocks.push({ type: 'code', text: code.join('\n') });
      continue;
    }
    const h = HEADING.exec(line);
    if (h) {
      blocks.push({ type: 'heading', level: h[1].length, text: h[2] });
      i += 1;
      continue;
    }
    if (RULE.test(line)) {
      blocks.push({ type: 'rule' });
      i += 1;
      continue;
    }
    if (TABLE_ROW.test(line) && i + 1 < lines.length && TABLE_SEP.test(lines[i + 1])) {
      const head = cells(line);
      const rows = [];
      i += 2;
      while (i < lines.length && TABLE_ROW.test(lines[i])) rows.push(cells(lines[i++]));
      blocks.push({ type: 'table', head, rows });
      continue;
    }
    if (QUOTE.test(line)) {
      const inner = [];
      while (i < lines.length && QUOTE.test(lines[i])) inner.push(QUOTE.exec(lines[i++])[1]);
      blocks.push({ type: 'quote', blocks: parseBlocks(inner.join('\n')) });
      continue;
    }
    if (LIST.test(line)) {
      const items = [];
      while (i < lines.length) {
        const m = LIST.exec(lines[i]);
        if (m) {
          items.push({ indent: indentOf(m[1]), marker: m[2], text: m[3] });
          i += 1;
        } else if (lines[i].trim() && items.length && indentOf(/^\s*/.exec(lines[i])[0]) > items[items.length - 1].indent) {
          items[items.length - 1].text += `\n${lines[i].trim()}`; // 목록 안에서 이어지는 줄
          i += 1;
        } else break;
      }
      blocks.push(...buildList(items));
      continue;
    }
    // 문단: 빈 줄이나 다른 블록이 나올 때까지 (줄바꿈은 그대로 살림)
    const para = [];
    while (i < lines.length && lines[i].trim() && !HEADING.test(lines[i]) && !RULE.test(lines[i]) && !FENCE.test(lines[i]) && !QUOTE.test(lines[i]) && !LIST.test(lines[i]) && !(TABLE_ROW.test(lines[i]) && TABLE_SEP.test(lines[i + 1] ?? ''))) {
      para.push(lines[i++]);
    }
    blocks.push({ type: 'para', text: para.join('\n') });
  }
  return blocks;
}

// 한 줄 안의 꾸밈 → [{ t: 'text'|'strong'|'em'|'del'|'code'|'link'|'br', text?, children?, href? }]
const INLINE = [
  { re: /^\\([\\`*_{}[\]()#+\-.!~|>])/, make: (m) => ({ t: 'text', text: m[1] }) },
  { re: /^`([^`\n]+)`/, make: (m) => ({ t: 'code', text: m[1] }) },
  { re: /^\[([^\]\n]+)\]\(\s*<?([^)\s>]+)>?(?:\s+"[^"]*")?\s*\)/, make: (m) => link(m[2], parseInline(m[1], true), m[0]), isLink: true },
  { re: /^<((?:https?:\/\/|mailto:)[^>\s]+)>/, make: (m) => link(m[1], [{ t: 'text', text: m[1] }], m[1]), isLink: true },
  { re: /^(https?:\/\/[^\s<]*[^\s<.,:;"')\]!?])/, make: (m) => link(m[1], [{ t: 'text', text: m[1] }], m[1]), isLink: true },
  { re: /^\*\*(?=\S)([\s\S]*?\S)\*\*/, make: (m, nl) => ({ t: 'strong', children: parseInline(m[1], nl) }) },
  { re: /^__(?=\S)([\s\S]*?\S)__(?!\w)/, make: (m, nl) => ({ t: 'strong', children: parseInline(m[1], nl) }) },
  { re: /^~~(?=\S)([\s\S]*?\S)~~/, make: (m, nl) => ({ t: 'del', children: parseInline(m[1], nl) }) },
  { re: /^\*(?=[^\s*])([^*\n]*?[^\s*])\*/, make: (m, nl) => ({ t: 'em', children: parseInline(m[1], nl) }) },
  { re: /^_(?=[^\s_])([^_\n]*?[^\s_])_(?!\w)/, make: (m, nl) => ({ t: 'em', children: parseInline(m[1], nl) }), wordStart: true },
  { re: /^\n/, make: () => ({ t: 'br' }) },
];

// 안전한 주소만 링크로, 아니면 글자 그대로
function link(url, children, label) {
  const href = safeUrl(url);
  return href ? { t: 'link', href, children } : { t: 'text', text: label };
}

// noLinks: 링크 글자 안 (링크 속 링크를 만들지 않음)
export function parseInline(text = '', noLinks = false) {
  const out = [];
  let buf = '';
  let i = 0;
  const s = String(text);
  while (i < s.length) {
    const rest = s.slice(i);
    let hit = null;
    for (const rule of INLINE) {
      if (noLinks && rule.isLink) continue;
      if (rule.wordStart && i > 0 && /\w/.test(s[i - 1])) continue; // snake_case 의 _ 는 그대로
      const m = rule.re.exec(rest);
      if (m) {
        hit = { node: rule.make(m, noLinks), len: m[0].length };
        break;
      }
    }
    if (hit) {
      if (buf) out.push({ t: 'text', text: buf });
      buf = '';
      if (hit.node.t === 'text' && out.length && out[out.length - 1].t === 'text') out[out.length - 1].text += hit.node.text;
      else out.push(hit.node);
      i += hit.len;
    } else {
      buf += s[i];
      i += 1;
    }
  }
  if (buf) out.push({ t: 'text', text: buf });
  return out;
}

const inlineText = (nodes) => nodes.map((n) => (n.t === 'br' ? '\n' : n.children ? inlineText(n.children) : n.text)).join('');
const plain = (s) => inlineText(parseInline(s));

function blocksText(blocks, depth = 0) {
  return blocks
    .map((b) => {
      if (b.type === 'heading' || b.type === 'para') return plain(b.text);
      if (b.type === 'code') return b.text;
      if (b.type === 'quote') return blocksText(b.blocks, depth);
      if (b.type === 'table') return [b.head, ...b.rows].map((r) => r.map(plain).join(' · ')).join('\n');
      if (b.type === 'list') {
        return b.items
          .map((it, k) => {
            const mark = it.task !== null ? (it.task ? '☑' : '☐') : b.ordered ? `${b.start + k}.` : '•';
            const self = `${'  '.repeat(depth)}${mark} ${plain(it.text)}`;
            return it.children.length ? `${self}\n${blocksText(it.children, depth + 1)}` : self;
          })
          .join('\n');
      }
      return ''; // 가로줄
    })
    .filter(Boolean)
    .join('\n');
}

// 기호를 뺀 글 (줄바꿈은 살림)
export const stripMarkdown = (text = '') => blocksText(parseBlocks(text));
