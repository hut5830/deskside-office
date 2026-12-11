'use strict';
/* Before / after pictures of a web page an agent changes (MCP tool page_shot → /api/shot).
 * The server takes them itself with headless Chrome over CDP: no picture is sent to the model, so no tokens.
 * One Chrome profile of its own (data/shot-chrome): log in to the app once in the window shotLogin() opens and the
 * headless runs keep the cookies. A profile is used by one Chrome at a time, so shots wait in line, and while that
 * login window is open they fail with a message saying so. */
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');
const WebSocket = require('ws');

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const LOOPBACK = /^(localhost|127\.\d+\.\d+\.\d+|\[::1\]|::1)$/i;

function createShots({ dataDir, chromeBin, env = () => process.env }) {
  const profile = path.join(dataDir, 'shot-chrome');
  const outDir = path.join(dataDir, 'shots');
  let line = Promise.resolve();
  let loginProc = null;

  // only the apps on this computer: the profile holds the logins, and a page elsewhere has no "before" of ours anyway
  function checkUrl(raw) {
    let u;
    try { u = new URL(raw); } catch { return 'URL ไม่ถูกต้อง'; }
    if (!/^https?:$/.test(u.protocol)) return 'ถ่ายได้เฉพาะหน้าเว็บ http/https';
    if (!LOOPBACK.test(u.hostname)) return 'ถ่ายได้เฉพาะเว็บที่รันในเครื่องนี้ (localhost)';
    return '';
  }

  async function chromeOnce(fn) {
    const bin = chromeBin();
    if (!bin) throw new Error('หา Chrome ในเครื่องไม่เจอ');
    if (loginProc && loginProc.exitCode === null) throw new Error('หน้าต่าง Chrome สำหรับ login ยังเปิดอยู่ ปิดก่อนแล้วค่อยถ่าย');
    fs.mkdirSync(profile, { recursive: true });
    const portFile = path.join(profile, 'DevToolsActivePort');
    try { fs.unlinkSync(portFile); } catch { /* none */ }
    const proc = spawn(bin, ['--headless=new', '--remote-debugging-port=0', `--user-data-dir=${profile}`, '--no-first-run', '--no-default-browser-check',
      '--disable-extensions', '--hide-scrollbars', '--mute-audio', 'about:blank'], { stdio: 'ignore', windowsHide: true, env: env() });
    const kill = () => { try { proc.kill(); } catch { /* gone */ } };
    try {
      let port = 0;
      for (let i = 0; i < 80 && !port; i++) {
        if (proc.exitCode !== null) throw new Error('Chrome ปิดตัวทันที (โปรไฟล์อาจถูกใช้อยู่)');
        try { port = Number(fs.readFileSync(portFile, 'utf8').split('\n')[0]) || 0; } catch { await sleep(100); }
      }
      if (!port) throw new Error('เปิด Chrome แบบเบื้องหลังไม่สำเร็จ');
      let page;
      for (let i = 0; i < 30 && !page; i++) {
        try { page = (await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()).find((t) => t.type === 'page'); } catch { /* not yet */ }
        if (!page) await sleep(100);
      }
      if (!page) throw new Error('ไม่เจอหน้าใน Chrome');
      const ws = new WebSocket(page.webSocketDebuggerUrl, { perMessageDeflate: false });
      await new Promise((res, rej) => { ws.once('open', res); ws.once('error', rej); });
      let id = 0;
      const wait = new Map(), on = new Map();
      ws.on('message', (d) => {
        let m;
        try { m = JSON.parse(d); } catch { return; }
        if (m.id && wait.has(m.id)) { const w = wait.get(m.id); wait.delete(m.id); m.error ? w.rej(new Error(m.error.message)) : w.res(m.result); }
        else if (m.method && on.has(m.method)) for (const f of on.get(m.method)) f(m.params);
      });
      const cdp = (method, params = {}) => new Promise((res, rej) => { const i = ++id; wait.set(i, { res, rej }); ws.send(JSON.stringify({ id: i, method, params })); });
      const listen = (method, f) => on.set(method, [...(on.get(method) || []), f]);
      try { return await fn(cdp, listen); } finally { try { await cdp('Browser.close'); } catch { /* closing */ } ws.close(); }
    } finally {
      setTimeout(kill, 1500);
    }
  }

  // open the page, let it settle (load, then no request for 700 ms, at most 10 s), and take what shows (taller pages up to 2400 px)
  async function capture(url, file, { width = 1366, height = 800 } = {}) {
    return chromeOnce(async (cdp, listen) => {
      let busy = 0, quietAt = Date.now(), loaded = false, finalUrl = url;
      listen('Network.requestWillBeSent', () => { busy++; });
      const done = () => { busy = Math.max(0, busy - 1); if (!busy) quietAt = Date.now(); };
      listen('Network.loadingFinished', done);
      listen('Network.loadingFailed', done);
      listen('Page.loadEventFired', () => { loaded = true; quietAt = Date.now(); });
      listen('Page.frameNavigated', (p) => { if (p.frame && !p.frame.parentId) finalUrl = p.frame.url; });
      await cdp('Page.enable');
      await cdp('Network.enable');
      await cdp('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });
      const nav = await cdp('Page.navigate', { url });
      if (nav && nav.errorText) throw new Error(`เปิดหน้าไม่ได้ (${nav.errorText}) server ของเว็บรันอยู่ไหม`);
      const t0 = Date.now();
      while (Date.now() - t0 < 20000 && !(loaded && (busy === 0 || Date.now() - t0 > 10000) && Date.now() - quietAt > 700)) await sleep(100);
      await sleep(300);
      const m = await cdp('Page.getLayoutMetrics');
      const full = Math.min(2400, Math.ceil(((m.cssContentSize || m.contentSize) || {}).height || height));
      const shot = await cdp('Page.captureScreenshot', { format: 'png', captureBeyondViewport: full > height, clip: { x: 0, y: 0, width, height: Math.max(height, full), scale: 1 } });
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, Buffer.from(shot.data, 'base64'));
      return { width, height: Math.max(height, full), finalUrl };
    });
  }

  // one at a time (one profile); a shot never takes more than 45 s
  function take(url, name) {
    const bad = checkUrl(url);
    if (bad) return Promise.reject(new Error(bad));
    const file = path.join(outDir, `${name}.png`);
    const run = line.then(() => Promise.race([capture(url, file), sleep(45000).then(() => { throw new Error('ถ่ายภาพนานเกิน 45 วินาที'); })]));
    line = run.catch(() => {});
    return run.then((r) => ({ ...r, file }));
  }

  // a Chrome window on the same profile, to log in to the app once (the headless shots then have the cookies)
  function login(url) {
    const bin = chromeBin();
    if (!bin) return 'หา Chrome ในเครื่องไม่เจอ';
    if (url && checkUrl(url)) return checkUrl(url);
    if (loginProc && loginProc.exitCode === null) return 'หน้าต่างสำหรับ login เปิดอยู่แล้ว';
    fs.mkdirSync(profile, { recursive: true });
    try {
      loginProc = spawn(bin, [`--user-data-dir=${profile}`, '--no-first-run', '--no-default-browser-check', '--new-window', url || 'about:blank'], { stdio: 'ignore', env: env() });
      loginProc.on('error', () => {});
      return '';
    } catch (e) { return `เปิด Chrome ไม่ได้: ${e.message}`; }
  }

  const fileOf = (name) => (/^[\w-]{1,80}$/.test(name) ? path.join(outDir, `${name}.png`) : '');
  return { take, login, fileOf, checkUrl, outDir };
}

module.exports = { createShots };
