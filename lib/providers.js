'use strict';
const path = require('node:path');
const fs = require('node:fs');
const { spawn, execFile } = require('node:child_process');

// Explorer's PATH usually does not include the versioned Codex Desktop package.
// Ask Windows for the current user's package and cache only a working executable.
let desktopCli, locatingDesktop;
function findDesktopCli() {
  if (desktopCli && fs.existsSync(desktopCli)) return Promise.resolve(desktopCli);
  if (!locatingDesktop) {
    const ps = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
    // A desktop launcher can inherit a restricted PowerShell module path. Prefer the
    // running Store package when available and use the registered package otherwise.
    const query = [
      '[Console]::OutputEncoding = [Text.Encoding]::UTF8',
      "$cli = Get-Process -Name Codex -ErrorAction SilentlyContinue | Select-Object -ExpandProperty Path -ErrorAction SilentlyContinue | Where-Object { $_ -like '*\\WindowsApps\\OpenAI.Codex_*\\app\\resources\\codex.exe' } | Select-Object -First 1",
      'if ($cli) { $cli; exit 0 }',
      "$root = Get-AppxPackage -Name OpenAI.Codex -ErrorAction SilentlyContinue | Select-Object -First 1 -ExpandProperty InstallLocation",
      "if ($root) { Join-Path $root 'app\\resources\\codex.exe' }",
    ].join('; ');
    locatingDesktop = new Promise(resolve => {
      execFile(ps, ['-NoProfile', '-NonInteractive', '-Command', query],
        { windowsHide: true, timeout: 10000, encoding: 'utf8' }, (error, stdout) => {
          const file = !error && stdout.trim();
          desktopCli = file && path.isAbsolute(file) && fs.existsSync(file) ? file : null;
          if (!desktopCli) console.warn('[Codex] Desktop CLI lookup:', error ? error.code || error.signal : file ? 'file unavailable' : 'no package');
          resolve(desktopCli);
        });
    }).finally(() => { locatingDesktop = null; });
  }
  return locatingDesktop;
}

