'use strict';
// The project as a brain: which parts of the code use which. Reads imports (JS/TS/Vue, Python, C# usings),
// Nuxt auto-imports (components, composables, stores) and web → API calls (string paths matched to NestJS
// @Controller routes), then folds files into ~30 folder "regions" joined by weighted links.
const fs = require('fs');
const path = require('path');

const SRC = /\.(ts|tsx|js|jsx|mjs|cjs|vue|py|cs)$/i;
const JS_EXT = ['.ts', '.tsx', '.js', '.jsx', '.vue', '.mjs', '.cjs', '.d.ts'];
const MAX_READ = 400 * 1024, MAX_NODES = 38, MAX_SAMPLES = 6, TOP_FILES = 40;
const cache = new Map();   // abs path -> { m, s, info }

const JS_IMPORT = /(?:^|[^\w$.])(?:import|export)\s[^'"`;]*?\bfrom\s*['"]([^'"\n]+)['"]|(?:^|[^\w$.])import\s*\(\s*['"]([^'"\n]+)['"]\s*\)|(?:^|[^\w$.])require\s*\(\s*['"]([^'"\n]+)['"]\s*\)|(?:^|[^\w$.])import\s+['"]([^'"\n]+)['"]/g;
const PY_IMPORT = /^[ \t]*(?:from[ \t]+(\.*[\w.]*)[ \t]+import|import[ \t]+([\w.]+))/gm;
const CS_USING = /^[ \t]*using[ \t]+(?:static[ \t]+)?([\w.]+)[ \t]*;/gm;
const CS_NS = /^[ \t]*namespace[ \t]+([\w.]+)/gm;
const CONTROLLER = /@Controller\(\s*(?:['"`]([^'"`]*)['"`]|\{[^}]*path\s*:\s*['"`]([^'"`]*)['"`])/g;
const STR_PATH = /['"`]((?:\$\{\w+\})?\/[A-Za-z][\w\-/{}$.:]*)/g;
const CONST_PATH = /\b(?:const|let|var)\s+(\w+)\s*=\s*['"`](\/[A-Za-z][\w\-/]*)['"`]/g;
const EXPORTS = /\bexport\s+(?:default\s+)?(?:async\s+)?(?:const|let|function\*?|class)\s+(\w+)/g;

// tsconfig is JSON with comments and trailing commas; strings ("@modules/*") are kept as they are
function jsonc(s) {
  let out = '';
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (c === '"') { const j = /^"(?:[^"\\]|\\.)*"/.exec(s.slice(i)); const str = j ? j[0] : s.slice(i); out += str; i += str.length - 1; continue; }
    if (c === '/' && s[i + 1] === '/') { while (i < s.length && s[i] !== '\n') i++; out += '\n'; continue; }
    if (c === '/' && s[i + 1] === '*') { const e = s.indexOf('*/', i + 2); i = e < 0 ? s.length : e + 1; continue; }
    out += c;
  }
  return out.replace(/,(\s*[}\]])/g, '$1');
}

// what one file pulls in (cached on mtime + size so a rescan reads only what changed)
function readInfo(abs, rel, m, s) {
  const c = cache.get(abs);
  if (c && c.m === m && c.s === s) return c.info;
  let txt = '';
  if (s <= MAX_READ) { try { txt = fs.readFileSync(abs, 'utf8'); } catch { /* gone */ } }
  const info = { specs: [], paths: [], routes: [], exports: [], ns: [], usings: [], tags: [], calls: [] };
  const ext = path.extname(rel).toLowerCase();
  let x;
  if (ext === '.py') {
    while ((x = PY_IMPORT.exec(txt))) info.specs.push(x[1] || x[2]);
  } else if (ext === '.cs') {
    while ((x = CS_NS.exec(txt))) info.ns.push(x[1]);
    while ((x = CS_USING.exec(txt))) info.usings.push(x[1]);
  } else {
    while ((x = JS_IMPORT.exec(txt))) info.specs.push(x[1] || x[2] || x[3] || x[4]);
    while ((x = CONTROLLER.exec(txt))) info.routes.push(String(x[1] || x[2] || '').replace(/^\/+|\/+$/g, ''));
    const consts = {};
    while ((x = CONST_PATH.exec(txt))) consts[x[1]] = x[2];
    const seen = new Set();
    while ((x = STR_PATH.exec(txt))) {
      const p = x[1].replace(/^\$\{(\w+)\}/, (all, k) => consts[k] || '').replace(/\$\{[^}]*\}.*$/, '').replace(/[{}]/g, '');
      if (p.length > 2 && !seen.has(p)) { seen.add(p); info.paths.push(p); }
    }
    while ((x = EXPORTS.exec(txt))) info.exports.push(x[1]);
    // identifiers called and tags used: matched later against Nuxt auto-imports
    const calls = new Set(), tags = new Set();
    for (const mm of txt.matchAll(/\b(use[A-Z]\w*|[a-z]\w*)\s*\(/g)) if (mm[1].length > 3) calls.add(mm[1]);
    if (ext === '.vue') for (const mm of txt.matchAll(/<([A-Z][\w]*|[a-z]+(?:-[a-z0-9]+)+)[\s/>]/g)) tags.add(mm[1]);
    info.calls = [...calls].slice(0, 400);
    info.tags = [...tags].slice(0, 200);
  }
  cache.set(abs, { m, s, info });
  return info;
}

const pascal = (s) => s.split(/[-_/\s.]+/).filter(Boolean).map((w) => w[0].toUpperCase() + w.slice(1)).join('');
const kebab = (s) => s.replace(/([a-z0-9])([A-Z])/g, '$1-$2').toLowerCase();

// folders → regions, top down: keep splitting the region holding the most files into its biggest subfolders
// (a NestJS modules/ folder becomes one region per module), the small leftovers stay with the parent
function regions(srcFiles) {
  const dirOf = (p) => { const d = path.posix.dirname(p); return d === '.' ? '' : d; };
  const sub = new Map(), kids = new Map();
  for (const f of srcFiles) {
    let d = dirOf(f.p);
    for (;;) {
      sub.set(d, (sub.get(d) || 0) + 1);
      if (!d) break;
      const up = dirOf(d);
      if (!kids.has(up)) kids.set(up, new Set());
      kids.get(up).add(d);
      d = up;
    }
  }
  const own = new Map([['', sub.get('') || 0]]), done = new Set();
  while (own.size < MAX_NODES) {
    let r = null;
    for (const [d, n] of own) if (!done.has(d) && (r === null || n > own.get(r))) r = d;
    if (r === null) break;
    const cand = [...(kids.get(r) || [])].filter((k) => !own.has(k) && sub.get(k) >= 2).sort((x, y) => sub.get(y) - sub.get(x));
    const room = MAX_NODES - own.size + (cand.reduce((n, k) => n + sub.get(k), 0) >= own.get(r) ? 1 : 0);   // a folder emptied by the split frees its slot
    if (!cand.length || room <= 0) { done.add(r); continue; }
    const take = Math.min(room, Math.max(2, Math.round(MAX_NODES * own.get(r) / srcFiles.length)));   // its fair share, so one big part cannot use up every slot
    for (const k of cand.slice(0, take)) { own.set(k, sub.get(k)); own.set(r, own.get(r) - sub.get(k)); }
    if (own.get(r) <= 0) own.delete(r);
    if (cand.length <= take) done.add(r);
  }
  return (fileRel) => { let d = dirOf(fileRel); while (d && !own.has(d)) d = dirOf(d); return d; };
}

function buildBrain(root, files) {
  const all = new Set(files.map((f) => f.p));
  let src = files.filter((f) => SRC.test(f.p) && !/\.d\.ts$/i.test(f.p));
  const linked = src.length >= 5;
  if (!linked) src = files.slice();
  const pkgRoots = files.filter((f) => /(^|\/)(package\.json|pyproject\.toml|go\.mod|[^/]+\.csproj)$/.test(f.p)).map((f) => path.posix.dirname(f.p)).map((d) => (d === '.' ? '' : d));
  const pkgOf = (rel) => pkgRoots.filter((r) => !r || rel.startsWith(r + '/')).sort((a, b) => b.length - a.length)[0] ?? '';
  const nuxt = new Set(files.filter((f) => /(^|\/)nuxt\.config\.(ts|js|mjs)$/.test(f.p)).map((f) => path.posix.dirname(f.p)).map((d) => (d === '.' ? '' : d)));
  const join = (...a) => a.filter((x) => x !== '').join('/');

  const infos = new Map();
  if (linked) for (const f of src) infos.set(f.p, readInfo(path.join(root, f.p), f.p, f.m || 0, f.s || 0));

  const tryFile = (base) => {
    const b = path.posix.normalize(base).replace(/^\.\//, '');
    if (b.startsWith('..')) return null;
    if (all.has(b)) return b;
    for (const e of JS_EXT) if (all.has(b + e)) return b + e;
    for (const e of JS_EXT) if (all.has(b + '/index' + e)) return b + '/index' + e;
    return null;
  };
  // tsconfig/jsconfig "paths" (@modules/* → src/modules/*, NestJS and the like): the nearest config above the file wins
  const aliasCfg = [];
  for (const f of files) {
    if (!/(^|\/)(tsconfig|jsconfig)\.json$/.test(f.p)) continue;
    let co;
    try { co = JSON.parse(jsonc(fs.readFileSync(path.join(root, f.p), 'utf8'))).compilerOptions; } catch { continue; }
    if (!co || !co.paths || typeof co.paths !== 'object') continue;
    const dir = path.posix.dirname(f.p) === '.' ? '' : path.posix.dirname(f.p);
    const base = path.posix.normalize(join(dir, String(co.baseUrl || '.'))).replace(/^\.$/, '');
    const rules = Object.entries(co.paths).filter(([, v]) => Array.isArray(v)).map(([k, v]) => ({
      star: k.endsWith('*'), pre: k.replace(/\*$/, ''),
      to: v.map((t) => path.posix.normalize(join(base, String(t).replace(/\*$/, ''))).replace(/^\.\/?/, '')),
    })).sort((a, b) => b.pre.length - a.pre.length);
    aliasCfg.push({ dir, rules });
  }
  aliasCfg.sort((a, b) => b.dir.length - a.dir.length);
  const resolveAlias = (from, spec) => {
    const cfg = aliasCfg.find((c) => !c.dir || from.startsWith(c.dir + '/'));
    if (!cfg) return null;
    for (const r of cfg.rules) {
      if (r.star ? !spec.startsWith(r.pre) : spec !== r.pre) continue;
      const rest = r.star ? spec.slice(r.pre.length) : '';
      for (const t of r.to) { const hit = tryFile(rest ? (t ? `${t.replace(/\/$/, '')}/${rest}` : rest) : t); if (hit) return hit; }
    }
    return null;
  };
  const resolveJs = (from, spec) => {
    const dir = path.posix.dirname(from), pkg = pkgOf(from);
    if (spec.startsWith('.')) return tryFile(path.posix.join(dir, spec));
    const aliased = aliasCfg.length ? resolveAlias(from, spec) : null;
    if (aliased) return aliased;
    const m = /^(?:@|~|#)\/(.*)$/.exec(spec) || /^(?:@@|~~)\/(.*)$/.exec(spec);
    if (m) return tryFile(join(pkg, 'src', m[1])) || tryFile(join(pkg, 'app', m[1])) || tryFile(join(pkg, m[1]));
    if (/^(src|app|lib)\//.test(spec)) return tryFile(join(pkg, spec));
    return null;
  };
  const resolvePy = (from, spec) => {
    const dir = path.posix.dirname(from);
    if (spec.startsWith('.')) {
      const dots = /^\.+/.exec(spec)[0].length;
      let base = dir;
      for (let i = 1; i < dots; i++) base = path.posix.dirname(base);
      const rest = spec.slice(dots).replace(/\./g, '/');
      return tryPy(rest ? join(base === '.' ? '' : base, rest) : join(base === '.' ? '' : base, '__init__'));
    }
    const rest = spec.replace(/\./g, '/');
    return tryPy(join(pkgOf(from), rest)) || tryPy(rest);
  };
  const tryPy = (b) => (all.has(b + '.py') ? b + '.py' : all.has(b + '/__init__.py') ? b + '/__init__.py' : null);

  // Nuxt auto-imports: components by path name, composables / utils / stores by exported name
  const autoTag = new Map(), autoCall = new Map();
  if (linked) {
    for (const f of src) {
      const pkg = pkgOf(f.p);
      if (!nuxt.has(pkg)) continue;
      const rel = pkg ? f.p.slice(pkg.length + 1) : f.p;
      const m = /^(?:app\/)?components\/(.+)\.vue$/.exec(rel);
      if (m) {
        const parts = m[1].split('/').filter((p) => p !== 'index');
        const name = pascal(parts.join('-'));
        for (const n of [name, pascal(parts[parts.length - 1] || '')]) if (n) { autoTag.set(pkg + '|' + n, f.p); autoTag.set(pkg + '|' + kebab(n), f.p); autoTag.set(pkg + '|Lazy' + n, f.p); }
      }
      if (/^(?:app\/)?(composables|utils|stores)\//.test(rel)) for (const e of infos.get(f.p).exports) autoCall.set(pkg + '|' + e, f.p);
    }
  }

  // API routes (NestJS controllers) for web → API links
  const routes = [];
  if (linked) for (const f of src) for (const r of infos.get(f.p).routes) if (r) routes.push({ r: r.toLowerCase(), file: f.p, pkg: pkgOf(f.p) });

  // C#: namespace → files
  const nsFiles = new Map();
  if (linked) for (const f of src) for (const n of infos.get(f.p).ns) { if (!nsFiles.has(n)) nsFiles.set(n, []); nsFiles.get(n).push(f.p); }

  const edges = [];   // [from, to, api]
  if (linked) {
    for (const f of src) {
      const info = infos.get(f.p), ext = path.extname(f.p).toLowerCase(), pkg = pkgOf(f.p);
      const add = (to, api = false) => { if (to && to !== f.p) edges.push([f.p, to, api]); };
      if (ext === '.py') { for (const s of info.specs) add(resolvePy(f.p, s)); continue; }
      if (ext === '.cs') { for (const u of info.usings) for (const t of (nsFiles.get(u) || []).slice(0, 3)) add(t); continue; }
      for (const s of info.specs) add(resolveJs(f.p, s));
      if (nuxt.has(pkg)) {
        for (const t of info.tags) add(autoTag.get(pkg + '|' + t));
        for (const c of info.calls) add(autoCall.get(pkg + '|' + c));
      }
      if (routes.length) {
        const hit = new Set();
        for (const p of info.paths) {
          const lit = p.toLowerCase().replace(/^\/+/, '').replace(/^api\/(v\d+\/)?/, '').replace(/\/+$/, '');
          if (!lit || lit.length < 3) continue;
          const match = routes.filter((r) => r.pkg !== pkg && (lit === r.r || lit.startsWith(r.r + '/') || r.r.startsWith(lit + '/')));
          if (match.length && match.length <= 6) for (const r of match) if (!hit.has(r.file)) { hit.add(r.file); add(r.file, true); }
        }
      }
    }
  }

  // fold into regions
  const regionOf = regions(src);
  const nodes = new Map();
  const deg = new Map();
  for (const f of src) {
    const id = regionOf(f.p);
    if (!nodes.has(id)) nodes.set(id, { id, files: 0, size: 0, langs: {}, list: [] });
    const n = nodes.get(id);
    n.files++; n.size += f.s || 0;
    const ext = (path.extname(f.p) || '').slice(1).toLowerCase();
    n.langs[ext] = (n.langs[ext] || 0) + 1;
    n.list.push(f.p);
    deg.set(f.p, { in: 0, out: 0 });
  }
  const links = new Map();
  let imports = 0, apiCalls = 0;
  for (const [a, b, api] of edges) {
    if (!deg.has(a) || !deg.has(b)) continue;
    deg.get(a).out++; deg.get(b).in++;
    imports++; if (api) apiCalls++;
    const na = regionOf(a), nb = regionOf(b);
    if (na === nb) continue;
    const key = `${na}\u0000${nb}`;
    const l = links.get(key) || { a: na, b: nb, w: 0, api: 0, samples: [] };
    l.w++; if (api) l.api++;
    if (l.samples.length < MAX_SAMPLES) l.samples.push([a, b]);
    links.set(key, l);
  }
  const top = (rel) => { const segs = rel.split('/'); return segs[0] || ''; };
  const out = {
    linked,
    stats: { files: src.length, imports, api: apiCalls },
    nodes: [...nodes.values()].map((n) => ({
      id: n.id, pkg: pkgOf(n.list[0] || '') || top(n.id), files: n.files, size: n.size,
      lang: Object.entries(n.langs).sort((a, b) => b[1] - a[1])[0]?.[0] || '',
      top: n.list.map((p) => ({ p, in: deg.get(p).in, out: deg.get(p).out })).sort((a, b) => b.in + b.out - (a.in + a.out)).slice(0, TOP_FILES),
    })),
    links: [...links.values()].map((l) => ({ a: l.a, b: l.b, w: l.w, api: l.api > l.w / 2, samples: l.samples })),
  };
  // the file-level links stay on the server (impactOf); not enumerable, so they are not sent with the code map
  Object.defineProperty(out, 'edges', { value: edges.filter(([a, b]) => deg.has(a) && deg.has(b)) });
  return out;
}

// ---- what a change reaches: who uses the changed files, who uses those, … (a few steps), web pages calling its API included ----
const kindOf = (p) => (/\.(spec|test)\.[cm]?[jt]sx?$|(^|\/)(__tests__|tests?|e2e)\//i.test(p) ? 'test'
  : /(^|\/)(pages|views|screens)\/|\.page\.[jt]sx?$/i.test(p) ? 'page'
  : /controller|\.resolver\.|(^|\/)routes?\//i.test(p) ? 'api' : 'code');
function impactOf(brain, changed, files = [], maxDepth = 3) {
  const users = new Map();   // file → the files that import / call it
  for (const [a, b, api] of (brain && brain.edges) || []) { if (!users.has(b)) users.set(b, []); users.get(b).push({ f: a, api }); }
  const seen = new Map(changed.map((f) => [f, { file: f, depth: 0, kind: kindOf(f) }]));
  let wave = [...changed];
  for (let d = 1; d <= maxDepth && wave.length && seen.size < 800; d++) {
    const next = [];
    for (const f of wave) for (const u of users.get(f) || []) if (!seen.has(u.f)) { seen.set(u.f, { file: u.f, depth: d, via: f, api: u.api || undefined, kind: kindOf(u.f) }); next.push(u.f); }
    wave = next;
  }
  const hits = [...seen.values()].filter((h) => h.depth > 0).sort((a, b) => a.depth - b.depth || a.file.localeCompare(b.file));
  // changed code no test reaches: no test imports it, and no test is named after it (zone.service.ts ← zone.service.spec.ts)
  const tests = new Set(files.map((f) => f.p || f).filter((p) => kindOf(p) === 'test').map((p) => p.replace(/\.(spec|test)(?=\.[^.]+$)/, '')));
  const untested = changed.filter((f) => kindOf(f) === 'code' && !(users.get(f) || []).some((u) => kindOf(u.f) === 'test') && !tests.has(f));
  return { changed: changed.map((f) => ({ file: f, kind: kindOf(f) })), hits: hits.slice(0, 400), total: hits.length, untested };
}

// ---- search the code for a word: which files, which lines, inside which function, and where it is defined ----
const SEARCH_EXT = /\.(ts|tsx|js|jsx|mjs|cjs|vue|py|cs|go|java|kt|sql|json|ya?ml|html?|css|scss|md)$/i;
const DEFS = [
  /^\s*(?:export\s+)?(?:default\s+)?(?:abstract\s+)?(?:class|interface|enum|type)\s+([A-Za-z_$][\w$]*)/,
  /^\s*(?:export\s+)?(?:default\s+)?(?:async\s+)?function\s*\*?\s*([A-Za-z_$][\w$]*)/,
  /^\s*(?:export\s+)?(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*(?::[^=]+)?=\s*(?:async\s*)?(?:function\b|\(|[A-Za-z_$][\w$]*\s*=>)/,
  /^\s*(?:(?:public|private|protected|static|async|readonly|override|abstract|get|set)\s+)*([A-Za-z_$][\w$]*)\s*(?:<[^>]*>)?\s*\([^)]*\)?\s*(?::\s*[^{=;]+)?\{\s*$/,
  /^\s*(?:(?:public|private|protected|static|async|readonly|override|abstract|get|set)\s+)*([A-Za-z_$][\w$]*)\s*(?:<[^>]*>)?\s*\([^)]*$/,   // parameters go on over the next lines
  /^\s*([A-Za-z_$][\w$]*)\s*:\s*(?:async\s*)?(?:function\b|\([^)]*\)\s*=>)/,
  /^\s*(?:async\s+)?def\s+(\w+)/,
  /^\s*(?:(?:public|private|protected|internal|static|async|override|virtual|sealed|partial)\s+)+[\w<>[\],.?\s]+?\s+(\w+)\s*\(/,
  /^\s*func\s+(?:\([^)]*\)\s*)?(\w+)/,
];
const NOT_FN = new Set(['if', 'for', 'while', 'switch', 'catch', 'return', 'function', 'else', 'do', 'try', 'with', 'new', 'await', 'typeof']);
const defName = (line) => { for (const re of DEFS) { const m = re.exec(line); if (m && !NOT_FN.has(m[1])) return m[1]; } return null; };
const indentOf = (l) => /^\s*/.exec(l)[0].replace(/\t/g, '    ').length;
async function searchCode(root, files, q, { maxFiles = 120, perFile = 8 } = {}) {
  const term = String(q || '').trim();
  if (term.length < 2) return { q: term, files: [], total: 0 };
  const re = new RegExp(term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), /[A-Z]/.test(term) ? 'g' : 'gi');   // smart case
  const want = term.toLowerCase();
  const list = files.filter((f) => SEARCH_EXT.test(f.p) && !/\.d\.ts$|\.min\.|(^|\/)(dist|build|coverage|\.output|\.nuxt)\//i.test(f.p) && (f.s || 0) <= MAX_READ);
  const out = [];
  let total = 0, i = 0;
  const worker = async () => {
    while (i < list.length) {
      const f = list[i++];
      let txt;
      try { txt = await fs.promises.readFile(path.join(root, f.p), 'utf8'); } catch { continue; }
      re.lastIndex = 0;
      if (!re.test(txt)) continue;
      const lines = txt.split(/\r?\n/), hits = [];
      let count = 0, defs = 0;
      for (let n = 0; n < lines.length; n++) {
        re.lastIndex = 0;
        if (!re.test(lines[n])) continue;
        count++;
        const own = defName(lines[n]), def = !!own && own.toLowerCase() === want;
        if (def) defs++;
        if (hits.length >= perFile && !def) continue;
        // the function (and class) this line sits in: the nearest definition above it with less indent
        const chain = [];
        let ind = def ? indentOf(lines[n]) : indentOf(lines[n]) + 1;
        for (let k = def ? n - 1 : n; k >= 0 && n - k < 400 && chain.length < 2; k--) {
          const l = lines[k];
          if (!l.trim()) continue;
          const li = indentOf(l);
          if (li >= ind) continue;
          const nm = defName(l);
          if (nm) { chain.unshift(nm); ind = li; } else if (li === 0) break;
        }
        hits.push({ line: n + 1, text: lines[n].trim().slice(0, 180), fn: chain.join('.'), def });
      }
      total += count;
      out.push({ p: f.p, count, defs, hits: hits.sort((a, b) => b.def - a.def || a.line - b.line).slice(0, perFile + defs) });
    }
  };
  await Promise.all(Array.from({ length: 24 }, worker));
  out.sort((a, b) => b.defs - a.defs || b.count - a.count || a.p.localeCompare(b.p));
  return { q: term, total, nfiles: out.length, files: out.slice(0, maxFiles) };
}

module.exports = { buildBrain, searchCode, impactOf };
