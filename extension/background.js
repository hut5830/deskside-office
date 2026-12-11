/* Deskside Office extension: finds the app on this computer, keeps the badge (new tasks, or ✋ a teammate waiting for your
   answer) and the glow on sites it knows, and does what the popup / the app / the right-click menu ask:
   pull a page, teach a page (recording the calls it makes), send a selection as a task, answer a permission request. */
import { pageSync, pageLearn, pageGrab, pageSay, pageReply } from './page.js';
import { T, langReady, syncLang } from './lang.js';

const PORTS = Array.from({ length: 27 }, (_, i) => 4173 + i);   // the launcher picks 4173 first, then the next free one
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
// a site's permission pattern (match patterns take no port)
const sitePattern = (url) => { const u = new URL(url); return `${u.protocol}//${u.hostname}/*`; };

async function ping(o, ms = 900) {
  const c = new AbortController();
  const t = setTimeout(() => c.abort(), ms);
  try { const r = await fetch(`${o}/api/ping`, { signal: c.signal }); const j = await r.json(); return j.app === 'deskside-office' || j.app === 'agent-office'; } catch { return false; } finally { clearTimeout(t); }
}
async function findApp() {
  const { app } = await chrome.storage.local.get('app');
  if (app && await ping(app)) return app;
  const hits = await Promise.all(PORTS.map(async (p) => ((await ping(`http://127.0.0.1:${p}`)) ? `http://127.0.0.1:${p}` : null)));
  const o = hits.find(Boolean) || null;
  if (o) await chrome.storage.local.set({ app: o }); else await chrome.storage.local.remove('app');
  return o;
}
async function api(o, body) {
  // (a GET says which version this is: the app tells you when Chrome still runs an older one)
  // (30 s at most: a call that never came back held up the end of the pull, and the morning window stayed open, 9 Dec 2026)
  const r = await fetch(body ? `${o}/api/ext` : `${o}/api/ext?v=${chrome.runtime.getManifest().version}`, { ...(body ? { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) } : {}), signal: AbortSignal.timeout(30000) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || `HTTP ${r.status}`);
  return j;
}
// the app and what it holds for us; null app = not running
async function load() {
  const app = await findApp();
  if (!app) { await show(null); return { app: null }; }
  try { const s = await api(app); if (await syncLang(app, s)) menus(); await show(s); closeMorning(app, s); selfUpdate(s); return { app, s }; } catch (e) { await show(null); return { app: null, error: e.message }; }
}

// the app was updated and its folder (which Chrome loads this extension from, unpacked) holds a newer version: load it, so
// nobody has to press Reload on chrome://extensions. Once per version: a copy loaded from some other folder stays old, no loop
const older = (a, b) => { const x = String(a).split('.').map(Number), y = String(b).split('.').map(Number); for (let i = 0; i < Math.max(x.length, y.length); i++) { if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) < (y[i] || 0); } return false; };
async function selfUpdate(s) {
  const want = s && s.extDirVer, mine = chrome.runtime.getManifest().version;
  if (!want || !/^[\d.]+$/.test(want) || !older(mine, want) || s.pulling) return;
  const { reloadedFor } = await chrome.storage.local.get('reloadedFor');
  if (reloadedFor === want) return;
  await chrome.storage.local.set({ reloadedFor: want });
  chrome.runtime.reload();
}

