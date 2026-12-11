/** 메시지 저장 · 조회 · 수정 · 삭제 · 반응 */

const RECENT = 100;           // 캐시에 두는 최근 메시지 수
const ROTATE_ROWS = 200000;   // 이 줄 수를 넘으면 새 시트로
const EMOJIS = ['❤️', '👍', '😂', '😮', '😢', '🙏'];

/** 메시지 스프레드시트 ID 목록 (오래된 것부터) */
function msgBooks_() { return JSON.parse(prop_('MSG_BOOKS') || '[]'); }
/** n번째 메시지 시트 */
function msgSheet_(n) { return book_(msgBooks_()[n]).getSheetByName('Messages'); }

/** 시트 줄 → 화면용 메시지 (b=시트 번호, w=줄 번호, mv=변경 시각) */
function msgView_(m, b, rx) {
  const o = { seq: m.seq, id: m.messageId, cid: m.clientMsgId, from: m.senderId, type: m.type, text: m.text, at: m.createdAt, mv: 0, b: b, w: m._row };
  if (m.fileId) o.file = { id: m.fileId, name: m.fileName, size: m.fileSize, mime: m.mimeType };
  if (m.replyToSeq) o.reply = m.replyToSeq;
  if (m.editedAt) o.ed = 1;
  if (m.deletedAt) { o.del = 1; o.text = ''; delete o.file; }
  else if (rx) o.rx = rx;
  return o;
}
/** 방의 반응을 {seq: {이모지: [userId]}}로 */
function reactionMap_(roomId) {
  const o = {};
  find_('Reactions', 'roomId', roomId).forEach(r => {
    const s = o[r.seq] = o[r.seq] || {};
    (s[r.emoji] = s[r.emoji] || []).push(r.userId);
  });
  return o;
}

/** 시트를 뒤에서부터 1000줄씩 훑어 조건에 맞는 메시지를 모은다.
    cursor "시트번호:줄" 앞쪽부터 시작. 반환 {msgs(오래된 순), cursor(null이면 끝)} */
function scan_(roomId, cursor, limit, test) {
  const n = msgBooks_().length, w = COLS.Messages.length, found = [];
  let b = n - 1, row = 0;
  if (cursor) { const c = String(cursor).split(':'); b = Math.min(n - 1, Number(c[0]) || 0); row = Number(c[1]) || 0; }
  for (let k = 0; k < 12 && b >= 0 && found.length < limit; k++) {
    const sh = msgSheet_(b);
    if (!row) row = sh.getLastRow() + 1;
    if (row <= 2) { b--; row = 0; continue; }
    const start = Math.max(2, row - 1000), vals = sh.getRange(start, 1, row - start, w).getValues();
    let i = vals.length - 1;
    for (; i >= 0 && found.length < limit; i--) {
      if (vals[i][0] !== roomId) continue;
      const m = decode_('Messages', vals[i], start + i);
      if (!test || test(m)) found.push({ m: m, b: b });
    }
    row = start + i + 1;
    if (row <= 2) { b--; row = 0; }
  }
  const rx = found.length ? reactionMap_(roomId) : {};
  return { msgs: found.reverse().map(f => msgView_(f.m, f.b, rx[f.m.seq])), cursor: b < 0 ? null : b + ':' + row };
}
/** 최근 메시지 (캐시 → 없으면 잠금 안에서 시트로부터 복구) */
function recent_(roomId) {
  const s = getBig_('mr:' + roomId);
  if (s) return JSON.parse(s);
  return withLock_(() => {
    const again = getBig_('mr:' + roomId);
    if (again) return JSON.parse(again);
    const now = Date.now(), list = scan_(roomId, null, RECENT).msgs;
    list.forEach(m => { m.mv = now; });
    saveRecent_(roomId, list);
    return list;
  });
}
/** 최근 메시지 캐시 저장 */
function saveRecent_(roomId, list) { putBig_('mr:' + roomId, JSON.stringify(list.slice(-RECENT))); }
/** 내부 위치 정보를 뺀 복사본 */
function clean_(m) { const o = Object.assign({}, m); delete o.b; delete o.w; return o; }
/** 내가 들어온 뒤의 메시지만 */
function visible_(r, list) { return list.filter(m => canSee_(r, m)).map(clean_); }
/** 그룹·1:1은 들어온 뒤의 메시지만, 채널은 지난 대화도 볼 수 있다 */
function canSee_(r, m) { return r.type === 'channel' || m.at >= r.me.joinedAt; }
/** seq로 메시지 찾기 */
function msgAt_(r, seq) {
  seq = Number(seq);
  const m = recent_(r.roomId).filter(x => x.seq === seq)[0]
    || (seq > 0 && seq <= r.lastSeq ? scan_(r.roomId, null, 1, x => x.seq === seq).msgs[0] : null);
  if (!m || !canSee_(r, m)) fail_('NO_MESSAGE', '메시지를 찾을 수 없어요.');
  return m;
}
/** 바뀐 메시지를 캐시에 반영하고 모두에게 알린다 (잠금 안에서) */
function changed_(r, m) {
  m.mv = Date.now();
  const list = recent_(r.roomId), i = list.findIndex(x => x.seq === m.seq);
  if (i >= 0) { list[i] = m; saveRecent_(r.roomId, list); }
  else cput_('mod:' + r.roomId, (cget_('mod:' + r.roomId) || []).concat([m]).slice(-20), 600);
  bumpRoom_(r.roomId);
}

