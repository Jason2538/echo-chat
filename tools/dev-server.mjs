// 로컬 테스트 서버: node tools/dev-server.mjs → http://localhost:8787/echo-messenger/
// 화면 파일 + 가짜 구글 서버(gas-shim) + 예시 데이터를 함께 제공한다
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { createGas } from './gas-shim.mjs';

const PORT = Number(process.env.PORT) || 8787, BASE = '/echo-messenger/', ROOT = path.join(import.meta.dirname, '..');
const LATENCY = Number(process.env.LATENCY) || 250; // 실제 서버처럼 조금 느리게
const g = createGas({ baseUrl: 'http://localhost:' + PORT });
g.setup();
g.props.set('INVITE_CODE', 'TEST12');
seed();

const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.webmanifest': 'application/manifest+json', '.json': 'application/json', '.ico': 'image/png' };
const wait = ms => new Promise(r => setTimeout(r, ms));
const fault = { upload: 0, api: 0, cors: false }; // 테스트용 고장 스위치
const body = async req => { const a = []; for await (const c of req) a.push(c); return Buffer.concat(a); };

http.createServer(async (req, res) => {
  const u = new URL(req.url, 'http://x'), p = decodeURIComponent(u.pathname);
  const send = (code, b = '', h = {}) => { res.writeHead(code, { 'Cache-Control': 'no-store', ...h }); res.end(b); };
  try {
    if (p === '/api') {
      const b = (await body(req)).toString();
      if (fault.api > 0) { fault.api--; return req.socket.destroy(); }
      await wait(LATENCY);
      return send(200, JSON.stringify(g.call(b)), { 'Content-Type': 'application/json' });
    }
    if (p === '/_fault') { for (const [k, v] of u.searchParams) fault[k] = Number(v); return send(200, JSON.stringify(fault)); }
    if (p === '/_state') return send(200, JSON.stringify({ pushes: g.state.pushes, files: [...g.files.values()].map(f => ({ name: f.name, size: f.size, real: fs.statSync(f.path).size, trashed: f.trashed })) }));
    if (p.startsWith('/_upload/')) {
      const b = await body(req);
      if (fault.cors) return req.socket.destroy();
      if (fault.upload > 0) { fault.upload--; return req.socket.destroy(); }
      const r = g.putChunk(p.slice(9), req.headers['content-range'], b.length ? b : null);
      return send(r.code, r.id ? JSON.stringify({ id: r.id }) : '', { ...(r.got ? { Range: 'bytes=0-' + (r.got - 1) } : {}) });
    }
    if (p.startsWith('/_drive/')) {
      const f = g.files.get(u.searchParams.get('id') || p.split('/')[4]);
      if (!f || f.trashed) return send(404);
      const dl = u.searchParams.get('export') === 'download';
      res.writeHead(200, { 'Content-Type': f.mime || 'application/octet-stream', ...(dl ? { 'Content-Disposition': "attachment; filename*=UTF-8''" + encodeURIComponent(f.name) } : {}) });
      return fs.createReadStream(f.path).pipe(res);
    }
    if (p === '/') return send(302, '', { Location: BASE });
    if (!p.startsWith(BASE)) return send(404);
    let rel = p.slice(BASE.length) || 'index.html';
    if (rel === 'config.js') return send(200, `self.ECHO_CONFIG={GAS_URL:'/api',DRIVE:'/_drive',DEV:true};`, { 'Content-Type': 'text/javascript' });
    const file = path.join(ROOT, rel);
    if (!file.startsWith(ROOT) || !fs.existsSync(file) || !fs.statSync(file).isFile()) return send(404);
    send(200, fs.readFileSync(file), { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream' });
  } catch (e) { console.error(e); send(500); }
}).listen(PORT, () => console.log(`Echo 테스트 서버: http://localhost:${PORT}${BASE}`));

/** 예시 계정과 대화 만들기 (비밀번호는 모두 echo1234) */
function seed() {
  const call = (token, action, p = {}) => {
    for (const k of g.cache.keys()) if (k.startsWith('rl:')) g.cache.delete(k);
    const r = g.call({ action, token, ...p });
    if (!r.ok) throw new Error(action + ': ' + r.error.message);
    return r.data;
  };
  const U = {};
  for (const [id, name, st] of [['jason', '제이슨', '만드는 중'], ['mina', '김민아', '오늘도 화이팅'], ['junho', '박준호', ''], ['soyeon', '이소연', '여행 중'], ['dohyun', '최도현', '']]) {
    U[id] = call(null, 'signup', { loginId: id, password: 'echo1234', displayName: name, inviteCode: 'TEST12' });
    if (st) call(U[id].token, 'updateProfile', { statusMessage: st });
  }
  let n = 0;
  const say = (who, roomId, text, x) => call(U[who].token, 'send', { roomId, text, clientMsgId: 'seed' + n++, ...x }).msg;
  for (const f of ['mina', 'junho', 'soyeon', 'dohyun']) { call(U.jason.token, 'addFriend', { friendId: U[f].user.id }); call(U[f].token, 'addFriend', { friendId: U.jason.user.id }); }
  call(U.jason.token, 'setFavorite', { friendId: U.mina.user.id, favorite: true });
  const dm = call(U.jason.token, 'openDm', { userId: U.mina.user.id }).room.id;
  say('mina', dm, '제이슨! 새 메신저 만든다며?');
  say('jason', dm, '응 거의 다 됐어 ㅎㅎ');
  say('jason', dm, '서버도 만들 수 있고 파일도 **용량 제한 없이** 보낼 수 있어');
  const q = say('mina', dm, '오 대박 나도 초대해줘!');
  say('jason', dm, '초대 코드 보내줄게', { replyToSeq: q.seq });
  say('mina', dm, '🎉🎉');
  say('mina', dm, '저녁에 다 같이 테스트해보자');
  const dm2 = call(U.junho.token, 'openDm', { userId: U.jason.user.id }).room.id;
  say('junho', dm2, '내일 회의 몇 시였지?');
  const sv = call(U.jason.token, 'createServer', { name: 'Echo 개발실' });
  const ch = sv.rooms.find(r => r.server === sv.serverId).id;
  const code = call(U.jason.token, 'serverInvite', { serverId: sv.serverId }).code;
  for (const f of ['mina', 'junho', 'soyeon', 'dohyun']) call(U[f].token, 'joinServer', { code });
  const mk = name => call(U.jason.token, 'createChannel', { serverId: sv.serverId, name }).room.id;
  const dev = mk('개발'); mk('디자인'); const game = mk('게임');
  say('jason', ch, 'Echo 개발실에 온 걸 환영해요! 👋');
  const m = say('mina', ch, '와 진짜 디스코드 같다');
  call(U.junho.token, 'react', { roomId: ch, seq: m.seq, emoji: '👍' });
  call(U.jason.token, 'react', { roomId: ch, seq: m.seq, emoji: '👍' });
  call(U.soyeon.token, 'react', { roomId: ch, seq: m.seq, emoji: '❤️' });
  say('junho', ch, '채널도 나눌 수 있네요');
  say('soyeon', ch, '@제이슨 파일은 얼마까지 올라가요?', {});
  say('jason', ch, 'Drive 남은 용량만큼요. 참고: https://drive.google.com');
  say('jason', dev, '배포 명령어:\n```\nclasp push\nclasp deploy\n```');
  say('dohyun', dev, '`clasp` 설치부터 해야겠네요');
  say('dohyun', game, '오늘 밤 9시 한 판?');
  const sv2 = call(U.mina.token, 'createServer', { name: '대학 동기' });
  call(U.jason.token, 'joinServer', { code: call(U.mina.token, 'serverInvite', { serverId: sv2.serverId }).code });
  g.state.pushes.length = 0;
}
