'use strict';
/* Project servers: each project can have a command that runs its own app (npm run dev, go run ., dotnet run …).
 * One process per project, any number at once. Output goes to data/servers/<id>.log (a file, not a pipe), so a server
 * keeps running and keeps logging when Deskside Office restarts itself; the new process picks it up again from
 * data/servers.json. Quitting the app stops them all. */
const fs = require('fs');
const path = require('path');
const net = require('net');
const { spawn, spawnSync, execFile } = require('child_process');
const { StringDecoder } = require('string_decoder');

const IS_WIN = process.platform === 'win32';
const TAIL = 8000;
const HOST_JS = path.join(__dirname, 'srv-host.js');
const ANSI = /\x1b\[[0-9;?]*[ -/]*[@-~]|\x1b\][^\x07]*\x07/g;
// "Local: http://localhost:5173/", "listening on 0.0.0.0:8080", "Now listening on: http://localhost:5000", "port 3000"
const URL_PORT = /(?:localhost|127\.0\.0\.1|0\.0\.0\.0|\[::1?\]|\*):(\d{2,5})\b/;
const WORD_PORT = /\bport[:\s=]+(\d{2,5})\b/i;

function alive(pid) {
  if (!pid) return false;
  try { process.kill(pid, 0); return true; } catch (e) { return e.code === 'EPERM'; }
}
function killPid(pid, hard) {
  if (!pid) return;
  if (IS_WIN) { try { spawnSync('taskkill', ['/pid', String(pid), '/T', '/F'], { windowsHide: true, timeout: 8000 }); } catch { /* gone */ } return; }
  // started detached: the shell leads its own process group, so the dev server under it goes too
  try { process.kill(-pid, hard ? 'SIGKILL' : 'SIGTERM'); } catch { try { process.kill(pid, hard ? 'SIGKILL' : 'SIGTERM'); } catch { /* gone */ } }
}
// something answers on the port (either 127.0.0.1 or ::1: Vite and .NET often take only one of them)
function portBusy(port, timeout = 500) {
  const one = (host) => new Promise((resolve) => {
    const s = net.connect({ host, port });
    const done = (v) => { s.destroy(); resolve(v); };
    s.setTimeout(timeout, () => done(false));
    s.once('connect', () => done(true));
    s.once('error', () => done(false));
  });
  return Promise.all([one('127.0.0.1'), one('::1')]).then((r) => r[0] || r[1]);
}
// best effort: the program listening on a port ("node.exe (pid 1234)")
// Windows: the full command line of a pid (to tell whether the program on the port is this same app, started from somewhere else)
function cmdLineOf(pid) {
  return new Promise((resolve) => {
    if (!IS_WIN || !pid) return resolve('');
    execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', `(Get-CimInstance Win32_Process -Filter 'ProcessId=${Number(pid)}').CommandLine`], { windowsHide: true, timeout: 8000 }, (e, out) => resolve(String(out || '').trim()));
  });
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
// KEY=VALUE lines of a .env file (export, quotes, \n in double quotes, # comments)
function parseEnv(text) {
  const out = {};
  const re = /^\s*(?:export\s+)?([\w.-]+)\s*=\s*('(?:[^'\\]|\\.)*'|"(?:[^"\\]|\\.)*"|`[^`]*`|[^\r\n]*)/gm;
  for (const m of String(text).matchAll(re)) {
    let v = m[2].trim();
    const q = v[0];
    if ((q === '"' || q === "'" || q === '`') && v.endsWith(q) && v.length > 1) {
      v = v.slice(1, -1);
      if (q === '"') v = v.replace(/\\n/g, '\n').replace(/\\r/g, '\r').replace(/\\(["\\])/g, '$1');
    } else v = v.replace(/\s+#.*$/, '').trim();
    out[m[1]] = v;
  }
  return out;
}
// every pid listening on the port (IPv4 and IPv6 can be two different programs)
function portPids(port) {
  return new Promise((resolve) => {
    if (IS_WIN) {
      execFile('netstat', ['-ano', '-p', 'TCP'], { windowsHide: true, timeout: 5000 }, (e, out) => {
        const pids = new Set();
        execFile('netstat', ['-ano', '-p', 'TCPv6'], { windowsHide: true, timeout: 5000 }, (e2, out6) => {
          for (const line of `${out || ''}\n${out6 || ''}`.split(/\r?\n/)) {
            const m = /^\s*TCP\s+\S+:(\d+)\s+\S+\s+LISTENING\s+(\d+)/i.exec(line);
            if (m && Number(m[1]) === port) pids.add(Number(m[2]));
          }
          resolve([...pids]);
        });
      });
    } else {
      execFile('lsof', ['-t', '-nP', `-iTCP:${port}`, '-sTCP:LISTEN'], { timeout: 5000 }, (e, out) => resolve(String(out || '').split(/\s+/).map(Number).filter(Boolean)));
    }
  });
}
function portOwner(port) {
  return new Promise((resolve) => {
    if (IS_WIN) {
      execFile('netstat', ['-ano'], { windowsHide: true, timeout: 5000 }, (e, out) => {
        let pid = 0;
        for (const line of String(out || '').split(/\r?\n/)) {
          const m = /^\s*TCP\s+\S+:(\d+)\s+\S+\s+LISTENING\s+(\d+)/i.exec(line);
          if (m && Number(m[1]) === port) { pid = Number(m[2]); break; }
        }
        if (!pid) return resolve('');
        execFile('tasklist', ['/FI', `PID eq ${pid}`, '/FO', 'CSV', '/NH'], { windowsHide: true, timeout: 5000 }, (e2, o2) => {
          const m = /^"([^"]+)"/.exec(String(o2 || '').trim());
          resolve(m ? `${m[1]} (pid ${pid})` : `pid ${pid}`);
        });
      });
    } else {
      execFile('lsof', ['-nP', `-iTCP:${port}`, '-sTCP:LISTEN', '-Fpc'], { timeout: 5000 }, (e, out) => {
        const s = String(out || '');
        const c = /^c(.+)$/m.exec(s), p = /^p(\d+)$/m.exec(s);
        resolve(c ? `${c[1]}${p ? ` (pid ${p[1]})` : ''}` : '');
      });
    }
  });
}

/* ---------- a good first guess at the run command, from the files in the folder ---------- */
const exists = (dir, f) => { try { return fs.existsSync(path.join(dir, f)); } catch { return false; } };
const readText = (p, max = 200000) => { try { return fs.readFileSync(p, 'utf8').slice(0, max); } catch { return ''; } };
function findFiles(dir, re, depth = 2, out = []) {
  let list = [];
  try { list = fs.readdirSync(dir, { withFileTypes: true }); } catch { return out; }
  for (const d of list) {
    if (out.length >= 20) break;
    if (d.isFile() && re.test(d.name)) out.push(path.join(dir, d.name));
    else if (d.isDirectory() && depth > 0 && !/^(\.|node_modules$|bin$|obj$|dist$|build$|target$|vendor$)/.test(d.name)) findFiles(path.join(dir, d.name), re, depth - 1, out);
  }
  return out;
}
// the port the app already sets for itself: keep it, the frontend's config points at it (PORT=3333 in the api's .env)
function ownPort(dir) {
  for (const f of ['.env', '.env.local', '.env.development', '.env.dev']) {
    const m = /^\s*(?:PORT|NUXT_PORT|APP_PORT|SERVER_PORT|HTTP_PORT)\s*=\s*["']?(\d{2,5})\b/m.exec(readText(path.join(dir, f), 40000));
    if (m) return { port: Number(m[1]), from: f };
  }
  return null;
}
function suggest(dir, taken = new Set()) {
  if (!dir || !fs.existsSync(dir)) return null;
  const pick = (base) => { let p = base; while (taken.has(p)) p++; return p; };
  const own = ownPort(dir);
  const r = (kind, command, base, note = '') => {
    // an app that reads PORT and has its own port in .env: use that one (never moved, even when another project has it)
    if (own && base && !/\{port\}/.test(command)) return { kind, command, port: own.port, note: `พอร์ตจาก ${own.from}`, fixed: true };
    return { kind, command, port: base ? pick(base) : 0, note };
  };
  if (exists(dir, 'package.json')) {
    let pkg = {};
    try { pkg = JSON.parse(readText(path.join(dir, 'package.json'))); } catch { /* broken json */ }
    const scripts = pkg.scripts || {};
    const pm = exists(dir, 'pnpm-lock.yaml') ? 'pnpm' : exists(dir, 'yarn.lock') ? 'yarn' : exists(dir, 'bun.lockb') || exists(dir, 'bun.lock') ? 'bun' : 'npm';
    const name = ['dev', 'start:dev', 'serve', 'start'].find((s) => scripts[s]);
    const run = (s) => (pm === 'npm' ? `npm run ${s}` : pm === 'yarn' ? `yarn ${s}` : `${pm} run ${s}`);
    const pass = (args) => (pm === 'npm' ? ` -- ${args}` : ` ${args}`);
    if (name) {
      const body = String(scripts[name]);
      if (/\bvite\b/.test(body)) return r('Vite', run(name) + pass('--port {port} --strictPort'), 5173);
      if (/\bng\s+serve\b/.test(body)) return r('Angular', run(name) + pass('--port {port}'), 4200);
      if (/\bnext\b/.test(body)) return r('Next.js', run(name), 3000);
      if (/\bnest\b/.test(body)) return r('NestJS', run(name), 3000, 'ส่งพอร์ตผ่าน PORT: main.ts ต้องใช้ process.env.PORT');
      if (/\breact-scripts\b/.test(body)) return r('React', run(name), 3000);
      if (/\bnuxt\b/.test(body)) return r('Nuxt', run(name), 3000);
      return r('Node', run(name), 3000, 'ส่งพอร์ตผ่าน PORT: โค้ดต้องอ่าน process.env.PORT');
    }
    if (pkg.main || exists(dir, 'index.js') || exists(dir, 'server.js')) return r('Node', `node ${pkg.main || (exists(dir, 'server.js') ? 'server.js' : 'index.js')}`, 3000, 'ส่งพอร์ตผ่าน PORT: โค้ดต้องอ่าน process.env.PORT');
  }
  if (exists(dir, 'go.mod')) {
    const cmd = exists(dir, '.air.toml') ? 'air' : exists(dir, 'main.go') ? 'go run .' : (() => { const m = findFiles(path.join(dir, 'cmd'), /^main\.go$/, 1)[0]; return m ? `go run ./${path.relative(dir, path.dirname(m)).replace(/\\/g, '/')}` : 'go run .'; })();
    const main = readText(path.join(dir, 'main.go'), 60000);
    const hard = !/Getenv\(\s*"[A-Z_]*PORT/.test(main) && /"(?:[\w.]*):(\d{2,5})"/.exec(main);
    if (hard) return { kind: 'Go', command: cmd, port: Number(hard[1]), note: 'พอร์ตเขียนไว้ในโค้ด (main.go) เปลี่ยนจากที่นี่ไม่ได้', fixed: true };
    return r('Go', cmd, 8080, 'ส่งพอร์ตผ่าน PORT: โค้ดต้องอ่าน os.Getenv("PORT")');
  }
  const web = (f) => /Microsoft\.NET\.Sdk\.Web/.test(readText(f, 4000));
  const csproj = findFiles(dir, /\.csproj$/i, 0);
  if (csproj.length) return r('.NET', 'dotnet run --urls http://localhost:{port}', 5000);
  if (findFiles(dir, /\.sln$/i, 0).length || findFiles(dir, /\.csproj$/i, 2).length) {
    const all = findFiles(dir, /\.csproj$/i, 2);
    const main = all.find(web) || all[0];
    if (main) return r('.NET', `dotnet run --project "${path.relative(dir, main)}" --urls http://localhost:{port}`, 5000);
  }
  if (exists(dir, 'manage.py')) return r('Django', 'python manage.py runserver {port}', 8000);
  for (const f of ['main.py', 'app.py', 'app/main.py', 'src/main.py']) {
    const t = readText(path.join(dir, f), 20000);
    const mod = f.replace(/\.py$/, '').replace(/\//g, '.');
    if (/FastAPI\s*\(/.test(t)) return r('FastAPI', `uvicorn ${mod}:app --reload --port {port}`, 8000);
    if (/Flask\s*\(/.test(t)) return r('Flask', `flask --app ${mod} run --port {port}`, 5000);
  }
  if (exists(dir, 'pom.xml')) return r('Spring (Maven)', `${exists(dir, 'mvnw') ? (IS_WIN ? 'mvnw' : './mvnw') : 'mvn'} spring-boot:run -Dspring-boot.run.arguments=--server.port={port}`, 8080);
  if (exists(dir, 'build.gradle') || exists(dir, 'build.gradle.kts')) return r('Spring (Gradle)', `${exists(dir, 'gradlew') ? (IS_WIN ? 'gradlew' : './gradlew') : 'gradle'} bootRun --args=--server.port={port}`, 8080);
  if (exists(dir, 'Cargo.toml')) return r('Rust', 'cargo run', 8080, 'ส่งพอร์ตผ่าน PORT: โค้ดต้องอ่าน env PORT');
  if (exists(dir, 'artisan')) return r('Laravel', 'php artisan serve --port={port}', 8000);
  if (exists(dir, 'Gemfile') && exists(dir, 'bin/rails')) return r('Rails', `${IS_WIN ? 'ruby bin/rails' : 'bin/rails'} server -p {port}`, 3000);
  if (exists(dir, 'index.html')) return r('เว็บไฟล์เปล่า', 'npx -y serve -l {port}', 3000);
  return null;
}
/* A project folder often holds several apps (shop-api + shop-web + a Go service): one service per
   sub-folder that looks like an app; only when none does, the folder itself. Ports never repeat within the list. */
function suggestAll(dir, taken = new Set()) {
  if (!dir || !fs.existsSync(dir)) return [];
  const used = new Set(taken), out = [];
  const add = (sub, g) => {
    if (!g) return;
    if (g.port && !g.fixed) { let p = g.port; while (used.has(p)) p++; g.port = p; }
    if (g.port) used.add(g.port);
    out.push({ name: sub || path.basename(dir), dir: sub, ...g });
  };
  let subs = [];
  try { subs = fs.readdirSync(dir, { withFileTypes: true }).filter((d) => d.isDirectory() && !/^(\.|node_modules$|dist$|build$|out$|bin$|obj$|target$|vendor$|coverage$|docs?$|test|tmp|temp)/i.test(d.name)).map((d) => d.name).sort(); } catch { /* unreadable */ }
  // apps with their own fixed port first, so the others step around them
  const found = subs.map((s) => [s, suggest(path.join(dir, s), new Set())]).filter(([, g]) => g && g.kind !== 'เว็บไฟล์เปล่า');
  for (const [s, g] of found) if (g.fixed) { used.add(g.port); }
  for (const [s] of found) add(s, suggest(path.join(dir, s), used));
  if (!out.length) add('', suggest(dir, used));
  return out.slice(0, 8);
}

/* ---------- the manager ---------- */
function createServers({ dataDir, env, onChange, reserved = [] }) {
  const LOG_DIR = path.join(dataDir, 'servers');
  const STATE = path.join(dataDir, 'servers.json');
  const all = new Map();   // projectId → server
  let timer = null;

  const pub = (s) => ({ id: s.id, status: s.status, pid: s.pid || 0, port: s.port || 0, url: s.port ? `http://localhost:${s.port}` : '', command: s.command || '', envFile: s.envFile || '',
    startedAt: s.startedAt || 0, endedAt: s.endedAt || 0, code: s.code ?? null, error: s.error || '', adopted: !!s.adopted, tail: s.tail || '' });
  const save = () => {
    const keep = {};
    for (const s of all.values()) if (s.pid && (s.status === 'running' || s.status === 'starting')) keep[s.id] = { pid: s.pid, port: s.port, portSet: s.portSet, command: s.command, envFile: s.envFile || '', startedAt: s.startedAt };
    try { fs.mkdirSync(dataDir, { recursive: true }); fs.writeFileSync(STATE, JSON.stringify(keep)); } catch { /* read-only disk */ }
  };
  let pushT = new Map();
  const push = (s, now) => {
    if (now) { clearTimeout(pushT.get(s.id)); pushT.delete(s.id); onChange(pub(s)); return; }
    if (pushT.has(s.id)) return;
    pushT.set(s.id, setTimeout(() => { pushT.delete(s.id); onChange(pub(s)); }, 500));
  };
  const set = (s, patch) => { Object.assign(s, patch); push(s, true); save(); };
  const logPath = (id) => path.join(LOG_DIR, id.replace(/[^\w.-]/g, '_') + '.log');

  // read what the server wrote since last time
  function readLog(s) {
    let fd;
    try {
      fd = fs.openSync(logPath(s.id), 'r');
      const size = fs.fstatSync(fd).size;
      if (size < s.offset) s.offset = 0;
      if (size === s.offset) return;
      const want = Math.min(size - s.offset, 256 * 1024);
      if (size - s.offset > want) s.offset = size - want;   // a burst bigger than we keep: only its end matters
      const buf = Buffer.alloc(want);
      fs.readSync(fd, buf, 0, want, s.offset);
      s.offset += want;
      const text = s.dec.write(buf).replace(ANSI, '').replace(/\r(?!\n)/g, '\n');
      s.tail = (s.tail + text).slice(-TAIL);
      if (!s.portSet && !s.port) {
        const m = URL_PORT.exec(text) || WORD_PORT.exec(text);
        if (m && Number(m[1]) > 0 && Number(m[1]) < 65536 && !reserved.includes(Number(m[1]))) s.port = Number(m[1]);
      }
      push(s);
    } catch { /* not there yet */ } finally { if (fd !== undefined) try { fs.closeSync(fd); } catch { /* closed */ } }
  }
  async function tick() {
    for (const s of all.values()) {
      if (s.status !== 'starting' && s.status !== 'running' && s.status !== 'stopping') continue;
      readLog(s);
      if (s.adopted && !alive(s.pid)) { exited(s, null); continue; }
      if (s.status === 'starting') {
        if (s.port && await portBusy(s.port, 300)) set(s, { status: 'running' });
        else if (!s.port && Date.now() - s.startedAt > 8000) set(s, { status: 'running' });   // no port to watch: alive is all we can tell
      }
    }
    if (![...all.values()].some((s) => ['starting', 'running', 'stopping'].includes(s.status))) { clearInterval(timer); timer = null; }
  }
  const watch = () => { if (!timer) { timer = setInterval(() => tick().catch(() => {}), 1000); timer.unref(); } };

  function exited(s, code) {
    if (!['starting', 'running', 'stopping'].includes(s.status)) return;
    readLog(s);
    const asked = s.status === 'stopping';
    const status = asked || code === 0 ? 'stopped' : 'crashed';
    let error = '';
    if (status === 'crashed') {
      const t = s.tail;
      if (/EADDRINUSE|address already in use|Only one usage of each socket address|Failed to bind to address|Port \d+ is (already )?in use/i.test(t)) error = 'พอร์ตถูกใช้อยู่แล้ว';
      else if (/is not recognized as an internal or external command|command not found|: not found|ENOENT/i.test(t)) error = 'หาโปรแกรมที่ใช้รันไม่เจอ (ยังไม่ได้ติดตั้ง หรือไม่อยู่ใน PATH)';
      else if (code != null) error = `ปิดตัวเองด้วยรหัส ${code}`;
      else error = 'process หายไป';
    }
    s.child = null;
    set(s, { status, code, endedAt: Date.now(), pid: 0, error, adopted: false });
  }

  async function start(p, dir) {
    const cmd0 = String(p.runCommand || '').trim();
    if (!cmd0) throw new Error(`ยังไม่ได้ตั้งคำสั่งรันของ ${p.name}`);
    if (!dir || !fs.existsSync(dir)) throw new Error(`ไม่พบโฟลเดอร์ ${dir}`);
    const cur = all.get(p.id);
    if (cur && ['starting', 'running', 'stopping'].includes(cur.status)) throw new Error(`${p.name} รันอยู่แล้ว`);
    const port = Number(p.runPort) || 0;
    let freed = '';
    if (/\{port\}/.test(cmd0) && !port) throw new Error('คำสั่งมี {port} แต่ยังไม่ได้ใส่พอร์ต');
    if (port) {
      if (reserved.includes(port)) throw new Error(`พอร์ต ${port} เป็นของ Deskside Office เอง เลือกพอร์ตอื่น`);
      // the port held by another server of this button: stop that one first
      const mine = [...all.values()].find((o) => o.id !== p.id && o.port === port && ['starting', 'running', 'stopping'].includes(o.status));
      if (mine) {
        if (mine.status !== 'stopping') stop(mine.id);
        for (let i = 0; i < 40 && all.get(mine.id).status === 'stopping'; i++) await sleep(250);
      }
      // the user asked: Start always frees the port (a dev server left over from a crash, a terminal, an agent's test run)
      if (await portBusy(port)) {
        const who = await portOwner(port);
        const pids = (await portPids(port)).filter((x) => x > 4 && x !== process.pid && x !== process.ppid);
        pids.forEach((x) => killPid(x, true));
        let free = false;
        for (let i = 0; i < 24 && !(free = !(await portBusy(port, 300))); i++) await sleep(250);
        if (!free) throw new Error(`ปิดโปรแกรมที่ใช้พอร์ต ${port} ไม่ได้${who ? `: ${who}` : ''} (อาจต้องปิดเองหรือใช้สิทธิ์ admin) หรือเปลี่ยนพอร์ต`);
        freed = `ปิดโปรแกรมที่ค้างพอร์ต ${port} ก่อนเริ่มแล้ว${who ? `: ${who}` : ''}`;
      }
    }
    const command = cmd0.replace(/\{port\}/g, String(port));
    // the env file picked on the card (.env.uat …): its values go in as real env vars, which dotenv / @nestjs/config / Nuxt / Vite
    // keep over the app's own .env; the card's port still wins so the port check above stays true
    const envFile = /^\.env\.[\w.-]+$/.test(p.envFile || '') ? p.envFile : '';
    let fileVars = {};
    if (envFile) {
      const f = path.join(dir, envFile);
      if (!fs.existsSync(f)) throw new Error(`ไม่พบไฟล์ ${envFile} ใน ${dir} เลือก env ใหม่บนการ์ด`);
      fileVars = parseEnv(readText(f, 1e6));
    }
    fs.mkdirSync(LOG_DIR, { recursive: true });
    const head = `${freed ? `# ${freed}\n` : ''}${envFile ? `# env: ${envFile} (${Object.keys(fileVars).length} ค่า)\n` : ''}> ${command}\n  (${dir}${port ? ` · PORT=${port}` : ''})\n\n`;
    fs.writeFileSync(logPath(p.id), head);
    const e = { ...env({ FORCE_COLOR: '0', NO_COLOR: '1', BROWSER: 'none' }), ...fileVars };
    if (port) e.PORT = String(port);
    // through srv-host.js, detached: outside Node's kill-on-close job on Windows, so it lives through a self-restart
    const child = spawn(process.execPath, [HOST_JS, logPath(p.id), command], { cwd: dir, windowsHide: true, detached: true, env: e, stdio: 'ignore' });
    const s = { id: p.id, name: p.name, status: 'starting', pid: child.pid, port, portSet: !!port, command, envFile, startedAt: Date.now(), endedAt: 0, code: null, error: '',
      tail: '', offset: 0, dec: new StringDecoder('utf8'), child, adopted: false };
    all.set(p.id, s);
    child.on('error', (err) => { try { fs.appendFileSync(logPath(p.id), `\n${err.message}\n`); } catch { /* */ } });
    child.on('exit', (code) => { if (all.get(p.id) === s && s.child === child) exited(s, code); });
    push(s, true); save(); watch();
    return { ...pub(s), freed };
  }
  function stop(id) {
    const s = all.get(id);
    if (!s || !['starting', 'running'].includes(s.status)) return;
    const pid = s.pid;
    set(s, { status: 'stopping' });
    killPid(pid, false);
    if (!IS_WIN) setTimeout(() => { if (alive(pid)) killPid(pid, true); }, 5000).unref();
    // adopted servers have no exit event; taskkill /F is final on Windows
    if (s.adopted) setTimeout(() => { if (!alive(pid)) exited(s, null); }, 800).unref();
    watch();
  }
  async function restart(p, dir) {
    const s = all.get(p.id);
    if (s && ['starting', 'running'].includes(s.status)) {
      stop(p.id);
      for (let i = 0; i < 40 && all.get(p.id).status === 'stopping'; i++) await new Promise((r) => setTimeout(r, 250));
    }
    return start(p, dir);
  }
  // after Deskside Office restarted itself: the servers it started are still running
  function adopt(projects) {
    let saved = {};
    try { saved = JSON.parse(fs.readFileSync(STATE, 'utf8')); } catch { return; }
    for (const [id, v] of Object.entries(saved)) {
      const p = projects.find((x) => x.id === id);
      if (!p || !alive(v.pid)) continue;
      let offset = 0;
      try { offset = Math.max(0, fs.statSync(logPath(id)).size - TAIL); } catch { /* none */ }
      all.set(id, { id, name: p.name, status: 'starting', pid: v.pid, port: v.port || 0, portSet: !!v.portSet, command: v.command, envFile: v.envFile || '', startedAt: v.startedAt || Date.now(), endedAt: 0,
        code: null, error: '', tail: '', offset, dec: new StringDecoder('utf8'), child: null, adopted: true });
    }
    save();
    if (all.size) watch();
  }
  function stopAll() {
    for (const s of all.values()) if (s.pid && ['starting', 'running', 'stopping'].includes(s.status)) killPid(s.pid, true);
    all.clear();
    save();
  }
  const list = () => [...all.values()].map(pub);
  const rename = (p) => { const s = all.get(p.id); if (s) s.name = p.name; };
  const remove = (id) => { stop(id); };
  const ports = () => new Set([...all.values()].filter((s) => s.port && ['starting', 'running'].includes(s.status)).map((s) => s.port));
  return { start, stop, restart, adopt, stopAll, list, rename, remove, ports };
}

module.exports = { createServers, suggest, suggestAll, portBusy, portOwner };
