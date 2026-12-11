// One command for a release from this machine: guess the next version from the commits, ask, build the installer,
// commit and tag, push, and publish the GitHub release with the installer attached.
//   npm run release                 guess patch/minor/major from the commits since the last tag, then ask
//   npm run release -- minor        start from minor instead of the guess (it still asks)
//   npm run release -- --dry        check everything and show the plan, change nothing
//   npm run release -- minor --yes  no question
// Needs: Inno Setup 6, GitHub CLI (gh) logged in or a GitHub login saved in git, and a clean main branch.
// Release notes: .github/release-notes/v<version>.md when it exists (it may still be uncommitted: it goes into
// the version commit), otherwise GitHub writes them from the commits.
'use strict';
const { spawnSync } = require('child_process');
const crypto = require('crypto'), fs = require('fs'), os = require('os'), path = require('path'), readline = require('readline');

const ROOT = path.join(__dirname, '..');
const argv = process.argv.slice(2);
const DRY = argv.includes('--dry'), YES = argv.includes('--yes') || argv.includes('-y');
const KINDS = ['patch', 'minor', 'major'];
const asked = argv.find((a) => KINDS.includes(a) || /^\d+\.\d+\.\d+$/.test(a));
const unknown = argv.filter((a) => a !== asked && !['--dry', '--yes', '-y'].includes(a));
if (unknown.length) stop(`ไม่รู้จัก ${unknown.join(' ')}  ใช้ได้: patch | minor | major | 1.2.3, --dry, --yes`);

function stop(msg) { console.error(`\nหยุด: ${msg}`); process.exit(1); }
function step(text) { console.log(`\n== ${text}`); }
function run(cmd, args, opt = {}) {
  // a .cmd file (a gh wrapper in GH_BIN) only starts through the shell on Windows
  const shell = /\.(cmd|bat)$/i.test(cmd);
  const r = spawnSync(shell ? `"${cmd}"` : cmd, shell ? args.map((a) => `"${a}"`) : args, { cwd: ROOT, encoding: 'utf8', shell, ...opt });
  if (r.error) throw r.error;
  return r;
}
function git(...args) {
  const r = run('git', args);
  if (r.status) throw new Error(`git ${args.join(' ')} ไม่สำเร็จ\n${(r.stderr || r.stdout || '').trim()}`);
  return r.stdout.trim();
}
const bump = (v, kind) => {
  const [a, b, c] = v.split('.').map(Number);
  return kind === 'major' ? `${a + 1}.0.0` : kind === 'minor' ? `${a}.${b + 1}.0` : `${a}.${b}.${c + 1}`;
};
const newer = (x, y) => { const p = x.split('.').map(Number), q = y.split('.').map(Number); for (let i = 0; i < 3; i++) if (p[i] !== q[i]) return p[i] > q[i]; return false; };
const ask = (q) => new Promise((done) => { const rl = readline.createInterface({ input: process.stdin, output: process.stdout }); rl.question(q, (a) => { rl.close(); done(a.trim()); }); });

// GitHub CLI: on PATH, GH_BIN, or where winget puts it
function findGh() {
  const where = [process.env.GH_BIN, 'gh', path.join(process.env.LOCALAPPDATA || '', 'Microsoft', 'WinGet', 'Links', 'gh.exe')].filter(Boolean);
  for (const g of where) { try { if (run(g, ['--version']).status === 0) return g; } catch {} }
  return null;
}
// gh not logged in: use the GitHub login git already keeps (Windows Credential Manager), for this run only
function ghEnv(gh, repo) {
  const ok = (env) => run(gh, ['api', `repos/${repo}`, '-q', '.full_name'], { env }).status === 0;
  if (ok(process.env)) return process.env;
  const r = spawnSync('git', ['credential', 'fill'], { cwd: ROOT, input: 'protocol=https\nhost=github.com\n\n', encoding: 'utf8', env: { ...process.env, GIT_TERMINAL_PROMPT: '0' } });
  const token = ((r.stdout || '').match(/^password=(.+)$/m) || [])[1];
  if (token) { const env = { ...process.env, GH_TOKEN: token.trim() }; if (ok(env)) return env; }
  return null;
}
function findIscc() {
  const list = [path.join(process.env['ProgramFiles(x86)'] || '', 'Inno Setup 6', 'ISCC.exe'), path.join(process.env.ProgramFiles || '', 'Inno Setup 6', 'ISCC.exe'),
    path.join(process.env.LOCALAPPDATA || '', 'Programs', 'Inno Setup 6', 'ISCC.exe')];
  if (list.some((p) => p && fs.existsSync(p))) return true;
  try { return run(os.platform() === 'win32' ? 'where' : 'which', ['iscc']).status === 0; } catch { return false; }
}