// Resolve Windows shims from PATH, never from the project that the agent is inspecting.
// The file a CLI name points to on Windows (exe, cmd or bat); elsewhere spawn finds it on PATH.
async function resolveCli(bin, env) {
  if (process.platform !== 'win32') return bin;
  const dirs = path.isAbsolute(bin) ? [path.dirname(bin)] :
    (env.PATH || env.Path || '').split(';').map(d => d.replace(/^"|"$/g, '')).filter(path.isAbsolute);
  if (!path.isAbsolute(bin)) {
    if (env.USERPROFILE) dirs.push(path.join(env.USERPROFILE, '.local', 'bin'));
    if (env.APPDATA) dirs.push(path.join(env.APPDATA, 'npm'));
  }
  const name = path.basename(bin);
  const names = /\.(exe|cmd|bat)$/i.test(name) ? [name] : [name + '.exe', name + '.cmd', name + '.bat'];
  for (const dir of dirs) for (const file of names) {
    const full = path.join(dir, file);
    if (fs.existsSync(full)) return full;
  }
  if (/^codex(?:\.exe)?$/i.test(bin)) {
    const file = await findDesktopCli();
    if (file) return file;
  }
  throw Object.assign(new Error('CLI missing'), { code: 'ENOENT' });
}
async function launchCli(bin, args, cwd, env) {
  const opts = { cwd, env, windowsHide: true };
  if (process.platform !== 'win32') return spawn(bin, args, opts);
  const full = await resolveCli(bin, env);
  if (/\.exe$/i.test(full)) return spawn(full, args, opts);
  // Only fixed options and validated model ids reach cmd. The prompt goes over stdin.
  if (/["%\r\n]/.test(full) || args.some(a => !/^[\w. :=/-]+$/.test(a))) throw new Error('Invalid CLI arguments');
  const line = ['"' + full + '"', ...args.map(a => a.includes(' ') ? '"' + a + '"' : a)].join(' ');
  return spawn(process.env.ComSpec || 'cmd.exe', ['/d', '/s', '/c', '"' + line + '"'], { ...opts, windowsVerbatimArguments: true });
}

// Alternate CLIs use independent runs. Never pass Claude session IDs or flags to them.
const api = require('./ai-http');
const external = a => !!a.provider && a.provider !== 'claude';
const canWrite = a => ['codex', 'ollama'].includes(a.provider) && a.providerWrite === true;

function validate(provider, model) {
  if (typeof provider !== 'string' || !Object.hasOwn(api.catalog, provider)) throw new Error('ไม่รู้จักผู้ให้บริการ AI');
  if (provider === 'claude') return;
  if (model && !/^[A-Za-z0-9][\w.:/-]{0,79}$/.test(model)) throw new Error('ชื่อโมเดลไม่ถูกต้อง');
  if (api.catalog[provider].required && !model) throw new Error('ใส่ชื่อโมเดลที่ต้องการใช้');
}

function command(provider, model, write, effort) {
  const selection = model ? ['--model', model] : [];
  if (provider === 'gemini') {
    return [process.env.GEMINI_BIN || 'gemini', ['--approval-mode', 'plan', '--output-format', 'json', ...selection, '-p', 'Follow the instructions provided on stdin.']];
  }
  if (!['codex', 'ollama'].includes(provider)) throw new Error('ต้องใช้ Codex หรือ Ollama');
  const local = provider === 'ollama' ? ['--oss', '--local-provider', 'ollama'] : [];
  return [process.env.CODEX_BIN || 'codex', ['exec', '--json', '--ephemeral', '--skip-git-repo-check',
    '--sandbox', write ? 'workspace-write' : 'read-only', ...local, ...selection,
    ...(effort ? ['-c', 'model_reasoning_effort=' + effort] : []), '-']];
}

function parseGemini(data) {
  const j = JSON.parse(data);
  if (j.error) throw new Error(j.error.message || 'Gemini CLI failed');
  const usage = { input_tokens: 0, output_tokens: 0 };
  for (const m of Object.values(j.stats?.models || {})) {
    usage.input_tokens += Number(m.tokens?.prompt) || 0;
    usage.output_tokens += Number(m.tokens?.candidates) || 0;
  }
  return { result: j.response, usage };
}

function codexEvent(out, j, activity) {
  const item = j.item;
  if (j.type === 'item.started' && item?.type === 'command_execution') activity('กำลังรันคำสั่ง');
  if (j.type === 'item.completed' && item?.type === 'agent_message') out.result = item.text;
  if (j.type === 'turn.completed') {
    const u = j.usage || {};
    out.usage = { input_tokens: Math.max(0, (u.input_tokens || 0) - (u.cached_input_tokens || 0)),
      cache_read_input_tokens: u.cached_input_tokens || 0, output_tokens: u.output_tokens || 0 };
    out.complete = true;
  }
  if (j.type === 'turn.failed') out.failure = j.error?.message || 'Codex failed';
  if (j.type === 'error') out.warning = j.message;
}

function runProvider({ agent, prompt, cwd, write, approve, launch, kill, activity, images }) {
  const { provider, model, effort = '' } = agent;
  const controller = new AbortController();
  const out = { provider, model: model || provider, cost: 0, result: '' };
  let child, stopped = false;
  const done = (async () => {
    if (images?.length) throw new Error('ผู้ให้บริการนี้ยังไม่รองรับภาพแนบในออฟฟิศ');
    validate(provider, model);
    if (api.catalog[provider].missing) throw new Error('ไม่พบการตั้งค่า API ใน ai-providers.json');
    api.validateEffort(provider, effort);
    if (api.isHttp(provider)) {
      return api.complete(agent, [
        { role: 'system', content: 'Text only. You have no files or tools. Never claim to have run commands or changed files. Ask for the necessary context if missing.' },
        { role: 'user', content: prompt },
      ], controller.signal);
    }
    const [bin, args] = command(provider, model, write, effort);
    if (write && (await approve()).behavior !== 'allow') throw new Error('ไม่ได้รับอนุญาตให้ทำงานแบบแก้ไฟล์');
    if (stopped) throw new Error('หยุดงานแล้ว');
    child = await launch(bin, args, cwd);
    if (stopped) kill(child);
    const gemini = provider === 'gemini';
    let buf = '', err = '';
    const code = await new Promise((resolve, reject) => {
      child.once('error', reject);
      child.once('close', resolve);
      child.stdin.on('error', e => { if (e.code !== 'EPIPE') reject(e); });
      child.stderr.setEncoding('utf8').on('data', s => { err = (err + s).slice(-1600); });
      child.stdout.setEncoding('utf8').on('data', s => {
        buf += s;
        if (buf.length > 16 * 1024 * 1024) {
          kill(child);
          reject(new Error('ผลลัพธ์จาก CLI มีขนาดใหญ่เกินไป'));
          return;
        }
        if (gemini) return;
        const lines = buf.split('\n');
        buf = lines.pop();
        for (const line of lines) {
          if (!line.trim()) continue;
          try { codexEvent(out, JSON.parse(line), activity); } catch { /* ignore CLI banners */ }
        }
      });
      const policy = write ? 'Workspace writes are enabled for this run.' :
        'Read-only. Give advice or a plan. Do not change files or claim to have implemented changes.';
      child.stdin.end(policy + '\n' + prompt);
    });
    if (gemini && buf.trim()) {
      try { Object.assign(out, parseGemini(buf)); } catch (e) { out.failure = e instanceof SyntaxError ? err || 'Gemini CLI ไม่ได้ส่ง JSON' : e.message; }
    } else if (!gemini && buf.trim()) {
      try { codexEvent(out, JSON.parse(buf), activity); } catch { /* incomplete output */ }
    }
    if (code !== 0 || stopped || out.failure || (!gemini && !out.complete) || !out.result?.trim()) {
      throw new Error(out.failure || out.warning || err || 'ไม่ได้รับคำตอบที่สมบูรณ์จาก CLI');
    }
    return { ...out, code: 0, isError: false };
  })().catch(e => ({ ...out, code: stopped ? 143 : 1, isError: true, result: '',
    stderr: provider + ' · ' + (e.code === 'ENOENT' ? 'ไม่พบ CLI โปรดตรวจการติดตั้งและ PATH' : e.message) }));
  return { done, stop() { stopped = true; controller.abort(); if (child) kill(child); } };
}

module.exports = { external, canWrite, validate, runProvider, launchCli, resolveCli, ...api };
