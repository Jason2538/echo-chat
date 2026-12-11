// 앱 시작점: 화면 배치와 이동
import { S, on, emit, idb, loadBoot, saveBoot, saveToken, wipe } from './store.js';
import { api, CFG } from './api.js';
import { h, icon, ib, avatar, isMobile } from './ui/dom.js';
import { pushLayer, closeAll, toast, guard } from './ui/layers.js';
import { startSync, stopSync, pump } from './sync.js';
import { drawRail, drawSide, channels, chats, total, badge } from './rooms.js';
import { mountChat, unmountChat } from './chat.js';
import { friendsPage, loadFriends } from './friends.js';
import { openSettings, settingsBody } from './settings.js';
import { showAuth } from './auth.js';
import { enablePush, pushState, refreshPush } from './push.js';

let ui = null, tab = 'home', roomLayer = null, wasMobile = isMobile();

/* ---------- 시작 ---------- */
async function boot() {
  S.token = localStorage.getItem('echochat.token') || await idb.get('kv', 'token') || null;
  if (!S.token) return showAuth();
  S.outbox = (await idb.all('outbox') || []).sort((a, b) => a.at - b.at);
  const cached = await loadBoot();
  if (cached) enter();
  try {
    const d = await api('me');
    S.me = d.user; S.admin = d.admin;
    S.users[S.me.id] = S.me;
    if (!cached) enter();
  } catch (e) {
    if (e.code === 'AUTH') return;
    if (!cached) document.getElementById('app').replaceChildren(h('div.auth', h('div.empty', h('img', { src: 'assets/illustrations/offline.svg', alt: '' }), h('b', '연결할 수 없어요'), h('span', e.message), h('button.btn', { onclick: () => location.reload() }, '다시 시도'))));
  }
}
/** 로그인된 뒤 메인 화면 띄우기 */
function enter() {
  layout();
  startSync();
  loadFriends().catch(() => {});
  refreshPush();
  const q = new URLSearchParams(location.search).get('room');
  if (q) { history.replaceState(history.state, '', location.pathname); if (S.rooms.has(q)) openRoom(q); else pendingOpen = q; }
}
let pendingOpen = null; // 알림을 눌러 들어왔지만 아직 목록에 없는 방

on('login', async joined => {
  S.users[S.me.id] = S.me;
  idb.set('kv', 'token', S.token);
  enter();
  if (pushState() === 'off') setTimeout(() => toast('새 메시지 알림을 받아볼까요?', { btn: '알림 켜기', ms: 10000, run: () => guard(async () => { await enablePush(); toast('알림을 켰어요.'); }) }), 1200);
});
let leaving = false;
on('logout', async () => {
  if (leaving) return;
  leaving = true;
  stopSync(); unmountChat(); closeAll();
  roomLayer = null; ui = null;
  await wipe();
  location.replace(location.pathname);
});

/* ---------- 배치 ---------- */
/** 큰 틀 만들기 */
function layout() {
  ui = { rail: h('nav.rail.scroll', { 'aria-label': '서버' }), side: h('aside.side'), list: h('div', { style: { display: 'flex', flexDirection: 'column', flex: 1, minHeight: 0 } }), me: h('div.up'), main: h('main.main'), tabs: h('nav.tabbar'), net: h('div.net.hide', { role: 'status' }, '연결 중…') };
  ui.side.append(ui.list, ui.me);
  ui.shell = h('div.shell');
  document.getElementById('app').replaceChildren(ui.shell);
  arrange(); paint(); drawMain();
}
/** 휴대폰 탭에 따라 왼쪽 영역 구성 */
function arrange() {
  const m = isMobile();
  ui.page = !m || tab === 'home' ? null : tab === 'friends' ? friendsPage() : h('section.page', h('header', h('b', '나')), h('div.sc.scroll', { style: { display: 'block' } }, settingsBody()));
  ui.page?.classList.add('tab');
  ui.shell.classList.toggle('tabpage', !!ui.page);
  ui.shell.replaceChildren(...(ui.page ? [ui.page] : [ui.rail, ui.side]), ui.main, ui.tabs, ui.net);
  ui.shell.classList.toggle('room', !!S.room);
}
/** 왼쪽 목록·탭·배지 다시 그리기 */
function paint() {
  if (!ui || !S.me) return;
  if (S.sel !== 'home' && !S.servers.has(S.sel) && S.userVer) S.sel = 'home';
  drawRail(ui.rail);
  const top = ui.list.querySelector('.list')?.scrollTop || 0;
  drawSide(ui.list);
  ui.list.querySelector('.list').scrollTop = top;
  ui.me.replaceChildren(h('button.row.grow', { style: { minHeight: '44px', padding: '4px 6px' }, onclick: openSettings }, avatar(S.me, 34, true), h('span.grow', h('b.ell', S.me.name), h('small.ell', S.me.status || '온라인'))), ib('gear', '설정', openSettings));
  const n = total([...S.rooms.values()]);
  ui.tabs.replaceChildren(...[['home', 'home', '홈'], ['friends', 'friends', '친구'], ['me', 'user', '나']].map(([k, ic, t]) => h('button', { class: tab === k ? 'on' : '', onclick: () => { tab = k; arrange(); paint(); } }, icon(ic, 24), t, k === 'home' ? badge(n) : null)));
  document.title = n ? `(${n}) Echo` : 'Echo';
  if (navigator.setAppBadge) (n ? navigator.setAppBadge(n) : navigator.clearAppBadge()).catch(() => {});
}
let paintQ = false;
/** 여러 변경을 모아 한 번만 그리기 */
function paintSoon() { if (!paintQ) { paintQ = true; requestAnimationFrame(() => { paintQ = false; paint(); }); } }

