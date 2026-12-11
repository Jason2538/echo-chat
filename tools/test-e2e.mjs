// 크롬 두 개로 실제 대화를 해 보는 테스트: (개발 서버를 켠 뒤) node tools/test-e2e.mjs [스크린샷 폴더]
import puppeteer from 'puppeteer-core';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const BASE = 'http://localhost:8787', URL_ = BASE + '/echo-messenger/', SHOT = process.argv[2];
const wait = ms => new Promise(r => setTimeout(r, ms));
const rows = [];
const b = await puppeteer.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true, args: ['--no-first-run'] });
const errors = [];
/** 새 시크릿 창에 로그인 */
async function login(id, w, hgt, mobile) {
  const ctx = await b.createBrowserContext(), p = await ctx.newPage();
  await p.setViewport({ width: w, height: hgt, deviceScaleFactor: mobile ? 2 : 1, isMobile: !!mobile, hasTouch: !!mobile });
  await p.emulateFocusedPage?.(true);
  p.on('pageerror', e => errors.push(id + ': ' + e.message));
  p.on('response', async r => { if (r.url().endsWith('/api')) { const t = await r.text().catch(() => ''); if (t.includes('"ok":false')) console.log('응답', id, r.request().postData()?.slice(0, 60).replace(/"token.*/, ''), t); } });
  p.on('dialog', d => d.accept());
  await p.evaluateOnNewDocument(() => { localStorage.setItem('echo.seen', '1'); });
  await p.goto(URL_);
  await p.waitForSelector('form');
  await p.type('[name=loginId]', id); await p.type('[name=password]', 'echo1234');
  await p.click('form button');
  await p.waitForSelector('.ch.dm', { timeout: 10000 });
  p._ctx = ctx;
  return p;
}
const has = (p, t, ms = 10000) => p.waitForFunction(t => [...document.querySelectorAll('.msg .tx')].some(e => e.textContent.includes(t)), { timeout: ms, polling: 30 }, t);
const gone = (p, sel, ms = 15000) => p.waitForFunction(s => !document.querySelector(s), { timeout: ms, polling: 30 }, sel);
const shot = async (p, n) => { if (SHOT) await p.screenshot({ path: path.join(SHOT, n + '.png') }); };
/** 글 쓰고 보내기 */
const say = async (p, t) => { await p.type('textarea', t); await p.click('.sendb'); };
/** 시나리오 하나 실행 */
async function step(name, fn) {
  const t = Date.now();
  try { const r = await fn(); rows.push([name, '✅', r ?? `${((Date.now() - t) / 1000).toFixed(1)}초`]); }
  catch (e) { rows.push([name, '❌', e.message.slice(0, 110)]); }
}
const A = await login('jason', 1280, 800), B = await login('mina', 390, 844, true);
const openDM = (p, name) => p.evaluate(n => [...document.querySelectorAll('.ch.dm')].find(x => x.textContent.includes(n)).click(), name);
const readMark = (p, t) => p.evaluate(t => [...document.querySelectorAll('.msg')].find(e => e.querySelector('.tx')?.textContent.includes(t))?.querySelector('.st')?.textContent || '', t);
await openDM(A, '김민아'); await wait(1500);

await step('안 읽은 메시지에 1 표시', async () => { await say(A, '읽음테스트'); await has(B, 'x', 1).catch(() => {}); await wait(1500); const m = await readMark(A, '읽음테스트'); if (m !== '1') throw new Error('표시=' + m); });
await step('상대가 방을 열면 1 사라짐', async () => {
  await openDM(B, '제이슨'); await has(B, '읽음테스트'); const t = Date.now();
  await A.waitForFunction(() => ![...document.querySelectorAll('.msg')].find(e => e.querySelector('.tx')?.textContent.includes('읽음테스트')).querySelector('.st'), { timeout: 8000, polling: 30 });
  return ((Date.now() - t) / 1000).toFixed(1) + '초';
});
await step('A→B 전달 (목표 2초)', async () => { const t = Date.now(); await say(A, '속도측정1'); await has(B, '속도측정1'); return ((Date.now() - t) / 1000).toFixed(1) + '초'; });
await step('보고 있으면 1 사라짐 (목표 2초)', async () => {
  const t = Date.now();
  await A.waitForFunction(() => { const e = [...document.querySelectorAll('.msg')].find(e => e.querySelector('.tx')?.textContent.includes('속도측정1')); return e && !e.querySelector('.st'); }, { timeout: 8000, polling: 30 });
  return ((Date.now() - t) / 1000).toFixed(1) + '초';
});
await step('입력 중 표시', async () => { const t = Date.now(); await B.type('textarea', '안녕'); await A.waitForFunction(() => document.querySelector('.typ .dots'), { timeout: 8000, polling: 30 }); await shot(A, 'typing'); return ((Date.now() - t) / 1000).toFixed(1) + '초'; });
await step('멈추면 입력 중 사라짐 (목표 6초)', async () => { const t = Date.now(); await gone(A, '.typ .dots'); const s = (Date.now() - t) / 1000; if (s > 8) throw new Error(s + '초'); return s.toFixed(1) + '초'; });
await B.evaluate(() => { const t = document.querySelector('textarea'); t.value = ''; t.dispatchEvent(new Event('input')); });
await step('HTML은 글자로만 표시', async () => { await say(B, '<img src=x onerror=alert(1)>'); await has(A, '<img src=x'); if (await A.$('.tx img')) throw new Error('태그가 실행됨'); });
await step('꾸밈 글', async () => { await say(A, '**굵게** `코드` https://a.com/x.'); await has(B, '굵게'); if (!await B.$('.tx strong') || await B.$eval('.tx a[href*="a.com"]', a => a.getAttribute('href')) !== 'https://a.com/x') throw new Error('변환 안 됨'); });
await step('반응 달기', async () => { await A.evaluate(() => { const l = [...document.querySelectorAll('.msg')].at(-2); l.dispatchEvent(new MouseEvent('mouseover', { bubbles: true })); l.querySelector('.tools button').click(); }); await wait(2500); const look = p => p.evaluate(() => [...document.querySelectorAll('.msg')].slice(-4).map(e => e.dataset.s + e.textContent.slice(0, 40) + !!e.querySelector('.rx'))); await B.waitForFunction(() => document.querySelector('.msg:nth-last-child(2) .rx'), { timeout: 4000 }).catch(async () => console.log(await look(A), await look(B), await A.evaluate(() => document.querySelector('#toasts').textContent))); if (!await B.$('.msg:nth-last-child(2) .rx')) throw new Error('반응 안 보임'); });
await step('오프라인에서 보낸 글이 순서대로 전송', async () => {
  await A.setOfflineMode(true);
  for (const t of ['오프1', '오프2', '오프3']) await say(A, t);
  await wait(3000); if (await B.evaluate(() => document.body.textContent.includes('오프1'))) throw new Error('오프라인이 아님');
  await shot(A, 'offline');
  const t = Date.now(); await A.setOfflineMode(false); await has(B, '오프3', 20000);
  const o = await B.evaluate(() => [...document.querySelectorAll('.msg .tx')].map(e => e.textContent).filter(x => x.startsWith('오프')).join());
  if (o !== '오프1,오프2,오프3') throw new Error(o);
  return ((Date.now() - t) / 1000).toFixed(1) + '초';
});
await step('답장 → 인용 표시', async () => { await B.evaluate(() => {}); const r = await B.evaluate(() => { const m = [...document.querySelectorAll('.msg')].at(-1), r = m.getBoundingClientRect(); return [r.x + 250, r.y + 14]; }); await B.touchscreen.touchStart(r[0], r[1]); for (let i = 1; i < 10; i++) await B.touchscreen.touchMove(r[0] - i * 9, r[1]); await B.touchscreen.touchEnd(); await B.waitForSelector('.comp .ex', { timeout: 2000 }); await say(B, '답장이야'); await has(A, '답장이야'); if (!await A.$('.msg .rp')) throw new Error('인용 없음'); });
await step('수정', async () => { await A.evaluate(() => { const l = [...document.querySelectorAll('.msg')].find(e => e.textContent.includes('오프2')); l.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, clientX: 500, clientY: 400 })); }); await shot(A, 'menu'); await A.evaluate(() => [...document.querySelectorAll('.mi')].find(x => x.textContent === '수정').click()); await wait(150); await A.type('textarea', '수정됨!'); await A.click('.sendb'); await has(B, '오프2수정됨!'); });
await step('모두에게서 삭제', async () => { await A.evaluate(() => { [...document.querySelectorAll('.msg')].find(e => e.textContent.includes('오프3')).dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, clientX: 500, clientY: 400 })); [...document.querySelectorAll('.mi')].find(x => x.textContent.includes('삭제')).click(); }); await A.waitForSelector('.sheet .btn.red'); await wait(200); await A.click('.sheet .btn.red'); await has(B, '삭제된 메시지입니다'); });

