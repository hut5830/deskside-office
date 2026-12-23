// Source control for the system hub: which files are changed or staged in the project's git repo(s), and staging them.
// VS Code's Source Control view watches the same index, so a file staged here moves to "Staged Changes" there too.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');
const { textHash } = require('./changes');

const SKIP = new Set(['node_modules', 'dist', 'build', 'bin', 'obj', 'vendor', 'coverage']);
const MAX_FILES = 400;

function git(cwd, args, input) {
  return new Promise((resolve) => {
    const out = [], err = [];
    let size = 0, child;
    try { child = spawn('git', ['-c', 'core.quotepath=off', ...args], { cwd, windowsHide: true }); } catch (e) { resolve({ code: -1, out: '', err: e.message }); return; }
    child.stdin.on('error', () => {});
    if (input == null) child.stdin.end(); else child.stdin.end(input);
    child.stdout.on('data', (d) => { out.push(d); size += d.length; if (size > 8e6) child.kill(); });
    child.stderr.on('data', (d) => err.push(d));
    child.on('error', (e) => resolve({ code: -1, out: '', err: e.code === 'ENOENT' ? 'ไม่พบคำสั่ง git ในเครื่อง' : e.message }));
    child.on('close', (code) => resolve({ code, out: Buffer.concat(out).toString('utf8'), err: Buffer.concat(err).toString('utf8') }));
  });
}
const slash = (p) => p.split(path.sep).join('/');
const inside = (root, abs) => { const r = path.relative(root, abs); return !!r && !r.startsWith('..') && !path.isAbsolute(r); };
const firstLine = (s) => String(s || '').trim().split('\n')[0].slice(0, 300);

