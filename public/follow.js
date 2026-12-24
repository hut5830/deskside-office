/* Follow Task — the office camera and the work log share a task, never just a teammate. */
'use strict';

function followPath(state, target, previous) {
  const { tasks, tickets, permits } = state;
  const root = target.taskId && tasks.get(target.taskId);
  const ticketId = target.ticketId || root?.ticketId;
  if (ticketId ? !tickets.has(ticketId) : !root) return null;
  const family = new Set(ticketId ? [ticketId] : []);
  // Only a real parent or an approved hand-off can extend a ticket. Merely being next in line isn't enough.
  for (const id of family) {
    for (const tk of tickets.values()) {
      if (tk.parentId === id || (tk.handoff?.from === id && tk.handoff.state === 'approved')) family.add(tk.id);
    }
  }
  const ids = new Set(root ? [root.id] : []);
  const runs = [];
  for (const t of tasks.values()) { // snapshots and task events are in enqueue order
    if (family.has(t.ticketId) || ids.has(t.id) || ids.has(t.parentTaskId)) {
      ids.add(t.id);
      runs.push(t);
    }
  }
  const running = runs.filter(t => t.status === 'running');
  const queued = runs.filter(t => t.status === 'queued');
  const permit = [...permits.values()].find(p => ids.has(p.taskId));
  const current = (permit && tasks.get(permit.taskId)) || running.find(t => t.id === previous)
    || running[0] || queued[0] || runs.reduce((last, t) => !last || (t.endedAt || t.createdAt) >= (last.endedAt || last.createdAt) ? t : last, null);
  const ticket = tickets.get(current?.ticketId || ticketId);
  return { runs, current, ticket, permit, agent: state.agents.get(current?.agentId || ticket?.assignee) };
}

// Presence is tied to this run, not to another job the same agent might be doing.
function followMode(path, offline) {
  if (offline) return 'offline';
  if (path.permit) return 'permission';
  const t = path.current;
  if (t?.status === 'running' && t.id === path.agent.current) return 'working';
  return t?.status === 'queued' ? 'queued' : 'idle';
}

