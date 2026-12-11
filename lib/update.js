'use strict';
// Updates. Once a day (and when asked) the server reads the latest GitHub Release of Deskside Office: one anonymous GET
// to the public API, nothing about the person is sent. A copy installed with the Windows installer can then update itself:
// download the new installer, check it against the size and SHA-256 GitHub publishes, wait until no one is working,
// and run it silently. The installer stops this server, replaces the files (data stays) and opens the office again.
// A copy run from git only hears that there is a new version.
// A release can say "older versions must update" with a line in its notes:  <!-- min-version: 0.2.0 -->
// Below that, the office takes no new work until it is updated (server.js asks blocked()).

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { spawn } = require('child_process');

const REPO = 'hut5830/deskside-office';
const API = process.env.AO_UPDATE_URL || `https://api.github.com/repos/${REPO}/releases/latest`;   // AO_UPDATE_URL: tests
const DAY = 24 * 3600e3;
const ASSET_RE = /^DesksideOffice-Setup-[\d.]+\.exe$/i;

const parts = (v) => String(v || '').trim().replace(/^v/i, '').split('.').map((n) => parseInt(n, 10) || 0);
function cmpVer(a, b) {
  const x = parts(a), y = parts(b);
  for (let i = 0; i < 3; i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0) ? 1 : -1;
  return 0;
}
const readJSON = (f) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return null; } };

