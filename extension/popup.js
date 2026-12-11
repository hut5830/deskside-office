// the popup: this site (pull its tasks / teach it), what the AI learned, the new tasks to turn into tickets or remove;
// and the team: who is doing what, and what they wait for you to allow
import { usePage } from './lang.js';
await usePage({ follow: true });   // the app's language, kept from the last time it answered
const $ = (s) => document.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const ask = (m) => chrome.runtime.sendMessage(m);
const thDay = (s) => { if (!s) return ''; const [y, m, d] = s.split('-').map(Number); return self.I18N.lang === 'th' ? `${d}/${m}/${y + 543 - 2500}` : s; };
const ago = (t) => { const m = Math.round((Date.now() - t) / 60000); return m < 1 ? 'เมื่อกี้' : m < 60 ? `${m} นาทีก่อน` : m < 1440 ? `${Math.round(m / 60)} ชม.ก่อน` : new Date(t).toLocaleDateString('th-TH'); };
const sitePattern = (u) => `${u.protocol}//${u.hostname}/*`;
const sameDoc = (a, b) => { try { const x = new URL(a), y = new URL(b); return x.host === y.host && x.pathname === y.pathname; } catch { return false; } };

let tab = null, st = { app: null }, busy = '', pollT = 0, reteach = false, view = 'inbox', tried = '';
const sel = new Set();

function note(text, bad) {
  const m = $('#msg');
  m.hidden = !text; m.textContent = text || ''; m.classList.toggle('bad', !!bad);
}
async function run(kind, msg, after) {
  busy = kind; note(''); render();
  const r = await ask(msg).catch((e) => ({ error: e.message }));
  busy = '';
  if (r && r.app !== undefined) st = r;
  if (r && r.error) note(r.error, true); else if (after) after(r);
  render();
  poll();
}

/* let the extension read this site later on its own ("ดึงงานทุกเว็บ" in the app) and record its calls while teaching:
   Chrome asks once per site. The work goes on either way (the background waits a moment for the answer). */
function grant(url) {
  const pattern = sitePattern(url);
  chrome.permissions.request({ origins: [pattern] }).then((ok) => { if (!ok) ask({ cmd: 'declined', pattern }); }, () => ask({ cmd: 'declined', pattern }));
  return true;
}

