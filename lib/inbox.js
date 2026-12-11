'use strict';
/* Task sources: how to read another system's task list and turn it into inbox items.
   A source is a "recipe": data, not code. The bookmark button you press on that site runs request (with the page's own
   login token, read-only GET) and posts the raw JSON here; normalize() picks the items out of it with the paths below.
   Nothing is ever sent back to the source. A new site = a new recipe. */

// the recipes that come with the app: copied once into data/inbox.json (inbox.custom) on start, and live there from then on.
// None ship by default: teach a site from its task page (the extension's "สอนเว็บนี้") and the AI writes its recipe.
const SOURCES = {};

// every value at a path: "a.b" walks keys, "*" spreads an array (or object values); a field like "12,34" splits on commas
function pickAll(obj, path) {
  let cur = [obj];
  for (const k of String(path || '').split('.').filter(Boolean)) {
    const next = [];
    for (const v of cur) {
      if (v == null) continue;
      if (k === '*') { if (Array.isArray(v)) next.push(...v); else if (typeof v === 'object') next.push(...Object.values(v)); }
      else if (typeof v === 'object' && k in v) next.push(v[k]);
    }
    cur = next;
  }
  return cur.filter((v) => v != null);
}
const pick1 = (obj, path) => (path ? pickAll(obj, path)[0] : undefined);   // no path = no value (not the whole item)
const fill = (tpl, vars, enc = false) => String(tpl || '').replace(/\{(\w+)\}/g, (_, k) => { const v = vars[k] == null ? '' : String(vars[k]); return enc ? encodeURIComponent(v) : v; });
const asText = (v) => (v == null ? '' : typeof v === 'object' ? JSON.stringify(v) : String(v));
/* a task's link from a template of its fields ("https://site/tasks/{project_id}?task_id={id}"): a field the task
   doesn't have = no link (a half-filled link opens the wrong page and would make tasks look like duplicates) */
