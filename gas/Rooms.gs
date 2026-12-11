/** 채팅방 관리 */

/** 방 정보 + 멤버 (캐시 우선, 없으면 잠금 안에서 시트로부터 복구) */
function room_(roomId) {
  return cget_('r:' + roomId) || withLock_(() => {
    const c = cget_('r:' + roomId);
    if (c) return c;
    const r = find_('Rooms', 'roomId', roomId)[0];
    if (!r) fail_('NO_ROOM', '채팅방을 찾을 수 없어요.');
    r.members = find_('RoomMembers', 'roomId', roomId);
    cput_('r:' + roomId, r);
    return r;
  });
}
/** 방 정보를 캐시에 저장 */
function saveRoom_(r) { cput_('r:' + r.roomId, r); }
/** 나가지 않은 멤버만 */
function active_(r) { return r.members.filter(m => !m.leftAt); }
/** 내가 이 방 멤버인지 확인하고 방을 돌려준다 */
function myRoom_(roomId, uid) {
  if (typeof roomId !== 'string' || !roomId) fail_('BAD_INPUT', '채팅방이 올바르지 않아요.');
  const r = room_(roomId), m = r.members.filter(x => x.userId === uid && !x.leftAt)[0];
  if (!m) fail_('FORBIDDEN', '이 채팅방의 멤버가 아니에요.');
  r.me = m;
  return r;
}
/** 내가 들어가 있는 방 ID 목록 */
function myRoomIds_(uid) {
  return cget_('ur:' + uid) || withLock_(() => {
    const ids = find_('RoomMembers', 'userId', uid).filter(m => !m.leftAt).map(m => m.roomId);
    cput_('ur:' + uid, ids);
    return ids;
  });
}
/** 멤버 줄 추가 또는 재입장 (잠금 안에서) */
function joinRow_(r, uid) {
  const now = Math.max(Date.now(), r.lastMessageAt + 1), m = r.members.filter(x => x.userId === uid)[0];
  if (m) {
    if (!m.leftAt) return false;
    m.leftAt = 0; m.joinedAt = now; m.lastReadSeq = r.lastSeq;
    update_('RoomMembers', m._row, { joinedAt: now, lastReadSeq: r.lastSeq });
    update_('RoomMembers', m._row, { leftAt: '' });
  } else {
    const n = { roomId: r.roomId, userId: uid, joinedAt: now, lastReadSeq: r.lastSeq, muted: false, pinned: false, leftAt: 0 };
    n._row = append_('RoomMembers', Object.assign({}, n, { leftAt: '' }));
    r.members.push(n);
  }
  cache_().remove('ur:' + uid);
  return true;
}
/** 방 만들기 (잠금 안에서) */
function makeRoom_(roomId, type, title, uid, memberIds, extra) {
  const now = Date.now();
  const r = { roomId: roomId, type: type, title: title, avatarFileId: '', createdBy: uid, createdAt: now, lastSeq: 0, lastMessagePreview: '', lastMessageAt: now, serverId: '', pos: 0 };
  Object.assign(r, extra || {});
  r._row = append_('Rooms', r);
  r.members = memberIds.map(id => ({ roomId: roomId, userId: id, joinedAt: now, lastReadSeq: 0, muted: false, pinned: false, leftAt: 0 }));
  const first = appendMany_('RoomMembers', r.members.map(m => Object.assign({}, m, { leftAt: '' })));
  r.members.forEach((m, i) => { m._row = first + i; });
  cache_().removeAll(memberIds.map(id => 'ur:' + id));
  saveRoom_(r);
  return r;
}

