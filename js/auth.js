// 온보딩 · 로그인 · 회원가입
import { S, saveToken, emit } from './store.js';
import { api, device, isIOS, isApp } from './api.js';
import { h } from './ui/dom.js';
import { sheet } from './ui/layers.js';

const SLIDES = [
  ['onboard1', '우리만의 공간', '서버를 만들고 채널을 나눠\n친구들과 이야기해요.'],
  ['onboard2', '지금 읽었는지 바로', '읽지 않은 사람 수와 입력 중 표시를\n실시간으로 볼 수 있어요.'],
  ['onboard3', '큰 파일도 거뜬하게', '사진, 동영상, 몇 GB짜리 파일도\n그대로 보낼 수 있어요.'],
];
/** 로그인 전 화면 */
export function showAuth() {
  const app = document.getElementById('app');
  if (localStorage.getItem('echochat.seen')) return login(app);
  let i = 0;
  const draw = () => {
    const [img, t, d] = SLIDES[i];
    app.replaceChildren(h('div.auth.scroll', h('div', h('img.ill', { src: `assets/illustrations/${img}.svg`, alt: '' }), h('h1', t), h('p.sub', { style: { whiteSpace: 'pre-line' } }, d), h('div.pg', SLIDES.map((_, k) => h('i', { class: k === i ? 'on' : '' }))),
      h('button.btn.wide', { onclick: () => { if (++i < SLIDES.length) return draw(); localStorage.setItem('echochat.seen', '1'); login(app); } }, i < SLIDES.length - 1 ? '다음' : '시작하기'))));
  };
  draw();
}
/** 로그인/가입 양식 */
function login(app, join = false) {
  const err = h('p.err', { role: 'alert' }), btn = h('button.btn.wide', { type: 'submit' }, join ? '가입하기' : '로그인');
  const f = (name, label, props) => h('label.field', h('span', label), h('input', { name, required: true, autocapitalize: 'none', spellcheck: false, ...props }));
  const form = h('form', { onsubmit: async e => {
    e.preventDefault();
    err.textContent = ''; btn.disabled = true; btn.textContent = '잠시만요…';
    const v = Object.fromEntries(new FormData(form));
    try {
      const d = await api(join ? 'signup' : 'login', { ...v, device });
      saveToken(d.token); S.me = d.user;
      emit('login', join);
    } catch (x) { err.textContent = x.message; btn.disabled = false; btn.textContent = join ? '가입하기' : '로그인'; }
  } },
  f('loginId', '아이디', { autocomplete: 'username', maxLength: 20, placeholder: join ? '영문 소문자·숫자·_ 4~20자' : '' }),
  f('password', '비밀번호', { type: 'password', autocomplete: join ? 'new-password' : 'current-password', maxLength: 100, placeholder: join ? '영문+숫자 8자 이상' : '' }),
  join ? [f('displayName', '이름', { maxLength: 20, placeholder: '친구들에게 보일 이름', autocapitalize: 'words', autocomplete: 'nickname' }), f('inviteCode', '가입 초대 코드', { maxLength: 20, placeholder: '친구에게 받은 코드', autocomplete: 'off' })] : null,
  err, btn);
  app.replaceChildren(h('div.auth.scroll', h('div', h('img.logo', { src: 'assets/app-icon/icon-192.png', alt: 'Echo' }), h('h1', join ? '계정 만들기' : '다시 만나서 반가워요'), h('p.sub', join ? '초대받은 친구만 가입할 수 있어요.' : 'Echo에 로그인하세요.'), form,
    h('button.btn.plain.wide', { style: { marginTop: '8px' }, onclick: () => login(app, !join) }, join ? '이미 계정이 있어요' : '처음이에요. 가입하기'))));
  if (isIOS && !isApp && !sessionStorage.getItem('ios')) { sessionStorage.setItem('ios', '1'); iosGuide(); }
}
/** 아이폰: 홈 화면에 추가 안내 */
export function iosGuide() {
  sheet({ title: '아이폰에 설치하기', body: [h('img', { src: 'assets/illustrations/ios-add.svg', alt: '화면 아래 공유 버튼 위치', style: { width: '100%' } }), h('p', { style: { whiteSpace: 'pre-line', lineHeight: 1.7 } }, '1. 사파리 화면 아래(또는 위)의 공유 버튼을 눌러요.\n2. ‘홈 화면에 추가’를 눌러요.\n3. 홈 화면에 생긴 Echo로 다시 열어요.'), h('p.muted', { style: { marginTop: '8px' } }, '이렇게 설치해야 알림을 받을 수 있어요. (iOS 16.4 이상)')] });
}