// 파일
const tmp = path.join(os.tmpdir(), 'echo-e2e-120MB.bin');
fs.writeFileSync(tmp, Buffer.alloc(120 * 1048576, 7));
const pickFile = async (p, f) => { const [c] = await Promise.all([p.waitForFileChooser(), p.evaluate(async () => { (await import('/echo-messenger/js/upload.js')).pick((await import('/echo-messenger/js/store.js')).S.room); })]); await c.accept([f]); };
const state = async () => (await fetch(BASE + '/_state')).json();
await step('120MB 업로드 중 연결 3번 끊김 → 이어 올리기', async () => {
  const t = Date.now(); await pickFile(A, tmp); await wait(300); await fetch(BASE + '/_fault?upload=3'); await shot(A, 'upload');
  await B.waitForFunction(() => document.querySelector('.fc')?.textContent.includes('echo-e2e'), { timeout: 90000 });
  const f = (await state()).files.find(x => x.name.includes('echo-e2e')); if (f.real !== 120 * 1048576) throw new Error('크기 다름 ' + f.real);
  return ((Date.now() - t) / 1000).toFixed(1) + '초';
});
await step('업로드 중 새로고침 → 같은 파일로 이어 올리기', async () => {
  const f2 = path.join(os.tmpdir(), 'echo-resume.bin'); fs.writeFileSync(f2, Buffer.alloc(90 * 1048576, 9));
  await A.evaluate(() => { const o = XMLHttpRequest.prototype.send; let n = 0; XMLHttpRequest.prototype.send = function (x) { if (++n > 4) return; return o.call(this, x); }; });
  await pickFile(A, f2); await wait(3500); await A.reload(); await A.waitForSelector('.ch.dm'); await wait(1500); await openDM(A, '김민아'); await wait(1500);
  let puts = 0; A.on('request', r => { if (r.method() === 'PUT') puts++; });
  await pickFile(A, f2);
  await B.waitForFunction(() => [...document.querySelectorAll('.fc')].some(x => x.textContent.includes('echo-resume')), { timeout: 60000 });
  if (puts >= 12) throw new Error('처음부터 다시 올림 ' + puts); return `남은 ${puts}/12조각만 전송`;
});
await step('직접 업로드가 막히면 서버 대행으로 자동 전환', async () => {
  const f3 = path.join(os.tmpdir(), 'echo-relay.bin'); fs.writeFileSync(f3, Buffer.alloc(6 * 1048576, 1)); await fetch(BASE + '/_fault?cors=1'); const t = Date.now(); await pickFile(A, f3);
  await B.waitForFunction(() => [...document.querySelectorAll('.fc')].some(x => x.textContent.includes('echo-relay')), { timeout: 60000 }); await fetch(BASE + '/_fault?cors=0'); return ((Date.now() - t) / 1000).toFixed(1) + '초';
});
await step('사진 보내고 크게 보기', async () => {
  const png = path.join(import.meta.dirname, '../assets/app-icon/icon-1024.png'); await pickFile(A, png); await A.waitForSelector('.sheet .btn.wide'); await wait(250); await shot(A, 'quality'); await A.click('.sheet .btn.wide');
  await B.waitForFunction(() => document.querySelector('.pic img')?.naturalWidth > 0, { timeout: 20000 }); await wait(400); await shot(B, 'm-photo'); await B.evaluate(() => document.querySelector('.pic').click()); await B.waitForSelector('.viewer img'); await wait(400); await shot(B, 'm-viewer'); await B.goBack(); await gone(B, '.viewer', 3000); if (!await B.$('.shell.room')) throw new Error('뒤로 가기가 방까지 닫음');
});
await step('채널에서 숫자 줄어듦 (그룹 읽음)', async () => {
  await A.evaluate(() => document.querySelectorAll('.sv')[1].click()); await A.waitForSelector('.chat'); await wait(1200); await say(A, '공지입니다'); await wait(1500); const n1 = Number(await readMark(A, '공지입니다'));
  await B.goBack(); await wait(600); await B.evaluate(() => document.querySelectorAll('.sv')[1].click()); await wait(400); await shot(B, 'm-server'); await B.evaluate(() => document.querySelector('.ch').click()); await has(B, '공지입니다'); await wait(3500);
  const n2 = Number(await readMark(A, '공지입니다')); if (n2 !== n1 - 1) throw new Error(n1 + '→' + n2); await shot(B, 'm-channel'); return n1 + ' → ' + n2;
});
await step('안드로이드 뒤로 가기 = 이전 화면', async () => { await B.evaluate(() => document.querySelector('.chat header .grow').click()); await B.waitForSelector('.sheet'); await wait(400); await shot(B, 'm-info'); await B.goBack(); await wait(500); if (await B.$('.sheet') || !await B.$('.shell.room')) throw new Error('시트'); await B.goBack(); await wait(500); if (await B.$('.shell.room')) throw new Error('방'); });
await step('이전 메시지 자동 불러오기', async () => {
  const tok = await B.evaluate(() => localStorage.getItem('echo.token')), rid = await A.evaluate(async () => (await import('/echo-messenger/js/store.js')).S.room);
  for (let i = 0; i < 70; i++) { await fetch(BASE + '/api', { method: 'POST', body: JSON.stringify({ action: 'send', token: tok, roomId: rid, text: '줄' + i, clientMsgId: 'z' + i }) }); }
  return '(70개 전송 완료)';
});
await step('스크롤 위로 → 처음까지', async () => { await wait(1500); await A.reload(); await A.waitForSelector('.sv'); await wait(1500); await A.evaluate(() => document.querySelectorAll('.sv')[1].click()); await wait(2000); for (let i = 0; i < 15 && !await A.$('.hello'); i++) { await A.evaluate(() => { document.querySelector('.msgs').scrollTop = 0; }); await wait(700); } if (!await A.$('.hello')) throw new Error('끝에 닿지 못함'); await A.evaluate(() => { document.querySelector('.msgs').scrollTop = 0; }); await wait(300); await shot(A, 'top'); if (!await A.$('.newb:not(.hide)')) throw new Error('맨 아래로 버튼 없음'); });
await step('키보드가 올라와도 입력창 보임 / 가로 화면', async () => {
  await B.evaluate(() => document.querySelector('.ch').click()); await wait(900);
  for (const [w, hh] of [[390, 460], [844, 390]]) { await B.setViewport({ width: w, height: hh, isMobile: true, hasTouch: true, deviceScaleFactor: 2 }); await wait(700); const r = await B.evaluate(() => { const x = document.querySelector('.comp .in2').getBoundingClientRect(); return x.bottom <= innerHeight && x.top > 0 && x.width > 100; }); await shot(B, `m-${w}x${hh}`); if (!r) throw new Error(`${w}x${hh}에서 가려짐`); }
  await B.setViewport({ width: 412, height: 915, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
});
await step('가로 스크롤 없음 (큰 글자)', async () => { for (const p of [A, B]) { await p.evaluate(async () => { const s = await import('/echo-messenger/js/store.js'); s.setPref('font', '2'); s.setPref('theme', 'light'); }); await wait(500); if (await p.evaluate(() => document.documentElement.scrollWidth > innerWidth)) throw new Error('넘침'); } await shot(A, 'light'); await shot(B, 'm-light-big'); });
await step('로그아웃하면 토큰 무효', async () => {
  const tok = await B.evaluate(() => localStorage.getItem('echo.token')); await B.evaluate(async () => { const s = await import('/echo-messenger/js/store.js'); const a = await import('/echo-messenger/js/api.js'); await a.api('logout'); s.emit('logout'); }); await B.waitForSelector('form', { timeout: 8000 });
  const r = await (await fetch(BASE + '/api', { method: 'POST', body: JSON.stringify({ action: 'me', token: tok }) })).json(); if (r.ok || r.error.code !== 'AUTH') throw new Error('토큰이 살아 있음'); await wait(300); await shot(B, 'm-login');
});
await step('오프라인에서도 앱이 열림', async () => {
  await A.goto(URL_ + '?sw'); await A.waitForFunction(() => navigator.serviceWorker.ready.then(() => true), { timeout: 10000 }); await wait(2500); await A.setOfflineMode(true); await A.goto(URL_ + '?sw'); await A.waitForSelector('.ch', { timeout: 8000 }); await A.evaluate(() => document.querySelector('.ch').click()); await wait(1200); const n = await A.evaluate(() => document.querySelectorAll('.msg').length); await A.setOfflineMode(false); if (!n) throw new Error('저장된 대화가 없음'); return `저장된 메시지 ${n}개 표시`;
});
console.log(rows.map(r => `${r[1]} ${r[0]} — ${r[2]}`).join('\n'));
console.log('화면 오류:', errors.length ? errors : '없음');
await b.close();
for (const f of ['echo-e2e-120MB.bin', 'echo-resume.bin', 'echo-relay.bin']) fs.rmSync(path.join(os.tmpdir(), f), { force: true });