/** 가운데 영역 (방이 없을 때) */
function drawMain() {
  if (S.room) return;
  unmountChat();
  ui.friends = null;
  if (isMobile()) return;
  if (S.sel === 'home') ui.main.replaceChildren(ui.friends = friendsPage());
  else ui.main.replaceChildren(h('div.empty', h('img', { src: 'assets/illustrations/empty.svg', alt: '' }), h('b', '채널을 골라 주세요')));
}

/* ---------- 이동 ---------- */
/** 방 열기 */
export function openRoom(id) {
  const r = S.rooms.get(id);
  if (!r || !ui) return;
  closeAll(); // 열려 있던 창과 이전 방을 닫는다
  roomLayer = null;
  if (S.room === id) S.room = null;
  S.room = id; S.typing = [];
  S.sel = r.server || 'home';
  if (r.server) localStorage.setItem('echochat.last.' + r.server, id);
  if (tab !== 'home' && isMobile()) { tab = 'home'; arrange(); }
  mountChat(ui.main, id);
  ui.shell.classList.add('room');
  if (isMobile()) roomLayer = pushLayer(leaveRoomView);
  paint();
  startSync();
}
/** 방 화면 닫기 */
function leaveRoomView() {
  if (!S.room) return;
  S.room = null; roomLayer = null;
  ui?.shell.classList.remove('room');
  const keep = isMobile();
  setTimeout(() => { if (!S.room && ui) drawMain(); }, keep ? 330 : 0);
  paint();
}
on('close-room', () => { const f = roomLayer; if (f) f(); else leaveRoomView(); });
on('open', id => openRoom(id));
on('select', id => {
  S.sel = id;
  if (tab !== 'home') { tab = 'home'; arrange(); }
  if (!isMobile()) {
    const list = id === 'home' ? [] : channels(id), last = localStorage.getItem('echochat.last.' + id);
    const go = list.find(r => r.id === last) || list[0];
    if (go) return openRoom(go.id);
    if (S.room) leaveRoomView();
    drawMain();
  }
  paint();
});
on('friends-page', () => { if (isMobile()) { tab = 'friends'; arrange(); paint(); } else emit('select', 'home'); });
on('settings', () => { if (isMobile()) { tab = 'me'; if (S.room) emit('close-room'); arrange(); paint(); } else openSettings(); });

/* ---------- 변경 알림 연결 ---------- */
on('rooms', () => { paintSoon(); if (pendingOpen && S.rooms.has(pendingOpen)) { const id = pendingOpen; pendingOpen = null; openRoom(id); } });
on('msgs', paintSoon);
const redrawFriends = () => { (ui?.page?._draw || ui?.friends?._draw)?.(); saveBoot(); };
on('friends', redrawFriends);
on('online', () => { paintSoon(); (ui?.page?._draw || ui?.friends?._draw)?.(); });
on('net', () => ui?.net.classList.toggle('hide', !S.slow));
// 화면 회전 등으로 휴대폰/PC 배치가 바뀌면 다시 배치
addEventListener('resize', () => {
  if (!ui || isMobile() === wasMobile) return;
  wasMobile = isMobile();
  if (S.room && wasMobile && !roomLayer) roomLayer = pushLayer(leaveRoomView);
  if (!wasMobile && roomLayer) { roomLayer = null; }
  if (!wasMobile) tab = 'home';
  arrange(); paint(); drawMain();
});

/* ---------- 휴대폰 키보드: 입력창이 가려지지 않게 높이 맞추기 ---------- */
const vv = window.visualViewport;
function fitHeight() {
  document.documentElement.style.setProperty('--vh', vv.height + 'px');
  // 키보드가 올라오면 아래 안전 여백은 필요 없다
  document.documentElement.style.setProperty('--sb', innerHeight - vv.height > 120 ? '0px' : 'env(safe-area-inset-bottom, 0px)');
  scrollTo(0, 0);
}
if (vv) { vv.addEventListener('resize', fitHeight); vv.addEventListener('scroll', () => scrollTo(0, 0)); }

/* ---------- 서비스워커 ---------- */
if ('serviceWorker' in navigator && (!CFG.DEV || location.search.includes('sw'))) {
  navigator.serviceWorker.register('sw.js').then(reg => {
    const ask = w => toast('새 버전이 있어요', { btn: '새로고침', ms: 0, run: () => w.postMessage('skip') });
    if (reg.waiting && navigator.serviceWorker.controller) ask(reg.waiting);
    reg.addEventListener('updatefound', () => { const w = reg.installing; w.addEventListener('statechange', () => { if (w.state === 'installed' && navigator.serviceWorker.controller) ask(w); }); });
    setInterval(() => reg.update().catch(() => {}), 3600000);
  });
  let had = !!navigator.serviceWorker.controller;
  navigator.serviceWorker.addEventListener('controllerchange', () => { if (had) location.reload(); had = true; });
  navigator.serviceWorker.addEventListener('message', e => { if (e.data?.open) { if (S.rooms.has(e.data.open)) openRoom(e.data.open); else pendingOpen = e.data.open; } });
}
boot();
