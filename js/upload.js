// 파일 올리기: 브라우저 → Drive 직접(8MB 조각), 막히면 서버 대행으로 자동 전환, 끊기면 이어 올리기
import { S, emit, idb, merge, prefs, setPref } from './store.js';
import { api, CFG, ApiError } from './api.js';
import { h, size, isMobile } from './ui/dom.js';
import { sheet, toast, guard } from './ui/layers.js';
import { kick } from './sync.js';

const CHUNK = 8 * 1048576, RELAY = 4 * 1048576;
let relay = false;    // true면 서버 대행 모드
let busy = false;
export const uploadMode = () => (relay ? '서버 대행' : '직접 업로드');
const wait = ms => new Promise(r => setTimeout(r, ms));

/** 파일 고르기 창 열기 */
export function pick(roomId, accept = '', camera = false) {
  const i = h('input', { type: 'file', multiple: !camera, accept });
  if (camera) i.setAttribute('capture', 'environment');
  i.onchange = () => addFiles(roomId, [...i.files]);
  i.click();
}
/** 고른 파일들을 올리기 목록에 추가. 사진이 있으면 화질을 묻는다 */
export async function addFiles(roomId, files) {
  files = files.filter(f => f.size > 0);
  if (!files.length) return;
  const shrinkable = f => /^image\/(jpeg|png|webp|heic|heif)$/.test(f.type);
  if (files.some(shrinkable)) {
    const q = await askQuality(files);
    if (!q) return;
    if (q === 'hq') files = await Promise.all(files.map(f => (shrinkable(f) ? shrink(f) : f)));
  }
  for (const f of files) {
    const j = { id: crypto.randomUUID(), roomId, file: f, name: f.name, size: f.size, mime: f.type, sent: 0, pct: 0, state: 'wait', note: '', at: Date.now() };
    S.jobs.push(j);
  }
  emit('msgs', roomId);
  runJobs();
}
/** 사진 화질 고르기 */
function askQuality(files) {
  return new Promise(done => {
    let ans = null;
    const b = (k, t, d, cls) => h('button.btn.wide', { class: cls, style: { marginTop: '10px', minHeight: '56px', flexDirection: 'column', gap: 0 }, onclick: () => { ans = k; s.close(); } }, t, h('small', { style: { fontWeight: 400, opacity: .85 } }, d));
    const s = sheet({ title: `파일 ${files.length}개 보내기`, onclose: () => done(ans), body: [h('p.muted', files.slice(0, 3).map(f => f.name).join(', ') + (files.length > 3 ? ` 외 ${files.length - 3}개` : '')), b('hq', '고화질', '긴 쪽을 2048px로 줄여 빠르게 보내요', ''), b('raw', '원본', '크기를 줄이지 않고 그대로 보내요', 'gray')] });
  });
}
/** 사진을 긴 변 max px로 줄이기 */
async function shrink(f, max = 2048) {
  try {
    const bmp = await createImageBitmap(f, { imageOrientation: 'from-image' }), k = Math.min(1, max / Math.max(bmp.width, bmp.height));
    if (k === 1 && f.type === 'image/jpeg') return f;
    const c = h('canvas', { width: Math.round(bmp.width * k), height: Math.round(bmp.height * k) });
    c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
    const type = f.type === 'image/png' || f.type === 'image/webp' ? 'image/webp' : 'image/jpeg';
    const b = await new Promise(r => c.toBlob(r, type, .87));
    if (!b || b.size >= f.size) return f;
    return new File([b], f.name.replace(/\.\w+$/, '') + (b.type === 'image/webp' ? '.webp' : b.type === 'image/png' ? '.png' : '.jpg'), { type: b.type });
  } catch { return f; }
}
/** 올리기 취소 */
export function cancelJob(j) { j.state = 'cancel'; j.xhr?.abort(); S.jobs = S.jobs.filter(x => x !== j); emit('msgs', j.roomId); }
/** 실패한 파일 다시 시도 */
export function retryJob(j) { j.state = 'wait'; emit('msgs', j.roomId); runJobs(); }

/** 대기 중인 파일을 하나씩 올린다 */
async function runJobs() {
  if (busy) return;
  busy = true;
  let j;
  while ((j = S.jobs.find(x => x.state === 'wait'))) {
    j.state = 'run';
    try { await upload(j); }
    catch (e) { if (j.state !== 'cancel') { j.state = 'fail'; j.note = e.message; emit('msgs', j.roomId); } }
  }
  busy = false;
}
addEventListener('beforeunload', e => { if (S.jobs.some(j => j.state === 'run')) e.preventDefault(); });

