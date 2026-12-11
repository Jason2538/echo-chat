/** 파일 업로드 · 저장 공간 */

const DRIVE = 'https://www.googleapis.com/drive/v3/';
/** 파일을 올릴 수 있는 사이트 주소 (CORS) */
function appOrigin_() { return prop_('APP_ORIGIN') || 'https://jason2538.github.io'; }

/** Drive API 호출 */
function drive_(method, path, body) {
  const opt = { method: method, headers: { Authorization: 'Bearer ' + ScriptApp.getOAuthToken() }, muteHttpExceptions: true };
  if (body) { opt.contentType = 'application/json'; opt.payload = JSON.stringify(body); }
  const r = UrlFetchApp.fetch(DRIVE + path, opt), c = r.getResponseCode();
  if (c >= 300) { console.error('Drive ' + c + ' ' + r.getContentText().slice(0, 300)); fail_('DRIVE', '파일 저장소에 문제가 생겼어요. (' + c + ')'); }
  const t = r.getContentText();
  return t ? JSON.parse(t) : {};
}
/** 휴지통으로 보내기 (실패해도 무시) */
function trashFile_(id) { try { drive_('patch', 'files/' + id, { trashed: true }); } catch (e) { console.error(e); } }
/** 링크가 있는 사람은 볼 수 있게 */
function shareFile_(id) { drive_('post', 'files/' + id + '/permissions', { role: 'reader', type: 'anyone' }); }

/** 업로드 시작: Drive 재개 가능 업로드 주소를 만들어 준다 */
function createUpload_(p, uid) {
  canSend_(p, uid);
  const name = str_(p.fileName, '파일 이름', 1, 200).replace(/[\u0000-\u001f\/\\]/g, '_'), size = Number(p.size);
  if (!(size > 0)) fail_('BAD_INPUT', '빈 파일은 보낼 수 없어요.');
  const mime = /^[\w.+-]+\/[\w.+-]+$/.test(p.mimeType || '') ? p.mimeType : 'application/octet-stream';
  if (size > DriveApp.getStorageLimit() - DriveApp.getStorageUsed()) fail_('NO_SPACE', '저장 공간이 부족해요.');
  const id = Utilities.getUuid();
  const r = UrlFetchApp.fetch('https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable&fields=id', {
    method: 'post', contentType: 'application/json; charset=UTF-8', muteHttpExceptions: true,
    headers: { Authorization: 'Bearer ' + ScriptApp.getOAuthToken(), 'X-Upload-Content-Type': mime, 'X-Upload-Content-Length': String(size), Origin: appOrigin_() },
    payload: JSON.stringify({ name: name, parents: [prop_('FILES_FOLDER_ID')], appProperties: { uploadId: id } }),
  });
  const h = r.getAllHeaders(), url = h.Location || h.location;
  if (r.getResponseCode() !== 200 || !url) { console.error(r.getContentText().slice(0, 300)); fail_('DRIVE', '업로드를 시작하지 못했어요.'); }
  withLock_(() => append_('Uploads', { uploadId: id, userId: uid, roomId: p.roomId, fileName: name, fileSize: size, mimeType: mime, sessionUrl: url, createdAt: Date.now() }));
  return { uploadId: id, url: url };
}
/** 내 업로드 기록 찾기 */
function myUpload_(p, uid) {
  const u = find_('Uploads', 'uploadId', str_(p.uploadId, '업로드', 1, 60))[0];
  if (!u || u.userId !== uid) fail_('NO_UPLOAD', '업로드 정보를 찾을 수 없어요.');
  return u;
}
/** 업로드 주소에 PUT 하고 진행 상태를 읽는다 */
function putSession_(url, range, bytes) {
  const opt = { method: 'put', headers: { 'Content-Range': range }, muteHttpExceptions: true, followRedirects: false };
  if (bytes) opt.payload = bytes;
  const r = UrlFetchApp.fetch(url, opt), c = r.getResponseCode(), h = r.getAllHeaders();
  if (c === 200 || c === 201) return { done: true };
  if (c === 308) { const m = /-(\d+)/.exec(h.Range || h.range || ''); return { offset: m ? Number(m[1]) + 1 : 0 }; }
  if (c === 404 || c === 410) fail_('UPLOAD_EXPIRED', '업로드가 만료됐어요. 다시 올려 주세요.');
  fail_('DRIVE', '업로드 중 문제가 생겼어요. (' + c + ')');
}
/** 어디까지 올라갔는지 확인 */
function uploadStatus_(p, uid) {
  const u = myUpload_(p, uid);
  return putSession_(u.sessionUrl, 'bytes */' + u.fileSize);
}
/** 대체 경로: 조각을 서버가 대신 올린다 */
function uploadChunkRelay_(p, uid) {
  const u = myUpload_(p, uid), bytes = Utilities.base64Decode(p.data), off = Number(p.offset) || 0;
  return putSession_(u.sessionUrl, 'bytes ' + off + '-' + (off + bytes.length - 1) + '/' + u.fileSize, bytes);
}
/** 업로드 완료: 검증 → 공유 → 메시지 생성 */
function finalizeUpload_(p, uid) {
  const u = myUpload_(p, uid);
  canSend_({ roomId: u.roomId }, uid);
  // 우리가 만든 업로드 번호가 붙은 파일만 인정한다
  const q = encodeURIComponent("appProperties has { key='uploadId' and value='" + u.uploadId + "' } and trashed=false");
  const f = (drive_('get', 'files?q=' + q + '&fields=files(id,size,parents)').files || [])[0];
  if (!f) fail_('NOT_DONE', '아직 업로드가 끝나지 않았어요.');
  if (Number(f.size) !== u.fileSize || (f.parents || []).indexOf(prop_('FILES_FOLDER_ID')) < 0) { trashFile_(f.id); fail_('BAD_FILE', '파일이 올바르게 올라가지 않았어요.'); }
  shareFile_(f.id);
  const type = /^image\/(?!svg)/.test(u.mimeType) ? 'image' : /^video\//.test(u.mimeType) ? 'video' : 'file';
  const m = post_(u.roomId, uid, { type: type, fileId: f.id, fileName: u.fileName, fileSize: u.fileSize, mimeType: u.mimeType, cid: str_(p.clientMsgId || u.uploadId, '메시지 번호', 1, 60) });
  withLock_(() => removeRows_('Uploads', find_('Uploads', 'uploadId', u.uploadId)));
  return { msg: m };
}

