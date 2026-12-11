/** 공통 도구: 시트 읽기/쓰기, 캐시, 잠금, 오류 */

// 시트 탭별 열 이름 (순서 = 시트의 열 순서)
const COLS = {
  Users: ['userId', 'loginId', 'displayName', 'passwordHash', 'salt', 'avatarFileId', 'statusMessage', 'createdAt', 'lastSeenAt', 'deleted'],
  Sessions: ['tokenHash', 'userId', 'deviceInfo', 'createdAt', 'expiresAt'],
  Friends: ['userId', 'friendId', 'createdAt', 'favorite', 'blocked'],
  Rooms: ['roomId', 'type', 'title', 'avatarFileId', 'createdBy', 'createdAt', 'lastSeq', 'lastMessagePreview', 'lastMessageAt', 'serverId', 'pos'],
  Servers: ['serverId', 'name', 'iconFileId', 'ownerId', 'inviteCode', 'createdAt'],
  ServerMembers: ['serverId', 'userId', 'role', 'joinedAt', 'leftAt'],
  RoomMembers: ['roomId', 'userId', 'joinedAt', 'lastReadSeq', 'muted', 'pinned', 'leftAt'],
  Messages: ['roomId', 'seq', 'messageId', 'clientMsgId', 'senderId', 'type', 'text', 'fileId', 'fileName', 'fileSize', 'mimeType', 'replyToSeq', 'createdAt', 'editedAt', 'deletedAt'],
  Reactions: ['roomId', 'seq', 'userId', 'emoji', 'createdAt'],
  PushTokens: ['userId', 'fcmToken', 'platform', 'userAgent', 'updatedAt', 'hidePreview'],
  Uploads: ['uploadId', 'userId', 'roomId', 'fileName', 'fileSize', 'mimeType', 'sessionUrl', 'createdAt'],
};
const NUM_COLS = ['createdAt', 'lastSeenAt', 'expiresAt', 'lastSeq', 'lastMessageAt', 'joinedAt', 'lastReadSeq', 'leftAt', 'seq', 'fileSize', 'replyToSeq', 'editedAt', 'deletedAt', 'updatedAt', 'pos'];
const BOOL_COLS = ['deleted', 'favorite', 'blocked', 'muted', 'pinned', 'hidePreview'];
const CACHE_MAX = 21600; // 캐시 최대 6시간

/** 사용자에게 보여줄 오류를 던진다 */
function fail_(code, message) {
  const e = new Error(message);
  e.apiCode = code;
  throw e;
}

/** 스크립트 속성 읽기. 하루 5만 회 제한이 있어 비밀이 아닌 값만 캐시에 둔다 */
function prop_(key) {
  const c = cache_(), ck = 'prop:' + key;
  let v = c.get(ck);
  if (v === null) {
    v = PropertiesService.getScriptProperties().getProperty(key) || '';
    if (v) c.put(ck, v, CACHE_MAX);
  }
  return v;
}
/** 스크립트 속성 저장 (캐시도 갱신) */
function setProp_(key, val) {
  PropertiesService.getScriptProperties().setProperty(key, val);
  cache_().put('prop:' + key, val, CACHE_MAX);
}

let _cache = null;
/** 스크립트 캐시 */
function cache_() { return _cache || (_cache = CacheService.getScriptCache()); }
/** 캐시에서 JSON 읽기 */
function cget_(k) { const v = cache_().get(k); return v === null ? null : JSON.parse(v); }
/** 캐시에 JSON 쓰기 (100KB를 넘어 실패하면 그냥 지운다) */
function cput_(k, v, ttl) {
  try { cache_().put(k, JSON.stringify(v), ttl || CACHE_MAX); } catch (e) { cache_().remove(k); }
}
/** 큰 문자열을 여러 조각으로 나눠 캐시에 저장 */
function putBig_(key, str) {
  const stamp = Utilities.getUuid().slice(0, 8), size = 30000, o = {};
  let n = 0;
  for (let i = 0; i < str.length || n === 0; i += size) o[key + ':' + n++] = stamp + str.slice(i, i + size);
  o[key] = stamp + n;
  try { cache_().putAll(o, CACHE_MAX); } catch (e) { cache_().remove(key); }
}
/** 조각난 캐시를 합쳐 읽기. 하나라도 없거나 섞였으면 null */
function getBig_(key) {
  const meta = cache_().get(key);
  if (!meta) return null;
  const stamp = meta.slice(0, 8), n = Number(meta.slice(8)), keys = [];
  for (let i = 0; i < n; i++) keys.push(key + ':' + i);
  const got = cache_().getAll(keys);
  let s = '';
  for (const k of keys) {
    if (!got[k] || got[k].slice(0, 8) !== stamp) return null;
    s += got[k].slice(8);
  }
  return s;
}

let _locked = false;
/** 동시 쓰기 방지 잠금 안에서 실행 (겹쳐 불러도 안전) */
function withLock_(fn) {
  if (_locked) return fn();
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(15000)) fail_('BUSY', '서버가 잠시 바빠요. 다시 시도해 주세요.');
  _locked = true;
  try {
    const r = fn();
    SpreadsheetApp.flush();
    return r;
  } finally {
    _locked = false;
    lock.releaseLock();
  }
}

