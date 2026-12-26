'use strict';

// These stable keys are stored on this device. Only the renderer uses numeric indices.
const OFFICE_AI_CAST = [
  { key: 'mochi', name: 'โมจิ', role: 'หุ่นยนต์ลอยได้', accent: '#67ffe1', hello: 'โมจิอยู่นี่ครับหัวหน้า!',
    go: 'ลอยไปบอกทีละคน',
    work: 'ขยับแขนสลับกัน มีเอกสารลอยข้างตัว', wait: 'เด้งตัวเรียก ตาโตขึ้น' },
  { key: 'iris', name: 'ไอริส', role: 'โฮโลแกรม', accent: '#74faff', hello: 'ไอริสพร้อมช่วยดูงานของทีมค่ะ',
    go: 'ลอยไปบอกทีละคน',
    work: 'เส้นสแกนวิ่งเร็วขึ้น มีเอกสารลอยข้างตัว', wait: 'เด้งตัวเรียก ตาโตขึ้น' },
  { key: 'pim', name: 'พิม', role: 'เลขาประจำโต๊ะ', accent: '#64f2d0', hello: 'พิมพร้อมรับงานแล้วค่ะหัวหน้า', gait: 'split', stays: true,
    go: 'นั่งที่โต๊ะ แล้วส่งเอกสารไปหาทุกคนพร้อมกัน',
    work: 'พิมพ์งานบนโน้ตบุ๊ก มีเอกสารลอยข้างตัว', wait: 'ขยับตัวเรียก ตาโตขึ้น' },
  { key: 'lumi', name: 'ลูมิ', role: 'ลูกแก้วลอยได้', accent: '#71eafe', hello: 'ลูมิได้ยินแล้ว!',
    go: 'ลอยไปบอกทีละคน',
    work: 'แสงในลูกแก้วหมุนเร็วขึ้น', wait: 'เด้งตัวเรียก ตาโตขึ้น' },
  // folk: drawn in office-ai-folk.js, and holds the AI globe
  { key: 'saeng', name: 'แสง', role: 'ลูกแก้วมีชีวิต', accent: '#7fd4ff', hello: 'แสงมาแล้ว วันนี้ให้ช่วยอะไรดี', folk: true, gait: 'split',
    go: 'แยกเป็นลูกเล็ก ลอยไปหาทุกคนพร้อมกัน',
    work: 'เส้นบนลูกแก้วหมุน มือหยิบแฟ้มขึ้นลง', wait: 'ทั้งลูกเปลี่ยนเป็นสีส้ม แล้วลอยรอนิ่งๆ' },
  { key: 'beam', name: 'บีม', role: 'หุ่นยนต์ล้อเดียว', accent: '#7fd4ff', hello: 'บีมพร้อมลุย ส่งงานมาได้เลย', folk: true,
    go: 'กลิ้งไปบอกทีละคน',
    work: 'ลูกแก้วกลางอกหมุน มือหยิบแฟ้มขึ้นลง', wait: 'ลูกแก้วกลางอกเป็นสีส้ม แล้วยืนรอนิ่งๆ' },
  { key: 'wit', name: 'คุณวิทย์', role: 'พ่อบ้าน', accent: '#7fd4ff', hello: 'ยินดีรับใช้ครับ วันนี้มีเรื่องไหนให้ช่วยดู', folk: true,
    go: 'เดินไปบอกทีละคน',
    work: 'ลูกแก้วบนถาดหมุน ก้มหน้าอ่านงาน', wait: 'ลูกแก้วบนถาดเป็นสีส้ม แล้วยืนรอนิ่งๆ' },
  { key: 'nil', name: 'นิล', role: 'แมวดำ', accent: '#7fd4ff', hello: 'เมี้ยว มีอะไรให้ดูไหม', folk: true, gait: 'jump',
    go: 'กระโดดข้ามผนังกระจกไปหาทีละคน',
    work: 'ลูกแก้วที่ปลอกคอหมุน หางแกว่งไปมา', wait: 'ลูกแก้วที่ปลอกคอเป็นสีส้ม แล้วนั่งจ้องคุณ' },
  { key: 'huk', name: 'ฮูก', role: 'นกฮูกถือโคม', accent: '#7fd4ff', hello: 'ฮูกมาแล้ว อยากรู้เรื่องไหน', folk: true, gait: 'fly',
    go: 'บินข้ามห้องไปหาทีละคน',
    work: 'ลูกแก้วในโคมหมุน เอียงหน้าไปมา', wait: 'โคมเปลี่ยนเป็นสีส้ม แล้วเกาะรอนิ่งๆ' },
  { key: 'malai', name: 'มาลัย', role: 'เลขาชุดผ้าไหม', accent: '#7fd4ff', hello: 'สวัสดีค่ะ ให้มาลัยช่วยเรื่องไหนดีคะ', folk: true,
    go: 'เดินไปบอกทีละคน',
    work: 'ลูกแก้วในมือหมุน ก้มหน้าอ่านงาน', wait: 'ลูกแก้วในมือเป็นสีส้ม แล้วยืนรอนิ่งๆ' },
];
const officeAIChoice = key => OFFICE_AI_CAST.find(person => person.key === key) || OFFICE_AI_CAST[0];