/** 클라이언트에 보낼 방 요약 */
function roomView_(r, uid) {
  const me = r.members.filter(m => m.userId === uid)[0];
  return {
    id: r.roomId, type: r.type, title: r.title, avatar: r.avatarFileId, owner: r.createdBy,
    lastSeq: r.lastSeq, preview: r.lastMessagePreview, at: r.lastMessageAt,
    members: r.members.filter(m => !m.leftAt || r.type === 'dm').map(m => ({ u: m.userId, r: m.lastReadSeq, j: m.joinedAt })),
    server: r.serverId, pos: r.pos, muted: me.muted, pinned: me.pinned, read: me.lastReadSeq,
  };
}
/** 내 방 목록 */
function listRooms_(p, uid) {
  const ids = myRoomIds_(uid), rooms = [], people = [uid], servers = {};
  if (ids.length) {
    const got = cache_().getAll(ids.map(i => 'r:' + i));
    ids.forEach(i => {
      const r = got['r:' + i] ? JSON.parse(got['r:' + i]) : room_(i);
      if (!r.members.some(m => m.userId === uid && !m.leftAt)) return;
      if (r.type === 'dm' && !r.lastSeq && r.createdBy !== uid) return; // 상대가 열기만 한 빈 방은 숨김
      rooms.push(roomView_(r, uid));
      if (r.serverId && !servers[r.serverId]) servers[r.serverId] = serverView_(server_(r.serverId));
      r.members.forEach(m => people.push(m.userId));
    });
  }
  return { rooms: rooms, servers: Object.keys(servers).map(k => servers[k]), users: users_(people) };
}
/** 방 하나의 정보 */
function roomInfo_(p, uid) {
  const r = myRoom_(p.roomId, uid);
  return { room: roomView_(r, uid), users: users_(r.members.map(m => m.userId)) };
}
/** 1:1 방 열기 (없으면 생성) */
function openDm_(p, uid) {
  const other = str_(p.userId, '상대', 1, 40);
  if (other === uid) fail_('BAD_INPUT', '나와의 채팅은 만들 수 없어요.');
  if (user_(other).gone) fail_('NO_USER', '사용자를 찾을 수 없어요.');
  const id = 'dm_' + [uid, other].sort().join('_');
  withLock_(() => {
    if (!cget_('r:' + id) && !find_('Rooms', 'roomId', id).length) makeRoom_(id, 'dm', '', uid, [uid, other]);
    else {
      const r = room_(id);
      if (joinRow_(r, uid)) saveRoom_(r);
    }
  });
  bumpUsers_([uid]);
  return roomInfo_({ roomId: id }, uid);
}
/** 그룹 만들기 */
function createGroup_(p, uid) {
  const ids = (Array.isArray(p.userIds) ? p.userIds : []).filter((v, i, a) => typeof v === 'string' && v !== uid && a.indexOf(v) === i);
  if (!ids.length || ids.length > 49) fail_('BAD_INPUT', '초대할 친구를 골라 주세요.');
  ids.forEach(i => { if (user_(i).gone) fail_('NO_USER', '사용자를 찾을 수 없어요.'); });
  const title = str_(p.title || '', '방 이름', 0, 30);
  const id = 'g' + Utilities.getUuid().replace(/-/g, '').slice(0, 16);
  withLock_(() => makeRoom_(id, 'group', title, uid, [uid].concat(ids)));
  system_(id, user_(uid).name + '님이 그룹을 만들었어요.', uid);
  return roomInfo_({ roomId: id }, uid);
}
/** 그룹 방인지 확인 */
function myGroup_(p, uid) {
  const r = myRoom_(p.roomId, uid);
  if (r.type !== 'group') fail_('BAD_INPUT', '그룹 채팅에서만 할 수 있어요.');
  return r;
}
/** 초대 */
function invite_(p, uid) {
  myGroup_(p, uid);
  const ids = (Array.isArray(p.userIds) ? p.userIds : []).filter(i => typeof i === 'string' && !user_(i).gone);
  const added = [];
  withLock_(() => {
    const r = room_(p.roomId);
    if (active_(r).length + ids.length > 50) fail_('BAD_INPUT', '그룹은 50명까지예요.');
    ids.forEach(i => { if (joinRow_(r, i)) added.push(user_(i).name); });
    saveRoom_(r);
  });
  if (added.length) system_(p.roomId, user_(uid).name + '님이 ' + added.join(', ') + '님을 초대했어요.', uid);
  return roomInfo_(p, uid);
}
/** 방에서 나가기 (내부용) */
function leave_(roomId, uid) {
  let group = false;
  withLock_(() => {
    const r = room_(roomId), m = r.members.filter(x => x.userId === uid)[0];
    if (!m || m.leftAt) return;
    m.leftAt = Date.now(); m.pinned = false;
    update_('RoomMembers', m._row, { pinned: false, leftAt: m.leftAt });
    saveRoom_(r);
    cache_().remove('ur:' + uid);
    group = r.type === 'group' && active_(r).length > 0;
  });
  if (group) system_(roomId, user_(uid).name + '님이 나갔어요.', uid);
  bumpUsers_([uid]);
}
/** 방 나가기 */
function leaveRoom_(p, uid) { if (myRoom_(p.roomId, uid).type === 'channel') fail_('BAD_INPUT', '채널은 따로 나갈 수 없어요.'); leave_(p.roomId, uid); }
/** 방 이름 변경 */
function renameRoom_(p, uid) {
  const ch = myRoom_(p.roomId, uid).type === 'channel';
  if (ch) ownServer_(room_(p.roomId).serverId, uid); else myGroup_(p, uid);
  const title = ch ? chName_(p.title) : str_(p.title, '방 이름', 1, 30);
  withLock_(() => {
    const r = room_(p.roomId);
    r.title = title;
    update_('Rooms', r._row, { title: title });
    saveRoom_(r);
  });
  if (ch) bumpUsers_(active_(room_(p.roomId)).map(m => m.userId));
  else system_(p.roomId, user_(uid).name + '님이 방 이름을 “' + title + '”(으)로 바꿨어요.', uid);
  return roomInfo_(p, uid);
}
/** 방 사진 변경 */
function setRoomAvatar_(p, uid) {
  myGroup_(p, uid);
  const fid = saveAvatar_(p.data, 'room_' + p.roomId);
  withLock_(() => {
    const r = room_(p.roomId);
    r.avatarFileId = fid;
    update_('Rooms', r._row, { avatarFileId: fid });
    saveRoom_(r);
  });
  bumpUsers_(active_(room_(p.roomId)).map(m => m.userId));
  return roomInfo_(p, uid);
}
/** 내 방 설정 하나 바꾸기 */
function myRoomFlag_(p, uid, key, val) {
  myRoom_(p.roomId, uid);
  withLock_(() => {
    const r = room_(p.roomId), m = r.members.filter(x => x.userId === uid)[0], patch = {};
    m[key] = patch[key] = val;
    update_('RoomMembers', m._row, patch);
    saveRoom_(r);
  });
  bumpUsers_([uid]);
}
/** 방 알림 끄기 */
function setMute_(p, uid) { myRoomFlag_(p, uid, 'muted', !!p.muted); }
/** 방 고정 */
function setPin_(p, uid) { myRoomFlag_(p, uid, 'pinned', !!p.pinned); }
