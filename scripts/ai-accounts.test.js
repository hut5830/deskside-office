'use strict';
// node scripts/ai-accounts.test.js
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createAccounts } = require('../lib/ai-accounts');

function make() {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'acc-'));
  let changes = 0;
  const acc = createAccounts({
    dataDir,
    launch: () => Promise.reject(Object.assign(new Error('missing'), { code: 'ENOENT' })),
    resolve: () => Promise.reject(Object.assign(new Error('missing'), { code: 'ENOENT' })),
    kill: () => {},
    onChange: () => { changes++; },
  });
  return { acc, dataDir, changes: () => changes };
}

test('a new account gets its own folder and becomes the CLI env once in use', () => {
  const { acc, dataDir } = make();
  assert.deepStrictEqual(acc.env(), {});
  const a = acc.add('claude', 'งาน');
  assert.ok(fs.existsSync(path.join(dataDir, 'ai-accounts', a.id)));
  assert.strictEqual(acc.use('claude', a.id), true);
  assert.deepStrictEqual(acc.env(), { CLAUDE_CONFIG_DIR: path.join(dataDir, 'ai-accounts', a.id) });
  assert.strictEqual(acc.use('claude', a.id), false);
  const saved = JSON.parse(fs.readFileSync(path.join(dataDir, 'ai-accounts.json'), 'utf8'));
  assert.strictEqual(saved.active.claude, a.id);
});

test('the active account cannot be removed; another one can, with its folder', () => {
  const { acc, dataDir } = make();
  const a = acc.add('codex', 'ส่วนตัว');
  acc.use('codex', a.id);
  assert.throws(() => acc.remove(a.id), /สลับไปใช้บัญชีอื่นก่อน/);
  acc.use('codex', 'main');
  acc.remove(a.id);
  assert.ok(!fs.existsSync(path.join(dataDir, 'ai-accounts', a.id)));
  assert.deepStrictEqual(acc.env(), {});
});

test('Gemini has one account and unknown ids are refused', () => {
  const { acc } = make();
  assert.throws(() => acc.add('gemini', 'x'), /บัญชีเดียว/);
  assert.throws(() => acc.use('claude', 'anotthere'), /ไม่พบบัญชี/);
});

test('Codex status comes from auth.json without starting the CLI', async () => {
  const { acc, dataDir } = make();
  const a = acc.add('codex', '');
  const payload = Buffer.from(JSON.stringify({ email: 'dev@example.com', 'https://api.openai.com/auth': { chatgpt_plan_type: 'plus' } })).toString('base64url');
  fs.writeFileSync(path.join(dataDir, 'ai-accounts', a.id, 'auth.json'), JSON.stringify({ tokens: { id_token: `x.${payload}.y` } }));
  const s = await acc.check('codex', a.id);
  assert.strictEqual(s.loggedIn, true);
  assert.strictEqual(s.email, 'dev@example.com');
  assert.strictEqual(s.plan, 'plus');
});

test('a missing CLI is reported as not installed', async () => {
  const { acc } = make();
  const s = await acc.check('claude', 'main');
  assert.strictEqual(s.loggedIn, false);
  assert.strictEqual(s.missing, true);
});
