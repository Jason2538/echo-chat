// 실시간 동기화(폴링)와 보내기 대기열
import { S, prefs, emit, on, ent, merge, idb, saveBoot, user, roomName } from './store.js';
import { api } from './api.js';
import { toast } from './ui/layers.js';
import { avatar } from './ui/dom.js';

let timer = null, running = false, again = false, fails = 0, lastAct = Date.now(), started = false;

/** 다음 확인까지 기다릴 시간 (상황에 맞게 조절) */
function interval() {
  if (fails) return Math.min(30000, 1500 * 2 ** fails);
  const base = S.room ? 1500 : 4000, idle = Date.now() - lastAct;
  return idle < 120000 ? base : Math.min(10000, base + (idle - 120000) / 15); // 2분 쉬면 서서히 10초까지
}
/** 지금 바로 확인 */
export function kick() { if (!started) return; clearTimeout(timer); run(); }
/** 동기화 시작/중지 */
export function startSync() { started = true; fails = 0; kick(); pump(); }
export function stopSync() { started = false; clearTimeout(timer); S.userVer = 0; }

/** 한 번 확인하고 다음을 예약 */
async function run() {
  if (!started || document.hidden) return;
  if (running) { again = true; return; }
  running = true; again = false;
  const rid = S.room, e = rid && ent(rid), ready = e?.loaded;
  try {
    const d = await api('sync', {
      knownUserVer: S.userVer, visible: true, friends: !rid,
      ...(ready ? { openRoomId: rid, knownRoomVer: e.ver, lastSeq: e.list.at(-1)?.seq || 0 } : {}),
    }, { timeout: 20000, tries: 1 });
    if (!started) { running = false; return; }
    fails = 0;
    if (S.slow) { S.slow = false; emit('net'); pump(); }
    apply(d, ready ? rid : null);
  } catch (x) {
    if (x.code === 'FORBIDDEN' || x.code === 'NO_ROOM') { S.userVer = 0; if (S.room === rid) emit('close-room'); }
    else if (x.code !== 'AUTH') { fails = Math.min(5, fails + 1); if (fails > 1 && !S.slow) { S.slow = true; emit('net'); } }
  }
  running = false;
  if (!started) return;
  clearTimeout(timer);
  timer = setTimeout(run, again && !fails ? 50 : interval());
}

/** 서버에서 받은 변경분을 화면에 반영 */
function apply(d, rid) {
  if (d.users) Object.assign(S.users, d.users);
  if (d.rooms) {
    const old = S.rooms, first = !S.userVer;
    S.rooms = new Map(d.rooms.map(r => [r.id, r]));
    S.servers = new Map(d.servers.map(s => [s.id, s]));
    if (S.users[S.me.id]) S.me = S.users[S.me.id];
    d.rooms.forEach(r => {
      const o = old.get(r.id);
      // 내가 방금 읽은 위치가 서버보다 앞서면 그대로 둔다
      if (o && o.read > r.read) r.read = Math.min(o.read, r.lastSeq);
      if (!first && r.id !== S.room && !r.muted && r.lastSeq > (o?.lastSeq || 0) && r.lastSeq > r.read) banner(r);
    });
    S.userVer = d.userVer;
    saveBoot();
    emit('rooms');
    if (S.room && !S.rooms.has(S.room)) emit('close-room');
  }
  if (d.room) { const o = S.rooms.get(d.room.id); if (o && o.read > d.room.read) d.room.read = o.read; S.rooms.set(d.room.id, d.room); }
  if (rid && d.roomVer) {
    const e = ent(rid);
    if (d.gap) { e.loaded = false; emit('reload', rid); }
    else { e.ver = d.roomVer; merge(rid, d.msgs); if (d.msgs) emit('msgs', rid); }
  }
  const t = rid === S.room ? d.typing || [] : [];
  if (t.join() !== S.typing.join()) { S.typing = t; emit('typing'); }
  const onl = new Set(d.online || []);
  if (onl.size !== S.online.size || [...onl].some(i => !S.online.has(i))) { S.online = onl; emit('online'); }
}

