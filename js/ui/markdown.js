// 메시지 글 꾸미기: **굵게** *기울임* ~~취소선~~ `코드` ||스포일러|| > 인용, 링크, @멘션
// 모두 DOM 요소로 만들기 때문에 HTML이 섞여도 실행되지 않는다
import { h } from './dom.js';

const INLINE = /(`[^`\n]+`)|\*\*([^]+?)\*\*|~~([^]+?)~~|\|\|([^]+?)\|\||(?<![\w*])\*([^*\n]+?)\*(?![\w*])|(https?:\/\/[^\s<>"']+)|@([^\s@]{1,20}(?: [^\s@]{1,20})?)/g;

/** 한 줄 안의 꾸밈 처리 */
function inline(text, names, lv = 0) {
  if (lv > 4) return [text];
  const out = [];
  let last = 0;
  for (const m of text.matchAll(INLINE)) {
    let node, len = m[0].length;
    if (m[1]) node = h('code', m[1].slice(1, -1));
    else if (m[2]) node = h('strong', inline(m[2], names, lv + 1));
    else if (m[3]) node = h('s', inline(m[3], names, lv + 1));
    else if (m[4]) node = h('span.spo', { onclick: e => e.currentTarget.classList.toggle('on') }, inline(m[4], names, lv + 1));
    else if (m[5]) node = h('em', inline(m[5], names, lv + 1));
    else if (m[6]) {
      const url = m[6].replace(/[.,!?)\]]+$/, '');
      len = url.length;
      node = h('a', { href: url, target: '_blank', rel: 'noopener noreferrer' }, url);
    } else if (m[7]) {
      const n = names.find(x => m[7].startsWith(x));
      if (!n) continue;
      len = n.length + 1;
      node = h('span.men', '@' + n);
    }
    out.push(text.slice(last, m.index), node);
    last = m.index + len;
  }
  out.push(text.slice(last));
  return out.filter(x => x !== '');
}
/** 메시지 전체 → DOM 조각. names = 멘션으로 인식할 이름들(긴 것부터) */
export function md(text, names = []) {
  const f = document.createDocumentFragment();
  text.split(/```(?:\w*\n)?([^]*?)```\n?/).forEach((part, i) => {
    if (i % 2) return f.append(h('pre', h('code', { style: { background: 'none', padding: 0 } }, part.replace(/\n$/, ''))));
    if (!part) return;
    let quote = null;
    part.split('\n').forEach((line, j, arr) => {
      if (line.startsWith('> ')) {
        if (!quote) f.append(quote = h('blockquote')); else quote.append('\n');
        return quote.append(...inline(line.slice(2), names));
      }
      quote = null;
      f.append(...inline(line, names));
      if (j < arr.length - 1 && !arr[j + 1].startsWith('> ')) f.append('\n');
    });
  });
  return f;
}
/** 이모지만 1~3개인지 */
export const onlyEmoji = t => /^\s*(?:\p{Extended_Pictographic}(?:️|\p{EMod}|‍\p{Extended_Pictographic})*\s*){1,3}$/u.test(t);