/* ---- the icon: dim everywhere, glowing gold on a site it can pull from; the badge counts new tasks, red when someone waits ---- */
// one drawing per toolbar size (icon16/icon32: the simple keycap made for small sizes, not the big icon shrunk)
const bmps = {};
async function iconSet(glow) {
  const out = {};
  for (const n of [16, 32]) {
    if (!bmps[n]) bmps[n] = await createImageBitmap(await (await fetch(chrome.runtime.getURL(`icon${n}.png`))).blob());
    const bmp = bmps[n];
    const c = new OffscreenCanvas(n, n), x = c.getContext('2d');
    if (glow) {
      const r = n * 0.24;
      x.fillStyle = '#ffc845';
      x.beginPath(); x.roundRect(0, 0, n, n, r); x.fill();
      const p = n === 16 ? 1.5 : 2.5;
      x.save(); x.beginPath(); x.roundRect(p, p, n - 2 * p, n - 2 * p, r * 0.8); x.clip();
      x.drawImage(bmp, p, p, n - 2 * p, n - 2 * p); x.restore();
    } else {
      x.filter = 'saturate(0.45) brightness(0.85)';
      x.drawImage(bmp, 0, 0, n, n);
    }
    out[n] = x.getImageData(0, 0, n, n);
  }
  return out;
}
async function show(s) {
  const n = s ? s.items.length : 0, asks = s ? (s.permits || []).length : 0;
  await chrome.action.setBadgeBackgroundColor({ color: asks ? '#e5484d' : '#ffc845' });
  if (chrome.action.setBadgeTextColor) await chrome.action.setBadgeTextColor({ color: asks ? '#ffffff' : '#1d2742' });
  await chrome.action.setBadgeText({ text: asks ? `✋${asks}` : n ? String(Math.min(n, 99)) : '' });
  await langReady;
  await chrome.action.setTitle({ title: T(!s ? 'Deskside Office (ไม่ได้เปิดแอป)' : asks ? `Deskside Office · มี ${asks} คำขออนุญาตรอคุณ` : n ? `Deskside Office · งานใหม่ ${n} งาน` : 'Deskside Office') });
  await notifyPermits(s);
  const hosts = s ? [...new Set(s.sources.filter((x) => x.q).map((x) => x.host))].sort() : [];
  const { glowFor } = await chrome.storage.session.get('glowFor');
  if (JSON.stringify(hosts) === glowFor) return;
  await chrome.storage.session.set({ glowFor: JSON.stringify(hosts) });
  await new Promise((r) => chrome.declarativeContent.onPageChanged.removeRules(undefined, r));
  if (!hosts.length) return;
  const imageData = await iconSet(true);
  chrome.declarativeContent.onPageChanged.addRules([{
    conditions: hosts.map((h) => new chrome.declarativeContent.PageStateMatcher({ pageUrl: { hostEquals: h } })),
    actions: [new chrome.declarativeContent.SetIcon({ imageData })],
  }]);
}

/* ---- a teammate asks to run something: a Chrome notification with allow / deny (gone again once anyone answers) ---- */
async function notifyPermits(s) {
  const now = s ? s.permits || [] : [];
  const { seenPermits = [] } = await chrome.storage.session.get('seenPermits');
  for (const p of now) {
    if (seenPermits.includes(p.id)) continue;
    chrome.notifications.create(`permit:${p.id}`, {
      type: 'basic', iconUrl: 'icon.png', title: T(`✋ ${p.name} ขออนุญาต ${p.tool}`),
      message: String(p.text || p.why || '').slice(0, 300), contextMessage: 'Deskside Office', priority: 2, requireInteraction: true,
      buttons: [{ title: T('อนุญาต') }, { title: T('ไม่อนุญาต') }],
    }, () => void chrome.runtime.lastError);
  }
  for (const id of seenPermits) if (!now.some((p) => p.id === id)) chrome.notifications.clear(`permit:${id}`);
  await chrome.storage.session.set({ seenPermits: now.map((p) => p.id) });
}
chrome.notifications.onButtonClicked.addListener(async (nid, i) => {
  if (!nid.startsWith('permit:')) return;
  chrome.notifications.clear(nid);
  try { await op({ op: 'permit', id: nid.slice(7), allow: i === 0 }); } catch { /* already answered elsewhere */ }
});
chrome.notifications.onClicked.addListener((nid) => { if (nid.startsWith('permit:') && chrome.action.openPopup) chrome.action.openPopup().catch(() => {}); });

