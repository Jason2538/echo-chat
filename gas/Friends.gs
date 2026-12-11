/** 친구 관리 */

/** 내 친구 줄 목록 (캐시) */
function friendRows_(uid) {
  let f = cget_('fr:' + uid);
  if (!f) {
    f = find_('Friends', 'userId', uid).map(r => ({ id: r.friendId, fav: r.favorite, blocked: r.blocked }));
    cput_('fr:' + uid, f);
  }
  return f;
}
/** 친구 목록 + 프로필 */
function listFriends_(p, uid) {
  const f = friendRows_(uid);
  return { friends: f, users: users_(f.map(x => x.id)) };
}
/** 친구 줄 하나를 만들거나 고친다 */
function upsertFriend_(uid, fid, patch) {
  if (typeof fid !== 'string' || !fid || fid === uid) fail_('BAD_INPUT', '나 자신은 추가할 수 없어요.');
  if (user_(fid).gone) fail_('NO_USER', '사용자를 찾을 수 없어요.');
  withLock_(() => {
    const row = find_('Friends', 'userId', uid).filter(r => r.friendId === fid)[0];
    if (row) update_('Friends', row._row, patch);
    else append_('Friends', Object.assign({ userId: uid, friendId: fid, createdAt: Date.now() }, patch));
    cache_().remove('fr:' + uid);
  });
  return listFriends_({}, uid);
}
/** 친구 추가 */
function addFriend_(p, uid) { return upsertFriend_(uid, p.friendId, { blocked: false }); }
/** 즐겨찾기 */
function setFavorite_(p, uid) { return upsertFriend_(uid, p.friendId, { favorite: !!p.favorite }); }
/** 차단/해제 */
function blockUser_(p, uid) { return upsertFriend_(uid, p.friendId, { blocked: p.blocked !== false }); }
/** 친구 삭제 */
function removeFriend_(p, uid) {
  withLock_(() => {
    removeRows_('Friends', find_('Friends', 'userId', uid).filter(r => r.friendId === p.friendId));
    cache_().remove('fr:' + uid);
  });
  return listFriends_({}, uid);
}
/** owner가 target을 차단했는지 */
function isBlocked_(owner, target) { return friendRows_(owner).some(f => f.id === target && f.blocked); }
