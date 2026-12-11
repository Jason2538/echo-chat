// 로컬 테스트용: Google Apps Script 서비스를 흉내 내서 gas/*.gs 코드를 그대로 실행한다
import vm from 'node:vm';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';

const signed = buf => Array.from(buf, b => (b > 127 ? b - 256 : b));
const toBuf = v => (typeof v === 'string' ? Buffer.from(v, 'utf8') : Buffer.from(v.map(b => b & 255)));

/** 시트 한 장 */
class Sheet {
  constructor(name) { this.name = name; this.rows = []; }
  getName() { return this.name; }
  getLastRow() { return this.rows.length; }
  getMaxRows() { return Math.max(1000, this.rows.length); }
  insertRowsAfter() {}
  setFrozenRows() {}
  // 실제 시트처럼 앞의 작은따옴표는 벗겨지고, 수식은 계산되는 것으로 표시
  static store(v) {
    if (typeof v !== 'string') return v;
    if (v[0] === "'") return v.slice(1);
    return v[0] === '=' ? '#FORMULA!' : v;
  }
  appendRow(r) { this.rows.push(r.map(Sheet.store)); }
  deleteRow(n) { this.rows.splice(n - 1, 1); }
  getRange(r, c, nr = 1, nc = 1) { return new Range(this, r, c, nr, nc); }
}
class Range {
  constructor(s, r, c, nr, nc) { Object.assign(this, { s, r, c, nr, nc }); }
  getRow() { return this.r; }
  getValues() {
    return Array.from({ length: this.nr }, (_, i) => Array.from({ length: this.nc }, (_, j) => this.s.rows[this.r - 1 + i]?.[this.c - 1 + j] ?? ''));
  }
  setValues(v) {
    v.forEach((row, i) => row.forEach((x, j) => { (this.s.rows[this.r - 1 + i] ||= [])[this.c - 1 + j] = Sheet.store(x); }));
    return this;
  }
  setValue(x) { return this.setValues([[x]]); }
  setNumberFormat() { return this; }
  setFontWeight() { return this; }
  createTextFinder(q) {
    let entire = false, cs = false;
    const f = {
      matchEntireCell: v => (entire = v, f), matchCase: v => (cs = v, f),
      findAll: () => {
        const out = [], n = cs ? x => x : x => x.toLowerCase(), qq = n(q);
        this.getValues().forEach((row, i) => row.forEach((x, j) => {
          const t = n(String(x));
          if (entire ? t === qq : t.includes(qq)) out.push(new Range(this.s, this.r + i, this.c + j, 1, 1));
        }));
        return out;
      },
    };
    return f;
  }
}