if (typeof module === 'object' && module.exports) module.exports = { followPath, followMode };
else window.mountFollowTask = function mountFollowTask(api) {
  const { state, Office, replay, trc, pulses, esc, ic, av, clock, agentName, actSay, ACT_TEXT, STATUS, waitsForYou,
    loadTrace, traceWhat, nxVerb, nxText, requestDir, deskFiles, deskHunk, openDiff, openReview, openTerm, openChat,
    closeChat, toggleSide, placePermits, renderPermits, toast } = api;
  const $ = s => document.querySelector(s);
  // the launcher is a button in the dock, which renderZones rebuilds: look it up each time
  const launcher = () => $('#zoneTabs .dk[data-act="follow"]');
  const stage = $('.stage'), panel = $('#followStage'), picker = $('#followPicker');
  const rail = $('#followRail'), screen = $('#followScreen'), expand = $('.ft-expand'), transfer = $('#followHandoff');
  const home = window.createFollowHome($('#followHome'), Office);
  const events = new Set(['snapshot', 'task', 'ticket', 'ticket-removed', 'agent', 'log', 'change', 'trace', 'permit', 'permit-done', 'pulse']);
  const names = { queued: 'รอคิว', running: 'กำลังทำงาน', done: 'เสร็จแล้ว', stopped: 'หยุดแล้ว', failed: 'งานล้มเหลว' };
  const modes = { plan: 'วางแผน', peer: 'ตรวจงาน', work: 'ลงมือทำ', chat: 'แชท' };
  const brief = (s, n = 120) => {
    const t = String(s || '').trim().replace(/\s+/g, ' ');
    return t.length > n ? t.slice(0, n) + '…' : t;
  };
  let target, path, timer, handTimer, offline = false, changes, loading, lastProject;
  function button(action, label, icon, cls = '') {
    return `<button type="button" data-ft="${action}" class="btn small ${cls}">${ic(icon)} ${label}</button>`;
  }
  function put(el, html) {
    if (el.ftHTML === html) return;
    el.ftHTML = html;
    const focus = el.contains(document.activeElement) && document.activeElement.dataset.ft;
    el.innerHTML = html;
    if (focus) el.querySelector('[data-ft="' + focus + '"]')?.focus({ preventScroll: true });
  }
  function available() { return !replay.on && Office.scene === 'office' && !Office.decorEdit; }
  function pick(show) {
    picker.hidden = !show;
    launcher()?.setAttribute('aria-expanded', String(show));
    if (!show) { put(picker, ''); return; }
    const list = [...state.tasks.values()].reverse().filter(t => !t.auto && state.agents.has(t.agentId));
    const rank = t => t.status === 'running' ? 0 : t.status === 'queued' ? 1 : 2;
    list.sort((x, y) => rank(x) - rank(y));
    const seen = new Set();
    const items = [];
    for (const t of list) {
      const key = t.ticketId || t.id;
      if (seen.has(key)) continue;
      seen.add(key);
      if (rank(t) === 2 && items.length >= 8) break;
      const tk = state.tickets.get(t.ticketId);
      items.push(`<button class="ft-row" type="button" data-task="${esc(t.id)}">${av(t.agentId)}
        <span><b>${esc(agentName(t.agentId))} · ${esc(rank(t) < 2 ? names[t.status] : STATUS[tk?.status] || names[t.status])}</b>
        <small>${esc(tk ? '#' + tk.no + ' ' + tk.title : brief(t.text, 70))}</small>
        </span>${ic('follow')}</button>`);
    }
    put(picker, `<header><b>Follow Task</b>${button('exit', 'ปิด', 'x', 'ghost')}</header>${items.join('') || '<p class="empty">ยังไม่มีงาน</p>'}`);
  }
  function close() {
    pick(false);
    if (!target) return;
    target = path = changes = loading = null;
    clearTimeout(handTimer);
    transfer.hidden = screen.hidden = panel.hidden = true;
    home.hide();
    stage.classList.remove('following-task');
    Office.followDesk(null);
    delete panel.dataset.permit;
    $('#ftOther').setAttribute('aria-expanded', 'false');
    renderPermits();
    for (const el of [screen, $('.ft-history'), $('.ft-head'), $('.ft-foot')]) put(el, '');
    launcher()?.focus({ preventScroll: true });
  }
  function start(key) {
    if (!available()) return toast('เปิด Follow Task ในออฟฟิศ', 'info');
    const initial = followPath(state, key);
    if (!initial?.agent) return toast('ไม่พบงาน', 'info');
    pick(false);
    if (state.chatWith) closeChat();
    if (!$('#app').classList.contains('side-hidden')) toggleSide(true);
    Office.updateWork();
    target = { ...key, ticketId: key.ticketId || state.tasks.get(key.taskId)?.ticketId, project: state.config.activeProject };
    path = changes = loading = null;
    panel.hidden = false;
    stage.classList.add('following-task');
    screen.hidden = true;
    placePermits();
    render();
    $('.ft-back').focus({ preventScroll: true });
  }
  function frame() {
    if (!target || !path) return;
    if (Office.offHours) return Office.followDesk(null);
    const below = rail.offsetWidth >= stage.clientWidth - 1;
    Office.followDesk(path.agent.id, below ? 0 : rail.offsetWidth, below ? rail.offsetHeight : 0);
  }
  new ResizeObserver(frame).observe(rail);
  function schedule() {
    if (timer || (!target && picker.hidden)) return;
    timer = setTimeout(() => {
      timer = null;
      if (target) render();
      else if (!picker.hidden) pick(true);
    }, 75);
  }
  // One outstanding request. A late result is only useful for that same run and revision.
  function loadChanges(t, a) {
    const revision = a.lastChange?.taskId === t.id ? a.lastChange.ts : t.endedAt;
    if (!(revision || t.changeStats) || loading || offline) return;
    const key = [t.id, revision, t.changeStats?.add, t.changeStats?.del].join('|');
    if (changes?.key === key) return;
    const req = loading = { key, id: t.id };
    requestDir({ t: 'diff-get', taskId: t.id }).then(res => {
      if (loading !== req) return;
      loading = null;
      if (path?.current?.id === t.id) changes = { ...req, files: deskFiles(res?.sets?.find(c => c.taskId === t.id)) };
      schedule();
    });
  }
  function groupPermits(permit) {
    const id = permit?.id || '';
    if (panel.dataset.permit !== id) {
      panel.dataset.permit = id;
      renderPermits();
    }
    const other = $('#ftOther');
    other.hidden = state.permits.size <= (id ? 1 : 0);
    if (other.hidden) other.setAttribute('aria-expanded', 'false');
    for (const card of document.querySelectorAll('#permits .permit')) {
      card.classList.toggle('ft-match', card.dataset.id === id);
    }
  }
  $('#ftOther').onclick = e => {
    const el = e.currentTarget;
    el.setAttribute('aria-expanded', String(el.getAttribute('aria-expanded') !== 'true'));
  };
  function history(runs, tk, permission, live) {
    const rows = [];
    function row(ts, who, text, note, status) {
      rows.push({ ts, html: `<li class="${status}"><i>${status === 'ok' ? ic('check') : status === 'err' ? '!' : ''}</i>
        <div><time>${ts ? clock(ts) : ''}</time><b>${esc(who)} · ${esc(brief(text, 95))}</b>${note ? `<small>${esc(brief(note, 165))}</small>` : ''}</div></li>` });
    }
    for (const t of runs.slice(-10)) {
      const who = agentName(t.agentId);
      const active = t.status === 'running';
      const steps = trc.cache.get(t.id)?.steps || [];
      row(t.startedAt || t.createdAt, who, t.status === 'queued' ? names.queued : modes[t.mode] || names.running,
        t.ticketId && t.ticketId !== target.ticketId ? state.tickets.get(t.ticketId)?.title : '', active && !steps.length ? 'now' : t.status === 'queued' ? '' : 'ok');
      for (const s of steps.slice(-24)) {
        const w = traceWhat(s);
        const outcome = s.st === 'stop' || (!active && s.st === 'run') ? names.stopped : s.st === 'err' ? 'ไม่ผ่าน' : '';
        const what = s.in?.file ? w.code.split('/').pop() : w.code;
        row(s.ts, who, nxVerb(s.tool), outcome ? outcome + ' · ' + what : what, outcome ? 'err' : s.st === 'run' ? 'now' : 'ok');
      }
      for (const e of (state.logs[t.agentId] || []).filter(e => e.taskId === t.id).slice(-28)) {
        if (e.kind === 'permit-done') row(e.ts, who, e.allow ? 'อนุญาต' : 'ไม่อนุญาต', e.tool, e.allow ? 'ok' : 'err');
        if (e.kind === 'tool' && !steps.length) row(e.ts, who, nxVerb(e.tool), e.text, '');
        if (['result','error','ask-q','plan-ready'].includes(e.kind)) row(e.ts, who, names[t.status] || e.kind, e.text, e.kind === 'error' ? 'err' : 'ok');
      }
      if (t.status === 'stopped') row(t.endedAt, who, names.stopped, '', 'err');
    }
    if (permission) row(permission.at, agentName(permission.agentId), ACT_TEXT.ask, permission.tool, 'now');
    rows.sort((a, b) => (a.ts || 0) - (b.ts || 0));
    const checklist = tk?.checklist || [];
    const steps = checklist.length ? `<details class="ft-check"><summary>เช็กลิสต์ · ${checklist.filter(c => c.done).length}/${checklist.length}</summary>
      ${checklist.map(c => `<p>${c.done ? '✓' : c.active ? '›' : '○'} ${esc(c.text)}</p>`).join('')}</details>` : '';
    const box = $('.ft-scroll'), details = $('.ft-check')?.open, sticky = box.scrollHeight - box.scrollTop - box.clientHeight < 38;
    const oldTop = box.scrollTop;
    put($('.ft-history'), `<ol>${rows.slice(-45).map(r => r.html).join('')}</ol>${steps}${live ? `<p class="ft-live">${esc(brief(live, 165))}</p>` : ''}`);
    if (details && $('.ft-check')) $('.ft-check').open = true;
    box.scrollTop = sticky && !details ? box.scrollHeight : oldTop;
  }
  function showScreen(t, a, live) {
    if (!t) screen.hidden = true;
    expand.hidden = !t;
    expand.setAttribute('aria-expanded', String(!screen.hidden));
    put(expand, ic('monitor') + (screen.hidden ? ' ขยายจอ' : ' ย่อจอ'));
    if (screen.hidden || !t) return;
    loadChanges(t, a);
    const files = changes?.id === t.id ? changes.files : [];
    const last = trc.cache.get(t.id)?.steps.at(-1);
    const desc = last && traceWhat(last);
    const output = last?.out?.slice(-1500);
    const result = t.status !== 'running' && (state.logs[t.agentId] || []).findLast(e => e.taskId === t.id && ['result','error','ask-q','plan-ready'].includes(e.kind))?.text;
    const preview = files.length ? `<div class="ft-file">${esc(files[0].rel)}　+${files[0].add} −${files[0].del}</div><div class="dk-code">${deskHunk(files[0], 12)}</div>` : '';
    const scroll = $('.ft-output')?.scrollTop || 0;
    put(screen, `<header><b>${ic('monitor')} ${esc(a.name)}</b>${button('screen', 'ย่อจอ', 'x', 'ghost')}</header>
      <div class="ft-output">${live ? `<p>${esc(brief(live, 320))}</p>` : ''}${preview}
      ${desc ? `<pre>${esc(brief(desc.code, 420))}</pre>` : ''}${output ? `<pre>${esc(output)}</pre>` : ''}
      ${result ? `<p>${esc(brief(result, 520))}</p>` : ''}</div>
      <footer><button type="button" class="btn small" data-ft="preview">Live Preview</button>${button('term', 'เปิด terminal', 'monitor')}${button('diff', 'ดูที่แก้ทั้งหมด', 'file')}</footer>`);
    $('.ft-output').scrollTop = scroll;
  }
  function render() {
    const old = path;
    path = followPath(state, target, old?.current?.id);
    if (!path?.agent || state.config.activeProject !== target.project || !available()) return close();
    const { current: t, ticket: tk, agent: a, runs, permit } = path;
    if (old && old.agent.id !== a.id) {
      put(transfer, `${av(old.agent.id)} ${esc(old.agent.name)} → ${av(a.id)} ${esc(a.name)}`);
      transfer.hidden = false;
      clearTimeout(handTimer);
      handTimer = setTimeout(() => { transfer.hidden = true; }, 1350);
    }
    frame();
    groupPermits(permit);
    if (t && !offline && !trc.cache.get(t.id)?.loaded && !trc.loading.has(t.id)) loadTrace(t.id);
    const mode = followMode(path, offline);
    const active = mode === 'working';
    if (Office.offHours) {
      home.show(a, mode);
      put($('.ft-home-label'), ic('home') + esc(a.name));
      put($('.ft-home-clock'), ic('moon') + Office.officeClock);
      const atDesk = active || mode === 'permission';
      put($('.ft-home-info'), ic(atDesk ? 'home' : 'moon') + (atDesk ? 'ทำงานจากบ้าน' : 'จอพักอยู่'));
    } else {
      home.hide();
      Office.deskStatus(offline ? 'offline' : permit ? 'permission' : active ? '' : t?.status || 'idle');
    }
    const pulse = pulses.get(a.id);
    const writing = active && pulse?.taskId === t.id && pulse.ph === 'write' && nxText(pulse.text).slice(-300);
    const live = active && !offline && !permit ? (writing || actSay(a.activityText) || ACT_TEXT[a.activity] || names.running) : '';
    const review = tk && !runs.some(r => r.status === 'running' || r.status === 'queued') && (waitsForYou(tk) || tk.status === 'review' || tk.status === 'blocked');
    const status = offline ? 'ขาดการเชื่อมต่อ' : permit ? ACT_TEXT.ask : active ? ACT_TEXT[a.activity] || names.running
      : t?.status === 'queued' ? names.queued : t?.status === 'failed' || t?.status === 'stopped' ? names[t.status]
      : tk && waitsForYou(tk) ? 'รอคุณตรวจ' : STATUS[tk?.status] || names[t?.status] || 'รอทำ';
    put($('.ft-head'), `<header>${av(a.id)}<b>${esc(a.name)}</b>${button('exit', 'ปิด', 'x', 'ghost')}</header>
      <div class="ft-status" role="status">${esc(status)}</div><h3>${esc(tk ? '#' + tk.no + ' ' + tk.title : brief(runs[0]?.text, 100))}</h3>`);
    history(runs, tk, permit, live);
    put($('.ft-foot'), `${review ? button('review', 'ตรวจงาน', 'clipboard', 'primary') : ''}
      ${t ? button('diff', 'ดูที่แก้', 'file') : ''}${button('chat', 'แชท', 'message')}${button('choose', 'เปลี่ยนงาน', 'target')}`);
    showScreen(t, a, live);
  }
  function update(msg) {
    if (!events.has(msg.t)) return;
    if (msg.t === 'snapshot') {
      const resuming = offline;
      offline = false;
      if (lastProject && lastProject !== state.config.activeProject) close();
      lastProject = state.config.activeProject;
      if (target && resuming) {
        // Only unfinished runs could have missed steps while the socket was down.
        for (const t of path.runs) {
          if (t.status !== 'running' && t.status !== 'queued') continue;
          trc.cache.delete(t.id);
          if (state.tasks.has(t.id)) loadTrace(t.id);
        }
        changes = loading = null;
      }
    }
    schedule();
  }
  $('#chatFollow').innerHTML = ic('follow') + ' Follow Task';
  function toggle() {
    if (target) return close();
    if (!available()) return toast('เปิด Follow Task ในออฟฟิศ', 'info');
    pick(picker.hidden);
  }
  $('#chatFollow').onclick = () => {
    const id = state.agents.get(state.chatWith)?.current;
    if (id) start({ taskId: id });
  };
  picker.onclick = e => {
    const b = e.target.closest('button');
    if (b?.dataset.task) start({ taskId: b.dataset.task });
    else if (b) pick(false);
  };
  panel.addEventListener('click', e => {
    const b = e.target.closest('[data-ft]');
    if (!b || !path) return;
    const { current: t, agent: a, ticket: tk } = path;
    switch (b.dataset.ft) {
      case 'exit': close(); break;
      case 'screen': screen.hidden = !screen.hidden; render(); break;
      case 'choose': close(); pick(true); break;
      case 'diff': openDiff(t.ticketId ? { ticketId: t.ticketId } : { taskId: t.id }); break;
      case 'review': openReview(tk.id); break;
      case 'preview': api.preview(tk?.id, a.id); break;
      case 'term': openTerm(a.id, t.id); break;
      case 'chat': close(); openChat(a.id, 'office'); break;
    }
  });
  document.addEventListener('pointerdown', e => {
    if (!picker.hidden && !picker.contains(e.target) && !launcher()?.contains(e.target)) pick(false);
  });
  document.addEventListener('click', e => {
    if (target && e.target.closest('.dock, .ws-rail') && !e.target.closest('[data-act="follow"]')) close();
  }, true);
  document.addEventListener('keydown', e => {
    if (target && !e.target.closest('input, textarea, [contenteditable], dialog') && /^(Arrow(Up|Down|Left|Right)|Key[WASD])$/.test(e.code)) close();
    if (e.key !== 'Escape' || document.querySelector('dialog[open]') || (!target && picker.hidden)) return;
    if (!screen.hidden) { screen.hidden = true; render(); }
    else close();
    e.stopPropagation();
  }, true);
  return { start, close, toggle, update, hoursChanged: schedule, offline() { offline = true; schedule(); } };
};

