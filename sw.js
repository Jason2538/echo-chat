// 서비스워커: 앱 화면 캐시(오프라인에서도 열림) + 푸시 알림
const VERSION = 'echo-chat-v2';

/* ---------- 알림 탭 (Firebase보다 먼저 등록해야 한다) ---------- */
self.addEventListener('notificationclick', e => {
  e.stopImmediatePropagation();
  e.notification.close();
  const room = e.notification.data?.roomId || '';
  e.waitUntil((async () => {
    const wins = await clients.matchAll({ type: 'window', includeUncontrolled: true });
    const w = wins.find(x => x.url.startsWith(self.registration.scope));
    if (w) { await w.focus(); if (room) w.postMessage({ open: room }); return; }
    await clients.openWindow(self.registration.scope + (room ? '?room=' + encodeURIComponent(room) : ''));
  })());
});

/* ---------- 푸시 (앱이 꺼져 있을 때) ---------- */
try {
  importScripts('config.js');
  const c = self.ECHO_CONFIG || {};
  if (c.FIREBASE) {
    importScripts('https://www.gstatic.com/firebasejs/13.5.0/firebase-app-compat.js', 'https://www.gstatic.com/firebasejs/13.5.0/firebase-messaging-compat.js');
    firebase.initializeApp(c.FIREBASE);
    firebase.messaging().onBackgroundMessage(p => {
      const d = p.data || {};
      return self.registration.showNotification(d.title || 'Echo', { body: d.body || '새 메시지', icon: 'assets/app-icon/icon-192.png', badge: 'assets/app-icon/badge-96.png', tag: d.roomId || 'echo', renotify: true, data: { roomId: d.roomId } });
    });
  }
} catch (e) { console.warn('푸시 준비 실패', e); }

/* ---------- 앱 화면 캐시 ---------- */
const SHELL = ['./', 'index.html', 'config.js', 'manifest.webmanifest', 'css/tokens.css', 'css/base.css', 'css/components.css', 'css/screens.css',
  ...['app', 'api', 'auth', 'sync', 'chat', 'composer', 'info', 'rooms', 'friends', 'upload', 'push', 'store', 'settings', 'ui/dom', 'ui/layers', 'ui/markdown', 'ui/viewer'].map(f => `js/${f}.js`),
  'assets/icons/sprite.svg', 'assets/app-icon/logo.svg', 'assets/app-icon/icon-192.png', 'assets/app-icon/icon-32.png',
  ...['onboard1', 'onboard2', 'onboard3', 'empty', 'friends', 'offline', 'ios-add'].map(f => `assets/illustrations/${f}.svg`),
  ...['pdf', 'doc', 'sheet', 'slide', 'zip', 'audio', 'video', 'code', 'etc'].map(f => `assets/filetypes/${f}.svg`)];
self.addEventListener('install', e => e.waitUntil(caches.open(VERSION).then(c => c.addAll(SHELL.map(u => new Request(u, { cache: 'reload' }))))));
self.addEventListener('activate', e => e.waitUntil((async () => {
  for (const k of await caches.keys()) if (k.startsWith('echo-chat-') && k !== VERSION) await caches.delete(k);
  await clients.claim();
})()));
self.addEventListener('message', e => { if (e.data === 'skip') self.skipWaiting(); });
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  // 우리 앱 파일만 캐시에서. 서버 요청(API)과 사진은 건드리지 않는다
  if (e.request.method !== 'GET' || u.origin !== location.origin || !u.href.startsWith(self.registration.scope)) return;
  e.respondWith((async () => {
    const c = await caches.open(VERSION);
    const hit = await c.match(e.request.mode === 'navigate' ? './' : e.request, { ignoreSearch: true });
    return hit || fetch(e.request);
  })());
});