/** 방의 사진·파일 모아보기 */
function listFiles_(p, uid) {
  const r = myRoom_(p.roomId, uid);
  const s = scan_(p.roomId, p.cursor, 60, m => !!m.fileId && !m.deletedAt);
  return { msgs: visible_(r, s.msgs).reverse(), cursor: s.cursor };
}
/** Drive 사용량 */
function storageInfo_(p, uid) {
  return { used: DriveApp.getStorageUsed(), limit: DriveApp.getStorageLimit(), ttl: Number(prop_('FILE_TTL_DAYS')) || 0, admin: prop_('ADMIN_ID') === uid };
}
/** 파일 자동 삭제 기간 (관리자만) */
function setFileTtl_(p, uid) {
  if (prop_('ADMIN_ID') !== uid) fail_('FORBIDDEN', '관리자만 바꿀 수 있어요.');
  setProp_('FILE_TTL_DAYS', String(Math.max(0, Math.min(365, Number(p.days) || 0))));
}

/** 프로필 사진(512px JPEG base64)을 저장하고 파일 ID 반환 */
function saveAvatar_(b64, name) {
  if (typeof b64 !== 'string' || b64.length > 700000) fail_('BAD_INPUT', '사진이 너무 커요.');
  const bytes = Utilities.base64Decode(b64);
  if ((bytes[0] & 255) !== 0xFF || (bytes[1] & 255) !== 0xD8) fail_('BAD_INPUT', '사진 형식이 올바르지 않아요.');
  const f = DriveApp.getFolderById(prop_('AVATARS_FOLDER_ID')).createFile(Utilities.newBlob(bytes, 'image/jpeg', name + '.jpg'));
  shareFile_(f.getId());
  return f.getId();
}
/** 내 프로필 사진 변경 */
function uploadAvatar_(p, uid) {
  const fid = saveAvatar_(p.data, 'user_' + uid), u = find_('Users', 'userId', uid)[0];
  withLock_(() => update_('Users', u._row, { avatarFileId: fid }));
  if (u.avatarFileId) trashFile_(u.avatarFileId);
  profileChanged_(uid);
  return { user: user_(uid) };
}