/** 파일 하나 올리기 */
async function upload(j) {
  const key = [j.roomId, j.name, j.size, j.file.lastModified].join('|');
  let up = await idb.get('uploads', key), off = 0;
  // 같은 파일을 올리다 만 기록이 있으면 이어 올린다 (세션은 일주일 유지)
  if (up && Date.now() - up.at < 6 * 86400000) {
    try { const st = await api('uploadStatus', { uploadId: up.uploadId }); off = st.done ? j.size : st.offset; if (off) j.note = '이어서 올리는 중'; }
    catch (e) { if (e.code === 'NET') throw e; up = null; }
  } else up = null;
  if (!up) {
    up = { ...(await api('createUpload', { roomId: j.roomId, fileName: j.name, size: j.size, mimeType: j.mime })), at: Date.now() };
    await idb.set('uploads', key, up);
  }
  let errs = 0, stuck = -1;
  const t0 = Date.now(), o0 = off;
  while (off < j.size) {
    if (j.state === 'cancel') throw new Error('취소됨');
    const end = Math.min(j.size, off + (relay ? RELAY : CHUNK));
    try {
      const st = relay ? await api('uploadChunkRelay', { uploadId: up.uploadId, offset: off, data: await b64(j.file.slice(off, end)) }, { timeout: 120000 }) : await put(j, up.url, off, end, t0, o0);
      const next = st.done ? j.size : st.offset ?? await where(up);
      if (next <= off) throw new ApiError('NET', '전송이 진행되지 않아요.');
      off = next; errs = 0;
      progress(j, off, t0, o0);
    } catch (e) {
      if (j.state === 'cancel') throw e;
      if (['UPLOAD_EXPIRED', 'NO_UPLOAD'].includes(e.code)) { await idb.del('uploads', key); throw e; }
      if (++errs > 12) throw new Error('인터넷 연결이 불안정해요. 다시 시도해 주세요.');
      j.note = '연결을 기다리는 중…'; emit('msgs', j.roomId);
      await wait(Math.min(15000, 800 * 2 ** errs));
      // 실제로 어디까지 올라갔는지 서버에 확인
      try {
        const at = await where(up);
        if (at > off) { off = at; errs = 0; }
        // 서버와는 연결되는데 직접 업로드만 계속 막히면 대행 모드로 전환
        else if (!relay && errs >= 2 && navigator.onLine) { relay = true; errs = 0; console.warn('직접 업로드가 막혀 서버 대행으로 전환'); }
      } catch (x) { if (x.code !== 'NET') throw x; }
    }
  }
  j.pct = 100; j.note = '마무리하는 중…'; emit('msgs', j.roomId);
  // Drive 검색에 반영되기까지 잠깐 걸릴 수 있어 몇 번 다시 시도
  for (let i = 0; ; i++) {
    try {
      const d = await api('finalizeUpload', { uploadId: up.uploadId, clientMsgId: j.id });
      if (d.msg.file && /^image\//.test(j.mime)) d.msg.file.local = URL.createObjectURL(j.file); // 썸네일 대기 없이 바로 표시
      S.jobs = S.jobs.filter(x => x !== j);
      await idb.del('uploads', key);
      merge(j.roomId, [d.msg]); emit('msgs', j.roomId); kick();
      return;
    } catch (e) { if (i > 5 || !['NOT_DONE', 'NET', 'BUSY', 'SERVER'].includes(e.code)) throw e; await wait(1200 * (i + 1)); }
  }
}
/** 서버에 현재 위치 묻기 */
async function where(up) { const s = await api('uploadStatus', { uploadId: up.uploadId }); return s.done ? Infinity : s.offset; }
/** 조각 하나를 Drive에 직접 올리기 */
function put(j, url, off, end, t0, o0) {
  return new Promise((ok, no) => {
    const x = j.xhr = new XMLHttpRequest();
    x.open('PUT', url);
    x.setRequestHeader('Content-Range', `bytes ${off}-${end - 1}/${j.size}`);
    x.timeout = 300000;
    x.upload.onprogress = e => progress(j, off + e.loaded, t0, o0);
    x.onload = () => {
      if (x.status === 200 || x.status === 201) return ok({ done: true });
      if (x.status === 308) { const m = /-(\d+)/.exec(x.getResponseHeader('Range') || ''); return ok(m ? { offset: Number(m[1]) + 1 } : {}); }
      no(new ApiError(x.status === 404 || x.status === 410 ? 'UPLOAD_EXPIRED' : 'NET', '업로드 오류 ' + x.status));
    };
    x.onerror = x.ontimeout = x.onabort = () => no(new ApiError('NET', '연결이 끊겼어요.'));
    x.send(j.file.slice(off, end));
  });
}
let lastPaint = 0;
/** 진행률·속도·남은 시간 표시 */
function progress(j, n, t0, o0) {
  j.sent = n; j.pct = Math.min(99, n / j.size * 100);
  const sp = (n - o0) / Math.max(.5, (Date.now() - t0) / 1000), left = (j.size - n) / Math.max(1, sp);
  j.note = `${size(n)} / ${size(j.size)} · ${size(sp)}/초 · ${left > 90 ? Math.round(left / 60) + '분' : Math.ceil(left) + '초'} 남음`;
  if (Date.now() - lastPaint > 250) { lastPaint = Date.now(); emit('msgs', j.roomId); }
}
/** 파일 조각 → base64 */
const b64 = blob => new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok(r.result.slice(r.result.indexOf(',') + 1)); r.onerror = no; r.readAsDataURL(blob); });

/** 프로필 사진 고르기: 가운데를 512px 정사각형으로 잘라 fn(base64) */
export function pickAvatar(fn) {
  const i = h('input', { type: 'file', accept: 'image/*' });
  i.onchange = () => i.files[0] && guard(async () => {
    const bmp = await createImageBitmap(i.files[0], { imageOrientation: 'from-image' }).catch(() => { throw new Error('이 사진은 열 수 없어요.'); });
    const s = Math.min(bmp.width, bmp.height), c = h('canvas', { width: 512, height: 512 });
    c.getContext('2d').drawImage(bmp, (bmp.width - s) / 2, (bmp.height - s) / 2, s, s, 0, 0, 512, 512);
    toast('사진을 올리는 중…');
    await fn(c.toDataURL('image/jpeg', .88).split(',')[1]);
    toast('사진을 바꿨어요.');
  });
  i.click();
}
