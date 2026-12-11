// 채팅 화면: 메시지 목록 · 읽음 표시 · 입력 중 표시
import { S, on, emit, ent, merge, idb, user, peer, roomName } from './store.js';
import { api, drive } from './api.js';
import { h, icon, ib, avatar, nameColor, hm, dayKey, dayName, size, fileIcon, isMobile, isTouch, longPress } from './ui/dom.js';
import { menu, toast, guard, confirmBox, sheet } from './ui/layers.js';
import { md, onlyEmoji } from './ui/markdown.js';
import { openViewer, download } from './ui/viewer.js';
import { resend, drop, kick } from './sync.js';
import { addFiles, cancelJob, retryJob } from './upload.js';
import { composer } from './composer.js';
import { openInfo, memberPanel, profileCard } from './info.js';

export const EMOJIS = ['❤️', '👍', '😂', '😮', '😢', '🙏'];
let cur = null; // 열린 채팅 화면의 상태

/** 채팅 화면 만들기 */
export function mountChat(host, id) {
  unmountChat();
  const r = S.rooms.get(id), e = ent(id);
  const c = cur = { id, rows: new Map(), names: [], newFrom: r.lastSeq > r.read ? r.read + 1 : 0, stick: true, seen: r.read, sent: r.read, fresh: 0, loading: false };
  c.inner = h('div.in'); c.list = h('div.msgs.scroll', { tabIndex: -1, role: 'log', 'aria-label': '대화' }, c.inner);
  c.title = h('div.grow'); c.typ = h('div.typ', { 'aria-live': 'polite' });
  c.newb = h('button.newb.hide', { onclick: () => toBottom(true) });
  c.comp = composer(c);
  c.comp.el.prepend(c.newb);
  c.side = r.type !== 'dm' ? h('aside.mem.scroll') : null;
  c.el = h('section.chat',
    h('header', h('button.ib.back', { 'aria-label': '뒤로', onclick: () => emit('close-room') }, icon('back')), c.hi = h('span.hi'), c.title,
      ib('search', '대화 검색', () => searchBox(c)), ib(r.type === 'dm' ? 'user' : 'friends', '정보', () => isMobile() || innerWidth <= 1000 || !c.side ? openInfo(id) : toggleSide(c))),
    c.list, c.comp.el, c.typ);
  host.replaceChildren(c.el, ...(c.side ? [c.side] : []));
  if (c.side && localStorage.getItem('echochat.side') === '0') c.side.classList.add('hide');
  c.io = new IntersectionObserver(es => es.forEach(x => { if (x.isIntersecting) { c.seen = Math.max(c.seen, Number(x.target.dataset.seq)); markRead(c); } }), { root: c.list });
  c.list.addEventListener('scroll', () => {
    c.stick = c.list.scrollHeight - c.list.scrollTop - c.list.clientHeight < 90;
    if (c.stick) c.fresh = 0;
    c.newb.classList.toggle('hide', c.stick); paintNew(c);
    if (c.list.scrollTop < 500) older(c);
  }, { passive: true });
  c.ro = new ResizeObserver(() => { if (c.stick) toBottom(); });
  c.ro.observe(c.list); c.ro.observe(c.inner);
  c.list.addEventListener('load', () => { if (c.stick) toBottom(); }, true);
  gestures(c); hoverTools(c); dropZone(c);
  head(c); render(); toBottom();
  load(c);
  return c;
}
/** 채팅 화면 정리 */
export function unmountChat() {
  if (!cur) return;
  cur.io.disconnect(); cur.ro.disconnect(); cur.comp.leave();
  cur = null;
}
/** 멤버 칸 접기/펴기 (PC) */
function toggleSide(c) { const hid = c.side.classList.toggle('hide'); localStorage.setItem('echochat.side', hid ? '0' : '1'); }

