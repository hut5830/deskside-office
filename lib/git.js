// Source control for the system hub: which files are changed or staged in the project's git repo(s), and staging them.
// VS Code's Source Control view watches the same index, so a file staged here moves to "Staged Changes" there too.
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');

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

module.exports = { gitStatus, gitStage, gitBase, gitBrief, gitStagedDiff, gitCommit };