// Read project state, never the example timeline. An active server alone is not AI work.
function officeAIState(state, { offHours, pending, recent, waitsForYou }) {
  // Match the oldest request shown first by the permission panel.
  let permit;
  for (const p of state.permits.values()) if (!permit || p.at < permit.at) permit = p;
  if (permit) return { mood: 'attention', action: 'permit', permit };
  if (pending) return { mood: ['ask','suggest','orders'].includes(pending) ? 'thinking' : 'working', action: pending };
  let running, queued, count = 0;
  const activeTickets = new Set();
  for (const task of state.tasks.values()) {
    if (task.status !== 'running' && task.status !== 'queued') continue;
    if (task.ticketId) activeTickets.add(task.ticketId);
    if (task.status === 'queued') { queued ||= task; continue; }
    count++;
    if (!running || task.startedAt > running.startedAt) running = task;
  }
  let review;
  for (const ticket of state.tickets.values()) {
    if (activeTickets.has(ticket.id) || !(waitsForYou(ticket) || ticket.status === 'review' || ticket.status === 'blocked')) continue;
    if (!review || ticket.updatedAt > review.updatedAt) review = ticket;
  }
  if (running) {
    const agent = state.agents.get(running.agentId);
    const activity = agent?.current === running.id ? agent.activity : '';
    const thinking = ['think','plan'].includes(activity);
    return { mood: thinking ? 'thinking' : 'working', action: 'follow', task: running, activity, count, review };
  }
  if (review) return { mood: 'attention', action: 'review', review };
  if (queued) return { mood: 'working', action: 'follow', task: queued };
  const meeting = [...state.meetings.values()].find(m => m.status === 'live');
  if (meeting) return { mood: 'working', action: 'meeting', meeting };
  if (recent) return { mood: 'success', action: 'result', recent };
  return { mood: offHours ? 'sleeping' : 'idle', action: 'secretary' };
}

// Pick one world-space spot per furniture layout. Do not switch sides when zooming.
function officeAISpot(world, desk) {
  const cx = desk.x + desk.w / 2, cy = desk.y + desk.d / 2;
  const floor = world.tiles[Math.floor(cy)]?.[Math.floor(cx)];
  if (!floor) return null;
  let best = Infinity, spot = null;
  for (const { x, y } of world.walk) {
    const dx = x + .5 - cx, dy = y + .5 - cy;
    if (Math.abs(dx) > 5 || Math.abs(dy) > 5) continue;
    const tile = world.tiles[y][x];
    if (tile.zone !== floor.zone || (tile.el || 0) !== (floor.el || 0) || tile.ramp || tile.stair || tile.void) continue;
    if (world.edges.has(x + ',' + y + ',W') || world.edges.has((x + 1) + ',' + y + ',W') ||
        world.edges.has(x + ',' + y + ',N') || world.edges.has(x + ',' + (y + 1) + ',N')) continue;
    // Clear the globe in the isometric view. Prefer the side away from the garden sign.
    const score = (Math.abs(dx - dy) - 4) ** 2 + (dx + dy - 2) ** 2 + (dx < dy ? .5 : 0);
    if (score < best) { best = score; spot = { x:x + .5, y:y + .5 }; }
  }
  return spot;
}

// Two figures cover each other on the screen: x - y is how far apart they are across, x + y how near the camera
const officeAICovers = (a, b) => Math.abs((a.x - a.y) - (b.x - b.y)) < 1.25 && Math.abs((a.x + a.y) - (b.x + b.y)) < 2.6;

// Where to stand by the boss: at their side as seen on the screen, never in front of or behind them. free(x, y, far) = a free
// tile the boss could step to; others = people not to stand on. null = no room, stay where you are.
function officeAIBeside(boss, from, free, others = []) {
  let best = Infinity, spot = null;
  const sides = [[.8,-.8],[-.8,.8],[1.3,-.5],[-.5,1.3],[.5,-1.3],[-1.3,.5],[1.5,-1.5],[-1.5,1.5],[2.2,-.6],[-.6,2.2],[.6,-2.2],[-2.2,.6]];
  sides.forEach(([dx, dy], i) => {
    const at = { x: boss.x + dx, y: boss.y + dy };
    const cost = i * .22 + Math.hypot(at.x - from.x, at.y - from.y) * .6 + (others.some(o => officeAICovers(o, at)) ? 4 : 0);
    if (cost < best && free(at.x, at.y)) { best = cost; spot = at; }
  });
  return spot;
}

function officeAIProjection(office, spot) {
  const { x, y } = spot;
  // Both cameras return canvas pixels. The DOM uses CSS pixels and the renderer
  // may cap its own pixel ratio below the device's (quality setting).
  const [cx, cy] = office.scrE(x, y);
  const [px] = office.scrE(x + .5, y - .5);
  const [qx] = office.scrE(x + .5, y + .5);
  if (!Number.isFinite(cx + cy + px + qx)) return null;
  const span = 2 * Math.hypot(px - cx, qx - cx) / office.dpr;
  const size = Math.round(Math.max(26, Math.min(155, span * 1.35)));
  // The contact shadow in the 360 x 360 SVG is centred at (180,315).
  return { size, left:cx / office.dpr - size / 2, top:cy / office.dpr - size * 315 / 360 };
}

// Who to tell next: whoever is nearest. No way there (gone home, walled in) comes out at once, to be told without walking.
function officeAINext(list, cost) {
  const all = list.map(o => ({ o, cost: cost(o) }));
  const cut = all.filter(x => x.cost === null).map(x => x.o);
  const near = all.filter(x => x.cost !== null).sort((a, b) => a.cost - b.cost)[0];
  return { cut, next: near ? near.o : null };
}

