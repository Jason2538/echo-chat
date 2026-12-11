/** 처음 설치 + 매일 새벽 정리 */

/** ★ Apps Script 편집기에서 딱 한 번 실행하세요. (여러 번 실행해도 안전합니다) */
function setup() {
  const P = PropertiesService.getScriptProperties();
  // 1) 스프레드시트와 탭
  let id = P.getProperty('SHEET_ID');
  const ss = id ? SpreadsheetApp.openById(id) : SpreadsheetApp.create('Echo Messenger DB');
  id = ss.getId();
  Object.keys(COLS).forEach(tab => makeTab_(ss, tab));
  ss.getSheets().forEach(s => { if (!COLS[s.getName()] && s.getLastRow() === 0) ss.deleteSheet(s); });
  setProp_('SHEET_ID', id);
  if (!P.getProperty('MSG_BOOKS')) setProp_('MSG_BOOKS', JSON.stringify([id]));
  // 2) Drive 폴더
  if (!P.getProperty('FILES_FOLDER_ID')) {
    const root = DriveApp.createFolder('Echo Messenger Files');
    setProp_('FILES_FOLDER_ID', root.createFolder('files').getId());
    setProp_('AVATARS_FOLDER_ID', root.createFolder('avatars').getId());
  }
  // 3) 초대 코드
  if (P.getProperty('INVITE_CODE') === null) P.setProperty('INVITE_CODE', Utilities.getUuid().replace(/-/g, '').slice(0, 8).toUpperCase());
  // 4) 비밀번호 반복 횟수: 실제 속도를 재서 약 0.4초가 되게
  pbkdf2_('warmup1', 'salt', 3000);
  const t0 = Date.now();
  pbkdf2_('measure1', 'salt', 20000);
  const it = Math.max(10000, Math.min(200000, Math.round(20000 * 400 / Math.max(1, Date.now() - t0) / 1000) * 1000));
  setProp_('PW_ITER', String(it));
  // 5) 매일 새벽 4시 정리 예약
  ScriptApp.getProjectTriggers().forEach(t => { if (t.getHandlerFunction() === 'nightly') ScriptApp.deleteTrigger(t); });
  ScriptApp.newTrigger('nightly').timeBased().everyDays(1).atHour(4).create();
  console.log('✅ Echo 설치 완료!\n초대 코드: ' + P.getProperty('INVITE_CODE') + '\n비밀번호 반복: ' + it + '회\n시트: ' + ss.getUrl());
}
/** 탭 하나 만들기 (모든 칸을 글자 형식으로) */
function makeTab_(ss, tab) {
  if (ss.getSheetByName(tab)) return;
  const sh = ss.insertSheet(tab);
  sh.getRange(1, 1, sh.getMaxRows(), COLS[tab].length).setNumberFormat('@');
  sh.getRange(1, 1, 1, COLS[tab].length).setValues([COLS[tab]]).setFontWeight('bold');
  sh.setFrozenRows(1);
}
/** 매일 새벽 정리 작업 */
function nightly() {
  const now = Date.now();
  withLock_(() => {
    removeRows_('Sessions', all_('Sessions').filter(s => s.expiresAt < now));
    removeRows_('Uploads', all_('Uploads').filter(u => u.createdAt < now - 7 * DAY));
    // 두 달 넘게 갱신되지 않은 푸시 토큰 제거
    const old = all_('PushTokens').filter(t => t.updatedAt < now - 60 * DAY);
    old.forEach(t => cache_().remove('pt:' + t.userId));
    removeRows_('PushTokens', old);
    // 메시지 시트가 너무 커지면 새 스프레드시트로
    const books = msgBooks_();
    if (msgSheet_(books.length - 1).getLastRow() > ROTATE_ROWS) {
      const nb = SpreadsheetApp.create('Messages_' + Utilities.formatDate(new Date(), 'Asia/Seoul', 'yyyyMM'));
      makeTab_(nb, 'Messages');
      setProp_('MSG_BOOKS', JSON.stringify(books.concat([nb.getId()])));
    }
  });
  // 오래된 파일 자동 삭제 (설정했을 때만)
  const ttl = Number(prop_('FILE_TTL_DAYS')) || 0;
  if (ttl) {
    const it = DriveApp.getFolderById(prop_('FILES_FOLDER_ID')).searchFiles("modifiedDate < '" + Utilities.formatDate(new Date(now - ttl * DAY), 'UTC', "yyyy-MM-dd'T'HH:mm:ss") + "'");
    for (let n = 0; it.hasNext() && n < 200; n++) it.next().setTrashed(true);
  }
}
