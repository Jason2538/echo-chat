// 아이콘·로고·일러스트·스플래시를 전부 코드로 그려서 assets/ 에 저장한다: node tools/build-assets.mjs
import fs from 'node:fs';
import path from 'node:path';
import { Resvg } from '@resvg/resvg-js';

const ROOT = path.join(import.meta.dirname, '..'), A = path.join(ROOT, 'assets');
const write = (f, s) => { const p = path.join(A, f); fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, s); };
const png = (f, svg, w) => write(f, new Resvg(svg, { fitTo: { mode: 'width', value: w } }).render().asPng());

/* ---------- 1. UI 아이콘 (24x24, 둥근 선 1.8px) ---------- */
const P = d => `<path d="${d}"/>`, C = (x, y, r, f) => `<circle cx="${x}" cy="${y}" r="${r}"${f ? ' fill="currentColor" stroke="none"' : ''}/>`;
const R = (x, y, w, h, r) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${r}"/>`;
const ICONS = {
  chat: P('M12 4c4.7 0 8.5 3.1 8.5 7s-3.8 7-8.5 7c-1 0-2-.1-2.900-.4L4.500 19.500l1.200-3.600C4.300 14.600 3.500 12.900 3.500 11c0-3.900 3.800-7 8.500-7z'),
  friends: C(9, 8, 3.4) + P('M2.800 19.500c.5-3.400 3-5.300 6.200-5.300s5.700 1.900 6.200 5.300') + P('M15.500 4.900a3.300 3.300 0 0 1 0 6.300M18 14.700c1.800.8 2.900 2.500 3.200 4.800'),
  gear: C(12, 12, 3) + P('M12 2.800v2.600M12 18.600v2.600M2.800 12h2.600M18.600 12h2.600M5.500 5.500l1.800 1.800M16.700 16.700l1.800 1.800M5.500 18.500l1.800-1.800M16.700 7.300l1.800-1.800') + C(12, 12, 6.6),
  pencil: P('M4 20l1-4L16.500 4.500a2 2 0 0 1 2.900 2.900L8 19l-4 1z') + P('M14.500 6.500l3 3'),
  plus: P('M12 5v14M5 12h14'),
  camera: P('M4.500 8h2.700l1.600-2.500h6.400L16.800 8h2.700A1.500 1.500 0 0 1 21 9.500v8a1.500 1.500 0 0 1-1.500 1.500h-15A1.500 1.500 0 0 1 3 17.500v-8A1.500 1.500 0 0 1 4.500 8z') + C(12, 13, 3.4),
  image: R(3.5, 4.5, 17, 15, 3) + C(8.6, 9.4, 1.5) + P('M4 17l4.700-4.500 3.300 3 3.600-4 4.600 5'),
  file: P('M6.500 3.500h7l4.500 4.500v11a1.500 1.500 0 0 1-1.500 1.500h-10A1.500 1.500 0 0 1 5 19V5a1.500 1.500 0 0 1 1.500-1.500z') + P('M13.500 3.500V8H18'),
  send: P('M4.500 11.900L20 4.500l-4.700 15.500-3.600-6.200-7.200-1.900z') + P('M11.700 13.800L20 4.500'),
  back: P('M14.500 5l-7 7 7 7'), chevron: P('M9 6l6 6-6 6'), down: P('M12 5v14M6 13l6 6 6-6'), caret: P('M6 9.500l6 6 6-6'),
  search: C(11, 11, 6.5) + P('M16 16l4.500 4.500'),
  bell: P('M6 16.500V11a6 6 0 0 1 12 0v5.500l1.500 1.500h-15L6 16.500z') + P('M10 20.500c.5.600 1.200 1 2 1s1.500-.4 2-1'),
  'bell-off': P('M6 16.500V11c0-1 .2-1.900.6-2.700M9.500 5.600A6 6 0 0 1 18 11v3.500M4.500 18H16M10 20.500c.5.600 1.200 1 2 1s1.500-.4 2-1M4 4l16 16'),
  pin: P('M9 3.500h6l-.7 6 3.200 3.500v1.500h-11V13l3.200-3.500L9 3.500zM12 14.500v6'),
  trash: P('M4.500 6.500h15M9 6.500V4.500a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2M6.500 6.500l.8 12.600a1.500 1.500 0 0 0 1.500 1.400h6.400a1.500 1.500 0 0 0 1.500-1.400l.8-12.600M10 10.500v6M14 10.500v6'),
  reply: P('M9.500 6L4 11.500 9.500 17M4.500 11.500H14a6 6 0 0 1 6 6v1'),
  copy: R(8.5, 8.5, 12, 12, 2.5) + P('M15.500 8.500v-3A2 2 0 0 0 13.500 3.500h-8a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h3'),
  download: P('M12 4v11M7 10.500l5 5 5-5M5 20h14'), share: P('M12 15V4M8 7.500L12 3.500l4 4M6.500 11H6a1.500 1.500 0 0 0-1.500 1.500v6.500A1.500 1.500 0 0 0 6 20.500h12a1.500 1.500 0 0 0 1.500-1.500v-6.500A1.500 1.500 0 0 0 18 11h-.5'),
  close: P('M6 6l12 12M18 6L6 18'), check: P('M5 12.500l4.500 4.500L19 7.500'), clock: C(12, 12, 8.5) + P('M12 7.500V12l3 2'),
  alert: C(12, 12, 8.5) + P('M12 7.500v5.500') + C(12, 16.3, 1.1, 1), lock: R(5, 10.5, 14, 10, 2.5) + P('M8 10.500V8a4 4 0 0 1 8 0v2.500'),
  'user-plus': C(10, 8, 3.6) + P('M3 20c.5-3.700 3.200-5.700 7-5.700 1.600 0 3 .4 4.100 1.100M18 14.500v6M15 17.500h6'),
  more: C(5.5, 12, 1.6, 1) + C(12, 12, 1.6, 1) + C(18.5, 12, 1.6, 1), play: P('M8 5.500v13l10.500-6.500L8 5.500z'),
  mic: R(9, 3.5, 6, 11, 3) + P('M5.500 11.500a6.500 6.500 0 0 0 13 0M12 18v3'),
  smile: C(12, 12, 8.5) + P('M8.300 14c.9 1.400 2.200 2.100 3.700 2.100s2.800-.7 3.700-2.100') + C(9, 10, 1.1, 1) + C(15, 10, 1.1, 1),
  hash: P('M10 4L7.500 20M16.500 4L14 20M4.500 9h16M3.500 15h16'), logout: P('M14 4H6.500A1.500 1.500 0 0 0 5 5.500v13A1.500 1.500 0 0 0 6.500 20H14M10 12h10M16.500 8l4 4-4 4'),
  crown: P('M4 8l4 4 4-6 4 6 4-4-1.500 10h-13L4 8z'), link: P('M10 14a4 4 0 0 0 5.700 0l3-3a4 4 0 0 0-5.700-5.700l-1 1M14 10a4 4 0 0 0-5.700 0l-3 3a4 4 0 0 0 5.700 5.700l1-1'),
  phone: R(7, 2.5, 10, 19, 2.5) + P('M11 18.500h2'), moon: P('M20 14.500A8.500 8.500 0 0 1 9.500 4a8.500 8.500 0 1 0 10.500 10.500z'), star: P('M12 3.800l2.500 5.200 5.700.8-4.100 4 1 5.700-5.100-2.700-5.100 2.700 1-5.700-4.100-4 5.700-.8L12 3.800z'),
  home: P('M4 11l8-7 8 7v8a1.500 1.500 0 0 1-1.500 1.500H14V15h-4v5.500H5.500A1.500 1.500 0 0 1 4 19v-8z'), server: R(4, 4, 16, 7, 2) + R(4, 13, 16, 7, 2) + C(8, 7.5, 1, 1) + C(8, 16.5, 1, 1),
  block: C(12, 12, 8.5) + P('M6 6l12 12'), user: C(12, 8, 4) + P('M4.500 20.500c.6-4 3.600-6 7.500-6s6.900 2 7.500 6'),
};
// 파일 종류 아이콘 (색이 있는 종이 + 글자)
const FT = { pdf: ['#F23F43', 'PDF'], doc: ['#3B82F6', 'DOC'], sheet: ['#23A55A', 'XLS'], slide: ['#F0762B', 'PPT'], zip: ['#B8860B', 'ZIP'], audio: ['#C026D3', 'MP3'], video: ['#5865F2', 'MP4'], code: ['#0E9AA7', '&lt;/&gt;'], etc: ['#80848E', 'FILE'] };
write('icons/sprite.svg', '<svg xmlns="http://www.w3.org/2000/svg">' + Object.entries(ICONS).map(([k, v]) => `<symbol id="${k}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${v}</symbol>`).join('') + '</svg>');
for (const [k, [c, t]] of Object.entries(FT)) write(`filetypes/${k}.svg`, `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 40 48"><path d="M6 2h19l11 11v29a4 4 0 0 1-4 4H6a4 4 0 0 1-4-4V6a4 4 0 0 1 4-4z" fill="${c}"/><path d="M25 2l11 11H28a3 3 0 0 1-3-3V2z" fill="#fff" opacity=".4"/><text x="19" y="36" font-family="Arial,sans-serif" font-size="11" font-weight="700" fill="#fff" text-anchor="middle">${t}</text></svg>`);