/** 처음 메시지 불러오기: 저장된 것을 먼저 보여주고 서버에서 새로 받는다 */
async function load(c) {
  const e = ent(c.id);
  if (!e.list.length) {
    const saved = await idb.get('msgs', c.id);
    if (saved?.length && !e.list.length) { e.list = saved; if (cur === c) { render(); toBottom(); } }
  }
  try {
    const d = await api('history', { roomId: c.id });
    Object.assign(e, { more: d.more, cursor: d.cursor, ver: d.ver, loaded: true });
    // 새로 받은 범위보다 옛 저장본이 떨어져 있으면 새것만 쓴다
    const lo = d.msgs[0]?.seq || 0, hi = e.list.at(-1)?.seq || 0;
    if (hi < lo - 1) e.list = []; else { e.list = e.list.filter(m => m.seq < lo || !d.msgs.length); if (e.list.length) e.more = e.list[0].seq > 1; }
    merge(c.id, d.msgs);
    if (cur === c) { render(); if (c.stick) toBottom(); kick(); }
  } catch (x) {
    if (cur !== c) return;
    if (x.code === 'FORBIDDEN' || x.code === 'NO_ROOM') emit('close-room');
    else if (x.code !== 'AUTH') setTimeout(() => cur === c && load(c), 4000);
  }
}
/** 위로 스크롤하면 이전 메시지 불러오기 (보던 위치 유지) */
async function older(c) {
  const e = ent(c.id);
  if (c.loading || !e.loaded || !e.more) return;
  c.loading = true;
  try {
    const d = await api('history', { roomId: c.id, beforeSeq: e.list[0]?.seq, cursor: e.cursor });
    e.more = d.more; e.cursor = d.cursor;
    merge(c.id, d.msgs);
    if (cur === c) {
      const from = c.list.scrollHeight - c.list.scrollTop;
      render();
      c.list.scrollTop = c.list.scrollHeight - from;
    }
  } catch {}
  c.loading = false;
}
export const toBottom = smooth => { if (cur) cur.list.scrollTo({ top: cur.list.scrollHeight, behavior: smooth ? 'smooth' : 'instant' }); };
/** "새 메시지" 버튼 글 */
function paintNew(c) { c.newb.className = 'newb' + (c.stick ? ' hide' : c.fresh ? '' : ' quiet'); c.newb.replaceChildren(c.fresh ? `새 메시지 ${c.fresh}` : '맨 아래로', icon('down', 18)); }

/** 읽음 처리 (0.3초 모아서 전송) */
function markRead(c) {
  if (c.seen <= c.sent || document.hidden) return;
  clearTimeout(c.rt);
  c.rt = setTimeout(async () => {
    if (cur !== c || document.hidden || c.seen <= c.sent) return;
    const seq = c.sent = c.seen, r = S.rooms.get(c.id);
    if (r) { r.read = Math.max(r.read, seq); emit('rooms'); }
    try { await api('markRead', { roomId: c.id, seq }); } catch { c.sent = seq - 1; setTimeout(() => cur === c && markRead(c), 3000); }
  }, 300);
}
document.addEventListener('visibilitychange', () => cur && !document.hidden && markRead(cur));

/** 위쪽 제목줄 */
function head(c) {
  const r = S.rooms.get(c.id);
  if (!r) return;
  const p = r.type === 'dm' && peer(r);
  c.hi.replaceChildren(p ? avatar(p, 32, S.online.has(p.id)) : icon(r.type === 'channel' ? 'hash' : 'friends', 24));
  c.hi.style.setProperty('--around', 'var(--bg)');
  c.title.replaceChildren(h('div.t.ell', roomName(r)), p ? h('small.ell', S.online.has(p.id) ? '온라인' : p.status || '오프라인') : h('small', `${r.members.length}명`));
  c.title.onclick = () => openInfo(c.id);
  c.names = r.members.map(m => user(m.u).name).sort((a, b) => b.length - a.length);
  if (c.side) c.side.replaceChildren(memberPanel(r));
  c.comp.place(r);
}
/** 입력 중 표시 */
function paintTyping(c) {
  const t = S.typing.map(i => user(i).name);
  c.typ.replaceChildren(...(t.length ? [h('span.dots', h('i'), h('i'), h('i')), h('span.ell', t.length > 1 ? `${t.length}명이 입력 중…` : `${t[0]} 님이 입력 중…`)] : []));
}