/* ---------------- งานเข้า ---------------- */
function renderSite() {
  const box = $('#site');
  if (!st.app) {
    box.innerHTML = `<p class="sub bad" style="margin:0 0 8px">ไม่เจอ Deskside Office ในเครื่องนี้</p><p class="sub" style="margin:0 0 10px">เปิดแอป Deskside Office ก่อน แล้วกดลองอีกครั้ง</p><button type="button" class="btn" id="retry">ลองอีกครั้ง</button>`;
    $('#retry').onclick = () => run('load', { cmd: 'state' });
    return;
  }
  const s = st.s, url = tab && tab.url ? (() => { try { return new URL(tab.url); } catch { return null; } })() : null;
  if (!url || !/^https?:$/.test(url.protocol)) { box.innerHTML = '<p class="sub" style="margin:0">เปิดหน้ารายการงานของเว็บที่ใช้ แล้วกดไอคอนนี้</p>'; return; }
  if (url.origin === st.app) { box.innerHTML = '<p class="sub" style="margin:0">นี่คือ Deskside Office เอง เปิดหน้ารายการงานของเว็บอื่นแล้วกดไอคอนนี้</p>'; return; }
  // this site's recipes: the one taught on this very page first
  const srcs = s.sources.filter((x) => x.host === url.hostname).sort((a, b) => Number(sameDoc(b.page || '', url.href)) - Number(sameDoc(a.page || '', url.href)));
  const ready = srcs.filter((x) => x.q);
  const head = `<div class="host">🌐 <b>${esc(url.hostname)}</b>${srcs.length > 1 ? `<small>${srcs.length} สูตร</small>` : ''}</div>`;
  let html = head;
  if (ready.length) {
    const [main, ...more] = ready;
    const last = main.sync ? `ดึงล่าสุด ${ago(main.sync.at)} · ${main.sync.count} งาน` : 'ยังไม่เคยดึง';
    html += `<button type="button" class="big${busy === 'sync' ? ' busy' : ''}" data-sync="${esc(main.id)}"${busy ? ' disabled' : ''}>${busy === 'sync' ? (main.ai ? 'AI กำลังอ่านหน้านี้…' : 'กำลังอ่านงาน…') : `📥 ดึงงานจาก ${esc(main.name)}`}</button>
      <div class="row"><small class="sub" style="margin:0">${esc(last)} · ${main.ai ? '🤖 AI อ่าน' : 'อ่านอย่างเดียว'}</small><span class="spacer"></span><button type="button" class="lnk" id="reteach">${reteach ? 'ปิด' : 'สอนหน้านี้ใหม่'}</button></div>`;
    if (more.length) html += `<div class="more">${more.map((x) => `<button type="button" class="btn small" data-sync="${esc(x.id)}"${busy ? ' disabled' : ''}>📥 ${esc(x.name)}${x.ai ? ' 🤖' : ''}</button>`).join('')}</div>`;
  } else if (srcs.length) {
    html += `<p class="sub" style="margin:0 0 8px">ตั้งค่า ${esc(srcs[0].name)} ให้ครบก่อน (เช่น user id) ใน Deskside Office → กล่องงานเข้า → ตั้งค่า</p>`;
  }
  if (!ready.length || reteach) {
    html += `${ready.length ? '<hr>' : ''}<label class="fld">อยากได้งานแบบไหน<input type="text" id="want" value="${esc((reteach && ready[0] && ready[0].want) || s.want)}"></label>
      <button type="button" class="big learn${busy === 'learn' ? ' busy' : ''}" id="teach"${busy ? ' disabled' : ''}>${busy === 'learn' ? 'กำลังเก็บข้อมูลหน้านี้…' : '🧠 สอน Deskside Office ให้รู้จักเว็บนี้'}</button>
      <p class="sub">เปิดหน้ารายการงานของคุณไว้ก่อนกด หน้าจะโหลดใหม่หนึ่งครั้งเพื่อดูว่างานโหลดมาจากไหน AI อ่านตัวอย่างบางส่วนหนึ่งครั้ง (ไม่รวมรหัส login) ไม่มีการแก้หรือส่งอะไรกลับไปที่เว็บนี้${ready.length ? ' · สอนหน้าอื่นของเว็บเดียวกันได้ จะเลือกได้ว่าแทนสูตรเดิมหรือเพิ่มเป็นสูตรใหม่' : ''}</p>`;
  }
  box.innerHTML = html;
  box.querySelectorAll('[data-sync]').forEach((b) => { b.onclick = () => grant(url) && run('sync', { cmd: 'sync', tabId: tab.id, source: b.dataset.sync }, (r) => note(r.done)); });
  if ($('#reteach')) $('#reteach').onclick = () => { reteach = !reteach; render(); };
  if ($('#teach')) $('#teach').onclick = () => grant(url) && run('learn', { cmd: 'learn', tabId: tab.id, want: $('#want').value.trim() }, (r) => { reteach = false; note(r.done); });
}

// a filter in words: = / มี / ≠ and dates (calendar words in Thai)
const DAY_WORD = { today: 'วันนี้', week_start: 'ต้นสัปดาห์นี้', week_end: 'สิ้นสัปดาห์นี้', month_start: 'ต้นเดือนนี้', month_end: 'สิ้นเดือนนี้' };
const dayWord = (v) => { const m = /^today([+-]\d+)$/i.exec(v); return m ? (m[1] === '-1' ? 'เมื่อวาน' : m[1] === '+1' ? 'พรุ่งนี้' : `วันนี้${m[1].replace('-', '−')} วัน`) : DAY_WORD[String(v).toLowerCase()] || v; };
const condText = (c) => c.path + ('is' in c ? ` = ${c.is}` : 'has' in c ? ` มี ${c.has}` : 'not' in c ? ` ≠ ${c.not}`
  : c.before && c.after ? ` ${dayWord(c.after)} – ${dayWord(c.before)}` : c.before ? ` ≤ ${dayWord(c.before)}` : c.after ? ` ≥ ${dayWord(c.after)}` : '');
