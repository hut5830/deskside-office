// the right-click window: what you selected, as a task to check before it goes into Deskside Office
import { usePage } from './lang.js';
await usePage();   // the app's language, kept from the last time it answered
const $ = (s) => document.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const id = location.hash.slice(1);
let draft = null;

function note(text, bad) { const m = $('#msg'); m.hidden = !text; m.textContent = text || ''; m.classList.toggle('bad', !!bad); }

async function send(make) {
  const title = $('#title').value.trim();
  if (!title) { $('#title').focus(); return note('ใส่ชื่องานก่อน', true); }
  for (const b of document.querySelectorAll('.acts .btn')) b.disabled = true;
  note('กำลังส่ง…');
  const body = { op: 'clip', title, detail: $('#detail').value.trim(), url: draft.url, site: draft.site, priority: (document.querySelector('[name=pri]:checked') || {}).value || 'normal', make, sys: (document.querySelector('[name=sys]:checked') || {}).value || '' };
  const r = await chrome.runtime.sendMessage({ cmd: 'op', body }).catch((e) => ({ error: e.message }));
  if (!r || r.error) {
    for (const b of document.querySelectorAll('.acts .btn')) b.disabled = false;
    return note((r && r.error) || 'ส่งไม่ได้', true);
  }
  const c = r.clip || {};
  // it went to another system than the open one: it waits in that system's inbox (tickets are made in the open one only)
  if (c.sys) { document.body.querySelector('form').outerHTML = `<div class="done"><div class="ic">✅</div><b>${esc(`อยู่ในกล่องงานเข้าของระบบ ${c.sys} แล้ว`)}</b><small class="sub">${esc(make ? 'สร้างเป็นงานได้ตอนเปิดระบบนั้น' : 'เปิดระบบนั้นใน Deskside Office เพื่อสร้างงาน')}</small></div>`; note(''); setTimeout(() => window.close(), 1800); return; }
  const head = c.made && c.made.length ? `สร้างงาน #${c.made[0]} แล้ว ยังไม่มีคนรับ` : c.ticket ? `ส่งไปแล้วก่อนหน้านี้ เป็นงาน #${c.ticket} อยู่แล้ว` : c.dup ? `ซ้ำกับงาน #${c.dup.no} ที่มีในระบบแล้ว` : c.again ? 'งานนี้อยู่ในกล่องงานเข้าแล้ว' : 'อยู่ในกล่องงานเข้าแล้ว';
  const sub = c.ticket ? 'ไม่ได้สร้างซ้ำ' : c.dup ? 'ไม่ได้สร้างซ้ำ (เก็บไว้ในกล่องงานเข้าพร้อมป้าย "ซ้ำ")' : c.made && c.made.length ? `ในโปรเจกต์ ${r.s ? r.s.project : ''}` : 'เลือกสร้างเป็นงานได้จากไอคอนหรือในแอป';
  document.body.querySelector('form').outerHTML = `<div class="done"><div class="ic">${c.dup ? '⚠️' : '✅'}</div><b>${esc(head)}</b><small class="sub">${esc(sub)}</small></div>`;
  note('');
  setTimeout(() => window.close(), c.dup ? 2600 : 1400);
}

(async () => {
  const k = `clip:${id}`;
  draft = (await chrome.storage.session.get(k))[k];
  if (!draft) { note('ไม่เจอข้อความที่เลือก ลองคลิกขวาอีกครั้ง', true); return; }
  chrome.storage.session.remove(k);
  $('#title').value = draft.title || '';
  $('#detail').value = draft.detail || '';
  $('#src').innerHTML = `<i>🌐</i><span><b>${esc(draft.pageTitle || draft.site)}</b><small>${esc(draft.url)}</small></span>`;
  $('#title').focus();
  $('#title').select();
  const st = await chrome.runtime.sendMessage({ cmd: 'state' }).catch(() => null);
  $('#conn').textContent = st && st.app ? `เข้าโปรเจกต์ ${st.s.project}` : 'ไม่เจอ Deskside Office (เปิดแอปก่อน)';
  // which system it goes to (the open one ticked); one system = no choice to make
  const sys = (st && st.s && st.s.systems) || [];
  if (sys.length > 1) {
    $('#sys').innerHTML = sys.map((p) => `<label title="${esc(p.name)}"><input type="radio" name="sys" value="${esc(p.id)}"${p.id === st.s.active ? ' checked' : ''}>${esc(p.name)}</label>`).join('');
    $('#sysF').hidden = false;
    const upd = () => { const v = (document.querySelector('[name=sys]:checked') || {}).value; $('#make').disabled = v !== st.s.active; $('#make').title = v !== st.s.active ? 'สร้างเป็นงานได้เฉพาะระบบที่เปิดอยู่ งานนี้จะรอในกล่องงานเข้าของระบบนั้น' : 'สร้างเป็นงานในโปรเจกต์ที่เปิดอยู่ ยังไม่มีคนรับ'; };
    $('#sys').addEventListener('change', upd);
  }
})();
$('#f').addEventListener('submit', (e) => { e.preventDefault(); send(false); });
$('#make').addEventListener('click', () => send(true));
$('#cancel').addEventListener('click', () => window.close());
addEventListener('keydown', (e) => { if (e.key === 'Escape') window.close(); if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) send(true); });
