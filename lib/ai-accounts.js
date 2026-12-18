'use strict';
/* AI accounts that sign in through a CLI (Claude Code, Codex, Gemini CLI). Each provider has the person's usual
   login ("main", no env override) and may have more accounts, each in its own folder under data/ai-accounts/<id>
   passed as CLAUDE_CONFIG_DIR / CODEX_HOME. One account per provider is active: every run of that CLI uses it.
   Sign in opens the CLI's own login (a console window on Windows, the browser does the rest); the office never
   sees a password or token, it only reads who is signed in. */
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { spawn } = require('node:child_process');

const KINDS = {
  claude: { env: 'CLAUDE_CONFIG_DIR', login: ['auth', 'login'], logout: ['auth', 'logout'], multi: true },
  codex: { env: 'CODEX_HOME', login: ['login'], logout: ['logout'], multi: true },
  gemini: { login: [], multi: false },
};
const ID_RE = /^a[a-z0-9]{6,20}$/;
const NAME_MAX = 40;
const POLL_MS = 3000, SIGNIN_WAIT = 5 * 60000;

function jwtPayload(token) {
  try { return JSON.parse(Buffer.from(String(token).split('.')[1], 'base64url').toString('utf8')); } catch { return null; }
}
const readJSON = (f) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return null; } };