/* ---- right-click → a task: the selection (or the link, or the page), checked in a small window before it goes ---- */
async function menus() {
  await langReady;
  chrome.contextMenus.removeAll(() => {
    chrome.contextMenus.create({ id: 'ao-clip', title: T('ส่งเข้า Deskside Office เป็นงาน'), contexts: ['selection', 'link', 'page'] }, () => void chrome.runtime.lastError);
  });
}
async function clipFrom(tab, info = {}) {
  let g = {};
  if (tab && tab.id != null) { try { const [r] = await chrome.scripting.executeScript({ target: { tabId: tab.id }, func: pageGrab, args: [info.linkUrl || ''] }); g = (r && r.result) || {}; } catch { /* a page Chrome won't let us read */ } }
  const sel = String(g.sel || info.selectionText || '').trim();
  const lines = sel.split(/\n+/).map((s) => s.trim()).filter(Boolean);
  const pageUrl = (tab && tab.url) || info.pageUrl || '';
  let site = '';
  try { site = new URL(pageUrl).hostname; } catch { /* no page */ }
  const draft = {
    title: (lines[0] || g.linkText || g.h1 || g.title || (tab && tab.title) || '').slice(0, 140),
    detail: lines.length > 1 ? lines.slice(1).join('\n') : lines[0] && lines[0].length > 140 ? lines[0] : '',
    url: info.linkUrl || pageUrl, site, pageTitle: g.title || (tab && tab.title) || '',
  };
  const id = Date.now().toString(36);
  await chrome.storage.session.set({ [`clip:${id}`]: draft });
  await chrome.windows.create({ url: chrome.runtime.getURL(`clip.html#${id}`), type: 'popup', width: 460, height: 600, focused: true });
}
chrome.contextMenus.onClicked.addListener((info, tab) => { if (info.menuItemId === 'ao-clip') clipFrom(tab, info); });
chrome.commands.onCommand.addListener((cmd, tab) => { if (cmd === 'clip') clipFrom(tab); });

async function boot() {
  await chrome.storage.session.remove(['glowFor', 'seenPermits']);
  try { await chrome.action.setIcon({ imageData: await iconSet(false) }); } catch { /* keep the file icon */ }
  menus();
  chrome.alarms.create('poll', { periodInMinutes: 0.5 });
  await load();
  listen();
}
chrome.runtime.onInstalled.addListener(boot);
chrome.runtime.onStartup.addListener(boot);
chrome.alarms.onAlarm.addListener(async (a) => { if (a.name === 'poll') { await load(); listen(); } });

/* ---- the app's long poll: "ดึงงานทุกเว็บ", or something to show now (a permission request); the alarm restarts it ---- */
let listening = false;
async function listen() {
  if (listening) return;
  listening = true;
  try {
    for (;;) {
      const app = await findApp();
      if (!app) break;
      let j;
      try { j = await (await fetch(`${app}/api/ext/wait`, { signal: AbortSignal.timeout(40000) })).json(); } catch { break; }
      if (j.pull) await pullAll(app, j.pull).catch(() => {});
      else if (j.reply) replyOn(app, j.reply).catch(() => {});   // (not awaited: it waits for your click on the page)
      else if (j.wake) await load();
    }
  } finally { listening = false; }
}
/* the small "pulling this morning's tasks" window the app opens Chrome with: closed when the pull is over. Also on every check
   (every 30 s): it used to stay open when the pull went another way (no Chrome needed, or it never came to the extension) */
