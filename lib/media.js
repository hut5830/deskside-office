'use strict';
/* Now playing on this PC: windows/media.ps1 reads the Windows media session (the one the media keys control: Spotify,
   YouTube Music or YouTube in Chrome/Edge, …) and prints a JSON line whenever it changes; play / next / prev go back to it
   one per line on stdin. No login and no tokens: Windows already knows what is playing. Windows only; elsewhere it stays off.
   The helper runs while at least one page is open (want(true)) and stops a while after the last one closes. */
const { spawn } = require('child_process');
const path = require('path');
const crypto = require('crypto');

// what the session calls the app (an AppUserModelID) → a name for people
function appName(id) {
  const s = String(id || '');
  if (/spotify/i.test(s)) return 'Spotify';
  if (/cinhimbnkkghhklpknlkffjgod/i.test(s)) return 'YouTube Music';   // the YouTube Music app installed from Chrome/Edge
  if (/^chrome/i.test(s)) return 'Chrome';
  if (/msedge|microsoftedge/i.test(s)) return 'Edge';
  if (/firefox/i.test(s)) return 'Firefox';
  if (/zunemusic|groove|media\.player/i.test(s)) return 'Media Player';
  return s.replace(/^.*[\\/]/, '').replace(/!.*$/, '').replace(/\.exe$/i, '').replace(/_[a-z0-9]{10,}$/i, '').slice(0, 40);
}

function createMedia({ root, dataDir, onChange, idleMs = 120000 }) {
  const supported = process.platform === 'win32';
  let proc = null, want = false, fails = 0, retry = null, idle = null;
  let state = { on: false };
  let art = '', artId = '';
  const set = (next) => { state = next; onChange(pub(false)); };
  // art goes out only when it changed (a few dozen KB); otherwise just its id, which the page already holds
  const pub = (withArt) => (state.on ? { ...state, artId, art: withArt ? art : undefined } : { on: false });

  function start() {
    if (!supported || proc || !want) return;
    const ps = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
    const file = path.join(root, 'windows', 'media.ps1').replace(/'/g, "''");
    // read and run (not -File): works where policy blocks running .ps1 files, like the launcher
    let p;
    try {
      p = spawn(ps, ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', `Get-Content -Raw -Encoding UTF8 -LiteralPath '${file}' | Invoke-Expression`], { windowsHide: true, stdio: ['pipe', 'pipe', 'ignore'], env: { ...process.env, AO_MEDIA_VOL: path.join(dataDir || root, 'media-vol.json') } });
    } catch { return; }
    proc = p;
    const t0 = Date.now();
    let buf = '';
    p.stdout.setEncoding('utf8');
    p.stdout.on('data', (d) => {
      buf += d;
      let i;
      while ((i = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, i).trim();
        buf = buf.slice(i + 1);
        if (!line.startsWith('{')) continue;
        let j;
        try { j = JSON.parse(line); } catch { continue; }
        if (!j.on || !j.title) { if (state.on) set({ on: false }); continue; }
        if ((j.art || '') !== art) { art = /^data:image\/[\w.+-]+;base64,/.test(j.art || '') ? j.art : ''; artId = art ? crypto.createHash('md5').update(art).digest('hex').slice(0, 10) : ''; }
        const next = {
          on: true,
          app: appName(j.app),
          title: String(j.title).slice(0, 200),
          artist: String(j.artist || '').slice(0, 160),
          album: String(j.album || '').slice(0, 160),
          playing: !!j.playing,
          canNext: !!j.canNext,
          canPrev: !!j.canPrev,
          canSeek: !!j.canSeek,
          canShuffle: !!j.canShuffle,
          canRepeat: !!j.canRepeat,
          shuffle: !!j.shuffle,
          repeat: ['List', 'Track'].includes(j.repeat) ? j.repeat.toLowerCase() : '',
          vol: typeof j.vol === 'number' && j.vol >= 0 ? Math.min(1, j.vol) : null,
          id: String(j.id || ''),
          // every app with a media session right now (pick which one the chip controls)
          sessions: (Array.isArray(j.sessions) ? j.sessions : [j.sessions]).filter(Boolean).map(String).slice(0, 8).map((id) => ({ id, app: appName(id) })),
          pos: Math.max(0, Number(j.pos) || 0),
          dur: Math.max(0, Number(j.dur) || 0),
          at: Number(j.at) || Date.now(),
        };
        const artNew = state.artId !== artId;
        state = { ...next, artId };
        onChange(pub(artNew));
      }
    });
    p.stdin.on('error', () => { /* it went away; exit handles it */ });
    p.on('error', () => { /* no PowerShell: exit handles it */ });
    p.on('exit', () => {
      if (proc === p) proc = null;
      fails = Date.now() - t0 > 60000 ? 0 : fails + 1;
      if (want && fails < 5) retry = setTimeout(() => { retry = null; start(); }, 3000 * fails);
      else if (state.on) set({ on: false });
    });
  }
  function stop() {
    clearTimeout(retry); retry = null;
    if (proc) { try { proc.stdin.end(); } catch { /* gone */ } const p = proc; setTimeout(() => { try { p.kill(); } catch { /* gone */ } }, 1500); proc = null; }
  }
  return {
    supported,
    // the snapshot: the art included
    get state() { return pub(true); },
    want(on) {
      clearTimeout(idle); idle = null;
      if (on) { want = true; fails = 0; start(); }
      else if (want) idle = setTimeout(() => { want = false; stop(); if (state.on) set({ on: false }); }, idleMs);
    },
    // play pause resume next prev shuffle repeat | seek <sec> | sel <session id> (no volume: it would turn down all of Chrome)
    cmd(c, arg) {
      if (!proc) return false;
      let line = '';
      if (['play', 'pause', 'resume', 'next', 'prev', 'shuffle', 'repeat'].includes(c)) line = c;
      else if (c === 'seek' && arg !== '' && Number.isFinite(+arg)) line = `seek ${Math.max(0, +arg).toFixed(1)}`;
      else if (c === 'sel') line = `sel ${(state.sessions || []).some((x) => x.id === arg) ? arg : ''}`.trim();   // unknown = back to Windows' pick
      if (!line) return false;
      try { proc.stdin.write(line + '\n'); return true; } catch { return false; }
    },
    // quitting: put the app's volume back first (a killed PowerShell cannot; its note on disk is used at the next start)
    close() { want = false; clearTimeout(idle); if (proc) { try { proc.stdin.write('restore\n'); } catch { /* gone */ } } stop(); },
    get running() { return !!proc; },
  };
}

module.exports = { createMedia, appName };