/** 앱이 열려 있을 때 다른 방에 온 메시지 알림 */
function banner(r) {
  const p = r.type === 'dm' ? user(r.members.find(m => m.u !== S.me.id)?.u) : { id: r.id, name: roomName(r), avatar: r.avatar };
  const sv = r.server && S.servers.get(r.server);
  toast(prefs.hide ? '새 메시지' : r.preview, { title: sv ? `${sv.name}  #${r.title}` : roomName(r), av: avatar(p, 36), ms: 4000, run: () => emit('open', r.id) });
  ding();
}
let ac;
/** 짧고 부드러운 "띵" 소리 (직접 합성) */
export function ding() {
  if (!prefs.sound) return;
  try {
    ac ||= new AudioContext();
    if (ac.state === 'suspended') ac.resume();
    [[880, 0], [1318.5, .09]].forEach(([f, t]) => {
      const o = ac.createOscillator(), g = ac.createGain(), s = ac.currentTime + t;
      o.type = 'sine'; o.frequency.value = f;
      g.gain.setValueAtTime(0, s); g.gain.linearRampToValueAtTime(.16, s + .012); g.gain.exponentialRampToValueAtTime(.0001, s + .45);
      o.connect(g).connect(ac.destination); o.start(s); o.stop(s + .5);
    });
  } catch {}
}

/* ---------- 보내기 대기열 ---------- */
let pumping = false, retry;
/** 텍스트 보내기: 바로 화면에 띄우고 뒤에서 전송 */
export function sendText(roomId, text, reply) {
  const o = { cid: crypto.randomUUID(), roomId, text, reply: reply || 0, at: Date.now(), state: 'wait' };
  S.outbox.push(o);
  idb.set('outbox', o.cid, o);
  emit('msgs', roomId);
  pump();
}
/** 대기열을 순서대로 전송 */
export async function pump() {
  if (pumping || !S.token) return;
  pumping = true;
  clearTimeout(retry);
  let o;
  while ((o = S.outbox.find(x => x.state === 'wait'))) {
    try {
      const d = await api('send', { roomId: o.roomId, text: o.text, clientMsgId: o.cid, replyToSeq: o.reply });
      drop(o);
      merge(o.roomId, [d.msg]);
      const r = S.rooms.get(o.roomId);
      if (r && d.msg.seq > r.lastSeq) Object.assign(r, { lastSeq: d.msg.seq, read: d.msg.seq, preview: o.text.replace(/\s+/g, ' ').slice(0, 100), at: d.msg.at });
      emit('msgs', o.roomId); emit('rooms');
    } catch (x) {
      if (['NET', 'BUSY', 'SERVER', 'RATE_LIMIT'].includes(x.code)) { retry = setTimeout(pump, 4000); break; }
      o.state = 'fail'; o.err = x.message;
      idb.set('outbox', o.cid, o);
      emit('msgs', o.roomId);
    }
  }
  pumping = false;
}
/** 대기열에서 제거 */
export function drop(o) { S.outbox = S.outbox.filter(x => x !== o); idb.del('outbox', o.cid); }
/** 실패한 메시지 다시 보내기 */
export function resend(o) { o.state = 'wait'; emit('msgs', o.roomId); pump(); }

/* ---------- 상황 감지 ---------- */
['pointerdown', 'keydown', 'touchstart'].forEach(ev => addEventListener(ev, () => { const idle = Date.now() - lastAct > 120000; lastAct = Date.now(); if (idle) kick(); }, { passive: true }));
document.addEventListener('visibilitychange', () => {
  if (!started) return;
  if (document.hidden) { clearTimeout(timer); api('typing', { leaving: true, roomId: S.room || '', on: false }, { tries: 1 }).catch(() => {}); }
  else { lastAct = Date.now(); fails = 0; kick(); pump(); }
});
addEventListener('online', () => { fails = 0; kick(); pump(); });
addEventListener('offline', () => { S.slow = true; fails = Math.max(fails, 2); emit('net'); });
on('room-loaded', kick);
