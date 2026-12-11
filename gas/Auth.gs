/** 회원가입 · 로그인 · 프로필 */

const SESSION_DAYS = 30;
const DAY = 86400000;

/* ---------- 비밀번호 해시 (PBKDF2-HMAC-SHA256) ----------
   Utilities의 해시는 호출마다 느려서 반복 횟수를 높일 수 없으므로 순수 JS로 계산한다 */
const SHA_K = (() => {
  // SHA-256 상수 = 앞쪽 소수 64개의 세제곱근 소수부
  const k = [], isP = n => { for (let i = 2; i * i <= n; i++) if (n % i === 0) return false; return true; };
  for (let n = 2; k.length < 64; n++) if (isP(n)) k.push((Math.cbrt(n) % 1 * 4294967296) | 0);
  return new Int32Array(k);
})();
const SHA_H = new Int32Array([0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19]);
const SHA_W = new Int32Array(64);
/** SHA-256 압축 한 번: 상태 h + 블록 m → out */
function shaBlock_(h, m, out) {
  const w = SHA_W, K = SHA_K;
  for (let i = 0; i < 16; i++) w[i] = m[i];
  for (let i = 16; i < 64; i++) {
    const x = w[i - 15], y = w[i - 2];
    w[i] = (w[i - 16] + ((x >>> 7 | x << 25) ^ (x >>> 18 | x << 14) ^ x >>> 3) + w[i - 7] + ((y >>> 17 | y << 15) ^ (y >>> 19 | y << 13) ^ y >>> 10)) | 0;
  }
  let a = h[0], b = h[1], c = h[2], d = h[3], e = h[4], f = h[5], g = h[6], z = h[7];
  for (let i = 0; i < 64; i++) {
    const t1 = (z + ((e >>> 6 | e << 26) ^ (e >>> 11 | e << 21) ^ (e >>> 25 | e << 7)) + ((e & f) ^ (~e & g)) + K[i] + w[i]) | 0;
    const t2 = (((a >>> 2 | a << 30) ^ (a >>> 13 | a << 19) ^ (a >>> 22 | a << 10)) + ((a & b) ^ (a & c) ^ (b & c))) | 0;
    z = g; g = f; f = e; e = (d + t1) | 0; d = c; c = b; b = a; a = (t1 + t2) | 0;
  }
  out[0] = (h[0] + a) | 0; out[1] = (h[1] + b) | 0; out[2] = (h[2] + c) | 0; out[3] = (h[3] + d) | 0;
  out[4] = (h[4] + e) | 0; out[5] = (h[5] + f) | 0; out[6] = (h[6] + g) | 0; out[7] = (h[7] + z) | 0;
}
/** 문자열 → 0~255 바이트 배열 */
function bytes_(s) { return Utilities.newBlob(s).getBytes().map(b => b & 255); }
/** 바이트 배열(최대 55)을 패딩된 블록으로. prefix = 앞서 처리한 바이트 수 */
function padBlock_(bytes, prefix) {
  const m = new Int32Array(16), n = bytes.length;
  for (let i = 0; i < n; i++) m[i >> 2] |= bytes[i] << (24 - (i % 4) * 8);
  m[n >> 2] |= 0x80 << (24 - (n % 4) * 8);
  m[15] = (n + prefix) * 8;
  return m;
}
/** PBKDF2 첫 블록(32바이트)을 16진수로. salt는 51바이트 이하여야 한다 */
function pbkdf2_(password, salt, iter) {
  let key = bytes_(password);
  if (key.length > 64) key = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, password, Utilities.Charset.UTF_8).map(b => b & 255);
  const ki = new Array(64).fill(0x36), ko = new Array(64).fill(0x5c);
  key.forEach((b, i) => { ki[i] ^= b; ko[i] ^= b; });
  const toW = a => { const m = new Int32Array(16); a.forEach((b, i) => { m[i >> 2] |= b << (24 - (i % 4) * 8); }); return m; };
  const hi = new Int32Array(8), ho = new Int32Array(8), tmp = new Int32Array(8), u = new Int32Array(8), acc = new Int32Array(8);
  shaBlock_(SHA_H, toW(ki), hi);
  shaBlock_(SHA_H, toW(ko), ho);
  const m = new Int32Array(16);
  m[8] = 0x80000000 | 0; m[15] = 96 * 8;
  shaBlock_(hi, padBlock_(bytes_(salt).concat([0, 0, 0, 1]), 64), tmp);
  for (let j = 0; j < 8; j++) m[j] = tmp[j];
  shaBlock_(ho, m, u);
  acc.set(u);
  for (let i = 1; i < iter; i++) {
    for (let j = 0; j < 8; j++) m[j] = u[j];
    shaBlock_(hi, m, tmp);
    for (let j = 0; j < 8; j++) m[j] = tmp[j];
    shaBlock_(ho, m, u);
    for (let j = 0; j < 8; j++) acc[j] ^= u[j];
  }
  let s = '';
  for (let j = 0; j < 8; j++) s += ('00000000' + (acc[j] >>> 0).toString(16)).slice(-8);
  return s;
}
/** 저장용 비밀번호 해시 "반복횟수$해시" */
function makeHash_(pw, salt) {
  const it = Number(prop_('PW_ITER')) || 20000;
  return it + '$' + pbkdf2_(pw, salt, it);
}
/** 비밀번호가 맞는지 확인 */
function checkPw_(user, pw) {
  const p = user.passwordHash.split('$'), h = pbkdf2_(pw, user.salt, Number(p[0]));
  let diff = h.length ^ p[1].length;
  for (let i = 0; i < h.length; i++) diff |= h.charCodeAt(i) ^ p[1].charCodeAt(i);
  return diff === 0;
}
/** 비밀번호 규칙 확인 */
function validPw_(pw) {
  if (typeof pw !== 'string' || pw.length < 8 || pw.length > 100 || !/[A-Za-z]/.test(pw) || !/\d/.test(pw))
    fail_('WEAK_PASSWORD', '비밀번호는 영문과 숫자를 포함해 8자 이상이어야 해요.');
}

