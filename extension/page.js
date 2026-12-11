/* Run on the task site's own page (chrome.scripting, MAIN world), each one self-contained: they are sent to the page as source.
   Nothing here changes the site: reads are GET (or the page's own read-only POST) with the page's own login, or the rows
   already on the page. */

// one site's list, by its recipe Q: the rows on the page (dom), its API (the token is read here; it goes only to Deskside Office on
// this computer, so later pulls can call the API from there without Chrome until it runs out), or the page's text for the AI (ai)
export function pageSync(Q) {
  return (async () => {
    try {
      if (location.hostname !== Q.host) return { error: `เปิดหน้า ${Q.name} ก่อน แล้วกดอีกครั้ง` };
      // ---- the AI reads it: the visible text, and trimmed HTML for the links ----
      if (Q.ai) {
        let root = document.body;
        try { root = (Q.scope && document.querySelector(Q.scope)) || document.body; } catch { root = document.body; }
        const KEEP = /^(href|title|datetime|data-[\w-]+)$/, out = [];
        let n = 0;
        const walk = (el, d) => {
          if (n > 14000 || d > 30) return;
          for (const c of el.childNodes) {
            if (n > 14000) return;
            if (c.nodeType === 3) { const t = c.textContent.replace(/\s+/g, ' ').trim(); if (t) { const s = t.slice(0, 160); out.push(s); n += s.length; } }
            else if (c.nodeType === 1) {
              const tg = c.tagName.toLowerCase();
              if (/^(script|style|svg|noscript|iframe|canvas|img|video|audio|link|meta|template|button|input|select|textarea)$/.test(tg)) continue;
              if (!c.getClientRects().length) continue;
              let a = '';
              for (const at of c.attributes) if (KEEP.test(at.name)) a += ` ${at.name}="${at.value.slice(0, 120)}"`;
              const block = /^(a|tr|li|dl|dt|dd|td|th|p|h\d|article|section)$/.test(tg);
              if (block || a) { out.push(`<${tg}${a}>`); n += tg.length + a.length + 2; }
              walk(c, d + 1);
              if (block || a) out.push(`</${tg}>`);
            }
          }
        };
        walk(root, 0);
        const text = (root.innerText || '').slice(0, 9000);
        // a site with an API recipe: its answer too, every page of it (the screen may show one page of a longer list),
        // long texts cut and HTML taken out so the whole list fits
        let data;
        if (Q.api) {
          const r = await pageSync({ ...Q.api, host: Q.host, name: Q.name }).catch(() => null);
          const slim = (v, d = 0) => (d > 9 ? null : Array.isArray(v) ? v.slice(0, 300).map((x) => slim(x, d + 1))
            : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).slice(0, 60).map(([k, x]) => [k, slim(x, d + 1)]))
              : typeof v === 'string' ? (v.includes('<') ? v.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim() : v).slice(0, 300) : v);
          // (whole: cut here it was no longer JSON, and the app picks the rows out of it itself, 9 Dec 2026)
          if (r && r.data) data = slim(r.data);
        }
        if (!text.trim() && !data) return { error: 'หน้านี้ยังไม่มีข้อความ รอให้รายการงานขึ้นแล้วลองใหม่' };
        return { data: { __page: { url: location.href, title: document.title, text, html: out.join('').slice(0, 14000), data } } };
      }
      // ---- the rows on the page ----
      if (Q.dom) {
        const rows = [...document.querySelectorAll(Q.dom.items)];
        if (!rows.length) return { error: 'ไม่เจองานบนหน้านี้ เปิดหน้ารายการงานแล้วลองใหม่ หรือสอนหน้านี้ใหม่' };
        const val = (node, f) => (!node ? '' : f.attr ? (f.attr === 'href' ? node.href || node.getAttribute('href') || '' : node.getAttribute(f.attr) || '') : (node.innerText || node.textContent || '').trim().slice(0, 3000));
        // the value next to a label: dt → dd, a header cell → the next cell, or "label: value" in the text
        const byLabel = (base, f) => {
          let re, reIn;
          try { re = new RegExp(`^\\s*(?:${f.label})\\s*[:：]?\\s*$`, 'i'); reIn = new RegExp(`^\\s*(?:${f.label})\\s*[:：]\\s*(.+)$`, 'i'); } catch { return ''; }
          for (const el of base.querySelectorAll('dt,th,td,b,strong,label,span,div,p,li,h4,h5,h6,em')) {
            const t = (el.textContent || '').trim();
            if (t.length > 60 || !re.test(t)) continue;
            const nx = el.nextElementSibling;
            if (nx) return val(nx, f);
          }
          for (const line of String(base.innerText || base.textContent || '').split('\n')) { const m = reIn.exec(line.trim()); if (m) return m[1].trim().slice(0, 3000); }
          return '';
        };
        const items = rows.slice(0, 300).map((r) => {
          const o = {};
          for (const [k, f] of Object.entries(Q.dom.fields)) {
            let base = r;
            try { if (f.up) base = r.closest(f.up); } catch { base = null; }
            if (!base) { o[k] = ''; continue; }
            if (f.label) { o[k] = byLabel(base, f); continue; }
            let node = null;
            try { node = f.sel ? base.querySelector(f.sel) : base; } catch { /* a bad selector = empty */ }
            o[k] = val(node, f);
          }
          return o;
        });
        return { data: { items } };
      }
      // ---- its API: GET, or the read-only POST the page itself made; page by page when the recipe says so ----
      let tok = '';
      if (Q.auth) {
        tok = (window[Q.auth.storage] || localStorage).getItem(Q.auth.key) || '';
        try { const j = JSON.parse(tok); tok = j.access_token || j.accessToken || j.token || j.id_token || tok; } catch { /* plain string */ }
        tok = String(tok).replace(/^Bearer\s+/, '');
        if (!tok) return { error: `ยังไม่ได้ login ${Q.name}` };
      }
      const headers = tok ? { Authorization: `${Q.auth.scheme || 'Bearer'} ${tok}` } : {};
      if (Q.method === 'POST') headers['content-type'] = Q.ctype || 'application/json';
      const one = async (url) => {
        const r = await fetch(url, { method: Q.method === 'POST' ? 'POST' : 'GET', headers, body: Q.method === 'POST' ? Q.body : undefined, credentials: Q.cred || 'same-origin' });
        if (!r.ok) throw new Error(r.status === 401 || r.status === 403 ? `${Q.name} ไม่ให้อ่าน (HTTP ${r.status}) ลอง login ใหม่` : `อ่านงานไม่ได้ (HTTP ${r.status})`);
        return r.json();
      };
      if (!Q.pages) return { data: await one(Q.url), tok };
      const pick = (obj, path) => {
        let cur = [obj];
        for (const k of String(path || '').split('.').filter(Boolean)) {
          const next = [];
          for (const v of cur) { if (v == null) continue; if (k === '*') { if (Array.isArray(v)) next.push(...v); else if (typeof v === 'object') next.push(...Object.values(v)); } else if (typeof v === 'object' && k in v) next.push(v[k]); }
          cur = next;
        }
        return cur;
      };
      const pages = [];
      let before = '';
      for (let i = 0; i < Math.min(10, Q.pages.max || 5); i++) {
        const u = new URL(Q.url, location.href);
        u.searchParams.set(Q.pages.param, String((Q.pages.start || 0) + i * (Q.pages.step || 1)));
        const j = await one(u.href);
        const its = pick(j, Q.items);
        const sig = JSON.stringify(its[0] || null).slice(0, 300);
        if (!its.length || sig === before) break;   // past the last page (or a site that ignores the page number)
        pages.push(j);
        before = sig;
      }
      return { data: { __pages: pages }, tok };
    } catch (e) { return { error: String(e.message || e).startsWith('อ่าน') || String(e.message).includes('ไม่ให้อ่าน') ? e.message : `อ่านงานไม่ได้: ${e.message}` }; }
  })();
}

