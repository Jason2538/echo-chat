/** 서버 입구: 모든 요청은 doPost 하나로 들어온다 */

// 로그인 없이 부를 수 있는 동작
const OPEN_ACTIONS = ['ping', 'signup', 'login'];

/** 동작 이름 → 함수 연결표 */
function route_(action) {
  const t = {
    ping: () => ({ time: Date.now(), ready: !!prop_('SHEET_ID') }),
    signup: signup_, login: login_, logout: logout_, logoutAll: logoutAll_, me: me_,
    changePassword: changePassword_, deleteAccount: deleteAccount_,
    updateProfile: updateProfile_, uploadAvatar: uploadAvatar_, getUser: getUserAction_, searchUser: searchUser_,
    addFriend: addFriend_, removeFriend: removeFriend_, listFriends: listFriends_, setFavorite: setFavorite_, blockUser: blockUser_,
    openDm: openDm_, createGroup: createGroup_, listRooms: listRooms_, roomInfo: roomInfo_, invite: invite_, leaveRoom: leaveRoom_,
    renameRoom: renameRoom_, setRoomAvatar: setRoomAvatar_, setMute: setMute_, setPin: setPin_,
    createServer: createServer_, joinServer: joinServer_, leaveServer: leaveServer_, updateServer: updateServer_, serverInvite: serverInvite_,
    kickMember: kickMember_, createChannel: createChannel_, deleteChannel: deleteChannel_,
    send: send_, history: history_, editMessage: editMessage_, deleteMessage: deleteMessage_, react: react_, searchMessages: searchMessages_,
    sync: sync_, typing: typing_, markRead: markRead_,
    createUpload: createUpload_, uploadChunkRelay: uploadChunkRelay_, uploadStatus: uploadStatus_, finalizeUpload: finalizeUpload_,
    listFiles: listFiles_, storageInfo: storageInfo_, setFileTtl: setFileTtl_,
    registerPushToken: registerPushToken_, unregisterPushToken: unregisterPushToken_, testPush: testPush_,
  };
  return Object.prototype.hasOwnProperty.call(t, action) ? t[action] : null;
}

/** 웹앱 POST 요청 처리 */
function doPost(e) {
  const t0 = Date.now();
  let out;
  try {
    const req = JSON.parse(e.postData.contents);
    const fn = route_(req.action);
    if (!fn) fail_('NO_ACTION', '알 수 없는 요청이에요.');
    const uid = OPEN_ACTIONS.indexOf(req.action) >= 0 ? null : auth_(req.token);
    out = { ok: true, data: fn(req, uid) || {} };
  } catch (err) {
    if (!err.apiCode) console.error(err && err.stack || err);
    out = { ok: false, error: { code: err.apiCode || 'SERVER', message: err.apiCode ? err.message : '서버 오류가 발생했어요.' } };
  }
  out.ms = Date.now() - t0;
  return ContentService.createTextOutput(JSON.stringify(out)).setMimeType(ContentService.MimeType.JSON);
}
