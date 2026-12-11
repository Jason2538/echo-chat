// 서버 코드 자동 테스트: node tools/test-api.mjs
import crypto from 'node:crypto';
import { createGas } from './gas-shim.mjs';

const g = createGas();
g.setup();
g.props.set('INVITE_CODE', 'TEST12');
g.props.set('FCM_SA_JSON', JSON.stringify({ client_email: 'x', private_key: 'y', project_id: 'p' }));
let pass = 0, failN = 0;
const ok = (c, name) => { if (c) pass++; else { failN++; console.log('  ❌', name); } };
// 초당 5회 제한에 걸리지 않게, 기본 호출은 속도 제한 캐시를 지우고 부른다
const call = (token, action, p = {}) => { for (const k of g.cache.keys()) if (k.startsWith('rl:')) g.cache.delete(k); return g.call({ action, token, ...p }); };
const must = (token, action, p) => { const r = call(token, action, p); if (!r.ok) throw new Error(action + ' ' + JSON.stringify(r.error)); return r.data; };
const err = (token, action, p, code, name) => { const r = call(token, action, p); ok(!r.ok && r.error.code === code, `${name || action} → ${code} (실제 ${r.ok ? 'ok' : r.error.code})`); };

// 비밀번호 해시가 표준과 같은지
for (const [pw, salt] of [['abc12345', 'salt'], ['비밀번호1a'.repeat(8), 'f'.repeat(32)]]) {
  ok(g.raw().pbkdf2_(pw, salt, 1000) === crypto.pbkdf2Sync(pw, salt, 1000, 32, 'sha256').toString('hex'), 'PBKDF2 표준 일치');
}

// 가입·로그인
const join = (id, name) => must(null, 'signup', { loginId: id, password: 'echo1234', displayName: name, inviteCode: 'test12' });
const A = join('alice', '앨리스'), B = join('bob_1', '=밥'), C = join('carol', '캐럴');
const a = A.token, b = B.token, c = C.token;
ok(B.user.name === '=밥', '수식처럼 보이는 이름도 그대로 보존');
err(null, 'signup', { loginId: 'alice', password: 'echo1234', displayName: 'x', inviteCode: 'TEST12' }, 'ID_TAKEN');
err(null, 'signup', { loginId: 'dave', password: 'echo1234', displayName: 'x', inviteCode: 'no' }, 'BAD_INVITE');
err(null, 'signup', { loginId: 'dave', password: 'short', displayName: 'x', inviteCode: 'TEST12' }, 'WEAK_PASSWORD');
err(null, 'signup', { loginId: '한글', password: 'echo1234', displayName: 'x', inviteCode: 'TEST12' }, 'BAD_ID');
err('x'.repeat(64), 'me', {}, 'AUTH');
err(a, 'constructor', {}, 'NO_ACTION');
ok(must(a, 'me').admin && !must(b, 'me').admin, '첫 가입자만 관리자');
ok(!JSON.stringify([...g.cache.values()]).includes(a), '토큰 원문이 캐시에 없음');

// 친구
ok(must(a, 'searchUser', { loginId: 'BOB_1' }).user.id === B.user.id, '아이디 검색');
ok(must(a, 'searchUser', { loginId: 'bob' }).user === null, '일부만 맞으면 검색 안 됨');
must(a, 'addFriend', { friendId: B.user.id });
ok(must(a, 'setFavorite', { friendId: B.user.id, favorite: true }).friends[0].fav, '즐겨찾기');

