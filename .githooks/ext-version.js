// pre-commit: a commit that changes files in extension/ but not the extension's version raises it by one (patch),
// and the badge in README.md / README.th.md with it. The extension reloads itself only when the app's copy has a newer
// version, so a change without a new number never reaches a Chrome that runs it. Raise minor/major by hand instead:
// a version you change yourself in the commit is left as it is (the badges still follow it).
// Only the version line is changed, in what is staged and in the working file: nothing else unstaged gets in.
// Turned on per clone with: git config core.hooksPath .githooks
const { execFileSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const git = (args, input) => execFileSync('git', args, { encoding: 'utf8', input, stdio: [input == null ? 'ignore' : 'pipe', 'pipe', 'ignore'] });
const MF = 'extension/manifest.json';
try {
  const root = git(['rev-parse', '--show-toplevel']).trim();
  const staged = git(['diff', '--cached', '--name-only', '--diff-filter=ACMRD']).split('\n').filter(Boolean);
  if (!staged.some((f) => f.startsWith('extension/'))) process.exit(0);
  const ver = (text) => (JSON.parse(text).version || '');
  let before = '';
  try { before = ver(git(['show', `HEAD:${MF}`])); } catch { process.exit(0); }   // no earlier commit or no extension
  let index;
  try { index = git(['show', `:${MF}`]); } catch { process.exit(0); }             // manifest removed in this commit
  const now = ver(index);
  const [a, b, c] = now.split('.').map(Number);
  const next = now !== before ? now : `${a}.${b}.${(c || 0) + 1}`;   // changed by hand: kept, only the badges follow

  // replace text in the staged copy and in the working file, without staging anything else
  const bump = (file, from, to) => {
    let blob;
    try { blob = git(['show', `:${file}`]); } catch { return false; }
    const out = blob.replace(from, to);   // to: text or a function
    if (out === blob) return false;
    const mode = git(['ls-files', '-s', '--', file]).split(' ')[0] || '100644';
    const hash = git(['hash-object', '-w', '--stdin', `--path=${file}`], out).trim();
    git(['update-index', '--cacheinfo', `${mode},${hash},${file}`]);
    const abs = path.join(root, file);
    if (fs.existsSync(abs)) fs.writeFileSync(abs, fs.readFileSync(abs, 'utf8').replace(from, to));
    return true;
  };
  if (next !== now) bump(MF, /("version"\s*:\s*")[^"]+(")/, (m, p, q) => `${p}${next}${q}`);
  const badges = ['README.md', 'README.th.md'].filter((f) => bump(f, /chrome_extension-[\d.]+-/g, `chrome_extension-${next}-`));
  if (next !== now) console.log(`ส่วนเสริม Chrome ${now} → ${next}${badges.length ? ` (ป้ายใน ${badges.join(', ')})` : ''}`);
  else if (badges.length) console.log(`ป้ายส่วนเสริมใน ${badges.join(', ')} → ${next}`);
} catch (e) {
  // never block a commit over this: say so and let it through
  console.error(`ขยับเลขส่วนเสริมไม่สำเร็จ: ${e.message}`);
}
