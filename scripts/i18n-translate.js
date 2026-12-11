/* npm run i18n: gives every Thai text in the app an English key and translates it with Claude Code (bare Sonnet runs, uses
   the quota of whoever runs it). Texts that left the app are dropped from the files.
     public/i18n/th.json     key → the Thai text as the code has it ("install_app": "ติดตั้งแอป")
     public/i18n/<lang>.json key → translation ("install_app": "Installa app")
   A new text is first put in English, and its key is made from that English. Change a Thai text in the code and it is a new
   text (new key, translated again): the key of the old one is not kept.
     npm run i18n                every language
     npm run i18n -- ja ko       only these (English always, for the keys of new texts)
     npm run i18n -- --check     only count what is missing (no AI) */
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');
const { extract, ROOT } = require('./i18n-extract.js');

const LANGS = { en: 'English', zh: 'Simplified Chinese', it: 'Italian', fr: 'French', pt: 'European Portuguese', es: 'Spanish', ko: 'Korean', ja: 'Japanese' };
const DIR = path.join(ROOT, 'public', 'i18n');
const MODEL = process.env.I18N_MODEL || 'claude-sonnet-5-5';
const BATCH = 200, PARALLEL = Number(process.env.I18N_PARALLEL) || 4;
const args = process.argv.slice(2);
const check = args.includes('--check');
const langs = args.filter((a) => a in LANGS).length ? args.filter((a) => a in LANGS) : Object.keys(LANGS);

// asked first in every language (with what the Thai means here), then sent along with each batch so one thing keeps one name.
// What each language made of them is kept in i18n-terms.json
const HINTS = [
  ['หัวหน้า', 'the user, boss of the office'], ['พนักงาน', 'AI teammate, employee'], ['ทีม', 'team'], ['งาน', 'task'], ['กล่องงานเข้า', 'Inbox for tasks pulled from other systems'],
  ['โปรเจกต์', 'project'], ['ระบบ', 'system, the software product a project builds'], ['ศูนย์กลางระบบ', 'System hub: screen with code map and tools'],
  ['เว็บงาน', 'task website: a company task tracker'], ['ห้องประชุม', 'meeting room'], ['ประชุม', 'meeting'], ['ตั้งค่า', 'Settings'], ['แชท', 'chat'],
  ['บทสนทนา', 'conversation (AI session)'], ['โควตา', 'quota, usage limit'], ['ค่าใช้จ่าย', 'cost'], ['อนุมัติ', 'approve'], ['อนุญาต', 'allow'], ['แผน', 'plan'],
  ['ตรวจงาน', 'review work'], ['รอตรวจ', 'waiting for review'], ['กำลังทำ', 'in progress'], ['เสร็จแล้ว', 'done'], ['ติดปัญหา', 'blocked'], ['ล็อกหน้าจอ', 'screen lock'],
  ['ส่วนเสริม', 'Chrome extension'], ['แผนที่โค้ด', 'code map'], ['Log work', 'keep as Log work'], ['ปฏิทิน', 'calendar'], ['นัด', 'calendar event'], ['ดึงงาน', 'pull tasks'],
  ['สายงาน', 'workflow from one teammate to the next'], ['มอบงาน', 'assign a task'], ['ออฟฟิศ', 'office'], ['หมู่บ้าน', 'village (the outdoor area)'], ['ร้าน plugin', 'plugin shop'],
  ['คัดงาน', 'triage tasks'], ['งานซ้ำ', 'duplicate task'], ['ย้อนการแก้', 'revert changes'], ['ไฟล์ที่แก้', 'changed files'], ['คู่มือโปรเจกต์', 'project guide'],
  ['ปุ่มลัด', 'keyboard shortcuts'], ['มือถือ', 'phone'], ['แถบบน', 'top bar'], ['ถาดตรวจ', 'review tray'], ['ตำแหน่ง', 'job title'], ['รอบ', 'one run of an agent'],
  ['สูตร', 'recipe: how to read a task website'],
];