// 1:1
const dm = must(a, 'openDm', { userId: B.user.id }).room.id;
ok(must(b, 'openDm', { userId: A.user.id }).room.id === dm, '1:1 방 중복 없음');
const s0 = must(b, 'sync', { openRoomId: dm, visible: true });
const m1 = must(a, 'send', { roomId: dm, text: '안녕', clientMsgId: 'c1' }).msg;
ok(must(a, 'send', { roomId: dm, text: '안녕', clientMsgId: 'c1' }).msg.seq === m1.seq, '중복 전송 방지');
ok(g.state.pushes.length === 0, '토큰 없으면 푸시 없음');
let s1 = must(b, 'sync', { openRoomId: dm, knownUserVer: s0.userVer, knownRoomVer: s0.roomVer, lastSeq: 0, visible: true });
ok(s1.msgs.length === 1 && s1.msgs[0].text === '안녕', '상대가 sync로 받음');
ok(s1.rooms[0].lastSeq - s1.rooms[0].read === 1, '안 읽은 수 1');
const s2 = must(b, 'sync', { openRoomId: dm, knownUserVer: s1.userVer, knownRoomVer: s1.roomVer, lastSeq: 1, visible: true });
ok(s2.unchanged && !s2.msgs, '변화 없으면 unchanged');
must(b, 'markRead', { roomId: dm, seq: 99 });
const s3 = must(a, 'sync', { openRoomId: dm, lastSeq: 1 });
ok(s3.room.members.find(m => m.u === B.user.id).r === 1, '읽음 반영 (최대 lastSeq까지만)');
must(b, 'typing', { roomId: dm, on: true });
ok(must(a, 'sync', { openRoomId: dm }).typing[0] === B.user.id, '입력 중');
must(b, 'send', { roomId: dm, text: '응', clientMsgId: 'c2' });
ok(must(a, 'sync', { openRoomId: dm }).typing.length === 0, '보내면 입력 중 사라짐');
err(c, 'history', { roomId: dm }, 'FORBIDDEN', '남의 방 조회');
err(c, 'sync', { openRoomId: dm }, 'FORBIDDEN', '남의 방 sync');
err(c, 'send', { roomId: dm, text: 'x' }, 'FORBIDDEN', '남의 방 전송');
err(b, 'editMessage', { roomId: dm, seq: 1, text: 'x' }, 'FORBIDDEN', '남의 글 수정');
err(b, 'deleteMessage', { roomId: dm, seq: 1 }, 'FORBIDDEN', '남의 글 삭제');
err(a, 'send', { roomId: dm, text: 'x'.repeat(5001) }, 'BAD_INPUT');

// 특수 글자
for (const t of ['=1+1', '+82', '-5', '@me', '00123', '1/2', '<b>x</b>', '줄\n바꿈']) {
  const m = must(a, 'send', { roomId: dm, text: t, clientMsgId: 'x' + t }).msg;
  for (const k of [...g.cache.keys()]) if (k.startsWith('mr:')) g.cache.delete(k);
  ok(must(a, 'history', { roomId: dm }).msgs.find(x => x.seq === m.seq).text === t, '특수 글자 보존 ' + t);
}

// 수정·반응·삭제 + 캐시가 지워져도 복구
must(a, 'editMessage', { roomId: dm, seq: 1, text: '안녕!!' });
must(b, 'react', { roomId: dm, seq: 1, emoji: '👍' });
must(b, 'react', { roomId: dm, seq: 1, emoji: '❤️' });
g.cache.clear();
let h = must(a, 'history', { roomId: dm }).msgs[0];
ok(h.text === '안녕!!' && h.ed && h.rx['❤️'].length === 1 && !h.rx['👍'], '캐시가 지워져도 시트에서 복구');
must(b, 'react', { roomId: dm, seq: 1, emoji: '❤️' });
ok(!Object.keys(must(a, 'history', { roomId: dm }).msgs[0].rx).length, '같은 반응 다시 누르면 취소');
must(b, 'deleteMessage', { roomId: dm, seq: 2 });
ok(must(a, 'history', { roomId: dm }).msgs[1].del, '모두에게 삭제');
ok(must(a, 'searchMessages', { roomId: dm, q: '안녕' }).msgs.length === 1, '방 안 검색');

// 푸시
must(b, 'registerPushToken', { fcmToken: 'B'.repeat(30), platform: 'android' });
must(b, 'registerPushToken', { fcmToken: 'dead' + 'B'.repeat(30), platform: 'android' });
must(b, 'sync', { openRoomId: dm, visible: true });
must(a, 'send', { roomId: dm, text: '푸시?', clientMsgId: 'p1' });
ok(g.state.pushes.length === 0, '보고 있으면 푸시 안 감');
must(b, 'typing', { leaving: true });
must(a, 'send', { roomId: dm, text: '푸시!', clientMsgId: 'p2' });
ok(g.state.pushes.length === 1 && g.state.pushes[0].data.title === '앨리스' && g.state.pushes[0].data.roomId === dm, '안 보고 있으면 푸시 감');
must(b, 'setMute', { roomId: dm, muted: true });
must(a, 'send', { roomId: dm, text: '조용', clientMsgId: 'p3' });
ok(g.state.pushes.length === 1, '알림 끈 방은 푸시 없음');
ok(must(b, 'testPush').sent === 1, '테스트 푸시 (죽은 토큰은 정리됨)');