/** 목록에 보일 미리보기 글 */
function preview_(type, text, fileName) {
  if (type === 'image') return '사진';
  if (type === 'video') return '동영상';
  if (type === 'file') return '파일: ' + fileName;
  return String(text).replace(/\s+/g, ' ').slice(0, 100);
}
/** 메시지 한 개 저장 (모든 전송의 공통 통로) */
function post_(roomId, uid, d) {
  const dupKey = d.cid ? 'cid:' + uid + d.cid : null;
  let msg, dup = false, r;
  withLock_(() => {
    r = room_(roomId);
    const old = dupKey && cache_().get(dupKey);
    if (old) {
      dup = true;
      r.me = r.members.filter(m => m.userId === uid)[0];
      msg = msgAt_(r, old);
      return;
    }
    const seq = r.lastSeq + 1, now = Math.max(Date.now(), r.lastMessageAt + 1), b = msgBooks_().length - 1;
    const row = {
      roomId: roomId, seq: seq, messageId: Utilities.getUuid(), clientMsgId: d.cid || '', senderId: uid, type: d.type, text: d.text || '',
      fileId: d.fileId || '', fileName: d.fileName || '', fileSize: d.fileSize || '', mimeType: d.mimeType || '', replyToSeq: d.replyToSeq || '', createdAt: now,
    };
    const before = recent_(roomId); // 새 줄을 넣기 전에 읽어야 중복되지 않는다
    row._row = append_('Messages', row, msgSheet_(b));
    msg = msgView_(row, b);
    msg.mv = now;
    r.lastSeq = seq; r.lastMessageAt = now; r.lastMessagePreview = preview_(d.type, d.text, d.fileName);
    update_('Rooms', r._row, { lastSeq: seq, lastMessagePreview: r.lastMessagePreview, lastMessageAt: now });
    r.members.forEach(m => {
      // 1:1에서 나갔던 상대는 새 메시지가 오면 다시 목록에 나타난다
      if (r.type === 'dm' && m.leftAt) {
        m.leftAt = 0; m.joinedAt = now;
        update_('RoomMembers', m._row, { joinedAt: now });
        update_('RoomMembers', m._row, { leftAt: '' });
        cache_().remove('ur:' + m.userId);
      }
      // 내가 보낸 것은 내가 읽은 것
      if (m.userId === uid && !m.leftAt) { m.lastReadSeq = seq; update_('RoomMembers', m._row, { lastReadSeq: seq }); }
    });
    saveRoom_(r);
    saveRecent_(roomId, before.concat([msg]));
    if (dupKey) cache_().put(dupKey, String(seq), 600);
    bumpRoom_(roomId);
    bumpUsers_(active_(r).map(m => m.userId));
  });
  if (!dup && d.type !== 'system') {
    try { pushMessage_(r, uid, r.lastMessagePreview); } catch (e) { console.error('푸시 실패: ' + e); }
  }
  return clean_(msg);
}
/** 안내 메시지 */
function system_(roomId, text, uid) { return post_(roomId, uid, { type: 'system', text: text }); }
/** 이 방에 보낼 수 있는지 확인 */
function canSend_(p, uid) {
  const r = myRoom_(p.roomId, uid);
  if (r.type === 'dm') {
    const o = r.members.filter(m => m.userId !== uid)[0];
    if (!o || user_(o.userId).gone) fail_('NO_USER', '탈퇴한 사용자예요.');
    if (isBlocked_(o.userId, uid) || isBlocked_(uid, o.userId)) fail_('BLOCKED', '메시지를 보낼 수 없는 상대예요.');
  }
  limit_('send' + uid + Math.floor(Date.now() / 60000), 60, 60, '메시지를 너무 빨리 보내고 있어요.');
  return r;
}