const cond = (c) => (c.any ? `(${c.any.map(cond).join(' หรือ ')})` : condText(c));
function renderLearn() {
  const box = $('#learn'), L = st.app && st.s.learn;
  box.hidden = !L;
  if (!L || box.contains(document.activeElement)) return;
  const host = (() => { try { return new URL(L.page).hostname; } catch { return ''; } })();
  const noteIn = (ph) => `<label class="fld" style="margin-top:8px">ยังไม่ตรง? บอก AI<input type="text" id="lnote" placeholder="${esc(ph)}"></label>`;
  if (L.status === 'thinking') {
    box.innerHTML = `<div class="l-h"><span class="spin"></span>AI กำลังเรียนรู้ ${esc(host)}</div><p class="sub">เจอการเรียกข้อมูล ${L.endpoints} จุดบนหน้านั้น ใช้เวลาราว 20–60 วินาที ปิดหน้าต่างนี้ได้</p>`;
    return;
  }
  const r = L.recipe || {}, prev = L.preview;
  // keep: a new site → "ใช้สูตรนี้"; a site with recipes already → put it in place of one, or add it as one more
  const keeps = !r.same || !r.same.length ? '<button type="button" class="btn primary" data-l="save">ใช้สูตรนี้</button>'
    : `${r.same.slice(0, 3).map((x) => `<button type="button" class="btn primary" data-l="save" data-replace="${esc(x.id)}" title="${esc(x.page)}">แทน ${esc(x.name)}</button>`).join('')}<button type="button" class="btn" data-l="save">เพิ่มเป็นสูตรใหม่</button>`;
  const acts = (save) => `<div class="row wrap">${save ? keeps : ''}<button type="button" class="btn" data-l="retry">ให้ AI ลองใหม่</button><span class="spacer"></span><button type="button" class="lnk" data-l="cancel">ยกเลิก</button></div>`;
  if (L.status === 'error') {
    box.innerHTML = `<div class="l-h bad">เรียนรู้ ${esc(host)} ไม่สำเร็จ</div><p class="sub bad">${esc(L.error)}</p>${noteIn('เช่น งานอยู่ในตารางกลางหน้า คอลัมน์ Status คือสถานะ')}${acts(false)}`;
  } else {
    const from = r.type === 'ai' ? `🤖 AI อ่านหน้าทุกครั้งที่ดึง (${esc(r.items)})`
      : r.type === 'dom' ? `ตัวหน้าเว็บ <code>${esc(r.items)}</code>` : `API ${r.method === 'POST' ? '<b>POST (อ่าน)</b> ' : ''}<code>${esc((r.url || '').slice(0, 110))}</code>`;
    // the count: a real run on the page (the extension does it right after the AI answers), else only the cut-short samples
    const count = !prev ? '' : L.total != null
      // (each piece in its own element: the translation matches whole pieces, '{0} งาน' / 'จากทั้งหมด {0}' / '(แสดง 5 งานแรก)')
      ? `ดึงจริงได้ <b>${L.total} งาน</b>${L.rawTotal > L.total ? ` <span>จากทั้งหมด ${L.rawTotal}</span>` : ''}${L.total > 5 ? ' <span>(แสดง 5 งานแรก)</span>' : ''}`
      : `ลองกับตัวอย่างได้ ${prev.length} งาน${r.type === 'api' ? ' · <span class="spin sm"></span> กำลังลองดึงจริง…' : ''}`;
    const stats = (L.statuses && L.statuses.length > 1 ? `<small class="sub">สถานะที่ได้มา: ${L.statuses.map(([k, n]) => `${esc(k)} ${n}`).join(' · ')}</small>` : '')
      + (L.tryError ? `<p class="sub bad">ลองดึงจริงไม่ได้: ${esc(L.tryError)}</p>` : '');
    const waitReal = L.trying && prev && !prev.length;
    const tryNote = r.type === 'dom' && !prev ? '<p class="sub"><span class="spin sm"></span> กำลังลองสูตรบนหน้านั้น…</p>' : r.type === 'ai' ? '<p class="sub">แบบ AI อ่าน ลองได้หลังกด "ใช้สูตรนี้" แล้วกดดึงงาน</p>' : '';
    box.innerHTML = `<div class="l-h">🧠 AI เรียนรู้ ${esc(r.name || host)} แล้ว</div>${r.notes ? `<p class="sub">${esc(r.notes)}</p>` : ''}
      <dl><dt>ดึงจาก</dt><dd>${from}</dd>
        ${r.type !== 'ai' ? `<dt>กรอง</dt><dd>${r.keep && r.keep.length ? esc(r.keep.map(cond).join(' และ ')) : 'ไม่กรอง'}</dd>` : ''}
        ${r.fixes && r.fixes.length ? `<dt>จัดข้อมูล</dt><dd>${esc(r.fixes.join(' · '))}</dd>` : ''}
        ${r.pages ? `<dt>หลายหน้า</dt><dd>${esc(r.pages)}</dd>` : ''}
        ${r.params && r.params.length ? `<dt>ค่าของคุณ</dt><dd>${r.params.map((p) => `${esc(p.label)} = <code>${esc(p.value)}</code>`).join(' · ')}<br><small class="sub">แก้เองได้ทีหลังใน Deskside Office</small></dd>` : ''}</dl>
      ${waitReal ? '<p class="sub"><span class="spin sm"></span> กำลังลองดึงจริงบนหน้านี้…</p>'
        : prev ? (prev.length ? `<small class="sub">${count}:</small> ${stats}<ul class="prev">${prev.slice(0, 5).map((x) => `<li>${x.extId && !/^h[0-9a-z]+$/.test(x.extId) ? `<i>${esc(x.extId)}</i> ` : ''}${esc(x.title)}<small>${esc([x.status, x.project, x.due ? thDay(x.due) : ''].filter(Boolean).join(' · '))}</small></li>`).join('')}</ul>`
        : `<p class="sub bad">ลองแล้วไม่ได้งานเลย${L.rawTotal ? ` (ได้มา ${L.rawTotal} งานแต่ถูกกรองออกหมด)` : ''} อาจกรองแรงไป บอก AI ให้แก้ด้านล่าง</p>${stats}`) : tryNote}
      ${noteIn('เช่น เอาเฉพาะสถานะ Open ที่ assignee เป็นฉัน')}${acts(true)}`;
  }
  box.querySelectorAll('[data-l]').forEach((b) => {
    b.onclick = () => {
      const k = b.dataset.l;
      const body = k === 'save' ? { op: 'learn-save', replace: b.dataset.replace || null } : k === 'cancel' ? { op: 'learn-cancel' } : { op: 'learn-revise', note: ($('#lnote') || {}).value || '' };
      box.innerHTML = '';
      run('op', { cmd: 'op', body }, (x) => { if (x.saved) note(`เพิ่ม ${x.saved} แล้ว ไอคอนจะเรืองบนเว็บนั้น กดเพื่อดึงงานได้เลย`); });
    };
  });
}