function createAccounts({ dataDir, bin, launch, resolve, kill, onChange }) {
  const file = path.join(dataDir, 'ai-accounts.json');
  const root = path.join(dataDir, 'ai-accounts');
  const saved = readJSON(file) || {};
  const state = {
    active: {},
    list: (Array.isArray(saved.list) ? saved.list : []).filter((a) => a && ID_RE.test(a.id) && KINDS[a.provider]?.multi)
      .map((a) => ({ id: a.id, provider: a.provider, name: String(a.name || '').slice(0, NAME_MAX) })),
  };
  for (const p of Object.keys(KINDS)) {
    const id = saved.active?.[p];
    state.active[p] = state.list.some((a) => a.id === id && a.provider === p) ? id : 'main';
  }
  const status = new Map();   // `${provider}:${id}` -> { loggedIn, email, plan, method, checkedAt, error }
  const pending = new Map();  // provider -> { id, until, timer }

  const save = () => {
    fs.mkdirSync(dataDir, { recursive: true });
    fs.writeFileSync(file, JSON.stringify({ active: state.active, list: state.list }, null, 2) + '\n');
  };
  const dirOf = (id) => path.join(root, id);
  const has = (provider, id) => id === 'main' || state.list.some((a) => a.id === id && a.provider === provider);
  function envFor(provider, id) {
    const k = KINDS[provider];
    return k?.env && id && id !== 'main' ? { [k.env]: dirOf(id) } : {};
  }
  // what every CLI the office starts gets: the active account of each provider
  const env = () => Object.assign({}, ...Object.keys(KINDS).map((p) => envFor(p, state.active[p])));
  function homeOf(provider, id = state.active[provider]) {
    if (id !== 'main') return dirOf(id);
    if (provider === 'claude') return process.env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), '.claude');
    if (provider === 'codex') return process.env.CODEX_HOME || path.join(os.homedir(), '.codex');
    return path.join(os.homedir(), '.gemini');
  }

  // run a short CLI command for one account, hidden, and collect its output
  function run(provider, id, args, ms = 20000) {
    return new Promise((res) => {
      let out = '', done = false, child;
      const end = (code) => { if (done) return; done = true; clearTimeout(t); res({ code, out }); };
      const t = setTimeout(() => { if (child) kill(child); end(-1); }, ms);
      Promise.resolve(launch(provider, args, { ...env(), ...envFor(provider, id) })).then((c) => {
        child = c;
        c.stdout?.on('data', (d) => { out += d; });
        c.stderr?.on('data', (d) => { out += d; });
        c.stdin?.end();
        c.on('error', () => end(-1));
        c.on('close', (code) => end(code));
      }, () => end(-2));
    });
  }

  async function check(provider, id) {
    let s = { loggedIn: false };
    try {
      if (provider === 'claude') {
        const r = await run('claude', id, ['auth', 'status', '--json']);
        if (r.code === -2) s = { loggedIn: false, missing: true, error: 'ยังไม่ได้ติดตั้ง Claude Code' };
        else {
          const j = JSON.parse(r.out.slice(r.out.indexOf('{'), r.out.lastIndexOf('}') + 1));
          s = { loggedIn: !!j.loggedIn, email: j.email || '', plan: j.subscriptionType || j.planTier || '', method: j.authMethod || '' };
        }
      } else if (provider === 'codex') {
        const auth = readJSON(path.join(homeOf('codex', id), 'auth.json'));
        const p = auth?.tokens?.id_token ? jwtPayload(auth.tokens.id_token) : null;
        if (p) s = { loggedIn: true, email: p.email || '', plan: p['https://api.openai.com/auth']?.chatgpt_plan_type || '', method: 'ChatGPT' };
        else if (auth?.OPENAI_API_KEY) s = { loggedIn: true, method: 'API key' };
        else {
          // credentials kept in the OS keyring leave no file: ask the CLI
          const r = await run('codex', id, ['login', 'status']);
          s = r.code === -2 ? { loggedIn: false, missing: true, error: 'ยังไม่ได้ติดตั้ง Codex CLI' } : { loggedIn: r.code === 0 && /logged in/i.test(r.out) && !/not logged in/i.test(r.out) };
        }
      } else if (provider === 'gemini') {
        const home = homeOf('gemini');
        const acc = readJSON(path.join(home, 'google_accounts.json'));
        const oauth = fs.existsSync(path.join(home, 'oauth_creds.json'));
        const key = process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY, vertex = process.env.GOOGLE_GENAI_USE_VERTEXAI === 'true';
        s = { loggedIn: oauth || !!key || vertex, email: oauth ? acc?.active || '' : '', method: oauth ? 'Google' : key ? 'API key' : vertex ? 'Vertex AI' : '' };
        if (!s.loggedIn && !(await resolve('gemini').then(() => true, () => false))) Object.assign(s, { missing: true, error: 'ยังไม่ได้ติดตั้ง Gemini CLI' });
      }
    } catch (e) { s = { loggedIn: false, error: 'อ่านสถานะไม่ได้' }; }
    s.checkedAt = Date.now();
    status.set(provider + ':' + id, s);
    return s;
  }
  async function refresh(provider) {
    const list = provider ? [provider] : Object.keys(KINDS);
    await Promise.all(list.flatMap((p) => ['main', ...state.list.filter((a) => a.provider === p).map((a) => a.id)].map((id) => check(p, id))));
    onChange();
  }

  function pub() {
    const out = {};
    for (const [p, k] of Object.entries(KINDS)) {
      out[p] = {
        multi: k.multi, active: state.active[p], pending: pending.get(p)?.id || null,
        accounts: [{ id: 'main', name: '', main: true }, ...state.list.filter((a) => a.provider === p)]
          .map((a) => ({ ...a, ...(status.get(p + ':' + a.id) || {}) })),
      };
    }
    return out;
  }

  // a console window runs the CLI's own login, so its prompts and the browser hand-off work as in a terminal
  async function signIn(provider, id) {
    const k = KINDS[provider];
    if (!k || !has(provider, id)) throw new Error('ไม่พบบัญชีนี้');
    if (id !== 'main') fs.mkdirSync(dirOf(id), { recursive: true });
    const extra = envFor(provider, id);
    if (process.platform === 'win32') {
      const full = await resolve(provider);
      const script = path.join(root, `signin-${provider}-${id}.cmd`);
      if (/["%!\r\n]/.test(full + script + Object.values(extra).join(''))) throw new Error('ที่อยู่ไฟล์มีอักขระที่ใช้ไม่ได้');
      fs.mkdirSync(root, { recursive: true });
      const title = { claude: 'Claude Code', codex: 'ChatGPT (Codex)', gemini: 'Gemini CLI' }[provider];
      fs.writeFileSync(script, ['@echo off', 'chcp 65001 >nul', `title Sign in - ${title}`,
        ...Object.entries(extra).map(([n, v]) => `set "${n}=${v}"`),
        `call "${full}" ${k.login.join(' ')}`.trim(), 'echo.', 'echo Done. You can close this window.', 'pause >nul', ''].join('\r\n'));
      spawn(process.env.ComSpec || 'cmd.exe', ['/d', '/s', '/c', `"start "Sign in" "${script}""`], { windowsVerbatimArguments: true, detached: true, stdio: 'ignore' }).unref();
    } else {
      if (!k.login.length) throw new Error('เปิด terminal แล้วรัน gemini เพื่อ Sign in');
      const c = await launch(provider, k.login, { ...env(), ...extra });
      c.stdin?.end();
      c.unref?.();
    }
    watch(provider, id);
  }
  function watch(provider, id) {
    const old = pending.get(provider);
    if (old) clearTimeout(old.timer);
    const p = { id, until: Date.now() + SIGNIN_WAIT, timer: null };
    pending.set(provider, p);
    const before = status.get(provider + ':' + id)?.email;
    const tick = async () => {
      if (pending.get(provider) !== p) return;
      const s = await check(provider, id);
      if ((s.loggedIn && s.email !== before) || (s.loggedIn && !before) || Date.now() > p.until) { pending.delete(provider); onChange(); return; }
      p.timer = setTimeout(tick, POLL_MS);
    };
    p.timer = setTimeout(tick, POLL_MS);
    onChange();
  }
  function cancel(provider) {
    const p = pending.get(provider);
    if (p) { clearTimeout(p.timer); pending.delete(provider); onChange(); }
  }
  async function signOut(provider, id) {
    const k = KINDS[provider];
    if (!k || !has(provider, id)) throw new Error('ไม่พบบัญชีนี้');
    if (!k.logout) throw new Error('Gemini CLI ออกจากระบบได้จากในโปรแกรม gemini (คำสั่ง /auth)');
    await run(provider, id, k.logout);
    await check(provider, id);
    onChange();
  }
  function add(provider, name) {
    if (!KINDS[provider]?.multi) throw new Error('ผู้ให้บริการนี้มีได้บัญชีเดียว');
    const a = { id: 'a' + Math.random().toString(36).slice(2, 10).padEnd(8, '0'), provider, name: String(name || '').trim().slice(0, NAME_MAX) };
    state.list.push(a);
    fs.mkdirSync(dirOf(a.id), { recursive: true });
    save();
    status.set(provider + ':' + a.id, { loggedIn: false, checkedAt: Date.now() });
    onChange();
    return a;
  }
  function rename(id, name) {
    const a = state.list.find((x) => x.id === id);
    if (!a) throw new Error('ไม่พบบัญชีนี้');
    a.name = String(name || '').trim().slice(0, NAME_MAX);
    save();
    onChange();
  }
  // removing an account deletes its folder: the CLI's sign-in for it is gone with it
  function remove(id) {
    const a = state.list.find((x) => x.id === id);
    if (!a) throw new Error('ไม่พบบัญชีนี้');
    if (state.active[a.provider] === id) throw new Error('สลับไปใช้บัญชีอื่นก่อนลบบัญชีนี้');
    state.list = state.list.filter((x) => x !== a);
    save();
    status.delete(a.provider + ':' + id);
    fs.rmSync(dirOf(id), { recursive: true, force: true });
    for (const f of fs.existsSync(root) ? fs.readdirSync(root) : []) if (f.startsWith(`signin-${a.provider}-${id}.`)) fs.rmSync(path.join(root, f), { force: true });
    onChange();
  }
  function use(provider, id) {
    if (!KINDS[provider]?.multi || !has(provider, id)) throw new Error('ไม่พบบัญชีนี้');
    const changed = state.active[provider] !== id;
    state.active[provider] = id;
    save();
    onChange();
    return changed;
  }

  return { env, homeOf, pub, refresh, check, signIn, cancel, signOut, add, rename, remove, use, active: (p) => state.active[p], kinds: KINDS };
}

module.exports = { createAccounts, jwtPayload };