async function closeMorning(app, s) {
  if (!s || s.pulling || !s.autoToday) return;
  try {
    const port = new URL(app).port;
    for (const t of await chrome.tabs.query({})) if (t.url && /\/auto-pull(\?|$)/.test(t.url) && new URL(t.url).port === port) chrome.tabs.remove(t.id).catch(() => {});
  } catch { /* nothing to close */ }
}
async function pullAll(app, p) {
  const s = await api(app);
  await api(app, { key: s.key, op: 'pull-start', id: p.id });
  const results = [];
  for (const src of s.sources.filter((x) => x.q && (!p.sources.length || p.sources.includes(x.id)))) {
    let r;
    try { r = await pullOne(app, s.key, src); } catch (e) { r = { error: e.message }; }
    results.push({ source: src.id, name: src.name, ...r });
  }
  await api(app, { key: s.key, op: 'pull-done', id: p.id, results }).catch(() => {});
  // the small "pulling this morning's tasks" window the app opened Chrome with: done, close it (the last window = Chrome quits,
  // as it was before the app opened it). Before load(), which used to come first and could hold it up
  try {
    const host = new URL(app);
    for (const t of await chrome.tabs.query({})) if (t.url && /\/auto-pull(\?|$)/.test(t.url) && new URL(t.url).port === host.port) chrome.tabs.remove(t.id).catch(() => {});
  } catch { /* nothing to close */ }
  await load();
}
function waitLoad(tabId, ms = 20000) {
  return new Promise((done) => {
    const t = setTimeout(fin, ms);
    function fin() { clearTimeout(t); chrome.tabs.onUpdated.removeListener(on); done(); }
    function on(id, info) { if (id === tabId && info.status === 'complete') fin(); }
    chrome.tabs.onUpdated.addListener(on);
    chrome.tabs.get(tabId).then((t2) => { if (t2.status === 'complete') fin(); }, fin);
  });
}
async function onPage(tabId, func, args) {
  const [r] = await chrome.scripting.executeScript({ target: { tabId }, world: 'MAIN', func, args });
  return r && r.result;
}
async function post(app, body) {
  const r = await fetch(`${app}/api/inbox`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || `HTTP ${r.status}`);
  return j;
}
// one site: a tab of it that is already open, else its task page in a minimized window (closed again after); the page's own login
async function pullOne(app, key, src) {
  const page = src.page || `https://${src.host}/`;
  if (!(await chrome.permissions.contains({ origins: [sitePattern(page)] }))) return { error: 'ยังไม่ได้อนุญาต: เปิดเว็บนี้แล้วกดไอคอน Deskside Office → ดึงงาน หนึ่งครั้ง' };
  const read = async (tabId, tries) => {
    let got = null;
    for (let i = 0; i < tries; i++) {   // a single-page app fills in its list (and its login) a moment after "complete"
      got = await onPage(tabId, pageSync, [src.q]).catch((e) => ({ error: /error page|cannot access|no frame|no tab/i.test(e.message) ? `เปิดหน้า ${src.name} ไม่ได้ (เว็บไม่ตอบหรือออฟไลน์)` : e.message }));
      if (got && got.data) return got;
      await sleep(2000);
    }
    return got;
  };
  let got = null;
  // a tab on the same page first (a site may have several recipes, one per board)
  const open = (await chrome.tabs.query({ url: sitePattern(page) })).sort((a, b) => Number(sameDoc(b.url, page)) - Number(sameDoc(a.url, page)));
  if (open.length && sameDoc(open[0].url, page)) got = await read(open[0].id, 1);
  let win = null;
  if (!got || !got.data) {
    win = await chrome.windows.create({ url: page, focused: false, state: 'minimized' });
    const tabId = win.tabs[0].id;
    await waitLoad(tabId);
    got = await read(tabId, 8);
    if (got && !got.data) {
      const t = await chrome.tabs.get(tabId).catch(() => null);
      if (t && t.url && new URL(t.url).hostname !== src.host) got = { error: `ต้อง login ${src.name} ใน Chrome ก่อน` };
    }
  }
  if (win) chrome.windows.remove(win.id).catch(() => {});
  if (!got || !got.data) return { error: (got && got.error) || 'อ่านหน้านี้ไม่ได้' };
  // (tok: the site's login token, to Deskside Office only: the next pulls go without Chrome until it runs out)
  const j = await post(app, { key, source: src.id, data: got.data, tok: got.tok || undefined });
  return { count: j.count, fresh: j.fresh, dups: j.dups, ai: !!j.ai, cached: !!j.cached, cost: j.cost || 0 };
}
const sameDoc = (a, b) => { try { const x = new URL(a), y = new URL(b); return x.host === y.host && x.pathname === y.pathname; } catch { return false; } };

