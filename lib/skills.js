'use strict';
// The skills installed on this computer (Claude Code skills: SKILL.md in a plugin, in ~/.claude/skills, or in the
// project's .claude/skills). Agents run without Claude Code's own skill list (about 14k tokens read again at every
// step, 13 Dec 2026) and open one through the office's MCP tool `skill` when the work calls for it.
const fs = require('fs');
const path = require('path');

const clipStr = (s, n) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);

// name and description from the frontmatter (a value may run on over indented lines: "description: >")
function front(text) {
  const m = /^---\r?\n([\s\S]*?)\r?\n---/.exec(text);
  const out = {};
  if (!m) return out;
  const lines = m[1].split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    const k = /^(name|description):\s*(.*)$/.exec(lines[i]);
    if (!k) continue;
    let v = k[2].trim();
    if (v === '' || /^[|>][-+]?$/.test(v)) {
      const more = [];
      while (i + 1 < lines.length && /^\s+\S/.test(lines[i + 1])) more.push(lines[++i].trim());
      v = more.join(' ');
    }
    out[k[1]] = v.replace(/^(['"])([\s\S]*)\1$/, '$2').trim();
  }
  return out;
}

function dirSkills(dir, prefix, out) {
  let ents;
  try { ents = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
  for (const d of ents) {
    if (!d.isDirectory() || d.name.startsWith('.')) continue;
    const file = path.join(dir, d.name, 'SKILL.md');
    let text;
    try { text = fs.readFileSync(file, 'utf8'); } catch { continue; }
    const f = front(text);
    const base = String(f.name || d.name).trim() || d.name;
    const name = prefix ? `${prefix}:${base}` : base;
    if (!out.some((s) => s.name === name)) out.push({ name, desc: clipStr(String(f.description || '').replace(/\s+/g, ' '), 240), file, dir: path.join(dir, d.name) });
  }
}

// plugins: [{ name, path }] as Claude Code loaded them for this folder (its init message) or as `claude plugin list` gives them
function scanSkills({ plugins = [], home = '', cwd = '' } = {}) {
  const out = [];
  for (const p of plugins) if (p && p.path && p.name) dirSkills(path.join(p.path, 'skills'), p.name, out);
  if (home) {
    const own = path.join(home, '.claude', 'skills');
    dirSkills(own, '', out);
    // skills synced from claude.ai: ~/.claude/skills/synced/<bucket>/<skill>/SKILL.md, named anthropic-skills:<skill>.
    // One bucket per account signed in here over time: only the one synced last is the live one
    const synced = path.join(own, 'synced');
    let buckets = [];
    try { buckets = fs.readdirSync(synced, { withFileTypes: true }).filter((d) => d.isDirectory() && !d.name.startsWith('.')); } catch { /* none */ }
    const when = (b) => {
      try { return Number(JSON.parse(fs.readFileSync(path.join(synced, b.name, 'manifest.json'), 'utf8')).lastUpdated) || 0; } catch { /* no manifest */ }
      try { return fs.statSync(path.join(synced, b.name)).mtimeMs; } catch { return 0; }
    };
    const live = buckets.sort((a, b) => when(b) - when(a))[0];
    if (live) dirSkills(path.join(synced, live.name), 'anthropic-skills', out);
  }
  if (cwd) dirSkills(path.join(cwd, '.claude', 'skills'), '', out);
  return out.sort((a, b) => a.name.localeCompare(b.name));
}

// "figma-use" finds "figma:figma-use"; the full name always wins
function findSkill(list, name) {
  const n = String(name || '').trim().replace(/^\//, '').toLowerCase();
  if (!n) return null;
  return list.find((s) => s.name.toLowerCase() === n) || list.find((s) => s.name.toLowerCase().split(':').pop() === n) || null;
}

// the names, grouped by plugin so a plugin with many skills is said once: "figma (figma-use, figma-spec)"
function skillNames(list) {
  const groups = new Map();
  for (const s of list) {
    const [pre, rest] = s.name.includes(':') ? s.name.split(/:(.*)/s) : ['', s.name];
    if (!groups.has(pre)) groups.set(pre, []);
    groups.get(pre).push(rest);
  }
  const parts = [];
  for (const [pre, names] of groups) {
    if (!pre) parts.push(...names);
    else if (names.length === 1 && names[0] === pre) parts.push(pre);
    else parts.push(`${pre} (${names.join(', ')})`);
  }
  return parts.join(', ');
}

// a file of the skill (its references, scripts): only inside the skill's own folder
function skillFile(skill, rel) {
  const p = path.resolve(skill.dir, String(rel || ''));
  if (p !== skill.dir && !p.startsWith(skill.dir + path.sep)) return null;
  try { return fs.statSync(p).isFile() ? { path: p, text: fs.readFileSync(p, 'utf8') } : null; } catch { return null; }
}

module.exports = { scanSkills, findSkill, skillNames, skillFile, front };
