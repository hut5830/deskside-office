'use strict';

const os = require('node:os');
const ai = require('./providers');

async function cliList(provider, launch, kill) {
  const claude = provider === 'claude', gemini = provider === 'gemini';
  const args = claude ? ['-p', '--verbose', '--input-format', 'stream-json', '--output-format', 'stream-json',
    '--no-session-persistence', '--strict-mcp-config', '--disable-slash-commands'] : gemini ? ['--acp'] : ['app-server'];
  const child = await launch(provider, args, os.tmpdir());
  return new Promise((resolve, reject) => {
    const models = [];
    let closed = false, buffer = '';
    const timer = setTimeout(() => end('CLI ไม่ตอบกลับภายใน 15 วินาที'), 15000);
    function end(error) {
      if (closed) return;
      closed = true;
      clearTimeout(timer);
      if (child.pid && child.exitCode === null) kill(child);
      if (error) reject(Error(error));
      else resolve(models);
    }
    function send(obj) { child.stdin.write(JSON.stringify(obj) + '\n'); }
    function receive(j) {
      if (claude) {
        if (j.type !== 'control_response' || j.request_id && j.request_id !== 'models') return;
        for (const m of j.response?.response?.models || []) {
          models.push({ id: m.value === 'default' ? '' : m.value, label: m.displayName,
            efforts: m.supportsEffort === false ? [] : m.supportedEffortLevels });
        }
        return end();
      }
      if (j.error) return end('CLI ไม่ส่งรายการโมเดล ตรวจการเข้าสู่ระบบ');
      if (j.id === 1) {
        if (gemini) return send({ jsonrpc: '2.0', id: 2, method: 'session/new', params: { cwd: os.tmpdir(), mcpServers: [] } });
        send({ method: 'initialized' });
        send({ id: 2, method: 'model/list', params: {} });
      }
      if (j.id !== 2) return;
      if (gemini) {
        const options = j.result?.configOptions?.find(o => o.category === 'model' || o.id === 'model');
        for (const m of j.result?.models?.availableModels || options?.options || []) {
          models.push({ id: m.modelId || m.value, label: m.name, efforts: [] });
        }
      } else {
        for (const m of j.result?.data || []) if (!m.hidden) {
          models.push({ id: m.model || m.id, label: m.displayName, default: m.isDefault,
            efforts: m.supportedReasoningEfforts?.map(x => x.reasoningEffort ?? x) });
        }
        if (j.result?.nextCursor && models.length < 500) {
          return send({ id: 2, method: 'model/list', params: { cursor: j.result.nextCursor } });
        }
      }
      end();
    }
    child.once('error', () => end('เปิด CLI ไม่ได้ ตรวจการติดตั้งและ PATH'));
    child.once('close', () => end('CLI ไม่ส่งรายการโมเดล ตรวจเวอร์ชันและการเข้าสู่ระบบ'));
    child.stdin.on('error', () => end('เชื่อมต่อ CLI ไม่ได้'));
    child.stderr.resume();
    child.stdout.setEncoding('utf8').on('data', chunk => {
      buffer += chunk;
      if (buffer.length > 4e6) return end('ข้อมูลจาก CLI มีขนาดใหญ่เกินไป');
      const lines = buffer.split('\n');
      buffer = lines.pop();
      for (const line of lines) {
        if (closed) break;
        let j;
        try { j = JSON.parse(line); } catch { continue; }
        try { receive(j); } catch { end('รูปแบบรายการโมเดลไม่ถูกต้อง'); }
      }
    });
    send(claude ? { type: 'control_request', request_id: 'models', request: { subtype: 'initialize' } } :
      gemini ? { jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: 1, clientCapabilities: {} } } :
        { id: 1, method: 'initialize', params: { clientInfo: { name: 'deskside', version: '1.0' } } });
  });
}

async function json(url, headers, signal, body) {
  const res = await fetch(url, { headers, signal, redirect: 'error', ...(body && { method: 'POST', body: JSON.stringify(body) }) });
  if (!res.ok) { await res.body?.cancel(); throw Error('HTTP ' + res.status); }
  return res.json();
}

