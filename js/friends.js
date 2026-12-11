// 친구 화면
import { S, emit, user } from './store.js';
import { api } from './api.js';
import { h, icon, ib, avatar } from './ui/dom.js';
import { sheet, form, guard, toast } from './ui/layers.js';
import { profileCard, openDm } from './info.js';

const CHO = 'ㄱㄲㄴㄷㄸㄹㅁㅂㅃㅅㅆㅇㅈㅉㅊㅋㅌㅍㅎ';
/** 이름의 초성 */
function cho(name) {
  const c = name.charCodeAt(0) - 0xac00;
  return c >= 0 && c < 11172 ? CHO[Math.floor(c / 588)] : /[a-z]/i.test(name[0]) ? name[0].toUpperCase() : '#';
}
let tab = 'all', query = '';

/** 친구 목록 새로 받기 */
export async function loadFriends() {
  const d = await api('listFriends');
  S.friends = d.friends;
  Object.assign(S.users, d.users);
  emit('friends');
}
/** 아이디로 친구 추가 */
export function addFriend() {
  form({ title: '친구 추가', text: `친구의 아이디를 정확히 입력하세요. 내 아이디는 ${S.me.login} 이에요.`, fields: [{ key: 'id', label: '아이디', placeholder: '예: minsu_01', max: 20 }], yes: '추가', submit: async v => {
    const { user: u } = await api('searchUser', { loginId: v.id });
    if (!u) throw new Error('그 아이디를 쓰는 사람이 없어요.');
    const d = await api('addFriend', { friendId: u.id });
    S.friends = d.friends; Object.assign(S.users, d.users);
    emit('friends'); toast(`${u.name} 님을 친구로 추가했어요.`);
  } });
}
/** 친구 화면 그리기 */
export function friendsPage() {
  const body = h('div.sc.scroll'), list = h('div');
  const inp = h('input.box', { type: 'search', placeholder: '친구 검색', value: query, oninput: () => { query = inp.value; draw(); }, style: { flex: 'none', marginBottom: '10px' } });
  const seg = h('div.seg');
  const cell = f => { const u = user(f.id); return h('div.row.tap', { onclick: () => profileCard(f.id) }, avatar(u, 42, S.online.has(f.id)), h('span.grow', h('b.ell', u.name), h('small.ell', f.blocked ? '차단됨' : u.status || (S.online.has(f.id) ? '온라인' : '@' + u.login))), f.blocked ? null : ib('chat', '메시지', e => { e.stopPropagation(); guard(() => openDm(f.id)); })); };
  function draw() {
    seg.replaceChildren(...[['all', '모두'], ['on', '온라인'], ['block', '차단']].map(([k, t]) => h('button', { class: tab === k ? 'on' : '', onclick: () => { tab = k; draw(); } }, t)));
    const all = S.friends.filter(f => !user(f.id).gone && (tab === 'block' ? f.blocked : !f.blocked && (tab !== 'on' || S.online.has(f.id)))).filter(f => user(f.id).name.toLowerCase().includes(query.toLowerCase()))
      .sort((a, b) => user(a.id).name.localeCompare(user(b.id).name, 'ko'));
    const out = [], fav = all.filter(f => f.fav);
    if (fav.length) out.push(h('div.sec', `즐겨찾기 — ${fav.length}`), ...fav.map(cell));
    let last = '';
    all.filter(f => !f.fav).forEach(f => { const c = cho(user(f.id).name); if (c !== last) out.push(h('div.sec', last = c)); out.push(cell(f)); });
    list.replaceChildren(...(out.length ? out : [h('div.empty', { style: { marginTop: '40px' } }, h('img', { src: 'assets/illustrations/friends.svg', alt: '' }), h('b', query || tab !== 'all' ? '해당하는 친구가 없어요' : '아직 친구가 없어요'), h('span', '친구의 아이디를 알면 바로 추가할 수 있어요.'))]));
  }
  const me = S.me;
  body.append(h('button.row', { onclick: () => profileCard(me.id), style: { flex: 'none', marginBottom: '8px' } }, avatar(me, 52, true), h('span.grow', h('b.ell', me.name), h('small.ell', me.status || '@' + me.login))), inp, seg, list);
  draw();
  const el = h('section.page', h('header', h('span.muted', icon('friends', 24)), h('b.grow', '친구'), h('button.btn', { style: { minHeight: '36px' }, onclick: addFriend }, icon('user-plus', 18), '친구 추가')), body);
  el._draw = draw;
  return el;
}
/** 친구 여러 명 고르기 → Promise<[id]> */
export function pickPeople(title, exclude = []) {
  return new Promise(done => {
    const picked = new Set(), btn = h('button.btn', { disabled: true, onclick: () => { ok = true; s.close(); } }, '확인');
    let ok = false;
    const pool = S.friends.filter(f => !f.blocked && !exclude.includes(f.id) && !user(f.id).gone);
    const s = sheet({ title, onclose: () => done(ok ? [...picked] : null), actions: pool.length ? [btn] : null, body: pool.length ? pool.map(f => {
      const u = user(f.id), mark = h('span.muted', icon('plus'));
      return h('button.row', { onclick: () => { picked.has(f.id) ? picked.delete(f.id) : picked.add(f.id); const on = picked.has(f.id); mark.replaceChildren(icon(on ? 'check' : 'plus')); mark.style.color = on ? 'var(--green)' : ''; btn.disabled = !picked.size; btn.textContent = picked.size > 1 ? `${picked.size}명 선택` : '확인'; } }, avatar(u, 40), h('span.grow', h('b', u.name), h('small', '@' + u.login)), mark);
    }) : h('div.empty', h('b', '고를 친구가 없어요'), h('button.btn', { onclick: () => { s.close(); setTimeout(addFriend, 60); } }, '친구 추가')) });
  });
}