const _books = {};
/** 스프레드시트 열기 (실행 중 한 번만) */
function book_(id) { return _books[id] || (_books[id] = SpreadsheetApp.openById(id)); }
/** 탭 열기 */
function sheet_(tab) {
  const id = prop_('SHEET_ID');
  if (!id) fail_('NOT_READY', '서버 설정이 끝나지 않았어요. setup()을 먼저 실행해 주세요.');
  return book_(id).getSheetByName(tab);
}

/** 시트에 넣기 전 값 변환: 모두 글자로, 수식처럼 보이면 앞에 작은따옴표 */
function cell_(v) {
  if (v === true) return '1';
  if (v === false || v === null || v === undefined) return '';
  const s = String(v);
  return /^[=+\-@']/.test(s) ? "'" + s : s;
}
/** 시트 한 줄 → 객체 */
function decode_(tab, vals, rowNo) {
  const o = { _row: rowNo };
  COLS[tab].forEach((c, i) => {
    const v = vals[i];
    if (NUM_COLS.indexOf(c) >= 0) o[c] = Number(v) || 0;
    else if (BOOL_COLS.indexOf(c) >= 0) o[c] = v === '1' || v === 1 || v === true;
    else {
      const s = v === null || v === undefined ? '' : String(v);
      o[c] = /^'[=+\-@']/.test(s) ? s.slice(1) : s;
    }
  });
  return o;
}
/** 줄 추가 후 줄 번호 반환 (잠금 안에서만 호출) */
function append_(tab, obj, sh) {
  sh = sh || sheet_(tab);
  sh.appendRow(COLS[tab].map(c => cell_(obj[c])));
  return sh.getLastRow();
}
/** 여러 줄을 한 번에 추가하고 첫 줄 번호 반환 (잠금 안에서만) */
function appendMany_(tab, list) {
  const sh = sheet_(tab), first = sh.getLastRow() + 1, over = first + list.length - 1 - sh.getMaxRows();
  if (over > 0) sh.insertRowsAfter(sh.getMaxRows(), over);
  sh.getRange(first, 1, list.length, COLS[tab].length).setValues(list.map(o => COLS[tab].map(c => cell_(o[c]))));
  return first;
}
/** 한 줄의 일부 칸만 수정 */
function update_(tab, rowNo, patch, sh) {
  sh = sh || sheet_(tab);
  const idx = Object.keys(patch).map(k => COLS[tab].indexOf(k)).sort((a, b) => a - b);
  const lo = idx[0], hi = idx[idx.length - 1];
  if (hi - lo + 1 === idx.length) {
    sh.getRange(rowNo, lo + 1, 1, idx.length).setValues([idx.map(i => cell_(patch[COLS[tab][i]]))]);
  } else idx.forEach(i => sh.getRange(rowNo, i + 1).setValue(cell_(patch[COLS[tab][i]])));
}
/** 열 값이 정확히 일치하는 줄 찾기 (TextFinder 사용) */
function find_(tab, col, val) {
  const sh = sheet_(tab), last = sh.getLastRow(), w = COLS[tab].length;
  if (last < 2) return [];
  const hits = sh.getRange(2, COLS[tab].indexOf(col) + 1, last - 1, 1)
    .createTextFinder(String(val)).matchEntireCell(true).matchCase(true).findAll().map(r => r.getRow());
  if (!hits.length) return [];
  if (hits.length <= 2) return hits.map(n => decode_(tab, sh.getRange(n, 1, 1, w).getValues()[0], n));
  const lo = Math.min.apply(null, hits), hi = Math.max.apply(null, hits);
  const vals = sh.getRange(lo, 1, hi - lo + 1, w).getValues();
  return hits.map(n => decode_(tab, vals[n - lo], n));
}
/** 탭 전체 읽기 (새벽 정리 작업 전용) */
function all_(tab) {
  const sh = sheet_(tab), last = sh.getLastRow();
  if (last < 2) return [];
  return sh.getRange(2, 1, last - 1, COLS[tab].length).getValues().map((v, i) => decode_(tab, v, i + 2));
}
/** 줄 삭제 (아래에서 위로) */
function removeRows_(tab, rows) {
  const sh = sheet_(tab);
  rows.map(r => r._row).sort((a, b) => b - a).forEach(n => sh.deleteRow(n));
}

/** 입력값 문자열 검증 */
function str_(v, name, min, max) {
  if (typeof v !== 'string') fail_('BAD_INPUT', name + ' 값이 올바르지 않아요.');
  const s = v.trim();
  if (s.length < min) fail_('BAD_INPUT', name + ' 값을 입력해 주세요.');
  if (s.length > max) fail_('BAD_INPUT', name + ' 값이 너무 길어요. (최대 ' + max + '자)');
  return s;
}
/** SHA-256 → base64 */
function sha_(s) { return Utilities.base64Encode(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, s)); }

/** 캐시로 횟수 세기. 한도를 넘으면 오류 */
function limit_(key, max, ttl, msg) {
  const k = 'rl:' + key, n = Number(cache_().get(k) || 0) + 1;
  if (n > max) fail_('RATE_LIMIT', msg || '요청이 너무 많아요. 잠시 후 다시 시도해 주세요.');
  cache_().put(k, String(n), ttl);
}
