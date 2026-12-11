// 왼쪽: 서버 레일 + 채널/대화 목록
import { S, emit, user, peer, roomName, unread } from './store.js';
import { api, drive } from './api.js';
import { h, icon, ib, avatar, shortTime, longPress } from './ui/dom.js';
import { menu, form, confirmBox, guard, sheet, toast } from './ui/layers.js';
import { kick } from './sync.js';
import { renameRoom, leaveRoom, deleteChannel, openInfo } from './info.js';
import { pickAvatar } from './upload.js';
import { pickPeople } from './friends.js';

export const channels = sid => [...S.rooms.values()].filter(r => r.server === sid).sort((a, b) => a.pos - b.pos);
/** 1:1·그룹 목록: 고정 먼저, 그다음 최근 순 */
export const chats = () => [...S.rooms.values()].filter(r => !r.server).sort((a, b) => b.pinned - a.pinned || b.at - a.at);
/** 안 읽은 수 합계 */
export const total = list => list.reduce((n, r) => n + (r.muted ? 0 : unread(r)), 0);
export const badge = n => (n ? h('span.badge', n > 99 ? '99+' : n) : null);

/** 서버 레일 그리기 */
export function drawRail(el) {
  const one = (id, name, kids, rooms, style) => {
    const n = total(rooms);
    const b = h('button.sv', { class: (S.sel === id ? 'on ' : '') + (n ? 'new' : ''), title: name, 'aria-label': name, onclick: () => emit('select', id) }, h('span', { style }, kids), badge(n));
    if (id !== 'home') longPress(b, e => serverMenu(id, e.touches ? null : e));
    return b;
  };
  el.replaceChildren(one('home', '다이렉트 메시지', icon('chat', 26), chats()), h('hr'),
    ...[...S.servers.values()].map(s => one(s.id, s.name, s.icon ? '' : s.name.split(/\s+/).map(w => [...w][0]).join('').slice(0, 2), channels(s.id), s.icon ? { backgroundImage: `url("${drive.thumb(s.icon, 200)}")` } : null)),
    h('button.sv.add', { title: '서버 추가', 'aria-label': '서버 추가', onclick: addServer }, h('span', icon('plus', 24))));
}

/** 목록 그리기 */
export function drawSide(el) {
  const sv = S.servers.get(S.sel);
  if (sv) {
    el.replaceChildren(h('header', h('button.h.grow', { onclick: e => serverMenu(sv.id, e) }, h('h1.ell', sv.name), icon('caret', 18)), ib('user-plus', '초대', () => showInvite(sv.id))),
      h('div.list.scroll', h('div.sec', { style: { display: 'flex', alignItems: 'center', padding: '4px 2px 4px 8px' } }, h('span.grow', '채팅 채널'), sv.owner === S.me.id ? ib('plus', '채널 만들기', () => newChannel(sv.id)) : null),
        channels(sv.id).map(r => {
          const n = unread(r), b = h('button.ch', { class: cls(r, n), onclick: () => emit('open', r.id) }, icon('hash', 20), h('span.grow.ell', r.title), r.muted ? icon('bell-off', 16) : badge(n));
          longPress(b, e => roomMenu(r, e.touches ? null : e));
          return b;
        })));
  } else {
    const list = chats();
    el.replaceChildren(h('header', h('h1.grow', '다이렉트 메시지'), ib('friends', '친구', () => emit('friends-page')), ib('pencil', '새 대화', newChat)),
      h('div.list.scroll', list.map(chatCell), list.length ? null : h('div.empty', h('img', { src: 'assets/illustrations/empty.svg', alt: '' }), h('b', '아직 대화가 없어요'), h('span', '연필 버튼을 눌러 친구와 대화를 시작해 보세요.'))));
  }
}
const cls = (r, n) => [S.room === r.id ? 'on' : '', n && !r.muted ? 'new' : '', r.muted && S.room !== r.id ? 'mute' : ''].join(' ');
/** 대화 한 칸 */
function chatCell(r) {
  const n = unread(r), p = r.type === 'dm' ? peer(r) : { id: r.id, name: roomName(r), avatar: r.avatar };
  const b = h('button.ch.dm', { class: cls(r, n), onclick: () => emit('open', r.id) }, avatar(p, 40, r.type === 'dm' ? S.online.has(p.id) : undefined),
    h('span.grow', h('span.ell', { style: { display: 'flex', alignItems: 'center', gap: '4px' } }, h('span.ell', roomName(r)), r.pinned && icon('pin', 14), r.muted && icon('bell-off', 14)), h('small.ell', r.preview || (r.type === 'group' ? `멤버 ${r.members.length}명` : p.status || '대화를 시작해 보세요'))),
    n ? badge(n) : h('time', shortTime(r.at)));
  longPress(b, e => roomMenu(r, e.touches ? null : e));
  return b;
}

