// 방 정보 · 멤버 목록 · 프로필 카드
import { S, emit, user, peer, roomName } from './store.js';
import { api } from './api.js';
import { h, icon, avatar, tint, size, fileIcon, ib, dayName } from './ui/dom.js';
import { sheet, confirmBox, guard, toast, form } from './ui/layers.js';
import { download } from './ui/viewer.js';
import { fileBox } from './chat.js';
import { kick } from './sync.js';
import { pickAvatar } from './upload.js';
import { pickPeople } from './friends.js';

/** 멤버 목록 (온라인/오프라인으로 나눔) */
export function memberPanel(r) {
  const owner = r.server ? S.servers.get(r.server)?.owner : r.owner;
  const list = r.members.map(m => user(m.u)).sort((a, b) => a.name.localeCompare(b.name, 'ko'));
  const on = list.filter(u => S.online.has(u.id)), off = list.filter(u => !S.online.has(u.id));
  const part = (t, l, cls) => l.length ? [h('div.sec', `${t} — ${l.length}`), l.map(u => h('button.row', { class: cls, onclick: () => profileCard(u.id, r) }, avatar(u, 34, !cls), h('span.grow', h('b.ell', u.name, u.id === owner ? [' ', h('span', { title: '주인', style: { display: 'inline-block', verticalAlign: '-2px', color: 'var(--yellow)' } }, icon('crown', 14))] : null), u.status ? h('small.ell', u.status) : null)))] : [];
  return h('div', part('온라인', on, ''), part('오프라인', off, 'off'));
}

/** 프로필 카드 */
export function profileCard(id, r) {
  const u = user(id), me = id === S.me.id, f = S.friends.find(x => x.id === id), sv = r?.server && S.servers.get(r.server);
  const act = (label, run, cls = '', ic) => h('button.btn', { class: cls, onclick: () => { s.close(); setTimeout(() => guard(run), 60); } }, ic && icon(ic, 18), label);
  const friends = async (action, p) => { const d = await api(action, { friendId: id, ...p }); S.friends = d.friends; Object.assign(S.users, d.users); emit('friends'); };
  const s = sheet({ body: h('div.pf', h('div.cv', { style: { background: tint(id) } }), avatar(u, 88, me || S.online.has(id)), h('h3', u.name), h('p.muted', u.login ? '@' + u.login : ''), u.status ? h('p', u.status) : null,
    u.gone ? null : me ? h('div.bt', act('프로필 편집', () => emit('settings'), '', 'pencil')) : h('div.bt',
      act('메시지', () => openDm(id), '', 'chat'),
      f ? act(f.fav ? '즐겨찾기 해제' : '즐겨찾기', () => friends('setFavorite', { favorite: !f.fav }), 'gray', 'star') : act('친구 추가', async () => { await friends('addFriend'); toast('친구로 추가했어요.'); }, 'gray', 'user-plus'),
      act(f?.blocked ? '차단 해제' : '차단', async () => { if (f?.blocked || await confirmBox('차단', `${u.name} 님을 차단할까요? 서로 1:1 메시지를 보낼 수 없어요.`, '차단', true)) await friends('blockUser', { blocked: !f?.blocked }); }, 'gray', 'block'),
      f ? act('친구 삭제', async () => { if (await confirmBox('친구 삭제', `${u.name} 님을 친구 목록에서 뺄까요?`, '삭제', true)) await friends('removeFriend'); }, 'gray', 'trash') : null,
      sv && sv.owner === S.me.id ? act('서버에서 내보내기', async () => { if (await confirmBox('내보내기', `${u.name} 님을 서버에서 내보낼까요? 초대 코드도 새로 바뀌어요.`, '내보내기', true)) { await api('kickMember', { serverId: sv.id, userId: id }); kick(); } }, 'red') : null)) });
}
/** 1:1 대화 열기 */
export async function openDm(id) {
  const d = await api('openDm', { userId: id });
  Object.assign(S.users, d.users);
  S.rooms.set(d.room.id, d.room);
  emit('rooms'); emit('open', d.room.id);
}

