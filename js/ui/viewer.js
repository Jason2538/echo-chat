// 사진·동영상 전체 화면 보기
import { drive } from '../api.js';
import { h, ib } from './dom.js';
import { pushLayer, toast } from './layers.js';

/** 파일 저장(다운로드) */
export function download(f) {
  h('a', { href: drive.down(f.id), target: '_blank', rel: 'noopener', download: f.name }).click();
}
/** 링크 공유 */
export function shareFile(f) {
  const url = new URL(`${drive.view(f.id).replace(/preview$/, 'view')}`, location.href).href;
  if (navigator.share) navigator.share({ title: f.name, url }).catch(() => {});
  else navigator.clipboard.writeText(url).then(() => toast('링크를 복사했어요.'));
}
/** 파일 크게 보기 */
export function openViewer(f, video) {
  let dismiss;
  const view = video ? h('iframe', { src: drive.view(f.id), allow: 'autoplay; fullscreen', allowFullscreen: true, title: f.name }) : h('img', { src: drive.thumb(f.id, 2000), alt: f.name, draggable: false });
  const el = h('div.viewer',
    h('nav.t', ib('close', '닫기', () => dismiss()), h('span.ell', f.name), h('span', { style: { display: 'flex', gap: '6px' } }, ib('share', '공유', () => shareFile(f)), ib('download', '저장', () => download(f)))), view);
  document.body.append(el);
  dismiss = pushLayer(() => el.remove());
  if (video) return;

  // 두 손가락 확대, 끌어서 이동, 아래로 쓸어 닫기, 두 번 눌러 확대
  const pts = new Map();
  let s = 1, x = 0, y = 0, base = null, tap = 0;
  const apply = anim => { view.style.transition = anim ? 'transform .25s' : 'none'; view.style.transform = `translate(${x}px,${y}px) scale(${s})`; };
  const state = () => {
    const p = [...pts.values()], cx = p.reduce((a, b) => a + b.x, 0) / p.length, cy = p.reduce((a, b) => a + b.y, 0) / p.length;
    return { n: p.length, cx, cy, d: p.length > 1 ? Math.hypot(p[0].x - p[1].x, p[0].y - p[1].y) : 0, s, x, y };
  };
  view.addEventListener('pointerdown', e => { view.setPointerCapture(e.pointerId); pts.set(e.pointerId, { x: e.clientX, y: e.clientY }); base = state(); });
  view.addEventListener('pointermove', e => {
    if (!pts.has(e.pointerId)) return;
    pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const c = state();
    if (c.n > 1 && base.d) {
      s = Math.min(6, Math.max(.8, base.s * c.d / base.d));
      const ox = base.cx - innerWidth / 2, oy = base.cy - innerHeight / 2, k = s / base.s;
      x = c.cx - base.cx + ox - (ox - base.x) * k; y = c.cy - base.cy + oy - (oy - base.y) * k;
    } else { x = base.x + c.cx - base.cx; y = base.y + c.cy - base.cy; if (s <= 1) el.style.background = `rgba(0,0,0,${Math.max(.3, .93 - Math.abs(y) / 600)})`; }
    apply();
  });
  const up = e => {
    if (!pts.delete(e.pointerId)) return;
    if (pts.size) { base = state(); return; }
    if (s <= 1) {
      if (y > 110) return dismiss();
      const still = Math.abs(x) < 6 && Math.abs(y) < 6;
      s = 1; x = y = 0; el.style.background = '';
      if (still && e.timeStamp - tap < 300) s = 2.5;
      tap = e.timeStamp;
    } else if (Math.abs(x - base.x) < 6 && Math.abs(y - base.y) < 6) { if (e.timeStamp - tap < 300) { s = 1; x = y = 0; } tap = e.timeStamp; }
    apply(true);
  };
  view.addEventListener('pointerup', up);
  view.addEventListener('pointercancel', up);
  view.addEventListener('wheel', e => { e.preventDefault(); s = Math.min(6, Math.max(1, s * (e.deltaY < 0 ? 1.15 : .87))); if (s === 1) x = y = 0; apply(); }, { passive: false });
}
