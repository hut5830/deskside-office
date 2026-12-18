'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter, once } = require('node:events');
const { PassThrough } = require('node:stream');
const http = require('node:http');
const { createModelList } = require('../lib/model-list');
const ai = require('../lib/providers');

test('CLI discovery uses metadata, never sends a task, and filters efforts per model', async () => {
  let starts = 0;
  const lists = createModelList(provider => {
    starts++;
    const proc = Object.assign(new EventEmitter(), {
      stdin: new PassThrough(), stdout: new PassThrough(), stderr: new PassThrough(), pid: 1, exitCode: null,
    });
    proc.stdin.on('data', buf => {
      const req = JSON.parse(buf);
      assert.ok(!req.prompt && !req.params?.prompt);
      const send = obj => proc.stdout.write(JSON.stringify(obj) + '\n');
      if (provider === 'claude') {
        assert.equal(req.request.subtype, 'initialize');
        return send({ type: 'control_response', response: { response: { models: [
          { value: 'opus', supportedEffortLevels: ['high', 'xhigh'] },
          { value: 'small', supportsEffort: false },
        ] } } });
      }
      if (req.method === 'initialize') send({ id: 1, result: {} });
      if (req.method === 'model/list') send({ id: 2, result: { data: [
        { model: 'deep', supportedReasoningEfforts: [{ reasoningEffort: 'ultra' }] },
        { model: 'quick', supportedReasoningEfforts: [{ reasoningEffort: 'low' }] },
        { model: 'hidden', hidden: true },
      ] } });
      if (req.method === 'session/new') send({ id: 2, result: { models: { availableModels: [{ modelId: 'gemini-test' }] } } });
    });
    return proc;
  }, () => {});
  assert.deepEqual((await lists.list('codex')).map(m => m.efforts), [['ultra'], ['low']]);
  await lists.list('codex');
  assert.equal(starts, 1);
  await lists.list('codex', true);
  assert.equal(starts, 2);
  lists.validate('codex', 'deep', 'ultra');
  assert.throws(() => lists.validate('codex', 'quick', 'ultra'));
  assert.deepEqual((await lists.list('claude')).map(m => m.efforts), [['high', 'xhigh'], []]);
  assert.equal((await lists.list('gemini'))[0].id, 'gemini-test');
});

test('CLI lookup failure names the provider and keeps the last successful list', async () => {
  let missing = false;
  const lists = createModelList(async () => {
    if (missing) throw Object.assign(Error('CLI missing'), { code: 'ENOENT' });
    const proc = Object.assign(new EventEmitter(), {
      stdin: new PassThrough(), stdout: new PassThrough(), stderr: new PassThrough(),
    });
    proc.stdin.once('data', () => proc.stdout.write(JSON.stringify({
      id: 2, result: { data: [{ model: 'example', supportedReasoningEfforts: ['high'] }] },
    }) + '\n'));
    return proc;
  }, () => {});
  const rows = await lists.list('codex');
  missing = true;
  await assert.rejects(lists.list('codex', true), /Codex Desktop.*CODEX_BIN/);
  assert.deepEqual(lists.cached('codex'), rows);
  await assert.rejects(lists.list('gemini'), /Gemini CLI.*GEMINI_BIN/);
  assert.equal(lists.cached('gemini'), undefined);
});

test('Ollama uses tags and show, skips embeddings, handles boolean and graded thinking', async t => {
  const srv = http.createServer(async (req, res) => {
    if (req.url === '/api/tags') return res.end(JSON.stringify({ models: ['a', 'b', 'c'].map(name => ({ name })) }));
    assert.equal(req.url, '/api/show');
    let body = '';
    for await (const data of req) body += data;
    const { model } = JSON.parse(body);
    res.end(JSON.stringify({ capabilities: model === 'c' ? ['embedding'] : ['completion', 'thinking'],
      thinking: { values: model === 'a' ? [true, false] : ['low', 'high'] } }));
  });
  srv.listen(0, '127.0.0.1');
  await once(srv, 'listening');
  t.after(() => srv.close());
  ai.register('nativeapi', { format: 'ollama', url: 'http://127.0.0.1:' + srv.address().port + '/api/chat' });
  const list = await createModelList().list('nativeapi');
  assert.deepEqual(list.map(m => [m.id, m.efforts]), [['a', ['on', 'off']], ['b', ['low', 'high']]]);
});
