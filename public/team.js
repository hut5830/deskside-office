'use strict';

window.mountTeam = function mountTeam(api) {
  const { state, esc, av, ic, clock, agentName, requestDir, send, openReview, openServers,
    followTask, closeChat, toggleSide, toast, waitsForYou, STATUS, replay } = api;
  const stage = document.querySelector('.stage');
  const root = document.createElement('section');
  root.className = 'team-flow';
  root.hidden = true;
  stage.append(root);
  const $ = sel => root.querySelector(sel);
  const project = () => state.config.projects.find(p => p.id === state.config.activeProject);
  const people = () => [...state.agents.values()];
  const jobs = () => [...state.tickets.values()].sort((a,b) => b.updatedAt - a.updatedAt);
  const service = () => project()?.services.find(v => v.id === serviceId);
  const run = () => state.servers.get(scope + '~' + serviceId);
  const job = () => state.tickets.get(ticketId);
  const peerEnabled = () => state.config.settings.peerReview !== false;
  const local = () => state.client?.local !== false;
  const btn = (act, label, cls = '', disabled = false) =>
    `<button type="button" class="btn small ${cls}" data-team="${act}" ${disabled ? 'disabled' : ''}>${label}</button>`;
  const option = (v, label, value) => `<option value="${esc(v)}" ${value === v ? 'selected' : ''}>${esc(label)}</option>`;
  const choices = (value, except) => people().filter(a => a.id !== except).map(a =>
    option(a.id, a.name + ' · ' + a.role + (a.current || a.queued ? ' · คิว ' + (a.queued + Number(!!a.current)) : ''), value)).join('');
  const services = id => project().services.map(s => {
    const current = state.servers.get(scope + '~' + s.id);
    const port = ['running', 'starting'].includes(current?.status) ? current.port : s.port;
    return option(s.id, s.name + (port ? ' · ' + port : ''), id);
  }).join('');
  const bestService = () => project().services.find(s => /front|web|client|portal|site|\bui\b/i.test(s.name + ' ' + s.id))?.id || project().services[0]?.id || '';
  let orders, ordersNote;
  let scope, page, question, answer, asked, brief, plan, planFirst, busy, asking, epoch = 0;
  let host, waiting;   // the chat's screen while the web page is in it (app.js renderDesk); otherwise this is the drawer
  // the page is also on the desk screen of the person it belongs to (office.js deskWeb). behind: the chat is closed and only
  // that desk shows it, one picture a second, for 15 minutes at most
  const DESK_FOR = 15 * 60000;
  let behind, behindTimer, deskTimer, deskAt = 0, told;
  function flow() { packet('pause', { paused: document.hidden || (!!waiting && !behind), slow: !!behind }); }
  function toDesk() {
    if (deskTimer || !frame || frame.outside) return;   // never someone's sign-in page on the desk
    deskTimer = setTimeout(() => {
      deskTimer = 0;
      deskAt = Date.now();
      const from = token, img = new Image();
      img.onload = () => { if (token === from && frame) api.deskWeb(agent, img); };
      if (frame) img.src = 'data:image/jpeg;base64,' + frame.image;
    }, Math.max(0, 900 - (Date.now() - deskAt)));
  }
  let ticketId, serviceId, agent, device = 'mobile', inspect, point, path, token, frame, frozen, before, lastRun;
  let seq = 0;
  const saved = new Map();
  function close() {
    if (root.hidden) return;
    disconnect();
    root.hidden = true;
    root.replaceChildren();
    stage.classList.remove('team-open');
    page = '';
    behind = false;
    if (host) {
      host = null;
      root.classList.remove('tm-in');
      stage.append(root);
    }
    api.assistant().update();
  }
  function reset() {
    close();
    epoch++;
    scope = question = answer = asked = brief = busy = ticketId = serviceId = agent = '';
    plan = orders = null;
    asking = false;
    path = '/';
    planFirst = false;
    saved.clear();
  }
  reset();
  function target(id, person) {
    ticketId = id || '';
    agent = job()?.assignee || person || people()[0]?.id || '';
    serviceId = job()?.team?.serviceId || bestService();
    path = '/';
  }
  function enter() {
    if (scope === state.config.activeProject) return;
    reset();
    scope = state.config.activeProject;
    planFirst = !!state.config.settings.planFirst;
    target('', '');
  }
  // the real web page beside the chat, for the person in it. Called on every render of that screen: the same place = nothing restarts
  function embed(el, to) {
    if (host === el && !to.ticketId && !to.serviceId) {
      if (agent !== to.agentId) { agent = to.agentId; toDesk(); if (job()?.assignee !== agent) ticketId = ''; point = null; drawPoint(); }
      return;
    }
    if (page && !host) close();
    enter();
    if (host !== el || to.ticketId) target(to.ticketId, to.agentId);
    if (to.serviceId) { ticketId = ''; serviceId = to.serviceId; path = '/'; }
    agent = to.agentId;
    host = el;
    el.append(root);
    root.classList.add('tm-in');
    root.hidden = false;
    page = 'preview';
    render();
  }
  function open(tab = 'ask', id, person, requestedService) {
    if (tab === 'preview') return api.openWeb({ ticketId: id, agentId: person, serviceId: requestedService });
    if (host) close();
    if (replay.on || !state.config) return;
    api.assistant().close();
    enter();
    if (id || person) target(id, person);
    if (root.hidden) {
      followTask.close();
      if (state.chatWith) closeChat();
      if (!document.querySelector('#app').classList.contains('side-hidden')) toggleSide(true);
    }
    page = tab;
    root.hidden = false;
    stage.classList.add('team-open');
    render();
    api.assistant().update();
  }
  function render() {
    if (!page) return;
    if (page === 'preview') { root.innerHTML = web(); return connect(); }
    root.innerHTML = `<nav class="tm-tabs">${[['ask','เลขา AI'],['assign','จัดทีม'],['preview','Live Preview']].map(([key,label]) =>
      btn(key, label, key === page ? 'tm-on' : '')).join('')}
      <button type="button" class="btn small ghost" data-team="close" aria-label="ปิด">${ic('x')}</button></nav>
      <div class="tm-body">${page === 'ask' ? secretary() : assign()}</div>`;
    const badge = $('.tm-head .oa-portrait');
    if (badge) api.assistant().makePortrait(badge);
  }
  function header(title, subtitle, id) {
    const who = page === 'ask' ? '<span data-assistant-name>' + esc(api.assistant().name()) + '</span> · ' : '';
    return `<div class="tm-head">${id ? av(id) : '<button type="button" class="oa-model oa-portrait" data-team="companion"></button>'}
      <div><strong>${who}${esc(title)}</strong><small><i></i>${esc(subtitle)} · ${esc(project().name)}</small></div></div>`;
  }
  function digest() {
    const all = jobs(), waiting = all.filter(t => waitsForYou(t) || t.status === 'review');
    const free = people().filter(a => !a.current && !a.queued && !a.meeting);
    const recent = [...new Set([...waiting, ...all])].slice(0, 6);
    return `<h3>สวัสดี ${esc(state.config.player.name)}</h3>
      <small>รอคุณ ${waiting.length} งาน · ทีมว่าง ${free.length} / ${people().length} คน · ขอสิทธิ์ ${state.permits.size} รายการ</small>
      <div class="tm-highlight"><strong>${waiting.length ? 'รอคุณตรวจ · #' + waiting[0].no : 'วันนี้ให้ทีมช่วยเรื่องอะไรดี'}</strong>
      ${waiting.length ? '<div>' + esc(waiting[0].title) + '</div>' + btn('review', 'เปิดงานรอตรวจ', 'primary') : btn('assign', 'ให้ AI จัดทีม', 'primary')}</div>
      <strong>ความเคลื่อนไหวล่าสุด</strong>
      ${recent.map(t => `<button type="button" class="tm-job" data-job="${esc(t.id)}">${av(t.assignee)}
        <span><b>#${t.no} · ${esc(t.title)}</b><small>${esc(agentName(t.assignee))} · ${waitsForYou(t) ? 'รอคำตอบ' : STATUS[t.status]}</small></span>
        <small>${clock(t.updatedAt)}</small></button>`).join('') || '<small>ยังไม่มีงานในโปรเจกต์นี้</small>'}`;
  }
  function secretary() {
    return `<aside>${header('เลขา AI', api.assistantAI())}
      <div class="tm-scroll">${orders ? orderCard() : ''}${asked ? `<div class="tm-card tm-answer"><strong>${esc(asked)}</strong><div>${esc(answer)}</div>
      ${btn('fromAsk', 'นำไปจัดทีม', '', asking || !!busy)}</div>` : ''}<div class="tm-digest">${digest()}</div></div>
      ${orders ? `<div class="tm-row tm-both">${btn('dropOrders', 'ยกเลิก', '', !!busy)}${btn('dispatch', busy === 'dispatch' ? 'กำลังส่ง…' : 'ไปสั่งเลย', 'primary', !!busy)}</div>` : askRow()}</aside>`;
  }
  function askRow() {
    return `<div class="tm-row tm-quick">${['ใครว่างบ้าง','งานที่รอฉัน','สรุปวันนี้'].map((t,i) => btn('q' + i, t, '', asking)).join('')}</div>
      <input data-field="question" aria-label="ถามหรือสั่งงาน" placeholder="ถามเรื่องงาน หรือพิมพ์คำสั่งให้ทีม" maxlength="1200" value="${esc(question)}">
      <div class="tm-row tm-both">${btn('askNow', asking ? 'กำลังถาม…' : 'ถาม', '', asking)}
      ${btn('order', busy === 'orders' ? 'กำลังแบ่งงาน…' : 'สั่งทีม', 'primary', !!busy)}</div>`;
  }
  // who gets what, checked by the user before the assistant goes off to tell them
  function orderCard() {
    const left = people().filter(a => !orders.some(o => o.agent === a.id));
    return `<div class="tm-card tm-orders"><div class="tm-between"><strong>ให้${esc(api.assistant().name())}ไปสั่ง ${orders.length} คน</strong></div>
      ${ordersNote ? '<small>' + esc(ordersNote) + '</small>' : ''}
      ${orders.map((o, i) => { const a = state.agents.get(o.agent); return `<div class="tm-order">${av(o.agent)}<div>
        <div class="tm-between"><select aria-label="คนรับงาน" data-field="orderWho" data-i="${i}">${[a, ...left].filter(Boolean).map(x => option(x.id, x.name + (x.current || x.queued ? ' · มีงานอยู่ จะต่อคิว' : ''), o.agent)).join('')}</select>
        <button type="button" class="btn small ghost" data-team="lessOrder" data-i="${i}" aria-label="ไม่สั่งคนนี้">${ic('x')}</button></div>
        <textarea rows="2" maxlength="1500" aria-label="งานที่สั่ง" data-field="orderText" data-i="${i}">${esc(o.text)}</textarea>
        ${o.after ? `<div class="tm-between"><small>เริ่มหลัง${esc(agentName(o.after))}เสร็จ</small><button type="button" class="btn small ghost" data-team="noWait" data-i="${i}">ไม่ต้องรอ</button></div>` : ''}</div></div>`; }).join('')}
      <small>งานขึ้นบอร์ดทันที และแต่ละคนเริ่มทำเมื่อผู้ช่วยไปถึง</small>
      ${state.config.settings.planFirst ? '<small>ทุกคนจะเสนอแผนให้คุณดูก่อนลงมือ</small>' : ''}</div>`;
  }
  function role(label, id, field) {
    const a = state.agents.get(id);
    const model = a?.models?.work?.use || a?.model || a?.provider || '';
    return `<div class="tm-card tm-role">${av(id)}<div><strong>${label}</strong><small>${esc(model)}</small></div>
      <select aria-label="${label}" data-field="${field}">${field === 'qa' ? option('', 'ไม่ส่งตรวจ', id) : ''}
      ${choices(id, field === 'qa' ? plan.lead : null)}</select></div>`;
  }
  function assign() {
    return `<aside>${header('จัดทีมให้ฉัน', 'Smart Assignment', plan?.lead)}
      <div class="tm-scroll tm-stack"><strong>โจทย์ของทีม</strong>
      <textarea data-field="brief" maxlength="4000" rows="3" placeholder="เช่น แก้ปุ่มล็อกอินล้นจอบนมือถือ" ${busy ? 'disabled' : ''}>${esc(brief)}</textarea>
      ${plan ? `<div class="tm-between"><strong>ทีมที่แนะนำ</strong>${btn('suggest', 'จัดใหม่', 'ghost', !!busy)}</div>
        ${role('รับผิดชอบ', plan.lead, 'lead')}
        ${peerEnabled() ? role('ตรวจซ้ำ', plan.qa, 'qa') : '<small>ปิดการตรวจโดยเพื่อนร่วมทีมอยู่</small>'}
        <small>${plan.fallback ? 'จัดจากหน้าที่และคิว · ' : ''}${esc(plan.reason)}</small>
        <label class="tm-row"><input type="checkbox" data-field="planFirst" ${planFirst ? 'checked' : ''}>ให้เสนอแผนก่อนเริ่มทำ</label>` :
        '<small>AI จะดูหน้าที่และคิวงาน แล้วให้คุณเลือกคนทำและคนตรวจก่อนเริ่ม</small>'}
      </div>
      ${btn(plan ? 'start' : 'suggest', busy ? 'กำลังดำเนินการ…' : plan ? 'เริ่มงานและติดตาม' : 'ให้ AI จัดทีม', 'primary', !!busy)}</aside>`;
  }
  async function request(op, data) {
    if (op === 'ask' ? asking : busy) return;
    const current = epoch, origin = page;
    if (op === 'ask') asking = true;
    else busy = op;
    api.assistant().activity(asking ? 'ask' : busy);
    if (page !== 'preview') render();
    const result = await requestDir({ t: 'team', projectId: scope, op, ...data });
    if (epoch !== current) return;
    if (op === 'ask') asking = false;
    else busy = '';
    const answered = result && !result.error && ['ask','suggest','orders'].includes(op);
    api.assistant().activity(asking ? 'ask' : busy, answered ? op : null);
    if (!result || result.error) {
      toast(result?.error || 'ติดต่อออฟฟิศไม่ได้ ตรวจสถานะงานก่อนลองใหม่', 'error');
      if (op === 'ask') asked = '';
    } else if (op === 'ask') answer = result.answer;
    else if (op === 'suggest') { plan = result; if (result.why) toast(result.why, 'error'); }
    else if (op === 'orders') { orders = result.orders; ordersNote = result.fallback ? 'AI แบ่งงานไม่ได้ จึงใส่คำสั่งเต็มให้ ตรวจและแก้ก่อนส่ง' : '';
      if (result.why) toast(result.why, 'error'); question = ''; }
    else if (op === 'dispatch') { orders = null; close(); api.assistant().round(result.sent); return; }
    else {
      const follow = origin === 'assign' && page === 'assign';
      if (origin === 'assign') { plan = null; brief = ''; }
      toast('ส่งงานให้ ' + agentName(data.lead) + ' แล้ว', 'ok');
      if (follow) { close(); followTask.start({ ticketId: result.ticketId }); return; }
    }
    if (op === 'ask' && page !== 'ask') return;
    if (page !== 'preview') render();
  }
  // "change this spot" from the chat goes back to the ticket it was opened from (app.js, the chat's submit)
  async function feedback(text, id, lead) {
    if (busy) return false;
    busy = 'feedback';
    api.assistant().activity(busy);
    const result = await requestDir({ t: 'team', projectId: state.config.activeProject, op: 'feedback', text, ticketId: id, lead });
    busy = '';
    const ok = !!result && !result.error;
    api.assistant().activity('', null);
    toast(ok ? 'ส่งงานให้ ' + agentName(lead) + ' แล้ว' : result?.error || 'ติดต่อออฟฟิศไม่ได้ ตรวจสถานะงานก่อนลองใหม่', ok ? 'ok' : 'error');
    return ok;
  }
  function web() {
    const many = project().services.length > 1;
    return `<div class="tm-view"><div class="tm-between tm-controls">
      <div class="tm-row">${[['mobile','มือถือ'],['tablet','แท็บเล็ต'],['desktop','เดสก์ท็อป']].map(([k,t]) => btn(k,t,device === k ? 'tm-on' : '')).join('')}</div>
      <div class="tm-row tm-modes"></div></div>
      <div class="tm-canvas"><div class="tm-frame" hidden><img draggable="false" alt="Live Preview"><div class="tm-mark" hidden>1</div>
        <textarea class="tm-key" aria-label="พิมพ์บนเว็บ" autocapitalize="off" autocomplete="off" spellcheck="false"></textarea></div>
        <div class="tm-empty"></div></div>
      <div class="tm-row tm-address"><select data-field="service" aria-label="Server" ${many ? '' : 'hidden'}>${services(serviceId)}</select>
        <input data-field="path" value="${esc(path)}" aria-label="เส้นทางหน้าเว็บ" maxlength="500">${btn('go','เปิด')}${btn('reload','โหลดใหม่')}${btn('tab','เปิดแท็บใหม่')}</div>
      <div class="tm-between tm-controls tm-foot"><small></small><div class="tm-row tm-capture"></div></div></div>`;
  }
  function snapshotKey() { return JSON.stringify([scope, serviceId, device, path]); }
  function saveFrame() {
    if (!frame) return;
    if (saved.size >= 10) saved.delete(saved.keys().next().value);
    saved.set(snapshotKey(), frame.image);
    frozen = frame.image;
  }
  function syncTools() {
    if (page !== 'preview') return;
    $('[data-team="tab"]').disabled = !local() || run()?.status !== 'running' || !run().url;
    $('.tm-capture').innerHTML = btn('save', 'เก็บภาพ', '', !frame || before || !!frame.outside) +
      btn('before', 'ก่อนแก้', before ? 'tm-on' : '', !frozen) + btn('after', 'สด', !before ? 'tm-on' : '');
    $('.tm-modes').innerHTML = btn('interact', 'ใช้งานเว็บ', !inspect ? 'tm-on' : '', before) + btn('inspect', 'จิ้มจุดให้แก้', inspect ? 'tm-on' : '', before || !!frame?.outside) +
      (frame?.popup ? btn('closeTab', 'ปิดแท็บนี้') : '');
    $('.tm-foot small').textContent = frame?.outside ? [`นอก Server: ${frame.outside}`, 'คลิกและพิมพ์มีผลกับเว็บจริง'].join(' · ') : before ? 'ภาพที่เก็บไว้ก่อนแก้' : inspect ? 'จิ้มจุดที่อยากแก้ แล้วพิมพ์บอกในแชท' : 'คลิกและพิมพ์มีผลกับเว็บจริง';
    $('.tm-frame').classList.toggle('tm-inspect', !!inspect && !before);
  }
  function drawPoint() {
    const mark = $('.tm-mark');
    mark.hidden = !point || before;
    if (mark.hidden) return;
    const { width, height, rect: [l,t,r,b] } = point;
    Object.assign(mark.style, { left: l/width*100+'%', top: t/height*100+'%', width: (r-l)/width*100+'%', height: (b-t)/height*100+'%' });
  }
  function packet(action, data = {}) {
    if (token) send({ t: 'live', token, action, ...data });
  }
  function disconnect() {
    packet('close');
    clearTimeout(deskTimer);
    clearTimeout(behindTimer);
    deskTimer = 0;
    api.deskWeb(null);
    pointer = null;
    token = lastRun = '';
    frame = point = frozen = null;
    before = inspect = false;
  }
  function connect() {
    disconnect();
    if (page !== 'preview') return;
    const s = run();
    lastRun = [s?.startedAt, s?.status, s?.port].join('/');
    $('.tm-frame').hidden = true;
    $('[data-field="service"]').innerHTML = services(serviceId);
    const empty = $('.tm-empty');
    syncTools();
    if (!local()) empty.textContent = 'Live Preview ใช้ได้บนเครื่องที่รันออฟฟิศ';
    else if (!service()) empty.innerHTML = 'เพิ่มคำสั่งรันเว็บใน Server ก่อน' + btn('servers','ตั้งค่า Server','primary');
    else if (s?.status === 'starting' || s?.status === 'stopping') empty.innerHTML = 'กำลังรอ Server…' + btn('servers', 'ดู Log');
    else if (s?.status !== 'running') empty.innerHTML = (s?.status === 'crashed' ? 'เว็บหยุดทำงาน' : 'เว็บยังไม่ได้เปิด') + btn('launch','เริ่ม Server','primary');
    else {
      empty.textContent = 'กำลังเชื่อมต่อเว็บจริง…';
      token = String(++seq);
      packet('open', { projectId: scope, serviceId, device, path });
      if (waiting || behind) flow();
    }
  }
  function live(msg) {
    if (!token || msg.token !== token || page !== 'preview') return;
    if (msg.warning) return toast(msg.warning);
    if (msg.error) {
      disconnect();
      $('.tm-frame').hidden = true;
      $('.tm-empty').innerHTML = esc(msg.error) + btn('retry','ลองอีกครั้ง');
      syncTools();
    } else if (msg.point && inspect && !before) {
      point = msg.point;
      drawPoint();
      api.pickPoint({ agentId: agent, ticketId, no: job()?.no, label: point.selector + ' · ' + point.path,
        text: 'Live Preview · ' + service()?.name + ' · ' + point.path + ' · ' + point.width + '×' + point.height + ' · (' + point.x + ', ' + point.y + ') · ' + point.selector });
    } else if (msg.image) {
      const changed = !frame || frame.path !== msg.path || frame.width !== msg.width || frame.outside !== msg.outside || frame.popup !== msg.popup;
      frame = msg;
      toDesk();
      if (changed) {
        point = null;
        before = false;
        if (frame.outside) inspect = false; else path = frame.path;
        frozen = frame.outside ? null : saved.get(snapshotKey());
        $('.tm-empty').textContent = '';
        $('.tm-frame').hidden = false;
        $('.tm-frame').style.aspectRatio = msg.width + '/' + msg.height;
        $('.tm-frame').style.setProperty('--ratio', msg.width / msg.height);
        const input = $('[data-field="path"]');
        if (document.activeElement !== input) input.value = path;
        drawPoint();
        syncTools();
      }
      if (!before) $('.tm-frame img').src = 'data:image/jpeg;base64,' + msg.image;
    }
  }
  function coords(e) {
    const r = $('.tm-frame img').getBoundingClientRect();
    return { x: Math.min(frame.width-1, Math.max(0,Math.floor((e.clientX-r.left)*frame.width/r.width))),
      y: Math.min(frame.height-1, Math.max(0,Math.floor((e.clientY-r.top)*frame.height/r.height))) };
  }
  let pointer, lastMove = 0;
  root.addEventListener('pointerdown', e => {
    if (!frame || before || !e.target.matches('.tm-frame img') || e.button !== 0) return;
    e.preventDefault();
    const pos = coords(e);
    if (inspect) return packet('inspect',pos);
    e.target.setPointerCapture(e.pointerId);
    pointer = { y: pos.y, pos, touch: e.pointerType === 'touch' };
    if (!pointer.touch) {
      $('.tm-key').focus({ preventScroll: true });
      packet('down', pos);
    }
  });
  root.addEventListener('pointermove', e => {
    if (!frame || before || inspect || !e.target.matches('.tm-frame img') || Date.now()-lastMove < 32) return;
    lastMove = Date.now();
    const pos = coords(e);
    if (pointer?.touch) {
      if (!pointer.scroll && Math.abs(pointer.y-pos.y)<6) return;
      pointer.scroll = true;
      packet('wheel', { ...pos, delta: pointer.y-pos.y });
      pointer.y = pos.y;
    } else packet('move',{ ...pos, drag: !!pointer });
  });
  function release(e) {
    if (!pointer || !frame || before || inspect) return;
    if (!pointer.scroll) {
      if (pointer.touch) { $('.tm-key').focus({ preventScroll:true }); packet('down',pointer.pos); }
      packet('up',coords(e));
    }
    pointer = null;
  }
  root.addEventListener('pointerup', release);
  root.addEventListener('pointercancel', release);
  root.addEventListener('wheel', e => {
    if (!frame || before || !e.target.matches('.tm-frame img')) return;
    e.preventDefault();
    if (point) { point = null; drawPoint(); syncTools(); }
    packet('wheel', { ...coords(e), delta:e.deltaY });
  }, { passive:false });
  root.addEventListener('keydown', e => {
    if (e.isComposing) return;
    if (e.target.matches('.tm-key') && !before && !inspect) {
      e.stopPropagation();
      if (e.key === 'Escape') { e.target.blur(); return; }
      if (['Tab','Enter','Backspace','Delete','ArrowLeft','ArrowRight','ArrowDown','ArrowUp','Home','End'].includes(e.key)) {
        e.preventDefault();
        packet('key', { key:e.key, shift:e.shiftKey });
      }
    } else if (e.key === 'Enter' && e.target.tagName === 'INPUT') {
      e.preventDefault();
      act(e.target.dataset.field === 'question' ? 'askNow' : 'go');
    }
  });
  root.addEventListener('input', e => {
    const el = e.target;
    if (el.matches('.tm-key')) {
      if (!e.isComposing && !before && !inspect && el.value) { packet('text',{ text:el.value }); el.value = ''; }
      return;
    }
    if (el.dataset.field === 'question') question = el.value;
    if (el.dataset.field === 'orderText') orders[el.dataset.i].text = el.value;
    if (el.dataset.field === 'brief') {
      brief = el.value;
      if (plan) {
        plan = null;
        const offset = el.selectionStart;
        render();
        const input = $('[data-field="brief"]');
        input.focus();
        input.setSelectionRange(offset,offset);
      }
    }
  });
  root.addEventListener('change', e => {
    const val = e.target.value;
    switch (e.target.dataset.field) {
      case 'orderWho': { const o = orders[e.target.dataset.i]; for (const x of orders) if (x.after === o.agent) x.after = val; o.agent = val; render(); break; }
      case 'service':
        if (job()?.team?.serviceId && job().team.serviceId !== val) ticketId = '';
        serviceId = val; path = '/'; render(); break;
      case 'lead': plan.lead = val; if (plan.qa === val) plan.qa = ''; plan.reason = ''; render(); break;
      case 'qa': plan.qa = val; plan.reason = ''; render(); break;
      case 'planFirst': planFirst = e.target.checked; break;
    }
  });
  function act(key, label, i) {
    if (key === 'order') {
      if (!question.trim()) { $('[data-field="question"]').focus(); return toast('พิมพ์คำสั่งก่อน'); }
      return request('orders', { text: question });
    }
    if (key === 'dispatch') return request('dispatch', { orders });
    if (key === 'dropOrders') { orders = null; return render(); }
    if (key === 'noWait') { delete orders[i].after; return render(); }
    if (key === 'lessOrder') { const [gone] = orders.splice(i, 1); for (const o of orders) if (o.after === gone.agent) o.after = gone.after; if (!orders.length) orders = null; return render(); }
    if (key === 'companion') return api.assistant().open();
    if (key === 'close') return close();
    if (['ask','assign','preview'].includes(key)) { if (key !== page) open(key); return; }
    if (key === 'review') return openReview(jobs().find(t => waitsForYou(t) || t.status === 'review')?.id);
    if (key === 'servers') return openServers();
    if (key === 'fromAsk') { brief = asked; plan = null; open('assign'); return; }
    if (key === 'askNow' || /^q\d/.test(key)) {
      const text = (key === 'askNow' ? question : label).trim();
      if (!text || asking) return;
      asked = text;
      answer = 'กำลังอ่านงานและคิว…';
      question = '';
      return request('ask',{ text });
    }
    if (key === 'suggest') {
      if (!brief.trim()) return toast('ใส่โจทย์ให้ทีมก่อน');
      return request('suggest',{ text:brief });
    }
    if (key === 'start') return request('start',{ text:brief, lead:plan.lead, qa:peerEnabled() ? plan.qa : '', planFirst });
    if (key === 'launch') return send({ t:'srv-start', projectId:scope, serviceId });
    if (key === 'retry') return connect();
    if (key === 'closeTab') return packet('closeTab');
    if (key === 'go') {
      path = $('[data-field="path"]').value.trim() || '/';
      if (!path.startsWith('/') || path.startsWith('//')) { path = '/'; return toast('ใส่เส้นทางที่เริ่มด้วย /'); }
      if (frame) {
        before = false;
        point = null;
        $('.tm-frame img').src = 'data:image/jpeg;base64,' + frame.image;
        packet('navigate', { path });
      } else connect();
    }
    // the user's own browser: the page on screen, with their own login (the preview has a profile of its own)
    if (key === 'tab') return window.open(run().url + path, '_blank', 'noopener');
    if (key === 'reload') {
      if (!frame) return connect();
      point = null;
      before = false;
      packet('refresh');
      $('.tm-frame img').src = 'data:image/jpeg;base64,' + frame.image;
    }
    if (['desktop','mobile','tablet'].includes(key)) {
      if (key === device) return;
      device = key;
      if (!frame) return render();
      before = false;
      point = null;
      frozen = null;
      for (const b of root.querySelectorAll('.tm-controls:first-child > div:first-child button')) b.classList.toggle('tm-on', b.dataset.team === key);
      packet('resize', { device });
    }
    if (key === 'interact' || key === 'inspect') { inspect = key === 'inspect'; point = null; }
    if (key === 'save') { saveFrame(); toast('เก็บภาพก่อนแก้แล้ว','ok'); }
    if ((key === 'before' || key === 'after') && frame) {
      before = key === 'before';
      $('.tm-frame img').src = 'data:image/jpeg;base64,' + (before ? frozen : frame.image);
    }
    if (page === 'preview') { drawPoint(); syncTools(); }
  }
  root.addEventListener('click', e => {
    const item = e.target.closest('[data-job]');
    if (item) {
      const tk = state.tickets.get(item.dataset.job);
      if (tk && (waitsForYou(tk) || tk.status === 'review')) openReview(tk.id);
      else if (tk?.assignee) { close(); followTask.start({ ticketId:tk.id }); }
      else openReview(tk?.id);
      return;
    }
    const b = e.target.closest('[data-team]');
    if (b) act(b.dataset.team,b.textContent,b.dataset.i);
  });
  document.addEventListener('keydown', e => {
    if (page && !host && e.key === 'Escape' && !document.querySelector('dialog[open]')) { close(); e.stopPropagation(); }
  });
  document.addEventListener('click', e => {
    if (page && !host && e.target.closest('.dock, .ws-rail') && !e.target.closest('[data-act="studio"],[data-act="live"]')) close();
  }, true);
  document.addEventListener('visibilitychange', () => {
    if (page === 'preview') flow();
  });
  function update(msg) {
    if (scope && scope !== state.config?.activeProject) return reset();
    if (!page) return;
    if (msg.t === 'snapshot') {
      if (page === 'preview' && !service()) { serviceId = bestService(); path = '/'; }
      return render();
    }
    if (page === 'ask' && ['ticket','agent','permit','permit-done','ticket-delete'].includes(msg.t)) $('.tm-digest').innerHTML = digest();
    if (page === 'preview') {
      const s = run();
      if (msg.t === 'srv' && lastRun !== [s?.startedAt,s?.status,s?.port].join('/')) connect();
      if (ticketId && !job()) ticketId = '';
    }
  }
  return { open, embed, close, reset, live, update, feedback, isOpen: () => !!page && !host,
    closePage() { if (host) close(); },
    pause(on) {
      if (waiting === on && !behind) return;
      waiting = on;
      behind = false;
      clearTimeout(behindTimer);
      flow();
    },
    // the chat closes but Live is on: the page goes on, on that person's desk
    leaveOnDesk() {
      if (!host || behind) return;
      if (!token) return close();
      behind = true;
      flow();
      behindTimer = setTimeout(close, DESK_FOR);
      if (told !== token) toast('เว็บยังอยู่บนจอของ' + agentName(agent) + ' คลิกที่จอเพื่อกลับมา');
      told = token;
    },
    onDesk: () => (behind ? agent : ''),
    clearPoint() { if (host && point) { point = null; drawPoint(); } } };
};