/** 방 정보 창 */
export function openInfo(id) {
  const r = S.rooms.get(id), sv = r.server && S.servers.get(r.server), owner = sv ? sv.owner === S.me.id : true;
  let tab = 'mem';
  const box = h('div.info'), seg = h('div.seg');
  const row = (ic, label, run, red) => h('button.row', { style: red ? { color: 'var(--red)' } : null, onclick: run }, icon(ic), h('span.grow', label));
  const later = run => () => { s.close(); setTimeout(() => guard(run), 60); };
  const draw = () => {
    seg.replaceChildren(...[['mem', '멤버'], ['media', '사진·동영상'], ['file', '파일']].map(([k, t]) => h('button', { class: tab === k ? 'on' : '', onclick: () => { tab = k; draw(); } }, t)));
    if (tab === 'mem') box.replaceChildren(memberPanel(S.rooms.get(id) || r)); else files();
  };
  const files = async () => {
    const want = tab;
    box.replaceChildren(h('div.spin'));
    let all = [], cursor;
    for (let i = 0; i < 4; i++) { const d = await guard(() => api('listFiles', { roomId: id, cursor })); if (!d) break; all.push(...d.msgs); cursor = d.cursor; if (!cursor) break; }
    if (tab !== want) return;
    const list = all.filter(m => (m.type === 'file') === (want === 'file'));
    box.replaceChildren(list.length ? want === 'media' ? h('div.grid', { style: { marginTop: '12px' } }, list.map(fileBox))
      : h('div', list.map(m => h('div.row', fileIcon(m.file.name, m.file.mime), h('span.grow', h('b.ell', m.file.name), h('small', `${size(m.file.size)} · ${user(m.from).name} · ${dayName(m.at)}`)), ib('download', '다운로드', () => download(m.file)))))
      : h('p.muted', { style: { textAlign: 'center', padding: '30px' } }, '아직 없어요.'));
  };
  const name = roomName(r);
  const s = sheet({ title: r.type === 'channel' ? '#' + name : name, body: [
    h('div.card', { style: { marginBottom: '14px' } },
      h('div.row', icon(r.muted ? 'bell-off' : 'bell'), h('span.grow', '알림'), sw(!r.muted, v => { r.muted = !v; emit('rooms'); return api('setMute', { roomId: id, muted: !v }); })),
      r.type === 'group' ? row('user-plus', '친구 초대', later(async () => { const ids = await pickPeople('친구 초대', r.members.map(m => m.u)); if (ids?.length) { await api('invite', { roomId: id, userIds: ids }); kick(); } })) : null,
      r.type === 'group' || (r.type === 'channel' && owner) ? row('pencil', '이름 바꾸기', later(() => renameRoom(id))) : null,
      r.type === 'group' ? row('camera', '사진 바꾸기', later(() => pickAvatar(async data => { await api('setRoomAvatar', { roomId: id, data }); kick(); }))) : null,
      r.type === 'dm' ? row('user', '프로필 보기', later(() => profileCard(peer(r).id))) : null,
      r.type !== 'channel' ? row('logout', '대화방 나가기', later(() => leaveRoom(id)), true) : owner ? row('trash', '채널 삭제', later(() => deleteChannel(id)), true) : null),
    seg, box] });
  draw();
}
/** 켜고 끄는 스위치. fn이 실패하면 되돌린다 */
export function sw(on, fn) {
  const b = h('button.sw', { class: on ? 'on' : '', role: 'switch', 'aria-checked': on, onclick: async () => {
    on = !on; paint();
    try { await fn(on); } catch (e) { on = !on; paint(); toast(e.message, { red: true }); }
  } });
  const paint = () => { b.classList.toggle('on', on); b.setAttribute('aria-checked', on); };
  return b;
}
/** 방·채널 이름 바꾸기 */
export function renameRoom(id) {
  const r = S.rooms.get(id);
  form({ title: '이름 바꾸기', fields: [{ key: 'title', label: '새 이름', value: r.title, max: 30 }], yes: '저장', submit: async v => { await api('renameRoom', { roomId: id, title: v.title }); kick(); } });
}
/** 대화방 나가기 */
export async function leaveRoom(id) {
  if (!await confirmBox('대화방 나가기', '나가면 이 대화를 다시 볼 수 없어요.', '나가기', true)) return;
  await api('leaveRoom', { roomId: id });
  S.rooms.delete(id);
  if (S.room === id) emit('close-room');
  emit('rooms');
}
/** 채널 삭제 */
export async function deleteChannel(id) {
  if (!await confirmBox('채널 삭제', `#${S.rooms.get(id).title} 채널과 대화를 지울까요? 되돌릴 수 없어요.`, '삭제', true)) return;
  await api('deleteChannel', { roomId: id });
  S.rooms.delete(id);
  if (S.room === id) emit('close-room');
  emit('rooms');
}