/* ---------- 세션 ---------- */

/** 토큰 확인 → userId. 초당 5회 속도 제한도 함께 검사 */
function auth_(token) {
  if (typeof token !== 'string' || token.length < 40) fail_('AUTH', '로그인이 필요해요.');
  const h = sha_(token), sk = 's:' + h, rk = 'rl:' + h + Math.floor(Date.now() / 1000);
  const got = cache_().getAll([sk, rk]);
  const n = Number(got[rk] || 0) + 1;
  if (n > 5) fail_('RATE_LIMIT', '요청이 너무 많아요. 잠시 후 다시 시도해 주세요.');
  cache_().put(rk, String(n), 5);
  if (got[sk]) return got[sk];
  const s = find_('Sessions', 'tokenHash', h)[0];
  if (!s || s.expiresAt < Date.now()) fail_('AUTH', '로그인이 만료됐어요. 다시 로그인해 주세요.');
  // 사용 중이면 만료일 자동 연장 (하루에 한 번만 시트에 기록)
  if (s.expiresAt < Date.now() + (SESSION_DAYS - 1) * DAY) withLock_(() => {
    const f = find_('Sessions', 'tokenHash', h)[0];
    if (f) update_('Sessions', f._row, { expiresAt: Date.now() + SESSION_DAYS * DAY });
  });
  cache_().put(sk, s.userId, 1800);
  return s.userId;
}
/** 새 세션 발급 */
function newSession_(uid, device) {
  const token = (Utilities.getUuid() + Utilities.getUuid()).replace(/-/g, ''), h = sha_(token), now = Date.now();
  withLock_(() => append_('Sessions', { tokenHash: h, userId: uid, deviceInfo: String(device || '').slice(0, 150), createdAt: now, expiresAt: now + SESSION_DAYS * DAY }));
  cache_().put('s:' + h, uid, 1800);
  return token;
}
/** 어떤 사용자의 세션 모두 제거 (exceptHash는 남김) */
function killSessions_(uid, exceptHash) {
  withLock_(() => {
    const rows = find_('Sessions', 'userId', uid).filter(s => s.tokenHash !== exceptHash);
    if (rows.length) cache_().removeAll(rows.map(s => 's:' + s.tokenHash));
    removeRows_('Sessions', rows);
  });
}