// 그룹
const gr = must(a, 'createGroup', { userIds: [B.user.id, C.user.id], title: '셋' }).room.id;
must(a, 'send', { roomId: gr, text: '모두', clientMsgId: 'g1' });
const unread = () => { const r = must(a, 'roomInfo', { roomId: gr }).room; return r.members.filter(m => m.u !== A.user.id && m.r < r.lastSeq).length; };
const n = [unread()]; must(b, 'markRead', { roomId: gr, seq: 2 }); n.push(unread()); must(c, 'markRead', { roomId: gr, seq: 2 }); n.push(unread());
ok(n.join() === '2,1,0', '그룹 숫자 2→1→0 (' + n + ')');
must(c, 'leaveRoom', { roomId: gr });
err(c, 'history', { roomId: gr }, 'FORBIDDEN', '나간 방');
must(a, 'send', { roomId: gr, text: '비밀', clientMsgId: 'g2' });
must(a, 'invite', { roomId: gr, userIds: [C.user.id] });
ok(!must(c, 'history', { roomId: gr }).msgs.some(m => m.text === '비밀'), '들어오기 전 대화는 안 보임');
ok(must(a, 'renameRoom', { roomId: gr, title: '새 이름' }).room.title === '새 이름', '방 이름');

// 서버와 채널
const sv = must(a, 'createServer', { name: '우리 서버' });
const sid = sv.serverId, code = must(a, 'serverInvite', { serverId: sid }).code, ch0 = sv.rooms.find(r => r.server === sid).id;
err(b, 'serverInvite', { serverId: sid }, 'FORBIDDEN', '남의 서버 초대 코드');
must(a, 'send', { roomId: ch0, text: '먼저 쓴 글', clientMsgId: 's1' });
err(b, 'joinServer', { code: 'WRONG99' }, 'BAD_INVITE');
const jb = must(b, 'joinServer', { code: code.toLowerCase() });
ok(jb.servers[0].members.length === 2 && jb.rooms.some(r => r.id === ch0), '초대 코드로 참가');
ok(must(b, 'joinServer', { code }).servers[0].members.length === 2, '두 번 참가해도 한 명');
ok(must(b, 'history', { roomId: ch0 }).msgs.some(m => m.text === '먼저 쓴 글'), '채널은 지난 대화도 보임');
err(b, 'createChannel', { serverId: sid, name: 'x' }, 'FORBIDDEN', '멤버는 채널 생성 불가');
const ch1 = must(a, 'createChannel', { serverId: sid, name: '게임 이야기' }).room;
ok(ch1.title === '게임-이야기' && ch1.members.length === 2, '채널 생성');
must(b, 'send', { roomId: ch1.id, text: '채널 글', clientMsgId: 's2' });
ok(must(a, 'sync', { openRoomId: ch1.id, visible: true, lastSeq: 0 }).online.includes(A.user.id), '온라인 표시');
err(b, 'leaveRoom', { roomId: ch1.id }, 'BAD_INPUT');
err(b, 'deleteChannel', { roomId: ch1.id }, 'FORBIDDEN');
must(a, 'renameRoom', { roomId: ch1.id, title: '잡담' });
must(a, 'deleteChannel', { roomId: ch1.id });
err(b, 'history', { roomId: ch1.id }, 'FORBIDDEN', '지운 채널');
g.cache.clear();
ok(must(b, 'listRooms').rooms.filter(r => r.server === sid).length === 1, '캐시 없이도 채널 목록 복구');
must(a, 'kickMember', { serverId: sid, userId: B.user.id });
err(b, 'history', { roomId: ch0 }, 'FORBIDDEN', '내보낸 멤버');
err(b, 'joinServer', { code }, 'BAD_INVITE', '내보내면 옛 코드 무효');
must(b, 'joinServer', { code: must(a, 'serverInvite', { serverId: sid }).code });
must(a, 'leaveServer', { serverId: sid });
ok(must(b, 'listRooms').servers[0].owner === B.user.id, '주인이 나가면 넘겨줌');

// 긴 대화: 250개 → 페이지로 끝까지
for (let i = 0; i < 250; i++) must(a, 'send', { roomId: dm, text: '긴글' + i + '가'.repeat(i % 7 === 0 ? 3000 : 5), clientMsgId: 'L' + i });
let seqs = [], before, cursor, more = true, loops = 0;
while (more && loops++ < 20) { const r = must(a, 'history', { roomId: dm, beforeSeq: before, cursor }); seqs = r.msgs.map(m => m.seq).concat(seqs); cursor = r.cursor; before = seqs[0]; more = r.more; }
const last = must(a, 'roomInfo', { roomId: dm }).room.lastSeq;
ok(seqs.length === last && seqs.every((s, i) => s === i + 1), `이전 메시지 끝까지 (${seqs.length}/${last})`);
must(a, 'sync', { openRoomId: dm, lastSeq: 3, knownRoomVer: 1 }).gap ? ok(true) : ok(false, '많이 놓치면 gap 표시');
must(a, 'react', { roomId: dm, seq: 1, emoji: '😂' });
ok(must(b, 'sync', { openRoomId: dm, lastSeq: last, knownRoomVer: Date.now() - 1000 }).msgs.some(m => m.seq === 1 && m.rx['😂']), '오래된 메시지 반응도 전달');