const cleanLinkTpl = (s) => { s = String(s || '').trim(); return /^https?:\/\/[^\s"'<>]+$/i.test(s) && s.length <= 400 ? s : ''; };
function fillLink(tpl, vars) {
  let ok = true;
  const out = String(tpl || '').replace(/\{(\w+)\}/g, (_, k) => { const v = vars[k] == null || typeof vars[k] === 'object' ? '' : String(vars[k]).trim(); if (!v) ok = false; return encodeURIComponent(v); });
  return ok ? out.slice(0, 400) : '';
}
// the plain fields of a task (for the link template's {field} list and its example in the setup)
const plainFields = (o) => Object.fromEntries(Object.entries(o || {}).filter(([k, v]) => /^\w{1,40}$/.test(k) && v != null && typeof v !== 'object' && String(v).trim()).slice(0, 40).map(([k, v]) => [k, String(v).slice(0, 80)]));

function test(item, cond, params) {
  if (cond.any) return cond.any.some((c) => test(item, c, params));
  const vals = pickAll(item, cond.path).flatMap((v) => (typeof v === 'string' && v.includes(',') ? v.split(',') : [v])).map((v) => asText(v).trim());
  if ('is' in cond) return vals.includes(fill(cond.is, params));
  if ('has' in cond) return vals.includes(fill(cond.has, params));
  // not equal / not among: an empty field passes (nothing there is not that value)
  if ('not' in cond) return !vals.includes(fill(cond.not, params));
  // dates, inclusive, on Thai calendar days: a task without a readable date doesn't pass
  if ('before' in cond || 'after' in cond) {
    const ds = vals.map(day).filter(Boolean);
    if (!ds.length) return false;
    const lo = 'after' in cond ? dayOf(fill(cond.after, params)) : '', hi = 'before' in cond ? dayOf(fill(cond.before, params)) : '';
    return ds.some((d) => (!lo || d >= lo) && (!hi || d <= hi));
  }
  return vals.length > 0;
}
/* a day in a condition: a date, or one that moves with the calendar each time it is read (Thai time):
   today, today+7, today-1, week_start / week_end (Monday / Sunday of this week), month_start / month_end */
const bkkToday = (now = new Date()) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Bangkok' }).format(now);
const addDays = (ymdStr, n) => { const [y, m, d] = ymdStr.split('-').map(Number); return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10); };
function dayOf(tok, now) {
  const t = String(tok || '').trim().toLowerCase().replace(/\s+/g, '');
  const today = bkkToday(now);
  const m = /^today([+-]\d{1,3})?$/.exec(t);
  if (m) return addDays(today, Number(m[1] || 0));
  const wd = (new Date(`${today}T00:00:00Z`).getUTCDay() + 6) % 7;   // 0 = Monday
  if (t === 'week_start') return addDays(today, -wd);
  if (t === 'week_end') return addDays(today, 6 - wd);
  if (t === 'month_start') return `${today.slice(0, 8)}01`;
  if (t === 'month_end') { const [y, mo] = today.split('-').map(Number); return new Date(Date.UTC(y, mo, 0)).toISOString().slice(0, 10); }
  return day(tok);
}
const DAY_TOKEN = /^(today([+-]\d{1,3})?|week_(start|end)|month_(start|end))$/i;

const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
function htmlText(s) {
  return String(s || '')
    .replace(/<\s*(br|\/p|\/div|\/li|\/h\d)\b[^>]*>/gi, '\n')
    .replace(/<\s*li\b[^>]*>/gi, '- ')
    .replace(/<[^>]+>/g, '')
    .replace(/&(#\d+|#x[0-9a-f]+|\w+);/gi, (m, e) => (e[0] === '#' ? String.fromCodePoint(e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : +e.slice(1)) : ENT[e.toLowerCase()] ?? m))
    .replace(/[ \t]+/g, ' ')
    .replace(/ *\n */g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}
/* a date in any of the ways task sites write it → 2026-11-20 ('' when it can't be read):
   2026-11-20T…, 20/11/2026, 20-11-2569, 20/11/69 (Buddhist years), 19 พ.ย. 2569, 19 พฤศจิกายน, Nov 19, 2026, 19 Nov 2026 */
const MONTHS = {
  มค: 1, มกราคม: 1, กพ: 2, กุมภาพันธ์: 2, มีค: 3, มีนาคม: 3, เมย: 4, เมษายน: 4, พค: 5, พฤษภาคม: 5, มิย: 6, มิถุนายน: 6,
  กค: 7, กรกฎาคม: 7, สค: 8, สิงหาคม: 8, กย: 9, กันยายน: 9, ตค: 10, ตุลาคม: 10, พย: 11, พฤศจิกายน: 11, ธค: 12, ธันวาคม: 12,
  jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, sept: 9, oct: 10, nov: 11, dec: 12,
};
const monthOf = (w) => { const k = String(w || '').toLowerCase().replace(/\./g, ''); return MONTHS[k] || MONTHS[k.slice(0, 3)] || 0; };
const yearOf = (y) => { let n = +y; if (!y) n = new Date().getFullYear(); else if (n < 100) n = n >= 40 ? 2500 + n : 2000 + n; return n > 2400 ? n - 543 : n; };
const ymd = (y, mo, d) => (mo >= 1 && mo <= 12 && d >= 1 && d <= 31 ? `${y}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}` : '');
const day = (v) => {
  const s = asText(v).trim();
  let m = /(?:^|\D)(\d{4})-(\d{1,2})-(\d{1,2})(?!\d)/.exec(s);
  if (m) return ymd(yearOf(m[1]), +m[2], +m[3]);
  m = /(?:^|\D)(\d{1,2})[/.-](\d{1,2})[/.-](\d{4}|\d{2})(?!\d)/.exec(s);
  if (m) return ymd(yearOf(m[3]), +m[2], +m[1]);
  for (const x of s.matchAll(/(?:^|\D)(\d{1,2})\s*([ก-๙.]{2,12}|[A-Za-z]{3,9}\.?)(?=\s*,?\s*(\d{4}|\d{2})?(?!\d))/g)) {   // 19 พ.ย. 2569 / 19 Nov 2026
    if (monthOf(x[2])) return ymd(yearOf(x[3]), monthOf(x[2]), +x[1]);
  }
  for (const x of s.matchAll(/\b([A-Za-z]{3,9})\.?\s+(\d{1,2}),?\s*(\d{4})?(?!\d)/g)) {                              // Nov 19, 2026
    if (monthOf(x[1])) return ymd(yearOf(x[3]), monthOf(x[1]), +x[2]);
  }
  return '';
};
// a regex the AI wrote (a few hundred characters at most); one that doesn't compile is no regex
const reCache = new Map();
function reOf(src, flags = 'i') {
  const k = flags + '|' + src;
  if (!reCache.has(k)) { let r = null; try { r = typeof src === 'string' && src && src.length <= 200 ? new RegExp(src, flags) : null; } catch { r = null; } reCache.set(k, r); }
  return reCache.get(k);
}
// a stable id for a task the site shows without one (its title)
const hashId = (s) => { let h = 2166136261; for (const c of String(s)) { h ^= c.codePointAt(0); h = Math.imul(h, 16777619) >>> 0; } return 'h' + h.toString(36); };
const OUT_FIELDS = ['id', 'title', 'detail', 'project', 'due', 'start', 'priority', 'status', 'kind', 'url'];

// the raw JSON a source sent → [{ extId, title, detail, url, project, due, start, priority, status, kind, checklist }]
/* the values of one item before they become an inbox item: what the map points at, then the recipe's own fixes —
   extract: { field: { from: field or path, re } } takes a piece out of a text (the id inside "[DEV-311] แก้…"),
   strip: { field: re } takes a piece away (the id out of that title). Fixed names can be filtered on (keep). */
function itemValues(src, it) {
  const m = src.map;
  const v = {};
  for (const k of OUT_FIELDS) { const p = k === 'url' ? m.urlPath : m[k]; v[k] = p ? asText(pick1(it, p)) : ''; }
  for (const [k, x] of Object.entries(src.extract || {})) {
    const re = reOf(x && x.re);
    if (!re) continue;
    const text = x.from in v ? v[x.from] : asText(pick1(it, x.from));
    const hit = re.exec(String(text).slice(0, 5000));
    v[k] = hit ? String(hit[1] !== undefined ? hit[1] : hit[0]).trim() : '';
  }
  for (const [k, r] of Object.entries(src.strip || {})) {
    const re = reOf(r, 'gi');
    if (re && k in v) v[k] = String(v[k]).replace(re, ' ').replace(/\s+/g, ' ').replace(/^[\s\-–—:|,·]+|[\s\-–—:|,·]+$/g, '').trim();
  }
  return v;
}
// many sites only flag a deleted task (is_delete / is_active / deleted_at) and keep sending it: treat it as no longer there
const T = (x) => x === true || x === 1 || /^(true|1|y|yes)$/i.test(String(x ?? '').trim());
const F = (x) => x === false || x === 0 || /^(false|0|n|no)$/i.test(String(x ?? '').trim());
function softDeleted(it) {
  if (!it || typeof it !== 'object' || Array.isArray(it)) return false;
  return ['is_delete', 'is_deleted', 'isDeleted', 'deleted'].some((k) => k in it && T(it[k]))
    || ['is_active', 'isActive', 'active'].some((k) => k in it && F(it[k]))
    || ['deleted_at', 'deletedAt'].some((k) => it[k] != null && String(it[k]).trim() !== '');
}
function normalize(src, params, data) {
  const m = src.map;
  const out = [];
  const seen = new Set();
  // an API read page by page arrives as { __pages: [one answer per page] }
  const roots = data && Array.isArray(data.__pages) ? data.__pages : [data];
  // a path that ends at the list itself ("data.tasks.nodes" for "data.tasks.nodes.*") still means its items
  for (const it of roots.flatMap((r) => pickAll(r, src.items)).flatMap((x) => (Array.isArray(x) && x.every((y) => y && typeof y === 'object' && !Array.isArray(y)) ? x : [x]))) {
    if (!it || typeof it !== 'object') continue;
    const v = itemValues(src, it);
    // conditions read the item itself; a name it doesn't have falls back to the fixed values (status cut out of a text)
    const fixed = Object.fromEntries([...Object.keys(src.extract || {}), ...Object.keys(src.strip || {})].map((k) => [k, v[k]]));
    const view = Array.isArray(it) ? it : Object.assign({}, v, it, fixed);
    if (softDeleted(it) || !(src.keep || []).every((c) => test(view, c, params))) continue;
    // no title on the site: the first line of its detail (a task box with only a description is still a task)
    const title = (String(v.title).trim() || String(m.html ? htmlText(v.detail) : v.detail).split('\n').map((s) => s.trim()).find(Boolean) || '').replace(/\s+/g, ' ').trim();
    const extId = String(v.id).trim() || (title ? hashId(title) : '');   // no id on the site: one made from the title
    if (!extId || !title || seen.has(extId)) continue;
    seen.add(extId);
    if (!out.length) Object.defineProperty(out, 'fields', { value: plainFields(Array.isArray(it) ? v : view) });
    const detail = m.html ? htmlText(v.detail) : String(v.detail);
    const raw = String(v.priority).trim().toLowerCase();
    const checklist = m.checklist ? pickAll(it, m.checklist.path).filter((c) => c && typeof c === 'object')
      .map((c) => ({ label: asText(pick1(c, m.checklist.label)).trim().slice(0, 200), done: !!pick1(c, m.checklist.done) })).filter((c) => c.label).slice(0, 30) : [];
    out.push({
      extId: extId.slice(0, 80),
      title: title.slice(0, 200),
      detail: detail.slice(0, 3000),
      // no link on the row = no link (not the list page itself: every task would share it and count as duplicates)
      // (the row's own link first; else the site's link template, which you can set in the setup, else the recipe's)
      url: (m.urlPath || (src.extract && src.extract.url)) && String(v.url).trim() ? absUrl(v.url, src.page) : src.link ? fillLink(src.link, view) : m.url ? fillLink(m.url, view) : '',
      project: String(v.project).trim().slice(0, 120),
      due: day(v.due),
      start: day(v.start),
      priority: (src.priority || {})[raw] || 'normal',
      priorityText: raw ? String(v.priority).trim().slice(0, 30) : '',
      status: String(v.status).trim().slice(0, 40),
      kind: String(v.kind).trim().slice(0, 30),
      checklist,
    });
  }
  return out;
}

const absUrl = (u, base) => { try { const x = new URL(u, base); return /^https?:$/.test(x.protocol) ? x.href.slice(0, 400) : ''; } catch { return ''; } };

// what the bookmark button needs to know (no secrets; the recipe's paths stay on the server)
/* a recipe's filter in words, for the settings: [{ label, vals, not }] per field ("สถานะ": To Do, DEV In-Progress),
   the field named by what the recipe maps it to (status → สถานะ), else its own name */
const FIELD_TH = { status: 'สถานะ', project: 'โปรเจกต์', due: 'กำหนดส่ง', start: 'วันเริ่ม', priority: 'ความสำคัญ', kind: 'ประเภท', title: 'ชื่องาน' };
const DAY_TH = (v) => String(v).replace(/^today$/, 'วันนี้').replace(/^today([+-]\d+)$/, 'วันนี้ $1 วัน').replace('week_start', 'ต้นสัปดาห์').replace('week_end', 'สิ้นสัปดาห์').replace('month_start', 'ต้นเดือน').replace('month_end', 'สิ้นเดือน');
function keepWords(keep, map = {}) {
  const name = (p) => { const k = Object.keys(FIELD_TH).find((f) => map[f] === p); return k ? FIELD_TH[k] : p; };
  const out = [];
  const add = (path, v, not) => { const label = name(path); let g = out.find((x) => x.label === label && x.not === not); if (!g) out.push(g = { label, vals: [], not }); if (!g.vals.includes(v)) g.vals.push(v); };
  const one = (c) => {
    if (!c) return;
    if (c.any) return c.any.forEach(one);
    if ('is' in c) add(c.path, String(c.is), false);
    else if ('has' in c) add(c.path, String(c.has), false);
    else if ('not' in c) add(c.path, String(c.not), true);
    else if ('before' in c || 'after' in c) add(c.path, [c.after ? `ตั้งแต่ ${DAY_TH(c.after)}` : '', c.before ? `ถึง ${DAY_TH(c.before)}` : ''].filter(Boolean).join(' '), false);
  };
  (keep || []).forEach(one);
  return out;
}
const sourcePublic = (src, values = {}) => ({
  id: src.id, name: src.name, host: src.host, page: src.page, learned: !!src.learned, type: src.type || 'api', at: src.at || 0,
  keep: keepWords(src.keep, src.map),   // what its filter keeps, in words
  want: src.want || '',   // what you asked this site for (when it was taught; an "ai" site asks it on every pull)
  params: Object.entries(src.params || {}).map(([k, p]) => ({ key: k, label: p.label, hint: p.hint || '', value: values[k] || '', num: /^\^\\d/.test(p.re || '') })),
  request: src.request ? { url: src.request.url, auth: src.request.auth || null, credentials: src.request.credentials || '' } : null,
  dom: src.dom || null,
  // the link each task gets: set by you, or the recipe's own template; rowLink = the rows carry their own link
  link: src.link || (src.map && src.map.url) || '', rowLink: !!((src.map && src.map.urlPath) || (src.extract && src.extract.url)),
});

/* ---------- learning a new site ----------
   Teaching runs on the site's task page and sends: the JSON calls the page made (recorded as the page made them when the
   extension may reload the page, else read again with GET; samples cut short; how each was let in: same-origin / cookie /
   a bearer token found in storage, by key name only, the token itself never leaves the page), a trimmed copy of the page's
   HTML and its visible text. Claude reads that once and drafts a recipe; checkLearned() keeps it inside what was captured,
   and the preview runs it on the samples. A page too irregular for a recipe gets type "ai": Claude reads it on each pull. */

const DOM_FIELDS = ['id', 'title', 'detail', 'url', 'status', 'due', 'project', 'priority', 'kind'];
const DOM_ATTR_RE = /^(href|title|id|value|aria-label|datetime|data-[\w-]{1,40})$/i;
// what an "ai" recipe gets back from Claude on each pull, already filtered to what you want
const AI_MAP = { id: 'id', title: 'title', detail: 'detail', project: 'project', due: 'due', priority: 'priority', status: 'status', kind: 'kind', urlPath: 'url' };

const LEARN_SYSTEM = 'You read captures of a task-tracking web page and write a JSON recipe that extracts the user\'s tasks from it. Answer with the JSON object only.';
function learnPrompt(capture, want, prev, note) {
  return `เป้าหมาย: ดึงรายการงานจากหน้าเว็บนี้ เฉพาะ "${want}"
ตอบเป็น JSON object เดียว (ไม่มีข้อความอื่น) แบบใดแบบหนึ่งในสามแบบ:

1) แบบ API (ดีที่สุด ใช้เมื่อมี endpoint ใน endpoints ที่มีรายการงาน):
{"type":"api","name":"ชื่อระบบสั้นๆ","params":{...},"endpoint":<เลข i ของ endpoint>,"url":"URL ของ endpoint นั้น แก้ได้เฉพาะ query เช่น limit หรือ filter สถานะ","items":"path ไปยังแต่ละงาน ใช้ . และ * เช่น data.*.tasks.*","keep":[เงื่อนไข],"map":{"id":"path","title":"path","detail":"path หรือ ''","html":true ถ้า detail เป็น HTML,"project":"path","due":"path","start":"path","priority":"path","status":"path","kind":"path","url":"แม่แบบ URL ของงานในเว็บ ใช้ {field} ของงาน หรือ ''","urlPath":"หรือ path ที่เป็น URL ของงานอยู่แล้ว"},"pages":{"param":"ชื่อ query ที่บอกหน้า เช่น page หรือ offset","start":ค่าแรก,"step":เพิ่มทีละเท่าไหร่,"max":จำนวนหน้าสูงสุดไม่เกิน 10},"priority":{"ค่าตัวพิมพ์เล็ก":"high|normal|low"},"extract":{...},"strip":{...},"notes":"อธิบายภาษาไทย 1-3 ประโยคว่าเลือกอะไรเพราะอะไร"}
   - pages ใส่เฉพาะเมื่อตัวอย่างบอกว่ามีหลายหน้า (เช่น total มากกว่าจำนวนที่ได้ หรือมี next/hasMore) ไม่มีก็ไม่ต้องใส่
   - endpoint ที่ method เป็น POST ใช้ได้เฉพาะที่เป็นการอ่าน (GraphQL query หรือ search/list) ระบบจะส่ง body เดิมที่หน้าเว็บส่ง

2) แบบหน้าเว็บ (ใช้เมื่อไม่มี endpoint ที่ใช้ได้ แต่แต่ละงานมีโครงสร้างเหมือนกัน):
{"type":"dom","name":"...","params":{...},"items":"CSS selector ของแต่ละแถว/การ์ด/กล่องงาน","fields":{"id":{"sel":"selector ภายในแถว หรือ ''=ตัวแถว","attr":"href|data-xxx|... หรือ '' = ข้อความ"},"title":{...},"url":{...},"status":{...},"due":{...},"project":{...},"priority":{...},"assignee":{...ถ้าต้องใช้กรอง}},"keep":[เงื่อนไขที่ใช้ชื่อ field เป็น path],"priority":{...},"extract":{...},"strip":{...},"notes":"..."}
   - field อ่านตามป้ายกำกับได้: {"label":"regex ของป้าย เช่น Task No|Ref|รหัส"} = หาองค์ประกอบในแถวที่ข้อความตรงป้าย แล้วเอาค่าถัดไป (dt→dd, th/td ถัดไป หรือ "ป้าย: ค่า") ใช้เมื่อแต่ละกล่องเรียงช่องไม่เหมือนกัน
   - field อ่านจากกล่องที่ครอบแถวได้: {"up":"selector ของกล่องแม่","sel":"selector ในกล่องนั้น"} เช่น สถานะจากหัวคอลัมน์ Kanban {"up":".column","sel":"h2"}
   - เลือกเฉพาะส่วนของงานที่ต้องการด้วย selector ได้ เช่น "#col-todo .card"
   - ทุก path ใน keep ต้องเป็นชื่อ field ที่ประกาศไว้ ตั้งชื่อ field เพิ่มเองได้ เช่น assignee ค่าที่ได้คือข้อความที่ trim แล้ว

3) แบบให้ AI อ่านทุกครั้ง (ใช้เมื่อหน้าไม่มีโครงสร้างที่สม่ำเสมอพอ เช่น ข้อความล้วน หรือแต่ละงานเขียนคนละรูปแบบ จนแบบ 1 หรือ 2 ได้ข้อมูลผิด):
{"type":"ai","name":"...","params":{...},"scope":"CSS selector ของส่วนที่มีรายการงาน หรือ ''","notes":"..."}
   ทุกครั้งที่ดึง ระบบจะส่งข้อความของหน้าให้ AI แยกงาน (เสียเงินทุกครั้งที่หน้าเปลี่ยน) จึงใช้เมื่อจำเป็นเท่านั้น

เงื่อนไข keep (ทุกข้อใน keep ต้องผ่าน): {"path":"...","is":"ค่า"} = ต้องเท่ากับ, {"path":"...","has":"ค่า"} = มีค่านี้ (array หรือคั่นด้วย ,), {"path":"...","not":"ค่า"} = ต้องไม่เท่ากับ/ไม่มีค่านี้ (ช่องว่างผ่าน), {"any":[เงื่อนไข,...]} = ข้อใดข้อหนึ่ง
  วันที่: {"path":"field วันที่","before":"วัน"} = วันนั้นหรือก่อนหน้า, {"path":"...","after":"วัน"} = วันนั้นหรือหลังจากนั้น (ใส่ทั้งสองในข้อเดียวได้ = ช่วง) "วัน" = today, today+7, today-1, week_start, week_end (จันทร์/อาทิตย์ของสัปดาห์นี้), month_start, month_end หรือวันที่ YYYY-MM-DD ระบบคิดใหม่ทุกครั้งที่ดึงตามเวลาไทย งานที่ไม่มีวันที่ไม่ผ่าน
  ตัวอย่าง: "ครบกำหนดสัปดาห์นี้" {"path":"due_field","before":"week_end"}, "เลยกำหนดแล้ว" {"path":"due_field","before":"today-1"}, "ยังไม่ถึงกำหนด" {"path":"due_field","after":"today"}, "ไม่เอางานที่เสร็จ" {"path":"status_field","not":"Done"}, "ไม่เอางานที่ฉันเป็นแค่ tester" = ใช้ any กับ field dev/ผู้รับผิดชอบ ไม่ใช่ not
params = ค่าที่ผูกกับตัวผู้ใช้หรือทีมของเขา (user id, ชื่อ/อีเมล/username ผู้รับผิดชอบ, ทีม) ที่ใช้ใน query ของ url หรือในค่าของ keep ให้ประกาศ {"key":{"label":"คำอธิบายไทยสั้นๆ","value":"ค่าที่เห็นในหน้านี้"}} แล้วเขียน {key} แทนค่านั้น เช่น "?owner={user_id}&page=1" หรือ {"path":"assignee","is":"{me}"} ผู้ใช้แก้ค่าเองได้ภายหลัง (ไม่เกิน 4 ค่า key ภาษาอังกฤษตัวเล็ก ค่าที่ไม่เกี่ยวกับตัวผู้ใช้ เช่น สถานะ ไม่ต้องใส่ ไม่มีก็ไม่ต้องใส่)
extract = ดึงส่วนหนึ่งออกจากข้อความ {"ชื่อ field":{"from":"field ต้นทาง","re":"regex ที่มี group เดียว"}} เช่น รหัสที่อยู่ในชื่อ {"id":{"from":"title","re":"(DEV[-\\s]?\\d+)"}}
strip = ลบส่วนที่ไม่ใช่ออกจากค่า {"ชื่อ field":"regex"} เช่น เอารหัสออกจากชื่อ {"title":"\\[?DEV[-\\s]?\\d+\\]?"} (regex ไม่เกิน 200 ตัว ไม่มีตัวกั้น /)
- id: ใช้รหัสที่คงที่ของงาน (ไม่ใช่ลำดับ) ถ้ารหัสปนอยู่ในข้อความใช้ extract ถ้างานไม่มีรหัสเลยไม่ต้องใส่ id ระบบจะสร้างจากชื่อเอง
- title ต้องมีค่าจริงในตัวอย่าง
- "ของฉัน": ดูชื่อ/อีเมลผู้ใช้จาก text ของหน้า แล้วใช้ field ผู้รับผิดชอบ (ถ้า endpoint กรองให้แล้วด้วย query เช่น user_id ไม่ต้องกรองซ้ำ) ชื่ออาจเขียนไม่เต็มในบางงาน ให้ใช้หลายค่าใน any
- สถานะ: ใช้ค่าจริงที่เห็นในตัวอย่าง (ตัวพิมพ์ตรง) ถ้ามีหลายคำที่แปลว่ายังไม่เริ่ม ให้ใส่ทุกคำใน any
- ถ้าเป้าหมายพูดถึงสถานะ (todo, To Do, ยังไม่เริ่ม, ค้าง, กำลังทำ ฯลฯ) และงานในตัวอย่างมีมากกว่าหนึ่งสถานะ ต้องกรองเสมอ ห้ามตอบว่าไม่ต้องกรอง: ใส่ keep ที่ field สถานะ และถ้า url มี query กรองสถานะที่ว่างอยู่ (เช่น task_progress= หรือ status=) ใส่ค่าลงไปด้วย (เข้ารหัส URL เช่น To%20Do) ชื่ออย่าง include_done=false ไม่ได้แปลว่ากรองให้แล้ว
- ทุกส่วนของเป้าหมายต้องมีเงื่อนไขรองรับ (สถานะ, ของใคร/บทบาท, วันที่, โปรเจกต์, ความสำคัญ, ประเภท, สิ่งที่ไม่เอา) ส่วนไหนทำไม่ได้จากข้อมูลที่มี ให้บอกใน notes ว่าส่วนนั้นกรองไม่ได้เพราะอะไร ห้ามเงียบ
- ตัวอย่างใน endpoints ถูกตัดให้สั้น (array เหลือ 4–12 รายการ ต่อท้ายด้วย "…และอีก N") จำนวนงานจริงมากกว่าที่เห็น ตัดสินเรื่องหลายหน้าจาก total/count/next ในข้อมูล ไม่ใช่จากจำนวนในตัวอย่าง
- ลิงก์ของแต่ละงานต้องใส่เสมอถ้าหาได้ (ผู้ใช้เอาไปลงชั่วโมงงาน): api = map.urlPath ถ้างานมี URL อยู่แล้ว ไม่งั้น map.url เป็นแม่แบบ URL เต็มที่ใช้ {field} ของงาน, dom = fields.url จาก href ของแถว ดูจาก href ใน html ของหน้า (เช่น /tasks/12?task_id=345) เทียบกับค่าในงานว่าเลขไหนมาจาก field ไหน เช่น "https://site/tasks/{project_id}?task_id={id}" ใช้ host ของหน้าเว็บ (ไม่ใช่ host ของ API) หาไม่ได้จริงๆ ให้บอกใน notes ว่าไม่มีลิงก์ของงาน
- ห้ามเดา field ที่ไม่มี ใส่ '' แทน
- ถ้าดูแล้วไม่มีข้อมูลงานเลย ตอบ {"error":"เหตุผลภาษาไทย"}
${prev ? `\nสูตรรอบก่อน:\n${JSON.stringify(prev)}\nผู้ใช้ขอให้แก้: ${note || '(ไม่ได้ระบุ)'}\n` : ''}
ข้อมูลจากหน้าเว็บ:
${JSON.stringify(capture)}`;
}

const isPath = (p) => typeof p === 'string' && p.length <= 200 && /^[\w$*.\-฀-๿ ]*$/.test(p);
const isSel = (s) => typeof s === 'string' && s.length <= 300 && !/[{}<>]|javascript:/i.test(s);
const intIn = (v, lo, hi, dflt) => { const n = Math.round(Number(v)); return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : dflt; };
function cleanCond(c, depth = 0) {
  if (!c || typeof c !== 'object' || depth > 2) return null;
  if (Array.isArray(c.any)) { const any = c.any.map((x) => cleanCond(x, depth + 1)).filter(Boolean).slice(0, 8); return any.length ? { any } : null; }
  if (!isPath(c.path) || !c.path) return null;
  if ('is' in c) return { path: c.path, is: String(c.is).slice(0, 120) };
  if ('has' in c) return { path: c.path, has: String(c.has).slice(0, 120) };
  if ('not' in c || 'notHas' in c) return { path: c.path, not: String('not' in c ? c.not : c.notHas).slice(0, 120) };
  // a date bound must be a day or a calendar word (a {param} is filled in later)
  const okDay = (v) => typeof v === 'string' && (DAY_TOKEN.test(v.trim()) || /^\{\w+\}$/.test(v.trim()) || !!day(v));
  if ('before' in c || 'after' in c) {
    const o = { path: c.path }, norm = (v) => (DAY_TOKEN.test(v.trim()) ? v.trim().toLowerCase() : v.trim());
    if (okDay(c.before)) o.before = norm(c.before);
    if (okDay(c.after)) o.after = norm(c.after);
    return o.before || o.after ? o : null;
  }
  return { path: c.path };
}
const cleanPriority = (p) => Object.fromEntries(Object.entries(p && typeof p === 'object' ? p : {}).slice(0, 20)
  .filter(([, v]) => ['high', 'normal', 'low'].includes(v)).map(([k, v]) => [String(k).toLowerCase().slice(0, 40), v]));
// extract / strip from the draft: field names, a source that is a field or a path, regexes that compile
function cleanFixes(d) {
  const extract = {}, strip = {};
  const name = (k) => /^[a-z_]{1,24}$/i.test(k);
  for (const [k, x] of Object.entries(d.extract && typeof d.extract === 'object' ? d.extract : {}).slice(0, 8)) {
    if (!name(k) || !x || typeof x !== 'object') continue;
    const from = String(x.from || k), re = String(x.re || '');
    if (isPath(from) && from && reOf(re)) extract[k] = { from, re };
  }
  for (const [k, r] of Object.entries(d.strip && typeof d.strip === 'object' ? d.strip : {}).slice(0, 8)) {
    if (name(k) && reOf(String(r), 'gi')) strip[k] = String(r);
  }
  return { extract, strip };
}
/* a POST the page made may be read again only when it only reads: a GraphQL query (no mutation), or a search/list call.
   The body is the page's own, sent unchanged. */
function readOnlyPost(ep) {
  let j = null;
  try { j = JSON.parse(ep.body || ''); } catch { j = null; }
  const ops = Array.isArray(j) ? j : j ? [j] : [];
  if (ops.length && ops.every((o) => o && typeof o.query === 'string')) {
    return ops.every((o) => { const q = o.query.replace(/#[^\n]*/g, '').trim(); return !/(^|[}\s])(mutation|subscription)\b/i.test(q); });
  }
  const p = (() => { try { return new URL(ep.url).pathname; } catch { return ''; } })();
  return /(search|query|list|find|filter|board|tasks?|issues?|items|report|graphql)/i.test(p) && !/(create|update|delete|remove|save|add|edit|assign|move|close|archive|upload|import|login|logout)/i.test(p);
}

// the draft from Claude → a recipe this app will run, or an error; only what the capture showed is allowed
function checkLearned(d, capture) {
  if (!d || typeof d !== 'object') throw new Error('AI ตอบไม่เป็นสูตร');
  if (d.error) throw new Error(String(d.error).slice(0, 300));
  const host = new URL(capture.url).hostname;
  // your values (user id, your name…) as settings: {key} in the URL's query or in keep values, the value seen on the page as default
  const params = {}, defaults = {};
  for (const [k, p] of Object.entries(d.params && typeof d.params === 'object' ? d.params : {}).slice(0, 4)) {
    if (!/^[a-z][a-z0-9_]{0,23}$/.test(k) || !p || typeof p !== 'object') continue;
    const v = String(p.value == null ? '' : p.value).trim().slice(0, 120);
    if (!v) continue;
    params[k] = { label: String(p.label || k).trim().slice(0, 60) || k, hint: `ตอนสอนเห็นเป็น ${v}`.slice(0, 160), re: '^.{1,120}$' };
    defaults[k] = v;
  }
  const base = {
    id: 'web-' + host.replace(/[^a-z0-9]+/gi, '-').toLowerCase().slice(0, 40),
    name: String(d.name || host).trim().slice(0, 60) || host, host, page: capture.url.slice(0, 400), learned: true,
    keep: (Array.isArray(d.keep) ? d.keep : []).map((c) => cleanCond(c)).filter(Boolean).slice(0, 8),
    priority: cleanPriority(d.priority), notes: String(d.notes || '').slice(0, 500), ...cleanFixes(d),
  };
  if (d.type === 'ai') {
    return withParams({ ...base, type: 'ai', scope: isSel(d.scope) ? d.scope.trim() : '', items: 'items.*', keep: [], extract: {}, strip: {}, map: { ...AI_MAP } }, params, defaults, '', true);
  }
  if (d.type === 'dom') {
    if (!isSel(d.items) || !d.items.trim()) throw new Error('AI ไม่ได้ระบุ selector ของแถวงาน');
    // the usual fields, plus any the AI adds to filter on (assignee, owner…)
    const fields = {};
    const names = [...new Set([...DOM_FIELDS, ...Object.keys(d.fields || {}).filter((k) => /^[a-z_]{1,24}$/i.test(k))])].slice(0, 16);
    for (const k of names) {
      const f = (d.fields || {})[k];
      if (!f || typeof f !== 'object') continue;
      const sel = isSel(f.sel) ? f.sel : '', attr = String(f.attr || '');
      if (attr && !DOM_ATTR_RE.test(attr)) continue;
      const fld = { sel, attr };
      if (f.label && reOf(String(f.label))) fld.label = String(f.label).slice(0, 120);   // the value next to this label
      if (f.up && isSel(f.up)) fld.up = f.up;                                            // read inside the box around the row
      fields[k] = fld;
    }
    if (!fields.title && !base.extract.title) throw new Error('AI ไม่ได้ระบุว่าชื่องานอยู่ตรงไหน');
    if (!fields.id && !base.extract.id && fields.url) fields.id = fields.url;   // no id at all: one is made from the title
    return withParams({
      ...base, type: 'dom', dom: { items: d.items.trim(), fields }, items: 'items.*',
      map: { id: 'id', title: 'title', detail: 'detail', project: 'project', due: 'due', priority: 'priority', status: 'status', kind: 'kind', urlPath: 'url' },
    }, params, defaults, '');
  }
  const ep = (capture.endpoints || [])[Number(d.endpoint)];
  if (!ep) throw new Error('AI เลือก endpoint ที่ไม่มีอยู่');
  const method = ep.method === 'POST' ? 'POST' : 'GET';
  if (method === 'POST' && !readOnlyPost(ep)) throw new Error('API ที่ AI เลือกส่งข้อมูลแบบ POST ที่อาจแก้ข้อมูลในเว็บ ใช้ไม่ได้ บอก AI ให้อ่านจากหน้าเว็บแทน');
  // the URL may differ from what the page called only in its query (a bigger limit, a status filter)
  // ({key} only in the query: filled with the defaults it must still be that endpoint)
  let url = ep.url;
  const tpl = String(d.url || ep.url);
  try {
    const a = new URL(ep.url), b = new URL(fill(tpl, defaults, true));
    const braces = tpl.includes('{');
    if (a.origin === b.origin && a.pathname === b.pathname && (!braces || (!tpl.split('?')[0].includes('{') && /^https?:\/\/[^\s"'<>]+$/i.test(tpl) && tpl.length <= 1000))) url = braces ? tpl : b.href;
  } catch { /* keep the captured one */ }
  if (!/^https:\/\//i.test(url) && !/^http:\/\/(127\.0\.0\.1|([\w-]+\.)*localhost)[:/]/i.test(url)) throw new Error('endpoint ต้องเป็น https');
  const how = String(ep.how || '');
  const auth = how.startsWith('bearer|') ? { storage: how.split('|')[1] === 'sessionStorage' ? 'sessionStorage' : 'localStorage', key: how.split('|').slice(2).join('|').slice(0, 120), scheme: 'Bearer' } : null;
  const m = d.map && typeof d.map === 'object' ? d.map : {};
  const map = {};
  for (const k of ['id', 'title', 'detail', 'project', 'due', 'start', 'priority', 'status', 'kind', 'urlPath']) if (isPath(m[k]) && m[k]) map[k] = m[k];
  if (typeof m.url === 'string' && /^https?:\/\/[^\s"'<>]+$/i.test(m.url) && m.url.length <= 400) map.url = m.url;
  if (m.html) map.html = true;
  if (!map.title && !base.extract.title) throw new Error('AI ไม่ได้ระบุว่าชื่องานอยู่ตรงไหน');
  if (!isPath(d.items) || !d.items) throw new Error('AI ไม่ได้ระบุว่ารายการงานอยู่ตรงไหน');
  // page by page: one query value that moves (page=1,2,3 or offset=0,50,100), at most 10 calls
  const pg = d.pages && typeof d.pages === 'object' ? d.pages : null;
  const pages = pg && /^[\w.\-[\]]{1,40}$/.test(String(pg.param || '')) ? { param: String(pg.param), start: intIn(pg.start, 0, 1e6, 1), step: intIn(pg.step, 1, 1000, 1), max: intIn(pg.max, 2, 10, 5) } : null;
  const request = { url, auth, credentials: how === 'cookie' ? 'include' : '' };
  if (method === 'POST') Object.assign(request, { method, body: String(ep.body || '').slice(0, 8000), ctype: String(ep.ctype || 'application/json').slice(0, 80) });
  return withParams({ ...base, type: 'api', request, items: d.items, map, pages, endpoint: Number(d.endpoint) }, params, defaults, url);
}
// keep only the params the recipe uses (an "ai" recipe keeps all: they tell the AI who you are);
// a {key} with no param would always be empty, so the draft goes back to the AI
function withParams(r, params, defaults, url, keepAll = false) {
  const used = JSON.stringify(r.keep) + url;
  const refs = [...used.matchAll(/\{(\w+)\}/g)].map((m) => m[1]);
  const bad = refs.find((k) => !params[k]);
  if (bad) throw new Error(`AI ใช้ค่า {${bad}} ที่ไม่ได้ประกาศไว้ใน params`);
  r.params = {}; r.defaults = {};
  for (const k of Object.keys(params)) if (keepAll || refs.includes(k)) { r.params[k] = params[k]; r.defaults[k] = defaults[k]; }
  return r;
}

module.exports = { keepWords, SOURCES, normalize, pickAll, htmlText, fill, fillLink, cleanLinkTpl, day, hashId, sourcePublic, learnPrompt, LEARN_SYSTEM, checkLearned, AI_MAP, cleanCond };