/* ---------- 2. 로고 ---------- */
const bubbles = (o = 1) => `<g><path d="M172 150h150c42 0 74 30 74 70s-32 70-74 70h-6l-40 36v-36H172c-42 0-74-30-74-70s32-70 74-70z" fill="#fff" opacity="${.55 * o}" transform="translate(-14,-34)"/><path d="M196 218h144c42 0 76 31 76 72s-34 72-76 72h-92l-48 42v-42h-4c-42 0-76-31-76-72s34-72 76-72z" fill="#fff"/><circle cx="222" cy="290" r="15" fill="#5865F2"/><circle cx="268" cy="290" r="15" fill="#5865F2"/><circle cx="314" cy="290" r="15" fill="#5865F2"/></g>`;
const grad = '<defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#7C86FF"/><stop offset=".55" stop-color="#5865F2"/><stop offset="1" stop-color="#3C45C6"/></linearGradient></defs>';
const svg = (w, h, body) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}">${body}</svg>`;
const iconSvg = svg(512, 512, `${grad}<rect width="512" height="512" fill="url(#g)"/><g transform="translate(0,-4)">${bubbles()}</g>`);
const maskSvg = svg(512, 512, `${grad}<rect width="512" height="512" fill="url(#g)"/><g transform="translate(56,52) scale(.78)">${bubbles()}</g>`);
write('app-icon/icon.svg', iconSvg);
for (const s of [1024, 512, 192, 180, 32, 16]) png(`app-icon/icon-${s}.png`, iconSvg, s);
png('app-icon/maskable-512.png', maskSvg, 512);
png('app-icon/badge-96.png', svg(512, 512, '<path d="M130 90h252c56 0 98 42 98 100v60c0 58-42 100-98 100H250l-96 84v-84h-24c-56 0-98-42-98-100v-60c0-58 42-100 98-100z" fill="#fff"/>'), 96);
write('app-icon/logo.svg', svg(512, 512, `<g transform="translate(-24,-30) scale(1.1)">${bubbles()}</g>`));

