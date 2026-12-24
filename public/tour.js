/* Practice mode: a full-screen lesson for a first-time user. The office goes dark, a gold bar says this is practice and only the
   real button being taught stays lit. The first lesson (one task from order to done) opens by itself once in a new office; the
   others are short and picked from a list. Ctrl+K "สอนใช้งาน" opens it again. Nothing is sent and no AI runs.
   Details: docs/ui.md "โหมดฝึกสอน". */
'use strict';

window.mountTour = function mountTour(api) {
  const { state, esc, av, toast, newTask, openDone } = api;
  const $ = (s, el = document) => el.querySelector(s);
  const root = $('#tour');
  const STILL = window.matchMedia('(prefers-reduced-motion: reduce)');
  const load = (k) => { try { return localStorage.getItem(k) || ''; } catch { return ''; } };
  const save = (k, v) => { try { localStorage.setItem(k, v); } catch { /* it comes back next time */ } };
  const done = new Set(load('ao.tourDone').split(',').filter(Boolean));
  const dock = (act) => [`#zoneTabs .dk[data-act="${act}"]`];

  const lead = () => [...state.agents.values()].find((a) => a.canDelegate) || [...state.agents.values()][0];
  const others = () => { const l = [...state.agents.values()].filter((a) => a !== lead()); return l.length ? l : [lead()]; };
  const go = (label, cls = '', pick = '') => `<button type="button" class="btn ${cls}" data-tour="next"${pick ? ` data-pick="${pick}"` : ''}>${label}</button>`;
  const got = () => `<div class="tu-acts">${go('เข้าใจแล้ว', 'primary')}</div>`;

  /* ---- lesson 1: one task through the four steps ---- */
  const LANES = ['สั่งงาน', 'ทีมกำลังทำ', 'รอคุณ', 'เสร็จแล้ว'];
  const lanes = (i, sub, acts) => `<ol class="tu-steps">${LANES.map((n, k) => `<li class="${k === i ? 'now' : k < i ? 'past' : ''}"${k === i ? ' aria-current="step"' : ''}><h3><i>${k + 1}</i>${n}</h3>${k < i ? '<small>ผ่านแล้ว</small>' : ''}
    ${k === i ? `<article class="tu-card" data-k="card"><b>อธิบายโปรเจกต์นี้ให้ฟัง</b><small>${sub}</small><div class="tu-acts">${acts}</div></article>` : ''}</li>`).join('')}</ol>`;
  function work() {
    const n = esc(others()[0].name);
    return [
      { h: 'เริ่มจากสั่งงาน', p: 'ใบฝึกเขียนไว้ให้แล้ว กดสั่งงานได้เลย', view: lanes(0, 'พร้อมส่งให้ทีม', go('สั่งงาน')), at: dock('new'), real: 'ของจริงกดปุ่ม <b>งานใหม่</b> ตรงนี้ หรือคลิกพนักงานแล้วพิมพ์คุยได้เลย' },
      { h: `${n} รับใบนี้ไปทำแล้ว`, p: 'ไม่ต้องเฝ้า พอเสร็จจะแจ้งคุณเอง', view: lanes(1, `${n} กำลังอ่านโค้ด`, go('ดูตอนเสร็จ')), at: dock('follow'), real: 'ของจริงกด <b>Follow Task</b> ตรงนี้ เพื่อดูพนักงานทำงานที่โต๊ะ' },
      { h: 'ขั้นนี้ที่ต้องดูทุกวัน', p: 'งานที่ทีมทำเสร็จจะมารอให้คุณตรวจ', view: lanes(2, `${n} ทำเสร็จแล้ว รอคุณตรวจ`, go('รับงาน')), at: dock('review'), real: 'ของจริงกด <b>งานรอตรวจ</b> ตรงนี้ ตัวเลขบอกว่ามีกี่งานรออยู่' },
      { h: 'ส่งงานเป็นแล้ว', p: 'ฝึกเรื่องอื่นต่อ หรือลองสั่งงานจริงดูก็ได้', view: lanes(3, 'รับงานแล้ว', go('ฝึกเรื่องอื่นต่อ') + '<button type="button" class="btn" data-tour="order">สั่งงานจริง</button>'), at: ['#phoneBtn', '.tab[data-tab="tickets"]'], real: 'ของจริงอยู่ในโทรศัพท์ตรงนี้ เปิดแล้วดูที่แท็บ <b>งาน</b>', press: 'done' },
    ];
  }

  /* ---- lesson 2: the board. Three cards, three columns ---- */
  const CARDS = { a: 'แก้ปุ่มบันทึกกดไม่ติด', b: 'เพิ่มตัวกรองวันที่ในรายงาน', c: 'ปรับข้อความแจ้งเตือน' };
  function board() {
    const [x, y] = others(), two = !!y, inBoard = 'ของจริงอยู่ใน <b>กล่องงานเข้า</b> แท็บ <b>บอร์ด</b>';
    const col = (a, list, extra = '', hot = '') => `<section class="tu-col${a ? '' : ' in'}"${extra ? ' data-drop' : ''}><h3>${a ? av(a.id) : ''}<span>${a ? esc(a.name) : 'เข้าใหม่'}</span></h3>
      ${list.map((k) => `<div class="tu-job${k === hot ? ' hot' : ''}" data-k="${k}"${k === hot ? ' draggable="true"' : ''}>${CARDS[k]}</div>`).join('')}${extra}</section>`;
    const view = (l, act, extra, hot) => `<div class="tu-board">${col(null, l[0])}${col(x, l[1], '', hot)}${two ? col(y, l[2], extra) : ''}</div>${act ? `<div class="tu-acts">${act}</div>` : ''}`;
    const ai = two ? [[], ['a', 'c'], ['b']] : [[], ['a', 'b', 'c'], []], end = two ? [[], ['a'], ['b', 'c']] : ai;
    return [
      { h: 'บอร์ดอยู่ในปุ่มงานใหม่', p: 'งานบนบอร์ดดึงมาจากเว็บงานที่คุณเชื่อมไว้', view: `<div class="tu-two"><div class="tu-off"><b>เขียนงานเอง</b><small>พิมพ์ชื่องานแล้วเลือกคนทำ</small></div><button type="button" class="tu-on" data-tour="next"><b>ดึงจากเว็บงาน</b><small>กดเพื่อเปิดบอร์ด</small></button></div>`, at: dock('new'), real: 'ของจริงกด <b>งานใหม่</b> ตรงนี้ แล้วเลือกดึงจากเว็บงาน' },
      { h: 'งานที่ดึงมารออยู่ช่องเข้าใหม่', p: 'ให้ AI ช่วยดูว่าใครเหมาะกับงานไหน', view: view([['a', 'b', 'c'], [], []], go('AI จัดงานลงบอร์ด', 'primary')), real: inBoard },
      ...(two ? [{ h: 'ไม่ถูกใจ ย้ายคนได้', p: `ลากใบที่มีกรอบไปช่องของ${esc(y.name)} หรือกดวางที่นี่`, view: view(ai, '', go('วางที่นี่'), 'c'), real: inBoard }] : []),
      { h: 'การ์ดยังไม่ใช่งานจริง', p: 'ทีมจะได้งานก็ต่อเมื่อคุณกดปุ่มนี้', view: view(end, go('สร้างงานตามบอร์ด', 'primary')), real: inBoard },
    ];
  }

  /* ---- lesson 3: talk to someone ---- */
  function chat() {
    const a = others()[0], n = esc(a.name), ask = 'โปรเจกต์นี้ทำอะไรได้บ้าง';
    const box = (body) => `<div class="tu-box tu-chat">${body}</div>`;
    return [
      { h: `คลิกที่ตัว${n}`, p: 'ถามอะไรก็ได้ หรือสั่งงานเล็กๆ ได้เลย', view: `<button type="button" class="tu-who" data-tour="next">${av(a.id)}<b>${n}</b></button>`, real: 'ของจริงคลิกพนักงานในออฟฟิศ หรือเดินไปใกล้แล้วกด <b>E</b>' },
      { h: 'พิมพ์แล้วกดส่ง', p: 'วางภาพหน้าจอด้วย Ctrl+V ได้ด้วย', view: box(`<div class="tu-type"><span>${ask}</span>${go('ส่ง', 'primary')}</div>`), real: 'ช่องพิมพ์อยู่ล่างสุดของแชท' },
      { h: 'คำตอบมาในแชทเดียวกัน', p: 'งานใหญ่ที่ต้องตรวจ ใช้ปุ่มงานใหม่จะตามง่ายกว่า', view: box(`<p class="me">${ask}</p><p class="you">${av(a.id)}<span>เป็นร้านค้าออนไลน์ มีหน้าสินค้า ตะกร้า และรายงานยอดขาย</span></p>`) + got(), real: '' },
    ];
  }

  /* ---- lesson 4: a permission request ---- */
  function permit(pick) {
    const a = others()[0], n = esc(a.name), WHAT = { allow: ['อนุญาต', 'รันครั้งนี้ครั้งเดียว'], always: ['อนุญาตตลอด', 'ครั้งหน้าคำสั่งแบบนี้ไม่ถามอีก'], deny: ['ไม่อนุญาต', 'ไม่รัน และบอกเหตุผลให้ทำทางอื่นได้'] };
    const where = 'ของจริงเด้งขึ้นมาเองบนหน้าออฟฟิศ ไม่ตอบใน 15 นาที ถือว่าไม่อนุญาต';
    return [
      { h: 'พนักงานขอรันคำสั่ง', p: 'อ่านคำสั่งก่อน แล้วลองกดปุ่มไหนก็ได้', view: `<div class="tu-box tu-ask">${av(a.id)}<div><b>${n} ขอรันคำสั่ง</b><code>npm install dayjs</code><div class="tu-acts">${go('อนุญาต', 'primary', 'allow')}${go('อนุญาตตลอด', '', 'always')}${go('ไม่อนุญาต', '', 'deny')}</div></div></div>`, real: where },
      { h: 'ปุ่มที่คุณกดมีผลแบบนี้', p: 'ช่องที่มีกรอบคือปุ่มที่กด อีกสองปุ่มให้ผลต่างกัน', view: `<dl class="tu-box tu-list">${Object.entries(WHAT).map(([k, [b, t]]) => `<div class="${k === (pick || 'allow') ? 'on' : ''}"><dt>${b}</dt><dd>${t}</dd></div>`).join('')}</dl>${got()}`, real: where },
    ];
  }

  /* ---- lesson 5: what was changed ---- */
  function review(pick) {
    const n = esc(others()[0].name), back = pick === 'back';
    return [
      { h: 'ดูก่อนว่าแก้อะไรไป', p: 'แดงคือของเดิม เขียวคือของใหม่', view: `<div class="tu-box tu-diff"><b>cart.js</b><pre><del>- total = price * qty</del><ins>+ total = price * qty - discount</ins></pre></div><div class="tu-acts">${go('ส่งกลับไปแก้', '', 'back')}${go('อนุมัติ งานเสร็จ', 'primary', 'ok')}</div>`, at: dock('review'), real: 'ของจริงเปิดจาก <b>งานรอตรวจ</b> ตรงนี้' },
      { h: back ? `${n} รับไปแก้ต่อ` : 'งานนี้จบแล้ว', p: back ? 'ของจริงพิมพ์บอกด้วยว่าอยากให้แก้อะไร แล้วงานจะกลับมาให้ตรวจอีกรอบ' : 'เปลี่ยนใจทีหลังยังย้อนได้', view: `<div class="tu-box tu-list"><div class="on"><b>ย้อนการแก้ชุดนี้</b><span>ปุ่มในหน้า diff คืนไฟล์เป็นแบบก่อนงานนี้ ถ้าไฟล์ถูกแก้ต่อไปแล้ว ระบบจะไม่แตะให้</span></div></div>${got()}`, at: dock('review'), real: 'ของจริงเปิดจาก <b>งานรอตรวจ</b> ตรงนี้' },
    ];
  }

  /* ---- lesson 6: a walk along the other buttons ---- */
  const around = () => [
    [['#cmdBtn'], 'ค้นหา', 'หาคน งาน หรือคำสั่งอะไรก็ได้ นึกไม่ออกว่าปุ่มอยู่ไหน กด Ctrl+K แล้วพิมพ์ชื่อได้เลย'],
    [['#projectBtn'], 'โปรเจกต์', 'เพิ่มหรือสลับโปรเจกต์ที่นี่ ระวัง สลับแล้วงานที่ทีมทำอยู่จะหยุด'],
    [['.hud-meter', '#hudStats'], 'สถานะทีม', 'โควตา AI ที่เหลือ คนที่กำลังทำงาน และงานค้าง กดดูรายละเอียดได้'],
    [dock('meet'), 'เรียกประชุม', 'เลือกคนกับเรื่องที่จะคุย ทีมคุยกันแล้วสรุปเป็นงานมาให้'],
    [dock('log'), 'Log work', 'ทีมลงบันทึกให้เองว่าวันไหนทำอะไร ย้อนดูได้ทุกวัน'],
    [['#settingsBtn', '#tbMore'], 'ตั้งค่า', 'เลือกโมเดล สิทธิ์ของทีม และเปิดใช้บนมือถือ'],
  ].map(([at, h, p], i, l) => ({ h, p, at, real: '', view: `<div class="tu-acts">${go(i < l.length - 1 ? 'ต่อไป' : 'จบแล้ว', 'primary')}</div>` }));

  const LESSONS = [
    { id: 'work', name: 'ส่งงานหนึ่งใบ', say: 'สั่ง รอ ตรวจ รับ', steps: work },
    { id: 'board', name: 'ดูบอร์ดงาน', say: 'จัดงานให้ทีมทีเดียวหลายใบ', steps: board },
    { id: 'chat', name: 'คุยกับพนักงาน', say: 'ถามหรือสั่งงานเล็กในแชท', steps: chat },
    { id: 'permit', name: 'ตอบคำขออนุญาต', say: 'เมื่อทีมขอรันคำสั่ง', steps: permit },
    { id: 'review', name: 'ตรวจสิ่งที่แก้', say: 'อ่าน diff ส่งกลับ หรือย้อนได้', steps: review },
    { id: 'around', name: 'ปุ่มอื่นที่ควรรู้จัก', say: '6 ปุ่มที่ใช้บ่อย', steps: around, walk: true },
  ];

  root.innerHTML = `<div class="tu-spot" hidden><button type="button" data-tour="real"></button></div>
    <header class="tu-bar"><b class="tu-mode">โหมดฝึกสอน</b><span class="tu-safe">ไม่ใช่งานจริง ไม่ใช้ AI</span><span class="tu-count" aria-live="polite"></span><button type="button" class="tu-all" data-tour="menu">เรื่องทั้งหมด</button><button type="button" class="btn" data-tour="end">ออกจากโหมดฝึก</button></header>
    <div class="tu-main"></div>
    <p class="tu-real" hidden></p>`;
  const main = $('.tu-main', root), spot = $('.tu-spot', root), real = $('.tu-real', root), count = $('.tu-count', root);
  let page = 'open', lesson = null, step = 0, pick = '', timer, flights = [], after, learned;   // page: open | menu | step

  function start() {
    if (root.open) return;
    if (!state.agents.size) return toast('เพิ่มพนักงานก่อน แล้วค่อยเริ่มสอนใช้งาน', 'info');
    clearTimeout(timer);
    after = null; learned = false;
    page = load('ao.tour') ? 'menu' : 'open';
    document.activeElement?.blur?.();
    root.showModal();
    draw();
  }
  function end(then) { after = then || null; root.close(); }
  root.addEventListener('close', () => {
    land();
    save('ao.tour', '1');
    if (after) after();
    else if (!learned) toast('ออกจากโหมดฝึกแล้ว ดูซ้ำได้จากช่องค้นหา พิมพ์คำว่า สอนใช้งาน', 'info');
  });
  function learn(id) { lesson = LESSONS.find((l) => l.id === id); page = 'step'; step = 0; pick = ''; draw(); }
  function finished() { done.add(lesson.id); learned = true; save('ao.tourDone', [...done].join(',')); }
  function next() {
    if (page === 'open') return learn('work');
    const n = lesson.steps(pick).length;
    if (step === n - 1) { finished(); page = 'menu'; return draw(); }
    step++;
    if (lesson.id === 'work' && step === n - 1) finished();   // both ways out of its last step count
    draw();
  }

  // a card with the same data-k on the next step travels there from where it was
  const land = () => { for (const f of flights) f.finish(); flights = []; };
  const spots = () => new Map([...main.querySelectorAll('[data-k]')].map((e) => [e.dataset.k, e.getBoundingClientRect()]));
  function draw() {
    land();
    const was = spots(), s = page === 'step' ? lesson.steps(pick)[step] : null;
    root.classList.toggle('walk', !!s && !!lesson.walk);
    count.textContent = s ? `ขั้น ${step + 1} จาก ${lesson.steps(pick).length}` : '';
    $('.tu-all', root).hidden = !s;
    if (page === 'open') {
      main.innerHTML = `<section class="tu-open">${av(lead().id)}<h2>มาลองส่งงานหนึ่งใบกัน</h2><p>ฝึก 4 ขั้น ตั้งแต่สั่งงานจนรับงาน ใช้เวลาราว 1 นาที</p><p>ใบนี้เป็นของจำลอง ไม่มีงานจริงถูกสร้าง</p>
        <ol>${LANES.map((n, i) => `<li><i>${i + 1}</i>${n}</li>`).join('')}</ol>${go('เริ่มฝึก', 'primary')}</section>`;
    } else if (page === 'menu') {
      const left = LESSONS.filter((l) => !done.has(l.id)), first = left[0];
      main.innerHTML = `<section class="tu-menu"><h2>${left.length ? 'อยากฝึกเรื่องไหน' : 'ฝึกครบทุกเรื่องแล้ว'}</h2><p>${left.length ? 'เรื่องละไม่ถึงนาที เลือกเฉพาะที่อยากรู้ก็ได้' : 'กดเรื่องไหนก็ได้เพื่อทวนอีกรอบ'}</p>
        <div class="tu-grid">${LESSONS.map((l) => `<button type="button" data-lesson="${l.id}" class="${l === first ? 'first' : ''}"><b>${l.name}</b><small>${l.say}</small>${done.has(l.id) ? '<em>ผ่านแล้ว</em>' : ''}</button>`).join('')}</div></section>`;
    } else {
      main.innerHTML = `<div class="tu-coach">${av(lead().id)}<div><h2>${s.h}</h2><p>${s.p}</p></div></div>${s.view}${s.at || !s.real ? '' : `<p class="tu-note">${s.real}</p>`}`;
      $('button', spot).setAttribute('aria-label', s.h);
    }
    real.innerHTML = s && s.at ? s.real : '';
    main.scrollTop = 0;
    place(true);
    requestAnimationFrame(() => place());   // i18n.js swaps the words after this runs: other languages take more lines
    ($('.first', main) || $('.primary', main) || $('[data-tour="next"]', main) || $('button', main))?.focus({ preventScroll: true });
    if (STILL.matches) return;
    for (const [k, to] of spots()) {
      const from = was.get(k), el = $(`[data-k="${k}"]`, main);
      if (!from || Math.hypot(from.left - to.left, from.top - to.top) < 8) continue;
      el.classList.add('fly');
      const f = el.animate([{ transform: `translate(${from.left - to.left}px, ${from.top - to.top}px)` }, { transform: 'none' }], { duration: 650, easing: 'cubic-bezier(.45,.05,.2,1)' });
      const down = () => el.classList.remove('fly');
      f.finished.then(down, down);
      flights.push(f);
    }
  }
  // the hole in the dark over the real button, the words next to it, and the coach's pointer
  function place(scroll) {
    if (!root.open) return;
    const s = page === 'step' ? lesson.steps(pick)[step] : null, now = $('.tu-steps .now', root), coach = $('.tu-coach', root);
    if (now) {
      const box = main.getBoundingClientRect(), l = now.getBoundingClientRect(), w = coach.offsetWidth, mid = l.left + l.width / 2 - box.left, x = Math.max(0, Math.min(box.width - w, mid - w / 2));
      coach.style.marginLeft = x + 'px';
      coach.style.setProperty('--nib', Math.max(26, Math.min(w - 26, mid - x)) + 'px');
    }
    const el = s && s.at ? s.at.map((q) => $(q)).find((e) => e && e.offsetWidth) : null;
    if (el && scroll === true) el.scrollIntoView({ block: 'nearest', inline: 'center', behavior: 'instant' });
    const r = el && el.getBoundingClientRect();
    spot.hidden = !r;
    real.hidden = !real.innerHTML;
    root.classList.toggle('lit', !!r);
    if (!r) { real.style.left = real.style.top = ''; return; }
    const pad = Math.min(7, r.left - 2, r.top - 2, innerWidth - r.right - 2, innerHeight - r.bottom - 2);
    Object.assign(spot.style, { left: r.left - pad + 'px', top: r.top - pad + 'px', width: r.width + pad * 2 + 'px', height: r.height + pad * 2 + 'px' });
    if (real.hidden) return;
    real.style.left = '0px';
    const w = real.offsetWidth, mid = r.left + r.width / 2, x = Math.max(12, Math.min(innerWidth - w - 12, mid - w / 2));
    real.style.left = x + 'px';
    real.style.top = r.top - 22 - real.offsetHeight + 'px';
    real.style.setProperty('--nib', mid - x + 'px');
  }

  root.addEventListener('click', (e) => {
    const b = e.target.closest('[data-tour], [data-lesson]');
    if (!b) return;
    if (b.dataset.lesson) return learn(b.dataset.lesson);
    const what = b.dataset.tour;
    if (what === 'next') { if (b.dataset.pick) pick = b.dataset.pick; next(); }
    else if (what === 'menu') { page = 'menu'; draw(); }
    else if (what === 'order') end(newTask);
    else if (what === 'end') end();
    else if (what === 'real') { if (lesson.steps(pick)[step].press === 'done') end(openDone); else next(); }   // pressing the lit button is the same step
  });
  // the board lesson: the card can really be dragged
  root.addEventListener('dragstart', (e) => { if (e.target.dataset?.k) e.dataTransfer.setData('text/plain', e.target.dataset.k); });
  root.addEventListener('dragover', (e) => { const c = e.target.closest('[data-drop]'); $('[data-drop]', root)?.classList.toggle('over', !!c); if (c) e.preventDefault(); });
  root.addEventListener('drop', (e) => { if (e.target.closest('[data-drop]')) { e.preventDefault(); next(); } });
  // the Dock scrolls and changes size a moment after the window does
  let settle;
  addEventListener('resize', () => { place(true); clearTimeout(settle); settle = setTimeout(() => place(true), 400); });
  $('#zoneTabs').addEventListener('scroll', () => place(), { passive: true, capture: true });   // on a phone each half scrolls

  // a new office: nobody ordered anything yet, the AI is chosen and no window is open
  function offer() {
    clearTimeout(timer);
    if (load('ao.tour') || root.open || !state.config) return;
    if (state.tickets.size || [...state.tasks.values()].some((t) => t.from === 'user')) return;
    if (document.body.classList.contains('booting') || $('dialog[open]') || !state.config.ai || !state.agents.size) { timer = setTimeout(offer, 1500); return; }
    start();
  }
  return { start, offer };
};
