'use strict';
// Each viewer gets a disposable Chrome profile. No debug port, shared cookies or project
// JavaScript in the office origin. Only the fixed actions below cross the WebSocket.
const { spawn } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const sizes = { mobile: [360, 740], tablet: [768, 1024], desktop: [1366, 820] };

function pageUrl(base, route) {
  const url = new URL(String(route || '/'), base);
  if (!['http:', 'https:'].includes(url.protocol) || url.origin !== new URL(base).origin || url.username || url.password) throw new Error('เปิดได้เฉพาะหน้าใน Server นี้');
  return url.href;
}

// [width, height] a JPEG really has, from its header
function jpegSize(buf) {
  for (let i = 2; i + 9 < buf.length;) {
    if (buf[i] !== 0xff) { i++; continue; }
    const mark = buf[i+1];
    if (mark >= 0xc0 && mark <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(mark)) return [buf.readUInt16BE(i+7), buf.readUInt16BE(i+5)];
    i += mark === 0xff ? 1 : 2 + buf.readUInt16BE(i+2);
  }
  return null;
}

function describe(node) {
  const tag = String(node.localName || node.nodeName || '').toLowerCase().replace(/[^a-z0-9-]/g, '').slice(0, 40);
  const attrs = new Map();
  for (let i = 0; i < (node.attributes || []).length; i += 2) attrs.set(node.attributes[i], node.attributes[i+1]);
  const safe = v => /^[a-zA-Z_][\w-]{0,63}$/.test(v || '');
  const id = attrs.get('id'), test = attrs.get('data-testid');
  const classes = (attrs.get('class') || '').split(/\s+/).filter(safe).slice(0, 3);
  return safe(id) ? '#' + id : safe(test) ? tag + '[data-testid="' + test + '"]' :
    tag + classes.map(c => '.' + c).join('') + (safe(attrs.get('type')) ? '[type="' + attrs.get('type') + '"]' : '');
}

