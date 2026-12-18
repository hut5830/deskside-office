'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { once, on } = require('node:events');
const WebSocket = require('ws');
const { validate, runProvider, validateEffort, register, complete } = require('../lib/providers');
const http = require('node:http');
const { createModelList } = require('../lib/model-list');

async function endpoint(t) {
  const calls = [];
  const server = http.createServer(async (req, res) => {
    if (req.method === 'GET') {
      res.end(JSON.stringify({ data: [
        { id: 'vendor/model', supported_reasoning_efforts: ['high'] },
        { id: 'unreported' }, { id: 'embed-only' }, { id: '<invalid>' },
      ] }));
      return;
    }
    let text = '';
    for await (const chunk of req) text += chunk;
    const body = JSON.parse(text);
    calls.push({ ...body, auth: req.headers.authorization });
    if (body.model === 'bad') { res.writeHead(400); res.end('sensitive error'); return; }
    const message = { content: 'reply-' + body.model };
    res.end(JSON.stringify({ message, done: true, choices: [{ message }], usage: { prompt_tokens: 8, completion_tokens: 5 } }));
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => server.close());
  return { calls, url: 'http://127.0.0.1:' + server.address().port + '/chat' };
}

test('native thinking, automatic defaults and HTTP errors', async t => {
  const { calls, url } = await endpoint(t);
  register('native', { url, format: 'ollama' });
  for (const effort of ['', 'high', 'off', 'on']) await complete({ provider: 'native', model: 'a', effort }, []);
  assert.deepEqual(calls.map(c => c.think), [undefined, 'high', false, true]);
  assert.ok(calls.every(c => !('reasoning_effort' in c)));
  await assert.rejects(complete({ provider: 'native', model: 'bad' }, []), /HTTP 400/);
  assert.throws(() => validateEffort('gemini', 'high'));
  assert.throws(() => validateEffort('codex', 'high;cmd'));
});

test('reject invalid providers, CLI arguments and missing Ollama models', () => {
  for (const args of [['other', 'x'], ['ollama', ''], ['codex', '--help'], ['gemini', 'a&b']])
    assert.throws(() => validate(...args));
});

test('stop during approval never launches a process', async () => {
  let launched = false;
  const run = runProvider({ agent: { provider: 'codex' }, write: true, approve: async () => ({ behavior: 'allow' }), launch() { launched = true; } });
  run.stop();
  assert.equal((await run.done).code, 143);
  assert.equal(launched, false);
});

test('isolated office routes tasks to the selected CLI and asks before writing', { timeout: 25000 }, async t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'office-test-'));
  const { calls, url: apiUrl } = await endpoint(t);
  fs.mkdirSync(path.join(root, 'data'));
  fs.writeFileSync(path.join(root, 'data', 'ai-providers.json'), JSON.stringify({
    providers: { teamai: { url: apiUrl, modelsPath: '/models', keyEnv: 'OFFICE_KEY_TEST', efforts: ['minimal', 'high'] } },
    // The active model is selected in office settings, separately from API registration.
  }));
  const config = require('../office.config.example.json');
  const configPath = path.join(root, 'config.json');
  fs.writeFileSync(configPath, JSON.stringify(config));
  const cli = path.join(root, 'fake.js');
  fs.writeFileSync(cli, [
    "const prompt = require('fs').readFileSync(0, 'utf8');",
    "if (process.env.OFFICE_KEY_TEST) process.exit(1);",
    "const args = process.argv.slice(2);",
    "const text = args.join(' ') + (prompt.includes('first_question') ? ' remembered' : '');",
    "if (args.includes('broken')) console.log('{}');",
    "else if (args.includes('plan')) console.log(JSON.stringify({response:text,stats:{models:{m:{tokens:{prompt:3,candidates:4}}}}}));",
    "else { console.log(JSON.stringify({type:'item.completed',item:{type:'agent_message',text}}));",
    "process.stdout.write(JSON.stringify({type:'turn.completed',usage:{input_tokens:20,cached_input_tokens:5,output_tokens:2}})); }"
  ].join('\n'));
  const win = process.platform === 'win32';
  const bin = path.join(root, win ? 'fake.cmd' : 'fake');
  fs.writeFileSync(bin, win ? '@echo off\r\nnode "' + cli + '" %*\r\n' : '#!/bin/sh\nexec node "' + cli + '" "$@"\n', { mode: 0o755 });
  const port = 30000 + Math.floor(Math.random() * 18000);
  const child = spawn(process.execPath, ['server.js'], { cwd: path.resolve(__dirname, '..'), windowsHide: true,
    env: { ...process.env, PORT: port, HOST: '127.0.0.1', OFFICE_CONFIG: configPath, OFFICE_DATA: path.join(root, 'data'),
      MOCK: '0', OFFICE_KEY_TEST: 'test-credential', CLAUDE_BIN: path.join(root, 'absent'), GEMINI_BIN: bin, CODEX_BIN: bin } });
  child.stderr.pipe(process.stderr);
  t.after(async () => {
    if (child.exitCode === null) { child.kill(); await once(child, 'exit'); }
    fs.rmSync(root, { recursive: true, force: true, maxRetries: 4 });
  });
  for await (const chunk of child.stdout) if (String(chunk).includes('http://')) break;
  const url = '127.0.0.1:' + port;
  const res = await fetch('http://' + url + '/api/lock/setup', { method: 'POST', body: JSON.stringify({ pin: '123456' }) });
  assert.equal(res.status, 200);
  const ws = new WebSocket('ws://' + url + '/ws', { headers: { Cookie: res.headers.get('set-cookie').split(';')[0] } });
  t.after(() => ws.terminate());
  const events = on(ws, 'message', { signal: AbortSignal.timeout(18000) });
  async function wait(type, where = () => true) {
    for (;;) {
      const { value } = await events.next();
      const msg = JSON.parse(value[0]);
      if (msg.t === 'toast' && msg.kind === 'error') throw Error(msg.text);
      if (msg.t === type && where(msg)) return msg;
    }
  }
  const send = msg => ws.send(JSON.stringify(msg));
  const snap = await wait('snapshot');
  assert.ok(!JSON.stringify(snap).includes('test-credential'));
  assert.deepEqual(snap.config.providers.teamai.efforts, ['minimal', 'high']);
  const agent = snap.agents[0];
  assert.equal(agent.provider, 'claude');
  send({ t: 'model-list', provider: 'teamai', reqId: 123 });
  const list = await wait('model-list');
  assert.equal(list.reqId, 123);
  assert.deepEqual(list.models.map(m => [m.id, m.efforts]), [['vendor/model', ['high']], ['unreported', null]]);
  assert.ok(!JSON.stringify(list).includes('test-credential'));
  async function save(provider, model, providerWrite = false, effort = '') {
    send({ t: 'save-agent', agent: { ...agent, provider, model, providerWrite, effort } });
    const a = (await wait('snapshot')).agents[0];
    assert.equal(a.provider, provider);
    assert.equal(a.models.chat.use, model);
    assert.equal(JSON.parse(fs.readFileSync(configPath)).agents[0].provider, provider);
  }
  async function task(text, allow) {
    send({ t: 'task', agentId: agent.id, text });
    if (allow !== undefined) {
      const { permit } = await wait('permit');
      assert.equal(permit.rule, null);
      send({ t: 'permit-answer', id: permit.id, allow });
    }
    return (await wait('task', m => ['done','failed'].includes(m.task.status))).task;
  }
  send({ t: 'save-settings', settings: {
    officeName: snap.config.office.name, permissionMode: snap.config.permissionMode, editorCommand: 'code',
    rooms: snap.config.rooms, textAI: { provider: 'teamai', model: 'shared', effort: 'minimal' },
  } });
  assert.equal((await wait('snapshot')).config.textAI.model, 'shared');
  send({ t: 'gen-role', role: 'Developer' });
  assert.equal((await wait('role-text')).text, 'reply-shared');
  assert.equal(calls[0].reasoning_effort, 'minimal');
  await save('teamai', 'vendor/model', false, 'high');
  assert.equal((await task('api')).result, 'reply-vendor/model');
  assert.equal(calls[1].auth, 'Bearer test-credential');
  assert.equal(calls[1].reasoning_effort, 'high');
  await save('codex', 'test-code', false, 'xhigh');
  assert.match((await task('first_question')).result, /read-only.*--model test-code.*remembered/);
  assert.match((await task('second')).result, /model_reasoning_effort=xhigh.*remembered/);
  send({ t: 'agent-brain', agentId: agent.id, effort: 'ultra' });
  assert.match((await task('adjust')).result, /model_reasoning_effort=ultra/);
  send({ t: 'agent-brain', agentId: agent.id, effort: '' });
  assert.doesNotMatch((await task('default')).result, /model_reasoning_effort/);
  send({ t: 'reset-session', agentId: agent.id });
  assert.doesNotMatch((await task('third')).result, /remembered/);
  await save('gemini', 'gemini-test');
  assert.match((await task('plan')).result, /--approval-mode plan.*gemini-test/);
  await save('ollama', 'local/model:7b', true);
  assert.equal((await task('deny', false)).status, 'failed');
  assert.match((await task('allow', true)).result, /workspace-write.*--oss --local-provider ollama.*local\/model:7b/);
  await save('codex', 'broken');
  assert.equal((await task('fail')).status, 'failed');
});
