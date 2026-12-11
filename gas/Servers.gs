/** 서버(커뮤니티)와 채널 관리 */

/** 서버 정보 + 멤버 (캐시 우선) */
function server_(sid) {
  return cget_('sv:' + sid) || withLock_(() => {
    const s = find_('Servers', 'serverId', sid)[0];
    if (!s) fail_('NO_SERVER', '서버를 찾을 수 없어요.');
    s.members = find_('ServerMembers', 'serverId', sid);
    cput_('sv:' + sid, s);
    return s;
  });
}
/** 서버 캐시 저장 */
function saveServer_(s) { cput_('sv:' + s.serverId, s); }
/** 내가 멤버인 서버만 */
function myServer_(sid, uid) {
  if (typeof sid !== 'string' || !sid) fail_('BAD_INPUT', '서버가 올바르지 않아요.');
  const s = server_(sid);
  if (!s.members.some(m => m.userId === uid && !m.leftAt)) fail_('FORBIDDEN', '이 서버의 멤버가 아니에요.');
  return s;
}
/** 내가 주인인 서버만 */
function ownServer_(sid, uid) {
  const s = myServer_(sid, uid);
  if (s.ownerId !== uid) fail_('FORBIDDEN', '서버 주인만 할 수 있어요.');
  return s;
}
/** 클라이언트에 보낼 서버 요약 */
function serverView_(s) {
  return { id: s.serverId, name: s.name, icon: s.iconFileId, owner: s.ownerId, members: s.members.filter(m => !m.leftAt).map(m => m.userId) };
}
/** 서버 멤버들 */
function serverUids_(s) { return s.members.filter(m => !m.leftAt).map(m => m.userId); }
/** 서버의 채널들 (지운 채널 제외) */
function channels_(sid) {
  return find_('Rooms', 'serverId', sid).filter(r => r.pos >= 0).sort((a, b) => a.pos - b.pos).map(r => room_(r.roomId));
}
/** 채널 이름 다듬기 */
function chName_(v) {
  return str_(v, '채널 이름', 1, 30).toLowerCase().replace(/[\s#]+/g, '-').replace(/^-+|-+$/g, '') || '채널';
}
/** 겹치지 않는 초대 코드 */
function newCode_() { return Utilities.getUuid().replace(/-/g, '').slice(0, 8).toUpperCase(); }

/** 서버 만들기 (기본 채널 '일반' 포함) */
function createServer_(p, uid) {
  limit_('mk' + uid, 10, 600);
  const name = str_(p.name, '서버 이름', 1, 30), sid = 's' + Utilities.getUuid().replace(/-/g, '').slice(0, 14), now = Date.now();
  withLock_(() => {
    append_('Servers', { serverId: sid, name: name, iconFileId: '', ownerId: uid, inviteCode: newCode_(), createdAt: now });
    append_('ServerMembers', { serverId: sid, userId: uid, role: 'owner', joinedAt: now });
    makeRoom_('c' + Utilities.getUuid().replace(/-/g, '').slice(0, 15), 'channel', '일반', uid, [uid], { serverId: sid, pos: 0 });
  });
  bumpUsers_([uid]);
  return Object.assign({ serverId: sid }, listRooms_({}, uid));
}
/** 초대 코드 보기 */
function serverInvite_(p, uid) { return { code: myServer_(p.serverId, uid).inviteCode }; }
/** 초대 코드로 참가 */
function joinServer_(p, uid) {
  limit_('join' + uid, 10, 60);
  const code = str_(p.code, '초대 코드', 4, 20).toUpperCase(), row = find_('Servers', 'inviteCode', code)[0];
  if (!row) fail_('BAD_INVITE', '초대 코드가 맞지 않아요.');
  const sid = row.serverId;
  let first = '';
  withLock_(() => {
    const s = server_(sid), now = Date.now(), m = s.members.filter(x => x.userId === uid)[0];
    if (m && !m.leftAt) return;
    if (serverUids_(s).length >= 100) fail_('FULL', '서버 인원이 가득 찼어요.');
    if (m) { m.leftAt = 0; m.joinedAt = now; update_('ServerMembers', m._row, { joinedAt: now, leftAt: '' }); }
    else {
      const n = { serverId: sid, userId: uid, role: 'member', joinedAt: now, leftAt: 0 };
      n._row = append_('ServerMembers', Object.assign({}, n, { leftAt: '' }));
      s.members.push(n);
    }
    saveServer_(s);
    const list = channels_(sid);
    list.forEach(r => { joinRow_(r, uid); saveRoom_(r); });
    cache_().remove('ur:' + uid);
    first = list[0].roomId;
  });
  if (first) system_(first, user_(uid).name + '님이 서버에 참가했어요.', uid);
  bumpUsers_(serverUids_(server_(sid)));
  return Object.assign({ serverId: sid }, listRooms_({}, uid));
}
/** 멤버 한 명을 서버와 모든 채널에서 내보내기 */
function dropFromServer_(sid, uid) {
  withLock_(() => {
    const s = server_(sid), now = Date.now();
    const m = s.members.filter(x => x.userId === uid && !x.leftAt)[0];
    if (!m) return;
    m.leftAt = now;
    update_('ServerMembers', m._row, { leftAt: now });
    const rest = serverUids_(s);
    // 주인이 나가면 가장 오래된 멤버가 주인이 된다
    if (s.ownerId === uid && rest.length) { s.ownerId = rest[0]; update_('Servers', s._row, { ownerId: rest[0] }); }
    saveServer_(s);
    channels_(sid).forEach(r => {
      const x = r.members.filter(y => y.userId === uid && !y.leftAt)[0];
      if (x) { x.leftAt = now; update_('RoomMembers', x._row, { leftAt: now }); saveRoom_(r); }
    });
    cache_().remove('ur:' + uid);
    bumpUsers_(rest.concat([uid]));
  });
}
/** 서버 나가기 */
function leaveServer_(p, uid) { myServer_(p.serverId, uid); dropFromServer_(p.serverId, uid); }
/** 멤버 내보내기 (주인만) */
function kickMember_(p, uid) {
  ownServer_(p.serverId, uid);
  if (p.userId === uid) fail_('BAD_INPUT', '나를 내보낼 수는 없어요.');
  dropFromServer_(p.serverId, p.userId);
  // 내보낸 사람이 옛 코드로 다시 들어오지 못하게 코드를 새로 만든다
  withLock_(() => { const s = server_(p.serverId); s.inviteCode = newCode_(); update_('Servers', s._row, { inviteCode: s.inviteCode }); saveServer_(s); });
}
/** 서버 이름·아이콘 변경 (주인만) */
function updateServer_(p, uid) {
  ownServer_(p.serverId, uid);
  const patch = {};
  if (p.name !== undefined) patch.name = str_(p.name, '서버 이름', 1, 30);
  if (p.icon) patch.iconFileId = saveAvatar_(p.icon, 'server_' + p.serverId);
  if (!Object.keys(patch).length) return;
  withLock_(() => {
    const s = Object.assign(server_(p.serverId), patch);
    update_('Servers', s._row, patch);
    saveServer_(s);
    bumpUsers_(serverUids_(s));
  });
}
/** 채널 만들기 (주인만) */
function createChannel_(p, uid) {
  const s = ownServer_(p.serverId, uid), name = chName_(p.name), id = 'c' + Utilities.getUuid().replace(/-/g, '').slice(0, 15);
  withLock_(() => {
    const list = channels_(p.serverId);
    if (list.length >= 30) fail_('FULL', '채널은 30개까지 만들 수 있어요.');
    makeRoom_(id, 'channel', name, uid, serverUids_(s), { serverId: p.serverId, pos: list[list.length - 1].pos + 1 });
  });
  bumpUsers_(serverUids_(s));
  return roomInfo_({ roomId: id }, uid);
}
/** 채널 삭제 (주인만, 마지막 하나는 남긴다) */
function deleteChannel_(p, uid) {
  const r0 = myRoom_(p.roomId, uid), s = ownServer_(r0.serverId, uid);
  withLock_(() => {
    if (channels_(s.serverId).length < 2) fail_('BAD_INPUT', '마지막 채널은 지울 수 없어요.');
    const r = room_(p.roomId), now = Date.now();
    r.pos = -1;
    update_('Rooms', r._row, { pos: -1 });
    r.members.forEach(m => { if (!m.leftAt) { m.leftAt = now; update_('RoomMembers', m._row, { leftAt: now }); } });
    saveRoom_(r);
    cache_().removeAll(r.members.map(m => 'ur:' + m.userId));
  });
  bumpUsers_(serverUids_(s));
}