// 시트 회전: 두 번째 시트로 넘어가도 이어짐
const books = JSON.parse(g.props.get('MSG_BOOKS'));
g.raw();
const nb = g.books.get(books[0]);
ok(nb.getSheetByName('Messages').getLastRow() > 250, '메시지가 시트에 저장됨');

// 파일: 직접 업로드와 서버 대행
const up = must(a, 'createUpload', { roomId: dm, fileName: 'a/b.png', size: 10, mimeType: 'image/png' });
err(a, 'finalizeUpload', { uploadId: up.uploadId }, 'NOT_DONE');
err(b, 'finalizeUpload', { uploadId: up.uploadId }, 'NO_UPLOAD', '남의 업로드');
ok(must(a, 'uploadChunkRelay', { uploadId: up.uploadId, offset: 0, data: Buffer.from('12345').toString('base64') }).offset === 5, '대행 조각 1');
ok(must(a, 'uploadStatus', { uploadId: up.uploadId }).offset === 5, '이어 올리기 위치');
ok(must(a, 'uploadChunkRelay', { uploadId: up.uploadId, offset: 5, data: Buffer.from('67890').toString('base64') }).done, '대행 조각 2');
const fm = must(a, 'finalizeUpload', { uploadId: up.uploadId, clientMsgId: 'f1' }).msg;
ok(fm.type === 'image' && fm.file.name === 'a_b.png' && g.files.get(fm.file.id).shared, '파일 메시지');
ok(must(b, 'listFiles', { roomId: dm }).msgs.length === 1, '모아보기');
must(a, 'deleteMessage', { roomId: dm, seq: fm.seq });
ok(g.files.get(fm.file.id).trashed, '삭제하면 Drive 휴지통으로');
err(a, 'createUpload', { roomId: dm, fileName: 'x', size: 1e14, mimeType: '' }, 'NO_SPACE');
err(b, 'setFileTtl', { days: 1 }, 'FORBIDDEN');
must(a, 'uploadAvatar', { data: Buffer.from([0xff, 0xd8, 1, 2]).toString('base64') });
ok(must(b, 'getUser', { userId: A.user.id }).user.avatar, '프로필 사진');

// 차단
must(b, 'blockUser', { friendId: A.user.id });
err(a, 'send', { roomId: dm, text: 'x' }, 'BLOCKED');
must(b, 'blockUser', { friendId: A.user.id, blocked: false });

// 속도 제한, 잠금, 로그아웃, 비밀번호, 탈퇴
g.cache.clear();
const burst = Array.from({ length: 12 }, () => g.call({ action: 'me', token: a }));
ok(burst.some(r => !r.ok && r.error.code === 'RATE_LIMIT'), '초당 5회 제한');
for (let i = 0; i < 4; i++) err(null, 'login', { loginId: 'carol', password: 'bad' }, 'BAD_LOGIN');
err(null, 'login', { loginId: 'carol', password: 'bad' }, 'LOCKED', '5번째');
err(null, 'login', { loginId: 'carol', password: 'echo1234' }, 'LOCKED', '잠긴 동안 맞는 비밀번호');
const a2 = must(null, 'login', { loginId: 'alice', password: 'echo1234' }).token;
must(a2, 'logout'); err(a2, 'me', {}, 'AUTH', '로그아웃한 토큰');
g.cache.clear(); err(a2, 'me', {}, 'AUTH', '캐시가 비어도 로그아웃 유지');
const a3 = must(null, 'login', { loginId: 'alice', password: 'echo1234' }).token;
must(a, 'changePassword', { oldPassword: 'echo1234', newPassword: 'newpass99' });
err(a3, 'me', {}, 'AUTH', '비밀번호 바꾸면 다른 기기 로그아웃');
ok(must(a, 'me').user.login === 'alice', '이 기기는 유지');
must(c, 'deleteAccount', { password: 'echo1234' });
err(c, 'me', {}, 'AUTH', '탈퇴 후');
ok(must(a, 'getUser', { userId: C.user.id }).user.name === '알 수 없음', '탈퇴자는 알 수 없음');
g.nightly(); ok(true);
must(a, 'logoutAll'); err(a, 'me', {}, 'AUTH', '모든 기기 로그아웃');

console.log(`${failN ? '❌' : '✅'} 통과 ${pass} / 실패 ${failN}`);
process.exit(failN ? 1 : 0);