/* ---------- 메시지 그리기 ---------- */
/** 목록을 다시 그린다. 바뀐 줄만 새로 만들어 깜빡이지 않는다 */
export function render() {
  const c = cur;
  if (!c) return;
  const r = S.rooms.get(c.id), e = ent(c.id);
  if (!r) return;
  const items = [], bySeq = new Map(e.list.map(m => [m.seq, m]));
  const others = r.members.filter(m => m.u !== S.me.id);
  let prev = null;
  if (e.loaded && !e.more || !e.list.length && e.loaded) items.push({ k: 'hello', sig: roomName(r), make: () => hello(r) });
  else if (e.loaded) items.push({ k: 'spin', sig: '', make: () => h('div.spin') });
  const push = (m, extra) => {
    if (!prev || dayKey(prev.at) !== dayKey(m.at)) { items.push({ k: 'd' + dayKey(m.at), sig: '', make: () => h('div.date', dayName(m.at)) }); prev = null; }
    if (c.newFrom && m.seq === c.newFrom) { items.push({ k: 'new', sig: '', make: () => h('div.date.new', h('b', '새 메시지')) }); prev = null; }
    const first = !prev || prev.from !== m.from || prev.type === 'system' || m.at - prev.at > 300000 || !!m.reply;
    const left = m.from === S.me.id || r.type !== 'channel' ? r.members.filter(x => x.u !== m.from && x.r < m.seq && x.j <= m.at).length : 0;
    const q = m.reply ? bySeq.get(m.reply) : null, u = user(m.from);
    items.push({ k: m.cid ? 'c' + m.cid : 's' + m.seq, sig: JSON.stringify([m.seq, m.text, m.del, m.ed, m.rx, first, left, u.name, u.avatar, q?.text, q?.del, extra]), make: () => (m.type === 'system' ? sysRow(m) : msgRow(c, r, m, { first, left, q, u, ...extra })), m });
    prev = m;
  };
  e.list.forEach(m => push(m));
  S.outbox.filter(o => o.roomId === c.id).forEach(o => push({ cid: o.cid, from: S.me.id, type: 'text', text: o.text, at: Math.max(o.at, prev?.at || 0), reply: o.reply, seq: 0 }, { state: o.state, o }));
  S.jobs.filter(j => j.roomId === c.id).forEach(j => push({ cid: j.id, from: S.me.id, type: 'job', text: '', at: Math.max(j.at, prev?.at || 0), seq: 0 }, { state: 'job', job: j, p: Math.floor(j.pct), js: j.state, note: j.note }));

  const keep = new Set();
  let node = c.inner.firstChild;
  for (const it of items) {
    if (keep.has(it.k)) continue;
    keep.add(it.k);
    let el = c.rows.get(it.k);
    if (!el || el._sig !== it.sig) {
      if (el) { if (el === node) node = node.nextSibling; el.remove(); }
      el = it.make();
      el._sig = it.sig; el._m = it.m;
      c.rows.set(it.k, el);
      if (it.m?.seq && it.m.from !== S.me.id && it.m.seq > c.sent) { el.dataset.seq = it.m.seq; c.io.observe(el); }
      if (it.m?.seq) el.dataset.s = it.m.seq;
    }
    if (el === node) node = node.nextSibling; else c.inner.insertBefore(el, node);
  }
  for (const [k, el] of c.rows) if (!keep.has(k)) { el.remove(); c.rows.delete(k); }
}
/** 대화 맨 위 인사말 */
function hello(r) {
  if (r.type === 'dm') { const p = peer(r); return h('div.hello', avatar(p, 72), h('h2', p.name), h('p', `${p.name} 님과 나눈 대화의 시작이에요.`)); }
  return h('div.hello', h('div.big', icon(r.type === 'channel' ? 'hash' : 'friends', 38)), h('h2', r.type === 'channel' ? `#${r.title} 채널에 온 걸 환영해요!` : roomName(r)), h('p', '여기가 대화의 시작이에요.'));
}
/** 안내 줄 */
const sysRow = m => h('div.sys', icon('chevron', 18), m.text, h('time', hm(m.at)));
/** 인용 미리보기 글 */
export const brief = m => (!m ? '이전 메시지' : m.del ? '삭제된 메시지입니다' : m.file ? (m.type === 'image' ? '사진' : m.type === 'video' ? '동영상' : m.file.name) : m.text.replace(/\s+/g, ' ').slice(0, 120));
/** 메시지 한 줄 */
function msgRow(c, r, m, x) {
  const me = S.users[S.me.id] || S.me, mention = m.from !== S.me.id && m.text && m.text.includes('@' + me.name);
  const tx = h('div.tx');
  if (m.del) tx.append('삭제된 메시지입니다');
  else if (m.text) { tx.append(md(m.text, c.names)); if (m.ed) tx.append(h('span.ed', '(수정됨)')); }
  const qu = x.q && user(x.q.from);
  const el = h('div.msg', { class: [x.first ? 'first' : '', m.reply ? 'rep' : '', m.del ? 'del' : '', mention ? 'at' : '', x.state || '', m.text && onlyEmoji(m.text) ? 'big' : ''].join(' ') },
    m.reply ? h('button.rp', { onclick: () => jump(m.reply) }, qu && avatar(qu, 18), qu && h('b', qu.name), h('span.ell', brief(x.q))) : null,
    x.first ? Object.assign(avatar(x.u, isMobile() ? 38 : 42), { onclick: () => profileCard(m.from, r) }) : h('span.gt', hm(m.at)),
    x.first ? h('div.hd', h('b', { style: { color: x.u.gone ? '' : nameColor(m.from) }, onclick: () => profileCard(m.from, r) }, x.u.name), h('time', hm(m.at))) : null,
    tx.childNodes.length ? tx : null, m.file ? fileBox(m) : null, x.job ? jobBox(x.job) : null,
    m.rx && Object.keys(m.rx).length ? h('div.rx', Object.entries(m.rx).map(([em, ids]) => h('button', { class: ids.includes(S.me.id) ? 'me' : '', title: ids.map(i => user(i).name).join(', '), onclick: () => react(m, em) }, h('span', em), ids.length))) : null,
    x.state === 'wait' ? h('span.st', icon('clock', 14)) : x.state === 'fail' ? h('button.st', { 'aria-label': '전송 실패', onclick: () => failMenu(x.o) }, icon('alert', 20)) : x.left && !m.del ? h('span.st', { title: `${x.left}명이 아직 안 읽음` }, x.left) : null);
  if (x.first) el.querySelector(':scope > .av').classList.add('main-av');
  return el;
}
/** 첨부 파일 표시 */
export function fileBox(m) {
  const f = m.file;
  if (m.type === 'file') return h('div.fc', fileIcon(f.name, f.mime), h('div.grow', h('b.ell', f.name), h('small', size(f.size))), ib('download', '다운로드', () => download(f)));
  const img = h('img', { src: f.local || drive.thumb(f.id, 1000), alt: f.name, loading: 'lazy' });
  // 썸네일이 아직 준비되지 않았으면 몇 번 다시 시도
  let n = 0;
  img.onerror = () => { if (n++ < 4) setTimeout(() => { img.src = drive.thumb(f.id, 1000) + '&r=' + n; }, 2500 * n); };
  return h('button.pic', { 'aria-label': (m.type === 'video' ? '동영상 ' : '사진 ') + f.name, onclick: () => openViewer(f, m.type === 'video') }, img, m.type === 'video' && h('span.pl', icon('play', 30)));
}
/** 올리는 중인 파일 */
function jobBox(j) {
  return h('div.fc', j.state === 'fail' ? icon('alert', 32) : h('div.ring', { style: { '--p': j.pct }, data: { p: Math.floor(j.pct) + '%' } }),
    h('div.grow', h('b.ell', j.name), h('small', j.note || size(j.size))),
    j.state === 'fail' ? ib('send', '다시 시도', () => retryJob(j)) : null, ib('close', '취소', () => cancelJob(j)));
}
/** 실패한 메시지 메뉴 */
function failMenu(o) {
  menu([{ icon: 'send', label: '다시 보내기', run: () => resend(o) }, { icon: 'trash', label: '삭제', red: true, run: () => { drop(o); render(); } }]);
  if (o.err) toast(o.err, { red: true });
}