const SYS = (lang, terms) => `You localise the interface of "Deskside Office" from Thai to ${lang}. It is a local web app for a developer: Claude Code agents are the employees of an isometric office, the user is their boss (หัวหน้า), gives them tasks, approves plans and reads diffs.
Input: numbered lines "12|text". Output: the same numbers, one line each, "12|translation". Every number, nothing else, no plan, no comments.
- Short, natural, sentence-case software-UI wording as a native product designer would write; buttons and labels stay as short as the Thai; friendly but plain tone. Address the user the way software in ${lang} normally does.
- Lines follow the source order and some are pieces of one sentence cut around bold text or links: read the neighbours, and keep each piece usable in its place.
- {0}, {1}… are values put in at run time: keep every one exactly once (the order may change). Keep emoji, symbols, code, file names, URLs, key names, HTML-looking text, English product and technical terms, and leading or trailing punctuation.
- Units: ชม. = hours, น. after a time = leave out or the usual form, วิ = seconds. Names of sample people (ต้นข้าว …) become romanised names.
- The translation contains no Thai letters, unless the text is about the Thai script itself.${terms ? `\nUse these terms:\n${terms}` : ''}`;

const shell = process.platform === 'win32' && /\.(cmd|bat)$/i.test(process.env.CLAUDE_BIN || '');
let cost = 0;
function ask(sys, text) {
  return new Promise((resolve, reject) => {
    const c = spawn(process.env.CLAUDE_BIN || 'claude', ['-p', '--output-format', 'json', '--max-turns', '1', '--model', MODEL, '--system-prompt', sys, '--tools', '', '--strict-mcp-config',
      '--disable-slash-commands', '--setting-sources', 'project', '--no-session-persistence', '--effort', 'low'], { cwd: os.tmpdir(), shell, windowsHide: true });
    let buf = '', err = '';
    const timer = setTimeout(() => c.kill(), 600000);
    c.stdin.on('error', () => {});
    c.stdin.end(text);
    c.stdout.setEncoding('utf8').on('data', (d) => { buf += d; });
    c.stderr.setEncoding('utf8').on('data', (d) => { err += d; });
    c.on('error', reject);
    c.on('close', () => {
      clearTimeout(timer);
      try { const j = JSON.parse(buf.trim().split('\n').pop()); cost += Number(j.total_cost_usd) || 0; if (j.is_error) throw new Error(j.result); resolve(String(j.result || '')); }
      catch (e) { reject(new Error(String(e.message || err || buf).slice(0, 300))); }
    });
  });
}
const holes = (s) => (s.match(/\{\d+\}/g) || []).sort().join();
const good = (k, v) => v && holes(k) === holes(v) && !/[ก-๛]/.test(v.replace(/฿/g, ''));
// Thai texts in, { thai: translation } out
async function batch(sys, list) {
  const out = {};
  const text = await ask(sys, list.map((k, i) => `${i + 1}|${k}`).join('\n'));
  for (const line of text.split('\n')) {
    const m = /^\s*(\d+)\|(.*)$/.exec(line), k = m && list[m[1] - 1];
    if (k && good(k, m[2].trim())) out[k] = m[2].trim();
  }
  return out;
}

// a key from the English: "Can't reach the server yet. Check…" → cant_reach_the_server_yet; taken ones get _2, _3…
function keyName(en, taken) {
  const words = en.replace(/\{\d+\}/g, ' ').replace(/&/g, ' and ').replace(/['’]/g, '').toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
  let base = '';
  for (const w of words) { if (base && (base.split('_').length >= 6 || base.length + w.length > 40)) break; base += (base ? '_' : '') + w; }
  if (!base) base = 'text';
  if (/^\d/.test(base)) base = 'n' + base;
  let k = base;
  for (let n = 2; taken.has(k); n++) k = `${base}_${n}`;
  taken.add(k);
  return k;
}

const read = (f) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return {}; } };
// one entry per line: windows/launcher.ps1 reads these files as text
const write = (f, order, d) => fs.writeFileSync(f, `{${order.filter((k) => d[k]).map((k) => `${JSON.stringify(k)}:${JSON.stringify(d[k])}`).join(',\n')}}\n`);

