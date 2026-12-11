// 메시지 입력창
import { S, user, roomName } from './store.js';
import { api } from './api.js';
import { h, icon, ib, avatar, isTouch, isMobile } from './ui/dom.js';
import { sheet, menu, guard } from './ui/layers.js';
import { sendText, kick } from './sync.js';
import { addFiles, pick } from './upload.js';
import { brief, toBottom } from './chat.js';

const drafts = new Map();
const EMOJI_LIST = [...'😀😁😂🤣😊😇🙂😉😍🥰😘😋😜🤪🤨🤓😎🥳😏😒😞😔😢😭😤😡🤯😳🥺😱😨😴🤔🤫🫡🤗🙄😬🤐🤒😈💀👻🤖💩👍👎👌✌🤞🤙👏🙌🙏💪👋🤝❤🧡💛💚💙💜🖤💔💯🔥✨🎉🎂🎁⭐☀🌙🌧🍕🍔🍜☕🍺⚽🎮🎵📷💻📱✅❌❗❓👀'].filter(x => x.trim());

/** 입력창 만들기. c = 채팅 화면 상태 */
export function composer(c) {
  let mode = null, typedAt = 0, stopT, ac = null; // mode: {type:'reply'|'edit', m}
  const ta = h('textarea', { rows: 1, maxLength: 5000, enterKeyHint: isTouch ? 'enter' : 'send', 'aria-label': '메시지 입력' });
  const sendBtn = h('button.sendb.hide', { 'aria-label': '보내기', onclick: submit, onpointerdown: e => e.preventDefault() }, icon('send', 20));
  const exBox = h('div'), box = h('div.in2', ib('plus', '파일 첨부', e => menu([
    { icon: 'image', label: '사진·동영상', run: () => pick(c.id, 'image/*,video/*') },
    { icon: 'file', label: '파일', run: () => pick(c.id) },
    isTouch && { icon: 'camera', label: '카메라', run: () => pick(c.id, 'image/*', true) }], e)), ta, ib('smile', '이모지', emoji), sendBtn);
  const el = h('div.comp', exBox, box);

  /** 글자 수에 맞춰 높이 조절 (최대 5줄) */
  function fit() {
    ta.style.height = 'auto';
    ta.style.height = Math.min(ta.scrollHeight, parseFloat(getComputedStyle(ta).lineHeight) * 5 + 22) + 'px';
    sendBtn.classList.toggle('hide', !ta.value.trim());
  }
  /** 입력 중 신호 (2.5초에 한 번) */
  function typing() {
    clearTimeout(stopT);
    if (mode?.type === 'edit') return;
    if (!ta.value.trim()) return stopTyping();
    if (Date.now() - typedAt > 2500) { typedAt = Date.now(); api('typing', { roomId: c.id, on: true }, { tries: 1 }).catch(() => {}); }
    stopT = setTimeout(stopTyping, 4000);
  }
  function stopTyping(quiet) {
    clearTimeout(stopT);
    if (!typedAt) return;
    typedAt = 0;
    if (!quiet) api('typing', { roomId: c.id, on: false }, { tries: 1 }).catch(() => {});
  }
  /** 보내기 또는 수정 완료 */
  function submit() {
    const t = ta.value.replace(/\s+$/, '');
    if (!t.trim()) return;
    const md = mode;
    ta.value = ''; setMode(null); fit();
    if (md?.type === 'edit') { guard(async () => { await api('editMessage', { roomId: c.id, seq: md.m.seq, text: t }); kick(); }); return; }
    stopTyping(true); // 서버가 전송과 함께 지워 준다
    sendText(c.id, t, md?.m.seq);
    toBottom();
    ta.focus();
  }
  /** 답장·수정 상태 바꾸기 */
  function setMode(m) {
    if (mode?.type === 'edit' && !m) ta.value = '';
    mode = m;
    exBox.className = m ? 'ex' : '';
    exBox.replaceChildren(...(m ? [h('span.grow.ell', m.type === 'edit' ? '메시지 수정 중' : [h('b', user(m.m.from).name), ' 님에게 답장 · ', brief(m.m)]), ib('close', '취소', () => { setMode(null); fit(); })] : []));
    if (m) ta.focus();
  }
  /** 이모지 고르기 */
  function emoji(e) {
    const s = sheet({ title: '이모지', body: h('div.epk', EMOJI_LIST.map(x => h('button', { onclick: () => { ta.setRangeText(x, ta.selectionStart, ta.selectionEnd, 'end'); fit(); s.close(); } }, x))) });
  }
  /** @ 자동완성 */
  function mention() {
    ac?.el.remove(); ac = null;
    const m = /(?:^|\s)@([^\s@]*)$/.exec(ta.value.slice(0, ta.selectionStart)), r = S.rooms.get(c.id);
    if (!m || !r || r.type === 'dm') return;
    const found = r.members.map(x => user(x.u)).filter(u => u.id !== S.me.id && u.name.toLowerCase().includes(m[1].toLowerCase())).slice(0, 6);
    if (!found.length) return;
    const put = u => { ta.setRangeText('@' + u.name + ' ', ta.selectionStart - m[1].length - 1, ta.selectionStart, 'end'); ac.el.remove(); ac = null; fit(); ta.focus(); };
    ac = { i: 0, found, put, el: h('div.acp.scroll', found.map((u, i) => h('button.row', { class: i ? '' : 'on', onpointerdown: e => { e.preventDefault(); put(u); } }, avatar(u, 28), u.name))) };
    el.append(ac.el);
  }
  ta.addEventListener('input', () => { fit(); typing(); mention(); drafts.set(c.id, mode?.type === 'edit' ? '' : ta.value); });
  ta.addEventListener('keydown', e => {
    if (e.isComposing) return; // 한글 조합 중에는 무시
    if (ac && ['ArrowDown', 'ArrowUp'].includes(e.key)) { e.preventDefault(); ac.i = (ac.i + (e.key === 'ArrowDown' ? 1 : -1) + ac.found.length) % ac.found.length; [...ac.el.children].forEach((x, i) => x.classList.toggle('on', i === ac.i)); return; }
    if (ac && ['Enter', 'Tab'].includes(e.key)) { e.preventDefault(); return ac.put(ac.found[ac.i]); }
    if (e.key === 'Enter' && !e.shiftKey && !isTouch) { e.preventDefault(); submit(); }
    if (e.key === 'Escape' && mode) { e.stopPropagation(); setMode(null); fit(); }
  });
  ta.addEventListener('paste', e => { const f = [...(e.clipboardData?.files || [])]; if (f.length) { e.preventDefault(); addFiles(c.id, f); } });
  ta.value = drafts.get(c.id) || '';
  setTimeout(() => { fit(); if (!isTouch && !isMobile()) ta.focus(); });
  return {
    el,
    reply: m => { if (mode?.type === 'edit') ta.value = ''; setMode({ type: 'reply', m }); },
    edit: m => { ta.value = m.text; setMode({ type: 'edit', m }); fit(); },
    place: r => { ta.placeholder = r.type === 'channel' ? `#${r.title}에 메시지 보내기` : `${roomName(r)}에게 메시지 보내기`; },
    leave: () => { drafts.set(c.id, mode?.type === 'edit' ? '' : ta.value); stopTyping(); },
  };
}
