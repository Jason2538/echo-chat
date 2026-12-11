// 화면 요소 만들기 도구 (innerHTML을 쓰지 않아 안전하다)
import { drive } from '../api.js';

/** h('div.이름', {속성}, ...내용) 로 요소 만들기. 글자는 항상 텍스트로만 들어간다 */
export function h(tag, props, ...kids) {
  const [t, ...cls] = tag.split('.'), el = document.createElement(t || 'div');
  if (cls.length) el.className = cls.join(' ');
  if (props && (props instanceof Node || typeof props !== 'object' || Array.isArray(props))) { kids.unshift(props); props = null; }
  for (const [k, v] of Object.entries(props || {})) {
    if (v === null || v === undefined || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'class') el.className += ' ' + v;
    else if (k === 'style') Object.entries(v).forEach(([a, b]) => (a.startsWith('--') ? el.style.setProperty(a, b) : el.style[a] = b));
    else if (k === 'data') Object.assign(el.dataset, v);
    else if (k in el && k !== 'list') el[k] = v;
    else el.setAttribute(k, v);
  }
  el.append(...kids.flat(Infinity).filter(x => x !== null && x !== undefined && x !== false));
  return el;
}
/** 아이콘 */
export function icon(name, size = 22) {
  const ns = 'http://www.w3.org/2000/svg', s = document.createElementNS(ns, 'svg'), u = document.createElementNS(ns, 'use');
  s.setAttribute('class', 'ic'); s.setAttribute('width', size); s.setAttribute('height', size); s.setAttribute('aria-hidden', 'true');
  u.setAttribute('href', 'assets/icons/sprite.svg#' + name);
  s.append(u);
  return s;
}
/** 아이콘 버튼 */
export const ib = (name, label, onclick, cls = '') => h('button.ib', { class: cls, title: label, 'aria-label': label, onclick }, icon(name));

const hue = id => { let n = 0; for (const c of String(id)) n = (n * 31 + c.charCodeAt(0)) >>> 0; return n % 360; };
/** 사용자별 이름 색 */
export const nameColor = id => `light-dark(hsl(${hue(id)} 65% 34%), hsl(${hue(id)} 72% 74%))`;
export const tint = id => `linear-gradient(135deg, hsl(${hue(id)} 52% 58%), hsl(${(hue(id) + 40) % 360} 55% 44%))`;
/** 이름의 첫 글자 */
const first = n => [...String(n || '?').trim()][0] || '?';
/** 프로필 동그라미. pres: true/false면 온라인 점 표시 */
export function avatar(u, size = 40, pres) {
  const el = h('div.av', { style: { width: size + 'px', height: size + 'px', fontSize: size * .42 + 'px', backgroundImage: u.gone ? 'linear-gradient(#80848e,#6d6f78)' : tint(u.id) } });
  if (u.avatar) {
    // 사진을 못 불러오면 글자 프로필로 되돌아간다
    const img = new Image();
    el.textContent = first(u.name);
    img.onload = () => { el.firstChild.textContent = ''; el.style.backgroundImage = `url("${img.src}")`; };
    img.src = drive.thumb(u.avatar, 200);
  } else el.textContent = first(u.name);
  if (pres !== undefined) el.append(h('i.pres', { class: pres ? 'on' : '' }));
  return el;
}
/** 시각 표시 */
export const hm = t => new Date(t).toLocaleTimeString('ko', { hour: 'numeric', minute: '2-digit' });
export const dayKey = t => new Date(t).toDateString();
export const dayName = t => new Date(t).toLocaleDateString('ko', { year: 'numeric', month: 'long', day: 'numeric', weekday: 'long' });
/** 목록용 짧은 시각 */
export function shortTime(t) {
  if (dayKey(t) === dayKey(Date.now())) return hm(t);
  if (dayKey(t) === dayKey(Date.now() - 86400000)) return '어제';
  return new Date(t).toLocaleDateString('ko', { month: 'numeric', day: 'numeric' });
}
/** 파일 크기 표시 */
export function size(n) {
  const u = ['B', 'KB', 'MB', 'GB', 'TB'];
  let i = 0;
  while (n >= 1024 && i < 4) { n /= 1024; i++; }
  return (i && n < 100 ? n.toFixed(1) : Math.round(n)) + ' ' + u[i];
}
/** 파일 종류 아이콘 */
export function fileIcon(name, mime = '') {
  const e = (/\.(\w+)$/.exec(name) || [])[1]?.toLowerCase() || '';
  const k = e === 'pdf' ? 'pdf' : /^(docx?|hwpx?|txt|rtf|odt|pages)$/.test(e) ? 'doc' : /^(xlsx?|csv|ods|numbers)$/.test(e) ? 'sheet' : /^(pptx?|odp|key)$/.test(e) ? 'slide'
    : /^(zip|7z|rar|gz|tar|apk|iso)$/.test(e) ? 'zip' : mime.startsWith('audio') ? 'audio' : mime.startsWith('video') ? 'video' : /^(js|ts|py|java|c|cpp|html|css|json|kt|swift|sh|md)$/.test(e) ? 'code' : 'etc';
  return h('img', { src: `assets/filetypes/${k}.svg`, alt: '' });
}
export const isMobile = () => matchMedia('(max-width: 767px), (max-height: 500px)').matches;
export const isTouch = matchMedia('(pointer: coarse)').matches;
/** 길게 누르기 + 오른쪽 클릭을 한 번에 처리 */
export function longPress(el, fn) {
  let t, x, y, fired = false;
  el.addEventListener('touchstart', e => { fired = false; x = e.touches[0].clientX; y = e.touches[0].clientY; t = setTimeout(() => { fired = true; navigator.vibrate?.(12); fn(e, true); }, 430); }, { passive: true });
  el.addEventListener('touchmove', e => { if (Math.hypot(e.touches[0].clientX - x, e.touches[0].clientY - y) > 10) clearTimeout(t); }, { passive: true });
  el.addEventListener('touchend', e => { clearTimeout(t); if (fired) e.preventDefault(); });
  el.addEventListener('touchcancel', () => clearTimeout(t));
  el.addEventListener('contextmenu', e => { e.preventDefault(); if (!isTouch) fn(e, false); });
}
