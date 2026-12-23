'use strict';
// File changes made by agents: build a diff from Claude Code's Edit/MultiEdit/Write tool calls, and undo them.
// Hunks use the same shape as Claude Code's structuredPatch: { oldStart, oldLines, newStart, newLines, lines: ['-a', '+b', ' c'] }
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const MAX_HUNK_LINES = 600;
const MAX_RESTORE = 1024 * 1024;
const clipLine = (s) => (s.length > 400 ? s.slice(0, 399) + '…' : s);
function splitLines(s) {
  const a = String(s == null ? '' : s).replace(/\r\n/g, '\n').split('\n');
  if (a.length > 1 && a[a.length - 1] === '') a.pop();
  return a;
}

// A small hunk from two snippets (Edit has no line numbers, so start is a guess: 0 = unknown)
function hunkFromStrings(oldStr, newStr, start = 0) {
  const o = String(oldStr || '') ? splitLines(oldStr) : [];
  const n = String(newStr || '') ? splitLines(newStr) : [];
  let p = 0;
  while (p < o.length && p < n.length && o[p] === n[p]) p++;
  let s = 0;
  while (s < o.length - p && s < n.length - p && o[o.length - 1 - s] === n[n.length - 1 - s]) s++;
  const before = Math.min(p, 2), after = Math.min(s, 2);
  const ctxA = o.slice(p - before, p), ctxB = o.slice(o.length - s, o.length - s + after);
  const del = o.slice(p, o.length - s), add = n.slice(p, n.length - s);
  return {
    oldStart: start ? start + p - before : 0, oldLines: before + del.length + after,
    newStart: start ? start + p - before : 0, newLines: before + add.length + after,
    lines: [...ctxA.map((l) => ' ' + l), ...del.map((l) => '-' + l), ...add.map((l) => '+' + l), ...ctxB.map((l) => ' ' + l)],
  };
}

function cleanHunks(hunks) {
  let budget = MAX_HUNK_LINES, truncated = false;
  const out = [];
  for (const h of hunks || []) {
    if (!h || !Array.isArray(h.lines)) continue;
    const lines = h.lines.filter((l) => typeof l === 'string' && l[0] !== '\\');
    if (budget <= 0) { truncated = true; break; }
    if (lines.length > budget) truncated = true;
    out.push({ oldStart: h.oldStart | 0, oldLines: h.oldLines | 0, newStart: h.newStart | 0, newLines: h.newLines | 0, lines: lines.slice(0, budget).map(clipLine) });
    budget -= lines.length;
  }
  return { hunks: out, truncated };
}

// what a file held, line endings aside (null = no file)
const textHash = (s) => (s == null ? null : crypto.createHash('sha1').update(String(s).replace(/\r\n/g, '\n')).digest('hex'));

const resultOf = (r) => (r && typeof r === 'object' && !Array.isArray(r) ? r : null);

// name/input from the tool_use, result = the stream's tool_use_result (newer Claude Code) or null,
// pre = { existed, content } read just before a Write ran, used when result has nothing better
function changeFromTool(name, input, result, pre = null) {
  input = input || {};
  const res = resultOf(result);
  const file = String(input.file_path || (res && res.filePath) || '');
  if (!file) return null;
  const patch = res && Array.isArray(res.structuredPatch) && res.structuredPatch.length ? res.structuredPatch : null;
  let kind = 'edit', raw = [], undo = null;
  if (name === 'Edit') {
    raw = patch || [hunkFromStrings(input.old_string, input.new_string)];
    undo = { type: 'replace', steps: [{ find: String(input.new_string || ''), put: String(input.old_string || ''), all: !!input.replace_all }] };
  } else if (name === 'MultiEdit') {
    const edits = Array.isArray(input.edits) ? input.edits : [];
    raw = patch || edits.map((e) => hunkFromStrings(e.old_string, e.new_string));
    undo = { type: 'replace', steps: edits.map((e) => ({ find: String(e.new_string || ''), put: String(e.old_string || ''), all: !!e.replace_all })).reverse() };
  } else if (name === 'Write') {
    const created = res ? res.type === 'create' : !!(pre && pre.existed === false);
    kind = created ? 'create' : 'write';
    raw = patch || [{ oldStart: 0, oldLines: 0, newStart: 1, newLines: 0, lines: splitLines(input.content).map((l) => '+' + l) }];
    if (created) undo = { type: 'delete' };
    else if (res && typeof res.originalFile === 'string' && res.originalFile.length <= MAX_RESTORE) undo = { type: 'restore', content: res.originalFile };
    else if (patch) undo = { type: 'patch' };
    else if (pre && typeof pre.content === 'string') undo = { type: 'restore', content: pre.content };
  } else return null;
  const { hunks, truncated } = cleanHunks(raw);
  let add = 0, del = 0;
  for (const h of hunks) for (const l of h.lines) { if (l[0] === '+') add++; else if (l[0] === '-') del++; }
  return { file, tool: name, kind, hunks, add, del, truncated, undo, ts: Date.now() };
}

