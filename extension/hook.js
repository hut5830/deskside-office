/* Runs in the site's page (MAIN world, before its own scripts) only while you teach Deskside Office that site: the extension
   registers it for that one site, reloads the page once, reads what it saw, and removes it again.
   It notes the JSON calls the page makes (method, URL, the body of a POST, the answer) so the AI can see a POST/GraphQL
   list too. A login header the page sends stays here in memory: only the name of the storage key it came from is reported. */
(() => {
  if (window.__aoNet) return;
  const net = (window.__aoNet = []);
  const auth = (window.__aoAuth = new Map());
  const skip = /\.(m?js|css|png|jpe?g|gif|svg|woff2?|ttf|ico|webp|map|mp4)(\?|$)|google|analytics|sentry|hotjar|clarity|doubleclick|facebook|newrelic|datadog|segment|intercom/i;
  // the browser keeps only 250 loads by default: a site with hundreds of script/icon files (a company task site) fills it before its list loads
  try { performance.setResourceTimingBufferSize(3000); } catch { /* old browser */ }
  const note = (rec) => { if (net.length < 200 && !skip.test(rec.url)) net.push(rec); };
  const authOf = (h) => {
    if (!h) return '';
    try {
      if (typeof h.get === 'function') return h.get('authorization') || '';
      if (Array.isArray(h)) { const e = h.find(([k]) => String(k).toLowerCase() === 'authorization'); return e ? String(e[1]) : ''; }
      for (const [k, v] of Object.entries(h)) if (k.toLowerCase() === 'authorization') return String(v);
    } catch { /* odd headers */ }
    return '';
  };
  const bodyText = (b) => (typeof b === 'string' ? b.slice(0, 8000) : '');

  const ofetch = window.fetch;
  window.fetch = function (input, init) {
    let url = '', method = 'GET', body = '', a = '';
    try {
      const req = input instanceof Request ? input : null;
      url = new URL(req ? req.url : String(input), location.href).href;
      method = String((init && init.method) || (req && req.method) || 'GET').toUpperCase();
      body = bodyText(init && init.body);
      a = authOf(init && init.headers) || (req ? authOf(req.headers) : '');
    } catch { /* not a URL we can read */ }
    const p = ofetch.apply(this, arguments);
    if (url && (method === 'GET' || method === 'POST')) {
      p.then((res) => {
        if (!/json/i.test(res.headers.get('content-type') || '')) return;
        res.clone().text().then((t) => {
          let json;
          try { json = JSON.parse(t); } catch { return; }
          if (a) auth.set(url, a);
          note({ url, method, body, ctype: method === 'POST' ? 'application/json' : '', size: t.length, json });
        }).catch(() => {});
      }).catch(() => {});
    }
    return p;
  };

  const XO = XMLHttpRequest.prototype.open, XH = XMLHttpRequest.prototype.setRequestHeader, XS = XMLHttpRequest.prototype.send;
  XMLHttpRequest.prototype.open = function (method, url) {
    try { this.__ao = { method: String(method || 'GET').toUpperCase(), url: new URL(String(url), location.href).href, a: '' }; } catch { this.__ao = null; }
    return XO.apply(this, arguments);
  };
  XMLHttpRequest.prototype.setRequestHeader = function (k, v) {
    if (this.__ao && String(k).toLowerCase() === 'authorization') this.__ao.a = String(v);
    return XH.apply(this, arguments);
  };
  XMLHttpRequest.prototype.send = function (b) {
    const me = this.__ao;
    if (me && (me.method === 'GET' || me.method === 'POST')) {
      me.body = bodyText(b);
      this.addEventListener('load', () => {
        try {
          if (!/json/i.test(this.getResponseHeader('content-type') || '')) return;
          const asObj = this.responseType === 'json' && this.response && typeof this.response === 'object';
          const t = asObj ? JSON.stringify(this.response) : typeof this.response === 'string' ? this.response : this.responseText;
          const json = asObj ? this.response : JSON.parse(t);
          if (me.a) auth.set(me.url, me.a);
          note({ url: me.url, method: me.method, body: me.body, ctype: me.method === 'POST' ? 'application/json' : '', size: t.length, json });
        } catch { /* not JSON */ }
      });
    }
    return XS.apply(this, arguments);
  };
})();