async function discover(provider, launch, kill) {
  const signal = AbortSignal.timeout(12000);
  if (provider === 'gemini' && process.env.GEMINI_API_KEY) {
    const url = new URL('https://generativelanguage.googleapis.com/v1beta/models');
    const models = [];
    do {
      const page = await json(url, { 'x-goog-api-key': process.env.GEMINI_API_KEY }, signal);
      for (const m of page.models || []) if (m.supportedGenerationMethods?.includes('generateContent') && m.name.startsWith('models/gemini-')) {
        models.push({ id: m.name.slice(7), label: m.displayName, efforts: [] });
      }
      if (!page.nextPageToken) break;
      url.searchParams.set('pageToken', page.nextPageToken);
    } while (models.length < 500);
    return models;
  }
  if (!ai.isHttp(provider) && provider !== 'ollama') return cliList(provider, launch, kill);
  const ep = ai.discoveryEndpoint(provider === 'ollama' ? 'local' : provider);
  const data = await json(ep.list, ep.headers, signal);
  const models = [];
  for (const m of (ep.native ? data.models : data.data) || []) {
    const id = ep.native ? m.name || m.model : m.id;
    if (typeof id !== 'string' || /(?:^|[-/:])(embed(?:ding)?s?|rerank|tts|whisper)(?:[-/:]|$)/i.test(id)) continue;
    const efforts = ep.modelEfforts[id] ?? m.supported_reasoning_efforts ?? m.reasoning_efforts ?? m.capabilities?.reasoning_efforts;
    models.push({ id, label: m.display_name, efforts: provider === 'ollama' ? [] : efforts });
  }
  if (ep.native) {
    // Bound concurrent /show requests. A missing capability should never suppress the model list.
    const queue = models.filter(m => provider === 'ollama' || !m.efforts);
    await Promise.all(Array.from({ length: 4 }, async () => {
      while (queue.length && !signal.aborted) {
        const m = queue.shift();
        try {
          const info = await json(new URL('show', ep.list), ep.headers, signal, { model: m.id });
          if (Array.isArray(info.capabilities) && (!info.capabilities.includes('completion') ||
            (provider === 'ollama' && !info.capabilities.includes('tools')))) m.skip = true;
          if (provider === 'ollama') continue;
          m.efforts = info.thinking?.values?.map(v => v === true ? 'on' : v === false ? 'off' : v);
          if (!m.efforts && info.capabilities && !info.capabilities.includes('thinking')) m.efforts = [];
        } catch { /* Older servers may expose tags only. */ }
      }
    }));
  }
  return models.filter(m => !m.skip);
}

function createModelList(launch, kill) {
  const cache = new Map(), pending = new Map();
  function list(provider, refresh = false) {
    if (typeof provider !== 'string' || !Object.hasOwn(ai.catalog, provider) || ai.catalog[provider].missing) return Promise.reject(Error('ไม่พบผู้ให้บริการ'));
    const cached = cache.get(provider);
    if (pending.has(provider)) return pending.get(provider);
    if (!refresh && cached && Date.now() - cached.at < 300000) return Promise.resolve(cached.models);
    const job = discover(provider, launch, kill).catch(e => {
      if (e.code !== 'ENOENT') throw e;
      const names = { codex: 'Codex Desktop หรือ Codex CLI', claude: 'Claude Code', gemini: 'Gemini CLI' };
      throw Error('ไม่พบ ' + names[provider] + ' · ตรวจการติดตั้งหรือกำหนด ' + provider.toUpperCase() + '_BIN แล้วเปิดใหม่');
    }).then(rows => {
      const unique = new Map();
      for (const m of rows) {
        if (typeof m.id !== 'string' || (m.id === '' ? provider !== 'claude' :
          !(provider === 'claude' ? /^[\w.:\-[\]]{1,80}$/ : /^[A-Za-z0-9][\w.:/-]{0,79}$/).test(m.id))) continue;
        const efforts = Array.isArray(m.efforts) ? ai.catalog[provider].efforts.filter(e => m.efforts.includes(e)) : null;
        unique.set(m.id, { id: m.id, label: String(m.label || m.id).slice(0, 120), efforts, default: !!m.default });
      }
      const models = [...unique.values()];
      if (!models.length) throw Error('ไม่มีรายการโมเดล');
      cache.set(provider, { models, at: Date.now() });
      return models;
    }).finally(() => pending.delete(provider));
    pending.set(provider, job);
    return job;
  }
  function levels(provider, id) {
    return cache.get(provider)?.models.find(m => id ? m.id === id : m.default || m.id === '')?.efforts;
  }
  function validate(provider, id, effort) {
    ai.validateEffort(provider, effort);
    const allowed = levels(provider, id);
    if (effort && allowed && !allowed.includes(effort)) throw Error('โมเดลนี้ไม่รองรับ Effort ที่เลือก');
  }
  // another account may see other models: drop what was read for the old one
  function forget(provider) { cache.delete(provider); }
  return { list, validate, levels, forget, cached: provider => cache.get(provider)?.models };
}
module.exports = { createModelList };
