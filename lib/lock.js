/* The screen lock: a PIN set once, sessions of 5 hours, passkeys (Windows Hello / Face ID) and "unlock from your phone".
   The server is what locks: a device without a live session gets no snapshot and can't send commands (the page only blurs).
   Kept in data/lock.json: the PIN as a scrypt hash, passkeys as public keys, sessions as hashes of their tokens.
   Nothing here touches the work itself: teammates keep running whatever they were given. */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const SESSION_MS = (Number(process.env.AO_LOCK_SEC) || 5 * 3600) * 1000;   // AO_LOCK_SEC: a short session, for testing
const GRACE_MS = 5 * 60 * 1000;      // "still typing / talking" at the end of a session: up to two of these
const CHALLENGE_MS = 2 * 60 * 1000;
const ASK_MS = 2 * 60 * 1000;        // an unlock request waiting on your phone
const b64u = (b) => Buffer.from(b).toString('base64url');
const sha256 = (b) => crypto.createHash('sha256').update(b).digest();
const tokHash = (t) => sha256(String(t || '')).toString('hex');

function createLock({ dataDir, now = Date.now }) {
  const file = path.join(dataDir, 'lock.json');
  let s = {};
  try { s = JSON.parse(fs.readFileSync(file, 'utf8')); } catch { s = {}; }
  s = { pin: s.pin || null, passkeys: Array.isArray(s.passkeys) ? s.passkeys : [], sessions: s.sessions && typeof s.sessions === 'object' ? s.sessions : {}, fails: s.fails || { n: 0, until: 0 } };
  let saveT = null;
  const save = () => {
    clearTimeout(saveT);
    saveT = setTimeout(() => {
      try { fs.mkdirSync(dataDir, { recursive: true }); fs.writeFileSync(file + '.tmp', JSON.stringify(s)); fs.renameSync(file + '.tmp', file); } catch { /* ignore */ }
    }, 200);
  };
  const challenges = new Map();   // challenge → { kind, rpId, at }
  const asks = new Map();         // id → { token, key, state, at, dev }

  const prune = () => {
    const t = now();
    let changed = false;
    for (const [h, x] of Object.entries(s.sessions)) if (x.exp <= t) { delete s.sessions[h]; changed = true; }
    for (const [c, x] of challenges) if (t - x.at > CHALLENGE_MS) challenges.delete(c);
    for (const [id, x] of asks) if (t - x.at > ASK_MS * 3) asks.delete(id);
    if (changed) save();
  };

  // ---- the PIN ----
  const pinOk = (pin) => /^\d{4,6}$/.test(String(pin || ''));
  const hashPin = (pin, salt) => crypto.scryptSync(String(pin), salt, 32).toString('hex');
  function setPin(pin) {
    if (!pinOk(pin)) throw new Error('PIN ต้องเป็นตัวเลข 4–6 หลัก');
    const salt = crypto.randomBytes(16).toString('hex');
    s.pin = { salt, hash: hashPin(pin, salt), len: String(pin).length, at: now() };
    s.fails = { n: 0, until: 0 };
    save();
  }
  // wrong 5 times = wait 1 minute, 10 = 5 minutes, then 15 minutes each
  function checkPin(pin) {
    if (!s.pin) return { ok: false, error: 'ยังไม่ได้ตั้ง PIN' };
    const t = now();
    if (s.fails.until > t) return { ok: false, wait: Math.ceil((s.fails.until - t) / 1000) };
    const a = Buffer.from(hashPin(String(pin || ''), s.pin.salt), 'hex'), b = Buffer.from(s.pin.hash, 'hex');
    if (pinOk(pin) && crypto.timingSafeEqual(a, b)) { s.fails = { n: 0, until: 0 }; save(); return { ok: true }; }
    s.fails.n += 1;
    if (s.fails.n % 5 === 0) s.fails.until = t + (s.fails.n >= 15 ? 15 : s.fails.n >= 10 ? 5 : 1) * 60000;
    save();
    return { ok: false, left: 5 - (s.fails.n % 5), wait: s.fails.until > t ? Math.ceil((s.fails.until - t) / 1000) : 0 };
  }

  // ---- sessions (a cookie per browser; the server keeps only a hash of it) ----
  function newSession(dev, how) {
    const token = crypto.randomBytes(24).toString('base64url');
    const exp = now() + SESSION_MS;
    s.sessions[tokHash(token)] = { exp, at: now(), dev: String(dev || '').slice(0, 80), how, grace: 0 };
    save();
    return { token, exp };
  }
  function session(token) {
    if (!token) return null;
    const x = s.sessions[tokHash(token)];
    if (!x) return null;
    if (x.exp <= now()) { delete s.sessions[tokHash(token)]; save(); return null; }
    return x;
  }
  function endSession(token) { if (token && s.sessions[tokHash(token)]) { delete s.sessions[tokHash(token)]; save(); } }
  function endAll() { s.sessions = {}; save(); }
  // still typing or talking when the 5 hours run out: a few more minutes, twice at most, only in the last minute
  function grace(token) {
    const x = session(token);
    if (!x || x.grace >= 2 || x.exp - now() > 60000) return null;
    x.grace += 1;
    x.exp += GRACE_MS;
    save();
    return x.exp;
  }

  // ---- passkeys (WebAuthn): registered from an unlocked session, then a fingerprint/face/Windows Hello opens the lock ----
  function challenge(kind, rpId) {
    prune();
    const c = b64u(crypto.randomBytes(32));
    challenges.set(c, { kind, rpId, at: now() });
    return c;
  }
  function takeChallenge(clientDataJSON, kind) {
    let cd;
    try { cd = JSON.parse(Buffer.from(clientDataJSON, 'base64url').toString('utf8')); } catch { throw new Error('ข้อมูลจากเบราว์เซอร์ไม่ถูกต้อง'); }
    const ch = challenges.get(cd.challenge);
    if (!ch || ch.kind !== kind || now() - ch.at > CHALLENGE_MS) throw new Error('คำขอหมดอายุ ลองใหม่อีกครั้ง');
    challenges.delete(cd.challenge);
    if (cd.type !== (kind === 'reg' ? 'webauthn.create' : 'webauthn.get')) throw new Error('ข้อมูลจากเบราว์เซอร์ไม่ถูกต้อง');
    let host = '';
    try { host = new URL(cd.origin).hostname; } catch { /* no origin */ }
    if (host !== ch.rpId) throw new Error('ที่อยู่ของหน้าไม่ตรงกับตอนลงทะเบียน');
    return ch;
  }
  const keyOf = (pk) => crypto.createPublicKey({ key: Buffer.from(pk.pub, 'base64url'), format: 'der', type: 'spki' });
  function addPasskey({ id, pub, alg, clientDataJSON, name }) {
    const ch = takeChallenge(clientDataJSON, 'reg');
    if (!/^[\w-]{8,1400}$/.test(String(id || ''))) throw new Error('ไม่มีรหัสของกุญแจ');
    if (![-7, -257, -8].includes(Number(alg))) throw new Error('อุปกรณ์นี้ใช้กุญแจแบบที่ยังไม่รองรับ');
    try { keyOf({ pub }); } catch { throw new Error('อ่านกุญแจจากอุปกรณ์ไม่ได้ (เบราว์เซอร์รุ่นเก่า?)'); }
    s.passkeys = s.passkeys.filter((p) => p.id !== id);
    s.passkeys.push({ id, pub, alg: Number(alg), rpId: ch.rpId, name: String(name || 'อุปกรณ์นี้').slice(0, 60), at: now(), used: 0, count: 0 });
    save();
  }
  function verifyPasskey({ id, clientDataJSON, authenticatorData, signature }) {
    const pk = s.passkeys.find((p) => p.id === id);
    if (!pk) throw new Error('ไม่รู้จักกุญแจนี้ ลงทะเบียนใหม่ในตั้งค่า');
    const ch = takeChallenge(clientDataJSON, 'auth');
    if (ch.rpId !== pk.rpId) throw new Error('กุญแจนี้ลงทะเบียนไว้กับที่อยู่อื่น');
    const ad = Buffer.from(String(authenticatorData || ''), 'base64url');
    if (ad.length < 37 || !ad.subarray(0, 32).equals(sha256(pk.rpId))) throw new Error('ข้อมูลจากอุปกรณ์ไม่ถูกต้อง');
    const flags = ad[32];
    if (!(flags & 0x01) || !(flags & 0x04)) throw new Error('อุปกรณ์ไม่ได้ยืนยันตัวตน (ต้องสแกนนิ้ว หน้า หรือ PIN ของเครื่อง)');
    const count = ad.readUInt32BE(33);
    if (count && pk.count && count <= pk.count) throw new Error('กุญแจนี้ถูกใช้ซ้ำผิดปกติ');
    const signed = Buffer.concat([ad, sha256(Buffer.from(clientDataJSON, 'base64url'))]);
    const ok = crypto.verify(pk.alg === -8 ? null : 'sha256', signed, keyOf(pk), Buffer.from(String(signature || ''), 'base64url'));
    if (!ok) throw new Error('ลายเซ็นไม่ถูกต้อง');
    Object.assign(pk, { used: now(), count });
    save();
    return pk;
  }
  function removePasskey(id) { s.passkeys = s.passkeys.filter((p) => p.id !== id); save(); }
  const passkeys = (rpId) => s.passkeys.filter((p) => !rpId || p.rpId === rpId).map(({ id, name, at, used, rpId: r }) => ({ id, name, at, used, rpId: r }));

  // ---- unlock from your phone: a notification with approve / deny, the locked screen asks every couple of seconds ----
  function ask(dev) {
    prune();
    const id = crypto.randomBytes(8).toString('hex');
    const x = { token: crypto.randomBytes(16).toString('hex'), key: crypto.randomBytes(16).toString('hex'), state: 'pending', at: now(), dev: String(dev || '').slice(0, 80) };
    asks.set(id, x);
    return { id, ...x };
  }
  function answerAsk(id, token, allow) {
    const x = asks.get(String(id || ''));
    if (!x || x.state !== 'pending' || now() - x.at > ASK_MS || !token || x.token !== String(token)) return false;
    x.state = allow ? 'approved' : 'denied';
    return true;
  }
  // the locked screen picks the answer up once (with its own key, so only that screen gets the session)
  function askState(id, key) {
    const x = asks.get(String(id || ''));
    if (!x || x.key !== String(key || '')) return { state: 'gone' };
    if (x.state === 'pending' && now() - x.at > ASK_MS) x.state = 'expired';
    if (x.state === 'approved') { asks.delete(String(id)); return { state: 'approved', dev: x.dev }; }
    return { state: x.state };
  }

  return {
    SESSION_MS,
    hasPin: () => !!s.pin, pinLen: () => (s.pin ? s.pin.len : 0), pinOk,
    setPin, checkPin, newSession, session, endSession, endAll, grace,
    challenge, addPasskey, verifyPasskey, removePasskey, passkeys,
    ask, answerAsk, askState, prune,
  };
}

module.exports = { createLock, SESSION_MS };
