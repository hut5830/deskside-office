/* Collects every Thai text the app can show: string literals and templates in the JS files, text nodes and attributes in
   the HTML files. A template's holes become {0} {1}…, HTML is cut into the pieces the browser will have as text nodes,
   because that is what public/i18n.js looks up at run time. Order follows the source, so neighbours give context. */
const fs = require('fs');
const path = require('path');
const acorn = require('acorn');

const ROOT = path.join(__dirname, '..');
const TH = /[\u0E00-\u0E7F]/;
const FILES = ['public/index.html', 'public/app.js', 'public/follow.js', 'public/team.js', 'public/office-ai.js', 'public/tour.js', 'public/office.js', 'public/office3d.js', 'public/hub3d.js', 'public/handctl.js', 'public/sw.js',
  'server.js', ...fs.readdirSync(path.join(ROOT, 'lib')).filter((f) => f.endsWith('.js') && f !== 'permit-mcp.js').map((f) => 'lib/' + f),
  'public/style.css', 'windows/launcher.ps1',
  'extension/popup.html', 'extension/clip.html', 'extension/popup.js', 'extension/background.js', 'extension/clip.js', 'extension/page.js'];
const ENT = { '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&#39;': "'", '&nbsp;': ' ', '&middot;': '·', '&hellip;': '…', '&rarr;': '→', '&larr;': '←', '&times;': '×', '&ndash;': '–', '&mdash;': '—' };
const unent = (s) => s.replace(/&#10;/g, ' ').replace(/&[a-z]+;|&#39;/g, (m) => (m in ENT ? ENT[m] : m));

// \x01<n>\x02 stands for a hole while the HTML is being cut
const HOLE = /(?:\x01\d+\x02)+/g;   // neighbours count as one: nothing at run time could tell where the first one ends
function clean(s) {
  s = unent(s).replace(/\s+/g, ' ').trim();
  let n = 0;
  return TH.test(s.replace(HOLE, '')) ? s.replace(HOLE, () => `{${n++}}`) : '';
}
function cutHtml(s) {
  const out = [];
  s = s.replace(/<!--[\s\S]*?-->/g, '').replace(/<(style|script)\b[\s\S]*?<\/\1>/g, '');
  s = s.replace(/([\w-]+)=("([^"]*)"|'([^']*)')/g, (m, k, q, a, b) => { const v = a ?? b; if (TH.test(v)) out.push([s.indexOf(m), v]); return `${k}=""`; });
  let at = 0;
  for (const part of s.split(/(<\/?[a-zA-Z][^<>]*>)/)) { if (!/^<\/?[a-zA-Z]/.test(part)) out.push([at, part.replace(/^[^<>]*=""[^<>]*>/, '').replace(/<\/?[a-zA-Z][^<>]*$/, '')]); at += part.length; }
  return out.sort((a, b) => a[0] - b[0]).map((x) => x[1]);
}
const isHtml = (s) => /<\/?[a-zA-Z][^<>]*>|<[a-z]+[ \x01]|[\w-]="/.test(s);

function fromJs(src, add) {
  let ast;
  for (const sourceType of ['script', 'module']) {
    try { ast = acorn.parse(src, { ecmaVersion: 'latest', sourceType, allowHashBang: true, allowReturnOutsideFunction: true }); break; } catch (e) { if (sourceType === 'module') throw e; }
  }
  const str = (n) => (n.type === 'Literal' && typeof n.value === 'string') || n.type === 'TemplateLiteral' || (n.type === 'BinaryExpression' && n.operator === '+' && (str(n.left) || str(n.right)));
  let holes = 0;
  const flat = (n, rest) => {   // one string as shown, with what it embeds kept aside
    if (n.type === 'Literal' && typeof n.value === 'string') return n.value;
    if (n.type === 'TemplateLiteral') return n.quasis.map((q, i) => q.value.cooked + (i < n.expressions.length ? (rest.push(n.expressions[i]), `\x01${holes++}\x02`) : '')).join('');
    if (n.type === 'BinaryExpression' && n.operator === '+' && str(n)) return flat(n.left, rest) + flat(n.right, rest);
    rest.push(n); return `\x01${holes++}\x02`;
  };
  const visit = (n) => {
    if (!n || typeof n !== 'object') return;
    if (Array.isArray(n)) return n.forEach(visit);
    if (typeof n.type !== 'string') return;
    if (str(n)) {
      const rest = [], v = flat(n, rest);
      if (TH.test(v)) (isHtml(v) ? cutHtml(v) : [v]).forEach(add);
      return rest.forEach(visit);
    }
    if (n.type === 'Property' && n.computed === false && n.key.type === 'Literal') { visit(n.value); if (TH.test(String(n.key.value))) add(String(n.key.value)); return; }
    for (const k in n) if (k !== 'type' && k !== 'start' && k !== 'end') visit(n[k]);
  };
  visit(ast.body);
}

function extract() {
  const seen = new Map();
  for (const f of FILES) {
    const src = fs.readFileSync(path.join(ROOT, f), 'utf8').replace(/\r\n/g, '\n');
    const add = (s) => {
      const c = clean(s);
      if (!c || !/[ก-ฮ]/.test(c) || /=>\s*\{|\)\{|document\.|\[\[/.test(c)) return;   // bookmarklet code and tags the AI writes, not text
      if (/^server|^lib/.test(f) && c.length > 220) return;   // prompts to the AI, never on screen
      if (!seen.has(c)) seen.set(c, f);
    };
    if (f.endsWith('.html')) cutHtml(src).forEach(add);
    else if (f.endsWith('.css')) for (const m of src.matchAll(/content:\s*(['"])((?:(?!\1;).)*)\1;/g)) add(m[2]);
    else if (f.endsWith('.ps1')) for (const l of src.split('\n')) { for (const m of l.matchAll(/\bT '([^']+)'/g)) add(m[1]); if (!/^\s*#/.test(l)) for (const m of l.matchAll(/'([^']*)'|"([^"']*)"/g)) (m[1] ?? m[2]).split(/`n|\$\w+/).forEach(add); }
    else fromJs(src, add);
  }
  return seen;
}
module.exports = { extract, ROOT };
if (require.main === module) {
  const m = extract(), by = {};
  let chars = 0;
  for (const [k, f] of m) { (by[f] = by[f] || [0, 0])[0]++; by[f][1] += k.length; chars += k.length; }
  console.table(by); console.log(m.size, 'texts', chars, 'chars');
  if (process.argv[2]) fs.writeFileSync(process.argv[2], [...m].map(([k, f]) => `${f}\t${k}`).join('\n'));
}