/* ---------- 메시지 동작 ---------- */
/** 반응 달기 (화면에 먼저 반영) */
function react(m, emoji) {
  const rx = {}, had = m.rx?.[emoji]?.includes(S.me.id);
  Object.entries(m.rx || {}).forEach(([k, v]) => { const l = v.filter(i => i !== S.me.id); if (l.length) rx[k] = l; });
  if (!had) (rx[emoji] ||= []).push(S.me.id);
  const id = cur.id, old = m.rx;
  m.rx = rx; merge(id, [m]); render();
  guard(async () => { try { await api('react', { roomId: id, seq: m.seq, emoji }); } catch (e) { m.rx = old; render(); throw e; } });
}
/** 길게 누르기/오른쪽 클릭 메뉴 */
function msgMenu(m, at) {
  if (!m?.seq || m.del || m.type === 'system') return;
  const mine = m.from === S.me.id, age = Date.now() - m.at;
  menu([
    { icon: 'reply', label: '답장', run: () => cur.comp.reply(m) },
    mine && m.type === 'text' && age < 900000 && { icon: 'pencil', label: '수정', run: () => cur.comp.edit(m) },
    m.text && { icon: 'copy', label: '글 복사', run: () => navigator.clipboard.writeText(m.text).then(() => toast('복사했어요.')) },
    m.file && { icon: 'download', label: '저장', run: () => download(m.file) },
    mine && age < 300000 && { icon: 'trash', label: '모두에게서 삭제', red: true, run: () => del(m) },
  ], at, close => h('div.emos', EMOJIS.map(e => h('button', { class: m.rx?.[e]?.includes(S.me.id) ? 'on' : '', onclick: () => { close(); react(m, e); } }, e))));
}
/** 모두에게서 삭제 */
async function del(m) {
  const id = cur.id;
  if (!await confirmBox('메시지 삭제', '모두에게서 이 메시지를 삭제할까요? 되돌릴 수 없어요.', '삭제', true)) return;
  await guard(() => api('deleteMessage', { roomId: id, seq: m.seq }));
  kick();
}
/** 어떤 메시지로 이동해서 반짝이기 */
async function jump(seq) {
  const c = cur;
  for (let i = 0; i < 12 && cur === c && !c.inner.querySelector(`[data-s="${seq}"]`) && ent(c.id).more; i++) { c.loading = false; await older(c); }
  const el = cur === c && c.inner.querySelector(`[data-s="${seq}"]`);
  if (!el) return toast('메시지를 찾을 수 없어요.');
  el.scrollIntoView({ block: 'center', behavior: 'smooth' });
  el.classList.add('flash');
  setTimeout(() => el.classList.remove('flash'), 1600);
}
/** 방 안 검색 */
function searchBox(c) {
  const res = h('div'), inp = h('input.box', { type: 'search', placeholder: '대화에서 찾을 말', enterKeyHint: 'search' });
  const s = sheet({ title: '대화 검색', body: [h('form', { onsubmit: async e => {
    e.preventDefault();
    if (!inp.value.trim()) return;
    res.replaceChildren(h('div.spin'));
    const d = await guard(() => api('searchMessages', { roomId: c.id, q: inp.value.trim() }));
    res.replaceChildren(...(d?.msgs.length ? d.msgs.map(m => h('button.row', { onclick: () => { s.close(); setTimeout(() => jump(m.seq), 250); } }, avatar(user(m.from), 36), h('span.grow', h('b', user(m.from).name), h('small', m.text.slice(0, 120))), h('small', hm(m.at)))) : [h('p.muted', { style: { padding: '20px 0', textAlign: 'center' } }, '찾은 메시지가 없어요.')]));
  } }, inp), res] });
  setTimeout(() => inp.focus(), 100);
}

