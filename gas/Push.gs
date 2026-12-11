/** 푸시 알림 (Firebase Cloud Messaging) */

/** 서비스 계정으로 액세스 토큰 받기 (50분 캐시). 설정 전이면 null */
function fcmAuth_() {
  const c = cget_('fcm');
  if (c) return c.none ? null : c;
  const raw = PropertiesService.getScriptProperties().getProperty('FCM_SA_JSON');
  if (!raw) { cput_('fcm', { none: 1 }, 300); return null; }
  const sa = JSON.parse(raw), now = Math.floor(Date.now() / 1000);
  const b64 = o => Utilities.base64EncodeWebSafe(JSON.stringify(o)).replace(/=+$/, '');
  const head = b64({ alg: 'RS256', typ: 'JWT' }) + '.' + b64({ iss: sa.client_email, scope: 'https://www.googleapis.com/auth/firebase.messaging', aud: 'https://oauth2.googleapis.com/token', iat: now, exp: now + 3600 });
  const sig = Utilities.base64EncodeWebSafe(Utilities.computeRsaSha256Signature(head, sa.private_key)).replace(/=+$/, '');
  const r = UrlFetchApp.fetch('https://oauth2.googleapis.com/token', { method: 'post', muteHttpExceptions: true, payload: { grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: head + '.' + sig } });
  if (r.getResponseCode() !== 200) { console.error('FCM 인증 실패 ' + r.getResponseCode()); cput_('fcm', { none: 1 }, 60); return null; }
  const o = { token: JSON.parse(r.getContentText()).access_token, project: sa.project_id };
  cput_('fcm', o, 3000);
  return o;
}
/** 사용자의 푸시 토큰 목록 (캐시) */
function tokens_(uid) {
  let t = cget_('pt:' + uid);
  if (!t) {
    t = find_('PushTokens', 'userId', uid).map(x => ({ t: x.fcmToken, hide: x.hidePreview }));
    cput_('pt:' + uid, t);
  }
  return t;
}
/** 여러 토큰에 병렬 전송. list = [{uid, t, data}] */
function pushSend_(list) {
  const a = list.length ? fcmAuth_() : null;
  if (!a) return { sent: 0, ready: !list.length };
  const url = 'https://fcm.googleapis.com/v1/projects/' + a.project + '/messages:send';
  const res = UrlFetchApp.fetchAll(list.map(x => ({
    url: url, method: 'post', contentType: 'application/json', muteHttpExceptions: true, headers: { Authorization: 'Bearer ' + a.token },
    payload: JSON.stringify({ message: { token: x.t, data: x.data, webpush: { headers: { Urgency: 'high', TTL: '86400' } } } }),
  })));
  let sent = 0;
  const dead = [];
  res.forEach((r, i) => {
    const c = r.getResponseCode();
    if (c === 200) sent++;
    else if (c === 404 || /UNREGISTERED/.test(r.getContentText())) dead.push(list[i]);
    else console.error('FCM ' + c + ' ' + r.getContentText().slice(0, 200));
  });
  if (dead.length) withLock_(() => dead.forEach(x => { removeRows_('PushTokens', find_('PushTokens', 'fcmToken', x.t)); cache_().remove('pt:' + x.uid); }));
  return { sent: sent, ready: true };
}
/** 새 메시지를 받을 사람들에게 푸시 (그 방을 보고 있거나 알림을 끈 사람은 제외) */
function pushMessage_(r, uid, text) {
  const to = active_(r).filter(m => m.userId !== uid && !m.muted).map(m => m.userId);
  if (!to.length) return;
  const viewing = cache_().getAll(to.map(i => 'viewing:' + i)), me = user_(uid), list = [];
  const title = r.type === 'channel' ? me.name + ' (' + server_(r.serverId).name + ' #' + r.title + ')' : r.type === 'group' ? (r.title || '그룹 채팅') + ' · ' + me.name : me.name;
  to.forEach(i => {
    if (viewing['viewing:' + i] === r.roomId || isBlocked_(i, uid)) return;
    tokens_(i).forEach(k => list.push({ uid: i, t: k.t, data: { title: title, body: k.hide ? '새 메시지' : text, roomId: r.roomId } }));
  });
  pushSend_(list);
}
/** 이 기기를 푸시 대상으로 등록 */
function registerPushToken_(p, uid) {
  const t = str_(p.fcmToken, '토큰', 20, 500);
  withLock_(() => {
    const old = find_('PushTokens', 'fcmToken', t);
    old.forEach(o => cache_().remove('pt:' + o.userId));
    removeRows_('PushTokens', old);
    append_('PushTokens', { userId: uid, fcmToken: t, platform: str_(p.platform || '', '기기', 0, 20), userAgent: String(p.device || '').slice(0, 150), updatedAt: Date.now(), hidePreview: !!p.hidePreview });
    cache_().remove('pt:' + uid);
  });
}
/** 등록 해제 */
function unregisterPushToken_(p, uid) {
  withLock_(() => {
    removeRows_('PushTokens', find_('PushTokens', 'fcmToken', String(p.fcmToken)).filter(x => x.userId === uid));
    cache_().remove('pt:' + uid);
  });
}
/** 테스트 알림 */
function testPush_(p, uid) {
  limit_('tp' + uid, 5, 60);
  const t = tokens_(uid);
  if (!t.length) fail_('NO_TOKEN', '이 계정에 알림을 켠 기기가 없어요.');
  const r = pushSend_(t.map(k => ({ uid: uid, t: k.t, data: { title: 'Echo', body: '알림이 잘 도착했어요!', roomId: '' } })));
  if (!r.ready) fail_('NO_FCM', '서버에 푸시 설정이 아직 없어요.');
  return r;
}
