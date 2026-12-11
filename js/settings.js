// 설정 화면
import { S, prefs, setPref, emit } from './store.js';
import { api, stats, isIOS, isApp } from './api.js';
import { h, icon, avatar, size } from './ui/dom.js';
import { sheet, form, confirmBox, guard, toast } from './ui/layers.js';
import { sw } from './info.js';
import { pickAvatar, uploadMode } from './upload.js';
import { pushState, enablePush, disablePush, refreshPush, fcmToken } from './push.js';
import { ding, kick } from './sync.js';
import { iosGuide } from './auth.js';

export const VERSION = '1.0.0';
let installEvt = null;
addEventListener('beforeinstallprompt', e => { e.preventDefault(); installEvt = e; });

/** 설정 내용 만들기 (휴대폰 "나" 탭과 PC 설정 창에서 함께 쓴다) */
export function settingsBody() {
  const root = h('div');
  const row = (ic, label, right, run) => h(run ? 'button.row' : 'div.row', run ? { onclick: run } : null, icon(ic), h('span.grow', label), right ?? (run ? icon('chevron', 18) : null));
  const seg = (k, opts) => h('div.seg', { style: { width: '230px' } }, opts.map(([v, t]) => h('button', { class: prefs[k] === v ? 'on' : '', onclick: () => { setPref(k, v); draw(); } }, t)));
  const sec = (t, ...kids) => [h('div.sec', t), h('div.card', kids)];
  function draw() {
    const me = S.me, ps = pushState();
    const store = h('small', '확인 중…'), bar = h('i', { style: { width: 0 } }), ttl = h('span');
    const ping = h('small.muted', stats.last ? `응답 ${stats.last}ms` : '');
    root.replaceChildren(
      h('div.card', h('button.row', { onclick: () => editProfile(draw) }, avatar(me, 60, true), h('span.grow', h('b', me.name), h('small', '@' + me.login), me.status ? h('small', me.status) : null), icon('pencil', 20))),
      ...(!isApp && (installEvt || isIOS) ? sec('앱 설치', row('phone', '휴대폰에 앱으로 설치', null, () => { if (installEvt) { installEvt.prompt(); installEvt = null; } else iosGuide(); })) : []),
      ...sec('알림',
        ps === 'on' || ps === 'off' ? row('bell', '이 기기에서 알림 받기', sw(ps === 'on', async v => { v ? await enablePush() : await disablePush(); draw(); }))
          : row('bell-off', ({ denied: '알림이 차단됨 (기기 설정에서 허용)', 'ios-install': '알림을 받으려면 먼저 앱을 설치하세요', none: '이 브라우저는 알림을 지원하지 않아요', nofb: '푸시 알림 준비 중' })[ps], null, ps === 'ios-install' ? iosGuide : null),
        ps === 'on' ? row('send', '테스트 알림 보내기', null, () => guard(async () => { await api('testPush'); toast('보냈어요. 앱을 닫고 잠시 기다려 보세요.'); })) : null,
        row('lock', '알림에 내용 숨기기', sw(prefs.hide, async v => { setPref('hide', v); refreshPush(true); })),
        row('play', '앱 안 알림음', sw(prefs.sound, async v => { setPref('sound', v); if (v) ding(); }))),
      ...sec('화면', row('moon', '테마', seg('theme', [['dark', '다크'], ['light', '라이트'], ['system', '시스템']])), row('pencil', '글자 크기', seg('font', [['0', '작게'], ['1', '보통'], ['2', '크게']]))),
      ...sec('저장 공간', h('div.row', icon('file'), h('span.grow', h('b', '구글 드라이브'), store, h('div.bar', { style: { marginTop: '6px' } }, bar))), ttl, row('send', '업로드 방식', h('small.muted', uploadMode()))),
      ...sec('계정', row('lock', '비밀번호 바꾸기', null, changePw), row('logout', '로그아웃', null, () => logout(false)), row('logout', '모든 기기에서 로그아웃', null, () => logout(true)), row('trash', '회원 탈퇴', null, leave)),
      ...sec('정보', row('server', '서버 상태', ping, () => guard(async () => { ping.textContent = '확인 중…'; try { await api('ping'); ping.textContent = `정상 · ${stats.last}ms (서버 ${stats.server}ms)`; } catch (e) { ping.textContent = '연결 안 됨'; } })), row('chat', 'Echo 버전', h('small.muted', VERSION))));
    api('storageInfo').then(d => {
      store.textContent = `${size(d.used)} / ${size(d.limit)} 사용 중`; bar.style.width = d.used / d.limit * 100 + '%';
      if (d.admin) ttl.replaceWith(row('clock', '파일 자동 삭제', h('small.muted', d.ttl ? d.ttl + '일 후' : '꺼짐'), () => form({ title: '파일 자동 삭제', text: '올린 지 며칠이 지난 파일을 매일 새벽 자동으로 휴지통에 보냅니다. 0이면 끕니다.', fields: [{ key: 'days', label: '일수 (0~365)', value: String(d.ttl), type: 'number' }], yes: '저장', submit: async v => { await api('setFileTtl', { days: Number(v.days) }); draw(); } })));
    }).catch(() => { store.textContent = '확인할 수 없어요'; });
  }
  draw();
  return root;
}
/** PC: 설정 창 열기 */
export function openSettings() { sheet({ title: '설정', full: true, body: settingsBody() }); }

/** 프로필 편집 */
function editProfile(done) {
  const s = form({ title: '프로필 편집', fields: [{ key: 'displayName', label: '이름', value: S.me.name, max: 20 }, { key: 'statusMessage', label: '상태 메시지', value: S.me.status, max: 60 }], yes: '저장', submit: async v => { took(await api('updateProfile', v)); done(); } });
  const took = d => { S.me = S.users[d.user.id] = d.user; emit('rooms'); kick(); };
  s.body.prepend(h('button.btn.gray.wide', { style: { marginBottom: '16px' }, onclick: () => pickAvatar(async data => { took(await api('uploadAvatar', { data })); done(); }) }, icon('camera', 20), '프로필 사진 바꾸기'));
}
/** 비밀번호 바꾸기 */
function changePw() {
  form({ title: '비밀번호 바꾸기', text: '바꾸면 다른 기기에서는 로그아웃돼요.', fields: [{ key: 'oldPassword', label: '현재 비밀번호', type: 'password' }, { key: 'newPassword', label: '새 비밀번호 (영문+숫자 8자 이상)', type: 'password' }], yes: '바꾸기', submit: async v => { await api('changePassword', v); toast('비밀번호를 바꿨어요.'); } });
}
/** 로그아웃 */
async function logout(all) {
  if (!await confirmBox('로그아웃', all ? '모든 기기에서 로그아웃할까요?' : '이 기기에서 로그아웃할까요?', '로그아웃', true)) return;
  await guard(() => api(all ? 'logoutAll' : 'logout', { fcmToken: fcmToken() || undefined }));
  emit('logout');
}
/** 회원 탈퇴 */
function leave() {
  form({ title: '회원 탈퇴', text: '계정이 사라지고 되돌릴 수 없어요. 보낸 메시지는 ‘알 수 없음’으로 남아요.', fields: [{ key: 'password', label: '비밀번호 확인', type: 'password' }], yes: '탈퇴', red: true, submit: async v => { await api('deleteAccount', v); setTimeout(() => emit('logout'), 100); } });
}