/* ---------- 손동작 ---------- */
/** 메시지 길게 누르기, 왼쪽으로 밀어 답장, 오른쪽으로 밀어 나가기 */
function gestures(c) {
  const row = e => e.target.closest?.('.msg');
  let sx, sy, mode, el, t0, lock;
  longPress(c.list, e => { const x = row(e); if (x && mode !== 'x' && !e.target.closest('a')) msgMenu(x._m, e.touches ? null : e); });
  c.el.addEventListener('touchstart', e => {
    mode = null; lock = e.touches.length > 1 || e.target.closest('pre, textarea, .acp');
    sx = e.touches[0].clientX; sy = e.touches[0].clientY; t0 = e.timeStamp; el = row(e);
    if (sx < 24 && isMobile() && !e.target.closest('button')) e.preventDefault(); // iOS 기본 뒤로 밀기와 겹치지 않게
  }, { passive: false });
  c.el.addEventListener('touchmove', e => {
    if (lock || !isMobile()) return;
    const dx = e.touches[0].clientX - sx, dy = e.touches[0].clientY - sy, main = c.el.parentElement;
    if (!mode && Math.hypot(dx, dy) > 10) mode = Math.abs(dx) > Math.abs(dy) * 1.6 ? (dx > 0 ? 'back' : el?._m?.seq && !el._m.del && el._m.type !== 'system' ? 'x' : 'no') : 'no';
    if (mode === 'back') { main.classList.add('drag'); main.style.transform = `translateX(${Math.max(0, dx)}px)`; }
    if (mode === 'x') el.style.transform = `translateX(${Math.max(-76, Math.min(0, dx))}px)`;
  }, { passive: true });
  const end = e => {
    const dx = e.changedTouches[0].clientX - sx, main = c.el.parentElement;
    if (mode === 'back' && main) { main.classList.remove('drag'); main.style.transform = ''; if (dx > innerWidth * .3 || dx / (e.timeStamp - t0) > .5) emit('close-room'); }
    if (mode === 'x') { el.style.transition = 'transform .2s'; el.style.transform = ''; const x = el; setTimeout(() => { x.style.transition = ''; }, 220); if (dx < -56) { navigator.vibrate?.(10); c.comp.reply(x._m); } }
    mode = null;
  };
  c.el.addEventListener('touchend', end); c.el.addEventListener('touchcancel', end);
}
/** PC: 메시지에 마우스를 올리면 나오는 도구 */
function hoverTools(c) {
  if (isTouch) return;
  let bar, target;
  const hide = () => { bar?.remove(); target = null; };
  c.inner.addEventListener('mouseover', e => {
    const x = e.target.closest('.msg');
    if (!x || x === target || !x._m?.seq || x._m.del) return;
    hide(); target = x;
    const m = x._m, b = (ic, label, run) => h('button', { title: label, 'aria-label': label, onclick: run }, ic);
    bar = h('div.tools', { style: { top: '-14px' } }, ['👍', '❤️', '😂'].map(em => b(em, '반응 ' + em, () => react(m, em))), b(icon('reply', 18), '답장', () => c.comp.reply(m)),
      m.from === S.me.id && m.type === 'text' && Date.now() - m.at < 900000 ? b(icon('pencil', 18), '수정', () => c.comp.edit(m)) : null, b(icon('more', 18), '더보기', e => msgMenu(m, e)));
    x.append(bar);
  });
  c.list.addEventListener('mouseleave', hide);
}
/** 파일 끌어다 놓기 */
function dropZone(c) {
  let over;
  c.el.addEventListener('dragover', e => { if (![...e.dataTransfer.types].includes('Files')) return; e.preventDefault(); if (!over) c.el.append(over = h('div.drop', '여기에 놓아 파일 보내기')); });
  c.el.addEventListener('dragleave', e => { if (!c.el.contains(e.relatedTarget)) { over?.remove(); over = null; } });
  c.el.addEventListener('drop', e => { e.preventDefault(); over?.remove(); over = null; addFiles(c.id, [...e.dataTransfer.files]); });
}

/* ---------- 이벤트 연결 ---------- */
on('msgs', id => {
  if (cur?.id !== id) return;
  const last = cur.inner.lastChild, n = cur.inner.childNodes.length;
  const before = cur.last || 0, list = ent(id).list, top = list.at(-1)?.seq || 0;
  if (before && top > before && !cur.stick) cur.fresh += list.filter(m => m.seq > before && m.from !== S.me.id).length;
  cur.last = top;
  const mine = S.outbox.some(o => o.roomId === id && Date.now() - o.at < 300);
  render();
  if (cur.stick || mine) toBottom();
  paintNew(cur);
  head(cur);
});
on('rooms', () => { if (cur && S.rooms.has(cur.id)) { head(cur); render(); } });
on('online', () => cur && head(cur));
on('typing', () => cur && paintTyping(cur));
on('reload', id => cur?.id === id && load(cur));