(async () => {
  const problems = [];
  const pkgFile = path.join(ROOT, 'package.json');
  const current = JSON.parse(fs.readFileSync(pkgFile, 'utf8')).version;

  step('ตรวจก่อนเริ่ม');
  const branch = git('rev-parse', '--abbrev-ref', 'HEAD');
  if (branch !== 'main') problems.push(`อยู่ที่ branch ${branch} ต้องอยู่ที่ main`);
  const remote = git('remote', 'get-url', 'origin');
  const repo = (remote.match(/github\.com[:/]([^/]+\/[^/]+?)(\.git)?\/?$/) || [])[1];
  if (!repo) stop(`origin ไม่ใช่ GitHub: ${remote}`);
  const fetched = run('git', ['fetch', '--quiet', '--tags', 'origin', 'main']);
  if (fetched.status) problems.push(`ดึงข้อมูลจาก GitHub ไม่ได้: ${(fetched.stderr || '').trim()}`);
  else {
    const behind = Number(git('rev-list', '--count', 'HEAD..origin/main'));
    if (behind) problems.push(`main ในเครื่องตามหลัง GitHub ${behind} commit: git pull ก่อน`);
  }
  // the build ships every file git can see, untracked ones too: anything left over would go into the installer
  const dirty = run('git', ['status', '--porcelain', '--untracked-files=all']).stdout.split('\n').filter((l) => l.trim()).map((l) => l.slice(3).replace(/^"|"$/g, ''));
  const notesDirty = dirty.filter((f) => /^\.github\/release-notes\/[^/]+\.md$/.test(f));
  const others = dirty.filter((f) => !notesDirty.includes(f));
  if (others.length) problems.push(`มีไฟล์ที่ยังไม่ commit: ${others.slice(0, 6).join(', ')}${others.length > 6 ? ` และอีก ${others.length - 6} ไฟล์` : ''}`);
  const gh = findGh();
  const env = gh && ghEnv(gh, repo);
  if (!gh) problems.push('ไม่พบ GitHub CLI: winget install GitHub.cli');
  else if (!env) problems.push(`gh เข้า ${repo} ไม่ได้: รัน gh auth login`);
  if (!findIscc()) problems.push('ไม่พบ Inno Setup 6: winget install JRSoftware.InnoSetup');

  let last = '';
  try { last = git('describe', '--tags', '--abbrev=0', '--match', 'v*'); } catch {}
  const log = git('log', '--format=%s%x1f%b%x1e', last ? `${last}..HEAD` : 'HEAD').split('\x1e').map((x) => x.trim()).filter(Boolean).map((x) => x.split('\x1f'));
  const commits = log.filter(([s]) => !/^Version \d+\.\d+\.\d+$/.test(s));
  if (!commits.length) problems.push(`ไม่มีอะไรใหม่ตั้งแต่ ${last || 'เริ่มโปรเจกต์'}`);

  // the guess: Conventional Commits; anything else counts as a fix
  const breaking = commits.filter(([s, b]) => /^\w+(\(.+\))?!:/.test(s) || /BREAKING CHANGE/.test(b || ''));
  const feats = commits.filter(([s]) => /^feat(\(.+\))?:/i.test(s));
  const guess = breaking.length ? 'major' : feats.length ? 'minor' : 'patch';
  const why = breaking.length ? `มี commit ที่เปลี่ยนแบบใช้ของเดิมไม่ได้ (${breaking.length})` : feats.length ? `มี feat: ${feats.length} commit` : 'ไม่มี commit ที่ขึ้นต้นด้วย feat: เลยนับเป็นแก้บัก';

  console.log(`\nเวอร์ชันตอนนี้ ${current}  งานตั้งแต่ ${last || 'เริ่มโปรเจกต์'} (${commits.length} commit):`);
  for (const [s] of commits.slice(0, 25)) console.log(`  - ${s}`);
  if (commits.length > 25) console.log(`  และอีก ${commits.length - 25} commit`);
  console.log(`\nเดาว่า ${guess} → ${bump(current, guess)}  (${why})`);

  if (problems.length && !DRY) stop(`\n  - ${problems.join('\n  - ')}`);

  let next = asked ? (KINDS.includes(asked) ? bump(current, asked) : asked) : bump(current, guess);
  if (!YES && !DRY) {
    const a = (await ask(`\nEnter = ออก ${next}\nหรือพิมพ์ patch / minor / major / เลขเวอร์ชัน, n = ยกเลิก: `)).toLowerCase();
    if (/^(n|no|q)$/.test(a)) stop('ยกเลิกแล้ว ไม่มีอะไรเปลี่ยน');
    if (KINDS.includes(a)) next = bump(current, a);
    else if (/^\d+\.\d+\.\d+$/.test(a)) next = a;
    else if (a) stop(`ไม่เข้าใจ "${a}"`);
  }
  if (!newer(next, current)) stop(`${next} ต้องใหม่กว่า ${current}`);
  const tag = `v${next}`, exe = path.join(ROOT, 'dist', `DesksideOffice-Setup-${next}.exe`);
  const notes = `.github/release-notes/${tag}.md`, hasNotes = fs.existsSync(path.join(ROOT, notes));
  const strayNotes = notesDirty.filter((f) => f !== notes);
  if (strayNotes.length) problems.push(`โน้ตที่ยังไม่ commit ไม่ใช่ของ ${tag}: ${strayNotes.join(', ')}`);
  if (git('tag', '--list', tag)) problems.push(`มี tag ${tag} ในเครื่องแล้ว`);
  if (!fetched.status && run('git', ['ls-remote', '--exit-code', '--tags', 'origin', `refs/tags/${tag}`]).status === 0) problems.push(`มี tag ${tag} บน GitHub แล้ว`);

  // the Chrome extension: changed since the last release but its own version not raised = raise it here. The app tells by
  // that number that Chrome runs an old copy, and the extension reloads itself from the app's folder when it is newer
  const extFile = path.join(ROOT, 'extension', 'manifest.json');
  let extFrom = '', extTo = '';
  if (last && fs.existsSync(extFile)) {
    const now = JSON.parse(fs.readFileSync(extFile, 'utf8')).version;
    let then = '';
    try { then = JSON.parse(git('show', `${last}:extension/manifest.json`)).version; } catch {}
    const changed = run('git', ['diff', '--quiet', last, 'HEAD', '--', 'extension']).status === 1;
    if (changed && then && now === then) { extFrom = now; extTo = bump(now, 'patch'); }
  }
  const plan = [`ขยับ package.json ${current} → ${next}${extTo ? ` และส่วนเสริม Chrome ${extFrom} → ${extTo} (แก้ตั้งแต่ ${last} แต่ยังไม่ได้ขยับเลข)` : ''}`, `build ตัวติดตั้ง dist\\DesksideOffice-Setup-${next}.exe`,
    `commit "Version ${next}"${hasNotes && notesDirty.includes(notes) ? ` พร้อม ${notes}` : ''} และติด tag ${tag}`, `push main กับ ${tag} ขึ้น ${repo}`,
    `สร้าง Release ${tag} แนบตัวติดตั้ง โน้ต: ${hasNotes ? notes : 'GitHub เขียนจาก commit (ไม่มี ' + notes + ')'}`];
  if (DRY) {
    console.log(`\nถ้ารันจริงจะ:\n  ${plan.map((p, i) => `${i + 1}. ${p}`).join('\n  ')}`);
    console.log(problems.length ? `\nต้องแก้ก่อน:\n  - ${problems.join('\n  - ')}` : '\nพร้อมรันจริง');
    return;
  }
  if (problems.length) stop(`\n  - ${problems.join('\n  - ')}`);

  // until the commit exists, any failure puts package.json back as it was
  // the README badges show the extension's version as plain text (a badge that reads the repo cannot see a private one)
  const badged = [];
  const restore = () => { try { git('checkout', '--', 'package.json', 'package-lock.json', ...(extTo ? ['extension/manifest.json'] : []), ...badged); } catch {} };
  step(`1/5 ขยับเวอร์ชันเป็น ${next}`);
  // what npm version would write, without npm (npm.cmd started from a script finds the wrong folder on Windows)
  try {
    for (const f of ['package.json', 'package-lock.json']) {
      const file = path.join(ROOT, f);
      if (!fs.existsSync(file)) continue;
      const text = fs.readFileSync(file, 'utf8'), j = JSON.parse(text), eol = text.includes('\r\n') ? '\r\n' : '\n';
      j.version = next;
      if (j.packages && j.packages['']) j.packages[''].version = next;
      fs.writeFileSync(file, JSON.stringify(j, null, 2).replace(/\n/g, eol) + eol);
    }
    console.log(`package.json ${current} → ${next}`);
    if (extTo) {
      const text = fs.readFileSync(extFile, 'utf8');
      fs.writeFileSync(extFile, text.replace(/"version":\s*"[^"]+"/, `"version": "${extTo}"`));
      console.log(`ส่วนเสริม Chrome ${extFrom} → ${extTo}`);
    }
    const extNow = fs.existsSync(extFile) ? JSON.parse(fs.readFileSync(extFile, 'utf8')).version : '';
    for (const f of extNow ? ['README.md', 'README.th.md'] : []) {
      const file = path.join(ROOT, f);
      if (!fs.existsSync(file)) continue;
      const text = fs.readFileSync(file, 'utf8'), out = text.replace(/chrome_extension-[\d.]+-/g, `chrome_extension-${extNow}-`);
      if (out !== text) { fs.writeFileSync(file, out); badged.push(f); }
    }
    if (badged.length) console.log(`ป้ายส่วนเสริมใน ${badged.join(', ')} → ${extNow}`);
  } catch (e) { restore(); stop(`ขยับเวอร์ชันไม่สำเร็จ: ${e.message}`); }

  step('2/5 build ตัวติดตั้ง');
  const b = run('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', path.join('installer', 'build.ps1')], { stdio: 'inherit' });
  if (b.status || !fs.existsSync(exe)) { restore(); stop('build ไม่สำเร็จ เวอร์ชันกลับเป็นเหมือนเดิมแล้ว ไม่มีอะไรขึ้น GitHub'); }

  step(`3/5 commit และติด tag ${tag}`);
  try {
    git('add', 'package.json', 'package-lock.json', ...(extTo ? ['extension/manifest.json'] : []), ...badged, ...(hasNotes && notesDirty.includes(notes) ? [notes] : []));
    git('commit', '--quiet', '-m', `Version ${next}`);
    git('tag', '-a', tag, '-m', `Deskside Office ${next}`);
  } catch (e) { restore(); stop(e.message); }

  step('4/5 push ขึ้น GitHub');
  const p = run('git', ['push', '--atomic', 'origin', 'HEAD:refs/heads/main', `refs/tags/${tag}`], { stdio: 'inherit' });
  if (p.status) stop(`push ไม่สำเร็จ commit กับ tag อยู่ในเครื่องแล้ว แก้ปัญหาแล้วรันต่อเอง:\n  git push --atomic origin main ${tag}\n  gh release create ${tag} "${exe}" --title "Deskside Office ${next}" ${hasNotes ? `--notes-file ${notes}` : '--generate-notes'} --latest`);

  step(`5/5 สร้าง Release ${tag}`);
  const r = run(gh, ['release', 'create', tag, exe, '--repo', repo, '--title', `Deskside Office ${next}`, ...(hasNotes ? ['--notes-file', notes] : ['--generate-notes']), '--latest', '--verify-tag'], { env });
  if (r.status) stop(`สร้าง Release ไม่สำเร็จ (โค้ดขึ้น GitHub แล้ว) รันต่อเอง:\n  gh release create ${tag} "${exe}" --repo ${repo} --title "Deskside Office ${next}" ${hasNotes ? `--notes-file ${notes}` : '--generate-notes'} --latest\n${(r.stderr || '').trim()}`);

  // the in-app update checks the file against this digest, so make sure GitHub has the same bytes
  const local = crypto.createHash('sha256').update(fs.readFileSync(exe)).digest('hex');
  const info = run(gh, ['release', 'view', tag, '--repo', repo, '--json', 'url,assets'], { env });
  const j = info.status ? null : JSON.parse(info.stdout);
  const asset = j && j.assets.find((a) => a.name === path.basename(exe));
  const same = asset && asset.digest ? asset.digest === `sha256:${local}` : null;
  console.log(`\nเสร็จแล้ว: Deskside Office ${next}\n  ${j ? j.url : `https://github.com/${repo}/releases/tag/${tag}`}`);
  console.log(same === true ? '  ไฟล์บน GitHub ตรงกับในเครื่อง (SHA-256)' : same === false ? '  เตือน: SHA-256 บน GitHub ไม่ตรงกับไฟล์ในเครื่อง ลบ asset แล้วอัปโหลดใหม่' : '  ยังตรวจ SHA-256 บน GitHub ไม่ได้');
})().catch((e) => stop(e.message));