/* ---------- 사용자 정보 ---------- */

/** 공개 프로필 (캐시 사용) */
function user_(uid) {
  const c = cget_('u:' + uid);
  if (c) return c;
  const u = find_('Users', 'userId', uid)[0];
  const p = !u || u.deleted ? { id: uid, name: '알 수 없음', gone: true, avatar: '', status: '', login: '' }
    : { id: uid, login: u.loginId, name: u.displayName, avatar: u.avatarFileId, status: u.statusMessage };
  if (u) cput_('u:' + uid, p);
  return p;
}
/** 여러 명의 공개 프로필을 {id: 프로필}로 */
function users_(ids) {
  const uniq = ids.filter((v, i) => ids.indexOf(v) === i), o = {};
  if (!uniq.length) return o;
  const got = cache_().getAll(uniq.map(i => 'u:' + i));
  uniq.forEach(i => { o[i] = got['u:' + i] ? JSON.parse(got['u:' + i]) : user_(i); });
  return o;
}

/* ---------- API ---------- */

/** 회원가입 */
function signup_(p) {
  const id = str_(p.loginId, '아이디', 1, 20).toLowerCase();
  if (!/^[a-z0-9_]{4,20}$/.test(id)) fail_('BAD_ID', '아이디는 영문 소문자·숫자·_ 로 4~20자여야 해요.');
  validPw_(p.password);
  const name = str_(p.displayName, '이름', 1, 20);
  limit_('signup', 30, 600, '가입 요청이 많아요. 잠시 후 다시 시도해 주세요.');
  const code = PropertiesService.getScriptProperties().getProperty('INVITE_CODE');
  if (code && String(p.inviteCode || '').trim().toUpperCase() !== code.toUpperCase()) fail_('BAD_INVITE', '초대 코드가 맞지 않아요.');
  const salt = Utilities.getUuid().replace(/-/g, ''), hash = makeHash_(p.password, salt);
  const uid = 'u' + Utilities.getUuid().replace(/-/g, '').slice(0, 12);
  withLock_(() => {
    if (find_('Users', 'loginId', id).length) fail_('ID_TAKEN', '이미 사용 중인 아이디예요.');
    append_('Users', { userId: uid, loginId: id, displayName: name, passwordHash: hash, salt: salt, createdAt: Date.now(), lastSeenAt: Date.now() });
    if (!prop_('ADMIN_ID')) setProp_('ADMIN_ID', uid); // 첫 가입자 = 관리자
  });
  return { token: newSession_(uid, p.device), user: user_(uid) };
}
/** 로그인 (5회 실패하면 10분 잠금) */
function login_(p) {
  const id = str_(p.loginId, '아이디', 1, 20).toLowerCase(), fk = 'fail:' + id;
  const locked = '비밀번호를 5번 틀려서 10분 동안 잠겼어요.';
  const fails = Number(cache_().get(fk) || 0);
  if (fails >= 5) fail_('LOCKED', locked);
  const u = find_('Users', 'loginId', id)[0];
  if (!u || u.deleted || !checkPw_(u, String(p.password || ''))) {
    cache_().put(fk, String(fails + 1), 600);
    if (fails + 1 >= 5) fail_('LOCKED', locked);
    fail_('BAD_LOGIN', '아이디 또는 비밀번호가 맞지 않아요. (' + (fails + 1) + '/5)');
  }
  cache_().remove(fk);
  return { token: newSession_(u.userId, p.device), user: user_(u.userId) };
}
/** 이 기기 로그아웃 */
function logout_(p, uid) {
  const h = sha_(p.token);
  cache_().remove('s:' + h);
  withLock_(() => removeRows_('Sessions', find_('Sessions', 'tokenHash', h)));
  if (p.fcmToken) unregisterPushToken_(p, uid);
}
/** 모든 기기 로그아웃 */
function logoutAll_(p, uid) {
  killSessions_(uid);
  withLock_(() => removeRows_('PushTokens', find_('PushTokens', 'userId', uid)));
  cache_().remove('pt:' + uid);
}
/** 내 정보 */
function me_(p, uid) {
  const u = find_('Users', 'userId', uid)[0];
  if (!u || u.deleted) fail_('AUTH', '계정을 찾을 수 없어요.');
  if (u.lastSeenAt < Date.now() - 3600000) update_('Users', u._row, { lastSeenAt: Date.now() });
  return { user: user_(uid), admin: prop_('ADMIN_ID') === uid };
}
/** 비밀번호 변경 (다른 기기는 로그아웃) */
function changePassword_(p, uid) {
  const u = find_('Users', 'userId', uid)[0];
  limit_('pw' + uid, 5, 600);
  if (!checkPw_(u, String(p.oldPassword || ''))) fail_('BAD_PASSWORD', '현재 비밀번호가 맞지 않아요.');
  validPw_(p.newPassword);
  const salt = Utilities.getUuid().replace(/-/g, '');
  withLock_(() => update_('Users', u._row, { passwordHash: makeHash_(p.newPassword, salt), salt: salt }));
  killSessions_(uid, sha_(p.token));
}
/** 회원 탈퇴 */
function deleteAccount_(p, uid) {
  const u = find_('Users', 'userId', uid)[0];
  limit_('pw' + uid, 5, 600);
  if (!checkPw_(u, String(p.password || ''))) fail_('BAD_PASSWORD', '비밀번호가 맞지 않아요.');
  myRoomIds_(uid).map(room_).map(r => r.serverId).filter((v, i, a) => v && a.indexOf(v) === i).forEach(s => dropFromServer_(s, uid));
  myRoomIds_(uid).forEach(id => leave_(id, uid));
  withLock_(() => {
    update_('Users', u._row, { loginId: 'deleted:' + uid, displayName: '알 수 없음', passwordHash: '', salt: '', avatarFileId: '', statusMessage: '' });
    update_('Users', u._row, { deleted: true });
    removeRows_('PushTokens', find_('PushTokens', 'userId', uid));
    removeRows_('Friends', find_('Friends', 'userId', uid));
    const fans = find_('Friends', 'friendId', uid);
    fans.forEach(f => cache_().remove('fr:' + f.userId));
    removeRows_('Friends', fans);
  });
  cache_().removeAll(['u:' + uid, 'pt:' + uid, 'fr:' + uid]);
  killSessions_(uid);
}
/** 프로필 수정 */
function updateProfile_(p, uid) {
  const patch = {};
  if (p.displayName !== undefined) patch.displayName = str_(p.displayName, '이름', 1, 20);
  if (p.statusMessage !== undefined) patch.statusMessage = str_(p.statusMessage, '상태 메시지', 0, 60);
  if (p.removeAvatar) patch.avatarFileId = '';
  const u = find_('Users', 'userId', uid)[0];
  if (Object.keys(patch).length) withLock_(() => update_('Users', u._row, patch));
  profileChanged_(uid);
  return { user: user_(uid) };
}
/** 프로필이 바뀌면 같은 방 사람들의 목록도 갱신되게 한다 */
function profileChanged_(uid) {
  cache_().remove('u:' + uid);
  const ids = [uid];
  myRoomIds_(uid).forEach(rid => room_(rid).members.forEach(m => ids.push(m.userId)));
  bumpUsers_(ids);
}
/** 사용자 한 명 조회 */
function getUserAction_(p) { return { user: user_(str_(p.userId, '사용자', 1, 40)) }; }
/** 아이디로 검색 (정확히 일치할 때만) */
function searchUser_(p, uid) {
  limit_('search' + uid, 30, 60);
  const u = find_('Users', 'loginId', str_(p.loginId, '아이디', 1, 20).toLowerCase())[0];
  return { user: u && !u.deleted ? user_(u.userId) : null };
}