/* ---- "แจ้งกลับเว็บต้นทาง" from the app: open the task's page (a tab already on it first), then type the summary into its comment
   box (remembered per site after you click it once). A site the extension may not read: the page opens, the app copied the text. */
const noHash = (u) => String(u || '').split('#')[0];
async function replyOn(app, r) {
  const s = await api(app);
  const done = (body) => api(app, { key: s.key, op: 'reply-done', id: r.id, ...body }).catch(() => {});
  let tab = (await chrome.tabs.query({})).find((t) => t.url && noHash(t.url) === noHash(r.url));
  try {
    if (tab) await chrome.tabs.update(tab.id, { active: true });
    else {
      try { tab = await chrome.tabs.create({ url: r.url, active: true }); } catch { const w = await chrome.windows.create({ url: r.url, focused: true }); tab = w.tabs[0]; }
      await waitLoad(tab.id);
    }
    await chrome.windows.update(tab.windowId, { focused: true }).catch(() => {});
  } catch (e) { return done({ error: `เปิดหน้างานไม่ได้: ${e.message}` }); }
  if (!(await chrome.permissions.contains({ origins: [sitePattern(r.url)] }))) return done({ how: 'paste' });
  const host = new URL(r.url).hostname;
  const { replyBox = {} } = await chrome.storage.local.get('replyBox');
  let got = null;
  for (let i = 0; i < 3 && !got; i++) {   // a page that is still being replaced (a login hop) has no frame to run in yet
    try { const [x] = await chrome.scripting.executeScript({ target: { tabId: tab.id }, func: pageReply, args: [r.text, replyBox[host] || null, { pick: T('คลิกช่องคอมเมนต์ที่จะวางสรุปงาน (ครั้งแรกของเว็บนี้ ครั้งต่อไปจะวางให้เลย)'), cancel: T('ยกเลิก') }] }); got = (x && x.result) || null; } catch { await sleep(1500); }
  }
  if (!got) return done({ how: 'paste' });
  if (got.box && got.how !== 'paste') { replyBox[host] = got.box; await chrome.storage.local.set({ replyBox }); }
  if (got.how !== 'paste') say(tab.id, 'วางสรุปงานแล้ว ตรวจข้อความแล้วกดส่งในหน้านี้เอง');
  return done({ how: got.how });
}

