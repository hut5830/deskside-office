'use strict';

// Only the server operator can register destinations. Never take a URL or key from a task.
const endpoints = new Map();
const catalog = {
  claude: { label: 'Claude Code', efforts: ['low', 'medium', 'high', 'xhigh', 'max'] },
  codex: { label: 'OpenAI Codex', efforts: ['low', 'medium', 'high', 'xhigh', 'max', 'ultra', 'persistent'], write: true },
  gemini: { label: 'Gemini CLI · Plan', efforts: [] },
  ollama: { label: 'Ollama · Codex CLI', efforts: [], write: true, required: true },
};
function register(id, { label, url, keyEnv, format = 'chat', efforts, modelEfforts = {}, modelsPath }) {
  if (!/^[a-z][a-z0-9_-]{0,39}$/.test(id) || id in catalog) throw Error('Invalid AI provider ID: ' + id);
  const u = new URL(url);
  if (u.username || u.password || u.search || u.hash ||
    !(u.protocol === 'https:' || (u.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(u.hostname)))) {
    throw Error('Use HTTPS or local HTTP for ' + id);
  }
  if (keyEnv && !/^OFFICE_KEY_[A-Z0-9_]+$/.test(keyEnv)) throw Error('Use OFFICE_KEY_* for ' + id);
  if (!['ollama', 'chat'].includes(format)) throw Error('Unknown API format for ' + id);
  const native = format === 'ollama';
  const levels = efforts ?? (native ? ['on', 'off', 'low', 'medium', 'high'] : ['low', 'medium', 'high']);
  if (!Array.isArray(levels) || levels.some(e => typeof e !== 'string' || !/^[a-z][a-z0-9_-]{0,19}$/.test(e))) throw Error('Invalid efforts for ' + id);
  const list = new URL(modelsPath || u.pathname.replace(native ? /\/chat\/?$/ : /\/chat\/completions\/?$/, native ? '/tags' : '/models'), u);
  if (list.origin !== u.origin || list.username || list.password || list.hash) throw Error('Invalid model list URL');
  endpoints.set(id, { url: u.href, native, keyEnv, modelEfforts, list: list.href });
  catalog[id] = { label: String(label || id), efforts: levels, http: true, required: true, host: u.host };
}
register('local', { label: 'Ollama · Direct', url: 'http://127.0.0.1:11434/api/chat', format: 'ollama' });
register('compatible', { label: 'Chat Completions API', url: process.env.OFFICE_AI_URL || 'http://127.0.0.1:1234/v1/chat/completions',
  keyEnv: process.env.OFFICE_AI_URL && process.env.OFFICE_KEY_API ? 'OFFICE_KEY_API' : undefined });

function validateEffort(provider, value) {
  if (!Object.hasOwn(catalog, provider) || (value !== '' && !catalog[provider].efforts.includes(value))) {
    throw Error('ระดับ Effort ไม่รองรับกับผู้ให้บริการนี้');
  }
}
function isHttp(provider) { return endpoints.has(provider); }

function headersFor(keyEnv) {
  const headers = { 'Content-Type': 'application/json' };
  if (keyEnv) {
    if (!process.env[keyEnv]) throw Error('ยังไม่ได้ตั้ง ' + keyEnv);
    headers.Authorization = 'Bearer ' + process.env[keyEnv];
  }
  return headers;
}
function discoveryEndpoint(provider) {
  const endpoint = endpoints.get(provider);
  if (!endpoint || endpoint.list === endpoint.url) throw Error('กรุณาระบุ modelsPath ใน ai-providers.json');
  return { ...endpoint, headers: headersFor(endpoint.keyEnv) };
}

async function complete({ provider, model, effort = '' }, messages, signal) {
  const endpoint = endpoints.get(provider);
  if (!endpoint || !model) throw Error('ตรวจชื่อ API และโมเดล');
  validateEffort(provider, effort);
  const { url, native, keyEnv } = endpoint;
  const headers = headersFor(keyEnv);
  const body = { model, messages, stream: false };
  if (effort) {
    if (native) body.think = effort === 'on' ? true : effort === 'off' ? false : effort;
    else body.reasoning_effort = effort;
  }
  const timeout = AbortSignal.timeout(240000);
  const response = await fetch(url, { method: 'POST', headers, body: JSON.stringify(body), redirect: 'error',
    signal: signal ? AbortSignal.any([signal, timeout]) : timeout });
  if (!response.ok) {
    await response.body?.cancel();
    throw Error('HTTP ' + response.status + ' · ตรวจ endpoint, API key, โมเดล และ Effort');
  }
  const data = await response.json();
  const choice = data.choices?.[0];
  const result = native ? data.message?.content : choice?.message?.content;
  if (data.error || typeof result !== 'string' || !result.trim() || data.done === false ||
      ['length', 'content_filter', 'tool_calls'].includes(choice?.finish_reason) || data.done_reason === 'length') {
    throw Error('API ไม่ได้ส่งคำตอบข้อความที่สมบูรณ์');
  }
  const usage = { input_tokens: Number(native ? data.prompt_eval_count : data.usage?.prompt_tokens) || 0,
    output_tokens: Number(native ? data.eval_count : data.usage?.completion_tokens) || 0 };
  return { provider, model, result, usage, code: 0, isError: false, cost: 0 };
}
module.exports = { catalog, register, validateEffort, isHttp, complete, discoveryEndpoint };
