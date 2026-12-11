// 서버(Apps Script) 호출
import { S, emit } from './store.js';

export const CFG = self.ECHO_CONFIG;

/** 서버가 알려준 오류. code가 'NET'이면 연결 문제 */
export class ApiError extends Error {
  constructor(code, message) { super(message); this.code = code; }
}
export const stats = { last: 0, server: 0 }; // 최근 응답 시간 (설정 화면에 표시)

/** 동작 하나 호출. 속도 제한에 걸리면 잠시 후 자동으로 다시 시도 */
export async function api(action, params = {}, { timeout = 30000, tries = 3 } = {}) {
  const t0 = performance.now(), token = S.token;
  let j;
  try {
    // CORS 사전 요청을 피하려고 text/plain으로 보낸다
    const r = await fetch(CFG.GAS_URL, {
      method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, redirect: 'follow', credentials: 'omit',
      body: JSON.stringify({ action, token, ...params }), signal: AbortSignal.timeout(timeout),
    });
    j = JSON.parse(await r.text());
  } catch (e) {
    throw new ApiError('NET', '서버에 연결할 수 없어요. 인터넷을 확인해 주세요.');
  }
  stats.last = Math.round(performance.now() - t0);
  stats.server = j.ms;
  if (j.ok) return j.data;
  const { code, message } = j.error;
  if (code === 'RATE_LIMIT' && tries > 1 && !/메시지|비밀/.test(message)) {
    await new Promise(r => setTimeout(r, 1100));
    return api(action, params, { timeout, tries: tries - 1 });
  }
  if (code === 'AUTH' && token && token === S.token) emit('logout');
  throw new ApiError(code, message);
}

/** Drive 파일 주소들 */
export const drive = {
  thumb: (id, w) => `${CFG.DRIVE}/thumbnail?id=${id}&sz=w${w}`,
  down: id => `${CFG.DRIVE}/uc?export=download&id=${id}`,
  view: id => `${CFG.DRIVE}/file/d/${id}/preview`,
};
/** 기기 이름 */
export const device = navigator.userAgent.slice(0, 150);
export const isIOS = /iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
export const isApp = matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