/* what the AI needs to work a task page out: the JSON calls the page made (recorded by hook.js while the page reloaded, or
   read again with GET), each with how it was let in (same-origin, cookie, or a bearer token found in storage, sent as the
   storage key's NAME only); the visible part of the page as trimmed HTML, and its text. */
export function pageLearn(appOrigin) {
  return (async () => {
    try {
      const t0 = Date.now();
      const skip = /\.(m?js|css|png|jpe?g|gif|svg|woff2?|ttf|ico|webp|map|mp4)(\?|$)|google|analytics|sentry|hotjar|clarity|iconify|fonts\.|gstatic|doubleclick|facebook|newrelic|datadog|segment|intercom/i;
      const toks = [];
      for (const s of ['localStorage', 'sessionStorage']) {
        try {
          const st = window[s];
          for (let i = 0; i < st.length; i++) {
            const k = st.key(i), v = st.getItem(k) || '';
            let t = '';
            if (/^(Bearer\s+)?eyJ[\w-]+\.[\w-]+\./.test(v)) t = v.replace(/^Bearer\s+/, '');
            else if (v[0] === '{') {
              try { const j = JSON.parse(v); const c = j.access_token || j.accessToken || j.token || j.id_token || j.idToken; if (typeof c === 'string' && c.length > 20) t = c; } catch { /* not JSON */ }
            }
            if (t) toks.push([`${s}|${k}`, t]);
          }
        } catch { /* storage blocked */ }
      }
      const cut = (v, d, n) => (Array.isArray(v) ? v.slice(0, n).map((x) => cut(x, d + 1, n)).concat(v.length > n ? [`…และอีก ${v.length - n}`] : [])
        : v && typeof v === 'object' ? (d > 7 ? '{…}' : Object.fromEntries(Object.entries(v).slice(0, 80).map(([k, x]) => [k, cut(x, d + 1, n)])))
          : typeof v === 'string' ? (v.length > 200 ? `${v.slice(0, 200)}…` : v) : v);
      const small = (j) => { let s = cut(j, 0, 12); if (JSON.stringify(s).length > 20000) s = cut(j, 0, 4); return JSON.stringify(s).length > 20000 ? null : s; };
      const eps = [];
      const seen = new Set();
      // 1) what hook.js saw the page call (GET and POST, with the page's own body); a token it used is matched to its storage key by name.
      //    A busy page makes dozens of calls (menus, master data, profile…): the ones that look like a list of tasks go first
      const listLen = (v, d = 0) => {
        if (d > 6 || !v || typeof v !== 'object') return 0;
        if (Array.isArray(v)) return Math.max(v.length && v[0] && typeof v[0] === 'object' ? v.length : 0, ...v.slice(0, 3).map((x) => listLen(x, d + 1)));
        return Math.max(0, ...Object.values(v).slice(0, 40).map((x) => listLen(x, d + 1)));
      };
      const score = (r) => Math.min(listLen(r.json), 50) + (/task|ticket|issue|todo|kanban|ganban|board|card|work|job|assign/i.test(r.url) ? 60 : 0)
        - (/master|menu|config|setting|profile|permission|role|lookup|option|dropdown|i18n|locale|token|auth/i.test(r.url) ? 40 : 0);
      const recs = [];
      for (const r of (window.__aoNet || [])) {
        const sig = `${r.method} ${r.url} ${r.body || ''}`;
        if (seen.has(sig) || skip.test(r.url) || r.url.startsWith(appOrigin)) continue;
        seen.add(sig);
        recs.push(r);
      }
      recs.sort((a, b) => score(b) - score(a));
      for (const r of recs) {
        if (eps.length >= 12) break;
        const sample = small(r.json);
        if (!sample) continue;
        let how = new URL(r.url).origin === location.origin ? 'same' : 'cookie';
        const used = window.__aoAuth && window.__aoAuth.get(r.url);
        if (used) { const hit = toks.find(([, t]) => used.replace(/^Bearer\s+/i, '') === t); how = hit ? `bearer|${hit[0]}` : 'memory'; }
        eps.push({ url: r.url, method: r.method, body: r.method === 'POST' ? String(r.body || '').slice(0, 8000) : undefined, ctype: r.ctype || undefined, how, size: r.size || 0, sample });
      }
      // 2) the calls in the browser's list that were not recorded: read again with GET (same-origin, each token, cookie)
      const urls = [...new Set(performance.getEntriesByType('resource')
        .filter((e) => e.initiatorType === 'fetch' || e.initiatorType === 'xmlhttprequest').map((e) => e.name)
        .filter((u) => /^https?:/.test(u) && !skip.test(u) && !u.startsWith(appOrigin) && !seen.has(`GET ${u} `)))].reverse().slice(0, 40);
      for (const u of urls) {
        if (eps.length >= 12 || Date.now() - t0 > 25000) break;
        const tries = [['same', {}], ...toks.map(([k, t]) => [`bearer|${k}`, { headers: { Authorization: `Bearer ${t}` } }]), ['cookie', { credentials: 'include' }]];
        for (const [h, o] of tries) {
          try {
            const r = await fetch(u, o);
            if (!r.ok) continue;
            if (!/json/i.test(r.headers.get('content-type') || '')) break;
            const j = await r.json();
            const sample = small(j);
            if (sample) eps.push({ url: u, method: 'GET', how: h, size: JSON.stringify(j).length, sample });
            break;
          } catch { /* next way in */ }
        }
      }
      const KEEP = /^(id|class|href|role|title|aria-label|datetime|data-[\w-]+)$/, out = [];
      let n = 0;
      const walk = (el, d) => {
        if (n > 16000 || d > 30) return;
        for (const c of el.childNodes) {
          if (n > 16000) return;
          if (c.nodeType === 3) {
            const t = c.textContent.replace(/\s+/g, ' ').trim();
            if (t) { const s = t.slice(0, 120); out.push(s); n += s.length; }
          } else if (c.nodeType === 1) {
            const tg = c.tagName.toLowerCase();
            if (/^(script|style|svg|noscript|iframe|canvas|img|video|audio|link|meta|template)$/.test(tg) || c.id === '__aoibx') continue;
            if (!c.getClientRects().length) continue;
            let a = '';
            for (const at of c.attributes) {
              if (!KEEP.test(at.name)) continue;
              let v = at.value;
              if (at.name === 'class') v = v.split(/\s+/).slice(0, 3).join(' ');
              a += ` ${at.name}="${v.slice(0, 80)}"`;
            }
            out.push(`<${tg}${a}>`); n += tg.length + a.length + 2;
            walk(c, d + 1);
            out.push(`</${tg}>`);
          }
        }
      };
      walk(document.body, 0);
      // (our own "กำลังเก็บข้อมูล…" note in the corner is not the page: the AI once read it as the page's loading text)
      const note = document.getElementById('__aoibx'), noteText = note ? note.innerText : '';
      const text = (document.body.innerText || '').replace(noteText, '');
      return { learn: { url: /[#&](code|state|access_token)=/.test(location.hash) ? location.href.split('#')[0] : location.href, title: document.title, text: text.slice(0, 4000), html: out.join('').slice(0, 16000), endpoints: eps, recorded: !!window.__aoNet } };
    } catch (e) { return { error: `เก็บข้อมูลหน้านี้ไม่ได้: ${e.message}` }; }
  })();
}

// what you right-clicked: the selection with its line breaks, the link's text, the page's title
export function pageGrab(linkUrl) {
  const sel = String(window.getSelection ? window.getSelection().toString() : '').trim();
  let linkText = '';
  if (linkUrl) { for (const a of document.querySelectorAll('a[href]')) if (a.href === linkUrl) { linkText = (a.innerText || a.textContent || '').trim(); break; } }
  const h1 = document.querySelector('h1');
  return { sel: sel.slice(0, 5000), linkText: linkText.slice(0, 300), title: document.title, h1: h1 ? h1.innerText.trim().slice(0, 200) : '' };
}

// a note in the page's corner (so you see the result even after the popup closed)
export function pageSay(text, bad) {
  let d = document.getElementById('__aoibx');
  if (!d) {
    d = document.createElement('div');
    d.id = '__aoibx';
    d.style.cssText = 'position:fixed;z-index:2147483647;right:20px;bottom:20px;max-width:380px;padding:12px 16px 12px 44px;border-radius:12px;font:14px/1.45 system-ui,sans-serif;color:#fff;box-shadow:0 8px 28px rgba(0,0,0,.35);border:1px solid rgba(255,200,69,.45)';
    document.body.appendChild(d);
  }
  d.style.background = bad ? '#b3261e' : '#1d2742';
  d.textContent = text;
  const ic = document.createElement('b');
  ic.textContent = bad ? '!' : '📥';
  ic.style.cssText = 'position:absolute;left:14px;top:50%;transform:translateY(-50%);font-size:18px';
  d.prepend(ic);
  clearTimeout(d._t);
  d._t = setTimeout(() => d.remove(), 7000);
}

/* "แจ้งกลับเว็บต้นทาง": put the summary in this page's comment box. The box remembered for this site when it is there (the page
   may still be drawing it: looked for up to 8 s), else a bar asks you to click the box once (a "comment" button first is fine:
   whatever editable box gets the focus is the one). Typed in, never sent: you press the page's own button.
   words: the bar's texts in the app's language (the background translates; this runs in the page) */
export function pageReply(text, saved, words = {}) {
  const NL = String.fromCharCode(10);
  const editable = (el) => !!el && el.nodeType === 1 && !el.disabled && !el.readOnly
    && (el.tagName === 'TEXTAREA' || (el.tagName === 'INPUT' && /^(text|search)?$/i.test(el.getAttribute('type') || '')) || el.isContentEditable);
  const top = (el) => { while (el && el.isContentEditable && el.parentElement && el.parentElement.isContentEditable) el = el.parentElement; return el; };
  const shown = (el) => { const r = el.getBoundingClientRect(); return r.width > 20 && r.height > 10; };
  const okId = (id) => id && !/\d{3,}|:/.test(id);
  const path = (el) => {
    if (okId(el.id)) return '#' + CSS.escape(el.id);
    const parts = [];
    for (let e = el; e && e.nodeType === 1 && e !== document.body && parts.length < 6; e = e.parentElement) {
      if (e !== el && okId(e.id)) { parts.unshift('#' + CSS.escape(e.id)); break; }
      let p = e.tagName.toLowerCase();
      const cls = [...e.classList].filter((c) => !/\d{3,}|focus|active|hover|^ng-|^css-|^sc-/.test(c)).slice(0, 2);
      if (cls.length) p += '.' + cls.map((c) => CSS.escape(c)).join('.');
      const sib = e.parentElement ? [...e.parentElement.children].filter((x) => x.tagName === e.tagName) : [];
      if (sib.length > 1) p += `:nth-of-type(${sib.indexOf(e) + 1})`;
      parts.unshift(p);
    }
    return parts.join(' > ');
  };
  const describe = (el) => ({ sel: path(el), ph: el.getAttribute('placeholder') || '', aria: el.getAttribute('aria-label') || '', name: el.getAttribute('name') || '' });
  const find = () => {
    if (!saved) return null;
    let el = null;
    try { el = document.querySelector(saved.sel); } catch { /* a selector this page no longer takes */ }
    if (editable(el) && shown(el)) return el;
    for (const e of document.querySelectorAll('textarea, input, [contenteditable]')) {
      if (!editable(e) || !shown(e)) continue;
      if ((saved.ph && e.getAttribute('placeholder') === saved.ph) || (saved.aria && e.getAttribute('aria-label') === saved.aria) || (saved.name && e.getAttribute('name') === saved.name)) return top(e);
    }
    return null;
  };
  const fill = (el) => {
    el.focus();
    if (el.isContentEditable) {
      const s = getSelection(), r = document.createRange();
      r.selectNodeContents(el); r.collapse(false); s.removeAllRanges(); s.addRange(r);
      const t = ((el.innerText || '').trim() ? NL : '') + text;
      if (!document.execCommand('insertText', false, t)) { el.append(document.createTextNode(t)); el.dispatchEvent(new InputEvent('input', { bubbles: true })); }
    } else {
      const proto = el.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
      const v = el.value.trim() ? el.value.replace(/\s+$/, '') + NL + text : text;
      Object.getOwnPropertyDescriptor(proto, 'value').set.call(el, el.tagName === 'INPUT' ? v.split(NL).filter(Boolean).join(' · ') : v);
      el.dispatchEvent(new Event('input', { bubbles: true }));
      el.dispatchEvent(new Event('change', { bubbles: true }));
    }
    el.scrollIntoView({ block: 'center', behavior: 'smooth' });
    const o = el.style.outline, oo = el.style.outlineOffset;
    el.style.outline = '3px solid #ffc845'; el.style.outlineOffset = '2px';
    setTimeout(() => { el.style.outline = o; el.style.outlineOffset = oo; }, 2500);
  };
  return new Promise((done) => {
    const t0 = Date.now();
    const look = () => {
      const el = find();
      if (el) { fill(el); return done({ how: 'fill', box: describe(el) }); }
      if (saved && Date.now() - t0 < 8000) return setTimeout(look, 500);
      pick();
    };
    function pick() {
      const bar = document.createElement('div');
      bar.id = '__aoreply';
      bar.style.cssText = 'position:fixed;z-index:2147483647;left:50%;top:14px;transform:translateX(-50%);max-width:min(620px,92vw);padding:12px 16px;border-radius:12px;font:14px/1.5 system-ui,sans-serif;color:#fff;background:#1d2742;border:1px solid rgba(255,200,69,.6);box-shadow:0 10px 30px rgba(0,0,0,.4);display:flex;gap:12px;align-items:center';
      bar.innerHTML = '<b style="font-size:18px">📤</b><span><b>Deskside Office:</b> </span>';
      bar.lastChild.append(words.pick || 'คลิกช่องคอมเมนต์ที่จะวางสรุปงาน (ครั้งแรกของเว็บนี้ ครั้งต่อไปจะวางให้เลย)');
      const x = document.createElement('button');
      x.type = 'button';
      x.textContent = words.cancel || 'ยกเลิก';
      x.style.cssText = 'flex:none;padding:5px 12px;border-radius:8px;border:1px solid rgba(255,255,255,.3);background:transparent;color:#fff;cursor:pointer;font:inherit';
      bar.appendChild(x);
      document.body.appendChild(bar);
      let timer = 0;
      const end = (v) => { clearTimeout(timer); document.removeEventListener('focusin', on, true); document.removeEventListener('keydown', esc, true); bar.remove(); done(v); };
      const on = (e) => { const el = top(e.target); if (!editable(el) || bar.contains(el)) return; fill(el); end({ how: 'pick', box: describe(el) }); };
      const esc = (e) => { if (e.key === 'Escape') end({ how: 'paste', cancel: true }); };
      x.onclick = () => end({ how: 'paste', cancel: true });
      document.addEventListener('focusin', on, true);
      document.addEventListener('keydown', esc, true);
      timer = setTimeout(() => end({ how: 'paste' }), 180000);
    }
    look();
  });
}