/** 새 가짜 구글 환경을 만든다 */
export function createGas({ baseUrl = 'http://localhost:8787', origin = baseUrl } = {}) {
  const books = new Map(), cache = new Map(), props = new Map(), files = new Map(), uploads = new Map();
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'echo-dev-'));
  const state = { pushes: [], origin, logs: [], flushes: 0 };
  const uid = () => crypto.randomUUID();
  const res = (code, body = '', headers = {}) => ({ getResponseCode: () => code, getContentText: () => (typeof body === 'string' ? body : JSON.stringify(body)), getAllHeaders: () => headers });

  const mkBook = name => {
    const id = uid(), sheets = [new Sheet('Sheet1')];
    const b = {
      getId: () => id, getUrl: () => 'sheet://' + name, getSheets: () => [...sheets],
      getSheetByName: n => sheets.find(s => s.name === n) || null,
      insertSheet: n => { const s = new Sheet(n); sheets.push(s); return s; },
      deleteSheet: s => sheets.splice(sheets.indexOf(s), 1),
    };
    books.set(id, b);
    return b;
  };
  const mkFile = (meta, p) => { const f = { id: uid(), trashed: false, shared: false, ...meta, path: p || path.join(dir, uid()) }; files.set(f.id, f); return f; };
  const mkFolder = () => {
    const id = uid();
    const f = {
      getId: () => id, createFolder: () => mkFolder(),
      createFile: b => { const x = mkFile({ name: b.name, mime: b.mime, parents: [id] }); fs.writeFileSync(x.path, toBuf(b.getBytes())); x.size = b.getBytes().length; return { getId: () => x.id }; },
      searchFiles: () => ({ hasNext: () => false }),
    };
    folders.set(id, f);
    return f;
  };
  const folders = new Map();

  /** 재개 가능 업로드: 조각 하나를 받아 {code, range, id} 반환 (브라우저 직접 업로드에도 쓰인다) */
  function putChunk(upId, range, buf) {
    const u = uploads.get(upId);
    if (!u) return { code: 404 };
    if (u.fileId) return { code: 200, id: u.fileId };
    const m = /bytes (\d+)-(\d+)\/(\d+)/.exec(range || '');
    if (m && buf) {
      if (Number(m[1]) !== u.got) return { code: 308, got: u.got };
      fs.appendFileSync(u.path, buf);
      u.got += buf.length;
    }
    if (u.got >= u.size) {
      const f = mkFile({ name: u.meta.name, mime: u.mime, parents: u.meta.parents, appProperties: u.meta.appProperties, size: u.size }, u.path);
      u.fileId = f.id;
      return { code: 200, id: f.id };
    }
    return { code: 308, got: u.got };
  }

  function fetchOne(url, o = {}) {
    const H = o.headers || {}, method = (o.method || 'get').toLowerCase();
    if (url.includes('/upload/drive/v3/files')) {
      const id = uid(), p = path.join(dir, id);
      fs.writeFileSync(p, '');
      uploads.set(id, { got: 0, size: Number(H['X-Upload-Content-Length']), mime: H['X-Upload-Content-Type'], meta: JSON.parse(o.payload), path: p });
      return res(200, '', { Location: baseUrl + '/_upload/' + id });
    }
    if (url.includes('/_upload/')) {
      const r = putChunk(url.split('/_upload/')[1], H['Content-Range'], o.payload ? toBuf(o.payload) : null);
      return res(r.code, r.id ? { id: r.id } : '', r.got ? { Range: 'bytes=0-' + (r.got - 1) } : {});
    }
    if (url.includes('/drive/v3/files')) {
      if (url.includes('/permissions')) { files.get(/files\/([^/]+)\/perm/.exec(url)[1]).shared = true; return res(200, {}); }
      if (method === 'patch') { files.get(/files\/([^/?]+)/.exec(url)[1]).trashed = true; return res(200, {}); }
      const up = /value='([^']+)'/.exec(decodeURIComponent(url))?.[1];
      return res(200, { files: [...files.values()].filter(f => !f.trashed && f.appProperties?.uploadId === up).map(f => ({ id: f.id, size: String(f.size), parents: f.parents })) });
    }
    if (url.includes('oauth2.googleapis.com')) return res(200, { access_token: 'tok' });
    if (url.includes('fcm.googleapis.com')) {
      const m = JSON.parse(o.payload).message;
      if (m.token.startsWith('dead')) return res(404, 'UNREGISTERED');
      state.pushes.push(m);
      return res(200, {});
    }
    throw new Error('알 수 없는 주소 ' + url);
  }

  const cacheApi = {
    get: k => { const c = cache.get(k); if (!c) return null; if (c.exp < Date.now()) { cache.delete(k); return null; } return c.v; },
    put: (k, v, ttl = 600) => {
      if (typeof v !== 'string' || typeof k !== 'string') throw new Error('캐시는 문자열만 가능: ' + k);
      if (Buffer.byteLength(v) > 100 * 1024) throw new Error('Argument too large: value');
      if (k.length > 250 || ttl > 21600) throw new Error('캐시 제한 초과');
      cache.set(k, { v, exp: Date.now() + ttl * 1000 });
    },
    getAll: ks => Object.fromEntries(ks.map(k => [k, cacheApi.get(k)]).filter(x => x[1] !== null)),
    putAll: (o, ttl) => Object.entries(o).forEach(([k, v]) => cacheApi.put(k, v, ttl)),
    remove: k => cache.delete(k), removeAll: ks => ks.forEach(k => cache.delete(k)),
  };
  const propsApi = { getProperty: k => props.get(k) ?? null, setProperty: (k, v) => props.set(k, String(v)) };
  let held = false;

  const sandbox = {
    console: { log: (...a) => state.logs.push(a.join(' ')), error: (...a) => { state.logs.push('오류 ' + a.join(' ')); console.error('[gas]', ...a); } },
    SpreadsheetApp: { create: mkBook, openById: id => books.get(id), flush: () => { state.flushes++; } },
    CacheService: { getScriptCache: () => cacheApi },
    PropertiesService: { getScriptProperties: () => propsApi },
    LockService: { getScriptLock: () => ({ tryLock: () => { if (held) throw new Error('잠금 중첩!'); held = true; return true; }, releaseLock: () => { held = false; } }) },
    Utilities: {
      getUuid: uid, Charset: { UTF_8: 'utf8' }, DigestAlgorithm: { SHA_256: 'sha256' },
      computeDigest: (a, s) => signed(crypto.createHash(a).update(toBuf(s)).digest()),
      base64Encode: v => toBuf(v).toString('base64'), base64EncodeWebSafe: v => toBuf(v).toString('base64url') + '=',
      base64Decode: s => signed(Buffer.from(s, 'base64')),
      computeRsaSha256Signature: () => [1, 2, 3], formatDate: d => d.toISOString(),
      newBlob: (d, mime, name) => ({ mime, name, getBytes: () => signed(toBuf(d)) }),
    },
    ScriptApp: {
      getOAuthToken: () => 'tok', getProjectTriggers: () => [],
      newTrigger: () => { const t = { timeBased: () => t, everyDays: () => t, atHour: () => t, create: () => t }; return t; },
    },
    DriveApp: { createFolder: mkFolder, getFolderById: id => folders.get(id), getStorageLimit: () => 15 * 2 ** 30, getStorageUsed: () => 2.4 * 2 ** 30 + [...files.values()].reduce((s, f) => s + f.size, 0) },
    UrlFetchApp: { fetch: fetchOne, fetchAll: l => l.map(x => fetchOne(x.url, x)) },
    ContentService: { MimeType: { JSON: 'json' }, createTextOutput: s => ({ body: s, setMimeType() { return this; } }) },
  };
  const ctx = vm.createContext(sandbox);
  const gasDir = path.join(import.meta.dirname, '..', 'gas');
  // Apps Script처럼 모든 파일을 한 공간에서 실행. 요청마다 전역이 새로 만들어지는 것도 흉내 낸다
  const src = fs.readdirSync(gasDir).filter(f => f.endsWith('.gs')).map(f => fs.readFileSync(path.join(gasDir, f), 'utf8')).join('\n');
  const script = new vm.Script(`(function(){${src}\n;return {doPost,setup,nightly,pbkdf2_};})()`, { filename: 'gas.js' });
  const run = () => script.runInContext(ctx);
  return {
    state, cache, props, files, uploads, putChunk, books,
    setup: () => run().setup(), nightly: () => run().nightly(), raw: run,
    /** API 한 번 호출 (응답 객체) */
    call: body => JSON.parse(run().doPost({ postData: { contents: typeof body === 'string' ? body : JSON.stringify(body) } }).body),
  };
}
