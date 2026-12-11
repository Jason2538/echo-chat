// 앱 상태 + IndexedDB 저장소 + 이벤트 버스

/** 앱 전체 상태 */
export const S = {
  token: null, me: null, admin: false,
  rooms: new Map(), servers: new Map(), users: {}, friends: [],
  online: new Set(), typing: [], userVer: 0,
  sel: 'home',      // 선택한 서버 ID 또는 'home'
  room: null,       // 열린 방 ID
  msgs: new Map(),  // 방 ID → {list, more, cursor, ver, loaded}
  outbox: [], jobs: [], slow: false,
};

/* ---------- 설정 (localStorage) ---------- */
export const prefs = Object.assign({ theme: 'dark', font: '1', sound: true, hide: false, hq: true }, JSON.parse(localStorage.getItem('echochat.prefs') || '{}'));
/** 설정 저장 + 화면에 적용 */
export function setPref(k, v) {
  prefs[k] = v;
  localStorage.setItem('echochat.prefs', JSON.stringify(prefs));
  document.documentElement.dataset.theme = prefs.theme;
  document.documentElement.dataset.font = prefs.font;
}

/* ---------- 이벤트 버스 ---------- */
const subs = {};
export const on = (ev, fn) => { (subs[ev] ||= []).push(fn); };
export const emit = (ev, ...a) => (subs[ev] || []).forEach(f => f(...a));

/* ---------- IndexedDB ---------- */
let dbp;
/** DB 열기 */
function db() {
  return dbp ||= new Promise((ok, no) => {
    const r = indexedDB.open('echo-chat', 1);
    r.onupgradeneeded = () => ['kv', 'msgs', 'outbox', 'uploads'].forEach(s => r.result.createObjectStore(s));
    r.onsuccess = () => ok(r.result);
    r.onerror = () => no(r.error);
  });
}
/** 저장소 작업 하나 실행 (실패해도 앱은 계속 동작) */
async function tx(store, mode, fn) {
  try {
    const d = await db();
    return await new Promise((ok, no) => {
      const t = d.transaction(store, mode), r = fn(t.objectStore(store));
      t.oncomplete = () => ok(r?.result);
      t.onerror = () => no(t.error);
    });
  } catch (e) { console.warn('IndexedDB', e); }
}
export const idb = {
  get: (s, k) => tx(s, 'readonly', o => o.get(k)),
  all: s => tx(s, 'readonly', o => o.getAll()),
  set: (s, k, v) => tx(s, 'readwrite', o => o.put(v, k)),
  del: (s, k) => tx(s, 'readwrite', o => o.delete(k)),
  clear: s => tx(s, 'readwrite', o => o.clear()),
};

/* ---------- 메시지 보관 ---------- */
/** 방의 메시지 상자 */
export function ent(id) {
  if (!S.msgs.has(id)) S.msgs.set(id, { list: [], more: true, cursor: null, ver: 0, loaded: false });
  return S.msgs.get(id);
}
/** 새로 받은 메시지를 순서대로 합친다 */
export function merge(id, arr) {
  if (!arr?.length) return;
  const e = ent(id), m = new Map(e.list.map(x => [x.seq, x]));
  arr.forEach(x => m.set(x.seq, x));
  e.list = [...m.values()].sort((a, b) => a.seq - b.seq);
  saveSoon(id);
}
const pending = new Set();
/** 최근 100개를 잠시 후 저장 (오프라인에서 보기 위해) */
function saveSoon(id) {
  if (pending.has(id)) return;
  pending.add(id);
  setTimeout(() => { pending.delete(id); if (S.me) idb.set('msgs', id, ent(id).list.slice(-100)); }, 800);
}
/** 방·친구 목록 저장 */
export function saveBoot() {
  idb.set('kv', 'boot', { me: S.me, admin: S.admin, rooms: [...S.rooms.values()], servers: [...S.servers.values()], users: S.users, friends: S.friends });
}
/** 저장된 목록으로 화면 먼저 띄우기 */
export async function loadBoot() {
  const b = await idb.get('kv', 'boot');
  if (!b?.me) return false;
  S.me = b.me; S.admin = b.admin; S.users = b.users || {}; S.friends = b.friends || [];
  S.rooms = new Map(b.rooms.map(r => [r.id, r]));
  S.servers = new Map(b.servers.map(s => [s.id, s]));
  return true;
}
/** 토큰 저장 (IndexedDB + localStorage 백업) */
export function saveToken(t) {
  S.token = t;
  if (t) { localStorage.setItem('echochat.token', t); idb.set('kv', 'token', t); }
  else { localStorage.removeItem('echochat.token'); idb.del('kv', 'token'); }
}
/** 로그아웃: 이 기기의 모든 기록 삭제 */
export async function wipe() {
  S.me = null;
  saveToken(null);
  localStorage.removeItem('echochat.fcm');
  await Promise.all(['kv', 'msgs', 'outbox', 'uploads'].map(s => idb.clear(s)));
  if (navigator.clearAppBadge) navigator.clearAppBadge().catch(() => {});
}

/* ---------- 편의 함수 ---------- */
export const user = id => S.users[id] || { id, name: '알 수 없음', gone: true };
/** 1:1 방의 상대 */
export const peer = r => user((r.members.find(m => m.u !== S.me.id) || {}).u);
/** 화면에 보일 방 이름 */
export function roomName(r) {
  if (r.type === 'dm') return peer(r).name;
  if (r.title) return r.title;
  return r.members.filter(m => m.u !== S.me.id).map(m => user(m.u).name).join(', ') || '빈 그룹';
}
export const unread = r => (r.id === S.room && !document.hidden ? 0 : Math.max(0, r.lastSeq - r.read));