/* ---------- 3. 일러스트 (밝은/어두운 배경 모두 어울리는 색) ---------- */
const B = (x, y, w, h, c, o = 1) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${Math.min(h / 2, 14)}" fill="${c}" opacity="${o}"/>`, O = (x, y, r, c, o = 1) => `<circle cx="${x}" cy="${y}" r="${r}" fill="${c}" opacity="${o}"/>`;
const V = '#5865F2', G = '#23A55A', Y = '#F0B232', K = '#80848E', N = '#EB6F92';
const spark = O(48, 60, 5, Y) + O(352, 84, 7, N) + O(330, 220, 4, G) + O(66, 214, 6, V, .6) + O(200, 130, 108, V, .13);
const line = (y, c, w1, w2) => O(118, y, 18, c) + B(146, y - 13, w1, 10, c, .9) + B(146, y + 4, w2, 10, K, .5);
write('illustrations/onboard1.svg', svg(400, 260, spark + B(86, 40, 230, 180, V, .16) + line(80, V, 70, 150) + line(130, N, 54, 120) + line(180, G, 64, 140)));
write('illustrations/onboard2.svg', svg(400, 260, spark + B(70, 62, 190, 58, V) + B(92, 82, 110, 8, '#fff', .9) + B(92, 98, 70, 8, '#fff', .6) + `<text x="276" y="112" font-family="Arial,sans-serif" font-size="30" font-weight="700" fill="${V}">1</text>` + B(140, 146, 130, 54, K, .35) + O(178, 173, 8, K) + O(205, 168, 8, K) + O(232, 173, 8, K) + O(112, 173, 19, N) + O(125, 187, 7, G)));
write('illustrations/onboard3.svg', svg(400, 260, spark + `<g transform="rotate(-8 150 130)">${B(96, 66, 110, 130, N, .9)}${B(114, 90, 74, 8, '#fff', .8)}${B(114, 108, 54, 8, '#fff', .6)}</g><g transform="rotate(7 240 130)">${B(190, 60, 120, 140, V)}<path d="M204 176l30-36 22 24 16-18 24 30z" fill="#fff" opacity=".85"/>${O(276, 94, 13, Y)}</g>` + O(200, 208, 24, G) + '<path d="M200 218v-19M191 207l9-9 9 9" fill="none" stroke="#fff" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/>'));
write('illustrations/empty.svg', svg(400, 260, spark + B(110, 70, 180, 100, K, .28) + '<path d="M150 168l-6 34 40-34z" fill="#80848E" opacity=".28"/>' + O(165, 112, 7, V) + O(235, 112, 7, V) + `<path d="M180 134c10 12 30 12 40 0" fill="none" stroke="${V}" stroke-width="5" stroke-linecap="round"/>`));
write('illustrations/friends.svg', svg(400, 260, spark + O(150, 112, 34, N) + `<path d="M90 206c6-40 30-56 60-56s54 16 60 56z" fill="${N}" opacity=".75"/>` + O(250, 112, 34, V) + `<path d="M190 206c6-40 30-56 60-56s54 16 60 56z" fill="${V}" opacity=".85"/>`));
write('illustrations/offline.svg', svg(400, 260, spark + `<path d="M130 178a42 42 0 0 1 4-84 60 60 0 0 1 114-8 48 48 0 0 1 26 92z" fill="${K}" opacity=".4"/><path d="M150 70l110 130" stroke="#F23F43" stroke-width="9" stroke-linecap="round"/>`));
write('illustrations/ios-add.svg', svg(400, 260, `<rect x="110" y="14" width="180" height="232" rx="26" fill="none" stroke="${K}" stroke-width="5"/>` + B(128, 34, 144, 130, V, .14) + B(128, 186, 144, 40, K, .22) + `<g fill="none" stroke="${V}" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"><path d="M200 212v-22M192 197l8-8 8 8M188 203h-4v15h32v-15h-4"/></g><path d="M200 120v46M186 152l14 16 14-16" fill="none" stroke="${Y}" stroke-width="6" stroke-linecap="round" stroke-linejoin="round"/>` + B(140, 52, 120, 12, V, .5) + B(140, 74, 80, 12, K, .4)));