function renderList() {
  const box = $('#list');
  box.hidden = !st.app;
  if (!st.app) return;
  const items = st.s.items;
  for (const k of [...sel]) if (!items.some((x) => x.key === k)) sel.delete(k);
  const today = new Date().toLocaleDateString('en-CA');
  const name = (id) => (id === 'clip' ? 'หน้าเดิม' : (st.s.sources.find((x) => x.id === id) || {}).name || 'เว็บต้นทาง');
  box.innerHTML = `<div class="l-h2"><b>งานใหม่</b>${items.length ? `<span class="n">${items.length}</span>` : ''}<span class="spacer"></span>${items.length ? `<button type="button" class="lnk" id="all">${sel.size === items.length ? 'ไม่เลือก' : 'เลือกทั้งหมด'}</button>` : ''}</div>
    ${items.length ? `<ul class="items">${items.map((x, i) => `<li class="it"><input type="checkbox" id="c${i}" data-k="${esc(x.key)}"${sel.has(x.key) ? ' checked' : ''}>
      <label for="c${i}"><b>${esc(x.title)}</b><small>${[x.source === 'clip' ? '✂️ คลิกขวา' : '', esc(x.project), esc(x.priorityText), x.due ? `<span class="${x.due < today ? 'late' : ''}">กำหนด ${thDay(x.due)}</span>` : ''].filter(Boolean).join(' · ')}</small></label>
      ${x.url ? `<a href="${esc(x.url)}" target="_blank" title="เปิดใน ${esc(name(x.source))}">↗</a>` : ''}</li>`).join('')}</ul>`
    : '<p class="empty">ไม่มีงานใหม่ ดึงงานจากเว็บด้านบนได้เลย</p>'}
    ${st.s.dups ? `<p class="sub" style="margin:6px 0 0">ข้าม ${st.s.dups} งานที่ซ้ำกับในระบบแล้ว (ดูได้ในกล่องงานเข้าของแอป)</p>` : ''}
    ${items.length ? `<div class="foot"><small>สร้างใน ${esc(st.s.project)} · ยังไม่มีคนรับ</small>
      <button type="button" class="btn danger" id="rm"${sel.size && !busy ? '' : ' disabled'}>ลบออก</button>
      <button type="button" class="btn primary" id="make"${sel.size && !busy ? '' : ' disabled'}>สร้างเป็นงาน${sel.size ? ` (${sel.size})` : ''}</button></div>` : ''}`;
  box.querySelectorAll('[data-k]').forEach((c) => { c.onchange = () => { if (c.checked) sel.add(c.dataset.k); else sel.delete(c.dataset.k); render(); }; });
  if ($('#all')) $('#all').onclick = () => { if (sel.size === items.length) sel.clear(); else items.forEach((x) => sel.add(x.key)); render(); };
  if ($('#make')) $('#make').onclick = () => { const keys = [...sel]; sel.clear(); run('op', { cmd: 'op', body: { op: 'import', keys } }, (r) => note(r.made && r.made.length ? `สร้างงาน ${r.made.map((n) => '#' + n).join(' ')} แล้ว ยังไม่มีคนรับ` : 'ไม่มีงานที่สร้างได้')); };
  if ($('#rm')) $('#rm').onclick = () => { const keys = [...sel]; sel.clear(); run('op', { cmd: 'op', body: { op: 'remove', keys } }, (r) => note(r.removed ? `ลบออก ${r.removed} งานแล้ว กดดึงงานอีกครั้งเมื่อไหร่ก็กลับมา` : 'ลบไม่ได้: งานนี้เป็นงานในระบบอยู่แล้ว', !r.removed)); };
}

