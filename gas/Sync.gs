/** 실시간 동기화: 캐시의 버전 번호만 비교해서 빠르게 응답한다 */

/** 버전 읽기 (없으면 새로 만든다) */
function ver_(k) {
  let v = Number(cache_().get('ver:' + k));
  if (!v) { v = Date.now(); cache_().put('ver:' + k, String(v), CACHE_MAX); }
  return v;
}
/** 방 버전 올리기 */
function bumpRoom_(roomId) { bump_(['ver:room:' + roomId]); }
/** 사용자들 버전 올리기 */
function bumpUsers_(ids) { bump_(ids.filter((v, i) => ids.indexOf(v) === i).map(i => 'ver:user:' + i)); }
/** 버전 여러 개를 한 번에 올리기 */
function bump_(keys) {
  if (!keys.length) return;
  const old = cache_().getAll(keys), o = {};
  keys.forEach(k => { o[k] = String(Math.max(Date.now(), Number(old[k] || 0) + 1)); });
  cache_().putAll(o, CACHE_MAX);
}

/** 변화 확인: {knownUserVer, openRoomId, knownRoomVer, lastSeq, visible} */
function sync_(p, uid) {
  const rid = typeof p.openRoomId === 'string' ? p.openRoomId : '';
  const uk = 'ver:user:' + uid, rk = 'ver:room:' + rid, tk = 'typing:' + rid;
  // 온라인 표시: 최근 15초 안에 앱을 보고 있던 사람
  const who = rid ? active_(myRoom_(rid, uid)).map(m => m.userId) : p.friends ? friendRows_(uid).map(f => f.id) : [];
  const got = cache_().getAll((rid ? [uk, rk, tk] : [uk]).concat(who.map(i => 'viewing:' + i)));
  if (p.visible) cache_().put('viewing:' + uid, rid || '-', 15);
  const out = { userVer: Number(got[uk]) || ver_('user:' + uid) };
  if (who.length) out.online = who.filter(i => got['viewing:' + i] || i === uid);
  let same = out.userVer === p.knownUserVer;
  if (rid) {
    out.roomVer = Number(got[rk]) || ver_('room:' + rid);
    out.typing = typingList_(got[tk], uid);
    if (out.roomVer !== p.knownRoomVer) {
      same = false;
      const last = Number(p.lastSeq) || 0, known = Number(p.knownRoomVer) || 0;
      const r = myRoom_(rid, uid), rec = recent_(rid);
      // 놓친 메시지가 캐시 범위를 넘으면 처음부터 다시 받게 한다
      out.gap = !!(last && rec.length && rec[0].seq > last + 1);
      const mods = (cget_('mod:' + rid) || []).filter(m => m.mv >= known);
      out.msgs = visible_(r, mods.concat(rec.filter(m => m.seq > last || m.mv >= known)));
      out.room = roomView_(r, uid);
    }
  }
  if (out.userVer !== p.knownUserVer) Object.assign(out, listRooms_({}, uid));
  if (same) out.unchanged = true;
  return out;
}

/** 입력 중인 사람 목록 (나 제외) */
function typingList_(json, uid) {
  if (!json) return [];
  const o = JSON.parse(json), now = Date.now();
  return Object.keys(o).filter(k => k !== uid && o[k] > now);
}
/** 입력 중 상태 저장 (속도 우선, 잠금 없음) */
function setTyping_(roomId, uid, on) {
  const k = 'typing:' + roomId, o = cget_(k) || {}, now = Date.now();
  if (!on && !o[uid]) return;
  Object.keys(o).forEach(i => { if (o[i] < now) delete o[i]; });
  if (on) o[uid] = now + 6000; else delete o[uid];
  cput_(k, o, 15);
}
/** 입력 중 알림. 앱이 숨겨지면 leaving으로 "보는 중" 표시도 지운다 */
function typing_(p, uid) {
  if (p.leaving) cache_().remove('viewing:' + uid);
  if (!p.roomId) return;
  myRoom_(p.roomId, uid);
  setTyping_(p.roomId, uid, !!p.on);
}

/** 읽음 처리 (커지는 방향으로만) */
function markRead_(p, uid) {
  const r0 = myRoom_(p.roomId, uid), seq = Math.min(Number(p.seq) || 0, r0.lastSeq);
  if (seq <= r0.me.lastReadSeq) return;
  withLock_(() => {
    const r = room_(p.roomId), m = r.members.filter(x => x.userId === uid)[0];
    if (seq <= m.lastReadSeq) return;
    m.lastReadSeq = seq;
    update_('RoomMembers', m._row, { lastReadSeq: seq });
    saveRoom_(r);
    bumpRoom_(p.roomId);
    bumpUsers_([uid]);
  });
}