if (typeof module !== 'undefined' && module.exports) module.exports = { officeAIBeside, officeAICovers, officeAINext, officeAIState, officeAIChoice, officeAISpot, officeAIProjection };
else window.mountOfficeAI = function mountOfficeAI(api) {
  const { state, Office, agentName, ACT_TEXT, waitsForYou, replay, send, toast, openSettings, openReview, followTask, team, closeChat, toggleSide } = api;
  const stage = document.querySelector('.stage');
  const prefs = document.querySelector('#officeAIPicker');
  const key = 'ao.officeAI';
  const modes = {
    idle: ['พร้อมช่วยงาน', 0], thinking: ['กำลังคิด', 1, '#d3bbff'], working: ['กำลังทำงาน', 2, '#7de1ff'],
    attention: ['รอคุณจัดการ', 3, '#ffcd63'], success: ['สำเร็จ', 4, '#7bf4bc'], sleeping: ['หลังเลิกงาน', 5, '#b5c4ff'],
  };
  let person = officeAIChoice(), current, pending = '', recent, clearRecent, greeting, project, connected = false;
  try { person = officeAIChoice(localStorage.getItem(key)); } catch {}
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const pin = document.createElement('button');
  pin.type = 'button';
  pin.hidden = true;
  pin.className = 'oa-floor oa-model';
  // furniture, glass and people that stand in front of it, drawn again over it
  const front = document.createElement('canvas');
  front.className = 'oa-front';
  front.hidden = true;
  const fc = front.getContext('2d');
  // set into the middle of the Dock, between its two halves: opens the assistant's panel (app.js, the Dock's own click)
  const lift = document.createElement('button');
  lift.type = 'button';
  lift.hidden = true;
  lift.className = 'oa-lift';
  lift.dataset.act = 'studio';
  lift.innerHTML = '<span class="oa-ball"><span class="oa-bust"><span class="oa-model oa-portrait"></span></span></span>';
  const bust = lift.querySelector('.oa-model');
  const view = document.createElement('section');
  view.className = 'oa-view';
  view.setAttribute('aria-label', 'Office AI');
  view.hidden = true;
  view.innerHTML = `<div class="oa-bar">
      <button type="button" class="btn small" data-oa="close">ทั้งออฟฟิศ</button>
      <button type="button" class="btn small" data-oa="settings">ตั้งค่าผู้ช่วย</button></div>
    <div class="oa-center">
      <button type="button" class="oa-hero oa-model" data-oa="hi"></button>
      <div class="oa-pop"><div class="oa-who"><span class="oa-model oa-portrait"></span><div><strong></strong><small></small></div></div>
        <div class="oa-info" aria-live="polite"><div class="oa-phase"></div><div class="oa-line"></div></div>
        <button type="button" class="btn primary" data-oa="action"></button>
      </div>
    </div>
    <div class="oa-tools"><button type="button" class="btn small" data-oa="ask">เลขา AI</button>
      <button type="button" class="btn small" data-oa="assign">จัดทีม</button>
      <button type="button" class="btn small" data-oa="preview">Live Preview</button></div>`;
  stage.append(pin, front, view);
  document.querySelector('#zoneTabs .dk-wing').after(lift);
  const find = sel => view.querySelector(sel);
  const hero = find('.oa-hero');
  function paint(el, who, portrait = false) {
    const idx = OFFICE_AI_CAST.indexOf(who);
    el.dataset.kind = idx;
    el.style.setProperty('--aqua', who.accent);
    el.classList.toggle('oa-folk', !!who.folk);
    el.replaceChildren(window.officeAIModel(idx, portrait, el === hero, who.folk ? who.key : ''));
  }
  // Settings: everyone stands on the office floor, the one you point at is lit and shows its gestures
  const about = document.querySelector('#officeAIAbout');
  const tries = [['idle','ว่าง'],['thinking','คิด'],['working','ทำงาน'],['attention','รอคุณ'],['success','สำเร็จ'],['sleeping','พัก']];
  let trying = 'idle';
  prefs.innerHTML = '<canvas width="96" height="60" aria-hidden="true"></canvas>';
  for (const who of OFFICE_AI_CAST) {
    const label = document.createElement('label');
    label.innerHTML = `<input type="radio" name="officeAI" value="${who.key}">
      <span class="oa-option"><span class="oa-model"></span><b>${who.name}</b></span>`;
    label.querySelector('input').setAttribute('aria-label', who.name + ' ' + who.role);
    prefs.append(label);
  }
  about.innerHTML = `<div class="oa-about"><div><strong></strong><small></small><p></p></div>
      <dl><dt>ไปสั่งงาน</dt><dd></dd><dt>ตอนทำงาน</dt><dd></dd><dt>ตอนรอคุณ</dt><dd></dd></dl></div>
    <div class="oa-try" role="group" aria-label="ลองเปลี่ยนสถานะ">${tries.map(([mood, text]) =>
      `<button type="button" data-try="${mood}">${text}</button>`).join('')}</div>`;
  function showPick() {
    const who = officeAIChoice(prefs.querySelector('input:checked')?.value);
    for (const label of prefs.querySelectorAll('label')) {
      const el = label.querySelector('.oa-model'), on = label.querySelector('input').value === who.key;
      el.dataset.quiet = !on;
      setMood(el, on ? trying : 'idle');
    }
    const [strong, small, say] = about.querySelectorAll('strong,small,p');
    strong.textContent = who.name;
    small.textContent = who.role;
    say.textContent = who.hello;
    const [go, work, wait] = about.querySelectorAll('dd');
    go.textContent = who.go;
    work.textContent = who.work;
    wait.textContent = who.wait;
    for (const b of about.querySelectorAll('[data-try]')) b.setAttribute('aria-pressed', b.dataset.try === trying);
  }
  prefs.addEventListener('change', showPick);
  about.addEventListener('click', e => {
    const mood = e.target.closest('[data-try]')?.dataset.try;
    if (mood) { trying = mood; showPick(); }
  });
  function setMood(el, mood) {
    const [,idx,color] = modes[mood];
    el.dataset.mood = idx;
    el.style.setProperty('--fx', color || 'var(--aqua)');
  }
  function makePortrait(el) {
    paint(el, person, true);
    el.setAttribute('aria-label', person.name + ' · Office AI');
    setMood(el, current?.mood || 'idle');
  }
  function select(key) {
    person = officeAIChoice(key);
    walk = null;   // stands where this one stands: at your side, or at a desk
    pin.style.removeProperty('--face');
    paint(pin, person);
    outline();
    paint(bust, person, true);
    paint(hero, person);
    makePortrait(find('.oa-portrait'));
    hero.setAttribute('aria-label', 'ทักทาย ' + person.name);
    find('.oa-who strong').textContent = person.name;
    find('.oa-who small').textContent = person.role;
    const badge = stage.querySelector('.tm-head .oa-portrait');
    if (badge) makePortrait(badge);
    const title = stage.querySelector('.tm-head [data-assistant-name]');
    if (title) title.textContent = person.name;
    update();
  }
  function prepare() {
    // ten drawings are only made once settings is opened
    if (!prefs.querySelector('.oa-model svg')) {
      for (const label of prefs.querySelectorAll('label')) paint(label.querySelector('.oa-model'), officeAIChoice(label.querySelector('input').value));
    }
    prefs.querySelector('input[value="' + person.key + '"]').checked = true;
    trying = 'idle';
    showPick();
    // behind them is the user's own office, out of focus
    const back = prefs.querySelector('canvas');
    try { back.getContext('2d').drawImage(Office.canvas, 0, 0, back.width, back.height); } catch {}
  }
  function save() {
    const value = prefs.querySelector('input:checked')?.value;
    if (value && value !== person.key) {
      select(value);
      try { localStorage.setItem(key, person.key); } catch {}
    }
  }
  window.addEventListener('storage', e => { if (e.key === key) select(e.newValue); });

  function words(s) {
    const tk = s.review;
    switch (s.action) {
      case 'permit': return [agentName(s.permit.agentId) + ' ขออนุญาตใช้ ' + s.permit.tool, 'ดูคำขออนุญาต'];
      case 'review': return ['#' + tk.no + ' · ' + tk.title, waitsForYou(tk) ? 'เปิดงานรอคำตอบ' : 'เปิดตรวจงาน'];
      case 'follow': {
        const work = state.tickets.get(s.task.ticketId);
        const status = s.task.status === 'queued' ? 'รอคิว' : ACT_TEXT[s.activity] || 'กำลังทำงาน';
        const detail = work ? '#' + work.no + ' · ' + work.title : s.task.topic || '';
        return [agentName(s.task.agentId) + ' · ' + status + ' ' + detail, 'Follow Task'];
      }
      case 'meeting': return ['กำลังประชุม · ' + (s.meeting.title || ''), 'ดูการประชุม'];
      case 'ask': return ['กำลังอ่านงานและคิว…', 'เลขา AI'];
      case 'suggest': return ['กำลังจัดทีมให้คุณ', 'จัดทีม'];
      case 'orders': return ['กำลังแบ่งงานให้แต่ละคน', 'เลขา AI'];
      case 'dispatch': return ['กำลังเตรียมไปสั่งงาน', 'เลขา AI'];
      case 'round': return [trip ? trip.text : '', 'เลขา AI'];
      case 'feedback': case 'start': return ['กำลังส่งงานให้ทีม', s.action === 'start' ? 'จัดทีม' : 'Live Preview'];
      case 'result': {
        if (s.recent.op === 'ask') return ['สรุปคำตอบให้แล้ว', 'อ่านคำตอบ'];
        if (s.recent.op === 'orders') return ['แบ่งงานให้แล้ว ตรวจก่อนสั่งได้เลย', 'ดูงานที่แบ่ง'];
        if (s.recent.op === 'suggest') return ['จัดทีมให้แล้ว ลองตรวจรายชื่อก่อนเริ่มงาน', 'ดูทีมที่แนะนำ'];
        const t = s.recent.task;
        const ticket = state.tickets.get(t.ticketId);
        return [agentName(t.agentId) + (ticket ? ' · #' + ticket.no + ' ' + ticket.title : ' · ตอบแล้ว'), 'ดูผลงาน'];
      }
      default: return s.mood === 'sleeping'
        ? ['ทีมกลับบ้านแล้ว ยังฝากงานไว้ได้', 'ปลุก' + person.name]
        : [person.hello, 'ถามเลขา AI'];
    }
  }
  function show() {
    const { mood, action, count } = current;
    const [text, label] = words(current);
    const [status,,color] = modes[mood];
    for (const el of [pin, hero, find('.oa-portrait'), stage.querySelector('.tm-head .oa-portrait'), bust]) {
      if (el) setMood(el, mood);
    }
    const name = trip ? trip.text : person.name + ' · ' + status;
    pin.dataset.caption = name;
    pin.setAttribute('aria-label', name);
    pin.dataset.state = lift.dataset.state = mood;
    lift.dataset.caption = name;
    lift.setAttribute('aria-label', name);
    lift.style.setProperty('--fx', color || person.accent);
    view.style.setProperty('--fx', color || person.accent);
    const phase = action === 'permit' ? 'รออนุญาต' : action === 'review' && current.review.status === 'blocked' ? 'ติดปัญหา' : status;
    const write = (selector, value) => {
      const el = find(selector);
      if (el.textContent !== value) el.textContent = value;
    };
    write('.oa-phase', phase + (count > 1 ? ' · ' + count + ' งาน' : ''));
    write('.oa-line', greeting ? person.hello : text);
    write('[data-oa="action"]', label);
  }
  function finish(result) {
    recent = result;
    clearTimeout(clearRecent);
    if (result) clearRecent = setTimeout(() => { recent = null; update(); }, 6500);
  }
  function activity(op, result) {
    pending = op;
    if (result || op) finish(result ? { op:result } : null);
    update();
  }
  function update(msg) {
    if (msg && !['snapshot','task','ticket','ticket-removed','permit','permit-done','agent','meeting','meeting-removed'].includes(msg.t)) return;
    if (msg?.t === 'snapshot') {
      connected = true;
      if (project !== state.config.activeProject) {
        project = state.config.activeProject;
        finish(null);
        pending = '';
        trip = null;   // the orders went with that project (server.js deliverOrder)
        close();
      }
    }
    if (!connected) return;
    if (msg?.t === 'task') {
      const t = msg.task;
      if (t.status === 'running' || t.status === 'failed' || t.status === 'stopped') finish(null);
      if (t.status === 'done' && !t.auto && t.mode !== 'compact') finish({ task:t });
    }
    const previous = current;
    current = officeAIState(state, { offHours:Office.offHours && !team.isOpen(), pending: pending || (trip ? 'round' : ''), recent, waitsForYou });
    if (greeting && (previous?.action !== current.action || previous?.mood !== current.mood)) stopGreeting();
    show();
  }
  function offline() {
    connected = false;
    finish(null);
    pending = '';
    trip = null;
    pin.hidden = front.hidden = lift.hidden = true;
    close();
  }

  // The floor icon follows the same projection as labels in both office cameras.
  // Leave the code globe and its hit target alone.
  let lastPosition = '', lastSize = 0, lastLift = 0, walk, spot;
  function position() {
    const world = Office.world;
    const desk = world?.codeTable || world?.bossDesk;
    const allowed = connected && desk && Office.scene === 'office' && !Office.decorEdit && !replay.on && !Office.taskCam;
    if (lift.hidden !== !allowed) lift.hidden = !allowed;
    if (!allowed) {
      if (!pin.hidden) pin.hidden = front.hidden = true;
      if (!view.hidden) close();
      return;
    }
    if (!view.hidden) return;
    // world.finish() replaces walk when the office or furniture changes.
    if (walk !== world.walk) { walk = world.walk; spot = officeAISpot(world, desk); route = []; goal = null; if (!trip) here = null; }
    follow(world);
    const placement = here && place();
    if (!placement) { if (!pin.hidden) pin.hidden = front.hidden = true; return; }
    const { size, left, top, lift: up = 0 } = placement;
    if (lastLift !== up) { pin.style.setProperty('--lift', up.toFixed(3)); lastLift = up; }
    const pos = 'translate3d(' + left + 'px,' + top + 'px,0)';
    if (lastPosition !== pos) { pin.style.transform = pos; lastPosition = pos; }
    if (lastSize !== size) { pin.style.width = size + 'px'; lastSize = size; }
    if (pin.hidden) pin.hidden = false;
    showThrough();
    drawFront(size, left, top, pos);
  }

  // A secretary goes where the boss goes: walks along at their side by the office's own ways, stops when they stop, and steps
  // aside when they come too close. The one drawn at a desk stays at it.
  let here = null, goal = null, route = [], stepped = 0, planAt = 0, tickAt = 0, gone = 0, was = null, pace = 0, steps = [];
  function beside(world, from) {
    const boss = Office.player;
    if (!boss || person.stays) return null;
    // the same level too: beside the stairs is a terrace above or below you
    const level = (x, y) => world.tiles[Math.floor(y)]?.[Math.floor(x)]?.el || 0;
    const free = (x, y) => world.block[Math.floor(y)]?.[Math.floor(x)] === false && Math.abs(level(x, y) - level(boss.x, boss.y)) < .7 && (Office.wayTo(boss, { x, y })?.length ?? 9) <= 4;
    return officeAIBeside(boss, from, free, [...Office.chars.values()].filter(ch => !ch.away));
  }
  function follow(world) {
    const now = performance.now(), dt = Math.min(.1, (now - tickAt) / 1000), boss = Office.player;
    tickAt = now;
    if (person.stays && !trip) here = spot;
    if (!here) here = beside(world, boss || spot) || spot;
    if (!here || !boss || trip || person.stays) return;
    // their pace, so that it walks level with them and not a step behind, which on the screen is in front of them
    if (was && dt) pace += (Math.min(7, Math.hypot(boss.x - was.x, boss.y - was.y) / dt) - pace) * Math.min(1, dt * 12);
    const mx = was ? boss.x - was.x : 0, my = was ? boss.y - was.y : 0;
    if (Math.hypot(mx, my) > 3) { here = goal = was = null; route = []; steps = []; return; }   // put somewhere else at once: be there too
    was = { x: boss.x, y: boss.y };
    const mark = steps[steps.length - 1];
    if (!mark || Math.hypot(boss.x - mark.x, boss.y - mark.y) > .5) { steps.push(was); if (steps.length > 12) steps.shift(); }
    if (goal && Math.hypot(mx, my) < 1) goal = { x: goal.x + mx, y: goal.y + my };
    const away = Math.hypot(boss.x - here.x, boss.y - here.y);
    if (!goal && (away > 2.4 || officeAICovers(boss, here)) || goal && boss.mode === 'walk') {
      if (now - planAt > 200) {
        planAt = now;
        let to = beside(world, here), way = to && Office.wayTo(here, to);
        // no room at their side, or that side is a long way round a wall: in their footsteps
        if (!way || way.length > away * 1.5 + 5) {
          const mark = steps.findLast(p => Math.hypot(boss.x - p.x, boss.y - p.y) > 1.7), back = mark && Office.wayTo(here, mark);
          if (back && (!way || back.length < way.length)) { to = mark; way = back; }
          else if (way && away < 5) to = null;   // they only just set off: wait for their footsteps
        }
        if (to && (!way || reduced.matches)) { here = to; goal = null; }   // no way on foot (a lift, another floor): be there
        else if (to && (goal || Math.hypot(to.x - here.x, to.y - here.y) > .15)) { goal = to; route = way.length > 2 ? way.slice(0, -1) : []; }
      }
    }
    if (goal) {
      const left = Math.hypot(goal.x - here.x, goal.y - here.y);
      let step = Math.min(10, pace + 1 + 3 * left) * dt;
      while (step > 0 && goal) {
        const to = route[0] || goal, d = Math.hypot(to.x - here.x, to.y - here.y);
        if (d <= step || route.length && d < .3) {
          step -= Math.min(step, d);
          if (route.length) route.shift(); else { here = goal; if (boss.mode === 'walk') break; goal = null; }
          continue;
        }
        const dx = (to.x - here.x) / d, dy = (to.y - here.y) / d;
        here = { x: here.x + dx * step, y: here.y + dy * step };
        gone += step;
        // the cat's tail is behind it
        if (person.key === 'nil' && Math.abs(dx - dy) > .3) pin.style.setProperty('--face', dx > dy ? -1 : 1);
        step = 0;
      }
      Office.smooth(250);
    }
    // the cat trots, the owl takes to the air, the others bob as they walk
    const up = !goal ? 0 : person.gait === 'jump' ? Math.abs(Math.sin(gone * 3.2)) * .09 : person.gait === 'fly' ? .16 : 0;
    stepped = Math.abs(up - stepped) < .004 ? up : stepped + (up - stepped) * Math.min(1, dt * 14);
    const bob = !!goal && !person.gait;
    if (bob !== 'step' in pin.dataset) { if (bob) pin.dataset.step = ''; else delete pin.dataset.step; }
  }
  // The figure's shape, a little wider than drawn since it breathes and turns: only there is anything drawn over it
  let shape = null;
  function outline() {
    shape = null;
    const live = pin.querySelector('svg'), svg = live.cloneNode(true);
    const all = [...live.querySelectorAll('*')], copy = [...svg.querySelectorAll('*')];
    all.forEach((el, i) => { if (el.closest('.oa-fx') || !el.closest('defs') && getComputedStyle(el).display === 'none') copy[i].remove(); });
    for (const el of svg.querySelectorAll('.fk-ground ellipse')) el.setAttribute('fill', '#000');
    svg.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
    svg.setAttribute('width', 360);
    svg.setAttribute('height', 360);
    const img = new Image(), of = person;
    img.onload = () => {
      if (of !== person) return;
      const cv = document.createElement('canvas'), c = cv.getContext('2d');
      cv.width = cv.height = 360;
      for (let i = 0; i < 8; i++) c.drawImage(img, Math.cos(i * Math.PI / 4) * 7, Math.sin(i * Math.PI / 4) * 7);
      shape = cv;
    };
    img.src = 'data:image/svg+xml,' + encodeURIComponent(new XMLSerializer().serializeToString(svg));
  }
  function drawFront(size, left, top, pos) {
    const t = trip?.at, dpr = Office.dpr;
    // over the walls on its way: nothing is in front of the cat and the owl
    const at = !t ? here : person.gait ? null : { x: mix(t.from.x, (t.to || t.from).x, t.t || 0), y: mix(t.from.y, (t.to || t.from).y, t.t || 0) };
    const n = Math.round(size * dpr);
    if (front.width !== n) { front.width = front.height = n; front.style.width = front.style.height = size + 'px'; }
    fc.setTransform(1, 0, 0, 1, 0, 0);
    fc.globalCompositeOperation = 'source-over';
    fc.clearRect(0, 0, n, n);
    const any = !!shape && !!at && Office.frontOf(fc, at, { x: left * dpr, y: top * dpr, w: n, h: n });
    if (any) {
      fc.globalCompositeOperation = 'destination-in';
      if (pin.style.getPropertyValue('--face') === '-1') fc.setTransform(-1, 0, 0, 1, n, 0);
      fc.drawImage(shape, 0, 0, n, n);
      front.style.transform = pos;
      front.style.filter = Office.canvas.style.filter;
    }
    if (front.hidden === any) front.hidden = !any;
  }
  // see through it where it would cover you, which only a narrow way can bring about
  function showThrough() {
    const at = trip?.at ? null : here;
    const you = Office.player, cover = !!at && !!you && officeAICovers(you, at) && (Office.in3d() || you.x + you.y < at.x + at.y);
    pin.classList.toggle('oa-behind', cover);
  }

  // Off to tell people their part. The tickets are on the board already; one starts when `hand` says it was delivered.
  // Walkers take the office's own ways, the cat and the owl go straight (over walls), split sends a small one to each at once.
  let trip = null;
  const mix = (a, b, t) => a + (b - a) * t;
  function place() {
    if (!trip || !trip.at) {
      const p = officeAIProjection(Office, here);
      return p && { ...p, top: p.top - stepped * p.size, lift: stepped };
    }
    const { from, to, t, lift } = trip.at;
    const a = officeAIProjection(Office, from), b = to && officeAIProjection(Office, to);
    if (!a || !b) return a;
    // on the screen, not the floor: a straight line crosses steps between levels
    return { size: mix(a.size, b.size, t), left: mix(a.left, b.left, t), top: mix(a.top, b.top, t) - lift * a.size, lift };
  }
  // runs fn(0…1) for ms; false when the round was called off
  const during = (me, ms, fn) => new Promise(done => {
    const t0 = performance.now();
    const frame = () => {
      if (trip !== me || me.rush) return done(false);
      const t = Math.min(1, (performance.now() - t0) / ms);
      fn(t);
      if (me.at) { const { from, to = from, t: k = 0 } = me.at; Office.watch({ x: mix(from.x, to.x, k), y: mix(from.y, to.y, k) }); }
      position();
      if (t < 1) requestAnimationFrame(frame); else done(true);
    };
    frame();
  });
  const where = id => { const ch = Office.chars.get(id); return ch && !ch.away ? { x: ch.x, y: ch.y } : null; };
  const far = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
  function hand(me, o, at) {
    if (trip !== me || o.done) return;
    o.done = true;
    me.told++;
    send({ t: 'team', op: 'deliver', projectId: me.project, ticketId: o.ticketId });
    const g = state.agents.get(o.agent)?.gender;
    if (at) Office.told(o.agent, at, g === 'f' ? 'รับทราบค่ะ' : g === 'm' ? 'รับทราบครับ' : 'รับทราบ');
  }
  function tell(me, text) { me.text = text; update(); }
  async function goTo(me, target) {
    // brisk, and a hurry when it is far: someone on another level can be a hundred steps away by the stairs
    const time = tiles => Math.min(5200, 200 + tiles * 130);
    for (let tries = 0; tries < 4; tries++) {
      const goal = typeof target === 'string' ? where(target) : target;
      if (!goal) return false;
      if (person.gait) {
        const a = me.pos, b = typeof target === 'string' ? { x: goal.x - .6, y: goal.y + .8 } : goal, d = far(a, b);
        const hops = Math.max(1, Math.round(d / 2.4)), high = person.gait === 'fly' ? Math.min(1.1, .25 + d / 14) : .34;
        if (d > .1 && !await during(me, time(d * .8), t => {
          me.at = { from: a, to: b, t: person.gait === 'fly' ? t * t * (3 - 2 * t) : t, lift: person.gait === 'fly' ? Math.sin(Math.PI * t) * high : Math.abs(Math.sin(Math.PI * t * hops)) * high };
        })) return false;
        me.pos = b;
      } else {
        const way = Office.wayTo(me.pos, target);
        if (!way) return false;
        let last = me.pos;
        const steps = [last, ...way];
        if (way.length && !await during(me, time(way.length), t => {
          const n = Math.min(way.length - 1, Math.floor(t * way.length));
          me.at = { from: last = steps[n], to: steps[n + 1], t: t * way.length - n, lift: 0 };
        })) return false;
        me.pos = steps[way.length];
      }
      me.at = { from: me.pos };
      const now = typeof target === 'string' ? where(target) : null;
      if (!now || far(now, me.pos) < 2.4) break;   // they may have strolled on meanwhile
    }
    return true;
  }
  // a small globe or a sheet of paper per person, all at once
  async function split(me, list) {
    const minis = list.map(o => {
      const el = document.createElement('span');
      el.className = person.key === 'saeng' ? 'oa-mini orb on' : 'oa-mini oa-sheet';
      el.innerHTML = person.key === 'saeng' ? '<i></i><i></i><i></i>' : '';
      stage.append(el);
      return { o, el };
    });
    const fly = (back) => during(me, 1500, t => {
      const e = t * t * (3 - 2 * t), a = officeAIProjection(Office, here);
      for (const m of minis) {
        const goal = where(m.o.agent) || m.goal, b = goal && officeAIProjection(Office, m.goal = goal);
        if (!a || !b) continue;
        const k = back ? 1 - e : e, z = Math.max(16, a.size * .24);
        m.el.style.setProperty('--z', z + 'px');
        m.el.hidden = pin.hidden;
        m.el.style.transform = 'translate3d(' + (mix(a.left + a.size / 2, b.left + b.size / 2, k) - z / 2) + 'px,' +
          (mix(a.top + a.size * .4, b.top + b.size * .42, k) - Math.sin(Math.PI * k) * a.size * .5 - z / 2) + 'px,0)';
      }
    });
    if (await fly(false)) {
      for (const { o } of minis) hand(me, o, here);
      if (await during(me, 900, () => {}) && person.key === 'saeng') await fly(true);
    }
    for (const m of minis) m.el.remove();
  }
  async function round(sent) {
    const list = sent.map(o => ({ ticketId: o.ticketId, agent: o.agent }));
    if (trip) { trip.list.push(...list); return; }   // still out: they are added to this round
    const me = trip = { project: state.config.activeProject, list, told: 0, text: '', pos: here, rush: document.hidden || reduced.matches || !here || pin.hidden && view.hidden };
    const todo = () => me.list.filter(o => !o.done);
    let home = 0;
    pin.dataset.trip = person.gait || 'walk';
    while (trip === me && todo().length) {
      if (me.rush || Office.scene !== 'office') { for (const o of todo()) hand(me, o, here); break; }
      const { cut, next } = officeAINext(todo(), o => {
        const p = where(o.agent);
        return !p ? null : person.gait ? far(p, me.pos) : Office.wayTo(me.pos, o.agent)?.length ?? null;
      });
      for (const o of cut) { if (!where(o.agent)) home++; hand(me, o, me.pos); }
      if (!next) break;
      if (person.gait === 'split') { tell(me, 'กำลังส่งงานให้ ' + todo().length + ' คน'); await split(me, todo()); continue; }
      tell(me, 'กำลังไปหา' + agentName(next.agent) + ' ' + (me.told + 1) + '/' + me.list.length);
      const there = await goTo(me, next.agent);
      if (trip !== me || me.rush) continue;
      hand(me, next, me.pos);
      tell(me, 'สั่ง' + agentName(next.agent) + 'แล้ว ' + me.told + '/' + me.list.length);
      if (there) await during(me, 1000, () => {});
    }
    if (trip !== me) { Office.watch(null); return void delete pin.dataset.trip; }
    toast(home === me.told ? 'ทีมกลับบ้านแล้ว ส่งงานถึงทั้ง ' + me.told + ' คนทางโทรศัพท์' : 'สั่งงานครบ ' + me.told + ' คนแล้ว', 'ok');
    if (!me.rush && me.pos !== here) { tell(me, 'สั่งครบแล้ว กำลังกลับ'); await goTo(me, beside(Office.world, me.pos) || here); }
    if (trip === me) { here = me.pos; goal = null; route = []; }
    Office.watch(null);
    delete pin.dataset.trip;
    if (trip !== me) return;
    trip = null;
    const late = todo();
    update();
    position();
    if (late.length) round(late);
  }
  // nobody is looking any more: say it all now rather than leave them waiting
  document.addEventListener('visibilitychange', () => { if (document.hidden && trip) { trip.rush = true; for (const o of trip.list) hand(trip, o, null); } });
  function stopGreeting() {
    clearTimeout(greeting);
    greeting = null;
    hero.classList.remove('oa-hi');
  }
  function close() {
    if (view.hidden) return;
    stopGreeting();
    view.hidden = true;
    stage.classList.remove('oa-active');
    Office.wake();
  }
  function open() {
    if (!connected || replay.on || Office.scene !== 'office' || Office.decorEdit) return;
    team.close();
    followTask.close();
    if (state.chatWith) closeChat();
    if (!document.querySelector('#app').classList.contains('side-hidden')) toggleSide(true);
    Office.updateWork();
    update();
    const from = pin.getBoundingClientRect(), box = stage.getBoundingClientRect();
    view.hidden = false;
    stage.classList.add('oa-active');
    const to = hero.getBoundingClientRect();
    const dx = from.left + from.width / 2 - to.left - to.width / 2;
    const dy = from.top + from.height / 2 - to.top - to.height / 2;
    const visible = from.width && from.left > box.left && from.right < box.right && from.top > box.top && from.bottom < box.bottom;
    const start = visible ? 'translate(' + dx + 'px,' + dy + 'px) scale(' + from.width / to.width + ')' : 'scale(.8)';
    if (!reduced.matches) hero.animate([{ transform: start, opacity:.45 }, { transform:'none', opacity:1 }], { duration:530, easing:'cubic-bezier(.22,.8,.25,1)' });
    find('[data-oa="close"]').focus({ preventScroll:true });
  }
  function action(s) {
    close();
    if (s.action === 'permit') {
      const card = [...document.querySelectorAll('#permits .permit')].find(el => el.dataset.id === s.permit.id);
      if (card) {
        card.tabIndex = -1;
        card.focus({ preventScroll:true });
        card.scrollIntoView({ block:'nearest' });
      }
      return;
    }
    if (s.action === 'review') return openReview(s.review.id);
    if (s.action === 'meeting') { state.meetingView = s.meeting.id; return api.showTab('meetings'); }
    const task = s.task || s.recent?.task;
    if (task) return followTask.start({ taskId:task.id });
    if (s.action === 'suggest' || s.action === 'start' || s.recent?.op === 'suggest') return team.open('assign');
    team.open(s.action === 'feedback' ? 'preview' : 'ask');
  }
  pin.addEventListener('click', open);
  view.addEventListener('click', e => {
    const op = e.target.closest('[data-oa]')?.dataset.oa;
    if (!op) return;
    if (op === 'hi') {
      if (current.mood === 'sleeping') return action(current);
      clearTimeout(greeting);
      hero.classList.add('oa-hi');
      greeting = setTimeout(() => { stopGreeting(); show(); }, 2100);
      show();
      return;
    }
    if (op === 'action') return action(current);
    if (op === 'settings') return openSettings('assistant');
    close();
    if (op !== 'close') team.open(op);
  });
  // on the floor and in the Dock their eyes follow your pointer, and look ahead again when it rests
  let glanceAt = 0, ahead;
  stage.addEventListener('pointermove', e => {
    if (reduced.matches || e.pointerType === 'touch' || performance.now() - glanceAt < 90) return;
    glanceAt = performance.now();
    clearTimeout(ahead);
    ahead = setTimeout(() => { for (const el of [pin, bust]) { el.style.removeProperty('--gx'); el.style.removeProperty('--gy'); } }, 4000);
    for (const el of [pin, bust]) {
      const box = el.getBoundingClientRect();
      if (!box.width) continue;
      const dx = e.clientX - box.left - box.width / 2, dy = e.clientY - box.top - box.height * .35, far = Math.hypot(dx, dy) || 1, k = Math.min(1, far / 90);
      el.style.setProperty('--gx', (dx / far * k * 6).toFixed(1) + 'px');
      el.style.setProperty('--gy', (dy / far * k * 5).toFixed(1) + 'px');
    }
  });
  hero.addEventListener('pointermove', e => {
    if (current?.mood !== 'idle' || reduced.matches) return;
    const box = hero.getBoundingClientRect();
    hero.style.setProperty('--gx', (e.clientX - box.left - box.width / 2) * 12 / box.width + 'px');
    hero.style.setProperty('--gy', (e.clientY - box.top - box.height / 2) * 8 / box.height + 'px');
  });
  hero.addEventListener('pointerleave', () => { hero.style.removeProperty('--gx'); hero.style.removeProperty('--gy'); });
  document.addEventListener('keydown', e => {
    if (view.hidden || e.key !== 'Escape' || document.querySelector('dialog[open]')) return;
    e.stopPropagation();
    close();
    pin.focus({ preventScroll:true });
  }, true);
  select(person.key);
  return { round, open, close, prepare, save, update, position, offline, activity, makePortrait, name: () => person.name };
};