// The last few changed lines, for the little desk monitor
function preview(ch, n = 6) {
  const out = [];
  for (const h of ch.hunks) for (const l of h.lines) if (l[0] === '+' || l[0] === '-') out.push({ t: l[0], s: l.slice(1, 61) });
  return out.slice(-n);
}

function matchAt(lines, block, at) {
  if (at < 0 || at + block.length > lines.length) return false;
  for (let i = 0; i < block.length; i++) if (lines[at + i] !== block[i]) return false;
  return true;
}
function reversePatch(text, hunks) {
  const eol = text.includes('\r\n') ? '\r\n' : '\n';
  const lines = text.replace(/\r\n/g, '\n').split('\n');
  for (const h of hunks.slice().reverse()) {
    const now = h.lines.filter((l) => l[0] !== '-').map((l) => l.slice(1));
    const was = h.lines.filter((l) => l[0] !== '+').map((l) => l.slice(1));
    let at = h.newStart - 1;
    if (!matchAt(lines, now, at)) {
      // the file moved a little since: look for the block nearby, then anywhere
      at = -1;
      for (let d = 1; d < lines.length && at < 0; d++) {
        if (matchAt(lines, now, h.newStart - 1 - d)) at = h.newStart - 1 - d;
        else if (matchAt(lines, now, h.newStart - 1 + d)) at = h.newStart - 1 + d;
      }
      if (at < 0) return null;
    }
    lines.splice(at, now.length, ...was);
  }
  return lines.join(eol);
}

// Undo one change on in-memory content. Returns new content, null = delete the file, or throws.
function undoOne(ch, content) {
  const u = ch.undo;
  if (!u) throw new Error('ไม่มีข้อมูลพอจะย้อนการแก้นี้');
  // recorded from git (lib/git.js): undo.now = what the run left. Edited since: only its own lines are taken out, or nothing is
  if (u.now !== undefined && textHash(content) !== u.now) {
    const out = u.type === 'restore' && content != null && !ch.truncated ? reversePatch(content, ch.hunks) : null;
    if (out == null) throw new Error('ไฟล์ถูกแก้ต่อไปแล้ว ย้อนอัตโนมัติไม่ได้');
    return out;
  }
  if (u.type === 'delete') return null;
  if (content == null && ch.gone && u.type === 'restore') return u.content;   // the run deleted it
  if (content == null) throw new Error('ไฟล์ถูกลบไปแล้ว');
  if (u.type === 'restore') return u.content;
  if (u.type === 'patch') {
    const out = reversePatch(content, ch.hunks);
    if (out == null) throw new Error('ไฟล์ถูกแก้ต่อไปแล้ว ย้อนอัตโนมัติไม่ได้');
    return out;
  }
  let text = content;
  for (const s of u.steps) {
    // Claude Code keeps the file's line endings, while the strings in the tool call use \n
    const crlf = text.includes('\r\n');
    const find = crlf ? s.find.replace(/\r?\n/g, '\r\n') : s.find;
    const put = crlf ? s.put.replace(/\r?\n/g, '\r\n') : s.put;
    if (!find) throw new Error('ไม่มีข้อมูลพอจะย้อนการแก้นี้');
    if (!text.includes(find)) throw new Error('ไฟล์ถูกแก้ต่อไปแล้ว ย้อนอัตโนมัติไม่ได้');
    text = s.all ? text.split(find).join(put) : text.replace(find, () => put);
  }
  return text;
}

// do these recorded edits of one file account for all of was → now? (null = no file) No = something else changed it too, e.g. a command
function explains(changes, was, now) {
  let text = now;
  try { for (const ch of changes.slice().reverse()) text = undoOne(ch, text); } catch { return false; }
  return textHash(text) === textHash(was);
}

// Undo a list of changes (in the order they were made). All or nothing: files are only written if every step works.
function revertChanges(changes) {
  const files = new Map();
  const read = (f) => {
    if (!files.has(f)) files.set(f, fs.existsSync(f) ? fs.readFileSync(f, 'utf8') : null);
    return files.get(f);
  };
  for (const ch of changes.slice().reverse()) {
    try { files.set(ch.file, undoOne(ch, read(ch.file))); } catch (e) { return { ok: false, error: `${ch.rel || ch.file}: ${e.message}` }; }
  }
  for (const [f, content] of files) {
    if (content == null) { if (fs.existsSync(f)) fs.unlinkSync(f); } else { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, content); }
  }
  return { ok: true, files: [...files.keys()] };
}

module.exports = { changeFromTool, hunkFromStrings, cleanHunks, preview, reversePatch, revertChanges, explains, textHash };