// the repo the project is in, or (a folder holding an api and a web repo side by side) the repos a couple of levels down
const repoCache = new Map();
async function repos(root) {
  const hit = repoCache.get(root);
  if (hit && Date.now() - hit.at < 60000) return hit.list;
  const top = await git(root, ['rev-parse', '--show-toplevel']);
  const list = [];
  // repos inside the project too, also when the project folder is itself a repo (e.g. an outer repo holding the api and web repos)
  const walk = (dir, depth) => {
    let items;
    try { items = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
    if (depth && items.some((d) => d.name === '.git')) { list.push(dir); return; }
    if (depth >= 2) return;
    for (const d of items) if (d.isDirectory() && !d.name.startsWith('.') && !SKIP.has(d.name)) walk(path.join(dir, d.name), depth + 1);
  };
  walk(root, 0);
  list.splice(11);
  // the repo around the project last: usually little in it besides the nested repos
  if (top.code === 0 && top.out.trim()) list.push(path.resolve(top.out.trim()));
  repoCache.set(root, { at: Date.now(), list });
  return list;
}

// git status --porcelain=v1 -z: "XY path", a rename/copy is followed by its old name; X = staged, Y = not staged yet
function parse(out) {
  const parts = out.split('\0');
  let branch = '';
  const files = [];
  for (let i = 0; i < parts.length; i++) {
    const e = parts[i];
    if (!e) continue;
    if (e.startsWith('## ')) { branch = e.slice(3).replace(/^No commits yet on /, '').split('...')[0]; continue; }
    files.push({ x: e[0], y: e[1], p: e.slice(3) });
    if (e[0] === 'R' || e[0] === 'C') i++;
  }
  return { branch, files };
}
const conflict = (x, y) => x === 'U' || y === 'U' || (x === 'A' && y === 'A') || (x === 'D' && y === 'D');

// per repo: staged and not-staged files, paths relative to the project like the rest of the hub
async function gitStatus(root) {
  const out = [], list = await repos(root);
  for (const top of list) {
    // a repo nested in this one shows up here as an untracked folder: it has its own section instead
    const nested = new Set(list.filter((t) => inside(top, t)).map((t) => slash(path.relative(top, t))));
    const scope = path.relative(top, root);
    const r = await git(top, ['status', '--porcelain=v1', '-z', '-b', '--untracked-files=all', '--', scope && !scope.startsWith('..') ? slash(scope) : '.']);
    const base = { root: slash(path.relative(root, top)), name: path.basename(top) };
    if (r.code !== 0) { out.push({ ...base, error: firstLine(r.err) || 'อ่านสถานะ git ไม่ได้', staged: [], changes: [] }); continue; }
    const { branch, files } = parse(r.out);
    const staged = [], changes = [];
    for (const f of files) {
      if (nested.has(f.p.replace(/\/$/, ''))) continue;
      const file = slash(path.relative(root, path.join(top, f.p)));
      if (f.x === '!') continue;
      if (f.x === '?') changes.push({ file, st: 'U' });
      else if (conflict(f.x, f.y)) changes.push({ file, st: '!' });
      else {
        if (f.x !== ' ') staged.push({ file, st: f.x });
        if (f.y !== ' ') changes.push({ file, st: f.y });
      }
    }
    out.push({ ...base, branch, staged: staged.slice(0, MAX_FILES), changes: changes.slice(0, MAX_FILES), more: Math.max(0, staged.length - MAX_FILES) + Math.max(0, changes.length - MAX_FILES) });
  }
  return { repos: out };
}

// stage (git add) or unstage (git restore --staged) files of the project, each in its own repo
async function gitStage(root, files, on) {
  const list = await repos(root);
  const byRepo = new Map();
  for (const f of files) {
    const abs = path.resolve(root, String(f));
    if (!inside(root, abs)) throw new Error(`ไฟล์อยู่นอกโปรเจกต์: ${f}`);
    const top = list.filter((t) => inside(t, abs)).sort((a, b) => b.length - a.length)[0];
    if (!top) throw new Error(`ไฟล์ไม่ได้อยู่ใน git repo: ${f}`);
    if (!byRepo.has(top)) byRepo.set(top, []);
    byRepo.get(top).push(slash(path.relative(top, abs)));
  }
  for (const [top, paths] of byRepo) {
    for (let i = 0; i < paths.length; i += 80) {
      const part = paths.slice(i, i + 80);
      let r = await git(top, on ? ['add', '-A', '--', ...part] : ['restore', '--staged', '--', ...part]);
      // a repo without a first commit has nothing to restore from: take the files out of the index instead
      if (r.code !== 0 && !on) r = await git(top, ['rm', '--cached', '-r', '-q', '--', ...part]);
      if (r.code !== 0) throw new Error(firstLine(r.err) || 'git ทำงานไม่สำเร็จ');
    }
  }
}

// a file as the last commit has it (the left side of the editor's diff); null = not in git, '' = new file
async function gitBase(root, file) {
  const abs = path.resolve(root, String(file));
  if (!inside(root, abs)) throw new Error('ไฟล์อยู่นอกโปรเจกต์');
  const top = (await repos(root)).filter((t) => inside(t, abs)).sort((a, b) => b.length - a.length)[0];
  if (!top) return null;
  const r = await git(top, ['show', `HEAD:${slash(path.relative(top, abs))}`]);
  return r.code === 0 ? r.out : '';
}

// one line about a folder for the workspace rail: branch, ahead/behind, how many files are changed (null = not a repo)
async function gitBrief(dir) {
  const r = await git(dir, ['status', '--porcelain=v1', '-b']);
  if (r.code !== 0) return null;
  const lines = r.out.split('\n').filter(Boolean);
  const head = (lines.shift() || '').replace(/^## /, '');
  const ahead = /\bahead (\d+)/.exec(head), behind = /\bbehind (\d+)/.exec(head);
  return { branch: head.replace(/^No commits yet on /, '').split('...')[0].split(' ')[0], ahead: ahead ? +ahead[1] : 0, behind: behind ? +behind[1] : 0, changes: lines.length };
}

// a repo of the project by the root gitStatus gave it ('' = the project folder's own repo, '..' = the one around it)
async function repoAt(root, rel) {
  const want = path.resolve(root, String(rel || ''));
  const top = (await repos(root)).find((t) => path.relative(t, want) === '');
  if (!top) throw new Error('ไม่พบ git repo นี้ในโปรเจกต์แล้ว กด ↻ โหลดใหม่');
  return top;
}

// what is staged, for the AI to write the commit message from: the file list, the diff (clipped) and the repo's last subjects (its style)
const MAX_DIFF = 24000;
async function gitStagedDiff(root, rel) {
  const top = await repoAt(root, rel);
  const stat = await git(top, ['diff', '--cached', '--stat=120']);
  if (stat.code !== 0) throw new Error(firstLine(stat.err) || 'อ่าน diff ไม่ได้');
  if (!stat.out.trim()) throw new Error('ยังไม่มีไฟล์ที่ stage ไว้');
  const diff = await git(top, ['diff', '--cached', '--no-color', '--no-ext-diff', '-U2']);
  const log = await git(top, ['log', '-8', '--format=%s']);
  const d = diff.out.length > MAX_DIFF ? `${diff.out.slice(0, MAX_DIFF)}\n… (ตัดเหลือ ${MAX_DIFF} ตัวอักษร จากทั้งหมด ${diff.out.length})` : diff.out;
  return { stat: stat.out.trim(), diff: d, recent: log.code === 0 ? log.out.trim().split('\n').filter(Boolean) : [] };
}

// git commit of what is staged in that repo; the message goes in on stdin (-F -) so any length and line breaks pass as they are
async function gitCommit(root, rel, message) {
  const top = await repoAt(root, rel);
  const r = await git(top, ['commit', '-F', '-'], message);
  if (r.code !== 0) {
    const why = `${r.err}\n${r.out}`;
    if (/Please tell me who you are|user\.email|user\.name/i.test(why)) throw new Error('git ยังไม่รู้ชื่อผู้ commit: ตั้ง git config user.name และ user.email ก่อน');
    if (/nothing (added )?to commit|no changes added/i.test(why)) throw new Error('ยังไม่มีไฟล์ที่ stage ไว้');
    throw new Error(firstLine(r.err) || firstLine(r.out) || 'commit ไม่สำเร็จ');
  }
  const head = await git(top, ['log', '-1', '--format=%h%x00%s']);
  const [hash, subject] = head.out.trim().split('\0');
  return { hash: hash || '', subject: subject || firstLine(message), repo: path.basename(top) };
}

/* what one run changed, seen through git (an AI whose edits the office does not record itself, or edits made by a command):
   before the run, the files git shows as changed with their size and time; after it, the ones that are new in that list or
   whose size or time moved. Their diff is against the last commit, so a file already changed before the run shows both */
// keep = also the text of each changed file (small ones), so what one run did is told apart from what was there before it
const KEEP_FILE = 512 * 1024, KEEP_ALL = 8e6;
const HEADS = Symbol('heads');   // snapshot → { repo: its last commit } (a symbol: the snapshot's own keys are files)
async function gitSnap(root, keep = false) {
  const out = {}, list = await repos(root);
  out[HEADS] = {};
  let kept = 0;
  await Promise.all(list.map(async (top) => {
    const nested = new Set(list.filter((t) => inside(top, t)).map((t) => slash(path.relative(top, t))));
    const scope = path.relative(top, root);
    // --no-optional-locks: this runs beside the user's own git, so it must not take index.lock; --no-renames: a moved file is
    // one gone and one new, each with its own undo
    const [r, head] = await Promise.all([
      git(top, ['--no-optional-locks', 'status', '--porcelain=v1', '-z', '--no-renames', '--untracked-files=all', '--', scope && !scope.startsWith('..') ? slash(scope) : '.']),
      git(top, ['rev-parse', '--verify', '-q', 'HEAD']),
    ]);
    if (r.code !== 0) return;
    out[HEADS][top] = head.code === 0 ? head.out.trim() : '';
    for (const f of parse(r.out).files) {
      if (f.x === '!' || nested.has(f.p.replace(/\/$/, ''))) continue;
      const abs = path.join(top, f.p);
      let fp = 'gone';
      let content;
      try {
        const s = fs.statSync(abs);
        if (!s.isFile()) continue;
        fp = `${s.size}:${s.mtimeMs}`;
        if (keep && s.size <= KEEP_FILE && kept + s.size <= KEEP_ALL) { content = fs.readFileSync(abs, 'utf8'); kept += s.size; }
      } catch { /* deleted */ }
      out[slash(path.relative(root, abs))] = { fp, top, p: f.p, untracked: f.x === '?', ...(content !== undefined ? { content } : {}) };
    }
  }));
  return out;
}
async function gitRunDiff(root, before, max = 6000) {
  const after = await gitSnap(root);
  const files = Object.keys(after).filter((k) => !before[k] || before[k].fp !== after[k].fp).slice(0, 40);
  let diff = '';
  for (const k of files) {
    if (diff.length >= max) break;
    const f = after[k];
    if (f.untracked) {
      let text = '';
      try { text = fs.readFileSync(path.join(f.top, f.p), 'utf8').slice(0, 3000); } catch { /* unreadable */ }
      diff += `--- ไฟล์ใหม่ ${k}\n${text.split('\n').slice(0, 60).map((l) => '+' + l).join('\n')}\n`;
    } else {
      const r = await git(f.top, ['diff', 'HEAD', '--no-color', '--', f.p]);
      diff += (r.code === 0 && r.out) || (f.fp === 'gone' ? `--- ลบไฟล์ ${k}\n` : '');
    }
  }
  return { files, diff: diff.length > max ? diff.slice(0, max - 1) + '…' : diff, earlier: files.filter((k) => before[k]) };
}

/* the edits of one run as the office records them (lib/changes.js shape), for edits the office cannot see itself (another AI
   than Claude, or Claude writing files with a command):
   what each changed file was before the run (its text kept by gitSnap(root, true), or the last commit for a file that was
   clean, or nothing for a new one) against what it is now, diffed by git. undo = the text before (or delete a new file), with
   the hash of what the run left: a file edited again since is not simply overwritten (lib/changes.js) */
const MAX_RUN_FILES = 110, MAX_UNDO_ALL = 4e6, MAX_READ = 2 * 1024 * 1024, MAX_UNDO = 1024 * 1024;
const norm = (s) => String(s).replace(/\r\n/g, '\n');
function parseHunks(out) {
  const hunks = [];
  let h = null;
  for (const raw of String(out || '').split('\n')) {
    const l = raw.replace(/\r$/, '');
    const m = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/.exec(l);
    if (m) { hunks.push(h = { oldStart: +m[1], oldLines: m[2] == null ? 1 : +m[2], newStart: +m[3], newLines: m[4] == null ? 1 : +m[4], lines: [] }); continue; }
    if (h && (l[0] === ' ' || l[0] === '-' || l[0] === '+') && !l.startsWith('--- ') && !l.startsWith('+++ ')) h.lines.push(l);
  }
  return hunks;
}
async function textHunks(was, now) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ao-diff-'));
  try {
    const a = path.join(dir, 'a'), b = path.join(dir, 'b');
    fs.writeFileSync(a, norm(was)); fs.writeFileSync(b, norm(now));
    const r = await git(dir, ['diff', '--no-index', '--no-color', '-U2', '--', a, b]);
    return parseHunks(r.out);
  } finally { try { fs.rmSync(dir, { recursive: true, force: true }); } catch { /* temp */ } }
}
// files of the commits made since the run began (committed files are clean, so status does not list them). By commit time:
// what a pull or a switch of branch brings in is older and is not this run's work
async function committedSince(root, before, since) {
  const out = {};
  for (const [top, old] of Object.entries(before[HEADS] || {})) {
    const head = await git(top, ['rev-parse', '--verify', '-q', 'HEAD']), now = head.code === 0 ? head.out.trim() : '';
    if (!now || now === old) continue;
    const r = await git(top, ['log', '--no-merges', '--no-renames', '--name-only', '--format=', '-z', `--since=@${Math.floor(since / 1000)}`, old ? `${old}..${now}` : now, '--']);
    if (r.code !== 0) continue;
    for (const p of r.out.split('\0').map((x) => x.replace(/^\n+/, '')).filter(Boolean)) {
      const abs = path.join(top, p);
      if (inside(root, abs)) out[slash(path.relative(root, abs))] = { top, p };
    }
  }
  return out;
}
/* opts: skip(abs, stat or null when deleted) = not this run's file · known(abs, was, now) = the office already has these edits ·
   since = when the run began (ms), to find what it committed */
async function gitRunChanges(root, before, { skip = () => false, known = () => false, since = 0 } = {}) {
  const after = await gitSnap(root), done = since ? await committedSince(root, before, since) : {};
  const keys = new Set(Object.keys(after).filter((k) => !before[k] || before[k].fp !== after[k].fp));
  // changed before and clean now: put back as it was in the last commit (or committed) during the run
  for (const k of Object.keys(before)) if (!after[k] && (typeof before[k].content === 'string' || before[k].fp === 'gone')) keys.add(k);
  for (const k of Object.keys(done)) keys.add(k);
  const one = async (k) => {
    const f = after[k] || before[k] || done[k], abs = path.join(f.top, f.p);
    let now = null, st = null;
    try { st = fs.statSync(abs); } catch { /* deleted */ }
    if (skip(abs, st) || (st && (!st.isFile() || st.size > MAX_READ))) return null;
    try { if (st) now = fs.readFileSync(abs, 'utf8'); } catch { return null; }
    let was;
    if (before[k]) was = typeof before[k].content === 'string' ? before[k].content : before[k].fp === 'gone' ? null : undefined;
    else if (f.untracked) was = null;
    else {
      const head = (before[HEADS] || {})[f.top];
      const r = head === '' ? { code: 1 } : await git(f.top, ['show', `${head || 'HEAD'}:${f.p}`]);
      was = r.code === 0 ? r.out : null;
      // the commit keeps \n; a working copy with \r\n (core.autocrlf) gets its own line endings back on undo
      if (was != null && now && now.includes('\r\n')) was = norm(was).replace(/\n/g, '\r\n');
    }
    if (was === undefined) return null;   // too big to have been kept: what this run did cannot be told apart
    if (now == null ? was == null : was != null && norm(now) === norm(was)) return null;
    if ((now && now.includes('\0')) || (was && was.includes('\0'))) return null;   // binary
    if (known(abs, was, now)) return null;
    const hunks = await textHunks(was || '', now || '');
    let add = 0, del = 0;
    for (const h of hunks) for (const l of h.lines) { if (l[0] === '+') add++; else if (l[0] === '-') del++; }
    const undo = was == null ? { type: 'delete' } : was.length <= MAX_UNDO ? { type: 'restore', content: was } : null;
    if (undo) undo.now = textHash(now);
    return { file: abs, tool: 'git', kind: was == null ? 'create' : 'edit', hunks, add, del, truncated: false, undo, ts: Date.now(), gone: now == null || undefined };
  };
  const todo = [...keys].filter((x) => !x.startsWith('.agent-office/') && !x.includes('/.agent-office/')), out = [];
  // a few at a time: each file is one or two git processes, and the reply waits for this
  for (let i = 0; i < todo.length && out.length < MAX_RUN_FILES; i += 8) out.push(...(await Promise.all(todo.slice(i, i + 8).map(one))).filter(Boolean));
  let size = 0;
  for (const ch of out) {
    if (!ch.undo || ch.undo.type !== 'restore') continue;
    // the texts are saved with the project: past this, undo goes by the diff alone
    if (size + ch.undo.content.length > MAX_UNDO_ALL && !ch.gone) ch.undo = { type: 'patch' }; else size += ch.undo.content.length;
  }
  return out.slice(0, MAX_RUN_FILES);
}

module.exports = { gitStatus, gitStage, gitBase, gitBrief, gitStagedDiff, gitCommit, gitSnap, gitRunDiff, gitRunChanges };