/* ---------------- ทีม ---------------- */
const STATUS = { working: ['ทำงาน', 'run'], idle: ['ว่าง', ''], meeting: ['ประชุม', 'meet'], away: ['ไม่อยู่', ''] };
function renderTeam() {
  const s = st.app ? st.s : null;
  const asks = (s && s.permits) || [];
  const ab = $('#asks');
  ab.hidden = !asks.length;
  if (!ab.contains(document.activeElement)) {
    ab.innerHTML = asks.map((p) => `<div class="ask"><div class="ask-h">✋ <b>${esc(p.name)}</b> ขออนุญาต <code>${esc(p.tool)}</code><small>${ago(p.at)}</small></div>
      ${p.text ? `<pre>${esc(p.text)}</pre>` : ''}${p.why ? `<p class="sub">${esc(p.why)}</p>` : ''}
      <div class="row"><button type="button" class="btn danger" data-deny="${esc(p.id)}">ไม่อนุญาต</button><span class="spacer"></span><button type="button" class="btn primary" data-allow="${esc(p.id)}">อนุญาต</button></div></div>`).join('');
    ab.querySelectorAll('[data-allow],[data-deny]').forEach((b) => {
      b.onclick = () => run('op', { cmd: 'op', body: { op: 'permit', id: b.dataset.allow || b.dataset.deny, allow: !!b.dataset.allow } }, () => note(b.dataset.allow ? 'อนุญาตแล้ว' : 'ไม่อนุญาตแล้ว'));
    });
  }
  const tb = $('#team');
  if (!s) { tb.innerHTML = '<p class="empty">ไม่ได้เปิดแอป</p>'; return; }
  const order = (a) => (asks.some((p) => p.agentId === a.id) ? 0 : a.status === 'working' ? 1 : a.meeting ? 2 : 3);
  tb.innerHTML = `<div class="l-h2"><b>ทีม</b><span class="sub" style="margin:0">${s.team.filter((a) => a.status === 'working').length} คนกำลังทำงาน</span><span class="spacer"></span>${s.review ? `<button type="button" class="lnk" id="rv">รอคุณตรวจ ${s.review} งาน ↗</button>` : ''}</div>
    <ul class="crew">${[...s.team].sort((a, b) => order(a) - order(b)).map((a) => {
      const [label, cls] = a.meeting ? STATUS.meeting : STATUS[a.status] || [a.status || 'ว่าง', ''];
      const line = a.task || a.text || (a.status === 'working' ? 'กำลังคิด…' : '');
      return `<li><span class="av" style="--c:${esc(a.color || '#6b7690')}">${esc((a.name || '?').slice(0, 1))}</span>
        <span class="who"><b>${esc(a.name)}</b><small>${esc(a.role)}</small>${line ? `<span class="what">${esc(line)}</span>` : ''}${a.text && a.task ? `<span class="act">${esc(a.text)}</span>` : ''}</span>
        <span class="st ${cls}">${asks.some((p) => p.agentId === a.id) ? '✋ รอคุณ' : esc(label)}${a.queued ? ` · คิว ${a.queued}` : ''}</span></li>`;
    }).join('')}</ul>`;
  if ($('#rv')) $('#rv').onclick = () => chrome.tabs.create({ url: `${st.app}/` });
}