// release notes for the dialog: no HTML comments or markdown marks, short
function cleanNotes(body) {
  return String(body || '').replace(/<!--[\s\S]*?-->/g, '').replace(/\r/g, '')
    .replace(/^#{1,6}\s*/gm, '').replace(/\*\*([^*]+)\*\*/g, '$1').replace(/`([^`]+)`/g, '$1')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1').replace(/^-{3,}$/gm, '').replace(/\n{3,}/g, '\n\n').trim().slice(0, 1500);
}

function createUpdater({ version, appDir, dataDir, isBusy = () => false, onChange = () => {}, log = () => {} }) {
  const file = path.join(dataDir, 'update.json');
  const dlDir = path.join(dataDir, 'updates');
  // installed by the Windows installer: Inno Setup leaves its uninstaller beside the app
  const installed = process.platform === 'win32' && fs.existsSync(path.join(appDir, 'unins000.exe'));
  const saved = readJSON(file) || {};
  const st = { latest: saved.latest || null, checkedAt: saved.checkedAt || 0, status: 'idle', progress: 0, error: '' };
  let checking = null;

  const save = () => { try { fs.mkdirSync(dataDir, { recursive: true }); fs.writeFileSync(file, JSON.stringify({ latest: st.latest, checkedAt: st.checkedAt })); } catch { /* next time */ } };
  const newer = () => !!(st.latest && cmpVer(st.latest.version, version) > 0);
  const required = () => newer() && !!st.latest.min && cmpVer(version, st.latest.min) < 0;
  const set = (patch) => { Object.assign(st, patch); onChange(pub()); };

  function pub() {
    const l = newer() ? st.latest : null;
    return {
      current: version, installed, checkedAt: st.checkedAt, status: st.status, progress: st.progress, error: st.error,
      required: required(),
      latest: l && { version: l.version, notes: l.notes, url: l.url, size: l.asset ? l.asset.size : 0, canApply: installed && !!l.asset },
    };
  }

  async function check(force = false) {
    if (process.env.AO_UPDATE === '0') return pub();
    if (!force && Date.now() - st.checkedAt < DAY) return pub();
    if (checking) return checking;
    checking = (async () => {
      try {
        const res = await fetch(API, { headers: { accept: 'application/vnd.github+json', 'user-agent': 'deskside-office' }, signal: AbortSignal.timeout(15000) });
        st.checkedAt = Date.now();
        if (res.status === 404) { st.latest = null; save(); set({ error: '' }); return pub(); }   // no release yet (or a private repo)
        if (!res.ok) throw new Error(`GitHub ตอบ ${res.status}`);
        const j = await res.json();
        const a = (j.assets || []).find((x) => ASSET_RE.test(x.name || ''));
        const body = String(j.body || '');
        st.latest = {
          version: String(j.tag_name || '').replace(/^v/i, ''),
          notes: cleanNotes(body),
          url: String(j.html_url || `https://github.com/${REPO}/releases/latest`),
          min: (/<!--\s*min-version:\s*v?([\d.]+)\s*-->/i.exec(body) || [])[1] || '',
          asset: a ? { name: a.name, url: a.browser_download_url, size: a.size || 0, sha256: (/^sha256:([a-f0-9]{64})$/i.exec(a.digest || '') || [])[1] || '' } : null,
        };
        save();
        if (newer()) log(`มีเวอร์ชันใหม่ ${st.latest.version} (ตอนนี้ ${version})${required() ? ' ต้องอัปเดตก่อนรับงานใหม่' : ''}`);
        set({ error: st.status === 'error' ? st.error : '' });
      } catch (e) {
        st.checkedAt = Date.now();   // offline: try again tomorrow, or when asked
        save();
        log(`เช็กอัปเดตไม่ได้: ${e.message}`);
      } finally { checking = null; }
      return pub();
    })();
    return checking;
  }

  async function download(l) {
    fs.mkdirSync(dlDir, { recursive: true });
    const dest = path.join(dlDir, path.basename(l.asset.name));
    const part = dest + '.part';
    const res = await fetch(l.asset.url, { headers: { accept: 'application/octet-stream', 'user-agent': 'deskside-office' }, redirect: 'follow', signal: AbortSignal.timeout(15 * 60e3) });
    if (!res.ok || !res.body) throw new Error(`ดาวน์โหลดไม่ได้ (${res.status})`);
    const total = Number(res.headers.get('content-length')) || l.asset.size || 0;
    const hash = crypto.createHash('sha256');
    const out = fs.createWriteStream(part);
    let got = 0, shown = 0;
    try {
      for await (const chunk of res.body) {
        got += chunk.length;
        hash.update(chunk);
        if (!out.write(chunk)) await new Promise((r) => out.once('drain', r));
        const pc = total ? Math.min(99, Math.floor((got / total) * 100)) : 0;
        if (pc >= shown + 5) { shown = pc; set({ progress: pc }); }
      }
      await new Promise((r, j) => out.end((e) => (e ? j(e) : r())));
    } catch (e) { out.destroy(); fs.rmSync(part, { force: true }); throw e; }
    if (l.asset.size && got !== l.asset.size) { fs.rmSync(part, { force: true }); throw new Error('ไฟล์ที่ดาวน์โหลดขนาดไม่ตรง'); }
    if (l.asset.sha256 && hash.digest('hex') !== l.asset.sha256.toLowerCase()) { fs.rmSync(part, { force: true }); throw new Error('ไฟล์ที่ดาวน์โหลดไม่ตรงกับที่ GitHub ประกาศ ไม่ติดตั้ง'); }
    fs.renameSync(part, dest);
    return dest;
  }

  // the installer (PrepareToInstall) stops this server through /api/shutdown, so it must not start mid-task
  function installWhenFree(exe) {
    if (isBusy()) { if (st.status !== 'waiting') set({ status: 'waiting' }); setTimeout(() => installWhenFree(exe), 15000); return; }
    set({ status: 'installing', progress: 100 });
    log(`ติดตั้งเวอร์ชัน ${st.latest.version}: ${exe}`);
    const fail = (e) => set({ status: 'error', error: `เปิดตัวติดตั้งไม่ได้: ${e.message}` });
    try {
      const child = spawn(exe, ['/VERYSILENT', '/SUPPRESSMSGBOXES', '/NORESTART', '/RELAUNCH=1', `/LOG=${path.join(dataDir, 'update-install.log')}`],
        { detached: true, stdio: 'ignore', windowsHide: true });
      child.on('error', fail);
      child.unref();
    } catch (e) { fail(e); }
  }

  async function apply() {
    if (!installed) throw new Error('ตัวนี้รันจากโค้ด อัปเดตด้วย git pull แล้ว npm install');
    const l = newer() ? st.latest : null;
    if (!l) throw new Error('ใช้เวอร์ชันล่าสุดอยู่แล้ว');
    if (!l.asset) throw new Error('Release นี้ไม่มีตัวติดตั้ง');
    if (['downloading', 'waiting', 'installing'].includes(st.status)) return pub();
    set({ status: 'downloading', progress: 0, error: '' });
    try {
      const exe = await download(l);
      installWhenFree(exe);
    } catch (e) {
      log(`อัปเดตไม่สำเร็จ: ${e.message}`);
      set({ status: 'error', error: e.message });
    }
    return pub();
  }

  // installers left from earlier updates
  try { for (const f of fs.readdirSync(dlDir)) fs.rmSync(path.join(dlDir, f), { force: true }); } catch { /* none */ }

  return { pub, check, apply, blocked: required };
}

module.exports = { createUpdater, cmpVer, cleanNotes };