/* ---- the popup's buttons ---- */
const say = (tabId, text, bad) => chrome.scripting.executeScript({ target: { tabId }, func: pageSay, args: [T(text), !!bad] }).catch(() => {});
async function ready() {
  const st = await load();
  if (!st.app) throw new Error('ไม่เจอ Deskside Office ในเครื่องนี้ เปิดแอปก่อนแล้วลองใหม่');
  return st;
}
// the recipes for this page's site, the one made on this very page first
function recipesFor(s, url) {
  const u = new URL(url);
  return s.sources.filter((x) => x.host === u.hostname).sort((a, b) => Number(sameDoc(b.page || '', url)) - Number(sameDoc(a.page || '', url)));
}
async function sync(tabId, sourceId) {
  const { app, s } = await ready();
  const tab = await chrome.tabs.get(tabId);
  const src = sourceId ? s.sources.find((x) => x.id === sourceId && x.q) : recipesFor(s, tab.url).find((x) => x.q);
  if (!src) throw new Error('ยังไม่รู้จักเว็บนี้ สอน Deskside Office ก่อน');
  if (src.ai) say(tabId, `AI กำลังอ่านหน้านี้ (${src.name})…`);
  const got = await onPage(tabId, pageSync, [src.q]);
  if (!got || got.error) { const m = (got && got.error) || 'อ่านหน้านี้ไม่ได้'; say(tabId, m, true); throw new Error(m); }
  let j;
  try { j = await post(app, { key: s.key, source: src.id, data: got.data, tok: got.tok || undefined }); } catch (e) { say(tabId, e.message, true); throw e; }
  const aiNote = j.ai ? (j.cached ? ' · หน้าไม่เปลี่ยน ไม่เรียก AI' : ' · AI อ่านแล้ว') : '';
  const text = `ส่งเข้า Deskside Office แล้ว: ${j.count} งาน${j.fresh ? ` (ใหม่ ${j.fresh})` : ''}${j.dups ? ` · ข้าม ${j.dups} งานที่ซ้ำกับในระบบแล้ว` : ''}${aiNote}`;
  say(tabId, text);
  return { done: text, ...(await load()) };
}
/* teaching: when the extension may read this site (Chrome asked you), reload the page once with hook.js in it to see every
   call the page makes, POST/GraphQL included; then send what it saw. After the AI answers, a page recipe is tried right here. */
const grantWait = new Map();   // origin pattern -> resolve(false) when the popup saw you decline
function waitGrant(pattern, ms = 12000) {
  return new Promise((done) => {
    const t0 = Date.now();
    const tick = async () => {
      if (await chrome.permissions.contains({ origins: [pattern] })) return finish(true);
      if (Date.now() - t0 > ms) return finish(false);
      setTimeout(tick, 300);
    };
    const finish = (v) => { grantWait.delete(pattern); done(v); };
    grantWait.set(pattern, () => finish(false));
    tick();
  });
}
async function learn(tabId, want) {
  const { app, s } = await ready();
  if (want != null && want !== s.want) await api(app, { key: s.key, op: 'want', want });
  const tab = await chrome.tabs.get(tabId);
  const pattern = sitePattern(tab.url);
  if (await waitGrant(pattern)) {
    await chrome.scripting.unregisterContentScripts({ ids: ['ao-rec'] }).catch(() => {});
    try {
      await chrome.scripting.registerContentScripts([{ id: 'ao-rec', matches: [pattern], js: ['hook.js'], runAt: 'document_start', world: 'MAIN', persistAcrossSessions: false }]);
      await chrome.tabs.reload(tabId);
      await sleep(400);
      await waitLoad(tabId);
      say(tabId, 'โหลดหน้าใหม่หนึ่งครั้งเพื่อดูว่าหน้านี้โหลดงานมาจากไหน รอให้รายการงานขึ้นครบ…');
    } catch { /* teach from what is there */ }
  }
  // the list arrives after the page: wait until it has. The recorder stays on until then, because a site that logs in
  // again (a site behind SSO: back to the page with #code=…) loads the page a second time, and that load is the one with the list
  try { await settle(tabId, s.learnWait); } finally {
    await chrome.scripting.unregisterContentScripts({ ids: ['ao-rec'] }).catch(() => {});
  }
  say(tabId, 'กำลังเก็บข้อมูลหน้านี้ให้ AI เรียนรู้…');
  const got = await onPage(tabId, pageLearn, [app]);
  if (!got || got.error) { const m = (got && got.error) || 'เก็บข้อมูลหน้านี้ไม่ได้'; say(tabId, m, true); throw new Error(m); }
  const j = await post(app, { key: s.key, learn: got.learn });
  say(tabId, `ส่งให้ AI แล้ว (เจอ API ${j.endpoints} จุด) ดูผลที่ไอคอน Deskside Office`);
  follow(app, s.key, tabId);
  return { done: 'AI กำลังเรียนรู้หน้านี้', ...(await load()) };
}
/* wait until the page has stopped loading: no new requests and no change in rows/text for 3 checks in a row, nothing on screen
   says "loading" / "no data", at least `minSec` (ตั้งค่า → "รอหน้าโหลด", 3 by default) and at most that + 20 s
   (a slow list used to be taught as "No data") */
