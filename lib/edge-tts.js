'use strict';
/* Edge "Read aloud" neural voices, fetched by the server: no key, no account.
   The same channel Microsoft Edge uses for its Natural voices (unofficial: it can change or stop without notice).
   Speaks over a WebSocket: send a config + SSML, receive mp3 chunks until turn.end. Uses only `ws` (already a dependency). */

const crypto = require('crypto');
const WebSocket = require('ws');

const TOKEN = '6A5AA1D4EAFF4E9FB37E23D68491D6F4';
const BASE = 'speech.platform.bing.com/consumer/speech/synthesize/readaloud';
const CHROMIUM = '143.0.3650.96';
const MAJOR = CHROMIUM.split('.')[0];
const HEADERS = {
  Pragma: 'no-cache',
  'Cache-Control': 'no-cache',
  Origin: 'chrome-extension://jdiccldimpdaibmpdkjnbmckianbfold',
  'Accept-Language': 'en-US,en;q=0.9',
  'User-Agent': `Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${MAJOR}.0.0.0 Safari/537.36 Edg/${MAJOR}.0.0.0`,
};

/* Sec-MS-GEC: a token that changes every 5 minutes. Input = Windows file-time ticks rounded down to 5 min + client token.
   v1 (still fine for the voice list) = SHA-256 of that. v2 (needed to speak since late 2026) = "<CS64 checksum>-<SHA-256>"
   of Edge's copyright line + that input. v2 ported from msedge-tts 2.1.1 (MIT), from the analysis in rany2/edge-tts PR #492. */
const EDGE_COPYRIGHT = 'Copyright (C) Microsoft Corporation. All rights reserved.';
const SWAP1 = [0xEF0569FB, 0x76F50F34, 0xC3EFEA97], SWAP2 = [0xC31713DB, 0x1881CE3C, 0x35BD1EC9];
const MIX1 = [0xCF98B111, 0x87085B9F, 0x12CEB96D, 0x257E1D83], MIX2 = [0xA27416F5, 0xD38396FF, 0x7C932B89, 0xBFA49F69];
const halves = (v) => ((v << 16) | (v >>> 16)) >>> 0;
const swapTerm = (w, k, [sw, ss, sp]) => { const p = Math.imul(halves(Math.imul(w, k) + Math.imul(halves(w), sw)), ss) >>> 0; return (Math.imul(halves(p), sp) + p) >>> 0; };
const swapMul = (v, ms) => { for (const m of ms) v = Math.imul(halves(v), m) >>> 0; return v; };
function cs64(msg, digest) {
  const k1 = (digest.readUInt32LE(0) | 1) >>> 0, k2 = (digest.readUInt32LE(4) | 1) >>> 0;
  const buf = Buffer.alloc(Math.ceil(msg.length / 8) * 8); msg.copy(buf);
  let swapSum = 0, lastSwap = 0, mix = 0, mixSum = 0;
  for (let o = 0; o < buf.length; o += 8) {
    const w1 = buf.readUInt32LE(o), w2 = buf.readUInt32LE(o + 4);
    const s1 = swapTerm(w1, k1, SWAP1);
    lastSwap = swapTerm(w2, k2, SWAP2);
    swapSum = (swapSum + s1 + lastSwap) >>> 0;
    mix = swapMul(Math.imul(mix + w1, k1), MIX1); mixSum = (mixSum + mix) >>> 0;
    mix = swapMul(Math.imul(mix + w2, k2), MIX2); mixSum = (mixSum + mix) >>> 0;
  }
  const out = Buffer.alloc(8); out.writeUInt32LE((lastSwap ^ mix) >>> 0, 0); out.writeUInt32LE((swapSum ^ mixSum) >>> 0, 4);
  return out;
}
function secMsGec(v = 2, now = Date.now()) {
  let s = Math.floor(now / 1000) + 11644473600;
  s -= s % 300;
  const input = `${BigInt(s) * 10000000n}${TOKEN}`;
  if (v === 1) return crypto.createHash('sha256').update(input, 'ascii').digest('hex').toUpperCase();
  const msg = Buffer.from(EDGE_COPYRIGHT + input, 'utf8');
  const digest = crypto.createHash('sha256').update(msg).digest();
  return `${cs64(msg, digest).toString('hex')}-${digest.toString('hex')}`.toUpperCase();
}
const query = (v = 2) => `TrustedClientToken=${TOKEN}&Sec-MS-GEC=${secMsGec(v)}&Sec-MS-GEC-Version=${v}-${CHROMIUM}`;
const muid = () => crypto.randomBytes(16).toString('hex').toUpperCase();
const xmlEsc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' })[c]);

/* One connection, kept open and shared by every line (requests matched by X-RequestId), the way Edge itself talks.
   A fresh connection per line got dropped right after turn.start about half the time (close 1006, no audio);
   on a kept connection 18 of 18 lines came back, in ~0.1 s each. It is closed after IDLE_MS without use.
   If the connection drops mid-line, that line is retried on a new one (up to 3 tries). */
