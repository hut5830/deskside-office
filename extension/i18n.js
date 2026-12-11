/* Interface language. The source texts are Thai. public/i18n/th.json gives each one an English key, public/i18n/<lang>.json
   the translation of that key, with {0} {1}… for what a template puts in (both made by `npm run i18n`); pairs() joins them. Nothing in the app calls a t() function: this file translates what
   reaches the screen (text nodes, attributes, canvas text, notifications), so texts sent by the server are covered too.
   Thai = this file does nothing. The server sends it with `var I18N_LANG, I18N_DICT` in front (GET /i18n.js) and uses the
   same make() for push messages, mail and the login page. */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else api.boot(root);
})(typeof self !== 'undefined' ? self : this, () => {
  // order = the order in settings; loc = dates and speech
  const LANGS = {
    en: { name: 'English', loc: 'en-GB', voice: 'en-US', ai: 'English' },
    zh: { name: '中文', loc: 'zh-CN', voice: 'zh-CN', ai: 'Simplified Chinese' },
    it: { name: 'Italiano', loc: 'it-IT', voice: 'it-IT', ai: 'Italian' },
    fr: { name: 'Français', loc: 'fr-FR', voice: 'fr-FR', ai: 'French' },
    pt: { name: 'Português', loc: 'pt-PT', voice: 'pt-PT', ai: 'European Portuguese' },
    es: { name: 'Español', loc: 'es-ES', voice: 'es-ES', ai: 'Spanish' },
    ko: { name: '한국어', loc: 'ko-KR', voice: 'ko-KR', ai: 'Korean' },
    ja: { name: '日本語', loc: 'ja-JP', voice: 'ja-JP', ai: 'Japanese' },
    th: { name: 'ไทย', loc: 'th-TH', voice: 'th-TH', ai: 'Thai' },
  };
  const TH = /[฀-๿]/;
  const thLen = (s) => (s.match(/[ก-ฮ]/g) || []).length;   // consonants only: how much the fixed words say
  const reEsc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

  // th.json + <lang>.json → { Thai text: translation }, what make() looks texts up in
  function pairs(th, dict) {
    const out = {};
    for (const k in th) if (dict && dict[k]) out[th[k]] = dict[k];
    return out;
  }

  function make(dict) {
    const names = new Set();   // teammates, rooms, projects: stay as they are, and don't make a match doubtful
    const pats = [];
    // '· ซ้ำ {0}' is also met without its dot, once the text around it is taken apart
    dict = { ...dict };
    for (const k of Object.keys(dict)) if (k.startsWith('· ')) { const b = k.slice(2); if (!(b in dict)) dict[b] = dict[k].replace(/^· ?/, ''); }
    for (const k of Object.keys(dict)) {
      if (!/\{\d+\}/.test(k)) continue;
      const lits = k.split(/\{\d+\}/);
      const key = lits.reduce((a, b) => (b.trim().length > a.length ? b.trim() : a), '');
      pats.push({ k, lits, key, order: (k.match(/\{\d+\}/g) || []).map((x) => x.slice(1, -1)), size: lits.join('').length, th: thLen(k), dots: k.includes('·'), re: null });
    }
    pats.sort((a, b) => b.size - a.size);
    const cache = new Map();

    function regex(p) {
      let src = p.lits.map(reEsc).join('([\\s\\S]*?)');
      // an empty value at either end leaves no space behind once the text is trimmed
      if (!p.lits[0]) src = src.replace('([\\s\\S]*?) ', '([\\s\\S]*?) ?');
      if (!p.lits[p.lits.length - 1]) src = src.replace(/ (\(\[\\s\\S\]\*\?\))$/, ' ?$1');
      return new RegExp(`^${src}$`);
    }
    // → [text, ok]: ok = no Thai left that isn't a name
    function run(s, depth) {
      if (!TH.test(s)) return [s, true];
      const lead = /^\s*/.exec(s)[0], tail = /\s*$/.exec(s)[0];
      const t = s.slice(lead.length, s.length - tail.length);
      const r = core(t, depth);
      return [lead + r[0] + tail, r[1]];
    }
    const has = (k) => Object.prototype.hasOwnProperty.call(dict, k);
    const ABUT = /[\u0E00-\u0E7F]/;
    // the words around a hole continue straight into Thai inside it: only a name can be trusted there ("คุยกับ{0}"), otherwise the
    // pattern has cut some other word or sentence in two
    const cutsWord = (p, m) => p.order.some((n, i) => {
      const v = m[i + 1], a = p.lits[i].slice(-1), b = p.lits[i + 1].charAt(0);
      if (v && v.split('(').length !== v.split(')').length) return true;
      return v && !names.has(v.trim()) && ((ABUT.test(a) && ABUT.test(v[0])) || (ABUT.test(b) && ABUT.test(v.slice(-1))));
    });
    const QUOTE = /["“”]/;
    // min: only patterns whose own words say at least this much (a short one like "{0} ชั่วโมง" would swallow a whole list)
    function match(flat, depth, dots, min = 0) {
      let best = null, fit = null;
      for (const p of pats) {
        if ((dots && !p.dots) || p.th < min) continue;
        if (!flat.includes(p.key)) continue;
        const m = (p.re || (p.re = regex(p))).exec(flat);
        if (!m || (p.th < 8 && cutsWord(p, m))) continue;
        let ok = true, empty = 0;
        const val = {};
        p.order.forEach((n, i) => {
          const v = m[i + 1];
          // an empty value fits almost anything: "{0} {1} งาน" took "3 งาน" as ": 3 tasks". Worse at the start than at the end
          if (!v.trim()) empty += i === 0 && !p.lits[0] ? 2 : 1;
          // in quotes = a title someone gave (a meeting, a task): kept as it is unless the app itself has that text
          if (QUOTE.test(p.lits[i].slice(-1)) && QUOTE.test(p.lits[i + 1].charAt(0))) { val[n] = has(v.trim()) ? dict[v.trim()] : v; return; }
          const r = run(v, depth + 1); val[n] = r[0]; ok = ok && r[1];
        });
        // Thai left inside = someone's own words. A short pattern ("แก้ {0}") would then also fit a task title the user wrote,
        // so it only counts when the words around it say enough
        if (!ok && p.th < 8) continue;
        const out = dict[p.k].replace(/\{(\d+)\}/g, (x, n) => (n in val ? val[n] : x));
        if (ok && !empty) return [out, true];
        if (ok && (!fit || empty < fit[1])) fit = [out, empty];
        if (!ok && !best) best = [out, false];
      }
      return fit ? [fit[0], true] : best;
    }
    function split(t, depth, sep, all) {
      const parts = t.split(sep);
      if (parts.length < 2 || parts.length > 40) return null;
      const rs = parts.map((x, i) => (i % 2 ? [x, true] : run(x, depth + 1)));
      const ok = rs.every((r) => r[1]);
      return ok || (!all && rs.some((r, i) => r[0] !== parts[i])) ? [rs.map((r) => r[0]).join(''), ok] : null;
    }
    const memo = new Map();
    function core(t, depth) {
      const flat = t.replace(/\s+/g, ' ');
      if (has(flat)) return [dict[flat], true];
      if (names.has(flat)) return [t, true];
      if (depth > 4) return [t, false];
      let r = memo.get(t);
      if (r) return r;
      const long = flat.length > 500;   // nobody's label: at most its lines are looked at
      // pieces put together at run time, "3 งาน · ล่าสุด …": each on its own (a text that has its own dots first, whole)
      r = (!long && flat.includes('·') && match(flat, depth, true)) || split(t, depth, /(\n+)/, false) || split(t, depth, /( · )/, false);
      if (!r && !long) {
        r = match(flat, depth, false, 8);
        // other joints only when everything between them is known, and before a short pattern gets the chance to take it all
        if (!r || !r[1]) for (const sep of [/( (?:—|–|→|\|) )/, /(, |: | \/ )/, /([()])/]) { const s = split(t, depth, sep, true); if (s) { r = s; break; } }
        if (!r || !r[1]) { const m = match(flat, depth, false); if (m && (!r || m[1])) r = m; }
        if (!r || !r[1]) { const s = split(t, depth, /( )/, true); if (s) r = s; }
      }
      r = r || [t, false];
      if (memo.size > 8000) memo.clear();
      memo.set(t, r);
      return r;
    }
    const tr = (s) => {
      if (typeof s !== 'string' || !TH.test(s)) return s;
      let r = cache.get(s);
      if (r === undefined) {
        r = run(s, 0)[0];
        if (cache.size > 6000) cache.clear();
        cache.set(s, r);
      }
      return r;
    };
    tr.setNames = (list) => {
      const n = list.filter((x) => typeof x === 'string' && TH.test(x)).map((x) => x.trim());
      if (n.length === names.size && n.every((x) => names.has(x))) return;
      names.clear(); n.forEach((x) => names.add(x)); cache.clear(); memo.clear();
    };
    return tr;
  }

  function boot(w) {
    const lang = LANGS[w.I18N_LANG] ? w.I18N_LANG : 'th';
    const L = LANGS[lang];
    const off = lang === 'th' || !w.I18N_DICT;
    const tr = off ? Object.assign((s) => s, { setNames() {} }) : make(w.I18N_DICT);
    w.I18N = { make, boot, pairs, lang, langs: LANGS, voice: L.voice, loc: L.loc, tr, setNames: tr.setNames };
    delete w.I18N_DICT;
    if (off) return;

    for (const f of ['toLocaleString', 'toLocaleDateString', 'toLocaleTimeString']) {
      const real = Date.prototype[f];
      Date.prototype[f] = function (l, o) { return real.call(this, l === 'th-TH' ? L.loc : l, o); };
    }
    const C = w.CanvasRenderingContext2D && w.CanvasRenderingContext2D.prototype;
    if (C) for (const f of ['fillText', 'strokeText', 'measureText']) { const real = C[f]; C[f] = function (s, ...a) { return real.call(this, tr(s), ...a); }; }
    for (const f of ['confirm', 'alert', 'prompt']) { const real = w[f]; if (real) w[f] = (s, ...a) => real.call(w, tr(s), ...a); }
    if (w.Notification) {
      const N = w.Notification;
      w.Notification = new Proxy(N, { construct: (T, [title, o]) => new T(tr(title), o && o.body ? { ...o, body: tr(o.body) } : o) });
    }

    const doc = w.document;
    doc.documentElement.lang = lang;
    const ATTR = ['title', 'placeholder', 'aria-label', 'alt', 'label', 'data-tip', 'aria-description'];
    // code, editors and what someone is typing are never touched
    const SKIP = 'script,style,textarea,pre,code,.monaco-editor,[contenteditable="true"],[data-notr]';
    const text = (n) => {
      const s = n.nodeValue;
      if (!TH.test(s) || (n.parentElement && n.parentElement.closest(SKIP))) return;
      const r = tr(s);
      if (r !== s) n.nodeValue = r;
    };
    const attrs = (el) => {
      for (const a of ATTR) { const v = el.getAttribute(a); if (v && TH.test(v)) { const r = tr(v); if (r !== v) el.setAttribute(a, r); } }
    };
    const walk = (n) => {
      if (n.nodeType === 3) return text(n);
      if (n.nodeType !== 1) return;
      attrs(n);
      const it = doc.createTreeWalker(n, 5);   // elements and text
      while (it.nextNode()) { const c = it.currentNode; if (c.nodeType === 3) text(c); else attrs(c); }
    };
    new MutationObserver((list) => {
      for (const m of list) {
        if (m.type === 'characterData') text(m.target);
        else if (m.type === 'attributes') attrs(m.target);
        else m.addedNodes.forEach(walk);
      }
    }).observe(doc, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ATTR });
    walk(doc.documentElement);
  }

  return { LANGS, make, boot, pairs };
});
