// 푸시 알림 (Firebase Cloud Messaging)
import { prefs } from './store.js';
import { api, CFG, device, isIOS } from './api.js';

const V = '13.5.0';
export const fcmToken = () => localStorage.getItem('echochat.fcm');
/** 알림 상태: off | on | denied | ios-install | none(미지원) | nofb(서버 준비 전) */
export function pushState() {
  if (!CFG.FIREBASE) return 'nofb';
  if (isIOS && !('Notification' in window)) return 'ios-install';
  if (!('Notification' in window) || !('serviceWorker' in navigator)) return 'none';
  if (Notification.permission === 'denied') return 'denied';
  return fcmToken() && Notification.permission === 'granted' ? 'on' : 'off';
}
/** 토큰을 받아 서버에 등록 */
async function register() {
  const [{ initializeApp, getApps }, m] = await Promise.all([import(`https://www.gstatic.com/firebasejs/${V}/firebase-app.js`), import(`https://www.gstatic.com/firebasejs/${V}/firebase-messaging.js`)]);
  if (!await m.isSupported()) throw new Error('이 브라우저는 알림을 지원하지 않아요.');
  const app = getApps()[0] || initializeApp(CFG.FIREBASE), reg = await navigator.serviceWorker.ready;
  const t = await m.getToken(m.getMessaging(app), { vapidKey: CFG.VAPID, serviceWorkerRegistration: reg });
  if (!t) throw new Error('알림을 켜지 못했어요.');
  await api('registerPushToken', { fcmToken: t, platform: isIOS ? 'ios' : /Android/.test(navigator.userAgent) ? 'android' : 'desktop', device, hidePreview: prefs.hide });
  localStorage.setItem('echochat.fcm', t);
}
/** 알림 켜기 (반드시 버튼을 눌렀을 때 호출) */
export async function enablePush() {
  const st = pushState();
  if (st === 'nofb') throw new Error('아직 푸시 설정 전이에요.');
  if (st === 'ios-install') throw new Error('먼저 홈 화면에 앱을 추가해 주세요.');
  if (st === 'none') throw new Error('이 브라우저는 알림을 지원하지 않아요.');
  if (await Notification.requestPermission() !== 'granted') throw new Error('알림 권한이 꺼져 있어요. 기기 설정에서 허용해 주세요.');
  await register();
}
/** 알림 끄기 */
export async function disablePush() {
  const t = fcmToken();
  localStorage.removeItem('echochat.fcm');
  if (t) await api('unregisterPushToken', { fcmToken: t });
}
/** 앱을 켤 때 하루 한 번 토큰 갱신 */
export function refreshPush(force) {
  if (pushState() !== 'on') return;
  if (!force && Date.now() - Number(localStorage.getItem('echochat.fcmAt') || 0) < 86400000) return;
  localStorage.setItem('echochat.fcmAt', Date.now());
  register().catch(e => console.warn('푸시 갱신 실패', e));
}