/** 방/채널 길게 누르기 메뉴 */
function roomMenu(r, at) {
  const own = r.server && S.servers.get(r.server)?.owner === S.me.id;
  const flag = (k, action, v) => () => guard(async () => { r[k] = v; emit('rooms'); await api(action, { roomId: r.id, [k]: v }); });
  menu([
    unread(r) ? { icon: 'check', label: '읽음으로 표시', run: () => guard(async () => { const seq = r.read = r.lastSeq; emit('rooms'); await api('markRead', { roomId: r.id, seq }); }) } : null,
    !r.server && { icon: 'pin', label: r.pinned ? '고정 해제' : '맨 위에 고정', run: flag('pinned', 'setPin', !r.pinned) },
    { icon: r.muted ? 'bell' : 'bell-off', label: r.muted ? '알림 켜기' : '알림 끄기', run: flag('muted', 'setMute', !r.muted) },
    { icon: 'friends', label: '정보 보기', run: () => openInfo(r.id) },
    own && { icon: 'pencil', label: '채널 이름 바꾸기', run: () => renameRoom(r.id) },
    own && { icon: 'trash', label: '채널 삭제', red: true, run: () => guard(() => deleteChannel(r.id)) },
    !r.server && { icon: 'logout', label: '나가기', red: true, run: () => guard(() => leaveRoom(r.id)) },
  ], at);
}
/** 서버 메뉴 */
function serverMenu(id, at) {
  const s = S.servers.get(id), own = s.owner === S.me.id;
  menu([
    { icon: 'user-plus', label: '친구 초대', run: () => showInvite(id) },
    own && { icon: 'plus', label: '채널 만들기', run: () => newChannel(id) },
    own && { icon: 'pencil', label: '서버 이름 바꾸기', run: () => form({ title: '서버 이름 바꾸기', fields: [{ key: 'name', label: '서버 이름', value: s.name, max: 30 }], yes: '저장', submit: async v => { await api('updateServer', { serverId: id, name: v.name }); kick(); } }) },
    own && { icon: 'camera', label: '서버 사진 바꾸기', run: () => pickAvatar(async icon => { await api('updateServer', { serverId: id, icon }); kick(); }) },
    { icon: 'logout', label: '서버 나가기', red: true, run: async () => {
      if (!await confirmBox('서버 나가기', own && s.members.length > 1 ? `‘${s.name}’ 서버에서 나갈까요? 주인은 다음 멤버에게 넘어가요.` : `‘${s.name}’ 서버에서 나갈까요?`, '나가기', true)) return;
      await guard(async () => { await api('leaveServer', { serverId: id }); if (S.rooms.get(S.room)?.server === id) emit('close-room'); emit('select', 'home'); kick(); });
    } },
  ], at);
}
/** 서버 추가 창 */
function addServer() {
  menu([{ icon: 'server', label: '새 서버 만들기', run: newServer }, { icon: 'link', label: '초대 코드로 참가', run: joinServer }], { clientX: 70, clientY: innerHeight / 2 });
}
/** 서버 목록을 새로 받아 적용 */
function took(d) {
  Object.assign(S.users, d.users);
  S.rooms = new Map(d.rooms.map(r => [r.id, r]));
  S.servers = new Map(d.servers.map(s => [s.id, s]));
  emit('rooms'); emit('select', d.serverId);
}
function newServer() {
  form({ title: '새 서버 만들기', text: '친구들과 모일 공간이에요. 이름은 나중에 바꿀 수 있어요.', fields: [{ key: 'name', label: '서버 이름', value: `${S.me.name}의 서버`, max: 30 }], yes: '만들기', submit: async v => took(await api('createServer', { name: v.name })) });
}
function joinServer() {
  form({ title: '서버 참가', text: '친구에게 받은 초대 코드를 입력하세요.', fields: [{ key: 'code', label: '초대 코드', placeholder: '예: A1B2C3D4', max: 20 }], yes: '참가', submit: async v => took(await api('joinServer', { code: v.code })) });
}
function newChannel(id) {
  form({ title: '채널 만들기', fields: [{ key: 'name', label: '채널 이름', placeholder: '예: 게임', max: 30 }], yes: '만들기', submit: async v => { const d = await api('createChannel', { serverId: id, name: v.name }); S.rooms.set(d.room.id, d.room); emit('rooms'); emit('open', d.room.id); } });
}
/** 초대 코드 보여주기 */
async function showInvite(id) {
  const d = await guard(() => api('serverInvite', { serverId: id }));
  if (!d) return;
  const name = S.servers.get(id).name, text = `Echo ‘${name}’ 서버에 초대할게요!\n앱: ${location.origin + location.pathname}\n서버 초대 코드: ${d.code}`;
  sheet({ title: '친구 초대', body: [h('p.muted', `이 코드를 받은 친구는 ‘${name}’ 서버에 들어올 수 있어요. (+ 버튼 → 초대 코드로 참가)`), h('div.code', d.code),
    h('button.btn.wide', { onclick: () => (navigator.share ? navigator.share({ text }).catch(() => {}) : navigator.clipboard.writeText(text).then(() => toast('초대 글을 복사했어요.'))) }, icon('share', 20), '초대 보내기')] });
}
/** 새 1:1/그룹 대화 */
export async function newChat() {
  const ids = await pickPeople('새 대화');
  if (!ids?.length) return;
  await guard(async () => {
    const d = ids.length === 1 ? await api('openDm', { userId: ids[0] }) : await api('createGroup', { userIds: ids, title: '' });
    Object.assign(S.users, d.users);
    S.rooms.set(d.room.id, d.room);
    emit('rooms'); emit('open', d.room.id);
  });
}