function createLivePreview({ binary, env, send, target, current }) {
  const sessions = new Map();
  function close(ws) {
    const s = sessions.get(ws);
    if (!s) return;
    sessions.delete(ws);
    clearInterval(s.timer);
    for (const cb of s.pending.values()) cb({ error: { message: 'ปิดหน้าต่างแล้ว' } });
    s.pending.clear();
    if (s.child) {
      s.child.stdio[3]?.end(JSON.stringify({ id: ++s.id, method: 'Browser.close' }) + '\0');
      setTimeout(() => { if (s.child.exitCode === null) s.child.kill(); }, 1800).unref();
    }
  }
  function open(ws, msg) {
    close(ws);
    const s = { id: 0, pending: new Map(), token: msg.token, project: msg.projectId, service: msg.serviceId };
    sessions.set(ws, s);
    const active = () => sessions.get(ws) === s;
    const emit = payload => { if (active()) send(ws, { t: 'live', token: s.token, ...payload }); };
    function fail(e) {
      if (!active()) return;
      emit({ error: e.message || 'Chrome ปิดแล้ว' });
      close(ws);
    }
    function cdp(method, params = {}, sessionId = s.page) {
      return new Promise((resolve, reject) => {
        if (!active()) return reject(new Error('ปิดแล้ว'));
        const id = ++s.id;
        const timer = setTimeout(() => { s.pending.delete(id); reject(new Error('Chrome ไม่ตอบสนอง ลองเชื่อมต่อใหม่')); }, 12000);
        const done = m => {
          clearTimeout(timer);
          s.pending.delete(id);
          if (m.error) reject(Object.assign(new Error(m.error.message), { gone: m.gone })); else resolve(m.result);
        };
        s.pending.set(id, Object.assign(done, { method, sessionId }));
        s.child.stdio[3].write(JSON.stringify({ method, params, id, sessionId: sessionId || undefined }) + '\0');
      });
    }
    let device = Object.hasOwn(sizes, msg.device) ? msg.device : 'mobile', wanted = '', sizing = false, wrong = 0, shot = null;
    let [width, height] = sizes[device], version = 0, lastPath = '', lastPlace = '', shotAt = 0;
    let busy = false, last = '', failing = 0;
    // tabs[0] is the site; a tab the site opens itself (a sign-in window, say) goes on top until it closes
    const tabs = [];
    let tab = { url: '', loaded: false };
    const same = u => { try { return new URL(u).origin === s.origin; } catch { return false; } };
    // where the tab on screen is. Outside the Server only the host is told: a sign-in address can carry a code
    function place() {
      const u = new URL(tab.url), popup = tabs.length > 1;
      return same(tab.url) && /^https?:$/.test(u.protocol) ? { path: u.pathname, outside: '', popup } : { path: lastPath || '/', outside: u.host || 'about:blank', popup };
    }
    // a tab that closed or went behind another never answers, so its waiting calls end here
    function drop(session, method) {
      for (const done of [...s.pending.values()]) if (done.sessionId === session && (!method || done.method === method)) done({ error: { message: 'ปิดแล้ว' }, gone: true });
    }
    async function show(next) {
      const old = tab;
      tab = next;
      s.page = next.session;
      version++;
      last = '';
      wrong = failing = 0;
      if (old.session && old !== next) drop(old.session, 'Page.captureScreenshot');
      await cdp('Target.activateTarget', { targetId: next.id }, null);
      await setSize();
    }
    async function popup(info) {
      if (info.type !== 'page' || tabs.some(t => t.id === info.targetId)) return;
      if (tabs.length > 5) return cdp('Target.closeTarget', { targetId: info.targetId }, null);
      const t = { id: info.targetId, url: info.url || 'about:blank', loaded: true };
      tabs.push(t);
      t.session = (await cdp('Target.attachToTarget', { targetId: t.id, flatten: true }, null)).sessionId;
      await cdp('Page.enable', {}, t.session);
      const { frame } = (await cdp('Page.getFrameTree', {}, t.session)).frameTree;
      t.main = frame.id;
      t.url = frame.unreachableUrl || frame.url || t.url;
      if (tabs.includes(t)) await show(t);
    }
    function closed(id) {
      const at = tabs.findIndex(t => t.id === id);
      if (at < 0) return;
      if (!at) return fail(new Error('Chrome ปิดแล้ว'));
      const [t] = tabs.splice(at, 1);
      if (t.session) drop(t.session);
      const next = tabs.filter(x => x.session).pop();
      if (t === tab) show(next).catch(e => { if (!e.gone) fail(e); });
    }
    const setSize = () => cdp('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: device !== 'desktop' });
    // Chrome puts the size from before a screenshot back when the screenshot ends, so a new size waits for the one being taken
    async function resize(name) {
      wanted = name;
      version++;
      if (sizing) return;
      sizing = true;
      try {
        while (wanted) {
          device = wanted;
          wanted = '';
          await shot;
          [width, height] = sizes[device];
          await setSize();
        }
        version++;
        last = '';
        wrong = 0;
      } finally { sizing = false; }
    }
    async function draw() {
      if (!active()) return;
      if (!current(s) || ws.locked) return fail(new Error('Server หยุดหรือเปลี่ยนโปรเจกต์แล้ว'));
      if (busy || sizing || !tab.loaded || s.paused || ws.bufferedAmount > 700000) return;
      if (s.slow && Date.now() - shotAt < 1000) return;   // only on the desk in the office: about one picture a second
      shotAt = Date.now();
      const rev = version;
      busy = true;
      try {
        const taking = cdp('Page.captureScreenshot', { format: 'jpeg', quality: 83 });
        shot = taking.catch(() => {});
        const pic = await taking;
        failing = 0;
        if (rev !== version || !tab.loaded) return;
        // a picture in another size would look stretched: set the size again and take a new one
        const real = jpegSize(Buffer.from(pic.data.slice(0, 4096), 'base64')) || [width, height];
        if ((real[0] !== width || real[1] !== height) && wrong < 10) {
          wrong++;
          await setSize();
          return;
        }
        wrong = 0;
        const at = place(), key = JSON.stringify(at);
        if (pic.data !== last || key !== lastPlace) {
          last = pic.data;
          lastPlace = key;
          lastPath = at.path;
          emit({ image: last, width, height, ...at });
        }
      } catch {
        // Chrome refuses a picture for a moment while it moves to another site ("Not attached to an active page")
        if (rev !== version) return;
        failing ||= shotAt;
        if (Date.now() - failing > 8000) fail(new Error('Chrome ไม่ตอบสนอง ลองเชื่อมต่อใหม่'));
      } finally { busy = false; }
    }
    async function start() {
      const bin = binary();
      if (!bin) throw new Error('ไม่พบ Chrome หรือ Edge');
      s.serviceRun = await target(msg);
      if (!active()) return;
      if (!current(s)) throw new Error('Server เปลี่ยนแล้ว');
      s.origin = new URL(s.serviceRun.url).origin;
      const dest = pageUrl(s.origin, msg.path);
      const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'deskside-view-'));
      const child = s.child = spawn(bin, ['--headless=new', '--remote-debugging-pipe', '--user-data-dir=' + profile,
        '--no-first-run', '--no-default-browser-check', '--disable-extensions', '--disable-background-networking',
        '--disable-sync', '--mute-audio', '--hide-scrollbars', 'about:blank'],
      { windowsHide: true, env: env(), stdio: ['ignore', 'ignore', 'ignore', 'pipe', 'pipe'] });
      child.on('error', fail);
      child.once('close', () => {
        fail(new Error('Chrome ปิดแล้ว'));
        fs.rm(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 350 }, () => {});
      });
      let buf = '';
      child.stdio[3].on('error', fail);
      child.stdio[4].on('error', fail).setEncoding('utf8').on('data', chunk => {
        buf += chunk;
        let at;
        while ((at = buf.indexOf('\0')) >= 0) {
          const raw = buf.slice(0, at);
          buf = buf.slice(at + 1);
          if (!active()) return;
          let m;
          try { m = JSON.parse(raw); } catch { continue; }
          if (m.id) { s.pending.get(m.id)?.(m); continue; }
          const p = m.params || {};
          if (m.method === 'Target.targetCreated' && tabs.length) popup(p.targetInfo).catch(() => {});   // it may close again at once
          if (m.method === 'Target.targetDestroyed') closed(p.targetId);
          const t = m.sessionId && tabs.find(x => x.session === m.sessionId);
          if (!t) continue;
          if (m.method === 'Page.frameNavigated' && !p.frame.parentId) {
            t.main = p.frame.id;
            t.url = p.frame.unreachableUrl || p.frame.url;
            t.loaded = true;
            if (p.frame.unreachableUrl && same(t.url)) fail(new Error('หน้าเว็บไม่พร้อม'));
          }
          if (m.method === 'Page.navigatedWithinDocument' && p.frameId === t.main) t.url = p.url;
          if (m.method === 'Page.javascriptDialogOpening') {
            cdp('Page.handleJavaScriptDialog', { accept: false }, t.session).catch(() => {});
            emit({ warning: 'เว็บเปิดกล่องโต้ตอบ ให้ใช้งานส่วนนี้ในเบราว์เซอร์' });
          }
        }
      });
      const { targetInfos } = await cdp('Target.getTargets');
      const first = targetInfos.find(t => t.type === 'page');
      if (!first) throw new Error('เปิดหน้าเว็บไม่ได้');
      await cdp('Browser.setDownloadBehavior', { behavior: 'deny' });
      s.page = (await cdp('Target.attachToTarget', { targetId: first.targetId, flatten: true })).sessionId;
      tab = { id: first.targetId, session: s.page, url: '', loaded: false };
      tabs.push(tab);
      await cdp('Page.enable');
      tab.main = (await cdp('Page.getFrameTree')).frameTree.frame.id;
      await cdp('Target.setDiscoverTargets', { discover: true }, null);
      await setSize();
      const nav = await cdp('Page.navigate', { url: dest });
      if (nav.errorText) throw new Error('เปิดเว็บไม่ได้ ' + nav.errorText);
      if (!active()) return;
      s.timer = setInterval(draw, 200);
      s.input = async m => {
        if (!current(s)) return;
        if (m.action === 'closeTab') {
          if (tabs.length > 1) await cdp('Target.closeTarget', { targetId: tab.id }, null);
          return;
        }
        if (m.action === 'navigate') {
          for (const t of tabs.slice(1)) await cdp('Target.closeTarget', { targetId: t.id }, null).catch(() => {});
          if (tab !== tabs[0]) await show(tabs[0]);
          const nav = await cdp('Page.navigate', { url: pageUrl(s.origin, m.path) });
          if (nav.errorText) throw new Error(nav.errorText);
          last = '';
          return;
        }
        if (m.action === 'resize' && Object.hasOwn(sizes, m.device)) return resize(m.device);
        if (!tab.loaded) return;
        const x = Math.round(m.x), y = Math.round(m.y);
        if (m.action === 'refresh') return cdp('Page.reload', { ignoreCache: true });
        if (m.action === 'text') return cdp('Input.insertText', { text: String(m.text).slice(0, 2000) });
        if (m.action === 'key') {
          const key = String(m.key);
          const keys = { Enter: 13, Tab: 9, Backspace: 8, ArrowLeft: 37, ArrowRight: 39, ArrowUp: 38, ArrowDown: 40, Delete: 46, Escape: 27, Home: 36, End: 35 };
          if (!Object.hasOwn(keys, key)) return;
          const data = { key, code: key, windowsVirtualKeyCode: keys[key], modifiers: m.shift ? 8 : 0 };
          await cdp('Input.dispatchKeyEvent', { ...data, type: 'keyDown', text: key === 'Enter' ? '\r' : '' });
          return cdp('Input.dispatchKeyEvent', { ...data, type: 'keyUp' });
        }
        if (!(x >= 0 && x < width && y >= 0 && y < height)) return;
        if (m.action === 'inspect') {
          if (place().outside) return;
          const view = version;
          const hit = await cdp('DOM.getNodeForLocation', { x, y });
          const { node } = await cdp('DOM.describeNode', { backendNodeId: hit.backendNodeId });
          const { model } = await cdp('DOM.getBoxModel', { backendNodeId: hit.backendNodeId });
          const xs = model.border.filter((_,i) => !(i%2)), ys = model.border.filter((_,i) => i%2);
          if (view !== version) return;
          emit({ point: { selector: describe(node), x, y, width, height, path: place().path,
            rect: [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)] } });
        } else if (m.action === 'wheel') {
          await cdp('Input.dispatchMouseEvent', { type: 'mouseWheel', x, y, deltaX: 0, deltaY: Math.max(-900, Math.min(900, Number(m.delta) || 0)) });
        } else if (['down', 'up', 'move'].includes(m.action)) {
          await cdp('Input.dispatchMouseEvent', { type: { down: 'mousePressed', up: 'mouseReleased', move: 'mouseMoved' }[m.action],
            x, y, button: m.action === 'move' ? 'none' : 'left', buttons: m.action === 'down' || (m.action === 'move' && m.drag) ? 1 : 0, clickCount: m.action === 'move' ? 0 : 1 });
        }
      };
    }
    start().catch(fail);
  }
  function handle(ws, msg) {
    if (!ws.isLocal) throw new Error('Live Preview ใช้ได้บนคอมเครื่องที่รันออฟฟิศ');
    if (msg.action === 'open') return open(ws, msg);
    const s = sessions.get(ws);
    if (!s || msg.token !== s.token) return;
    if (msg.action === 'close') return close(ws);
    if (msg.action === 'pause') { s.paused = !!msg.paused; s.slow = !!msg.slow; return; }   // also while it is still opening
    if (s.input) s.input(msg).catch(e => { if (!e.gone) send(ws, { t: 'live', token: s.token, warning: 'ทำรายการไม่ได้ ลองอีกครั้ง' }); });
  }
  return { handle, close, reset() { for (const ws of sessions.keys()) close(ws); } };
}
module.exports = { createLivePreview, describe, jpegSize, pageUrl };