const IDLE_MS = 60000;
let conn = null;   // { ws, open: Promise, jobs: Map<id, job>, idle }
function connect() {
  if (conn) return conn;
  const ws = new WebSocket(`wss://${BASE}/edge/v1?${query()}&ConnectionId=${crypto.randomUUID().replace(/-/g, '')}`, { headers: { ...HEADERS, Cookie: `muid=${muid()};` } });
  const c = { ws, jobs: new Map(), idle: null };
  const drop = (err) => {
    if (conn === c) conn = null;
    clearTimeout(c.idle);
    for (const job of c.jobs.values()) job.fail(err);
    c.jobs.clear();
  };
  c.open = new Promise((resolve, reject) => {
    ws.once('open', () => {
      ws.send('Content-Type:application/json; charset=utf-8\r\nPath:speech.config\r\n\r\n'
        + '{"context":{"synthesis":{"audio":{"metadataoptions":{"sentenceBoundaryEnabled":"false","wordBoundaryEnabled":"false"},"outputFormat":"audio-24khz-48kbitrate-mono-mp3"}}}}');
      resolve();
    });
    ws.once('unexpected-response', (_req, res) => { const e = new Error(`เสียง Edge ตอบ ${res.statusCode}`); reject(e); drop(e); try { ws.terminate(); } catch { /* ignore */ } });
    ws.on('error', (e) => { const err = Object.assign(new Error(`ต่อเสียง Edge ไม่ได้: ${e.message}`), { retry: true }); reject(err); drop(err); });
    ws.on('close', () => { const err = Object.assign(new Error('เสียง Edge ตัดการเชื่อมต่อก่อนพูดจบ'), { retry: true }); reject(err); drop(err); });
  });
  c.open.catch(() => {});
  ws.on('message', (data, isBinary) => {
    let head, body = null;
    if (isBinary) { const n = data.readUInt16BE(0); head = data.slice(2, 2 + n).toString(); body = data.slice(2 + n); }   // 2-byte header length, header, audio
    else head = String(data);
    const id = (/X-RequestId:([0-9a-f]+)/i.exec(head) || [])[1];
    const job = id && c.jobs.get(id);
    if (!job) return;
    if (body && head.includes('Path:audio') && body.length) job.parts.push(body);
    else if (!isBinary && head.includes('Path:turn.end')) job.done();
  });
  conn = c;
  return c;
}
function synthOnce(text, { voice = 'th-TH-PremwadeeNeural', lang = 'th-TH', pitch = '+0Hz', rate = '+0%', timeoutMs = 15000 } = {}) {
  const c = connect();
  clearTimeout(c.idle);
  return new Promise((resolve, reject) => {
    const id = crypto.randomUUID().replace(/-/g, '');
    const job = { parts: [] };
    const end = () => {
      clearTimeout(job.timer);
      c.jobs.delete(id);
      if (!c.jobs.size && conn === c) { c.idle = setTimeout(() => { try { c.ws.close(); } catch { /* ignore */ } }, IDLE_MS); c.idle.unref(); }
    };
    job.done = () => { end(); job.parts.length ? resolve(Buffer.concat(job.parts)) : reject(new Error('เสียง Edge ไม่ส่งเสียงกลับมา')); };
    job.fail = (e) => { end(); reject(e); };
    job.timer = setTimeout(() => {
      const e = new Error('เสียง Edge ไม่ตอบ (หมดเวลา)'); e.name = 'TimeoutError';
      job.fail(e);
      if (conn === c) { conn = null; try { c.ws.terminate(); } catch { /* ignore */ } }   // a stuck connection: start fresh next time
    }, timeoutMs);
    c.jobs.set(id, job);
    c.open.then(() => {
      if (!c.jobs.has(id)) return;
      const ssml = `<speak version="1.0" xmlns="http://www.w3.org/2001/10/synthesis" xml:lang="${lang}"><voice name="${voice}"><prosody pitch="${pitch}" rate="${rate}" volume="+0%">${xmlEsc(text)}</prosody></voice></speak>`;
      c.ws.send(`X-RequestId:${id}\r\nContent-Type:application/ssml+xml\r\nPath:ssml\r\n\r\n${ssml}`);
    }, (e) => job.fail(e));
  });
}
/** text → mp3 Buffer. pitch like "+6Hz", rate like "+4%". A dropped connection is retried; a timeout or a refusal is not. */
async function synth(text, opts = {}) {
  let err;
  for (let i = 0; i < 3; i++) {
    try { return await synthOnce(text, opts); } catch (e) { err = e; if (!e.retry) throw e; }
  }
  throw err;
}

/** the voices this channel offers, as [{n, l, g, d}] for the given locales */
async function voices(locales = ['th-TH', 'en-US']) {
  const r = await fetch(`https://${BASE}/voices/list?trustedclienttoken=${TOKEN}&Sec-MS-GEC=${secMsGec(1)}&Sec-MS-GEC-Version=1-${CHROMIUM}`, { headers: { ...HEADERS, Cookie: `muid=${muid()};` }, signal: AbortSignal.timeout(15000) });
  if (!r.ok) throw new Error(`รายชื่อเสียง Edge ตอบ ${r.status}`);
  const list = await r.json();
  return (Array.isArray(list) ? list : [])
    .filter((v) => locales.includes(v.Locale) && !/multilingual/i.test(v.ShortName || ''))
    .map((v) => ({ n: String(v.ShortName), l: v.Locale, g: v.Gender === 'Male' ? 'm' : 'f', d: String(v.FriendlyName || v.ShortName).replace(/^Microsoft\s+/, '').replace(/\s+Online \(Natural\).*$/, '') }));
}

module.exports = { synth, voices, secMsGec };
