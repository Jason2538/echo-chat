// 겹쳐 뜨는 창(시트·메뉴·알림)과 뒤로 가기 버튼 처리
import { h, ib, icon, isMobile } from './dom.js';

/* ---------- 뒤로 가기 관리 ----------
   창을 열 때마다 브라우저 기록을 하나 쌓아, 안드로이드 뒤로 가기로 창이 하나씩 닫히게 한다 */
const stack = [];
let depth = 0, busy = false, queued = false, goal = 0;
history.replaceState({ d: 0 }, '');
/** 열린 창 수와 브라우저 기록 수를 맞춘다 */
function align() {
  queued = false;
  if (busy) return;
  if (stack.length < depth) { busy = true; goal = stack.length; history.go(goal - depth); }
  else while (depth < stack.length) history.pushState({ d: ++depth }, '');
}
function schedule() { if (!queued) { queued = true; setTimeout(align); } }
addEventListener('popstate', e => {
  if (busy) { busy = false; depth = goal; return align(); }
  depth = e.state?.d || 0;
  while (stack.length > depth) stack.pop().close();
});
/** 창 등록. 돌려주는 함수를 부르면 닫힌다 */
export function pushLayer(close) {
  const l = { close };
  stack.push(l);
  schedule();
  return () => {
    const i = stack.indexOf(l);
    if (i < 0) return;
    stack.splice(i).reverse().forEach(x => x.close());
    schedule();
  };
}
export const closeAll = () => { stack.splice(0).reverse().forEach(x => x.close()); schedule(); };
addEventListener('keydown', e => { if (e.key === 'Escape' && stack.length) { const l = stack.pop(); l.close(); schedule(); } });

const root = () => document.getElementById('layers');

/** 시트(휴대폰: 아래에서, PC: 가운데). full이면 전체 화면. {close, body, el} */
export function sheet({ title, body, actions, full, onclose }) {
  let dismiss;
  const sc = h('div.sc', body);
  const el = h('div.layer', { class: full ? 'full' : '' },
    !full && h('div.dim', { onclick: () => dismiss() }),
    h('div.sheet', { role: 'dialog', 'aria-label': title || '' },
      h('div.grip'),
      title && (full ? h('header', ib('back', '뒤로', () => dismiss()), h('h2', title)) : h('header', h('h2', title), ib('close', '닫기', () => dismiss()))),
      sc, actions?.length ? h('footer', actions) : null));
  root().append(el);
  dismiss = pushLayer(() => { el.classList.add('out'); setTimeout(() => el.remove(), 200); onclose?.(); });
  return { close: dismiss, body: sc, el };
}
/** 예/아니요 묻기 → Promise<boolean> */
export function confirmBox(title, text, yes = '확인', red = false) {
  return new Promise(done => {
    let ans = false;
    const s = sheet({ title, body: h('p', text), onclose: () => done(ans), actions: [
      h('button.btn.gray', { onclick: () => s.close() }, '취소'),
      h('button.btn', { class: red ? 'red' : '', onclick: () => { ans = true; s.close(); } }, yes)] });
  });
}
/** 입력 창. fields=[{key,label,value,type,placeholder,max}], submit(값)이 오류를 던지면 창에 표시 */
export function form({ title, text, fields, yes = '확인', red, submit }) {
  const inputs = {}, err = h('p.err', { role: 'alert' });
  const btn = h('button.btn', { class: red ? 'red' : '', type: 'submit' }, yes);
  const f = h('form', { onsubmit: async e => {
    e.preventDefault();
    btn.disabled = true; err.textContent = '';
    try {
      await submit(Object.fromEntries(Object.entries(inputs).map(([k, i]) => [k, i.value])));
      s.close();
    } catch (x) { err.textContent = x.message; }
    btn.disabled = false;
  } }, text && h('p.muted', { style: { marginBottom: '12px' } }, text),
  fields.map(x => h('label.field', h('span', x.label), inputs[x.key] = h('input', { type: x.type || 'text', value: x.value || '', placeholder: x.placeholder || '', maxLength: x.max || 100, autocomplete: 'off' }))),
  err, h('div', { style: { display: 'flex', justifyContent: 'flex-end', gap: '10px' } }, h('button.btn.gray', { type: 'button', onclick: () => s.close() }, '취소'), btn));
  const s = sheet({ title, body: f });
  if (!isMobile()) setTimeout(() => f.querySelector('input')?.focus(), 60);
  return s;
}
/** 메뉴. items=[{icon,label,red,run}], at=마우스 이벤트 (PC). 휴대폰은 아래 시트로 */
export function menu(items, at, top) {
  items = items.filter(Boolean);
  let dismiss;
  const list = items.map(i => h('button.mi', { class: i.red ? 'red' : '', onclick: () => { dismiss(); setTimeout(i.run, 30); } }, icon(i.icon, 20), i.label));
  if (isMobile() || !at) { const s = sheet({ body: [top?.(() => dismiss()), list] }); dismiss = s.close; return; }
  const m = h('div.menu', { role: 'menu' }, top?.(() => dismiss()), list), dim = h('div.layer', { onclick: () => dismiss(), oncontextmenu: e => { e.preventDefault(); dismiss(); } });
  root().append(dim, m);
  const r = m.getBoundingClientRect();
  m.style.left = Math.max(8, Math.min(at.clientX, innerWidth - r.width - 8)) + 'px';
  m.style.top = Math.max(8, Math.min(at.clientY, innerHeight - r.height - 8)) + 'px';
  dismiss = pushLayer(() => { dim.remove(); m.remove(); });
}
/** 짧은 알림 글 */
export function toast(text, { red, btn, run, ms = 3000, av, title } = {}) {
  const el = h('button.toast', { class: (red ? 'red ' : '') + (title ? 'bn' : ''), onclick: () => { run?.(); out(); } }, av,
    title ? h('span.grow', h('b.ell', { style: { display: 'block' } }, title), h('span.ell.muted', { style: { display: 'block' } }, text)) : h('span.grow', text), btn && h('span.btn', btn));
  const out = () => { el.classList.add('out'); setTimeout(() => el.remove(), 200); };
  document.getElementById('toasts').append(el);
  if (ms) setTimeout(out, ms);
  return out;
}
/** 오류를 빨간 알림으로 보여주며 실행 */
export async function guard(fn) {
  try { return await fn(); } catch (e) { toast(e.message || '문제가 생겼어요.', { red: true }); }
}