(async () => {
  const texts = [...extract().keys()], live = new Set(texts);
  fs.mkdirSync(DIR, { recursive: true });
  const th = read(path.join(DIR, 'th.json'));
  const keyOf = new Map(Object.entries(th).map(([k, v]) => [v, k]));
  const taken = new Set(Object.keys(th));
  const dict = Object.fromEntries(Object.keys(LANGS).map((l) => [l, read(path.join(DIR, `${l}.json`))]));
  const order = () => texts.map((t) => keyOf.get(t)).filter(Boolean);
  const save = () => {
    write(path.join(DIR, 'th.json'), order(), th);
    for (const l of Object.keys(LANGS)) write(path.join(DIR, `${l}.json`), order(), dict[l]);
  };
  const fresh = () => texts.filter((t) => !keyOf.has(t));
  const todo = (l) => texts.filter((t) => keyOf.has(t) && !dict[l][keyOf.get(t)]);
  for (const l of Object.keys(LANGS)) if (langs.includes(l) || l === 'en') {
    const n = fresh().length + todo(l).length;
    console.log(`${l}: ${texts.length - n}/${texts.length}${n ? `, missing ${n}` : ''}`);
  }
  if (check) process.exit(Object.keys(LANGS).some((l) => (langs.includes(l) || l === 'en') && fresh().length + todo(l).length) ? 1 : 0);

  // the glossary: [{ th, en, zh, … }]
  const gfile = path.join(__dirname, 'i18n-terms.json');
  const rows = read(gfile), gl = Array.isArray(rows) ? rows : [];
  const term = (t) => gl.find((r) => r.th === t) || (gl.push({ th: t }), gl[gl.length - 1]);
  const sys = {};
  const pool = async (list) => { const q = [...list]; await Promise.all(Array.from({ length: PARALLEL }, async () => { while (q.length) { const f = q.shift(); try { await f(); } catch (e) { console.log('  failed:', e.message); if (/limit|login|credit/i.test(e.message)) q.length = 0; } } })); };
  const work = [...new Set(['en', ...langs])].filter((l) => fresh().length || todo(l).length);   // new texts reach every language after English names them
  await pool(work.map((l) => async () => {
    const need = HINTS.filter(([t]) => !term(t)[l]);
    if (need.length) {
      const got = await batch(SYS(LANGS[l]) + '\nThese are glossary terms: dictionary form, singular, sentence case. What each means here:\n' + need.map(([t, h]) => `${t}: ${h}`).join('\n'), need.map(([t]) => t));
      for (const [t, v] of Object.entries(got)) term(t)[l] = v;
    }
    sys[l] = SYS(LANGS[l], HINTS.filter(([t]) => term(t)[l]).map(([t]) => `${t} = ${term(t)[l]}`).join('\n'));
  }));
  fs.writeFileSync(gfile, JSON.stringify(gl.filter((r) => HINTS.some(([t]) => t === r.th)), null, 1) + '\n');

  // new texts: English first, which names the key
  for (let round = 0; round < 3 && sys.en && fresh().length; round++) {
    const list = fresh(), jobs = [];
    for (let i = 0; i < list.length; i += BATCH) jobs.push(async () => {
      const part = list.slice(i, i + BATCH), got = await batch(sys.en, part);
      for (const t of part) if (got[t] && !keyOf.has(t)) { const k = keyName(got[t], taken); th[k] = t; dict.en[k] = got[t]; keyOf.set(t, k); }
      save();
      console.log(`  new ${i / BATCH + 1}/${Math.ceil(list.length / BATCH)}: ${Object.keys(got).length}/${part.length}  ($${cost.toFixed(2)})`);
    });
    await pool(jobs);
  }
  // then every language for every key it doesn't have; broken or missing answers get two more goes
  for (let round = 0; round < 3; round++) {
    const jobs = [];
    for (const l of langs) {
      const list = todo(l);
      for (let i = 0; sys[l] && i < list.length; i += BATCH) jobs.push(async () => {
        const part = list.slice(i, i + BATCH), got = await batch(sys[l], part);
        for (const [t, v] of Object.entries(got)) dict[l][keyOf.get(t)] = v;
        save();
        console.log(`  ${l} ${i / BATCH + 1}/${Math.ceil(list.length / BATCH)}: ${Object.keys(got).length}/${part.length}  ($${cost.toFixed(2)})`);
      });
    }
    if (!jobs.length) break;
    await pool(jobs);
  }
  // texts that left the app go, with their key
  for (const [k, t] of Object.entries(th)) if (!live.has(t)) { delete th[k]; keyOf.delete(t); }
  save();
  fs.copyFileSync(path.join(ROOT, 'public', 'i18n.js'), path.join(ROOT, 'extension', 'i18n.js'));   // an extension can't load code from the app
  for (const l of langs) console.log(`${l}: missing ${fresh().length + todo(l).length}`);
  console.log(`cost about $${cost.toFixed(2)} (API price)`);
})();