function render() {
  const c = $('#conn');
  c.textContent = st.app ? `เชื่อมอยู่ · ${st.s.project || 'Deskside Office'}` : busy === 'load' ? 'กำลังหาแอปในเครื่อง…' : 'ไม่ได้เปิดแอป';
  c.classList.toggle('ok', !!st.app);
  $('#openApp').hidden = !st.app;
  $('#tabs').hidden = !st.app;
  const asks = st.app ? (st.s.permits || []).length : 0;
  $('#tnInbox').textContent = st.app && st.s.items.length ? st.s.items.length : '';
  $('#tnTeam').textContent = asks ? `✋${asks}` : '';
  $('#tnTeam').classList.toggle('hot', !!asks);
  document.querySelectorAll('#tabs [data-tab]').forEach((b) => b.classList.toggle('on', b.dataset.tab === view));
  $('#pInbox').hidden = view !== 'inbox';
  $('#pTeam').hidden = view !== 'team';
  $('#tip').hidden = view !== 'inbox' || !st.app;
  if (view === 'inbox') { renderSite(); renderLearn(); renderList(); } else renderTeam();
  // a page recipe the AI just wrote for this page: try it here so its card can show what it gets
  const L = st.app && st.s.learn;
  if (L && L.tryQ && tab && !busy && tried !== L.at) {
    try { if (new URL(tab.url).hostname === L.tryQ.host) { tried = L.at; ask({ cmd: 'try', tabId: tab.id }).then((r) => { if (r && r.app !== undefined) { st = r; render(); } }); } } catch { /* no page */ }
  }
}
// keep it fresh while it is open: the AI thinking, the team, permission requests
function poll() {
  clearTimeout(pollT);
  pollT = setTimeout(async () => {
    const thinking = st.app && st.s.learn && (st.s.learn.status === 'thinking' || st.s.learn.tryQ);
    if (!thinking && view !== 'team' && busy !== 'learn') { pollT = setTimeout(poll, 4000); return; }
    const r = await ask({ cmd: 'state' }).catch(() => null);
    if (r && r.app !== undefined && !busy) {
      const was = st.app && st.s.learn && st.s.learn.status;
      st = r;
      if (was === 'thinking' && !(st.app && st.s.learn && st.s.learn.status === 'thinking')) note('');   // "AI กำลังเรียนรู้…" is done
      render();
    }
    poll();
  }, 2500);
}

document.querySelectorAll('#tabs [data-tab]').forEach((b) => { b.onclick = () => { view = b.dataset.tab; note(''); render(); poll(); }; });
$('#openApp').onclick = () => chrome.tabs.create({ url: `${st.app}/#inbox` });
(async () => {
  [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  await run('load', { cmd: 'state' });
  if (st.app && (st.s.permits || []).length) { view = 'team'; render(); }   // someone waits for your answer: show that first
  poll();
})();