/* ---------- 4. 아이폰 시작 화면 ---------- */
const SP = [[440, 956, 3], [430, 932, 3], [402, 874, 3], [393, 852, 3], [390, 844, 3], [428, 926, 3], [375, 812, 3], [414, 896, 3], [414, 896, 2], [375, 667, 2]];
const links = [];
for (const [w, h, d] of SP) for (const [mode, bg] of [['light', '#F2F3F5'], ['dark', '#1E1F22']]) {
  const f = `splash/${w}x${h}@${d}-${mode}.png`, s = 96;
  png(f, svg(w, h, `${grad}<rect width="${w}" height="${h}" fill="${bg}"/><g transform="translate(${w / 2 - s / 2},${h / 2 - s / 2}) scale(${s / 512})"><rect width="512" height="512" rx="116" fill="url(#g)"/>${bubbles()}</g>`), w * d);
  links.push(`<link rel="apple-touch-startup-image" href="assets/${f}" media="(device-width:${w}px) and (device-height:${h}px) and (-webkit-device-pixel-ratio:${d}) and (prefers-color-scheme:${mode})">`);
}
const idx = path.join(ROOT, 'index.html');
if (fs.existsSync(idx)) fs.writeFileSync(idx, fs.readFileSync(idx, 'utf8').replace(/(<!--splash-->)[\s\S]*?(<!--\/splash-->)/, `$1\n${links.join('\n')}\n$2`));
console.log('완료: 아이콘', Object.keys(ICONS).length, '개, 스플래시', links.length, '개');
