'use strict';
/* QA test mode: one message holding several tests becomes one run per test (each starts a fresh conversation, so the
   context of test 1 is not carried through tests 2 and 3). No AI call: the list is read from the text itself.
   Understood: "1." "1)" "(1)" "1:" "1 -" "#1" "No.1" "ข้อ 1" "งานที่ 1" "เคส 1" "Task 1" "Test case 1" "TC-01" "1️⃣" "๑."
   (also under "## " headings and **bold**), and "-" "*" "•" "☐" "- [ ]" bullets. Numbers must run 1, 2, 3...
   One per line, or inline on one line (an AI's [[SEND @qa: ...]] usually comes as one line).
   Not split: "ไม่ต้องแยก" in the message, an intro that says these are steps ("ขั้นตอน", "steps"), fewer than 2 or more
   than MAX items. Lines indented under an item stay with it; a paragraph after the list goes with every part. */
const MAX = 10;
const NO_SPLIT = /ไม่ต้องแยก|ไม่ต้องแบ่ง|ห้ามแยก|ห้ามแบ่ง|รวมเป็นงานเดียว|ทำรวดเดียว|no[ -]?split/i;
const STEPS = /ขั้นตอน|วิธีทำ|ตามลำดับ|\bsteps?\b|step[ -]by[ -]step/i;
const TH = '๐๑๒๓๔๕๖๗๘๙';
const num = (s) => Number(String(s).replace(/[๐-๙]/g, (d) => TH.indexOf(d)));
const N = '([0-9๐-๙]{1,2})';
const LABEL = '(?:ข้อ(?:ที่)?|งาน(?:ที่)?|เคส(?:ที่)?|กรณี(?:ที่)?|ทดสอบ(?:ข้อ)?(?:ที่)?|test\\s*case|test|task|case|item|tc|no\\.?)';
// a marker at the start of a line: [kind, regex] (group 1 = the number when numbered, last group = the rest)
const LINE = [
  ['hash', new RegExp(`^#\\s?${N}(?![0-9๐-๙.])\\s*[.):：\\-–—]?\\s*(.*)$`)],
  ['label', new RegExp(`^${LABEL}\\s*[-#]?\\s*${N}(?![0-9๐-๙])\\s*[.):：\\-–—]?\\s*(.*)$`, 'i')],
  ['key', /^([0-9])️?⃣\s*(.*)$/],
  ['num', new RegExp(`^[(\\[]?${N}(?:\\.(?![0-9])|[)\\]：]|:(?![0-9])|\\s+[-–—]\\s)\\s*(.*)$`)],
  ['bullet', /^(?:[-*•·▪◦●○►▶➤→✓✔☐□⬜🔹🔸])\s+(?:\[[ xX]?\]\s*)?(.*)$/],
];
const strip = (l) => l.replace(/^#{1,6}\s+(?=\S)/, '').replace(/^(\*\*|__)(.+?)\1/, '$2').replace(/^(\*\*|__)/, '');
const indentOf = (l) => (/^[ \t]*/.exec(l)[0]).replace(/\t/g, '    ').length;

function markerOf(line) {
  const t = strip(line.trim());
  for (const [kind, re] of LINE) {
    const m = re.exec(t);
    if (!m) continue;
    return { kind, n: kind === 'bullet' ? null : num(m[1]), rest: m[m.length - 1].replace(/^\*\*|\*\*$/g, '').trim() };
  }
  return null;
}

function byLines(text) {
  const lines = text.split('\n');
  const marks = lines.map((l, i) => ({ i, ind: indentOf(l), m: l.trim() ? markerOf(l) : null })).filter((x) => x.m);
  if (marks.length < 2) return null;
  // the outermost list: numbered (1, 2, 3... of one kind) before bullets; other marked lines stay inside the items
  let heads = null;
  for (const ind of [...new Set(marks.map((x) => x.ind))].sort((a, b) => a - b)) {
    const lv = marks.filter((x) => x.ind <= ind + 1);
    for (const kind of [...new Set(lv.map((x) => x.m.kind))].filter((k) => k !== 'bullet')) {
      const of = lv.filter((x) => x.m.kind === kind), s = of.findIndex((x) => x.m.n <= 1);
      if (s < 0) continue;
      const run = [of[s]];
      for (const x of of.slice(s + 1)) if (x.m.n === run[run.length - 1].m.n + 1) run.push(x);
      if (run.length >= 2) { heads = run; break; }
    }
    if (!heads) { const b = lv.filter((x) => x.m.kind === 'bullet' && x.ind === ind); if (b.length >= 2 && b.length === lv.length) heads = b; }
    if (heads) break;
    if (marks.some((x) => x.ind <= ind + 1 && x.m.kind !== 'bullet')) return null;   // a numbered list that doesn't count 1, 2, 3
  }
  if (!heads) return null;
  const top = heads[0].ind;
  const head = lines.slice(0, heads[0].i).join('\n').trim();
  const items = heads.map((h, k) => {
    const end = k + 1 < heads.length ? heads[k + 1].i : lines.length;
    return { first: h.m.rest, body: lines.slice(h.i + 1, end) };
  });
  // after the last item: a blank line then unindented text = a closing note for every part
  const last = items[items.length - 1].body;
  let foot = '';
  const gap = last.findIndex((l, k) => !l.trim() && last.slice(k + 1).some((x) => x.trim()) && last.slice(k + 1).filter((x) => x.trim()).every((x) => indentOf(x) <= top));
  if (gap >= 0) { foot = last.slice(gap + 1).join('\n').trim(); last.length = gap; }
  return { head, foot, items: items.map((it) => [it.first, ...it.body.map((l) => l.replace(/\s+$/, ''))].join('\n').trim()) };
}

// "ทดสอบ 1) login 2) export 3) report" on one line
const INLINE = [
  new RegExp(`(?:^|[\\s,;])#\\s?${N}(?![0-9๐-๙.])\\s*[.):：\\-–—]?\\s*`, 'g'),
  new RegExp(`(?:^|[\\s,;(])${LABEL}\\s*[-#]?\\s*${N}(?![0-9๐-๙])\\s*[.):：\\-–—]?\\s*`, 'gi'),
  /(?:^|[\s,;])([0-9])️?⃣\s*/g,
  new RegExp(`(?:^|[\\s,;:])\\(${N}\\)\\s*`, 'g'),
  new RegExp(`(?:^|[\\s,;:])${N}(?:[.)](?=\\s)|\\.(?=[^\\s0-9]))\\s*`, 'g'),
];
function inline(text) {
  for (const re of INLINE) {
    const hits = [...text.matchAll(re)].map((m) => ({ at: m.index, end: m.index + m[0].length, n: num(m[1]) }));
    // the longest run 1, 2, 3... in order
    const s = hits.findIndex((h) => h.n === 1);
    if (s < 0) continue;
    const run = [hits[s]];
    for (const h of hits.slice(s + 1)) if (h.n === run[run.length - 1].n + 1) run.push(h);
    if (run.length < 2) continue;
    const items = run.map((h, k) => text.slice(h.end, k + 1 < run.length ? run[k + 1].at : text.length).trim().replace(/[,;]\s*(?:และ|and)?\s*$/i, '').trim());
    if (items.some((x) => !x)) continue;
    return { head: text.slice(0, run[0].at).trim(), foot: '', items };
  }
  return null;
}

function splitTests(text) {
  const t = String(text || '').replace(/\r\n?/g, '\n').trim();
  if (!t || NO_SPLIT.test(t)) return null;
  const got = byLines(t) || inline(t);
  if (!got || got.items.length < 2 || got.items.length > MAX || got.items.some((x) => !x.trim())) return null;
  if (STEPS.test(got.head)) return null;
  return got;
}

module.exports = { splitTests, MAX };
