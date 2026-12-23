'use strict';
// edits a run made with a command, read from git (lib/git.js gitRunChanges) and undone (lib/changes.js)
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), os = require('os'), path = require('path');
const { execFileSync } = require('child_process');
const { gitSnap, gitRunChanges } = require('../lib/git');
const { changeFromTool, revertChanges, explains } = require('../lib/changes');

function repo(t, files) {
  const dir = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'ao-test-')));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const git = (...a) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', '-c', 'core.autocrlf=false', ...a], { cwd: dir, encoding: 'utf8', stdio: 'pipe' });
  const w = (f, s) => { fs.mkdirSync(path.dirname(path.join(dir, f)), { recursive: true }); fs.writeFileSync(path.join(dir, f), s); };
  const r = (f) => (fs.existsSync(path.join(dir, f)) ? fs.readFileSync(path.join(dir, f), 'utf8') : null);
  git('init', '-q');
  for (const [f, s] of Object.entries(files)) w(f, s);
  git('add', '.'); git('commit', '-qm', 'start');
  return { dir, git, w, r };
}
const by = (dir, list) => Object.fromEntries(list.map((c) => [path.relative(dir, c.file).split(path.sep).join('/'), c]));

test('changed, new, deleted and moved files are all found, and undo puts everything back', async (t) => {
  const p = repo(t, { 'a.js': '1\r\n2\r\n3\r\n', 'sub/del.js': 'bye\n', 'mv.js': 'same\nsame\n', 'same.js': 'x\n', 'dirty.js': 'old\n' });
  p.w('dirty.js', 'old\nmine\n');   // changed before the run
  const before = await gitSnap(p.dir, true);
  p.w('a.js', '1\r\ntwo\r\n3\r\n'); p.w('new/n.js', 'hi\n'); fs.rmSync(path.join(p.dir, 'sub'), { recursive: true });
  p.git('mv', 'mv.js', 'moved.js'); p.w('dirty.js', 'old\nmine\nrun\n');
  const list = await gitRunChanges(p.dir, before), m = by(p.dir, list);
  assert.deepEqual(Object.keys(m).sort(), ['a.js', 'dirty.js', 'moved.js', 'mv.js', 'new/n.js', 'sub/del.js']);
  assert.deepEqual([m['a.js'].add, m['a.js'].del, m['dirty.js'].add, m['dirty.js'].del, m['sub/del.js'].del], [1, 1, 1, 0, 1]);
  assert.equal(m['new/n.js'].kind, 'create');
  assert.deepEqual(revertChanges(list).ok, true);
  assert.deepEqual([p.r('a.js'), p.r('new/n.js'), p.r('sub/del.js'), p.r('mv.js'), p.r('moved.js'), p.r('dirty.js')],
    ['1\r\n2\r\n3\r\n', null, 'bye\n', 'same\nsame\n', null, 'old\nmine\n']);
});
test('files the run committed are found; older commits brought in are not', async (t) => {
  const p = repo(t, { 'a.js': '1\n', 'b.js': '1\n' });
  const before = await gitSnap(p.dir, true), since = Date.now();
  p.w('b.js', 'theirs\n');
  process.env.GIT_COMMITTER_DATE = '2020-01-01T00:00:00Z';
  try { p.git('commit', '-qam', 'pulled in'); } finally { delete process.env.GIT_COMMITTER_DATE; }
  p.w('a.js', '2\n'); p.w('c.js', 'c\n'); p.git('add', '.'); p.git('commit', '-qm', 'run');
  const list = await gitRunChanges(p.dir, before, { since });
  assert.deepEqual(Object.keys(by(p.dir, list)).sort(), ['a.js', 'c.js']);
  assert.equal(revertChanges(list).ok, true);
  assert.deepEqual([p.r('a.js'), p.r('c.js')], ['1\n', null]);
});
test('undo keeps what was edited after the run, or touches nothing', async (t) => {
  const p = repo(t, { 'a.js': '1\n2\n3\n4\n5\n6\n7\n8\n9\n' });
  const before = await gitSnap(p.dir, true);
  p.w('a.js', '1\ntwo\n3\n4\n5\n6\n7\n8\n9\n'); p.w('n.js', 'n\n');
  const list = await gitRunChanges(p.dir, before), m = by(p.dir, list);
  p.w('a.js', '1\ntwo\n3\n4\n5\n6\n7\n8\nnine\n');
  assert.equal(revertChanges([m['a.js']]).ok, true);
  assert.equal(p.r('a.js'), '1\n2\n3\n4\n5\n6\n7\n8\nnine\n');
  p.w('a.js', '1\nTWO\n3\n'); p.w('n.js', 'n\nmore\n');
  assert.equal(revertChanges([m['a.js']]).ok, false);
  assert.equal(revertChanges([m['n.js']]).ok, false);
  assert.deepEqual([p.r('a.js'), p.r('n.js')], ['1\nTWO\n3\n', 'n\nmore\n']);
});
test('edit calls that account for the whole change are told apart from those that do not', () => {
  const e = changeFromTool('Edit', { file_path: 'x', old_string: 'b', new_string: 'B' }, null);
  assert.equal(explains([e], 'a\r\nb\r\n', 'a\nB\n'), true);
  assert.equal(explains([e], 'a\nb\n', 'A\nB\n'), false);
  const w = changeFromTool('Write', { file_path: 'x', content: 'n' }, { type: 'create', filePath: 'x' });
  assert.equal(explains([w], null, 'n'), true);
});