/** 텍스트 보내기 */
function send_(p, uid) {
  canSend_(p, uid);
  if (typeof p.text !== 'string' || !p.text.trim()) fail_('BAD_INPUT', '내용을 입력해 주세요.');
  if (p.text.length > 5000) fail_('BAD_INPUT', '메시지는 5,000자까지 보낼 수 있어요.');
  const m = post_(p.roomId, uid, { type: 'text', text: p.text, cid: str_(p.clientMsgId || '', '메시지 번호', 0, 60), replyToSeq: Number(p.replyToSeq) || 0 });
  setTyping_(p.roomId, uid, false);
  return { msg: m };
}
/** 이전 메시지 불러오기 */
function history_(p, uid) {
  const ver = ver_('room:' + p.roomId);
  const r = myRoom_(p.roomId, uid), limit = Math.min(50, Number(p.limit) || 50), before = Number(p.beforeSeq) || Infinity;
  const hit = recent_(p.roomId).filter(m => m.seq < before).slice(-limit);
  let list = hit, cursor = null;
  if (!hit.length && before > 1 && r.lastSeq) {
    const s = scan_(p.roomId, p.cursor, limit, m => m.seq < before);
    list = s.msgs; cursor = s.cursor;
  }
  const vis = visible_(r, list);
  const more = list.length ? list[0].seq > 1 && vis.length === list.length : !!cursor;
  return { msgs: vis, cursor: cursor, more: more, ver: ver };
}
/** 마지막 메시지의 목록 미리보기 바꾸기 (잠금 안에서) */
function refreshPreview_(roomId, seq, text) {
  const r = room_(roomId);
  if (r.lastSeq !== seq) return;
  r.lastMessagePreview = text;
  update_('Rooms', r._row, { lastMessagePreview: text });
  saveRoom_(r);
  bumpUsers_(active_(r).map(m => m.userId));
}
/** 메시지 수정 (15분 이내) */
function editMessage_(p, uid) {
  const r = myRoom_(p.roomId, uid);
  if (typeof p.text !== 'string' || !p.text.trim() || p.text.length > 5000) fail_('BAD_INPUT', '내용을 확인해 주세요.');
  withLock_(() => {
    const m = msgAt_(r, p.seq);
    if (m.from !== uid || m.type !== 'text' || m.del) fail_('FORBIDDEN', '수정할 수 없는 메시지예요.');
    if (Date.now() - m.at > 15 * 60000) fail_('TOO_LATE', '15분이 지나 수정할 수 없어요.');
    m.text = p.text; m.ed = 1;
    const sh = msgSheet_(m.b);
    update_('Messages', m.w, { text: p.text }, sh);
    update_('Messages', m.w, { editedAt: Date.now() }, sh);
    changed_(r, m);
    refreshPreview_(p.roomId, m.seq, preview_('text', m.text));
  });
}
/** 모두에게서 삭제 (5분 이내) */
function deleteMessage_(p, uid) {
  const r = myRoom_(p.roomId, uid);
  let fileId = '';
  withLock_(() => {
    const m = msgAt_(r, p.seq);
    if (m.from !== uid || m.type === 'system' || m.del) fail_('FORBIDDEN', '삭제할 수 없는 메시지예요.');
    if (Date.now() - m.at > 5 * 60000) fail_('TOO_LATE', '5분이 지나 모두에게서 삭제할 수 없어요.');
    fileId = m.file ? m.file.id : '';
    m.del = 1; m.text = ''; delete m.file; delete m.rx;
    const sh = msgSheet_(m.b);
    update_('Messages', m.w, { text: '', fileId: '', fileName: '' }, sh);
    update_('Messages', m.w, { deletedAt: Date.now() }, sh);
    changed_(r, m);
    refreshPreview_(p.roomId, m.seq, '삭제된 메시지입니다');
  });
  if (fileId) trashFile_(fileId);
}
/** 반응 달기/떼기 (한 사람당 하나) */
function react_(p, uid) {
  const r = myRoom_(p.roomId, uid);
  if (p.emoji && EMOJIS.indexOf(p.emoji) < 0) fail_('BAD_INPUT', '사용할 수 없는 반응이에요.');
  withLock_(() => {
    const m = msgAt_(r, p.seq);
    if (m.del || m.type === 'system') fail_('FORBIDDEN', '반응할 수 없는 메시지예요.');
    const mine = find_('Reactions', 'roomId', p.roomId).filter(x => x.seq === m.seq && x.userId === uid);
    removeRows_('Reactions', mine);
    const rx = {};
    Object.keys(m.rx || {}).forEach(e => { const l = m.rx[e].filter(u => u !== uid); if (l.length) rx[e] = l; });
    if (p.emoji && !mine.some(x => x.emoji === p.emoji)) {
      append_('Reactions', { roomId: p.roomId, seq: m.seq, userId: uid, emoji: p.emoji, createdAt: Date.now() });
      (rx[p.emoji] = rx[p.emoji] || []).push(uid);
    }
    m.rx = rx;
    changed_(r, m);
  });
}
/** 방 안에서 글 검색 (최근 50개) */
function searchMessages_(p, uid) {
  const r = myRoom_(p.roomId, uid), q = str_(p.q, '검색어', 1, 50), out = [];
  limit_('find' + uid, 20, 60);
  const w = COLS.Messages.length, tc = COLS.Messages.indexOf('text') + 1;
  for (let b = msgBooks_().length - 1; b >= 0 && out.length < 50; b--) {
    const sh = msgSheet_(b), last = sh.getLastRow();
    if (last < 2) continue;
    const rows = sh.getRange(2, tc, last - 1, 1).createTextFinder(q).matchCase(false).findAll().map(x => x.getRow()).reverse().slice(0, 300);
    for (const n of rows) {
      const m = decode_('Messages', sh.getRange(n, 1, 1, w).getValues()[0], n);
      if (m.roomId === p.roomId && !m.deletedAt && m.type === 'text') out.push(msgView_(m, b));
      if (out.length >= 50) break;
    }
  }
  return { msgs: visible_(r, out) };
}