function pageCalm() {
  try { performance.setResourceTimingBufferSize(3000); } catch { /* old browser */ }
  const t = (document.body && document.body.innerText) || '';
  const net = (window.__aoNet || []).length + performance.getEntriesByType('resource').length;
  const rows = document.querySelectorAll('tr, li, [role=row], [class*=card], [class*=item]').length;
  const busy = !!document.querySelector('[aria-busy=true], .loading, .spinner, [class*=skeleton], [class*=Skeleton]')
    || /no data|loading|กำลังโหลด|ไม่มีข้อมูล/i.test(t.slice(0, 20000));
  return { sig: `${net}|${rows}|${t.length}`, busy };
}
async function settle(tabId, minSec) {
  const min = (Number.isFinite(Number(minSec)) ? Number(minSec) : 3) * 1000, t0 = Date.now();
  let last = '', same = 0;
  while (Date.now() - t0 < min + 20000) {
    await sleep(1000);
    const r = await onPage(tabId, pageCalm, []).catch(() => null);
    if (!r) { same = 0; await waitLoad(tabId, 8000); continue; }   // between pages (a login round trip): wait for the next one
    same = r.sig === last ? same + 1 : 0;
    last = r.sig;
    if (Date.now() - t0 < min) continue;
    if (same >= 3 && !r.busy) return;
    // "no data" that stays put for 8 s is the real answer (an empty list), not a page still loading
    if (same >= 8) return;
  }
}
// wait for the AI's answer; a page recipe is run once on that page so its card shows the tasks it would get
async function follow(app, key, tabId) {
  for (let i = 0; i < 120; i++) {
    await sleep(2500);
    // an extension API call keeps this worker alive: Chrome stops an idle one after 30 s, and the AI takes longer than that
    await chrome.runtime.getPlatformInfo().catch(() => {});
    let s;
    try { s = await api(app); } catch { return; }
    const L = s.learn;
    if (!L) return;
    if (L.status === 'thinking') continue;
    if (L.tryQ) await tryOn(app, key, tabId, L.tryQ);
    return;
  }
}
async function tryOn(app, key, tabId, q) {
  const got = await onPage(tabId, pageSync, [q]).catch((e) => ({ error: e.message }));
  // a failed read says why (login, HTTP…) instead of looking like a filter that let nothing through
  await api(app, { key, op: 'learn-try', data: (got && got.data) || { items: [] }, error: (got && !got.data && (got.error || 'อ่านหน้านี้ไม่ได้')) || '' }).catch(() => {});
}
async function op(body) {
  const { app, s } = await ready();
  const j = await api(app, { ...body, key: s.key });
  await show(j.state);
  return { app, s: j.state, made: j.made, saved: j.saved, removed: j.removed, clip: j.clip, answered: j.answered };
}
// for the extension's own console (and tests): the same work the menu and the popup start
self.__ao = { clipFrom, sync, learn, load, op, pageSync, replyOn };
chrome.runtime.onMessage.addListener((m, _sender, reply) => {
  listen();
  if (m.cmd === 'declined') { const f = grantWait.get(m.pattern); if (f) f(); reply({}); return false; }
  const run = m.cmd === 'sync' ? sync(m.tabId, m.source)
    : m.cmd === 'learn' ? learn(m.tabId, m.want)
      : m.cmd === 'try' ? (async () => { const { app, s } = await ready(); if (s.learn && s.learn.tryQ) await tryOn(app, s.key, m.tabId, s.learn.tryQ); return load(); })()
        : m.cmd === 'op' ? op(m.body) : load();
  run.then(reply, (e) => reply({ error: e.message }));
  return true;
});
