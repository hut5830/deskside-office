/* Deskside Office — UI */
(function () {
  'use strict';

  /* Windows Hello / passkeys need a site name, and browsers refuse an IP address: the app moves from 127.0.0.1 to localhost
     (same server). Settings kept in this browser (ao.*) come along once, in the address, and the old #route is kept. */
  if (location.hostname === '127.0.0.1') {
    const keep = {};
    try { for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); if (k && k.startsWith('ao.')) keep[k] = localStorage.getItem(k); } } catch { /* storage blocked */ }
    location.replace(`${location.protocol}//localhost:${location.port}${location.pathname}${location.search}#aomig=${encodeURIComponent(JSON.stringify({ s: keep, h: location.hash }))}`);
    return;
  }
  if (location.hash.startsWith('#aomig=')) {
    let back = '';
    try {
      const o = JSON.parse(decodeURIComponent(location.hash.slice(7)));
      for (const [k, v] of Object.entries(o.s || {})) if (localStorage.getItem(k) === null) localStorage.setItem(k, v);
      back = o.h || '';
    } catch { /* nothing to bring over */ }
    history.replaceState(null, '', location.pathname + location.search + back);
  }

  const $ = (s, root = document) => root.querySelector(s);
  const $$ = (s, root = document) => [...root.querySelectorAll(s)];
  const Office = window.Office;

  const state = {
    config: null, env: null,
    agents: new Map(), logs: {}, tasks: new Map(), tickets: new Map(), meetings: new Map(), feed: [],
    selected: null, chatWith: null, tab: 'team', ticketView: null, meetingView: null, zone: null,
    ticketFilter: 'all', feedSeen: Number(sessionStorage.getItem('feedSeen') || 0), openSteps: new Set(),
    calendar: { events: [], configured: false }, reminded: new Set(), usage: [], ci: null, limits: null, permits: new Map(),
    ws: null, retry: 0, editing: null, editingProject: null, pending: new Map(), reqSeq: 0,
  };

  const ACT_TEXT = { type: 'กำลังเขียนโค้ด', read: 'กำลังอ่านไฟล์', run: 'กำลังรันคำสั่ง', think: 'กำลังคิด', delegate: 'กำลังแบ่งงาน', plan: 'กำลังวางแผน', talk: 'กำลังพูดในที่ประชุม', ask: 'รอคุณอนุญาต' };
  const STATUS = { todo: 'รอทำ', doing: 'กำลังทำ', review: 'รอตรวจ', done: 'เสร็จ', blocked: 'ติดปัญหา' };
  const STATUS_ORDER = ['doing', 'blocked', 'review', 'todo', 'done'];
  const PRIORITY = { high: 'ด่วน', normal: 'ปกติ', low: 'ไม่รีบ' };
  const HAIR = {
    short: 'สั้น', crew: 'รองทรง', buzz: 'เกรียน', twoblock: 'ทูบล็อก', quiff: 'เสยหน้า', slick: 'หวีเสย', side: 'ปัดข้าง',
    fringe: 'หน้าม้าสั้น', pixie: 'พิกซี่', messy: 'ยุ่งๆ', spiky: 'ตั้ง', curly: 'หยิก', bald: 'โล้น',
    bob: 'บ็อบ', long: 'ยาว', ponytail: 'หางม้า', bun: 'มวย',
  };
  const OUTFIT = { '': 'อัตโนมัติ', tee: 'เสื้อยืด', hoodie: 'ฮู้ด', shirt: 'เชิ้ต', plaid: 'เชิ้ตลายสก็อต', blazer: 'สูทผูกไท', sweater: 'สเวตเตอร์' };
  const ACC = { none: 'ไม่มี', headphones: 'หูฟัง', earbuds: 'หูฟังไร้สาย', cap: 'หมวกแก๊ป', beanie: 'หมวกไหมพรม', beret: 'หมวกเบเร่ต์', fedora: 'หมวกปีก', bandana: 'ผ้าโพกหัว', headband: 'ที่คาดผม', hairclip: 'กิ๊บติดผม' };
  const EYEWEAR = { none: 'ไม่มี', glasses: 'แว่นกรอบเหลี่ยม', round: 'แว่นกลม', half: 'แว่นครึ่งกรอบ', sunglasses: 'แว่นกันแดด' };
  const FACIAL = { none: 'ไม่มี', stubble: 'หนวดเคราเขียวๆ', mustache: 'หนวด', goatee: 'เคราแพะ', beard: 'เคราเต็ม' };
  const NECK = { none: 'ไม่มี', tie: 'เนคไท', bowtie: 'หูกระต่าย', lanyard: 'สายคล้องบัตร', scarf: 'ผ้าพันคอ', necklace: 'สร้อยคอ' };
  const EXTRA = { none: 'ไม่มี', watch: 'นาฬิกา', earrings: 'ต่างหู', freckles: 'กระ', backpack: 'เป้', bag: 'กระเป๋าสะพาย' };
  // the look fields beyond the colours, with their choices; older looks kept glasses in "acc"
  const ANIMAL_KIND = { none: 'คน', cat: 'แมว', bear: 'หมี', bunny: 'กระต่าย', fox: 'จิ้งจอก', dog: 'หมาชิบะ', panda: 'แพนด้า' };
  const LOOK_SLOTS = { animal: ANIMAL_KIND, hairStyle: HAIR, outfit: OUTFIT, acc: ACC, eyewear: EYEWEAR, facial: FACIAL, neck: NECK, extra: EXTRA };
  // picking an animal: the skin colour becomes its fur (its usual colour to start with), and the label says so
  function animalPicked(sel, skinInput) {
    const k = sel.value, lab = skinInput.closest('label').querySelector('[data-skin-label]');
    if (lab) lab.textContent = k !== 'none' ? 'สีขน' : 'ผิว';
    if (k !== 'none' && sel.dataset.was !== k) skinInput.value = Office.animalFur[k];
    sel.dataset.was = k;
  }
  const slotValue = (look, k) => (k === 'acc' && look.acc === 'glasses' ? 'none' : k === 'eyewear' && !look.eyewear && look.acc === 'glasses' ? 'glasses' : look[k] || (k === 'outfit' ? '' : k === 'hairStyle' ? 'short' : 'none'));

  /* ---- one line-icon set for the whole UI (2 ธ.ค. 2026, unslop: emoji as icons read as "AI made this") ----
     lucide-style, 24 grid, stroke 1.5, colour = the text around it. ic('check') → inline <svg class="ic">.
     Emoji stay only where they are content: what people say in the office, games, the festive decor. */
  const IC = {
    check: '<path d="M20 6 9 17l-5-5"/>',
    x: '<path d="M18 6 6 18M6 6l12 12"/>',
    alert: '<path d="M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z"/><path d="M12 9v4M12 17h.01"/>',
    hand: '<path d="M18 11V6a2 2 0 0 0-4 0v5M14 10V4a2 2 0 0 0-4 0v6M10 10.5V6a2 2 0 0 0-4 0v8"/><path d="M18 8a2 2 0 1 1 4 0v6a8 8 0 0 1-8 8h-2c-2.8 0-4.5-.9-6-2.3l-3.6-3.6a2 2 0 0 1 2.8-2.8L7 15"/>',
    clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
    clipboard: '<rect x="8" y="2.5" width="8" height="4" rx="1"/><path d="M16 4.5h2a2 2 0 0 1 2 2v13a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2v-13a2 2 0 0 1 2-2h2"/>',
    link: '<path d="M10 13a5 5 0 0 0 7.5.5l3-3a5 5 0 0 0-7-7l-1.7 1.7"/><path d="M14 11a5 5 0 0 0-7.5-.5l-3 3a5 5 0 0 0 7 7l1.7-1.7"/>',
    split: '<path d="M16 3h5v5M8 3H3v5M12 22v-8.3a4 4 0 0 0-1.2-2.9L3 3M15 9l6-6"/>',
    help: '<circle cx="12" cy="12" r="9"/><path d="M9.1 9a3 3 0 0 1 5.8 1c0 2-3 3-3 3M12 17h.01"/>',
    pencil: '<path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z"/>',
    inbox: '<path d="M22 12h-6l-2 3h-4l-2-3H2"/><path d="M5.5 5.1 2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.5-6.9A2 2 0 0 0 16.8 4H7.2a2 2 0 0 0-1.7 1.1z"/>',
    search: '<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>',
    terminal: '<rect x="2.5" y="4" width="19" height="16" rx="2"/><path d="m6.5 9 3 3-3 3M12.5 15h5"/>',
    book: '<path d="M2 4h6a4 4 0 0 1 4 4v13a3 3 0 0 0-3-3H2zM22 4h-6a4 4 0 0 0-4 4v13a3 3 0 0 1 3-3h7z"/>',
    play: '<path d="M7 4.5v15l12-7.5z"/>',
    thought: '<path d="M7.9 20A9 9 0 1 0 4 16.1L2 22z"/>',
    list: '<path d="M9 6h11M9 12h11M9 18h11M4.5 6h.01M4.5 12h.01M4.5 18h.01"/>',
    send: '<path d="m22 2-7 20-4-9-9-4z"/><path d="M22 2 11 13"/>',
    message: '<path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/>',
    sliders: '<path d="M20 7h-9M14 17H5"/><circle cx="17" cy="17" r="3"/><circle cx="7" cy="7" r="3"/>',
    file: '<path d="M14 2.5H6a2 2 0 0 0-2 2v15a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-11z"/><path d="M14 2.5v6h6"/>',
    folder: '<path d="M20 20a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.9a2 2 0 0 1-1.7-.9l-.8-1.2A2 2 0 0 0 7.9 3H4a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2z"/>',
    phone: '<path d="M22 16.9v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3.1 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.1 4.2 2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7c.1.9.4 1.8.7 2.7a2 2 0 0 1-.5 2.1L8 9.8a16 16 0 0 0 6 6l1.3-1.3a2 2 0 0 1 2.1-.4c.9.3 1.8.6 2.7.7a2 2 0 0 1 1.7 2z"/>',
    clip: '<path d="m21.4 11-9.2 9.2a6 6 0 0 1-8.5-8.5l8.6-8.6a4 4 0 1 1 5.7 5.7l-8.6 8.6a2 2 0 0 1-2.8-2.8l8.5-8.5"/>',
    camera: '<path d="M14.5 4h-5L7 7H4a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V9a2 2 0 0 0-2-2h-3z"/><circle cx="12" cy="13" r="3"/>',
    users: '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.9M16 3.1a4 4 0 0 1 0 7.8"/>',
    building: '<rect x="4" y="2.5" width="16" height="19" rx="2"/><path d="M9 21.5v-4h6v4M8.5 6.5h.01M12 6.5h.01M15.5 6.5h.01M8.5 10.5h.01M12 10.5h.01M15.5 10.5h.01M8.5 14.5h.01M12 14.5h.01M15.5 14.5h.01"/>',
    home: '<path d="m3 9.5 9-7 9 7V20a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/><path d="M9 22V12h6v10"/>',
    globe: '<circle cx="12" cy="12" r="9.5"/><path d="M2.5 12h19M12 2.5a14.5 14.5 0 0 1 0 19 14.5 14.5 0 0 1 0-19z"/>',
    code: '<path d="m16 18 6-6-6-6M8 6l-6 6 6 6"/>',
    plug: '<path d="M12 22v-5M9 8V2.5M15 8V2.5M18 8v5a4 4 0 0 1-4 4h-4a4 4 0 0 1-4-4V8z"/>',
    sofa: '<path d="M20 9V6.5a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2V9"/><path d="M2 11v5a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-5a2 2 0 0 0-4 0v2H6v-2a2 2 0 0 0-4 0zM4 18v2M20 18v2"/>',
    bot: '<path d="M12 8V4H8"/><rect x="4" y="8" width="16" height="12" rx="2"/><path d="M2 14h2M20 14h2M15 13v2M9 13v2"/>',
    user: '<circle cx="12" cy="8" r="4"/><path d="M20 21a8 8 0 0 0-16 0"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    calendar: '<rect x="3" y="4.5" width="18" height="17" rx="2"/><path d="M16 2.5v4M8 2.5v4M3 10h18"/>',
    sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M6.3 17.7l-1.4 1.4M19.1 4.9l-1.4 1.4"/>',
    sunset: '<path d="M12 10V2.5M4.9 10.9l1.4 1.4M2 18h2M20 18h2M19.1 10.9l-1.4 1.4M22 22H2M16 6l-4 4-4-4M16 18a4 4 0 0 0-8 0"/>',
    moon: '<path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9z"/>',
    flame: '<path d="M8.5 14.5A2.5 2.5 0 0 0 11 12c0-1.4-.5-2-1-3-1.1-2.1-.2-4 2-6 .5 2.5 2 4.9 4 6.5 2 1.6 3 3.5 3 5.5a7 7 0 1 1-14 0c0-1.2.4-2.3 1-3a2.5 2.5 0 0 0 2.5 2.5z"/>',
    ban: '<circle cx="12" cy="12" r="9"/><path d="m5.6 5.6 12.8 12.8"/>',
    flask: '<path d="M9 3h6M10 3v7.4L4.4 19a2 2 0 0 0 1.7 3h11.8a2 2 0 0 0 1.7-3L14 10.4V3"/>',
    refresh: '<path d="M3 12a9 9 0 0 1 15.7-6L21 8M21 3v5h-5M21 12a9 9 0 0 1-15.7 6L3 16M8 16H3v5"/>',
    pin: '<path d="M12 17v5M9 10.8a2 2 0 0 1-1.1 1.8l-1.8.9A2 2 0 0 0 5 15.2v.8a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-.8a2 2 0 0 0-1.1-1.8l-1.8-.9A2 2 0 0 1 15 10.8V7a1 1 0 0 1 1-1 2 2 0 0 0 0-4H8a2 2 0 0 0 0 4 1 1 0 0 1 1 1z"/>',
    coins: '<circle cx="8" cy="8" r="6"/><path d="M18.1 10.4A6 6 0 1 1 10.3 18M7 6h1v4M16.7 13.9l.7.7-2.8 2.8"/>',
    bell: '<path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9M10.3 21a2 2 0 0 0 3.4 0"/>',
    lock: '<rect x="4" y="11" width="16" height="10.5" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/>',
    shield: '<path d="M20 13c0 5-3.5 7.5-7.7 9a1 1 0 0 1-.6 0C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.2-2.7a1.2 1.2 0 0 1 1.6 0C14.5 3.8 17 5 19 5a1 1 0 0 1 1 1z"/>',
    mail: '<rect x="2.5" y="4.5" width="19" height="15" rx="2"/><path d="m22 7-8.97 5.7a1.9 1.9 0 0 1-2.06 0L2 7"/>',
    smartphone: '<rect x="6" y="2" width="12" height="20" rx="2"/><path d="M12 18h.01"/>',
    monitor: '<rect x="2" y="3" width="20" height="14" rx="2"/><path d="M8 21h8M12 17v4"/>',
    mic: '<rect x="9" y="2.5" width="6" height="12" rx="3"/><path d="M19 10.5v1a7 7 0 0 1-14 0v-1M12 18.5V22"/>',
    chip: '<rect x="4" y="4" width="16" height="16" rx="2"/><rect x="9" y="9" width="6" height="6" rx="1"/><path d="M15 2v2M15 20v2M2 15h2M2 9h2M20 15h2M20 9h2M9 2v2M9 20v2"/>',
    workflow: '<rect x="3" y="3" width="8" height="8" rx="2"/><path d="M7 11v4a2 2 0 0 0 2 2h4"/><rect x="13" y="13" width="8" height="8" rx="2"/>',
    timer: '<circle cx="12" cy="13" r="8"/><path d="M12 9v4l2 2M5 3 2 6M22 6l-3-3"/>',
    download: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M7 10l5 5 5-5M12 15V3"/>',
    layers: '<path d="M12 2 2 7l10 5 10-5zM2 17l10 5 10-5M2 12l10 5 10-5"/>',
    scissors: '<circle cx="6" cy="6" r="3"/><circle cx="6" cy="18" r="3"/><path d="M20 4 8.1 15.9M14.5 14.5 20 20M8.1 8.1 12 12"/>',
    eye: '<path d="M2 12s3-7 10-7 10 7 10 7-3 7-10 7-10-7-10-7z"/><circle cx="12" cy="12" r="3"/>',
    database: '<ellipse cx="12" cy="5" rx="9" ry="3"/><path d="M3 5v14a9 3 0 0 0 18 0V5M3 12a9 3 0 0 0 18 0"/>',
    branch: '<path d="M6 3v12"/><circle cx="18" cy="6" r="3"/><circle cx="6" cy="18" r="3"/><path d="M18 9a9 9 0 0 1-9 9"/>',
    wrench: '<path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.8-3.8a6 6 0 0 1-7.9 7.9l-6.9 6.9a2.1 2.1 0 0 1-3-3l6.9-6.9a6 6 0 0 1 7.9-7.9z"/>',
    undo: '<path d="M9 14 4 9l5-5"/><path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11"/>',
    news: '<path d="M4 22h16a2 2 0 0 0 2-2V4a2 2 0 0 0-2-2H8a2 2 0 0 0-2 2v16a2 2 0 0 1-4 0v-9c0-1.1.9-2 2-2h2M18 14h-8M15 18h-5M10 6h8v4h-8z"/>',
    coffee: '<path d="M17 8h1a4 4 0 1 1 0 8h-1M3 8h14v9a4 4 0 0 1-4 4H7a4 4 0 0 1-4-4zM6 2v2M10 2v2M14 2v2"/>',
    tree: '<path d="M12 22v-6M8 16h8l-4-6h3l-3-5-3 5h3z"/>',
    door: '<path d="M13 4h3a2 2 0 0 1 2 2v14M2 20h3M13 20h9M10 12v.01"/><path d="M13 4.6v16.2a1 1 0 0 1-1.2 1L5 20V5.6a2 2 0 0 1 1.5-1.9l4-1A2 2 0 0 1 13 4.6z"/>',
    gamepad: '<path d="M6 11h4M8 9v4M15 12h.01M18 10h.01"/><rect x="2" y="6" width="20" height="12" rx="4"/>',
    leaf: '<path d="M11 20A7 7 0 0 1 9.8 6.1C15.5 5 17 4.5 19 2c1 2 2 4.2 2 8 0 5.5-4.8 10-10 10z"/><path d="M2 21c0-3 1.9-5.4 5.1-6C9.5 14.5 11.6 13 13 12"/>',
    map: '<path d="M14.1 6.3 9.9 4.2a2 2 0 0 0-1.8 0L3.6 6.5A1 1 0 0 0 3 7.4v12.3a.7.7 0 0 0 1 .6l4.1-2.1a2 2 0 0 1 1.8 0l4.2 2.1a2 2 0 0 0 1.8 0l4.5-2.3a1 1 0 0 0 .6-.9V4.8a.7.7 0 0 0-1-.6l-4.1 2.1a2 2 0 0 1-1.8 0zM9 4v13M15 7v13"/>',
    star: '<path d="m12 2.5 2.9 6 6.6.9-4.8 4.6 1.2 6.5L12 17.4l-5.9 3.1 1.2-6.5L2.5 9.4l6.6-.9z"/>',
    music: '<path d="M9 18V5l12-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="18" cy="16" r="3"/>',
    volume: '<path d="M11 5 6 9H2v6h4l5 4zM15.5 8.5a5 5 0 0 1 0 7M19 5a10 10 0 0 1 0 14"/>',
    mute: '<path d="M11 5 6 9H2v6h4l5 4zM22 9l-6 6M16 9l6 6"/>',
    keyboard: '<rect x="2" y="5" width="20" height="14" rx="2"/><path d="M6 9h.01M10 9h.01M14 9h.01M18 9h.01M6 13h.01M18 13h.01M8 16h8M10 13h4"/>',
    target: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="1"/>',
    follow: '<path d="M3 8V5a2 2 0 0 1 2-2h3m8 0h3a2 2 0 0 1 2 2v3m0 8v3a2 2 0 0 1-2 2h-3M8 21H5a2 2 0 0 1-2-2v-3"/><path d="m10 8 6 4-6 4Z" fill="currentColor"/>',
    rewind: '<path d="M11 19 2 12l9-7zM22 19l-9-7 9-7z"/>',
    headphones: '<path d="M3 14h3a2 2 0 0 1 2 2v3a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-7a9 9 0 0 1 18 0v7a2 2 0 0 1-2 2h-1a2 2 0 0 1-2-2v-3a2 2 0 0 1 2-2h3"/>',
    bulb: '<path d="M15 14c.2-1 .7-1.7 1.5-2.5 1-.9 1.5-2.2 1.5-3.5A6 6 0 0 0 6 8c0 1 .2 2.2 1.5 3.5.7.7 1.3 1.5 1.5 2.5M9 18h6M10 22h4"/>',
    cube: '<path d="M21 16V8a2 2 0 0 0-1-1.7l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.7l7 4a2 2 0 0 0 2 0l7-4a2 2 0 0 0 1-1.7z"/><path d="m3.3 7 8.7 5 8.7-5M12 22V12"/>',
    video: '<path d="m22 8-6 4 6 4z"/><rect x="2" y="6" width="14" height="12" rx="2"/>',
    ticket: '<path d="M2 9a3 3 0 0 1 0 6v2a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-2a3 3 0 0 1 0-6V7a2 2 0 0 0-2-2H4a2 2 0 0 0-2 2zM13 5v2M13 17v2M13 11v2"/>',
    elevator: '<rect x="4" y="2.5" width="16" height="19" rx="2"/><path d="M12 2.5v19M8 9l-1.5 2M8 9l1.5 2M16 15l-1.5-2M16 15l1.5-2"/>',
    briefcase: '<rect x="2" y="7" width="20" height="14" rx="2"/><path d="M16 21V5a2 2 0 0 0-2-2h-4a2 2 0 0 0-2 2v16"/>',
    palette: '<circle cx="13.5" cy="6.5" r=".5"/><circle cx="17.5" cy="10.5" r=".5"/><circle cx="8.5" cy="7.5" r=".5"/><circle cx="6.5" cy="12.5" r=".5"/><path d="M12 2a10 10 0 0 0 0 20c.9 0 1.7-.8 1.7-1.7 0-.4-.2-.8-.4-1.1-.3-.3-.4-.7-.4-1.1a1.6 1.6 0 0 1 1.6-1.7h2c3 0 5.5-2.5 5.5-5.5C22 6 17.5 2 12 2z"/>',
    compass: '<circle cx="12" cy="12" r="9"/><path d="m16.2 7.8-2.1 6.4-6.4 2.1 2.1-6.4z"/>',
    library: '<path d="m16 6 4 14M12 6v14M8 8v12M4 4v16"/>',
    dot: '<circle cx="12" cy="12" r="3" fill="currentColor" stroke="none"/>',
  };
  const ic = (n, cls = '') => `<svg class="ic${cls ? ' ' + cls : ''}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${IC[n] || IC.dot}</svg>`;
  const FEED_ICON = { guide: ic('book'), 'ticket-new': ic('pin'), chain: ic('link'), split: ic('split'), 'ticket-status': ic('refresh'), meeting: ic('calendar'), error: ic('alert'), delegate: ic('send'), ci: ic('flask'), revert: ic('undo'), plan: ic('clipboard'), ask: ic('help'), peer: ic('search') };

  /* ================= helpers ================= */

  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  // commands stand out: --flags / -p and /slash-commands (not paths: /a/b), on already escaped text
  const hlCmd = (h) => h
    .replace(/(^|[\s(>;])(--?[a-zA-Z][\w-]*(?:=[^\s<&]*)?)/g, '$1<span class="hl-flag">$2</span>')
    .replace(/(^|[\s(>;])(\/[a-zA-Z][\w:-]*)(?=$|[\s<.,)&])/g, '$1<span class="hl-slash">$2</span>');
  const COPY_SVG = '<svg viewBox="0 0 24 24"><rect x="8" y="8" width="12" height="12" rx="2.5" fill="none" stroke="currentColor" stroke-width="2"/><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2" fill="none" stroke="currentColor" stroke-width="2"/></svg>';
  const copyBtn = (text, label = 'คัดลอก') => `<button type="button" class="copy-btn" data-copy="${esc(text)}" title="${label}" aria-label="${label}">${COPY_SVG}</button>`;
  function md(s) {
    return String(s || '').split(/```/).map((p, i) => {
      if (i % 2) { const code = p.replace(/^[\w-]*\n/, ''); return `<div class="code-box"><pre><code>${hlCmd(esc(code))}</code></pre>${copyBtn(code.replace(/\n$/, ''), 'คัดลอกโค้ด')}</div>`; }
      return hlCmd(esc(p).replace(/`([^`\n]+)`/g, '<code>$1</code>').replace(/\*\*([^*\n]+)\*\*/g, '<strong>$1</strong>').replace(/\n/g, '<br>'));
    }).join('');
  }
  const clock = (ts) => new Date(ts).toLocaleTimeString('th-TH', { hour: '2-digit', minute: '2-digit' });
  function ago(ts) {
    const s = (Date.now() - ts) / 1000;
    if (s < 50) return 'เมื่อกี้';
    if (s < 3600) return `${Math.round(s / 60)} นาทีที่แล้ว`;
    if (s < 86400) return `${Math.round(s / 3600)} ชม.ที่แล้ว`;
    return new Date(ts).toLocaleDateString('th-TH', { day: 'numeric', month: 'short' }) + ' ' + clock(ts);
  }
  const money = (n) => (n ? `$${n < 0.01 ? n.toFixed(4) : n.toFixed(2)}` : '');
  const roomName = (id) => ((state.config && state.config.rooms.find((r) => r.id === id)) || {}).name || id;
  const agentName = (id) => (state.agents.get(id) || {}).name || (id === 'user' ? (state.config ? state.config.player.name : 'คุณ') : id === 'brain' ? 'AI ศูนย์กลางระบบ' : id === 'translate' ? 'แปล Log work' : id === 'inbox' ? 'AI เรียนรู้เว็บงาน' : id === 'commit' ? 'AI เขียนข้อความ commit' : id === 'plan' ? 'AI จัดแผนงานเข้า' : id || 'ไม่มีคนรับ');
  const stChip = (s) => `<span class="st st-${s}">${STATUS[s] || s}</span>`;
  const opts = (map, sel) => Object.entries(map).map(([k, v]) => `<option value="${k}" ${k === sel ? 'selected' : ''}>${esc(v)}</option>`).join('');

  const avCache = new Map();
  function avatarURL(look) {
    if (!look) return '';
    const k = JSON.stringify(look) + Office.charStyle + Office.robot;
    if (!avCache.has(k)) avCache.set(k, Office.avatar(look, 96));
    return avCache.get(k);
  }
  const pCache = new Map();
  function portraitURL(look) {
    if (!look) return '';
    const k = JSON.stringify(look) + Office.charStyle + Office.robot;
    if (!pCache.has(k)) pCache.set(k, Office.portrait(look, 240, 300));
    return pCache.get(k);
  }
  const av = (id, cls = 'av') => {
    const a = state.agents.get(id);
    const look = a ? a.look : id === 'user' && state.config ? state.config.player.look : null;
    if (look) return `<img class="${cls}" src="${avatarURL(look)}" alt="">`;
    // someone no longer on the team: a plain disc with an initial, so rows built around a picture keep their shape
    return id ? `<span class="${cls} av-gone" title="${esc(agentName(id))}">${esc([...String(agentName(id))][0] || '?')}</span>` : '';
  };

  // the server says what tool runs ("Edit ws/src/app.js", "Bash npm test"): say it as a person would ("กำลังแก้ app.js")
  const TOOL_SAY = { Read: 'กำลังอ่าน', Edit: 'กำลังแก้', MultiEdit: 'กำลังแก้', Write: 'กำลังเขียน', NotebookEdit: 'กำลังแก้', Bash: 'กำลังรัน', PowerShell: 'กำลังรัน',
    Grep: 'กำลังค้น', Glob: 'กำลังหาไฟล์', WebFetch: 'กำลังเปิดเว็บ', WebSearch: 'กำลังค้นเว็บ', Task: 'ให้ผู้ช่วยทำ', Agent: 'ให้ผู้ช่วยทำ', TodoWrite: 'กำลังจดรายการงาน' };
  function actSay(t) {
    const m = /^([A-Z][A-Za-z]+)(?:\s+([\s\S]*))?$/.exec(String(t || '').trim());
    if (!m || !TOOL_SAY[m[1]]) return t;
    let rest = (m[2] || '').trim();
    if (/^(Read|Edit|MultiEdit|Write|NotebookEdit)$/.test(m[1])) rest = rest.split(/[\\/]/).pop();
    return rest ? TOOL_SAY[m[1]] + ' ' + rest : TOOL_SAY[m[1]];
  }
  function statusText(a) {
    if (a.meeting && !a.current) return a.status === 'working' ? 'กำลังพูดในที่ประชุม' : 'อยู่ในห้องประชุม';
    if (a.status === 'working') return actSay(a.activityText) || ACT_TEXT[a.activity] || 'กำลังทำงาน';
    if (a.status === 'error') return 'งานล่าสุดไม่สำเร็จ';
    return 'ว่าง';
  }
  const statusKey = (a) => (a.meeting && !a.current ? 'meeting' : a.status);
  const openTickets = (id) => [...state.tickets.values()].filter((t) => t.assignee === id && t.status !== 'done').sort((a, b) => b.updatedAt - a.updatedAt);
  const planPending = (t) => !!(t.plan && t.plan.state === 'pending');
  const askPending = (t) => !!(t.ask && t.ask.state === 'pending');
  // the ticket before it in a chain is done; it starts only when you hand it on
  const handoffPending = (t) => !!(t.handoff && t.handoff.state === 'pending');
  // the lead proposed who does what; nothing starts until you pick
  const splitPending = (t) => !!(t.split && t.split.state === 'pending');
  const waitsForYou = (t) => planPending(t) || askPending(t) || handoffPending(t) || splitPending(t);
  const needsYou = (id) => [...state.tickets.values()].filter((t) => t.assignee === id && (t.status === 'review' || t.status === 'blocked' || waitsForYou(t))).length;

  function toast(text, kind = 'info') {
    const el = document.createElement('div');
    el.className = `toast ${kind}`;
    el.textContent = text;
    const box = $('#toasts');
    box.appendChild(el);
    // an open modal dialog (Server, settings…) sits in the top layer above everything else: the toast has to go up there too
    // or it shows behind it, unseen (a failed Start looked like the button did nothing)
    if (box.showPopover && document.querySelector('dialog[open]')) { try { if (box.matches(':popover-open')) box.hidePopover(); box.showPopover(); } catch { /* old browser */ } }
    setTimeout(() => el.remove(), 4500);
  }
  // In-page confirm/prompt: resolves true/false, or the typed text/null when input is on
  function ask({ title, text = '', ok = 'ตกลง', cancel = 'ยกเลิก', danger = false, input = false, value = '', placeholder = '' }) {
    return new Promise((resolve) => {
      const d = $('#askDialog');
      const inp = $('#askInput'), okB = $('#askOk'), noB = $('#askCancel');
      let settled = false;
      const done = (v) => { if (settled) return; settled = true; d.close(); resolve(v); };
      d.classList.toggle('danger', danger);
      $('#askIcon').textContent = danger ? '!' : input ? '✎' : '?';
      $('#askTitle').textContent = title;
      $('#askText').textContent = text;
      $('#askText').hidden = !text;
      inp.hidden = !input;
      inp.value = value;
      inp.placeholder = placeholder;
      okB.textContent = ok;
      okB.className = `btn ${danger ? 'danger-fill' : 'primary'}`;
      noB.textContent = cancel || '';
      noB.hidden = !cancel;
      okB.onclick = () => done(input ? inp.value : true);
      noB.onclick = () => done(input ? null : false);
      d.oncancel = (e) => { e.preventDefault(); done(input ? null : false); };
      inp.onkeydown = (e) => { if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); okB.click(); } };
      d.showModal();
      if (input) { inp.focus(); inp.select(); } else (danger ? noB : okB).focus();
    });
  }
  function send(msg) {
    if (state.ws && state.ws.readyState === 1) { state.ws.send(JSON.stringify(msg)); return true; }
    toast('ยังเชื่อมต่อเซิร์ฟเวอร์ไม่ได้ ตรวจว่า npm start ยังรันอยู่', 'error');
    return false;
  }

  /* ================= websocket ================= */

  // the page files changed on disk since this page loaded: offer a reload instead of running old code
  function pageCheck(ver) {
    if (!ver) return;
    if (!state.pageVer) { state.pageVer = ver; return; }
    if (ver === state.pageVer || $('#pageUpdate')) return;
    const el = document.createElement('div');
    el.id = 'pageUpdate';
    el.className = 'toast info page-update';
    el.innerHTML = '<span>หน้าเว็บมีอัปเดต</span><button type="button" class="btn small primary">โหลดใหม่</button>';
    el.querySelector('button').onclick = () => location.reload();
    $('#toasts').appendChild(el);
  }

  function connect() {
    const ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws`);
    state.ws = ws;
    ws.onopen = () => { state.retry = 0; bootStep('data'); };
    ws.onmessage = (ev) => { let m; try { m = JSON.parse(ev.data); } catch { return; } bootMessage(m); };
    ws.onclose = () => {
      if (state.quitting) return;
      followTask.offline();
      // These reads can't receive a reply on a replacement socket. Allow a fresh request.
      for (const [id, reply] of state.pending) {
        if (!reply.workPreview) continue;
        state.pending.delete(id);
        reply(null);
      }
      setEnv(null);
      const now = state.reconnectNow;   // just unlocked: the session is there, nothing to wait for
      state.reconnectNow = false;
      setTimeout(connect, now ? 0 : Math.min(8000, 500 * 2 ** state.retry++));
    };
  }

  function handle(msg) {
    switch (msg.t) {
      case 'snapshot': {
        pageCheck(msg.pageVer);
        state.config = msg.config;
        state.env = msg.env;
        state.agents = new Map(msg.agents.map((a) => [a.id, a]));
        state.logs = msg.logs || {};
        state.tasks = new Map(msg.tasks.map((t) => [t.id, t]));
        state.tickets = new Map((msg.tickets || []).map((t) => [t.id, t]));
        state.meetings = new Map((msg.meetings || []).map((m) => [m.id, m]));
        state.feed = msg.feed || [];
        state.ttsCloud = !!(msg.tts && msg.tts.cloud);
        state.ttsProvider = (msg.tts && msg.tts.provider) || 'browser';
        state.inbox = msg.inbox || null;
        setTimeout(() => { renderInbox(); if (!state.inboxHash) { state.inboxHash = true; inboxFromHash(); } });
        if (msg.calendar) state.calendar = msg.calendar;
        state.usage = msg.usage || [];
        state.limits = msg.limits || null;
        state.quotas = msg.quotas || {};
        state.quotaRate = msg.quotaRate || 0;
        state.ci = msg.ci || null;
        state.servers = new Map((msg.servers || []).map((s) => [s.id, s]));
        setTimeout(() => { renderSrvBadge(); if ($('#srvDialog').open) renderServers(); });
        state.permits = new Map((msg.permits || []).map((p) => [p.id, p]));
        state.client = msg.client || { local: true };
        state.accounts = msg.config.accounts || null;
        setTimeout(askOfficeAI);
        state.update = msg.update || null;
        renderUpd();
        state.whatsNew = msg.whatsNew || null;
        setTimeout(whatsNewAuto, 2500);
        state.mail = msg.mail || null;
        // settings open: only the status line follows (the fields keep what is being typed)
        if (state.mail && $('#settingsDialog').open && $('#mailStatus')) { mailStatus(); if (state.mail.hasPass) $('#mailPass').placeholder = 'บันทึกไว้แล้ว (วางใหม่ถ้าต้องการเปลี่ยน)'; }
        state.push = msg.push || null;
        if ($('#settingsDialog') && $('#settingsDialog').open) renderPush();
        if (replay.on) stopReplay();
        {   // the language was changed here or on another screen: the page has to load with the other texts
          const want = (window.I18N_READY || []).includes(msg.config.office.lang) ? msg.config.office.lang : 'th';
          if (window.I18N && want !== I18N.lang && sessionStorage.getItem('ao.langTry') !== want) { sessionStorage.setItem('ao.langTry', want); localStorage.setItem('ao.voiceLang', I18N.langs[want].voice); location.reload(); break; }
          if (window.I18N && want === I18N.lang) sessionStorage.removeItem('ao.langTry');
          if (window.I18N) I18N.setNames([msg.config.office.name, msg.config.player.name, ...msg.config.rooms.map((r) => r.name), ...msg.agents.map((a) => a.name), ...(msg.config.projects || []).map((x) => x.name)]);
        }
        document.title = msg.config.office.name;
        $('#officeName').textContent = msg.config.office.name;
        setEnv(msg.env);
        Office.setCharStyle(msg.config.office.charStyle);
        Office.setLook(msg.config.office.look || 'classic');
        Office.setSurround(msg.config.office.surround || '');
        Office.setRobot(!!msg.config.office.robot, false);
        if (msg.news) { state.news = msg.news; Office.setNews(msg.news); }
        if (msg.media) setMedia(msg.media);
        Office.load(msg.config, msg.agents);
        loadCodemap();
        if (state.chatWith && !state.agents.has(state.chatWith)) closeChat();
        if (state.selected && !state.agents.has(state.selected)) state.selected = null;
        if ($('#pjWarp') && $('#pjWarp').dataset.id === msg.config.activeProject) pjWarpEnd();
        if (lift.pending && msg.config.activeProject === lift.pending) liftDone();
        renderZones(); renderTargets(); renderProject(); renderRoster();
        renderTickets(); renderMeetings(); renderFeed(); renderHud(); syncOffice(); renderCalendar(); renderCost(); renderCI(); renderPermits();
        if ($('#projectDialog').open) renderProjectList();
        if (rvDlg.open) renderReview();
        if (state.chatWith) renderChat(true);
        reveal();
        if (bootPush && !state.bootPushed) { state.bootPushed = true; setTimeout(() => openFromPush(bootPush), 400); }
        break;
      }
      case 'agent':
        state.agents.set(msg.agent.id, msg.agent);
        if (!replay.on) Office.updateAgent(msg.agent);
        renderRosterItem(msg.agent);
        if (msg.agent.id === state.chatWith) renderChatHead();
        else if (state.chatWith && ((state.agents.get(state.chatWith) || {}).guests || []).includes(msg.agent.id)) renderThread();
        if (tdlg.open && msg.agent.id === tform.assignee.value) renderTicketModel();
        renderHud();
        renderZones();
        if ($('#codemapDialog').open) { cmRenderSoon(); devSoon(); }
        break;
      case 'log-patch': {   // the real 5-hour quota read after a reply
        const e = (state.logs[msg.agentId] || []).find((x) => x.id === msg.id);
        if (e) { Object.assign(e, msg.patch); if (msg.agentId === state.chatWith) renderThread(); }
        break;
      }
      case 'log':
        (state.logs[msg.agentId] = state.logs[msg.agentId] || []).push(msg.entry);
        if (msg.agentId === state.chatWith) renderThread();
        onReplyLog(msg.agentId, msg.entry);
        if (msg.entry.kind === 'handoff-q' && !replay.on) handoffCall(msg.agentId, msg.entry);
        devSoon();
        break;
      case 'task':
        state.tasks.set(msg.task.id, msg.task);
        if (msg.task.status !== 'running' && pulses.has(msg.task.agentId) && pulses.get(msg.task.agentId).taskId === msg.task.id) pulses.delete(msg.task.agentId);
        if (msg.task.status !== 'running' && msg.task.status !== 'queued' && typer.has(msg.task.id)) {
          if (typedLast.size > 30) typedLast.clear();
          typedLast.set(msg.task.id, typer.get(msg.task.id).shown);   // its reply then takes the card's place without sliding in
          typer.delete(msg.task.id);
        }
        if (msg.task.agentId === state.chatWith || msg.task.guestOf === state.chatWith) {
          renderThread();   // stopped or finished: the typing card goes away
          const host = state.agents.get(state.chatWith);
          if (host) renderQuick(host);   // the queue button counts along
        }
        devSoon();
        if (msg.task.ticketId) boardSoon();
        break;
      case 'ticket':
        state.tickets.set(msg.ticket.id, msg.ticket);
        if (state.chatWith && (state.logs[state.chatWith] || []).some((e) => e.kind === 'handoff-q' && e.ticketId === msg.ticket.id)) renderThread();
        renderTickets(); renderHud(); syncOffice();
        if (state.chatWith) renderChatTickets();
        if (state.chatWith && ((msg.ticket.plan && msg.ticket.plan.agentId === state.chatWith) || (msg.ticket.ask && msg.ticket.ask.agentId === state.chatWith))) renderThread();
        renderRosterItem(state.agents.get(msg.ticket.assignee));
        if (rvDlg.open) renderReviewList(msg.ticket.id);
        boardSoon();
        break;
      case 'ticket-removed':
        state.tickets.delete(msg.id);
        if (state.ticketView === msg.id) state.ticketView = null;
        renderTickets(); renderHud(); syncOffice(); renderRoster();
        break;
      case 'meeting-removed':
        state.meetings.delete(msg.id);
        if (state.meetingView === msg.id) state.meetingView = null;
        renderMeetings(); syncOffice(); renderZones();
        break;
      case 'meeting': {
        const was = state.meetings.get(msg.meeting.id);
        state.meetings.set(msg.meeting.id, msg.meeting);
        if (msg.meeting.status === 'live' && (!was || was.status !== 'live')) { chime('meet'); notifyDesk(`🗓️ เริ่มประชุม: ${msg.meeting.title}`, '', 'meet' + msg.meeting.id); }
        renderMeetings(); syncOffice(); renderZones();
        if (msg.meeting.status === 'done' && msg.meeting.minutes) toast(`ประชุม "${msg.meeting.title}" จบแล้ว ดูสรุปได้ที่แท็บประชุม`, 'ok');
        break;
      }
      case 'feed':
        state.feed.push(msg.item);
        if (state.feed.length > 200) state.feed.shift();
        renderFeed();
        renderPhoneBadge();
        phoneNotify(FEED_ICON[msg.item.kind] || ic('bell'), msg.item.text, msg.item.ticketId ? 'tickets' : 'feed');
        if (msg.item.kind === 'ticket-status' && (msg.item.status === 'done' || msg.item.status === 'blocked')) toast(msg.item.text, msg.item.status === 'done' ? 'ok' : 'error');
        if (msg.item.kind === 'ask') homeCall(msg.item.agentId, 'มีคำถามก่อนเริ่มงานครับ');
        if (msg.item.kind === 'plan' && /ส่งแผน/.test(msg.item.text)) homeCall(msg.item.agentId, 'ส่งแผนมาให้ดูครับ');
        if (msg.item.kind === 'ask') { toast(msg.item.text); chime('ask'); notifyDesk(`❓ ${msg.item.text}`, 'กดเพื่อกลับไปตอบ', 'ask' + msg.item.agentId); }
        if (msg.item.kind === 'plan' && msg.item.agentId && /ส่งแผน/.test(msg.item.text)) { toast(msg.item.text); chime('ask'); notifyDesk(`📋 ${msg.item.text}`, 'กดเพื่อกลับไปอนุมัติ', 'plan' + msg.item.agentId); }
        break;
      case 'remote-info': renderRemote(msg.info); break;
      case 'ts-info': renderTs(msg.info); break;
      case 'voice-info': renderVoiceInfo(msg); break;
      case 'tts': state.ttsCloud = !!msg.cloud; state.ttsProvider = msg.provider || 'browser'; break;
      case 'say': flowText(msg); break;
      case 'pulse': onPulse(msg); break;
      case 'inbox-made': triMade(msg); break;
      case 'inbox': {
        // the learn bookmark was pressed on another site: say what the AI is doing even with the inbox closed
        const was = state.inbox && state.inbox.learn ? state.inbox.learn.status : '', L = msg.inbox.learn;
        const pw = state.inbox && state.inbox.pull, P = msg.inbox.pull;
        state.inbox = msg.inbox;
        // "ดึงงานทุกเว็บ" finished: one line per site
        if (P && (P.state === 'done' || P.state === 'error') && !(pw && pw.id === P.id && pw.state === P.state)) {
          const bad = P.state === 'error' || P.results.some((r) => r.error);
          const lines = P.state === 'error' ? P.error : P.results.length ? P.results.map((r) => `${r.name}${r.direct && !r.error ? ' ⚡' : ''}: ${r.error || `${r.count} งาน${r.fresh ? ` (ใหม่ ${r.fresh})` : ''}${r.dups ? ` · ซ้ำ ${r.dups}` : ''}`}`).join(' · ') : 'ยังไม่มีเว็บที่ตั้งไว้';
          chime(bad ? 'fail' : 'done');
          // where what came in lives: a pull whose tasks all belong to another system looked like "nothing came"
          const got = inboxAll().filter((x) => !x.gone && (x.seenAt || 0) >= (P.at || 0) - 300000 && x.source !== 'clip');
          const by = {};
          for (const x of got) { const h = homeOf(x); by[h] = (by[h] || 0) + 1; }
          const here = by[state.config.activeProject] || 0;
          const where = Object.entries(by).filter(([h]) => h !== state.config.activeProject && h !== '-').map(([h, n]) => (h ? `${sysName(h)} ${n}` : `รอเลือกระบบ ${n}`));
          toast(`ดึงงานทุกเว็บ: ${lines}${got.length ? ` · อยู่ระบบนี้ ${here}${where.length ? ` · ${where.join(' · ')}` : ''}` : ''}`, bad ? 'error' : '');
        }
        if (L && L.status !== was && !($('#inboxDialog') && $('#inboxDialog').open)) {
          if (L.status === 'thinking' && !was) toast('ได้ข้อมูลหน้าเว็บแล้ว AI กำลังเรียนรู้ ดูผลในกล่องงานเข้า');
          if (L.status === 'ready' || L.status === 'error') { chime(L.status === 'ready' ? 'done' : 'fail'); toast(L.status === 'ready' ? 'AI เรียนรู้เว็บใหม่เสร็จแล้ว เปิดกล่องงานเข้าเพื่อตรวจสูตร' : 'AI เรียนรู้เว็บใหม่ไม่สำเร็จ ดูในกล่องงานเข้า', L.status === 'error' ? 'error' : ''); }
        }
        renderInbox();
        break;
      }
      case 'calendar':
        state.calendar = msg.calendar;
        renderCalendar();
        if ($('#calDialog').open) renderCalView();
        if (msg.calendar.error && state.tab === 'calendar') toast(msg.calendar.error, 'error');
        break;
      case 'visit': if (!replay.on) Office.visit(msg.from, msg.to, msg.reason); break;
      case 'done':
        if (replay.on) break;
        Office.celebrate(msg.agentId, msg.ok, msg.status);
        if (msg.status === 'review' || msg.status === 'blocked') homeCall(msg.agentId, msg.status === 'review' ? 'งานเสร็จแล้ว รอตรวจครับ' : 'ติดปัญหา ขอให้ช่วยดูหน่อย');
        chime(msg.ok ? 'done' : 'fail');
        notifyDesk(msg.ok ? `✅ ${agentName(msg.agentId)} ทำเสร็จแล้ว` : `⚠️ งานของ ${agentName(msg.agentId)} ไม่สำเร็จ`, msg.status === 'review' ? 'รอคุณตรวจ' : msg.status === 'blocked' ? 'ติดปัญหา รอคุณช่วย' : '', 'done' + msg.agentId);
        break;
      case 'restarting':
        if (!lk.on) toast('เซิร์ฟเวอร์อัปเดตแล้ว กำลังเริ่มใหม่ รอสักครู่…');
        state.retry = 0;
        break;
      case 'locked':   // no session (start, 5 hours over, locked by hand or elsewhere): the lock screen
        showLock(msg.reason);
        break;
      case 'lock-exp':
        lockExp(msg.exp, msg.grace);
        break;
      case 'page-ver':
        pageCheck(msg.ver);
        break;
      case 'prompt-peek': showPeek(msg); break;
      case 'role-text': roleText(msg); break;
      case 'toast': {
        toast(msg.text, msg.kind);
        const r = msg.reqId && state.pending.get(msg.reqId);
        if (r) { state.pending.delete(msg.reqId); r(null); }
        break;
      }
      case 'change': {
        const a = state.agents.get(msg.agentId);
        if (a) { a.lastChange = msg.change; if (!replay.on) Office.updateAgent(a); if (msg.agentId === state.chatWith) renderChatLive(a); }
        codemapSoon();
        if (msg.change && msg.change.file) edExternal(msg.change.file, msg.change.ws || '');
        break;
      }
      case 'file-saved': edExternal(msg.file, msg.root || ''); break;
      case 'usage': state.usage.push(msg.entry); renderCost(); break;
      case 'permit':
        if (!state.permits.has(msg.permit.id)) homeCall(msg.permit.agentId, `ขออนุญาตใช้ ${msg.permit.tool} ครับ`);
        if (!state.permits.has(msg.permit.id)) { chime('ask'); notifyDesk(`✋ ${agentName(msg.permit.agentId)} ขออนุญาต`, `${msg.permit.tool}: ${msg.permit.text || ''}`.slice(0, 160), 'permit' + msg.permit.id); }
        state.permits.set(msg.permit.id, msg.permit); renderPermits(); syncOffice(); renderPhoneBadge(); renderRosterItem(state.agents.get(msg.permit.agentId)); break;
      case 'permit-done': { const p = state.permits.get(msg.id); state.permits.delete(msg.id); renderPermits(); syncOffice(); if (p) renderRosterItem(state.agents.get(p.agentId)); break; }
      case 'limits': state.limits = msg.limits; renderCost(); break;
      case 'quotas': state.quotas = msg.quotas || {}; renderCost(); break;
      case 'media': setMedia(msg.m); break;
      case 'update': state.update = msg.u; renderUpd(); break;
      case 'whatsnew': showWhatsNew(msg); break;
      case 'srv': onServer(msg.server); break;
      case 'ci': {
        const prev = state.ci && state.ci.status;
        state.ci = msg.ci;
        renderCI();
        if (prev === 'running' && msg.ci.status === 'fail') {
          chime('fail');
          toast(`เทสต์ไม่ผ่าน${msg.ci.by ? ` หลัง ${agentName(msg.ci.by)} แก้ไฟล์` : ''} กดป้ายเทสต์ที่มุมจอเพื่อดูผล`, 'error');
          if (msg.ci.by && !replay.on) Office.ciFail(msg.ci.by);
        } else if (prev === 'running' && msg.ci.status === 'pass') toast('เทสต์ผ่านทั้งหมด', 'ok');
        break;
      }
      case 'worklog-entry': onWorklogEntry(msg); break;
      case 'worklog-remove': onWorklogRemove(msg.id); break;
      case 'robot': onRobot(msg.on); break;
      case 'look-ai-step': drAiStep(msg.step); break;
      case 'look-ai': case 'face-saved': { const r = state.pending.get(msg.reqId); if (r) { state.pending.delete(msg.reqId); r(msg); } break; }
      case 'arcade': { const r = state.pending.get(msg.reqId); if (r) { state.pending.delete(msg.reqId); r(msg); } arc.scores = msg.scores || []; if (arc.on && arc.state !== 'play') arcOverlay(); break; }
      case 'decor': Office.setDecor(msg.decor); if (decorOn()) renderDecorBar(); break;
      case 'pool': { const r = state.pending.get(msg.reqId); if (r) { state.pending.delete(msg.reqId); r(msg); } pl.record = msg.record || {}; break; }
      case 'trace': onTrace(msg); break;
      case 'ai-accounts': { state.accounts = msg.accounts; accountsChanged(); break; }
      case 'model-list': case 'reach-info': { const r = state.pending.get(msg.reqId); if (r) { state.pending.delete(msg.reqId); r(msg); } break; }
      case 'trace-data': { const r = state.pending.get(msg.reqId); if (r) { state.pending.delete(msg.reqId); r(msg); } break; }
      case 'news': onNews(msg); break;
      case 'plugins-changed': if ($('#shopDialog').open) loadShop(true); break;
      case 'worklog-tr-done': onWorklogTrDone(msg); break;
      case 'diff': case 'guide': case 'ticket-reply':
      case 'plugins': case 'plugin-details': case 'plugin-result':
      case 'dir': case 'worklog': case 'codemap': case 'git': case 'git-msg': case 'impact': case 'projects-info': case 'code-search': case 'code-snippet': case 'file': case 'file-list': case 'file-index': case 'file-base': case 'file-story': case 'ai-files': case 'brain-history': case 'brain-entry': case 'brain-entry-saved': case 'workspaces': case 'worklog-group-plan': case 'srv-suggest': { const r = state.pending.get(msg.reqId); state.pending.delete(msg.reqId); if (r) r(msg); break; }
      case 'brain-step': onBrainStep(msg); break;
      case 'brain-answer': onBrainAnswer(msg); break;
      case 'need-force': {
        pjWarpEnd(true);
        if (lift.pending) { lift.pending = null; clearTimeout(lift.timer); Office.liftOpen(); }
        const p = state.config.projects.find((x) => x.id === msg.projectId);
        ask({ title: `สลับไป "${p ? p.name : msg.projectId}"?`, text: 'มีพนักงานทำงาน ประชุม หรือมีงานรอคิวอยู่ ทุกอย่างที่ค้างจะถูกหยุด', ok: 'สลับเลย', danger: true })
          .then((yes) => { if (yes) send({ t: 'switch-project', projectId: msg.projectId, force: true }); });
        break;
      }
      default:
    }
    followTask.update(msg);
  }

  function syncOffice() {
    const counts = { todo: 0, doing: 0, review: 0, done: 0, blocked: 0 };
    for (const t of state.tickets.values()) counts[t.status] = (counts[t.status] || 0) + 1;
    Office.setStats(counts);
    const plans = [...state.tickets.values()].filter(waitsForYou).length;
    Office.setReview({ review: counts.review + plans, blocked: counts.blocked });
    const flags = {};
    for (const a of state.agents.values()) flags[a.id] = needsYou(a.id) + [...state.permits.values()].filter((p) => p.agentId === a.id).length;
    Office.setFlags(flags);
    const progress = {};
    for (const t of state.tickets.values()) {
      if (t.status !== 'doing' || !t.assignee || !t.checklist.length) continue;
      const cur = progress[t.assignee];
      if (!cur || t.updatedAt > cur.at) progress[t.assignee] = { done: t.checklist.filter((c) => c.done).length, total: t.checklist.length, at: t.updatedAt };
    }
    Office.setProgress(progress);
    const live = [...state.meetings.values()].find((m) => m.status === 'gathering' || m.status === 'live');
    if (!replay.on) Office.setMeeting(live || null);
    $('#meetingDot').hidden = !live;
  }

  function setEnv(env) {
    const chip = $('#envChip');
    if (!env) { chip.textContent = 'ขาดการเชื่อมต่อ'; chip.className = 'env off'; chip.title = ''; return; }
    if (env.mock) { chip.textContent = env.claudeOnly ? 'จำลองเฉพาะ Claude' : 'โหมดจำลอง'; chip.className = 'env mock'; chip.title = env.reason || ''; }
    else { chip.textContent = `Claude Code ${(env.version || '').split(' ')[0]}`; chip.className = 'env live'; chip.title = env.noEffort ? 'เวอร์ชันนี้ไม่รองรับ --effort' : ''; }
  }

  function renderHud() {
    const all = [...state.agents.values()];
    const busy = all.filter((a) => a.status === 'working').length;
    const tks = [...state.tickets.values()];
    const open = tks.filter((t) => t.status !== 'done').length;
    const review = tks.filter((t) => t.status === 'review' || waitsForYou(t)).length;
    renderDockBadge();
    // the globe in the search field: turns while anyone works (orange while a permission waits: renderPermits)
    document.body.classList.toggle('ai-live', busy > 0);
    const blocked = tks.filter((t) => t.status === 'blocked').length;
    $('#hudStats').innerHTML =
      `<span class="stat-chip"><i style="background:var(--mint)"></i><b>${busy}/${all.length}</b> <span class="sl">ทำงานอยู่</span></span>` +
      `<button class="stat-chip" type="button" data-go><i style="background:var(--sky)"></i><b>${open}</b> <span class="sl">งานค้าง</span></button>` +
      (review ? `<button class="stat-chip" type="button" data-review><i style="background:var(--lilac)"></i><b>${review}</b> <span class="sl">รอคุณตรวจ</span></button>` : '') +
      (blocked ? `<button class="stat-chip" type="button" data-go><i style="background:var(--alarm)"></i><b>${blocked}</b> <span class="sl">ติดปัญหา</span></button>` : '');
    $$('#hudStats [data-go]').forEach((b) => b.addEventListener('click', () => { state.ticketView = null; showTab('tickets'); }));
    $$('#hudStats [data-review]').forEach((b) => b.addEventListener('click', () => openReview()));
    $('#ticketBadge').textContent = review + blocked || '';
    renderPhoneBadge();
  }

  /* ================= zones (top tabs) ================= */

  const ZONE_ICON = { home: ic('home'), plaza: ic('map'), lobby: ic('elevator'), boss: ic('briefcase'), meeting: ic('calendar'), pantry: ic('coffee'), lounge: ic('sofa'), garden: ic('tree'), cafe: ic('coffee'), game: ic('gamepad'), relax: ic('leaf'), temple: ic('building'), news: ic('news') };
  function zoneIcon(z) {
    if (ZONE_ICON[z.kind]) return ZONE_ICON[z.kind];
    const n = `${z.name} ${z.id}`.toLowerCase();
    if (/front|ui|design|ux/.test(n)) return ic('palette');
    if (/ops|infra|cloud|server|devops/.test(n)) return ic('wrench');
    if (/qa|test|review/.test(n)) return ic('search');
    if (/plan|pm|product|วางแผน|lead/.test(n)) return ic('compass');
    if (/doc|research|data/.test(n)) return ic('library');
    if (/back|api|dev|code/.test(n)) return ic('monitor');
    return ic('briefcase');
  }
  // you went home (down the lift): whoever needs you walks over from the company
  // a chained ticket can go on: the one asking walks over (or visits home), says it, and the chat holds the buttons
  function handoffGo(id) {
    const tk = state.tickets.get(id);
    if (tk && send({ t: 'chain-approve', id })) toast(`ให้ ${agentName(tk.assignee)} ทำ #${tk.no} ต่อแล้ว`, 'ok');
  }
  function handoffCall(agentId, e) {
    const tk = state.tickets.get(e.ticketId);
    const line = tk ? `ให้ทำ #${tk.no} ต่อเลยไหม${(state.agents.get(agentId) || {}).gender === 'f' ? 'คะ' : 'ครับ'}` : 'ทำต่อเลยไหม';
    chime('ask');
    notifyDesk(`⛓ ${agentName(agentId)}: ${line}`, e.text, 'handoff' + e.ticketId);
    toast(`${agentName(agentId)}: ${line}`);
    if (Office.scene === 'village') return homeCall(agentId, line);
    const a = state.agents.get(agentId);
    if (a && a.status !== 'working' && !a.meeting && Office.summon(agentId, () => Office.say(agentId, line, 6))) return;
    Office.say(agentId, line, 6);
  }
  const homeCall = (id, text) => { if (id && !replay.on && Office.scene === 'village') Office.homeVisit(id, text); };
  // the dock: the shortcuts you use most; rooms sit behind its first button
  const reviewCount = () => [...state.tickets.values()].filter((t) => t.status === 'review' || t.status === 'blocked' || waitsForYou(t)).length + state.permits.size;
  /* ================= the morning news: three stories the AI finds each morning, on the board in the round news room ================= */
  const NEWS_CAT = { ai: ['AI สำหรับงาน dev', '#6fb8ff'], dev: ['Dev', '#ffb05e'], devops: ['DevOps', '#3fc1a5'], security: ['ความปลอดภัย', '#ff7a7a'], thai: ['เทรนด์ในไทย', '#b991ff'] };
  const nwDate = (day) => (day ? new Date(day + 'T00:00:00+07:00').toLocaleDateString('th-TH', { weekday: 'long', day: 'numeric', month: 'short', timeZone: 'Asia/Bangkok' }) : '');
  function onNews(msg) {
    const n = msg.news || {};
    if (msg.reqId) { const r = state.pending.get(msg.reqId); state.pending.delete(msg.reqId); if (r) r(msg); }
    state.news = { ...(state.news || {}), ...n };
    Office.setNews(state.news);
    if ($('#newsDialog').open && !msg.reqId) {
      if (n.items) renderNews(state.news); else loadNews();
      if (n.unseen) send({ t: 'news-seen' });
    }
  }
  function renderNews(n) {
    const local = !state.client || state.client.local !== false;
    $('#nwTitle').textContent = n.day ? `ข่าวเช้า · ${nwDate(n.day)}` : 'ข่าวเช้า';
    $('#nwSub').textContent = n.loading ? 'AI กำลังหาข่าวจากสื่อออนไลน์…' : n.at ? `AI รวบรวมจากสื่อออนไลน์เมื่อ ${new Date(n.at).toLocaleTimeString('th-TH', { hour: '2-digit', minute: '2-digit' })} · ${(n.items || []).length} เรื่อง` : 'AI จะหาข่าวให้ทุกเช้าหลัง 08:30';
    $('#nwRefresh').hidden = !local;
    $('#nwRefresh').disabled = !!n.loading;
    $('#nwRefresh').textContent = n.loading ? 'กำลังหา…' : 'หาข่าวใหม่';
    const items = n.items || [];
    $('#nwList').innerHTML = items.length ? items.map((x, i) => {
      const [cat, col] = NEWS_CAT[x.cat] || NEWS_CAT.dev;
      return `<article class="nw-card${i === 0 ? ' top' : ''}" style="--nc:${col}">
        <div class="nw-meta"><span class="nw-cat">${esc(cat)}</span>${x.source ? `<span>${esc(x.source)}</span>` : ''}${x.date ? `<span>${esc(new Date(x.date + 'T00:00:00+07:00').toLocaleDateString('th-TH', { day: 'numeric', month: 'short' }))}</span>` : ''}</div>
        <h3>${esc(x.title)}</h3>
        ${x.summary ? `<p>${esc(x.summary)}</p>` : ''}
        ${x.why ? `<p class="nw-impact"><b>มีผลกับเรา</b> ${esc(x.why)}</p>` : ''}
        ${(x.use || []).length ? `<div class="nw-why"><b>เอาไปต่อยอดกับโปรเจกต์เรา</b><ul>${x.use.map((u) => `<li>${esc(u)}</li>`).join('')}</ul></div>` : ''}
        <a class="btn small primary nw-go" href="${esc(x.url)}" target="_blank" rel="noopener noreferrer">อ่านต้นฉบับ ↗</a>
      </article>`;
    }).join('') : `<div class="nw-empty">${n.loading ? 'AI กำลังหาข่าว ใช้เวลาประมาณ 1–3 นาที' : n.error ? `หาข่าวไม่สำเร็จ: ${esc(n.error)}` : 'ยังไม่มีข่าววันนี้ AI จะหาให้หลัง 08:30'}</div>`;
  }
  async function loadNews() {
    const res = await requestDir({ t: 'news-get' });
    if (res && res.news) { state.news = res.news; Office.setNews(res.news); renderNews(res.news); }
  }
  function openNews() {
    if (!$('#newsDialog').open) $('#newsDialog').showModal();
    renderNews(state.news || {});
    loadNews();
    if (state.news && state.news.unseen) send({ t: 'news-seen' });
  }
  $('#nwClose').addEventListener('click', () => $('#newsDialog').close());
  $('#nwRefresh').addEventListener('click', () => send({ t: 'news-refresh' }));

  // person ↔ robot (ARC-7) for the whole office: saved for every screen, and the server's 'robot' message plays the change on each
  function toggleRobot() {
    const on = !Office.robot;
    if (!send({ t: 'robot-mode', on })) onRobot(on);   // not connected: this screen only
  }
  function onRobot(on) {
    if (state.config) state.config.office.robot = on;
    if (on === Office.robot) return;
    Office.setRobot(on, true);
    toast(on ? 'แปลงร่างเป็นหุ่นยนต์แล้ว' : 'กลับร่างเป็นคนแล้ว', 'ok');
    renderZones(); renderRoster();
  }
  function renderZones() {
    const nav = $('#zoneTabs');
    const village = Office.scene === 'village';
    const zones = Office.zones();
    const live = [...state.meetings.values()].some((m) => m.status === 'gathering' || m.status === 'live');
    const busyRooms = new Set([...state.agents.values()].filter((a) => a.status === 'working').map((a) => a.room));
    const btn = (act, icon, name, color, extra = '') => `<button type="button" class="dk" data-act="${act}" aria-label="${esc(name)}" style="--zc:${color}"><span class="dk-ico">${icon}</span><span class="dk-tip">${esc(name)}</span>${extra}</button>`;
    nav.innerHTML = btn('rooms', village ? ic('map') : ic('building'), village ? 'ที่ต่างๆ ในหมู่บ้าน' : 'ห้อง (เดินไป)', '#5f7398', '<span class="dk-more">▴</span>') + '<span class="dk-sep"></span>'
      + btn('new', ic('plus'), 'งานใหม่', '#e0a72e')
      + btn('review', ic('inbox'), 'งานรอตรวจ', '#7b62d6', '<span class="dk-badge" id="dkReview" hidden></span>')
      + (village ? '' : btn('follow', ic('follow'), 'Follow Task (ตามงานไปที่โต๊ะ)', '#b58a2c'))
      + btn('meet', ic('users'), 'เรียกประชุม', '#2f8f83', live ? '<span class="dk-live"></span>' : '')
      + btn('log', ic('list'), 'Log work', '#3f7fd0')
      + btn('code', ic('keyboard'), 'แก้โค้ด (Ctrl+P หาไฟล์)', '#2f6fb3')
      + btn('brain', ic('globe'), 'ศูนย์กลางระบบ', '#c4569b')
      + btn('shop', ic('plug'), 'ร้าน plugin', '#d07a3a')
      + (village ? '' : btn('decor', ic('sofa'), decorOn() ? 'เลิกจัดห้อง' : 'จัดห้อง (วาง ย้าย ของแต่ง)', '#9a6b3f'))
      + btn('robot', Office.robot ? ic('user') : ic('bot'), Office.robot ? 'กลับร่างเป็นคน' : 'แปลงร่างเป็นหุ่นยนต์', '#8a94a6')
      + btn('photo', ic('camera'), 'โหมดถ่ายรูป', '#5a7fa8')
      + (village || Office.villageOn ? btn('home', village ? ic('building') : ic('home'), village ? 'กลับออฟฟิศ' : 'กลับบ้าน', '#4a8f4a') : '');
    // the rooms list (pops up above the dock)
    const depts = zones.filter((z) => !z.id.startsWith('__')), rooms = zones.filter((z) => z.id.startsWith('__'));
    const room = (z) => `<button type="button" data-z="${esc(z.id)}" aria-pressed="${(state.zone || '') === z.id}" style="--zc:${esc(z.color)}"><span class="dr-ico">${zoneIcon(z)}</span><span>${esc(z.name)}</span>${busyRooms.has(z.id) ? '<i class="dr-on" title="มีคนทำงาน"></i>' : ''}${z.kind === 'meeting' && live ? '<i class="dr-live" title="กำลังประชุม"></i>' : ''}</button>`;
    $('#dockRooms').innerHTML = `<button type="button" data-z="" class="dr-all"><span class="dr-ico">${village ? ic('map') : ic('building')}</span><span>${village ? 'ทั้งหมู่บ้าน' : 'ทั้งออฟฟิศ'}</span></button>`
      + (depts.length ? `<h5>${village ? 'ที่ต่างๆ' : 'แผนก'}</h5><div class="dr-grid">${depts.map(room).join('')}</div>` : '')
      + (rooms.length ? `<h5>ห้องส่วนกลาง</h5><div class="dr-grid">${rooms.map(room).join('')}</div>` : '');
    renderDockBadge();
  }
  function renderDockBadge() {
    const el = $('#dkReview');
    if (!el) return;
    const n = reviewCount();
    el.hidden = !n;
    el.textContent = n > 9 ? '9+' : String(n);
  }
  const dockRooms = $('#dockRooms');
  const closeRooms = () => { dockRooms.hidden = true; };
  $('#zoneTabs').addEventListener('click', (e) => {
    const b = e.target.closest('.dk');
    if (!b) return;
    const act = b.dataset.act;
    if (act !== 'rooms') closeRooms();
    if (act === 'rooms') { dockRooms.hidden = !dockRooms.hidden; return; }
    if (act === 'new') newPick(b);
    else if (act === 'review') openReview();
    else if (act === 'follow') followTask.toggle();
    else if (act === 'meet') openMeetingDialog();
    else if (act === 'log') openWorklog();
    else if (act === 'code') openEditor();
    else if (act === 'brain') openCodemap();
    else if (act === 'shop') openShop();
    else if (act === 'robot') toggleRobot();
    else if (act === 'decor') toggleDecor();
    else if (act === 'photo') photoMode(true);
    else if (act === 'home') Office.goScene(Office.scene === 'village' ? 'office' : 'village');
  });
  dockRooms.addEventListener('click', (e) => {
    const b = e.target.closest('button[data-z]');
    if (!b) return;
    state.zone = b.dataset.z || null;
    Office.focusZone(state.zone);
    closeRooms();
    renderZones();
  });
  document.addEventListener('pointerdown', (e) => { if (!dockRooms.hidden && !e.target.closest('#dockRooms, #zoneTabs')) closeRooms(); });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !dockRooms.hidden) { closeRooms(); e.stopPropagation(); } }, true);

  /* ================= tabs ================= */

  function showTab(name) {
    if (name !== 'team' && splitOn() && state.chatWith && state.chatVia === 'phone') closeChat();   // the conversation sits beside the team list
    state.tab = name;
    $('#side').dataset.tab = name;
    $$('.tab').forEach((b) => b.setAttribute('aria-selected', String(b.dataset.tab === name)));
    for (const t of ['team', 'tickets', 'meetings', 'calendar', 'feed']) $(`#tab-${t}`).hidden = t !== name;
    if (name === 'calendar') renderCalendar();
    if (name === 'tickets') renderTickets();
    if (name === 'meetings') renderMeetings();
    if (name === 'feed') { state.feedSeen = Date.now(); sessionStorage.setItem('feedSeen', String(state.feedSeen)); renderFeed(); }
    if (document.getElementById('app').classList.contains('side-hidden')) toggleSide(false);
  }
  // Log work is a full page of its own: its tab opens it instead of a panel
  $$('.tab').forEach((b) => b.addEventListener('click', () => (b.dataset.tab === 'worklog' ? openWorklog() : showTab(b.dataset.tab))));
  // On a desktop the side panel is a phone that slides up from the corner; on a real phone it stays under the office.
  // the side panel is always the pocket phone; on a real phone it fills the screen
  const PHONE_MQ = window.matchMedia('(orientation: landscape)');
  const PORTRAIT_MQ = window.matchMedia('(max-width: 820px) and (orientation: portrait), (max-width: 820px) and (min-height: 541px)');
  const SMALL_MQ = window.matchMedia('(max-width: 820px), (max-height: 540px)');
  const phoneMode = () => true;
  // on a computer, with your notebook (in your hands, or at the table where you left it) the apps open on its screen,
  // which fills most of the window; anywhere else (or on a real phone) they open on the pocket phone
  const LAPTOP_MQ = window.matchMedia('(min-width: 821px) and (min-height: 541px)');
  const lapOn = () => LAPTOP_MQ.matches && $('#app').classList.contains('lap');
  // the phone held sideways is laid out like the notebook: the chat sits beside the team list
  const SIDEWAYS_MQ = window.matchMedia('(orientation: landscape) and (max-height: 540px)');
  const splitOn = () => lapOn() || SIDEWAYS_MQ.matches;
  function lapLabels() {
    const here = LAPTOP_MQ.matches && Office.laptopHere(), open = !$('#app').classList.contains('side-hidden');
    $('#app').classList.toggle('lap-here', here);
    $('#side').setAttribute('aria-label', lapOn() ? 'โน้ตบุ๊ก' : 'โทรศัพท์');
    $('#phoneBtn').title = $('#sideToggle').title = here ? 'โน้ตบุ๊ก (P)' : 'โทรศัพท์ (P)';
    $('#phoneBtn').setAttribute('aria-label', here ? 'เปิดโน้ตบุ๊ก' : 'เปิดโทรศัพท์');
    $('#phoneClose').title = lapOn() ? 'พับโน้ตบุ๊ก (Esc)' : 'เก็บโทรศัพท์ (Esc)';
    $('#phoneClose').setAttribute('aria-label', lapOn() ? 'พับโน้ตบุ๊ก' : 'เก็บโทรศัพท์');
    Office.setCover(lapOn() && open);
    Office.setLaptopOpen(lapOn() && open);
  }
  LAPTOP_MQ.addEventListener('change', lapLabels);
  Office.onLapHere = lapLabels;
  lapLabels();
  $('#side').dataset.tab = 'team';
  // via 'laptop' = opened at the notebook itself (E or a click on it)
  function toggleSide(hide, via) {
    if (!hide) followTask.close();
    if (hide && state.chatWith && state.chatVia === 'phone') closeChat();
    const app = $('#app');
    if (!hide && (app.classList.contains('side-hidden') || via === 'laptop')) {
      const lap = via === 'laptop' || Office.laptopHere();
      if (lap !== app.classList.contains('lap') && state.chatWith && state.chatVia === 'phone') closeChat();
      app.classList.toggle('lap', lap);
    }
    app.classList.toggle('side-hidden', hide);
    try { localStorage.setItem('ao.phone', hide ? '0' : '1'); } catch { /* ignore */ }
    lapLabels();
    if (!hide) { hidePhoneNotif(); $('#lapWhere').textContent = Office.laptopWhere(); }
    if (!phoneMode()) setTimeout(() => Office.resize(), 0);
    placePermits();
  }
  // full screen (Android Chrome; iPhone Safari has no API for this, so the button hides itself)
  if (!document.fullscreenEnabled) $('#fsBtn').remove();
  else $('#fsBtn').addEventListener('click', () => {
    if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
    else document.documentElement.requestFullscreen({ navigationUI: 'hide' }).catch(() => {});
  });
  $('#sideToggle').addEventListener('click', () => toggleSide(!$('#app').classList.contains('side-hidden')));
  $('#phoneBtn').addEventListener('click', () => toggleSide(false));
  $('#phoneClose').addEventListener('click', () => toggleSide(true));
  // the phone starts put away (side-hidden is in the markup, so it never flashes open on load);
  // the page fades in once the office has actually been painted (building the static cache takes a moment)
  let revealing = false;
  function reveal(force) {
    if (!document.body.classList.contains('booting')) return;
    const show = () => requestAnimationFrame(() => requestAnimationFrame(() => {
      bootStep('done', '');
      document.body.classList.remove('booting');   // the splash fades out over the office (style in index.html)
      let v = null; try { v = localStorage.getItem('ao.view'); } catch { /* 2.5D */ }
      if (v === '3d') setTimeout(() => setView('3d'), 900);   // last time it was 3D: the camera comes down once the page is up
      setTimeout(() => startStandup(false), 1500);
      setTimeout(() => { const s = $('#splash'); if (s) s.remove(); }, 1200);
    }));
    if (force) return show();
    if (revealing) return;
    revealing = true;
    (function wait() {
      if (Office.cache && Office.drawnVer === Office.worldVer) return show();
      setTimeout(wait, 30);
    })();
  }
  /* the start-up screen stays until the office is really painted, also behind the lock: after the PIN it shows what is
     happening (each step is a real one) instead of an empty background */
  const BOOT_STEPS = [['key', 'ยืนยันตัวตน', 'กำลังตรวจสิทธิ์เข้าใช้งาน'], ['link', 'เชื่อมต่อ', 'กำลังเชื่อมต่อออฟฟิศ'], ['data', 'รับข้อมูล', 'กำลังรับข้อมูลทีมและงาน'], ['world', 'ประกอบออฟฟิศ', 'กำลังประกอบออฟฟิศ']];
  const boot = { step: '', at: 0, since: Date.now(), hold: null, facts: '' };
  const booting = () => document.body.classList.contains('booting');
  function bootEl() {
    const sp = $('#splash');
    if (!sp) return null;
    let el = sp.querySelector('.bt');
    if (el) return el;
    sp.classList.add('spl-live');
    el = document.createElement('div');
    el.className = 'bt';
    el.setAttribute('role', 'status');
    el.innerHTML = '<div class="bt-now"><b id="btTitle"></b><span id="btSub"></span></div><div class="bt-bar"><i id="btFill"></i></div><ol class="bt-steps">' + BOOT_STEPS.map(([k, n]) => '<li data-s="' + k + '"><em></em><span>' + n + '</span></li>').join('') + '</ol>';
    sp.appendChild(el);
    return el;
  }
  function bootStep(step, sub) {
    if (!booting() || !bootEl()) return;
    const order = BOOT_STEPS.map((x) => x[0]), at = step === 'done' ? order.length : order.indexOf(step), was = boot.step === 'done' ? order.length : order.indexOf(boot.step);
    if (at >= 0 && (step === 'key' || at >= was)) boot.step = step;
    if (sub !== undefined) boot.facts = sub;
    const now = boot.step === 'done' ? order.length : Math.max(0, order.indexOf(boot.step));
    performance.mark('ao-boot-' + (boot.step || 'key'));
    $$('.bt-steps li').forEach((li, i) => { li.classList.toggle('done', i < now); li.classList.toggle('on', i === now); });
    $('#btFill').style.transform = 'scaleX(' + (now >= order.length ? 1 : (now + 0.55) / order.length) + ')';
    $('#btTitle').textContent = now >= order.length ? 'พร้อมแล้ว' : BOOT_STEPS[now][2];
    $('#btSub').textContent = boot.facts;
  }
  // the snapshot builds the office in one go: let "กำลังประกอบออฟฟิศ" reach the screen first, keeping every message in order
  function bootMessage(m) {
    if (boot.hold) { boot.hold.push(m); return; }
    if (m.t !== 'snapshot' || !booting()) { handle(m); return; }
    boot.at = Date.now();
    const rooms = (m.config.rooms || []).length, open = (m.tickets || []).filter((t) => t.status !== 'done').length;
    bootStep('world', m.agents.length + ' คน · ' + rooms + ' ห้อง · ' + open + ' งานเปิดอยู่');
    boot.hold = [m];
    let went = false;
    const go = () => {
      if (went) return;
      went = true;
      const q = boot.hold;
      boot.hold = null;
      q.forEach((x) => { try { handle(x); } catch (e) { console.error(e); } });
    };
    requestAnimationFrame(() => requestAnimationFrame(go));
    setTimeout(go, 120);   // a hidden tab has no frames
  }
  // never an endless screen once the data is here; before that, say it is still trying
  (function bootGuard() {
    setTimeout(() => {
      if (!booting()) return;
      if (lk.on) return bootGuard();
      if (!state.config) {
        if (Date.now() - boot.since > 6000) bootStep(boot.step || 'link', state.ws && state.ws.readyState === 1 ? 'เซิร์ฟเวอร์ตอบช้า ยังรอข้อมูลอยู่…' : 'ยังเชื่อมต่อไม่ได้ กำลังลองใหม่…');
        return bootGuard();
      }
      if (Date.now() - boot.at < 8000) return bootGuard();
      reveal(true);
    }, 1000);
  })();
  // turning a phone sideways switches to the full-screen office with the pocket phone put away
  PHONE_MQ.addEventListener('change', () => {
    $('#app').classList.add('side-hidden');
    setTimeout(() => { Office.resize(); if (state.chatWith) setChatInset(); }, 60);
  });
  window.addEventListener('keydown', (e) => {
    if (e.code !== 'KeyP' || e.ctrlKey || e.metaKey || e.altKey || !phoneMode()) return;
    const t = e.target;
    if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable) || document.querySelector('dialog[open]')) return;
    e.preventDefault();
    toggleSide(!$('#app').classList.contains('side-hidden'));
  });
  window.addEventListener('keydown', (e) => {
    const t = e.target;
    if (e.key === '?' && !(t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable)) && !document.querySelector('dialog[open]') && state.config) { e.preventDefault(); openSettings('help'); }
  });
  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && phoneMode() && !state.chatWith && !document.querySelector('dialog[open]') && !$('#app').classList.contains('side-hidden')) toggleSide(true);
  });
  // a notification slides out of the phone while it is put away
  let notifTimer = null;
  function hidePhoneNotif() { const n = $('#phoneNotif'); n.classList.remove('show'); clearTimeout(notifTimer); notifTimer = setTimeout(() => { n.hidden = true; }, 250); }
  function phoneNotify(icon, text, tab) {
    if (!phoneMode() || !$('#app').classList.contains('side-hidden') || replay.on) return;
    const n = $('#phoneNotif');
    n.innerHTML = `<span class="pn-ico">${icon}</span><span class="pn-txt"><b>${esc(state.config ? state.config.office.name : 'Deskside Office')}</b>${esc(text)}</span>`;
    n.onclick = () => { toggleSide(false); if (tab) showTab(tab); };
    n.hidden = false;
    requestAnimationFrame(() => n.classList.add('show'));
    $('#phoneBtn').classList.remove('buzz'); void $('#phoneBtn').offsetWidth; $('#phoneBtn').classList.add('buzz');
    clearTimeout(notifTimer);
    notifTimer = setTimeout(hidePhoneNotif, 4200);
  }
  function renderPhoneBadge() {
    const n = (Number($('#ticketBadge').textContent) || 0) + (Number($('#feedBadge').textContent) || 0) + (state.permits ? state.permits.size : 0);
    $('#phoneBadge').textContent = n ? (n > 99 ? '99+' : String(n)) : '';
  }

  /* ================= roster ================= */

  // the team tab is the phone's chat app: who needs you and who is working first, then the latest conversations
  const lastTalk = (a) => {
    const log = state.logs[a.id] || [];
    for (let i = log.length - 1; i >= 0; i--) {
      const e = log[i];
      if (['result', 'error', 'task', 'ask-q', 'plan-ready', 'guest', 'to-guest', 'handoff-q'].includes(e.kind) && (e.text || e.kind === 'ask-q' || e.kind === 'plan-ready')) return e;
    }
    return null;
  };
  const rosterRank = (a) => ([...state.permits.values()].some((p) => p.agentId === a.id) || needsYou(a.id) ? 3 : a.status === 'working' ? 2 : 0);
  const CALL_ICON = '<svg viewBox="0 0 24 24"><path d="M6.6 3.5 9 3l1.6 4.2-1.9 1.4a11 11 0 0 0 6.7 6.7l1.4-1.9L21 15l-.5 2.4A2.4 2.4 0 0 1 18 19.4 15.5 15.5 0 0 1 4.6 6a2.4 2.4 0 0 1 2-2.5z" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/></svg>';
  function renderRoster() {
    const ul = $('#roster');
    ul.innerHTML = '';
    const all = [...state.agents.values()];
    renderTeamSummary();
    if (!all.length) { ul.innerHTML = '<li class="empty">ยังไม่มีพนักงาน กด ＋ ด้านบนเพื่อเพิ่มคนแรก</li>'; return; }
    all.sort((x, y) => rosterRank(y) - rosterRank(x) || ((lastTalk(y) || {}).ts || 0) - ((lastTalk(x) || {}).ts || 0));
    for (const a of all) {
      const li = document.createElement('li');
      li.innerHTML = `<button class="member" type="button" data-id="${esc(a.id)}">
        <span class="face"><img alt=""><i></i></span>
        <span class="m-main"><span class="m-top"><span class="m-name"></span><span class="m-ai"></span><span class="m-role"></span><span class="m-time"></span></span><span class="m-act"><em></em><span></span></span></span>
        <span class="m-side"></span><span class="m-bar"><i></i></span></button>`;
      li.firstElementChild.addEventListener('click', () => openChat(a.id, 'phone'));
      if (voiceOk) li.insertAdjacentHTML('beforeend', `<button type="button" class="m-call" data-call="${esc(a.id)}" title="โทรหา ${esc(a.name)}" aria-label="โทรหา ${esc(a.name)}">${CALL_ICON}</button>`);
      ul.appendChild(li);
      renderRosterItem(a, li);
    }
    teamFilter();
  }
  function teamFilter() {
    const q = ($('#teamSearch').value || '').trim().toLowerCase();
    $$('#roster .member').forEach((b) => {
      const a = state.agents.get(b.dataset.id);
      b.parentElement.hidden = !!q && !!a && !`${a.name} ${a.role || ''} ${a.id} ${roomName(a.room)}`.toLowerCase().includes(q);
    });
  }
  $('#teamSearch').addEventListener('input', teamFilter);
  $('#roster').addEventListener('click', (e) => { const b = e.target.closest('[data-call]'); if (b) startCall(b.dataset.call); });
  $('#teamStories').addEventListener('click', (e) => { const b = e.target.closest('[data-story]'); if (b) openChat(b.dataset.story, 'phone'); });
  function renderTeamSummary() {
    const all = [...state.agents.values()];
    const busy = all.filter((a) => a.status === 'working').length;
    const asking = state.permits ? state.permits.size : 0;
    $('#teamSummary').innerHTML = `<h3>ทีม</h3><span class="ts-sub">${all.length} คน · ${busy ? `<span class="ts-busy"><i></i>${busy} กำลังทำงาน</span>` : 'ทุกคนว่าง'}${asking ? ` · <span class="ts-ask">${asking} รอคุณ</span>` : ''}</span>`;
    // "stories": everyone as a ring, lit while they work or wait for you
    const html = all.map((a) => {
      const asks = [...state.permits.values()].some((p) => p.agentId === a.id) || !!needsYou(a.id);
      const ring = asks ? 'ask' : statusKey(a);
      return `<button type="button" class="story" data-story="${esc(a.id)}" data-s="${ring}" style="--ag:${esc(a.look.shirt)}" title="${esc(a.name)} · ${esc(statusText(a))}"><span class="st-ring"><img src="${avatarURL(a.look)}" alt=""></span><span class="st-name">${esc(a.name)}</span></button>`;
    }).join('');
    const box = $('#teamStories');
    if (box.dataset.html !== html) { box.innerHTML = html; box.dataset.html = html; }
    renderWsRail();
  }
  function renderRosterItem(a, li) {
    if (!a) return;
    li = li || ($(`#roster .member[data-id="${CSS.escape(a.id)}"]`) || {}).parentElement;
    if (!li) return renderRoster();
    const btn = li.firstElementChild;
    const s = statusKey(a);
    const asking = [...state.permits.values()].some((p) => p.agentId === a.id);
    btn.classList.toggle('active', a.id === state.chatWith);
    btn.dataset.s = asking ? 'ask' : s;
    // who needs you or works moves up the list: re-sort when that changes
    const rank = String(rosterRank(a));
    if (btn.dataset.rank && btn.dataset.rank !== rank) { clearTimeout(renderRosterItem.t); renderRosterItem.t = setTimeout(renderRoster, 400); }
    btn.dataset.rank = rank;
    btn.style.setProperty('--ag', a.look.shirt);
    const img = li.querySelector('img');
    const src = avatarURL(a.look);
    if (img.getAttribute('src') !== src) img.src = src;
    li.querySelector('.m-name').textContent = a.name;
    const mai = li.querySelector('.m-ai');
    if (mai.dataset.p !== (a.provider || 'claude')) { mai.dataset.p = a.provider || 'claude'; mai.innerHTML = aiLogo(mai.dataset.p, 'xs'); mai.title = aiName(mai.dataset.p); }
    li.querySelector('.m-role').innerHTML = esc(a.role || '') + (a.ws ? ` <span class="m-ws" style="--ph:${a.ws.hue}">${esc(a.ws.name)}</span>` : '');
    const ico = asking ? ic('hand') : s === 'working' ? ACT_ICON[a.activity] || ic('sliders') : s === 'meeting' ? ic('calendar') : s === 'error' ? ic('alert') : '';
    li.querySelector('.m-act em').innerHTML = ico;
    // the preview line: what they do now, else the last thing said
    const last = lastTalk(a), firstLine = (t) => String(t || '').replace(/[#*`>_]/g, '').split('\n').find((l) => l.trim()) || '';
    const preview = asking ? 'รอคุณอนุญาต'
      : s === 'working' ? `${ACT_TEXT[a.activity] || 'กำลังทำงาน'}…`
      : s !== 'idle' ? statusText(a)
      : last ? (last.kind === 'task' || last.kind === 'to-guest' ? 'คุณ: ' : '') + (last.kind === 'ask-q' ? 'มีคำถามถึงคุณ' : last.kind === 'plan-ready' ? 'ส่งแผนมาให้ดู' : last.kind === 'handoff-q' ? 'ถามว่าให้ทำต่อเลยไหม' : firstLine(last.text))
      : statusText(a);
    li.querySelector('.m-act span').textContent = preview + (a.queued ? ` · คิว +${a.queued}` : '');
    li.querySelector('.m-time').textContent = last ? (last.ts >= dayKey(Date.now()) ? clock(last.ts) : new Date(last.ts).toLocaleDateString('th-TH', { day: 'numeric', month: 'short' })) : '';
    const n = openTickets(a.id).length, alert = needsYou(a.id);
    li.querySelector('.m-side').innerHTML = (alert ? `<span class="m-alert" title="มีงานรอคุณตรวจหรือติดปัญหา">${alert}</span>` : '') + (n ? `<span class="m-count" title="งานที่ยังไม่เสร็จ">${n} งาน</span>` : '') + (a.heavy ? `<span class="m-heavy" title="บทสนทนายาว ${kTok(a.ctx)} tokens ทุกข้อความอ่านซ้ำทั้งหมด เปิดแชทแล้วกดล้างความจำ">${ic('chip')} ${kTok(a.ctx)}</span>` : '');
    // progress of the ticket they're on (or a soft running stripe)
    const task = a.current && state.tasks.get(a.current);
    const tk = task && task.ticketId && state.tickets.get(task.ticketId);
    const bar = li.querySelector('.m-bar');
    bar.hidden = s !== 'working';
    bar.classList.toggle('indef', !(tk && tk.checklist.length));
    bar.firstElementChild.style.width = tk && tk.checklist.length ? `${Math.round((tk.checklist.filter((c) => c.done).length / tk.checklist.length) * 100)}%` : '';
    renderTeamSummary();
  }

  const kTok = (n) => ((n = n || 0) < 1000 ? String(n) : n < 10000 ? `${(n / 1000).toFixed(1)}k` : `${Math.round(n / 1000)}k`);
  const MODEL_SHORT = { '': 'ค่าเริ่มต้น', fable: 'Fable', opus: 'Opus', sonnet: 'Sonnet', haiku: 'Haiku' };
  const modelLabel = (m) => MODEL_SHORT[m || ''] || m;
  // the model the next run of this kind gets; a summary in progress means it starts fresh with the wanted one
  function nextModel(a, kind) {
    const m = a && a.models && a.models[kind];
    if (!m) return null;
    const task = a.current && state.tasks.get(a.current);
    const compacting = !!(task && task.mode === 'compact');
    return { use: compacting ? m.want : m.use, want: m.want, kept: !compacting && m.use !== m.want, compacting };
  }
  const keptWhy = (a) => `บทสนทนา${a.ctx ? `ยาว ${kTok(a.ctx)} tokens` : 'เดิมยังค้างอยู่'}`;
  /* ================= chat (one place for talking) ================= */

  const chatHome = { parent: $('#chat').parentNode, next: $('#chat').nextSibling };
  // via 'office' (walked up to them, clicked them) or 'phone' (the team list); unsaid = the phone when it is out
  function openChat(id, via) {
    if (!state.agents.has(id)) return;
    followTask.close();
    via = via || (phoneMode() && !$('#app').classList.contains('side-hidden') ? 'phone' : 'office');
    if (state.chatWith !== id && attach.list.length) clearAttach();
    if (talk.on && talk.agent !== id) setTalk(false);
    state.chatWith = id;
    state.chatVia = via;
    renderChatRef();   // an attached reference belongs to one chat
    state.selected = id;
    const el = $('#chat');
    el.classList.toggle('mode-phone', via === 'phone');
    el.classList.toggle('mode-dlg', via !== 'phone');
    el.classList.remove('expanded');
    if (via === 'phone') {
      const scr = $('.phone-screen');
      if (el.parentNode !== scr) scr.appendChild(el);
      if ($('#app').classList.contains('side-hidden')) toggleSide(false);
      if (splitOn() && state.tab !== 'team') showTab('team');
      Office.setTalking(null);
      document.body.classList.remove('chatting');
      Office.setInset(0);
    } else {
      if (el.parentNode !== chatHome.parent) chatHome.parent.insertBefore(el, chatHome.next);
      if (SMALL_MQ.matches || lapOn()) toggleSide(true);   // the phone on a small screen, or the notebook, would cover the box
      Office.setTalking(id);
      document.body.classList.add('chatting');
    }
    Office.select(id);
    el.hidden = false;
    if (via !== 'phone') setChatInset();
    $$('#roster .member').forEach((b) => b.classList.toggle('active', b.dataset.id === id));
    renderChat(true);
    setTimeout(() => $('#chatText').focus(), 30);
  }
  function closeChat() {
    if (talk.on) setTalk(false);
    state.chatWith = null;
    Office.setTalking(null);
    $('#chat').hidden = true;
    $('#chat').classList.remove('expanded');
    $('#chatMore').hidden = true;
    document.body.classList.remove('chatting');
    Office.setInset(0);
    $$('#roster .member').forEach((b) => b.classList.remove('active'));
    $('#chatText').blur();
  }
  // keep the person you talk to above the floating conversation
  function setChatInset() {
    const stage = $('.stage');
    Office.setInset(stage.clientHeight * (PORTRAIT_MQ.matches ? 0.42 : 0.32));
  }
  window.addEventListener('resize', () => { if (state.chatWith && state.chatVia !== 'phone') setChatInset(); });
  // the dialogue box's choices: 1–9 when you are not typing
  window.addEventListener('keydown', (e) => {
    if (!state.chatWith || state.chatVia === 'phone' || e.ctrlKey || e.metaKey || e.altKey || !/^[1-9]$/.test(e.key) || typingTarget(e) || document.querySelector('dialog[open]')) return;
    const b = $$('#chat .chat-chips button')[Number(e.key) - 1];
    if (b) { e.preventDefault(); b.click(); }
  });
  $('#chatExpand').addEventListener('click', () => { $('#chat').classList.toggle('expanded'); renderThread(true); });
  const chatPicker = setupModelSelect($('#chatModel'), $('#chatEffort'));
  $('#chatMoreBtn').addEventListener('click', (e) => {
    e.stopPropagation();
    $('#chatMore').hidden = !$('#chatMore').hidden;
    if (!$('#chatMore').hidden) renderChatHead();
    else chatPicker.clear();
  });
  document.addEventListener('click', (e) => {
    const m = $('#chatMore');
    if (!m.hidden && !e.target.closest('#chatMore')) { m.hidden = true; chatPicker.clear(); }
  });

  function renderGuestPop() {
    const a = state.agents.get(state.chatWith);
    if (!a) return;
    const on = new Set(a.guests || []);
    $('#guestPop').innerHTML = `<h5>ชวนเข้าแชทกับ ${esc(a.name)}</h5><p>หลัง ${esc(a.name)} ตอบทุกครั้ง คนที่ชวนจะได้เห็นคำสั่ง คำตอบ และไฟล์ที่แก้ แล้วช่วยดูตามตำแหน่งของตัวเอง</p>`
      + [...state.agents.values()].filter((g) => g.id !== a.id).map((g) => `<label class="gp-row"><input type="checkbox" class="switch" data-g="${esc(g.id)}"${on.has(g.id) ? ' checked' : ''}><img src="${avatarURL(g.look)}" alt="" style="border-color:${esc(g.look.shirt)}"><span><b>${esc(g.name)}</b><small>${esc(g.role || '')}</small></span></label>`).join('');
  }
  $('#chatGuests').addEventListener('click', (e) => { if (!e.target.closest('#chatGuestBtn')) return; e.stopPropagation(); const p = $('#guestPop'); p.hidden = !p.hidden; if (!p.hidden) renderGuestPop(); });
  $('#guestPop').addEventListener('change', (e) => {
    const box = e.target.closest('[data-g]');
    if (!box) return;
    const guests = [...$$('#guestPop [data-g]')].filter((x) => x.checked).map((x) => x.dataset.g);
    if (guests.length > 3) { box.checked = false; toast('ชวนได้สูงสุด 3 คน', 'error'); return; }
    send({ t: 'chat-guests', agentId: state.chatWith, guests });
  });
  document.addEventListener('click', (e) => { const p = $('#guestPop'); if (!p.hidden && !e.target.closest('#guestPop, #chatGuests')) p.hidden = true; });
  // under a guest's answer: send it to the host to fix, or answer the guest
  $('#thread').addEventListener('click', (e) => {
    const relay = e.target.closest('[data-relay]'), men = e.target.closest('[data-mention]');
    if (relay) {
      const entry = (state.logs[state.chatWith] || []).find((x) => x.id === relay.dataset.relay);
      if (entry) { send({ t: 'task', agentId: state.chatWith, text: `${entry.fromName} ตรวจแล้วฝากมา ช่วยแก้ตามนี้:\n${entry.text}` }); relay.disabled = true; }
    } else if (men) {
      const g = state.agents.get(men.dataset.mention);
      const t = $('#chatText');
      if (g) { t.value = `@${g.name} `; t.focus(); t.dispatchEvent(new Event('input')); }
    }
  });
  function renderChat(full) {
    renderChatHead();
    renderChatTickets();
    renderThread(full);
  }
  function renderChatHead() {
    const a = state.agents.get(state.chatWith);
    if (!a) return closeChat();
    $('#chatFollow').hidden = !a.current || !!replay.on;
    const pic = state.chatVia === 'phone' ? avatarURL(a.look) : portraitURL(a.look);
    if ($('#chatAvatar').getAttribute('src') !== pic) $('#chatAvatar').src = pic;
    $('#chat').style.setProperty('--ag', a.look.shirt);
    $('#chatName').textContent = a.name;
    $('#chatRole').textContent = `${a.role || 'สมาชิกทีม'} ห้อง ${roomName(a.room)}`;
    const cw = $('#chatWs');
    cw.hidden = !a.ws;
    if (a.ws) {
      cw.style.setProperty('--ph', a.ws.hue);
      cw.textContent = a.ws.name;
      cw.title = `ทำงานที่ ${a.ws.path} (ไม่แตะโปรเจกต์) กดเพื่อให้กลับมาทำที่โปรเจกต์`;
    }
    const st = $('#chatStatus');
    st.textContent = statusText(a);
    st.dataset.s = statusKey(a);
    const alternate = a.provider && a.provider !== 'claude';
    const profile = state.config.providers[a.provider];
    $('#chatProvider').textContent = alternate ? profile.label : 'โมเดล';
    if (!$('#chatMore').hidden) chatPicker.set(a.provider, a.model || '', a.effort || '', true);
    $('#chatTestRow').hidden = !!alternate || !a.isQA;
    $('#chatTest').value = a.testMode ? '1' : '';
    $('#chatTTag').hidden = !(a.isQA && a.testMode);
    $('#chatStop').hidden = a.status !== 'working';
    $('#chatReset').disabled = !a.hasSession || a.status === 'working';
    $('#chatCompact').disabled = !!alternate || $('#chatReset').disabled;
    const guests = (a.guests || []).map((g) => state.agents.get(g)).filter(Boolean);
    $('#chatText').placeholder = guests.length ? `คุยกับ ${a.name} · @${a.name} = คุยเฉพาะ ${a.name} · @${guests[0].name} = ถาม ${guests[0].name}` : `คุยหรือสั่งงาน ${a.name}`;
    $('#chatGuests').innerHTML = guests.map((g) => `<img src="${avatarURL(g.look)}" alt="${esc(g.name)}" title="${esc(g.name)} ร่วมแชทอยู่" style="border-color:${esc(g.look.shirt)}">`).join('') + `<button type="button" class="cg-add" id="chatGuestBtn" title="ชวนเพื่อนร่วมทีมเข้าแชท" aria-label="ชวนเพื่อนร่วมทีมเข้าแชท"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M5 12h14" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/></svg></button>`;
    if (!$('#guestPop').hidden) renderGuestPop();
    const open = openTickets(a.id).length;
    const spent = state.usage.filter((u) => u.agentId === a.id && u.ts >= dayKey(Date.now())).reduce((n, u) => n + u.cost, 0);
    $('#chatStats').innerHTML = `<span><b>${open}</b> งานค้าง</span>${spent ? `<span><b>$${spent.toFixed(2)}</b> วันนี้</span>` : ''}${a.ctx ? `<span title="ขนาดบทสนทนาที่อ่านซ้ำทุกข้อความ"><b>${kTok(a.ctx)}</b> tokens</span>` : ''}`;
    const nm = nextModel(a, 'chat');
    const tag = $('#chatMTag');
    tag.hidden = !nm;
    if (nm) {
      tag.innerHTML = aiLogo(a.provider || 'claude', 'xs') + esc(alternate ? [aiName(a.provider), a.model].filter(Boolean).join(' · ') : modelLabel(nm.use) + (nm.kept ? ' (ใช้ต่อ)' : ''));
      tag.classList.toggle('kept', nm.kept);
      tag.title = nm.kept ? `แชทตั้งไว้ให้ใช้ ${modelLabel(nm.want)} แต่${keptWhy(a)} จึงใช้ ${modelLabel(nm.use)} ต่อเพื่อไม่ให้แคชหาย` : 'โมเดลที่ข้อความถัดไปจะใช้';
    }
    const heavy = $('#chatHeavy');
    const kept = !!(nm && nm.kept);
    heavy.hidden = !a.heavy && !kept;
    if (!heavy.hidden) {
      heavy.firstElementChild.textContent = kept
        ? `แชทจะใช้ ${modelLabel(nm.use)} ต่อ แทน ${modelLabel(nm.want)} เพราะ${keptWhy(a)}`
        : `บทสนทนายาว ${kTok(a.ctx)} tokens แล้ว${a.sessionCost ? ` (ใช้ไป $${a.sessionCost.toFixed(2)})` : ''} ทุกข้อความจะอ่านซ้ำทั้งหมด`;
      $('#chatHeavyReset').disabled = $('#chatHeavyCompact').disabled = a.status === 'working';
    }
    renderQuick(a);
    renderChatLive(a);
  }
  // what they are doing right now, in a card that stays above the conversation
  const ACT_ICON = { type: ic('pencil'), read: ic('book'), run: ic('play'), think: ic('thought'), plan: ic('list'), delegate: ic('send'), talk: ic('message'), ask: ic('hand') };
  function renderChatLive(a) {
    const box = $('#chatLive');
    const working = a.status === 'working' && a.current;
    box.hidden = !working;
    if (!working) return renderDesk(a);
    const task = state.tasks.get(a.current);
    const tk = task && task.ticketId && state.tickets.get(task.ticketId);
    const done = tk ? tk.checklist.filter((c) => c.done).length : 0;
    const total = tk ? tk.checklist.length : 0;
    const ch = a.lastChange && task && a.lastChange.taskId === task.id ? a.lastChange : null;
    box.innerHTML = `<div class="live-ico" data-act="${esc(a.activity || '')}">${ACT_ICON[a.activity] || ic('sliders')}</div>
      <div class="live-main">
        <div class="live-what">${esc(ACT_TEXT[a.activity] || 'กำลังทำงาน')}${tk ? ` · <span>#${tk.no} ${esc(tk.title)}</span>` : ''}</div>
        <div class="live-detail">${esc(actSay(a.activityText) || 'กำลังอ่านงาน')}</div>
        ${total ? `<div class="live-prog"><i style="width:${Math.round((done / total) * 100)}%"></i></div>` : ''}
      </div>
      ${ch ? `<button type="button" class="live-diff" data-task="${esc(ch.taskId)}"><b>${esc(ch.file.split('/').pop())}</b><span><span class="plus">+${ch.add}</span> <span class="minus">−${ch.del}</span></span></button>` : ''}`;
    const b = $('.live-diff', box);
    if (b) b.addEventListener('click', () => openDiff({ taskId: b.dataset.task }));
    renderDesk(a);
  }

  /* ---- the desk (chat design F): the screen of the person you talk to, next to the chat ----
     A laptop: its own panel left of the phone (#chatDesk, fixed). A phone: a card under the chat's head (in #chatLive).
     Shows while they work, or for 15 minutes after their last change. Files: the task's changeset (diff-get, refetched
     when a new change arrives); the command: the task's trace (live over the WebSocket). */
  const desk = { sets: new Map(), loading: new Set(), file: '', fold: false, timer: 0, shut: '' };
  const deskOff = () => localStorage.getItem('ao.desk') !== 'on';   // Live mode: off unless switched on (3 ธ.ค. 2026)
  const DESK_KEEP = 15 * 60000;
  function deskSoon() { clearTimeout(desk.timer); desk.timer = setTimeout(() => { const a = state.agents.get(state.chatWith); if (a) renderDesk(a); }, 120); }
  async function deskLoad(taskId, ts) {
    const key = taskId + '|' + ts;
    if (desk.sets.has(key) || desk.loading.has(key)) return;
    desk.loading.add(key);
    const r = await requestDir({ t: 'diff-get', taskId });
    desk.loading.delete(key);
    desk.sets.set(key, (r && r.sets && r.sets[0]) || null);
    deskSoon();
  }
  function deskFiles(cs) {
    const by = new Map();
    for (const it of (cs && cs.items) || []) {
      const f = by.get(it.rel) || { rel: it.rel, add: 0, del: 0, hunks: [], ts: 0 };
      f.add += it.add; f.del += it.del; f.hunks.push(...(it.hunks || [])); f.ts = Math.max(f.ts, it.ts || 0);
      by.set(it.rel, f);
    }
    return [...by.values()].sort((x, y) => y.ts - x.ts);
  }
  // the last change of a file, cut to the lines around what changed (n rows at most)
  function deskHunk(f, n) {
    const h = f.hunks[f.hunks.length - 1];
    if (!h) return '';
    const lines = h.lines;
    let last = lines.length - 1;
    while (last > 0 && lines[last][0] === ' ') last--;
    const end = Math.min(lines.length, last + 3), start = Math.max(0, end - n);
    let o = h.oldStart, nn = h.newStart;
    for (let i = 0; i < start; i++) { const t = lines[i][0]; if (t !== '+') o++; if (t !== '-') nn++; }
    return hunkHTML({ oldStart: o, newStart: nn, lines: lines.slice(start, end) }, f.rel).replace(/<div class="hh">[^<]*<\/div>/, '').replace(/class="dl add"(?![\s\S]*class="dl add")/, 'class="dl add caret"');
  }
  function renderDesk(a) {
    const small = matchMedia('(max-width: 1100px)').matches;   // narrower: no room beside the phone, the desk is a card in the chat
    let pane = $('#chatDesk');
    if (!pane) { pane = document.createElement('aside'); pane.id = 'chatDesk'; pane.className = 'desk'; pane.setAttribute('aria-label', 'จอของคนที่คุยด้วย'); pane.hidden = true; document.body.appendChild(pane);
      pane.addEventListener('click', deskClick); $('#chatLive').addEventListener('click', deskClick); }
    const chat = $('#chat');
    const phoneChat = chat && !chat.hidden && chat.classList.contains('mode-phone');
    const working = a.status === 'working' && a.current;
    const task = state.tasks.get(working ? a.current : (a.lastChange && a.lastChange.taskId));
    const recent = a.lastChange && Date.now() - (a.lastChange.ts || 0) < DESK_KEEP;
    deskToggleBtn();
    const shutKey = a.id + '|' + (task ? task.id : '') + '|' + ((a.lastChange && a.lastChange.ts) || 0);
    const show = phoneChat && task && (working || recent) && !$('#app').classList.contains('lap-here') && !deskOff() && desk.shut !== shutKey;
    desk.key = shutKey;
    pane.hidden = !show || small;
    $('#app').classList.toggle('desk-on', !!show && !small);
    if (!show) return;
    // the files they changed in this task
    // the last change: this task's, or (before this task edits anything) the one before, while it is recent
    const ch = a.lastChange && (a.lastChange.taskId === task.id || recent) ? a.lastChange : null;
    const cid = ch ? ch.taskId : task.id, prev = ch && ch.taskId !== task.id;
    const key = cid + '|' + (ch ? ch.ts : 0);
    if (ch && !desk.sets.has(key)) deskLoad(cid, ch.ts);
    const cs = ch ? desk.sets.get(key) || [...desk.sets.entries()].filter(([k]) => k.startsWith(cid + '|')).map(([, v]) => v).pop() : null;
    const files = deskFiles(cs);
    if (!files.some((f) => f.rel === desk.file)) desk.file = files.length ? files[0].rel : '';
    const base = (p) => p.split('/').pop(), dupName = (p) => files.filter((x) => base(x.rel) === base(p)).length > 1;
    const tabName = (p) => (dupName(p) ? p.split('/').slice(-2).join('/') : base(p));
    const f = files.find((x) => x.rel === desk.file);
    // the last command they ran (the trace comes live; a task opened later loads it once)
    const tr = trc.cache.get(task.id);
    if (!tr && !trc.loading.has(task.id)) loadTrace(task.id);
    const cmd = tr && [...tr.steps].reverse().find((x) => x.kind === 'bash' && x.in && x.in.cmd);
    const outTail = cmd && cmd.out ? cmd.out.split('\n').map((l) => l.trimEnd()).filter(Boolean).slice(-3) : [];
    const cmdHTML = cmd ? `<div class="dk-cmd ${cmd.st}"><div class="dk-cmd-h"><code>$ ${esc(cmd.in.cmd.split('\n')[0].slice(0, 80))}</code><span class="dk-st">${cmd.st === 'run' ? '<i class="dk-spin" aria-hidden="true"></i>กำลังรัน' : cmd.st === 'err' ? 'ไม่ผ่าน' : 'เสร็จ'}${cmd.ms ? ` · ${trSec(cmd.ms)}` : ''}</span></div>${outTail.length && cmd.st !== 'run' ? `<pre class="dk-out">${esc(outTail.join('\n'))}</pre>` : ''}</div>` : '';
    const tabs = files.length ? `<div class="dk-tabs" role="tablist" aria-label="ไฟล์ที่แก้">${files.map((x) => `<button type="button" role="tab" aria-selected="${x.rel === desk.file}" data-dk-file="${esc(x.rel)}" title="${esc(x.rel)}">${x.rel === desk.file && working && !prev ? '<i class="dk-live" aria-hidden="true"></i>' : ''}<span>${esc(tabName(x.rel))}</span><b class="plus">+${x.add}</b>${x.del ? `<b class="minus">−${x.del}</b>` : ''}</button>`).join('')}</div>` : '';
    const tall = !small && desk.h > 0;   // pulled up: every change in the file, not just the last few rows
    const body = f && (tall ? f.hunks.map((h) => hunkHTML(h, f.rel)).join('').replace(/class="dl add"(?![\s\S]*class="dl add")/, 'class="dl add caret"') : deskHunk(f, small ? 7 : 16));
    const code = f ? `${prev ? '<div class="dk-prev">แก้ล่าสุดจากงานก่อน</div>' : ''}<div class="dk-code${working && !prev ? ' live' : ''}">${body}</div>`
      : `<div class="dk-idle">${working ? 'ยังไม่ได้แก้ไฟล์ในงานนี้' : 'ยังไม่ได้แก้ไฟล์'}</div>`;
    const head = `<div class="dk-head"><span class="dk-who" style="--ag:${esc((a.look && a.look.shirt) || '#8fa3c7')}">จอของ${esc(a.name)}</span><span class="dk-now">${working ? esc(actSay(a.activityText) || 'กำลังทำงาน') : 'แก้เสร็จแล้ว ' + esc(ago(a.lastChange.ts))}</span>${small ? `<button type="button" class="dk-fold" data-dk-fold aria-expanded="${!desk.fold}" aria-label="${desk.fold ? 'แสดงจอ' : 'ย่อจอ'}">${ic(desk.fold ? 'plus' : 'x')}</button>` : `<button type="button" class="dk-fold" data-dk-shut aria-label="ปิดจอนี้" title="ปิดจอนี้ (ขึ้นใหม่เมื่อมีการแก้ครั้งต่อไป · ปิดถาวรได้ที่ ⋯ ในแชท)">${ic('x')}</button>`}</div>`;
    const acts = `<div class="dk-acts"><button type="button" class="btn ghost" data-dk-diff="${esc(task.id)}">ดูที่แก้ทั้งหมด</button>${!small ? '<button type="button" class="btn ghost" data-dk-term>เปิด terminal</button>' : ''}${working ? '<button type="button" class="btn ghost danger" data-dk-stop>หยุด</button>' : ''}</div>`;
    const html = head + (small && desk.fold ? '' : `<div class="dk-screen">${tabs}${code}${cmdHTML}</div>${acts}`);
    if (small) { const box = $('#chatLive'); box.hidden = false; box.classList.add('dk-in'); box.innerHTML = `<div class="desk small">${html}</div>`; }
    else {
      $('#chatLive').classList.remove('dk-in');
      const old = $('.dk-code', pane), same = old && desk.shownFile === desk.file + '|' + tall, top = old ? old.scrollTop : 0;
      pane.innerHTML = '<div class="dk-grip" data-dk-grip title="ลากขึ้นเพื่อขยายจอ · ดับเบิลคลิก = สูงสุด/คืนขนาดเดิม"></div>' + html;
      deskSize(pane);
      const box = $('.dk-code', pane);
      if (box && tall) { if (same) box.scrollTop = top; else { const c = $('.dl.caret', box) || $$('.dl.add', box).pop(); if (c) box.scrollTop = c.offsetTop - box.clientHeight / 2; } }
      desk.shownFile = desk.file + '|' + tall;
    }
  }
  // pull the laptop desk up into the space above it (drag the top edge); the height stays in ao.deskH
  desk.h = Number(localStorage.getItem('ao.deskH')) || 0;
  const deskMaxH = () => Math.max(260, innerHeight - 70);
  function deskSize(pane) {
    const h = desk.h > 0 ? Math.min(desk.h, deskMaxH()) : 0;
    pane.classList.toggle('tall', h > 0);
    pane.style.height = h ? h + 'px' : '';
  }
  function deskSetH(h, save) {
    desk.h = h > 0 ? Math.round(Math.min(h, deskMaxH())) : 0;
    if (save) { if (desk.h) localStorage.setItem('ao.deskH', desk.h); else localStorage.removeItem('ao.deskH'); }
    const a = state.agents.get(state.chatWith); if (a) renderDesk(a);
  }
  document.addEventListener('pointerdown', (e) => {
    const g = e.target.closest && e.target.closest('#chatDesk [data-dk-grip]');
    if (!g || e.button !== 0) return;
    e.preventDefault();
    const pane = $('#chatDesk'), y0 = e.clientY, h0 = pane.getBoundingClientRect().height;
    let h = h0;
    pane.classList.add('dragging');
    const move = (ev) => { h = Math.max(220, Math.min(deskMaxH(), h0 + (y0 - ev.clientY))); pane.style.height = h + 'px'; pane.classList.add('tall'); };
    const up = () => { removeEventListener('pointermove', move); removeEventListener('pointerup', up); pane.classList.remove('dragging'); if (Math.abs(h - h0) > 3) deskSetH(h, true); else deskSize(pane); };
    addEventListener('pointermove', move); addEventListener('pointerup', up);
  });
  document.addEventListener('dblclick', (e) => {
    if (!e.target.closest || !e.target.closest('#chatDesk [data-dk-grip]')) return;
    deskSetH(desk.h > 0 ? 0 : deskMaxH(), true);
  });
  function deskToggleBtn() {
    const tools = $('.chat-tools');
    if (!tools) return;
    let b = $('#chatDeskTg');
    if (!b) {
      b = document.createElement('button'); b.type = 'button'; b.id = 'chatDeskTg'; b.className = 'live-sw'; b.setAttribute('role', 'switch');
      b.title = 'โหมด Live: เปิดแล้วจอโค้ดของพนักงานขึ้นข้างแชทตอนแก้ไฟล์ (ไฟล์ที่แก้และคำสั่งล่าสุด) ปิด = แชทปกติ';
      b.innerHTML = 'Live<span class="sw" aria-hidden="true"></span>';
      b.addEventListener('click', () => { localStorage.setItem('ao.desk', deskOff() ? 'on' : 'off'); desk.shut = ''; const a = state.agents.get(state.chatWith); if (a) renderChatLive(a); });
      tools.prepend(b);
    }
    b.setAttribute('aria-checked', String(!deskOff()));
  }
  function deskClick(e) {
    const t = e.target.closest('[data-dk-file], [data-dk-fold], [data-dk-shut], [data-dk-diff], [data-dk-term], [data-dk-stop]');
    if (!t) return;
    const a = state.agents.get(state.chatWith);
    if (t.dataset.dkFile) { desk.file = t.dataset.dkFile; if (a) renderDesk(a); }
    else if (t.hasAttribute('data-dk-fold')) { desk.fold = !desk.fold; if (a) renderDesk(a); }
    else if (t.hasAttribute('data-dk-shut')) { desk.shut = desk.key || ''; if (a) renderDesk(a); }
    else if (t.dataset.dkDiff) openDiff({ taskId: t.dataset.dkDiff });
    else if (t.hasAttribute('data-dk-term')) $('#chatTerm').click();
    else if (t.hasAttribute('data-dk-stop') && a) send({ t: 'stop', agentId: a.id });
  }

  function renderChatTickets() {
    const a = state.agents.get(state.chatWith);
    if (!a) return;
    const list = openTickets(a.id);
    const box = $('#chatTickets');
    box.innerHTML = list.slice(0, 6).map((t) => `<button type="button" class="tchip" data-id="${t.id}">${stChip(t.status)}<span>#${t.no} ${esc(t.title)}</span></button>`).join('');
    $$('.tchip', box).forEach((b) => b.addEventListener('click', () => { state.ticketView = b.dataset.id; showTab('tickets'); }));
    renderQuick(a);
  }
  function renderQuick(a) {
    const quick = $('#chatQuick');
    quick.innerHTML = '';
    const add = (label, fn) => { const b = document.createElement('button'); b.type = 'button'; b.textContent = label; b.addEventListener('click', fn); quick.appendChild(b); };
    const q = chatQueue(a);
    if (q) {
      add(q.left ? `คิว ${q.done}/${q.list.length}` : `คิวเสร็จ ${q.list.length}/${q.list.length}`, () => {
        if (qOpen.has(a.id)) qOpen.delete(a.id); else qOpen.add(a.id);
        renderThread(qOpen.has(a.id));
        renderQuick(a);
      });
      quick.lastChild.classList.add('q-chip');
      quick.lastChild.classList.toggle('on', qOpen.has(a.id));
      quick.lastChild.title = 'ดูงานที่รอคิวและที่ทำเสร็จแล้ว';
    }
    const open = openTickets(a.id);
    if (open.length) add(`ขออัปเดต #${open[0].no}`, () => send({ t: 'ticket-ask', id: open[0].id }));
    else add('ตอนนี้ทำอะไรอยู่', () => send({ t: 'task', agentId: a.id, text: 'ตอนนี้ทำอะไรอยู่บ้าง สรุปสั้นๆ' }));
    add('มอบหัวข้องาน', () => openTicketDialog(null, a.id));
    // saved commands: fill the chat box, the boss reads it and sends
    for (const c of (state.config.commands || []).filter((x) => !(x.agents || []).length || x.agents.includes(a.id))) {
      add(`${c.label}`, () => fillChat(cmdText(c.text)));
      quick.lastChild.classList.add('qcmd');
      quick.lastChild.title = 'ใส่ข้อความลงช่องแชท (ยังไม่ส่ง)';
    }
    add('＋', () => openCmdDialog());
    quick.lastChild.classList.add('qcmd-add');
    quick.lastChild.title = 'คำสั่งที่บันทึกไว้: เพิ่ม แก้ ลบ';
  }
  const cmdText = (t) => String(t).replaceAll('{project}', state.config.workspace || '').replaceAll('{memory}', state.config.memoryDir || '');
  function fillChat(text) {
    const box = $('#chatText');
    box.value = text;
    box.dispatchEvent(new Event('input', { bubbles: true }));   // grows the box and redraws the @mention highlight
    box.focus();
    box.setSelectionRange(text.length, text.length);
  }

  /* ================= saved commands ================= */
  let cmdEdit = null;   // id being edited, '' = new
  function openCmdDialog() {
    cmdEdit = null;
    renderCmdList();
    scForm(null);
    $('#scDialog').showModal();
  }
  function renderCmdList() {
    const list = state.config.commands || [];
    $('#scList').innerHTML = list.map((c) => `<li class="${c.id === cmdEdit ? 'on' : ''}"><button type="button" data-id="${esc(c.id)}"><b>${esc(c.label)}</b><i class="sc-for">${esc(whoText(c.agents))}</i><span>${esc(c.text.slice(0, 90))}</span></button></li>`).join('')
      || '<li class="empty">ยังไม่มีคำสั่ง กด "คำสั่งใหม่" เพื่อเพิ่ม</li>';
    $$('#scList button').forEach((b) => b.addEventListener('click', () => scForm(list.find((c) => c.id === b.dataset.id))));
  }
  const whoText = (ids) => {
    const names = (ids || []).filter((id) => state.agents.has(id)).map((id) => agentName(id));
    return names.length ? `เฉพาะ ${names.join(', ')}` : 'ทุกคน';
  };
  const pickedWho = () => $$('#scWho input:checked').map((x) => x.value);
  // tick the people who may use it; none ticked = everyone
  function renderWho(ids) {
    const on = new Set(ids || []);
    $('#scWho').innerHTML = [...state.agents.values()].map((a) => `<label class="sc-pick"><input type="checkbox" value="${esc(a.id)}"${on.has(a.id) ? ' checked' : ''}><span><b>${esc(a.name)}</b><small>${esc(a.role || '')}</small></span></label>`).join('');
    const sum = () => { $('#scWhoSum').textContent = whoText(pickedWho()); };
    $$('#scWho input').forEach((x) => x.addEventListener('change', sum));
    sum();
  }
  function scForm(c) {
    cmdEdit = c ? c.id : '';
    const f = $('#scForm');
    renderWho(c ? c.agents : []);
    f.label.value = c ? c.label : '';
    f.text.value = c ? c.text : ($('#chatText').value.trim() || '');
    $('#scDel').hidden = !c;
    $('#scFormTitle').textContent = c ? `แก้ "${c.label}"` : 'คำสั่งใหม่';
    renderCmdList();
    f.label.focus();
  }
  const saveCmds = (list) => send({ t: 'save-commands', commands: list });
  $('#scNew').addEventListener('click', () => scForm(null));
  $('#scClose').addEventListener('click', () => $('#scDialog').close());
  $('#scDel').addEventListener('click', async () => {
    const c = (state.config.commands || []).find((x) => x.id === cmdEdit);
    if (!c || !(await ask({ title: `ลบคำสั่ง "${c.label}"?`, ok: 'ลบ', danger: true }))) return;
    saveCmds(state.config.commands.filter((x) => x.id !== c.id));
    $('#scDialog').close();
  });
  $('#scForm').addEventListener('submit', (e) => {
    e.preventDefault();
    const f = e.target, label = f.label.value.trim(), text = f.text.value.trim();
    if (!label || !text) return;
    const list = (state.config.commands || []).slice();
    const i = list.findIndex((x) => x.id === cmdEdit);
    const agents = pickedWho();
    if (i >= 0) list[i] = { ...list[i], label, text, agents };
    else list.push({ id: '', label, text, agents });
    if (saveCmds(list)) $('#scDialog').close();
  });

  // where the conversation Claude remembers starts over (reset, summary, lost or moved session)
  const RESET_TEXT = /^เริ่มบทสนทนาใหม่/;
  const newSession = (e) => !!e.newSession || (e.kind === 'result' && e.mode === 'compact') || (e.kind === 'system' && RESET_TEXT.test(e.text || ''));
  function buildThread(logs) {
    const items = [];
    /* the steps of each run, found by its taskId. A message sent while another still runs is logged (its line) at once and
       waits in the queue: the first run's steps and reply come after it. Taking "a new line = the last run is over" showed
       the first as "หยุดกลางคัน" while it still worked (user 22 Dec 2026). Lines without a taskId (older logs) go to the
       newest group, as before */
    const open = [];   // { steps, key }
    const going = (id) => { const t = id && state.tasks.get(id); return !!t && (t.status === 'running' || t.status === 'queued'); };
    // runs whose answer comes further down: not over where another message's line comes between (the thread is drawn again
    // from the whole log, when the first one is done already)
    const ends = new Set(logs.filter((e) => e.taskId && ['result', 'error', 'ask-q', 'plan-ready'].includes(e.kind)).map((e) => e.taskId));
    const over = (g) => !going(g.key) && !ends.has(g.key);
    const groupOf = (e) => {
      let g = e.taskId ? open.find((x) => x.key === e.taskId) : open[open.length - 1];
      if (!g) { g = { steps: [], key: e.taskId || null }; open.push(g); }
      return g;
    };
    const take = (e) => { const g = e.taskId ? open.find((x) => x.key === e.taskId) : open[open.length - 1]; if (g) open.splice(open.indexOf(g), 1); return g; };
    for (const e of logs) {
      if (e.kind === 'guest') { items.push({ type: 'guest', e }); continue; }
      if (e.kind === 'handoff-q') { items.push({ type: 'handoff', e }); continue; }
      if (e.kind === 'to-guest') { items.push({ type: 'me', e }); continue; }
      if (e.kind === 'task') {
        // runs that ended without a reply (stopped, the app restarted): their steps stay here, marked; ones still going stay open
        for (const g of open.slice()) if (over(g)) { if (g.steps.length) items.push({ type: 'live', steps: g.steps, key: g.key, stale: true }); open.splice(open.indexOf(g), 1); }
        items.push({ type: 'me', e });
        open.push({ steps: [], key: e.taskId || e.id });
      } else if (['text', 'tool', 'plan', 'warn', 'permit', 'permit-done', 'thought'].includes(e.kind)) {
        groupOf(e).steps.push(e);
      } else if (e.kind === 'ask-q' || e.kind === 'plan-ready' || e.kind === 'result' || e.kind === 'error') {
        const g = take(e);
        items.push({ type: e.kind === 'ask-q' ? 'ask' : e.kind === 'plan-ready' ? 'plan' : 'reply', e, steps: g ? g.steps : [], key: (g && g.key) || e.taskId || e.id });
      } else if (e.kind === 'system' && e.memo) {
        // the quiet compact is done: what it wrote on the way (older versions logged it) is not a run still going
        for (const g of open.slice()) if (over(g)) open.splice(open.indexOf(g), 1);
        items.push({ type: 'evt', e });
      } else if (!(e.kind === 'system' && RESET_TEXT.test(e.text || ''))) {
        items.push({ type: 'evt', e });
      }
      if (newSession(e)) items.push({ type: 'div', e });
    }
    // what is still open: the run going now (its live card); a message waiting its turn has no card (the queue shows it)
    const many = open.length > 1;
    for (const g of open) {
      const t = g.key && state.tasks.get(g.key);
      if (t && t.status === 'queued' && !g.steps.length) continue;
      items.push({ type: 'live', steps: g.steps, key: g.key, stale: many && !going(g.key) });
    }
    return items;
  }
  function guestLiveHTML(host) {
    // one card per guest: what they work on now (or the first that waits); the rest of their line is in the queue list
    const shown = new Set();
    const live = [...state.tasks.values()].filter((t) => t.guestOf === host.id && (t.status === 'running' || t.status === 'queued'))
      .sort((x, y) => (x.status === 'running' ? 0 : 1) - (y.status === 'running' ? 0 : 1) || (x.createdAt || 0) - (y.createdAt || 0))
      .filter((t) => !shown.has(t.agentId) && shown.add(t.agentId));
    return live.map((t) => {
      const g = state.agents.get(t.agentId);
      if (!g) return '';
      return `<li class="msg-ag guest" style="--ag:${esc(g.look.shirt)}"><img class="av" src="${avatarURL(g.look)}" alt="" style="border-color:${esc(g.look.shirt)}"><div class="card live"><div class="card-head"><b>${esc(g.name)}</b><span class="g-tag">${esc(g.role || 'ร่วมแชท')}</span></div><div class="live-row"><span class="typing"><i></i><i></i><i></i></span><span class="now">${t.status === 'queued' ? 'รอคิว' : esc((g.activityText || 'กำลังดูงาน').slice(0, 60))}</span></div></div></li>`;
    }).join('');
  }
  /* ---- the queue of a chat: everything the person and their guests have to do, ticked off as it is done ----
     A run of work (2+ tasks) is remembered from the first task that waits until all of it is over, so finished ones
     stay in the list with a tick; the list goes 5 minutes after the last one ended, or when new work starts after it */
  const qRuns = new Map();     // host agentId → { ids: [], over: 0 }
  const qOpen = new Set();     // host agentIds whose list is open
  const qActive = (t) => t && (t.status === 'running' || t.status === 'queued');
  function chatQueue(host) {
    const mine = [...state.tasks.values()].filter((t) => qActive(t) && !t.auto && (t.guestOf === host.id || (t.agentId === host.id && !t.guestOf)))
      .sort((x, y) => (x.createdAt || 0) - (y.createdAt || 0));
    let run = qRuns.get(host.id);
    if (run && mine.length && run.ids.every((id) => !qActive(state.tasks.get(id)))) run = null;   // new work after a finished run
    if (!run) { if (!mine.length) return null; run = { ids: [], over: 0 }; qRuns.set(host.id, run); }
    for (const t of mine) if (!run.ids.includes(t.id)) run.ids.push(t.id);
    const list = run.ids.map((id) => state.tasks.get(id)).filter(Boolean);
    const left = list.filter(qActive).length;
    if (left) run.over = 0;
    else if (!run.over) run.over = Date.now();
    if (list.length < 2 || (run.over && Date.now() - run.over > 5 * 60000)) return null;
    return { list, done: list.filter((t) => t.status === 'done').length, left };
  }
  function queueCardHTML(host) {
    if (!qOpen.has(host.id)) return '';
    const q = chatQueue(host);
    if (!q) return '';
    const mark = (t) => t.status === 'done' ? '<span class="q-mk ok">✓</span>'
      : t.status === 'running' ? '<span class="q-mk run"><i></i><i></i><i></i></span>'
      : t.status === 'queued' ? '<span class="q-mk wait"></span>'
      : '<span class="q-mk off">–</span>';
    const note = (t) => t.status === 'running' ? 'กำลังทำ' : t.status === 'queued' ? 'รอ' : t.status === 'done' ? 'เสร็จแล้ว' : t.status === 'stopped' ? 'หยุดแล้ว' : 'ไม่สำเร็จ';
    const many = new Set(q.list.map((t) => t.agentId)).size > 1;   // names only when guests share the line
    const rows = q.list.map((t) => {
      const who = many && state.agents.get(t.agentId);
      const text = String(t.text || '').replace(/^\(โหมด[^)]*\)\s*/, '').split('\n').find((l) => l.trim()) || '';
      return `<li class="q-row ${esc(t.status)}">${mark(t)}<div class="q-txt">${who ? `<b>${esc(who.name)}</b>` : ''}<span>${esc(text.slice(0, 120))}</span></div><small>${note(t)}</small></li>`;
    }).join('');
    return `<li class="msg-queue"><div class="q-card"><div class="q-head"><b>คิวงาน</b><span>${q.left ? `เสร็จ ${q.done} จาก ${q.list.length}` : `เสร็จครบ ${q.list.length} งาน`}</span><button type="button" class="q-x" data-q-close aria-label="ปิด">✕</button></div><ol class="q-list">${rows}</ol></div></li>`;
  }
  /* ---- the live card: what the agent is doing this moment ----
     The server sends `pulse` from the CLI's partial messages: the phase (wait · think · write · tool · run), how long it
     has been in it, and the words while it writes. The thinking itself comes back blank from Claude Code, so the card
     shows when and how long it thinks, never invented thoughts. Pulses patch the card in place (no thread redraw);
     a new step redraws it, and the looping animations take a delay from the clock so they don't jump on a redraw. */
  const pulses = new Map();   // agentId → { taskId, ph, t0, n, text, tool }
  const nxSeen = new Set();   // steps already shown, so only new ones slide in
  const secs = (ms) => (ms < 60000 ? `${(ms / 1000).toFixed(ms < 10000 ? 1 : 0)} วิ` : `${Math.floor(ms / 60000)} นาที ${Math.round((ms % 60000) / 1000)} วิ`);
  const mmss = (ms) => { const s = Math.max(0, Math.floor(ms / 1000)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
  const NX_PH = {
    start: ['รับเรื่องแล้ว', 'กำลังอ่านที่สั่ง'], queue: ['รอคิวแป๊บนึง', 'ทำงานก่อนหน้าอยู่'], wait: ['กำลังคิดต่อ', 'ดูผลที่ได้อยู่'],
    think: ['กำลังคิด', 'ขอคิดแป๊บนึงนะ'], write: ['กำลังพิมพ์', ''], tool: ['กำลังลงมือ', ''], run: ['กำลังลงมือ', ''], permit: ['รอคุณอนุญาตอยู่', ''],
  };
  const NX_VERB = { Read: 'อ่านไฟล์', Grep: 'ค้นโค้ด', Glob: 'หาไฟล์', Edit: 'แก้ไฟล์', MultiEdit: 'แก้ไฟล์', Write: 'เขียนไฟล์', NotebookEdit: 'แก้ notebook', Bash: 'รันคำสั่ง', WebFetch: 'เปิดเว็บ', WebSearch: 'ค้นเว็บ', Task: 'ส่งผู้ช่วยไปค้น', Agent: 'ส่งผู้ช่วยไปค้น', TodoWrite: 'วางแผนงาน', ToolSearch: 'หาเครื่องมือ' };
  const nxVerb = (tool) => NX_VERB[tool] || (/code_(map|search|impact)/.test(tool) ? 'ดูแผนที่โค้ด' : /history/.test(tool) ? 'ค้นประวัติงาน' : `ใช้ ${String(tool).replace(/^mcp__([^_]+)__/, '$1 › ')}`);
  const nxText = (t) => String(t || '').replace(/\[\[[\s\S]*?\]\]/g, '').replace(/\[\[[\s\S]*$/, '').replace(/\[\s*$/, '').replace(/[*_`#>]/g, '').trim();
  function nxPhase(a, it, tsk) {
    const last = it.steps[it.steps.length - 1];
    if (tsk && tsk.status === 'queued') return { ph: 'queue' };
    if (last && last.kind === 'permit') return { ph: 'permit', sub: `${last.tool} ${last.text}` };
    const p = pulses.get(a.id);
    const lastTool = last && last.kind === 'tool' ? last : null;
    if (p && p.taskId === it.key) {
      const sub = p.ph === 'tool' || p.ph === 'run' ? `${nxVerb(p.tool)}${p.ph === 'run' && lastTool && lastTool.tool === p.tool ? ` · ${lastTool.text}` : ''}` : '';
      // done writing, the words still on the card: it stays "typing" until the reply takes its place (going to
      // "thinking" for that moment made the card flicker between the two)
      return { ...p, ph: p.ph === 'wait' && nxText(p.text) ? 'write' : p.ph, sub };
    }
    if (!last) return { ph: 'start', t0: tsk && tsk.startedAt };
    if (lastTool) return { ph: 'run', tool: lastTool.tool, sub: `${nxVerb(lastTool.tool)} · ${lastTool.text}` };
    return { ph: 'wait' };
  }
  function nxStepHTML(s, current) {
    const fresh = !nxSeen.has(s.id || s.ts) ? ' new' : '';
    nxSeen.add(s.id || s.ts);
    if (s.kind === 'tool') return `<li class="nx-s tool k-${esc(s.tk || 'tool')}${current ? ' cur' : ''}${fresh}"><span class="nx-ic">${TR_ICON[s.tk] || ic('sliders')}</span><span class="nx-v">${esc(nxVerb(s.tool))}</span><span class="nx-x">${esc(s.text)}</span><span class="nx-ok">${current ? '<i class="nx-spin"></i>' : '✓'}</span></li>`;
    if (s.kind === 'thought') return `<li class="nx-s thought${fresh}"><span class="nx-ic">${ic('thought')}</span><span class="nx-v">คิด ${secs(s.ms)}</span><span class="nx-bar" style="--w:${Math.min(100, 12 + s.ms / 300)}%"></span></li>`;
    if (s.kind === 'plan') {
      const td = s.todos || [], done = td.filter((x) => x.status === 'completed').length, cur = td.find((x) => x.status === 'in_progress');
      return `<li class="nx-s plan${fresh}"><span class="nx-ic">${ic('list')}</span><span class="nx-v">แผน ${done}/${td.length}</span><span class="nx-x">${esc(cur ? cur.text : done === td.length ? 'ครบทุกข้อ' : '')}</span><span class="nx-prog" style="--w:${td.length ? (done / td.length) * 100 : 0}%"></span></li>`;
    }
    if (s.kind === 'warn') return `<li class="nx-s warn${fresh}"><span class="nx-ic">${ic('alert')}</span><span class="nx-x">${esc(s.text.slice(0, 160))}</span></li>`;
    if (s.kind === 'text') return `<li class="nx-s said${fresh}"><span class="nx-ic">❝</span><span class="nx-x">${esc(nxText(s.text).slice(0, 180))}</span></li>`;
    return '';
  }
  function liveCardHTML(a, it, tsk) {
    const p = nxPhase(a, it, tsk);
    const [title, sub0] = NX_PH[p.ph] || NX_PH.wait;
    const text = nxText(p.text);
    // the words just written stay in the box: the same words as the last step would show twice
    let steps = it.steps;
    if (text && steps.length && steps[steps.length - 1].kind === 'text') steps = steps.slice(0, -1);
    const shown = steps.filter((s) => ['tool', 'thought', 'plan', 'warn', 'text'].includes(s.kind)).slice(-3);
    const lastIdx = shown.length - 1;
    const tl = shown.map((s, k) => nxStepHTML(s, k === lastIdx && s.kind === 'tool' && (p.ph === 'run' || p.ph === 'permit'))).join('');
    const started = (tsk && tsk.startedAt) || (it.steps[0] && it.steps[0].ts) || Date.now();
    const ad = `-${((Date.now() % 6000) / 1000).toFixed(2)}s`;
    return `<div class="card live nx ph-${p.ph}" data-nx="${esc(it.key || '')}" style="--ad:${ad}">
      <div class="nx-head">
        <span class="nx-dots orb on" aria-hidden="true"><i></i><i></i><i></i></span>
        <div class="nx-ttl"><b class="nx-ph">${title}</b><span class="nx-sub">${esc(p.sub || sub0)}</span></div>
        <span class="nx-clock"><span class="nx-pt" data-t0="${p.t0 || ''}">${p.t0 ? secs(Date.now() - p.t0) : ''}</span><span class="nx-tt" data-t0="${started}">${mmss(Date.now() - started)}</span></span>
      </div>
      ${tl ? `<ol class="nx-tl">${tl}</ol>` : ''}
      <div class="nx-stream"${text ? '' : ' hidden'}><p><span class="nx-words">${esc((typer.has(it.key) && typer.get(it.key).target === text ? typer.get(it.key).shown : text))}</span><span class="nx-caret"></span></p></div>
      ${stepsHTML(it.steps, it.key, 'ทุกขั้นตอน')}
    </div>`;
  }
  // a pulse: patch the open card in place
  function onPulse(m) {
    pulses.set(m.agentId, { taskId: m.taskId, ph: m.ph, t0: Date.now() - (m.el || 0), n: m.n, text: m.text || '', tool: m.tool || '' });
    if (m.agentId !== state.chatWith) return;
    const card = document.querySelector(`#thread .nx[data-nx="${CSS.escape(m.taskId)}"]`);
    if (!card) return;
    const a = state.agents.get(m.agentId), tsk = state.tasks.get(m.taskId);
    const items = buildThread(state.logs[m.agentId] || []);
    const it = items.reverse().find((x) => x.type === 'live' && x.key === m.taskId);
    if (!a || !it) return;
    const p = nxPhase(a, it, tsk);
    const [title, sub0] = NX_PH[p.ph] || NX_PH.wait;
    const phChanged = !card.classList.contains(`ph-${p.ph}`);
    if (phChanged) {
      card.className = card.className.replace(/\bph-\w+/, `ph-${p.ph}`);
      card.querySelector('.nx-ph').textContent = title;
      // the tool it was running has come back
      if (p.ph !== 'run' && p.ph !== 'permit') for (const li of card.querySelectorAll('.nx-s.cur')) { li.classList.remove('cur'); li.querySelector('.nx-ok').textContent = '✓'; }
    }
    card.querySelector('.nx-sub').textContent = p.sub || sub0;
    const pt = card.querySelector('.nx-pt');
    pt.dataset.t0 = p.t0 || '';
    pt.textContent = p.t0 ? secs(Date.now() - p.t0) : '';
    const st = card.querySelector('.nx-stream'), text = nxText(p.text);
    st.hidden = !text;
    if (text) { st.querySelector('.nx-words').textContent = typerSet(m.taskId, text).shown; nxFit(st); }
    if (chatStick.on) $('#thread').scrollTop = $('#thread').scrollHeight;
  }
  /* ---- smooth typing ----
     The words come in a pulse every 220 ms; shown as they come they jump in chunks. The live card types them out a few
     letters a frame instead (faster when it falls behind). The reply then shows whole at once, in the card's place. */
  const calmMQ = matchMedia('(prefers-reduced-motion: reduce)');
  // the top fades only once the words run past it (a short answer's first line stays bright)
  function nxFit(st) { if (st) st.classList.toggle('ovf', st.scrollHeight > st.clientHeight + 2); }
  const typer = new Map();   // taskId → { shown, target } of the live card's words
  let typerRaf = 0;
  function typerSet(taskId, target) {
    let f = typer.get(taskId);
    if (!f) typer.set(taskId, (f = { shown: '', target: '' }));
    if (!target.startsWith(f.shown)) {
      let cp = 0;
      while (cp < f.shown.length && cp < target.length && f.shown[cp] === target[cp]) cp++;
      // only the end changed: a [[tag]] being written showed its "[" and was then cut off (starting over from the
      // first word here was the reply typing itself out a second time)
      if (cp && cp >= f.shown.length - 12) f.shown = target.slice(0, cp);
      else {
        // the server keeps only the last 700 letters, so the window slides on; or a new block of words began
        const tail = f.shown.slice(-52, -12), i = tail.length >= 8 ? target.lastIndexOf(tail) : -1;
        f.shown = i >= 0 ? target.slice(0, i + tail.length) : '';
      }
    }
    f.target = target;
    if (calmMQ.matches) f.shown = target;
    else if (!typerRaf && f.shown.length < target.length) typerRaf = requestAnimationFrame(typerTick);
    return f;
  }
  function typerTick() {
    typerRaf = 0;
    let more = false;
    for (const [id, f] of typer) {
      const left = f.target.length - f.shown.length;
      if (left <= 0) continue;
      f.shown = f.target.slice(0, f.shown.length + Math.max(1, Math.ceil(left / 12)));
      if (f.shown.length < f.target.length) more = true;
      const el = document.querySelector(`#thread .nx[data-nx="${CSS.escape(id)}"] .nx-words`);
      if (el) { el.textContent = f.shown; nxFit(el.closest('.nx-stream')); }
    }
    if (more) typerRaf = requestAnimationFrame(typerTick);
  }
  const typedLast = new Map();   // taskId → the words its live card had typed when the run ended
  setInterval(() => {
    const cards = document.querySelectorAll('#thread .nx');
    if (!cards.length) return;
    const t = Date.now();
    for (const c of cards) {
      const pt = c.querySelector('.nx-pt'), tt = c.querySelector('.nx-tt');
      if (pt && pt.dataset.t0) pt.textContent = secs(t - Number(pt.dataset.t0));
      if (tt && tt.dataset.t0) tt.textContent = mmss(t - Number(tt.dataset.t0));
    }
  }, 500);

  function stepsHTML(steps, key, label) {
    if (!steps.length) return '';
    const li = steps.map((s) => {
      // a tool call: click to see what exactly ran and what came back (the work log, see "work log" below)
      if (s.kind === 'tool' && s.taskId && s.step) {
        const open = trc.open.has(s.step), st = open ? traceStep(s.taskId, s.step) : null;
        return `<li class="tl-li k-${esc(s.tk || 'tool')}${open ? ' open' : ''}"><button type="button" class="tl-row" data-trace-task="${esc(s.taskId)}" data-trace-step="${esc(s.step)}"><span class="tl-ic">${TR_ICON[s.tk] || ic('sliders')}</span><span class="tool">${esc(s.tool.replace(/^mcp__([^_]+)__/, '$1 › '))}</span><span class="txt">${esc(s.text)}</span><span class="tl-more">${open ? '▴' : '▾'}</span></button>${open ? (st ? traceHTML(st, true) : '<div class="tr-step"><pre class="tr-out">กำลังโหลด…</pre></div>') : ''}</li>`;
      }
      if (s.kind === 'tool') return `<li><span class="tool">${esc(s.tool)}</span><span class="txt">${esc(s.text)}</span></li>`;
      if (s.kind === 'plan') return `<li class="todo">${(s.todos || []).map((x) => `${x.status === 'completed' ? '✓' : x.status === 'in_progress' ? '◐' : '○'} ${esc(x.text)}`).join('<br>')}</li>`;
      if (s.kind === 'warn') return `<li class="warn">${esc(s.text.slice(0, 200))}</li>`;
      if (s.kind === 'permit') return `<li class="ask">ขออนุญาต <span class="tool">${esc(s.tool)}</span><span class="txt">${esc(s.text)}</span></li>`;
      if (s.kind === 'permit-done') return `<li class="${s.allow ? 'ok' : 'warn'}">${s.allow ? '✓' : '✕'} ${esc(s.text || (s.allow ? 'อนุญาต' : 'ไม่อนุญาต'))}</li>`;
      if (s.kind === 'thought') return `<li class="thought">คิด ${secs(s.ms)}</li>`;
      return `<li class="think">${esc(s.text.length > 220 ? s.text.slice(0, 220) + '…' : s.text)}</li>`;
    }).join('');
    const count = { think: 0, read: 0, type: 0, run: 0, plan: 0 };
    for (const s of steps) {
      if (s.kind === 'thought') count.think++;
      else if (s.kind === 'plan') count.plan++;
      else if (s.kind === 'tool') { const k = /^(Edit|Write|MultiEdit|NotebookEdit)$/.test(s.tool) ? 'type' : s.tool === 'Bash' ? 'run' : 'read'; count[k]++; }
    }
    const icons = Object.entries(count).filter(([, n]) => n).map(([k, n]) => `<span class="si si-${k}">${ACT_ICON[k]}${n}</span>`).join('');
    const term = steps.some((s) => s.taskId) ? `<button type="button" class="tl-term" data-term-task="${esc(steps.find((s) => s.taskId).taskId)}" title="ดูทุกคำสั่งและผลลัพธ์แบบ terminal">terminal</button>` : '';
    return `<details class="steps" data-key="${esc(key)}" ${state.openSteps.has(key) ? 'open' : ''}><summary>${label || 'ขั้นตอน'}${icons}${term}</summary><ul>${li}</ul></details>`;
  }
  // the conversation follows the newest message (also while the reply grows, the live card appears or pictures load)
  // until you scroll up to read; scrolling back to the bottom follows again
  const chatStick = { on: true, auto: 0 };
  // the 5-hour quota under a reply (Claude, or Codex for a Codex reply): where it stands after the reply and how far it moved
  // since the reply started. Read ~20 s after the run ends (log-patch), so it may say "…" for a moment
  function replyQuota(e) {
    if (!e.qWait && e.q1 == null) return '';
    const who = e.provider === 'codex' ? 'ChatGPT' : 'Claude';
    if (e.q1 == null && Date.now() - e.ts > 3 * 60000) return '';   // the quota could not be read: say nothing
    if (e.q1 == null) return `<span class="msg-q" title="กำลังอ่านโควตา ${who} รอบ 5 ชั่วโมง">5 ชม. …</span>`;
    const d = e.q0 != null ? e.q1 - e.q0 : null;
    const moved = d == null ? '' : d > 0 ? ` (+${d}%)` : ' (+&lt;1%)';
    return `<span class="msg-q" title="โควตา ${who} รอบ 5 ชั่วโมง ใช้ไป ${e.q1}% หลังคำตอบนี้${d == null ? '' : ` ขยับ ${Math.max(0, d)}% ระหว่างที่ทำ (รวมงานอื่นและการใช้ ${who} ที่อื่นในช่วงเดียวกัน)`}">5 ชม. ${e.q1}%${moved}</span>`;
  }
  function renderThread(forceBottom) {
    const a = state.agents.get(state.chatWith);
    if (!a) return;
    const ol = $('#thread');
    const nearBottom = chatStick.on || ol.scrollHeight - ol.scrollTop - ol.clientHeight < 90;
    const items = buildThread(state.logs[a.id] || []).slice(-60);
    const face = `<img class="av" src="${avatarURL(a.look)}" alt="">`;
    $('#chat').style.setProperty('--ag', (a.look && a.look.shirt) || '#8fa3c7');
    const me = state.config ? `<img class="av" src="${avatarURL(state.config.player.look)}" alt="">` : '';
    const STATUS_ICON = { done: '✓', review: ic('eye'), doing: ic('clock'), blocked: ic('alert') };
    if (!items.length) {
      ol.innerHTML = `<li class="empty">เริ่มคุยกับ ${esc(a.name)} ได้เลย<br>สั่งงาน ถามความคืบหน้า หรือมอบหัวข้องานก็ได้</li>`;
    } else {
      ol.innerHTML = items.map((it) => {
        if (it.type === 'me') {
          const e = it.e;
          const from = e.kind === 'to-guest' ? `<span class="from">ถึง ${esc(e.toName)}</span>` : e.from && e.from !== 'user' ? `<span class="from">จาก ${esc(e.fromName)}</span>` : e.call ? '<span class="from">ทางโทรศัพท์</span>' : e.fromCall ? '<span class="from">📞 งานที่สั่งทางโทรศัพท์</span>' : '';
          const pics = e.images && e.images.length ? `<div class="msg-imgs n${Math.min(e.images.length, 4)}">${e.images.map((im) => `<button type="button" class="msg-img" data-src="/uploads/${esc(im.id)}"><img src="/uploads/${esc(im.id)}" alt="รูปที่แนบ" loading="lazy"></button>`).join('')}</div>` : '';
          const ref = e.ref ? `<span class="from msg-ref" title="แนบสิ่งที่สั่งไว้ รายงาน และ diff ไปด้วย">อ้างอิง ${esc(e.ref)}</span>` : '';
          return `<li class="msg-me" data-k="m${esc(e.id || e.ts)}">${e.text ? copyBtn(e.text, 'คัดลอกข้อความ') : ''}<div class="bub">${from}${ref}${pics}${md(e.text)}</div>${me}</li>`;
        }
        if (it.type === 'reply') {
          const e = it.e;
          const err = e.kind === 'error';
          const task = e.taskId && state.tasks.get(e.taskId);
          const cs = task && task.changeStats;
          const badge = err ? '<span class="badge-st blocked">ไม่สำเร็จ</span>' : e.status ? `<span class="badge-st ${e.status}">${STATUS[e.status]}</span>` : '';
          return `<li class="msg-ag msg-reply"${e.taskId ? ` data-task="${esc(e.taskId)}"` : ''}>${face}<div class="ag-body"><div class="card ${err ? 'err' : ''}">
            <div class="card-head"><b>${esc(a.name)}</b></div>
            <div class="bub">${md(e.text)}</div>
            ${shotsHTML(e.shots)}
            ${(e.takes || []).map((k) => `<div class="take-chip">รับงาน: ${esc(k.title)}${k.to !== a.id ? ` → ${esc(agentName(k.to))}` : ''}</div>`).join('')}
            ${cs && cs.files ? `<button type="button" class="files" data-task="${esc(e.taskId)}">แก้ ${cs.files} ไฟล์ <span class="plus">+${cs.add}</span> <span class="minus">−${cs.del}</span><span class="go">ดู diff ›</span></button>` : ''}
            ${stepsHTML(it.steps, it.key, 'ดูสิ่งที่ทำ')}</div>
            <div class="msg-foot"><span class="time">${clock(e.ts)}</span>${badge}${replyQuota(e)}${e.text ? copyBtn(e.text, 'คัดลอกข้อความ') : ''}</div></div></li>`;
        }
        if (it.type === 'ask') {
          const e = it.e;
          const tk = e.ticketId && state.tickets.get(e.ticketId);
          const mine = tk && tk.ask && tk.ask.taskId === e.taskId;
          const badge = !mine ? '' : askPending(tk) ? '<span class="badge-st plan">รอคุณตอบ</span>' : '<span class="badge-st done">✓ ตอบแล้ว</span>';
          return `<li class="msg-ag">${face}<div class="card plan-card">
            <div class="card-head"><b>${esc(a.name)}</b><span class="time">${clock(e.ts)}</span>${badge}</div>
            ${stepsHTML(it.steps, it.key)}
            ${askDocHTML(tk, e.questions, mine)}
            ${mine && askPending(tk) ? askActsHTML(tk) : ''}</div></li>`;
        }
        if (it.type === 'handoff') {   // the work before is finished: go on with the next one?
          const e = it.e, tk = state.tickets.get(e.ticketId);
          const open = tk && handoffPending(tk) && tk.handoff.from === e.from;
          const badge = open ? (tk.handoff.later ? '<span class="badge-st review">ไว้ก่อน</span>' : '<span class="badge-st plan">รอคุณตอบ</span>') : tk && tk.handoff && tk.handoff.state === 'approved' ? '<span class="badge-st done">✓ ให้ทำต่อแล้ว</span>' : '';
          return `<li class="msg-ag">${face}<div class="card plan-card">
            <div class="card-head"><b>${esc(a.name)}</b><span class="time">${clock(e.ts)}</span>${badge}</div>
            <div class="bub">${md(e.text)}</div>
            ${open ? `<div class="actions"><button type="button" class="btn small primary" data-handoff-go="${esc(tk.id)}" ${tk.assignee ? '' : 'disabled title="เลือกคนรับผิดชอบก่อน"'}>ทำต่อเลย</button>${tk.handoff.later ? '' : `<button type="button" class="btn small ghost" data-handoff-later="${esc(tk.id)}">ไว้ก่อน</button>`}<button type="button" class="btn small ghost" data-handoff-open="${esc(tk.id)}">ดูงาน #${tk.no}</button></div>` : ''}
            </div></li>`;
        }
        if (it.type === 'guest') {   // a teammate invited into this chat
          const e = it.e, g = state.agents.get(e.from);
          const gface = g ? `<img class="av" src="${avatarURL(g.look)}" alt="" style="border-color:${esc(g.look.shirt)}">` : face;
          return `<li class="msg-ag guest" style="--ag:${esc(g ? g.look.shirt : '#8fa0c4')}">${gface}<div class="card ${e.ok === false ? 'err' : ''}">
            <div class="card-head"><b>${esc(e.fromName)}</b><span class="g-tag">${esc(g ? g.role || 'ร่วมแชท' : 'ร่วมแชท')}</span><span class="time">${clock(e.ts)}</span>${copyBtn(e.text, 'คัดลอกข้อความ')}</div>
            <div class="bub">${md(e.text)}</div>
            <div class="g-acts"><button type="button" class="btn small" data-relay="${esc(e.id)}">ส่งให้ ${esc(a.name)} แก้ตามนี้</button><button type="button" class="btn small ghost" data-mention="${esc(e.from)}">ตอบ ${esc(e.fromName)}</button></div></div></li>`;
        }
        if (it.type === 'plan') {
          const e = it.e;
          const tk = e.ticketId && state.tickets.get(e.ticketId);
          const mine = tk && tk.plan && tk.plan.taskId === e.taskId;
          const badge = !mine ? '' : tk.plan.state === 'approved' ? '<span class="badge-st done">✓ อนุมัติแล้ว</span>' : tk.plan.state === 'revise' ? '<span class="badge-st review">ขอปรับแล้ว</span>' : '<span class="badge-st plan">รออนุมัติ</span>';
          return `<li class="msg-ag">${face}<div class="card plan-card">
            <div class="card-head"><b>${esc(a.name)}</b><span class="time">${clock(e.ts)}</span>${badge}${e.text ? copyBtn(e.text, 'คัดลอกแผน') : ''}</div>
            ${stepsHTML(it.steps, it.key)}
            <div class="plan-doc">${tk ? `<div class="plan-tk">แผนงาน #${tk.no} ${esc(tk.title)}</div>` : ''}${md(e.text)}</div>
            ${mine && tk.plan.state === 'pending' ? planActsHTML(tk) : ''}</div></li>`;
        }
        if (it.type === 'div') {
          const note = it.e.mode === 'compact' ? 'จำจากบันทึกด้านบน' : it.e.kind === 'system' && RESET_TEXT.test(it.e.text || '') ? 'ไม่จำเรื่องก่อนหน้า' : '';
          return `<li class="msg-div"><span>บทสนทนาใหม่${note ? ` · ${note}` : ''} · ${clock(it.e.ts)}</span></li>`;
        }
        if (it.type === 'live') {
          // a run that was stopped ends without a reply: don't keep showing it as typing
          const tsk = state.tasks.get(it.key);
          const over = tsk ? ['stopped', 'done', 'failed'].includes(tsk.status) : a.status !== 'working';
          if (it.stale || over) return it.steps.length ? `<li class="msg-ag">${face}<div>${stepsHTML(it.steps, it.key, 'หยุดกลางคัน')}</div></li>` : '';
          return `<li class="msg-ag">${face}${liveCardHTML(a, it, tsk)}</li>`;
        }
        const e = it.e;
        if (e.kind === 'delegate') return `<li class="evt">${e.ticketId ? 'มอบงานให้' : 'ส่งให้'} <b>${esc(e.toName)}</b><span class="more">${esc(e.text)}</span></li>`;
        if (e.kind === 'split') {
          const tk = e.ticketId && state.tickets.get(e.ticketId);
          const open = tk && splitPending(tk);
          return `<li class="evt">${ic('split')} ${esc(e.text)}${open ? `<button type="button" class="dir-ok" data-split="${esc(tk.id)}">ดูและอนุมัติ</button>` : tk && tk.split ? `<span class="more">${tk.split.state === 'approved' ? '✓ ตัดสินแล้ว' : 'ขอให้แบ่งใหม่แล้ว'}</span>` : ''}</li>`;
        }
        if (e.kind === 'report') return `<li class="evt"><b>${esc(e.fromName)}</b> ${e.ok ? 'ส่งงานคืนแล้ว' : 'ทำงานที่ฝากไม่สำเร็จ'}<span class="more">${esc((e.text || '').slice(0, 400))}</span></li>`;
        if (e.kind === 'meeting') return `<li class="evt meeting">ในประชุม <b>${esc(e.title || '')}</b><span class="more">${esc(e.text)}</span></li>`;
        if (e.kind === 'add-dir') {
          const proj = state.config && (state.config.projects || []).find((p) => p.id === state.config.activeProject);
          const done = proj && (proj.addDirs || []).some((d) => d.toLowerCase() === String(e.path).toLowerCase());
          return `<li class="evt">${ic('folder')} ขอเข้าถึงโฟลเดอร์<span class="more">${esc(e.path)}</span>${done ? '<span class="more">✓ อนุญาตแล้ว</span>' : `<button type="button" class="dir-ok" data-path="${esc(e.path)}">อนุญาตแล้วให้ทำต่อ</button>`}</li>`;
        }
        return `<li class="evt">${esc(e.text)}</li>`;
      }).join('') + guestLiveHTML(a) + queueCardHTML(a);
      popNew(ol, a.id);
      $$('[data-q-close]', ol).forEach((b) => b.addEventListener('click', () => { qOpen.delete(a.id); renderThread(); renderQuick(a); }));
      $$('details.steps', ol).forEach((d) => d.addEventListener('toggle', () => { if (d.open) state.openSteps.add(d.dataset.key); else state.openSteps.delete(d.dataset.key); }));
      $$('.files', ol).forEach((b) => b.addEventListener('click', () => openDiff({ taskId: b.dataset.task })));
      bindPlanActs(ol);
      bindAskActs(ol);
      $$('.dir-ok[data-path]', ol).forEach((b) => b.addEventListener('click', () => { b.disabled = true; send({ t: 'add-dir-approve', agentId: a.id, path: b.dataset.path }); }));
      $$('.dir-ok[data-split]', ol).forEach((b) => b.addEventListener('click', () => openReview(b.dataset.split)));
      $$('[data-handoff-go]', ol).forEach((b) => b.addEventListener('click', () => { b.disabled = true; handoffGo(b.dataset.handoffGo); }));
      $$('[data-handoff-later]', ol).forEach((b) => b.addEventListener('click', () => { b.disabled = true; send({ t: 'chain-later', id: b.dataset.handoffLater }); }));
      $$('[data-handoff-open]', ol).forEach((b) => b.addEventListener('click', () => { state.ticketView = b.dataset.handoffOpen; showTab('tickets'); }));
      $$('.msg-img', ol).forEach((b) => b.addEventListener('click', () => showImage(b.dataset.src)));
      $$('.shot[data-src]', ol).forEach((b) => b.addEventListener('click', () => showImage(b.dataset.src)));
      $$('.shot-cmp', ol).forEach((b) => b.addEventListener('click', () => openShotCmp(b.dataset.before, b.dataset.after, b.dataset.url)));
    }
    $$('.nx-stream', ol).forEach(nxFit);
    if (forceBottom) chatStick.on = true;
    if (forceBottom || nearBottom) chatBottom();
  }
  // which messages were already on screen, per person: a redraw animates only what is new (opening a chat animates nothing)
  const msgSeen = new Map();
  function popNew(ol, id) {
    const first = !msgSeen.has(id), seen = msgSeen.get(id) || new Set();
    msgSeen.set(id, seen);
    [...ol.children].forEach((li, i) => {
      const k = li.dataset.k || (li.dataset.task ? 'r' + li.dataset.task : li.querySelector('[data-nx]') ? 'l' + li.querySelector('[data-nx]').dataset.nx : li.className + ':' + i + ':' + li.textContent.length);
      if (!seen.has(k) && !first) {
        // a reply whose words the live card just typed out takes its place as it is: sliding in again and fading the
        // same sentence in read as the answer coming twice
        const id = li.matches('.msg-reply[data-task]') ? li.dataset.task : '';
        const typed = id ? (typer.has(id) ? typer.get(id).shown : typedLast.get(id) || '') : '';
        if (id) typedLast.delete(id);
        if (!typed) li.classList.add('pop');
      }
      seen.add(k);
    });
  }
  function chatBottom() {
    const ol = $('#thread');
    chatStick.auto = performance.now();
    ol.scrollTop = ol.scrollHeight;
  }
  $('#thread').addEventListener('scroll', () => {
    if (performance.now() - chatStick.auto < 120) return;   // our own scroll, not yours
    const ol = $('#thread');
    chatStick.on = ol.scrollHeight - ol.scrollTop - ol.clientHeight < 60;
  }, { passive: true });
  $('#thread').addEventListener('load', () => { if (chatStick.on) chatBottom(); }, true);   // a picture loaded and pushed the end down
  new ResizeObserver(() => { if (chatStick.on && !$('#chat').hidden) chatBottom(); }).observe($('#thread'));

  /* ---- questions before work: answer them, or tell them to go ahead ---- */
  const askDrafts = {};
  let askFocus = null;
  function askDocHTML(tk, questions, withAnswer = true) {
    const qs = questions || (tk && tk.ask && tk.ask.questions) || [];
    return `<div class="plan-doc">${tk ? `<div class="plan-tk">ถามก่อนทำ #${tk.no} ${esc(tk.title)}</div>` : ''}<ol class="ask-qs">${qs.map((q) => `<li>${esc(q)}</li>`).join('')}</ol>${withAnswer && tk && tk.ask && tk.ask.state === 'answered' ? `<div class="ask-ans">${tk.ask.answer ? `คำตอบ: ${esc(tk.ask.answer)}` : 'ให้ลงมือเลยโดยไม่ต้องรอคำตอบ'}</div>` : ''}</div>`;
  }
  function askActsHTML(tk) {
    return `<form class="ask-form" data-ticket="${tk.id}" autocomplete="off">
        <textarea rows="2" placeholder="ตอบคำถาม (ตอบรวมกันในช่องเดียวได้)">${esc(askDrafts[tk.id] || '')}</textarea>
        <div class="ask-acts"><button type="submit" class="btn small primary">ส่งคำตอบ</button><button type="button" class="btn small" data-a="skip">ไม่ต้องถาม ทำเลย</button></div>
      </form>`;
  }
  function bindAskActs(root) {
    $$('.ask-form', root).forEach((form) => {
      const id = form.dataset.ticket;
      const ta = $('textarea', form);
      ta.addEventListener('input', () => { askDrafts[id] = ta.value; });
      ta.addEventListener('focus', () => { askFocus = id; });
      ta.addEventListener('blur', () => { if (askFocus === id) askFocus = null; });
      if (askFocus === id) { ta.focus(); ta.setSelectionRange(ta.value.length, ta.value.length); }
      const go = (skip) => {
        const text = ta.value.trim();
        if (!skip && !text) { toast('พิมพ์คำตอบก่อน', 'error'); return; }
        if (!send({ t: 'ticket-answer', id, text: skip ? '' : text, skip })) return;
        delete askDrafts[id];
        toast(skip ? 'ให้ลงมือเลยแล้ว' : 'ส่งคำตอบแล้ว', 'ok');
      };
      form.addEventListener('submit', (e) => { e.preventDefault(); go(false); });
      $('[data-a="skip"]', form).addEventListener('click', () => go(true));
    });
  }
  // where a teammate's review of this ticket stands
  function peerBadge(t) {
    if (!t.peer) return '';
    const who = esc(agentName(t.peer.reviewer));
    if (t.peer.state === 'passed') return `<span class="badge-st done">✓ ${who} ตรวจแล้ว</span>`;
    if (t.peer.state === 'issues') return `<span class="badge-st blocked">${who} ยังเห็นปัญหา</span>`;
    if (t.peer.state === 'checking') return `<span class="tag">${who} กำลังตรวจ</span>`;
    if (t.peer.state === 'fixing') return `<span class="tag">กำลังแก้ตามที่ ${who} ขอ</span>`;
    return '';
  }

  /* ---- plan approval ---- */
  function planActsHTML(tk) {
    return `<div class="plan-acts" data-ticket="${tk.id}">
        <button type="button" class="btn small primary" data-a="approve">อนุมัติแผน ลงมือได้</button>
        <button type="button" class="btn small" data-a="revise">ขอปรับแผน</button>
      </div>
      <form class="plan-revise" data-ticket="${tk.id}" autocomplete="off" hidden>
        <textarea rows="2" placeholder="อยากให้ปรับตรงไหน"></textarea>
        <button type="submit" class="btn small">ส่งกลับไปปรับ</button>
      </form>`;
  }
  function bindPlanActs(root) {
    $$('.plan-acts', root).forEach((box) => {
      const id = box.dataset.ticket;
      const form = box.nextElementSibling;
      $('[data-a="approve"]', box).addEventListener('click', () => {
        const tk = state.tickets.get(id);
        if (send({ t: 'plan-approve', id })) toast(`อนุมัติแผน #${tk ? tk.no : ''} แล้ว ${tk ? agentName(tk.assignee) : ''} เริ่มลงมือ`, 'ok');
      });
      $('[data-a="revise"]', box).addEventListener('click', () => { form.hidden = !form.hidden; if (!form.hidden) $('textarea', form).focus(); });
      form.addEventListener('submit', (e) => {
        e.preventDefault();
        const text = $('textarea', form).value.trim();
        if (!text) { toast('บอกด้วยว่าอยากให้ปรับตรงไหน', 'error'); return; }
        if (send({ t: 'plan-revise', id, text })) toast('ส่งกลับไปปรับแผนแล้ว', 'ok');
      });
    });
  }

  /* ---- permission requests: cards in the corner until you answer ---- */
  const PERMIT_VERB = (p) => p.tool === 'Bash' ? 'ขอรันคำสั่ง' : p.tool === 'WebFetch' ? 'ขอเปิดเว็บ' : /^(Edit|Write|MultiEdit|NotebookEdit)$/.test(p.tool) ? 'ขอแก้ไฟล์' : `ขอใช้ ${p.tool}`;
  const ruleLabel = (r) => String(r || '').replace(/^Bash\((.*):\*\)$/, '$1 …').replace(/^WebFetch\(domain:(.*)\)$/, '$1');
  function permitCard(p) {
    const el = document.createElement('div');
    const a = state.agents.get(p.agentId);
    el.className = 'permit';
    el.dataset.id = p.id;
    if (a) el.style.setProperty('--ag', a.look.shirt);
    el.innerHTML = `<button type="button" class="pm-who" title="คุยกับ ${esc(agentName(p.agentId))}">${av(p.agentId)}<i>${ic('hand')}</i></button>
      <div class="pm-main">
        <div class="pm-head"><b>${esc(agentName(p.agentId))}</b> ${PERMIT_VERB(p)}<span class="pm-time">${clock(p.at)}</span></div>
        <code class="pm-cmd">${esc(p.text)}</code>
        ${p.why ? `<div class="pm-why">${esc(p.why)}</div>` : ''}
        <div class="pm-acts">
          <button type="button" class="btn small primary" data-a="allow">อนุญาต</button>
          ${p.rule && state.client && state.client.local ? `<button type="button" class="btn small" data-a="always" title="เพิ่ม ${esc(p.rule)} ในรายการอนุญาต ครั้งหน้าไม่ต้องถาม">อนุญาตตลอด <small>${esc(ruleLabel(p.rule))}</small></button>` : ''}
          <button type="button" class="btn small ghost danger" data-a="deny">ไม่อนุญาต</button>
        </div>
        <form class="pm-deny" autocomplete="off" hidden><input maxlength="300" placeholder="บอกเหตุผลหรือทางอื่น (ไม่ใส่ก็ได้)"><button type="submit" class="btn small danger">ส่ง</button></form>
      </div>`;
    const answer = (allow, extra = {}) => { if (send({ t: 'permit-answer', id: p.id, allow, ...extra })) el.classList.add('sent'); };
    $('.pm-who', el).addEventListener('click', () => openChat(p.agentId));
    $('[data-a="allow"]', el).addEventListener('click', () => answer(true));
    const always = $('[data-a="always"]', el);
    if (always) always.addEventListener('click', () => answer(true, { always: true }));
    const form = $('.pm-deny', el);
    $('[data-a="deny"]', el).addEventListener('click', () => { form.hidden = false; $('input', form).focus(); });
    form.addEventListener('submit', (e) => { e.preventDefault(); answer(false, { message: $('input', form).value.trim() }); });
    return el;
  }
  // where the permission cards show: in the hub while it is open, on the phone while it is out (desktop and mobile), else over the office
  function permitHomeEl() { return (permitHomeEl.el = permitHomeEl.el || $('.stage')); }
  function placePermits() {
    const el = $('#permits');
    // the terminal window is modal (on top of everything): its requests show over it, answered without closing it
    const term = $('#termDialog');
    const to = term && term.open ? $('#tmPermits') : $('#codemapDialog').open ? $('#codemapDialog .cm-stage') : !$('#app').classList.contains('side-hidden') ? $('.phone-screen') : !$('#followStage').hidden ? $('.ft-permits') : permitHomeEl();
    if (el.parentElement !== to) to.appendChild(el);
  }
  function renderPermits() {
    document.body.classList.toggle('ai-wait', state.permits.size > 0);
    const box = $('#permits');
    const list = [...state.permits.values()].sort((a, b) => a.at - b.at);
    const followed = $('#followStage').dataset.permit;
    const show = list.slice(0, 3);
    if (followed && state.permits.has(followed) && !show.some(p => p.id === followed)) show.push(state.permits.get(followed));
    box.hidden = !list.length;
    if (state.config) document.title = (list.length ? `(${list.length}) ` : '') + state.config.office.name;
    // keep cards that are still waiting, so a half-typed reason survives
    $$('.permit', box).forEach((el) => { if (!show.some((p) => p.id === el.dataset.id)) el.remove(); });
    for (const p of show) if (!$(`.permit[data-id="${p.id}"]`, box)) box.insertBefore(permitCard(p), $('.pm-more', box));
    placePermits();
    let more = $('.pm-more', box);
    if (list.length > show.length) {
      if (!more) { more = document.createElement('div'); more.className = 'pm-more'; box.appendChild(more); }
      more.textContent = `อีก ${list.length - show.length} คำขอรออยู่`;
    } else if (more) more.remove();
  }

  $('#chatForm').addEventListener('submit', (e) => {
    e.preventDefault();
    const text = $('#chatText').value.trim();
    if (attach.busy) return toast('กำลังเตรียมรูป รอสักครู่', 'info');
    if (!(text || attach.list.length) || !state.chatWith) return;
    const images = attach.list.map(({ type, data, w, h }) => ({ type, data, w, h }));
    const ref = state.chatRef && state.chatRef.agentId === state.chatWith ? state.chatRef.ref : undefined;
    if (send({ t: 'task', agentId: state.chatWith, text, images, ref })) { $('#chatText').value = ''; autoGrow(); clearAttach(); if (ref) setChatRef(null); chatStick.on = true; chatBottom(); }
  });

  /* ---- "ask about this": earlier work (a diff, a ticket, a Log work entry) goes with the next message as a reference ---- */
  // the server attaches what was asked, the report and the stored diff (agents cannot read the office's own records)
  function setChatRef(r) { state.chatRef = r; renderChatRef(); }
  function renderChatRef() {
    const box = $('#chatRef'), r = state.chatRef;
    const on = !!r && r.agentId === state.chatWith;
    box.hidden = !on;
    if (on) box.innerHTML = `<span class="cr-ico" aria-hidden="true">${ic('clip')}</span><span class="cr-t"><b>แนบงานเดิม</b>${esc(r.label)}</span><small>ส่ง diff + สิ่งที่สั่งไว้ไปกับข้อความถัดไป</small><button type="button" class="cr-x" id="chatRefX" title="ไม่แนบ" aria-label="ไม่แนบ">✕</button>`;
  }
  $('#chatRef').addEventListener('click', (e) => { if (e.target.closest('#chatRefX')) setChatRef(null); });
  function askAbout(agentId, ref, label, prompt) {
    if (!agentId || !state.agents.has(agentId)) return toast('คนที่ทำงานนี้ไม่อยู่ในทีมแล้ว เลือกคุยกับคนอื่นแล้วพิมพ์ #เลขงาน แทนได้', 'error');
    for (const d of $$('dialog[open]')) if (d.id !== 'chat') d.close();
    openChat(agentId);
    setChatRef({ agentId, ref, label });
    const ta = $('#chatText');
    if (!ta.value.trim()) { ta.value = prompt || 'อธิบายงานนี้ให้ฟังหน่อย: แก้อะไร ที่ไหน เพราะอะไร'; autoGrow(); }
    ta.focus();
    ta.setSelectionRange(ta.value.length, ta.value.length);
  }

  /* ---- pictures in the chat: paste, drop or pick; shrunk in the browser before sending ---- */
  const attach = { list: [], busy: 0 };
  const MAX_SIDE = 1568, MAX_PICS = 4;
  const readB64 = (blob) => new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(String(r.result).split(',')[1]); r.onerror = rej; r.readAsDataURL(blob); });
  async function prepImage(file) {
    const url = URL.createObjectURL(file);
    try {
      const img = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = url; });
      const w = img.naturalWidth, h = img.naturalHeight;
      const k = Math.min(1, MAX_SIDE / Math.max(w, h));
      const keep = k === 1 && file.size <= 3.5e6 && /^image\/(png|jpeg|gif|webp)$/.test(file.type);
      if (keep) return { type: file.type, data: await readB64(file), w, h, url };
      const cv = document.createElement('canvas');
      cv.width = Math.round(w * k); cv.height = Math.round(h * k);
      const c = cv.getContext('2d');
      c.fillStyle = '#fff'; c.fillRect(0, 0, cv.width, cv.height);
      c.drawImage(img, 0, 0, cv.width, cv.height);
      const blob = await new Promise((res) => cv.toBlob(res, 'image/jpeg', 0.88));
      return { type: 'image/jpeg', data: await readB64(blob), w: cv.width, h: cv.height, url };
    } catch { URL.revokeObjectURL(url); return null; }
  }
  async function addFiles(files) {
    const imgs = [...files].filter((f) => f && /^image\//.test(f.type));
    if (!imgs.length) return false;
    const room = MAX_PICS - attach.list.length;
    if (room <= 0) { toast(`แนบได้ครั้งละไม่เกิน ${MAX_PICS} รูป`, 'error'); return true; }
    if (imgs.length > room) toast(`แนบได้ครั้งละไม่เกิน ${MAX_PICS} รูป`, 'error');
    attach.busy++;
    renderAttach();
    for (const f of imgs.slice(0, room)) {
      const im = await prepImage(f);
      if (im) attach.list.push(im); else toast('เปิดรูปนี้ไม่ได้', 'error');
      renderAttach();
    }
    attach.busy--;
    renderAttach();
    $('#chatText').focus();
    return true;
  }
  function renderAttach() {
    const tray = $('#attachTray');
    tray.hidden = !attach.list.length && !attach.busy;
    tray.innerHTML = attach.list.map((im, i) => `<div class="att"><img src="${im.url}" alt=""><button type="button" data-i="${i}" aria-label="เอารูปออก">✕</button></div>`).join('') +
      (attach.busy ? '<div class="att loading"><span></span></div>' : '');
    $$('button', tray).forEach((b) => b.addEventListener('click', () => { const [im] = attach.list.splice(Number(b.dataset.i), 1); if (im) URL.revokeObjectURL(im.url); renderAttach(); }));
  }
  function clearAttach() { attach.list.forEach((im) => URL.revokeObjectURL(im.url)); attach.list = []; renderAttach(); }
  $('#attachBtn').addEventListener('click', () => $('#attachInput').click());
  $('#attachInput').addEventListener('change', (e) => { addFiles(e.target.files); e.target.value = ''; });
  $('#chatText').addEventListener('paste', (e) => {
    const files = [...(e.clipboardData ? e.clipboardData.files : [])].filter((f) => /^image\//.test(f.type));
    if (!files.length) return;
    if (!e.clipboardData.getData('text')) e.preventDefault();   // a screenshot: don't paste its file name
    addFiles(files);
  });
  // drop a picture anywhere on the office while a chat is open
  const stage = $('.stage');
  stage.addEventListener('dragover', (e) => { if (state.chatWith && [...e.dataTransfer.types].includes('Files')) { e.preventDefault(); $('#chat').classList.add('dropping'); } });
  stage.addEventListener('dragleave', (e) => { if (!stage.contains(e.relatedTarget)) $('#chat').classList.remove('dropping'); });
  stage.addEventListener('drop', (e) => { $('#chat').classList.remove('dropping'); if (!state.chatWith) return; e.preventDefault(); addFiles(e.dataTransfer.files); });
  /* ---- before / after pictures of a web page the agent changed (server.js page_shot, lib/shots.js) ----
     Paired by page: the first "before" and the last "after" of each address. Click a picture = full size,
     "เทียบ" = one over the other with a line to drag. */
  const shotPath = (u) => { try { const x = new URL(u); return x.pathname + x.search; } catch { return String(u || ''); } };
  function shotsHTML(list) {
    if (!Array.isArray(list) || !list.length) return '';
    const pages = new Map();
    for (const x of list) {
      const p = pages.get(x.url) || {};
      if (x.when === 'before' ? !p.before : true) p[x.when === 'before' ? 'before' : 'after'] = x;
      pages.set(x.url, p);
    }
    const img = (x, label) => x ? `<button type="button" class="shot" data-src="/shots/${esc(x.id)}.png" title="ดูภาพเต็ม"><img src="/shots/${esc(x.id)}.png" alt="${label}" loading="lazy"><b>${label}</b></button>` : `<span class="shot none"><b>${label}</b><small>ไม่ได้ถ่าย</small></span>`;
    return `<div class="shots">${[...pages].map(([url, p]) => `<div class="shot-pair"><div class="shot-top"><span class="shot-url" title="${esc(url)}">${esc(shotPath(url))}</span>${p.before && p.after ? `<button type="button" class="shot-cmp" data-before="/shots/${esc(p.before.id)}.png" data-after="/shots/${esc(p.after.id)}.png" data-url="${esc(url)}">เทียบ</button>` : ''}</div><div class="shot-imgs">${img(p.before, 'ก่อน')}${img(p.after, 'หลัง')}</div></div>`).join('')}</div>`;
  }
  function openShotCmp(before, after, url) {
    $('#shotBefore').src = before; $('#shotAfter').src = after; $('#shotUrl').textContent = shotPath(url);
    $('#shotStage').style.setProperty('--x', '50%');
    $('#shotDialog').showModal();
  }
  {
    const stage = $('#shotStage');
    const at = (e) => { const r = stage.getBoundingClientRect(); stage.style.setProperty('--x', `${Math.max(0, Math.min(100, ((e.clientX - r.left) / r.width) * 100))}%`); };
    let drag = false;
    stage.addEventListener('pointerdown', (e) => { drag = true; stage.setPointerCapture(e.pointerId); at(e); });
    stage.addEventListener('pointermove', (e) => { if (drag) at(e); });
    stage.addEventListener('pointerup', () => { drag = false; });
    $('#shotClose').addEventListener('click', () => $('#shotDialog').close());
    $('#shotDialog').addEventListener('click', (e) => { if (e.target === $('#shotDialog')) $('#shotDialog').close(); });
    $('#shotLogin').addEventListener('click', () => { if (send({ t: 'shot-login' })) toast('เปิด Chrome สำหรับถ่ายภาพแล้ว login เว็บให้เรียบร้อย แล้วปิดหน้าต่างนั้น'); });
  }
  function showImage(src) { $('#imgFull').src = src; $('#imgDialog').showModal(); }
  $('#imgClose').addEventListener('click', () => $('#imgDialog').close());
  $('#imgDialog').addEventListener('click', (e) => { if (e.target.id === 'imgDialog') $('#imgDialog').close(); });
  // the input paints commands in colour through a mirror behind the (transparent-text) textarea
  const chatHL = () => {
    const t = $('#chatText'), m = $('#chatHL');
    m.innerHTML = hlCmd(esc(t.value).replace(/`([^`\n]+)`/g, '<span class="hl-code">`$1`</span>')).replace(/(^|\s)(@[^\s@<]+)/g, '$1<span class="hl-at">$2</span>').replace(/(^|\s)(#\d+)(?=\s|$)/g, '$1<span class="hl-at">$2</span>') + '\n';
    m.scrollTop = t.scrollTop;
  };
  const autoGrow = () => { const t = $('#chatText'); $('#chatForm').classList.toggle('has-text', !!t.value.trim()); t.style.height = 'auto'; t.style.height = Math.min(140, t.scrollHeight) + 'px'; chatHL(); };
  $('#chatText').addEventListener('scroll', () => { $('#chatHL').scrollTop = $('#chatText').scrollTop; });
  $('#chatText').addEventListener('input', autoGrow);
  $('#chatStop').addEventListener('click', () => { const a = state.agents.get(state.chatWith); if (a && send({ t: 'stop', agentId: a.id })) toast(`สั่ง ${a.name} หยุดแล้ว`, 'ok'); });
  /* ---- @ in the chat: pick a teammate; someone not in the chat yet gets invited. # = pick a ticket by its title ---- */
  const men = { open: false, list: [], i: 0, at: 0, kind: '@' };
  function mentionQuery() {
    const t = $('#chatText'), before = t.value.slice(0, t.selectionStart);
    const m = /(^|\s)([@#])([^\s@#]*)$/.exec(before);
    return m ? { kind: m[2], q: m[3].toLowerCase(), at: before.length - m[3].length - 1 } : null;
  }
  function renderMention() {
    const host = state.agents.get(state.chatWith), mq = host && mentionQuery(), pop = $('#mentionPop');
    if (!mq) { men.open = false; pop.hidden = true; return; }
    men.kind = mq.kind;
    pop.classList.toggle('tk', mq.kind === '#');
    if (mq.kind === '#') {
      // open work first, this person's own first, newest first; digits match the number, words the title
      const mine = (t) => t.assignee === host.id;
      men.list = [...state.tickets.values()].filter((t) => !mq.q || (/^\d+$/.test(mq.q) ? String(t.no).startsWith(mq.q) : String(t.title || '').toLowerCase().includes(mq.q)))
        .sort((a, b) => (a.status === 'done') - (b.status === 'done') || mine(b) - mine(a) || (b.updatedAt || 0) - (a.updatedAt || 0)).slice(0, 8);
      if (!men.list.length) { men.open = false; pop.hidden = true; return; }
      men.open = true; men.at = mq.at; men.i = Math.min(men.i, men.list.length - 1);
      pop.hidden = false;
      pop.innerHTML = men.list.map((t, k) => `<button type="button" class="mp-row mp-tk${k === men.i ? ' on' : ''}" data-k="${k}"><em class="mp-no">#${t.no}</em><span><b>${esc(t.title)}</b><small>${stChip(t.status)} ${esc(t.assignee ? agentName(t.assignee) : 'ยังไม่มีคนรับ')}</small></span></button>`).join('');
      const on = pop.querySelector('.on');
      if (on) on.scrollIntoView({ block: 'nearest' });
      return;
    }
    const guests = new Set(host.guests || []);
    // the owner first when there are guests ("@owner" = only the owner answers), then the guests, then everyone else
    men.list = [...state.agents.values()].filter((g) => (g.id !== host.id || guests.size) && (!mq.q || g.name.toLowerCase().includes(mq.q) || g.id.toLowerCase().includes(mq.q) || (g.role || '').toLowerCase().includes(mq.q)))
      .sort((a, b) => (b.id === host.id) - (a.id === host.id) || guests.has(b.id) - guests.has(a.id));
    if (!men.list.length) { men.open = false; pop.hidden = true; return; }
    men.open = true; men.at = mq.at; men.i = Math.min(men.i, men.list.length - 1);
    pop.hidden = false;
    pop.innerHTML = men.list.map((g, k) => `<button type="button" class="mp-row${k === men.i ? ' on' : ''}" data-k="${k}" style="--ag:${esc(g.look.shirt)}"><img src="${avatarURL(g.look)}" alt=""><span><b>${esc(g.name)}</b><small>${esc(g.role || '')}</small></span>${g.id === host.id ? '<em class="in">คุยเฉพาะคนนี้</em>' : guests.has(g.id) ? '<em class="in">อยู่ในแชท</em>' : '<em>＋ ชวนเข้าแชท</em>'}</button>`).join('');
  }
  function pickMention(k) {
    if (men.kind === '#') {
      const tk = men.list[k];
      if (!tk) return;
      const t = $('#chatText'), end = t.selectionStart, ins = `#${tk.no} `;
      t.value = t.value.slice(0, men.at) + ins + t.value.slice(end);
      t.setSelectionRange(men.at + ins.length, men.at + ins.length);
      men.open = false; $('#mentionPop').hidden = true;
      autoGrow();
      t.focus();
      return;
    }
    const g = men.list[k], host = state.agents.get(state.chatWith);
    if (!g || !host) return;
    const t = $('#chatText'), end = t.selectionStart;
    t.value = t.value.slice(0, men.at) + `@${g.name} ` + t.value.slice(end);
    const pos = men.at + g.name.length + 2;
    t.setSelectionRange(pos, pos);
    men.open = false; $('#mentionPop').hidden = true;
    const guests = host.guests || [];
    if (g.id !== host.id && !guests.includes(g.id)) {
      if (guests.length >= 3) toast('ชวนเข้าแชทได้สูงสุด 3 คน เอาบางคนออกก่อน (ปุ่ม ＋)', 'error');
      else { send({ t: 'chat-guests', agentId: host.id, guests: [...guests, g.id] }); toast(`ชวน ${g.name} เข้าแชทแล้ว`, 'ok'); }
    }
    autoGrow();
    t.focus();
  }
  $('#chatText').addEventListener('input', () => { men.i = 0; renderMention(); });
  $('#chatText').addEventListener('click', renderMention);
  $('#chatText').addEventListener('blur', () => setTimeout(() => { men.open = false; $('#mentionPop').hidden = true; }, 150));
  $('#mentionPop').addEventListener('mousedown', (e) => { const b = e.target.closest('[data-k]'); if (b) { e.preventDefault(); pickMention(Number(b.dataset.k)); } });
  // runs before the send-on-Enter handler (capture on the element itself)
  $('#chatText').addEventListener('keydown', (e) => {
    if (!men.open) return;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { men.i = (men.i + (e.key === 'ArrowDown' ? 1 : men.list.length - 1)) % men.list.length; renderMention(); }
    else if ((e.key === 'Enter' && !e.shiftKey && !e.isComposing) || e.key === 'Tab') pickMention(men.i);
    else if (e.key === 'Escape') { men.open = false; $('#mentionPop').hidden = true; }
    else return;
    e.preventDefault(); e.stopImmediatePropagation();
  }, true);
  $('#chatText').addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); $('#chatForm').requestSubmit(); }
    if (e.key === 'Escape') { e.preventDefault(); closeChat(); }
  });
  $('#chatClose').addEventListener('click', closeChat);
  window.addEventListener('keydown', (e) => { if (e.key === 'Escape' && state.chatWith && !document.querySelector('dialog[open]')) closeChat(); });
  $('#chatModel').addEventListener('change', async (e) => {
    const agentId = state.chatWith;
    let v = e.target.value;
    if (v === '__custom') {
      v = (await ask({ title: 'ใช้โมเดลไหน', input: true, placeholder: 'ชื่อโมเดลตาม CLI', ok: 'ใช้โมเดลนี้' })) || '';
      if (!v.trim()) { renderChatHead(); return; }
    }
    if (agentId === state.chatWith) send({ t: 'agent-brain', agentId, model: v.trim(), effort: '' });
  });
  $('#chatEffort').addEventListener('change', (e) => send({ t: 'agent-brain', agentId: state.chatWith, effort: e.target.value }));
  // QA "โหมด แยกทีละงาน" (testMode): a fresh conversation per test, Sonnet, effort medium, API before Chrome (server.js TEST_RULE)
  $('#chatTest').addEventListener('change', (e) => send({ t: 'agent-brain', agentId: state.chatWith, testMode: e.target.value === '1' }));
  $('#chatWalk').addEventListener('click', () => { const id = state.chatWith; Office.walkToAgent(id, () => Office.talk(id)); });
  $('#chatEditor').addEventListener('click', () => send({ t: 'open-editor', agentId: state.chatWith }));
  $('#chatGuide').addEventListener('click', () => openGuide());
  $('#chatReset').addEventListener('click', () => send({ t: 'reset-session', agentId: state.chatWith }));
  $('#chatHeavyReset').addEventListener('click', () => send({ t: 'reset-session', agentId: state.chatWith }));
  const compact = () => send({ t: 'session-compact', agentId: state.chatWith });
  $('#chatCompact').addEventListener('click', () => { $('#chatMore').hidden = true; compact(); });
  $('#chatHeavyCompact').addEventListener('click', compact);
  $('#chatEdit').addEventListener('click', () => openAgentDialog(state.agents.get(state.chatWith)));
  $('#addAgentBtn').addEventListener('click', () => openAgentDialog(null));

  /* ================= project guide (CLAUDE.md) ================= */

  const gdlg = $('#guideDialog');
  const guide = { mtime: 0, orig: '', path: '' };
  const guideDirty = () => $('#guideText').value !== guide.orig;
  // a fuller markdown renderer than chat bubbles need: headings and lists too
  function mdDoc(src) {
    return String(src || '').split(/```/).map((part, i) => {
      if (i % 2) return `<pre><code>${esc(part.replace(/^[\w-]*\n/, ''))}</code></pre>`;
      const inline = (t) => esc(t).replace(/`([^`\n]+)`/g, '<code>$1</code>').replace(/\*\*([^*\n]+)\*\*/g, '<strong>$1</strong>');
      let html = '', list = null;
      const close = () => { if (list) { html += `</${list}>`; list = null; } };
      for (const line of part.split('\n')) {
        const h = /^(#{1,4})\s+(.*)$/.exec(line), ul = /^\s*[-*]\s+(.*)$/.exec(line), ol = /^\s*\d+[.)]\s+(.*)$/.exec(line);
        if (h) { close(); html += `<h${h[1].length + 1}>${inline(h[2])}</h${h[1].length + 1}>`; }
        else if (ul || ol) { const tag = ul ? 'ul' : 'ol'; if (list !== tag) { close(); html += `<${tag}>`; list = tag; } html += `<li>${inline((ul || ol)[1])}</li>`; }
        else if (!line.trim()) close();
        else { close(); html += `<p>${inline(line)}</p>`; }
      }
      close();
      return html;
    }).join('');
  }
  function guideView(v) {
    $$('#guideViews button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.v === v)));
    $('#guideText').hidden = v !== 'edit';
    $('#guidePreview').hidden = v !== 'preview';
    if (v === 'preview') $('#guidePreview').innerHTML = $('#guideText').value.trim() ? mdDoc($('#guideText').value) : '<p class="empty">ยังไม่มีเนื้อหา</p>';
  }
  function guideMeta() {
    const t = $('#guideText').value;
    $('#guideMeta').textContent = `${t ? t.split('\n').length : 0} บรรทัด${guideDirty() ? ' · ยังไม่ได้บันทึก' : guide.mtime ? ` · บันทึกล่าสุด ${ago(guide.mtime)}` : ''}`;
  }
  function loadGuide(g, project) {
    guide.mtime = g.mtime; guide.path = g.path;
    guide.orig = g.content || '';
    $('#guideText').value = guide.orig;
    $('#guideText').readOnly = !!g.tooBig;
    $('#guideProject').textContent = project || '';
    $('#guidePath').textContent = g.path;
    $('#guideTemplate').hidden = !!guide.orig.trim();
    if (g.tooBig) toast('ไฟล์ใหญ่เกิน 200 KB เปิดแก้ใน VS Code แทน', 'error');
    guideMeta();
  }
  async function openGuide() {
    const r = await requestDir({ t: 'guide-get' });
    if (!r) return;
    loadGuide(r.guide, r.project);
    const agents = [...state.agents.values()];
    const lead = agents.find((a) => a.canDelegate) || agents[0];
    $('#guideAgent').innerHTML = agents.map((a) => `<option value="${esc(a.id)}" ${lead && a.id === lead.id ? 'selected' : ''}>${esc(a.name)}</option>`).join('');
    $('#guideDraft').disabled = !agents.length;
    guideView('edit');
    if (!gdlg.open) gdlg.showModal();
    $('#guideText').focus();
  }
  async function closeGuide() {
    if (guideDirty() && !(await ask({ title: 'ปิดโดยไม่บันทึก?', text: 'สิ่งที่แก้ในคู่มือจะหายไป', ok: 'ปิดเลย', danger: true }))) return;
    gdlg.close();
  }
  async function saveGuide(force) {
    const r = await requestDir({ t: 'guide-save', content: $('#guideText').value, mtime: guide.mtime, force });
    if (!r) return;
    if (r.conflict) {
      const over = await ask({ title: 'มีคนแก้คู่มือนี้ไปแล้ว', text: 'ไฟล์ถูกแก้จากที่อื่นหลังจากคุณเปิด (เช่น พนักงานเพิ่งเขียน) จะเขียนทับด้วยของคุณ หรือโหลดของใหม่มาดู?', ok: 'เขียนทับ', cancel: 'โหลดของใหม่', danger: true });
      if (over) return saveGuide(true);
      loadGuide(r.guide, r.project);
      return;
    }
    loadGuide(r.guide, r.project);
    toast('บันทึกคู่มือแล้ว งานถัดไปของทุกคนจะใช้ฉบับนี้', 'ok');
  }
  const GUIDE_TEMPLATE = (name, test) => `# ${name}

## โปรเจกต์นี้คืออะไร
- (ระบบทำอะไร ใครใช้)

## วิธีรันและทดสอบ
- ติดตั้ง: \`npm install\`
- รัน: \`npm run dev\`
- เทสต์: \`${test || 'npm test'}\`

## โครงสร้างโค้ด
- \`src/\` (อธิบายโฟลเดอร์หลัก)

## กฎของทีม
- coding style: (เช่น ใช้ TypeScript strict, ตั้งชื่อแบบ camelCase)
- commit message: (เช่น ภาษาอังกฤษ ขึ้นต้นด้วย feat/fix)
- ห้ามแก้: (ไฟล์หรือโฟลเดอร์ที่ห้ามแตะ)

## ข้อควรระวัง
- (เรื่องที่เคยพัง หรือสิ่งที่ต้องเช็กก่อนส่งงาน)
`;
  $('#guideTemplate').addEventListener('click', () => {
    const t = $('#guideText');
    t.value = GUIDE_TEMPLATE(activeProj().name || 'โปรเจกต์', activeProj().testCommand) + (t.value.trim() ? '\n' + t.value : '');
    $('#guideTemplate').hidden = true;
    guideMeta();
    t.focus();
  });
  $('#guideDraft').addEventListener('click', async () => {
    const id = $('#guideAgent').value;
    if (!id) return;
    if (guideDirty() && !(await ask({ title: 'ทิ้งสิ่งที่แก้ไว้?', text: 'พนักงานจะเขียนไฟล์เอง สิ่งที่คุณแก้แต่ยังไม่บันทึกจะหายไป', ok: 'ให้พนักงานเขียน', danger: true }))) return;
    const text = `ช่วยสำรวจโปรเจกต์นี้แล้วเขียนไฟล์คู่มือ ${guide.path} ${guide.orig.trim() ? '(มีอยู่แล้ว ให้ปรับให้ตรงกับโค้ดปัจจุบัน เก็บกฎที่ทีมเขียนไว้)' : ''} ให้ทุกคนในทีมอ่านก่อนเริ่มงาน: โปรเจกต์ทำอะไร วิธีติดตั้ง รัน และเทสต์ (ดูจาก package.json หรือไฟล์ build จริง) โครงสร้างโฟลเดอร์หลัก coding style ที่เห็นในโค้ด และข้อควรระวัง เขียนภาษาไทย กระชับ เป็นหัวข้อและ bullet ไม่เกิน 80 บรรทัด`;
    if (!send({ t: 'task', agentId: id, text })) return;
    gdlg.close();
    openChat(id);
    toast(`ให้ ${agentName(id)} ร่างคู่มือแล้ว เสร็จแล้วเปิดคู่มือดูได้อีกครั้ง`, 'ok');
  });
  $$('#guideViews button').forEach((b) => b.addEventListener('click', () => guideView(b.dataset.v)));
  $('#guideText').addEventListener('input', guideMeta);
  $('#guideText').addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') { e.preventDefault(); saveGuide(); }
    if (e.key === 'Tab' && !e.shiftKey) { e.preventDefault(); document.execCommand('insertText', false, '  '); }
  });
  $('#guideSave').addEventListener('click', () => saveGuide());
  $('#guideCancel').addEventListener('click', closeGuide);
  $('#guideClose').addEventListener('click', closeGuide);
  gdlg.addEventListener('cancel', (e) => { e.preventDefault(); closeGuide(); });

  /* ================= tickets ================= */

  // the ticket list's search, status filter and order (status/order/layout remembered on this browser)
  const tkView = (() => {
    let v = {};
    try { v = JSON.parse(localStorage.getItem('ao.tkView') || '{}') || {}; } catch { /* defaults */ }
    return { q: '', st: v.st || 'all', sort: v.sort || 'smart', flat: !!v.flat, allDone: false };
  })();
  const tkSave = () => { try { localStorage.setItem('ao.tkView', JSON.stringify({ st: tkView.st, sort: tkView.sort, flat: tkView.flat })); } catch { /* not kept */ } };
  function renderTickets() {
    if (!state.config) return;
    const filter = $('#ticketFilter');
    filter.innerHTML = `<option value="all">ทุกคน</option><option value="none">ยังไม่มีคนรับ</option>` + [...state.agents.values()].map((a) => `<option value="${esc(a.id)}">${esc(a.name)}</option>`).join('');
    if (![...filter.options].some((o) => o.value === state.ticketFilter)) state.ticketFilter = 'all';
    filter.value = state.ticketFilter;
    const tk = state.ticketView && state.tickets.get(state.ticketView);
    $('#ticketList').hidden = !!tk;
    $('#tab-tickets').classList.toggle('td-open', !!tk);
    $('#ticketDetail').hidden = !tk;
    if (tk) return renderTicketDetail(tk);
    const all = [...state.tickets.values()];
    let list = all;
    if (state.ticketFilter === 'none') list = list.filter((t) => !t.assignee);
    else if (state.ticketFilter !== 'all') list = list.filter((t) => t.assignee === state.ticketFilter);
    const box = $('#ticketList');
    $('#tkTools').hidden = !all.length;
    $('#tkSearch').hidden = !all.length;
    if (!all.length) { box.innerHTML = `<p class="empty">ยังไม่มีงาน กด "งานใหม่" แล้วเลือกคนรับผิดชอบ หรือเรียกประชุมให้ทีมช่วยแตกงาน</p>`; return; }
    // status choices with how many each has (after the person filter)
    const st = $('#tkSt');
    st.innerHTML = `<option value="all">ทุกสถานะ (${list.length})</option><option value="open">ยังไม่เสร็จ (${list.filter((t) => t.status !== 'done').length})</option>`
      + STATUS_ORDER.map((s) => `<option value="${s}">${STATUS[s]} (${list.filter((t) => t.status === s).length})</option>`).join('');
    st.value = tkView.st;
    $('#tkSort').value = tkView.sort;
    $('#tkFlat').setAttribute('aria-pressed', String(!tkView.flat));
    $('#tkFlat').textContent = tkView.flat ? 'รายการเดียว' : 'แยกกลุ่ม';
    // a chip set to something other than its default shows it (gold tint), so a narrowed list never looks like the whole
    $('#ticketFilter').classList.toggle('on', state.ticketFilter !== 'all');
    $('#tkSt').classList.toggle('on', tkView.st !== 'all');
    $('#tkSort').classList.toggle('on', tkView.sort !== 'smart');
    if (tkView.st === 'open') list = list.filter((t) => t.status !== 'done');
    else if (tkView.st !== 'all') list = list.filter((t) => t.status === tkView.st);
    const words = tkView.q.toLowerCase().split(/\s+/).filter(Boolean);
    if (words.length) list = list.filter((t) => { const hay = `#${t.no} ${t.title} ${t.detail || ''} ${agentName(t.assignee)}`.toLowerCase(); return words.every((w) => hay.includes(w)); });
    if (!list.length) { box.innerHTML = '<p class="empty">ไม่มีงานที่ตรงกับตัวกรอง</p>'; return; }
    const rank = { high: 0, normal: 1, low: 2 };
    const by = {
      smart: (a, b) => rank[a.priority] - rank[b.priority] || b.updatedAt - a.updatedAt,
      updated: (a, b) => b.updatedAt - a.updatedAt,
      newest: (a, b) => b.no - a.no,
      oldest: (a, b) => a.no - b.no,
      stale: (a, b) => a.updatedAt - b.updatedAt,
    }[tkView.sort] || ((a, b) => b.updatedAt - a.updatedAt);
    // finished work is cut to 12 unless you asked for it (search, the "เสร็จ" filter, or "ดูทั้งหมด")
    const cut = (items, s) => (s === 'done' && !tkView.allDone && !words.length && tkView.st !== 'done' && items.length > 12 ? items.slice(0, 12) : items);
    const more = (items, shown) => (items.length > shown.length ? `<button type="button" class="tk-more" id="tkMore">ดูงานที่เสร็จทั้งหมด (${items.length})</button>` : '');
    if (tkView.flat) {
      const items = list.slice().sort(by);
      box.innerHTML = `<section class="group"><h3 class="group-h">${items.length} งาน</h3>${items.map(ticketRow).join('')}</section>`;
    } else {
      box.innerHTML = STATUS_ORDER.map((s) => {
        const items = list.filter((t) => t.status === s).sort(by);
        if (!items.length) return '';
        const shown = cut(items, s);
        return `<section class="group"><h3 class="group-h">${stChip(s)} <span class="n">${items.length}</span></h3>${shown.map(ticketRow).join('')}${more(items, shown)}</section>`;
      }).join('');
    }
    $$('.trow', box).forEach((b) => b.addEventListener('click', () => { state.ticketView = b.dataset.id; renderTickets(); }));
    if ($('#tkMore')) $('#tkMore').addEventListener('click', () => { tkView.allDone = true; renderTickets(); });
  }
  // the unfinished ticket this one is waiting for, if any
  const chainWait = (t) => { const p = t.after && state.tickets.get(t.after); return p && p.status !== 'done' && t.status === 'todo' ? p : null; };
  function ticketRow(t) {
    const done = t.checklist.filter((c) => c.done).length;
    const last = t.updates[t.updates.length - 1];
    const owner = t.assignee && state.agents.get(t.assignee);
    return `<button type="button" class="trow" data-id="${t.id}" data-s="${t.status}"${owner && owner.look ? ` style="--ag:${esc(owner.look.shirt)}"` : ''}>
      <div class="row"><span class="no">#${t.no}</span><span class="title">${esc(t.title)}</span>${planPending(t) ? '<span class="plan-tag">รออนุมัติแผน</span>' : ''}${askPending(t) ? '<span class="plan-tag">รอคุณตอบ</span>' : ''}${t.peer && (t.peer.state === 'checking' || t.peer.state === 'fixing') ? `<span class="peer-tag">🔍 ${esc(agentName(t.peer.reviewer))} ตรวจ</span>` : ''}${chainWait(t) ? `<span class="peer-tag">⛓ รอ #${chainWait(t).no}</span>` : ''}${handoffPending(t) ? '<span class="plan-tag">⛓ รอคุณส่งต่อ</span>' : ''}${splitPending(t) ? '<span class="plan-tag">🧩 รออนุมัติแบ่งงาน</span>' : ''}${t.noPeer ? '<span class="tag">ไม่ต้อง QA</span>' : ''}${t.priority !== 'normal' ? `<span class="prio-${t.priority}">${PRIORITY[t.priority]}</span>` : ''}</div>
      <div class="sub"><span class="who">${av(t.assignee, 'av sm')} ${esc(agentName(t.assignee))}</span>
        ${t.checklist.length ? `<span class="progress"><i style="width:${Math.round((done / t.checklist.length) * 100)}%"></i></span><span>${done}/${t.checklist.length}</span>` : ''}
        <span class="spacer"></span><span>${ago(t.updatedAt)}</span></div>
      ${last && last.text && t.status !== 'todo' ? `<p class="last">${esc(last.text.split('\n')[0])}</p>` : ''}
    </button>`;
  }
  /* "แจ้งกลับเว็บต้นทาง": the server's summary to edit, then copied; with the extension it opens the task's page and types it
     into the comment box (you press the site's send button), without it the page opens and you paste */
  async function openReply(t) {
    const r = await requestDir({ t: 'ticket-reply', id: t.id });
    if (!r) return;
    const d = $('#replyDialog'), ta = $('#replyText'), go = $('#replyGo');
    $('#replyTitle').textContent = `แจ้งกลับ #${t.no} ${t.title}`;
    ta.value = r.text;
    $('#replyNote').textContent = !r.link ? 'งานนี้ไม่มีลิงก์เว็บต้นทาง คัดลอกสรุปไปวางเองได้ (ใส่ลิงก์ได้ที่ "แก้ไข")'
      : r.ext ? 'แก้ข้อความได้ก่อน แล้วกด "วางในหน้างาน": Chrome เปิดหน้างานแล้ววางสรุปในช่องคอมเมนต์ให้ (เว็บที่ใช้ครั้งแรก ให้คลิกช่องนั้นหนึ่งครั้ง ครั้งต่อไปจะจำไว้) แล้วคุณกดส่งในหน้านั้นเอง'
        : 'ไม่เห็นส่วนเสริม Deskside Office ใน Chrome: จะคัดลอกสรุปแล้วเปิดหน้างานให้ กด Ctrl+V วางในช่องคอมเมนต์เอง';
    go.hidden = !r.link;
    go.textContent = r.ext ? 'วางในหน้างาน ↗' : 'คัดลอกแล้วเปิดหน้างาน ↗';
    const copy = async () => {
      try { await navigator.clipboard.writeText(ta.value); return true; } catch { ta.select(); try { return document.execCommand('copy'); } catch { return false; } }
    };
    $('#replyCopy').onclick = async () => { if (await copy()) toast('คัดลอกสรุปแล้ว', 'ok'); else toast('คัดลอกไม่ได้ เลือกข้อความแล้วกด Ctrl+C', 'error'); };
    go.onclick = async () => {
      await copy();
      if (r.ext) send({ t: 'ticket-reply-go', id: t.id, text: ta.value });
      else { window.open(r.link, '_blank', 'noopener'); toast('คัดลอกสรุปแล้ว กด Ctrl+V ในช่องคอมเมนต์ของหน้างาน', 'ok'); }
      d.close();
    };
    $('#replyX').onclick = () => d.close();
    d.showModal();
    ta.focus();
    ta.setSelectionRange(0, 0);
    ta.scrollTop = 0;
  }
  const tdMenuClose = () => { const m = $('#tdMenu'); if (m && !m.hidden) { m.hidden = true; const b = $('#tdMore'); if (b) b.setAttribute('aria-expanded', 'false'); } };
  document.addEventListener('click', (e) => { if (!e.target.closest('.td-more-wrap')) tdMenuClose(); });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') tdMenuClose(); });
  function renderTicketDetail(t) {
    const box = $('#ticketDetail');
    const running = [...state.tasks.values()].some((x) => x.ticketId === t.id && (x.status === 'running' || x.status === 'queued'));
    const done = t.checklist.filter((c) => c.done).length;
    const parent = t.parentId && state.tickets.get(t.parentId);
    const meeting = t.meetingId && state.meetings.get(t.meetingId);
    const kids = [...state.tickets.values()].filter((k) => k.parentId === t.id).sort((x, y) => x.no - y.no);
    const prev = t.after && state.tickets.get(t.after);
    const nexts = [...state.tickets.values()].filter((k) => k.after === t.id).sort((x, y) => x.no - y.no);
    const link = (k) => `<button type="button" class="linkbtn" data-kid="${k.id}">#${k.no} ${esc(k.title)}</button> ${av(k.assignee, 'av sm')} ${esc(agentName(k.assignee))} ${stChip(k.status)}`;
    box.innerHTML = `
      <div class="ft-ticket-nav"><button class="back" type="button" id="tdBack">← งานทั้งหมด</button>
      ${t.assignee && !replay.on ? `<button type="button" class="ft-launch" id="tdFollow">${ic('follow')} Follow Task</button>` : ''}</div>
      <h2 class="td-title"><span class="no">#${t.no}</span>${esc(t.title)}</h2>
      <div class="statusbar" role="group" aria-label="สถานะ">${Object.keys(STATUS).map((s) => `<button type="button" data-s="${s}" aria-pressed="${t.status === s}">${STATUS[s]}</button>`).join('')}</div>
      <div class="td-fields">
        <label>คนรับผิดชอบ<select id="tdAssignee"><option value="">ยังไม่มีคนรับ</option>${[...state.agents.values()].map((a) => `<option value="${esc(a.id)}" ${a.id === t.assignee ? 'selected' : ''}>${esc(a.name)}</option>`).join('')}</select></label>
        <label>ความสำคัญ<select id="tdPriority">${opts(PRIORITY, t.priority)}</select></label>
      </div>
      <div class="td-acts">
        <div class="td-bar">
          ${t.status === 'review' || t.status === 'blocked' ? '<button class="btn small primary" type="button" id="tdReview">ตรวจงาน</button>' : ''}
          <button type="button" class="td-btn" id="tdDiff">ดูไฟล์ที่แก้</button>
          ${t.link ? '' : '<button type="button" class="td-btn" id="tdReply" title="สรุปงานนี้ไว้วางที่ไหนก็ได้">คัดลอกสรุปงาน</button>'}
          <div class="td-more-wrap">
            <button type="button" class="td-more" id="tdMore" aria-label="เพิ่มเติม" aria-haspopup="menu" aria-expanded="false"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="5" cy="12" r="1.8"/><circle cx="12" cy="12" r="1.8"/><circle cx="19" cy="12" r="1.8"/></svg></button>
            <div class="td-menu" id="tdMenu" role="menu" hidden>
              <button type="button" role="menuitem" id="tdEdit">แก้ไขงาน</button>
              <button type="button" role="menuitem" class="danger" id="tdDelete">ลบงาน</button>
            </div>
          </div>
        </div>
        <div class="td-cards${t.link ? '' : ' one'}">
          <section class="td-ai" aria-label="สั่ง AI">
            <header class="td-ai-hd">
              <span class="td-ai-tag">AI</span>
              ${t.assignee ? `${av(t.assignee, 'av sm')}<b>${esc(agentName(t.assignee))}</b>` : '<b class="none">ยังไม่มีคนรับผิดชอบ</b>'}
              <small>ใช้ token เมื่อสั่ง</small>
            </header>
            <p>${t.assignee ? `ให้${esc(agentName(t.assignee))}ลงมือต่อ ถามเรื่องงานนี้ หรือขอสรุปว่าทำถึงไหน` : 'เลือกคนรับผิดชอบด้านบนก่อน แล้วสั่งงานได้ที่นี่'}</p>
            <div class="td-ai-acts">
              <button type="button" class="td-ai-go" id="tdStart" ${running || !t.assignee ? 'disabled' : ''}>${running ? 'กำลังทำอยู่' : t.planFirst && !(t.plan && t.plan.state === 'approved') ? 'สั่งวางแผน' : t.status === 'todo' ? 'สั่งเริ่มทำ' : 'สั่งทำต่อ'}</button>
              <button type="button" class="td-ai-btn" id="tdAskAI" ${!t.assignee ? 'disabled' : ''} title="เปิดแชทกับคนรับผิดชอบ พร้อมแนบสิ่งที่สั่ง รายงาน และ diff ของงานนี้">ถาม AI เรื่องนี้</button>
              <button type="button" class="td-ai-btn" id="tdAsk" ${!t.assignee ? 'disabled' : ''} title="ให้คนรับผิดชอบสรุปว่าทำถึงไหน">ขออัปเดต</button>
              <button type="button" class="td-ai-btn" id="tdChat" ${!t.assignee ? 'disabled' : ''} title="เปิดแชทกับคนรับผิดชอบ">เปิดแชท</button>
            </div>
          </section>
          ${t.link ? `<section class="td-src${t.replied ? ' sent' : ''}" aria-label="แจ้งกลับเว็บต้นทาง">
            <div class="td-src-hd"><span class="td-src-tag">เว็บต้นทาง</span><b title="${esc(t.link)}">${esc((() => { try { return new URL(t.link).hostname; } catch { return t.link; } })())}</b><span class="td-src-st">${t.replied ? `แจ้งแล้ว ${t.replied.at ? new Date(t.replied.at).toLocaleString('th-TH', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : ''}` : 'ยังไม่ได้แจ้ง'}</span></div>
            <p>ส่งสรุปผลงานนี้ไปวางในหน้างานของเว็บต้นทาง แก้ข้อความก่อนได้ คุณกดส่งในเว็บนั้นเอง</p>
            <button type="button" class="td-src-go" id="tdReply">${t.replied ? 'แจ้งกลับอีกครั้ง' : 'แจ้งกลับเว็บต้นทาง'}</button>
          </section>` : ''}
        </div>
      </div>
      ${t.detail ? `<div class="td-detail">${esc(t.detail)}</div>` : ''}
      ${prev || nexts.length ? `<div class="h3">งานต่อกันเป็นสาย</div><ul class="kids">
        ${prev ? `<li>ต่อจาก ${link(prev)}${chainWait(t) ? ' <span class="tag">เสร็จแล้วจะถามคุณก่อนส่งต่อ</span>' : ''}</li>` : ''}
        ${nexts.map((k) => `<li>ถัดไป ${link(k)}</li>`).join('')}</ul>
        ${handoffPending(t) ? `<div class="actions"><button class="btn small primary" type="button" id="tdHandoff" ${t.assignee && !running ? '' : 'disabled'}>อนุมัติ ส่งต่อให้ ${esc(agentName(t.assignee))}</button></div>` : ''}` : ''}
      ${t.plan ? `<div class="h3">แผนของ ${esc(agentName(t.plan.agentId))} ${t.plan.state === 'approved' ? '<span class="badge-st done">✓ อนุมัติแล้ว</span>' : t.plan.state === 'revise' ? '<span class="badge-st review">ขอปรับแล้ว</span>' : '<span class="badge-st plan">รออนุมัติ</span>'}</div><div class="plan-doc">${md(t.plan.text)}</div>${planPending(t) && !running ? planActsHTML(t) : ''}` : t.planFirst ? '<p class="dlg-note">📋 งานนี้ต้องส่งแผนให้คุณอนุมัติก่อนลงมือ</p>' : ''}
      ${t.ask ? `<div class="h3">คำถามจาก ${esc(agentName(t.ask.agentId))} ${askPending(t) ? '<span class="badge-st plan">รอคุณตอบ</span>' : '<span class="badge-st done">✓ ตอบแล้ว</span>'}</div>${askDocHTML(null, t.ask.questions)}${askPending(t) && !running ? askActsHTML(t) : ''}` : ''}
      ${t.peer ? `<p class="dlg-note">ตรวจโดยเพื่อนก่อนถึงคุณ: ${peerBadge(t)}</p>${t.peer.state === 'issues' && t.peer.notes ? `<div class="plan-doc">${md(t.peer.notes)}</div>` : ''}` : ''}
      ${splitPending(t) ? `<p class="dlg-note">${esc(agentName(t.split.agentId))} เสนอแบ่งงาน ${t.split.items.length} งาน <button type="button" class="btn small primary" id="tdSplit">ดูและอนุมัติ</button></p>` : ''}
      ${kids.length ? `<div class="h3">งานย่อยที่แบ่งให้ทีม${t.waitChildren ? ' <span class="tag">รอทุกคนเสร็จแล้วจะรวมงาน</span>' : ''}</div><ul class="kids">${kids.map((k) => `<li><button type="button" class="linkbtn" data-kid="${k.id}">#${k.no} ${esc(k.title)}</button> ${av(k.assignee, 'av sm')} ${esc(agentName(k.assignee))} ${stChip(k.status)}${k.noPeer ? ' <span class="tag">ไม่ต้อง QA</span>' : ''}</li>`).join('')}</ul>` : ''}
      ${t.checklist.length ? `<div class="h3">รายการย่อยที่ ${esc(agentName(t.assignee))} วางไว้ (${done}/${t.checklist.length})</div><ul class="checklist">${t.checklist.map((c) => `<li class="${c.done ? 'done' : c.active ? 'active' : ''}">${esc(c.text)}</li>`).join('')}</ul>` : ''}
      ${meeting ? `<p class="dlg-note">มาจากประชุม <button class="linkbtn" type="button" id="tdMeeting">${esc(meeting.title)}</button></p>` : ''}
      ${parent ? `<p class="dlg-note">เป็นงานย่อยของ <button class="linkbtn" type="button" id="tdParent">#${parent.no} ${esc(parent.title)}</button></p>` : ''}
      <div class="h3">ความคืบหน้า</div>
      <ol class="timeline">${t.updates.slice().reverse().map((u) => `<li><div class="tl-meta">${av(u.by === 'user' ? 'user' : u.by, 'av sm')} <b>${esc(String(u.by).startsWith('meeting:') ? 'ที่ประชุม' : agentName(u.by))}</b> ${stChip(u.status)} <span>${ago(u.ts)}</span></div>${u.text ? `<div class="tl-text">${esc(u.text)}</div>` : ''}</li>`).join('')}</ol>
      <form class="comment" id="tdComment" autocomplete="off"><input placeholder="เขียนบันทึกหรือความเห็น" aria-label="บันทึก"><button class="btn small" type="submit">บันทึก</button></form>`;
    $('#tdBack').addEventListener('click', () => { state.ticketView = null; renderTickets(); });
    $('#tdFollow')?.addEventListener('click', () => followTask.start({ ticketId: t.id }));
    $$('.statusbar button', box).forEach((b) => b.addEventListener('click', () => send({ t: 'ticket-edit', id: t.id, patch: { status: b.dataset.s } })));
    $('#tdAssignee').addEventListener('change', (e) => send({ t: 'ticket-edit', id: t.id, patch: { assignee: e.target.value || null } }));
    $('#tdPriority').addEventListener('change', (e) => send({ t: 'ticket-edit', id: t.id, patch: { priority: e.target.value } }));
    $('#tdStart').addEventListener('click', () => send({ t: 'ticket-start', id: t.id }));
    if ($('#tdHandoff')) $('#tdHandoff').addEventListener('click', () => send({ t: 'chain-approve', id: t.id }));
    if ($('#tdSplit')) $('#tdSplit').addEventListener('click', () => openReview(t.id));
    $('#tdAsk').addEventListener('click', () => send({ t: 'ticket-ask', id: t.id }));
    $('#tdDiff').addEventListener('click', () => openDiff({ ticketId: t.id }));
    $('#tdReply').addEventListener('click', () => openReply(t));
    $('#tdAskAI').addEventListener('click', () => askAbout(t.assignee, { ticketId: t.id }, `งาน #${t.no} ${t.title}`, ''));
    if ($('#tdReview')) $('#tdReview').addEventListener('click', () => openReview(t.id));
    bindPlanActs(box);
    bindAskActs(box);
    $$('[data-kid]', box).forEach((b) => b.addEventListener('click', () => { state.ticketView = b.dataset.kid; renderTickets(); }));
    $('#tdChat').addEventListener('click', () => openChat(t.assignee));
    $('#tdMore').addEventListener('click', (e) => { e.stopPropagation(); const m = $('#tdMenu'); m.hidden = !m.hidden; e.currentTarget.setAttribute('aria-expanded', String(!m.hidden)); });
    $('#tdEdit').addEventListener('click', () => openTicketDialog(t));
    $('#tdDelete').addEventListener('click', async () => { if (await ask({ title: `ลบงาน #${t.no}?`, text: t.title, ok: 'ลบงาน', danger: true })) send({ t: 'ticket-delete', id: t.id }); });
    if (meeting) $('#tdMeeting').addEventListener('click', () => { state.meetingView = t.meetingId; showTab('meetings'); });
    if (parent) $('#tdParent').addEventListener('click', () => { state.ticketView = t.parentId; renderTickets(); });
    $('#tdComment').addEventListener('submit', (e) => {
      e.preventDefault();
      const input = e.target.querySelector('input');
      if (input.value.trim() && send({ t: 'ticket-edit', id: t.id, patch: { comment: input.value.trim() } })) input.value = '';
    });
  }
  $('#ticketFilter').addEventListener('change', (e) => { state.ticketFilter = e.target.value; renderTickets(); });
  $('#tkQ').addEventListener('input', (e) => { tkView.q = e.target.value; renderTickets(); });
  $('#tkSt').addEventListener('change', (e) => { tkView.st = e.target.value; tkSave(); renderTickets(); });
  $('#tkSort').addEventListener('change', (e) => { tkView.sort = e.target.value; tkSave(); renderTickets(); });
  $('#tkFlat').addEventListener('click', () => { tkView.flat = !tkView.flat; tkSave(); renderTickets(); });
  // "งานใหม่" everywhere = one chooser: write it yourself, or bring it in from a work site
  $('#ticketNewBtn').addEventListener('click', (e) => newPick(e.currentTarget));
  $('#newTicketBtn').addEventListener('click', (e) => newPick(e.currentTarget));

  const tdlg = $('#ticketDialog');
  const tform = $('#ticketForm');
  let editingTicket = null;
  function openTicketDialog(ticket, assignee) {
    editingTicket = ticket ? ticket.id : null;
    $('#ticketDlgTitle').textContent = ticket ? `แก้ไข #${ticket.no}` : 'งานใหม่';
    $('#ticketSave').textContent = ticket ? 'บันทึก' : 'สร้างงาน';
    tform.assignee.innerHTML = `<option value="">ยังไม่มีคนรับ</option>` + [...state.agents.values()].map((a) => `<option value="${esc(a.id)}">${esc(a.name)} (${esc(a.role || '')})</option>`).join('');
    tform.title.value = ticket ? ticket.title : '';
    tform.detail.value = ticket ? ticket.detail : '';
    tform.link.value = ticket ? ticket.link || '' : '';
    tform.assignee.value = ticket ? ticket.assignee || '' : assignee || state.chatWith || '';
    tform.priority.value = ticket ? ticket.priority : 'normal';
    tform.planFirst.checked = ticket ? !!ticket.planFirst : !!(state.config && state.config.settings.planFirst);
    // any unfinished ticket can come before this one (plus the current one, even if it is done)
    const before = [...state.tickets.values()].filter((t) => (!ticket || t.id !== ticket.id) && (t.status !== 'done' || (ticket && t.id === ticket.after))).sort((a, b) => b.no - a.no);
    tform.after.innerHTML = `<option value="">ไม่ต้องรอ</option>` + before.map((t) => `<option value="${esc(t.id)}">#${t.no} ${esc(t.title.length > 48 ? t.title.slice(0, 47) + '…' : t.title)} · ${esc(agentName(t.assignee))}</option>`).join('');
    tform.after.value = ticket ? ticket.after || '' : '';
    tform.start.checked = true;
    renderTicketStart();
    renderTicketModel();
    tdlg.showModal();
    tform.title.focus();
  }
  // which model the assignee will work with, and why it may stay on the one their conversation has
  function renderTicketModel() {
    const el = $('#ticketModelHint');
    const a = state.agents.get(tform.assignee.value);
    const plan = tform.planFirst.checked;
    const nm = !editingTicket && nextModel(a, plan ? 'plan' : 'work');
    el.hidden = !nm;
    if (!nm) return;
    el.classList.toggle('warn', nm.kept);
    const what = plan ? 'วางแผน' : 'ทำงานนี้';
    el.innerHTML = nm.kept
      ? `${esc(a.name)}จะ${what}ด้วย <b>${esc(modelLabel(nm.use))}</b> ไม่ใช่ ${esc(modelLabel(nm.want))} เพราะ${esc(keptWhy(a))} <button type="button" class="t-compact">สรุปแล้วเริ่มใหม่ก่อน</button>`
      : `${esc(a.name)}จะ${what}ด้วย <b>${esc(modelLabel(nm.use))}</b>${nm.compacting ? ' (หลังสรุปบทสนทนาเสร็จ)' : ''}`;
    const b = el.querySelector('.t-compact');
    if (b) b.addEventListener('click', () => { b.disabled = true; send({ t: 'session-compact', agentId: a.id }); });
  }
  // with an unfinished ticket before it, it waits: when that one is done you approve the hand-off
  function renderTicketStart() {
    const prev = state.tickets.get(tform.after.value);
    const wait = prev && prev.status !== 'done';
    $('#ticketStartRow').hidden = !!editingTicket || wait;
    $('#ticketChainNote').hidden = !wait;
    if (wait) $('#ticketChainNote').textContent = `รอ #${prev.no} เสร็จก่อน แล้วจะถามคุณก่อนส่งต่อ`;
  }
  tform.after.addEventListener('change', renderTicketStart);
  tform.assignee.addEventListener('change', renderTicketModel);
  tform.planFirst.addEventListener('change', renderTicketModel);
  $('#ticketCancel').addEventListener('click', () => tdlg.close());
  tform.addEventListener('submit', (e) => {
    e.preventDefault();
    const data = { title: tform.title.value, detail: tform.detail.value, link: tform.link.value.trim(), assignee: tform.assignee.value || null, priority: tform.priority.value, planFirst: tform.planFirst.checked, after: tform.after.value || null };
    const ok = editingTicket ? send({ t: 'ticket-edit', id: editingTicket, patch: data }) : send({ t: 'ticket-create', ticket: data, start: tform.start.checked && !!data.assignee });
    if (ok) tdlg.close();
  });

  /* ================= meetings ================= */

  function renderMeetings() {
    if (!state.config) return;
    const m = state.meetingView && state.meetings.get(state.meetingView);
    $('#meetingList').hidden = !!m;
    $('#meetingDetail').hidden = !m;
    if (m) return renderMeetingDetail(m);
    const list = [...state.meetings.values()].sort((a, b) => b.createdAt - a.createdAt);
    const box = $('#meetingList');
    if (!list.length) { box.innerHTML = `<p class="empty">ยังไม่เคยประชุม ลองกด "สแตนด์อัพตอนนี้" ให้ทุกคนมาอัปเดตงานกัน</p>`; return; }
    box.innerHTML = list.map((x) => {
      const live = x.status === 'gathering' || x.status === 'live';
      const label = { gathering: 'กำลังรวมตัว', live: 'กำลังประชุม', done: 'จบแล้ว', cancelled: 'ยกเลิก' }[x.status];
      return `<button type="button" class="mrow ${live ? 'live' : ''}" data-id="${x.id}">
        <div class="row"><span class="title">${esc(x.title)}</span><span class="st ${live ? 'st-blocked' : x.status === 'done' ? 'st-done' : 'st-todo'}">${label}</span></div>
        <div class="sub">${ago(x.createdAt)}${x.status === 'done' ? `, ได้งานต่อ ${x.actions.length} รายการ` : live && x.speaker ? `, ${esc(agentName(x.speaker))} กำลังพูด` : ''}</div>
        <div class="faces">${x.attendees.map((id) => av(id)).join('')}</div></button>`;
    }).join('');
    $$('.mrow', box).forEach((b) => b.addEventListener('click', () => { state.meetingView = b.dataset.id; renderMeetings(); }));
  }
  function renderMeetingDetail(m) {
    const live = m.status === 'gathering' || m.status === 'live';
    const box = $('#meetingDetail');
    const waiting = m.attendees.filter((id) => !m.turns.some((t) => t.agentId === id) && id !== m.speaker);
    box.innerHTML = `
      <button class="back" type="button" id="mdBack">← ประชุมทั้งหมด</button>
      <h2 class="td-title">${esc(m.title)}</h2>
      ${m.agenda ? `<div class="td-detail">${esc(m.agenda)}</div>` : ''}
      <div class="faces">${m.attendees.map((id) => av(id)).join('')}</div>
      <div class="actions" style="margin-top:10px">${live ? '<button class="btn small" type="button" id="mdGo">ไปดูที่ห้องประชุม</button><button class="btn small ghost danger" type="button" id="mdCancel">ยกเลิกประชุม</button>' : '<button class="btn small ghost danger" type="button" id="mdDelete">ลบประชุมนี้</button>'}</div>
      ${m.status === 'gathering' ? `<p class="dlg-note">รอทุกคนทำงานที่ค้างให้เสร็จแล้วเดินมาที่ห้องประชุม</p>` : ''}
      <div class="h3">ใครพูดอะไร</div>
      <ol class="turns">${m.turns.map((t) => `<li>${av(t.agentId)}<div class="bub"><b>${esc(agentName(t.agentId))}</b>${esc(t.text)}</div></li>`).join('')}
        ${live && m.speaker ? `<li class="speaking">${av(m.speaker)}<div class="bub"><b>${esc(agentName(m.speaker))}</b>${m.turns.length >= m.attendees.length ? 'กำลังสรุปการประชุม…' : 'กำลังพูด…'}</div></li>` : ''}</ol>
      ${live && waiting.length ? `<p class="dlg-note">รอพูด: ${waiting.map((id) => esc(agentName(id))).join(', ')}</p>` : ''}
      ${m.minutes ? `<div class="h3">สรุปการประชุม</div><div class="minutes">${esc(m.minutes)}</div>` : ''}
      ${m.actions.length ? `<div class="h3">งานที่ได้จากที่ประชุม</div>${m.actions.map((id) => state.tickets.get(id)).filter(Boolean).map(ticketRow).join('')}` : ''}`;
    $('#mdBack').addEventListener('click', () => { state.meetingView = null; renderMeetings(); });
    const go = $('#mdGo');
    if (go) go.addEventListener('click', () => { Office.focusZone('__meeting'); state.zone = '__meeting'; renderZones(); });
    const cancel = $('#mdCancel');
    if (cancel) cancel.addEventListener('click', async () => { if (await ask({ title: 'ยกเลิกประชุมนี้?', text: m.title, ok: 'ยกเลิกประชุม', cancel: 'ไม่ยกเลิก', danger: true })) send({ t: 'meeting-cancel', id: m.id }); });
    const del = $('#mdDelete');
    if (del) del.addEventListener('click', async () => { if (await ask({ title: 'ลบประชุมนี้?', text: `${m.title}\nบันทึกการพูดและสรุปจะหายไป งานที่ได้จากที่ประชุมยังอยู่`, ok: 'ลบ', danger: true }) && send({ t: 'meeting-delete', id: m.id })) { state.meetingView = null; renderMeetings(); } });
    $$('.trow', box).forEach((b) => b.addEventListener('click', () => { state.ticketView = b.dataset.id; showTab('tickets'); }));
  }

  const mdlg = $('#meetingDialog');
  const mform = $('#meetingForm');
  const PRESETS = [
    { label: 'สแตนด์อัพ', title: 'สแตนด์อัพประจำวัน', agenda: 'แต่ละคนอัปเดต: เมื่อวานทำอะไร วันนี้จะทำอะไร ติดอะไรบ้าง' },
    { label: 'วางแผนสปรินต์', title: 'วางแผนสปรินต์', agenda: 'ดูงานที่ค้าง เลือกสิ่งที่จะทำในรอบนี้ แบ่งงานให้ชัดว่าใครทำอะไร' },
    { label: 'รีวิวงานที่เสร็จ', title: 'รีวิวงาน', agenda: 'ดูงานที่รอตรวจ ชี้จุดที่ต้องแก้ และตกลงว่าอะไรพร้อมส่ง' },
    { label: 'แก้ปัญหาที่ติด', title: 'เคลียร์ปัญหาที่ติดอยู่', agenda: 'คุยเรื่องงานที่สถานะติดปัญหา หาทางแก้และคนรับผิดชอบ' },
  ];
  function openMeetingDialog(preset) {
    mform.reset();
    $('#meetingPresets').innerHTML = PRESETS.map((p, i) => `<button type="button" data-i="${i}">${esc(p.label)}</button>`).join('');
    $$('#meetingPresets button').forEach((b) => b.addEventListener('click', () => { const p = PRESETS[b.dataset.i]; mform.title.value = p.title; mform.agenda.value = p.agenda; }));
    $('#attendeeList').innerHTML = [...state.agents.values()].map((a) => `<label><input type="checkbox" value="${esc(a.id)}" checked> ${av(a.id)} ${esc(a.name)}</label>`).join('');
    if (preset) { mform.title.value = preset.title || ''; mform.agenda.value = preset.agenda || ''; }
    mdlg.showModal();
    mform.title.focus();
  }
  mform.addEventListener('submit', (e) => {
    e.preventDefault();
    const attendees = $$('#attendeeList input:checked').map((i) => i.value);
    if (!attendees.length) return toast('เลือกผู้เข้าประชุมอย่างน้อยหนึ่งคน', 'error');
    if (send({ t: 'meeting-create', meeting: { title: mform.title.value, agenda: mform.agenda.value, attendees, autoStart: mform.autoStart.checked } })) {
      mdlg.close(); state.meetingView = null; showTab('meetings');
    }
  });
  $('#meetingCancel').addEventListener('click', () => mdlg.close());
  $('#meetingNewBtn').addEventListener('click', () => openMeetingDialog());
  $('#newMeetingBtn').addEventListener('click', () => openMeetingDialog());
  $('#standupBtn').addEventListener('click', () => {
    const p = PRESETS[0];
    send({ t: 'meeting-create', meeting: { title: p.title, agenda: p.agenda, attendees: [...state.agents.keys()], autoStart: false } });
  });

  /* ================= feed ================= */

  function renderFeed() {
    const today = new Date(); today.setHours(0, 0, 0, 0);
    const t0 = today.getTime();
    const tickets = [...state.tickets.values()];
    const doneToday = state.feed.filter((f) => f.ts >= t0 && f.kind === 'ticket-status' && f.status === 'done').length;
    const newToday = tickets.filter((t) => t.createdAt >= t0).length;
    const blocked = tickets.filter((t) => t.status === 'blocked').length;
    const meetings = [...state.meetings.values()].filter((m) => m.createdAt >= t0).length;
    $('#today').innerHTML = `<div class="today-title">วันนี้</div>
      <div class="stat"><b style="color:var(--mint)">${doneToday}</b><span>งานเสร็จ</span></div>
      <div class="stat"><b style="color:var(--sky)">${newToday}</b><span>งานใหม่</span></div>
      <div class="stat"><b style="color:#ff8a93">${blocked}</b><span>ติดปัญหา</span></div>
      <div class="stat"><b style="color:var(--lilac)">${meetings}</b><span>ประชุม</span></div>`;
    const list = state.feed.slice().reverse().slice(0, 100);
    $('#feed').innerHTML = list.length ? list.map((f) => `<li class="${f.ts > state.feedSeen ? 'unread' : ''}"><span class="ico">${FEED_ICON[f.kind] || '•'}</span><div>${f.ticketId || f.meetingId ? `<button type="button" data-ticket="${f.ticketId || ''}" data-meeting="${f.meetingId || ''}">${esc(f.text)}</button>` : esc(f.text)}<time>${ago(f.ts)}</time></div></li>`).join('') : '<li class="empty">ยังไม่มีอะไรเกิดขึ้น</li>';
    $$('#feed button').forEach((b) => b.addEventListener('click', () => {
      if (b.dataset.ticket && state.tickets.has(b.dataset.ticket)) { state.ticketView = b.dataset.ticket; showTab('tickets'); }
      else if (b.dataset.meeting && state.meetings.has(b.dataset.meeting)) { state.meetingView = b.dataset.meeting; showTab('meetings'); }
    }));
    renderCost();
    const unread = state.tab === 'feed' ? 0 : state.feed.filter((f) => f.ts > state.feedSeen).length;
    $('#feedBadge').textContent = unread ? (unread > 99 ? '99+' : unread) : '';
  }

  /* ================= calendar (Outlook) ================= */

  const hhmm = (ts) => new Date(ts).toLocaleTimeString('th-TH', { hour: '2-digit', minute: '2-digit' });
  const dayKey = (ts) => { const d = new Date(ts); d.setHours(0, 0, 0, 0); return d.getTime(); };
  function dayLabel(ts) {
    const d = dayKey(ts), t = dayKey(Date.now());
    if (d === t) return 'วันนี้';
    if (d === t + 86400000) return 'พรุ่งนี้';
    return new Date(ts).toLocaleDateString('th-TH', { weekday: 'long', day: 'numeric', month: 'short' });
  }
  function inMin(ts) {
    const m = Math.round((ts - Date.now()) / 60000);
    if (m < 60) return `อีก ${Math.max(1, m)} นาที`;
    const h = Math.floor(m / 60), r = m % 60;
    return `อีก ${h} ชม.${r ? ` ${r} นาที` : ''}`;
  }
  function calNowNext() {
    const t = Date.now();
    const timed = (state.calendar.events || []).filter((e) => !e.allDay && e.busy !== 'free');
    const now = timed.find((e) => e.start <= t && e.end > t) || null;
    const next = timed.find((e) => e.start > t) || null;
    return { now, next };
  }
  function renderCalChip() {
    const chip = $('#calChip');
    const { now, next } = calNowNext();
    Office.setCalendar({ now, next });
    if (!state.calendar.configured || (!now && !next)) { chip.hidden = true; return; }
    chip.hidden = false;
    chip.classList.toggle('now', !!now);
    const soon = !now && next && next.start - Date.now() < 15 * 60000;
    chip.classList.toggle('soon', !!soon);
    if (now) chip.innerHTML = `<i style="background:var(--alarm)"></i><span>ตอนนี้: <b>${esc(now.title)}</b> ถึง ${hhmm(now.end)}</span>`;
    else chip.innerHTML = `<i style="background:var(--sun)"></i><span><b>${hhmm(next.start)}</b> ${esc(next.title)} ${dayKey(next.start) === dayKey(Date.now()) ? `(${inMin(next.start)})` : `(${dayLabel(next.start)})`}</span>`;
  }
  function remindCalendar() {
    const t = Date.now();
    for (const e of state.calendar.events || []) {
      if (e.allDay || e.busy === 'free' || state.reminded.has(e.id)) continue;
      const left = e.start - t;
      if (left > 0 && left <= 10 * 60000) {
        state.reminded.add(e.id);
        toast(`อีก ${Math.max(1, Math.round(left / 60000))} นาที: ${e.title}${e.location ? ` (${e.location})` : ''}`, 'info');
        if (window.Notification && Notification.permission === 'granted') {
          try { new Notification(`อีก ${Math.max(1, Math.round(left / 60000))} นาที: ${e.title}`, { body: e.location || (e.online ? 'ประชุมออนไลน์' : ''), icon: 'icon.png' }); } catch { /* ignore */ }
        }
      }
    }
  }
  function renderCalendar() {
    renderCalChip();
    const cal = state.calendar;
    const box = $('#calList');
    $('#calRefresh').hidden = !cal.configured;
    $('#calInfo').textContent = !cal.configured ? 'ยังไม่ได้เชื่อม Outlook' : cal.updatedAt ? `ซิงค์ล่าสุด ${ago(cal.updatedAt)}` : 'กำลังซิงค์ครั้งแรก…';
    if (state.tab !== 'calendar') return;
    if (!cal.configured) {
      box.innerHTML = `<div class="empty">ยังไม่ได้เชื่อมปฏิทิน Outlook<br>ใส่ลิงก์ ICS จาก Outlook แล้วนัดของคุณจะขึ้นที่นี่ บนป้ายมุมจอ และบนจอห้องประชุมในออฟฟิศ<br><br><button class="btn small primary" type="button" id="calSetup">ไปที่ตั้งค่า</button></div>`;
      $('#calSetup').addEventListener('click', () => openSettings('cal'));
      return;
    }
    const t = Date.now();
    const evs = (cal.events || []).filter((e) => e.end > dayKey(t) && e.start < dayKey(t) + cal.days * 86400000);
    let html = cal.error ? `<div class="cal-err">${esc(cal.error)}</div>` : '';
    if (!evs.length) html += `<p class="empty">ไม่มีนัดใน ${cal.days} วันข้างหน้า</p>`;
    let lastDay = null;
    for (const e of evs) {
      const dk = dayKey(e.start);
      if (dk !== lastDay) {
        lastDay = dk;
        const count = evs.filter((x) => dayKey(x.start) === dk && !x.allDay).length;
        html += `<div class="cal-day"><b>${dayLabel(e.start)}</b>${count ? `<span>${count} นัด</span>` : ''}</div>`;
      }
      const now = !e.allDay && e.start <= t && e.end > t;
      const past = e.end <= t;
      const soon = !now && !past && e.start - t < 60 * 60000;
      html += `<div class="cal-ev ${now ? 'now' : ''} ${past ? 'past' : ''}">
        <div class="when">${e.allDay ? 'ทั้งวัน' : `${hhmm(e.start)}<small>ถึง ${hhmm(e.end)}</small>`}</div>
        <div class="what"><div class="ttl">${esc(e.title)}</div>
          <div class="meta">${now ? '<span class="tag">กำลังประชุม</span>' : soon ? `<span class="tag soon">${inMin(e.start)}</span>` : ''}${e.busy === 'free' ? '<span class="tag free">ว่าง</span>' : ''}${e.busy === 'oof' ? '<span class="tag free">ไม่อยู่</span>' : ''}${e.location ? `<span>${esc(e.location)}</span>` : ''}${e.online && !e.location ? '<span>ประชุมออนไลน์</span>' : ''}</div>
          ${past || e.allDay ? '' : `<div class="acts">${e.teams ? `<a class="btn small" href="${esc(e.teams)}" target="_blank" rel="noopener">เข้า Teams</a>` : ''}<button class="btn small ghost" type="button" data-prep="${esc(e.id)}">ให้ทีมเตรียมตัว</button></div>`}
        </div></div>`;
    }
    box.innerHTML = html;
    $$('[data-prep]', box).forEach((b) => b.addEventListener('click', () => {
      const e = evs.find((x) => x.id === b.dataset.prep);
      if (e) prepMeeting(e);
    }));
  }
  function prepMeeting(e) {
    openMeetingDialog({
      title: `เตรียมตัวก่อน: ${e.title}`,
      agenda: `${config0().player.name} มีนัด "${e.title}" ${dayLabel(e.start)} ${hhmm(e.start)}${e.location ? ` ที่ ${e.location}` : ''}\nให้แต่ละคนสรุปความคืบหน้าที่เกี่ยวข้อง สิ่งที่ควรนำเสนอ และเรื่องที่ยังติดอยู่ เพื่อให้หัวหน้าเตรียมตัวเข้าประชุม`,
    });
  }
  const config0 = () => state.config;
  $('#calRefresh').addEventListener('click', () => { if (send({ t: 'calendar-refresh' })) toast('กำลังซิงค์ปฏิทิน…'); });
  $('#calChip').addEventListener('click', () => showTab('calendar'));

  /* ================= broadcast ================= */

  function renderTargets() {
    const sel = $('#bcTarget');
    const keep = sel.value;
    sel.innerHTML = `<option value="all">ทุกคน</option>` + state.config.rooms.map((r) => `<option value="${esc(r.id)}">${esc(r.name)}</option>`).join('');
    if ([...sel.options].some((o) => o.value === keep)) sel.value = keep;
  }
  $('#broadcastForm').addEventListener('submit', (e) => {
    e.preventDefault();
    const text = $('#bcText').value.trim();
    if (text && send({ t: 'broadcast', room: $('#bcTarget').value, text })) { $('#bcText').value = ''; toast('ส่งประกาศแล้ว', 'ok'); }
  });

  /* ================= model pickers in forms ================= */

  function setupModelSelect(sel, effort, input, onUpdate) {
    const label = sel.closest('label');
    const bar = document.createElement('div');
    bar.className = 'model-list-bar';
    bar.innerHTML = '<span role="status"></span><button class="btn small" type="button">↻ รีเฟรช</button>';
    label.parentElement.after(bar);
    const [status, refresh] = bar.children;
    let provider, rows = [], seq = 0, error = '', last = '';
    const get = () => sel.value === '__custom' && input ? input.value.trim() : sel.value;

    function levels(value) {
      const row = rows.find(m => get() ? m.id === get() : m.default || !m.id);
      const options = row?.efforts;
      const saved = !!value && !options;
      effort.replaceChildren(new Option('ค่าเริ่มต้น', ''));
      for (const level of options || []) effort.add(new Option(level, level));
      if (saved) effort.add(new Option(value + ' (ค่าเดิม)', value));
      effort.value = saved || options?.includes(value) ? value : '';
      effort.parentElement.hidden = !saved && !options?.length;
      const count = rows.filter(m => m.id).length;
      status.textContent = error || (refresh.disabled ? 'กำลังโหลดโมเดล…' :
        count + ' โมเดล' + (get() && !row ? ' · ไม่พบชื่อนี้ในรายการ' :
          !options && row ? ' · ไม่มีข้อมูล Effort' : row && !options?.length ? ' · ใช้ Effort อัตโนมัติ' : ''));
    }
    function draw(value, level, custom = false) {
      const required = state.config.providers[provider].required;
      const initial = new Option(required ? 'เลือกโมเดล…' : 'ใช้ค่าเริ่มต้น', '');
      initial.disabled = !!required;
      sel.replaceChildren(initial);
      for (const m of rows) if (m.id) sel.add(new Option(m.label === m.id ? m.id : m.label + ' · ' + m.id, m.id));
      if (value && !custom && !rows.some(m => m.id === value)) sel.add(new Option(value + ' (ค่าเดิม)', value));
      sel.add(new Option('พิมพ์ชื่อโมเดลเอง…', '__custom'));
      sel.value = custom ? '__custom' : value;
      if (input) {
        input.closest('label').hidden = input.disabled = !custom;
        input.required = custom;
      }
      levels(level);
      onUpdate?.(rows);
    }
    async function load(force) {
      const token = ++seq;
      error = '';
      refresh.disabled = true;
      sel.disabled = !rows.length;
      if (sel.disabled && !get()) sel.options[0].textContent = 'กำลังโหลดโมเดล…';
      levels(effort.value);
      const response = await requestDir({ t: 'model-list', provider, refresh: force });
      if (seq !== token) return;
      refresh.disabled = sel.disabled = false;
      const value = get(), level = effort.value;
      if (response?.models) rows = response.models;
      if (!response?.models || response.error) {
        error = (response?.error || 'ดึงรายการไม่สำเร็จ') + (rows.length ? ' · แสดงรายการเดิม' : '');
      }
      draw(value, level, sel.value === '__custom' && !!input);
    }
    refresh.onclick = () => load(true);
    sel.addEventListener('change', () => {
      if (input) {
        const custom = sel.value === '__custom';
        input.closest('label').hidden = input.disabled = !custom;
        input.required = custom;
        if (custom) input.focus();
      }
      levels('');
    });
    input?.addEventListener('input', () => levels(''));
    return {
      get,
      clear() { ++seq; last = ''; sel.required = false; bar.hidden = label.parentElement.hidden = true; if (input) input.disabled = input.closest('label').hidden = true; },
      // hide only the model and effort fields (the row also holds other fields), e.g. when the office AI decides the model
      park() { ++seq; last = ''; sel.required = false; bar.hidden = label.hidden = effort.parentElement.hidden = true; if (input) input.disabled = input.closest('label').hidden = true; },
      set(p, value = '', level = '', skipSame = false) {
        const key = JSON.stringify([p, value, level]);
        if (skipSame && key === last && sel.value !== '__custom') return;
        last = key;
        if (provider !== p) rows = [];
        provider = p;
        bar.hidden = label.parentElement.hidden = label.hidden = false;
        if (input) input.value = '';
        sel.required = !!state.config.providers[p].required;
        draw(value, level);
        load(false);
      },
    };
  }

  /* the office AI (config.ai): asked once on the first start, changed in settings; agents follow it unless set on their own */
  const AI_NAMES = { claude: ['Claude', 'Claude Code ใช้บัญชี Claude'], codex: ['ChatGPT', 'Codex CLI ใช้บัญชี ChatGPT'], gemini: ['Gemini', 'Gemini CLI วางแผนอย่างเดียว'], ollama: ['Ollama', 'โมเดลในเครื่อง ผ่าน Codex CLI'] };
  const officeProv = () => state.config.ai?.provider || 'claude';
  const aiName = (k) => AI_NAMES[k]?.[0] || state.config.providers[k]?.label || k;
  const aiSub = (k) => { const v = state.config.providers[k]; return AI_NAMES[k]?.[1] || (v?.http ? `${v.host} ตอบข้อความอย่างเดียว` : ''); };
  const aiChoices = () => Object.keys(state.config.providers).filter((k) => !state.config.providers[k].missing);
  // logos: original flat marks on a coloured tile, one per kind of AI (Ollama Direct shares Ollama's, any HTTP API shares one)
  const ray = (d, r) => { const a = d * Math.PI / 180; return `<line x1="${(12 + 2.1 * Math.cos(a)).toFixed(2)}" y1="${(12 + 2.1 * Math.sin(a)).toFixed(2)}" x2="${(12 + r * Math.cos(a)).toFixed(2)}" y2="${(12 + r * Math.sin(a)).toFixed(2)}"/>`; };
  const AI_GLYPH = {
    claude: '<g stroke="#fff" stroke-width="2.3" stroke-linecap="round">' + [0, 45, 90, 135, 180, 225, 270, 315].map((d, i) => ray(d - 90, i % 2 ? 5.4 : 7.6)).join('') + '</g>',
    codex: '<path d="M5 7.6a3 3 0 0 1 3-3h8a3 3 0 0 1 3 3v5.8a3 3 0 0 1-3 3h-5.1L7.2 19.4v-3.1A3 3 0 0 1 5 13.4z" fill="none" stroke="#fff" stroke-width="1.7" stroke-linejoin="round"/><path d="M8.9 8.5l2.1 2-2.1 2M12.7 12.5h2.6" fill="none" stroke="#fff" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/>',
    gemini: '<path d="M11 3.2c.6 4.6 3.4 7.4 8 8-4.6.6-7.4 3.4-8 8-.6-4.6-3.4-7.4-8-8 4.6-.6 7.4-3.4 8-8z" fill="#fff"/><path d="M18.4 2.8c.2 1.3.9 2 2.2 2.2-1.3.2-2 .9-2.2 2.2-.2-1.3-.9-2-2.2-2.2 1.3-.2 2-.9 2.2-2.2z" fill="#fff" opacity=".75"/>',
    ollama: '<g fill="none" stroke="#2b2622" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M8.6 10.2V5.4a1.25 1.25 0 0 1 2.5 0v3.9M12.9 9.3V5.4a1.25 1.25 0 0 1 2.5 0v4.8"/><path d="M7.4 20.2v-5.6a4.6 4.6 0 0 1 9.2 0v5.6"/><path d="M11.1 16.9h1.8"/></g><circle cx="10.1" cy="14.2" r=".95" fill="#2b2622"/><circle cx="13.9" cy="14.2" r=".95" fill="#2b2622"/>',
    api: '<path d="M9.2 5.3c-1.6 0-2.3.8-2.3 2.3v2c0 1.1-.6 1.8-1.9 2.4 1.3.6 1.9 1.3 1.9 2.4v2c0 1.5.7 2.3 2.3 2.3M14.8 5.3c1.6 0 2.3.8 2.3 2.3v2c0 1.1.6 1.8 1.9 2.4-1.3.6-1.9 1.3-1.9 2.4v2c0 1.5-.7 2.3-2.3 2.3" fill="none" stroke="#fff" stroke-width="1.7" stroke-linecap="round"/><circle cx="12" cy="12" r="1.5" fill="#ffe08a"/>',
  };
  const aiKind = (k) => (AI_GLYPH[k] ? k : k === 'local' ? 'ollama' : 'api');
  const aiLogo = (k, cls = '') => `<span class="ai-logo ai-${aiKind(k)}${cls ? ' ' + cls : ''}" aria-hidden="true"><svg viewBox="0 0 24 24">${AI_GLYPH[aiKind(k)]}</svg></span>`;
  // the signed-in account the office uses for a provider (null = nothing to sign in to)
  const accOf = (k) => { const p = state.accounts && state.accounts[k]; return p ? p.accounts.find((a) => a.id === p.active) || null : null; };
  /* picking the office AI (first start and settings), as Cline and Zed do it: the cards are only the AI makers; picking
     one opens a panel that asks how to connect (Ollama, APIs), then for a sign-in when the CLI has none, and only then
     offers the models (the model list is read from the signed-in account) */
  const VENDORS = [
    { id: 'claude', name: 'Claude', by: 'Anthropic', provs: ['claude'] },
    { id: 'codex', name: 'ChatGPT', by: 'OpenAI', provs: ['codex'] },
    { id: 'gemini', name: 'Gemini', by: 'Google', provs: ['gemini'] },
    { id: 'ollama', name: 'Ollama', by: 'รันในเครื่อง', provs: ['ollama', 'local'] },
    { id: 'api', name: 'API อื่น', by: 'ปลายทางที่ตั้งไว้', provs: null },   // every HTTP API but Ollama's own
  ];
  const vendorProvs = (v) => (v.provs || Object.keys(state.config.providers).filter((k) => state.config.providers[k].http && k !== 'local'))
    .filter((k) => state.config.providers[k] && !state.config.providers[k].missing);
  const aiVendors = () => VENDORS.filter((v) => vendorProvs(v).length);
  const vendorOf = (p) => VENDORS.find((v) => vendorProvs(v).includes(p)) || null;
  const VIA = { ollama: ['ผ่าน Codex CLI', 'อ่านและแก้ไฟล์ในโปรเจกต์ได้'], local: ['ต่อ Ollama ตรง', 'ตอบข้อความอย่างเดียว'] };
  const CLI_NAME = { claude: 'Claude Code', codex: 'Codex', gemini: 'Gemini CLI' };
  const CLI_HELP = { claude: 'ติดตั้ง Claude Code แล้วเปิดออฟฟิศใหม่', codex: 'ติดตั้งแอป Codex หรือ Codex CLI แล้วกดตรวจอีกครั้ง', gemini: 'ติดตั้ง Gemini CLI (npm i -g @google/gemini-cli) แล้วกดตรวจอีกครั้ง' };
  const READY = { in: 'พร้อมใช้', out: 'ยังไม่ Sign in', wait: 'รอ Sign in…', missing: 'ยังไม่ติดตั้ง', free: 'ไม่ต้อง Sign in', check: 'กำลังตรวจ…', unknown: 'อ่านสถานะไม่ได้' };
  // in = signed in, out = not yet, wait = a sign-in window is open, missing = CLI not installed, free = nothing to sign in to,
  // check = not read yet, unknown = the status could not be read (not locked: the server lets it run, as signinLock does)
  const gateOf = (p) => {
    const acc = accOf(p);
    if (!acc) return 'free';
    if (acc.missing) return 'missing';
    if (state.accounts[p].pending) return 'wait';
    if (acc.loggedIn) return 'in';
    return !acc.checkedAt ? 'check' : acc.error ? 'unknown' : 'out';
  };
  // an AI is off (cannot be picked) until it is signed in
  const aiOpen = (p) => ['in', 'free', 'unknown'].includes(gateOf(p));
  function makeChooser({ name, pick, panel, via, gate, box, picker, effort, write, note, claudeModel = true, onChange }) {
    let vendor = null, provider = null, shownFor = null, preset = {};
    const isLocal = () => !(state.client && state.client.local === false);
    function cards() {
      pick.innerHTML = aiVendors().map((v) => {
        const provs = vendorProvs(v), lead = v.provs ? provs[0] : 'api', st = v.provs ? gateOf(lead) : 'free';
        // off until signed in: the card cannot be picked, it offers the sign-in itself (the one in use stays shown as picked)
        const off = v.provs && !provs.some(aiOpen), cur = v.id === vendor;
        const act = off && st === 'out' && isLocal() ? `<button type="button" class="btn small ai-signin" data-card-signin="${esc(lead)}">Sign in</button>`
          : `<span class="ai-ready ${st}"><i></i>${READY[st]}</span>`;
        return `<label class="ai-opt ai-vendor ai-k-${aiKind(lead)}${off ? ' off' : ''}"${off ? ` title="${esc(READY[st])} เลือกได้หลัง Sign in"` : ''}><input type="radio" name="${name}" value="${v.id}"${cur ? ' checked' : ''}${off && !cur ? ' disabled' : ''}>
          ${aiLogo(lead, 'lg')}<b>${esc(v.name)}</b><small>${esc(v.by)}</small>${act}</label>`;
      }).join('');
    }
    function gateHTML(p, g) {
      const acc = accOf(p), n = vendorOf(p).name;
      if (g === 'free') return '';
      if (g === 'in') return `<div class="ai-acct"><span class="acc-av">${esc((acc.email || n)[0].toUpperCase())}</span><span class="who"><b>${esc(acc.email || acc.method || 'Sign in แล้ว')}</b><small>Sign in กับ ${esc(n)} แล้ว เปลี่ยนบัญชีได้ที่ ตั้งค่า → AI และบัญชี</small></span>${acc.plan ? `<em class="plan">${esc(acc.plan)}</em>` : ''}</div>`;
      if (g === 'missing') return `<div class="ai-lock"><b>ยังไม่ได้ติดตั้ง ${CLI_NAME[p]}</b><p>${CLI_HELP[p]}</p><button type="button" class="btn small" data-gate="recheck">ตรวจอีกครั้ง</button></div>`;
      if (g === 'wait') return `<div class="ai-lock wait"><b>รอ Sign in ในหน้าต่างที่เปิดขึ้น…</b><p>ล็อกอินในเบราว์เซอร์ให้เสร็จ แล้วช่องเลือกโมเดลจะเปิดเอง</p><button type="button" class="btn small ghost" data-gate="cancel">ยกเลิก</button></div>`;
      return `<div class="ai-lock"><b>Sign in ${esc(n)} ก่อนเลือกโมเดล</b><p>หน้าต่างของ ${CLI_NAME[p]} จะเปิดขึ้นและพาไปล็อกอินในเบราว์เซอร์ ออฟฟิศไม่เห็นรหัสผ่าน</p>${isLocal() ? `<span class="ai-lock-do"><button type="button" class="btn ai-signin" data-gate="signin">Sign in ด้วยบัญชี ${esc(n)}</button><button type="button" class="btn small ghost" data-gate="recheck">ตรวจอีกครั้ง</button></span>` : '<p>Sign in ได้จากคอมเครื่องหลักเท่านั้น</p>'}</div>`;
    }
    const writeNote = () => { if (provider) note.textContent = (provider === 'claude' && !claudeModel ? 'โมเดลตามค่าเริ่มต้นของ Claude ด้านล่าง · ' : '') + aiNoteText(provider, !!write.value); };
    function render() {
      cards();
      panel.hidden = !vendor;
      if (!vendor) { picker.clear(); shownFor = null; onChange && onChange(null); return; }
      const provs = vendorProvs(VENDORS.find((v) => v.id === vendor));
      if (!provs.includes(provider)) { provider = provs.find(aiOpen) || provs[0]; shownFor = null; }
      via.hidden = provs.length < 2;
      via.innerHTML = provs.length < 2 ? '' : provs.map((k) => {
        const [t, s] = VIA[k] || [state.config.providers[k].label, state.config.providers[k].host];
        const off = !aiOpen(k) && k !== provider;
        return `<label class="ai-via-opt${off ? ' off' : ''}"><input type="radio" name="${name}Via" value="${esc(k)}"${k === provider ? ' checked' : ''}${off ? ' disabled' : ''}><b>${esc(t)}</b><small>${esc(off ? READY[gateOf(k)] : s)}</small></label>`;
      }).join('');
      const g = gateOf(provider), open = aiOpen(provider);
      gate.innerHTML = gateHTML(provider, g);
      gate.hidden = g === 'free' || g === 'unknown';
      box.hidden = !open;
      if (open && !(provider === 'claude' && !claudeModel)) {
        if (shownFor !== provider) { picker.set(provider, preset.provider === provider ? preset.model || '' : '', preset.provider === provider ? preset.effort || '' : ''); shownFor = provider; }
      } else { picker.clear(); shownFor = null; }
      write.closest('label').hidden = !open || !state.config.providers[provider].write;
      writeNote();
      onChange && onChange(provider);
    }
    pick.addEventListener('click', (e) => {
      const b = e.target.closest('[data-card-signin]');
      if (!b) return;
      e.preventDefault();
      const p = b.dataset.cardSignin;
      send({ t: 'ai-account', op: 'signin', provider: p, id: state.accounts[p].active });
    });
    pick.addEventListener('change', (e) => { if (e.target.name !== name) return; vendor = e.target.value; provider = null; write.value = ''; render(); });
    via.addEventListener('change', (e) => { provider = e.target.value; write.value = ''; render(); });
    write.addEventListener('change', writeNote);
    gate.addEventListener('click', (e) => {
      const b = e.target.closest('[data-gate]');
      if (!b) return;
      const op = { signin: 'signin', cancel: 'cancel', recheck: 'refresh' }[b.dataset.gate];
      send({ t: 'ai-account', op, provider, id: state.accounts[provider].active });
    });
    return {
      // sel = the saved choice ({provider, model, effort, write}) or null for none
      open(sel, defaults) { preset = sel || defaults || {}; provider = sel ? sel.provider : null; vendor = sel ? (vendorOf(sel.provider) || {}).id || null : null; write.value = sel && sel.write ? '1' : ''; shownFor = null; render(); },
      refresh: render,
      ready() { return !!vendor && !!provider && aiOpen(provider); },
      gate() { return provider ? gateOf(provider) : ''; },
      value() { return { provider, model: provider === 'claude' && !claudeModel ? '' : picker.get(), effort: effort.value, write: write.value === '1' }; },
      get provider() { return provider; },
    };
  }
  function aiNoteText(p, write) {
    const profile = state.config.providers[p];
    if (!profile) return '';
    if (p === 'claude') return 'ใช้บัญชีที่ล็อกอินใน Claude Code';
    return (profile.http ? `ส่งข้อความไปยัง ${profile.host} · อ่านและแก้ไฟล์เองไม่ได้` :
      p === 'gemini' ? 'ใช้ Gemini CLI ในโหมดวางแผนเท่านั้น' :
      (p === 'ollama' ? 'ใช้ Codex CLI กับ Ollama ในเครื่อง' : 'ใช้บัญชีที่ล็อกอินใน Codex CLI') +
      (write ? ' · เมื่ออนุมัติแล้ว รันคำสั่งและแก้ไฟล์ได้ทั้งรอบ ไม่มี Undo ของออฟฟิศ' : ' · อ่านอย่างเดียว')) +
      (profile.efforts.length ? ' · เลือก Effort ตามที่โมเดลรองรับ หากไม่แน่ใจใช้ค่าเริ่มต้น' : ' · เครื่องมือนี้กำหนดระดับการคิดเอง') +
      ' · ไม่รวมค่าใช้จ่ายในยอด Claude';
  }

  /* ================= dressing room ================= */
  // One page to dress a character (a teammate or you): the whole figure on the left, palettes and picture tiles on the right.
  // It edits a copy of the look; "ใช้ลุคนี้" hands it back to the form it was opened from (the form still saves it).

  const DR_SKINS = ['#fbe3cf', '#f4d2b3', '#f1c9a5', '#ecc09a', '#e3b48c', '#d9a57c', '#cf9870', '#c48a5e', '#b0794f', '#9a6842', '#8f5f3e', '#6e4630'];
  const DR_HAIRS = ['#16131a', '#2b1d18', '#3a2b22', '#4a2c2a', '#5a3424', '#6b3a2a', '#8a5a40', '#a0522d', '#c98a3b', '#f0c75e', '#e6e6e6', '#9a9a9a', '#b5485d', '#5b6ee1'];
  const DR_SHIRTS = ['#e8b84a', '#c9a15a', '#ff8a5b', '#e07a5f', '#ff4757', '#d6336c', '#b388eb', '#7c5cff', '#5b8def', '#2f6fb3', '#6cb8ff', '#2ec4b6', '#2a9d8f', '#3d6b4f', '#8bc34a', '#9fd1e8', '#8d99ae', '#2f3a5f'];
  const DR_EYES = [['', 'อัตโนมัติ'], ['#3a2418', 'น้ำตาลเข้ม'], ['#5a3c2c', 'น้ำตาล'], ['#8a6a3a', 'น้ำตาลอ่อน'], ['#3f6b4a', 'เขียว'], ['#3f6fa8', 'ฟ้า'], ['#6b7a8a', 'เทา'], ['#7a4a8a', 'ม่วง']];
  const DR_SUITS = [['', 'อัตโนมัติ'], ['#22304d', 'กรมท่า'], ['#3a414e', 'เทาชาร์โคล'], ['#5c626d', 'เทากลาง'], ['#1a1d25', 'ดำ'], ['#2b3a35', 'เขียวป่า'], ['#3b302b', 'น้ำตาลเข้ม'], ['#5a2a33', 'แดงไวน์'], ['#4a3b5c', 'ม่วงเข้ม'], ['#2b4a8c', 'น้ำเงินรอยัล'], ['#a08262', 'น้ำตาลอูฐ'], ['#8c929c', 'เทาอ่อน'], ['#e9e4da', 'ครีม']];
  // ready-made looks: they keep your skin, eyes and character kind
  const DR_PRESETS = [
    { name: 'Tech Lead', sub: 'สูท สร้อยทอง', look: { hairStyle: 'bun', outfit: 'blazer', acc: 'none', eyewear: 'none', facial: 'none', neck: 'necklace', extra: 'watch', shirt: '#c9a15a', hair: '#2b1d18', suit: '#22304d' } },
    { name: 'Full-stack Dev', sub: 'เชิ้ต เนคไท', look: { hairStyle: 'short', outfit: 'shirt', acc: 'none', eyewear: 'glasses', facial: 'none', neck: 'tie', extra: 'watch', shirt: '#5b8def', hair: '#16131a', suit: '#3a414e' } },
    { name: 'QA & Review', sub: 'สเวตเตอร์ แว่นกลม', look: { hairStyle: 'long', outfit: 'sweater', acc: 'none', eyewear: 'round', facial: 'none', neck: 'lanyard', extra: 'earrings', shirt: '#2a9d8f', hair: '#5a3424', suit: '#5c626d' } },
    { name: 'DevOps', sub: 'ฮู้ด หูฟัง', look: { hairStyle: 'slick', outfit: 'hoodie', acc: 'headphones', eyewear: 'none', facial: 'stubble', neck: 'none', extra: 'backpack', shirt: '#2f3a5f', hair: '#16131a', suit: '#1a1d25' } },
    { name: 'Designer', sub: 'เบเร่ต์ ผ้าพันคอ', look: { hairStyle: 'bob', outfit: 'tee', acc: 'beret', eyewear: 'round', facial: 'none', neck: 'scarf', extra: 'bag', shirt: '#d6336c', hair: '#3a2b22', suit: '#4a3b5c' } },
    { name: 'Product Manager', sub: 'สูท หูกระต่าย', look: { hairStyle: 'side', outfit: 'blazer', acc: 'earbuds', eyewear: 'none', facial: 'none', neck: 'bowtie', extra: 'watch', shirt: '#ff8a5b', hair: '#4a2c2a', suit: '#2b4a8c' } },
    { name: 'Data Scientist', sub: 'ลายสก็อต แว่นครึ่งกรอบ', look: { hairStyle: 'curly', outfit: 'plaid', acc: 'none', eyewear: 'half', facial: 'goatee', neck: 'none', extra: 'watch', shirt: '#3d6b4f', hair: '#2b1d18', suit: '#2b3a35' } },
    { name: 'Intern', sub: 'เสื้อยืด เป้', look: { hairStyle: 'messy', outfit: 'tee', acc: 'cap', eyewear: 'none', facial: 'none', neck: 'lanyard', extra: 'backpack', shirt: '#ffc845', hair: '#6b3a2a', suit: '#8c929c' } },
    { name: 'สายกลางคืน', sub: 'ฮู้ด ไหมพรม', look: { hairStyle: 'fringe', outfit: 'hoodie', acc: 'beanie', eyewear: 'glasses', facial: 'none', neck: 'none', extra: 'none', shirt: '#7c5cff', hair: '#16131a', suit: '#1a1d25' } },
    { name: 'ผู้บริหาร', sub: 'สูทเข้ม เครา', look: { hairStyle: 'crew', outfit: 'blazer', acc: 'none', eyewear: 'none', facial: 'beard', neck: 'tie', extra: 'watch', shirt: '#7a2836', hair: '#9a9a9a', suit: '#1a1d25' } },
    { name: 'Startup', sub: 'สเวตเตอร์ หางม้า', look: { hairStyle: 'ponytail', outfit: 'sweater', acc: 'none', eyewear: 'none', facial: 'none', neck: 'necklace', extra: 'earrings', shirt: '#8bc34a', hair: '#c98a3b', suit: '#a08262' } },
    { name: 'Support', sub: 'เชิ้ต หูฟัง', look: { hairStyle: 'pixie', outfit: 'shirt', acc: 'headphones', eyewear: 'none', facial: 'none', neck: 'lanyard', extra: 'freckles', shirt: '#6cb8ff', hair: '#a0522d', suit: '#22304d' } },
  ];
  const DR_TABS = [['ai', 'ให้ AI ออกแบบ'], ['look', 'ลุคสำเร็จรูป'], ['color', 'สีและผิว'], ['hair', 'ทรงผม'], ['wear', 'ชุด'], ['acc', 'ของแต่ง'], ['kind', 'ตัวละคร']];
  const DR_STYLES = [['film', 'หนังแอนิเมชัน'], ['normal', 'ปกติ'], ['chibi', 'Chibi'], ['formal', 'ทางการ'], ['anime', 'อนิเมะ']];
  const drShade = (hex, amt) => {
    const n = parseInt(hex.slice(1), 16), f = (c) => Math.max(0, Math.min(255, Math.round(amt < 0 ? c * (1 + amt) : c + (255 - c) * amt)));
    return '#' + ((1 << 24) | (f((n >> 16) & 255) << 16) | (f((n >> 8) & 255) << 8) | f(n & 255)).toString(16).slice(1);
  };
  // a short line under the avatar in the forms: "ผมบ็อบ · เชิ้ต · แว่นกลม"
  function lookSummary(look) {
    const v = (k) => slotValue(look, k);
    const bits = [];
    if (v('animal') !== 'none' && ANIMAL_KIND[v('animal')]) bits.push(ANIMAL_KIND[v('animal')]);
    else bits.push('ผม' + HAIR[v('hairStyle')]);
    bits.push(v('outfit') ? OUTFIT[v('outfit')] : 'ชุดอัตโนมัติ');
    for (const [k, map] of [['acc', ACC], ['eyewear', EYEWEAR], ['facial', FACIAL], ['neck', NECK], ['extra', EXTRA]]) if (v(k) !== 'none' && map[v(k)]) bits.push(map[v(k)]);
    if (look.art) bits.unshift(look.art.name || 'ชุดจาก AI');
    if (look.photo) bits.unshift('หน้าจริง');
    return bits.join(' · ');
  }

  const drDlg = $('#dressDialog');
  const dr = { look: null, orig: null, style: 'normal', dir: 'S', tab: 'color', onApply: null, imgs: new Map(), job: 0 };
  function openDressing({ title, look, onApply }) {
    dr.look = { suit: '', eyes: '', art: null, photo: '', ...look };
    dr.photoId = look.photo || ''; dr.crop = null;
    Object.assign(drAi, { note: '', error: '', busy: '', reveal: false, job: drAi.job + 1 });   // (a run still going belongs to the look you left)
    dr.orig = { ...dr.look };
    dr.onApply = onApply;
    dr.style = Office.charStyle || 'normal';
    dr.dir = 'S';
    $('#drTitle').textContent = title;
    drRender();
    drDlg.showModal();
  }
  // a picture of the look for a tile; the same look in the same style is drawn once
  function drImg(kind, look) {
    const k = kind + dr.style + JSON.stringify(look);
    if (!dr.imgs.has(k)) {
      if (dr.imgs.size > 600) dr.imgs.clear();
      dr.imgs.set(k, kind === 'fig' ? Office.figure(look, 120, 210, { style: dr.style }) : kind === 'por' ? Office.portrait(look, 120, 150, dr.style) : Office.avatar(look, 96, dr.style));
    }
    return dr.imgs.get(k);
  }
  const drWith = (patch) => ({ ...dr.look, ...patch });
  const drAnimal = () => slotValue(dr.look, 'animal') !== 'none';
  function drSwatches(key, list, { big = false, label = false } = {}) {
    const cur = dr.look[key] || '';
    const custom = cur && !list.some((c) => (Array.isArray(c) ? c[0] : c) === cur);
    return `<div class="dr-sw${big ? ' big' : ''}">${list.map((c) => {
      const [hex, name] = Array.isArray(c) ? c : [c, ''];
      const style = hex ? `--c:${hex};--d:${drShade(hex, -0.18)}` : '';
      return `<button type="button" class="sw${hex ? '' : ' auto'}${hex === cur ? ' on' : ''}" data-set="${key}" data-v="${hex}" style="${style}" title="${esc(name || hex)}" aria-label="${esc(name || hex)}"><i></i>${label ? `<small>${esc(name || hex)}</small>` : ''}</button>`;
    }).join('')}<label class="sw custom${custom ? ' on' : ''}" title="เลือกสีเอง"${custom ? ` style="--c:${cur};--d:${drShade(cur, -0.18)}"` : ''}><i></i><input type="color" data-set="${key}" value="${cur || '#888888'}">${label ? '<small>กำหนดเอง</small>' : ''}</label></div>`;
  }
  // picture tiles for one look slot
  function drTiles(key, map, kind = 'av') {
    const cur = slotValue(dr.look, key);
    return `<div class="dr-tiles${kind === 'por' ? ' tall' : ''}">${Object.entries(map).map(([v, name]) => `<button type="button" class="dr-tile${v === cur ? ' on' : ''}" data-set="${key}" data-v="${esc(v)}"><img data-pic="${kind}" data-look="${esc(JSON.stringify(drWith({ [key]: v })))}" alt=""><span>${esc(name)}</span></button>`).join('')}</div>`;
  }
  const drSec = (eyebrow, title, body, note = '') => `<section class="dr-sec"><div class="dr-eb">${eyebrow}</div><h3>${title}</h3>${note ? `<p class="dr-note">${note}</p>` : ''}${body}</section>`;
  function drTab() {
    const formal = dr.style === 'formal';
    switch (dr.tab) {
      case 'look':
        return drSec('PRESETS', 'ลุคสำเร็จรูป', `<div class="dr-tiles fig">${DR_PRESETS.map((p, i) => `<button type="button" class="dr-tile" data-preset="${i}"><img data-pic="fig" data-look="${esc(JSON.stringify({ ...drWith(p.look), animal: dr.look.animal }))}" alt=""><span>${esc(p.name)}</span><small>${esc(p.sub)}</small></button>`).join('')}</div>`, 'กดแล้วเปลี่ยนทรงผม ชุด ของแต่ง และสี โดยคงสีผิวกับสีตาไว้ แต่งต่อได้');
      case 'color':
        return drSec('PALETTE', drAnimal() ? 'สีขน' : 'สีผิว', drSwatches('skin', DR_SKINS, { big: true, label: true }))
          + drSec('PALETTE', 'สีประจำตัว', drSwatches('shirt', DR_SHIRTS), 'สีเสื้อ ป้ายชื่อ และการ์ดในแชท · แบบทางการ = สีเนคไทหรือเข็มกลัด')
          + drSec('PALETTE', 'สีผม', drSwatches('hair', DR_HAIRS))
          + drSec('PALETTE', 'สีตา', drSwatches('eyes', DR_EYES))
          + drSec('SUIT', 'สีสูท', `<div class="dr-suits">${DR_SUITS.map(([hex, name]) => `<button type="button" class="dr-suit${hex === (dr.look.suit || '') ? ' on' : ''}" data-set="suit" data-v="${hex}"><span class="ds-sw" style="${hex ? `background:linear-gradient(90deg, ${drShade(hex, -0.25)}, ${hex} 45%, ${drShade(hex, -0.2)})` : ''}">${hex ? '' : 'A'}</span><span class="ds-acc" style="background:${dr.look.shirt}"></span><b>${esc(name)}</b><small>${hex || 'ตามคน'}</small></button>`).join('')}</div>`, formal ? 'ใช้ในแบบทางการ (ตอนนี้ออฟฟิศเป็นแบบนี้)' : 'ใช้ตอนตัวละครเป็นแบบทางการ กด "ทางการ" ด้านซ้ายเพื่อดูตัวอย่าง');
      case 'hair':
        return drSec('COLOR', 'สีผม', drSwatches('hair', DR_HAIRS)) + drSec('STYLE', 'ทรงผม', drTiles('hairStyle', HAIR));
      case 'wear':
        return drSec('OUTFIT', 'ชุด', drTiles('outfit', OUTFIT, 'por'), formal ? 'แบบทางการ: ทุกคนใส่สูท ชุดที่เลือกจะใช้ตอนแบบปกติและ Chibi' : '')
          + drSec('NECK', 'ที่คอ', drTiles('neck', NECK, 'por'), formal ? 'แบบทางการ: ผู้ชายผูกเนคไท ผู้หญิงติดเข็มกลัดเสมอ' : '');
      case 'acc':
        return drSec('HEADWEAR', 'หมวกและหูฟัง', drTiles('acc', ACC), formal ? 'แบบทางการไม่ใส่หมวกแก๊ป ไหมพรม และผ้าโพกหัว' : '')
          + drSec('EYEWEAR', 'แว่น', drTiles('eyewear', EYEWEAR))
          + drSec('FACE', 'หนวดเครา', drTiles('facial', FACIAL), dr.style === 'chibi' ? 'แบบ Chibi ไม่มีหนวดเครา' : '')
          + drSec('EXTRAS', 'อื่นๆ', drTiles('extra', EXTRA, 'por'));
      case 'ai':
        return drAiTab();
      default:
        return drSec('CHARACTER', 'ตัวละคร', drTiles('animal', ANIMAL_KIND), 'สัตว์ใส่ชุดและของแต่งเดิม สีผิวกลายเป็นสีขน')
          + drSec('PALETTE', drAnimal() ? 'สีขน' : 'สีผิว', drSwatches('skin', drAnimal() ? [...new Set([Office.animalFur[dr.look.animal], ...Object.values(Office.animalFur), ...DR_SKINS])] : DR_SKINS, { big: true }));
    }
  }
  function drRender() {
    $('#drTabs').innerHTML = DR_TABS.map(([k, name]) => `<button type="button" data-tab="${k}" class="${k === dr.tab ? 'on' : ''}">${name}</button>`).join('');
    $('#drStyle').innerHTML = DR_STYLES.map(([k, name]) => `<button type="button" data-style="${k}" class="${k === dr.style ? 'on' : ''}">${name}${k === (Office.charStyle || 'normal') ? '<i title="แบบที่ออฟฟิศใช้อยู่"></i>' : ''}</button>`).join('');
    $('#drDir').innerHTML = [['S', 'ด้านหน้า'], ['N', 'ด้านหลัง']].map(([k, name]) => `<button type="button" data-dir="${k}" class="${k === dr.dir ? 'on' : ''}">${name}</button>`).join('');
    $('#drFig').src = Office.figure(dr.look, 320, 560, { dir: dr.dir, style: dr.style });
    $('#drSum').textContent = lookSummary(dr.look);
    $('#drChanged').hidden = JSON.stringify(dr.look) === JSON.stringify(dr.orig);
    const body = $('#drBody'), top = body.scrollTop;
    body.innerHTML = drTab();
    body.scrollTop = top;
    drScanState();
    if (dr.crop) drCropDraw();
    // draw the tile pictures a few at a time so the page answers at once
    const job = ++dr.job, imgs = $$('img[data-pic]', body);
    const step = () => {
      if (job !== dr.job) return;
      for (const im of imgs.splice(0, 6)) im.src = drImg(im.dataset.pic, JSON.parse(im.dataset.look));
      if (imgs.length) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  }
  function drSet(key, v) {
    if (key === 'animal' && v !== 'none' && v !== slotValue(dr.look, 'animal')) dr.look.skin = Office.animalFur[v];   // its usual fur to start with
    if (key === 'animal' && v === 'none' && drAnimal()) dr.look.skin = dr.orig.animal && dr.orig.animal !== 'none' ? DR_SKINS[2] : dr.orig.skin;
    dr.look[key] = v;
    drRender();
  }
  const drPick = (map, none = 0) => { const ks = Object.keys(map); return Math.random() < none ? ks[0] : ks[Math.floor(Math.random() * ks.length)]; };
  const drAny = (list) => list[Math.floor(Math.random() * list.length)];
  drDlg.addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b || !drDlg.contains(b)) return;
    if (b.dataset.tab) { dr.tab = b.dataset.tab; $('#drBody').scrollTop = 0; drRender(); }
    else if (b.dataset.style) { dr.style = b.dataset.style; drRender(); }
    else if (b.dataset.dir) { dr.dir = b.dataset.dir; drRender(); }
    else if (b.dataset.preset) { const p = DR_PRESETS[+b.dataset.preset]; dr.look = { ...dr.look, ...p.look }; drRender(); }
    else if (b.dataset.set) drSet(b.dataset.set, b.dataset.v);
    else if (b.dataset.ai === 'strip') { dr.look.art = null; drAi.note = ''; drRender(); }
    else if (b.dataset.ai === 'crop-ok') drCropSave();
    else if (b.dataset.ai === 'crop-no') { URL.revokeObjectURL(dr.crop.url); dr.crop = null; drRender(); }
    else if (b.dataset.ai) drAiRun(b.dataset.ai);
    else if (b.id === 'drRandom') {
      const hairStyle = drPick(HAIR), long = ['long', 'bob', 'ponytail', 'bun'].includes(hairStyle);
      dr.look = { ...dr.look, hairStyle, outfit: drPick(OUTFIT, 0.2), acc: drPick(ACC, 0.55), eyewear: drPick(EYEWEAR, 0.6), facial: long ? 'none' : drPick(FACIAL, 0.65), neck: drPick(NECK, 0.45), extra: drPick(EXTRA, 0.5), shirt: drAny(DR_SHIRTS), hair: drAny(DR_HAIRS.slice(0, 11)), suit: drAny(DR_SUITS)[0], eyes: drAny(DR_EYES)[0] };
      if (!drAnimal()) dr.look.skin = drAny(DR_SKINS);
      drRender();
    } else if (b.id === 'drReset') { dr.look = { ...dr.orig }; drRender(); }
    else if (b.id === 'drApply') { drDlg.close(); dr.onApply({ ...dr.look }); }
    else if (b.id === 'drCancel' || b.id === 'drClose') drDlg.close();
  });
  // the colour wheel swatch: follow it while dragging, without redrawing the page under the picker
  drDlg.addEventListener('input', (e) => {
    const inp = e.target.closest('input[type="color"][data-set]');
    if (!inp) return;
    dr.look[inp.dataset.set] = inp.value;
    $('#drFig').src = Office.figure(dr.look, 320, 560, { dir: dr.dir, style: dr.style });
    const sw = inp.closest('.sw'); sw.style.setProperty('--c', inp.value); sw.style.setProperty('--d', drShade(inp.value, -0.18));
  });
  drDlg.addEventListener('change', (e) => { if (e.target.matches('input[type="color"][data-set]')) drRender(); });

  /* ---- "ให้ AI ออกแบบ" (10 Dec 2026): a costume from a prompt (the AI looks it up on the web and draws it as vector shapes,
     look.art), and your own face: a photo cropped here and kept on this computer (look.photo) that takes the place of the
     drawn head, and the AI can read it once to set skin, hair, eyes and glasses ---- */
  const drAi = { busy: '', mode: '', note: '', error: '', cost: 0, want: '', job: 0, step: '', t0: 0, reveal: false };
  // the scanner on the figure: on while the AI works and while the new look is revealed
  let drTick = 0;
  function drScanState() {
    const fig = $('.dr-figure');
    if (!fig) return;
    fig.classList.toggle('scanning', !!(drAi.busy || drAi.reveal));
    fig.classList.toggle('face', drAi.mode === 'face');
    clearInterval(drTick);
    if (!drAi.busy) return;
    const clock = () => { const s = Math.round((Date.now() - drAi.t0) / 1000), el = $('#drScanStep small'); if (el) el.textContent = `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
    clock(); drTick = setInterval(clock, 1000);
  }
  function drAiStep(step) {
    if (!drAi.busy || !step || step === drAi.step) return;
    drAi.step = step;
    const el = $('#drScanStep span');
    if (!el) return;
    el.textContent = step; el.classList.remove('new'); void el.offsetWidth; el.classList.add('new');
  }
  // the new look under the old one, the old wiped away under the beam from the top; then the camera pulls back
  async function drReveal(apply) {
    const fig = $('.dr-figure'), img = $('#drFig');
    const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
    const wrap = document.createElement('div'); wrap.className = 'dr-old';
    const old = img.cloneNode(); old.removeAttribute('id'); wrap.appendChild(old);
    fig.insertBefore(wrap, $('#drScan'));
    drAi.reveal = true;
    apply();
    try { await img.decode(); } catch { /* shown anyway */ }
    const st = $('#drScanStep span'); if (st) { st.textContent = 'เสร็จแล้ว'; st.classList.remove('new'); void st.offsetWidth; st.classList.add('new'); }
    fig.classList.add('revealing');
    await new Promise((ok) => setTimeout(ok, calm ? 0 : 1150));
    wrap.remove(); fig.classList.remove('revealing');
    drAi.reveal = false; drScanState();
  }
  function drAiTab() {
    const L = dr.look, art = L.art, busy = drAi.busy;
    const run = busy ? `<div class="dra-run" role="status"><i class="st-bar"></i><span>${busy === 'face' ? 'AI กำลังดูรูปของคุณ' : 'AI กำลังค้นข้อมูลแล้ววาดชุด ราว 1–2 นาที'}</span></div>` : '';
    const out = drAi.error ? `<p class="dra-err" role="alert">${esc(drAi.error)}</p>`
      : drAi.note ? `<p class="dra-note">${esc(drAi.note)}${drAi.cost ? `<small>ใช้ไป $${drAi.cost.toFixed(3)}</small>` : ''}</p>` : '';
    const design = drSec('AI DESIGN', 'ให้ AI ออกแบบชุด', `<div class="dra-box">
        <textarea id="drAiWant" rows="3" placeholder="เช่น อัศวินชุดเกราะเงิน ผ้าคลุมแดง หรือชื่อตัวละครที่อยากเป็น" spellcheck="false"${busy ? ' disabled' : ''}>${esc(drAi.want)}</textarea>
        <div class="dra-acts"><button type="button" class="btn primary small" data-ai="design"${busy ? ' disabled' : ''}>ออกแบบใหม่</button>${art ? `<button type="button" class="btn small" data-ai="refine"${busy ? ' disabled' : ''}>แก้ชุดนี้ตามข้อความ</button><button type="button" class="btn ghost small" data-ai="strip"${busy ? ' disabled' : ''}>ถอดชุดที่ AI วาด</button>` : ''}</div>
        ${busy && busy !== 'face' ? run : ''}${drAi.mode === 'face' ? '' : out}
        ${art ? `<p class="dra-now">ใส่อยู่: <b>${esc(art.name || 'ชุดจาก AI')}</b></p>` : ''}</div>`,
      'AI ค้นเว็บว่าตัวละครหรือชุดนั้นหน้าตาเป็นยังไง แล้ววาดเป็นชั้นชุดทับตัวละคร ใช้ได้ทุกรูปแบบและในมุมมอง 3D ราว $0.05–0.15 ต่อครั้ง');
    const crop = dr.crop ? `<div class="dra-crop"><canvas id="drCropCv" width="440" height="440" aria-label="ลากเพื่อเลื่อนรูป"></canvas>
        <label class="dra-zoom">ซูม<input type="range" id="drCropZoom" min="1" max="4" step="0.01" value="${dr.crop.z}"></label>
        <div class="dra-acts"><button type="button" class="btn primary small" data-ai="crop-ok">ใช้รูปนี้</button><button type="button" class="btn ghost small" data-ai="crop-no">ยกเลิก</button></div>
        <p class="dr-note">ลากรูปให้หน้าอยู่ในวงกลม ผมและคางอยู่ในวงพอดี</p></div>` : '';
    const has = dr.photoId || L.photo;
    const face = drSec('YOUR FACE', 'ใส่หน้าของคุณ', crop || `<div class="dra-face">
        ${has ? `<img class="dra-thumb" src="/faces/${esc(has)}.jpg" alt="รูปหน้าของคุณ">` : '<div class="dra-thumb empty"></div>'}
        <div class="dra-face-r">
          <label class="btn small"${busy ? ' aria-disabled="true"' : ''}>${has ? 'เปลี่ยนรูป' : 'เลือกรูป'}<input type="file" id="drFaceFile" accept="image/*" hidden${busy ? ' disabled' : ''}></label>
          ${has ? `<label class="dra-sw"><input type="checkbox" class="switch" id="drPhotoOn"${L.photo ? ' checked' : ''}><span>ใช้รูปแทนหัวที่วาด<small>เห็นจากด้านหน้า ด้านหลังเป็นผมที่วาด</small></span></label>
          <button type="button" class="btn small" data-ai="face"${busy ? ' disabled' : ''}>ให้ AI แต่งตัวละครให้เหมือนรูปนี้</button>` : ''}
        </div></div>${busy === 'face' ? run : ''}${drAi.mode === 'face' && !busy ? out : ''}`,
      'รูปเก็บในเครื่องนี้เท่านั้น ถ้ากด "ให้ AI แต่งตัวละครให้เหมือนรูปนี้" รูปจะถูกส่งให้ Claude อ่านหนึ่งครั้ง เพื่อเลือกสีผิว ผม ตา แว่น และหนวดเครา');
    return design + face;
  }
  async function drAiRun(mode) {
    if (drAi.busy) return;
    const want = ($('#drAiWant') || {}).value ?? drAi.want;
    drAi.want = String(want || '').trim();
    if (mode !== 'face' && !drAi.want) { Object.assign(drAi, { mode: 'design', error: 'พิมพ์ก่อนว่าอยากได้ตัวละครแบบไหน', note: '' }); drRender(); return; }
    const job = ++drAi.job, photo = dr.photoId || dr.look.photo;
    Object.assign(drAi, { busy: mode === 'face' ? 'face' : 'design', mode: mode === 'face' ? 'face' : 'design', error: '', note: '', step: '', t0: Date.now() });
    drRender();
    drAiStep(mode === 'face' ? 'อ่านรูปหน้า' : 'เริ่มคิดชุด');
    // (the answer is lost if the connection drops meanwhile: give up after 7 minutes rather than spin forever)
    const r = await Promise.race([requestDir({ t: 'look-ai', mode: mode === 'face' ? 'face' : 'design', refine: mode === 'refine', want: drAi.want, look: dr.look, photo }),
      new Promise((ok) => setTimeout(() => ok({ error: 'ไม่ได้คำตอบจาก AI (การเชื่อมต่อหลุดหรือนานเกิน) ลองอีกครั้ง' }), 7 * 60000))]);
    if (job !== drAi.job) return;
    drAi.busy = '';
    if (!r || r.error) { drAi.error = (r && r.error) || 'ทำไม่สำเร็จ ลองอีกครั้ง'; drRender(); return; }
    const keep = { photo: dr.look.photo };   // the switch for the photo stays yours
    drAi.note = r.note || (mode === 'face' ? 'แต่งตามรูปแล้ว' : `ออกแบบ ${r.name || ''} แล้ว`);
    drAi.cost = r.cost || 0;
    await drReveal(() => { dr.look = { ...dr.look, ...r.look, ...keep }; drRender(); });
  }
  // the cropper: the picture under a circle, drag to move, the slider to zoom; out comes a 256 px JPEG of the circle's square
  function drCropDraw(cv = $('#drCropCv'), size = 440, out = false) {
    if (!cv || !dr.crop) return;
    const { img, z, x, y } = dr.crop, g = cv.getContext('2d'), k = size / 440;
    const s = Math.max(400 / img.naturalWidth, 400 / img.naturalHeight) * z;
    g.save(); g.clearRect(0, 0, size, size);
    if (out) { g.scale(k * 440 / 400, k * 440 / 400); g.translate(-20, -20); } else g.scale(k, k);
    g.drawImage(img, 220 + x - img.naturalWidth * s / 2, 220 + y - img.naturalHeight * s / 2, img.naturalWidth * s, img.naturalHeight * s);
    if (!out) {
      g.beginPath(); g.rect(0, 0, 440, 440); g.arc(220, 220, 200, 0, Math.PI * 2, true); g.fillStyle = 'rgba(8,12,24,.62)'; g.fill();
      g.beginPath(); g.arc(220, 220, 200, 0, Math.PI * 2); g.strokeStyle = '#ffc845'; g.lineWidth = 2; g.stroke();
    }
    g.restore();
  }
  async function drCropSave() {
    const cv = document.createElement('canvas'); cv.width = cv.height = 256;
    drCropDraw(cv, 256 * 440 / 440, true);
    const r = await requestDir({ t: 'face-save', data: cv.toDataURL('image/jpeg', 0.88) });
    if (!r || !r.id) { drAi.error = 'บันทึกรูปไม่สำเร็จ'; drRender(); return; }
    dr.crop = null; dr.photoId = r.id; dr.look.photo = r.id;
    drRender();
  }
  drDlg.addEventListener('change', (e) => {
    if (e.target.id === 'drPhotoOn') { dr.look.photo = e.target.checked ? dr.photoId || dr.orig.photo || '' : ''; if (dr.look.photo) dr.photoId = dr.look.photo; drRender(); return; }
    if (e.target.id !== 'drFaceFile' || !e.target.files || !e.target.files[0]) return;
    const f = e.target.files[0], img = new Image(), url = URL.createObjectURL(f);
    img.onload = () => { dr.crop = { img, z: 1, x: 0, y: 0, url }; drRender(); };
    img.onerror = () => { URL.revokeObjectURL(url); drAi.error = 'เปิดรูปนี้ไม่ได้'; drRender(); };
    img.src = url;
  });
  drDlg.addEventListener('input', (e) => { if (e.target.id === 'drCropZoom' && dr.crop) { dr.crop.z = +e.target.value; drCropDraw(); } else if (e.target.id === 'drAiWant') drAi.want = e.target.value; });
  drDlg.addEventListener('pointerdown', (e) => {
    if (e.target.id !== 'drCropCv' || !dr.crop) return;
    const cv = e.target, r = cv.getBoundingClientRect(), k = 440 / r.width, sx = e.clientX, sy = e.clientY, x0 = dr.crop.x, y0 = dr.crop.y;
    cv.setPointerCapture(e.pointerId);
    const move = (ev) => { dr.crop.x = x0 + (ev.clientX - sx) * k; dr.crop.y = y0 + (ev.clientY - sy) * k; drCropDraw(); };
    const up = () => { cv.removeEventListener('pointermove', move); cv.removeEventListener('pointerup', up); cv.removeEventListener('pointercancel', up); };
    cv.addEventListener('pointermove', move); cv.addEventListener('pointerup', up); cv.addEventListener('pointercancel', up);
  });
  // a face picture finished loading: what was drawn before it has to be drawn again
  Office.onFace(() => { avCache.clear(); pCache.clear(); dr.imgs.clear(); renderRoster(); if (drDlg.open) drRender(); });

  // the forms: the look card opens the room; what comes back fills the (hidden) fields the form saves
  function lookToFields(look, fld) {
    for (const k of ['shirt', 'hair', 'skin']) fld(k).value = look[k];
    fld('suit').value = look.suit || ''; fld('eyes').value = look.eyes || '';
    fld('art').value = look.art ? JSON.stringify(look.art) : ''; fld('photo').value = look.photo || '';
    for (const k of Object.keys(LOOK_SLOTS)) fld(k).value = slotValue(look, k);
    fld('animal').dataset.was = fld('animal').value;
    animalPicked(fld('animal'), fld('skin'));
  }

  /* ================= agent dialog ================= */

  const dlg = $('#agentDialog');
  const form = $('#agentForm');
  // the test-mode switch belongs to a QA role only (same test as server.js isQA)
  const IS_QA = /\bQA\b|tester|ทดสอบ/i;
  // provider '' = follow the office AI; on a non-Claude office its model is the office's (parked picker)
  const agProv = () => form.provider.value || officeProv();
  function fillAgentProviders(sel) {
    form.provider.replaceChildren(new Option('ตามออฟฟิศ · ' + aiName(officeProv()), ''));
    for (const k of aiChoices()) {
      const off = !aiOpen(k);
      const o = new Option(state.config.providers[k].label + (off ? ` (${READY[gateOf(k)]})` : ''), k);
      o.disabled = off && k !== sel;
      form.provider.add(o);
    }
    form.provider.value = sel;
  }
  const agParked = () => !form.provider.value && officeProv() !== 'claude';
  const agTestShow = () => { $('.ag-test', form).hidden = agProv() !== 'claude' || !IS_QA.test(form.role.value); };
  form.role.addEventListener('input', agTestShow);
  for (const [k, map] of Object.entries(LOOK_SLOTS)) form[k].innerHTML = opts(map);
  const PC_TYPES = { dual: 'จอคู่', single: 'จอใหญ่จอเดียว', laptop: 'โน้ตบุ๊ก', laptopmon: 'โน้ตบุ๊ก + จอเสริม' };
  form.pc.innerHTML = opts(PC_TYPES);
  const agentModel = setupModelSelect(form.model, form.effort, form.modelCustom, agentHero);
  function showProvider() {
    const p = agProv(), alt = p !== 'claude', parked = agParked();
    const profile = state.config.providers[p];
    if (parked) agentModel.park();
    form.providerWrite.parentElement.hidden = !profile.write || parked;
    const note = $('#providerNote');
    note.hidden = !alt;
    const oa = state.config.ai;
    note.textContent = parked ? `ใช้ ${aiName(p)}${oa.model ? ' · ' + oa.model : ''} ตามที่ตั้งในออฟฟิศ · ${aiNoteText(p, oa.write)}` : aiNoteText(p, !!form.providerWrite.value);
    agTestShow();
    agentHero();
  }
  form.provider.addEventListener('change', () => {
    form.providerWrite.value = '';
    agentModel.set(agProv());
    showProvider();
  });
  form.providerWrite.addEventListener('change', showProvider);

  function openAgentDialog(agent) {
    state.editing = agent ? agent.id : null;
    $('#dlgTitle').textContent = agent ? `แก้ไข ${agent.name}` : 'เพิ่มพนักงาน';
    form.room.innerHTML = state.config.rooms.map((r) => `<option value="${esc(r.id)}">${esc(r.name)}</option>`).join('');
    const look = agent ? agent.look : { shirt: '#5b8def', hair: '#2b1d18', skin: '#f2c9a3', hairStyle: 'short', acc: 'none' };
    form.name.value = agent ? agent.name : '';
    form.id.value = agent ? agent.id : '';
    form.id.disabled = !!agent;
    form.role.value = agent ? agent.role || '' : '';
    form.room.value = agent ? agent.room : state.config.rooms[0].id;
    form.prompt.value = agent ? agent.prompt || '' : '';
    form.workdir.value = agent ? agent.workdir || '' : '';
    fillAgentProviders(agent?.ownAI ? agent.provider : '');
    agentModel.set(agProv(), agent?.model || '', agent?.effort || '');
    form.providerWrite.value = agent?.providerWrite ? '1' : '';
    showProvider();
    form.testMode.value = agent && agent.testMode ? '1' : '';
    agTestShow();
    form.pc.value = (agent && agent.pc) || 'dual';
    form.gender.value = (agent && agent.gender) || '';
    lookToFields(look, (k) => form[k]);
    form.canDelegate.checked = agent ? !!agent.canDelegate : false;
    $('#dlgRemove').hidden = !agent;
    $('#agPeek').hidden = !agent;
    $('#agUndo').hidden = true;
    previewAgent();
    agentHero();
    dlg.showModal();
    form.name.focus();
  }
  const jsonOr = (v) => { try { return v ? JSON.parse(v) : null; } catch { return null; } };
  const formLook = () => ({ shirt: form.shirt.value, hair: form.hair.value, skin: form.skin.value, suit: form.suit.value, eyes: form.eyes.value, art: jsonOr(form.art.value), photo: form.photo.value, ...Object.fromEntries(Object.keys(LOOK_SLOTS).map((k) => [k, form[k].value])) });
  function previewAgent() {
    const look = formLook();
    $('#fAvatar').src = avatarURL(look);
    $('#fFigure').src = Office.figure(look, 96, 168);
    $('#fLookSum').textContent = lookSummary(look);
  }
  // the header shows what is being typed: role, @id, model, and how long the job text is
  function agentHero() {
    const role = form.role.value.trim(), id = form.id.value.trim(), opt = form.model.selectedOptions[0];
    $('#agRoleTag').textContent = role || 'ยังไม่ระบุตำแหน่ง';
    $('#agIdTag').textContent = id ? `@${id}` : '@—';
    $('#agIdTag').hidden = !id;
    $('#agModelTag').textContent = form.model.value === '__custom' ? form.modelCustom.value.trim() || 'โมเดลอื่น' : opt ? opt.text : '';
    if (agProv() !== 'claude') $('#agModelTag').textContent = [aiName(agProv()), agParked() ? state.config.ai.model : agentModel.get()].filter(Boolean).join(' · ');
    $('#agModelTag').hidden = !$('#agModelTag').textContent;
    if (!$('#agModelTag').hidden) $('#agModelTag').innerHTML = aiLogo(agProv(), 'xs') + esc($('#agModelTag').textContent);
    $('#agPromptCount').textContent = `${form.prompt.value.length}/4000`;
  }
  ['role', 'id', 'model', 'modelCustom', 'prompt'].forEach((n) => { form[n].addEventListener('input', agentHero); form[n].addEventListener('change', agentHero); });
  $('#dlgX').addEventListener('click', () => dlg.close());
  // what the AI really receives (built by the server from the saved fields)
  $('#agPeek').addEventListener('click', () => { if (state.editing) send({ t: 'peek-prompt', agentId: state.editing }); });
  function showPeek(msg) {
    const a = state.agents.get(msg.agentId);
    const tok = (s) => `${s.length.toLocaleString()} ตัวอักษร`;
    $('#peekTitle').textContent = `ข้อความที่ส่งให้ ${a ? a.name : msg.agentId}`;
    $('#peekIntro').textContent = msg.intro;
    $('#peekIntroSize').textContent = tok(msg.intro);
    $('#peekEach').textContent = msg.each;
    // the rules go in full every N messages (settings → ความจำและค่าใช้จ่าย); the messages between carry the short form
    $('#peekEachSize').textContent = msg.brief && msg.every > 1 ? `${tok(msg.each)} ทุก ${msg.every} ข้อความ ระหว่างนั้น ${tok(msg.brief)}` : tok(msg.each);
    $('#peekDialog').showModal();
  }
  $('#peekClose').addEventListener('click', () => $('#peekDialog').close());
  // ✨ the AI writes the job text from the role (and what the boss adds); it only fills the box, saving is still the boss's
  let roleBefore = null;
  $('#agGen').addEventListener('click', async () => {
    const role = form.role.value.trim();
    if (!role) { toast('ใส่ตำแหน่งก่อน แล้ว AI จะเขียนหน้าที่ให้ตามตำแหน่งนั้น', 'error'); form.role.focus(); return; }
    const extra = await ask({ title: `ให้ AI เขียนหน้าที่ของ "${role}"`, text: form.prompt.value.trim() ? 'AI จะปรับจากข้อความเดิม และเก็บความชอบที่เขียนไว้' : 'AI จะเขียนเป็นระดับผู้เชี่ยวชาญของตำแหน่งนี้ พร้อมบอกว่างานนอกหน้าที่ส่งให้ใครในทีม', input: true, placeholder: 'อยากเน้นอะไรเพิ่ม (ไม่ใส่ก็ได้) เช่น ถนัด NestJS เน้น performance', ok: 'เขียนเลย' });
    if (extra === null) return;
    if (!send({ t: 'gen-role', agentId: state.editing || '', name: form.name.value, role, current: form.prompt.value, extra })) return;
    $('#agGen').disabled = true;
    $('#agGen').textContent = 'กำลังเขียน…';
  });
  $('#agUndo').addEventListener('click', () => {
    if (roleBefore == null) return;
    form.prompt.value = roleBefore;
    roleBefore = null;
    $('#agUndo').hidden = true;
    agentHero();
  });
  function roleText(msg) {
    $('#agGen').disabled = false;
    $('#agGen').textContent = 'ให้ AI เขียน';
    if (msg.error) { toast(`AI เขียนไม่สำเร็จ: ${msg.error}`, 'error'); return; }
    if (!dlg.open) return;
    roleBefore = form.prompt.value;
    form.prompt.value = msg.text;
    $('#agUndo').hidden = false;
    agentHero();
    toast('AI เขียนให้แล้ว อ่านแล้วแก้ได้ กดบันทึกเมื่อพอใจ');
  }
  $('#agentLookBtn').addEventListener('click', () => openDressing({ title: form.name.value.trim() || 'พนักงานใหม่', look: formLook(), onApply: (look) => { lookToFields(look, (k) => form[k]); previewAgent(); } }));
  form.animal.addEventListener('change', () => animalPicked(form.animal, form.skin));
  ['shirt', 'hair', 'skin', ...Object.keys(LOOK_SLOTS)].forEach((n) => { form[n].addEventListener('input', previewAgent); form[n].addEventListener('change', previewAgent); });
  $('#dlgCancel').addEventListener('click', () => dlg.close());
  $('#dlgRemove').addEventListener('click', async () => {
    const a = state.agents.get(state.editing);
    if (a && await ask({ title: `ลบ ${a.name} ออกจากออฟฟิศ?`, text: 'ประวัติงานของคนนี้จะหายไปด้วย', ok: 'ลบ', danger: true })) { send({ t: 'remove-agent', agentId: a.id }); dlg.close(); }
  });
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const isNew = !state.editing;
    const agent = {
      id: isNew ? form.id.value.trim() : state.editing, name: form.name.value, role: form.role.value, room: form.room.value,
      prompt: form.prompt.value, workdir: form.workdir.value, canDelegate: form.canDelegate.checked, look: formLook(),
      provider: form.provider.value, providerWrite: form.providerWrite.value === '1',
      model: agParked() ? '' : agentModel.get(),
      effort: agParked() ? '' : form.effort.value, testMode: agProv() === 'claude' && form.testMode.value === '1' && IS_QA.test(form.role.value), pc: form.pc.value, gender: form.gender.value,
    };
    if (send({ t: 'save-agent', isNew, agent })) dlg.close();
  });
  $('#agentBrowse').addEventListener('click', async () => {
    const base = state.config.workspace, sep = state.config.sep;
    const cur = form.workdir.value.trim();
    const start = cur ? (/^([a-zA-Z]:|[\\/])/.test(cur) ? cur : base + sep + cur) : base;
    const picked = await pickFolder(start);
    if (picked == null) return;
    if (picked === base) form.workdir.value = '';
    else if (picked.startsWith(base + sep)) form.workdir.value = picked.slice(base.length + 1).split(sep).join('/');
    else form.workdir.value = picked;
  });

  /* ================= projects ================= */

  // each project has its own colour and monogram: the topbar chip, its card and the switch screen all share them
  const pjHue = (id) => { let h = 0; for (const ch of String(id)) h = (h * 31 + ch.charCodeAt(0)) >>> 0; return h % 360; };
  const pjMono = (name) => { const w = String(name || '?').replace(/[^\p{L}\p{N}\s_-]/gu, '').split(/[\s_-]+/).filter(Boolean); return (w.length > 1 ? w[0][0] + w[1][0] : (w[0] || '?').slice(0, 2)).toUpperCase(); };
  const pjStyle = (p) => `--ph:${pjHue(p.id)}`;
  // the project's own logo (found in its folder by the server), or its initials
  const pjBadge = (p) => (p.logo ? `<img class="pj-logo" src="/api/project-logo?id=${encodeURIComponent(p.id)}&v=${p.logo}" alt="" data-mono="${esc(pjMono(p.name))}">` : esc(pjMono(p.name)));
  // a logo with its own solid background (an app icon) fills the tile; a cut-out logo sits on white
  const pjOpaque = new Map();
  document.addEventListener('load', (e) => {
    const im = e.target;
    if (!im.classList || !im.classList.contains('pj-logo')) return;
    if (!pjOpaque.has(im.src)) {
      let solid = false;
      try { const cv = document.createElement('canvas'); cv.width = cv.height = 16; const g = cv.getContext('2d'); g.drawImage(im, 0, 0, 16, 16); const d = g.getImageData(0, 0, 16, 16).data; solid = [0, 15, 240, 255].every((i) => d[i * 4 + 3] > 230); } catch { /* keep the white tile */ }
      pjOpaque.set(im.src, solid);
    }
    im.parentNode.classList.toggle('bleed', pjOpaque.get(im.src));
  }, true);
  document.addEventListener('error', (e) => {
    const im = e.target;
    if (!im.classList || !im.classList.contains('pj-logo')) return;
    const box = im.parentNode;
    box.classList.remove('has-logo');
    box.textContent = im.dataset.mono;
  }, true);
  // a little isometric office tower for the card: taller with more work, lit windows = open work
  function pjTower(p, info) {
    const total = info ? info.open + info.done : 0, floors = Math.max(5, Math.min(9, 4 + Math.round(Math.sqrt(total)))), lit = info ? Math.min(floors * 3, info.open * 2 + (info.working || 0) * 3) : 0;
    const fh = 10.5, top = 96 - floors * fh, rnd = (i) => ((pjHue(p.id + i) % 100) / 100);
    let win = '', n = 0;
    for (let f = 0; f < floors; f++) for (let k = 0; k < 3; k++) {
      const on = n++ < lit && rnd(f * 3 + k) > 0.15;
      const x = 62 + k * 10, y = top + 6 + f * fh - k * 5 + 5;
      win += `<path d="M${x} ${y}l6 -3v5l-6 3z" class="${on ? 'on' : ''}"/>`;
      const x2 = 98 + k * 10, y2 = top + 6 + f * fh + k * 5 - 10 + 5;
      win += `<path d="M${x2} ${y2}l6 3v5l-6 -3z" class="${rnd(f * 7 + k) > 0.55 && on ? 'on' : ''}"/>`;
    }
    return `<svg class="pj-tower" viewBox="0 0 190 110" aria-hidden="true">
      <ellipse cx="95" cy="100" rx="58" ry="9" class="sh"/>
      <path d="M58 ${top + 17}L95 ${top}L132 ${top + 17}L95 ${top + 34}Z" class="roof"/>
      <path d="M58 ${top + 17}L95 ${top + 34}V${96 + 17}L58 96Z" class="left"/>
      <path d="M95 ${top + 34}L132 ${top + 17}V96L95 ${96 + 17}Z" class="right"/>
      ${win}
      ${info && info.working ? `<circle cx="95" cy="${top + 12}" r="3" class="beacon"/>` : ''}
    </svg>`;
  }
  function renderProject() {
    const p = state.config.projects.find((x) => x.id === state.config.activeProject);
    if (!p) return;
    $('#projectName').textContent = `ชั้น ${state.config.projects.indexOf(p) + 1} · ${p.name}`;
    $('#projectMono').innerHTML = pjBadge(p);
    $('#projectMono').classList.toggle('has-logo', !!p.logo);
    $('#projectBtn').setAttribute('style', pjStyle(p));
    const parts = String(p.path).split(/[\\/]/).filter(Boolean);
    $('#projectPath').textContent = parts.length > 2 ? '…/' + parts.slice(-2).join('/') : p.path;
    $('#projectBtn').title = `${p.path}\nคลิกเพื่อเลือกหรือเพิ่มโปรเจกต์`;
    $('#projectBtn').classList.toggle('missing', !p.exists);
  }
  const pjInfo = new Map();
  async function loadProjectInfo() {
    const res = await Promise.race([requestDir({ t: 'projects-info' }), new Promise((ok) => setTimeout(() => ok(null), 6000))]);
    if (!res || !res.items) return;
    for (const it of res.items) pjInfo.set(it.id, it);
    if ($('#projectDialog').open && $('#projectForm').hidden) renderProjectList();
  }
  function renderProjectList() {
    const ul = $('#projectList');
    const list = [...state.config.projects].sort((x, y) => (y.id === state.config.activeProject) - (x.id === state.config.activeProject) || ((pjInfo.get(y.id) || {}).last || 0) - ((pjInfo.get(x.id) || {}).last || 0));
    ul.innerHTML = list.map((p) => {
      const active = p.id === state.config.activeProject, info = pjInfo.get(p.id);
      const chip = (n, label, cls) => (n ? `<span class="pj-chip ${cls}"><b>${n}</b>${label}</span>` : '');
      const stats = info ? (chip(info.open - info.review - info.blocked, 'ค้าง', '') + chip(info.review, 'รอตรวจ', 'c-rv') + chip(info.blocked, 'ติด', 'c-bl') + chip(info.done, 'เสร็จ', 'c-dn')) || '<span class="pj-chip">ยังไม่มีงาน</span>' : '<span class="pj-chip">…</span>';
      const meta = info ? [info.working ? `<span class="pj-live">● ${info.working} คนกำลังทำ</span>` : '', info.last ? `ล่าสุด ${ago(info.last)}` : 'ยังไม่เคยใช้', info.cost7 ? `7 วัน $${info.cost7.toFixed(2)}` : ''].filter(Boolean).join(' · ') : '';
      return `<li class="pj-card${active ? ' active' : ''}${p.exists ? '' : ' missing'}" style="${pjStyle(p)}" data-id="${esc(p.id)}">
        <div class="pj-banner">${pjTower(p, info)}${active ? '<span class="pj-here">ทีมอยู่ที่นี่</span>' : ''}<span class="pj-mono${p.logo ? ' has-logo' : ''}">${pjBadge(p)}</span><span class="pj-tools"><button type="button" data-act="edit" title="แก้ไขโปรเจกต์" aria-label="แก้ไข">✎</button>${active ? '' : '<button type="button" data-act="remove" class="danger" title="ลบออกจากรายการ" aria-label="ลบ">🗑</button>'}</span></div>
        <div class="pj-body">
          <h3>${esc(p.name)}</h3>
          <p class="pj-path" title="${esc(p.path)}">${esc(p.path)}${p.exists ? '' : ' · ไม่พบโฟลเดอร์'}</p>
          <div class="pj-stats">${stats}</div>
          <p class="pj-meta">${meta}</p>
          <div class="pj-acts">${active
            ? '<button type="button" class="btn small" data-act="code">เปิด VS Code</button><button type="button" class="btn small" data-act="guide">คู่มือ</button>'
            : `<button type="button" class="btn primary pj-go" data-act="use"${p.exists ? '' : ' disabled'}>ย้ายทีมไปที่นี่ →</button>`}</div>
        </div></li>`;
    }).join('') + '<li class="pj-card pj-add"><button type="button" data-act="add"><span>＋</span>เพิ่มโปรเจกต์<small>เลือกโฟลเดอร์งานในเครื่อง</small></button></li>';
  }
  $('#projectList').addEventListener('click', async (e) => {
    const b = e.target.closest('[data-act]');
    if (!b) return;
    const act = b.dataset.act, li = b.closest('.pj-card'), p = li && state.config.projects.find((x) => x.id === li.dataset.id);
    if (act === 'add') return openProjectForm(null);
    if (!p) return;
    if (act === 'use') { pjWarp(p); send({ t: 'switch-project', projectId: p.id }); }
    if (act === 'code') send({ t: 'open-editor' });
    if (act === 'guide') openGuide();
    if (act === 'edit') openProjectForm(p);
    if (act === 'remove' && await ask({ title: `ลบ "${p.name}" ออกจากรายการ?`, text: 'ไฟล์ในโฟลเดอร์ไม่ถูกลบ แต่งานและประวัติของโปรเจกต์นี้จะหายไป', ok: 'ลบโปรเจกต์', danger: true })) send({ t: 'remove-project', projectId: p.id });
  });
  // moving the team: a full screen card in the project's colour until the new office arrives
  function pjWarp(p) {
    pjWarpEnd(true);
    const el = document.createElement('div');
    el.className = 'pj-warp';
    el.id = 'pjWarp';
    el.dataset.id = p.id;
    el.dataset.t0 = String(Date.now());
    el.setAttribute('style', pjStyle(p));
    el.innerHTML = `<div class="pw-card"><span class="pw-mono${p.logo ? ' has-logo' : ''}">${pjBadge(p)}</span><small>กำลังย้ายทีมไป</small><h2>${esc(p.name)}</h2><code>${esc(p.path)}</code><i class="pw-bar"></i></div>`;
    document.body.appendChild(el);
    $('#projectDialog').close();
    el.timer = setTimeout(() => pjWarpEnd(), 6000);
  }
  function pjWarpEnd(now) {
    const el = $('#pjWarp');
    if (!el) return;
    clearTimeout(el.timer);
    const wait = now ? 0 : Math.max(0, 1100 - (Date.now() - Number(el.dataset.t0)));
    setTimeout(() => { el.classList.add('out'); setTimeout(() => el.remove(), 450); }, wait);
  }
  /* ---------- the lift: one floor per project ---------- */
  // The office is a tower: every project is a floor, numbered in the order it was added (a new project = a new top floor),
  // G is the village. Riding to a floor switches the team's project behind the closing lift doors (the team moves with you).
  const lift = { pending: null, timer: null };
  function liftDlg() {
    let d = $('#liftDialog');
    if (d) return d;
    d = document.createElement('dialog');
    d.id = 'liftDialog';
    d.className = 'lift-dlg';
    d.innerHTML = `<div class="lf-head"><span class="lf-now" id="lfNow"></span><div class="lf-title"><b>ลิฟต์</b><small>หนึ่งชั้นต่อหนึ่งโปรเจกต์ · ทีมย้ายตามคุณไปทั้งทีม</small></div><button type="button" class="lf-x" data-lf="close" aria-label="ปิด">✕</button></div><ol class="lf-list" id="lfList"></ol>`;
    document.body.appendChild(d);
    d.addEventListener('click', (e) => {
      if (e.target === d) return d.close();
      const b = e.target.closest('[data-lf]');
      if (!b) return;
      const a = b.dataset.lf;
      if (a === 'close') d.close();
      else if (a === 'g') { d.close(); Office.goScene('village'); }
      else if (a === 'add') { d.close(); renderProjectList(); $('#projectDialog').showModal(); openProjectForm(null); }
      else { const p = state.config.projects.find((x) => x.id === a); if (p) liftTo(p); }
    });
    return d;
  }
  function renderLift() {
    const ps = state.config.projects, here = state.config.activeProject;
    $('#lfNow').textContent = Office.scene === 'village' ? 'G' : String(ps.findIndex((p) => p.id === here) + 1);
    const floors = ps.map((p, i) => [p, i + 1]).reverse().map(([p, n]) => {
      const info = pjInfo.get(p.id), on = p.id === here;
      const todo = info ? info.open - info.review - info.blocked : 0;
      const bits = info ? [info.working ? `<span class="lf-live">● ${info.working} คนกำลังทำ</span>` : '', info.review ? `รอตรวจ ${info.review}` : '', todo > 0 ? `ค้าง ${todo}` : '', info.blocked ? `ติด ${info.blocked}` : ''].filter(Boolean).join(' · ') : '';
      const sub = !p.exists ? 'ไม่พบโฟลเดอร์' : on ? 'คุณกับทีมอยู่ชั้นนี้' : bits || (info ? 'ไม่มีงานค้าง' : '…');
      return `<li><button type="button" class="lf-floor${on ? ' on' : ''}" data-lf="${esc(p.id)}" style="${pjStyle(p)}"${p.exists ? '' : ' disabled'}><span class="lf-n">${n}</span><span class="lf-mono${p.logo ? ' has-logo' : ''}">${pjBadge(p)}</span><span class="lf-txt"><b>${esc(p.name)}</b><small>${sub}</small></span>${on ? '<span class="lf-here">อยู่ที่นี่</span>' : ''}</button></li>`;
    });
    $('#lfList').innerHTML = '<li><button type="button" class="lf-floor lf-add" data-lf="add"><span class="lf-n">＋</span><span class="lf-txt"><b>สร้างชั้นใหม่</b><small>เพิ่มโปรเจกต์ แล้วจะได้ชั้นใหม่บนสุด</small></span></button></li>'
      + floors.join('')
      + (!Office.villageOn ? '' : `<li><button type="button" class="lf-floor lf-g${Office.scene === 'village' ? ' on' : ''}" data-lf="g"><span class="lf-n">G</span><span class="lf-txt"><b>ชั้นล่าง · หมู่บ้าน</b><small>บ้านของคุณฝั่งตรงข้ามบริษัท</small></span></button></li>`);
  }
  function openLift() {
    const d = liftDlg();
    renderLift();
    if (!d.open) d.showModal();
    loadProjectInfo().then(() => { if (d.open) renderLift(); });
  }
  async function liftTo(p) {
    const d = $('#liftDialog');
    if (d && d.open) d.close();
    const ps = state.config.projects, here = state.config.activeProject;
    if (p.id === here) { if (Office.scene === 'village') Office.goScene('office'); return; }
    const n = ps.indexOf(p) + 1, cur = Office.scene === 'village' ? 0 : ps.findIndex((x) => x.id === here) + 1;
    if (!await Office.liftClose(`${n > cur ? '▲' : '▼'}  ชั้น ${n} · ${p.name}`)) return;
    lift.pending = p.id;
    send({ t: 'switch-project', projectId: p.id });
    clearTimeout(lift.timer);
    lift.timer = setTimeout(() => { if (lift.pending) { lift.pending = null; Office.liftOpen(); } }, 8000);
  }
  function liftDone() {
    lift.pending = null;
    clearTimeout(lift.timer);
    setTimeout(() => Office.liftOpen(), 350);   // the new floor is drawn behind the doors first
  }

  /* ================= task inbox: To-Do pulled in from your task tracker (read only), ticked ones become unassigned tickets =================
     A bookmark button made here runs on that site: it reads your list with the page's own login (GET) and posts it to
     this app (or opens the app with it in #inbox= when the browser won't let a site talk to localhost). */

  const ibx = { sel: new Set(), setup: false, f: { q: '', src: '', st: 'all' } };   // f: the list's filter (search, site, state)
  const IBX_REFRESH = '<svg class="ibx-ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M20 11a8 8 0 1 0-2.3 5.7"/><path d="M20 4v7h-7"/></svg>';
  // until when (a token's end): the time today, else the day and time
  const ibxUntil = (t) => { const d = new Date(t), hm = d.toLocaleTimeString('th-TH', { hour: '2-digit', minute: '2-digit' }); return d.toDateString() === new Date().toDateString() ? `${hm} น.` : `${d.toLocaleDateString('th-TH', { day: 'numeric', month: 'short' })} ${hm} น.`; };
  const ibxAgo = (t) => { const m = Math.round((Date.now() - t) / 60000); return m < 1 ? 'เมื่อสักครู่' : m < 60 ? `${m} นาทีที่แล้ว` : m < 1440 ? `${Math.round(m / 60)} ชม.ที่แล้ว` : new Date(t).toLocaleDateString('th-TH', { day: 'numeric', month: 'short' }); };
  /* each pulled task belongs to one system (project): home = its id, '' = not picked yet (the floating card asks), '-' = not
     wanted. Everything in the inbox works on the open system's tasks; inboxAll() is every system's. */
  const inboxAll = () => ((state.inbox && state.inbox.items) || []);
  const sysList = () => (state.config && state.config.projects) || [];
  const homeOf = (x) => (x.home === '-' || sysList().some((p) => p.id === x.home) ? x.home : '');
  const inboxItems = () => inboxAll().filter((x) => homeOf(x) === state.config.activeProject);
  // a system's badge: its initials in its own colour
  // (a Thai word starts with its first consonant, not a leading vowel: "โปรเจกต์" → ป; marks and vowels after it are left out)
  const sysMono = (p) => (String(p.name || p.id).split(/[\s_-]+/).map((w) => (w.match(/[A-Za-z0-9ก-ฮ]/) || [''])[0]).join('').slice(0, 2) || '?').toUpperCase();
  const sysHue = (p) => [...String(p.id)].reduce((h, c) => (h * 31 + c.charCodeAt(0)) % 360, 11);
  const sysName = (id) => (sysList().find((p) => p.id === id) || {}).name || id;
  // the tasks still waiting for a system, by site + project name (one floating card each)
  function homeGroups() {
    const g = new Map();
    for (const x of inboxAll()) {
      if (x.gone || x.ticketId || homeOf(x) !== '') continue;
      const name = String(x.project || '').trim(), k = `${x.source}|${x.source === 'clip' ? '' : name.toLowerCase()}`;
      if (!g.has(k)) g.set(k, { source: x.source, project: x.source === 'clip' ? '' : name, items: [] });
      g.get(k).items.push(x);
    }
    return [...g.values()].sort((a, b) => b.items.length - a.items.length);
  }
  // new tasks per system (the open one included), for the system switch in the header
  const sysNew = (id) => inboxAll().filter((x) => homeOf(x) === id && !x.gone && !x.ticketId && !x.dup).length;
  const inboxNew = (x) => !x.gone && !x.dup && !inboxTicket(x);
  // a task that was done and the site sent back (test failed, reopened): server x.prev = its earlier tickets
  const ibxBack = (x) => (x.prev && x.prev.length && !x.ticketId ? `<span class="bd-back" title="เคยทำเสร็จแล้ว แต่เว็บงานตีกลับมา">กลับมาแก้ ${esc(x.status || '')}<small>ตั๋วเดิม #${esc(String(x.prev[x.prev.length - 1].no))}</small></span>` : '');   // dup = already a ticket in the system (server checks link/title)
  // the ticket an item became, when it is in the project you are on
  function inboxTicket(x) {
    if (!x.ticketId) return null;
    if (x.projectId !== state.config.activeProject) return { other: true, no: x.ticketNo, projectId: x.projectId };
    return state.tickets.get(x.ticketId) || null;
  }
  function inboxBadge() {
    const n = inboxItems().filter(inboxNew).length;
    // the count of new tasks from work sites sits on every "งานใหม่" button now
    for (const b of $$('#inboxN, #newN')) { b.hidden = !n; b.textContent = n; b.title = `${n} งานใหม่จากเว็บงานรอคัด`; }
    const pop = $('#newPick');
    if (pop && !pop.hidden) renderNewPick();
  }
  // the part every bookmark shares: a note in the page's corner, and handing a body to this app (POST, or open the app with it)
  const BM_SAY = `const say=(t,bad)=>{let d=document.getElementById('__aoibx');if(!d){d=document.createElement('div');d.id='__aoibx';d.style.cssText='position:fixed;z-index:2147483647;right:20px;bottom:20px;max-width:380px;padding:12px 16px;border-radius:12px;font:14px/1.45 system-ui,sans-serif;color:#fff;box-shadow:0 8px 28px rgba(0,0,0,.35)';document.body.appendChild(d)}d.style.background=bad?'#b3261e':'#1d2742';d.textContent=t;clearTimeout(d._t);d._t=setTimeout(()=>d.remove(),9000)};`;
  // Chrome asks once before a site may talk to this computer ("local network access"): say so; refused or failed = open the app instead
  const BM_SEND = `const post=async(body,name,ok)=>{const alt=()=>{window.open(A+'/#inbox='+encodeURIComponent(body),'deskside-office-inbox');say('เปิด Deskside Office เพื่อรับข้อมูล')};`
    + `let lna='granted';try{lna=(await navigator.permissions.query({name:'local-network-access'})).state}catch(e){}if(lna==='denied')return alt();`
    + `if(lna==='prompt')say('Chrome จะถามว่าให้ '+name+' เข้าถึงอุปกรณ์ในเครือข่ายไหม กด "อนุญาต" (ถามครั้งเดียว) เพื่อส่งเข้า Deskside Office ในเครื่องนี้');`
    + `try{const p=await fetch(A+'/api/inbox',{method:'POST',headers:{'content-type':'text/plain'},body});const j=await p.json();if(!p.ok){say(j.error||('HTTP '+p.status),1);return}say(ok(j))}catch(e){alt()}};`;
  const bmHead = () => `const A=${JSON.stringify(location.origin)},K=${JSON.stringify(state.inbox.key)};${BM_SAY}${BM_SEND}`;
  /* the link each task of a site gets: its task page, for Log work (/log-work needs it to log hours on the right task).
     {field} = a field of the task, from the last pull (the list of fields and an example come from it) */
  function ibxLinkExample(tpl, sync) {
  const f = (sync && sync.fields) || null;
  if (!tpl) return '<span class="ibx-link-no">ยังไม่มีลิงก์ งานจากเว็บนี้จะไม่มีลิงก์ใน Log work</span>';
  if (!/^https?:\/\/\S+$/i.test(tpl)) return '<span class="ibx-link-bad">ต้องขึ้นต้นด้วย https://</span>';
  if (!f) return 'ดึงงานครั้งหนึ่งก่อน จะเห็นตัวอย่างลิงก์';
  let miss = '';
  const url = tpl.replace(/\{(\w+)\}/g, (_, k) => { if (!(k in f)) miss = miss || k; return encodeURIComponent(f[k] || ''); });
  return miss ? `<span class="ibx-link-bad">งานไม่มี field {${esc(miss)}}</span>` : `ตัวอย่าง: <a href="${esc(url)}" target="_blank" rel="noopener">${esc(url.replace(/^https?:\/\//, ''))}</a>`;
}
function ibxLinkHTML(s, sync) {
  if (s.rowLink && !s.link) return '<p class="ibx-hint ibx-fx">ลิงก์ของงาน: อ่านจากแต่ละแถวของหน้าเว็บ</p>';
  const f = (sync && sync.fields) || {};
  const keys = Object.keys(f).filter((k) => /id|no|key|code|project|board/i.test(k)).slice(0, 10);
  return `<div class="ibx-link"><label>ลิงก์ของงาน (ใช้ลงชั่วโมงใน Log work)
      <input data-ibx-link-in="${esc(s.id)}" value="${esc(s.link || '')}" placeholder="https://…/task/{id}" autocomplete="off" spellcheck="false"></label>
    ${keys.length ? `<div class="ibx-flds">ใส่ค่าของงาน: ${keys.map((k) => `<button type="button" class="ibx-fld" data-ibx-fld="${esc(k)}" title="${esc(f[k])}">{${esc(k)}}</button>`).join('')}</div>` : ''}
    <p class="ibx-hint ibx-link-ex">${ibxLinkExample(s.link || '', sync)}</p>
    <button class="btn small" type="button" data-ibx-link="${esc(s.id)}">บันทึกลิงก์</button></div>`;
  }
  // a site's sync bookmark: its API with the page's own login (GET only), or the rows on the page itself; nothing is changed there
  function inboxBookmark(src) {
    const vals = Object.fromEntries(src.params.map((p) => [p.key, p.value]));
    const Q = src.type === 'dom' ? { name: src.name, host: src.host, dom: src.dom }
      : { name: src.name, host: src.host, url: src.request.url.replace(/\{(\w+)\}/g, (_, k) => encodeURIComponent(vals[k] || '')), auth: src.request.auth, cred: src.request.credentials || '' };
    const code = `(async()=>{${bmHead()}const S=${JSON.stringify(src.id)},Q=${JSON.stringify(Q)};`
      + `try{if(location.hostname!==Q.host){say('เปิดหน้า '+Q.name+' ก่อน แล้วกดปุ่มนี้อีกครั้ง',1);return}let data;`
      + `if(Q.dom){const rows=[...document.querySelectorAll(Q.dom.items)];if(!rows.length){say('ไม่เจองานบนหน้านี้ เปิดหน้ารายการงานแล้วกดใหม่ หรือให้ AI เรียนรู้หน้านี้ใหม่',1);return}`
      + `data={items:rows.slice(0,300).map(r=>{const o={};for(const[k,f]of Object.entries(Q.dom.fields)){let n=null;try{n=f.sel?r.querySelector(f.sel):r}catch(e){}o[k]=!n?'':f.attr?(f.attr==='href'?n.href||'':n.getAttribute(f.attr)||''):(n.innerText||n.textContent||'').trim().slice(0,3000)}return o})}}`
      + `else{let tok='';if(Q.auth){tok=(window[Q.auth.storage]||localStorage).getItem(Q.auth.key)||'';try{const j=JSON.parse(tok);tok=j.access_token||j.accessToken||j.token||j.id_token||tok}catch(e){}tok=tok.replace(/^Bearer\\s+/,'');if(!tok){say('ยังไม่ได้ login '+Q.name,1);return}}`
      + `say('กำลังอ่านงานจาก '+Q.name+'…');const r=await fetch(Q.url,{headers:tok?{Authorization:(Q.auth.scheme||'Bearer')+' '+tok}:{},credentials:Q.cred||'same-origin'});if(!r.ok)throw new Error('HTTP '+r.status);data=await r.json()}`
      + `await post(JSON.stringify({key:K,source:S,data}),Q.name,(j)=>'ส่งเข้า Deskside Office แล้ว: '+j.count+' งาน'+(j.fresh?' (ใหม่ '+j.fresh+')':'')+(j.dups?' · ซ้ำกับในระบบ '+j.dups:''))`
      + `}catch(e){say('อ่านงานไม่ได้: '+e.message,1)}})()`;
    return 'javascript:' + encodeURIComponent(code);
  }
  /* the learn bookmark, the same for every site: on a task page it collects what the AI needs to work the page out.
     The JSON calls the page made, read again with GET (samples cut short), each with how it was let in: same-origin, a cookie,
     or a bearer token found in storage, sent as the storage key's NAME only (the token never leaves the page); the visible
     part of the page as trimmed HTML, and its text. */
  function inboxLearnBookmark() {
    const code = `(async()=>{${bmHead()}`
      + `try{say('กำลังเก็บข้อมูลหน้านี้ให้ AI เรียนรู้…');const t0=Date.now();`
      + `const skip=/\\.(m?js|css|png|jpe?g|gif|svg|woff2?|ttf|ico|webp|map|mp4)(\\?|$)|google|analytics|sentry|hotjar|clarity|iconify|fonts\\.|gstatic|doubleclick|facebook|newrelic|datadog|segment|intercom/i;`
      + `const urls=[...new Set(performance.getEntriesByType('resource').filter(e=>e.initiatorType==='fetch'||e.initiatorType==='xmlhttprequest').map(e=>e.name).filter(u=>/^https?:/.test(u)&&!skip.test(u)&&!u.startsWith(A)))].reverse().slice(0,40);`
      + `const toks=[];for(const s of['localStorage','sessionStorage']){try{const st=window[s];for(let i=0;i<st.length;i++){const k=st.key(i),v=st.getItem(k)||'';let t='';if(/^(Bearer\\s+)?eyJ[\\w-]+\\.[\\w-]+\\./.test(v))t=v.replace(/^Bearer\\s+/,'');else if(v[0]==='{'){try{const j=JSON.parse(v);const c=j.access_token||j.accessToken||j.token||j.id_token||j.idToken;if(typeof c==='string'&&c.length>20)t=c}catch(e){}}if(t)toks.push([s+'|'+k,t])}}catch(e){}}`
      + `const cut=(v,d,n)=>Array.isArray(v)?v.slice(0,n).map(x=>cut(x,d+1,n)).concat(v.length>n?['…และอีก '+(v.length-n)]:[]):v&&typeof v==='object'?(d>7?'{…}':Object.fromEntries(Object.entries(v).slice(0,80).map(([k,x])=>[k,cut(x,d+1,n)]))):typeof v==='string'?(v.length>200?v.slice(0,200)+'…':v):v;`
      + `const eps=[];for(const u of urls){if(eps.length>=12||Date.now()-t0>25000)break;const tries=[['same',{}],...toks.map(([k,t])=>['bearer|'+k,{headers:{Authorization:'Bearer '+t}}]),['cookie',{credentials:'include'}]];`
      + `for(const[h,o]of tries){try{const r=await fetch(u,o);if(!r.ok)continue;if(!/json/i.test(r.headers.get('content-type')||''))break;const j=await r.json();let s=cut(j,0,12);if(JSON.stringify(s).length>20000)s=cut(j,0,4);if(JSON.stringify(s).length>20000)break;eps.push({url:u,how:h,size:JSON.stringify(j).length,sample:s});break}catch(e){}}}`
      + `const KEEP=/^(id|class|href|role|title|aria-label|datetime|data-[\\w-]+)$/,out=[];let n=0;`
      + `const walk=(el,d)=>{if(n>16000||d>30)return;for(const c of el.childNodes){if(n>16000)return;if(c.nodeType===3){const t=c.textContent.replace(/\\s+/g,' ').trim();if(t){const s=t.slice(0,120);out.push(s);n+=s.length}}else if(c.nodeType===1){const tg=c.tagName.toLowerCase();if(/^(script|style|svg|noscript|iframe|canvas|img|video|audio|link|meta|template)$/.test(tg))continue;if(!c.getClientRects().length)continue;let a='';for(const at of c.attributes){if(KEEP.test(at.name)){let v=at.value;if(at.name==='class')v=v.split(/\\s+/).slice(0,3).join(' ');a+=' '+at.name+'="'+v.slice(0,80)+'"'}}out.push('<'+tg+a+'>');n+=tg.length+a.length+2;walk(c,d+1);out.push('</'+tg+'>')}}};walk(document.body,0);`
      + `const learn={url:location.href,title:document.title,text:(document.body.innerText||'').slice(0,4000),html:out.join('').slice(0,16000),endpoints:eps};`
      + `await post(JSON.stringify({key:K,learn}),location.hostname,(j)=>'ส่งให้ Deskside Office แล้ว (เจอ API '+j.endpoints+' จุด) AI กำลังเรียนรู้ ดูผลในกล่องงานเข้า')`
      + `}catch(e){say('เก็บข้อมูลไม่ได้: '+e.message,1)}})()`;
    return 'javascript:' + encodeURIComponent(code);
  }
  function inboxDlg() {
    let d = $('#inboxDialog');
    if (d) return d;
    d = document.createElement('dialog');
    d.id = 'inboxDialog';
    d.className = 'ibx';
    d.innerHTML = `<header class="ibx-h">
        <div class="ibx-brand"><span class="ibx-logo" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M4 13.5 6.2 5.6A2 2 0 0 1 8.1 4h7.8a2 2 0 0 1 1.9 1.6L20 13.5V18a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2z"/><path d="M4 13.5h4.2l1.3 2.5h5l1.3-2.5H20"/></svg></span>
          <div><h2>กล่องงานเข้า</h2><div class="ibx-meta"><button type="button" class="ibx-sys" id="ibxSys" aria-haspopup="true" title="งานในกล่องนี้เป็นของระบบที่เปิดอยู่ กดเพื่อดูหรือสลับระบบ"></button><button type="button" class="ibx-conn" id="ibxConn"><i></i><span></span></button><span class="ibx-sync" id="ibxSync"></span></div></div>
          <div class="ibx-syspop" id="ibxSysPop" hidden></div></div>
        <nav class="ibx-views" id="ibxViews" role="tablist" aria-label="มุมมองกล่องงานเข้า"><span class="ibx-vthumb" aria-hidden="true"></span>
        <button type="button" role="tab" data-view="plan" id="ibxPlanBtn" title="บอร์ดแยกตามคน: งานที่รอ งานที่ AI แบ่งให้ และงานที่มอบไปแล้ววันนี้ ลากการ์ดย้ายคนได้"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><rect x="3.5" y="4" width="5" height="16" rx="1.6"/><rect x="10.5" y="4" width="5" height="11" rx="1.6"/><rect x="17.5" y="4" width="3" height="7" rx="1.3"/></svg><span>บอร์ด</span><b></b></button>
        <button type="button" role="tab" data-view="tri" id="ibxTriage" title="ดูทีละงาน แล้วเลือกคนทำ (คีย์ลัด 1–9, Enter)"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><rect x="5" y="7" width="14" height="13" rx="2.5"/><path d="M8 4h8"/><path d="M9.5 13.5l2 2 3.5-4"/></svg><span>คัดทีละงาน</span><b></b></button>
        <button type="button" role="tab" data-view="list" id="ibxVList"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"><path d="M9 6h11M9 12h11M9 18h11"/><circle cx="4.5" cy="6" r="1.2" fill="currentColor" stroke="none"/><circle cx="4.5" cy="12" r="1.2" fill="currentColor" stroke="none"/><circle cx="4.5" cy="18" r="1.2" fill="currentColor" stroke="none"/></svg><span>รายการทั้งหมด</span><b></b></button>
      </nav>
        <div class="ibx-hact">
          <button type="button" class="ibx-pullall" id="ibxPull" hidden>ดึงงาน</button>
          <button type="button" class="ibx-hbtn" id="ibxSetup" title="ตั้งค่าเว็บงานและส่วนเสริม" aria-label="ตั้งค่า"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 6h10M18 6h2M4 12h4M12 12h8M4 18h12M20 18h0"/><circle cx="16" cy="6" r="2"/><circle cx="10" cy="12" r="2"/><circle cx="18" cy="18" r="2"/></svg></button>
          <button type="button" class="ibx-hbtn" id="ibxClose" aria-label="ปิด" title="ปิด (Esc)"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M6 6l12 12M18 6 6 18"/></svg></button>
        </div></header>
      <div class="ibx-sites" id="ibxSub"></div>
      <div class="ibx-filter" id="ibxFilter"><label class="ibx-q"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="11" cy="11" r="6.5"/><path d="m16 16 4 4"/></svg><input type="search" id="ibxQ" placeholder="ค้นหาในกล่อง: ชื่องาน รายละเอียด โปรเจกต์ รหัส" autocomplete="off"></label><div class="ibx-chips2" id="ibxChips"></div></div>
      <section class="ibx-tri" id="ibxTri" hidden></section>
      <section class="ibx-plan" id="ibxPlanBox" hidden></section>
      <section class="ibx-learn" id="ibxLearn" hidden></section>
      <div class="ibx-tools"><label class="ibx-all"><input type="checkbox" id="ibxAll"> เลือกทั้งหมดที่ยังไม่สร้าง</label><span class="spacer"></span><span id="ibxDupN"></span></div>
      <ul class="ibx-list" id="ibxList"></ul>
      <footer class="ibx-f"><span id="ibxNote">งานที่สร้างจะยังไม่มีคนรับ เลือกคนทำทีหลังในแท็บงาน</span><span class="spacer"></span>
        <button type="button" class="btn ghost" id="ibxHide">ลบออก</button><button type="button" class="btn primary" id="ibxMake">สร้างเป็นงาน</button></footer>
      <section class="ibx-ask" id="ibxAsk" hidden aria-live="polite"></section>
      <div class="ibx-scrim" id="ibxScrim"></div>
      <aside class="ibx-drawer" id="ibxDrawer" aria-label="ตั้งค่าเว็บงาน">
        <header class="ibx-dh"><b>ตั้งค่าเว็บงาน</b><span class="spacer"></span><button type="button" class="icon-btn" id="ibxDrawerX" aria-label="ปิดตั้งค่า">✕</button></header>
        <section class="ibx-setup" id="ibxSetupBox"></section>
      </aside>`;
    document.body.appendChild(d);
    $('#ibxClose').addEventListener('click', () => d.close());
    // settings slide in from the right over the list (they used to push the list down)
    const closeDrawer = () => { ibx.setup = false; ibx.drawerShut = true; renderInbox(); };
    $('#ibxSetup').addEventListener('click', () => { ibx.setup = !d.classList.contains('drawer'); ibx.drawerShut = !ibx.setup; renderInbox(); });
    $('#ibxDrawerX').addEventListener('click', closeDrawer);
    $('#ibxScrim').addEventListener('click', closeDrawer);
    d.addEventListener('cancel', (e) => { if (d.classList.contains('drawer')) { e.preventDefault(); closeDrawer(); } });
    $('#ibxPull').addEventListener('click', () => send({ t: 'inbox-pull' }));
    // the three views: the whole list, one task at a time, the AI's queue
    $('#ibxViews').addEventListener('click', (e) => {
      const b = e.target.closest('[data-view]');
      if (!b) return;
      const v = b.dataset.view;
      if (v === 'tri') { if (!tri.on) triEnter(); }
      else if (v === 'plan') { if (!plan.on) planEnter(); }
      else if (tri.on || plan.on) { tri.on = false; plan.on = false; renderInbox(); }
    });
    $('#ibxPlanBox').addEventListener('click', boardClick);
    $('#ibxPlanBox').addEventListener('change', boardChange);
    $('#ibxPlanBox').addEventListener('input', (e) => {
      if (e.target.id === 'bdNote') board.note = e.target.value;
      if (e.target.id === 'bdCardNote' && board.open) { board.notes.set(board.open, e.target.value); bdNoteSoon(); }
    });
    $('#ibxPlanBox').addEventListener('focusout', (e) => { if (e.target.id === 'bdCardNote') bdNoteFlush(); });
    $('#ibxPlanBox').addEventListener('submit', (e) => {
      if (!e.target.matches('[data-cp]')) return;
      e.preventDefault();
      board.cpAt = Date.now();
      send({ t: 'inbox-plan-place', note: board.note.trim() });
      renderBoard(); setTimeout(renderBoard, 4100);
    });
    for (const ev of ['dragstart', 'dragover', 'drop', 'dragend']) $('#ibxPlanBox').addEventListener(ev, boardDrag);
    for (const ev of ['pointerdown', 'wheel', 'keydown']) d.addEventListener(ev, () => bdFlyEnd(true), { capture: true, passive: true });
    d.addEventListener('close', () => bdFlyEnd());
    d.addEventListener('keydown', boardKey);
    // Esc: the panel shuts first (the board stays, it is the home of the inbox)
    d.addEventListener('cancel', (e) => { if (plan.on && (board.open || board.more)) { e.preventDefault(); if (board.more) board.more = false; else board.open = ''; renderBoard(); } });
    // not connected: a click copies the extension folder (chrome://extensions → Load unpacked)
    $('#ibxSys').addEventListener('click', (e) => { e.stopPropagation(); const p = $('#ibxSysPop'); p.hidden = !p.hidden; renderSys(); });
    $('#ibxSysPop').addEventListener('click', sysPopClick);
    d.addEventListener('click', (e) => { const p = $('#ibxSysPop'); if (!p.hidden && !e.target.closest('#ibxSysPop, #ibxSys')) { p.hidden = true; } });
    $('#ibxAsk').addEventListener('click', askClick);
    // not connected (or an old version): Chrome won't open chrome://extensions from a link, so copy the address for its
    // address bar; to install, the server also shows the extension folder (dragged onto that page, it installs)
    $('#ibxConn').addEventListener('click', () => {
      const x = state.inbox.ext || {};
      if (x.live && !x.old) return;
      if (!x.dir) { toast('ติดตั้งส่วนเสริมได้จากคอมเท่านั้น'); return; }
      copyText('chrome://extensions');
      if (x.old) { ask({ title: 'อัปเดตส่วนเสริม', text: 'คัดลอก chrome://extensions ไว้ให้แล้ว\n\n1. ใน Chrome กด Ctrl+L แล้ว Ctrl+V และ Enter\n2. กด Reload (ลูกศรวน) ที่การ์ด Deskside Office', ok: 'เข้าใจแล้ว', cancel: '' }); return; }
      if (!send({ t: 'ext-setup' })) return;
      ask({ title: 'ติดตั้งส่วนเสริม', text: 'เปิดโฟลเดอร์ส่วนเสริมและคัดลอก chrome://extensions ไว้ให้แล้ว เหลือ 3 ขั้น:\n\n1. ใน Chrome กด Ctrl+L แล้ว Ctrl+V และ Enter\n2. เปิด Developer mode มุมขวาบน\n3. ลากโฟลเดอร์ extension ที่เปิดไว้ให้ มาวางบนหน้านั้น\n(ถ้าลากไม่ได้ ให้กด Load unpacked แล้วเลือกโฟลเดอร์นี้)', ok: 'เข้าใจแล้ว', cancel: '' });
    });
    $('#ibxTri').addEventListener('click', triClick);
    d.addEventListener('keydown', triKey);
    d.addEventListener('cancel', (e) => { if (tri.on) { e.preventDefault(); triExit(); } });   // Esc leaves the triage first
    // a site card: ⟳ pulls it, anywhere else shows only its tasks (again = all sites)
    $('#ibxSub').addEventListener('click', (e) => {
      if (e.target.closest('[data-auth-clear]')) { ask({ title: 'ลบ token ที่เก็บไว้?', text: 'ครั้งหน้าจะดึงงานผ่าน Chrome แล้วได้ token ใหม่', ok: 'ลบ token' }).then((y) => { if (y) send({ t: 'inbox-auth-clear' }); }); return; }
      const b = e.target.closest('[data-pull]');
      if (b) return send({ t: 'inbox-pull', sources: [b.dataset.pull] });
      const c = e.target.closest('[data-src-f]');
      if (c) { ibx.f.src = ibx.f.src === c.dataset.srcF ? '' : c.dataset.srcF; renderInbox(); }
    });
    $('#ibxQ').addEventListener('input', (e) => { ibx.f.q = e.target.value; renderInbox(); });
    $('#ibxChips').addEventListener('click', (e) => {
      const b = e.target.closest('[data-f]');
      if (!b) return;
      if (b.dataset.f === 'src') ibx.f.src = '';
      else if (b.dataset.f === 'clear') { Object.assign(ibx.f, { q: '', src: '', st: 'all' }); $('#ibxQ').value = ''; }
      else ibx.f.st = b.dataset.f;
      renderInbox();
    });
    $('#ibxAll').addEventListener('change', (e) => {
      ibx.sel.clear();
      // only what the filter shows
      if (e.target.checked) $$('#ibxList [data-ibx]').forEach((c) => { if (!c.disabled) ibx.sel.add(c.dataset.ibx); });
      renderInbox();
    });
    $('#ibxList').addEventListener('click', (e) => { if (e.target.closest('[data-f-clear]')) { Object.assign(ibx.f, { q: '', src: '', st: 'all' }); $('#ibxQ').value = ''; renderInbox(); } });
    $('#ibxList').addEventListener('change', (e) => {
      const c = e.target.closest('[data-ibx]');
      if (!c) return;
      if (c.checked) ibx.sel.add(c.dataset.ibx); else ibx.sel.delete(c.dataset.ibx);
      renderInboxFoot();
    });
    $('#ibxList').addEventListener('click', (e) => {
      const t = e.target.closest('[data-ibx-ticket]');
      if (t) { d.close(); state.ticketView = t.dataset.ibxTicket; showTab('tickets'); renderTickets(); if ($('#app').classList.contains('side-hidden')) toggleSide(false); }
    });
    $('#ibxMake').addEventListener('click', () => {
      const keys = [...ibx.sel];
      if (!keys.length) return toast('ติ๊กเลือกงานก่อน');
      if (send({ t: 'inbox-import', keys })) ibx.sel.clear();
    });
    $('#ibxHide').addEventListener('click', () => {
      const keys = [...ibx.sel];
      if (!keys.length) return toast('ติ๊กเลือกงานที่จะลบออกก่อน');
      if (send({ t: 'inbox-remove', keys })) ibx.sel.clear();
    });
    $('#ibxSetupBox').addEventListener('submit', (e) => {
      e.preventDefault();
      const f = e.target.closest('form');
      const params = Object.fromEntries([...f.querySelectorAll('[data-param]')].map((i) => [i.dataset.param, i.value.trim()]));
      send({ t: 'inbox-set', source: f.dataset.src, params });
    });
    $('#ibxSetupBox').addEventListener('input', (e) => {
      if (e.target.dataset.ibxLinkIn === undefined) return;
      const s = (state.inbox.sources || []).find((x) => x.id === e.target.dataset.ibxLinkIn);
      const ex = e.target.closest('.ibx-link').querySelector('.ibx-link-ex');
      if (s && ex) ex.innerHTML = ibxLinkExample(e.target.value.trim(), (state.inbox.syncs || {})[s.id]);
    });
    $('#ibxSetupBox').addEventListener('click', async (e) => {
      const lk = e.target.closest('[data-ibx-link]');
      if (lk) { send({ t: 'inbox-link', source: lk.dataset.ibxLink, link: lk.closest('.ibx-link').querySelector('input').value.trim() }); return; }
      const fld = e.target.closest('[data-ibx-fld]');
      if (fld) {
        const inp = fld.closest('.ibx-link').querySelector('input');
        const at = inp.selectionStart ?? inp.value.length;
        inp.value = inp.value.slice(0, at) + '{' + fld.dataset.ibxFld + '}' + inp.value.slice(inp.selectionEnd ?? at);
        inp.focus();
        inp.dispatchEvent(new Event('input', { bubbles: true }));
        return;
      }
      if (e.target.closest('.ibx-bm')) { e.preventDefault(); toast('ลากปุ่มนี้ไปวางบนแถบ bookmark ของ Chrome แล้วกดบนหน้าเว็บนั้น'); return; }
      const rm = e.target.closest('[data-ibx-rm]');
      if (rm && await ask({ title: `ลบ ${rm.dataset.name}?`, text: 'สูตรของเว็บนี้และงานที่ดึงมาแต่ยังไม่ได้สร้างเป็นงานจะหายไป ถ้าจะใช้อีกต้องสอนเว็บนี้ใหม่ (ปุ่มบนแถบ bookmark ลบเองใน Chrome)', ok: 'ลบ', danger: true })) send({ t: 'inbox-source-remove', id: rm.dataset.ibxRm });
    });
    $('#ibxSetupBox').addEventListener('change', (e) => {
      if (e.target.id === 'ibxWant') send({ t: 'inbox-want', want: e.target.value });
      if (e.target.id === 'ibxWait') send({ t: 'inbox-wait', sec: e.target.value });
      if (e.target.id === 'ibxAutoOn') send({ t: 'inbox-auto', on: e.target.checked });
      if (e.target.id === 'ibxAutoChrome') send({ t: 'inbox-auto', openChrome: e.target.checked });
      if (e.target.id === 'ibxAutoTime' && e.target.value) send({ t: 'inbox-auto', time: e.target.value });
      if (e.target.id === 'ibxAuthKeep') send({ t: 'inbox-auth-keep', keep: Number(e.target.value) });
      if (e.target.dataset.hmSrc) send({ t: 'inbox-home', source: e.target.dataset.hmSrc, project: e.target.dataset.hmName, sys: e.target.value, remember: true });
      if (e.target.dataset.hmSite) send({ t: 'inbox-site-home', source: e.target.dataset.hmSite, home: e.target.value });
      if (e.target.dataset.ibxAi) send({ t: 'inbox-ai', source: e.target.dataset.ibxAi, on: e.target.checked });
      if (e.target.dataset.srcWant) send({ t: 'inbox-src-want', source: e.target.dataset.srcWant, want: e.target.value });
    });
    $('#ibxSetupBox').addEventListener('click', (e) => {
      const b = e.target.closest('[data-refine]');
      if (!b) return;
      if (b.dataset.refine === 'run') { const i = $(`[data-src-want="${CSS.escape(b.dataset.src)}"]`); send({ t: 'inbox-refine', source: b.dataset.src, want: i ? i.value : '' }); }
      if (b.dataset.refine === 'save') send({ t: 'inbox-refine-save' });
      if (b.dataset.refine === 'cancel') send({ t: 'inbox-refine-cancel' });
    });
    $('#ibxLearn').addEventListener('click', (e) => {
      const b = e.target.closest('[data-learn]');
      if (!b) return;
      if (b.dataset.learn === 'save') send({ t: 'inbox-learn-save', replace: b.dataset.replace || null });
      if (b.dataset.learn === 'cancel') send({ t: 'inbox-learn-cancel' });
      if (b.dataset.learn === 'retry') { send({ t: 'inbox-learn-revise', note: $('#ibxNoteIn') ? $('#ibxNoteIn').value : '' }); }
    });
    return d;
  }
  // what the AI made of a site: its recipe in words, the tasks it would pull from the samples, keep / try again / cancel
  function renderLearn() {
    const L = state.inbox.learn, box = $('#ibxLearn');
    box.hidden = !L;
    if (!L || box.contains(document.activeElement)) return;
    const host = (() => { try { return new URL(L.page).hostname; } catch { return ''; } })();
    if (L.status === 'thinking') { box.innerHTML = `<div class="ibx-l-h"><span class="ibx-spin"></span><b>AI กำลังเรียนรู้ ${esc(host)}</b><small>เจอ API ${L.endpoints} จุดบนหน้านั้น ใช้เวลาราว 20–60 วินาที</small></div>`; return; }
    if (L.status === 'error') {
      box.innerHTML = `<div class="ibx-l-h bad"><b>เรียนรู้ ${esc(host)} ไม่สำเร็จ</b><small>${esc(L.error)}</small></div>
        <label class="ibx-l-note">บอก AI เพิ่ม (ถ้ามี)<input id="ibxNoteIn" placeholder="เช่น งานอยู่ในตารางกลางหน้า คอลัมน์ Status คือสถานะ"></label>
        <div class="ibx-l-acts"><button type="button" class="btn small" data-learn="retry">ให้ AI ลองใหม่</button><button type="button" class="btn small ghost" data-learn="cancel">ยกเลิก</button></div>`;
      return;
    }
    const r = L.recipe || {};
    const cond = (c) => (c.any ? `(${c.any.map(cond).join(' หรือ ')})` : condText(c));
    const prev = L.preview;
    // the count: from a real run on the page when the extension has done one, else only the (cut short) samples
    const count = !prev ? '' : L.total != null
      ? `ดึงจริงบนหน้านั้นได้ <b>${L.total}</b> งาน${L.rawTotal > L.total ? ` จากทั้งหมด ${L.rawTotal}` : ''}${L.total > prev.length ? ` (แสดง ${prev.length} งานแรก)` : ''}`
      : `ลองกับข้อมูลตัวอย่างได้ ${prev.length} งาน${r.type === 'api' ? ' <span class="ibx-spin sm"></span> ส่วนเสริมกำลังลองดึงจริงบนหน้านั้น…' : ''}`;
    const stats = (L.statuses && L.statuses.length > 1 ? `<p class="ibx-hint">สถานะที่ได้มา: ${L.statuses.map(([k, n]) => `${esc(k)} ${n}`).join(' · ')}</p>` : '')
      + (L.tryError ? `<p class="ibx-hint bad">ลองดึงจริงบนหน้านั้นไม่ได้: ${esc(L.tryError)}</p>` : '');
    // nothing in the cut-short samples is no answer yet: the real run is still to come
    const waitReal = L.trying && prev && !prev.length;
    const from = r.type === 'ai' ? `AI อ่านหน้าทุกครั้งที่ดึง (${esc(r.items)}) · ราว $0.01–0.02 ต่อครั้งที่หน้าเปลี่ยน หน้าเดิมไม่เสียเพิ่ม`
      : r.type === 'dom' ? `ตัวหน้าเว็บ (แถวงาน <code>${esc(r.items)}</code>)`
        : `API ${r.method === 'POST' ? '<b>POST (อ่านอย่างเดียว)</b> ' : ''}<code>${esc((r.url || '').slice(0, 140))}</code>${r.auth ? ` · login จาก <code>${esc(r.auth)}</code>` : ''}`;
    // a site with recipes already: put this one in place of one of them, or keep it as one more (one per board / page)
    const keeps = !r.same || !r.same.length ? '<button type="button" class="btn small primary" data-learn="save">ใช้สูตรนี้</button>'
      : `${r.same.slice(0, 3).map((x) => `<button type="button" class="btn small primary" data-learn="save" data-replace="${esc(x.id)}" title="${esc(x.page)}">แทน ${esc(x.name)}</button>`).join('')}<button type="button" class="btn small" data-learn="save">เพิ่มเป็นสูตรใหม่</button>`;
    box.innerHTML = `<div class="ibx-l-h"><b>AI เรียนรู้ ${esc(r.name || host)} แล้ว</b><small>${esc(r.notes || '')}</small></div>
      <dl class="ibx-l-dl"><dt>ดึงจาก</dt><dd>${from}</dd>
        ${r.type !== 'ai' ? `<dt>กรอง</dt><dd>${r.keep && r.keep.length ? esc(r.keep.map(cond).join(' และ ')) : 'ไม่กรอง (ใช้ทุกงานที่ได้)'}</dd>` : ''}
        ${r.fixes && r.fixes.length ? `<dt>จัดข้อมูล</dt><dd>${esc(r.fixes.join(' · '))}</dd>` : ''}
        ${r.pages ? `<dt>หลายหน้า</dt><dd>${esc(r.pages)}</dd>` : ''}
        ${r.params && r.params.length ? `<dt>ค่าของคุณ</dt><dd>${r.params.map((p) => `${esc(p.label)} = <code>${esc(p.value)}</code>`).join(' · ')} <small>(แก้เองได้ทีหลังในตั้งค่าของเว็บนี้)</small></dd>` : ''}</dl>
      ${waitReal ? '<p class="ibx-hint"><span class="ibx-spin sm"></span> ตัวอย่างที่ AI เห็นไม่มีงานที่ตรง ส่วนเสริมกำลังลองดึงจริงบนหน้านั้น (เปิดหน้านั้นค้างไว้ แล้วกดไอคอน Deskside Office)</p>'
        : prev ? (prev.length ? `<p class="ibx-hint">${count}:</p>${stats}<ul class="ibx-l-prev">${prev.map((x) => `<li><b>${x.extId && !/^h[0-9a-z]+$/.test(x.extId) ? `<code>${esc(x.extId)}</code> ` : ''}${esc(x.title)}</b><small>${esc([x.status, x.project, x.due ? ibxDay(x.due) : ''].filter(Boolean).join(' · '))}</small></li>`).join('')}</ul>`
        : `<p class="ibx-hint bad">ลองแล้วไม่ได้งานเลย${L.rawTotal ? ` (ได้มา ${L.rawTotal} งานแต่ถูกกรองออกหมด)` : ''} อาจกรองแรงไป บอก AI ให้แก้ด้านล่าง</p>${stats}`)
        : r.type === 'dom' ? '<p class="ibx-hint"><span class="ibx-spin sm"></span> ส่วนเสริมกำลังลองสูตรบนหน้านั้น (เปิดหน้านั้นค้างไว้)</p>'
          : '<p class="ibx-hint">แบบ AI อ่าน ลองได้หลังกดใช้สูตรนี้ แล้วกดดึงงานบนหน้านั้น</p>'}
      <label class="ibx-l-note">ยังไม่ตรง? บอก AI<input id="ibxNoteIn" placeholder="เช่น เอาเฉพาะสถานะ Open ที่ assignee เป็นฉัน"></label>
      <div class="ibx-l-acts">${keeps}<button type="button" class="btn small" data-learn="retry">ให้ AI ลองใหม่</button><button type="button" class="btn small ghost" data-learn="cancel">ยกเลิก</button>${L.cost ? `<span class="ibx-hint">ใช้ไป $${L.cost.toFixed(3)}</span>` : ''}</div>`;
  }
  // a due date: Thai short form (4/12/69, Buddhist year), in another language that language's own ('Dec 4')
  const ibxDay = (s) => { if (!s) return ''; const [y, m, dd] = s.split('-').map(Number); if (window.I18N && I18N.lang !== 'th') return new Date(y, m - 1, dd).toLocaleDateString(I18N.loc, { month: 'short', day: 'numeric' }); return `${dd}/${m}/${y + 543 - 2500}`; };
  // a recipe's filter in words: = / มี / ≠ and dates (the calendar words in Thai)
  const DAY_WORD = { today: 'วันนี้', week_start: 'ต้นสัปดาห์นี้', week_end: 'สิ้นสัปดาห์นี้', month_start: 'ต้นเดือนนี้', month_end: 'สิ้นเดือนนี้' };
  const dayWord = (v) => { const m = /^today([+-]\d+)$/i.exec(v); return m ? (m[1] === '-1' ? 'เมื่อวาน' : m[1] === '+1' ? 'พรุ่งนี้' : `วันนี้${m[1].replace('-', '−')} วัน`) : DAY_WORD[String(v).toLowerCase()] || v; };
  const condText = (c) => c.path + ('is' in c ? ` = ${c.is}` : 'has' in c ? ` มี ${c.has}` : 'not' in c ? ` ≠ ${c.not}`
    : c.before && c.after ? ` ${dayWord(c.after)} – ${dayWord(c.before)}` : c.before ? ` ≤ ${dayWord(c.before)}` : c.after ? ` ≥ ${dayWord(c.after)}` : '');
  function renderInboxFoot() {
    const n = ibx.sel.size;
    $('#ibxMake').textContent = n ? `สร้างเป็นงาน (${n})` : 'สร้างเป็นงาน';
    $('#ibxMake').disabled = $('#ibxHide').disabled = !n;
    // the "select all" box mirrors the list: ticked when every selectable row is, a dash when only some are
    const all = $('#ibxAll'), boxes = $$('#ibxList [data-ibx]:not(:disabled)'), on = boxes.filter((c) => c.checked).length;
    if (all) { all.checked = !!boxes.length && on === boxes.length; all.indeterminate = on > 0 && on < boxes.length; all.disabled = !boxes.length; }
  }
  /* ---- systems: the switch in the header (this system, the others with their new tasks) and the floating card that asks
     which system a new group of tasks goes to (remembered per site + project name, or per site when there is no name) ---- */
  const ibxAsk = { at: 0, min: false, remember: true };
  const sysBadge = (p, cls = '') => `<i class="sys-mono${cls ? ` ${cls}` : ''}" style="--h:${sysHue(p)}">${esc(sysMono(p))}</i>`;
  function renderSys() {
    const here = sysList().find((p) => p.id === state.config.activeProject) || { id: '', name: '-' };
    const others = sysList().filter((p) => p.id !== here.id).map((p) => [p, sysNew(p.id)]).filter(([, n]) => n);
    const elsewhere = others.reduce((s, [, n]) => s + n, 0), waiting = homeGroups().reduce((s, g) => s + g.items.length, 0);
    const b = $('#ibxSys');
    b.innerHTML = `${sysBadge(here)}<span>${esc(here.name)}</span>${elsewhere ? `<em title="งานใหม่ในระบบอื่น">+${elsewhere}</em>` : ''}<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="m7 10 5 5 5-5"/></svg>`;
    const pop = $('#ibxSysPop');
    if (pop.hidden) return;
    pop.innerHTML = `<small class="sp-h">ระบบ · งานใหม่ที่รอ</small>${sysList().map((p) => `<button type="button" class="sp-row${p.id === here.id ? ' on' : ''}" data-sys-go="${esc(p.id)}">${sysBadge(p)}<span><b>${esc(p.name)}</b><small>${p.id === here.id ? 'เปิดอยู่' : 'กดเพื่อสลับไประบบนี้'}</small></span><em class="${sysNew(p.id) ? '' : 'zero'}">${sysNew(p.id)}</em></button>`).join('')}
      ${waiting ? `<button type="button" class="sp-row ask" data-sys-ask><i class="sys-mono q">?</i><span><b>ยังไม่ได้เลือกระบบ</b><small>กดเพื่อเลือก</small></span><em>${waiting}</em></button>` : ''}
      <small class="sp-f">งานจากเว็บงานแยกตามชื่อโปรเจกต์ ตั้งการจับคู่ได้ที่ตั้งค่า</small>`;
  }
  function renderAsk() {
    const box = $('#ibxAsk'), groups = homeGroups();
    if (!groups.length) { box.hidden = true; box.innerHTML = ''; return; }
    box.hidden = false;
    const total = groups.reduce((s, g) => s + g.items.length, 0);
    box.classList.toggle('min', ibxAsk.min);
    if (ibxAsk.min) { box.innerHTML = `<button type="button" class="ask-pill" data-ask="open"><i class="sys-mono q">?</i>${total} งานรอเลือกระบบ</button>`; return; }
    if (ibxAsk.at >= groups.length) ibxAsk.at = 0;
    const g = groups[ibxAsk.at], src = (state.inbox.sources || []).find((s) => s.id === g.source);
    const srcName = g.source === 'clip' ? 'คลิกขวาจากเว็บ' : (src && src.name) || g.source;
    const titles = g.items.slice(0, 3).map((x) => `<li>${esc(x.title)}</li>`).join('') + (g.items.length > 3 ? `<li class="more">และอีก ${g.items.length - 3} งาน</li>` : '');
    const here = state.config.activeProject;
    box.innerHTML = `<header><i class="sys-mono q">?</i><div><b>งานใหม่ ไปไว้ระบบไหน?</b><small>${groups.length > 1 ? `กลุ่ม ${ibxAsk.at + 1} จาก ${groups.length} · ` : ''}รวม ${total} งาน</small></div>
        ${groups.length > 1 ? `<button type="button" class="ask-nav" data-ask="prev" aria-label="กลุ่มก่อนหน้า">‹</button><button type="button" class="ask-nav" data-ask="next" aria-label="กลุ่มถัดไป">›</button>` : ''}
        <button type="button" class="ask-nav" data-ask="min" aria-label="ย่อไว้ก่อน" title="ย่อไว้ก่อน">–</button></header>
      <div class="ask-src"><b>${esc(srcName)}</b><span>${g.project ? `โปรเจกต์ <q>${esc(g.project)}</q>` : 'ไม่มีชื่อโปรเจกต์'}</span><em>${g.items.length} งาน</em></div>
      <ul class="ask-titles">${titles}</ul>
      <div class="ask-sys">${sysList().map((p) => `<button type="button" data-ask-sys="${esc(p.id)}" class="${p.id === here ? 'here' : ''}">${sysBadge(p)}<span>${esc(p.name)}</span>${p.id === here ? '<small>เปิดอยู่</small>' : ''}</button>`).join('')}</div>
      <footer><label class="ask-rem"><input type="checkbox" data-ask="rem"${ibxAsk.remember ? ' checked' : ''}><span>${g.project ? `จำไว้ งานโปรเจกต์นี้ไประบบที่เลือกเอง` : g.source === 'clip' ? 'เฉพาะกลุ่มนี้' : `จำไว้ งานจาก ${esc(srcName)} ที่ไม่มีชื่อโปรเจกต์ไปที่นี่เอง`}</span></label>
        <button type="button" class="ask-skip" data-ask-sys="-">ไม่เอากลุ่มนี้</button></footer>`;
  }
  function askClick(e) {
    const t = e.target, groups = homeGroups(), g = groups[ibxAsk.at];
    const a = t.closest('[data-ask]'), pick = t.closest('[data-ask-sys]');
    if (a && a.dataset.ask === 'rem') { ibxAsk.remember = a.checked; return; }
    if (a) {
      const v = a.dataset.ask;
      if (v === 'min') ibxAsk.min = true; else if (v === 'open') ibxAsk.min = false;
      else if (v === 'next') ibxAsk.at = (ibxAsk.at + 1) % groups.length; else if (v === 'prev') ibxAsk.at = (ibxAsk.at - 1 + groups.length) % groups.length;
      return renderAsk();
    }
    if (!pick || !g) return;
    // the waiting ones move; remember = also the rule for this site + project (or the site) from now on (tasks that already
    // have a system stay where they are; the setup's mapping is the one that moves a whole group)
    const remember = ibxAsk.remember && g.source !== 'clip';
    send({ t: 'inbox-home', source: g.source, project: g.project, sys: pick.dataset.askSys, remember, keys: g.items.map((x) => x.key) });
    $('#ibxAsk').classList.add('go');
  }
  // this system has nothing new from the work sites but another one has: say so on the board, with a way there
  function elsewhereHTML() {
    if (inboxItems().some(inboxNew)) return '';
    const others = sysList().filter((p) => p.id !== state.config.activeProject).map((p) => [p, sysNew(p.id)]).filter(([, n]) => n);
    if (!others.length) return '';
    const here = sysList().find((p) => p.id === state.config.activeProject) || { id: '', name: '' };
    return `<div class="ibx-else">${sysBadge(here)}<div><b>ระบบ ${esc(here.name)} ยังไม่มีงานใหม่จากเว็บงาน</b><small>งานที่ดึงมาแยกไปตามชื่อโปรเจกต์ (ตั้งได้ที่ตั้งค่า แล้วเลือกแยกงานเข้าระบบ)</small></div>
      <span class="spacer"></span>${others.map(([p, n]) => `<button type="button" class="ibx-else-go" data-sys-go="${esc(p.id)}">${sysBadge(p)}สลับไป ${esc(p.name)}<b>${n}</b></button>`).join('')}</div>`;
  }
  function sysPopClick(e) {
    const go = e.target.closest('[data-sys-go]'), ask = e.target.closest('[data-sys-ask]');
    $('#ibxSysPop').hidden = true;
    if (ask) { ibxAsk.min = false; return renderAsk(); }
    if (!go || go.dataset.sysGo === state.config.activeProject) return;
    // the same as taking the lift to that floor: the office, the board and this inbox follow
    send({ t: 'switch-project', projectId: go.dataset.sysGo });
    toast(`สลับไประบบ ${sysName(go.dataset.sysGo)}…`);
  }
  /* ---- the pull, animated: a tray that sheets of work drop into while the sites are read (waiting = the sheets hover
     until the extension answers), the sites with their state, then what came in. Done / error stay 8 s or until closed.
     The card is rebuilt only when its content changes, so the animation runs on instead of restarting. ---- */
  const PFX_TRAY = '<svg class="pfx-art" viewBox="0 0 160 120" aria-hidden="true">'
    + '<g class="pfx-sheets"><g class="pfx-sh"><rect x="52" y="10" width="56" height="40" rx="6"/><path d="M62 24h30M62 32h22"/><circle cx="98" cy="20" r="3"/></g>'
    + '<g class="pfx-sh"><rect x="52" y="10" width="56" height="40" rx="6"/><path d="M62 24h26M62 32h30"/><circle cx="98" cy="20" r="3"/></g>'
    + '<g class="pfx-sh"><rect x="52" y="10" width="56" height="40" rx="6"/><path d="M62 24h34M62 32h18"/><circle cx="98" cy="20" r="3"/></g></g>'
    + '<path class="pfx-tray" d="M28 74h28l8 12h32l8-12h28v26a8 8 0 0 1-8 8H36a8 8 0 0 1-8-8z"/>'
    + '<path class="pfx-tray-back" d="M40 74l10-22h60l10 22"/></svg>';
  function pullFx(d, P) {
    let fx = $('#ibxPullFx', d);
    if (!fx) { fx = document.createElement('div'); fx.id = 'ibxPullFx'; fx.className = 'pfx'; fx.hidden = true; d.appendChild(fx);
      fx.addEventListener('click', (e) => { if (e.target.closest('[data-pfx-x]')) { ibx.fxSeen = (state.inbox.pull || {}).at || Date.now(); fx.hidden = true; fx.dataset.k = ''; boardSoon(120); } }); }
    const live = P && (P.state === 'waiting' || P.state === 'running');
    const ended = P && (P.state === 'done' || P.state === 'error') && P.at > (ibx.fxSeen || 0) && Date.now() - P.at < 8000 && ibx.fxFrom && ibx.fxFrom <= P.at;
    if (live && !ibx.fxFrom) ibx.fxFrom = Date.now() - 1;
    if (!live && !ended) { if (!fx.hidden) { fx.hidden = true; fx.dataset.k = ''; } if (!live) ibx.fxFrom = 0; return; }
    const srcs = (state.inbox.sources || []).filter((x) => x.params.every((p) => p.value));
    const want = P.sources && P.sources.length ? srcs.filter((x) => P.sources.includes(x.id)) : srcs;
    const res = new Map((P.results || []).map((r) => [r.source, r]));
    const mark = (x) => { const hue = [...x.id].reduce((h, c) => (h * 31 + c.charCodeAt(0)) % 360, 7), mono = (x.name.replace(/^\(.*?\)\s*/, '').match(/[A-Za-z0-9ก-๙]/g) || ['?']).slice(0, 2).join('').toUpperCase(); return `<span class="ibx-mono" style="--h:${hue}">${esc(mono)}</span>`; };
    const rows = want.map((x) => {
      const r = res.get(x.id);
      const st = live ? (P.state === 'waiting' ? '<span class="pfx-st">รอคิว</span>' : '<span class="pfx-st run"><i></i>กำลังดึง</span>')
        : !r ? '<span class="pfx-st">ไม่ได้ดึง</span>'
        : r.error ? `<span class="pfx-st bad">${esc(r.error.slice(0, 40))}</span>`
        : r.fresh ? `<span class="pfx-st ok">${ic('check')}ใหม่ ${r.fresh}${r.back ? `, กลับมาแก้ ${r.back}` : ''}</span>` : `<span class="pfx-st ok">${ic('check')}ไม่มีงานใหม่</span>`;
      return `<li>${mark(x)}<b>${esc(x.name)}</b>${st}</li>`;
    }).join('');
    const fresh = (P.results || []).reduce((n, r) => n + (r.fresh || 0), 0);
    const phase = live ? (P.state === 'waiting' ? 'wait' : 'run') : P.state === 'error' ? 'err' : 'done';
    const title = phase === 'wait' ? 'รอส่วนเสริม Chrome' : phase === 'run' ? `กำลังดึงงานจาก ${want.length} เว็บ` : phase === 'err' ? 'ดึงงานไม่สำเร็จ' : fresh ? `ได้งานใหม่ ${fresh} งาน` : 'ไม่มีงานใหม่';
    const sub = phase === 'wait' ? 'เปิด Chrome ไว้ ส่วนเสริมจะเริ่มดึงในไม่กี่วินาที' : phase === 'run' ? 'อ่านรายการงานจากหน้าเว็บที่คุณ login ไว้' : phase === 'err' ? esc(P.error || '') : fresh ? 'การ์ดใหม่มีจุดทองอยู่บนบอร์ด' : 'ทุกงานในเว็บอยู่ในกล่องแล้ว';
    const k = `${phase}|${P.id}|${rows.length}|${fresh}`;
    if (fx.dataset.k === k && !fx.hidden) return;
    fx.dataset.k = k;
    fx.innerHTML = `<div class="pfx-card ${phase}" role="status" aria-live="polite">
      <div class="pfx-scene">${PFX_TRAY}${phase === 'done' && fresh ? `<span class="pfx-n">+${fresh}</span>` : ''}</div>
      <h3>${title}</h3><p>${sub}</p>
      ${rows ? `<ul class="pfx-sites">${rows}</ul>` : ''}
      ${live ? '<div class="pfx-bar" aria-hidden="true"><i></i></div>' : `<button type="button" class="btn ${phase === 'done' ? 'primary' : ''}" data-pfx-x>${phase === 'done' ? 'ดูบนบอร์ด' : 'ปิด'}</button>`}
    </div>`;
    fx.hidden = false;
    if (!live) setTimeout(() => { if (d.open) renderInbox(); }, 8100);
  }
  function renderInbox() {
    inboxBadge();
    const d = $('#inboxDialog');
    if (!d || !d.open || !state.inbox) return;
    renderSys();
    renderAsk();
    const local = !state.client || state.client.local;
    const srcs = state.inbox.sources || [];
    // "ดึงงานทุกเว็บ": the extension in your Chrome does it (the server says so if it isn't listening right now)
    const ext = state.inbox.ext || {}, P = state.inbox.pull, busyPull = P && (P.state === 'waiting' || P.state === 'running');
    const pb = $('#ibxPull');
    // (the phone too: it asks the computer's Chrome to pull; the computer has to be on with Chrome open)
    const direct = Object.values(state.inbox.direct || {}).filter((a) => a.ok);   // sites pulled without Chrome (a good token)
    pb.hidden = !((ext.seen && Date.now() - ext.seen < 3 * 86400000) || direct.length);
    pb.disabled = !!busyPull;
    pb.classList.toggle('busy', !!busyPull);
    pb.textContent = !busyPull ? 'ดึงงาน' : P.state === 'waiting' ? 'รอส่วนเสริม…' : 'กำลังดึง…';
    pullFx(d, P);
    // under the title: when the last pull was (any site), and what the AI did with it
    const lastSync = Math.max(0, ...Object.values(state.inbox.syncs || {}).map((y) => (y && y.at) || 0)), al = state.inbox.autoLast;
    const dEnd = direct.length ? Math.min(...direct.map((a) => a.exp || Infinity)) : 0;
    $('#ibxSync').textContent = (lastSync ? `ดึงล่าสุด ${ibxAgo(lastSync)}${al && al.at && al.at >= lastSync - 120000 && al.placed ? ` · AI จัดลงบอร์ด ${al.placed}` : ''}` : 'ยังไม่เคยดึงงาน')
      + (direct.length ? ` · ดึงได้ไม่ต้องเปิด Chrome${dEnd !== Infinity ? ` ถึง ${ibxUntil(dEnd)}` : ''}` : '');
    $('#ibxSync').title = direct.length ? 'Deskside Office เก็บ token ของเว็บงานไว้ในเครื่องนี้ (data/inbox-auth.json) จึงเรียก API ได้เอง พอ token หมด รอบถัดไปจะดึงผ่าน Chrome หนึ่งครั้งแล้วได้ token ใหม่' : '';
    const nNew = inboxItems().filter(inboxNew).length;
    d.classList.toggle('tri', tri.on);
    $('#ibxTri').hidden = !tri.on;
    if (tri.on) renderTri();
    const pl = (state.inbox && state.inbox.plan) || {}, nPlan = nNew;
    // the view switcher: the sliding pill sits under the view you are in; the counts ride along as badges
    const view = plan.on ? 'plan' : tri.on ? 'tri' : 'list', vs = $('#ibxViews');
    vs.style.setProperty('--i', { plan: 0, tri: 1, list: 2 }[view]);
    vs.dataset.view = view;
    for (const b of vs.querySelectorAll('[data-view]')) { const on = b.dataset.view === view; b.classList.toggle('on', on); b.setAttribute('aria-selected', on ? 'true' : 'false'); }
    const badge = (id, n) => { const el = $(`#${id} b`); el.textContent = n ? String(n) : ''; el.hidden = !n; };
    badge('ibxVList', inboxItems().filter((x) => !x.gone).length);
    badge('ibxTriage', nNew);
    badge('ibxPlanBtn', pl.busy ? 0 : nPlan);
    $('#ibxPlanBtn').classList.toggle('busy', !!pl.busy);
    $('#ibxPlanBtn span').textContent = pl.busy ? 'AI กำลังแบ่งงาน…' : 'บอร์ด';
    d.classList.toggle('plan', plan.on);
    d.classList.toggle('list', view === 'list');
    if (!plan.on) bdFlyEnd();
    $('#ibxPlanBox').hidden = !plan.on;
    if (plan.on) renderBoard();
    // the extension, in one word: connected or not (live from the server, no explanation)
    const live = !!ext.live, cb = $('#ibxConn');
    cb.classList.toggle('on', live);
    cb.hidden = false;
    cb.classList.toggle('old', !!ext.old);
    cb.querySelector('span').textContent = ext.old ? 'ส่วนเสริมรุ่นเก่า กด Reload' : live ? 'ส่วนเสริมเชื่อมต่อแล้ว' : 'ส่วนเสริมไม่ได้เชื่อมต่อ';
    cb.title = ext.old ? `Chrome ยังใช้ส่วนเสริมรุ่น ${ext.ver || 'เก่า'} (ในโฟลเดอร์เป็น ${ext.want}) เปิด chrome://extensions แล้วกด Reload ที่ Deskside Office` : live ? 'ส่วนเสริม Deskside Office ใน Chrome เชื่อมอยู่' : local ? `กดเพื่อคัดลอกที่อยู่โฟลเดอร์ส่วนเสริม ${ext.dir || ''}` : 'เปิด Chrome บนคอมที่ติดตั้งส่วนเสริมไว้ แล้วดึงงานจากมือถือได้';
    pb.title = 'ให้ส่วนเสริมใน Chrome เปิดเว็บงานทุกเว็บที่ตั้งไว้ (ย่อหน้าต่างไว้) แล้วดึงงานเข้ามา ต้อง login เว็บนั้นใน Chrome ไว้';
    // set up: your values per source + the bookmark to drag onto the bar (from this computer only: it carries the key)
    renderLearn();
    // a site still missing your value (user id…) opens the drawer by itself, until you close it
    const needs = srcs.some((s) => s.params.some((p) => !p.value));
    const drawer = ibx.setup || (needs && !ibx.drawerShut && view === 'list');   // (it opens by itself only on the list, the board is home)
    d.classList.toggle('drawer', drawer);
    $('#ibxSetup').classList.toggle('on', drawer);
    // don't redraw under your typing (a focused button, e.g. "ลบเว็บนี้" after its confirm, must not stop the redraw)
    // ...but a site added or removed always redraws (the ask dialog hands focus back to the box you were in)
    const typing = document.activeElement && $('#ibxSetupBox').contains(document.activeElement) && document.activeElement.matches('input:not([type=checkbox]), textarea');
    const sig = srcs.map((s) => s.id).join('|');
    if (drawer && (!typing || sig !== ibx.siteSig)) {
      ibx.siteSig = sig;
      // settings drawer v2 (9 Dec 2026, user: "ดูยากมาก แถวยาว อยากให้มีเด่นๆ"): each site first, its wish as the one thing
      // that stands out (with what the recipe keeps now, and the AI rewriting it in place), then short label / value rows;
      // what is set once and rarely touched folds away
      const at = (t) => new Date(t).toLocaleString('th-TH', { dateStyle: 'short', timeStyle: 'short' });
      const sites = srcs.map((s) => {
        const ready = s.params.every((p) => p.value);
        const sync = (state.inbox.syncs || {})[s.id];
        const dir = (state.inbox.direct || {})[s.id];
        const bm = s.learned ? `ดึงงาน ${s.name}` : 'ดึงงานเข้า Deskside Office';
        const hue = [...s.id].reduce((h, c) => (h * 31 + c.charCodeAt(0)) % 360, 7);
        const mono = (s.name.replace(/^\(.*?\)\s*/, '').match(/[A-Za-z0-9ก-๙]/g) || ['?']).slice(0, 2).join('').toUpperCase();
        const how = s.type === 'ai' ? 'AI อ่านทุกครั้ง' : s.ai ? 'สูตร และ AI อ่านทุกครั้ง' : s.type === 'dom' ? 'อ่านจากหน้าเว็บ' : 'อ่านผ่าน API';
        const via = dir ? (dir.ok ? `ไม่ต้องเปิด Chrome${dir.exp ? ` ถึง ${ibxUntil(dir.exp)}` : ''}` : 'login หมดแล้ว ครั้งหน้าดึงผ่าน Chrome') : '';
        const fixes = s.card && ((s.card.fixes && s.card.fixes.length) || s.card.pages) ? `<p>จัดข้อมูล: ${esc([...(s.card.fixes || []), s.card.pages ? `หลายหน้า ${s.card.pages}` : ''].filter(Boolean).join(', '))}</p>` : '';
        const linkVal = s.rowLink && !s.link ? 'อ่านจากแต่ละแถว' : s.link ? s.link.replace(/^https?:\/\//, '') : 'ยังไม่ได้ตั้ง';
        const canBm = ready && !s.ai && !(s.card && (s.card.method === 'POST' || s.card.pages || s.card.fixes.some((f) => / ตามป้าย | จากกล่อง /.test(f))));
        return `<section class="st-site" style="--h:${hue}">
          <header class="st-head"><span class="ibx-mono">${esc(mono)}</span><div><b>${esc(s.name)}</b><small>${esc([how, via].filter(Boolean).join(', '))}</small></div>
            <small class="st-last">${sync ? `<span>ดึงล่าสุด ${at(sync.at)}</span> <span>เว็บส่งมา ${sync.count} งาน</span>` : 'ยังไม่เคยดึง'}</small></header>
          ${s.learned ? ibxWishHTML(s) : ''}
          <div class="st-rows">
            ${s.params.length ? `<form class="st-params" data-src="${esc(s.id)}">${s.params.map((p, k) => `<label class="st-row"><span>${esc(p.label)}${p.value ? '' : '<small class="bad">ยังไม่ได้ใส่ ใส่แล้วจะดึงงานได้</small>'}</span>
              <span class="st-ctl"><input data-param="${esc(p.key)}" value="${esc(p.value)}" placeholder="${esc(p.hint)}" title="${esc(p.hint)}"${p.num ? ' inputmode="numeric"' : ''} autocomplete="off">${k === s.params.length - 1 ? '<button class="btn small" type="submit">บันทึก</button>' : ''}</span></label>`).join('')}</form>` : ''}
            ${s.type !== 'ai' ? (s.rowLink && !s.link ? `<div class="st-row"><span>ลิงก์ของงาน<small>ใช้ลงชั่วโมงใน Log work</small></span><span class="st-val">${esc(linkVal)}</span></div>`
              : `<details class="st-row st-link"><summary><span>ลิงก์ของงาน<small>ใช้ลงชั่วโมงใน Log work</small></span><span class="st-val">${esc(linkVal)}</span></summary>${ibxLinkHTML(s, sync)}</details>`) : ''}
            ${s.type !== 'ai' ? `<label class="st-row"><span>ให้ AI อ่านหน้าทุกครั้ง<small>สำหรับหน้าที่สูตรอ่านผิด ราว $0.01–0.02 ต่อครั้งที่หน้าเปลี่ยน</small></span><input type="checkbox" class="switch" data-ibx-ai="${esc(s.id)}"${s.ai ? ' checked' : ''}></label>` : ''}
          </div>
          <details class="st-more"><summary>ตั้งค่าเพิ่มเติม</summary><div class="st-more-body">
            ${s.page ? `<p>หน้างาน: <a href="${esc(s.page)}" target="_blank" rel="noopener">${esc(s.page.replace(/^https?:\/\//, '').slice(0, 90))}</a></p>` : ''}${fixes}
            ${canBm ? `<p>ใช้ปุ่ม bookmark แทนส่วนเสริม: ลาก <a class="ibx-bm" href="${esc(inboxBookmark(s))}">${esc(bm)}</a> ไปวางบนแถบ bookmark ของ Chrome แล้วกดบนหน้า ${esc(s.name)} (อ่านอย่างเดียว)</p>` : ''}
            <button class="btn small ghost danger" type="button" data-ibx-rm="${esc(s.id)}" data-name="${esc(s.name)}">ลบเว็บนี้</button></div></details>
        </section>`;
      }).join('');
      // every site: the morning pull and the login kept for pulling without Chrome
      const au = state.inbox.auto || { on: true, time: '08:30' };
      const todayK = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Bangkok' });
      const auSt = !au.on ? 'ปิดอยู่' : au.missed === todayK ? 'วันนี้ไม่ได้ดึง: ไม่เห็น Chrome ที่มีส่วนเสริมภายใน 3 ชม. หลังเวลาที่ตั้ง'
        : au.lastDay === todayK && au.ranAt ? `วันนี้ดึงแล้วตอน ${new Date(au.ranAt).toLocaleTimeString('th-TH', { hour: '2-digit', minute: '2-digit' })} ครั้งต่อไปพรุ่งนี้ ${au.time}`
          : `ครั้งต่อไป${au.lastDay === todayK ? 'พรุ่งนี้' : 'วันนี้'} ${au.time}`;
      const keep = state.inbox.authKeep ?? 0, held = Object.values(state.inbox.direct || {});
      const KEEP = [[0, 'จนกว่า login จะหมดอายุ'], [1, '1 ชั่วโมง'], [4, '4 ชั่วโมง'], [8, '8 ชั่วโมง'], [24, '1 วัน'], [168, '7 วัน'], [-1, 'ไม่เก็บ']];
      if (!KEEP.some(([v]) => v === keep)) KEEP.splice(-1, 0, [keep, `${keep} ชั่วโมง`]);
      const allCard = `<section class="st-group"><h4>ทุกเว็บ</h4><div class="st-rows">
        <div class="st-row"><span>ดึงงานอัตโนมัติทุกวัน<small>${esc(auSt)}${au.launchDay === todayK && au.launchNote ? `, ${esc(au.launchNote)} ${new Date(au.launchedAt).toLocaleTimeString('th-TH', { hour: '2-digit', minute: '2-digit' })}` : ''}</small></span>
          <span class="st-ctl"><input type="time" id="ibxAutoTime" value="${esc(au.time)}" aria-label="เวลาดึงงาน"${au.on ? '' : ' disabled'}><input type="checkbox" class="switch" id="ibxAutoOn" aria-label="ดึงงานอัตโนมัติ"${au.on ? ' checked' : ''}></span></div>
        <label class="st-row"><span>เปิด Chrome ให้เองถ้ายังไม่เปิด<small>เบื้องหลัง ไม่มีหน้าต่าง</small></span><input type="checkbox" class="switch" id="ibxAutoChrome"${au.openChrome !== false ? ' checked' : ''}${au.on ? '' : ' disabled'}></label>
        ${local ? `<label class="st-row"><span>เก็บ login ไว้ดึงโดยไม่เปิด Chrome<small>${held.length ? held.map((a) => (a.ok ? `ตอนนี้ใช้ได้${a.exp ? ` ถึง ${ibxUntil(a.exp)}` : ''}` : 'หมดแล้ว')).join(', ') : 'ยังไม่มี: ดึงผ่าน Chrome หนึ่งครั้งจะได้มา'}</small></span><select id="ibxAuthKeep">${KEEP.map(([v, t]) => `<option value="${v}"${v === keep ? ' selected' : ''}>${t}</option>`).join('')}</select></label>` : ''}
        </div>
        <details class="st-more"><summary>ทำงานยังไง</summary><div class="st-more-body"><p>ดึงอัตโนมัติ = ดึงทุกเว็บเหมือนกดปุ่มดึงงาน ไม่ใช้ AI (ยกเว้นเว็บที่เปิดให้ AI อ่านทุกครั้ง) คอมต้องเปิดอยู่ ถ้าไม่เห็นส่วนเสริมจะเปิด Chrome แล้วรอได้ถึง 3 ชม. มีงานใหม่จะแจ้งเตือนบนมือถือ</p>
          <p>login ที่เก็บ = token ของเว็บงานที่ส่วนเสริมส่งมาไว้ในเครื่องนี้ (data/inbox-auth.json) ให้แอปเรียก API เองได้ ครบเวลาหรือหมดอายุจะถูกลบ แล้วรอบถัดไปดึงผ่าน Chrome</p></div></details></section>`;
      // which system each site's tasks go to: one row per project name the site sent (and the ones mapped before), and the
      // rule for the site's tasks that have no project name
      const PM = state.inbox.projMap || {}, SH = state.inbox.siteHome || {};
      const sysOpts = (cur, extra) => extra.map(([v, t]) => `<option value="${esc(v)}"${v === cur ? ' selected' : ''}>${t}</option>`).join('') + sysList().map((p) => `<option value="${esc(p.id)}"${p.id === cur ? ' selected' : ''}>${esc(p.name)}</option>`).join('');
      const homeCard = !local ? '' : `<section class="st-group st-homes"><h4>แยกงานเข้าระบบ</h4><p>โปรเจกต์บนเว็บงานแต่ละชื่อ ให้งานไปอยู่ระบบไหน</p>
        ${srcs.map((s) => {
          const names = new Map();
          for (const x of inboxAll()) { if (x.source !== s.id || x.gone) continue; const n = String(x.project || '').trim(); if (n) names.set(n.toLowerCase(), [n, (names.get(n.toLowerCase()) || [n, 0])[1] + 1]); }
          for (const k of Object.keys(PM)) if (k.startsWith(`${s.id}|`) && !names.has(k.slice(s.id.length + 1))) names.set(k.slice(s.id.length + 1), [k.slice(s.id.length + 1), 0]);
          const rows = [...names.entries()].sort((a, b) => b[1][1] - a[1][1]).map(([low, [name, n]]) => {
            const cur = PM[`${s.id}|${low}`] ?? '';
            return `<label class="hm-row"><span><b>${esc(name)}</b><small>${n ? `${n} งาน` : 'ยังไม่มีงานตอนนี้'}</small></span><select data-hm-src="${esc(s.id)}" data-hm-name="${esc(name)}" class="${cur === '' ? 'ask' : cur === '-' ? 'none' : ''}">${sysOpts(cur, [['', 'ถามก่อน'], ['-', 'ไม่เอา']])}</select></label>`;
          }).join('');
          const site = SH[s.id] || 'ask';
          return `<div class="hm-site">${srcs.length > 1 ? `<div class="hm-sh">${esc(s.name)}</div>` : ''}${rows}
            <label class="hm-row"><span><b>งานที่ไม่มีชื่อโปรเจกต์</b><small>ของเว็บนี้</small></span><select data-hm-site="${esc(s.id)}">${sysOpts(site, [['ask', 'ถามก่อนทุกครั้ง'], ['active', 'ระบบที่เปิดอยู่ตอนนั้น']])}</select></label></div>`;
        }).join('')}</section>`;
      // a site that isn't taught yet: the AI works out where its tasks are, once (from the extension on that site)
      const learn = `<details class="st-add"><summary><b>สอนเว็บใหม่ให้ AI</b><small>เว็บงานอื่นที่อยากดึงงานเข้ากล่องนี้</small></summary><div class="st-add-body">
        <label class="st-field">อยากได้งานแบบไหน<input id="ibxWant" value="${esc(state.inbox.want || '')}" autocomplete="off"></label>
        <ol class="st-steps"><li>เปิดหน้ารายการงานของเว็บนั้นใน Chrome (login ไว้แล้ว)</li><li>กดไอคอน Deskside Office บนแถบ Chrome แล้วกด "สอน Deskside Office ให้รู้จักเว็บนี้"</li><li>AI อ่านหน้านั้นครั้งเดียว ร่างวิธีดึงงานมาให้ตรวจที่นี่ ใช้แล้วครั้งต่อไปดึงโดยไม่ใช้ AI</li></ol>
        <label class="st-row st-inline"><span>รอหน้าโหลดอย่างน้อย<small>เว็บที่ตารางขึ้นช้าให้ตั้งมากขึ้น ถ้ายังโหลดอยู่จะรอต่อเองอีกสูงสุด 20 วินาที</small></span><span class="st-ctl"><input id="ibxWait" type="number" min="0" max="60" step="1" inputmode="numeric" value="${esc(String(state.inbox.learnWait ?? 3))}"> วินาที</span></label>
        <p class="st-fine">ตอนสอน ตัวอย่างข้อมูลบางส่วนจากหน้านั้นถูกส่งให้ Claude อ่านหนึ่งครั้ง (ไม่รวมรหัส login) ไม่มีการแก้หรือส่งอะไรกลับไปที่เว็บนั้น</p>
        <p class="st-fine">ไม่มีส่วนเสริม: ลาก <a class="ibx-bm learn" href="${esc(inboxLearnBookmark())}">สอน Deskside Office</a> ไปวางบนแถบ bookmark แล้วกดบนหน้ารายการงานของเว็บนั้น</p></div></details>`;
      $('#ibxSetupBox').innerHTML = !local ? allCard + '<p class="ibx-hint">ตั้งค่าเว็บและปุ่มดึงงานได้จากคอมเท่านั้น</p>' : sites + allCard + homeCard + learn;
    }
    // one card per site: a monogram in the site's own colour, when it was last pulled, the last pull's error, and refresh just that one
    const canPull = !pb.hidden;
    const lastErr = (id) => { const r = P && P.state === 'done' && (P.results || []).find((x) => x.source === id); return r && r.error ? r.error : ''; };
    // the numbers are what is in this box now (removed ones gone, made ones counted apart), not what the site sent last time
    const all = inboxItems().filter((x) => !x.hidden);
    const ibxState = (x) => (inboxTicket(x) ? 'made' : x.dup ? 'dup' : x.gone ? 'gone' : 'new');
    const cards = srcs.map((s) => {
      const sy = (state.inbox.syncs || {})[s.id];
      const ready = s.params.every((p) => p.value);
      const busy = busyPull && (!P.sources || !P.sources.length || P.sources.includes(s.id));
      const err = lastErr(s.id);
      const hue = [...s.id].reduce((h, c) => (h * 31 + c.charCodeAt(0)) % 360, 7);
      const mono = (s.name.replace(/^\(.*?\)\s*/, '').match(/[A-Za-z0-9ก-๙]/g) || ['?']).slice(0, 2).join('').toUpperCase();
      const mine = all.filter((x) => x.source === s.id), nNew = mine.filter(inboxNew).length;
      const sub = !ready ? 'ใส่ค่าในตั้งค่าก่อน' : busy ? (P.state === 'waiting' ? 'รอส่วนเสริม…' : 'กำลังดึง…') : err ? err : sy ? `${ibxAgo(sy.at)} · ในกล่อง ${mine.length}${nNew ? ` · ใหม่ ${nNew}` : ''}` : 'ยังไม่เคยดึง';
      const st = !ready || err ? 'bad' : busy ? 'run' : sy && Date.now() - sy.at < 86400000 ? 'ok' : '';
      return `<div class="ibx-site${busy ? ' busy' : ''}${ibx.f.src === s.id ? ' on' : ''}" style="--h:${hue}" data-src-f="${esc(s.id)}" role="button" tabindex="0" title="${ibx.f.src === s.id ? 'กดอีกครั้งเพื่อดูทุกเว็บ' : `ดูเฉพาะงานจาก ${esc(s.name)}`}${err ? ` · ${esc(err)}` : ''}">
        <span class="ibx-mono">${esc(mono)}</span>
        <span class="ibx-site-t"><b>${esc(s.name)}</b><small class="${st}"><i></i>${esc(sub)}</small>${(state.inbox.direct || {})[s.id] ? `<small class="ibx-direct${state.inbox.direct[s.id].ok ? '' : ' off'}">${state.inbox.direct[s.id].ok ? `ไม่ต้องเปิด Chrome${state.inbox.direct[s.id].exp ? ` ถึง ${ibxUntil(state.inbox.direct[s.id].exp)}` : ''}` : 'token หมดแล้ว ครั้งหน้าดึงผ่าน Chrome'} <button type="button" class="bd-link" data-auth-clear>ลบ token</button></small>` : ''}</span>
        ${canPull && ready ? `<button type="button" class="ibx-refresh" data-pull="${esc(s.id)}" aria-label="ดึงงานจาก ${esc(s.name)}" title="ดึงงานจาก ${esc(s.name)} ตอนนี้"${busyPull ? ' disabled' : ''}>${IBX_REFRESH}</button>` : ''}
        <i class="ibx-bar"></i></div>`;
    });
    // (the morning pull's on/off and time live only in the settings drawer: the user wanted the list without it)
    $('#ibxSub').innerHTML = cards.join('') || '<p class="ibx-hint">ยังไม่มีเว็บ กดตั้งค่าเพื่อเพิ่ม</p>';
    const today = new Date().toLocaleDateString('en-CA');
    // the filter: one site (its card), a state, words; the chips count what the other two filters leave
    const f = ibx.f;
    if (f.src && !srcs.some((s) => s.id === f.src) && f.src !== 'clip') f.src = '';
    const words = f.q.trim().toLowerCase().split(/\s+/).filter(Boolean);
    const hit = (x) => !words.length || words.every((w) => [x.title, x.detail, x.project, x.extId, x.kind].join(' ').toLowerCase().includes(w));
    const base = all.filter((x) => (!f.src || x.source === f.src) && hit(x));
    const nOf = (st) => (st === 'all' ? base.length : base.filter((x) => ibxState(x) === st).length);
    const srcLbl = f.src === 'clip' ? 'คลิกขวาจากเว็บ' : (srcs.find((s) => s.id === f.src) || {}).name;
    $('#ibxChips').innerHTML = [['all', 'ทั้งหมด'], ['new', 'ใหม่'], ['made', 'สร้างแล้ว'], ['dup', 'ซ้ำในระบบ'], ['gone', 'หลุดจาก To-Do']]
      .filter(([st]) => st === 'all' || st === 'new' || nOf(st) || f.st === st)
      .map(([st, t]) => `<button type="button" class="ibx-fc${f.st === st ? ' on' : ''} s-${st}" data-f="${st}">${t}<b>${nOf(st)}</b></button>`).join('')
      + (f.src ? `<button type="button" class="ibx-fc src on" data-f="src" title="ดูทุกเว็บ">${esc(srcLbl || f.src)} ✕</button>` : '')
      + (f.src || words.length || f.st !== 'all' ? '<button type="button" class="ibx-fc clear" data-f="clear">ล้างตัวกรอง</button>' : '');
    const items = base.filter((x) => f.st === 'all' || ibxState(x) === f.st)
      .sort((a, b) => Number(!!(inboxTicket(a) || a.dup)) - Number(!!(inboxTicket(b) || b.dup)) || Number(a.gone) - Number(b.gone) || (a.due || '9').localeCompare(b.due || '9'));
    const nDup = items.filter((x) => x.dup && !x.gone).length;
    $('#ibxDupN').textContent = nDup && f.st === 'all' ? `ข้าม ${nDup} งานที่ซ้ำกับในระบบแล้ว` : '';
    for (const k of [...ibx.sel]) if (!items.some((x) => x.key === k && inboxNew(x))) ibx.sel.delete(k);
    const filtered = f.src || words.length || f.st !== 'all';
    $('#ibxList').innerHTML = !items.length && filtered ? '<li class="ibx-empty">ไม่มีงานที่ตรงตัวกรอง <button type="button" class="btn small" data-f-clear>ล้างตัวกรอง</button></li>' : items.length ? items.map((x) => {
      const tk = inboxTicket(x);
      const late = x.due && x.due < today;
      const tag = tk ? (tk.other ? `<span class="ibx-tag done">สร้างแล้ว #${tk.no} ในอีกโปรเจกต์</span>` : `<button type="button" class="ibx-tag done" data-ibx-ticket="${esc(tk.id)}">สร้างแล้ว #${tk.no} · ${esc(tk.assignee ? agentName(tk.assignee) : 'ยังไม่มีคนรับ')}</button>`)
        : x.dup ? `<button type="button" class="ibx-tag dup" data-ibx-ticket="${esc(x.dup.id)}" title="มีงานนี้ในระบบอยู่แล้ว (ลิงก์หรือชื่อเดียวกัน) จึงไม่สร้างซ้ำ กดเพื่อเปิดงานนั้น">ซ้ำกับในระบบแล้ว #${x.dup.no}</button>`
        : x.gone ? '<span class="ibx-tag gone">ไม่อยู่ใน To-Do แล้ว</span>' : '<span class="ibx-tag new">ใหม่</span>';
      const meta = [x.source === 'clip' ? 'คลิกขวาจาก' : '', x.project, x.kind, x.priorityText, x.due ? `<span class="${late ? 'late' : ''}">กำหนด ${ibxDay(x.due)}</span>` : ''].filter(Boolean).join(' · ').replace('คลิกขวาจาก · ', 'คลิกขวาจาก ');
      return `<li class="${tk || x.gone || x.dup ? 'off' : ''}"><label class="ibx-row">
        <input type="checkbox" data-ibx="${esc(x.key)}"${ibx.sel.has(x.key) ? ' checked' : ''}${inboxNew(x) ? '' : ' disabled'}>
        <span class="ibx-main"><b>${esc(x.title)}</b><small>${meta}</small>${x.detail ? `<span class="ibx-d">${esc(x.detail.slice(0, 220))}</span>` : ''}</span></label>
        <span class="ibx-side">${tag}${x.url ? `<a href="${esc(x.url)}" target="_blank" rel="noopener">${x.source === 'clip' ? 'เปิดหน้าเดิม' : `เปิดใน ${esc((srcs.find((s) => s.id === x.source) || {}).name || 'เว็บต้นทาง')}`} ↗</a>` : ''}</span></li>`;
    }).join('') : '<li class="ibx-empty">ยังไม่มีงาน เปิดหน้ารายการงานบนเว็บงานของบริษัท แล้วกดไอคอน Deskside Office บน Chrome (หรือปุ่มบนแถบ bookmark)</li>';
    renderInboxFoot();
  }
  /* a learned site's wish, the part of its settings that stands out: what you want from it (edited in place), what its recipe
     keeps now, and for a site read through its API "ให้ AI แก้สูตรตามข้อความนี้" (the server reads the API with the login it
     has, the AI writes the filter again, you compare old and new before keeping it) */
  const ibxKeepHTML = (list) => list.map((g) => `<span class="st-k${g.not ? ' not' : ''}"><i>${esc(g.not ? `ไม่เอา${g.label}` : g.label)}</i>${g.vals.map((v) => `<b>${esc(v)}</b>`).join('')}</span>`).join('');
  function ibxWishHTML(s) {
    const R = state.inbox.refine && state.inbox.refine.source === s.id ? state.inbox.refine : null;
    const box = `<label class="st-wl" for="stw-${esc(s.id)}">อยากได้งานแบบไหน</label>
      <textarea id="stw-${esc(s.id)}" class="st-wt" data-src-want="${esc(s.id)}" rows="2" autocomplete="off" spellcheck="false">${esc(s.want || state.inbox.want || '')}</textarea>`;
    if (s.type === 'ai') return `<div class="st-wish">${box}<p class="st-fine">AI ใช้ข้อความนี้ทุกครั้งที่ดึง</p></div>`;
    if (s.type !== 'api') return `<div class="st-wish">${box}<p class="st-fine">สูตรนี้อ่านตามข้อความตอนสอน เปลี่ยนแล้วสอนใหม่: เปิดหน้างานของเว็บนี้ กดไอคอน Deskside Office แล้วกด "สอนหน้านี้ใหม่"</p></div>`;
    const now = s.keep && s.keep.length ? `<div class="st-now"><span>สูตรตอนนี้เอา</span>${ibxKeepHTML(s.keep)}</div>` : '<div class="st-now"><span>สูตรตอนนี้เอาทุกงานที่เว็บส่งมา</span></div>';
    const dir = (state.inbox.direct || {})[s.id];
    const run = (label) => `<div class="st-act"><button class="btn primary small" type="button" data-refine="run" data-src="${esc(s.id)}">${label}</button>
      <small>${dir && dir.ok ? 'อ่านงานจากเว็บด้วย login ที่แอปมีอยู่ ไม่ต้องเปิด Chrome' : 'ต้องมี login ของเว็บนี้ในแอปก่อน: ดึงงานผ่าน Chrome หนึ่งครั้ง'}</small></div>`;
    if (R && R.status === 'running') return `<div class="st-wish running">${box}<div class="st-run" role="status"><i class="st-bar"></i><span>กำลังอ่านงานจาก ${esc(s.name)} แล้วให้ AI เขียนสูตรใหม่</span></div></div>`;
    if (R && R.status === 'ready') {
      const was = new Map(R.beforeBy || []), is = new Map(R.by || []);
      const diff = [...new Set([...is.keys(), ...was.keys()])].map((k) => {
        const cls = !was.has(k) ? ' add' : !is.has(k) ? ' rm' : '';
        return `<span class="st-d${cls}" title="${cls === ' add' ? 'เพิ่มเข้ามา' : cls === ' rm' ? 'ไม่เอาแล้ว' : 'มีเหมือนเดิม'}">${esc(k)}<em>${is.get(k) || was.get(k)}</em></span>`;
      }).join('');
      return `<div class="st-wish ready">${box}
        <div class="st-cmp"><div class="st-col"><small>สูตรเดิม</small><b>${R.before} งาน</b></div><span class="st-arrow" aria-hidden="true">→</span><div class="st-col new"><small>สูตรใหม่</small><b>${R.count} งาน</b></div></div>
        ${diff ? `<div class="st-diff">${diff}</div>` : ''}
        ${R.keep && R.keep.length ? `<div class="st-now"><span>สูตรใหม่เอา</span>${ibxKeepHTML(R.keep)}</div>` : ''}
        ${R.note ? `<p class="st-note">${esc(R.note)}</p>` : ''}
        <div class="st-act"><button class="btn primary small" type="button" data-refine="save">ใช้สูตรนี้</button><button class="btn small ghost" type="button" data-refine="cancel">ยกเลิก</button></div></div>`;
    }
    if (R && R.status === 'error') return `<div class="st-wish">${box}${now}<p class="st-err" role="alert">${esc(R.error)}</p>${run('ลองอีกครั้ง')}</div>`;
    return `<div class="st-wish">${box}${now}${run('ให้ AI แก้สูตรตามข้อความนี้')}</div>`;
  }
  /* ---- คัดทีละงาน: the new items one at a time — who does it (a suggestion from roles, similar past work and load),
     how urgent, start now or not; keys 1–9 pick a teammate, U = nobody yet, Enter = give it, S = later, Del = remove ---- */
  /* ---- AI plan ("AI จัดแผน"): the server asks Claude once (lean: titles and a bit of detail, the team, no code read) who
     should take each new task, how big it is, how urgent, which to start first, and which ones are the same work. Here: one
     list in that order, each row's person and priority can be changed, tick and hand them all out at once (in order, so each
     person's queue starts with the first). The same work as another task comes unticked. */
  const plan = { on: false, sel: {}, who: {}, pri: {}, res: {} };   // per task: ticked, person, priority you changed, result
  const planFor = (k) => (state.inbox && state.inbox.plan && state.inbox.plan.items[k]) || null;
  const PLAN_SIZE = { S: ['เล็ก', 'ไม่เกินครึ่งวัน'], M: ['กลาง', 'ราว 1 วัน'], L: ['ใหญ่', 'หลายวัน'] };
  const PLAN_PRI = { high: 'ด่วน', normal: 'ปกติ', low: 'ไม่รีบ' };
  function planRows() {
    const PR = { high: 0, normal: 1, low: 2 };
    return inboxItems().filter((x) => inboxNew(x) && planFor(x.key)).map((x) => ({ x, p: planFor(x.key) }))
      .sort((a, b) => (PR[plan.pri[a.x.key] || a.p.pri] ?? 1) - (PR[plan.pri[b.x.key] || b.p.pri] ?? 1) || (a.p.order || 99) - (b.p.order || 99) || (a.x.due || '9').localeCompare(b.x.due || '9'));
  }
  const planWho = (k) => (k in plan.who ? plan.who[k] : (planFor(k) || {}).who || '');
  const planSel = (k) => (k in plan.sel ? plan.sel[k] : !(planFor(k) || {}).same);
  function planEnter() { plan.on = true; tri.on = false; ibx.setup = false; renderInbox(); }
  function planExit() { plan.on = false; renderInbox(); }
  /* ---- the board (B2): one column per person plus "เข้าใหม่"; the tasks still waiting (with the AI's pick when there is one)
     and the ones handed out in the last day (by you or by the AI after a pull). A task that is the same work as another rides
     folded under it. Click a card: the panel slides in from the right (move it, priority, the same work, hand it out). Drag a
     card to another column: a waiting one changes its pick (kept on the server), a ticket changes its owner. ---- */
  const board = { open: '', expand: new Set(), drag: '', note: '', cpAt: 0, notes: new Map(), at: new Map(), seen: (() => { try { return Number(localStorage.getItem('ao.bdSeen')) || Date.now(); } catch { return Date.now(); } })(), air: null, think: false, hold: 0 };
  /* the card's note to whoever gets it (user 22 Dec 2026: "แนบคำอธิบายเพิ่มก่อนมอบงาน"): typed in the panel, kept on the
     server in the plan (inbox-plan-set {note}) and put first in the ticket's detail when the card is handed out */
  const bdNoteOf = (c) => (board.notes.has(c.key) ? board.notes.get(c.key) : (c.p && c.p.note) || '');
  let bdNoteT = 0;
  function bdNoteFlush(only) {
    clearTimeout(bdNoteT);
    for (const [k, v] of board.notes) {
      if (only && !only.includes(k)) continue;
      send({ t: 'inbox-plan-set', key: k, patch: { note: v } });
      board.notes.delete(k);
    }
  }
  function bdNoteSoon() { clearTimeout(bdNoteT); bdNoteT = setTimeout(() => bdNoteFlush(), 800); }
  const AI_SPARK = '';   // the sparkle went with unslop (3 ธ.ค. 2026); the word AI is enough
  const BD_PRI = { high: 0, normal: 1, low: 2 };
  function boardCards() {
    const items = inboxItems(), proj = state.config.activeProject, since = Date.now() - 86400000;
    const cards = new Map(), onBoard = new Set();
    for (const x of items) {
      // a waiting task sits in a person's column only when YOU put it there (dragged / picked, plan.mine); the AI's pick is a hint on the card
      if (inboxNew(x)) { const p = planFor(x.key), ai = p && p.who && state.agents.has(p.who) ? p.who : ''; cards.set(x.key, { key: x.key, x, p, tk: null, ai, who: ai && (p.mine || p.put) ? ai : '', pri: (p && p.pri) || x.priority || 'normal', dups: [] }); continue; }
      let tk = x.ticketId && x.projectId === proj ? state.tickets.get(x.ticketId) : null;
      // a ticket stays a day after it was made; a stuck one (ติดปัญหา) stays until it moves on, whatever its age (user 10 Dec 2026)
      if (tk && tk.status !== 'blocked' && !((x.importedAt || 0) > since)) tk = null;
      // finished or waiting for your review: off the board (it lives in รอคุณตรวจ / done now, user 9 Dec 2026)
      if (tk && (tk.status === 'review' || tk.status === 'done')) tk = null;
      if (tk) { onBoard.add(tk.id); cards.set(x.key, { key: x.key, x, p: planFor(x.key), tk, stuck: tk.status === 'blocked', who: tk.assignee && state.agents.has(tk.assignee) ? tk.assignee : '', pri: tk.priority || 'normal', dups: [] }); }
    }
    // stuck tickets that did not come from the inbox (made in the office, or by the team): in their person's column too
    for (const tk of state.tickets.values()) {
      if (tk.status !== 'blocked' || onBoard.has(tk.id)) continue;
      const x = { key: `tk:${tk.id}`, title: tk.title, detail: tk.detail || '', url: tk.link || '', project: 'งานในออฟฟิศ', source: '' };
      cards.set(x.key, { key: x.key, x, p: null, tk, stuck: true, who: tk.assignee && state.agents.has(tk.assignee) ? tk.assignee : '', pri: tk.priority || 'normal', dups: [] });
    }
    // the same work: folded under the one that stays (when that one is on the board too)
    for (const c of [...cards.values()]) if (!c.tk && c.p && c.p.same && cards.has(c.p.same) && c.p.same !== c.key) { cards.get(c.p.same).dups.push(c); cards.delete(c.key); }
    return [...cards.values()].sort((a, b) => (!!b.stuck - !!a.stuck) || (!!a.tk - !!b.tk) || (BD_PRI[a.pri] ?? 1) - (BD_PRI[b.pri] ?? 1) || ((a.p && a.p.order) || 99) - ((b.p && b.p.order) || 99) || (a.x.due || '9').localeCompare(b.x.due || '9'));
  }
  const bdSize = (p) => (p && PLAN_SIZE[p.size]) || null;
  // why a ticket is stuck: what was said when it became ติดปัญหา (the agent's last word, or yours)
  const bdWhy = (tk) => {
    // (without the 'แก้…' line a ticket edit adds; the newest blocked update that says something)
    const clean = (t) => String(t || '').replace(/\[\[[^\]]*\]\]/g, '').split('\n').filter((l) => !/^แก้(ชื่อ|รายละเอียด|ความสำคัญ|ลิงก์งาน|ให้ส่งแผน|ไม่ต้องส่งแผน|มอบให้|ไม่มีคนรับ|ทำต่อจาก|ไม่ต้องรองาน)/.test(l.trim())).join('\n').trim();
    for (const e of [...(tk.updates || [])].reverse()) { if (e.status !== 'blocked') break; const t = clean(e.text); if (t) return t; }
    return '';
  };
  function bdCardHTML(c, i) {
    const x = c.x, sz = bdSize(c.p), open = board.expand.has(c.key);
    const tag = c.stuck ? `<span class="bd-tag stuck">ติดปัญหา #${c.tk.no}</span>` : c.tk ? `<span class="bd-tag done">${x.byAi ? `${AI_SPARK}AI มอบ` : '✓ มอบแล้ว'} #${c.tk.no}</span>` : c.who ? (c.p.mine ? '<span class="bd-tag mine">จัดไว้แล้ว</span>' : `<span class="bd-tag ai">${AI_SPARK}AI จัด</span>`) : '';
    const ag = !c.tk && !c.who && c.ai && state.agents.get(c.ai);
    const hint = ag ? `<span class="bd-hint">${AI_SPARK}AI แนะนำ<img src="${avatarURL(ag.look)}" alt=""><b>${esc(ag.name)}</b></span>` : '';
    const dups = c.dups.length ? `<button type="button" class="bd-dup" data-bd-dup="${esc(c.key)}">${open ? `เรื่องเดียวกัน ${c.dups.length} งาน ▴` : `+${c.dups.length} เรื่องเดียวกัน ▾`}</button>`
      + (open ? `<div class="bd-dups">${c.dups.map((d) => `<div><span>${esc(d.x.title)}</span><small>ซ้ำ · ไม่มอบ</small><button type="button" class="bd-link" data-bd-split="${esc(d.key)}">แยกเป็นงานใหม่</button></div>`).join('')}</div>` : '') : '';
    // the AI is reading this one: a light passes down the cards (the delay follows the clock, so a redraw does not restart it)
    const think = board.think && !c.tk && !(c.p && c.p.mine);
    const why = c.stuck ? bdWhy(c.tk).split('\n').find(Boolean) || '' : '';
    return `<div class="bd-card${think ? ' think' : ''}${c.stuck ? ' stuck' : c.tk ? ' made' : ''}${!c.tk && x.firstAt && Date.now() - x.firstAt < 3 * 3600000 ? ' fresh' : ''}${c.dups.length && !open ? ' stack' : ''}${board.open === c.key ? ' sel' : ''}${!c.tk && !c.who && !c.ai ? ' wait' : ''}" draggable="true" data-bd-card="${esc(c.key)}"${think ? ` style="--td:${(i % 12) * 150 - (Date.now() % 2400) - 2400}ms"` : ''} title="${esc(c.p && c.p.why ? `AI: ${c.p.why}` : x.title)}">
      ${x.kind || x.project || x.extId ? `<span class="bd-top">${x.kind ? `<b class="bd-kind k-${esc(String(x.kind).toLowerCase().replace(/[^a-z]/g, ''))}">${esc(x.kind)}</b>` : ''}${x.project ? `<span class="bd-proj">${esc(x.project)}</span>` : ''}<span class="sp"></span>${x.extId ? `<span class="bd-id">#${esc(x.extId)}</span>` : ''}</span>` : ''}
      <span class="bd-t">${esc(x.title)}</span>
      ${c.tk ? '' : ibxBack(x)}${why ? `<span class="bd-why">${esc(why.slice(0, 140))}</span>` : ''}
      ${!c.tk && bdNoteOf(c).trim() ? `<span class="bd-hasnote" title="${esc(bdNoteOf(c).slice(0, 200))}">มีหมายเหตุ</span>` : ''}
      <span class="bd-m"><i class="bd-pri p-${esc(c.pri)}"></i>${x.due ? `${ic('calendar')}กำหนด ${ibxDay(x.due)}` : ''}<span class="sp"></span>${tag}${sz ? `<b class="bd-sz s-${esc(c.p.size)}">${sz[0]}</b>` : ''}</span>${hint}${dups}</div>`;
  }
  // a column's head: who has how much. Cards still in the air are not counted yet, so the number goes up as they land
  const BD_W = { S: 1, M: 2, L: 4 };
  function bdHead(id, list) {
    const now = id ? triLoad(id) : 0, on = list.filter((c) => !(board.air && board.air.keys.has(c.key)));
    const add = on.filter((c) => !c.tk).length, w = on.reduce((n, c) => n + (BD_W[c.p && c.p.size] || 2), 0);
    return { heavy: !!id && now + add >= 5, text: id ? (now ? `ค้าง ${now}${add ? ` · +${add}` : ''}` : add ? `+${add}` : 'ว่าง') : on.length || '', bar: id ? Math.min(100, (now * 2 + w) * 8) : Math.min(100, on.length * 12) };
  }
  /* the AI places cards: they flow out of where they were into their person's column, one after another along one stream
     (22 Dec 2026, the boss: "ให้มันไหลเข้าไปเลยสวยๆ"). What flies = placed by the AI (p.put, not mine) into another column than
     the board last showed, or placed since the board was last looked at (ao.bdSeen: after a pull with the board closed).
     A copy flies in .bd-air over the board while the real card keeps its slot (.inair); redraws wait (board.later) and any
     press, key or scroll lands everything at once. Reduced motion: no flight */
  function bdFlights(cards) {
    const fx = $('#ibxPullFx');
    if (document.hidden || (fx && !fx.hidden)) return [];   // nobody sees it now: it flies when the board shows again
    const fly = cards.filter((c) => !c.tk && c.who && c.p && c.p.put && !c.p.mine && (board.at.has(c.key) ? board.at.get(c.key) !== c.who : (c.p.at || 0) > board.seen));
    board.at = new Map(cards.map((c) => [c.key, c.who]));
    board.seen = Date.now();
    try { localStorage.setItem('ao.bdSeen', String(board.seen)); } catch { /* this visit only */ }
    return matchMedia('(prefers-reduced-motion: reduce)').matches ? [] : fly;
  }
  // where every card is now, with the visible part of its column (before a redraw)
  function bdSpots(box) {
    const m = new Map();
    for (const l of $$('.bd-list', box)) { const v = l.getBoundingClientRect(); for (const e of $$('.bd-card', l)) m.set(e.dataset.bdCard, { r: e.getBoundingClientRect(), v }); }
    return m;
  }
  function bdFly(box, fly, cards, was) {
    const B = box.getBoundingClientRect(), C = $('.bd-cols', box).getBoundingClientRect(), src = $('.bd-col.inbox .bd-list', box).getBoundingClientRect();
    const saver = display.quality === 'saver', mid = (a, v, b) => Math.max(a, Math.min(b, v));
    const list = fly.map((c, i) => {
      const el = $(`.bd-card[data-bd-card="${CSS.escape(c.key)}"]`, box), to = el.getBoundingClientRect(), tv = el.closest('.bd-list').getBoundingClientRect();
      const w = was.get(c.key), r = w ? w.r : { left: src.left + 10, top: src.top + i * 26 }, v = w ? w.v : src;
      return { c, el, bg: getComputedStyle(el).backgroundColor, ag: el.closest('.bd-col').style.getPropertyValue('--ag') || '#ffc845', w: to.width, h: to.height,
        x0: r.left - B.left, y0: mid(v.top, r.top, v.bottom - 34) - B.top, from: !!w && r.top < v.bottom - 34 && r.top > v.top - 20,
        x1: to.left - B.left, y1: mid(tv.top, to.top, tv.bottom - 30) - B.top, seen: to.top < tv.bottom - 30 };
    }).sort((a, b) => a.y0 - b.y0 || a.x0 - b.x0);
    const gap = mid(26, 1500 / list.length, 95), stream = C.top - B.top + 26, air = document.createElement('div');
    air.className = 'bd-air'; air.setAttribute('aria-hidden', 'true');
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    air.appendChild(svg); box.appendChild(air);
    const A = board.air = { keys: new Set(list.map((f) => f.c.key)), cards, timers: [] };
    let last = 0;
    list.forEach((f, i) => {
      const dx = f.x1 - f.x0, dy = f.y1 - f.y0, dur = 640 + Math.min(420, Math.hypot(dx, dy) * .4), delay = 120 + i * gap;
      // up into the shared stream, along it, then down into the column
      const sy = (y) => y + (Math.min(stream, y) - y) * .72, P = [[f.x0, f.y0], [f.x0 + dx * .3, sy(f.y0)], [f.x0 + dx * .72, sy(f.y1)], [f.x1, f.y1]];
      const at = (k, t) => { const u = 1 - t; return u * u * u * P[0][k] + 3 * u * u * t * P[1][k] + 3 * u * t * t * P[2][k] + t * t * t * P[3][k]; };
      const frames = [], dash = [];
      for (let n = 0; n <= 20; n++) {
        const t = n / 20, e = t < .5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2, up = Math.sin(Math.PI * e), rot = mid(-5, (at(1, Math.min(1, e + .04)) - at(1, Math.max(0, e - .04))) / 22, 5) * Math.sign(dx || 1) * up;
        frames.push({ transform: `translate(${at(0, e).toFixed(1)}px, ${at(1, e).toFixed(1)}px) rotate(${rot.toFixed(2)}deg) scale(${(1 - .14 * up).toFixed(3)})`, opacity: !f.seen && t > .8 ? (1 - t) * 5 : !f.from && t < .2 ? t * 5 : 1, offset: t });
        dash.push({ strokeDashoffset: (.7 - 1.7 * e).toFixed(3), opacity: (.7 * up).toFixed(2), offset: t });
      }
      const fc = f.el.cloneNode(true);
      f.el.classList.add('inair'); fc.removeAttribute('data-bd-card'); fc.removeAttribute('title'); fc.draggable = false; fc.classList.remove('sel', 'think');
      fc.style.cssText = `width:${f.w}px;height:${f.h}px;background:${f.bg};z-index:${list.length - i};--ag:${f.ag}`;
      air.appendChild(fc);
      fc.animate(frames, { duration: dur, delay, fill: 'both' });
      if (!saver && i < 40) {
        const p = document.createElementNS('http://www.w3.org/2000/svg', 'path'), ox = f.w / 2, oy = Math.min(f.h, 90) / 2;
        p.setAttribute('d', `M${P[0][0] + ox} ${P[0][1] + oy}C${P.slice(1).map((q) => `${q[0] + ox} ${q[1] + oy}`).join(' ')}`);
        p.setAttribute('pathLength', '1'); p.style.stroke = `color-mix(in srgb, ${f.ag} 65%, white)`;
        svg.appendChild(p); p.animate(dash, { duration: dur * 1.5, delay, fill: 'both' });   // (slower than the card: the line fades after it has landed)
      }
      last = Math.max(last, delay + dur);
      A.timers.push(setTimeout(() => { fc.remove(); bdTouch(box, f.el, f.c); }, delay + dur));
    });
    // the ones that stay: pushed aside in a column at once, closing the gap in "เข้าใหม่" when the last one has left
    const left = 120 + (list.length - 1) * gap;
    for (const [k, w] of was) {
      const el = A.keys.has(k) ? null : $(`.bd-card[data-bd-card="${CSS.escape(k)}"]`, box);
      if (!el) continue;
      const r = el.getBoundingClientRect(), d = w.r.top - r.top;
      if (Math.abs(d) > 1 && Math.abs(w.r.left - r.left) < 2) el.animate([{ transform: `translateY(${d}px)` }, { transform: 'none' }], { duration: 480, delay: d > 0 ? left : 0, fill: 'backwards', easing: 'cubic-bezier(.22,1,.36,1)' });
    }
    const none = $('.bd-col.inbox .bd-empty', box);
    if (none) none.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 400, delay: left + 300, fill: 'backwards' });
    A.timers.push(setTimeout(() => bdFlyEnd(), last + 950));
  }
  // one card touches down: its slot becomes the card, the ring flashes once, the column's count goes up
  function bdTouch(box, el, c) {
    const A = board.air;
    if (!A || !A.keys.delete(c.key)) return;
    el.classList.remove('inair'); el.classList.add('landed');
    const sec = el.closest('.bd-col'), h = bdHead(c.who, A.cards.filter((x) => x.who === c.who)), n = $('.bd-n', sec), b = $('.bd-load i', sec);
    n.textContent = h.text; n.classList.toggle('warn', h.heavy); b.style.width = `${h.bar}%`; b.classList.toggle('warn', h.heavy);
  }
  // all done, or the boss touched something (quick): everything is where it belongs. On a press the redraw waits, so the click still finds its button
  function bdFlyEnd(quick) {
    const A = board.air, box = $('#ibxPlanBox');
    if (!A) return;
    A.timers.forEach(clearTimeout);
    for (const c of A.cards) if (A.keys.has(c.key)) { const el = $(`.bd-card[data-bd-card="${CSS.escape(c.key)}"]`, box); if (el) bdTouch(box, el, c); }
    board.air = null;
    const l = $('.bd-air', box); if (l) l.remove();
    if (board.later && !board.drag) { board.later = false; if (quick) boardSoon(400); else renderBoard(); }
  }
  function renderBoard() {
    if (board.drag || board.air) { board.later = true; return; }
    const box = $('#ibxPlanBox'), S = state.inbox || {}, P = S.plan || { items: {} }, auto = S.autoAssign || {};
    const team = [...state.agents.values()], cards = boardCards();
    const giveN = cards.filter((c) => !c.tk && c.who).length;
    const loose = cards.filter((c) => !c.tk && !c.who).length;   // still in "เข้าใหม่"
    const redo = cards.filter((c) => !c.tk && !(c.p && c.p.mine)).length;   // what the AI button asks about again (not what you placed)
    // the plan just came back: the server says who, then a moment later who is placed. Draw once, after both, so a card goes
    // straight from the person it was with to the next one
    if (board.hold === 1) return;
    if (board.think && !P.busy && !board.hold) { board.hold = 1; setTimeout(() => { board.hold = 2; renderBoard(); board.hold = 0; }, 90); return; }
    // Copilot is at it: the server says busy, or the button was just pressed (until the plan is newer than the press)
    const cpRun = !!P.busy || !!(board.cpAt && Date.now() - board.cpAt < 4000 && !(P.at >= board.cpAt));
    board.think = cpRun;
    const fly = bdFlights(cards), was = fly.length ? bdSpots(box) : null;
    if (fly.length) board.air = { keys: new Set(fly.map((c) => c.key)), cards, timers: [] };   // (bdHead leaves them out; bdFly fills in the rest)
    // one button per person: make the tickets of the cards placed here and start them, and start the ones made but still "รอทำ"
    const goBtn = (id, name, list) => {
      if (!id) return '';
      const n = bdGoList(list).length;
      return `<button type="button" class="bd-go" data-bd-go="${esc(id)}"${n ? '' : ' disabled'} title="${n ? `สร้างงานจากการ์ดในคอลัมน์นี้ แล้วให้${esc(name)}เริ่มทำตามลำดับบนบอร์ด (ใช้ token ทันที)` : 'ไม่มีงานที่รอเริ่มในคอลัมน์นี้'}">${n ? `ส่งให้${esc(name)}เริ่มทำ<b>${n}</b>` : 'ไม่มีงานรอเริ่ม'}</button>`;
    };
    const col = (id, name, role, avatar, list) => {
      const h = bdHead(id, list);
      const owner = id && state.agents.get(id);
      return `<section class="bd-col${id ? '' : ' inbox'}" data-bd-col="${esc(id)}"${owner && owner.look ? ` style="--ag:${esc(owner.look.shirt)}"` : ''}>
        <header>${avatar}<div><b>${esc(name)}</b><small>${esc(role)}</small></div><span class="bd-n${h.heavy ? ' warn' : ''}">${h.text}</span></header>
        <div class="bd-load"><i class="${h.heavy ? 'warn' : ''}" style="width:${h.bar}%"></i></div>
        <div class="bd-list">${list.map(bdCardHTML).join('') || `<p class="bd-empty">${id ? 'วางการ์ดที่นี่' : 'ไม่มีงานรอ'}</p>`}</div>${goBtn(id, name, list)}</section>`;
    };
    const cols = col('', 'เข้าใหม่', 'รอคุณมอบ', '<span class="bd-av inbox">+</span>', cards.filter((c) => !c.who))
      + team.map((a) => col(a.id, a.name, a.role || '', `<img class="bd-av" src="${avatarURL(a.look)}" alt="">`, cards.filter((c) => c.who === a.id))).join('');
    // the bar: what is where (left), then the three things you do here (right): auto after a pull, the AI now, make the tickets
    const made = cards.filter((c) => c.tk).length, stuckN = cards.filter((c) => c.stuck).length, dupN = cards.reduce((n, c) => n + c.dups.length, 0);
    const stat = (cls, n, t) => `<span class="bd-st ${cls}"><i></i><b>${n}</b>${t}</span>`;
    // "ล้างบอร์ด": the cards placed in someone's column (by you or the AI) and the ones you touched, not the tickets
    const clearN = cards.filter((c) => !c.tk && c.p && (c.p.mine || c.p.put)).length;
    const bar = `<div class="bd-bar">
      <div class="bd-stats">${stat('wait', loose, 'รอจัด')}${stat('team', giveN, 'จัดให้ทีมแล้ว')}${stat('made', made - stuckN, 'สร้างงานแล้ว')}${stuckN ? stat('stuck', stuckN, 'ติดปัญหา') : ''}${dupN ? stat('dup', dupN, 'ซ้ำ พับไว้') : ''}
        <button type="button" class="bd-clear" data-bd="clear" title="ให้การ์ดที่ยังไม่สร้างเป็นงานกลับไปกองที่ &quot;เข้าใหม่&quot; ทั้งหมด (งานที่สร้างแล้วไม่ถูกแตะ)"${clearN ? '' : ' disabled'}>ล้างบอร์ด</button></div>
      <span class="spacer"></span>
      <label class="bd-auto${auto.on ? ' on' : ''}" title="${auto.on ? 'เปิดอยู่: งานใหม่ที่ดึงเข้ามา AI จะวางในคอลัมน์ของคนที่เหมาะให้เอง (ยังไม่สร้างงาน)' : 'ปิดอยู่: งานใหม่ที่ดึงเข้ามาจะรอใน เข้าใหม่ พร้อมชื่อที่ AI แนะนำ'}"><input type="checkbox" data-bd="auto"${auto.on ? ' checked' : ''}><span class="bd-sw" aria-hidden="true"><i></i></span><span>จัดอัตโนมัติหลังดึงงาน</span></label>
      <span class="bd-sep" aria-hidden="true"></span>
      <button type="button" class="bd-ai" data-bd="place" title="ให้ AI จัดงานที่รอทุกใบใหม่ (ยกเว้นการ์ดที่คุณวางเอง) แล้ววางในคอลัมน์ของคนที่เหมาะ ยังไม่สร้างงาน"${P.busy || !redo ? ' disabled' : ''}>${AI_SPARK}<span>${P.busy ? 'AI กำลังจัด…' : 'AI จัดงานลงบอร์ด'}</span>${redo && !P.busy ? `<b>${redo}</b>` : ''}</button>
      <div class="bd-split${board.more ? ' open' : ''}">
        <button type="button" class="bd-give" data-bd="giveall" title="${giveN ? 'สร้างงานจริงให้ทุกการ์ดที่อยู่ในคอลัมน์ของพนักงาน' : 'ลากการ์ดไปคอลัมน์ของพนักงาน หรือให้ AI จัดก่อน'}"${giveN ? '' : ' disabled'}>${auto.start ? 'สร้างงานและเริ่มทำ' : 'สร้างงานตามบอร์ด'}${giveN ? `<b>${giveN}</b>` : ''}</button>
        <button type="button" class="bd-caret${auto.start ? ' on' : ''}" data-bd="more" aria-label="ตัวเลือกตอนสร้างงาน" aria-expanded="${board.more ? 'true' : 'false'}"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="m7 10 5 5 5-5"/></svg></button>
        ${board.more ? `<div class="bd-pop"><label class="bd-opt"><input type="checkbox" data-bd="start"${auto.start ? ' checked' : ''}><span><b>เริ่มทำทันทีหลังสร้าง</b><small>พนักงานเริ่มทำงานเลย (ใช้ token ทันที) ปิดไว้ = งานรอในแท็บงาน</small></span></label></div>` : ''}
      </div></div>`;
    // Copilot: tell the AI something for this round, then watch its steps (the server sends busy, then the plan's time)
    const cpDone = !cpRun && board.cpAt && P.at && P.at >= board.cpAt - 2000 && Date.now() - P.at < 120000;
    const cpStep = (st, t) => `<li class="cp-s ${st}">${st === 'ok' ? ic('check') : st === 'run' ? '<i class="cp-spin" aria-hidden="true"></i>' : '<i class="cp-dot" aria-hidden="true"></i>'}<span>${t}</span></li>`;
    const nWait = cards.filter((c) => !c.tk && !(c.p && c.p.mine)).length;
    const cpSteps = cpRun ? cpStep('ok', `อ่านงานที่รอ ${P.busy || nWait} งาน`) + cpStep('ok', `ดูงานค้างของทีม ${team.length} คน`) + cpStep('run', 'AI เลือกคนให้แต่ละงาน') + cpStep('wait', 'วางการ์ดลงคอลัมน์')
      : cpDone ? cpStep('ok', 'อ่านงานที่รอ') + cpStep('ok', `ดูงานค้างของทีม ${team.length} คน`) + cpStep('ok', 'AI เลือกคนให้แต่ละงาน') + cpStep('ok', `วางลงคอลัมน์แล้ว ${giveN} งาน`) : '';
    const copilot = `<form class="cp" data-cp autocomplete="off"><label class="cp-l" for="bdNote"><span class="orb${cpRun ? ' on' : ''}" aria-hidden="true"><i></i><i></i><i></i></span>ให้ AI จัดงาน</label><div class="cp-in"><input id="bdNote" placeholder="บอก AI เพิ่มได้ เช่น งานหน้าเว็บให้บ่าว งานเร่งให้ทำก่อน" maxlength="300" value="${esc(board.note)}"><button type="submit" class="cp-go"${cpRun || !nWait ? ' disabled' : ''}>${cpRun ? 'กำลังจัด…' : `จัดลงบอร์ด${nWait ? ` ${nWait}` : ''}`}</button></div>${cpSteps ? `<ol class="cp-steps" aria-live="polite">${cpSteps}</ol>` : ''}</form>`;
    const busy = false ? `<div class="aq-busy"><span class="aq-wave" aria-hidden="true"><i></i><i></i><i></i></span>AI กำลังอ่าน ${P.busy} งาน แล้วแบ่งให้ทีม <small>ราว 20–40 วินาที</small></div>` : '';
    const err = P.error && !P.busy ? `<div class="aq-err">AI แบ่งงานไม่สำเร็จ: ${esc(P.error)}</div>` : '';
    const scroll = $('.bd-cols', box) ? $('.bd-cols', box).scrollLeft : 0;
    const nf = document.activeElement && document.activeElement.id === 'bdNote' ? [document.activeElement.selectionStart, document.activeElement.selectionEnd] : null;
    const cn = document.activeElement && document.activeElement.id === 'bdCardNote' ? [document.activeElement.selectionStart, document.activeElement.selectionEnd, document.activeElement.scrollTop] : null;
    box.innerHTML = `${bar}${copilot}${busy}${err}${elsewhereHTML()}<div class="bd-cols">${cols}</div><div class="bd-scrim${board.open ? ' on' : ''}" data-bd="close"></div><aside class="bd-panel${board.open ? ' on' : ''}" aria-label="รายละเอียดงาน">${board.open ? bdPanelHTML(cards) : ''}</aside>`;
    if (scroll) $('.bd-cols', box).scrollLeft = scroll;
    if (nf) { const i = $('#bdNote'); i.focus(); i.setSelectionRange(nf[0], nf[1]); }
    if (cn && $('#bdCardNote')) { const i = $('#bdCardNote'); i.focus(); i.setSelectionRange(cn[0], cn[1]); i.scrollTop = cn[2]; }
    if (fly.length) bdFly(box, fly, cards, was);
  }
  // a ticket or its run changed: the board (when it is on screen) shows the new state, once per burst
  let boardTimer = 0;
  function boardSoon(ms) { if (!plan.on || !$('#inboxDialog').open) return; clearTimeout(boardTimer); boardTimer = setTimeout(renderBoard, ms > 0 ? ms : 150); }
  document.addEventListener('visibilitychange', () => { if (!document.hidden) boardSoon(); });
  function bdFind(cards, key) { for (const c of cards) { if (c.key === key) return c; const d = c.dups.find((y) => y.key === key); if (d) return d; } return null; }
  function bdPanelHTML(cards) {
    const c = bdFind(cards, board.open);
    if (!c) { board.open = ''; return ''; }
    const x = c.x, p = c.p, team = [...state.agents.values()], i = cards.findIndex((y) => y.key === c.key);
    const srcName = (id) => (id === 'clip' ? 'คลิกขวาจากเว็บ' : ((state.inbox.sources || []).find((s) => s.id === id) || {}).name || id);
    const people = team.map((a, k) => `<button type="button" class="bd-who${c.who === a.id ? ' on' : ''}${!c.tk && c.ai === a.id ? ' sug' : ''}" data-bd-who="${esc(a.id)}"><img src="${avatarURL(a.look)}" alt=""><span><b>${esc(a.name)}</b><small>${triLoad(a.id) ? `ค้าง ${triLoad(a.id)}` : 'ว่าง'}${!c.tk && c.ai === a.id ? ' · AI แนะนำ' : ''}</small></span><kbd>${k + 1}</kbd></button>`).join('')
      + (c.tk ? '' : `<button type="button" class="bd-who${!c.who ? ' on' : ''}" data-bd-who=""><span class="bd-av inbox">+</span><span><b>เข้าใหม่</b><small>ยังไม่มีคนรับ</small></span><kbd>U</kbd></button>`);
    const ai = p && (p.why || p.who) ? `<div class="bd-ai">${AI_SPARK}<div><b>${c.tk && x.byAi ? 'AI มอบให้' : 'AI แนะนำ'}${p.who && state.agents.has(p.who) ? ` ${esc(state.agents.get(p.who).name)}` : ' · ไม่แน่ใจว่าใคร'}${bdSize(p) ? ` · งาน${bdSize(p)[0]}` : ''} · ${PLAN_PRI[p.pri] || 'ปกติ'}</b><small>${esc(p.why || '')}</small></div></div>` : '';
    const dupList = c.dups.length ? `<div class="bd-dupbox"><b>งานเรื่องเดียวกัน ${c.dups.length} งาน · พับไว้ ไม่มอบซ้ำ</b>${c.dups.map((d) => `<div><span>${esc(d.x.title)}</span><button type="button" class="bd-link" data-bd-split="${esc(d.key)}">แยกเป็นงานใหม่</button></div>`).join('')}</div>` : '';
    const same = !c.tk && p && p.same ? `<div class="bd-dupbox"><b>AI คิดว่าเป็นเรื่องเดียวกับงานอื่น</b><div><span>${esc((inboxItems().find((y) => y.key === p.same) || {}).title || '')}</span><button type="button" class="bd-link" data-bd-split="${esc(c.key)}">ไม่ใช่ แยกเป็นงานใหม่</button></div></div>` : '';
    const who = c.who && state.agents.get(c.who), to = (c.who || c.ai) && state.agents.get(c.who || c.ai);
    const foot = c.tk ? `<span class="bd-fnote">#${c.tk.no} · ${esc(STATUS[c.tk.status] || c.tk.status)}${who ? ` · ${esc(who.name)}` : ''}</span><span class="spacer"></span><button type="button" class="btn" data-bd="ticket">เปิดงาน #${c.tk.no}</button>`
      : `<button type="button" class="btn ghost bd-del" data-bd="remove">ลบออก</button><span class="spacer"></span><button type="button" class="bd-give" data-bd="give">${to ? `มอบให้${esc(to.name)}` : 'สร้างไว้ก่อน ยังไม่มีคนรับ'}</button>`;
    return `<header class="bd-ph"><button type="button" class="icon-btn" data-bd="prev" aria-label="งานก่อนหน้า"${i > 0 ? '' : ' disabled'}>‹</button><button type="button" class="icon-btn" data-bd="next" aria-label="งานถัดไป"${i >= 0 && i < cards.length - 1 ? '' : ' disabled'}>›</button>
        <small>${who ? `คอลัมน์${esc(who.name)}` : 'เข้าใหม่'} · J / K</small><span class="spacer"></span><button type="button" class="icon-btn" data-bd="close" aria-label="ปิดแผง">✕</button></header>
      <div class="bd-pb">
        <div class="bd-meta"><i class="bd-pri p-${esc(c.pri)}"></i>${esc([srcName(x.source), x.project, x.kind].filter(Boolean).join(' · '))}<span class="spacer"></span>${x.due ? `<span class="bd-due">กำหนด ${ibxDay(x.due)}</span>` : ''}</div>
        <h3>${esc(x.title)}</h3>
        ${c.tk ? '' : ibxBack(x)}
        ${c.stuck ? `<div class="bd-stuck"><b>ติดปัญหา</b><p>${esc(bdWhy(c.tk).slice(0, 700) || 'ไม่ได้บอกเหตุผลไว้')}</p><small>เปิดงานเพื่อตอบหรือสั่งต่อ แก้แล้วงานจะออกจากบอร์ดเมื่อเสร็จหรือรอตรวจ</small></div>` : ''}
        ${!c.tk && sysList().length > 1 ? `<label class="bd-home"><span>อยู่ในระบบ</span><select data-bd-home>${sysList().map((p) => `<option value="${esc(p.id)}"${p.id === state.config.activeProject ? ' selected' : ''}>${esc(p.name)}</option>`).join('')}<option value="-">ไม่เอางานนี้</option></select></label>` : ''}
        ${x.detail ? `<p>${esc(x.detail.slice(0, 700))}${x.detail.length > 700 ? '…' : ''}</p>` : ''}
        ${x.url ? `<a href="${esc(x.url)}" target="_blank" rel="noopener">เปิดในเว็บต้นทาง ↗</a>` : ''}
        ${ai}
        <small class="bd-lbl">${c.tk ? 'ย้ายไปให้' : 'ใส่ในคอลัมน์'}</small><div class="bd-people">${people}</div>
        <small class="bd-lbl">ความสำคัญ</small><div class="bd-seg">${Object.entries(PLAN_PRI).reverse().map(([v, t]) => `<button type="button" class="${c.pri === v ? `on p-${v}` : ''}" data-bd-pri="${v}">${t}</button>`).join('')}</div>
        ${c.tk ? '' : `<label class="bd-lbl" for="bdCardNote">หมายเหตุถึงคนทำ</label><textarea id="bdCardNote" class="bd-note" rows="3" maxlength="4000" placeholder="อธิบายเพิ่มได้ เช่น จุดที่ต้องระวัง หรือวิธีที่อยากให้ทำ แนบไปกับงานตอนมอบ">${esc(bdNoteOf(c))}</textarea>`}
        ${dupList}${same}
      </div>
      <footer class="bd-pf">${foot}</footer>`;
  }
  // a card goes to someone (id) or back to "เข้าใหม่" ('')
  function bdMove(key, id) {
    const c = bdFind(boardCards(), key);
    if (!c) return;
    if (c.tk) { if ((c.tk.assignee || '') !== id) send({ t: 'ticket-edit', id: c.tk.id, patch: { assignee: id || null } }); }
    else send({ t: 'inbox-plan-set', key, patch: { who: id } });
  }
  // a column's cards that "ส่งให้…เริ่มทำ" takes: placed and not made yet, or made but not started (nothing running, not waiting on a chain)
  function bdGoList(list) {
    const busy = (tk) => [...state.tasks.values()].some((t) => t.ticketId === tk.id && (t.status === 'queued' || t.status === 'running'));
    return list.filter((c) => (!c.tk && c.who) || (c.tk && c.tk.status === 'todo' && !busy(c.tk) && !chainWait(c.tk)));
  }
  function bdGo(id) {
    const list = bdGoList(boardCards().filter((c) => c.who === id));
    if (!list.length) return;
    bdNoteFlush(list.map((c) => c.key));
    for (const c of list) {
      if (c.tk) send({ t: 'ticket-start', id: c.tk.id });
      else send({ t: 'inbox-import', keys: [c.key], assignee: id, priority: c.pri, start: true, quiet: true, reqId: 'plan:' + c.key });
    }
    chime('done');
    toast(`ส่งให้${agentName(id)}เริ่มทำ ${list.length} งานแล้ว (ทำทีละงานตามลำดับบนบอร์ด)`);
  }
  function bdGive(list) {
    const start = !!(state.inbox.autoAssign || {}).start;
    bdNoteFlush(list.map((c) => c.key));
    for (const c of list) send({ t: 'inbox-import', keys: [c.key], assignee: c.who || c.ai || null, priority: c.pri, start: !!((c.who || c.ai) && start), quiet: true, reqId: 'plan:' + c.key });
    if (list.length) { chime('done'); toast(list.length > 1 ? `มอบ ${list.length} งานแล้ว` : `สร้างงานแล้ว${list[0].who || list[0].ai ? ` มอบให้${agentName(list[0].who || list[0].ai)}` : ''}`); }
  }
  function boardClick(e) {
    bdFlyEnd(true);
    const t = e.target;
    if (t.closest('[data-sys-go]')) return sysPopClick(e);   // "สลับไป …" on the note of an empty system
    if (board.more && !t.closest('.bd-split')) { board.more = false; renderBoard(); }
    if (t.closest('[data-bd="more"]')) { board.more = !board.more; return renderBoard(); }
    const dupB = t.closest('[data-bd-dup]');
    if (dupB) { const k = dupB.dataset.bdDup; board.expand.has(k) ? board.expand.delete(k) : board.expand.add(k); return renderBoard(); }
    const split = t.closest('[data-bd-split]');
    if (split) return send({ t: 'inbox-plan-set', key: split.dataset.bdSplit, patch: { same: '' } });
    const who = t.closest('[data-bd-who]');
    if (who) return bdMove(board.open, who.dataset.bdWho);
    const go = t.closest('[data-bd-go]');
    if (go) return bdGo(go.dataset.bdGo);
    const pri = t.closest('[data-bd-pri]');
    if (pri) {
      const c = bdFind(boardCards(), board.open);
      if (c && c.tk) send({ t: 'ticket-edit', id: c.tk.id, patch: { priority: pri.dataset.bdPri } });
      else if (c) send({ t: 'inbox-plan-set', key: c.key, patch: { pri: pri.dataset.bdPri } });
      return;
    }
    const b = t.closest('[data-bd], [data-plan]');
    if (b && b.tagName !== 'INPUT' && b.tagName !== 'LABEL') {
      const v = b.dataset.bd || '';
      if (b.dataset.plan === 'run') return send({ t: 'inbox-plan' });
      const cards = boardCards(), i = cards.findIndex((c) => c.key === board.open);
      if (v === 'pull') return send({ t: 'inbox-pull' });
      if (v === 'place') return send({ t: 'inbox-plan-place' });
      if (v === 'clear') {
        const n = cards.filter((c) => !c.tk && c.p && (c.p.mine || c.p.put)).length;
        ask({ title: 'ล้างบอร์ด?', text: `การ์ด ${n} ใบที่ยังไม่ได้สร้างเป็นงานจะกลับไปกองที่ "เข้าใหม่" ชื่อที่ AI แนะนำยังอยู่บนการ์ด\nงานที่สร้างแล้วไม่ถูกแตะ`, ok: 'ล้างบอร์ด' })
          .then((y) => { if (y) { board.open = ''; send({ t: 'inbox-plan-clear' }); } });
        return;
      }
      if (v === 'close') { board.open = ''; return renderBoard(); }
      if (v === 'prev' || v === 'next') { const n = cards[i + (v === 'next' ? 1 : -1)]; if (n) { board.open = n.key; renderBoard(); } return; }
      if (v === 'giveall') return bdGive(cards.filter((c) => !c.tk && c.who));
      const c = bdFind(cards, board.open);
      if (!c) return;
      if (v === 'give') { bdGive([c]); board.open = ''; return renderBoard(); }
      if (v === 'remove') { send({ t: 'inbox-remove', keys: [c.key] }); board.open = ''; return renderBoard(); }
      if (v === 'ticket') { $('#inboxDialog').close(); state.ticketView = c.tk.id; showTab('tickets'); }
      return;
    }
    const card = t.closest('[data-bd-card]');
    if (card) { board.open = board.open === card.dataset.bdCard ? '' : card.dataset.bdCard; renderBoard(); }
  }
  function boardChange(e) {
    const t = e.target;
    if (t.dataset.bd === 'auto') send({ t: 'inbox-auto-assign', on: t.checked });
    else if (t.dataset.bd === 'start') send({ t: 'inbox-auto-assign', start: t.checked });
    else if (t.hasAttribute('data-bd-home')) {   // this card belongs to another system (or is not wanted): it leaves this board
      const c = bdFind(boardCards(), board.open);
      if (!c || t.value === state.config.activeProject) return;
      send({ t: 'inbox-home', source: c.x.source, project: c.x.project || '', keys: [c.key], sys: t.value, remember: false });
      board.open = '';
    }
  }
  function boardKey(e) {
    if (!plan.on || !board.open || e.target.closest('input, textarea, select') || e.ctrlKey || e.metaKey || e.altKey) return;
    const cards = boardCards(), i = cards.findIndex((c) => c.key === board.open), team = [...state.agents.values()];
    if (e.key === 'j' || e.key === 'J' || e.key === 'ArrowDown') { const n = cards[i + 1]; if (n) board.open = n.key; }
    else if (e.key === 'k' || e.key === 'K' || e.key === 'ArrowUp') { const n = cards[i - 1]; if (n) board.open = n.key; }
    else if (/^[1-9]$/.test(e.key) && team[+e.key - 1]) return bdMove(board.open, team[+e.key - 1].id);
    else if (e.key === 'u' || e.key === 'U') return bdMove(board.open, '');
    else if (e.key === 'Enter') { const c = bdFind(cards, board.open); if (c && !c.tk) { bdGive([c]); board.open = ''; } }
    else return;
    e.preventDefault();
    renderBoard();
  }
  // drag a card to another column
  function boardDrag(e) {
    const card = e.target.closest && e.target.closest('[data-bd-card]');
    if (e.type === 'dragstart' && card) { board.drag = card.dataset.bdCard; e.dataTransfer.effectAllowed = 'move'; try { e.dataTransfer.setData('text/plain', board.drag); } catch { /* old browsers */ } card.classList.add('drag'); return; }
    const col = e.target.closest && e.target.closest('[data-bd-col]');
    if (e.type === 'dragover' && col && board.drag) { e.preventDefault(); $$('.bd-col.over').forEach((c) => c !== col && c.classList.remove('over')); col.classList.add('over'); return; }
    if (e.type === 'drop' && col && board.drag) { e.preventDefault(); col.classList.remove('over'); bdMove(board.drag, col.dataset.bdCol); board.drag = ''; return; }
    if (e.type === 'dragend') { board.drag = ''; $$('.bd-col.over, .bd-card.drag').forEach((c) => c.classList.remove('over', 'drag')); if (board.later) { board.later = false; renderBoard(); } }
  }

  const tri = { on: false, order: [], titles: {}, res: {}, cur: '', pick: undefined, prio: '', f: { q: '', proj: '', kind: '', mod: '', prio: '', sort: (() => { try { return localStorage.getItem('ao.triSort') || 'due'; } catch { return 'due'; } })() }, start: (() => { try { return localStorage.getItem('ao.ibxStart') !== '0'; } catch { return true; } })() };
  const TRI_ROLE = [
    [/test|qa|ทดสอบ|ตรวจ|regression|bug ?bash/i, /qa|test|review|ทดสอบ|ตรวจ/i, 'งานทดสอบ'],
    [/deploy|docker|ci\b|cd\b|server|backup|cron|queue|infra|database|db\b|postgres|ssl|nginx|monitor|log\b/i, /ops|infra/i, 'งานระบบ/เซิร์ฟเวอร์'],
    [/doc|เอกสาร|readme|research|สรุป|คู่มือ|requirement/i, /doc|research|เอกสาร/i, 'งานเอกสาร'],
    [/design|plan|วางแผน|architecture|review code|estimate|report|รายงาน/i, /lead|plan|วางแผน/i, 'งานวางแผน/รายงาน'],
  ];
  const triWords = (s) => (String(s || '').toLowerCase().match(/[a-z][a-z0-9]{3,}/g) || []).filter((w) => !/^(with|that|this|from|have|when|ไม่|then|page|หน้า)$/.test(w));
  const triLoad = (id) => [...state.tickets.values()].filter((t) => t.assignee === id && ['todo', 'doing', 'blocked'].includes(t.status)).length;
  function triSuggest(x) {
    const team = [...state.agents.values()];
    if (!x || !team.length) return null;
    // 0) what the AI plan said, when there is one
    const pl = planFor(x.key);
    if (pl && pl.who && state.agents.has(pl.who)) return { id: pl.who, why: `AI แนะนำ: ${pl.why || 'ตามแผน'}` };
    // 1) someone who did a ticket with the same words before (same screen, same module)
    const w = new Set(triWords(x.title));
    let best = null;
    for (const t of state.tickets.values()) {
      if (!t.assignee || !state.agents.has(t.assignee)) continue;
      const hit = triWords(t.title).filter((y) => w.has(y)).length;
      if (hit >= 2 && (!best || hit > best.hit || (hit === best.hit && t.no > best.t.no))) best = { t, hit };
    }
    if (best) return { id: best.t.assignee, why: `เคยทำงานคล้ายกัน #${best.t.no}` };
    // 2) the role the task sounds like, the least busy one of them
    const text = `${x.title} ${x.kind || ''} ${x.detail || ''}`;
    for (const [taskRe, roleRe, label] of TRI_ROLE) {
      if (!taskRe.test(text)) continue;
      const who = team.filter((a) => roleRe.test(`${a.role} ${a.room}`)).sort((a, b) => triLoad(a.id) - triLoad(b.id))[0];
      if (who) return { id: who.id, why: `${label} ตรงกับ ${who.role}` };
    }
    // 3) a developer by default (screens, APIs, bugs), the least busy one
    const dev = team.filter((a) => /dev|full|front|back|engineer|โปรแกรม/i.test(a.role)).sort((a, b) => triLoad(a.id) - triLoad(b.id))[0];
    const who = dev || team.slice().sort((a, b) => triLoad(a.id) - triLoad(b.id))[0];
    return { id: who.id, why: dev ? `งานแก้ระบบ ตรงกับ ${who.role}` : 'งานน้อยที่สุดตอนนี้' };
  }
  const triItem = (k) => inboxItems().find((x) => x.key === k);
  // the part of a title before ':' ("Confirm Location: …"): the screen or module the task is about
  const triMod = (x) => ((/^\s*([^:：]{2,40}?)\s*[:：]/.exec(x.title || '') || [])[1] || '');
  // the filter above the card: only matching items come up (search words, project, type)
  function triMatch(k) {
    const x = triItem(k), f = tri.f;
    if (!x) return !f.q && !f.proj && !f.kind;
    if (f.proj && (x.project || '') !== f.proj) return false;
    if (f.kind && (x.kind || '') !== f.kind) return false;
    if (f.mod && triMod(x) !== f.mod) return false;
    if (f.prio && (x.priority || 'normal') !== f.prio) return false;
    const words = f.q.toLowerCase().split(/\s+/).filter(Boolean);
    const hay = [x.title, x.detail, x.project, x.kind, x.extId].join(' ').toLowerCase();
    return words.every((w) => hay.includes(w));
  }
  const triFiltered = () => !!(tri.f.q.trim() || tri.f.proj || tri.f.kind || tri.f.mod || tri.f.prio);
  const triPending = () => tri.order.filter((k) => !tri.res[k] && triItem(k) && inboxNew(triItem(k)) && triMatch(k));
  const TRI_PRIO = { high: 0, normal: 1, low: 2 };
  function triSort() {
    const by = {
      due: (a, b) => (a.due || '9').localeCompare(b.due || '9'),
      prio: (a, b) => (TRI_PRIO[a.priority] ?? 1) - (TRI_PRIO[b.priority] ?? 1) || (a.due || '9').localeCompare(b.due || '9'),
      new: (a, b) => (b.firstAt || 0) - (a.firstAt || 0),
      proj: (a, b) => (a.project || '~').localeCompare(b.project || '~', 'th') || (a.due || '9').localeCompare(b.due || '9'),
    }[tri.f.sort] || (() => 0);
    const it = (k) => triItem(k) || {};
    tri.order = tri.order.slice().sort((a, b) => by(it(a), it(b)));
  }
  function triEnter() {
    plan.on = false;
    const items = inboxItems().filter(inboxNew).sort((a, b) => (a.due || '9').localeCompare(b.due || '9'));
    Object.assign(tri, { on: true, order: items.map((x) => x.key), titles: Object.fromEntries(items.map((x) => [x.key, x.title])), res: {}, cur: '', pick: undefined, prio: '' });
    Object.assign(tri.f, { q: '', proj: '', kind: '', mod: '', prio: '' });
    triSort();
    ibx.setup = false;
    renderInbox();
  }
  function triExit() { tri.on = false; plan.on = true; renderInbox(); }   // back to the board, the inbox's home
  function triNext() {
    const p = triPending();
    if (tri.cur && p.includes(tri.cur)) return;
    tri.cur = p[0] || '';
    tri.pick = undefined;
    tri.prio = '';
  }
  // give the current item away (id = a teammate, null = nobody yet)
  function triGive(id) {
    const k = tri.cur, x = triItem(k);
    if (!x) return;
    const a = id ? state.agents.get(id) : null;
    tri.res[k] = { kind: 'made', who: a ? a.name : 'ยังไม่มีคนรับ', no: '' };
    send({ t: 'inbox-import', keys: [k], assignee: id || null, priority: tri.prio || x.priority || 'normal', start: !!(id && tri.start), quiet: true, reqId: k });
    chime('done');
    tri.cur = '';
    renderInbox();
  }
  function triRemove() {
    const k = tri.cur;
    if (!k) return;
    tri.res[k] = { kind: 'removed' };
    send({ t: 'inbox-remove', keys: [k] });
    tri.cur = '';
    renderInbox();
  }
  function triSkip() {
    const k = tri.cur;
    if (!k || triPending().length < 2) return;
    tri.order = tri.order.filter((x) => x !== k).concat(k);
    tri.cur = '';
    renderInbox();
  }
  function triMade(msg) {   // the server made it: the ticket number
    if (typeof msg.reqId === 'string' && msg.reqId.startsWith('plan:')) return;   // from the board: the inbox update redraws it
    const k = msg.reqId;
    if (k && tri.res[k] && tri.res[k].kind === 'made') { tri.res[k].no = (msg.made || [])[0] || '—'; if (tri.on) renderTri(); }
  }
  function triClick(e) {
    const b = e.target.closest('[data-tri]');
    if (!b) return;
    const v = b.dataset.tri;
    if (v === 'give') return triGive(tri.pick === undefined ? (triSuggest(triItem(tri.cur)) || {}).id || null : tri.pick);
    if (v === 'skip') return triSkip();
    if (v === 'fclear') { Object.assign(tri.f, { q: '', proj: '', kind: '', mod: '', prio: '' }); tri.cur = ''; return renderTri(); }
    if (v.startsWith('fly:')) return triFly(Number(v.slice(4)));
    if (v === 'remove') return triRemove();
    if (v === 'list') return triExit();
    if (v === 'start') { tri.start = !tri.start; try { localStorage.setItem('ao.ibxStart', tri.start ? '1' : '0'); } catch { /* private mode */ } return renderTri(); }
    if (v.startsWith('prio:')) { tri.prio = v.slice(5); return renderTri(); }
    if (v.startsWith('who:')) {
      const id = v.slice(4) || null;
      if (tri.pick === id && e.detail >= 2) return triGive(id);   // double-click = give it now
      tri.pick = id;
      return renderTri();
    }
    if (v.startsWith('go:')) { const k = v.slice(3); if (triPending().includes(k)) { tri.cur = k; tri.pick = undefined; tri.prio = ''; renderTri(); } }
  }
  function triKey(e) {
    if (!tri.on || !tri.cur || e.target.closest('input, textarea, select') || e.ctrlKey || e.metaKey || e.altKey) return;
    const team = [...state.agents.values()];
    if (/^[1-9]$/.test(e.key) && team[+e.key - 1]) { tri.pick = team[+e.key - 1].id; renderTri(); }
    else if (e.key === 'u' || e.key === 'U') { tri.pick = null; renderTri(); }
    else if (e.key === 'Enter') triGive(tri.pick === undefined ? (triSuggest(triItem(tri.cur)) || {}).id || null : tri.pick);
    else if (e.key === 's' || e.key === 'S') triSkip();
    else if (e.key === 'Delete') triRemove();
    else if (e.key === 'ArrowLeft') triFly(-1);    // the card flies off like a swipe
    else if (e.key === 'ArrowRight') triFly(1);
    else return;
    e.preventDefault();
  }
  function renderTri() {
    const box = $('#ibxTri');
    box.hidden = !tri.on;
    if (!tri.on) return;
    triNext();
    // the filter bar stays put (typing in it keeps focus); only the part under it is redrawn
    if (!$('#triBody')) {
      box.innerHTML = `<div class="tri-f" id="triF"><label class="ibx-q"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="11" cy="11" r="6.5"/><path d="m16 16 4 4"/></svg><input type="search" id="triQ" placeholder="ค้นหางานที่จะคัด" autocomplete="off"></label>
        <select id="triProj" aria-label="โปรเจกต์"></select><select id="triMod" aria-label="หัวข้อ"></select><select id="triKind" aria-label="ประเภท"></select><select id="triPrio" aria-label="ความสำคัญ"></select>
        <select id="triSortSel" aria-label="เรียง"><option value="due">กำหนดส่งก่อน</option><option value="prio">ด่วนก่อน</option><option value="new">มาใหม่ก่อน</option><option value="proj">ตามโปรเจกต์</option></select>
        <span id="triFN"></span></div><div class="tri-body" id="triBody"></div>`;
      const again = () => { tri.cur = ''; tri.pick = undefined; tri.prio = ''; renderTri(); };
      $('#triQ').addEventListener('input', (e) => { tri.f.q = e.target.value; again(); });
      $('#triProj').addEventListener('change', (e) => { tri.f.proj = e.target.value; again(); });
      $('#triKind').addEventListener('change', (e) => { tri.f.kind = e.target.value; again(); });
      $('#triMod').addEventListener('change', (e) => { tri.f.mod = e.target.value; again(); });
      $('#triPrio').addEventListener('change', (e) => { tri.f.prio = e.target.value; again(); });
      $('#triSortSel').addEventListener('change', (e) => { tri.f.sort = e.target.value; try { localStorage.setItem('ao.triSort', tri.f.sort); } catch { /* private mode */ } triSort(); again(); });
    }
    const body = $('#triBody');
    {
      const open = tri.order.map(triItem).filter((x) => x && !tri.res[x.key] && inboxNew(x));
      // a dropdown per field, with counts; one that would offer a single choice stays hidden
      const PRIO_T = { high: 'ด่วน', normal: 'ปกติ', low: 'ไม่รีบ' };
      const opts = (get, key, all, label = (v) => v, order) => {
        const n = new Map();
        for (const x of open) { const v = get(x); if (v) n.set(v, (n.get(v) || 0) + 1); }
        const cur = tri.f[key];
        if (cur && !n.has(cur)) n.set(cur, 0);
        const list = [...n].sort(order || ((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'th')));
        return { many: list.length > 1 || !!cur, html: `<option value="">${all} (${open.length})</option>` + list.map(([v, c]) => `<option value="${esc(v)}"${v === cur ? ' selected' : ''}>${esc(label(v))} (${c})</option>`).join('') };
      };
      for (const [id, o] of [
        ['#triProj', opts((x) => x.project || '', 'proj', 'ทุกโปรเจกต์')],
        ['#triMod', opts(triMod, 'mod', 'ทุกหัวข้อ')],
        ['#triKind', opts((x) => x.kind || '', 'kind', 'ทุกประเภท')],
        ['#triPrio', opts((x) => x.priority || 'normal', 'prio', 'ทุกความสำคัญ', (v) => PRIO_T[v] || v, (a, b) => (TRI_PRIO[a[0]] ?? 1) - (TRI_PRIO[b[0]] ?? 1))],
      ]) {
        const el = $(id);
        if (el.dataset.h !== o.html) { el.innerHTML = o.html; el.dataset.h = o.html; }
        el.hidden = !o.many;
      }
      if ($('#triQ').value !== tri.f.q) $('#triQ').value = tri.f.q;
      $('#triSortSel').value = tri.f.sort;
      const hit = open.filter((x) => triMatch(x.key)).length;
      $('#triFN').innerHTML = triFiltered() ? `ตรง ${hit} จาก ${open.length} <button type="button" class="btn small ghost" data-tri="fclear">ล้าง</button>` : '';
      $('#triF').hidden = !tri.order.length;
    }
    const total = tri.order.length, made = Object.values(tri.res).filter((r) => r.kind === 'made').length;
    const handled = Object.keys(tri.res).length;
    const srcName = (id) => (id === 'clip' ? 'คลิกขวาจากเว็บ' : ((state.inbox.sources || []).find((s) => s.id === id) || {}).name || id);
    const today = new Date().toLocaleDateString('en-CA');
    const queue = tri.order.filter(triMatch).map((k) => {
      const x = triItem(k), r = tri.res[k];
      const st = k === tri.cur ? 'now' : r ? (r.kind === 'removed' ? 'gone' : 'done') : !x || !inboxNew(x) ? 'gone' : '';
      const tag = r ? (r.kind === 'removed' ? 'ลบออก' : `→ ${r.who}${r.no ? ` #${r.no}` : ''}`) : k === tri.cur ? 'ตอนนี้' : x && x.due ? ibxDay(x.due) : '';
      return `<li class="${st}"><button type="button" data-tri="go:${esc(k)}"${st === 'now' || r ? ' disabled' : ''} title="${esc(tri.titles[k] || '')}"><i></i><span>${esc(x ? x.title : tri.titles[k] || '')}</span><small>${esc(tag || (st === 'gone' ? 'ไม่อยู่แล้ว' : ''))}</small></button></li>`;
    }).join('');
    const head = `<div class="tri-top"><div class="tri-bar"><i style="width:${total ? Math.round((handled / total) * 100) : 0}%"></i></div><span>${tri.cur ? `งานที่ ${handled + 1} จาก ${total}` : handled < total && triFiltered() ? `คัดแล้ว ${handled} จาก ${total}` : `ครบ ${total} งาน`} · มอบแล้ว ${made}</span></div>`;
    const x = triItem(tri.cur);
    if (!x && !total) {
      body.innerHTML = `<div class="tri-grid one"><div class="tri-main tri-done"><b>ยังไม่มีงานใหม่ให้คัด</b>
        <p>ดึงงานจากเว็บก่อน: เปิดหน้ารายการงานใน Chrome แล้วกดไอคอน Deskside Office หรือกดปุ่ม ⟳ บนการ์ดเว็บในหน้ารายการ<br>งานใหม่จะมารอให้คัดที่นี่ทีละงาน</p>
        <button type="button" class="btn primary" data-tri="list">กลับไปที่บอร์ด</button></div></div>`;
      return;
    }
    if (!x && triFiltered() && tri.order.some((k) => !tri.res[k] && triItem(k) && inboxNew(triItem(k)))) {
      body.innerHTML = `${head}<div class="tri-grid"><div class="tri-main tri-done"><b>ไม่มีงานที่ตรงตัวกรอง</b><p>ยังเหลืองานอื่นที่ยังไม่ได้คัด</p>
        <button type="button" class="btn primary" data-tri="fclear">ล้างตัวกรอง</button></div><aside class="tri-q"><b>คิว</b><ul>${queue}</ul></aside></div>`;
      return;
    }
    if (!x) {
      body.innerHTML = `${head}<div class="tri-grid"><div class="tri-main tri-done"><b>คัดครบแล้ว</b><p>${made ? `สร้าง ${made} งาน` : 'ไม่มีงานที่สร้าง'}${Object.values(tri.res).some((r) => r.kind === 'removed') ? ` · ลบออก ${Object.values(tri.res).filter((r) => r.kind === 'removed').length}` : ''}</p>
        <button type="button" class="btn primary" data-tri="list">กลับไปที่บอร์ด</button></div><aside class="tri-q"><b>สรุป</b><ul>${queue}</ul></aside></div>`;
      return;
    }
    const sug = triSuggest(x);
    const pick = tri.pick === undefined ? (sug ? sug.id : null) : tri.pick;
    const prio = tri.prio || x.priority || 'normal';
    const team = [...state.agents.values()];
    // the people as the board's column heads (avatar, role, a load bar), so sorting one at a time reads as the same board
    const people = team.map((a, i) => {
      const n = triLoad(a.id);
      const load = n >= 4 ? `งานล้น ${n}` : n ? `ค้าง ${n}` : 'ว่าง';
      return `<button type="button" class="tri-who lane${pick === a.id ? ' on' : ''}${n >= 4 ? ' busy' : ''}${sug && sug.id === a.id ? ' sug' : ''}" data-tri="who:${esc(a.id)}" title="${esc(a.role)}">
        <span class="lane-h"><img src="${avatarURL(a.look)}" alt=""><span><b>${esc(a.name)}</b><small class="role">${esc(a.role || '')}</small></span><kbd>${i + 1}</kbd></span>
        <span class="lane-bar"><i style="width:${Math.min(100, n * 18)}%"></i></span><small>${sug && sug.id === a.id ? `${esc(load)} · AI แนะนำ` : esc(load)}</small></button>`;
    }).join('') + `<button type="button" class="tri-who lane none${pick === null ? ' on' : ''}" data-tri="who:"><span class="lane-h"><span class="bd-av inbox">+</span><span><b>เข้าใหม่</b><small class="role">ยังไม่มีคนรับ</small></span><kbd>U</kbd></span><span class="lane-bar"><i style="width:0"></i></span><small>สร้างไว้ก่อน</small></button>`;
    const sa = sug && state.agents.get(sug.id);
    const pa = pick ? state.agents.get(pick) : null;
    const late = x.due && x.due < today;
    const checks = x.checklist && x.checklist.length ? `checklist ${x.checklist.filter((c) => c.done).length}/${x.checklist.length}` : '';
    const takeTo = pa ? `มอบให้${esc(pa.name)}` : 'สร้าง ยังไม่มีคนรับ';
    body.innerHTML = `${head}<div class="tri-grid"><div class="tri-main">
      <div class="tri-swipe">
      <button type="button" class="tri-rail no" data-tri="fly:-1" title="ไม่เอางานนี้ (←)"><span class="tri-rail-ic">✕</span><b>ไม่เอา</b><kbd>←</kbd></button>
      <div class="tri-stack"><article class="tri-card" id="triCard">
        <span class="tri-stamp no">ไม่เอา</span><span class="tri-stamp yes">เอา · ${takeTo}</span>
        <div class="tri-meta"><i></i>${esc([srcName(x.source), x.project, x.kind].filter(Boolean).join(' · '))}<span class="sp"></span>${x.due ? `<span class="tri-due${late ? ' late' : ''}">${late ? 'เลย' : 'ส่ง'} ${ibxDay(x.due)}</span>` : ''}</div>
        <h3>${esc(x.title)}</h3>
        ${ibxBack(x)}
        ${x.detail ? `<p>${esc(x.detail.slice(0, 520))}${x.detail.length > 520 ? '…' : ''}</p>` : ''}
        <div class="tri-links">${x.url ? `<a href="${esc(x.url)}" target="_blank" rel="noopener">${x.source === 'clip' ? 'เปิดหน้าเดิม' : `เปิดใน ${esc(srcName(x.source))}`} ↗</a>` : ''}${checks ? `<span>${checks}</span>` : ''}</div>
      </article></div>
      <button type="button" class="tri-rail yes" data-tri="fly:1" title="เอางานนี้ (→)"><span class="tri-rail-ic">✓</span><b>เอา</b><small>${takeTo}</small><kbd>→</kbd></button>
      </div>
      <p class="tri-hint"><span>← ปัดซ้าย ไม่เอา</span><span>ปัดขวา ${takeTo} →</span></p>
      <div class="tri-pick">
        ${sa ? `<div class="tri-sug"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3l1.9 5.6L19.5 10l-5.6 1.9L12 17.5l-1.9-5.6L4.5 10l5.6-1.4z"/></svg><b>แนะนำ ${esc(sa.name)}</b><span>${esc(sug.why)} · ตอนนี้มีงาน ${triLoad(sa.id)}</span></div>` : ''}
        <div class="tri-people">${people}</div>
      </div>
      <div class="tri-acts">
        <span class="tri-lbl">ความสำคัญ</span>
        ${[['low', 'ไม่รีบ'], ['normal', 'ปกติ'], ['high', 'ด่วน']].map(([v, t]) => `<button type="button" class="tri-chip${prio === v ? ' on' : ''}" data-tri="prio:${v}">${t}</button>`).join('')}
        <label class="tri-start"><input type="checkbox" class="switch" data-tri="start"${tri.start ? ' checked' : ''}${pick ? '' : ' disabled'}> เริ่มทำทันที</label>
        <span class="sp"></span>
        <button type="button" class="btn ghost" data-tri="remove">ลบออก <kbd>Del</kbd></button>
        <button type="button" class="btn" data-tri="skip"${triPending().length < 2 ? ' disabled' : ''}>ข้ามไปก่อน <kbd>S</kbd></button>
        <button type="button" class="btn primary" data-tri="give">${pa ? `มอบให้${esc(pa.name)}` : 'สร้าง ยังไม่มีคนรับ'} <kbd>Enter</kbd></button>
      </div>
    </div><aside class="tri-q"><b>คิว</b><ul>${queue}</ul></aside></div>`;
    triSwipe($('#triCard'));
  }
  /* swipe the card: right = take it (to the person picked, or the suggestion), left = not wanted (removed; a later pull brings
     it back). Finger or mouse; past a third of the card (or a quick flick) it flies off, else it springs back. */
  const triTake = () => triGive(tri.pick === undefined ? (triSuggest(triItem(tri.cur)) || {}).id || null : tri.pick);
  function triFly(dir) {
    const c = $('#triCard');
    if (!c || c.classList.contains('fly')) return;
    c.classList.add('fly', dir > 0 ? 'go-yes' : 'go-no');
    c.style.transform = `translateX(${dir * 130}%) rotate(${dir * 18}deg)`;
    setTimeout(() => (dir > 0 ? triTake() : triRemove()), 260);
  }
  function triSwipe(card) {
    if (!card) return;
    let x0 = 0, y0 = 0, t0 = 0, dx = 0, on = false, axis = '';
    const set = (v) => {
      card.style.transform = `translateX(${v}px) rotate(${v / 22}deg)`;
      const k = Math.min(1, Math.abs(v) / Math.max(90, card.offsetWidth * 0.33));
      card.style.setProperty('--yes', v > 0 ? k : 0);
      card.style.setProperty('--no', v < 0 ? k : 0);
    };
    card.addEventListener('pointerdown', (e) => {
      if (e.button || e.target.closest('a, button, input')) return;
      on = true; axis = ''; dx = 0; x0 = e.clientX; y0 = e.clientY; t0 = performance.now();
      card.classList.add('drag');
    });
    card.addEventListener('pointermove', (e) => {
      if (!on) return;
      const mx = e.clientX - x0, my = e.clientY - y0;
      if (!axis && Math.hypot(mx, my) > 8) { axis = Math.abs(mx) > Math.abs(my) ? 'x' : 'y'; if (axis === 'x') card.setPointerCapture(e.pointerId); }
      if (axis !== 'x') return;   // up/down = scrolling the page
      e.preventDefault();
      dx = mx;
      set(dx);
    });
    const end = () => {
      if (!on) return;
      on = false;
      card.classList.remove('drag');
      const fast = Math.abs(dx) / Math.max(1, performance.now() - t0) > 0.6 && Math.abs(dx) > 50;
      if (axis === 'x' && (Math.abs(dx) > card.offsetWidth * 0.33 || fast)) return triFly(dx > 0 ? 1 : -1);
      set(0);
    };
    card.addEventListener('pointerup', end);
    card.addEventListener('pointercancel', end);
  }

  function openInbox() {
    const d = inboxDlg();
    ibx.sel.clear();
    // the board is the inbox's home: it opens there unless you were sorting one at a time
    if (!d.open && !tri.on) { plan.on = true; board.open = ''; }
    if (!d.open) d.showModal();
    renderInbox();
  }
  /* ---- the "งานใหม่" chooser: two cards — write a task yourself, or tasks from work sites (how many wait, which site was
     pulled when, whether the extension is connected), plus quick "คัดทีละงาน" / "ดึงทุกเว็บ". Keys 1 / 2, Esc closes. ---- */
  const NP_PEN = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z"/></svg>';
  function newPick(anchor) {
    let pop = $('#newPick');
    if (pop && !pop.hidden && pop.anchorEl === anchor) return closeNewPick();
    if (!pop) {
      pop = document.createElement('div');
      pop.id = 'newPick';
      pop.className = 'np';
      pop.setAttribute('role', 'dialog');
      pop.setAttribute('aria-label', 'งานใหม่');
      document.body.appendChild(pop);
      pop.addEventListener('click', npClick);
    }
    pop.anchorEl = anchor;
    renderNewPick();
    pop.hidden = false;
    placeNewPick();
    setTimeout(() => { document.addEventListener('pointerdown', npOutside, true); document.addEventListener('keydown', npKey, true); });
    const first = pop.querySelector('.np-card');
    if (first) first.focus({ preventScroll: true });
  }
  function closeNewPick() {
    const pop = $('#newPick');
    if (pop) pop.hidden = true;
    document.removeEventListener('pointerdown', npOutside, true);
    document.removeEventListener('keydown', npKey, true);
  }
  function npOutside(e) { const pop = $('#newPick'); if (pop && !pop.contains(e.target) && !(pop.anchorEl && pop.anchorEl.contains(e.target))) closeNewPick(); }
  function npKey(e) {
    const typing = e.target instanceof Element && e.target.closest('input, textarea, select');
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); closeNewPick(); }
    else if (e.key === '1' && !typing) { e.preventDefault(); npDo('manual'); }
    else if (e.key === '2' && !typing) { e.preventDefault(); npDo('inbox'); }
  }
  function placeNewPick() {
    const pop = $('#newPick'), a = pop.anchorEl;
    if (!pop || !a) return;
    const r = a.getBoundingClientRect(), w = pop.offsetWidth, h = pop.offsetHeight;
    if (innerWidth < 600) { pop.style.left = '12px'; pop.style.top = ''; pop.style.bottom = '12px'; pop.classList.add('sheet'); return; }
    pop.classList.remove('sheet');
    pop.style.bottom = '';
    const left = Math.max(12, Math.min(innerWidth - w - 12, r.right - w));
    const below = r.bottom + 10 + h < innerHeight - 8;
    pop.style.left = `${left}px`;
    pop.style.top = `${below ? r.bottom + 10 : Math.max(12, r.top - h - 10)}px`;
    pop.classList.toggle('up', !below);
  }
  function renderNewPick() {
    const pop = $('#newPick');
    if (!pop) return;
    const n = state.inbox ? inboxItems().filter(inboxNew).length : 0;
    const syncs = Object.entries((state.inbox && state.inbox.syncs) || {}).sort((a, b) => b[1].at - a[1].at);
    const srcName = (id) => (((state.inbox && state.inbox.sources) || []).find((s) => s.id === id) || {}).name || id;
    const last = syncs[0] ? `${srcName(syncs[0][0])} ดึงเมื่อ ${ibxAgo(syncs[0][1].at)}` : 'ยังไม่เคยดึงงาน';
    const ext = (state.inbox && state.inbox.ext) || {}, live = !!ext.live;
    const sites = ((state.inbox && state.inbox.sources) || []).filter((s) => s.params.every((p) => p.value)).length;
    pop.innerHTML = `<div class="np-head"><b>งานใหม่</b><span>เพิ่มงานเองหรือดึงจากเว็บงาน</span></div>
      <div class="np-grid">
        <button type="button" class="np-card manual" data-np="manual"><kbd>1</kbd><span class="np-ic">${NP_PEN}</span><b>เขียนงานเอง</b><small>พิมพ์ชื่องานกับรายละเอียด เลือกคนทำ ความสำคัญ และขอดูแผนก่อนได้</small></button>
        <button type="button" class="np-card web" data-np="inbox"><kbd>2</kbd>${n ? `<span class="np-badge">${n}</span>` : ''}<span class="np-ic">${IBX_REFRESH}</span><b>ดึงจากเว็บงาน</b><small>${n ? `${n} งานใหม่รอคัด` : 'ยังไม่มีงานใหม่'} · ${esc(last)}</small>
          <span class="np-conn${live ? ' on' : ''}"><i></i>${live ? `ส่วนเสริมเชื่อมต่อแล้ว · ${sites} เว็บ` : 'ส่วนเสริมไม่ได้เชื่อมต่อ'}</span></button>
      </div>
      <div class="np-foot">
        <button type="button" class="np-mini" data-np="triage"${n ? '' : ' disabled'}>คัดทีละงาน${n ? ` (${n})` : ''}</button>
        <button type="button" class="np-mini gold" data-np="pull"${live ? '' : ' disabled'} title="${live ? 'ให้ส่วนเสริมใน Chrome ดึงงานทุกเว็บที่ตั้งไว้' : 'เปิด Chrome ที่มีส่วนเสริมก่อน'}">ดึงทุกเว็บ</button>
      </div>`;
  }
  function npDo(what) {
    closeNewPick();
    if (what === 'manual') openTicketDialog(null);
    else if (what === 'inbox') openInbox();
    else if (what === 'triage') { openInbox(); triEnter(); }
    else if (what === 'pull') { send({ t: 'inbox-pull' }); toast('ส่วนเสริมกำลังดึงงานทุกเว็บ…'); }
  }
  function npClick(e) { const b = e.target.closest('[data-np]'); if (b && !b.disabled) npDo(b.dataset.np); }
  addEventListener('resize', () => { const pop = $('#newPick'); if (pop && !pop.hidden) placeNewPick(); });
  // the bookmark's fallback: it opened this page as /#inbox=<list>
  function inboxFromHash() {
    if (location.hash === '#inbox') { history.replaceState(null, '', location.pathname + location.search); return openInbox(); }   // the extension's ↗
    const m = /^#inbox=(.+)$/.exec(location.hash);
    if (!m) return;
    history.replaceState(null, '', location.pathname + location.search);
    let j;
    try { j = JSON.parse(decodeURIComponent(m[1])); } catch { return toast('ข้อมูลจากปุ่มดึงงานอ่านไม่ได้', 'error'); }
    if (send({ t: 'inbox-push', key: j.key, source: j.source, data: j.data })) setTimeout(openInbox, 400);   // called after the first snapshot: the socket is open
  }

  const pform = $('#projectForm');
  function openProjectForm(p) {
    state.editingProject = p ? p.id : null;
    $('#projectFormTitle').textContent = p ? `แก้ไข ${p.name}` : 'เพิ่มโปรเจกต์';
    pform.name.value = p ? p.name : '';
    pform.workspace.value = p ? p.path : '';
    pform.create.checked = false;
    pform.testCommand.value = p ? p.testCommand || '' : '';
    pform.autoTest.checked = p ? p.autoTest !== false : true;
    pform.taskLink.value = p ? p.taskLink || '' : '';
    if (!pform.runNote0) pform.runNote0 = $('#runNote').innerHTML;
    $('#runNote').innerHTML = pform.runNote0; $('#runNote').classList.remove('warn');
    const local = !state.client || state.client.local;
    pform.testCommand.disabled = !local;
    svcFill(p ? p.services || [] : [], !local);
    $('#testCmdNote').hidden = local;
    pform.hidden = false; $('#projectList').hidden = true; $('#newProjectBtn').hidden = true; $('#projectFooter').hidden = true;
    pform.name.focus();
  }
  function closeProjectForm() { pform.hidden = true; $('#projectList').hidden = false; $('#newProjectBtn').hidden = false; $('#projectFooter').hidden = false; }
  $('#projectBtn').addEventListener('click', () => { closeProjectForm(); renderProjectList(); $('#projectDialog').showModal(); loadProjectInfo(); });
  $('#newProjectBtn').addEventListener('click', () => openProjectForm(null));
  $('#projectFormCancel').addEventListener('click', () => { closeProjectForm(); if (state.projFromSrv) $('#projectDialog').close(); });
  $('#projectClose').addEventListener('click', () => $('#projectDialog').close());
  $('#projectBrowse').addEventListener('click', async () => {
    const picked = await pickFolder(pform.workspace.value.trim() || null);
    if (picked == null) return;
    pform.workspace.value = picked;
    if (!pform.name.value.trim()) pform.name.value = picked.split(/[\\/]/).filter(Boolean).pop() || '';
    if (!svcRead().length && !$('#runGuess').disabled) guessRun(true);
  });
  pform.addEventListener('submit', (e) => {
    e.preventDefault();
    const activate = e.submitter && e.submitter.value === 'activate';
    if (send({ t: 'save-project', isNew: !state.editingProject, activate, project: { id: state.editingProject, name: pform.name.value, workspace: pform.workspace.value, create: pform.create.checked, testCommand: pform.testCommand.value, autoTest: pform.autoTest.checked, taskLink: pform.taskLink.value, services: svcRead() } })) {
      closeProjectForm();
      if (activate || state.projFromSrv) $('#projectDialog').close();
    }
  });

  /* ================= folder picker ================= */

  function requestDir(msg) {
    return new Promise((resolve) => {
      const reqId = ++state.reqSeq;
      const timer = msg.t === 'model-list' && setTimeout(() => { state.pending.delete(reqId); resolve(null); }, 23000);
      const reply = response => { if (timer) clearTimeout(timer); resolve(response); };
      reply.workPreview = msg.t === 'trace-get' || msg.t === 'diff-get';
      state.pending.set(reqId, reply);
      if (!send({ ...msg, reqId })) { if (timer) clearTimeout(timer); state.pending.delete(reqId); resolve(null); }
    });
  }
  let fdCurrent = null, fdResolve = null;
  const fd = $('#folderDialog');
  async function fdLoad(p) {
    const res = await requestDir({ t: 'list-dir', path: p });
    if (!res) return;
    fdCurrent = res;
    $('#fdPath').value = res.path;
    $('#fdUp').disabled = !res.parent;
    const quick = $('#fdQuick');
    quick.innerHTML = '';
    const mk = (label, target) => { const b = document.createElement('button'); b.type = 'button'; b.textContent = label; b.addEventListener('click', () => fdLoad(target)); quick.appendChild(b); };
    mk('โฮม', res.home);
    mk('โปรเจกต์ที่ใช้อยู่', state.config.workspace);
    res.drives.forEach((d) => mk(d, d));
    const ul = $('#fdList');
    ul.innerHTML = res.error ? `<li class="fd-empty">${esc(res.error)}</li>` : !res.dirs.length ? '<li class="fd-empty">ไม่มีโฟลเดอร์ย่อย</li>' : '';
    for (const d of res.dirs) {
      const li = document.createElement('li');
      li.innerHTML = `<button type="button" class="fd-item">${esc(d)}</button>`;
      li.firstChild.addEventListener('click', () => fdLoad(res.path.replace(/[\\/]+$/, '') + state.config.sep + d));
      ul.appendChild(li);
    }
    ul.scrollTop = 0;
    const tags = [res.isGit ? 'Git repo' : '', res.hasPackage ? 'มี package.json' : ''].filter(Boolean);
    $('#fdInfo').textContent = tags.length ? `โฟลเดอร์นี้: ${tags.join(', ')}` : '';
  }
  function pickFolder(start) { return new Promise((resolve) => { fdResolve = resolve; fd.showModal(); fdLoad(start); }); }
  function fdFinish(v) { const r = fdResolve; fdResolve = null; fd.close(); if (r) r(v); }
  $('#fdUp').addEventListener('click', () => fdCurrent && fdCurrent.parent && fdLoad(fdCurrent.parent));
  $('#fdGo').addEventListener('click', () => fdLoad($('#fdPath').value.trim()));
  $('#fdPath').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); fdLoad($('#fdPath').value.trim()); } });
  $('#fdCancel').addEventListener('click', () => fdFinish(null));
  fd.addEventListener('cancel', (e) => { e.preventDefault(); fdFinish(null); });
  $('#fdPick').addEventListener('click', () => fdCurrent && fdFinish(fdCurrent.path));
  $('#fdNew').addEventListener('click', async () => {
    if (!fdCurrent) return;
    const name = await ask({ title: 'สร้างโฟลเดอร์ใหม่', input: true, placeholder: 'ชื่อโฟลเดอร์', ok: 'สร้าง' });
    if (!name || !name.trim()) return;
    const res = await requestDir({ t: 'make-dir', path: fdCurrent.path, name: name.trim() });
    if (res) fdLoad(res.path);
  });

  /* ================= settings ================= */

  const sdlg = $('#settingsDialog');
  const sform = $('#settingsForm');
  const pField = (k) => sform['p' + k[0].toUpperCase() + k.slice(1)];
  for (const [k, map] of Object.entries(LOOK_SLOTS)) pField(k).innerHTML = opts(map);
  const MF = { chat: 'mfChat', work: 'mfWork', plan: 'mfPlan', light: 'mfLight', sub: 'mfSub' };
  const defaultModel = setupModelSelect(sform.model, sform.effort, sform.modelCustom, rows => {
    for (const name of Object.values(MF)) fillKindModel(sform[name], sform[name].value, rows);
  });
  const textPicker = setupModelSelect(sform.textModel, sform.textEffort, sform.textCustom);
  const officeChooser = makeChooser({
    name: 'officeVendor', pick: $('#officeAiPick'), panel: $('#officeAiPanel'), via: $('#officeAiVia'), gate: $('#officeAiGate'), box: $('#officeAiModel'),
    picker: setupModelSelect(sform.officeModel, sform.officeEffort, sform.officeCustom), effort: sform.officeEffort, write: sform.officeWrite, note: $('#officeAiNote'),
    claudeModel: false,   // the Claude card right below holds Claude's model
    onChange: (p) => { if (p) $('#officeAiCard').dataset.kind = aiKind(p); },
  });
  // บัญชี AI: one block per CLI, its accounts, who is signed in, and which one the office uses
  function renderAccounts() {
    const box = $('#aiAccList');
    if (!box || !state.accounts) return;
    box.innerHTML = Object.entries(state.accounts).map(([p, v]) => `<div class="acc-prov ai-k-${aiKind(p)}">
      <div class="acc-h">${aiLogo(p, 'lg')}<span class="acc-t"><b>${esc(aiName(p))}</b><small>${esc(aiSub(p))}</small></span>${v.multi ? `<button type="button" class="btn small ghost" data-acc="add" data-p="${p}">เพิ่มบัญชี</button>` : ''}</div>
      <ul>${v.accounts.map((a) => {
        const on = v.active === a.id, pend = v.pending === a.id;
        const d = `data-p="${p}" data-id="${esc(a.id)}"`;
        const who = pend ? 'รอ Sign in ในหน้าต่างที่เปิดขึ้น…' : a.loggedIn ? a.email || a.method || 'Sign in แล้ว' : a.error || 'ยังไม่ Sign in';
        const init = a.loggedIn ? (a.email || a.name || aiName(p))[0].toUpperCase() : '';
        return `<li class="acc-row${on ? ' on' : ''}${a.loggedIn ? ' in' : ''}">
          <span class="acc-av${init ? '' : ' off'}">${esc(init)}</span>
          <span class="acc-who"><b title="${esc(who)}">${esc(who)}</b><small>${a.main ? 'บัญชีหลักในเครื่อง' : esc(a.name || 'บัญชีเพิ่มเติม')}${a.loggedIn && a.plan ? `<em class="plan">${esc(a.plan)}</em>` : ''}</small></span>
          ${on ? '<span class="acc-on">ใช้อยู่</span>' : v.multi && a.loggedIn ? `<button type="button" class="btn small" data-acc="use" ${d}>ใช้บัญชีนี้</button>` : ''}
          ${pend ? `<button type="button" class="btn small ghost" data-acc="cancel" ${d}>ยกเลิก</button>` : a.loggedIn ? (p === 'gemini' ? '' : `<button type="button" class="btn small ghost" data-acc="signout" ${d}>Sign out</button>`) : a.missing ? '' : `<button type="button" class="btn small ai-signin" data-acc="signin" ${d}>Sign in</button>`}
          ${!a.main && !on ? `<button type="button" class="btn small ghost danger" data-acc="remove" ${d}>ลบ</button>` : ''}
        </li>`;
      }).join('')}</ul></div>`).join('');
  }
  $('#aiAccList').addEventListener('click', async (e) => {
    const b = e.target.closest('[data-acc]');
    if (!b) return;
    const op = b.dataset.acc, provider = b.dataset.p, id = b.dataset.id, a = id && state.accounts[provider].accounts.find((x) => x.id === id);
    if (op === 'add') {
      const name = await ask({ title: `เพิ่มบัญชี ${aiName(provider)}`, text: 'ตั้งชื่อไว้แยกบัญชี แล้วหน้าต่าง Sign in จะเปิดขึ้น', input: true, placeholder: 'เช่น งาน, ส่วนตัว', ok: 'เพิ่มและ Sign in' });
      if (name !== null && name !== undefined && name !== false) send({ t: 'ai-account', op, provider, name: String(name).trim() });
      return;
    }
    if (op === 'signout' && !(await ask({ title: `Sign out ${aiName(provider)}?`, text: a.main ? 'นี่คือบัญชีหลักในเครื่อง CLI ที่เปิดใน terminal จะออกจากระบบด้วย' : 'พนักงานที่ใช้บัญชีนี้จะทำงานไม่ได้จนกว่าจะ Sign in ใหม่', ok: 'Sign out', danger: true }))) return;
    if (op === 'remove' && !(await ask({ title: `ลบบัญชี ${a.name || ''}?`, text: 'ข้อมูล Sign in ของบัญชีนี้ในเครื่องจะถูกลบ', ok: 'ลบ', danger: true }))) return;
    if (op === 'use' && !(await ask({ title: `ใช้บัญชีนี้กับ ${aiName(provider)}?`, text: provider === 'claude' ? 'พนักงานที่ใช้ Claude จะเริ่มบทสนทนาใหม่ในงานถัดไป โควตาที่แสดงจะเป็นของบัญชีนี้' : 'งานถัดไปของพนักงานที่ใช้ตัวนี้จะใช้บัญชีนี้', ok: 'สลับบัญชี' }))) return;
    send({ t: 'ai-account', op, provider, id });
  });
  function accountsChanged() {
    renderAccounts();
    if (sdlg.open) officeChooser.refresh();
    if (afDlg.open) afChooser.refresh();
    if (form.closest('dialog')?.open) fillAgentProviders(form.provider.value);
  }

  // first start: pick the office AI (cards), then its model
  const afDlg = $('#aiFirstDialog'), afForm = $('#aiFirstForm');
  let aiAsked = false;
  const afGo = afForm.querySelector('.af-go');
  const afChooser = makeChooser({
    name: 'aiVendor', pick: $('#aiFirstPick'), panel: $('#aiFirstPanel'), via: $('#aiFirstVia'), gate: $('#aiFirstGate'), box: $('#aiFirstModel'),
    picker: setupModelSelect(afForm.model, afForm.effort, afForm.modelCustom), effort: afForm.effort, write: afForm.write, note: $('#aiFirstNote'),
    onChange: (p) => {
      if (p) afDlg.dataset.kind = aiKind(p); else delete afDlg.dataset.kind;
      const hero = $('#aiFirstHero'), want = p ? aiKind(p) : '';
      if (hero.dataset.k !== want) { hero.dataset.k = want; hero.innerHTML = p ? aiLogo(p, 'xl') : ''; }
      afGo.disabled = !afChooser || !afChooser.ready();
      const g = p && afChooser ? afChooser.gate() : '';
      afGo.textContent = !p ? 'เลือก AI ก่อน' : afChooser.ready() ? 'เริ่มใช้' : g === 'missing' ? 'ติดตั้งก่อน' : 'Sign in ก่อน';
    },
  });
  function askOfficeAI() {
    if (aiAsked || !state.config || state.config.ai || (state.client && state.client.local === false) || afDlg.open) return;
    aiAsked = true;
    const st = state.config.settings || {};
    afChooser.open(null, { provider: 'claude', model: st.model || '' , effort: st.effort || '' });
    send({ t: 'ai-account', op: 'refresh' });   // signed in from a terminal since the server started: the cards open
    afDlg.showModal();
  }
  afForm.addEventListener('submit', (e) => {
    e.preventDefault();
    if (!afChooser.ready()) return;
    const v = afChooser.value();
    if (state.config.providers[v.provider].required && !v.model) return toast('เลือกโมเดลก่อน', 'error');
    if (send({ t: 'office-ai', ai: v })) afDlg.close();
  });
  function fillKindModel(sel, value, rows = []) {
    sel.replaceChildren(new Option('ตามโมเดลของแต่ละคน', ''));
    for (const row of rows) if (row.id) sel.add(new Option(row.label, row.id));
    if (value && !rows.some(r => r.id === value)) sel.add(new Option(value, value));
    sel.value = value;
  }
  const PERM_NOTE = {
    acceptEdits: 'สร้างและแก้ไฟล์ได้เอง คำสั่ง Bash รันได้เฉพาะที่อยู่ในรายการอนุญาตด้านล่าง',
    default: 'อ่านไฟล์ได้ แต่แก้ไฟล์หรือรันคำสั่งได้เฉพาะที่อยู่ในรายการอนุญาต',
    plan: 'อ่านโค้ดและเสนอแผนอย่างเดียว เหมาะกับให้ช่วยคิดก่อนลงมือ',
    bypassPermissions: 'ระวัง: พนักงานรันคำสั่งใดก็ได้ในเครื่องคุณโดยไม่ถาม ใช้เฉพาะในเครื่องหรือ container ที่แยกไว้',
  };
  const playerLook = () => ({ shirt: sform.pShirt.value, hair: sform.pHair.value, skin: sform.pSkin.value, suit: sform.pSuit.value, eyes: sform.pEyes.value, art: jsonOr(sform.pArt.value), photo: sform.pPhoto.value, ...Object.fromEntries(Object.keys(LOOK_SLOTS).map((k) => [k, pField(k).value])) });
  const previewMe = () => {
    const look = playerLook();
    $('#meAvatar').src = avatarURL(look);
    $('#meFigure').src = Office.figure(look, 96, 168);
    $('#meLookSum').textContent = lookSummary(look);
  };
  $('#meLookBtn').addEventListener('click', () => openDressing({ title: sform.playerName.value.trim() || 'ตัวคุณ', look: playerLook(), onApply: (look) => { lookToFields(look, pField); previewMe(); } }));
  sform.pAnimal.addEventListener('change', () => animalPicked(sform.pAnimal, sform.pSkin));
  [sform.pShirt, sform.pHair, sform.pSkin, ...Object.keys(LOOK_SLOTS).map(pField)].forEach((el) => { el.addEventListener('input', previewMe); el.addEventListener('change', previewMe); });
  function roomRow(r) {
    const li = document.createElement('li');
    li.className = 'room-row';
    li.dataset.id = r.id || '';
    const count = [...state.agents.values()].filter((a) => a.room === r.id).length;
    li.innerHTML = `<input type="color" value="${esc(r.color)}" aria-label="สีพื้น"><input type="text" value="${esc(r.name)}" maxlength="30" aria-label="ชื่อห้อง" placeholder="ชื่อห้อง"><span class="room-count">${count ? `${count} คน` : 'ว่าง'}</span><button type="button" class="btn small ghost danger">ลบ</button>`;
    li.querySelector('button').addEventListener('click', () => { if ($('#roomList').children.length <= 1) return toast('ต้องมีอย่างน้อยหนึ่งห้อง', 'error'); li.remove(); });
    return li;
  }
  function updatePermNote() {
    $('#permNote').textContent = PERM_NOTE[sform.permissionMode.value] || '';
    $('#permNote').classList.toggle('warn', sform.permissionMode.value === 'bypassPermissions');
  }
  const setSecs = $$('.set-sec', sform);
  let setCurrent = sessionStorage.getItem('ao.setSec') || 'me';
  const SET_IC = { lang: 'globe', me: 'user', office: 'building', ai: 'bot', model: 'chip', reach: 'layers', perm: 'shield', flow: 'workflow', auto: 'timer', notify: 'bell', cal: 'calendar', editor: 'code', mobile: 'smartphone', lock: 'lock', display: 'monitor', sound: 'volume', voice: 'mic', help: 'keyboard', about: 'help' };
  // grouped by what you come to change (18 ธ.ค. 2026, docs/ui.md "ตั้งค่า"): a search box, and the current value under some titles
  $('#setNav').insertAdjacentHTML('beforeend', '<input type="search" class="set-search" id="setSearch" placeholder="ค้นหาการตั้งค่า" aria-label="ค้นหาการตั้งค่า" autocomplete="off" spellcheck="false">'
    + setSecs.map((s) => (s.dataset.group ? `<div class="set-nav-g">${esc(s.dataset.group)}</div>` : '') + `<button type="button" data-sec="${s.dataset.sec}"><span class="sn-ico">${ic(SET_IC[s.dataset.sec] || 'dot')}</span><span class="sn-t"><span>${esc(s.dataset.title)}</span><small class="sn-sum" hidden></small></span></button>`).join(''));
  const optText = (sel) => (sel && sel.selectedOptions[0] ? sel.selectedOptions[0].textContent.replace(/\s*\(.*\)\s*$/, '').trim() : '');
  const SET_SUM = {
    lang: () => optText(sform.lang),
    ai: () => (state.config && state.config.ai ? aiName(state.config.ai.provider) : 'Claude'),
    perm: () => optText(sform.permissionMode),
    notify: () => { const on = [sform.notify.checked && 'บนจอ', $('#pushOn').checked && 'มือถือ', $('#mailOn') && $('#mailOn').checked && 'อีเมล'].filter(Boolean); return on.length ? on.join(' · ') : 'ปิดอยู่'; },
    cal: () => (state.calendar && state.calendar.configured ? 'เชื่อมแล้ว' : 'ยังไม่เชื่อม'),
    mobile: () => ($('#remoteEnabled').checked ? 'มือถือเข้าได้' : 'ปิดอยู่'),
    display: () => optText(sform.quality),
  };
  function renderSetSums() {
    for (const [id, f] of Object.entries(SET_SUM)) {
      const el = $(`#setNav button[data-sec="${id}"] .sn-sum`);
      let v = '';
      try { v = f() || ''; } catch { /* a field not filled yet */ }
      if (el) { el.textContent = v; el.hidden = !v; }
    }
  }
  sform.addEventListener('change', () => setTimeout(renderSetSums));
  // search: every word typed must be in the section (its title, description, labels, hints and choices)
  const setQuery = () => $('#setSearch').value.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const secMatch = (s, q) => { const t = `${s.dataset.title} ${s.dataset.desc} ${s.textContent}`.toLowerCase(); return q.every((w) => t.includes(w)); };
  function filterSet() {
    const q = setQuery();
    let lastG = null, gHas = false, first = null;
    for (const el of $('#setNav').children) {
      if (el.classList.contains('set-nav-g')) { if (lastG) lastG.hidden = !gHas; lastG = el; gHas = false; continue; }
      if (el.tagName !== 'BUTTON') continue;
      const ok = !q.length || secMatch(setSecs.find((s) => s.dataset.sec === el.dataset.sec), q);
      el.hidden = !ok;
      if (ok) { gHas = true; first = first || el.dataset.sec; }
    }
    if (lastG) lastG.hidden = !gHas;
    $('#setNav').classList.toggle('no-hit', !!q.length && !first);
    return first;
  }
  $('#setSearch').addEventListener('input', () => { const first = filterSet(); if (!first) $$('.set-hit', sform).forEach((x) => x.classList.remove('set-hit')); if (first && setQuery().length && !secMatch(setSecs.find((s) => s.dataset.sec === setCurrent), setQuery())) showSet(first); else if (first) showSet(setCurrent); });
  $('#setSearch').addEventListener('keydown', (e) => {
    if (e.key === 'Enter') { e.preventDefault(); const first = filterSet(); if (first) showSet(first); }
    if (e.key === 'Escape' && e.target.value) { e.preventDefault(); e.stopPropagation(); e.target.value = ''; filterSet(); }
  });
  // with a search: bring the first matching setting into view and mark it for a moment
  function markSetHit(sec) {
    const q = setQuery();
    $$('.set-hit', sform).forEach((x) => x.classList.remove('set-hit'));
    if (!q.length) return;
    const hit = $$('.set-row, label, .set-card-h, summary, .about-app', sec).find((x) => x.offsetParent && q.every((w) => x.textContent.toLowerCase().includes(w)));
    if (!hit) return;
    hit.classList.add('set-hit');
    hit.scrollIntoView({ block: 'center' });
    setTimeout(() => hit.classList.remove('set-hit'), 1800);
  }
  function showSet(id) {
    if (!setSecs.some((s) => s.dataset.sec === id)) id = 'me';
    setCurrent = id;
    sessionStorage.setItem('ao.setSec', id);
    for (const s of setSecs) s.hidden = s.dataset.sec !== id;
    $$('#setNav button').forEach((b) => b.setAttribute('aria-current', b.dataset.sec === id ? 'true' : 'false'));
    const sec = setSecs.find((s) => s.dataset.sec === id);
    $('#setTitle').textContent = sec.dataset.title;
    $('#setDesc').textContent = sec.dataset.desc || '';
    $('#setBody').scrollTop = 0;
    const nb = $(`#setNav button[data-sec="${id}"]`);
    if (nb && nb.scrollIntoView) nb.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    markSetHit(sec);
    if (id === 'lock') renderLockSet();
    if (id === 'display') {
      for (const input of sform.office25Style) Office.previewOffice(input.nextElementSibling, input.value);
      for (const input of sform.office3dStyle) Office.previewOffice(input.nextElementSibling, input.value, true);
      for (const input of sform.character25Style) Office.previewCharacter25(input.nextElementSibling, input.value);
    }
  }
  $$('#setNav button').forEach((b) => b.addEventListener('click', () => showSet(b.dataset.sec)));
  $('#settingsX').addEventListener('click', () => sdlg.close());
  // settings → ทั่วไป: the hours the stale-conversation reset runs, in words
  function nightNote() {
    const on = sform.nightOn.checked, a = sform.nightFrom.value || '18:00', b = sform.nightUntil.value || '06:00';
    $$('.night-times input').forEach((i) => { i.disabled = !on; });
    $('#nightNote').textContent = !on ? 'ปิดอยู่: บทสนทนาจะไม่ถูกล้างเองตามเวลา (ยังเริ่มใหม่เมื่อแคชหมดได้ถ้าเปิด "เริ่มบทสนทนาใหม่เมื่อแคชหมด" ในหมวดความจำและค่าใช้จ่าย)'
      : a === b ? 'ล้างได้ทั้งวัน (เวลาเริ่มกับเวลาจบเท่ากัน)' : `ทำงานทุกวัน ${a}–${b} น.${a > b ? ' (ข้ามเที่ยงคืน)' : ''} เช็กทุก 5 นาที`;
  }
  for (const n of ['nightOn', 'nightFrom', 'nightUntil']) sform[n].addEventListener('input', nightNote);
  /* email when a permission waits too long: its own save (the App Password stays on the server, data/mail.json) */
  const MAIL_TO = '';   // no address in the code: the one you save lives in data/mail.json only
  function renderMail() {
    const m = state.mail, card = $('#mailCard');
    if (!card) return;
    if (!m) { card.innerHTML = '<p class="set-hint">ตั้งค่าอีเมลได้จากคอมเครื่องนี้เท่านั้น</p>'; return; }
    $('#mailOn').checked = m.on;
    $('#mailTo').value = m.to || MAIL_TO;
    $('#mailUser').value = m.user || '';
    const dl = $('#mailDelay'), dv = String(m.delayMin || 10);
    if (![...dl.options].some((o) => o.value === dv)) dl.add(new Option(`${dv} นาที`, dv));
    dl.value = dv;
    $('#mailBlocked').checked = m.blocked !== false;
    const rv = $('#mailReview'), rvv = String(m.reviewMin || 0);
    if (![...rv.options].some((o) => o.value === rvv)) rv.add(new Option(`${rvv} นาที`, rvv));
    rv.value = rvv;
    $('#mailPass').value = '';
    $('#mailPass').placeholder = m.hasPass ? 'บันทึกไว้แล้ว (วางใหม่ถ้าต้องการเปลี่ยน)' : '16 ตัวอักษร';
    mailStatus();
  }
  // follows what is on screen (the switch and fields), and says when that is not saved yet
  function mailStatus() {
    const m = state.mail, f = mailForm(), el = $('#mailStatus');
    const okMail = (s) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s || '');
    const full = okMail(f.to) && okMail(f.user) && (m.hasPass || !!f.pass);
    // the suggested address that fills an empty "to" is not a change by itself
    const dirty = !!f.pass || f.on !== m.on || f.to !== (m.to || MAIL_TO) || f.user !== m.user || f.delayMin !== m.delayMin || f.blocked !== (m.blocked !== false) || f.reviewMin !== (m.reviewMin || 0);
    const [st, text] = !f.on ? ['off', 'ปิดอยู่'] : !full ? ['warn', 'ยังตั้งค่าไม่ครบ: ต้องมีอีเมลผู้รับ, Gmail ที่ใช้ส่ง และ App Password'] : ['on', `เปิดอยู่: ส่งไปที่ ${f.to} เมื่อ${[`รออนุญาตเกิน ${f.delayMin} นาที`, f.blocked && 'งานติดปัญหา', f.reviewMin && `งานรอตรวจเกิน ${f.reviewMin >= 60 ? `${f.reviewMin / 60} ชั่วโมง` : `${f.reviewMin} นาที`}`].filter(Boolean).join(', ')}`];
    el.dataset.st = dirty ? 'warn' : st;
    el.textContent = text + (dirty ? ' · ยังไม่ได้บันทึก' : '');
  }
  for (const id of ['#mailOn', '#mailTo', '#mailUser', '#mailPass', '#mailDelay', '#mailBlocked', '#mailReview']) if ($(id)) $(id).addEventListener(['#mailOn', '#mailDelay', '#mailBlocked', '#mailReview'].includes(id) ? 'change' : 'input', () => state.mail && mailStatus());
  const mailForm = () => ({ on: $('#mailOn').checked, to: $('#mailTo').value, user: $('#mailUser').value, delayMin: Number($('#mailDelay').value), blocked: $('#mailBlocked').checked, reviewMin: Number($('#mailReview').value), ...($('#mailPass').value.trim() ? { pass: $('#mailPass').value } : {}) });
  if ($('#mailSave')) {
    // the password goes once and the box empties (the placeholder then says it is saved)
    const mailSave = () => { send({ t: 'mail-set', mail: mailForm() }); $('#mailPass').value = ''; };
    $('#mailSave').addEventListener('click', mailSave);
    // test with what is on screen: save first, then send
    $('#mailTest').addEventListener('click', () => { mailSave(); send({ t: 'mail-test' }); toast('กำลังส่งอีเมลทดสอบ…'); });
  }

  // settings → ความจำและค่าใช้จ่าย: skills and connectors only when a run needs them, the chat rules in full every N messages
  let reachData = null;
  const REACH_RUN = 25;   // the example conversation the rules line counts with
  function reachHow() {
    const li = (t) => `<li>${t}</li>`;
    const d = reachData || {}, n = (d.skills || []).length;
    const sk = sform.skills.value;
    $('#reachSkillsHow').innerHTML = (sk === 'auto' ? [
      `พนักงานเห็นแค่ชื่อ skill${n ? ` ${n} ตัว` : ''} ในบทสนทนา ไม่มีคำอธิบายยาวๆ`,
      'งานตรงกับ skill ไหน พนักงานเปิดคู่มือเองด้วยเครื่องมือ skill ของออฟฟิศ เสีย token เฉพาะคู่มือที่เปิด',
      'พิมพ์ <code>/ชื่อ skill</code> ในข้อความ เช่น <code>/frontend-design</code> = โหลด skill ทั้งหมดให้ในรอบนั้น',
      'เปิดกลางบทสนทนาแล้วแคชไม่หาย เขียนเพิ่มราว 10k token ครั้งเดียว',
    ] : sk === 'all' ? [
      'ทุกบทสนทนามีรายการ skill เต็ม ราว 14k token ถูกอ่านซ้ำทุกครั้งที่ AI คิด',
      'เหมาะเมื่อพนักงานใช้ skill เกือบทุกงาน',
    ] : [
      'พนักงานไม่มี skill เลย พิมพ์ <code>/ชื่อ skill</code> ก็ไม่โหลด',
    ]).map(li).join('');
    $('#reachSkillsMore').hidden = sk === 'off' || !n;
    const cn = sform.connectors.value;
    sform.connectorWords.closest('label').hidden = cn !== 'auto';
    const seen = (d.connectors || []).length ? `connector ในบัญชีนี้: ${esc(d.connectors.join(', '))}` : 'ยังไม่รู้ว่าบัญชีนี้เชื่อม connector อะไรไว้ (รู้หลังพนักงานเปิดใช้ครั้งแรก)';
    $('#reachConn').innerHTML = (cn === 'auto' ? 'เปิดเฉพาะรอบที่มีคำในช่องด้านบน รอบอื่นไม่มี connector เปิดกลางบทสนทนาแล้วแคชไม่หาย · ' : cn === 'all' ? 'ทุกรอบมี connector ราว 4k token · ' : 'พนักงานใช้ Gmail, Drive ฯลฯ ไม่ได้เลย · ') + seen;
    const every = Math.min(50, Math.max(1, Math.round(Number(sform.rulesEvery.value)) || 10));
    const full = (d.rules && d.rules.full) || 1800, brief = (d.rules && d.rules.brief) || 70;
    const fulls = Math.ceil(REACH_RUN / every), now = fulls * full + (REACH_RUN - fulls) * brief, before = REACH_RUN * full;
    const k = (x) => x.toLocaleString('th-TH');
    $('#reachRulesHow').innerHTML = [
      `กฎเต็มยาว ${k(full)} ตัวอักษร ข้อความระหว่างกลางส่งบรรทัดสั้น ${k(brief)} ตัวอักษรแทน กฎเดิมยังอยู่ในบทสนทนาและใช้ทุกข้อความ`,
      every === 1 ? 'ตอนนี้ = ส่งเต็มทุกข้อความแบบเดิม' : `แชท ${REACH_RUN} ข้อความ: กฎซ้ำในบทสนทนา ${k(now)} ตัวอักษร จาก ${k(before)} (ส่งเต็ม ${fulls} ครั้ง)`,
      'ส่งเต็มเสมอเมื่อเริ่มบทสนทนาใหม่ (ล้างความจำ แคชหมด รีสตาร์ตแอป) เปิด/ปิด Caveman หรือเปลี่ยนคนในทีม',
      'ยิ่งห่าง ยิ่งประหยัด แต่บทสนทนายาวมาก AI อาจลืมเขียน [[LOG]] ถ้าเห็นแบบนั้นให้ลดตัวเลขลง 1 = ทุกข้อความแบบเดิม',
      'ไม่ใช้กับการโทร แชทที่ชวนเพื่อน และงาน (ticket) ซึ่งส่งกฎเต็มทุกครั้ง',
    ].map(li).join('');
  }
  function reachFill(st) {
    sform.skills.value = st.skills || 'auto';
    sform.connectors.value = st.connectors || 'auto';
    sform.connectorWords.value = (st.connectorWords || []).join(', ');
    sform.rulesEvery.value = String(st.rulesEvery || 10);
    reachHow();
    requestDir({ t: 'reach-info' }).then((d) => {
      if (!d) return;
      reachData = d;
      $('#reachSkills').innerHTML = d.skills.map((s) => `<span class="reach-chip" title="${esc(s.desc || '')}">${esc(s.name)}${s.used ? `<small>เปิด ${s.used} ครั้ง</small>` : ''}</span>`).join('');
      $('#reachBuiltin').textContent = d.builtin.length ? `skill ในตัว Claude Code เรียกได้ด้วย /ชื่อ เท่านั้น: ${d.builtin.join(', ')}` : '';
      reachHow();
    });
  }
  sform.skills.addEventListener('change', reachHow);
  sform.connectors.addEventListener('change', reachHow);
  sform.rulesEvery.addEventListener('input', reachHow);

  function showTextAI(value = '', effort = '') {
    const p = sform.textProvider.value;
    if (p) textPicker.set(p, value, effort);
    else textPicker.clear();
  }
  sform.textProvider.addEventListener('change', () => showTextAI());
  function openSettings(focus) {
    const st = state.config.settings;
    const cal = state.calendar;
    sform.calUrl.value = '';
    sform.calUrl.placeholder = cal.configured ? `เชื่อมแล้ว (${cal.source}) วางลิงก์ใหม่ถ้าต้องการเปลี่ยน` : 'https://outlook.office365.com/owa/calendar/…/calendar.ics';
    sform.calDays.value = String(cal.days || 7);
    sform.calRefresh.value = String(cal.refreshMin || 10);
    $('#calStatus').textContent = cal.configured ? (cal.error ? `เชื่อมแล้ว แต่ซิงค์ล่าสุดไม่สำเร็จ: ${cal.error}` : `เชื่อมแล้ว มี ${cal.events.length} นัดในช่วงที่ดึงมา`) : 'นัดจาก Outlook จะขึ้นในแท็บปฏิทิน ป้ายมุมจอ และจอในห้องประชุมของออฟฟิศ';
    $('#calDisconnect').hidden = !cal.configured;
    calClear = false;
    renderMail();
    renderInstall();
    renderPush();
    const local = !state.client || state.client.local;
    $('#quitCard').hidden = !local;
    $('#remoteEnabled').closest('label').hidden = !local;
    $('#remoteAwake').closest('label').hidden = !local;
    $('#tsServe').closest('label').hidden = !local;
    voiceCardLocal(local);
    if (local) { $('#remoteBody').innerHTML = $('#tsBody').innerHTML = '<p class="remote-note">กำลังโหลด…</p>'; send({ t: 'remote-info' }); send({ t: 'ts-info' }); send({ t: 'voice-info' }); }
    else $('#remoteBody').innerHTML = $('#tsBody').innerHTML = '<p class="remote-note">คุณกำลังใช้จากอุปกรณ์อื่น ตั้งค่านี้ได้จากคอมเท่านั้น</p>';
    $('#setSearch').value = '';
    filterSet();
    showSet(focus === 'cal' ? 'cal' : focus === 'install' ? 'mobile' : focus === 'help' ? 'help' : focus === 'ai' ? 'ai' : setCurrent);
    if (focus === 'cal') setTimeout(() => sform.calUrl.focus(), 50);
    const pl = state.config.player;
    sform.playerName.value = pl.name;
    lookToFields(pl.look, pField);
    sform.charStyle.value = state.config.office.charStyle || 'normal';
    sform.officeLook.value = state.config.office.look || 'classic';
    sform.officeSurround.value = state.config.office.surround || '';
    previewMe();
    $('#officeAiCard').hidden = !local;
    const oa = state.config.ai;
    officeChooser.open(oa || { provider: 'claude' });
    $('#aiAccCard').hidden = !local;
    renderAccounts();
    if (local) send({ t: 'ai-account', op: 'refresh' });

    $('#textAiCard').hidden = !local;
    const shared = state.config.textAI;
    const apis = Object.entries(state.config.providers).filter(([, v]) => v.http);
    sform.textProvider.innerHTML = opts({ '': 'Claude Code', ...Object.fromEntries(apis.map(([k, v]) => [k, v.label + ' · ' + v.host])) }, shared?.provider || '');
    showTextAI(shared?.model, shared?.effort);
    for (const [k, name] of Object.entries(MF)) fillKindModel(sform[name], (st.modelFor || {})[k] || '');
    defaultModel.set('claude', st.model || '', st.effort || '');
    sform.cheapMeetings.checked = st.cheapMeetings !== false;
    sform.newsAuto.checked = st.newsAuto !== false;
    sform.askPermission.checked = st.askPermission !== false;
    sform.chrome.checked = !!st.chrome;
    sform.planFirst.checked = !!st.planFirst;
    sform.askFirst.checked = st.askFirst !== false;    sform.coldReset.checked = st.coldReset !== false;    sform.autoCompact.checked = st.autoCompact === true;    sform.caveman.checked = st.caveman !== false;    sform.peerReview.checked = st.peerReview !== false;
    sform.approveSplit.checked = st.approveSplit !== false;
    reachFill(st);
    const nr = st.nightReset || { on: true, from: '18:00', until: '06:00' };
    sform.nightOn.checked = nr.on !== false; sform.nightFrom.value = nr.from; sform.nightUntil.value = nr.until;
    nightNote();
    sform.officeName.value = state.config.office.name;
    if (window.I18N) { sform.lang.innerHTML = (window.I18N_READY || ['th']).map((l) => `<option value="${l}">${I18N.langs[l].name}</option>`).join(''); sform.lang.value = I18N.lang; }
    sform.permissionMode.value = st.permissionMode;
    sform.allowedTools.value = (st.allowedTools || []).join('\n');
    sform.editorCommand.value = st.editorCommand || 'code';
    updatePermNote();
    sform.quality.value = display.quality;
    sform.office25Style.value = Office.office25;
    sform.office3dStyle.value = Office.office3d;
    sform.character25Style.value = Office.character25;
    sform.weather.value = display.weather;
    if (window.I18N) sform.voiceLang.innerHTML = Object.values(I18N.langs).map((l) => `<option value="${l.voice}">${l.name}</option>`).join('');
    sform.voiceLang.value = voice.lang;
    sform.voiceAuto.checked = voice.autoSend;
    sform.ttsOn.checked = tts.on;
    sform.talkOn.checked = talk.enabled;
    sform.standupOn.checked = standupOn();
    sform.wrapOn.checked = wrapOn();
    sform.showFps.checked = display.showFps;
    sform.sfx.checked = display.sfx;
    sform.notify.checked = display.notify && !!window.Notification && Notification.permission === 'granted';
    $('#qualityNote').textContent = QUALITY_NOTE[display.quality];
    const ul = $('#roomList');
    ul.innerHTML = '';
    state.config.rooms.forEach((r) => ul.appendChild(roomRow(r)));
    renderSetSums();
    sdlg.showModal();
  }
  sform.permissionMode.addEventListener('change', updatePermNote);
  $('#addRoomBtn').addEventListener('click', () => {
    const palette = ['#7fa66b', '#c47a5a', '#6b8fc4', '#b0739e', '#c9a43a', '#5aa7a0'];
    const row = roomRow({ id: '', name: '', color: palette[$('#roomList').children.length % palette.length] });
    $('#roomList').appendChild(row);
    row.querySelector('input[type=text]').focus();
  });
  $('#settingsBtn').addEventListener('click', () => openSettings());
  let calClear = false;
  $('#calDisconnect').addEventListener('click', () => {
    calClear = true;
    $('#calDisconnect').hidden = true;
    $('#calStatus').textContent = 'จะเลิกเชื่อมปฏิทินเมื่อกดบันทึก';
  });
  $('#settingsCancel').addEventListener('click', () => sdlg.close());
  sform.addEventListener('submit', (e) => {
    e.preventDefault();
    const rooms = [...$('#roomList').children].map((li) => ({ id: li.dataset.id || null, color: li.querySelector('input[type=color]').value, name: li.querySelector('input[type=text]').value }));
    if (rooms.some((r) => !r.name.trim())) { showSet('office'); return toast('ตั้งชื่อให้ทุกห้องก่อนบันทึก', 'error'); }
    if (!sform.officeName.value.trim()) { showSet('office'); sform.officeName.focus(); return toast('ตั้งชื่อออฟฟิศด้วย', 'error'); }
    if (!sform.editorCommand.value.trim()) { showSet('editor'); sform.editorCommand.focus(); return toast('ใส่คำสั่งเปิด editor ด้วย เช่น code', 'error'); }
    voice.lang = sform.voiceLang.value;
    voice.autoSend = sform.voiceAuto.checked;
    localStorage.setItem('ao.voiceLang', voice.lang);
    localStorage.setItem('ao.voiceAuto', voice.autoSend ? '1' : '0');
    tts.on = sform.ttsOn.checked;
    localStorage.setItem('ao.tts', tts.on ? '1' : '0');
    talk.enabled = sform.talkOn.checked;
    localStorage.setItem('ao.talk', talk.enabled ? '1' : '0');
    if (!talk.enabled && talk.on) setTalk(false);
    localStorage.setItem('ao.standup', sform.standupOn.checked ? '1' : '0');
    localStorage.setItem('ao.wrap', sform.wrapOn.checked ? '1' : '0');
    display.quality = sform.quality.value;
    if (sform.office25Style.value !== Office.office25) {
      Office.setOffice25(sform.office25Style.value);
      localStorage.setItem('ao.office25', Office.office25);
    }
    if (sform.office3dStyle.value !== Office.office3d) {
      Office.setOffice3d(sform.office3dStyle.value);
      localStorage.setItem('ao.office3d', Office.office3d);
    }
    Office.setCharacter25(sform.character25Style.value);
    localStorage.setItem('ao.character25', Office.character25);
    display.showFps = sform.showFps.checked;
    localStorage.setItem('ao.quality', display.quality);
    display.weather = sform.weather.value;
    localStorage.setItem('ao.weather', display.weather);
    localStorage.setItem('ao.showFps', display.showFps ? '1' : '0');
    display.sfx = sform.sfx.checked;
    display.notify = sform.notify.checked;
    localStorage.setItem('ao.sfx', display.sfx ? '1' : '0');
    localStorage.setItem('ao.notify', display.notify ? '1' : '0');
    applyDisplay();
    // the email card has its own save; the dialog's save takes it along when something there changed
    if (state.mail && $('#mailTo')) {
      const f = mailForm(), m = state.mail;
      if (f.pass || f.on !== m.on || f.to !== m.to || f.user !== m.user || f.delayMin !== m.delayMin || f.blocked !== (m.blocked !== false) || f.reviewMin !== (m.reviewMin || 0)) send({ t: 'mail-set', mail: f, quiet: true });
    }
    const calUrl = sform.calUrl.value.trim();
    if (calUrl && window.Notification && Notification.permission === 'default') Notification.requestPermission().catch(() => {});
    const textAI = sform.textProvider.value ? { provider: sform.textProvider.value, model: textPicker.get(), effort: sform.textEffort.value } : null;
    if (state.client.local && textAI && !textAI.model) return toast('ใส่ชื่อโมเดลสำหรับงานข้อความส่วนกลาง', 'error');
    // a pick that is not signed in yet leaves the office AI as it was
    const officeAI = officeChooser.ready() ? officeChooser.value() : undefined;
    if (state.client.local && officeAI && state.config.providers[officeAI.provider]?.required && !officeAI.model) return toast('เลือกโมเดลของ AI ของออฟฟิศ', 'error');
    if (send({ t: 'save-settings', settings: {
      textAI: state.client.local ? textAI : undefined,
      officeAI: state.client.local ? officeAI : undefined,
      calendar: { icsUrl: calUrl, clear: calClear, days: Number(sform.calDays.value), refreshMin: Number(sform.calRefresh.value) },
      lang: sform.lang.value, officeName: sform.officeName.value, charStyle: sform.charStyle.value, officeLook: sform.officeLook.value, officeSurround: sform.officeSurround.value, permissionMode: sform.permissionMode.value, allowedTools: sform.allowedTools.value.split('\n'),
      model: defaultModel.get(), modelFor: Object.fromEntries(Object.entries(MF).map(([k, name]) => [k, sform[name].value])), effort: sform.effort.value, cheapMeetings: sform.cheapMeetings.checked, newsAuto: sform.newsAuto.checked, askPermission: sform.askPermission.checked, chrome: sform.chrome.checked, planFirst: sform.planFirst.checked, askFirst: sform.askFirst.checked, coldReset: sform.coldReset.checked, autoCompact: sform.autoCompact.checked, caveman: sform.caveman.checked, peerReview: sform.peerReview.checked, approveSplit: sform.approveSplit.checked,
      editorCommand: sform.editorCommand.value, rooms, player: { name: sform.playerName.value, look: playerLook() },
      skills: sform.skills.value, connectors: sform.connectors.value, connectorWords: sform.connectorWords.value.split(/[,\n]/).map((w) => w.trim()).filter(Boolean), rulesEvery: Number(sform.rulesEvery.value) || 10,
      nightReset: { on: sform.nightOn.checked, from: sform.nightFrom.value || '18:00', until: sform.nightUntil.value || '06:00' },
    } })) sdlg.close();
  });

  /* ================= misc ================= */

  $('#zoomIn').addEventListener('click', () => Office.zoomBy(1.35));
  $('#zoomOut').addEventListener('click', () => Office.zoomBy(1 / 1.35));
  $('#zoomFit').addEventListener('click', () => { state.zone = null; Office.focusZone(null); renderZones(); });
  // 2.5D / 3D: office3d.js and three.js are fetched only the first time you switch to 3D; the choice is remembered
  function viewButtons() {
    const on = Office.viewMode === '3d';
    $('#view3d').setAttribute('aria-pressed', String(on)); $('#view25').setAttribute('aria-pressed', String(!on));
    $('#view3d').classList.toggle('loading', on && !Office.in3d());   // the scene is being made (about half a second)
  }
  function setView(mode) {
    try { localStorage.setItem('ao.view', mode); } catch { /* only for this visit */ }
    Office.setView(mode);
    viewButtons();
  }
  Office.onView = (mode, err) => { if (mode === '3d-slow') { toast('มุมมอง 3D ยังไม่ขึ้น ส่งรายละเอียดให้ตรวจแล้ว (data/client-errors.log)', 'warn'); return; } if (err) try { localStorage.setItem('ao.view', '2.5d'); } catch { /* fine */ } viewButtons(); if (err) toast('เปิดมุมมอง 3D ไม่ได้ (เบราว์เซอร์หรือการ์ดจอไม่รองรับ WebGL) จึงกลับเป็น 2.5D', 'warn'); };
  $('#view25').addEventListener('click', () => setView('2.5d'));
  $('#view3d').addEventListener('click', () => setView('3d'));
  function tickClock() { const t = new Date().toLocaleTimeString('th-TH', { hour: '2-digit', minute: '2-digit' }); $('#clock').textContent = t; $('#phoneTime').textContent = t; }
  tickClock();
  setInterval(() => { tickClock(); if (state.tab === 'feed') renderFeed(); renderCalendar(); remindCalendar(); if (!document.body.classList.contains('booting')) { startStandup(false); startWrap(false); } festTick(); }, 30000);

  /* ================= voice: speech to text ================= */

  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  const voice = {
    lang: localStorage.getItem('ao.voiceLang') || 'th-TH',
    autoSend: localStorage.getItem('ao.voiceAuto') !== '0',
    rec: null, active: false, to: null, via: null, final: '', interim: '', cancel: false,
  };
  const typingTarget = (e) => { const t = e.target; return t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable); };
  const voiceText = () => `${voice.final} ${voice.interim}`.replace(/\s+/g, ' ').trim();

  function startVoice(to, via) {
    if (SR && !window.isSecureContext) { toast('ไมค์ใช้ได้เมื่อเปิดผ่าน https เท่านั้น', 'error'); return; }
    if (!SR) { toast('เบราว์เซอร์นี้ยังแปลงเสียงเป็นข้อความไม่ได้ ใช้ Chrome หรือ Edge', 'error'); return; }
    if (voice.active || !to || !state.agents.has(to)) return;
    stopSpeech();
    const rec = new SR();
    rec.lang = voice.lang;
    rec.continuous = !['talk', 'hub', 'call', 'callmsg'].includes(via);   // talk mode / the hub / a phone call: a pause sends
    rec.interimResults = true;
    Object.assign(voice, { rec, active: true, to, via, final: '', interim: '', cancel: false });
    rec.onresult = (e) => {
      let fin = '', mid = '';
      for (let i = 0; i < e.results.length; i++) {
        const r = e.results[i];
        if (r.isFinal) fin += r[0].transcript; else mid += r[0].transcript;
      }
      voice.final = fin; voice.interim = mid;
      updateVoiceUI();
    };
    rec.onerror = (e) => {
      if (e.error === 'not-allowed' || e.error === 'service-not-allowed') toast('ยังไม่ได้อนุญาตไมโครโฟน กดไอคอนข้างช่อง URL แล้วอนุญาตไมโครโฟนให้หน้านี้', 'error');
      else if (e.error === 'no-speech') { if (voice.via !== 'talk' && voice.via !== 'call') toast('ไม่ได้ยินเสียง ลองพูดใกล้ไมค์อีกครั้ง'); }
      else if (e.error === 'audio-capture') toast('ไม่พบไมโครโฟน ตรวจว่าเสียบไมค์หรือเลือกอุปกรณ์ถูกต้อง', 'error');
      else if (e.error === 'network') toast('ส่งเสียงไปแปลงเป็นข้อความไม่ได้ ตรวจอินเทอร์เน็ต', 'error');
      else if (e.error !== 'aborted') toast(`ฟังเสียงไม่สำเร็จ (${e.error})`, 'error');
    };
    rec.onend = finishVoice;
    try { rec.start(); } catch { voice.active = false; voice.rec = null; return; }
    if (!['chat', 'hub', 'call', 'callmsg'].includes(via) && state.chatWith && state.chatWith !== to) closeChat();
    Office.setVoice({ to, text: '' });
    updateVoiceUI();
  }
  function stopVoice(cancel) {
    if (!voice.active) return;
    voice.cancel = !!cancel;
    try { cancel ? voice.rec.abort() : voice.rec.stop(); } catch { finishVoice(); }
  }
  function finishVoice() {
    if (!voice.active) return;
    const text = voiceText();
    const { to, via, cancel } = voice;
    Object.assign(voice, { active: false, rec: null });
    Office.setVoice(null);
    updateVoiceUI();
    if (via === 'hub') return devHeard(text, cancel);
    if (via === 'call' || via === 'callmsg') return callHeard(text, cancel, via);
    if (via === 'chat' && cancel) { $('#chatText').value = ''; autoGrow(); }
    if (cancel || !text) {
      if (via === 'talk' && !cancel && talk.on) { setTalk(false); toast('ไม่ได้ยินเสียง ปิดโหมดคุยด้วยเสียงแล้ว'); }
      return;
    }
    if (state.chatWith !== to) openChat(to);
    if (voice.autoSend || via === 'talk') {
      const aloud = via === 'talk' || tts.on;
      if (send({ t: 'task', agentId: to, text, spoken: aloud || undefined })) {
        $('#chatText').value = ''; autoGrow();
        if (aloud) { replyWait.add(to); flowBegin(to, 'chat'); updateTalkUI(); }
      }
    } else {
      $('#chatText').value = text; autoGrow(); $('#chatText').focus();
    }
  }
  function updateVoiceUI() {
    micUI();
    if (!voice.active) return;
    Office.setVoice({ to: voice.to, text: voiceText() });
    if (voice.via === 'chat') { $('#chatText').value = voiceText(); autoGrow(); }
    if (voice.via === 'hub') { $('#cmDevText').value = voiceText(); barMode(); if (dev.bubble) talkBubble(); }
    if (voice.via === 'call' || voice.via === 'callmsg') callHearing(voiceText());
  }

  const voiceOk = !!SR && window.isSecureContext;
  Office.voiceHint = voiceOk;
  $('.voice-hint').hidden = !voiceOk;
  if (!SR) { $('#micBtn').hidden = true; $('#voiceNote').textContent = 'เบราว์เซอร์นี้ยังแปลงเสียงเป็นข้อความไม่ได้ ใช้ Chrome หรือ Edge'; }
  else if (!window.isSecureContext) { $('#micBtn').hidden = true; $('#voiceNote').textContent = 'ไมค์ใช้ได้เมื่อเปิดผ่าน https เท่านั้น บนมือถือทำตามหมวด ใช้บนมือถือ → ติดตั้งเป็นแอปเต็มจอ แล้วไมค์จะใช้ได้ด้วย'; }
  // one button: tap = say it once into the box, hold = talk mode (sends by itself, reads the reply out, listens again)
  const MIC_HOLD = 500;
  const micHold = { timer: 0, fired: false };
  function micUI() {
    const b = $('#micBtn'), talking = talk.on;
    b.classList.toggle('on', voice.active || talking);
    b.classList.toggle('talk', talking);
    b.title = talking ? (replyWait.has(talk.agent) ? 'รอคำตอบ… แตะเพื่อเลิกคุยด้วยเสียง' : 'กำลังคุยด้วยเสียง แตะเพื่อเลิก')
      : voice.active ? 'กำลังฟัง แตะอีกครั้งเพื่อหยุด' : 'แตะ = พูดแทนพิมพ์ · กดค้าง = คุยด้วยเสียงต่อเนื่อง';
  }
  const micRelease = () => { clearTimeout(micHold.timer); $('#micBtn').classList.remove('holding'); };
  $('#micBtn').addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    micHold.fired = false;
    if (talk.on || voice.active || !talk.enabled) return; // a tap stops what's running; no hold when talk mode is off in settings
    $('#micBtn').classList.add('holding');
    micHold.timer = setTimeout(() => { micHold.fired = true; micRelease(); setTalk(true); }, MIC_HOLD);
  });
  ['pointerup', 'pointerleave', 'pointercancel'].forEach((k) => $('#micBtn').addEventListener(k, micRelease));
  $('#micBtn').addEventListener('contextmenu', (e) => e.preventDefault()); // a long press on a phone would open the menu
  $('#micBtn').addEventListener('click', () => {
    if (micHold.fired) { micHold.fired = false; return; }
    if (talk.on) setTalk(false);
    else if (voice.active) stopVoice(false);
    else startVoice(state.chatWith, 'chat');
  });
  window.addEventListener('keydown', (e) => {
    if (e.code === 'Escape' && voice.active) { e.preventDefault(); stopVoice(true); return; }
    if (e.code !== 'KeyV' || e.repeat || e.ctrlKey || e.metaKey || e.altKey || typingTarget(e) || document.querySelector('dialog[open]')) return;
    const to = Office.nearId || state.chatWith;
    if (!to) return;
    e.preventDefault();
    startVoice(to, 'key');
  });
  window.addEventListener('keyup', (e) => { if (e.code === 'KeyV' && voice.active && voice.via === 'key') stopVoice(false); });
  window.addEventListener('blur', () => { if (voice.active && voice.via === 'key') stopVoice(false); });

  /* ================= voice: text to speech (replies read out, talk mode, morning standup) ================= */

  const tts = {
    ok: 'speechSynthesis' in window && typeof SpeechSynthesisUtterance === 'function',
    on: localStorage.getItem('ao.tts') !== '0',            // read replies out when you spoke the message
    run: 0, warned: false,
    pre: new Map(),   // neural audio asked for ahead of its turn (a streamed reply's next sentences): key → Promise<object URL>
  };
  const preKey = (text, agentId) => `${agentId || ''}|${voice.lang || 'th-TH'}|${text}`;
  const talk = { on: false, agent: null, enabled: localStorage.getItem('ao.talk') !== '0' };
  const replyWait = new Set();                              // agents whose next reply gets read out
  const voicesFor = (lang) => {
    const all = tts.ok ? speechSynthesis.getVoices() : [];
    const base = lang.slice(0, 2).toLowerCase();
    return all.filter((v) => v.lang.replace('_', '-').toLowerCase().startsWith(base));
  };
  if (tts.ok) speechSynthesis.addEventListener('voiceschanged', () => {});   // Chrome fills the list late
  const hashOf = (s) => [...String(s)].reduce((h, c) => (h * 31 + c.charCodeAt(0)) | 0, 7) >>> 0;
  // what a reply sounds like out loud: no code, tags, markdown or long paths
  function speechText(s, max = 600) {
    let t = String(s || '')
      .replace(/```[\s\S]*?```/g, ' (มีโค้ดในแชท) ')
      .replace(/\[\[[^\]]*\]\]/g, ' ')
      .replace(/`([^`]*)`/g, '$1')
      .replace(/https?:\/\/\S+/g, 'ลิงก์')
      .replace(/(?:[A-Za-z]:)?[\\/]?(?:[\w.@-]+[\\/])+([\w.-]+)/g, '$1')
      .replace(/^\s{0,3}(#{1,6}|>|[-*+•]|\d+[.)])\s+/gm, '')
      .replace(/[*_~|#]+/g, ' ')
      .replace(/\p{Extended_Pictographic}️?/gu, '')   // an emoji read out ("ใบหน้ายิ้ม") breaks the flow
      .replace(/[ \t]+/g, ' ')
      .replace(/\n{2,}/g, '\n')
      .trim();
    if (t.length > max) {
      const cut = t.slice(0, max);
      const at = Math.max(cut.lastIndexOf('\n'), cut.lastIndexOf('. '), cut.lastIndexOf(' '));
      t = cut.slice(0, at > max * 0.6 ? at : max) + ' … ที่เหลืออยู่ในแชท';
    }
    return t;
  }
  // short pieces: long utterances get cut off in Chrome, and the bubble follows along
  function speechChunks(t) {
    if (window.I18N) t = I18N.tr(t);
    const out = [];
    for (const line of t.split('\n')) {
      let rest = line.trim();
      while (rest.length > 160) {
        const cut = rest.slice(0, 160);
        const at = Math.max(cut.lastIndexOf('. '), cut.lastIndexOf(' '));
        out.push(rest.slice(0, at > 60 ? at + 1 : 160).trim());
        rest = rest.slice(at > 60 ? at + 1 : 160).trim();
      }
      if (rest) out.push(rest);
    }
    return out;
  }
  function stopSpeech() {
    tts.run++;
    if (tts.ok) speechSynthesis.cancel();
    if (tts.audio) { tts.audio.pause(); tts.audio = null; }
  }
  const speaking = () => (tts.ok && speechSynthesis.speaking) || !!(tts.audio && !tts.audio.paused);
  // one line in the teammate's neural voice, made by the server (Azure Speech); an object URL of the mp3
  async function cloudLine(text, agentId, lang) {
    const r = await fetch('/api/tts', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ text, agent: agentId || '', lang }) });
    if (!r.ok) { let m = ''; try { m = (await r.json()).error; } catch { /* not json */ } throw new Error(m || `HTTP ${r.status}`); }
    return URL.createObjectURL(await r.blob());
  }
  function cloudFailed(e) {
    if (Date.now() - (tts.cloudErrAt || 0) < 5 * 60000) return;
    tts.cloudErrAt = Date.now();
    toast(`เสียง${state.ttsProvider === 'edge' ? ' Edge' : ' Azure'} ใช้ไม่ได้ตอนนี้ (${e.message}) ใช้เสียงของเบราว์เซอร์แทน`, 'error');
  }
  // read text out in this teammate's voice (own pitch, own voice when the system has several); resolves when finished or cut off
  function speak(text, agentId) {
    stopSpeech();
    const run = tts.run;
    const parts = speechChunks(text);
    if (!parts.length) return Promise.resolve(false);
    const lang = voice.lang || 'th-TH';
    let cloud = !!state.ttsCloud;
    // Edge fills the voice list a moment after the page loads: speaking before that gets its default voice, whoever is talking
    if (!cloud && tts.ok && !speechSynthesis.getVoices().length && !tts.waited) {
      tts.waited = true;
      return new Promise((r) => {
        const go = () => { speechSynthesis.removeEventListener('voiceschanged', go); clearTimeout(t); r(); };
        const t = setTimeout(go, 2500);
        speechSynthesis.addEventListener('voiceschanged', go);
      }).then(() => (run === tts.run ? speak(text, agentId) : false));
    }
    const vs = voicesFor(lang);
    if (!cloud && tts.ok && !vs.length && !tts.warned) {
      tts.warned = true;
      toast(lang.startsWith('th') ? 'เครื่องนี้ยังไม่มีเสียงพูดภาษาไทย ติดตั้งได้ที่ Windows Settings → Time & language → Speech → Add voices (Thai)' : 'เครื่องนี้ไม่มีเสียงพูดของภาษาที่ตั้งไว้', 'error');
    }
    const h = hashOf(agentId || 'me'), g = ((agentId && state.agents.get(agentId)) || {}).gender;
    const nice = vs.filter((v) => /natural|online|neural/i.test(v.name));
    let pool = nice.length ? nice : vs;
    // Edge names its Thai voices in Thai ("Microsoft เปรมวดี Online (Natural)"), so match both spellings
    const VOICE_SEX = { m: /niwat|นิวัฒน์|pattara|ภัทร|david|mark|guy|andrew|brian|christopher|eric|roger|male/i, f: /premwadee|เปรมวดี|achara|อัจฉรา|zira|aria|jenny|ava|emma|michelle|female/i };
    if (g && pool.some((v) => VOICE_SEX[g].test(v.name))) pool = pool.filter((v) => VOICE_SEX[g].test(v.name));
    const pickV = pool.length ? pool[h % pool.length] : null;
    // natural (neural) voices already sound like one person each: shifting their pitch much makes them sound processed
    const natural = pickV && /natural|online|neural/i.test(pickV.name);
    const pitch = natural ? 0.97 + (h % 3) * 0.03 : g === 'm' ? 0.8 + (h % 4) * 0.05 : g === 'f' ? 1.05 + (h % 4) * 0.05 : 0.85 + (h % 5) * 0.09;
    // the next line is fetched while this one plays, so there is no gap between sentences
    const lines = [];
    const fetchLine = (k) => {
      if (lines[k]) return lines[k];
      const pk = preKey(parts[k], agentId), pre = tts.pre.get(pk);
      tts.pre.delete(pk);
      return (lines[k] = pre || cloudLine(parts[k], agentId, lang));
    };
    const bubble = (part) => { if (agentId) Office.say(agentId, part.length > 40 ? part.slice(0, 39) + '…' : part, Math.min(9, 1.2 + part.length * 0.075)); };
    return new Promise((done) => {
      let i = 0;
      const next = () => {
        if (run !== tts.run) return done(false);
        if (i >= parts.length) return done(true);
        const k = i++, part = parts[k];
        if (cloud) {
          fetchLine(k).then((url) => {
            if (run !== tts.run) { URL.revokeObjectURL(url); return done(false); }
            if (k + 1 < parts.length) fetchLine(k + 1).catch(() => {});
            const a = tts.audio = new Audio(url);
            const fin = () => { URL.revokeObjectURL(url); if (tts.audio === a) tts.audio = null; };
            a.onended = () => { fin(); next(); };
            a.onerror = () => { fin(); next(); };
            bubble(part);
            a.play().catch(() => { fin(); if (run !== tts.run) return done(false); cloud = false; i = k; next(); });   // blocked: this device's own voice
          }, (e) => {
            if (run !== tts.run) return done(false);
            cloudFailed(e);
            cloud = false; i = k; next();   // the rest in the browser's voice
          });
          return;
        }
        bubble(part);
        if (!tts.ok) return setTimeout(next, 900 + part.length * 70);   // no speech here: just pace the bubbles
        const u = new SpeechSynthesisUtterance(part);
        u.lang = pickV ? pickV.lang : lang;
        if (pickV) u.voice = pickV;
        u.pitch = pitch;
        u.rate = 1.05;
        // keep the bubbles readable even when the voice is missing or blocked and the line ends at once
        const t0 = Date.now(), least = 700 + part.length * 40;
        const after = () => setTimeout(next, Math.max(0, least - (Date.now() - t0)));
        u.onend = after;
        u.onerror = (e) => { if (e.error === 'interrupted' || e.error === 'canceled') return done(false); after(); };
        speechSynthesis.speak(u);
      };
      next();
    });
  }
  // a reply to something you said: read it out, then (talk mode) listen again
  function onReplyLog(agentId, e) {
    if (callReply(agentId, e)) return;
    if (!replyWait.has(agentId) || !['result', 'error', 'ask-q', 'plan-ready'].includes(e.kind)) return;
    replyWait.delete(agentId);
    const text = e.kind === 'error' ? `ทำไม่สำเร็จ ${e.text || ''}`
      : e.kind === 'ask-q' ? `ขอถามก่อน ${(e.questions || []).join(' ')}`
      : e.kind === 'plan-ready' ? 'ส่งแผนมาแล้ว ดูและอนุมัติในแชทได้เลย'
      : e.text;
    const said = flowOn(agentId) ? flowFinish(agentId, speechText(text, 1e5), e.kind === 'result') : speak(speechText(text), agentId);
    said.then(() => { if (talk.on && talk.agent === agentId) setTimeout(listenTalk, 250); devAfterReply(agentId); });
    updateTalkUI();
  }

  /* ---------- a spoken reply as it is written: a short "mm, one moment" at once, then sentence by sentence ----------
     Runs you spoke to (talk mode, voice, phone calls) stream their words ({t:'say'}, --include-partial-messages); each
     finished sentence joins a queue that plays one after another, the next line's neural audio fetched ahead. */
  const flow = { id: null, gen: 0, task: null, buf: '', q: [], busy: false, any: false, ended: false, total: 0, max: 600, capped: false, kind: '', waitT: 0, done: null };
  const flowOn = (id) => !!id && flow.id === id;
  const pickOf = (arr) => arr[Math.floor(Math.random() * arr.length)];
  function flowBegin(id, kind) {
    flowStop();
    stopSpeech();
    Object.assign(flow, { id, gen: flow.gen + 1, task: null, buf: '', q: [], busy: false, any: false, ended: false, total: 0, max: kind === 'call' ? 220 : 600, capped: false, kind, done: null });
    const a = state.agents.get(id), p = politeOf(a), na = p === 'ค่ะ' ? 'นะคะ' : 'นะครับ';
    flowPush(pickOf([`อืม ได้${p}`, `ได้${p} แป๊บนึง${na}`, `โอเค${p} ขอดูก่อน${na}`, `${p} เดี๋ยวดูให้${na}`]), true);
    // still nothing after a while: say so, like a person would, instead of going quiet
    flow.waitT = setTimeout(() => { if (flowOn(id) && !flow.any && !flow.ended) flowPush(pickOf([`ขอเวลาอีกนิด${na}`, `กำลังดูอยู่${na}`]), true); }, 8000);
  }
  // drop the queue (what is playing stops only with stopSpeech); the line waiting on it hears false
  function flowStop() {
    clearTimeout(flow.waitT);
    for (const pr of tts.pre.values()) pr.then((u) => URL.revokeObjectURL(u), () => {});
    tts.pre.clear();
    const d = flow.done;
    Object.assign(flow, { id: null, q: [], done: null, busy: false, gen: flow.gen + 1 });
    if (d) d(false);
  }
  // extra = an "mm" line of our own: not part of the reply, so it doesn't count against the length cap
  function flowPush(text, extra) {
    let t = String(text || '').trim();
    if (!t || !flow.id) return;
    if (!extra) {
      if (flow.capped) return;
      if (flow.total + t.length > flow.max) {
        const room = Math.max(0, flow.max - flow.total), cut = t.slice(0, room), at = cut.lastIndexOf(' ');
        t = (at > room * 0.5 ? cut.slice(0, at) : cut).trim() + ' … ที่เหลืออยู่ในแชท';
        flow.capped = true;
      }
      flow.total += t.length;
    }
    if (state.ttsCloud) for (const part of speechChunks(t)) {   // ask for the audio now, so it is ready when its turn comes
      const k = preKey(part, flow.id);
      if (!tts.pre.has(k)) { const pr = cloudLine(part, flow.id, voice.lang || 'th-TH'); pr.catch(() => {}); tts.pre.set(k, pr); }
    }
    flow.q.push(t);
    flowPump();
  }
  function flowPump() {
    if (!flow.id || flow.busy) return;
    if (!flow.q.length) {
      if (flow.ended) { const d = flow.done; clearTimeout(flow.waitT); Object.assign(flow, { id: null, done: null }); if (d) d(true); }
      return;
    }
    flow.busy = true;
    const gen = flow.gen;
    speak(flow.q.shift(), flow.id).then((ok) => {
      if (gen !== flow.gen) return;
      flow.busy = false;
      if (!ok) return flowStop();   // stopped (Esc, hang up, another voice)
      flowPump();
    });
  }
  // a sentence ends at a line break, . ! ? or a polite ending followed by a space ("…ครับ ", "…นะ ")
  const SENT_END = /(?:[.!?…](?=\s)|\n|(?:ครับ|ค่ะ|คะ|นะ|จ้ะ|จ้า)(?=[\s,]))/g;
  function flowCut(final) {
    let safe = flow.buf;
    if ((safe.match(/```/g) || []).length % 2) safe = safe.slice(0, safe.lastIndexOf('```'));   // code still being written
    const open = safe.lastIndexOf('[[');
    if (open > safe.lastIndexOf(']]')) safe = safe.slice(0, open);                               // a tag still being written
    let end = 0;
    if (final) end = flow.buf.length;
    else {
      SENT_END.lastIndex = 0;
      for (let m; (m = SENT_END.exec(safe));) end = m.index + m[0].length;
      if (end < 12) end = safe.length > 140 ? Math.max(safe.lastIndexOf(' '), 0) : 0;   // too short to say yet: wait for more
    }
    if (!end) return;
    const chunk = flow.buf.slice(0, end);
    flow.buf = flow.buf.slice(end);
    const t = speechText(chunk, 1e5);
    if (t) flowPush(t);
  }
  function flowText(m) {
    if (!flowOn(m.agentId) || flow.ended || (flow.task && flow.task !== m.taskId)) return;
    flow.task = m.taskId;
    flow.any = true;
    clearTimeout(flow.waitT);
    flow.buf += m.text;
    flowCut(false);
  }
  // the reply is complete: say what is left (or the whole line when nothing came in pieces); resolves when it has all been said
  function flowFinish(id, line, covered) {
    if (!flowOn(id)) return speak(line, id);
    return new Promise((done) => {
      if (flow.done) flow.done(false);
      flow.done = done;
      clearTimeout(flow.waitT);
      flowCut(true);
      if (!(covered && flow.any)) flowPush(line);
      flow.ended = true;
      flowPump();
    });
  }
  // talk mode: you speak, it sends by itself when you pause, the reply is read out, then it listens again
  function setTalk(on) {
    if (on && !talk.enabled) return;
    if (on && !voiceOk) { toast(SR ? 'ไมค์ใช้ได้เมื่อเปิดผ่าน https เท่านั้น' : 'เบราว์เซอร์นี้ยังแปลงเสียงเป็นข้อความไม่ได้ ใช้ Chrome หรือ Edge', 'error'); return; }
    talk.on = !!on && !!state.chatWith;
    talk.agent = talk.on ? state.chatWith : null;
    if (!talk.on) {
      flowStop();
      stopSpeech();
      if (voice.active && voice.via === 'talk') stopVoice(true);
    } else {
      toast(`คุยด้วยเสียงกับ ${agentName(talk.agent)} พูดได้เลย หยุดพูดแล้วส่งเอง แตะไมค์หรือกด Esc เพื่อเลิก`);
      listenTalk();
    }
    updateTalkUI();
  }
  function listenTalk() {
    if (!talk.on || voice.active || state.chatWith !== talk.agent || replyWait.has(talk.agent)) return;
    startVoice(talk.agent, 'talk');
  }
  function updateTalkUI() {
    micUI();
  }
  window.addEventListener('keydown', (e) => { if (e.code === 'Escape' && (talk.on || speaking() || flow.id)) { setTalk(false); flowStop(); stopSpeech(); } });

  /* the teammates' voice: the browser's own, or Azure neural made by the server (settings → voice) */
  const ttsUI = { busy: false };
  function voiceCardLocal(local) {
    for (const id of ['ttsProvider', 'ttsRegion', 'ttsKey', 'ttsApply']) $(`#${id}`).disabled = !local;
    $('#ttsKey').value = '';
    if (!local) {
      $('#ttsProvider').value = state.ttsCloud ? state.ttsProvider : 'browser';
      $('#ttsAzure').hidden = true;
      ttsNote(state.ttsCloud ? `ใช้เสียง ${state.ttsProvider === 'edge' ? 'Edge' : 'Azure'} อยู่ ตั้งค่านี้ได้จากคอมเท่านั้น` : 'ตั้งค่านี้ได้จากคอมเท่านั้น');
    }
  }
  function ttsNote(text, kind = '') { const n = $('#ttsNote'); n.textContent = text; n.className = `field-note ${kind}`; }
  function renderVoiceInfo(msg) {
    const info = msg.info || {};
    ttsUI.busy = false;
    $('#ttsApply').disabled = false;
    $('#ttsProvider').value = info.provider || 'browser';
    $('#ttsRegion').value = info.region || 'southeastasia';
    $('#ttsKey').value = '';
    $('#ttsKey').placeholder = info.hasKey ? 'ใส่ key แล้ว (เว้นว่าง = ใช้ key เดิม)' : 'วาง key จาก Azure Portal → Speech → Keys and Endpoint';
    $('#ttsAzure').hidden = $('#ttsProvider').value !== 'azure';
    if (msg.error) return ttsNote(msg.error, 'warn');
    const used = info.chars ? ` · เดือนนี้ใช้ไป ${Number(info.chars).toLocaleString()} ตัวอักษร` : '';
    const vs = info.voices && info.voices.length ? ` (${info.voices.join(', ')})` : '';
    if (info.cloud && info.provider === 'edge') ttsNote(`ใช้เสียง Edge Natural อยู่${vs} · ฟรี ไม่ต้องใช้ key แต่เป็นช่องทางที่ Microsoft ไม่ได้เปิดให้ใช้อย่างเป็นทางการ ถ้าวันไหนใช้ไม่ได้ จะกลับไปใช้เสียงของเบราว์เซอร์เอง`, msg.ok ? 'ok' : '');
    else if (info.cloud) ttsNote(`ใช้เสียง Azure อยู่${vs}${used}`, msg.ok ? 'ok' : '');
    else if (info.provider === 'azure') ttsNote('ใส่ key ของ Azure Speech แล้วกด ใช้ค่านี้');
    else ttsNote(`ใช้เสียงของเบราว์เซอร์อยู่ ฟังดูเป็นหุ่นยนต์และขึ้นกับเครื่อง (Chrome บน Windows มักไม่มีเสียงไทย) · อยากได้เสียงเหมือนคนฟรี เลือก "เสียง Edge Natural"${used}`);
  }
  $('#ttsProvider').addEventListener('change', () => { $('#ttsAzure').hidden = $('#ttsProvider').value !== 'azure'; });
  $('#ttsApply').addEventListener('click', () => {
    if (ttsUI.busy) return;
    const provider = $('#ttsProvider').value;
    if (!send({ t: 'voice-set', provider, region: $('#ttsRegion').value.trim(), key: $('#ttsKey').value.trim() })) return;
    ttsUI.busy = true;
    $('#ttsApply').disabled = true;
    ttsNote(provider === 'azure' ? 'กำลังตรวจ key กับ Azure…' : provider === 'edge' ? 'กำลังลองเรียกเสียง Edge…' : 'กำลังบันทึก…');
  });
  $('#ttsTest').addEventListener('click', () => {
    const a = [...state.agents.values()][0];
    const p = a && a.gender === 'f' ? 'ค่ะ' : 'ครับ';
    const who = (state.config && state.config.player.name) || 'หัวหน้า';
    speak(voice.lang.startsWith('en') ? `Hi ${who}, I'm ${a ? a.name : 'here'}. What should I work on today?` : `สวัสดี${p}${who} ${a ? a.name : ''}เอง${p === 'ค่ะ' ? 'นะคะ' : 'นะครับ'} วันนี้มีงานอะไรให้ช่วยบ้าง${p === 'ค่ะ' ? 'คะ' : 'ครับ'}`, a ? a.id : null);
  });

  /* ---------- phone call: ring a teammate, talk by voice, and what they take on becomes a ticket they go and do ---------- */

  // phase: ring → live (listen / think / speak) | busy → end
  const call = { on: false, id: null, phase: '', t0: 0, tick: null, wait: false, muted: false, misses: 0, lines: [], hearing: '', took: [] };
  const HANGUP_RE = /^(วางสาย|แค่นี้|ไว้แค่นี้|เท่านี้|บาย|ไว้คุยกันใหม่|再见|挂了|ciao|arrivederci|au revoir|adeus|tchau|adi[oó]s|끊을게|안녕히|さようなら|切るね|bye|that'?s all)/i;
  // ending on a thank-you wraps the call up: on its own it hangs up now, after something else it hangs up once they've answered
  // ("ขอบคุณ แล้วช่วย…" keeps the line open)
  const BYE_END_RE = /(ขอบคุณ|ขอบใจ|thank you|thanks)(มาก|มากๆ|นะ|ครับ|ค่ะ|คะ|จ้า|จ้ะ|ผม|\s)*$/i;
  const BYE_ONLY_RE = /^(โอเค|ok|okay|ได้|ดี|งั้น|ครับ|ค่ะ|คะ|นะ|จ้า|จ้ะ|ผม|มาก|มากๆ|ขอบคุณ|ขอบใจ|thank you|thanks|[\s,.!])+$/i;
  const politeOf = (a) => (a && a.gender === 'f' ? 'ค่ะ' : 'ครับ');
  const callClock = () => { const s = Math.max(0, Math.round((Date.now() - call.t0) / 1000)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
  // a telephone ring / busy signal, synthesized like the chimes
  function callTone(kind) {
    if (!display.sfx) return;
    try { sfx.ctx = sfx.ctx || new (window.AudioContext || window.webkitAudioContext)(); if (sfx.ctx.state === 'suspended') sfx.ctx.resume(); } catch { return; }
    const c = sfx.ctx, t0 = c.currentTime + 0.02;
    const bursts = kind === 'ring' ? [[0, 0.4], [0.55, 0.4]] : [[0, 0.25], [0.5, 0.25], [1, 0.25]];
    const freqs = kind === 'ring' ? [440, 480] : [480, 620];
    for (const [at, len] of bursts) for (const f of freqs) {
      const o = c.createOscillator(), g = c.createGain();
      o.type = 'sine'; o.frequency.value = f;
      g.gain.setValueAtTime(0.0001, t0 + at);
      g.gain.exponentialRampToValueAtTime(0.035, t0 + at + 0.02);
      g.gain.setValueAtTime(0.035, t0 + at + len - 0.03);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + at + len);
      o.connect(g).connect(c.destination);
      o.start(t0 + at); o.stop(t0 + at + len + 0.02);
    }
  }
  function startCall(id) {
    const a = state.agents.get(id);
    if (!a) return;
    if (!voiceOk) { toast(SR ? 'โทรได้เมื่อเปิดผ่าน https หรือ localhost (ต้องใช้ไมค์)' : 'เบราว์เซอร์นี้ยังแปลงเสียงเป็นข้อความไม่ได้ ใช้ Chrome หรือ Edge', 'error'); return; }
    if (call.on) endCall(true);
    if (talk.on) setTalk(false);
    if (voice.active) stopVoice(true);
    stopSpeech();
    if (state.chatWith) closeChat();
    if ($('#app').classList.contains('side-hidden')) toggleSide(false);
    if (mp.m.on && mp.m.playing) { send({ t: 'media-cmd', cmd: 'pause' }); mp.callPaused = true; }   // the music waits while you are on the phone
    Object.assign(call, { on: true, id, phase: 'ring', t0: Date.now(), wait: false, muted: false, misses: 0, closing: false, lines: [], hearing: '', took: [] });
    $('#callPic').src = avatarURL(a.look);
    $('#call').style.setProperty('--ag', a.look.shirt);
    $('#callName').textContent = a.name;
    $('#callRole').textContent = a.role || 'สมาชิกทีม';
    $('#callMsg').hidden = true;
    $('#callMute').hidden = false;
    $('#call').hidden = false;
    renderCall();
    callTone('ring');
    Office.say(id, '📞 กริ๊งงง…', 2.4);
    clearInterval(call.tick);
    call.tick = setInterval(renderCall, 1000);
    setTimeout(() => { if (call.on && call.id === id && call.phase === 'ring') pickUp(); }, 2300);
  }
  function pickUp() {
    const a = state.agents.get(call.id);
    if (!a) return endCall();
    const busy = a.status === 'working' || a.status === 'meeting' || a.queued;
    if (busy) {
      // busy on something else: leave a message instead, it is done when they are free
      call.phase = 'busy';
      $('#callMsg').hidden = false;
      $('#callMute').hidden = true;
      callTone('busy');
      renderCall();
      return;
    }
    call.phase = 'live';
    call.t0 = Date.now();
    const greet = `ฮัลโหล${politeOf(a)} ${state.config ? state.config.player.name : 'หัวหน้า'} มีอะไรให้ช่วย${politeOf(a) === 'ค่ะ' ? 'คะ' : 'ครับ'}`;
    callLine('them', greet);
    speakOnCall(greet);
  }
  function speakOnCall(text, covered = false) {
    call.speaking = true;
    renderCall();
    const said = speechText(text, 220);
    const streaming = flowOn(call.id);
    const go = streaming ? flowFinish(call.id, speechText(text, 1e5), covered) : speak(said, call.id);
    // a voice that never reports its end must not leave the line stuck on "speaking"
    const cap = new Promise((r) => setTimeout(r, 5000 + Math.max(said.length, streaming ? flow.max : 0) * 150));
    return Promise.race([go, cap]).catch(() => {}).then(() => { call.speaking = false; renderCall(); if (!call.took.length && !call.closing) setTimeout(callListen, 200); });
  }
  function callListen() {
    if (!call.on || call.phase !== 'live' || call.muted || call.wait || call.speaking || voice.active) return;
    startVoice(call.id, 'call');
    renderCall();
  }
  // the gap before the mic reopens still reads as listening, so the screen doesn't blink between states
  function callRelisten(ms) { call.relisten = true; setTimeout(() => { call.relisten = false; callListen(); renderCall(); }, ms); }
  // a last line, then hang up; capped, since a voice that never reports its end would leave the line open
  function sayThenHangUp(text) {
    callLine('them', text);
    const cap = new Promise((r) => setTimeout(r, 5000 + text.length * 150));
    Promise.race([speak(text, call.id), cap]).catch(() => {}).then(() => endCall());
  }
  function callHearing(text) { call.hearing = text; renderCall(); }
  function callHeard(text, cancel, via) {
    call.hearing = '';
    if (via === 'callmsg') {
      if (!cancel && text && send({ t: 'task', agentId: call.id, text })) { toast(`ฝากข้อความถึง ${agentName(call.id)} แล้ว จะทำเมื่อว่าง`); endCall(); }
      else renderCall();
      return;
    }
    if (!call.on || cancel) return renderCall();
    if (!text) {
      if (++call.misses >= 3) { const a = state.agents.get(call.id); return sayThenHangUp(`ไม่ได้ยินเสียงเลย วางสายก่อนนะ${politeOf(a)}`); }
      return callRelisten(200);
    }
    call.misses = 0;
    callLine('me', text);
    const said = text.trim();
    if (HANGUP_RE.test(said) || (BYE_END_RE.test(said) && BYE_ONLY_RE.test(said))) {
      const a = state.agents.get(call.id);
      return sayThenHangUp(`ได้${politeOf(a)} แล้วคุยกันใหม่นะ${politeOf(a)}`);
    }
    if (!send({ t: 'task', agentId: call.id, text, call: true })) return renderCall();
    call.closing = BYE_END_RE.test(said);
    call.wait = true;
    flowBegin(call.id, 'call');   // "mm, one moment" at once, then the answer sentence by sentence as it is written
    renderCall();
  }
  // their answer to what you said on the line: read it out, then listen again, or hang up when they took the work
  function callReply(agentId, e) {
    if (!call.on || !call.wait || agentId !== call.id || !e.call || (e.kind !== 'result' && e.kind !== 'error')) return false;
    call.wait = false;
    if (e.kind === 'error') call.closing = false; // it went wrong: keep the line open so you can say it again
    const text = e.kind === 'error' ? 'ขอโทษ ระบบมีปัญหา ลองพูดอีกครั้งได้ไหม' : e.text || '';
    callLine('them', text);
    const covered = e.kind === 'result';   // a result was already heard while it was written; an error line was not
    if (e.takes && e.takes.length) {
      call.took = e.takes;
      chime('done');
      speakOnCall(text, covered).then(() => setTimeout(() => endCall(), 700));
    } else if (call.closing && e.kind === 'result') speakOnCall(text, covered).then(() => setTimeout(() => endCall(), 500));
    else speakOnCall(text, covered);
    return true;
  }
  function endCall(quiet) {
    if (!call.on) return;
    if (voice.active && (voice.via === 'call' || voice.via === 'callmsg')) stopVoice(true);
    if (!call.took.length) { if (flowOn(call.id)) flowStop(); stopSpeech(); }
    const was = call.phase;
    call.on = false;
    if (mp.callPaused) { mp.callPaused = false; send({ t: 'media-cmd', cmd: 'resume' }); }
    call.phase = 'end';
    call.dur = was === 'live' ? callClock() : '';
    clearInterval(call.tick);
    renderCall();
    if (call.took.length) {
      const k = call.took[0];
      Office.say(k.to, `📋 รับงาน #${k.no} ไปทำ`, 3);
    }
    setTimeout(() => { if (!call.on) $('#call').hidden = true; }, quiet ? 0 : 1300);
  }
  function callLine(who, text) {
    call.lines.push({ who, text: String(text || '').replace(/\s+/g, ' ').trim() });
    if (call.lines.length > 30) call.lines.shift();
    renderCall();
  }
  function renderCall() {
    if ($('#call').hidden) return;
    const a = state.agents.get(call.id);
    const st = call.phase === 'ring' ? 'กำลังโทร…'
      : call.phase === 'busy' ? `สายไม่ว่าง · ${a ? statusText(a) : ''}`
      : call.phase === 'end' ? (call.took.length ? `รับงานแล้ว · วางสาย${call.dur ? ' ' + call.dur : ''}` : `วางสายแล้ว${call.dur ? ' · ' + call.dur : ''}`)
      : `${callClock()} · ${call.wait ? 'กำลังคิด…' : call.speaking ? 'กำลังพูด' : call.muted ? 'ปิดไมค์อยู่' : voice.active || call.relisten ? 'กำลังฟังคุณ' : 'ในสาย'}`;
    $('#callSt').textContent = st;
    $('#call').dataset.phase = call.phase;
    $('#call').classList.toggle('listening', (voice.active && (voice.via === 'call' || voice.via === 'callmsg')) || (call.relisten && call.phase === 'live' && !call.muted));
    const pName = esc(state.config ? state.config.player.name : 'คุณ');
    const html = call.lines.slice(-6).map((l) => `<li class="${l.who}"><b>${l.who === 'me' ? pName : esc(a ? a.name : '')}</b>${esc(l.text)}</li>`).join('')
      + (call.hearing ? `<li class="me hearing"><b>${pName}</b>${esc(call.hearing)}</li>` : '')
      + (call.wait ? '<li class="them wait"><span class="typing"><i></i><i></i><i></i></span></li>' : '')
      + (call.phase === 'busy' ? `<li class="sys">${esc(a ? a.name : '')} ติดงานอยู่ กดฝากข้อความแล้วพูดได้เลย จะทำให้เมื่อว่าง</li>` : '');
    const ol = $('#callLines');
    if (ol.innerHTML !== html) { ol.innerHTML = html; ol.scrollTop = ol.scrollHeight; }
    $('#callTakes').innerHTML = call.took.map((k) => `<div>รับงาน: ${esc(k.title)}${k.to !== call.id ? ` → ${esc(agentName(k.to))}` : ''}</div>`).join('');
    const m = $('#callMute');
    m.classList.toggle('on', call.muted);
    m.lastElementChild.textContent = call.muted ? 'เปิดไมค์' : 'ปิดไมค์';
  }
  $('#callEnd').addEventListener('click', () => endCall());
  $('#callMute').addEventListener('click', () => {
    call.muted = !call.muted;
    if (call.muted && voice.active && voice.via === 'call') stopVoice(true);
    if (!call.muted) callListen();
    renderCall();
  });
  $('#callMsg').addEventListener('click', () => { if (voice.active) stopVoice(false); else startVoice(call.id, 'callmsg'); renderCall(); });
  $('#chatCall').addEventListener('click', () => { const id = state.chatWith; if (id) startCall(id); });
  $('#chatTerm').addEventListener('click', () => { if (state.chatWith) openTerm(state.chatWith); });
  $('#chatCall').hidden = !voiceOk;
  window.addEventListener('keydown', (e) => { if (e.code === 'Escape' && call.on) { e.preventDefault(); e.stopImmediatePropagation(); endCall(); } }, true);

  /* ---------- morning standup: the lead walks over and sums up since last time (from tickets, no tokens) ---------- */

  const standup = { on: false, lines: [], host: null, playing: false, at: -1, kind: 'am' };   // kind am = morning standup, pm = end of the day
  const standupOn = () => localStorage.getItem('ao.standup') !== '0';
  const wrapOn = () => localStorage.getItem('ao.wrap') !== '0';
  const standupDayKey = () => new Date().toLocaleDateString('en-CA');
  function standupHost() {
    const ags = [...state.agents.values()];
    return ags.find((x) => x.canDelegate) || ags[0] || null;
  }
  function standupLines() {
    let last = 0;
    try { last = +localStorage.getItem('ao.standupAt') || 0; } catch { /* ignore */ }
    const y = new Date(); y.setHours(0, 0, 0, 0); y.setDate(y.getDate() - 1);
    // since the last standup (covers a weekend), at least since yesterday morning, at most 4 days back
    const since = Math.max(Math.min(last || y.getTime(), y.getTime()), Date.now() - 4 * 864e5);
    const tks = [...state.tickets.values()];
    const who = (t) => (t.assignee ? agentName(t.assignee) : 'ยังไม่มีคนรับ');
    const few = (arr, f) => arr.slice(0, 3).map(f).join(', ') + (arr.length > 3 ? ` และอีก ${arr.length - 3} งาน` : '');
    const L = [];
    const me = state.config.player.name;
    L.push({ icon: ic('sun'), text: `${new Date().getHours() < 12 ? 'สวัสดีตอนเช้า' : 'สวัสดี'} ${me} มาสรุปงานกัน`, bubble: '☀️ standup กัน' });
    const done = tks.filter((t) => t.status === 'done' && t.updatedAt >= since).sort((a, b) => b.updatedAt - a.updatedAt);
    if (done.length) L.push({ icon: ic('check'), text: `เสร็จแล้ว ${done.length} งาน: ${few(done, (t) => `${t.title} (${who(t)})`)}`, nos: done.map((t) => t.no) });
    const wait = waitLine(tks, me);
    if (wait) L.push(wait);
    L.push(...standupInbox(since));
    const doing = tks.filter((t) => t.status === 'doing').sort((a, b) => b.updatedAt - a.updatedAt);
    if (doing.length) L.push({ icon: ic('clock'), text: `กำลังทำ ${doing.length} งาน: ${few(doing, (t) => `${who(t)} ทำ ${t.title}`)}` });
    const blocked = tks.filter((t) => t.status === 'blocked');
    if (blocked.length) L.push({ icon: ic('ban'), text: `ติดปัญหา ${blocked.length} งาน: ${few(blocked, (t) => `${t.title} (${who(t)})`)}` });
    const urgent = tks.filter((t) => t.status === 'todo' && t.priority === 'high');
    if (urgent.length) L.push({ icon: ic('flame'), text: `งานด่วนที่ยังไม่เริ่ม: ${few(urgent, (t) => t.title)}` });
    if (state.ci && state.ci.status === 'fail') L.push({ icon: ic('flask'), text: 'เทสต์ล่าสุดยังไม่ผ่าน' });
    const end = new Date(); end.setHours(23, 59, 59, 999);
    const today = (state.calendar.events || []).filter((e) => !e.allDay && e.busy !== 'free' && e.busy !== 'cancelled' && e.start >= Date.now() - 15 * 60000 && e.start <= end.getTime());
    if (today.length) L.push({ icon: ic('calendar'), text: `วันนี้มีนัด ${today.length} นัด แรกสุด ${clock(today[0].start)} ${today[0].title || today[0].summary || ''}`.trim() });
    L.push(L.length === 1 ? { icon: ic('sun'), text: 'ไม่มีงานค้าง วันนี้เริ่มงานใหม่ได้เลย' } : { icon: ic('flame'), text: 'วันนี้ลุยกัน', bubble: '💪 ลุยกัน' });
    return L;
  }
  // the work pulled in from the work sites (กล่องงานเข้า): what came since last time, what still waits on the board, what is due
  function standupInbox(since) {
    const S = state.inbox;
    if (!S) return [];
    const items = inboxItems(), syncs = Object.values(S.syncs || {});
    if (!items.length && !syncs.length) return [];
    const L = [];
    const few = (arr, f) => arr.slice(0, 3).map(f).join(', ') + (arr.length > 3 ? ` และอีก ${arr.length - 3} งาน` : '');
    const srcName = (id) => ((S.sources || []).find((s) => s.id === id) || {}).name || id;
    const count = (arr, key) => { const n = new Map(); for (const x of arr) n.set(key(x), (n.get(key(x)) || 0) + 1); return [...n].sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k} ${v}`).join(', '); };
    const today = new Date().toLocaleDateString('en-CA'), day0 = new Date().setHours(0, 0, 0, 0);
    const pulledAt = Math.max(0, ...syncs.map((s) => s.at || 0));
    // what came in since the last standup (not what you sent yourself with right-click)
    const got = items.filter((x) => (x.firstAt || 0) >= since && x.source !== 'clip' && !x.dup);
    if (got.length) {
      const made = got.filter((x) => inboxTicket(x)).length;
      L.push({ icon: ic('send'), text: `ดึงงานใหม่เข้ามา ${got.length} งาน (${count(got, (x) => srcName(x.source))})${made ? ` สร้างเป็นงานแล้ว ${made}` : ''}: ${few(got, (x) => x.title)}`, inbox: true });
    } else if (pulledAt) L.push({ icon: ic('send'), text: `ดึงงานล่าสุด ${ibxAgo(pulledAt)} ไม่มีงานใหม่` });
    if (pulledAt && pulledAt < day0) L.push({ icon: ic('refresh'), text: `วันนี้ยังไม่ได้ดึงงาน${S.auto && S.auto.on ? ` (ตั้งดึงเองไว้ ${S.auto.time} น.)` : ''}`, pull: true });
    // the last pull that failed somewhere (a login that ran out, a site that did not answer)
    const ask = homeGroups().reduce((s, g) => s + g.items.length, 0);
    if (ask) L.push({ icon: ic('layers'), text: `มีงานใหม่ ${ask} งานยังไม่ได้เลือกว่าอยู่ระบบไหน`, inbox: true });
    const elsewhere = sysList().filter((p) => p.id !== state.config.activeProject).map((p) => [p, sysNew(p.id)]).filter(([, n]) => n);
    if (elsewhere.length) L.push({ icon: ic('building'), text: `งานใหม่ในระบบอื่น: ${elsewhere.map(([p, n]) => `${p.name} ${n} งาน`).join(', ')}` });
    const bad = S.pull && S.pull.state === 'done' && S.pull.at >= since ? (S.pull.results || []).filter((r) => r.error) : [];
    if (bad.length) L.push({ icon: ic('alert'), text: `ดึงงานไม่สำเร็จ ${bad.length} เว็บ: ${few(bad, (r) => `${r.name} (${r.error})`)}`, pull: true });
    // the board: still with nobody, and placed for someone but not started
    const cards = boardCards().filter((c) => !c.tk);
    const loose = cards.filter((c) => !c.who), placed = cards.filter((c) => c.who);
    if (loose.length) {
      const hinted = loose.filter((c) => c.ai).length;
      L.push({ icon: ic('layers'), text: `รอจัดคนบนบอร์ด ${loose.length} งาน${hinted ? ` (AI แนะนำคนไว้แล้ว ${hinted} งาน)` : ''}`, inbox: true });
    }
    if (placed.length) L.push({ icon: ic('users'), text: `จัดลงคอลัมน์แล้วแต่ยังไม่เริ่ม ${placed.length} งาน: ${count(placed, (c) => agentName(c.who))} กด "ส่งให้…เริ่มทำ" บนบอร์ดได้เลย`, inbox: true });
    // due dates from the site: the ones still open (waiting, or a ticket not done yet)
    const open = items.filter((x) => x.due && !x.gone && !x.dup && (() => { const tk = inboxTicket(x); return tk ? !tk.other && tk.status !== 'done' : true; })());
    const late = open.filter((x) => x.due < today), now = open.filter((x) => x.due === today);
    if (late.length) L.push({ icon: ic('timer'), text: `เลยกำหนดส่ง ${late.length} งาน: ${few(late, (x) => `${x.title} (ส่ง ${ibxDay(x.due)})`)}`, inbox: true });
    if (now.length) L.push({ icon: ic('pin'), text: `กำหนดส่งวันนี้ ${now.length} งาน: ${few(now, (x) => x.title)}`, inbox: true });
    return L;
  }
  function waitLine(tks, me) {
    const kinds = [['ตรวจงาน', (t) => t.status === 'review' && !waitsForYou(t)], ['ตอบคำถาม', askPending], ['อนุมัติแผน', planPending], ['อนุมัติแบ่งงาน', splitPending], ['อนุมัติส่งต่องาน', handoffPending]]
      .map(([k, f]) => [k, tks.filter(f).length]).filter(([, n]) => n);
    const waiting = kinds.reduce((s, [, n]) => s + n, 0);
    return waiting ? { icon: ic('inbox'), text: `รอ${me} ${waiting} เรื่อง: ${kinds.map(([k, n]) => `${k} ${n}`).join(', ')}`, review: true } : null;
  }
  // end of the day: what got done today, what waits for you, what carries on, tomorrow's first meeting
  function wrapLines() {
    const since = dayKey(Date.now());
    const tks = [...state.tickets.values()];
    const who = (t) => (t.assignee ? agentName(t.assignee) : 'ยังไม่มีคนรับ');
    const few = (arr, f) => arr.slice(0, 3).map(f).join(', ') + (arr.length > 3 ? ` และอีก ${arr.length - 3} งาน` : '');
    const me = state.config.player.name;
    const L = [{ icon: ic('sunset'), text: `ใกล้เลิกงานแล้ว ${me} มาสรุปวันนี้กัน`, bubble: '🌇 สรุปวันนี้กัน' }];
    const done = tks.filter((t) => t.status === 'done' && t.updatedAt >= since).sort((a, b) => b.updatedAt - a.updatedAt);
    if (done.length) L.push({ icon: ic('check'), text: `วันนี้เสร็จ ${done.length} งาน: ${few(done, (t) => `${t.title} (${who(t)})`)}` });
    const sent = tks.filter((t) => t.status === 'review' && t.updatedAt >= since);
    if (sent.length) L.push({ icon: ic('send'), text: `ส่งให้ตรวจวันนี้ ${sent.length} งาน: ${few(sent, (t) => t.title)}` });
    const wait = waitLine(tks, me);
    if (wait) L.push(wait);
    const doing = tks.filter((t) => t.status === 'doing').sort((a, b) => b.updatedAt - a.updatedAt);
    if (doing.length) L.push({ icon: ic('clock'), text: `ยังทำต่อ ${doing.length} งาน (ทำต่อได้แม้เลิกงาน): ${few(doing, (t) => `${who(t)} ทำ ${t.title}`)}` });
    const blocked = tks.filter((t) => t.status === 'blocked');
    if (blocked.length) L.push({ icon: ic('ban'), text: `ติดปัญหา ${blocked.length} งาน: ${few(blocked, (t) => `${t.title} (${who(t)})`)}` });
    if (state.ci && state.ci.status === 'fail') L.push({ icon: ic('flask'), text: 'เทสต์ล่าสุดยังไม่ผ่าน ลองดูก่อนกลับไหม' });
    const spent = state.usage.filter((u) => u.ts >= since).reduce((n, u) => n + (u.cost || 0), 0);
    if (spent) L.push({ icon: ic('coins'), text: `ค่าใช้จ่ายวันนี้ ${money(spent)}` });
    const t0 = new Date(); t0.setHours(24, 0, 0, 0);
    const tmr = (state.calendar.events || []).filter((e) => !e.allDay && e.busy !== 'free' && e.busy !== 'cancelled' && e.start >= t0.getTime() && e.start < t0.getTime() + 864e5).sort((a, b) => a.start - b.start);
    if (tmr.length) L.push({ icon: ic('calendar'), text: `พรุ่งนี้มีนัด ${tmr.length} นัด แรกสุด ${clock(tmr[0].start)} ${tmr[0].title || tmr[0].summary || ''}`.trim() });
    L.push(L.length === 1 ? { icon: ic('moon'), text: 'วันนี้เงียบๆ ไม่มีงานค้าง กลับบ้านพักผ่อนได้เลย', bubble: '👋 เลิกงาน!' } : { icon: '👋', text: 'วันนี้เหนื่อยแล้ว กลับบ้านพักผ่อนกัน เจอกันพรุ่งนี้', bubble: '👋 เลิกงาน!' });
    return L;
  }
  function renderStandup() {
    let box = $('#standup');
    if (!standup.on) { if (box) box.remove(); return; }
    if (!box) {
      box = document.createElement('section');
      box.id = 'standup';
      box.className = 'standup';
      permitHomeEl().appendChild(box);
      box.addEventListener('click', (e) => {
        const b = e.target.closest('button');
        if (!b) return;
        if (b.dataset.su === 'play') playStandup();
        else if (b.dataset.su === 'stop') { stopSpeech(); }
        else if (b.dataset.su === 'review') openReview();
        else if (b.dataset.su === 'inbox') { endStandup(); openInbox(); }
        else if (b.dataset.su === 'pull') { send({ t: 'inbox-pull' }); toast('ส่งให้ Chrome ดึงงานแล้ว…'); }
        else if (b.dataset.su === 'close') endStandup();
      });
    }
    const h = standup.host;
    box.style.setProperty('--ag', h && h.look ? h.look.shirt : 'var(--sun)');
    box.classList.toggle('wrap', standup.kind === 'pm');
    box.innerHTML = `<header>${h ? av(h.id, 'av') : ''}<div><b>${standup.kind === 'pm' ? 'สรุปเลิกงาน' : 'Standup'} ${new Date().toLocaleDateString('th-TH', { weekday: 'long', day: 'numeric', month: 'short' })}</b><small>${h ? esc(h.name) + ' สรุปให้' : 'สรุปงาน'} · ไม่ใช้ token</small></div>
      <button type="button" class="x" data-su="close" aria-label="ปิด">✕</button></header>
      <ol>${standup.lines.map((l, i) => `<li class="${i === standup.at ? 'now' : ''}"><span>${l.icon}</span><p>${esc(l.text)}</p></li>`).join('')}</ol>
      <footer>${standup.playing ? '<button type="button" class="btn small ghost" data-su="stop">หยุดพูด</button>' : `<button type="button" class="btn small" data-su="play">ฟัง${h ? esc(h.name) : ''}สรุป</button>`}
      ${standup.lines.some((l) => l.review) ? '<button type="button" class="btn small ghost" data-su="review">เปิดถาดตรวจ</button>' : ''}
      ${standup.lines.some((l) => l.inbox) ? '<button type="button" class="btn small ghost" data-su="inbox">เปิดบอร์ดงานเข้า</button>' : ''}
      ${standup.lines.some((l) => l.pull) && state.inbox && state.inbox.ext && state.inbox.ext.live ? '<button type="button" class="btn small ghost" data-su="pull">ดึงงานตอนนี้</button>' : ''}</footer>`;
  }
  // due once a day, after 5 am; manual = from Ctrl+K
  function startStandup(manual) {
    if (standup.on || !state.config || replay.on) return;
    if (!manual && (!standupOn() || new Date().getHours() < 5 || localStorage.getItem('ao.standupDay') === standupDayKey() || (!state.tickets.size && !inboxItems().length))) return;
    try { localStorage.setItem('ao.standupDay', standupDayKey()); } catch { /* ignore */ }
    standup.kind = 'am';
    standup.host = standupHost();
    standup.lines = standupLines();
    standup.on = true; standup.at = -1; standup.playing = false;
    try { localStorage.setItem('ao.standupAt', String(Date.now())); } catch { /* ignore */ }
    showStandup();
  }
  // once a day in the last 20 minutes before 18:00 (the team goes home at 18:00); manual = from Ctrl+K
  function startWrap(manual) {
    if (standup.on || !state.config || replay.on) return;
    const now = new Date();
    if (!manual && (!wrapOn() || now.getHours() !== 17 || now.getMinutes() < 40 || localStorage.getItem('ao.wrapDay') === standupDayKey() || !state.tickets.size)) return;
    try { localStorage.setItem('ao.wrapDay', standupDayKey()); } catch { /* ignore */ }
    standup.kind = 'pm';
    standup.host = standupHost();
    standup.lines = wrapLines();
    standup.on = true; standup.at = -1; standup.playing = false;
    showStandup();
  }
  function showStandup() {
    renderStandup();
    const h = standup.host;
    if (!h) return;
    // they come to you; busy at the desk = you go to them
    const greet = () => { Office.setTalking(h.id); Office.say(h.id, standup.lines[0].bubble || '☀️', 4); };
    if (!Office.summon(h.id, greet)) Office.walkToAgent(h.id, greet);
  }
  async function playStandup() {
    if (!standup.on || standup.playing) return;
    standup.playing = true;
    const h = standup.host;
    if (h) Office.setTalking(h.id);
    const run = tts.run + 1;   // speak() bumps it once; anything after that = stopped
    for (let i = 0; i < standup.lines.length; i++) {
      standup.at = i; renderStandup();
      const ok = await speak(speechText(standup.lines[i].text.replace(/#\d+\s*/g, ''), 900), h ? h.id : null);
      if (!ok || !standup.on || tts.run !== run + i) break;
      if (i === standup.lines.length - 1 && standup.kind === 'pm') Office.waveAll(['เจอกันพรุ่งนี้ 👋', 'กลับบ้านดีๆ นะ', 'เลิกงาน! 🎉', 'พักผ่อนเยอะๆ', 'บาย 👋']);
    }
    standup.playing = false; standup.at = -1;
    renderStandup();
  }
  function endStandup() {
    if (standup.on && standup.kind === 'pm' && !standup.playing) Office.waveAll(['เจอกันพรุ่งนี้ 👋', 'กลับบ้านดีๆ นะ', 'บาย 👋']);
    if (standup.playing) stopSpeech();
    standup.on = false; standup.playing = false;
    renderStandup();
    Office.setTalking(state.chatWith || null);
  }

  /* ================= the season's decorations (Office picks them from the date; ao.fest = one picked to try) ================= */

  try { Office.setFestival(localStorage.getItem('ao.fest') || ''); } catch { /* ignore */ }
  function festTick() {
    const f = Office.checkFestival();
    if (!f) return;
    const seen = `${standupDayKey()}|${f.key}`;
    if (localStorage.getItem('ao.festSeen') === seen || document.body.classList.contains('booting')) return;
    try { localStorage.setItem('ao.festSeen', seen); } catch { /* ignore */ }
    toast(`${f.icon} ออฟฟิศแต่งรับ${f.name}แล้ว`, 'ok');
  }
  function pickFestival(mode) {
    try { if (mode) localStorage.setItem('ao.fest', mode); else localStorage.removeItem('ao.fest'); } catch { /* ignore */ }
    const f = Office.setFestival(mode);
    toast(mode === 'off' ? 'ปิดของแต่งเทศกาลแล้ว' : f ? `${f.icon} แต่งออฟฟิศแบบ${f.name}${mode ? ' (ลองดู)' : ''}` : 'วันนี้ไม่ใช่ช่วงเทศกาล ออฟฟิศแต่งตามปกติ', 'ok');
  }

  /* ================= arrange the office yourself (decor mode): Office places, picks up and saves; this is the bar ================= */

  const decor = { on: false, thumbs: new Map() };
  function decorOn() { return $('#app').classList.contains('decor-on'); }   // hoisted: the dock asks before this block has run
  // the office drawing hit an error and carried on: keep it in data/client-errors.log so the cause can be found
  Office.onError = (info) => send({ t: 'client-error', ...info, ua: navigator.userAgent.slice(0, 160), size: `${innerWidth}x${innerHeight}` });
  Office.onDecor = (list) => send({ t: 'decor-save', decor: list });
  Office.onDecorMsg = (text) => toast(text, 'error');
  Office.onDecorState = () => renderDecorBar();
  function decorThumb(t, v) {
    const k = `${t}|${v}`;
    if (!decor.thumbs.has(k)) decor.thumbs.set(k, Office.decorThumb(t, v, 56));
    return decor.thumbs.get(k);
  }
  function renderDecorBar() {
    let bar = $('#decorBar');
    if (!decor.on) { if (bar) bar.remove(); return; }
    if (!bar) {
      bar = document.createElement('section');
      bar.id = 'decorBar';
      bar.className = 'decor-bar';
      $('.stage').appendChild(bar);
      bar.addEventListener('click', onDecorBar);
    }
    const ed = Office.decorEdit || {}, hold = ed.hold, cat = Office.decorCatalog();
    const n = (Office.decor || []).length, bad = Office.decorBad();
    const item = hold && cat.find((c) => c.t === hold.t);
    const hint = item
      ? `<b>${esc(item.name)}</b> คลิกในห้องเพื่อวาง${item.rot ? ' · R หมุน' : ''}${ed.from ? ' · Delete ลบ · Esc วางคืนที่เดิม' : ' · Esc เลิกถือ'}`
      : 'เลือกของด้านล่าง แล้วคลิกในห้องเพื่อวาง · คลิกของที่วางไว้ (กรอบทอง) เพื่อย้าย';
    const scroll = bar.querySelector('.db-items') ? bar.querySelector('.db-items').scrollLeft : 0;
    bar.innerHTML = `<header><b class="db-title">จัดห้อง</b><span class="db-hint">${hint}</span>
      ${hold ? `${item && item.rot ? '<button type="button" class="btn small ghost" data-db="rot">หมุน</button>' : ''}${ed.from ? '<button type="button" class="btn small ghost danger" data-db="del">ลบชิ้นนี้</button>' : ''}<button type="button" class="btn small ghost" data-db="cancel">${ed.from ? 'วางคืน' : 'เลิกถือ'}</button>` : ''}
      <span class="db-n">วางแล้ว ${n} ชิ้น${bad ? ` · วางไม่ได้ ${bad}` : ''}</span>
      ${n ? '<button type="button" class="btn small ghost" data-db="clear">ล้างทั้งหมด</button>' : ''}<button type="button" class="btn small" data-db="done">เสร็จ</button></header>
      <div class="db-items">${cat.map((c) => {
        const on = hold && hold.t === c.t, v = on ? hold.v : 0;
        return `<button type="button" class="db-item${on ? ' on' : ''}" data-t="${c.t}" title="${esc(c.name)}${c.vs > 1 ? ' · กดซ้ำเพื่อเปลี่ยนแบบ' : ''}"><img src="${decorThumb(c.t, v)}" alt=""><span>${esc(c.name)}</span>${c.vs > 1 ? `<i class="db-vs">${v + 1}/${c.vs}</i>` : ''}</button>`;
      }).join('')}</div>`;
    bar.querySelector('.db-items').scrollLeft = scroll;
  }
  async function onDecorBar(e) {
    const b = e.target.closest('button');
    if (!b) return;
    const ed = Office.decorEdit || {};
    if (b.dataset.t) {
      const c = Office.decorCatalog().find((x) => x.t === b.dataset.t);
      const again = ed.hold && ed.hold.t === c.t && !ed.from;
      Office.decorHold(c.t, again ? (ed.hold.v + 1) % c.vs : 0);
      return;
    }
    const act = b.dataset.db;
    if (act === 'done') decorExit();
    else if (act === 'rot') Office.decorRotate();
    else if (act === 'del') Office.decorDelete();
    else if (act === 'cancel') Office.decorCancel();
    else if (act === 'clear' && await ask({ title: 'ล้างของที่วางเองทั้งหมด?', text: 'ของที่คุณวางไว้ในออฟฟิศจะหายทั้งหมด (ของเดิมของออฟฟิศไม่หาย)', ok: 'ล้างทั้งหมด', danger: true })) Office.decorClear();
  }
  function toggleDecor() {
    if (decor.on) return decorExit();
    if (Office.scene !== 'office') { toast('จัดห้องได้ในออฟฟิศ ขึ้นลิฟต์กลับไปก่อนนะ'); return; }
    if (!Office.decorMode(true)) return;
    decor.on = true;
    $('#app').classList.add('decor-on');
    renderDecorBar();
    renderZones();
  }
  function decorExit() {
    Office.decorMode(false);
    decor.on = false;
    $('#app').classList.remove('decor-on');
    renderDecorBar();
    renderZones();
  }
  window.addEventListener('keydown', (e) => {
    if (!decor.on || e.key !== 'Escape' || document.querySelector('dialog[open]')) return;
    e.preventDefault(); e.stopImmediatePropagation();
    if (!Office.decorCancel()) decorExit();
  }, true);

  /* ================= the arcade in the lounge: Bug Snake (E at the cabinet / Ctrl+K), idle people come to watch ================= */

  const ARC_N = 18, ARC_CELL = 20;   // 18 x 18 cells of 20 px
  const ARC_DIRS = { up: [0, -1], down: [0, 1], left: [-1, 0], right: [1, 0] };
  const ARC_KEYS = { ArrowUp: 'up', KeyW: 'up', ArrowDown: 'down', KeyS: 'down', ArrowLeft: 'left', KeyA: 'left', ArrowRight: 'right', KeyD: 'right' };
  const arc = { on: false, state: 'idle', snake: [], dir: 'right', queue: [], bug: null, gold: null, score: 0, acc: 0, last: 0, raf: 0, watchers: [], scores: [], passed: new Set(), flash: null };
  const arcHash = (s) => { let h = 2166136261; for (const ch of String(s)) { h ^= ch.charCodeAt(0); h = Math.imul(h, 16777619); } return h >>> 0; };
  // the team are on the board too, each with a score of their own to beat
  const arcRivals = () => [...state.agents.values()].map((a) => ({ id: a.id, name: a.name, score: 6 + (arcHash(a.id) % 23) }));
  const arcBest = () => Math.max(0, ...arc.scores.map((s) => s.score));
  const arcStep = () => Math.max(70, 150 - arc.score * 3);
  function arcBeep(f, dur = 0.08, f2) {
    if (!display.sfx || !sfx.ctx || sfx.ctx.state !== 'running') return;
    const c = sfx.ctx, t = c.currentTime + 0.005, o = c.createOscillator(), g = c.createGain();
    o.type = 'square'; o.frequency.setValueAtTime(f, t);
    if (f2) o.frequency.exponentialRampToValueAtTime(f2, t + dur);
    g.gain.setValueAtTime(0.04, t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(c.destination); o.start(t); o.stop(t + dur + 0.02);
  }
  // a watcher (or a named person) says something over their head
  function arcSay(lines, who) {
    const id = who || (arc.watchers.length ? arc.watchers[Math.floor(Math.random() * arc.watchers.length)] : null);
    if (id) Office.say(id, lines[Math.floor(Math.random() * lines.length)], 2.6);
  }
  function arcFree() {
    const used = new Set(arc.snake.map(([x, y]) => `${x},${y}`));
    if (arc.bug) used.add(`${arc.bug[0]},${arc.bug[1]}`);
    if (arc.gold) used.add(`${arc.gold.x},${arc.gold.y}`);
    for (let k = 0; k < 400; k++) { const x = Math.floor(Math.random() * ARC_N), y = Math.floor(Math.random() * ARC_N); if (!used.has(`${x},${y}`)) return [x, y]; }
    return null;
  }
  function arcStart() {
    const m = Math.floor(ARC_N / 2);
    Object.assign(arc, { state: 'play', snake: [[m, m], [m - 1, m], [m - 2, m]], dir: 'right', queue: [], bug: null, gold: null, score: 0, acc: 0, passed: new Set(), flash: null });
    arc.bug = arcFree();
    arc.last = performance.now();
    arcSay(['สู้ๆ!', 'ขอดูด้วย 👀', 'เอาให้ทะลุ 20!', 'ระวังชนตัวเองนะ']);
    arcOverlay();
    arcLoop();
  }
  function arcTurn(d) {
    const last = arc.queue.length ? arc.queue[arc.queue.length - 1] : arc.dir;
    const [ax, ay] = ARC_DIRS[last], [bx, by] = ARC_DIRS[d];
    if (ax + bx === 0 && ay + by === 0) return;   // no turning back into yourself
    if (d !== last && arc.queue.length < 3) arc.queue.push(d);
  }
  function arcTick() {
    if (arc.queue.length) arc.dir = arc.queue.shift();
    const [dx, dy] = ARC_DIRS[arc.dir], [hx, hy] = arc.snake[0];
    const nx = hx + dx, ny = hy + dy;
    const eat = arc.bug && nx === arc.bug[0] && ny === arc.bug[1];
    const gold = arc.gold && nx === arc.gold.x && ny === arc.gold.y;
    const body = eat || gold ? arc.snake : arc.snake.slice(0, -1);
    if (nx < 0 || ny < 0 || nx >= ARC_N || ny >= ARC_N || body.some(([x, y]) => x === nx && y === ny)) return arcOver();
    arc.snake.unshift([nx, ny]);
    if (eat || gold) {
      const was = arc.score;
      arc.score += gold ? 5 : 1;
      if (gold) { arc.gold = null; arcBeep(1320, 0.14, 1760); } else { arc.bug = arcFree(); arcBeep(880, 0.06); }
      if (!arc.gold && Math.random() < 0.18) { const p = arcFree(); if (p) arc.gold = { x: p[0], y: p[1], until: performance.now() + 6000 }; }
      if (Math.floor(arc.score / 10) > Math.floor(was / 10)) arcSay([`โห ${arc.score} แล้ว! 🔥`, 'เก่งจัด', `${arc.score} คะแนน! 👏`]);
      // passed someone on the board: they notice
      for (const r of arcRivals()) if (was <= r.score && arc.score > r.score && !arc.passed.has(r.id)) {
        arc.passed.add(r.id);
        arc.flash = { text: `แซง ${r.name} แล้ว!`, until: performance.now() + 1600 };
        arcSay(['เฮ้ย แซงแล้ว 😱', 'เดี๋ยวเอาคืน 😤', 'ไม่จริงน่า!'], r.id);
      }
    } else arc.snake.pop();
    if (arc.gold && performance.now() > arc.gold.until) arc.gold = null;
    $('#arcScore').textContent = arc.score;
  }
  function arcOver() {
    arc.state = 'over';
    cancelAnimationFrame(arc.raf);
    arcBeep(330, 0.4, 110);
    const best = arcBest();
    if (arc.score > 0) send({ t: 'arcade-score', score: arc.score });
    if (arc.score > best && arc.score > 0) arcSay(['สถิติใหม่! 🎉', 'ตำนานตู้เกม 🏆', 'สุดยอด!']);
    else arcSay(['เสียดาย!', 'อีกตาๆ', 'เกือบแล้ว 😅']);
    arc.newBest = arc.score > best && arc.score > 0;
    arcDraw();
    arcOverlay();
  }
  function arcLoop() {
    cancelAnimationFrame(arc.raf);
    const frame = (now) => {
      if (!arc.on || arc.state !== 'play') return;
      arc.acc += Math.min(250, now - arc.last); arc.last = now;
      while (arc.acc >= arcStep() && arc.state === 'play') { arc.acc -= arcStep(); arcTick(); }
      if (arc.state !== 'play') return;
      arcDraw();
      arc.raf = requestAnimationFrame(frame);
    };
    arc.raf = requestAnimationFrame(frame);
  }
  function arcBugAt(c, x, y, gold, t) {
    const cx = x * ARC_CELL + ARC_CELL / 2, cy = y * ARC_CELL + ARC_CELL / 2, wig = Math.sin(t / 90) * 1.2;
    if (gold) { c.fillStyle = 'rgba(255,214,90,.25)'; c.beginPath(); c.arc(cx, cy, 11 + Math.sin(t / 120) * 2, 0, Math.PI * 2); c.fill(); }
    c.strokeStyle = gold ? '#ffe28a' : '#ffb0b0'; c.lineWidth = 1.2;
    for (const k of [-1, 0, 1]) { c.beginPath(); c.moveTo(cx - 3, cy + k * 3); c.lineTo(cx - 8, cy + k * 4 + wig); c.moveTo(cx + 3, cy + k * 3); c.lineTo(cx + 8, cy + k * 4 - wig); c.stroke(); }
    c.beginPath(); c.moveTo(cx - 1.5, cy - 6); c.lineTo(cx - 4, cy - 10); c.moveTo(cx + 1.5, cy - 6); c.lineTo(cx + 4, cy - 10); c.stroke();
    c.fillStyle = gold ? '#ffcc33' : '#ff4d5e'; c.beginPath(); c.ellipse(cx, cy + 1, 5.5, 7, 0, 0, Math.PI * 2); c.fill();
    c.fillStyle = gold ? '#7a5a00' : '#2b0b10';
    c.beginPath(); c.arc(cx, cy - 5, 3, 0, Math.PI * 2); c.fill();
    c.fillRect(cx - 0.5, cy - 3, 1, 10);
    for (const [ox, oy] of [[-2.5, 0], [2.5, 2], [-2, 4]]) { c.beginPath(); c.arc(cx + ox, cy + oy, 1.1, 0, Math.PI * 2); c.fill(); }
  }
  function arcDraw() {
    const cv = $('#arcCanvas'), c = cv.getContext('2d'), t = performance.now(), S = ARC_N * ARC_CELL;
    c.setTransform(cv.width / S, 0, 0, cv.height / S, 0, 0);
    c.fillStyle = '#081022'; c.fillRect(0, 0, S, S);
    c.strokeStyle = 'rgba(90,168,255,.07)'; c.lineWidth = 1;
    for (let i = 1; i < ARC_N; i++) { c.beginPath(); c.moveTo(i * ARC_CELL + 0.5, 0); c.lineTo(i * ARC_CELL + 0.5, S); c.moveTo(0, i * ARC_CELL + 0.5); c.lineTo(S, i * ARC_CELL + 0.5); c.stroke(); }
    if (arc.bug) arcBugAt(c, arc.bug[0], arc.bug[1], false, t);
    if (arc.gold) arcBugAt(c, arc.gold.x, arc.gold.y, true, t);
    const n = arc.snake.length;
    arc.snake.slice().reverse().forEach(([x, y], k) => {
      const i = n - 1 - k, head = i === 0, f = 1 - (i / Math.max(1, n)) * 0.45;
      c.fillStyle = head ? '#ffd34d' : `rgba(${Math.round(255 * f)},${Math.round(170 * f + 20)},${Math.round(60 * f)},1)`;
      const pad = head ? 1 : 2.5;
      c.beginPath(); c.roundRect(x * ARC_CELL + pad, y * ARC_CELL + pad, ARC_CELL - pad * 2, ARC_CELL - pad * 2, head ? 6 : 5); c.fill();
      if (head) {
        const [dx, dy] = ARC_DIRS[arc.dir], cx = x * ARC_CELL + 10, cy = y * ARC_CELL + 10;
        for (const s of [-1, 1]) {
          const ex = cx + dx * 3 + dy * s * 4, ey = cy + dy * 3 - dx * s * 4;
          c.fillStyle = '#fff'; c.beginPath(); c.arc(ex, ey, 2.6, 0, Math.PI * 2); c.fill();
          c.fillStyle = '#1a1a2e'; c.beginPath(); c.arc(ex + dx, ey + dy, 1.3, 0, Math.PI * 2); c.fill();
        }
      }
    });
    if (arc.flash && t < arc.flash.until) {
      c.globalAlpha = Math.min(1, (arc.flash.until - t) / 500);
      c.font = `600 18px ${getComputedStyle(document.body).fontFamily}`; c.textAlign = 'center';
      c.fillStyle = '#7dffa8'; c.fillText(arc.flash.text, S / 2, 34); c.textAlign = 'left'; c.globalAlpha = 1;
    }
  }
  // the start / game over card over the screen, with the board (you and the team)
  function arcOverlay() {
    const box = $('#arcOver'), me = state.config ? state.config.player.name : 'คุณ';
    $('#arcBest').textContent = `BEST ${arcBest()}`;
    if (arc.state === 'play') { box.hidden = true; return; }
    const rows = [...arc.scores.slice(0, 10).map((s) => ({ name: s.name, score: s.score, me: true, ts: s.ts })), ...arcRivals()]
      .sort((a, b) => b.score - a.score).slice(0, 7);
    const board = `<ol class="arc-board">${rows.map((r, i) => `<li class="${r.me ? 'me' : ''}${r.me && arc.state === 'over' && r.score === arc.score && arc.newBest && i === rows.findIndex((x) => x.me) ? ' new' : ''}"><span>${i + 1}</span>${r.id ? av(r.id, 'av sm') : '<i class="arc-you">🕹️</i>'}<b>${esc(r.me ? me : r.name)}</b><em>${r.score}</em></li>`).join('')}</ol>`;
    box.hidden = false;
    box.innerHTML = arc.state === 'pause'
      ? '<div class="arc-card"><h3>พักเกม</h3><button type="button" class="btn primary" data-arc="resume">เล่นต่อ (Space)</button></div>'
      : arc.state === 'over'
        ? `<div class="arc-card"><h3>${arc.newBest ? '🏆 สถิติใหม่!' : 'GAME OVER'}</h3><p class="arc-big">${arc.score}</p>${board}<button type="button" class="btn primary" data-arc="start">เล่นอีก (Space)</button></div>`
        : `<div class="arc-card"><h3>BUG SNAKE</h3><p>กินบั๊ก 🐛 ให้ได้มากที่สุด บั๊กทอง = 5 คะแนน ชนกำแพงหรือตัวเอง = จบ</p>${board}<button type="button" class="btn primary" data-arc="start">เริ่มเล่น (Space)</button></div>`;
  }
  async function openArcade() {
    if (arc.on) return;
    const dlg = $('#arcadeDialog');
    arc.on = true; arc.state = 'idle'; arc.snake = []; arc.bug = null; arc.gold = null; arc.score = 0;
    $('#arcScore').textContent = '0';
    dlg.show();
    arcDraw(); arcOverlay();
    arc.watchers = Office.arcadeCrowd(true);
    if (Office.zoom < 1.8) Office.zoomGoal = 2.1;
    Office.follow = true;
    const res = await requestDir({ t: 'arcade-get' });
    if (res && res.scores) { arc.scores = res.scores; if (arc.state !== 'play') arcOverlay(); }
  }
  function closeArcade() {
    if (!arc.on) return;
    arc.on = false;
    cancelAnimationFrame(arc.raf);
    $('#arcadeDialog').close();
    Office.arcadeCrowd(false);
    arc.watchers = [];
  }
  function arcSpace() {
    if (arc.state === 'play') { arc.state = 'pause'; cancelAnimationFrame(arc.raf); arcOverlay(); }
    else if (arc.state === 'pause') { arc.state = 'play'; arc.last = performance.now(); arcOverlay(); arcLoop(); }
    else arcStart();
  }
  window.addEventListener('keydown', (e) => {
    if (!arc.on || typingTarget(e)) return;
    const d = ARC_KEYS[e.code];
    if (d) { if (arc.state === 'play') arcTurn(d); else if (arc.state !== 'pause') arcStart(); }
    else if (e.code === 'Space' || e.code === 'Enter') arcSpace();
    else if (e.code === 'KeyP' && arc.state === 'play') arcSpace();
    else if (e.code === 'Escape') closeArcade();
    else return;
    e.preventDefault(); e.stopImmediatePropagation();
  }, true);
  $('#arcClose').addEventListener('click', closeArcade);
  $('#arcOver').addEventListener('click', (e) => { const b = e.target.closest('[data-arc]'); if (b) arcSpace(); });
  $('#arcPad').addEventListener('pointerdown', (e) => {
    const b = e.target.closest('[data-d]');
    if (!b) return;
    e.preventDefault();
    if (arc.state === 'play') arcTurn(b.dataset.d); else if (arc.state !== 'pause') arcStart();
  });
  // swipe on the screen (phones)
  let arcSwipe = null;
  $('#arcCanvas').addEventListener('pointerdown', (e) => { arcSwipe = { x: e.clientX, y: e.clientY }; });
  $('#arcCanvas').addEventListener('pointerup', (e) => {
    if (!arcSwipe) return;
    const dx = e.clientX - arcSwipe.x, dy = e.clientY - arcSwipe.y;
    arcSwipe = null;
    if (Math.hypot(dx, dy) < 18) return;
    const d = Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 'right' : 'left') : (dy > 0 ? 'down' : 'up');
    if (arc.state === 'play') arcTurn(d); else if (arc.state !== 'pause') arcStart();
  });

  /* ================= work log: every tool call an agent made, what ran and what came back (server: traces) ================= */
  // In the chat each tool line opens to the command and its output; ⌨ terminal shows a whole task like a terminal,
  // live while it runs. Secrets are masked on the server before anything is kept.
  const TR_ICON = { bash: ic('terminal'), git: ic('branch'), db: ic('database'), read: ic('file'), edit: ic('pencil'), search: ic('search'), web: ic('globe'), agent: ic('workflow'), todo: ic('list'), mcp: ic('plug'), tool: ic('sliders') };
  const TR_NAME = { bash: 'คำสั่ง', git: 'git', db: 'ฐานข้อมูล', read: 'อ่านไฟล์', edit: 'แก้ไฟล์', search: 'ค้นหา', web: 'เว็บ', agent: 'ผู้ช่วยย่อย', todo: 'เช็กลิสต์', mcp: 'เครื่องมือ', tool: 'เครื่องมือ' };
  const TR_FILTER = { all: null, cmd: ['bash', 'git', 'db'], db: ['db'], file: ['read', 'edit', 'search'], web: ['web', 'mcp', 'agent'] };
  const trc = { cache: new Map(), open: new Set(), loading: new Set(), dlg: null, agentId: null, taskId: null, filter: 'all', wide: new Set() };
  const traceStep = (taskId, id) => { const t = trc.cache.get(taskId); return t ? t.steps.find((s) => s.id === id) : null; };
  async function loadTrace(taskId) {
    if (trc.loading.has(taskId)) return;
    trc.loading.add(taskId);
    const res = await requestDir({ t: 'trace-get', taskId });
    trc.loading.delete(taskId);
    const live = trc.cache.get(taskId);
    const steps = (res && res.steps) || [];
    // steps that arrived live meanwhile win over the saved copy
    if (live) for (const s of live.steps) { const i = steps.findIndex((x) => x.id === s.id); if (i < 0) steps.push(s); else steps[i] = s; }
    trc.cache.set(taskId, { steps, cut: (res && res.cut) || 0, loaded: true });
    followTask.update({ t: 'trace', taskId });
    if (trc.dlg && trc.dlg.open && trc.taskId === taskId) renderTerm();
    if (state.chatWith) renderThread();
  }
  function onTrace(msg) {
    let t = trc.cache.get(msg.taskId);
    if (!t) { t = { steps: [], cut: 0, loaded: false }; trc.cache.set(msg.taskId, t); }
    const i = t.steps.findIndex((s) => s.id === msg.step.id);
    if (i < 0) t.steps.push(msg.step); else t.steps[i] = msg.step;
    if (trc.dlg && trc.dlg.open && trc.agentId === msg.agentId) {
      // follow the agent onto its new task while you watch it work
      const tk = state.tasks.get(trc.taskId);
      if ($('#followStage').hidden && trc.taskId !== msg.taskId && (!tk || tk.status !== 'running')) { trc.taskId = msg.taskId; if (!t.loaded) loadTrace(msg.taskId); }
      if (trc.taskId === msg.taskId) renderTerm(true);
    }
    if (trc.open.has(msg.step.id) && state.chatWith === msg.agentId) renderThread();
    if (state.chatWith === msg.agentId) deskSoon();
  }
  const trSec = (ms) => (ms == null ? '' : ms < 1000 ? `${ms} ms` : ms < 60000 ? `${(ms / 1000).toFixed(1)} s` : `${Math.floor(ms / 60000)} น. ${Math.round((ms % 60000) / 1000)} ว.`);
  // the line that says what the step did, per kind
  function traceWhat(s) {
    const i = s.in || {};
    if (i.cmd != null) return { code: i.cmd, note: i.desc };
    if (i.sql) return { code: i.sql, note: s.tool.replace(/^mcp__([^_]+)__/, '$1 › ') };
    if (i.file) return { code: i.file, note: s.kind === 'read' ? [i.from ? `จากบรรทัด ${i.from}` : '', s.lines ? `${s.lines} บรรทัด` : i.lines ? `${i.lines} บรรทัด` : ''].filter(Boolean).join(' · ') : s.tool };
    if (i.pattern != null) return { code: i.pattern, note: [i.path, i.glob].filter(Boolean).join(' · ') };
    if (i.url) return { code: i.url, note: s.tool };
    if (i.desc) return { code: i.desc, note: i.prompt };
    if (i.todos != null) return { code: `${i.todos} ข้อ`, note: 'อัปเดตเช็กลิสต์' };
    return { code: `${s.tool.replace(/^mcp__([^_]+)__/, '$1 › ')}`, note: i.args };
  }
  function traceHTML(s, inline) {
    const w = traceWhat(s);
    const out = s.st !== 'err' && (s.kind === 'edit' || s.kind === 'todo') ? '' : s.out || '';   // "file updated" / "ok": nothing to read
    const lines = out ? out.split('\n') : [];
    const wide = trc.wide.has(s.id), cut = !wide && lines.length > (inline ? 14 : 8);
    const st = s.st === 'run' ? '<span class="tr-st run"><i></i>กำลังรัน</span>' : s.st === 'err' ? `<span class="tr-st err">✕ ${trSec(s.ms)}</span>` : s.st === 'stop' ? '<span class="tr-st stop">หยุด</span>' : `<span class="tr-st ok">✓ ${trSec(s.ms)}</span>`;
    const t = new Date(s.ts);
    const diff = s.kind === 'edit' && s.in && s.in.file ? `<button type="button" class="tr-diff" data-tr-diff="${esc(s.in.file)}">ดู diff</button>` : '';
    return `<div class="tr-step k-${esc(s.kind)} st-${esc(s.st)}${s.sub ? ' sub' : ''}">
      <div class="tr-head">${inline ? '' : `<span class="tr-time">${t.toLocaleTimeString('th-TH', { hour12: false })}</span>`}<span class="tr-ic" title="${esc(TR_NAME[s.kind] || '')}">${TR_ICON[s.kind] || ic('sliders')}</span><code class="tr-cmd">${esc(w.code || '')}</code>${st}</div>
      ${w.note ? `<div class="tr-note">${esc(String(w.note).slice(0, 300))}</div>` : ''}
      ${out ? `<pre class="tr-out${s.st === 'err' ? ' err' : ''}">${esc((cut ? lines.slice(0, inline ? 14 : 8) : lines).join('\n'))}</pre>${cut ? `<button type="button" class="tr-wide" data-tr-wide="${esc(s.id)}">ดูทั้งหมด ${lines.length} บรรทัด</button>` : ''}` : ''}${diff}
    </div>`;
  }
  // ---- the terminal window: one agent, one task at a time, live while it runs ----
  function termDlg() {
    if (trc.dlg) return trc.dlg;
    const d = document.createElement('dialog');
    d.id = 'termDialog';
    d.className = 'term';
    d.innerHTML = `<header class="tm-top"><span class="tm-who" id="tmWho"></span><select id="tmTask" aria-label="งาน"></select><div class="tm-filters" id="tmFilters">${Object.keys(TR_FILTER).map((k) => `<button type="button" data-tm-f="${k}">${{ all: 'ทั้งหมด', cmd: 'คำสั่ง', db: 'ฐานข้อมูล', file: 'ไฟล์', web: 'เว็บ/เครื่องมือ' }[k]}</button>`).join('')}</div><button type="button" class="tm-x" data-tm="close" aria-label="ปิด">✕</button></header>
      <div class="tm-body" id="tmBody"></div>
      <footer class="tm-foot" id="tmFoot"></footer>
      <div class="tm-permits" id="tmPermits"></div>`;
    document.body.appendChild(d);
    d.addEventListener('close', () => placePermits());
    d.addEventListener('click', (e) => {
      if (e.target === d || e.target.closest('[data-tm="close"]')) return d.close();
      const f = e.target.closest('[data-tm-f]');
      if (f) { trc.filter = f.dataset.tmF; renderTerm(); }
    });
    $('#tmTask').addEventListener('change', (e) => { trc.taskId = e.target.value; if (!(trc.cache.get(trc.taskId) || {}).loaded) loadTrace(trc.taskId); renderTerm(); });
    trc.dlg = d;
    return d;
  }
  function termTasks(agentId) {
    return [...state.tasks.values()].filter((t) => t.agentId === agentId).sort((a, b) => (b.startedAt || b.createdAt) - (a.startedAt || a.createdAt)).slice(0, 40);
  }
  function openTerm(agentId, taskId) {
    const d = termDlg();
    trc.agentId = agentId;
    const tasks = termTasks(agentId);
    trc.taskId = taskId || (tasks.find((t) => t.status === 'running') || tasks[0] || {}).id || null;
    if (trc.taskId && !(trc.cache.get(trc.taskId) || {}).loaded) loadTrace(trc.taskId);
    renderTerm();
    if (!d.open) d.showModal();
    placePermits();
    requestAnimationFrame(() => { const b = $('#tmBody'); b.scrollTop = b.scrollHeight; });
  }
  function renderTerm(live) {
    if (!trc.dlg || !trc.dlg.open && live) return;
    const a = state.agents.get(trc.agentId), body = $('#tmBody');
    const atEnd = body.scrollHeight - body.scrollTop - body.clientHeight < 40;
    $('#tmWho').innerHTML = a ? `${av(a.id, 'av sm')}<b>${esc(a.name)}</b><small>${a.status === 'working' ? '● กำลังทำงาน' : 'ว่าง'}</small>` : '';
    const MODE = { chat: 'แชท', work: 'งาน', plan: 'แผน', peer: 'QA ตรวจ', integrate: 'รวมงาน', compact: 'สรุป' };
    $('#tmTask').innerHTML = termTasks(trc.agentId).map((t) => {
      const tk = t.ticketId && state.tickets.get(t.ticketId);
      const label = `${clock(t.startedAt || t.createdAt)} · ${MODE[t.mode] || t.mode}${tk ? ` #${tk.no}` : ''} · ${(tk ? tk.title : t.text || '').replace(/\s+/g, ' ').slice(0, 48)}${t.status === 'running' ? ' ●' : ''}`;
      return `<option value="${esc(t.id)}"${t.id === trc.taskId ? ' selected' : ''}>${esc(label)}</option>`;
    }).join('') || '<option>ยังไม่มีงาน</option>';
    $$('#tmFilters [data-tm-f]').forEach((b) => b.classList.toggle('on', b.dataset.tmF === trc.filter));
    const t = trc.taskId && trc.cache.get(trc.taskId), keep = TR_FILTER[trc.filter];
    const steps = t ? t.steps.filter((s) => !keep || keep.includes(s.kind)) : [];
    const tk = trc.taskId && state.tasks.get(trc.taskId);
    body.innerHTML = !t || (!t.loaded && !t.steps.length) ? '<p class="tm-empty">กำลังโหลด…</p>'
      : !steps.length ? `<p class="tm-empty">${t.steps.length ? 'ไม่มีขั้นตอนประเภทนี้ในงานนี้' : 'งานนี้ยังไม่มีบันทึก (งานที่ทำก่อนอัปเดตนี้จะไม่มีผลลัพธ์ให้ดู)'}</p>`
      : (t.cut ? `<p class="tm-empty">มีขั้นตอนเก่ากว่านี้อีก ${t.cut} ขั้นที่ไม่ได้เก็บ</p>` : '') + steps.map((s) => traceHTML(s, false)).join('');
    const n = t ? t.steps.length : 0, errs = t ? t.steps.filter((s) => s.st === 'err').length : 0;
    const by = t ? Object.entries(t.steps.reduce((m, s) => ((m[s.kind] = (m[s.kind] || 0) + 1), m), {})).map(([k, v]) => `${TR_ICON[k] || ic('sliders')} ${v}`).join('  ') : '';
    $('#tmFoot').innerHTML = `<span>${n} ขั้นตอน${errs ? ` · <b class="err">${errs} error</b>` : ''}</span><span class="tm-by">${by}</span><span>${tk && tk.status === 'running' ? '● สด' : tk ? `จบเมื่อ ${clock(tk.endedAt || tk.createdAt)}` : ''}</span>`;
    if (!live || atEnd) body.scrollTop = body.scrollHeight;
  }
  // clicks anywhere: a tool line in the chat opens; "show all" widens the output; ⌨ terminal opens the window; diff
  document.addEventListener('click', (e) => {
    const row = e.target.closest('.tl-row');
    if (row) {
      e.preventDefault();
      const id = row.dataset.traceStep, tid = row.dataset.traceTask;
      if (trc.open.has(id)) trc.open.delete(id); else { trc.open.add(id); if (!traceStep(tid, id) && !(trc.cache.get(tid) || {}).loaded) loadTrace(tid); }
      renderThread();
      return;
    }
    const wide = e.target.closest('[data-tr-wide]');
    if (wide) { trc.wide.add(wide.dataset.trWide); if (trc.dlg && trc.dlg.open) renderTerm(true); if (state.chatWith) renderThread(); return; }
    const term = e.target.closest('[data-term-task]');
    if (term) { e.preventDefault(); e.stopPropagation(); const tk = state.tasks.get(term.dataset.termTask); openTerm(tk ? tk.agentId : state.chatWith, term.dataset.termTask); return; }
    const df = e.target.closest('[data-tr-diff]');
    if (df) {
      const li = df.closest('.tl-li'), row = li && li.querySelector('[data-trace-task]');
      const tid = row ? row.dataset.traceTask : trc.dlg && trc.dlg.open ? trc.taskId : null;
      openDiff(tid ? { taskId: tid } : { agentId: state.chatWith });
    }
  }, true);

  /* ================= photo mode (Dock 📷 / Ctrl+K): the office alone, a frame and a filter, saved as a picture ================= */
  // Everything but the office hides; you can still drag and zoom to frame the shot. The picture is the office's layers
  // (Office.photoCanvas) with the filter and frame drawn on top here, so what you saved matches what you saw.
  const ph = { on: false, frame: 'none', filter: 'none', tags: true, url: null };
  const PH_FRAMES = [['none', 'ไม่มี'], ['film', 'ฟิล์ม'], ['polaroid', 'โพลารอยด์'], ['anime', 'การ์ดชื่อตอน']];
  const PH_FILTERS = { none: ['ปกติ', ''], warm: ['อุ่น', 'saturate(1.15) sepia(.18) brightness(1.04)'], vivid: ['สด', 'saturate(1.45) contrast(1.08)'], mono: ['ขาวดำ', 'grayscale(1) contrast(1.1)'], sepia: ['ซีเปีย', 'sepia(.75) contrast(1.02)'] };
  const phDate = () => new Date().toLocaleDateString('th-TH', { day: 'numeric', month: 'long', year: 'numeric' });
  const phEpisode = () => { const d = new Date(), s = new Date(d.getFullYear(), 0, 0); return Math.floor((d - s) / 864e5); };
  const phProject = () => { const p = state.config && state.config.projects.find((x) => x.id === state.config.activeProject); return p ? p.name : ''; };
  function phEls() {
    if ($('#photoBar')) return;
    const bar = document.createElement('div');
    bar.id = 'photoBar';
    bar.className = 'ph-bar';
    document.body.appendChild(bar);
    const fr = document.createElement('div');
    fr.id = 'photoFrame';
    fr.className = 'ph-frame';
    document.body.appendChild(fr);
    bar.addEventListener('click', (e) => {
      const b = e.target.closest('button');
      if (!b) return;
      if (b.dataset.phFrame) ph.frame = b.dataset.phFrame;
      else if (b.dataset.phFilter) ph.filter = b.dataset.phFilter;
      else if (b.dataset.ph === 'tags') ph.tags = !ph.tags;
      else if (b.dataset.ph === 'shoot') return photoShoot();
      else if (b.dataset.ph === 'exit') return photoMode(false);
      phRender();
    });
  }
  function phRender() {
    $('#photoBar').innerHTML = `<div class="ph-grp"><small>กรอบ</small>${PH_FRAMES.map(([k, n]) => `<button type="button" data-ph-frame="${k}" class="${ph.frame === k ? 'on' : ''}">${n}</button>`).join('')}</div>
      <div class="ph-grp"><small>ฟิลเตอร์</small>${Object.entries(PH_FILTERS).map(([k, [n]]) => `<button type="button" data-ph-filter="${k}" class="${ph.filter === k ? 'on' : ''}">${n}</button>`).join('')}</div>
      <button type="button" data-ph="tags" class="ph-tog${ph.tags ? ' on' : ''}">${ph.tags ? 'ป้ายชื่อ: แสดง' : 'ป้ายชื่อ: ซ่อน'}</button>
      <span class="ph-hint">ลาก/ซูมจัดมุม · Enter ถ่าย · Esc ออก</span>
      <button type="button" data-ph="shoot" class="ph-shoot" aria-label="ถ่ายรูป">ถ่าย</button>
      <button type="button" data-ph="exit" class="ph-exit" aria-label="ออกจากโหมดถ่ายรูป">✕</button>`;
    const app = $('#app');
    app.style.setProperty('--ph-filter', PH_FILTERS[ph.filter][1] || 'none');
    app.classList.toggle('ph-notags', !ph.tags);
    const f = $('#photoFrame');
    f.dataset.frame = ph.frame;
    const name = (state.config && state.config.office.name) || 'Deskside Office';
    f.innerHTML = ph.frame === 'polaroid' ? `<span class="ph-cap">${esc(name)} · ${esc(phDate())}</span>`
      : ph.frame === 'anime' ? `<div class="ph-card"><small>ตอนที่ ${phEpisode()}</small><b>${esc(name)}</b><span>${esc(phProject())} · ${esc(phDate())}</span></div>`
      : ph.frame === 'film' ? `<span class="ph-stamp">${new Date().toLocaleDateString('en-GB').replace(/\//g, ' ')}</span>` : '';
  }
  function photoMode(on) {
    if (on === ph.on) return;
    ph.on = on;
    phEls();
    if (on) { if (decorOn()) toggleDecor(); closeRooms(); if (state.chatWith) closeChat(); toggleSide(true); }
    $('#app').classList.toggle('photo', on);
    document.body.classList.toggle('photo-on', on);
    phRender();
    if (!on) { $('#app').style.removeProperty('--ph-filter'); $('#app').classList.remove('ph-notags'); }
    setTimeout(() => window.dispatchEvent(new Event('resize')), 50);   // the stage grew/shrank with the top bar
  }
  // the frame drawn onto the picture: the same looks as the preview
  function phFramed(src) {
    const W = src.width, H = src.height, name = (state.config && state.config.office.name) || 'Deskside Office';
    const mk = (w, h) => { const cv = document.createElement('canvas'); cv.width = w; cv.height = h; return [cv, cv.getContext('2d')]; };
    if (ph.frame === 'polaroid') {
      const pad = Math.round(W * 0.035), bot = Math.round(H * 0.16);
      const [cv, c] = mk(W + pad * 2, H + pad + bot);
      c.fillStyle = '#fbf9f4'; c.fillRect(0, 0, cv.width, cv.height);
      c.drawImage(src, pad, pad);
      c.fillStyle = 'rgba(0,0,0,.08)'; c.fillRect(pad, pad + H, W, 2);
      c.fillStyle = '#3a3440'; c.font = `500 ${Math.round(bot * 0.32)}px Mitr, sans-serif`; c.textAlign = 'center'; c.textBaseline = 'middle';
      c.fillText(`${name} · ${phDate()}`, cv.width / 2, pad + H + bot / 2);
      return cv;
    }
    const [cv, c] = mk(W, H);
    c.drawImage(src, 0, 0);
    if (ph.frame === 'film') {
      const b = Math.round(H * 0.09);
      c.fillStyle = '#0b0b0d'; c.fillRect(0, 0, W, b); c.fillRect(0, H - b, W, b);
      c.fillStyle = 'rgba(240,235,225,.85)';
      const hw = W / 40, hh = b * 0.34;
      for (let x = hw * 0.5; x < W; x += hw * 1.6) for (const y of [b * 0.33, H - b * 0.67]) { c.beginPath(); c.roundRect(x, y, hw, hh, hh * 0.25); c.fill(); }
      c.fillStyle = '#ffb347'; c.font = `600 ${Math.round(H * 0.035)}px "IBM Plex Mono", monospace`; c.textAlign = 'right'; c.textBaseline = 'bottom';
      c.fillText(new Date().toLocaleDateString('en-GB').replace(/\//g, ' '), W - b * 0.6, H - b - b * 0.25);
    } else if (ph.frame === 'anime') {
      const g = c.createLinearGradient(0, H, W * 0.6, H * 0.55);
      g.addColorStop(0, 'rgba(10,14,34,.78)'); g.addColorStop(1, 'rgba(10,14,34,0)');
      c.fillStyle = g; c.fillRect(0, 0, W, H);
      const x = W * 0.05, s = H / 900;
      c.fillStyle = '#ffc845'; c.fillRect(x, H * 0.735, 120 * s, 6 * s);
      c.textAlign = 'left'; c.textBaseline = 'alphabetic';
      c.font = `500 ${Math.round(26 * s)}px Mitr, sans-serif`; c.fillStyle = '#ffd98a'; c.fillText(`ตอนที่ ${phEpisode()}`, x, H * 0.72);
      c.font = `700 ${Math.round(78 * s)}px Mitr, sans-serif`; c.lineWidth = 8 * s; c.strokeStyle = 'rgba(20,24,60,.85)'; c.lineJoin = 'round';
      c.strokeText(name, x, H * 0.83); c.fillStyle = '#ffffff'; c.fillText(name, x, H * 0.83);
      c.font = `400 ${Math.round(28 * s)}px Mitr, sans-serif`; c.fillStyle = '#e8ecf8'; c.fillText(`${phProject()} · ${phDate()}`, x, H * 0.885);
    }
    return cv;
  }
  async function photoShoot() {
    const base = Office.photoCanvas({ tags: ph.tags });
    let src = base;
    const flt = PH_FILTERS[ph.filter][1];
    if (flt) { const cv = document.createElement('canvas'); cv.width = base.width; cv.height = base.height; const c = cv.getContext('2d'); c.filter = flt; c.drawImage(base, 0, 0); src = cv; }
    const out = phFramed(src);
    const fl = document.createElement('div'); fl.className = 'ph-flash'; document.body.appendChild(fl); setTimeout(() => fl.remove(), 700);
    sfxShutter();
    const blob = await new Promise((ok) => out.toBlob(ok, 'image/png'));
    if (!blob) return toast('ถ่ายรูปไม่ได้');
    if (ph.url) URL.revokeObjectURL(ph.url);
    ph.url = URL.createObjectURL(blob);
    ph.blob = blob;
    let d = $('#photoDlg');
    if (!d) {
      d = document.createElement('dialog');
      d.id = 'photoDlg'; d.className = 'ph-dlg';
      document.body.appendChild(d);
      d.addEventListener('click', async (e) => {
        if (e.target === d) return d.close();
        const b = e.target.closest('[data-phd]');
        if (!b) return;
        if (b.dataset.phd === 'save') {
          const a = document.createElement('a'), t = new Date(), p = (n) => String(n).padStart(2, '0');
          a.href = ph.url; a.download = `deskside-office-${t.getFullYear()}${p(t.getMonth() + 1)}${p(t.getDate())}-${p(t.getHours())}${p(t.getMinutes())}${p(t.getSeconds())}.png`;
          document.body.appendChild(a); a.click(); a.remove();
        } else if (b.dataset.phd === 'copy') {
          try { await navigator.clipboard.write([new ClipboardItem({ 'image/png': ph.blob })]); toast('คัดลอกรูปแล้ว วางในแชทหรือเอกสารได้เลย'); }
          catch { toast('คัดลอกรูปไม่ได้ในเบราว์เซอร์นี้ ใช้ปุ่มบันทึกแทน'); }
        } else d.close();
      });
    }
    d.innerHTML = `<img src="${ph.url}" alt="รูปที่ถ่าย"><div class="phd-acts"><button type="button" class="btn primary" data-phd="save">บันทึกรูป</button><button type="button" class="btn" data-phd="copy">คัดลอก</button><button type="button" class="btn ghost" data-phd="again">ถ่ายอีก</button></div>`;
    d.showModal();
  }
  function sfxShutter() {
    if (!display.sfx || !sfx.ctx || sfx.ctx.state !== 'running') return;
    const c = sfx.ctx, t = c.currentTime + 0.005, n = c.createBufferSource(), g = c.createGain();
    const buf = c.createBuffer(1, c.sampleRate * 0.08, c.sampleRate), d = buf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / d.length);
    n.buffer = buf; g.gain.setValueAtTime(0.12, t);
    n.connect(g).connect(c.destination); n.start(t);
  }
  window.addEventListener('keydown', (e) => {
    if (!ph.on || typingTarget(e) || ($('#photoDlg') && $('#photoDlg').open)) return;
    if (e.code === 'Escape') { e.preventDefault(); e.stopImmediatePropagation(); photoMode(false); }
    else if (e.code === 'Enter' || e.code === 'KeyF') { e.preventDefault(); e.stopImmediatePropagation(); photoShoot(); }
  }, true);

  /* ================= pool at the snooker table (E at the table / Ctrl+K): 8-ball against a teammate, or two people on one screen ================= */
  // Top-down table in logical units (1000 x 540, the cloth inside the cushions 60..940 x 60..480). The physics is plain
  // circles: rolling friction, elastic ball-to-ball, cushions that lose a little speed, six pockets. A teammate opponent
  // plays by geometry (ghost-ball aiming with a clear path, a little aim error by skill): no AI and no tokens.
  const PL = { W: 1000, H: 540, L: 60, T: 60, R: 940, B: 480, r: 12.5 };
  const PL_POCKETS = [[60, 60, 23], [500, 55, 20], [940, 60, 23], [60, 480, 23], [500, 485, 20], [940, 480, 23]];
  const PL_COL = ['#f8f6ef', '#f2c200', '#1d4fd8', '#d7261e', '#5a2b8c', '#f2780c', '#15824e', '#7d1d1d', '#151515'];
  const PL_HEAD = { x: 250, y: 270 };
  const pl = { on: false, mode: null, rival: null, balls: [], turn: 0, groups: [null, null], state: 'menu', aim: 0, drag: null, power: 0, raf: 0, last: 0, shot: null, msg: '', record: {}, watchers: [], inHand: false, brk: true, botAt: 0, botPlan: null, ctx: null, dpr: 1 };
  const plRR = (c, x, y, w, h, r) => { c.beginPath(); c.moveTo(x + r, y); c.arcTo(x + w, y, x + w, y + h, r); c.arcTo(x + w, y + h, x, y + h, r); c.arcTo(x, y + h, x, y, r); c.arcTo(x, y, x + w, y, r); c.closePath(); };
  const plGroup = (n) => (n === 8 ? 'eight' : n < 8 ? 'solid' : 'stripe');
  const plLeft = (g) => pl.balls.filter((o) => !o.in && o.n && o.n !== 8 && plGroup(o.n) === g).length;
  const plSkill = (id) => 0.5 + (arcHash(`pool${id}`) % 45) / 100;          // 0.50 .. 0.94, the same every game
  const plName = (i) => (i === 0 ? (state.config.player && state.config.player.name) || 'คุณ' : pl.mode === 'bot' ? agentName(pl.rival) : 'ผู้เล่น 2');
  const plPick = (a) => a[Math.floor(Math.random() * a.length)];
  function plSay(lines, who) { const id = who || (pl.watchers.length ? plPick(pl.watchers) : null); if (id) Office.say(id, plPick(lines), 2.6); }
  function plSound(kind, v = 1) {
    if (!display.sfx || !sfx.ctx || sfx.ctx.state !== 'running') return;
    const c = sfx.ctx, t = c.currentTime + 0.005, o = c.createOscillator(), g = c.createGain();
    const [f, f2, dur, vol, type] = kind === 'click' ? [1900, 1300, 0.035, 0.05, 'triangle'] : kind === 'rail' ? [210, 120, 0.06, 0.05, 'sine'] : kind === 'pot' ? [330, 110, 0.22, 0.08, 'sine'] : [700, 380, 0.05, 0.07, 'triangle'];
    o.type = type; o.frequency.setValueAtTime(f, t); o.frequency.exponentialRampToValueAtTime(f2, t + dur);
    g.gain.setValueAtTime(Math.max(0.002, vol * Math.min(1, v)), t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(c.destination); o.start(t); o.stop(t + dur + 0.02);
  }
  function plRack() {
    const r = PL.r, balls = [{ n: 0, x: PL_HEAD.x, y: PL_HEAD.y, vx: 0, vy: 0, in: false }];
    const order = [1, 9, 2, 10, 8, 3, 11, 4, 12, 5, 13, 6, 14, 7, 15];      // the 8 in the middle of the third row
    let k = 0;
    for (let row = 0; row < 5; row++) for (let i = 0; i <= row; i++) balls.push({ n: order[k++], x: 700 + row * (r + 0.3) * 1.75, y: 270 + (i - row / 2) * (2 * r + 0.6), vx: 0, vy: 0, in: false });
    return balls;
  }
  function plStep(dt) {
    const r = PL.r, live = pl.balls.filter((o) => !o.in);
    for (const o of live) {
      o.x += o.vx * dt; o.y += o.vy * dt;
      const sp = Math.hypot(o.vx, o.vy);
      if (sp > 0) { const ns = Math.max(0, sp - (90 + sp * 0.6) * dt); if (ns < 5) { o.vx = 0; o.vy = 0; } else { o.vx *= ns / sp; o.vy *= ns / sp; } }
      for (const [px, py, pr] of PL_POCKETS) if (Math.hypot(o.x - px, o.y - py) < pr) { o.in = true; o.vx = 0; o.vy = 0; if (pl.shot) pl.shot.potted.push(o.n); plSound('pot'); break; }
      if (o.in) continue;
      const wall = (v) => { if (Math.abs(v) > 40) plSound('rail', Math.abs(v) / 900); return -v * 0.78; };
      if (o.x < PL.L + r) { o.x = PL.L + r; o.vx = wall(o.vx); }
      if (o.x > PL.R - r) { o.x = PL.R - r; o.vx = wall(o.vx); }
      if (o.y < PL.T + r) { o.y = PL.T + r; o.vy = wall(o.vy); }
      if (o.y > PL.B - r) { o.y = PL.B - r; o.vy = wall(o.vy); }
    }
    for (let i = 0; i < live.length; i++) for (let j = i + 1; j < live.length; j++) {
      const p = live[i], q = live[j];
      if (p.in || q.in) continue;
      const dx = q.x - p.x, dy = q.y - p.y, d = Math.hypot(dx, dy);
      if (d >= 2 * r || d === 0) continue;
      const nx = dx / d, ny = dy / d, ov = (2 * r - d) / 2;
      p.x -= nx * ov; p.y -= ny * ov; q.x += nx * ov; q.y += ny * ov;
      const rel = (p.vx - q.vx) * nx + (p.vy - q.vy) * ny;
      if (rel <= 0) continue;
      const k = rel * 0.97;                                                 // equal masses, restitution ~0.94
      p.vx -= k * nx; p.vy -= k * ny; q.vx += k * nx; q.vy += k * ny;
      if (pl.shot && pl.shot.first == null && (p.n === 0 || q.n === 0)) pl.shot.first = p.n === 0 ? q.n : p.n;
      plSound('click', rel / 700);
    }
  }
  // is the straight path from a to b clear of every ball but the ones skipped (center lines closer than two radii block)
  function plClear(a, b, skip) {
    const dx = b.x - a.x, dy = b.y - a.y, L2 = dx * dx + dy * dy || 1;
    for (const o of pl.balls) {
      if (o.in || skip.includes(o.n)) continue;
      const t = Math.max(0, Math.min(1, ((o.x - a.x) * dx + (o.y - a.y) * dy) / L2));
      if (Math.hypot(a.x + dx * t - o.x, a.y + dy * t - o.y) < 2 * PL.r - 0.5) return false;
    }
    return true;
  }
  const plFree = (x, y) => x > PL.L + PL.r && x < PL.R - PL.r && y > PL.T + PL.r && y < PL.B - PL.r && pl.balls.every((o) => o.in || o.n === 0 || Math.hypot(o.x - x, o.y - y) > 2 * PL.r + 1);
  function plTargets(turn) {
    const g = pl.groups[turn];
    return pl.balls.filter((o) => !o.in && o.n && (g ? (plLeft(g) ? plGroup(o.n) === g : o.n === 8) : o.n !== 8));
  }
  // the opponent's shot: for every target and pocket, the ghost ball; keep the straightest, shortest one with clear paths
  function plPlan(cue) {
    const r = PL.r;
    let best = null;
    for (const t of plTargets(pl.turn)) for (const [px, py] of PL_POCKETS) {
      const tx = px - t.x, ty = py - t.y, dT = Math.hypot(tx, ty), ux = tx / dT, uy = ty / dT;
      const g = { x: t.x - ux * 2 * r, y: t.y - uy * 2 * r };
      if (g.x < PL.L + r - 2 || g.x > PL.R - r + 2 || g.y < PL.T + r - 2 || g.y > PL.B - r + 2) continue;
      const cx = g.x - cue.x, cy = g.y - cue.y, dC = Math.hypot(cx, cy);
      if (dC < 1) continue;
      const cut = (cx * ux + cy * uy) / dC;
      if (cut < 0.3 || !plClear(cue, g, [0, t.n]) || !plClear(t, { x: px, y: py }, [t.n])) continue;
      const score = (cut * cut) / (1 + (dC + dT) / 450);
      if (!best || score > best.score) best = { score, angle: Math.atan2(cy, cx), power: Math.max(0.22, Math.min(0.85, 0.1 + (dC + (dT * 1.3) / cut) / 1900)), t: t.n };
    }
    if (best) return best;
    // nothing pottable: a safe touch on the nearest own ball that can be reached
    const ts = plTargets(pl.turn).filter((t) => plClear(cue, t, [0, t.n])).sort((a, b) => Math.hypot(a.x - cue.x, a.y - cue.y) - Math.hypot(b.x - cue.x, b.y - cue.y));
    const t = ts[0] || plTargets(pl.turn)[0];
    return t ? { score: 0, angle: Math.atan2(t.y - cue.y, t.x - cue.x), power: 0.42, t: t.n } : { score: 0, angle: 0, power: 0.5 };
  }
  function plShoot(angle, power) {
    const cue = pl.balls[0], v = 140 + power * 1450;
    cue.vx = Math.cos(angle) * v; cue.vy = Math.sin(angle) * v;
    pl.shot = { first: null, potted: [], by: pl.turn, brk: pl.brk };
    pl.brk = false;
    pl.state = 'rolling'; pl.drag = null; pl.power = 0;
    plSound('cue', power);
    plStatus();
  }
  // the shot is over: fouls, groups, the 8, whose turn
  function plSettle() {
    const s = pl.shot, me = pl.turn, other = 1 - me, cue = pl.balls[0];
    const scratch = s.potted.includes(0), potted = s.potted.filter((n) => n !== 0), mine = pl.groups[me];
    let foul = scratch ? 'ลูกขาวลงหลุม' : s.first == null ? 'ไม่โดนลูกเลย' : '';
    if (!foul && mine && s.first !== 8 && plGroup(s.first) !== mine) foul = 'โดนลูกฝ่ายตรงข้ามก่อน';
    if (!foul && s.first === 8 && !(mine && plLeft(mine) === 0)) foul = 'โดนลูก 8 ก่อน';
    if (potted.includes(8)) {
      const legal = !foul && mine && plLeft(mine) === 0;
      return plEnd(legal ? me : other, legal ? 'ลงลูก 8 ปิดเกม' : `${plName(me)} ${foul ? `ลงลูก 8 พร้อมฟาวล์ (${foul})` : 'ลงลูก 8 ก่อนเวลา'}`);
    }
    if (!mine && !foul && potted.length && !s.brk) {
      const g = plGroup(potted[0]);
      pl.groups[me] = g; pl.groups[other] = g === 'solid' ? 'stripe' : 'solid';
    }
    const now = pl.groups[me], good = !foul && potted.some((n) => !now || plGroup(n) === now);
    if (scratch) { cue.in = false; cue.vx = cue.vy = 0; let y = PL_HEAD.y; while (!plFree(PL_HEAD.x, y) && y < PL.B - 30) y += 26; Object.assign(cue, { x: PL_HEAD.x, y }); }
    const bot = pl.mode === 'bot';
    if (foul) {
      pl.turn = other; pl.inHand = true;
      pl.msg = `ฟาวล์: ${foul} · ${plName(other)} วางลูกขาวได้ทุกที่`;
      if (bot) plSay(me === 0 ? ['ฟาวล์! 😆', 'ลูกขาวไปไหนแล้ว', 'ขอบคุณครับ 🙏'] : ['แย่ละ 😅', 'มือลั่น', 'เมื่อกี้ไม่นับนะ'], me === 0 ? pl.rival : pl.rival);
    } else if (good) {
      pl.msg = `${plName(me)} ลงลูก แทงต่อ`;
      if (bot) plSay(me === 0 ? ['สวย! 👏', 'โห หัวหน้า', 'เข้าไปเลย', 'แม่นจัด'] : ['ลงสวย 😏', 'ง่ายๆ', 'อีกลูก!'], me === 0 ? null : pl.rival);
    } else {
      pl.turn = other;
      pl.msg = `${potted.length ? 'ลงลูกฝ่ายตรงข้าม' : 'ไม่ลง'} · ตาของ${plName(other)}`;
      if (bot && me === 1 && Math.random() < 0.6) plSay(['พลาด 😩', 'เกือบ!', 'โต๊ะเอียงหรือเปล่า'], pl.rival);
    }
    plTurn();
  }
  function plTurn() {
    pl.botPlan = null;
    if (pl.mode === 'bot' && pl.turn === 1) { pl.state = 'bot'; pl.botAt = performance.now() + 1300 + Math.random() * 900; }
    else pl.state = pl.inHand ? 'place' : 'aim';
    plPlayers(); plStatus();
  }
  function plBot(now) {
    const cue = pl.balls[0];
    if (!pl.botPlan) {
      if (pl.inHand) {   // ball in hand: try spots round the table, keep the one with the best shot
        let best = null;
        for (let x = 110; x < 900; x += 70) for (let y = 95; y < 450; y += 60) {
          if (!plFree(x, y)) continue;
          const p = plPlan({ x, y });
          if (!best || p.score > best.p.score) best = { x, y, p };
        }
        if (best) Object.assign(cue, { x: best.x, y: best.y });
        pl.inHand = false;
      }
      const p = plPlan(cue), skill = plSkill(pl.rival);
      const err = (Math.random() + Math.random() + Math.random() - 1.5) * (1 - skill) * 0.09;
      pl.botPlan = { ...p, angle: p.angle + err, from: pl.aim };
    }
    const k = Math.min(1, 1 - (pl.botAt - now) / 1300);
    let d = pl.botPlan.angle - pl.botPlan.from;
    d = Math.atan2(Math.sin(d), Math.cos(d));
    pl.aim = pl.botPlan.from + d * Math.max(0, Math.min(1, k * 1.4));
    pl.power = Math.max(0, k - 0.55) / 0.45 * pl.botPlan.power;
    if (now >= pl.botAt) plShoot(pl.botPlan.angle, pl.botPlan.power);
  }
  function plEnd(winner, why) {
    pl.state = 'over';
    if (pl.mode === 'bot') {
      send({ t: 'pool-result', agentId: pl.rival, win: winner === 0 });
      plSay(winner === 0 ? ['ยอมแล้ว 🙇', 'เก่งจริง!', 'ไว้แก้มือนะ'] : ['GG 😎', 'เลี้ยงกาแฟด้วยนะหัวหน้า ☕', 'ไว้มาใหม่นะ'], pl.rival);
      if (winner === 0) plSay(['เย้! 🎉', 'หัวหน้าชนะ 👏']);
    }
    const box = $('#plOver');
    box.hidden = false;
    box.innerHTML = `<div class="pl-card"><h3>${winner === 0 && pl.mode === 'bot' ? '🏆 ' : ''}${esc(plName(winner))} ชนะ</h3><p>${esc(why)}</p><div class="pl-row"><button type="button" class="btn primary" data-pl="again">เล่นอีก</button><button type="button" class="btn" data-pl="menu">เปลี่ยนคู่</button><button type="button" class="btn" data-pl="close">ปิด</button></div></div>`;
    plPlayers(); plStatus();
  }
  // ---- drawing ----
  function plBall(c, o) {
    const r = PL.r, col = PL_COL[o.n > 8 ? o.n - 8 : o.n];
    c.fillStyle = 'rgba(0,0,0,.32)'; c.beginPath(); c.ellipse(o.x + 3, o.y + 4, r, r * 0.85, 0, 0, Math.PI * 2); c.fill();
    c.save(); c.beginPath(); c.arc(o.x, o.y, r, 0, Math.PI * 2); c.clip();
    c.fillStyle = o.n > 8 ? '#f8f6ef' : col; c.fillRect(o.x - r, o.y - r, 2 * r, 2 * r);
    if (o.n > 8) { c.fillStyle = col; c.fillRect(o.x - r, o.y - r * 0.56, 2 * r, r * 1.12); }
    if (o.n) { c.fillStyle = '#fbfaf5'; c.beginPath(); c.arc(o.x, o.y, r * 0.5, 0, Math.PI * 2); c.fill(); c.fillStyle = '#1a1a1a'; c.font = '700 9px system-ui, sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText(String(o.n), o.x, o.y + 0.5); }
    const g = c.createRadialGradient(o.x - r * 0.4, o.y - r * 0.45, 1, o.x, o.y, r * 1.1);
    g.addColorStop(0, 'rgba(255,255,255,.75)'); g.addColorStop(0.25, 'rgba(255,255,255,.12)'); g.addColorStop(1, 'rgba(0,0,0,.28)');
    c.fillStyle = g; c.fillRect(o.x - r, o.y - r, 2 * r, 2 * r);
    c.restore();
  }
  // where the aim line first meets a ball (the ghost ball) or the cushion
  function plRay(cue, ang) {
    const dx = Math.cos(ang), dy = Math.sin(ang), r = PL.r;
    let best = null;
    for (const o of pl.balls) {
      if (o.in || o.n === 0) continue;
      const fx = o.x - cue.x, fy = o.y - cue.y, t = fx * dx + fy * dy;
      if (t <= 0) continue;
      const h2 = fx * fx + fy * fy - t * t, R2 = 4 * r * r;
      if (h2 > R2) continue;
      const d = t - Math.sqrt(R2 - h2);
      if (!best || d < best.d) best = { d, o };
    }
    const tx = dx > 0 ? (PL.R - r - cue.x) / dx : dx < 0 ? (PL.L + r - cue.x) / dx : Infinity;
    const ty = dy > 0 ? (PL.B - r - cue.y) / dy : dy < 0 ? (PL.T + r - cue.y) / dy : Infinity;
    const wall = Math.min(tx, ty);
    if (best && best.d < wall) return { x: cue.x + dx * best.d, y: cue.y + dy * best.d, o: best.o };
    return { x: cue.x + dx * wall, y: cue.y + dy * wall, o: null };
  }
  function plDraw() {
    const c = pl.ctx;
    c.setTransform(pl.dpr, 0, 0, pl.dpr, 0, 0);
    c.clearRect(0, 0, PL.W, PL.H);
    // the rail in polished wood, then the cushions and the cloth
    const wood = c.createLinearGradient(0, 0, 0, PL.H);
    wood.addColorStop(0, '#7a4524'); wood.addColorStop(0.5, '#5c321a'); wood.addColorStop(1, '#4a2814');
    c.fillStyle = wood; plRR(c, 0, 0, PL.W, PL.H, 34); c.fill();
    c.strokeStyle = 'rgba(255,220,170,.25)'; c.lineWidth = 2; plRR(c, 4, 4, PL.W - 8, PL.H - 8, 30); c.stroke();
    c.fillStyle = '#0e5a37'; c.fillRect(PL.L - 14, PL.T - 14, PL.R - PL.L + 28, PL.B - PL.T + 28);
    const felt = c.createRadialGradient(500, 270, 40, 500, 270, 560);
    felt.addColorStop(0, '#22a066'); felt.addColorStop(1, '#127048');
    c.fillStyle = felt; c.fillRect(PL.L, PL.T, PL.R - PL.L, PL.B - PL.T);
    c.strokeStyle = 'rgba(255,255,255,.12)'; c.lineWidth = 1.5; c.beginPath(); c.moveTo(PL_HEAD.x, PL.T); c.lineTo(PL_HEAD.x, PL.B); c.stroke();
    c.fillStyle = 'rgba(255,255,255,.25)'; c.beginPath(); c.arc(700, 270, 3, 0, Math.PI * 2); c.fill();
    c.fillStyle = '#efe2c4';
    for (let i = 1; i < 8; i++) for (const y of [26, PL.H - 26]) { if (i === 4) continue; const x = PL.L + (PL.R - PL.L) * i / 8; c.beginPath(); c.moveTo(x, y - 4); c.lineTo(x + 4, y); c.lineTo(x, y + 4); c.lineTo(x - 4, y); c.fill(); }
    for (let i = 1; i < 4; i++) for (const x of [26, PL.W - 26]) { const y = PL.T + (PL.B - PL.T) * i / 4; c.beginPath(); c.moveTo(x, y - 4); c.lineTo(x + 4, y); c.lineTo(x, y + 4); c.lineTo(x - 4, y); c.fill(); }
    for (const [x, y, r] of PL_POCKETS) { c.fillStyle = '#2b1709'; c.beginPath(); c.arc(x, y, r + 5, 0, Math.PI * 2); c.fill(); c.fillStyle = '#050505'; c.beginPath(); c.arc(x, y, r, 0, Math.PI * 2); c.fill(); }
    for (const o of pl.balls) if (!o.in) plBall(c, o);
    const cue = pl.balls[0];
    const aiming = (pl.state === 'aim' || pl.state === 'bot') && cue && !cue.in;
    if (pl.state === 'place' && cue) { c.strokeStyle = 'rgba(255,255,255,.7)'; c.setLineDash([4, 4]); c.beginPath(); c.arc(cue.x, cue.y, PL.r + 6, 0, Math.PI * 2); c.stroke(); c.setLineDash([]); }
    if (aiming) {
      const hit = plRay(cue, pl.aim);
      c.strokeStyle = 'rgba(255,255,255,.55)'; c.lineWidth = 1.5; c.setLineDash([6, 6]);
      c.beginPath(); c.moveTo(cue.x, cue.y); c.lineTo(hit.x, hit.y); c.stroke(); c.setLineDash([]);
      c.strokeStyle = 'rgba(255,255,255,.7)'; c.beginPath(); c.arc(hit.x, hit.y, PL.r, 0, Math.PI * 2); c.stroke();
      if (hit.o) { const nx = hit.o.x - hit.x, ny = hit.o.y - hit.y, d = Math.hypot(nx, ny) || 1; c.strokeStyle = 'rgba(255,230,140,.8)'; c.beginPath(); c.moveTo(hit.o.x, hit.o.y); c.lineTo(hit.o.x + nx / d * 70, hit.o.y + ny / d * 70); c.stroke(); }
      // the cue, drawn back from the ball as far as the power
      const bx = -Math.cos(pl.aim), by = -Math.sin(pl.aim), s0 = PL.r + 6 + pl.power * 70, s1 = s0 + 360;
      c.lineCap = 'round';
      c.strokeStyle = '#3a2412'; c.lineWidth = 9; c.beginPath(); c.moveTo(cue.x + bx * (s0 + 230), cue.y + by * (s0 + 230)); c.lineTo(cue.x + bx * s1, cue.y + by * s1); c.stroke();
      c.strokeStyle = '#e8c890'; c.lineWidth = 6; c.beginPath(); c.moveTo(cue.x + bx * s0, cue.y + by * s0); c.lineTo(cue.x + bx * (s0 + 232), cue.y + by * (s0 + 232)); c.stroke();
      c.strokeStyle = '#3d7ee0'; c.lineWidth = 6; c.beginPath(); c.moveTo(cue.x + bx * s0, cue.y + by * s0); c.lineTo(cue.x + bx * (s0 + 4), cue.y + by * (s0 + 4)); c.stroke();
      c.lineCap = 'butt';
    }
    if (pl.power > 0.01 && aiming) {
      c.fillStyle = 'rgba(0,0,0,.45)'; plRR(c, PL.W / 2 - 110, PL.H - 18, 220, 10, 5); c.fill();
      c.fillStyle = pl.power > 0.8 ? '#ff6b5a' : '#ffc845'; plRR(c, PL.W / 2 - 110, PL.H - 18, 220 * pl.power, 10, 5); c.fill();
    }
  }
  function plLoop() {
    cancelAnimationFrame(pl.raf);
    pl.last = performance.now();
    const frame = (now) => {
      if (!pl.on) return;
      const dt = Math.min(0.05, (now - pl.last) / 1000);
      pl.last = now;
      if (pl.state === 'rolling') {
        for (let i = 0; i < 8; i++) plStep(dt / 8);
        if (pl.balls.every((o) => o.in || (!o.vx && !o.vy))) plSettle();
      } else if (pl.state === 'bot') plBot(now);
      plDraw();
      pl.raf = requestAnimationFrame(frame);
    };
    pl.raf = requestAnimationFrame(frame);
  }
  // ---- the panel around the table ----
  function plPlayers() {
    const chip = (i) => {
      const g = pl.groups[i], left = g ? plLeft(g) : 0;
      const pic = i === 1 && pl.mode === 'bot' ? av(pl.rival, 'av sm') : i === 0 ? av('user', 'av sm') : '<i class="pl-me">👤</i>';
      const grp = g ? `<span class="pl-grp ${g}">${g === 'solid' ? 'ลูกเต็ม' : 'ลูกครึ่ง'} · เหลือ ${left}${left ? '' : ' → ลง 8'}</span>` : '<span class="pl-grp">ยังไม่แบ่งลูก</span>';
      return `<div class="pl-p${pl.turn === i && pl.state !== 'over' && pl.state !== 'menu' ? ' on' : ''}">${pic}<b>${esc(plName(i))}</b>${grp}</div>`;
    };
    $('#plPlayers').innerHTML = pl.state === 'menu' ? '' : chip(0) + '<span class="pl-vs">VS</span>' + chip(1);
  }
  function plStatus() {
    const who = plName(pl.turn);
    $('#plStatus').textContent = pl.state === 'menu' ? 'เลือกคู่แข่ง หรือเล่นสองคนบนจอเดียว'
      : pl.state === 'over' ? 'จบเกม'
      : pl.state === 'rolling' ? (pl.shot && pl.shot.brk ? 'เปิดลูก!' : '…')
      : pl.state === 'bot' ? `${pl.msg ? pl.msg + ' · ' : ''}${who}กำลังเล็ง…`
      : pl.state === 'place' ? `${pl.msg ? pl.msg + ' · ' : ''}${who}: เลื่อนลูกขาวไปวาง แล้วคลิก`
      : `${pl.msg ? pl.msg + ' · ' : ''}ตา${who}: ชี้เพื่อเล็ง กดค้างแล้วลากถอยหลังเพื่อตั้งแรง ปล่อยเพื่อแทง`;
  }
  function plMenu() {
    pl.state = 'menu';
    const box = $('#plOver');
    box.hidden = false;
    const stars = (s) => '★★★★★'.slice(0, Math.round(s * 5)) + '☆☆☆☆☆'.slice(0, 5 - Math.round(s * 5));
    const rivals = [...state.agents.values()].map((a) => {
      const r = pl.record[a.id] || { w: 0, l: 0 };
      return `<button type="button" class="pl-rival" data-pl-rival="${esc(a.id)}">${av(a.id, 'av')}<b>${esc(a.name)}</b><small>${stars(plSkill(a.id))}</small><em>${r.w || r.l ? `คุณชนะ ${r.w} · แพ้ ${r.l}` : 'ยังไม่เคยแข่ง'}</em></button>`;
    }).join('');
    box.innerHTML = `<div class="pl-card"><h3>พูล 8 ลูก</h3><p>เลือกพนักงานมาแข่ง หรือเล่นสองคนผลัดกันบนจอเดียว</p><div class="pl-rivals">${rivals}</div><div class="pl-row"><button type="button" class="btn" data-pl="two">สองคนจอเดียว</button></div></div>`;
    Office.poolCrowd(false);
    plPlayers(); plStatus();
  }
  function plStart(mode, rival) {
    Object.assign(pl, { mode, rival: rival || pl.rival, balls: plRack(), turn: 0, groups: [null, null], shot: null, msg: '', inHand: false, brk: true, aim: 0, power: 0, drag: null });
    $('#plOver').hidden = true;
    pl.watchers = Office.poolCrowd(true, mode === 'bot' ? pl.rival : null).filter((id) => id !== pl.rival);
    if (Office.zoom < 1.8) Office.zoomGoal = 2.1;
    Office.follow = true;
    if (mode === 'bot') plSay(['มาเลย หัวหน้า 😎', 'ขอเอาจริงนะ', 'ใครแพ้เลี้ยงกาแฟ ☕'], pl.rival);
    plTurn();
  }
  function plDialog() {
    let d = $('#poolDialog');
    if (d) return d;
    d = document.createElement('dialog');
    d.id = 'poolDialog';
    d.className = 'pool';
    d.setAttribute('aria-label', 'พูล');
    d.innerHTML = `<header class="pl-top"><b class="pl-title">🎱 พูล</b><div class="pl-players" id="plPlayers"></div><button type="button" class="pl-x" data-pl="close" aria-label="ปิด">✕</button></header>
      <div class="pl-stage"><canvas id="plCanvas"></canvas><div class="pl-over" id="plOver"></div></div>
      <p class="pl-status" id="plStatus"></p>`;
    document.body.appendChild(d);
    const cv = $('#plCanvas');
    pl.dpr = Math.min(2, window.devicePixelRatio || 1);
    cv.width = PL.W * pl.dpr; cv.height = PL.H * pl.dpr;
    pl.ctx = cv.getContext('2d');
    d.addEventListener('click', (e) => {
      const r = e.target.closest('[data-pl-rival]');
      if (r) return plStart('bot', r.dataset.plRival);
      const b = e.target.closest('[data-pl]');
      if (!b) return;
      const a = b.dataset.pl;
      if (a === 'close') closePool();
      else if (a === 'two') plStart('two');
      else if (a === 'again') plStart(pl.mode, pl.rival);
      else if (a === 'menu') plMenu();
    });
    // aim with the pointer; press, pull back for power, let go to shoot (mouse, pen and finger alike)
    const at = (e) => { const b = cv.getBoundingClientRect(); return { x: (e.clientX - b.left) * PL.W / b.width, y: (e.clientY - b.top) * PL.H / b.height }; };
    const mine = () => pl.state === 'aim' || pl.state === 'place';
    cv.addEventListener('pointermove', (e) => {
      const p = at(e), cue = pl.balls[0];
      if (pl.state === 'place') { if (plFree(p.x, p.y)) Object.assign(cue, { x: p.x, y: p.y }); return; }
      if (pl.state !== 'aim' || !cue) return;
      if (pl.drag) { const back = -((p.x - pl.drag.x) * Math.cos(pl.aim) + (p.y - pl.drag.y) * Math.sin(pl.aim)); pl.power = Math.max(0, Math.min(1, back / 240)); }
      else pl.aim = Math.atan2(p.y - cue.y, p.x - cue.x);
    });
    cv.addEventListener('pointerdown', (e) => {
      if (!mine()) return;
      e.preventDefault();
      const p = at(e), cue = pl.balls[0];
      if (pl.state === 'place') { if (plFree(p.x, p.y)) { Object.assign(cue, { x: p.x, y: p.y }); pl.inHand = false; pl.state = 'aim'; plStatus(); } return; }
      if (Math.hypot(p.x - cue.x, p.y - cue.y) > PL.r * 2.2) pl.aim = Math.atan2(p.y - cue.y, p.x - cue.x);
      pl.drag = p; pl.power = 0;
      try { cv.setPointerCapture(e.pointerId); } catch { /* a synthetic or already released pointer */ }
    });
    const up = () => { if (!pl.drag) return; const pw = pl.power; pl.drag = null; if (pw > 0.04 && pl.state === 'aim') plShoot(pl.aim, pw); else pl.power = 0; };
    cv.addEventListener('pointerup', up);
    cv.addEventListener('pointercancel', () => { pl.drag = null; pl.power = 0; });
    return d;
  }
  async function openPool() {
    const d = plDialog();
    if (pl.on) return;
    pl.on = true;
    d.show();
    plMenu();
    plLoop();
    const res = await requestDir({ t: 'pool-get' });
    if (res && res.record) { pl.record = res.record; if (pl.state === 'menu') plMenu(); }
  }
  function closePool() {
    if (!pl.on) return;
    pl.on = false;
    cancelAnimationFrame(pl.raf);
    $('#poolDialog').close();
    Office.poolCrowd(false);
    pl.watchers = [];
  }
  // keys while the table is open: Esc closes, arrows fine-tune the aim; the walking keys stay with the game
  window.addEventListener('keydown', (e) => {
    if (!pl.on || typingTarget(e)) return;
    if (e.code === 'Escape') closePool();
    else if ((e.code === 'ArrowLeft' || e.code === 'ArrowRight') && pl.state === 'aim') pl.aim += (e.code === 'ArrowLeft' ? -1 : 1) * (e.shiftKey ? 0.02 : 0.004);
    else if (!['ArrowUp', 'ArrowDown', 'KeyW', 'KeyA', 'KeyS', 'KeyD', 'Space'].includes(e.code)) return;
    e.preventDefault(); e.stopImmediatePropagation();
  }, true);

  /* ================= quit: stop the server and close the window ================= */

  $('#quitApp').addEventListener('click', async () => {
    let busy = null;
    try { busy = await (await fetch('/api/busy')).json(); } catch { /* ask anyway */ }
    const text = busy && busy.busy
      ? `ตอนนี้${busy.working.length ? ` ${busy.working.join(', ')} กำลังทำงานอยู่` : ''}${busy.queued ? ` มีงานรอในคิว ${busy.queued} งาน` : ''}${busy.meeting ? ' มีประชุมอยู่' : ''} ออกตอนนี้งานจะหยุดกลางคัน`
      : 'ปิดเซิร์ฟเวอร์และหน้าต่าง Deskside Office งานและแชทยังเก็บไว้ เปิดใหม่ได้จากไอคอนเดิม';
    if (!(await ask({ title: 'ออกจาก Deskside Office?', text, ok: 'ออกจากแอป', danger: !!(busy && busy.busy) }))) return;
    state.quitting = true;
    stopSpeech();
    try { await fetch('/api/shutdown', { method: 'POST' }); } catch { /* already going */ }
    sdlg.close();
    window.close();
    // a window the browser won't let a page close (opened as a normal tab): say so instead
    setTimeout(() => {
      document.body.innerHTML = '<div class="quit-done"><b>ปิด Deskside Office แล้ว</b><span>ปิดหน้าต่างนี้ได้เลย</span></div>';
    }, 400);
  });

  /* ================= phone access ================= */

  function renderRemote(info) {
    $('#remoteEnabled').checked = info.enabled;
    $('#remoteAwake').checked = info.keepAwake;
    const box = $('#remoteBody');
    if (!info.enabled) {
      box.innerHTML = `<p class="remote-note">เปิดแล้วจะได้ QR code ให้มือถือสแกน มือถือเป็นแค่รีโมต พนักงานยังทำงานและแก้โค้ดบนคอมเครื่องนี้เหมือนเดิม คอมต้องเปิดอยู่และเปิด Deskside Office ไว้</p>`;
      return;
    }
    const card = (l, cls, title, extra = '') => `<div class="remote-link ${cls}"><img alt="QR code" src="data:image/svg+xml;utf8,${encodeURIComponent(l.qr)}"><b>${esc(title)}</b>${extra}<code>${esc(l.url.replace(/key=.*/, 'key=…'))}</code><button type="button" class="btn small ghost" data-copy="${esc(l.url)}">คัดลอกลิงก์</button></div>`;
    let html = '<div class="remote-links">';
    for (const l of info.links) html += card(l, l.kind, l.label);
    html += '</div>';
    if (!info.links.length) html += '<p class="remote-note">ไม่พบ Wi-Fi ที่ต่ออยู่</p>';
    html += `<p class="remote-note"><b>ใช้ในบ้านหรือออฟฟิศ:</b> มือถือกับคอมต้องต่อ Wi-Fi วงเดียวกัน แล้วสแกน QR ของ Wi-Fi ครั้งแรก Windows อาจถามเรื่อง Firewall ให้กด Allow สำหรับ Private networks (Wi-Fi บริษัทบางที่บล็อกการเชื่อมต่อระหว่างเครื่อง)</p>
      <p class="remote-note"><b>ใช้นอกบ้าน ใช้ไมค์ หรือติดตั้งเป็นแอปเต็มจอ:</b> ต้องเป็น https ใช้หมวด <a href="#" data-goset="tailscale">Tailscale</a> แทน (ไม่ต้องสแกน QR)</p>
      <p class="remote-note">ลิงก์ใน QR มีรหัสลับ ใครได้ไปก็สั่งพนักงานแก้ไฟล์ในคอมคุณได้ ถ้าเผลอแชร์ให้กดเปลี่ยนรหัส มือถือทุกเครื่องจะต้องสแกนใหม่</p>
      <button type="button" class="btn small ghost danger" id="remoteRotate">เปลี่ยนรหัส</button>`;
    box.innerHTML = html;
    $$('[data-copy]', box).forEach((b) => b.addEventListener('click', () => {
      (navigator.clipboard ? navigator.clipboard.writeText(b.dataset.copy) : Promise.reject()).then(() => toast('คัดลอกลิงก์แล้ว', 'ok'), () => ask({ title: 'คัดลอกลิงก์นี้', text: 'คัดลอกอัตโนมัติไม่ได้ กดค้างที่ช่องแล้วเลือกคัดลอก', input: true, value: b.dataset.copy, ok: 'ปิด', cancel: '' }));
    }));
    $('#remoteRotate').addEventListener('click', async () => { if (await ask({ title: 'เปลี่ยนรหัสเข้าใช้?', text: 'มือถือทุกเครื่องที่เคยสแกนจะต้องสแกน QR ใหม่', ok: 'เปลี่ยนรหัส', danger: true })) send({ t: 'remote-rotate' }); });
  }
  $('#remoteBody').addEventListener('click', (e) => { const g = e.target.closest('[data-goset]'); if (g) { e.preventDefault(); showSet(g.dataset.goset); } });
  $('#remoteEnabled').addEventListener('change', (e) => send({ t: 'remote-set', enabled: e.target.checked }));

  /* ================= Tailscale: the app on https for your own devices (tailscale serve), on/off from here ================= */

  function renderTs(info) {
    state.ts = info;
    const sw = $('#tsServe'), box = $('#tsBody');
    sw.checked = !!info.serve || !!info.pending;
    sw.disabled = !!info.busy || !info.installed || !info.running;
    $('#tsSub').textContent = info.busy && !info.pending ? 'กำลังสั่ง tailscale serve…' : info.serve ? `เปิดอยู่ · ส่งต่อไปที่พอร์ต ${info.port}` : 'ปิดอยู่';
    let html = '';
    if (info.installed === false) html += `<p class="remote-note warn">ยังไม่ได้ติดตั้ง Tailscale บนคอมนี้ ดาวน์โหลดที่ <a href="https://tailscale.com/download" target="_blank" rel="noopener">tailscale.com/download</a> แล้วล็อกอิน จากนั้นเปิดหมวดนี้ใหม่</p>`;
    else if (!info.running) html += '<p class="remote-note warn">Tailscale บนคอมยังไม่ได้เชื่อมต่อ เปิดแอป Tailscale แล้วล็อกอินก่อน</p>';
    else html += `<p class="remote-note">คอมนี้: <b>${esc(info.dns.split('.')[0] || '-')}</b> · บัญชี <b>${esc(info.owner || '-')}</b></p>`;
    if (info.pending) html += `<div class="ts-pending"><b>ต้องเปิด Serve ในบัญชี Tailscale ก่อน (ครั้งเดียว)</b><span>กดปุ่มแล้วกด Enable ในหน้าที่เปิด ระบบจะเปิดลิงก์ให้เองเมื่อเสร็จ</span><a class="btn small primary" href="${esc(info.pending)}" target="_blank" rel="noopener">เปิดหน้า Tailscale</a></div>`;
    if (info.error) html += `<p class="remote-note warn">${esc(info.error)}</p>`;
    if (info.serve && info.url) {
      html += `<div class="ts-link"><span>ลิงก์สำหรับมือถือ</span><code>${esc(info.url)}</code><div class="ts-acts"><button type="button" class="btn small ghost" data-ts-copy>คัดลอกลิงก์</button><a class="btn small ghost" href="${esc(info.url)}" target="_blank" rel="noopener">ลองเปิด</a></div></div>
        <ol class="ts-steps"><li>ติดตั้งแอป Tailscale บนมือถือ แล้วล็อกอินบัญชี <b>${esc(info.owner)}</b> ให้ขึ้น Connected</li><li>เปิดลิงก์ด้านบนในมือถือ (Android ใช้ Chrome) เข้าได้เลยไม่ต้องสแกนหรือใส่รหัส</li><li>อยากได้ไอคอนเต็มจอ: เมนูเบราว์เซอร์ → เพิ่มไปยังหน้าจอหลัก</li></ol>
        <p class="remote-note">ใช้ได้เฉพาะเครื่องในบัญชี Tailscale ของคุณ ไม่เปิดออกอินเทอร์เน็ต ใช้ไมค์และโทรสั่งงานได้เพราะเป็น https</p>`;
    } else if (info.running && !info.pending) html += '<p class="remote-note">เปิดสวิตช์แล้วมือถือที่ล็อกอิน Tailscale บัญชีเดียวกันจะเปิดแอปได้จากทุกที่ (4G ก็ได้) ไม่ต้องสแกน QR</p>';
    box.innerHTML = html;
  }
  $('#tsServe').addEventListener('change', (e) => { send({ t: 'ts-serve', on: e.target.checked }); e.target.disabled = true; });
  $('#tsBody').addEventListener('click', (e) => {
    if (!e.target.closest('[data-ts-copy]') || !state.ts) return;
    const url = state.ts.url;
    (navigator.clipboard ? navigator.clipboard.writeText(url) : Promise.reject()).then(() => toast('คัดลอกลิงก์แล้ว', 'ok'), () => ask({ title: 'คัดลอกลิงก์นี้', text: 'คัดลอกอัตโนมัติไม่ได้ กดค้างที่ช่องแล้วเลือกคัดลอก', input: true, value: url, ok: 'ปิด', cancel: '' }));
  });
  $('#remoteAwake').addEventListener('change', (e) => send({ t: 'remote-set', keepAwake: e.target.checked }));

  /* ================= install as a full-screen app ================= */

  let installPrompt = null;
  const standalone = () => (window.matchMedia && window.matchMedia('(display-mode: standalone)').matches) || navigator.standalone === true;
  if ('serviceWorker' in navigator && window.isSecureContext) navigator.serviceWorker.register('sw.js').catch(() => {});
  window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); installPrompt = e; $('#installBtn').hidden = false; renderInstall(); });
  window.addEventListener('appinstalled', () => { installPrompt = null; $('#installBtn').hidden = true; toast('ติดตั้ง Deskside Office เป็นแอปแล้ว เปิดจากไอคอนบนหน้าจอโฮมได้เลย', 'ok'); renderInstall(); });
  async function doInstall() {
    if (!installPrompt) return openSettings('install');
    installPrompt.prompt();
    const r = await installPrompt.userChoice.catch(() => null);
    if (r && r.outcome === 'accepted') { installPrompt = null; $('#installBtn').hidden = true; }
  }
  $('#installBtn').addEventListener('click', doInstall);

  // Opened from a home-screen icon that Chrome made as a plain shortcut (http + flag gives no real app):
  // it opens in a tab with the URL bar, so go full screen on the next tap instead.
  let fromIcon = new URLSearchParams(location.search).has('app');
  try {
    if (fromIcon) sessionStorage.setItem('ao.fromIcon', '1'); else fromIcon = sessionStorage.getItem('ao.fromIcon') === '1';
  } catch {}
  if (fromIcon && !new URLSearchParams(location.search).has('n')) history.replaceState(null, '', location.pathname);
  const iconInTab = () => fromIcon && !standalone() && document.fullscreenEnabled;
  if (iconInTab()) {
    toast('แตะจอหนึ่งครั้งเพื่อเปิดเต็มจอ');
    // pointerup (not pointerdown) counts as a user gesture for touch; re-enter after a back-swipe exits
    document.addEventListener('pointerup', () => {
      if (!document.fullscreenElement) document.documentElement.requestFullscreen({ navigationUI: 'hide' }).catch(() => {});
    }, true);
  }

  // copy buttons anywhere (chat messages, code blocks)
  document.addEventListener('click', (e) => {
    const b = e.target.closest('.copy-btn');
    if (!b) return;
    e.stopPropagation();
    copyText(b.dataset.copy);
    b.classList.add('done');
    setTimeout(() => b.classList.remove('done'), 1200);
  });
  function copyText(text) {
    (navigator.clipboard && window.isSecureContext ? navigator.clipboard.writeText(text) : Promise.reject())
      .catch(() => { const t = document.createElement('textarea'); t.value = text; document.body.append(t); t.select(); document.execCommand('copy'); t.remove(); })
      .then(() => toast('คัดลอกแล้ว', 'ok'));
  }

  function renderInstall() {
    const sec = $('#installSection');
    const phone = coarse || (state.client && !state.client.local);
    sec.hidden = !phone;
    if (!phone) return;
    const box = $('#installBody');
    if (standalone()) { box.innerHTML = '<p class="remote-note">เปิดเป็นแอปเต็มจออยู่แล้ว</p>'; return; }
    if (iconInTab()) {
      box.innerHTML = `<p class="remote-note">ไอคอนนี้เป็น<b>ทางลัด</b> เพราะลิงก์เป็น http (Chrome บน Android สร้างแอปจริงได้เฉพาะ https แม้ตั้ง flag แล้ว) ระบบจะเปิดเต็มจอให้เองเมื่อแตะจอ ถ้าปัดย้อนกลับแล้วหลุดเต็มจอ แตะจออีกครั้ง</p>
        <p class="remote-note">อยากได้แอปจริงที่เปิดมาเต็มจอทันที: ใช้ลิงก์ https จาก ตั้งค่า → มือถือ → Tailscale บนคอม แล้วติดตั้งใหม่</p>`;
      return;
    }
    if (installPrompt) {
      box.innerHTML = '<p class="remote-note">พร้อมติดตั้งแล้ว จะได้ไอคอนบนหน้าจอโฮมที่เปิดแบบเต็มจอ ไม่มีแถบเบราว์เซอร์</p><button type="button" class="btn primary" id="installNow">ติดตั้งเลย</button>';
      $('#installNow').addEventListener('click', doInstall);
      return;
    }
    if (window.isSecureContext) {
      box.innerHTML = '<p class="remote-note">กดเมนู ⋮ ของ Chrome แล้วเลือก <b>ติดตั้งแอป</b> (Install app) ถ้ายังไม่มีตัวเลือกนี้ ให้รีเฟรชหน้านี้หนึ่งครั้ง</p>';
      return;
    }
    const origin = location.origin;
    box.innerHTML = `<p class="remote-note">Chrome ให้ติดตั้งเป็นแอปเต็มจอได้เฉพาะลิงก์ <b>https</b> ลิงก์ที่ใช้อยู่ตอนนี้เป็น http จึงเพิ่มได้แค่ทางลัดที่เปิดในเบราว์เซอร์ เลือกทำทางใดทางหนึ่ง:</p>
      <p class="remote-note"><b>ทาง 1 (แนะนำ):</b> ใช้ลิงก์ https จาก ตั้งค่า → มือถือ → Tailscale บนคอม ใช้นอกบ้านได้ด้วย</p>
      <p class="remote-note"><b>ทาง 2 บอก Chrome ว่าเชื่อลิงก์นี้</b> (ทำครั้งเดียว):</p>
      <ol class="remote-note install-steps">
        <li>เปิดแท็บใหม่ แล้ววางที่อยู่นี้ในช่อง URL <button type="button" class="btn small ghost" data-copy="chrome://flags/#unsafely-treat-insecure-origin-as-secure">คัดลอก</button><br><code>chrome://flags/#unsafely-treat-insecure-origin-as-secure</code></li>
        <li>ในช่องของหัวข้อ <b>Insecure origins treated as secure</b> วางลิงก์นี้ <button type="button" class="btn small ghost" data-copy="${esc(origin)}">คัดลอก</button><br><code>${esc(origin)}</code></li>
        <li>เปลี่ยนเป็น <b>Enabled</b> แล้วกด <b>Relaunch</b></li>
        <li>กลับมาหน้านี้ กดเมนู ⋮ แล้วเลือก <b>ติดตั้งแอป</b> (Install app)</li>
      </ol>
      <p class="remote-note">ทางนี้ทำให้ไมค์บนมือถือใช้ได้ด้วย ถ้า IP ของคอมเปลี่ยน (เช่น ต่อ Wi-Fi ใหม่) ต้องทำข้อ 2 ใหม่ ส่วน Tailscale ได้ IP เดิมตลอด</p>`;
    $$('[data-copy]', box).forEach((b) => b.addEventListener('click', () => copyText(b.dataset.copy)));
  }

  /* ================= diffs: what agents changed, with undo ================= */

  function hunkHTML(h, file) {
    let o = h.oldStart, n = h.newStart;
    const known = o > 0 || n > 0;
    const rows = h.lines.map((l) => {
      const t = l[0], text = l.slice(1);
      let a = '', b = '';
      if (known) { if (t === ' ') { a = o++; b = n++; } else if (t === '-') a = o++; else if (t === '+') b = n++; }
      return `<div class="dl ${t === '+' ? 'add' : t === '-' ? 'del' : 'ctx'}"><span class="ln">${a}</span><span class="ln">${b}</span><span class="sg">${t === ' ' ? '' : t === '-' ? '−' : '+'}</span><code>${brHl(text, file) || ' '}</code></div>`;
    }).join('');
    return `<div class="hunk">${known ? `<div class="hh">บรรทัด ${h.newStart}</div>` : ''}<div class="hunk-in">${rows}</div></div>`;
  }
  function changesetHTML(cs) {
    const byFile = new Map();
    for (const it of cs.items) {
      const f = byFile.get(it.rel) || { rel: it.rel, kind: it.kind, add: 0, del: 0, hunks: [], truncated: false };
      f.add += it.add; f.del += it.del; f.hunks.push(...it.hunks); f.truncated = f.truncated || it.truncated;
      if (it.kind === 'create') f.kind = 'create';
      byFile.set(it.rel, f);
    }
    const files = [...byFile.values()];
    const tags = (cs.running ? '<span class="tag">กำลังแก้อยู่</span>' : '') + (cs.reverted ? '<span class="tag gray">ย้อนแล้ว</span>' : '') + (cs.mock ? '<span class="tag gray">โหมดจำลอง</span>' : '');
    return `<section class="cs ${cs.reverted ? 'reverted' : ''}">
      <div class="cs-head">${av(cs.agentId, 'av sm')}<b>${esc(agentName(cs.agentId))}</b><span class="plus">+${cs.stats.add}</span><span class="minus">−${cs.stats.del}</span><span class="cs-time">${cs.stats.files} ไฟล์ · ${ago(cs.ts)}</span>${tags}</div>
      ${cs.title ? `<div class="cs-title">${esc(cs.title)}</div>` : ''}
      ${files.map((f, i) => `<details class="df" ${i < 4 ? 'open' : ''}><summary><span class="df-name">${esc(f.rel)}</span>${f.kind === 'create' ? '<span class="tag">ไฟล์ใหม่</span>' : ''}<span class="plus">+${f.add}</span><span class="minus">−${f.del}</span></summary>${f.hunks.map((h) => hunkHTML(h, f.rel)).join('')}${f.truncated ? '<p class="dlg-note">ยาวเกิน แสดงบางส่วน</p>' : ''}</details>`).join('')}
      <div class="cs-acts"><button type="button" class="btn small" data-askcs="${esc(cs.taskId)}" ${cs.running ? 'disabled' : ''} title="เปิดแชทกับ ${esc(agentName(cs.agentId))} พร้อมแนบ diff ชุดนี้และสิ่งที่สั่งไว้">ถาม AI เรื่องนี้</button>${cs.reverted ? '' : `<button type="button" class="btn small ghost danger" data-revert="${esc(cs.taskId)}" ${!cs.canUndo || cs.running ? 'disabled' : ''} title="${cs.canUndo ? 'คืนไฟล์กลับเป็นแบบก่อนงานนี้' : 'ข้อมูลไม่พอสำหรับย้อนอัตโนมัติ'}">ย้อนการแก้ชุดนี้</button>`}</div>
    </section>`;
  }
  function bindRevert(root, after) {
    $$('[data-revert]', root).forEach((b) => b.addEventListener('click', async () => {
      if (!await ask({ title: 'ย้อนการแก้ชุดนี้?', text: 'ไฟล์จะกลับเป็นแบบก่อนงานนี้\nถ้าไฟล์ถูกแก้ต่อไปแล้ว ระบบจะไม่แตะไฟล์ใดเลย', ok: 'ย้อนการแก้', danger: true })) return;
      b.disabled = true;
      await requestDir({ t: 'diff-revert', taskId: b.dataset.revert });
      after();
    }));
  }

  const diffDlg = $('#diffDialog');
  let diffQuery = null;
  async function openDiff(q) {
    diffQuery = q;
    $('#diffTitle').textContent = q.agentId ? `ที่ ${agentName(q.agentId)} แก้ล่าสุด` : 'ไฟล์ที่แก้ในงานนี้';
    $('#diffBody').innerHTML = '<p class="empty">กำลังโหลด…</p>';
    if (!diffDlg.open) diffDlg.showModal();
    const { file, ...req } = q;
    const r = await requestDir({ t: 'diff-get', ...req });
    if (!r || diffQuery !== q) return;
    const box = $('#diffBody');
    box.innerHTML = r.sets && r.sets.length ? r.sets.map(changesetHTML).join('') : '<p class="empty">ยังไม่มีการแก้ไฟล์</p>';
    bindRevert(box, () => openDiff(q));
    $$('[data-askcs]', box).forEach((b) => b.addEventListener('click', () => {
      const cs = (r.sets || []).find((x) => x.taskId === b.dataset.askcs);
      const tk = cs && cs.ticketId && state.tickets.get(cs.ticketId);
      if (cs) askAbout(cs.agentId, { taskIds: [cs.taskId], ticketId: cs.ticketId || undefined }, tk ? `งาน #${tk.no} ${tk.title}` : cs.title ? `“${cs.title}”` : `ที่ ${agentName(cs.agentId)} แก้ ${cs.stats.files} ไฟล์`, '');
    }));
    // opened for one file (code map): open and show that file, mark it
    const df = file && $$('details.df', box).find((d) => $('.df-name', d).textContent === file);
    if (df) { df.open = true; df.classList.add('focus'); requestAnimationFrame(() => df.scrollIntoView({ block: 'start' })); }
  }
  $('#diffClose').addEventListener('click', () => diffDlg.close());
  $('#chatDiff').addEventListener('click', () => { if (state.chatWith) openDiff({ agentId: state.chatWith }); });

  /* ================= the in-tray on your desk: review work ================= */

  const rvDlg = $('#reviewDialog');
  let rvSel = null;
  const rvTickets = () => {
    const all = [...state.tickets.values()].sort((a, b) => b.updatedAt - a.updatedAt);
    const waiting = waitsForYou;
    return { ask: all.filter(askPending), plan: all.filter((t) => planPending(t) && !askPending(t)), chain: all.filter((t) => handoffPending(t) && !askPending(t) && !planPending(t)), split: all.filter((t) => splitPending(t) && !askPending(t) && !planPending(t) && !handoffPending(t)), review: all.filter((t) => t.status === 'review' && !waiting(t)), blocked: all.filter((t) => t.status === 'blocked' && !waiting(t)) };
  };
  function openReview(id) {
    rvSel = id || null;
    $('.rv').classList.toggle('show-detail', !!id);
    renderReview();
    if (!rvDlg.open) rvDlg.showModal();
  }
  function renderReview() { renderReviewList(); renderReviewDetail(); }
  function renderReviewList(changedId) {
    const { ask, plan, chain, split, review, blocked } = rvTickets();
    if (!rvSel || !state.tickets.has(rvSel)) { rvSel = (ask[0] || split[0] || plan[0] || chain[0] || review[0] || blocked[0] || {}).id || null; if (changedId) changedId = rvSel; }
    const item = (t) => `<button type="button" class="rv-item ${t.id === rvSel ? 'on' : ''}" data-id="${t.id}">${av(t.assignee, 'av sm')}<span><b>#${t.no} ${esc(t.title)}</b><small>${esc(agentName(t.assignee))} · ${ago(t.updatedAt)}</small></span></button>`;
    $('#rvList').innerHTML =
      (ask.length ? `<div class="rv-h">รอคุณตอบคำถาม <span class="n">${ask.length}</span></div>${ask.map(item).join('')}` : '') +
      (split.length ? `<div class="rv-h">รออนุมัติแบ่งงาน <span class="n">${split.length}</span></div>${split.map(item).join('')}` : '') +
      (plan.length ? `<div class="rv-h">รออนุมัติแผน <span class="n">${plan.length}</span></div>${plan.map(item).join('')}` : '') +
      (chain.length ? `<div class="rv-h">รออนุมัติส่งต่องาน <span class="n">${chain.length}</span></div>${chain.map(item).join('')}` : '') +
      (review.length ? `<div class="rv-h">รอตรวจ <span class="n">${review.length}</span></div>${review.map(item).join('')}` : plan.length || ask.length || chain.length || split.length ? '' : '<p class="empty">ไม่มีงานรอตรวจ</p>') +
      (blocked.length ? `<div class="rv-h">ติดปัญหา <span class="n">${blocked.length}</span></div>${blocked.map(item).join('')}` : '');
    $$('#rvList .rv-item').forEach((b) => b.addEventListener('click', () => { rvSel = b.dataset.id; $('.rv').classList.add('show-detail'); renderReview(); }));
    if (changedId && changedId === rvSel) renderReviewDetail();
  }
  function renderReviewDetail() {
    const box = $('#rvDetail');
    const t = rvSel && state.tickets.get(rvSel);
    if (!t) { box.innerHTML = '<div class="empty">ถาดว่าง ไม่มีงานรอคุณตรวจ</div>'; return; }
    const report = t.updates.slice().reverse().find((u) => u.by === t.assignee && u.text);
    const running = [...state.tasks.values()].some((x) => x.ticketId === t.id && (x.status === 'running' || x.status === 'queued'));
    const done = t.checklist.filter((c) => c.done).length;
    // tickets chained after this one that can be handed on together with the approval
    const handNext = [...state.tickets.values()].filter((k) => k.after === t.id && k.status === 'todo' && k.assignee);
    if (askPending(t)) {
      box.innerHTML = `
      <button type="button" class="back rv-back">← รายการ</button>
      <h3 class="rv-title"><span class="no">#${t.no}</span>${esc(t.title)}</h3>
      <div class="rv-meta">${av(t.ask.agentId, 'av sm')}<span>${esc(agentName(t.ask.agentId))}</span><span class="badge-st plan">ถามก่อนลงมือ</span>${running ? '<span class="tag">กำลังทำอยู่</span>' : ''}</div>
      ${t.detail ? `<details class="rv-ask"><summary>งานที่สั่ง</summary><div>${esc(t.detail)}</div></details>` : ''}
      ${askDocHTML(null, t.ask.questions)}
      ${running ? '' : askActsHTML(t)}
      <div class="rv-acts"><button type="button" class="btn" id="rvChat" ${t.assignee ? '' : 'disabled'}>คุยกับ ${esc(agentName(t.assignee))}</button></div>`;
      $('.rv-back', box).addEventListener('click', () => $('.rv').classList.remove('show-detail'));
      $('#rvChat').addEventListener('click', () => { rvDlg.close(); openChat(t.assignee); });
      bindAskActs(box);
      return;
    }
    if (splitPending(t)) {
      const sp = t.split;
      const lead = sp.agentId;
      const qa = [...state.agents.values()].find((a) => /qa|test|review|ทดสอบ|ตรวจ/i.test(a.role || ''));
      const qaOn = qa && state.config.settings.peerReview !== false;
      const people = [...state.agents.values()].filter((a) => a.id !== lead);
      box.innerHTML = `
      <button type="button" class="back rv-back">← รายการ</button>
      <h3 class="rv-title"><span class="no">#${t.no}</span>${esc(t.title)}</h3>
      <div class="rv-meta">${av(lead, 'av sm')}<span>${esc(agentName(lead))}</span><span class="badge-st plan">เสนอแบ่งงาน</span></div>
      ${t.detail ? `<details class="rv-ask"><summary>งานที่สั่ง</summary><div>${esc(t.detail)}</div></details>` : ''}
      <p class="dlg-note">ติ๊กงานที่จะให้ทำ เปลี่ยนคนได้${qaOn ? ` และเลือกว่าให้ ${esc(qa.name)} (QA) ตรวจงานไหนก่อนถึงคุณ` : ''} ทุกงานเสร็จแล้ว ${esc(agentName(lead))} จะรวมงานส่งให้คุณ</p>
      <div class="split">${sp.items.map((i) => `
        <div class="sp-row" data-key="${esc(i.key)}">
          <input type="checkbox" class="sp-pick" ${i.on ? 'checked' : ''} aria-label="ทำงานนี้">
          <div class="sp-main">
            <input class="sp-title" value="${esc(i.title)}" maxlength="140" aria-label="ชื่องาน">
            ${i.detail ? `<details><summary>รายละเอียด</summary><div>${esc(i.detail)}</div></details>` : ''}
          </div>
          <div class="sp-side">
            <select class="sp-to" aria-label="คนทำ">${people.map((a) => `<option value="${esc(a.id)}" ${a.id === i.to ? 'selected' : ''}>${esc(a.name)} · ${esc(a.role || '')}</option>`).join('')}</select>
            ${qaOn ? `<label class="sp-qa"><input type="checkbox" class="switch sp-test" ${i.test ? 'checked' : ''}> QA ตรวจ</label>` : ''}
          </div>
        </div>`).join('')}</div>
      <div class="rv-acts"><button type="button" class="btn primary" id="rvSplitOk">อนุมัติ เริ่มงานที่เลือก</button></div>
      <form class="rv-rework" id="rvSplitRevise" autocomplete="off">
        <textarea rows="2" placeholder="ยังไม่ใช่? บอกว่าอยากให้แบ่งใหม่อย่างไร เช่น ให้ภูมิทำทั้ง API และหน้าเว็บ"></textarea>
        <button type="submit" class="btn">ให้เสนอใหม่</button>
      </form>`;
      $('.rv-back', box).addEventListener('click', () => $('.rv').classList.remove('show-detail'));
      const rows = () => $$('.sp-row', box);
      const sync = () => {
        const n = rows().filter((r) => $('.sp-pick', r).checked).length;
        $('#rvSplitOk').textContent = n ? `อนุมัติ เริ่ม ${n} งานที่เลือก` : 'ไม่แบ่งงานต่อ (ไม่เลือกงานไหนเลย)';
        rows().forEach((r) => {
          r.classList.toggle('off', !$('.sp-pick', r).checked);
          const test = $('.sp-test', r);
          if (test) test.disabled = qa && $('.sp-to', r).value === qa.id;   // QA does not check their own work
        });
      };
      $('.split', box).addEventListener('change', sync);
      sync();
      $('#rvSplitOk').addEventListener('click', () => {
        const items = rows().map((r) => ({ key: r.dataset.key, on: $('.sp-pick', r).checked, to: $('.sp-to', r).value, title: $('.sp-title', r).value, test: !!($('.sp-test', r) && $('.sp-test', r).checked && !$('.sp-test', r).disabled) }));
        if (send({ t: 'split-decide', id: t.id, items })) toast(`อนุมัติการแบ่งงาน #${t.no} แล้ว`, 'ok');
      });
      $('#rvSplitRevise').addEventListener('submit', (e) => {
        e.preventDefault();
        const note = $('textarea', e.target).value.trim();
        if (!note) { toast('บอกด้วยว่าอยากให้แบ่งใหม่อย่างไร', 'error'); return; }
        if (send({ t: 'split-decide', id: t.id, revise: true, note })) toast(`ส่งให้ ${agentName(lead)} แบ่งงานใหม่แล้ว`, 'ok');
      });
      return;
    }
    if (handoffPending(t)) {
      const prev = state.tickets.get(t.handoff.from) || state.tickets.get(t.after);
      const prevReport = prev && prev.updates.slice().reverse().find((u) => u.by === prev.assignee && u.text);
      box.innerHTML = `
      <button type="button" class="back rv-back">← รายการ</button>
      <h3 class="rv-title"><span class="no">#${t.no}</span>${esc(t.title)}</h3>
      <div class="rv-meta">${av(t.assignee, 'av sm')}<span>${esc(agentName(t.assignee))}</span><span class="badge-st plan">รอส่งต่อ</span></div>
      ${t.detail ? `<details class="rv-ask"><summary>งานที่จะส่งต่อ</summary><div>${esc(t.detail)}</div></details>` : ''}
      ${prev ? `<div class="rv-report"><div class="rv-label">งานก่อนหน้า #${prev.no} ${esc(prev.title)} โดย ${esc(agentName(prev.assignee))} ${stChip(prev.status)}</div>${prevReport ? md(prevReport.text) : '<p class="empty">ไม่มีรายงาน</p>'}</div>` : ''}
      <p class="dlg-note">${t.assignee ? `อนุมัติแล้ว ${esc(agentName(t.assignee))} จะเริ่มทำ #${t.no} โดยได้รายงานและรายชื่อไฟล์ของงานก่อนหน้าไปด้วย` : 'เลือกคนรับผิดชอบในหน้างานก่อนส่งต่อ'}</p>
      <div class="rv-acts">
        <button type="button" class="btn primary" id="rvHandoff" ${t.assignee ? '' : 'disabled'}>อนุมัติ ส่งต่อให้ ${esc(agentName(t.assignee))}</button>
        <button type="button" class="btn" id="rvOpenTk">เปิดหน้างาน (เปลี่ยนคน/แก้รายละเอียด)</button>
      </div>`;
      $('.rv-back', box).addEventListener('click', () => $('.rv').classList.remove('show-detail'));
      $('#rvHandoff').addEventListener('click', () => { if (send({ t: 'chain-approve', id: t.id })) toast(`ส่งต่อ #${t.no} ให้ ${agentName(t.assignee)} แล้ว`, 'ok'); });
      $('#rvOpenTk').addEventListener('click', () => { rvDlg.close(); state.ticketView = t.id; showTab('tickets'); renderTickets(); });
      return;
    }
    if (planPending(t)) {
      box.innerHTML = `
      <button type="button" class="back rv-back">← รายการ</button>
      <h3 class="rv-title"><span class="no">#${t.no}</span>${esc(t.title)}</h3>
      <div class="rv-meta">${av(t.plan.agentId, 'av sm')}<span>${esc(agentName(t.plan.agentId))}</span><span class="badge-st plan">แผนรออนุมัติ</span>${running ? '<span class="tag">กำลังทำอยู่</span>' : ''}</div>
      ${t.detail ? `<details class="rv-ask"><summary>งานที่สั่ง</summary><div>${esc(t.detail)}</div></details>` : ''}
      <div class="rv-report plan-doc"><div class="rv-label">แผนจาก ${esc(agentName(t.plan.agentId))} · ${ago(t.plan.at)}</div>${md(t.plan.text)}</div>
      ${running ? '' : planActsHTML(t)}
      <div class="rv-acts"><button type="button" class="btn" id="rvChat" ${t.assignee ? '' : 'disabled'}>คุยกับ ${esc(agentName(t.assignee))}</button></div>`;
      $('.rv-back', box).addEventListener('click', () => $('.rv').classList.remove('show-detail'));
      $('#rvChat').addEventListener('click', () => { rvDlg.close(); openChat(t.assignee); });
      bindPlanActs(box);
      return;
    }
    box.innerHTML = `
      <button type="button" class="back rv-back">← รายการ</button>
      <h3 class="rv-title"><span class="no">#${t.no}</span>${esc(t.title)}</h3>
      <div class="rv-meta">${av(t.assignee, 'av sm')}<span>${esc(agentName(t.assignee))}</span>${stChip(t.status)}${peerBadge(t)}${ciBadge()}${running ? '<span class="tag">กำลังทำอยู่</span>' : ''}</div>
      ${t.detail ? `<details class="rv-ask"><summary>งานที่สั่ง</summary><div>${esc(t.detail)}</div></details>` : ''}
      ${t.peer && t.peer.state === 'issues' && t.peer.notes ? `<div class="rv-report"><div class="rv-label">สิ่งที่ ${esc(agentName(t.peer.reviewer))} ยังเห็นปัญหา</div>${md(t.peer.notes)}</div>` : ''}
      ${report ? `<div class="rv-report"><div class="rv-label">รายงานจาก ${esc(agentName(t.assignee))} · ${ago(report.ts)}</div>${md(report.text)}</div>` : ''}
      ${t.checklist.length ? `<div class="rv-label">รายการย่อย ${done}/${t.checklist.length}</div><ul class="checklist">${t.checklist.map((c) => `<li class="${c.done ? 'done' : ''}">${esc(c.text)}</li>`).join('')}</ul>` : ''}
      <div class="rv-acts">
        ${handNext.length ? `<button type="button" class="btn primary" id="rvApproveNext" ${running ? 'disabled' : ''}>อนุมัติ แล้วส่งต่อ ${handNext.map((k) => `#${k.no} ให้ ${esc(agentName(k.assignee))}`).join(', ')}</button>` : ''}
        <button type="button" class="btn ${handNext.length ? '' : 'primary'}" id="rvApprove" ${running ? 'disabled' : ''}>${handNext.length ? 'อนุมัติ ยังไม่ส่งต่อ' : 'อนุมัติ งานเสร็จ'}</button>
        <button type="button" class="btn" id="rvChat" ${t.assignee ? '' : 'disabled'}>คุยกับ ${esc(agentName(t.assignee))}</button>
        <button type="button" class="btn ghost" id="rvCode">เปิด VS Code</button>
      </div>
      <form class="rv-rework" id="rvRework" autocomplete="off">
        <textarea rows="2" placeholder="ยังไม่ผ่าน? บอกว่าอยากให้แก้อะไร แล้วส่งกลับไปให้ทำต่อ"></textarea>
        <button type="submit" class="btn" ${running || !t.assignee ? 'disabled' : ''}>ส่งกลับไปแก้</button>
      </form>
      <div class="rv-label">ไฟล์ที่แก้</div>
      <div id="rvDiff"><p class="empty">กำลังโหลด…</p></div>`;
    $('.rv-back', box).addEventListener('click', () => $('.rv').classList.remove('show-detail'));
    const approve = (handoff) => {
      const { ask, plan, chain, split, review, blocked } = rvTickets();
      const next = [...ask, ...split, ...plan, ...chain, ...review, ...blocked].find((x) => x.id !== t.id);
      if (!send({ t: 'ticket-approve', id: t.id, handoff })) return;
      toast(handoff ? `อนุมัติ #${t.no} และส่งต่อแล้ว` : `อนุมัติ #${t.no} แล้ว`, 'ok');
      rvSel = next ? next.id : null;
      if (!next) $('.rv').classList.remove('show-detail');
      renderReview();
    };
    $('#rvApprove').addEventListener('click', () => approve(false));
    if ($('#rvApproveNext')) $('#rvApproveNext').addEventListener('click', () => approve(true));
    $('#rvChat').addEventListener('click', () => { rvDlg.close(); openChat(t.assignee); });
    $('#rvCode').addEventListener('click', () => send({ t: 'open-editor', agentId: t.assignee }));
    $('#rvRework').addEventListener('submit', (e) => {
      e.preventDefault();
      const text = $('textarea', e.target).value.trim();
      if (!text) { toast('บอกด้วยว่าอยากให้แก้อะไร', 'error'); return; }
      if (send({ t: 'ticket-rework', id: t.id, text })) toast(`ส่ง #${t.no} กลับไปให้ ${agentName(t.assignee)} แก้แล้ว`, 'ok');
    });
    loadReviewDiff(t.id);
  }
  async function loadReviewDiff(id) {
    const r = await requestDir({ t: 'diff-get', ticketId: id });
    const box = $('#rvDiff');
    if (!r || rvSel !== id || !box) return;
    box.innerHTML = r.sets && r.sets.length ? r.sets.map(changesetHTML).join('') : '<p class="empty">งานนี้ไม่ได้แก้ไฟล์</p>';
    bindRevert(box, () => loadReviewDiff(id));
  }
  $('#reviewClose').addEventListener('click', () => rvDlg.close());

  /* ================= project servers: each project has services (api, web …), any number run at once ================= */

  const SRV_TEXT = { stopped: 'หยุดอยู่', starting: 'กำลังเริ่ม…', running: 'รันอยู่', stopping: 'กำลังหยุด…', crashed: 'ล้ม' };
  const srvLive = (s) => s && (s.status === 'running' || s.status === 'starting');
  const svcKey = (p, s) => `${p.id}~${s.id}`;
  const srvFor = (key) => (state.servers && state.servers.get(key)) || { id: key, status: 'stopped' };
  const srvLocal = () => !state.client || state.client.local;
  function srvDur(ms) {
    const m = Math.floor(ms / 60000);
    return m < 1 ? 'ไม่ถึงนาที' : m < 60 ? `${m} นาที` : `${Math.floor(m / 60)} ชม. ${m % 60} นาที`;
  }
  const srvSecs = (ms) => { const t = Math.floor(ms / 1000); return t < 60 ? ` วิ` : `:`; };
  function srvWho(key) {
    for (const p of (state.config && state.config.projects) || []) for (const s of p.services || []) if (svcKey(p, s) === key) return { p, s };
    return null;
  }
  // the badge counts the servers of the project you are on (servers of other projects keep running; the title says so)
  function renderSrvBadge() {
    const b = $('#srvBtn');
    if (!b || !state.config) return;
    const here = srvActive(), keys = new Set(here ? (here.services || []).map((s) => svcKey(here, s)) : []);
    const list = [...((state.servers && state.servers.values()) || [])];
    const mine = list.filter((s) => keys.has(s.id)), n = mine.filter(srvLive).length, other = list.filter((s) => !keys.has(s.id) && srvLive(s)).length;
    b.classList.toggle('on', n > 0);
    b.classList.toggle('bad', mine.some((s) => s.status === 'crashed'));
    $('#srvN').hidden = !n;
    $('#srvN').textContent = n;
    b.title = (n ? `server ของ ${here.name}: รันอยู่ ${n} ตัว` : `รัน server ของ ${here ? here.name : 'โปรเจกต์'}`) + (other ? ` · โปรเจกต์อื่นรันอยู่ ${other} ตัว` : '');
  }
  const srvActive = () => state.config && state.config.projects.find((p) => p.id === state.config.activeProject);
  // the Server window shows the project you are on; "ทุกโปรเจกต์" shows them all (remembered per browser)
  let srvAll = (() => { try { return localStorage.getItem('ao.srvAll') === '1'; } catch { return false; } })();
  const SRV_ICO = {
    start: '<svg viewBox="0 0 24 24"><path d="M8 5.5v13l10.5-6.5z" fill="currentColor"/></svg>',
    stop: '<svg viewBox="0 0 24 24"><rect x="6.5" y="6.5" width="11" height="11" rx="2" fill="currentColor"/></svg>',
    restart: '<svg viewBox="0 0 24 24"><path d="M19 12a7 7 0 1 1-2.05-4.95M19 4.5v4h-4" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    open: '<svg viewBox="0 0 24 24"><path d="M14 4.5h5.5V10M19.5 4.5 11 13M18 14v4.5a1.5 1.5 0 0 1-1.5 1.5h-11A1.5 1.5 0 0 1 4 18.5v-11A1.5 1.5 0 0 1 5.5 6H10" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    log: '<svg viewBox="0 0 24 24"><rect x="3.5" y="4.5" width="17" height="15" rx="2.5" fill="none" stroke="currentColor" stroke-width="2"/><path d="m7.5 9.5 3 2.5-3 2.5M12.5 15h4" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    edit: '<svg viewBox="0 0 24 24"><path d="M12 15.5A3.5 3.5 0 1 0 12 8.5a3.5 3.5 0 0 0 0 7zm7.4-2.6.1-.9-.1-.9 2-1.6-2-3.4-2.4 1a7 7 0 0 0-1.6-.9L15 3h-4l-.4 2.6a7 7 0 0 0-1.6.9l-2.4-1-2 3.4 2 1.6-.1.9.1.9-2 1.6 2 3.4 2.4-1a7 7 0 0 0 1.6.9L11 21h4l.4-2.6a7 7 0 0 0 1.6-.9l2.4 1 2-3.4z" fill="currentColor"/></svg>',
    close: '<svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6 6 18" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>',
  };
  SRV_ICO['log-close'] = SRV_ICO.close;
  const srvLogOf = new Map();   // projectId → the service whose log is open under that project's cards
  const sico = (act, label, cls = '', dis = false) => `<button type="button" class="srv-ib ${cls}" data-sact="${act}" title="${label}" aria-label="${label}"${dis ? ' disabled' : ''}>${SRV_ICO[act.replace('-all', '')]}</button>`;
  // one floating card per service
  function svcCard(p, sv) {
    const key = svcKey(p, sv), s = srvFor(key), st = s.status || 'stopped', local = srvLocal();
    const want = sv.command.replace(/\{port\}/g, String(sv.port || 0));
    const live = srvLive(s), busy = st === 'stopping';
    const port = live ? s.port : sv.port;
    const long = st === 'starting' && s.startedAt && Date.now() - s.startedAt > 90000;
    const when = st === 'starting' && s.startedAt ? srvSecs(Date.now() - s.startedAt) : live && s.startedAt ? srvDur(Date.now() - s.startedAt) : st === 'crashed' && s.endedAt ? ago(s.endedAt) : '';
    const tip = [live && s.pid ? `pid ${s.pid}` : '', s.adopted ? 'รันต่อจากก่อนแอปรีสตาร์ต' : ''].filter(Boolean).join(' · ');
    const changed = live && s.command && s.command !== want;
    const cmd = live && s.command ? s.command : want;
    // which env file it starts with (.env.dev / .env.uat / .env.prod …): picked here, used on the next Start / Restart
    const envs = sv.envs || [], pick = sv.env || '', envChanged = live && (s.envFile || '') !== pick;
    const envOpts = [...envs, ...(pick && !envs.includes(pick) ? [pick] : [])];
    const envHtml = envOpts.length ? `<label class="sc-env${pick ? ' on' : ''}"><span>env</span><select data-senv aria-label="ไฟล์ env ตอน Start"${busy ? ' disabled' : ''}>
      <option value="">.env (ค่าเริ่มต้นของแอป)</option>${envOpts.map((f) => `<option value="${esc(f)}"${f === pick ? ' selected' : ''}>${esc(f)}${envs.includes(f) ? '' : ' (ไม่พบไฟล์)'}</option>`).join('')}</select></label>` : '';
    const main = live || busy
      ? `<button type="button" class="sc-main stop" data-sact="stop"${busy ? ' disabled' : ''}>${busy ? 'กำลังหยุด…' : 'Stop'}</button>`
      : `<button type="button" class="sc-main go" data-sact="start"${p.exists ? '' : ' disabled'}>Start</button>`;
    const icons = (s.tail ? sico('log', srvLogOf.get(p.id) === key ? 'ซ่อน log' : 'ดู log', srvLogOf.get(p.id) === key ? 'on' : '') : '')
      + (st === 'running' && s.url && local ? sico('open', `เปิด ${s.url}`) : '')
      + (live ? sico('restart', changed || envChanged ? 'Restart (ใช้ค่าใหม่)' : 'Restart', changed || envChanged ? 'warn' : '', busy) : '');
    return `<li class="srv-card st-${st}" data-key="${esc(key)}">
      <div class="sc-top"><span class="sc-pill"${tip ? ` title="${esc(tip)}"` : ''}><span class="srv-dot" aria-hidden="true"></span>${SRV_TEXT[st] || st}${when ? ` · ${esc(when)}` : ''}</span></div>
      <div class="sc-name"><b title="${esc(sv.name)}">${esc(sv.name)}</b>${sv.dir && sv.dir !== sv.name ? `<small>${esc(sv.dir)}</small>` : ''}</div>
      <div class="sc-port">${port ? `<span>:</span>${port}` : '<em>ไม่ระบุพอร์ต</em>'}</div>
      <code class="sc-cmd" title="${esc(cmd)}">${esc(cmd)}</code>
      ${envHtml}
      ${envChanged ? `<p class="sc-hint">เปลี่ยน env แล้ว (ตอนนี้รันด้วย ${esc(s.envFile || '.env')}) กด ↻ เพื่อใช้ค่าใหม่</p>` : ''}
      ${st === 'crashed' && s.error ? `<p class="sc-err">${esc(s.error)}</p>` : ''}
      ${long ? `<p class="sc-hint">ยังไม่มีอะไรตอบที่${port ? ` :${port}` : 'พอร์ต'} ดู log ว่าค้างตรงไหน</p>` : ''}
      ${changed ? '<p class="sc-hint">แก้คำสั่งแล้ว กด ↻ เพื่อใช้คำสั่งใหม่</p>' : ''}
      <div class="sc-acts">${main}<span class="spacer"></span>${icons}</div>
    </li>`;
  }
  function srvHead(p) {
    const sv = p.services || [], local = srvLocal();
    const n = sv.filter((s) => srvLive(srvFor(svcKey(p, s)))).length;
    const acts = (sv.length > 1 && n < sv.length ? `<button type="button" class="srv-all" data-sact="start-all"${p.exists ? '' : ' disabled'}>Start ทั้งหมด</button>` : '')
      + (sv.length > 1 && n ? `<button type="button" class="srv-all stop" data-sact="stop-all">Stop ทั้งหมด</button>` : '')
      + (local ? sico('edit', 'ตั้งค่า server ของโปรเจกต์นี้', 'ghost') : '');
    return `<div class="srv-ph">
      <h3>${esc(p.name)}</h3>${p.id === state.config.activeProject ? '<span class="srv-here">ทีมอยู่ที่นี่</span>' : ''}
      <span class="srv-count${n ? ' on' : ''}">${n}/${sv.length}</span>
      <span class="srv-path" title="${esc(p.path)}">${esc(p.path)}${p.exists ? '' : ' · ไม่พบโฟลเดอร์'}</span>
      <div class="srv-hacts">${acts}</div></div>`;
  }
  function srvLogPanel(p) {
    const key = srvLogOf.get(p.id), w = key && srvWho(key), s = key && srvFor(key);
    if (!w || !s.tail) return '';
    return `<div class="srv-logp"><div class="srv-logh"><span class="srv-dot st-${s.status}" aria-hidden="true"></span><b>log · ${esc(w.s.name)}</b><span class="spacer"></span>${sico('log-close', 'ปิด log', 'ghost')}</div><pre class="ci-out srv-log">${esc(s.tail)}</pre></div>`;
  }
  const srvProj = (p) => `<li class="srv-proj" data-pid="${esc(p.id)}"><div class="srv-phw">${srvHead(p)}</div><ul class="srv-cards">${p.services.map((s) => svcCard(p, s)).join('')}</ul><div class="srv-logw">${srvLogPanel(p)}</div></li>`;
  // the projects in view: the one you are on, or all of them ("หยุดทั้งหมด" stops only what is in view)
  const srvShown = () => (srvAll ? state.config.projects : [srvActive()].filter(Boolean));
  function srvTotals() {
    const all = srvShown().flatMap((p) => (p.services || []).map((s) => srvFor(svcKey(p, s))));
    const n = all.filter(srvLive).length;
    $('#srvTotal').textContent = all.length ? `รันอยู่ ${n} จาก ${all.length}` : '';
    $('#srvTotal').classList.toggle('on', n > 0);
    $('#srvStopAll').hidden = !n;
  }
  function renderServers() {
    const ul = $('#srvList'), local = srvLocal();
    const liveN = (p) => (p.services || []).filter((s) => srvLive(srvFor(svcKey(p, s)))).length;
    const here = srvActive();
    $('#srvScope').setAttribute('aria-pressed', String(srvAll));
    $('#srvScope').classList.toggle('on', srvAll);
    const chip = (p) => `<button type="button" class="srv-chip" data-pid="${esc(p.id)}" data-sact="edit"${local ? '' : ' disabled'} title="${local ? 'ตั้งคำสั่งรัน' : 'ตั้งได้จากคอมเท่านั้น'}">${esc(p.name)}${local ? '<i>+</i>' : ''}</button>`;
    if (!srvAll) {
      // only the project you are on; other projects' servers that still run get one line (they are not stopped by switching)
      const others = state.config.projects.filter((p) => p !== here && liveN(p));
      ul.innerHTML = (here && (here.services || []).length ? srvProj(here)
        : `<li class="srv-unset"><span>${here ? `${esc(here.name)} ยังไม่ได้ตั้งคำสั่งรัน` : 'ยังไม่ได้เลือกโปรเจกต์'}</span>${here ? chip(here) : ''}</li>`)
        + (others.length ? `<li class="srv-others"><span>โปรเจกต์อื่นยังรันอยู่</span>${others.map((p) => `<button type="button" class="srv-chip on" data-sact="scope-all" title="ดู server ของ ${esc(p.name)}"><i class="srv-dot" aria-hidden="true"></i>${esc(p.name)} · ${liveN(p)}</button>`).join('')}</li>` : '');
    } else {
      const set = state.config.projects.filter((p) => (p.services || []).length).sort((x, y) => (y === here) - (x === here) || liveN(y) - liveN(x));
      const unset = state.config.projects.filter((p) => !(p.services || []).length);
      ul.innerHTML = set.map(srvProj).join('')
        + (!set.length ? '<li class="srv-empty">ยังไม่มีโปรเจกต์ไหนตั้งคำสั่งรัน เลือกโปรเจกต์ด้านล่างเพื่อตั้งค่า</li>' : '')
        + (unset.length ? `<li class="srv-unset"><span>ยังไม่ได้ตั้งคำสั่งรัน</span>${unset.map(chip).join('')}</li>` : '');
    }
    for (const pre of ul.querySelectorAll('.srv-log')) pre.scrollTop = pre.scrollHeight;
    srvTotals();
    $('#srvAdd').hidden = !local;
  }
  // one service changed: its card, the project's header and (if it is the one shown) the log below
  function renderSrvRow(key) {
    const w = srvWho(key), li = w && $(`#srvList li[data-key="${CSS.escape(key)}"]`);
    if (!li) return renderServers();
    li.outerHTML = svcCard(w.p, w.s);
    const proj = $(`#srvList li[data-pid="${CSS.escape(w.p.id)}"]`);
    if (!proj) return;
    $('.srv-phw', proj).innerHTML = srvHead(w.p);
    const lw = $('.srv-logw', proj), old = $('.srv-log', lw);
    if (old && srvLogOf.get(w.p.id) !== key) { srvTotals(); return; }   // another service's log is open: leave it
    const stick = !old || old.scrollTop + old.clientHeight >= old.scrollHeight - 24, top = old ? old.scrollTop : 0;
    lw.innerHTML = srvLogPanel(w.p);
    const pre = $('.srv-log', lw);
    if (pre) pre.scrollTop = stick ? pre.scrollHeight : top;
    srvTotals();
  }
  function onServer(s) {
    if (!state.servers) state.servers = new Map();
    const prev = state.servers.get(s.id);
    state.servers.set(s.id, s);
    renderSrvBadge();
    if ($('#srvDialog').open) renderSrvRow(s.id);
    const w = srvWho(s.id), name = w ? (w.p.services.length > 1 ? `${w.p.name} · ${w.s.name}` : w.p.name) : s.id;
    if (prev && srvLive(prev) && s.status === 'crashed') { chime('fail'); toast(`server ของ ${name} ล้ม${s.error ? `: ${s.error}` : ''} กดปุ่ม server ที่แถบบนเพื่อดู log`, 'error'); }
    else if (prev && prev.status === 'starting' && s.status === 'running') toast(`${name} รันแล้ว${s.port ? ` ที่พอร์ต ${s.port}` : ''}`);
  }
  function openServers() { renderServers(); if (!$('#srvDialog').open) $('#srvDialog').showModal(); }
  function srvEdit(p) {
    state.projFromSrv = true;
    renderProjectList();
    $('#projectDialog').showModal();
    openProjectForm(p);
    if (p) { const first = $('#svcRows .svc-cmd'); (first || $('#runGuess')).focus(); }
  }
  $('#srvBtn').addEventListener('click', openServers);
  // phones: the less used icons sit in a "⋯" menu under the bar (on a desktop the menu button is hidden and the icons show as before)
  {
    const bar = $('.topbar'), more = $('#tbMore');
    const setMore = (on) => { bar.classList.toggle('tb-open', on); more.setAttribute('aria-expanded', String(on)); };
    more.addEventListener('click', () => setMore(!bar.classList.contains('tb-open')));
    $('#tbTools').addEventListener('click', (e) => { if (e.target.closest('button')) setMore(false); });
    document.addEventListener('pointerdown', (e) => { if (bar.classList.contains('tb-open') && !e.composedPath().some((n) => n === more || n === $('#tbTools'))) setMore(false); });
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && bar.classList.contains('tb-open')) setMore(false); });
  }
  // a phone held sideways: the floating controls fade out after a few seconds untouched so the office has the screen; any touch brings them back.
  // Not while something of theirs is open (the ⋯ menu, a work card, the rooms, a dialog, the phone) or a box chat is on
  {
    const SIDE_MQ = window.matchMedia('(orientation: landscape) and (max-height: 540px)');
    const CALM_MS = 4000;
    let calmT = 0;
    const busy = () => $('.topbar').classList.contains('tb-open') || !$('#wsCard').hidden || !$('#dockRooms').hidden || !!document.querySelector('dialog[open]')
      || !$('#app').classList.contains('side-hidden') || document.body.classList.contains('chatting') || document.body.classList.contains('locked');
    const calm = () => { calmT = 0; if (SIDE_MQ.matches && !busy()) document.body.classList.add('ui-calm'); else wake(); };
    function wake() {
      document.body.classList.remove('ui-calm');
      clearTimeout(calmT);
      calmT = SIDE_MQ.matches ? setTimeout(calm, CALM_MS) : 0;
    }
    // a tap on the office while it is calm only brings the controls back (it does not walk you somewhere)
    let swallow = false;
    document.addEventListener('pointerdown', (e) => {
      swallow = document.body.classList.contains('ui-calm') && e.target.id === 'office';
      if (swallow) { e.stopPropagation(); e.preventDefault(); }
      wake();
    }, true);
    for (const ev of ['pointerup', 'click']) document.addEventListener(ev, (e) => { if (swallow) { e.stopPropagation(); e.preventDefault(); if (ev === 'click') swallow = false; } }, true);
    document.addEventListener('pointercancel', () => { swallow = false; }, true);
    document.addEventListener('keydown', wake, true);
    SIDE_MQ.addEventListener('change', wake);
    wake();
  }
  $('#srvClose').addEventListener('click', () => $('#srvDialog').close());
  $('#srvAdd').addEventListener('click', () => srvEdit(null));
  $('#srvScope').addEventListener('click', () => {
    srvAll = !srvAll;
    try { localStorage.setItem('ao.srvAll', srvAll ? '1' : '0'); } catch { /* private mode */ }
    renderServers();
  });
  $('#srvStopAll').addEventListener('click', () => { for (const p of srvShown()) if ((p.services || []).some((s) => srvLive(srvFor(svcKey(p, s))))) send({ t: 'srv-stop', projectId: p.id }); });
  $('#projectBtn').addEventListener('click', () => { state.projFromSrv = false; });
  $('#projectDialog').addEventListener('close', () => { state.projFromSrv = false; if ($('#srvDialog').open) renderServers(); });
  $('#srvList').addEventListener('change', (e) => {
    const sel = e.target.closest('[data-senv]'), card = sel && sel.closest('.srv-card'), w = card && srvWho(card.dataset.key);
    if (!w) return;
    send({ t: 'srv-env', projectId: w.p.id, serviceId: w.s.id, env: sel.value });
  });
  $('#srvList').addEventListener('click', (e) => {
    const b = e.target.closest('[data-sact]');
    if (!b || b.disabled) return;
    if (b.dataset.sact === 'scope-all') return $('#srvScope').click();
    const pli = b.closest('[data-pid]'), p = pli && state.config.projects.find((x) => x.id === pli.dataset.pid);
    if (!p) return;
    const act = b.dataset.sact, card = b.closest('.srv-card'), key = card && card.dataset.key, w = key && srvWho(key);
    const showLog = (k) => { srvLogOf.set(p.id, k); const lw = $('.srv-logw', pli); lw.innerHTML = srvLogPanel(p); const pre = $('.srv-log', lw); if (pre) pre.scrollTop = pre.scrollHeight; };
    if (act === 'edit') return srvEdit(p);
    if (act === 'log-close') { srvLogOf.delete(p.id); $('.srv-logw', pli).innerHTML = ''; return renderServers(); }
    if (act === 'start-all') { srvLogOf.set(p.id, svcKey(p, p.services[0])); return send({ t: 'srv-start', projectId: p.id }); }
    if (act === 'stop-all') return send({ t: 'srv-stop', projectId: p.id });
    if (!w) return;
    const ids = { projectId: p.id, serviceId: w.s.id };
    if (act === 'start' || act === 'restart') { srvLogOf.set(p.id, key); send({ t: act === 'start' ? 'srv-start' : 'srv-restart', ...ids }); }
    if (act === 'stop') send({ t: 'srv-stop', ...ids });
    if (act === 'open') window.open(srvFor(key).url, '_blank', 'noopener');
    if (act === 'log') { if (srvLogOf.get(p.id) === key) { srvLogOf.delete(p.id); renderServers(); } else { showLog(key); renderServers(); } }
  });
  setInterval(() => { if ($('#srvDialog').open) for (const s of state.servers.values()) if (s.status === 'starting') renderSrvRow(s.id); }, 5000);
  setInterval(() => { if ($('#srvDialog').open) for (const s of state.servers.values()) if (s.status === 'running') renderSrvRow(s.id); }, 30000);

  /* the services editor in the project form: one row per app (name, sub-folder, command, port) */
  function svcRowHtml(s = {}, dis = false) {
    const d = dis ? ' disabled' : '';
    return `<div class="svc-row" data-sid="${esc(s.id || '')}">
      <div class="svc-c1"><span class="svc-dot" aria-hidden="true"></span>
        <input class="svc-name" maxlength="40" spellcheck="false" placeholder="ชื่อ เช่น api" aria-label="ชื่อ service" value="${esc(s.name || '')}"${d}>
        ${s.kind ? `<span class="svc-kind">${esc(s.kind)}</span>` : ''}
        <button type="button" class="svc-x" title="เอา service นี้ออก" aria-label="เอา service นี้ออก"${d}><svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6 6 18" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg></button></div>
      <div class="svc-c2">
        <label class="svc-f svc-f-dir"><span>โฟลเดอร์ย่อย</span><input class="svc-dir" maxlength="200" spellcheck="false" placeholder="(โฟลเดอร์โปรเจกต์)" value="${esc(s.dir || '')}"${d}></label>
        <label class="svc-f svc-f-port"><span>พอร์ต</span><input class="svc-port" type="number" min="1" max="65535" placeholder="ไม่ระบุ" value="${s.port || ''}"${d}></label>
      </div>
      <label class="svc-f svc-f-cmd"><span>คำสั่งรัน</span><input class="svc-cmd" maxlength="300" spellcheck="false" placeholder="เช่น npm run dev" value="${esc(s.command || '')}"${d}></label>
      ${s.note ? `<small class="svc-note">${esc(s.note)}</small>` : ''}</div>`;
  }  function svcFill(list, dis = false) {
    $('#svcRows').innerHTML = list.map((s) => svcRowHtml(s, dis)).join('');
    $('#runGuess').disabled = $('#svcAdd').disabled = dis;
    $('#runNote').classList.toggle('warn', dis);
    if (dis) $('#runNote').textContent = 'ตั้งคำสั่งรันได้จากคอมเท่านั้น เพราะเป็นคำสั่งที่รันบนเครื่องโดยตรง';
  }
  function svcRead() {
    return $$('#svcRows .svc-row').map((r) => ({ id: r.dataset.sid || undefined, name: $('.svc-name', r).value.trim(), dir: $('.svc-dir', r).value.trim(), command: $('.svc-cmd', r).value.trim(), port: Number($('.svc-port', r).value) || 0 }))
      .filter((s) => s.command);
  }
  $('#svcAdd').addEventListener('click', () => {
    $('#svcRows').insertAdjacentHTML('beforeend', svcRowHtml());
    $('#svcRows .svc-row:last-child .svc-name').focus();
  });
  $('#svcRows').addEventListener('click', (e) => { const x = e.target.closest('.svc-x'); if (x) x.closest('.svc-row').remove(); });
  // fill every service from the folder: one per sub-folder that looks like an app (package.json, go.mod, *.csproj …)
  async function guessRun(auto) {
    const dir = pform.workspace.value.trim();
    const note = $('#runNote');
    if (!dir) { if (!auto) toast('เลือกโฟลเดอร์ก่อน', 'error'); return; }
    const res = await requestDir({ t: 'srv-suggest', path: dir, projectId: state.editingProject });
    const list = (res && res.services) || [];
    if (!list.length) { if (!auto) { note.textContent = 'ดูจากไฟล์ในโฟลเดอร์แล้วไม่รู้ว่าเป็นโปรเจกต์แบบไหน กด "+ เพิ่ม service" แล้วใส่คำสั่งเอง'; note.classList.add('warn'); } return; }
    // keep the ids of rows that are already there (same sub-folder), so a running server stays the same one
    const had = new Map($$('#svcRows .svc-row').map((r) => [$('.svc-dir', r).value.trim(), r.dataset.sid]));
    svcFill(list.map((g) => ({ ...g, id: had.get(g.dir) || '' })));
    note.classList.remove('warn');
    note.textContent = `เจอ ${list.length} service ตรวจคำสั่งและพอร์ตแล้วกดบันทึก (ลบแถวที่ไม่ใช้ได้)`;
  }
  $('#runGuess').addEventListener('click', () => guessRun(false));

  /* ================= now playing on this PC =================
     what Windows' media keys control (Spotify, YouTube Music in a browser, …), read by the server (lib/media.js):
     cover, title, artist, a thin progress line, and ⏮ ⏯ ⏭ that act on the PC (from the phone too). No login. */
  // mini = just the cover (click it to open again); remembered per browser
  const mp = { m: { on: false }, art: '', timer: null, mini: (() => { try { return localStorage.getItem('ao.mpMini') === '1'; } catch { return false; } })() };
  const MP_ICON = {
    prev: '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M6 5h2v14H6zM20 5v14L9.5 12z"/></svg>',
    next: '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M16 5h2v14h-2zM4 5v14l10.5-7z"/></svg>',
    play: '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M7 4.5v15L19.5 12z"/></svg>',
    pause: '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M6.5 4.5h4v15h-4zM13.5 4.5h4v15h-4z"/></svg>',
  };
  /* ================= updates (lib/update.js) ================= */
  // the button at the top shows only when GitHub has a newer release, and says how far the update has got
  function renderUpd() {
    const u = state.update, b = $('#updBtn'), v = $('#setVer');
    if (v) v.textContent = u ? `เวอร์ชัน ${u.current}` : '';
    if (!b) return;
    const l = u && u.latest;
    b.hidden = !l;
    if (!l) return;
    b.textContent = { downloading: `กำลังดาวน์โหลด ${u.progress}%`, waiting: 'รองานเสร็จแล้วอัปเดต', installing: 'กำลังติดตั้ง…', error: 'อัปเดตไม่สำเร็จ' }[u.status] || `อัปเดต ${l.version}`;
    b.classList.toggle('must', !!u.required);
    b.classList.toggle('busy', ['downloading', 'waiting', 'installing'].includes(u.status));
    b.title = u.status === 'error' ? u.error : u.required ? 'ต้องอัปเดตก่อนจึงจะรับงานใหม่ได้' : `มีเวอร์ชันใหม่ ${l.version} (ตอนนี้ ${u.current})`;
  }
  async function updClick() {
    const u = state.update, l = u && u.latest;
    if (!l) return;
    if (['downloading', 'waiting', 'installing'].includes(u.status)) { toast(u.status === 'waiting' ? 'จะอัปเดตเองเมื่อพนักงานทำงานเสร็จ' : 'กำลังอัปเดต ออฟฟิศจะปิดแล้วเปิดใหม่เอง'); return; }
    const local = !state.client || state.client.local;
    const head = `เวอร์ชัน ${u.current} → ${l.version}${u.required ? '\nเวอร์ชันนี้ต้องอัปเดตก่อนจึงจะรับงานใหม่ได้' : ''}`;
    const notes = l.notes ? `

${l.notes.length > 600 ? l.notes.slice(0, 600) + '…' : l.notes}` : '';
    if (l.canApply && local) {
      const ok = await ask({ title: 'อัปเดต Deskside Office', text: `${head}${notes}

ดาวน์โหลดและติดตั้งให้เอง ถ้ามีพนักงานทำงานอยู่จะรอให้เสร็จก่อน จากนั้นออฟฟิศจะปิดแล้วเปิดใหม่ ข้อมูลไม่หาย`, ok: 'อัปเดตเลย', cancel: 'ไว้ทีหลัง' });
      if (ok) send({ t: 'update-apply' });
      return;
    }
    const how = !local ? 'อัปเดตได้จากคอมเท่านั้น' : u.installed ? 'Release นี้ไม่มีตัวติดตั้ง ดาวน์โหลดจากหน้า Release' : 'ตัวนี้รันจากโค้ด อัปเดตด้วย git pull แล้ว npm install';
    const ok = await ask({ title: 'มีเวอร์ชันใหม่', text: `${head}${notes}

${how}`, ok: 'เปิดหน้า Release', cancel: 'ปิด' });
    if (ok) window.open(l.url, '_blank', 'noopener');
  }
  $('#updBtn').addEventListener('click', updClick);
  $('#updCheck').addEventListener('click', () => send({ t: 'update-check' }));

  /* ================= มีอะไรใหม่ (lib/whatsnew.js) ================= */
  // release notes: a popup once after an update (this computer only), and any time from settings or the command palette.
  // The notes are the GitHub Release text (English), not translated
  const wnDlg = $('#whatsNewDialog');
  let wnAuto = false, wnAsked = false;
  const verCmp = (a, b) => { const x = String(a).split('.').map(Number), y = String(b).split('.').map(Number); for (let i = 0; i < 3; i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0) ? 1 : -1; return 0; };
  function wnMd(s) {
    const inl = (t) => esc(t).replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>').replace(/`([^`]+)`/g, '<code>$1</code>')
      .replace(/\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/g, '<a href="$2" target="_blank" rel="noopener">$1</a>');
    const out = [];
    let list = false;
    for (const ln of String(s || '').split('\n')) {
      const li = /^\s*[-*]\s+(.*)$/.exec(ln), h = /^#{1,6}\s+(.*)$/.exec(ln);
      if (!li && list) { out.push('</ul>'); list = false; }
      if (li) { if (!list) { out.push('<ul>'); list = true; } out.push(`<li>${inl(li[1])}</li>`); } else if (h) { if (!/^what'?s new$/i.test(h[1].trim())) out.push(`<h4>${inl(h[1])}</h4>`); } else if (ln.trim()) out.push(`<p>${inl(ln)}</p>`);
    }
    if (list) out.push('</ul>');
    return out.join('');
  }
  function openWhatsNew() { wnAuto = false; send({ t: 'whatsnew-get' }); }
  // once the page has settled and nothing else is open (the first-start AI picker, a dialog): ask for the notes
  function whatsNewAuto() {
    const w = state.whatsNew;
    if (wnAsked || !w || !w.show || (state.client && state.client.local === false)) return;
    if (Array.from($$('dialog[open]')).some((d) => d.id !== 'chat')) { setTimeout(whatsNewAuto, 4000); return; }
    wnAsked = true; wnAuto = true;
    send({ t: 'whatsnew-get' });
  }
  function showWhatsNew(m) {
    const all = m.notes || [];
    const notes = wnAuto && m.seen ? all.filter((n) => verCmp(n.version, m.seen) > 0) : all;
    if (wnAuto && !notes.length) { wnAuto = false; send({ t: 'whatsnew-seen' }); return; }
    $('#wnTitle').textContent = wnAuto ? `อัปเดตเป็นเวอร์ชัน ${m.current} แล้ว` : 'มีอะไรใหม่';
    $('#wnSub').textContent = wnAuto ? 'สิ่งที่เปลี่ยนในเวอร์ชันนี้ · ดูย้อนหลังได้ที่ ตั้งค่า → เกี่ยวกับ → มีอะไรใหม่' : `ตอนนี้ใช้เวอร์ชัน ${m.current}`;
    $('#wnList').innerHTML = notes.length
      ? notes.map((n) => `<section class="wn-ver"><div class="wn-tag"><b>v${esc(n.version)}</b>${n.version === m.current ? '<span>เวอร์ชันนี้</span>' : ''}</div><div class="wn-body">${wnMd(n.body)}</div></section>`).join('')
      : '<p class="wn-empty">ยังไม่มี release note</p>';
    $('#wnList').scrollTop = 0;
    if (!wnDlg.open) wnDlg.showModal();
  }
  wnDlg.addEventListener('close', () => { if (wnAuto) { wnAuto = false; send({ t: 'whatsnew-seen' }); if (state.whatsNew) state.whatsNew.show = false; } });
  $('#wnX').addEventListener('click', () => wnDlg.close());
  $('#wnOk').addEventListener('click', () => wnDlg.close());
  wnDlg.addEventListener('click', (e) => { if (e.target === wnDlg) wnDlg.close(); });
  $('#wnOpen').addEventListener('click', openWhatsNew);

  function setMedia(m) {
    if (!m) return;
    if (m.art !== undefined) mp.art = m.art || '';   // sent with a new cover (and in the snapshot); otherwise the one we have
    else if (!m.artId) mp.art = '';
    const was = mp.m;
    mp.m = m;
    Office.setMusic(m);
    renderMedia();
    renderMpPanel();
  }
  // where the song is now: the session says where it was at "at"; while playing it moved on since
  const mpPos = (m) => Math.min(m.dur || 0, (m.pos || 0) + (m.playing ? Math.max(0, (Date.now() - (m.at || Date.now())) / 1000) : 0));
  const mpTime = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
  function mpBar() {
    const m = mp.m, bar = $('#mpChip .mp-bar > span');
    if (bar && m.dur) bar.style.width = `${Math.round((mpPos(m) / m.dur) * 1000) / 10}%`;
  }
  function renderMedia() {
    const chip = $('#mpChip'), m = mp.m;
    clearInterval(mp.timer); mp.timer = null;
    chip.hidden = !m.on;
    if (!m.on) return;
    chip.classList.toggle('playing', !!m.playing);
    chip.classList.toggle('mini', mp.mini);
    const who = m.artist || m.album || '';
    chip.title = `${m.title}${who ? ` — ${who}` : ''} · ${m.app}${m.dur ? ` · ${mpTime(m.dur)}` : ''}`;
    // only redraw when something you see changed: a position update every second used to rebuild it (cover reloaded, it flickered)
    const sig = [m.title, who, m.app, mp.art.length, mp.art.slice(-40), mp.mini, m.canPrev, m.canNext, m.playing, !!m.dur].join('|');
    if (chip.dataset.sig === sig && chip.firstElementChild) {
      mpBar();
      if (m.playing && m.dur) mp.timer = setInterval(() => (document.hidden ? 0 : mpBar()), 1000);
      return;
    }
    chip.dataset.sig = sig;
    chip.innerHTML =`<button type="button" class="mp-cov" data-mp="mini" aria-label="${mp.mini ? 'ขยายแถบเพลง' : 'ย่อเหลือแค่ปก'}">${mp.art ? `<img src="${esc(mp.art)}" alt="">` : '<span class="mp-ic">♪</span>'}<span class="mp-eq" aria-hidden="true"><i></i><i></i><i></i></span></button>
      <button type="button" class="mp-t" data-mp="panel" aria-label="เปิดแผงเพลง"><b>${esc(m.title)}</b><small>${esc(who || m.app)}</small></button>
      <span class="mp-btns"><button type="button" data-mp="prev"${m.canPrev ? '' : ' disabled'} aria-label="เพลงก่อนหน้า">${MP_ICON.prev}</button><button type="button" class="mp-play" data-mp="play" aria-label="${m.playing ? 'หยุดชั่วคราว' : 'เล่น'}">${m.playing ? MP_ICON.pause : MP_ICON.play}</button><button type="button" data-mp="next"${m.canNext ? '' : ' disabled'} aria-label="เพลงถัดไป">${MP_ICON.next}</button></span>
      ${m.dur ? '<span class="mp-bar"><span></span></span>' : ''}`;
    mpBar();
    if (m.playing && m.dur) mp.timer = setInterval(() => (document.hidden ? 0 : mpBar()), 1000);
  }
  $('#mpChip').addEventListener('click', (e) => {
    const b = e.target.closest('[data-mp]');
    if (!b || b.disabled) return;
    if (b.dataset.mp === 'panel') return openMpPanel();
    if (b.dataset.mp === 'mini') { mp.mini = !mp.mini; try { localStorage.setItem('ao.mpMini', mp.mini ? '1' : '0'); } catch { /* private mode */ } return renderMedia(); }
    send({ t: 'media-cmd', cmd: b.dataset.mp });
    if (b.dataset.mp === 'play') { mp.m = { ...mp.m, playing: !mp.m.playing, pos: mpPos(mp.m), at: Date.now() }; renderMedia(); }   // answer the click now; the PC confirms
  });

  /* ---- the music panel (click the song in the chip): seek, shuffle / repeat, which app. It never touches any volume:
     a "speaker mode" that set the music app's volume in Windows by where you stood was taken out (25 Nov 2026) because
     with music in Chrome it turned down every Chrome tab. ---- */
  const MP_REPEAT = { '': 'เล่นซ้ำ: ปิด', list: 'เล่นซ้ำทั้งรายการ', track: 'เล่นซ้ำเพลงนี้' };
  const MP_ICON2 = {
    shuffle: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M16 3h5v5M4 20 21 3M21 16v5h-5M15 15l6 6M4 4l5 5"/></svg>',
    repeat: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m17 2 4 4-4 4"/><path d="M3 11v-1a4 4 0 0 1 4-4h14M7 22l-4-4 4-4"/><path d="M21 13v1a4 4 0 0 1-4 4H3"/></svg>',
  };
  // the seek bar follows the song while the panel is open
  setInterval(() => { const p = $('#mpPanel'); if (p && !p.hidden && mp.m.on && mp.m.playing && !document.hidden) mpPanelLive(); }, 1000);
  function mpPanel() {
    let p = $('#mpPanel');
    if (p) return p;
    p = document.createElement('div');
    p.id = 'mpPanel'; p.className = 'mp-panel'; p.hidden = true;
    p.setAttribute('role', 'dialog'); p.setAttribute('aria-label', 'เพลงที่เล่นอยู่');
    document.body.appendChild(p);
    p.addEventListener('click', (e) => {
      const b = e.target.closest('[data-mpp]');
      if (!b || b.disabled) return;
      const v = b.dataset.mpp;
      if (v === 'close') { p.hidden = true; return; }
      if (v.startsWith('sel:')) { send({ t: 'media-cmd', cmd: 'sel', arg: v.slice(4) }); return; }
      send({ t: 'media-cmd', cmd: v });
      if (v === 'play') { mp.m = { ...mp.m, playing: !mp.m.playing, pos: mpPos(mp.m), at: Date.now() }; renderMedia(); renderMpPanel(); }
    });
    p.addEventListener('input', (e) => {
      if (e.target.id === 'mpSeek') { mp.seeking = true; $('#mpPosT').textContent = mpTime(+e.target.value); }
    });
    p.addEventListener('change', (e) => {
      if (e.target.id === 'mpSeek') { mp.seeking = false; send({ t: 'media-cmd', cmd: 'seek', arg: +e.target.value }); mp.m = { ...mp.m, pos: +e.target.value, at: Date.now() }; }
    });
    document.addEventListener('pointerdown', (e) => { if (!p.hidden && !p.contains(e.target) && !$('#mpChip').contains(e.target)) p.hidden = true; });
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !p.hidden) p.hidden = true; });
    return p;
  }
  function openMpPanel() {
    const p = mpPanel();
    if (!p.hidden) { p.hidden = true; return; }
    p.hidden = false;
    renderMpPanel();
    const r = $('#mpChip').getBoundingClientRect();
    p.style.left = `${Math.max(8, Math.min(innerWidth - p.offsetWidth - 8, r.left))}px`;
    p.style.top = `${r.bottom + 8}px`;
  }
  // the parts that move while you walk or the song plays (no full redraw: the sliders keep working under the pointer)
  function mpPanelLive() {
    const m = mp.m, seek = $('#mpSeek');
    if (seek && !mp.seeking && m.dur) { seek.value = String(Math.round(mpPos(m))); $('#mpPosT').textContent = mpTime(mpPos(m)); }
  }
  function renderMpPanel() {
    const p = $('#mpPanel');
    if (!p || p.hidden) return;
    const m = mp.m;
    if (!m.on) { p.hidden = true; return; }
    if (p.contains(document.activeElement) && document.activeElement.type === 'range') { mpPanelLive(); return; }   // mid-drag: leave the slider alone
    const who = m.artist || m.album || '';
    const many = (m.sessions || []).length > 1;
    p.innerHTML = `<div class="mpp-top">${mp.art ? `<img src="${esc(mp.art)}" alt="">` : '<span class="mp-ic big">♪</span>'}
        <div class="mpp-t"><b>${esc(m.title)}</b><small>${esc(who)}</small><span class="mpp-app">${esc(m.app)}</span></div>
        <button type="button" class="icon-btn" data-mpp="close" aria-label="ปิด">✕</button></div>
      ${m.dur ? `<div class="mpp-seek"><span id="mpPosT">${mpTime(mpPos(m))}</span><input type="range" id="mpSeek" min="0" max="${m.dur}" step="1" value="${Math.round(mpPos(m))}"${m.canSeek ? '' : ' disabled'} aria-label="ตำแหน่งในเพลง"><span>${mpTime(m.dur)}</span></div>` : ''}
      <div class="mpp-ctl">
        <button type="button" class="${m.shuffle ? 'on' : ''}" data-mpp="shuffle"${m.canShuffle ? '' : ' disabled'} title="${m.canShuffle ? (m.shuffle ? 'สุ่มเพลง: เปิด' : 'สุ่มเพลง: ปิด') : 'แอปนี้ไม่ให้สั่งสุ่มเพลง'}">${MP_ICON2.shuffle}</button>
        <button type="button" data-mpp="prev"${m.canPrev ? '' : ' disabled'} aria-label="เพลงก่อนหน้า">${MP_ICON.prev}</button>
        <button type="button" class="mpp-play" data-mpp="play" aria-label="${m.playing ? 'หยุดชั่วคราว' : 'เล่น'}">${m.playing ? MP_ICON.pause : MP_ICON.play}</button>
        <button type="button" data-mpp="next"${m.canNext ? '' : ' disabled'} aria-label="เพลงถัดไป">${MP_ICON.next}</button>
        <button type="button" class="${m.repeat ? 'on' : ''}" data-mpp="repeat"${m.canRepeat ? '' : ' disabled'} title="${m.canRepeat ? MP_REPEAT[m.repeat || ''] : 'แอปนี้ไม่ให้สั่งเล่นซ้ำ'}">${MP_ICON2.repeat}${m.repeat === 'track' ? '<sup>1</sup>' : ''}</button>
      </div>
      ${many ? `<div class="mpp-apps"><span>คุมแอป</span>${m.sessions.map((s) => `<button type="button" class="${s.id === m.id ? 'on' : ''}" data-mpp="sel:${esc(s.id)}">${esc(s.app)}</button>`).join('')}</div>` : ''}`;
    mpPanelLive();
  }

  /* ================= tests (CI) ================= */

  const activeProj = () => (state.config ? state.config.projects.find((p) => p.id === state.config.activeProject) : null) || {};
  const CI_TEXT = { pass: 'เทสต์ผ่าน', fail: 'เทสต์ไม่ผ่าน', running: 'กำลังรันเทสต์…' };
  function ciBadge() {
    const ci = state.ci;
    return ci && CI_TEXT[ci.status] ? `<button type="button" class="ci-badge ${ci.status}" data-ci>${CI_TEXT[ci.status]}</button>` : '';
  }
  function renderCI() {
    const ci = state.ci || {};
    const chip = $('#ciChip');
    chip.hidden = !activeProj().testCommand && !CI_TEXT[ci.status];
    chip.className = `stat-chip ci-chip ${ci.status || ''}`;
    chip.innerHTML = `<i></i>${CI_TEXT[ci.status] || 'ยังไม่ได้รันเทสต์'}`;
    Office.setCI(ci);
    if ($('#ciDialog').open) renderCIDialog();
  }
  function renderCIDialog() {
    const ci = state.ci || {};
    const p = activeProj();
    const runs = (ci.runs || []).map((r) => `<span class="ci-dot ${r.status}" title="${r.status === 'pass' ? 'ผ่าน' : 'ไม่ผ่าน'} · ${ago(r.at)}${r.by ? ` · หลัง ${esc(agentName(r.by))} แก้` : ''}"></span>`).join('');
    $('#ciBody').innerHTML = !p.testCommand
      ? '<p class="empty">โปรเจกต์นี้ยังไม่ได้ตั้งคำสั่งทดสอบ กด "ตั้งคำสั่งทดสอบ" แล้วใส่ เช่น <code>npm test</code><br>จากนั้นเสาไฟเทสต์ในทางเดินจะเปลี่ยนสีตามผล</p>'
      : `<div class="ci-head">${CI_TEXT[ci.status] ? `<span class="ci-badge ${ci.status}">${CI_TEXT[ci.status]}</span>` : '<span class="ci-badge">ยังไม่ได้รัน</span>'}<code>${esc(p.testCommand)}</code></div>
        <p class="dlg-note">${p.autoTest ? 'รันให้เองหลังพนักงานแก้ไฟล์' : 'รันเองเมื่อกดปุ่มเท่านั้น'}${ci.endedAt && ci.status !== 'running' ? ` · รันล่าสุด ${ago(ci.endedAt)} ใช้เวลา ${((ci.endedAt - ci.startedAt) / 1000).toFixed(1)} วินาที${ci.by ? ` หลัง ${esc(agentName(ci.by))} แก้ไฟล์` : ''}` : ''}</p>
        ${ci.output ? `<pre class="ci-out">${esc(ci.output)}</pre>` : ''}
        ${runs ? `<div class="rv-label">ย้อนหลัง (ล่าสุดอยู่ซ้าย)</div><div class="ci-runs">${runs}</div>` : ''}`;
    $('#ciRun').disabled = !p.testCommand || ci.status === 'running';
    const out = $('.ci-out', $('#ciBody'));
    if (out) out.scrollTop = out.scrollHeight;
  }
  function openCI() { renderCIDialog(); if (!$('#ciDialog').open) $('#ciDialog').showModal(); }
  $('#ciChip').addEventListener('click', openCI);
  $('#ciClose').addEventListener('click', () => $('#ciDialog').close());
  $('#ciRun').addEventListener('click', () => send({ t: 'ci-run' }));
  $('#ciEdit').addEventListener('click', () => {
    $('#ciDialog').close();
    renderProjectList();
    $('#projectDialog').showModal();
    openProjectForm(state.config.projects.find((p) => p.id === state.config.activeProject));
    pform.testCommand.focus();
  });
  document.addEventListener('click', (e) => { if (e.target.closest && e.target.closest('[data-ci]')) openCI(); });

  /* ================= cost: tokens and money used today ================= */

  const fmtTok = (n) => (n >= 1e6 ? (n / 1e6).toFixed(1) + 'M' : n >= 1e3 ? Math.round(n / 1e3) + 'k' : String(n));
  function usageSummary() {
    const t0 = dayKey(Date.now());
    const per = new Map();
    const sum = { total: 0, tin: 0, tout: 0, cache: 0, runs: 0 };
    for (const u of state.usage) {
      if (u.ts < t0) continue;
      sum.total += u.cost; sum.tin += u.in; sum.tout += u.out; sum.cache += u.cacheRead + u.cacheWrite; sum.runs++;
      const p = per.get(u.agentId) || { id: u.agentId, cost: 0, runs: 0 };
      p.cost += u.cost; p.runs++;
      per.set(u.agentId, p);
    }
    sum.per = [...per.values()].sort((a, b) => b.cost - a.cost).map((p) => ({ ...p, color: (state.agents.get(p.id) || { look: { shirt: '#8fa0c4' } }).look.shirt }));
    return sum;
  }
  const LIMIT_TEXT = { session: 'รอบ 5 ชั่วโมง', weekly_all: 'ทั้งสัปดาห์', weekly_opus: 'สัปดาห์ · Opus', weekly_sonnet: 'สัปดาห์ · Sonnet' };
  function resetText(at) {
    if (!at) return '';
    if (at <= Date.now()) return 'รีเซ็ตแล้ว';
    return 'รีเซ็ต ' + (dayKey(at) === dayKey(Date.now()) ? hhmm(at) : `${new Date(at).toLocaleDateString('th-TH', { weekday: 'short', day: 'numeric', month: 'short' })} ${hhmm(at)}`);
  }
  const leftColor = (left) => (left < 20 ? 'var(--alarm)' : left < 40 ? 'var(--sun)' : 'var(--mint)');
  /* quota per AI: Claude (state.limits) and Codex (state.quotas.codex), each shown while something uses it;
     the chip and the phone battery follow the office AI (Claude when the office AI has no quota to read) */
  const QUOTA_AI = [
    { p: 'claude', name: 'Claude', of: () => state.limits, src: 'ตัวเลขเดียวกับคำสั่ง /usage ใน Claude Code' },
    { p: 'codex', name: 'ChatGPT (Codex)', of: () => state.quotas && state.quotas.codex, src: 'ตัวเลขเดียวกับหน้าการใช้งานใน Codex' },
  ];
  const quotaUsed = (p) => (state.config.ai && state.config.ai.provider === p) || [...state.agents.values()].some((a) => (a.provider || 'claude') === p);
  function mainQuota() {
    const want = (state.config && state.config.ai && state.config.ai.provider) || 'claude';
    const q = QUOTA_AI.find((x) => x.p === want);
    const l = q && q.of();
    return l && l.ok ? { ...q, l } : { ...QUOTA_AI[0], l: state.limits };
  }
  function limitsHTML() {
    if (!state.config) return '';
    const shown = QUOTA_AI.filter((q) => q.of() && (q.p === 'claude' ? quotaUsed('claude') || !state.config.ai : quotaUsed(q.p)));
    return shown.map((q, i) => quotaBlockHTML(q, q.of(), i === 0)).join('');
  }
  function quotaBlockHTML(q, l, first) {
    const head = `<div class="cost-head"><span>${aiLogo(q.p, 'xs')} โควตา ${esc(q.name)}${l.plan ? ` (${esc(l.plan.charAt(0).toUpperCase() + l.plan.slice(1))})` : ''}</span>${first ? '<button type="button" class="linkbtn" id="limitsRefresh">รีเฟรช</button>' : ''}</div>`;
    if (!l.ok) return `<div class="quota">${head}<p class="cost-note">${esc(l.error || 'ยังอ่านโควตาไม่ได้')}</p></div>`;
    const rows = l.items.map((x) => {
      const left = 100 - x.pct;
      return `<div class="quota-row"><div class="q-top"><span>${esc(LIMIT_TEXT[x.kind] || x.kind)}</span><b style="color:${leftColor(left)}">เหลือ ${Math.round(left)}%</b></div><span class="bar"><i style="width:${Math.max(2, x.pct)}%;background:${leftColor(left)}"></i></span><small>ใช้ไป ${Math.round(x.pct)}% · ${resetText(x.resetsAt)}</small></div>`;
    }).join('');
    const extra = l.extra ? `<div class="cost-sub">เครดิตเสริม ใช้ไป ${Math.round(l.extra.pct)}%</div>` : '';
    return `<div class="quota">${head}${rows}${extra}${l.error ? `<p class="cost-note">${esc(l.error)}</p>` : ''}<p class="cost-note">อัปเดต ${ago(l.updatedAt)} · ${l.fromLog ? 'อ่านจากงานล่าสุดของ Codex' : q.src}</p></div>`;
  }
  function renderLimits() {
    const mq = state.config ? mainQuota() : { name: 'Claude', l: state.limits }, l = mq.l;
    Office.setLimits(l);
    const chip = $('#quotaChip');
    const first = l && l.ok && l.items[0];
    chip.hidden = !first;
    // the phone's battery is your Claude quota
    const batt = $('#phoneBatt');
    // the number sits on the battery, and its colour is the quota chip's (green, yellow under 40%, red under 20%)
    const bLeft = first ? Math.max(0, Math.min(100, 100 - first.pct)) : 100;
    batt.style.setProperty('--lv', first ? Math.max(0.06, bLeft / 100) : 1);
    batt.style.setProperty('--bc', first ? leftColor(bLeft) : 'rgba(255,255,255,.85)');
    for (const n of batt.querySelectorAll('b')) n.textContent = first ? Math.round(bLeft) : '';
    batt.title = first ? `แบต = โควตา ${mq.name} เหลือ ${Math.round(bLeft)}%` : `แบต = โควตา ${mq.name}`;
    if (first) {
      const left = 100 - first.pct;
      chip.innerHTML = `<i class="q-ring" style="--c:${leftColor(left)};--p:${Math.max(0, Math.min(100, left))}"></i><b>${Math.round(left)}%</b> <span class="sl">โควตาเหลือ</span>`;
      chip.title = `โควตา ${mq.name}\n` + l.items.map((x) => `${LIMIT_TEXT[x.kind] || x.kind}: เหลือ ${Math.round(100 - x.pct)}% (${resetText(x.resetsAt)})`).join('\n');
    }
  }
  $('#quotaChip').addEventListener('click', () => { showTab('feed'); setTimeout(() => $('#costBox').scrollIntoView({ behavior: 'smooth', block: 'start' }), 50); });

  function renderCost() {
    renderLimits();
    const u = usageSummary();
    Office.setUsage({ total: u.total, per: u.per.map((p) => ({ id: p.id, cost: p.cost, color: p.color })) });
    const box = $('#costBox');
    if (!box) return;
    const max = Math.max(0.0001, ...u.per.map((p) => p.cost));
    box.innerHTML = limitsHTML() + `<div class="cost-head"><span>มูลค่าที่ใช้วันนี้ (เทียบราคา API)</span><b>$${u.total.toFixed(2)}</b></div>
      <div class="cost-sub">${u.runs} รอบ · อ่าน ${fmtTok(u.tin + u.cache)} · เขียน ${fmtTok(u.tout)} tokens</div>
      ${u.per.map((p) => `<div class="cost-row">${av(p.id, 'av sm')}<span class="nm">${esc(agentName(p.id))}</span><span class="bar"><i style="width:${Math.max(3, (p.cost / max) * 100)}%;background:${esc(p.color)}"></i></span><span class="v">$${p.cost.toFixed(2)}</span></div>`).join('') || '<p class="empty">ยังไม่มีใครทำงานวันนี้</p>'}
      <p class="cost-note">ตัวเลขตามราคา API ที่ Claude Code รายงาน ถ้าใช้แพ็กเกจ Pro/Max เป็นมูลค่าเทียบเท่า ไม่ได้ถูกเรียกเก็บตามนี้</p>`;
    const rb = $('#limitsRefresh');
    if (rb) rb.addEventListener('click', () => { if (send({ t: 'limits-refresh' })) toast('กำลังอ่านโควตา…'); });
  }

  /* ================= replay: today, sped up, in the office ================= */

  const replay = { on: false, playing: false, t0: 0, t1: 0, t: 0, lastT: 0, last: 0, raf: 0, sig: {}, mSig: '', seeking: false };
  const strHash = (str) => { let h = 0; for (let i = 0; i < str.length; i++) h = (h * 31 + str.charCodeAt(i)) | 0; return Math.abs(h); };
  function startReplay() {
    followTask.close();
    const t0 = dayKey(Date.now());
    const marks = [...[...state.tasks.values()].map((t) => t.startedAt), ...[...state.meetings.values()].map((m) => m.createdAt), ...state.feed.map((x) => x.ts)].filter((ts) => ts && ts >= t0);
    if (!marks.length) { toast('วันนี้ยังไม่มีอะไรให้ย้อนดู'); return; }
    Object.assign(replay, { on: true, playing: true, t0: Math.min(...marks) - 60000, t1: Date.now(), sig: {}, mSig: '' });
    replay.t = replay.lastT = replay.t0;
    closeChat();
    $('#replayBar').hidden = false;
    document.body.classList.add('replaying');
    Office.setZoom(1);
    $('#rpCaption').textContent = 'เริ่มวัน';
    replay.last = performance.now();
    cancelAnimationFrame(replay.raf);
    replay.raf = requestAnimationFrame(stepReplay);
  }
  function stopReplay() {
    replay.on = false;
    cancelAnimationFrame(replay.raf);
    $('#replayBar').hidden = true;
    document.body.classList.remove('replaying');
    for (const a of state.agents.values()) Office.updateAgent(a);
    syncOffice();
  }
  function stepReplay(now) {
    if (!replay.on) return;
    const dt = Math.min(0.1, (now - replay.last) / 1000);
    replay.last = now;
    if (replay.playing && !replay.seeking) {
      replay.t += ((replay.t1 - replay.t0) / Number($('#rpSpeed').value)) * dt;
      if (replay.t >= replay.t1) { replay.t = replay.t1; replay.playing = false; $('#rpCaption').textContent = 'ถึงตอนนี้แล้ว'; }
    }
    applyReplay();
    replay.raf = requestAnimationFrame(stepReplay);
  }
  function meetingAt(T) {
    return [...state.meetings.values()].find((m) => m.createdAt <= T && (m.endedAt || Date.now()) > T && m.status !== 'cancelled') || null;
  }
  function applyReplay() {
    const T = replay.t;
    const tasks = [...state.tasks.values()];
    const m = meetingAt(T);
    for (const a of state.agents.values()) {
      const task = tasks.find((t) => t.agentId === a.id && t.startedAt && t.startedAt <= T && (t.endedAt || Date.now()) > T);
      const inMeet = !!(m && m.attendees.includes(a.id));
      const act = task ? (task.mode === 'update' ? 'read' : ['type', 'type', 'read', 'run', 'think'][strHash(task.id) % 5]) : '';
      const sig = `${task ? task.id : ''}|${inMeet}`;
      if (replay.sig[a.id] === sig) continue;
      replay.sig[a.id] = sig;
      Office.updateAgent({ ...a, status: task ? 'working' : 'idle', current: task ? task.id : null, activity: act, activityText: task ? task.text.split('\n')[0].slice(0, 60) : '', meeting: inMeet ? m.id : null, lastChange: null, queued: 0 });
    }
    let mm = null;
    if (m) {
      const turn = m.turns.find((x) => x.ts > T);
      const live = T >= m.createdAt + 7000;
      mm = { ...m, status: live ? 'live' : 'gathering', speaker: live ? (turn ? turn.agentId : m.moderator) : null };
    }
    const mSig = mm ? `${mm.id}${mm.status}${mm.speaker}` : '';
    if (mSig !== replay.mSig) { replay.mSig = mSig; Office.setMeeting(mm); }
    if (T > replay.lastT) {
      for (const f of state.feed) {
        if (f.ts <= replay.lastT || f.ts > T) continue;
        $('#rpCaption').textContent = f.text;
        if (f.kind === 'ticket-status' && f.status === 'done' && f.agentId) Office.celebrate(f.agentId, true, 'done');
      }
      for (const t of tasks) {
        const from = t.from !== 'user' && state.agents.has(t.from) ? t.from : null;
        if (!from) continue;
        if (t.createdAt > replay.lastT && t.createdAt <= T) Office.visit(from, t.agentId, 'delegate');
        if (t.endedAt > replay.lastT && t.endedAt <= T && t.status === 'done') Office.visit(t.agentId, from, 'report');
      }
    }
    replay.lastT = T;
    $('#rpClock').textContent = clock(T);
    if (!replay.seeking) $('#rpSeek').value = String(Math.round(((T - replay.t0) / Math.max(1, replay.t1 - replay.t0)) * 1000));
    $('#rpPlay').textContent = replay.playing ? '❚❚' : '▶';
  }
  $('#replayBtn').addEventListener('click', startReplay);
  $('#rpClose').addEventListener('click', stopReplay);
  $('#rpPlay').addEventListener('click', () => {
    if (!replay.playing && replay.t >= replay.t1) { replay.t = replay.lastT = replay.t0; replay.sig = {}; }
    replay.playing = !replay.playing;
  });
  $('#rpSeek').addEventListener('input', (e) => {
    replay.seeking = true;
    replay.t = replay.t0 + (Number(e.target.value) / 1000) * (replay.t1 - replay.t0);
  });
  $('#rpSeek').addEventListener('change', () => { replay.seeking = false; });
  document.addEventListener('keydown', (e) => { if (replay.on && e.key === 'Escape' && !document.querySelector('dialog[open]')) stopReplay(); });

  /* ================= full calendar (day / week / month) ================= */

  const DAY_MS = 86400000;
  const calv = { view: window.innerWidth < 700 ? 'day' : 'week', date: dayKey(Date.now()) };
  const addDays = (ts, n) => { const d = new Date(ts); d.setDate(d.getDate() + n); return d.getTime(); };
  const weekStart = (ts) => { const d = new Date(ts); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() - ((d.getDay() + 6) % 7)); return d.getTime(); };
  const HOUR_PX = 46;
  function openCalendarView() {
    calv.date = dayKey(Date.now());
    $('#calPop').hidden = true;
    $('#calDialog').showModal();
    renderCalView(true);
  }
  function calEvents() { return (state.calendar.events || []).filter((e) => e.busy !== 'cancelled'); }
  function renderCalView(scrollToNow) {
    $$('#calViews button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.v === calv.view)));
    const box = $('#calView');
    if (!state.calendar.configured) {
      $('#calTitle').textContent = 'ปฏิทิน';
      box.innerHTML = '<div class="empty">ยังไม่ได้เชื่อมปฏิทิน Outlook<br><br><button class="btn small primary" type="button" id="calSetup2">ไปที่ตั้งค่า</button></div>';
      $('#calSetup2').addEventListener('click', () => { $('#calDialog').close(); openSettings('cal'); });
      return;
    }
    if (calv.view === 'month') renderMonth(box); else renderTimeGrid(box, calv.view === 'week' ? 7 : 1, scrollToNow);
  }
  function layoutDay(evs) {
    // side-by-side columns for overlapping meetings
    const out = [];
    let group = [], groupEnd = 0;
    const flush = () => { const cols = Math.max(1, ...group.map((g) => g.col + 1)); group.forEach((g) => { g.cols = cols; out.push(g); }); group = []; };
    for (const e of evs.slice().sort((a, b) => a.start - b.start || b.end - a.end)) {
      if (group.length && e.start >= groupEnd) flush();
      const used = new Set(group.filter((g) => g.e.end > e.start).map((g) => g.col));
      let col = 0;
      while (used.has(col)) col++;
      group.push({ e, col });
      groupEnd = Math.max(groupEnd, e.end);
    }
    if (group.length) flush();
    return out;
  }
  function renderTimeGrid(box, n, scrollToNow) {
    const start = n === 7 ? weekStart(calv.date) : calv.date;
    const days = Array.from({ length: n }, (_, i) => addDays(start, i));
    const today = dayKey(Date.now());
    const fmt = (ts, o) => new Date(ts).toLocaleDateString('th-TH', o);
    $('#calTitle').textContent = n === 7 ? `${fmt(days[0], { day: 'numeric', month: 'short' })} – ${fmt(days[6], { day: 'numeric', month: 'short', year: 'numeric' })}` : fmt(days[0], { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
    const evs = calEvents();
    const allDay = days.map((d) => evs.filter((e) => e.allDay && e.start < addDays(d, 1) && e.end > d));
    const head = `<div class="tg-head" style="--n:${n}"><div class="tg-corner"></div>${days.map((d) => `<button type="button" class="tg-day ${d === today ? 'is-today' : ''}" data-day="${d}"><span>${fmt(d, { weekday: 'short' })}</span><b>${new Date(d).getDate()}</b></button>`).join('')}</div>`;
    const allRow = allDay.some((x) => x.length) ? `<div class="tg-all" style="--n:${n}"><div class="tg-corner">ทั้งวัน</div>${allDay.map((list) => `<div>${list.map((e) => `<button type="button" class="ev all" data-ev="${esc(e.id)}">${esc(e.title)}</button>`).join('')}</div>`).join('')}</div>` : '';
    const hours = Array.from({ length: 24 }, (_, h) => `<div class="tg-hour" style="top:${h * HOUR_PX}px"><span>${String(h).padStart(2, '0')}:00</span></div>`).join('');
    const cols = days.map((d) => {
      const end = addDays(d, 1);
      const blocks = layoutDay(evs.filter((e) => !e.allDay && e.start < end && e.end > d)).map(({ e, col, cols: k }) => {
        const top = ((Math.max(e.start, d) - d) / 3600000) * HOUR_PX;
        const h = Math.max(20, ((Math.min(e.end, end) - Math.max(e.start, d)) / 3600000) * HOUR_PX - 2);
        const now = e.start <= Date.now() && e.end > Date.now();
        const cls = ['ev', e.end <= Date.now() ? 'past' : '', now ? 'now' : '', e.busy === 'free' ? 'free' : e.busy === 'tentative' ? 'tent' : '', e.online ? 'online' : ''].join(' ');
        return `<button type="button" class="${cls}" data-ev="${esc(e.id)}" style="top:${top}px;height:${h}px;left:calc(${(col / k) * 100}% + 2px);width:calc(${100 / k}% - 4px)"><b>${esc(e.title)}</b>${h > 34 ? `<span>${hhmm(e.start)}–${hhmm(e.end)}${e.location ? ' · ' + esc(e.location) : ''}</span>` : ''}</button>`;
      }).join('');
      const nowLine = d === today ? `<div class="tg-now" style="top:${((Date.now() - d) / 3600000) * HOUR_PX}px"></div>` : '';
      return `<div class="tg-col ${d === today ? 'is-today' : ''}">${blocks}${nowLine}</div>`;
    }).join('');
    box.innerHTML = `${head}${allRow}<div class="tg-scroll"><div class="tg-body" style="--n:${n};height:${24 * HOUR_PX}px"><div class="tg-hours">${hours}</div>${cols}</div></div>`;
    bindCalEvents(box);
    $$('.tg-day', box).forEach((b) => b.addEventListener('click', () => { calv.date = Number(b.dataset.day); calv.view = 'day'; renderCalView(); }));
    const sc = $('.tg-scroll', box);
    if (scrollToNow || !calv.scrolled) {
      const h = days.includes(today) ? Math.max(0, new Date().getHours() - 1.5) : 7.5;
      sc.scrollTop = h * HOUR_PX;
      calv.scrolled = true;
    }
  }
  function renderMonth(box) {
    const first = new Date(calv.date); first.setDate(1); first.setHours(0, 0, 0, 0);
    const month = first.getMonth();
    const start = weekStart(first.getTime());
    const today = dayKey(Date.now());
    $('#calTitle').textContent = first.toLocaleDateString('th-TH', { month: 'long', year: 'numeric' });
    const evs = calEvents();
    const names = Array.from({ length: 7 }, (_, i) => new Date(addDays(start, i)).toLocaleDateString('th-TH', { weekday: 'short' }));
    let cells = '';
    for (let i = 0; i < 42; i++) {
      const d = addDays(start, i), end = addDays(d, 1);
      const list = evs.filter((e) => e.start < end && e.end > d).sort((a, b) => (b.allDay - a.allDay) || a.start - b.start);
      const more = list.length - 3;
      cells += `<div class="mo-cell ${new Date(d).getMonth() !== month ? 'other' : ''} ${d === today ? 'is-today' : ''}">
        <button type="button" class="mo-num" data-day="${d}">${new Date(d).getDate()}</button>
        ${list.slice(0, 3).map((e) => `<button type="button" class="mo-ev ${e.allDay ? 'all' : ''} ${e.end <= Date.now() ? 'past' : ''}" data-ev="${esc(e.id)}">${e.allDay ? '' : `<i>${hhmm(e.start)}</i>`}${esc(e.title)}</button>`).join('')}
        ${more > 0 ? `<button type="button" class="mo-more" data-day="${d}">+${more} อีก</button>` : ''}
      </div>`;
    }
    box.innerHTML = `<div class="mo"><div class="mo-names">${names.map((x) => `<span>${x}</span>`).join('')}</div><div class="mo-grid">${cells}</div></div>`;
    bindCalEvents(box);
    $$('[data-day]', box).forEach((b) => b.addEventListener('click', () => { calv.date = Number(b.dataset.day); calv.view = 'day'; renderCalView(); }));
  }
  function bindCalEvents(box) {
    $$('[data-ev]', box).forEach((b) => b.addEventListener('click', (ev) => { ev.stopPropagation(); showCalPop(b.dataset.ev, b); }));
  }
  function showCalPop(id, anchor) {
    const e = calEvents().find((x) => x.id === id);
    const pop = $('#calPop');
    if (!e) { pop.hidden = true; return; }
    const sameDay = dayKey(e.start) === dayKey(e.end - 1);
    const when = e.allDay ? `${dayLabel(e.start)} ทั้งวัน` : `${dayLabel(e.start)} ${hhmm(e.start)}–${sameDay ? hhmm(e.end) : dayLabel(e.end) + ' ' + hhmm(e.end)}`;
    const future = e.end > Date.now();
    pop.innerHTML = `<button type="button" class="close" aria-label="ปิด">✕</button>
      <h3>${esc(e.title)}</h3>
      <p>🕒 ${esc(when)}</p>
      ${e.location ? `<p>📍 ${esc(e.location)}</p>` : ''}
      ${e.online ? '<p>💻 ประชุมออนไลน์</p>' : ''}
      ${e.busy === 'free' ? '<p class="dlg-note">สถานะ: ว่าง</p>' : e.busy === 'tentative' ? '<p class="dlg-note">สถานะ: ยังไม่แน่นอน</p>' : e.busy === 'oof' ? '<p class="dlg-note">สถานะ: ไม่อยู่</p>' : ''}
      <div class="dlg-actions">${e.teams && future ? `<a class="btn small primary" href="${esc(e.teams)}" target="_blank" rel="noopener">เข้า Teams</a>` : ''}${future && !e.allDay ? '<button type="button" class="btn small" data-prep>ให้ทีมเตรียมตัว</button>' : ''}</div>`;
    pop.hidden = false;
    const r = anchor.getBoundingClientRect(), d = $('#calDialog').getBoundingClientRect();
    const w = Math.min(320, d.width - 24);
    let x = r.right - d.left + 8;
    if (x + w > d.width - 12) x = Math.max(12, r.left - d.left - w - 8);
    pop.style.left = x + 'px';
    pop.style.width = w + 'px';
    pop.style.top = Math.min(Math.max(12, r.top - d.top), d.height - 220) + 'px';
    $('.close', pop).addEventListener('click', () => { pop.hidden = true; });
    if ($('[data-prep]', pop)) $('[data-prep]', pop).addEventListener('click', () => { $('#calDialog').close(); prepMeeting(e); });
  }
  function calMove(dir) {
    $('#calPop').hidden = true;
    if (calv.view === 'month') { const d = new Date(calv.date); d.setDate(1); d.setMonth(d.getMonth() + dir); calv.date = d.getTime(); }
    else calv.date = addDays(calv.date, dir * (calv.view === 'week' ? 7 : 1));
    renderCalView();
  }
  $('#calFullBtn').addEventListener('click', openCalendarView);
  $('#calPrev').addEventListener('click', () => calMove(-1));
  $('#calNext').addEventListener('click', () => calMove(1));
  $('#calToday').addEventListener('click', () => { calv.date = dayKey(Date.now()); $('#calPop').hidden = true; renderCalView(true); });
  $('#calClose').addEventListener('click', () => $('#calDialog').close());
  $$('#calViews button').forEach((b) => b.addEventListener('click', () => { calv.view = b.dataset.v; $('#calPop').hidden = true; renderCalView(true); }));
  $('#calView').addEventListener('click', () => { $('#calPop').hidden = true; });
  $('#calDialog').addEventListener('keydown', (e) => {
    if (e.target.closest('input,textarea,select')) return;
    if (e.key === 'ArrowLeft') calMove(-1);
    if (e.key === 'ArrowRight') calMove(1);
  });

  /* ================= display quality (per browser) ================= */

  const QUALITY_NOTE = {
    smooth: '60 fps ตลอด ภาพคมเต็มความละเอียดจอ ตัวละครหายใจ แผงกระจกเบลอ ตอนนิ่งยังวาด 30 fps (กินเครื่องที่สุด)',
    balanced: '60 fps ตอนคุณเดินหรือเลื่อนกล้อง 30 fps ตอนพนักงานเดินเล่น ตอนนิ่ง 15 fps ความละเอียดสูงสุด 1.5 เท่า ไม่เบลอแผงกระจก',
    saver: '30 fps ตอนเคลื่อนไหว พนักงานเดินเล่น 20 fps ตอนนิ่ง 8 fps ความละเอียดเท่าจอปกติ ปิดเอฟเฟกต์ฟ้า พลุ และแสงเรือง',
  };
  const coarse = window.matchMedia && window.matchMedia('(pointer: coarse)').matches;
  const display = { quality: localStorage.getItem('ao.quality') || (coarse ? 'saver' : 'balanced'), weather: localStorage.getItem('ao.weather') || 'auto', showFps: localStorage.getItem('ao.showFps') === '1', sfx: localStorage.getItem('ao.sfx') !== '0', notify: localStorage.getItem('ao.notify') === '1' };
  function applyDisplay() {
    Office.setQuality(display.quality);
    // frosted glass re-blurs the office under it on every frame: only the "smooth" setting keeps it
    document.documentElement.classList.toggle('lite', display.quality !== 'smooth');
    Office.setWeather(display.weather);
    $('#fpsChip').hidden = !display.showFps;
  }
  sform.quality.addEventListener('change', () => { $('#qualityNote').textContent = QUALITY_NOTE[sform.quality.value]; });

  const followTask = window.mountFollowTask({
    state, Office, replay, trc, pulses, esc, ic, av, clock, agentName, actSay, nxVerb, nxText, ACT_TEXT, STATUS, waitsForYou,
    loadTrace, traceWhat, requestDir, deskFiles, deskHunk, openDiff, openReview, openTerm, openChat,
    closeChat, toggleSide, placePermits, renderPermits, toast,
  });
  Office.mount($('#office'), {
    onWorkHours: followTask.hoursChanged,
    quality: display.quality,
    onSelect: (id) => { state.selected = id; Office.select(id); },
    onTalk: (id) => openChat(id, 'office'),
    onDiff: (id) => openDiff({ agentId: id }),
    onObject: (kind) => {
      if (kind === 'inbox') openReview();
      else if (kind === 'ci') openCI();
      else if (kind === 'calendar') { if (!$('#calDialog').open) openCalendarView(); }
      else if (kind === 'guide') { if (!$('#guideDialog').open) openGuide(); }
      else if (kind === 'codemap') openCodemap();
      else if (kind === 'hometv') { showTab('team'); toggleSide(false); }
      else if (kind === 'laptop') toggleSide(false, 'laptop');
      else if (kind === 'shop') openShop();
      else if (kind === 'news') openNews();
      else if (kind === 'airules') openAiRules();
      else if (kind === 'arcade') openArcade();
      else if (kind === 'lift') openLift();
      else if (kind === 'pool') openPool();
      else if (kind === 'lights-on' || kind === 'lights-off') lightsToast();
      else if (kind === 'cost') { showTab('feed'); setTimeout(() => $('#costBox').scrollIntoView({ behavior: 'smooth', block: 'start' }), 50); }
    },
    onScene: (scene) => { state.zone = null; renderZones(); $('#zoomFit').textContent = scene === 'village' ? 'ทั้งหมู่บ้าน' : 'ทั้งออฟฟิศ'; },
    onFps: (fps, ms) => { if (display.showFps) $('#fpsChip').textContent = `${fps} fps  ${ms.toFixed(1)} ms`; },
  });
  // picked up or put down (G next to a table): the notebook's menu bar says where it is
  Office.onLaptop = (where) => { $('#lapWhere').textContent = where; toast(where === 'ถือติดตัว' ? 'หยิบโน้ตบุ๊กไปด้วยแล้ว' : `${where}แล้ว · กด E หรือคลิกเพื่อเปิด`); };
  Office.setOffice25(localStorage.getItem('ao.office25'));
  Office.setOffice3d(localStorage.getItem('ao.office3d'));
  Office.setCharacter25(localStorage.getItem('ao.character25'));
  applyDisplay();

  /* ================= sounds + desktop notifications ================= */

  // Soft synthesized chimes, nothing to download. Audio starts on the first click or key (browser autoplay rule).
  const sfx = { ctx: null, last: 0 };
  const SFX = {
    done: [[784, 0], [1047, 0.09], [1319, 0.18]],
    fail: [[440, 0], [330, 0.14]],
    ask: [[988, 0], [988, 0.16]],
    meet: [[659, 0], [523, 0.22]],
  };
  function chime(kind) {
    if (!display.sfx || replay.on || !sfx.ctx || sfx.ctx.state !== 'running') return;
    const now = performance.now();
    if (now - sfx.last < 400) return;
    sfx.last = now;
    const c = sfx.ctx, t0 = c.currentTime + 0.01;
    for (const [f, at] of SFX[kind]) {
      const o = c.createOscillator(), g = c.createGain();
      o.type = 'sine'; o.frequency.value = f;
      g.gain.setValueAtTime(0.0001, t0 + at);
      g.gain.exponentialRampToValueAtTime(0.07, t0 + at + 0.015);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + at + 0.5);
      o.connect(g).connect(c.destination);
      o.start(t0 + at); o.stop(t0 + at + 0.55);
    }
  }
  const wakeAudio = () => {
    if (!display.sfx && !snd.amb && !snd.music) return;
    try { sfx.ctx = sfx.ctx || new (window.AudioContext || window.webkitAudioContext)(); if (sfx.ctx.state === 'suspended') sfx.ctx.resume(); } catch { /* no audio */ }
  };
  window.addEventListener('pointerdown', wakeAudio, true);
  window.addEventListener('keydown', wakeAudio, true);

  /* ================= ambience and soft music: all synthesized, nothing to download ================= */
  // Ambience follows where you are: the office hums, keys click while someone types, the wind blows round the tower;
  // in the village the fountain grows louder as you walk up to it, birds sing by day, crickets at night, rain in a storm.
  // The music is a lyre over a slow Mediterranean chord loop (Dm C Bb A), played fresh every time, never the same twice.
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const lsNum = (k, d) => { try { const v = parseFloat(localStorage.getItem(k)); return Number.isFinite(v) ? clamp(v, 0, 1) : d; } catch { return d; } };
  const lsOn = (k) => { try { return localStorage.getItem(k) !== '0'; } catch { return true; } };
  const snd = { amb: lsOn('ao.amb'), ambVol: lsNum('ao.ambVol', 0.5), music: lsOn('ao.music'), musicVol: lsNum('ao.musicVol', 0.3), g: null, next: 0, step: 0, envAt: 0, clickAt: 0, birdAt: 0, cricketAt: 0 };
  const CHORDS = [
    { pad: [62, 65, 69], bass: 38, scale: [62, 64, 65, 67, 69, 70, 72, 74, 76, 77] },   // Dm
    { pad: [60, 64, 67], bass: 36, scale: [60, 62, 64, 65, 67, 69, 72, 74, 76] },       // C
    { pad: [58, 62, 65], bass: 34, scale: [62, 65, 67, 69, 70, 72, 74, 77] },           // Bb
    { pad: [57, 61, 64], bass: 33, scale: [61, 62, 64, 65, 67, 69, 73, 74, 76] },       // A (the C# gives it the island sound)
  ];
  const BEAT = 0.92, EIGHTH = BEAT / 2, CHORD_EIGHTHS = 16;
  const mtof = (m) => 440 * Math.pow(2, (m - 69) / 12);
  function soundGraph() {
    if (snd.g || !sfx.ctx) return snd.g;
    const c = sfx.ctx;
    const noise = (brown) => {
      const len = c.sampleRate * 3, b = c.createBuffer(1, len, c.sampleRate), d = b.getChannelData(0);
      let last = 0;
      for (let i = 0; i < len; i++) { const w = Math.random() * 2 - 1; if (brown) { last = (last + 0.02 * w) / 1.02; d[i] = last * 3.5; } else d[i] = w; }
      return b;
    };
    const white = noise(false), brown = noise(true);
    const ambBus = c.createGain(), musicBus = c.createGain();
    ambBus.gain.value = 0; musicBus.gain.value = 0;
    ambBus.connect(c.destination); musicBus.connect(c.destination);
    // a soft hall for the music and the birds
    const verb = c.createConvolver();
    const ir = c.createBuffer(2, c.sampleRate * 2.8, c.sampleRate);
    for (let ch = 0; ch < 2; ch++) { const d = ir.getChannelData(ch); for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / d.length, 3.2); }
    verb.buffer = ir;
    const musicVerb = c.createGain(); musicVerb.gain.value = 0.55; verb.connect(musicVerb).connect(musicBus);
    const verbIn = c.createGain(); verbIn.connect(verb);
    // looping noise beds, each through its own filter and level
    const bed = (buf, type, freq, q) => {
      const s = c.createBufferSource(); s.buffer = buf; s.loop = true;
      const f = c.createBiquadFilter(); f.type = type; f.frequency.value = freq; f.Q.value = q;
      const g = c.createGain(); g.gain.value = 0;
      s.connect(f).connect(g).connect(ambBus); s.start();
      return { f, g };
    };
    snd.g = {
      ambBus, musicBus, verbIn, white,
      room: bed(brown, 'lowpass', 260, 0.5),
      wind: bed(brown, 'bandpass', 420, 0.7),
      water: bed(white, 'bandpass', 1300, 0.55),
      rain: bed(white, 'highpass', 2600, 0.4),
    };
    snd.next = c.currentTime + 0.3;
    return snd.g;
  }
  const ramp = (param, v, t = 0.6) => { const c = sfx.ctx; param.cancelScheduledValues(c.currentTime); param.setTargetAtTime(v, c.currentTime, t / 3); };
  // one plucked string: a triangle and its octave, a quick fall like a lyre
  function pluck(t, midi, vel) {
    const c = sfx.ctx, g = snd.g, f = mtof(midi);
    const o1 = c.createOscillator(), o2 = c.createOscillator(), lp = c.createBiquadFilter(), env = c.createGain(), send = c.createGain();
    o1.type = 'triangle'; o1.frequency.value = f; o2.type = 'sine'; o2.frequency.value = f * 2;
    lp.type = 'lowpass'; lp.frequency.setValueAtTime(3200, t); lp.frequency.exponentialRampToValueAtTime(900, t + 0.6);
    env.gain.setValueAtTime(0.0001, t); env.gain.exponentialRampToValueAtTime(0.09 * vel, t + 0.006); env.gain.exponentialRampToValueAtTime(0.0001, t + 1.8);
    const o2g = c.createGain(); o2g.gain.value = 0.25;
    o1.connect(lp); o2.connect(o2g).connect(lp); lp.connect(env); env.connect(g.musicBus); env.connect(send); send.gain.value = 0.6; send.connect(g.verbIn);
    o1.start(t); o2.start(t); o1.stop(t + 1.9); o2.stop(t + 1.9);
  }
  // a chord held under the lyre, fading in and out
  function pad(t, notes, dur) {
    const c = sfx.ctx, g = snd.g;
    const lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 850; lp.Q.value = 0.3;
    const env = c.createGain();
    env.gain.setValueAtTime(0.0001, t); env.gain.exponentialRampToValueAtTime(0.022, t + 2.2); env.gain.setValueAtTime(0.022, t + dur - 1.2); env.gain.exponentialRampToValueAtTime(0.0001, t + dur + 1.6);
    lp.connect(env); env.connect(g.musicBus); const send = c.createGain(); send.gain.value = 0.8; env.connect(send).connect(g.verbIn);
    for (const m of notes) for (const det of [-5, 5]) { const o = c.createOscillator(); o.type = 'sine'; o.frequency.value = mtof(m); o.detune.value = det; o.connect(lp); o.start(t); o.stop(t + dur + 1.8); }
  }
  function bass(t, midi) {
    const c = sfx.ctx, o = c.createOscillator(), env = c.createGain();
    o.type = 'sine'; o.frequency.value = mtof(midi);
    env.gain.setValueAtTime(0.0001, t); env.gain.exponentialRampToValueAtTime(0.07, t + 0.06); env.gain.exponentialRampToValueAtTime(0.0001, t + 4);
    o.connect(env).connect(snd.g.musicBus); o.start(t); o.stop(t + 4.1);
  }
  // the next eighth note: a new chord every two bars, the lyre picks notes from it, now and then a little phrase
  function musicStep(t) {
    const ch = CHORDS[Math.floor(snd.step / CHORD_EIGHTHS) % CHORDS.length], pos = snd.step % CHORD_EIGHTHS;
    const night = Office.day && Office.day.dark > 0.5;
    if (pos === 0) { pad(t, ch.pad, CHORD_EIGHTHS * EIGHTH); bass(t, ch.bass); }
    if (snd.phrase && snd.phrase.length) { pluck(t, snd.phrase.shift(), 0.8); }
    else if (pos % 8 === 4 && Math.random() < 0.3) {
      const start = Math.floor(Math.random() * (ch.scale.length - 3)), dirn = Math.random() < 0.5 ? 1 : -1;
      snd.phrase = [0, 1, 2, 3].map((k) => ch.scale[clamp(start + k * dirn + (dirn < 0 ? 3 : 0), 0, ch.scale.length - 1)]);
      pluck(t, snd.phrase.shift(), 0.8);
    } else if (Math.random() < (night ? 0.28 : 0.45) || pos === 0) {
      const tones = [...ch.pad.map((m) => m + 12), ...ch.pad];
      pluck(t + (Math.random() - 0.5) * 0.02, tones[Math.floor(Math.random() * tones.length)], 0.55 + Math.random() * 0.4);
    }
    snd.step++;
  }
  function click(t) {
    const c = sfx.ctx, s = c.createBufferSource(), f = c.createBiquadFilter(), env = c.createGain();
    s.buffer = snd.g.white; f.type = 'bandpass'; f.frequency.value = 2400 + Math.random() * 1600; f.Q.value = 1.6;
    env.gain.setValueAtTime(0.0001, t); env.gain.exponentialRampToValueAtTime(0.05 * (0.5 + Math.random() * 0.5), t + 0.003); env.gain.exponentialRampToValueAtTime(0.0001, t + 0.035);
    s.connect(f).connect(env).connect(snd.g.ambBus); s.start(t, Math.random() * 2, 0.05);
  }
  function chirp(t) {
    const c = sfx.ctx, n = 2 + Math.floor(Math.random() * 4), base = 2600 + Math.random() * 1600;
    for (let k = 0; k < n; k++) {
      const o = c.createOscillator(), env = c.createGain(), tt = t + k * (0.09 + Math.random() * 0.06);
      o.type = 'sine'; o.frequency.setValueAtTime(base, tt); o.frequency.exponentialRampToValueAtTime(base * (1.15 + Math.random() * 0.25), tt + 0.06);
      env.gain.setValueAtTime(0.0001, tt); env.gain.exponentialRampToValueAtTime(0.018, tt + 0.01); env.gain.exponentialRampToValueAtTime(0.0001, tt + 0.08);
      o.connect(env); env.connect(snd.g.ambBus); env.connect(snd.g.verbIn);
      o.start(tt); o.stop(tt + 0.1);
    }
  }
  function cricket(t) {
    const c = sfx.ctx, o = c.createOscillator(), am = c.createOscillator(), amg = c.createGain(), env = c.createGain();
    o.type = 'sine'; o.frequency.value = 4300 + Math.random() * 300;
    am.frequency.value = 28; amg.gain.value = 0.5;
    env.gain.setValueAtTime(0.0001, t); env.gain.exponentialRampToValueAtTime(0.007, t + 0.03); env.gain.setValueAtTime(0.007, t + 0.22); env.gain.exponentialRampToValueAtTime(0.0001, t + 0.3);
    const trem = c.createGain(); trem.gain.value = 0.5; am.connect(amg).connect(trem.gain);
    o.connect(trem).connect(env).connect(snd.g.ambBus);
    o.start(t); am.start(t); o.stop(t + 0.32); am.stop(t + 0.32);
  }
  // where you are, what time it is, what the weather does: levels for the beds, the odd chirp and click
  function soundTick() {
    const c = sfx.ctx;
    if (!c || c.state !== 'running' || (!snd.amb && !snd.music)) { if (snd.g) { ramp(snd.g.ambBus.gain, 0); ramp(snd.g.musicBus.gain, 0); } return; }
    const g = soundGraph();
    if (!g) return;
    const here = !document.hidden && !replay.on && !call.on; // on a call the phone keeps opening the mic, which cuts other audio in and out
    const talking = speaking();
    const now = c.currentTime;
    if (now > snd.envAt) {
      snd.envAt = now + 0.4;
      ramp(g.ambBus.gain, here && snd.amb ? snd.ambVol * 1.5 * (talking ? 0.5 : 1) : 0);
      ramp(g.musicBus.gain, here && snd.music && !(mp.m.on && mp.m.playing) ? snd.musicVol * 1.5 * (talking ? 0.3 : 1) : 0, 1.2);
      const village = Office.scene === 'village', dark = (Office.day && Office.day.dark) || 0;
      const wx = Office.weatherMode && Office.weatherMode !== 'auto' ? Office.weatherMode : (Office.day && Office.day.wx) || 'clear';
      let fountain = 0;
      if (village && Office.player && Office.world) {
        const f = Office.world.objects.find((o) => o.type === 'vfountain');
        if (f) fountain = clamp(1 - Math.hypot(f.x + 1 - Office.player.x, f.y + 1 - Office.player.y) / 11, 0.06, 1);
      }
      ramp(g.room.g.gain, village ? 0 : 0.06);
      ramp(g.wind.g.gain, (village ? 0.05 : 0.025) + (wx === 'storm' ? 0.1 : wx === 'mist' ? 0.03 : 0), 2);
      g.wind.f.frequency.setTargetAtTime(320 + Math.sin(now * 0.13) * 140 + Math.sin(now * 0.31) * 60, now, 1);
      ramp(g.water.g.gain, village ? 0.09 * fountain : 0, 1);
      ramp(g.rain.g.gain, wx === 'storm' ? 0.045 : 0, 2);
      snd.village = village; snd.dark = dark; snd.wx = wx;
      snd.typing = village ? 0 : [...state.agents.values()].filter((a) => a.status === 'working' && a.activity === 'type').length;
    }
    if (!here) return;
    if (snd.amb) {
      if (snd.typing && now > snd.clickAt) { click(now + 0.02); snd.clickAt = now + (0.09 + Math.random() * 0.22) / Math.min(3, snd.typing); if (Math.random() < 0.06) snd.clickAt += 0.8; }
      if (snd.village && snd.dark < 0.35 && snd.wx !== 'storm' && now > snd.birdAt) { chirp(now + 0.05); snd.birdAt = now + 2.5 + Math.random() * 6; }
      if (snd.village && snd.dark > 0.5 && now > snd.cricketAt) { cricket(now + 0.05); snd.cricketAt = now + 0.7 + Math.random() * 1.1; }
    }
    if (snd.music) {
      if (snd.next < now) snd.next = now + 0.1;
      while (snd.next < now + 0.5) { musicStep(snd.next); snd.next += EIGHTH; }
    } else snd.next = 0;
  }
  setInterval(soundTick, 120);
  // settings and the speaker button share these
  function setSound(patch) {
    Object.assign(snd, patch);
    try {
      localStorage.setItem('ao.amb', snd.amb ? '1' : '0'); localStorage.setItem('ao.ambVol', String(snd.ambVol));
      localStorage.setItem('ao.music', snd.music ? '1' : '0'); localStorage.setItem('ao.musicVol', String(snd.musicVol));
    } catch { /* ignore */ }
    if (snd.amb || snd.music) wakeAudio();
    snd.envAt = 0;
    syncSoundUI();
  }
  function syncSoundUI() {
    for (const root of [sform, $('#soundPop')]) {
      if (!root) continue;
      const q = (n) => root.querySelector(`[name="${n}"]`);
      if (q('musicOn')) q('musicOn').checked = snd.music;
      if (q('ambOn')) q('ambOn').checked = snd.amb;
      if (q('musicVol')) q('musicVol').value = Math.round(snd.musicVol * 100);
      if (q('ambVol')) q('ambVol').value = Math.round(snd.ambVol * 100);
    }
    const quiet = (!snd.music || snd.musicVol === 0) && (!snd.amb || snd.ambVol === 0);
    $('#soundBtn').classList.toggle('muted', quiet);
    $('#soundBtn').title = quiet ? 'เสียงเพลงและบรรยากาศ (ปิดอยู่)' : 'เสียงเพลงและบรรยากาศ';
  }
  for (const root of [sform, $('#soundPop')]) {
    root.querySelector('[name="musicOn"]').addEventListener('change', (e) => setSound({ music: e.target.checked }));
    root.querySelector('[name="ambOn"]').addEventListener('change', (e) => setSound({ amb: e.target.checked }));
    root.querySelector('[name="musicVol"]').addEventListener('input', (e) => setSound({ musicVol: Number(e.target.value) / 100, music: true }));
    root.querySelector('[name="ambVol"]').addEventListener('input', (e) => setSound({ ambVol: Number(e.target.value) / 100, amb: true }));
  }
  $('#soundBtn').addEventListener('click', (e) => {
    e.stopPropagation();
    const pop = $('#soundPop');
    pop.hidden = !pop.hidden;
    if (pop.hidden) return;
    const r = $('#soundBtn').getBoundingClientRect();
    pop.style.top = `${r.bottom + 8}px`;
    pop.style.right = `${Math.max(8, window.innerWidth - r.right)}px`;
    wakeAudio();
  });
  document.addEventListener('pointerdown', (e) => { const pop = $('#soundPop'); if (!pop.hidden && !e.target.closest('#soundPop, #soundBtn')) pop.hidden = true; });
  syncSoundUI();

  // only while the window is in the background
  function notifyDesk(title, body, tag) {
    if (!display.notify || !document.hidden || replay.on || !window.Notification || Notification.permission !== 'granted') return;
    try { const n = new Notification(title, { body, tag, icon: 'icon.png' }); n.onclick = () => { window.focus(); n.close(); }; } catch { /* ignore */ }
  }
  sform.notify.addEventListener('change', () => {
    if (!sform.notify.checked || !window.Notification || Notification.permission === 'granted') return;
    Notification.requestPermission().then((p) => { if (p !== 'granted') { sform.notify.checked = false; toast('เบราว์เซอร์ไม่อนุญาตการแจ้งเตือน เปิดได้ที่ไอคอนแม่กุญแจหน้า URL', 'error'); } }).catch(() => {});
  });

  /* ================= push notifications on the phone ================= */

  // Web Push needs https (tailscale serve) or localhost, and on iPhone an installed app (Add to Home Screen)
  const pushOk = () => window.isSecureContext && 'serviceWorker' in navigator && 'PushManager' in window && !!window.Notification;
  const pushSub = () => (pushOk() ? navigator.serviceWorker.ready.then((r) => r.pushManager.getSubscription()).catch(() => null) : Promise.resolve(null));
  const b64bytes = (s) => { const b = atob(s.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (s.length % 4)) % 4)); return Uint8Array.from(b, (c) => c.charCodeAt(0)); };
  function deviceName() {
    const ua = navigator.userAgent;
    const os = /iPhone|iPad/.test(ua) ? 'iPhone' : /Android/.test(ua) ? 'Android' : /Windows/.test(ua) ? 'Windows' : /Mac/.test(ua) ? 'Mac' : 'เครื่อง';
    const br = /Edg\//.test(ua) ? 'Edge' : /Chrome\//.test(ua) ? 'Chrome' : /Firefox\//.test(ua) ? 'Firefox' : /Safari\//.test(ua) ? 'Safari' : '';
    return `${os}${br ? ' · ' + br : ''}`;
  }
  async function renderPush() {
    const note = $('#pushNote'), on = $('#pushOn');
    const p = state.push || { subs: [] };
    $('#pushSubs').innerHTML = p.subs.map((s) => `<li><span>${esc(s.name)}</span><small>${s.error ? `ส่งไม่สำเร็จ: ${esc(s.error)}` : s.lastOk ? `ส่งล่าสุด ${new Date(s.lastOk).toLocaleString('th-TH', { dateStyle: 'short', timeStyle: 'short' })}` : 'ยังไม่เคยส่ง'}</small><button type="button" class="btn small ghost" data-unsub="${esc(s.id)}">เอาออก</button></li>`).join('');
    $$('[data-unsub]', $('#pushSubs')).forEach((b) => b.addEventListener('click', () => send({ t: 'push-unsub', id: b.dataset.unsub })));
    $('#pushTest').hidden = !p.subs.length;
    if (!pushOk()) {
      on.checked = false; on.disabled = true;
      note.textContent = !window.isSecureContext
        ? 'เครื่องนี้เปิดผ่าน http จึงใช้ push ไม่ได้ บนมือถือให้เปิดผ่านลิงก์ https ของ Tailscale (ตั้งค่า → มือถือ → Tailscale บนคอม) แล้วเปิดสวิตช์นี้บนมือถือ'
        : /iPhone|iPad/.test(navigator.userAgent) ? 'บน iPhone ต้องติดตั้งเป็นแอปก่อน (แชร์ → เพิ่มไปยังหน้าจอโฮม) แล้วเปิดจากไอคอน' : 'เบราว์เซอร์นี้ไม่รองรับ push';
      return;
    }
    on.disabled = false;
    const sub = await pushSub();
    // the office knows each phone by the first 12 hex of sha256(endpoint)
    const id = sub ? [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(sub.endpoint)))].map((b) => b.toString(16).padStart(2, '0')).join('').slice(0, 12) : '';
    on.checked = !!id && p.subs.some((s) => s.id === id);
    note.textContent = Notification.permission === 'denied' ? 'เบราว์เซอร์บล็อกการแจ้งเตือนของเว็บนี้ไว้ เปิดได้ที่ไอคอนแม่กุญแจหน้า URL' : sub ? 'เครื่องนี้รับแจ้งเตือนอยู่' : 'เปิดสวิตช์บนมือถือที่อยากให้แจ้งเตือน';
  }
  $('#pushOn').addEventListener('change', async (e) => {
    const want = e.target.checked;
    try {
      const reg = await navigator.serviceWorker.ready;
      let sub = await reg.pushManager.getSubscription();
      if (!want) {
        if (sub) { send({ t: 'push-unsub', endpoint: sub.endpoint }); await sub.unsubscribe(); }
        toast('ปิดแจ้งเตือนบนเครื่องนี้แล้ว');
      } else {
        if ((await Notification.requestPermission()) !== 'granted') throw new Error('ไม่ได้รับอนุญาตให้แจ้งเตือน');
        // the office made a new key (data/ deleted): the old subscription can't be used
        if (sub && state.push && btoa(String.fromCharCode(...new Uint8Array(sub.options.applicationServerKey || []))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '') !== state.push.key) { await sub.unsubscribe(); sub = null; }
        sub = sub || await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64bytes(state.push.key) });
        send({ t: 'push-sub', sub: sub.toJSON(), name: deviceName() });
      }
    } catch (err) {
      e.target.checked = !want;
      toast(`เปิดแจ้งเตือนไม่สำเร็จ: ${err.message || err}`, 'error');
    }
    renderPush();
  });
  $('#pushTest').addEventListener('click', () => send({ t: 'push-test' }));

  // tell the office someone is using it, so it doesn't push what they already see
  let hereAt = 0;
  const imHere = () => { if (document.hidden || Date.now() - hereAt < 20000) return; hereAt = Date.now(); if (state.ws && state.ws.readyState === 1) state.ws.send('{"t":"here"}'); };
  for (const ev of ['pointerdown', 'keydown', 'wheel']) window.addEventListener(ev, imHere, { passive: true, capture: true });
  document.addEventListener('visibilitychange', () => { hereAt = 0; imHere(); });

  // tapped a notification: open what it is about
  function openFromPush(d) {
    if (!d || !state.config) return;
    if (d.kind === 'review') openReview(d.ticketId || undefined);
    else if (d.kind === 'ci') openCI();
    else if ((d.kind === 'chat' || d.kind === 'ask' || d.kind === 'permit') && d.agentId && state.agents.has(d.agentId)) openChat(d.agentId);
    else if (d.kind === 'ticket' && d.ticketId) { state.ticketView = d.ticketId; showTab('tickets'); }
  }
  if ('serviceWorker' in navigator) navigator.serviceWorker.addEventListener('message', (e) => { if (e.data && e.data.t === 'open') openFromPush(e.data); });
  const bootPush = (() => {
    const q = new URLSearchParams(location.search);
    if (!q.has('n')) return null;
    history.replaceState(null, '', location.pathname);
    return { kind: q.get('n'), agentId: q.get('agent'), ticketId: q.get('ticket') };
  })();

  /* ================= Log work: what the agents logged after each piece of work, and the text for /log-work ================= */

  const WL_SIDE = '';   // your side task's link: set once in Log work (ao.worklogSide)
  // view: 'cal' (a month, the default) | 'week' | 'day'; week / month: offsets from now; day: 'YYYY-MM-DD' in day view
  const wl = { view: 'cal', week: 0, month: 0, day: null, entries: [], editing: null, from: 0, to: 0 };
  const wlNow = () => new Date(Date.now() - 6 * 3600000);   // work until 6 am belongs to the day before (same as the server)
  const wlMonday = (off) => { const d = wlNow(); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() - ((d.getDay() + 6) % 7) + off * 7); return d; };
  const wlDate = (day) => { const [y, m, d] = day.split('-'); return `${d}/${m}/${String(Number(y) + 543).slice(-2)}`; };   // 23/10/69 (พ.ศ.) like the skill reads
  const wlDayKey = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const wlHM = (ts) => new Date(ts).toLocaleTimeString('th-TH', { hour: '2-digit', minute: '2-digit' });
  const wlDur = (m) => (m >= 60 ? `${Math.floor(m / 60)} ชม.${m % 60 ? ` ${m % 60} นาที` : ''}` : `${m} นาที`);
  const wlTaskId = (link) => { const m = /task_id=(\d+)/.exec(link || ''); return m ? m[1] : ''; };
  const wlAgentColor = (id) => { const a = state.agents.get(id); return a && a.look ? a.look.shirt : 'var(--sun)'; };
  // the month on show and the 6-week grid around it (Monday first)
  const wlMonthStart = (off) => { const d = wlNow(); d.setHours(0, 0, 0, 0); d.setDate(1); d.setMonth(d.getMonth() + off); return d; };
  const wlMonthKey = () => wlDayKey(wlMonthStart(wl.month)).slice(0, 7);
  const wlGridStart = () => { const d = wlMonthStart(wl.month); d.setDate(d.getDate() - ((d.getDay() + 6) % 7)); return d; };
  const wlWeekOf = (day) => { const d = new Date(day + 'T00:00'); d.setDate(d.getDate() - ((d.getDay() + 6) % 7)); return Math.round((d - wlMonday(0)) / (7 * DAY_MS)); };
  const wlInView = () => (wl.view === 'day' && wl.day ? wl.entries.filter((e) => e.day === wl.day) : wl.view === 'cal' ? wl.entries.filter((e) => e.day.startsWith(wlMonthKey())) : wl.entries);
  const wlShown = () => wlInView().filter((e) => !e.hidden);
  const wlDayName = (day, opt = { weekday: 'long', day: 'numeric', month: 'long' }) => new Date(day + 'T00:00').toLocaleDateString('th-TH', opt);
  // a day of the shown week to open in day view: today, else the last day with work, else Monday
  function wlPickDay() {
    const mon = wlMonday(wl.week), keys = Array.from({ length: 7 }, (_, i) => wlDayKey(new Date(mon.getTime() + i * DAY_MS)));
    const today = wlDayKey(wlNow());
    if (keys.includes(today)) return today;
    return [...keys].reverse().find((k) => wl.entries.some((e) => e.day === k && !e.hidden)) || keys[0];
  }
  async function wlMarkLogged(its, what) {
    const todo = its.filter((e) => !e.hidden && !e.logged);
    if (!todo.length) { toast('ลงครบแล้ว'); return; }
    if (await ask({ title: `ลงแล้ว${what} ${todo.length} รายการ?`, text: 'งานเหล่านี้จะไปอยู่ในข้อความด้านขวา คัดลอกไปวางใน /log-work ต่อได้', ok: 'ลงแล้ว' })) for (const e of todo) wlEdit(e.id, { logged: true });
  }

  // the titles in Thai, English or both (English from the server's translation, made when first needed)
  let wlLang = 'both';
  try { wlLang = localStorage.getItem('ao.worklogLang') || 'both'; } catch { /* ignore */ }
  const wlEn = (e) => (e.en && e.en.from === e.title ? e.en.text : '');
  const wlEnNotes = (e) => (e.en && e.en.notes && e.en.notesFrom === e.notes.join('\n') ? e.en.notes : null);
  const wlNeedsTr = (e) => !wlEn(e) || (e.notes.length > 0 && !wlEnNotes(e));
  const wlTrBusy = new Set();
  const wlTr = { t0: 0, took: 0, tick: 0 };   // when this round of translating started, how long the last one took
  const wlShowEn = () => wlLang !== 'th';
  const wlClock = (s) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
  // one switch for the cards and the text to send: EN or ไทย + EN asks AI for what is on show and not translated yet
  function renderWlTr() {
    const its = wlInView().filter((e) => !e.hidden), need = its.filter(wlNeedsTr), busy = its.filter((e) => wlTrBusy.has(e.id));
    const box = $('#wlTr'), st = $('#wlTrSt');
    $$('#wlLang [data-lang]').forEach((b) => b.setAttribute('aria-selected', String(b.dataset.lang === wlLang)));
    box.className = 'wl-tr' + (busy.length ? ' busy' : need.length && wlShowEn() ? ' go' : ' done');
    $('#wlTrIco').innerHTML = ic('globe');
    if (busy.length) st.innerHTML = `AI กำลังแปล… <b class="wl-tr-time">${wlClock(Math.floor((Date.now() - wlTr.t0) / 1000))}</b> · เหลือ ${busy.length} รายการ`;
    else if (need.length && wlShowEn()) st.innerHTML = `ยังไม่ได้แปล ${need.length} รายการ (ใช้ภาษาไทยไปก่อน) <button type="button" class="wl-tr-go" id="wlTrGo">แปลด้วย AI</button>`;
    else if (!wlShowEn()) st.textContent = need.length ? `เลือก EN หรือ ไทย + EN ให้ AI แปล ${need.length} รายการ` : 'เลือก EN หรือ ไทย + EN เพื่อดูภาษาอังกฤษ';
    else st.textContent = its.length ? `แปลโดย AI ครบแล้ว${wlTr.took ? ` · ใช้เวลา ${wlClock(wlTr.took)}` : ''}` : '';
  }
  function wlTranslate(only) {
    const need = (only || wlInView()).filter((e) => !e.hidden && wlNeedsTr(e) && !wlTrBusy.has(e.id));
    if (!need.length || !send({ t: 'worklog-translate', ids: need.map((e) => e.id) })) return;
    if (!wlTrBusy.size) { wlTr.t0 = Date.now(); wlTr.took = 0; }
    need.forEach((e) => wlTrBusy.add(e.id));
    clearInterval(wlTr.tick);
    wlTr.tick = setInterval(() => { if ($('#worklogDialog').open) renderWlTr(); }, 1000);   // the clock counts up until it is done
    renderWlTr(); renderWlDays();
  }
  function wlTrStop() {
    if (wlTrBusy.size || !wlTr.tick) return;
    clearInterval(wlTr.tick); wlTr.tick = 0;
    wlTr.took = Math.max(1, Math.round((Date.now() - wlTr.t0) / 1000));
  }
  $('#wlTr').addEventListener('click', (ev) => {
    const b = ev.target.closest('[data-lang]');
    if (ev.target.closest('#wlTrGo')) { wlTranslate(); return; }
    if (!b) return;
    wlLang = b.dataset.lang;
    try { localStorage.setItem('ao.worklogLang', wlLang); } catch { /* ignore */ }
    if (wlShowEn()) wlTranslate();
    renderWlTr(); renderWlExport(); if (!wl.editing) renderWlDays();
  });
  function onWorklogTrDone(msg) {
    (msg.ids || []).forEach((id) => wlTrBusy.delete(id));
    wlTrStop();
    if ($('#worklogDialog').open) { renderWlTr(); renderWlExport(); if (!wl.editing) renderWlDays(); }
  }
  const wlTitle = (e) => (wlLang === 'th' ? e.title : wlLang === 'en' ? wlEn(e) || e.title : wlEn(e) && wlEn(e) !== e.title ? `${e.title} / ${wlEn(e)}` : e.title);
  // the format the log-work skill reads: งานหลัก, a date per day, "- what" + link, No Task, then งานรอง;
  // only what you marked ✓ ลงแล้ว goes in: done work, picked to take on to /log-work
  const wlTodo = () => wlShown().filter((e) => e.logged);
  function wlText() {
    const out = ['งานหลัก'];
    for (const day of [...new Set(wlTodo().map((e) => e.day))].sort()) {
      const its = wlTodo().filter((e) => e.day === day);
      if (out.length > 1) out.push('');
      out.push(wlDate(day));
      // the details under each title, in the language picked (same as the titles)
      const notes = (e) => {
        const en = wlEnNotes(e) || [];
        return (e.notes || []).map((n, i) => `  • ${wlLang === 'th' ? n : wlLang === 'en' ? en[i] || n : en[i] && en[i] !== n ? `${n} / ${en[i]}` : n}`);
      };
      const line = (e) => [`- ${wlTitle(e)}`, ...notes(e)];
      for (const e of its.filter((x) => x.link)) out.push(...line(e), `  ${e.link}`);
      const none = its.filter((x) => !x.link);
      if (none.length) out.push('No Task', ...none.flatMap(line));
    }
    const side = $('#wlSide').value.trim();
    if (side) out.push('', 'งานรอง', side);
    return out.join('\n');
  }
  function renderWlExport() {
    const shown = wlShown();
    const todo = shown.filter((e) => e.logged).length;
    $('#wlText').value = todo ? wlText() : '';
    $('#wlText').placeholder = shown.length ? 'กด ✓ ลงแล้ว ที่การ์ดงาน งานนั้นจะมาอยู่ตรงนี้' : wl.day ? 'วันนี้ยังไม่มีงาน' : wl.view === 'cal' ? 'ยังไม่มีงานในเดือนนี้' : 'ยังไม่มีงานในสัปดาห์นี้';
    $('#wlExpCount').textContent = shown.length ? `ลงแล้ว ${todo}/${shown.length} รายการ` : '';
    $('#wlCopy').textContent = wl.day ? `คัดลอกข้อความ ${wlDate(wl.day)}` : wl.view === 'cal' ? 'คัดลอกข้อความทั้งเดือน' : 'คัดลอกข้อความทั้งสัปดาห์';
    $('#wlMarkAll').textContent = wl.day ? `ลงแล้วทั้งวัน (${wlDayName(wl.day, { weekday: 'short', day: 'numeric', month: 'short' })})` : wl.view === 'cal' ? 'ลงแล้วทั้งเดือน' : 'ลงแล้วทั้งสัปดาห์';
    $('#wlCopy').disabled = !todo;
    $('#wlMarkAll').disabled = todo === shown.length;
  }
  function renderWlStats() {
    const shown = wlShown();
    const mins = shown.reduce((n, e) => n + (e.minutes || 0), 0);
    const files = new Set(shown.flatMap((e) => e.files.map((f) => `${e.projectId}:${f}`))).size;
    const days = new Set(shown.map((e) => e.day)).size;
    const daySub = wl.day ? wlDayName(wl.day, { weekday: 'long', day: 'numeric', month: 'short' }) : `${days} วันทำงาน${wl.view === 'cal' ? 'ในเดือนนี้' : ''}`;
    const logged = shown.filter((e) => e.logged).length;
    const pct = shown.length ? Math.round((logged / shown.length) * 100) : 0;
    $('#wlStats').innerHTML = [
      ['งาน', shown.length, daySub],
      ['เวลาที่พนักงานทำ', mins ? wlDur(mins) : '-', 'นับจากเวลาที่ลงมือจริง'],
      ['ไฟล์ที่แก้', files, `+${shown.reduce((n, e) => n + e.add, 0)} −${shown.reduce((n, e) => n + e.del, 0)} บรรทัด`],
    ].map(([k, v, s]) => `<div class="wl-stat"><span>${k}</span><b>${esc(String(v))}</b><small>${esc(s)}</small></div>`).join('') +
      `<div class="wl-stat wl-prog" style="--p:${pct}"><span>ลงชั่วโมงแล้ว</span><b>${logged}/${shown.length}</b><i><em></em></i></div>`;
  }
  // Monday to Sunday at a glance: how much happened each day, tap to jump there
  function renderWlWeek() {
    const mon = wlMonday(wl.week), today = wlDayKey(wlNow());
    const per = Array.from({ length: 7 }, (_, i) => {
      const d = new Date(mon.getTime() + i * DAY_MS), key = wlDayKey(d), its = wl.entries.filter((e) => e.day === key && !e.hidden);
      return { d, key, n: its.length, m: its.reduce((s, e) => s + (e.minutes || 0), 0) };
    });
    const max = Math.max(1, ...per.map((p) => p.m || p.n));
    $$('#wlMode [data-mode]').forEach((b) => b.setAttribute('aria-selected', String(b.dataset.mode === wl.view)));
    $('#wlViewHint').textContent = wl.view === 'cal' ? 'กดวันในปฏิทินเพื่อดูงานของวันนั้น' : wl.day ? 'กดวันด้านล่างเพื่อเปลี่ยนวัน' : 'กดวันด้านล่างเพื่อดูทีละวัน';
    $('#wlWeek').hidden = wl.view === 'cal';
    if (wl.view === 'cal') return;
    $('#wlWeek').classList.toggle('picking', !!wl.day);
    $('#wlWeek').innerHTML = per.map((p) => `<button type="button" class="wl-wd${p.key === today ? ' is-today' : ''}${p.key === wl.day ? ' sel' : ''}${p.n ? '' : ' none'}" data-day="${p.key}">
      <span class="wl-wd-n">${esc(p.d.toLocaleDateString('th-TH', { weekday: 'short' }))}</span><span class="wl-wd-bar"><i style="height:${p.n ? Math.max(12, ((p.m || p.n) / max) * 100) : 0}%"></i></span><span class="wl-wd-d">${p.d.getDate()}</span><small>${p.n ? `${p.n} งาน` : '–'}</small></button>`).join('');
  }
  function wlCard(e) {
    const agents = e.agents.map((id) => `<span class="wl-ag" title="${esc(agentName(id))}">${av(id, 'av sm') || ''}<span>${esc(agentName(id))}</span></span>`).join('');
    const tid = wlTaskId(e.link);
    const head = `<div class="wl-e-top">
        <span class="wl-time">${e.manual ? 'เพิ่มเอง' : `${wlHM(e.ts)} – ${wlHM(e.end)}`}</span>${e.minutes ? `<span class="wl-dur">${wlDur(e.minutes)}</span>` : ''}
        ${e.project ? `<span class="wl-chip">${esc(e.project)}</span>` : ''}
        ${e.ticketNo ? `<span class="wl-chip">#${e.ticketNo}</span>` : e.manual ? '' : '<span class="wl-chip">💬 สั่งในแชท</span>'}
        ${e.topic ? `<span class="wl-chip wl-topic" title="งานเรื่องเดียวกันที่ทำหลายวัน (นับจากช่วงที่แสดงอยู่)">เรื่องเดียวกัน ${wlTopicDays(e)} วัน</span>` : ''}
        <span class="spacer"></span>
        <span class="wl-state ${e.logged ? 'on' : ''}">${e.logged ? 'ลงแล้ว' : 'รอลง'}</span>
      </div>`;
    const style = `style="--ag:${esc(wlAgentColor(e.agents[0]))}"`;
    if (wl.editing === e.id) {
      return `<article class="wl-e editing" data-id="${esc(e.id)}" ${style}>${head}
        <label>ชื่องาน (ขึ้นในเว็บงาน)<input class="wl-in-title" maxlength="140" value="${esc(e.title)}"></label>
        <label>ชื่องานภาษาอังกฤษ (ว่าง = แปลให้เอง)<input class="wl-in-en" maxlength="160" value="${esc(wlEn(e))}"></label>
        <label>รายละเอียด (บรรทัดละข้อ)<textarea class="wl-in-note" rows="3">${esc(e.notes.join('\n'))}</textarea></label>
        <label>ลิงก์งาน (ว่าง = No Task)<input class="wl-in-link" type="url" spellcheck="false" value="${esc(e.link)}" placeholder="https://tasks.example.com/task/…?task_id=…"></label>
        <label>วันที่ (ย้ายไปวันอื่น)<input class="wl-in-day" type="date" value="${esc(e.day)}" max="${wlDayKey(wlNow())}"></label>
        <div class="wl-e-acts">${e.manual ? '<button type="button" class="btn small ghost danger" data-act="delete">ลบ</button>' : ''}${e.topic ? '<button type="button" class="btn small ghost" data-act="ungroup">แยกออกจากเรื่อง</button>' : ''}<span class="spacer"></span><button type="button" class="btn small ghost" data-act="cancel">ยกเลิก</button><button type="button" class="btn small primary" data-act="save">บันทึก</button></div>
      </article>`;
    }
    return `<article class="wl-e${e.logged ? ' logged' : ''}${e.hidden ? ' skip' : ''}" data-id="${esc(e.id)}" draggable="true" ${style}>${head}
      <h4 class="wl-title">${wlHl(e.title)}</h4>${wlShowEn() && wlEn(e) && wlEn(e) !== e.title ? `<div class="wl-title-en">${e.en.manual ? '' : '<span class="wl-ai" title="แปลโดย AI">AI</span>'}${esc(wlEn(e))}</div>` : ''}
      ${e.notes.length ? `<ul class="wl-notes">${e.notes.map((n, i) => { const en = wlShowEn() && wlEnNotes(e) && wlEnNotes(e)[i]; return `<li>${wlHl(n)}${en && en !== n ? `<span class="wl-en">${esc(en)}</span>` : ''}</li>`; }).join('')}</ul>` : ''}
      ${wlTrBusy.has(e.id) ? '<div class="wl-trbar"><i></i>AI กำลังแปล</div>' : ''}
      ${e.ask && e.ask !== e.title ? `<p class="wl-ask"><span>คำสั่ง</span>${esc(e.ask)}</p>` : ''}
      <div class="wl-e-foot">
        ${agents}
        ${e.files.length ? `<details class="wl-files"><summary>${e.files.length} ไฟล์ <em class="add">+${e.add}</em> <em class="del">−${e.del}</em></summary><ul>${e.files.map((f) => `<li>${esc(f)}</li>`).join('')}</ul></details>` : ''}
        <button type="button" class="wl-link${tid ? '' : ' none'}" data-act="edit" title="${esc(e.link || 'ยังไม่มีลิงก์งาน กดเพื่อใส่')}">${tid ? `task ${tid}` : e.link ? 'ลิงก์งาน' : 'No Task'}</button>
        <span class="spacer"></span>
        ${(e.taskIds && e.taskIds.length) || e.ticketId ? '<button type="button" class="btn small ghost wl-askai" data-act="ask" title="เปิดแชทกับคนที่ทำ พร้อมแนบ diff และสิ่งที่สั่งไว้">ถาม AI</button>' : ''}
        <span class="wl-cp" role="group" aria-label="คัดลอกชื่องาน + รายละเอียด">${COPY_SVG}<button type="button" data-act="copy-th" title="คัดลอกชื่องาน + รายละเอียดภาษาไทย">ไทย</button><button type="button" data-act="copy-en" ${wlEn(e) ? 'title="คัดลอกชื่องาน + รายละเอียดภาษาอังกฤษ"' : 'class="none" title="ยังไม่ได้แปล กดเพื่อให้ AI แปลก่อน"'}>EN</button></span>
        <button type="button" class="btn small ghost" data-act="hide">${e.hidden ? 'ใส่กลับ' : 'ไม่ลง'}</button>
        <button type="button" class="btn small ghost" data-act="edit">แก้</button>
        <button type="button" class="btn small${e.logged ? '' : ' primary'}" data-act="logged">${e.logged ? 'ยังไม่ได้ลง' : 'ลงแล้ว'}</button>
      </div>
    </article>`;
  }
  function renderWlCal() {
    const start = wlGridStart(), month = wlMonthKey(), today = wlDayKey(wlNow());
    const cells = Array.from({ length: 42 }, (_, i) => {
      const d = new Date(start.getTime() + i * DAY_MS); d.setHours(0, 0, 0, 0);
      const key = wlDayKey(d), its = wl.entries.filter((e) => e.day === key && !e.hidden).sort((a, b) => a.ts - b.ts);
      return { d, key, its, m: its.reduce((n, e) => n + (e.minutes || 0), 0) };
    });
    // drop a last row that is all next month
    const rows = cells.slice(35).every((c) => !c.key.startsWith(month)) ? 5 : 6;
    const max = Math.max(60, ...cells.map((c) => c.m));
    const heads = ['จ.', 'อ.', 'พ.', 'พฤ.', 'ศ.', 'ส.', 'อา.'].map((h, i) => `<span class="${i > 4 ? 'we' : ''}">${h}</span>`).join('');
    // one piece of work over several days of a week (a topic): one bar across those days, in up to 3 lanes per week row;
    // its entries leave the day lists (no room in the lanes = they stay there)
    const bars = [], inBar = new Set(), lanes = [];
    for (let r = 0; r < rows; r++) {
      const topics = new Map();
      cells.slice(r * 7, r * 7 + 7).forEach((c, col) => c.its.forEach((e) => {
        if (!e.topic) return;
        const t = topics.get(e.topic) || { es: [], c0: col, c1: col, row: r };
        t.es.push(e); t.c0 = Math.min(t.c0, col); t.c1 = Math.max(t.c1, col);
        topics.set(e.topic, t);
      }));
      const ends = [];
      for (const t of [...topics.values()].filter((x) => x.c1 > x.c0).sort((a, b) => a.c0 - b.c0 || b.c1 - a.c1)) {
        let lane = ends.findIndex((end) => end < t.c0);
        if (lane < 0 && ends.length < 3) lane = ends.length;
        if (lane < 0) continue;
        ends[lane] = t.c1; t.lane = lane;
        bars.push(t); t.es.forEach((e) => inBar.add(e.id));
      }
      lanes[r] = ends.length;
    }
    const bar = (t) => {
      const e0 = t.es[0], mins = t.es.reduce((n, e) => n + (e.minutes || 0), 0), days = new Set(t.es.map((e) => e.day)).size;
      return `<button type="button" class="wl-cbar${t.es.every((e) => e.logged) ? ' on' : ''}" data-cal-week="${e0.day}" style="grid-row:${t.row + 1};grid-column:${t.c0 + 1} / ${t.c1 + 2};--lane:${t.lane};--ag:${esc(wlAgentColor(e0.agents[0]))}"
        title="${esc(`${wlTitle(e0)} · ${days} วัน${mins ? ` · ${wlDur(mins)}` : ''} (กดเพื่อดูทั้งสัปดาห์)`)}"><span>🧩 ${esc(wlLang === 'en' ? wlEn(e0) || e0.title : e0.title)}</span>${mins ? `<em>${mins >= 60 ? `${+(mins / 60).toFixed(1)} ชม.` : `${mins} นาที`}</em>` : ''}</button>`;
    };
    $('#wlDays').innerHTML = `<div class="wl-cal"><div class="wl-cal-h">${heads}</div><div class="wl-cal-g">${cells.slice(0, rows * 7).map((c, i) => {
      const out = !c.key.startsWith(month), todo = c.its.filter((e) => !e.logged).length, wd = (c.d.getDay() + 6) % 7;
      const st = !c.its.length ? '' : todo ? `<span class="wl-cd-st">รอลง ${todo}</span>` : '<span class="wl-cd-st on">✓ ลงครบ</span>';
      const own = c.its.filter((e) => !inBar.has(e.id));
      const list = own.slice(0, 3).map((e) => `<i style="--ag:${esc(wlAgentColor(e.agents[0]))}" class="${e.logged ? 'on' : ''}">${esc(wlLang === 'en' ? wlEn(e) || e.title : e.title)}</i>`).join('');
      const tip = c.its.map((e) => `• ${wlTitle(e)}${e.minutes ? ` (${wlDur(e.minutes)})` : ''}`).join('\n');
      return `<button type="button" class="wl-cd${out ? ' out' : ''}${c.key === today ? ' is-today' : ''}${c.its.length ? '' : ' none'}${wd > 4 ? ' we' : ''}" data-cal-day="${c.key}" style="grid-row:${Math.floor(i / 7) + 1};grid-column:${(i % 7) + 1}" title="${esc(tip || wlDayName(c.key))}" aria-label="${esc(wlDayName(c.key))} ${c.its.length} งาน">
        <span class="wl-cd-top"><b>${c.d.getDate()}</b>${c.m ? `<span class="wl-cd-h" title="${wlDur(c.m)}">${c.m >= 60 ? `${+(c.m / 60).toFixed(1)} ชม.` : `${c.m} นาที`}</span>` : c.its.length ? `<span class="wl-cd-h">${c.its.length} งาน</span>` : ''}</span>
        <span class="wl-cd-lanes" style="--lanes:${lanes[Math.floor(i / 7)]}"></span>
        <span class="wl-cd-list">${list}${own.length > 3 ? `<em>+${own.length - 3} งาน</em>` : ''}</span>
        <span class="wl-cd-dots">${c.its.slice(0, 6).map((e) => `<i style="--ag:${esc(wlAgentColor(e.agents[0]))}"></i>`).join('')}</span>
        ${st}<span class="wl-cd-bar"><i style="width:${c.m ? Math.max(8, (c.m / max) * 100) : 0}%"></i></span></button>`;
    }).join('')}${bars.map(bar).join('')}</div></div>`;
  }
  // plain search over the whole log (no AI): results by day, newest first
  function renderWlSearch() {
    const s = wl.search, days = [...new Set(s.entries.map((e) => e.day))];
    const head = `<div class="wl-sr-head"><b>ผลค้นหา “${esc(s.q)}”</b><span>${s.total} รายการ${s.total > s.entries.length ? ` · แสดง ${s.entries.length} ล่าสุด` : ''}</span><span class="spacer"></span><button type="button" class="btn small ghost" data-act="search-clear">ล้างการค้นหา</button></div>`;
    $('#wlDays').innerHTML = head + (days.length ? days.map((day) => {
      const its = s.entries.filter((e) => e.day === day);
      return `<section class="wl-day"><div class="wl-dh"><b>${esc(wlDayName(day, { weekday: 'short', day: 'numeric', month: 'long', year: 'numeric' }))}</b><span>${its.length} งาน</span><span class="spacer"></span><button type="button" class="btn small ghost" data-act="search-day" data-day="${day}">ดูวันนั้น</button></div>${its.map(wlCard).join('')}</section>`;
    }).join('') : '<div class="wl-empty"><div>' + ic('search') + '</div><b>ไม่เจอ</b><p>ลองคำอื่น เช่น ชื่อหน้า ชื่อไฟล์ เลข task หรือชื่อโปรเจกต์</p></div>');
  }
  // the words searched for, marked in a card
  function wlHl(text) {
    const html = esc(text);
    if (!wl.search) return html;
    const words = wl.search.q.toLowerCase().split(/\s+/).filter(Boolean).map((w) => esc(w).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
    return words.length ? html.replace(new RegExp(`(${words.join('|')})`, 'gi'), '<mark>$1</mark>') : html;
  }
  function renderWlDays() {
    if (wl.search) return renderWlSearch();
    if (wl.view === 'cal') return renderWlCal();
    const days = [...new Set(wlInView().map((e) => e.day))].sort().reverse();
    const empty = wl.day ? `${wlDayName(wl.day)} ไม่มีงาน` : wl.week === 0 ? 'สัปดาห์นี้ยังไม่มีงาน' : 'สัปดาห์นั้นไม่มีงาน';
    $('#wlDays').innerHTML = days.length ? days.map((day) => {
      const its = wl.entries.filter((e) => e.day === day).sort((a, b) => b.ts - a.ts);
      const shown = its.filter((e) => !e.hidden);
      const mins = shown.reduce((n, e) => n + (e.minutes || 0), 0);
      const done = shown.length && shown.every((e) => e.logged);
      return `<section class="wl-day" id="wl-${day}"><div class="wl-dh"><b>${esc(wlDayName(day))}</b><span>${shown.length} งาน${mins ? ` · ${wlDur(mins)}` : ''}</span>${done ? '<span class="wl-state on">✓ ลงครบ</span>' : ''}<span class="spacer"></span>${shown.length && !done ? `<button type="button" class="btn small ghost" data-act="day-logged" data-day="${day}">ลงแล้วทั้งวัน</button>` : ''}</div>${its.map(wlCard).join('')}</section>`;
    }).join('') : `<div class="wl-empty"><div>${ic('list')}</div><b>${esc(empty)}</b><p>สั่งงานหรือให้พนักงานแก้อะไรก็ได้ เสร็จแล้วพนักงานจะตั้งชื่องานและลงที่นี่ให้เอง</p></div>`;
  }
  function renderWorklog() {
    const cal = wl.view === 'cal';
    const mon = wlMonday(wl.week), sun = new Date(mon.getTime() + 6 * DAY_MS);
    const f = (d) => d.toLocaleDateString('th-TH', { day: 'numeric', month: 'short' });
    $('#wlRange').textContent = cal ? wlMonthStart(wl.month).toLocaleDateString('th-TH', { month: 'long', year: 'numeric' }) : `${f(mon)} – ${f(sun)} ${sun.getFullYear() + 543}`;
    $('#wlThis').textContent = cal ? 'เดือนนี้' : 'สัปดาห์นี้';
    $('#wlPrev').setAttribute('aria-label', cal ? 'เดือนก่อน' : 'สัปดาห์ก่อน');
    $('#wlNext').setAttribute('aria-label', cal ? 'เดือนถัดไป' : 'สัปดาห์ถัดไป');
    $('#wlNext').disabled = cal ? wl.month >= 0 : wl.week >= 0;
    $('#wlThis').disabled = cal ? wl.month === 0 : wl.week === 0;
    $('#worklogDialog').classList.toggle('wl-calmode', cal);
    renderWlStats(); renderWlWeek(); renderWlDays(); renderWlExport(); renderWlTr();
  }
  const wlEdit = (id, patch) => send({ t: 'worklog-edit', id, patch });
  // a card as text to paste: the title, then a line per detail
  const wlCopyText = (title, notes) => [title, ...notes.map((n) => `- ${n}`)].join('\n');
  // the half that was pressed shows a tick for a moment
  const wlCopied = (b) => { b.classList.add('ok'); setTimeout(() => b.classList.remove('ok'), 1200); };
  $('#wlDays').addEventListener('click', (ev) => {
    const cw = ev.target.closest('[data-cal-week]');
    if (cw) { wlGo('week', cw.dataset.calWeek); return; }
    const cd = ev.target.closest('[data-cal-day]');
    if (cd) { wlGo('day', cd.dataset.calDay); return; }
    const b = ev.target.closest('[data-act]');
    if (b && b.dataset.act === 'day-logged') { wlMarkLogged(wl.entries.filter((e) => e.day === b.dataset.day), 'ทั้งวัน'); return; }
    if (b && b.dataset.act === 'search-clear') { wlClearSearch(); renderWorklog(); return; }
    if (b && b.dataset.act === 'search-day') { const day = b.dataset.day; wlClearSearch(); wl.view = 'day'; wl.day = day; wl.week = Math.min(0, wlWeekOf(day)); loadWorklog(); return; }
    const card = ev.target.closest('.wl-e');
    if (!b || !card) return;
    const e = wl.entries.find((x) => x.id === card.dataset.id) || (wl.search && wl.search.entries.find((x) => x.id === card.dataset.id));
    if (!e) return;
    const act = b.dataset.act;
    if (act === 'logged') wlEdit(e.id, { logged: !e.logged });
    else if (act === 'ask') {
      if (e.projectId !== state.config.activeProject) return toast(`งานนี้อยู่ในโปรเจกต์ ${e.project} ย้ายทีมไปที่นั่นก่อน แล้วค่อยกดถาม`, 'error');
      askAbout(e.agents[0], { ticketId: e.ticketId || undefined, taskIds: e.taskIds || [] }, `“${e.title}”`, '');
    } else if (act === 'hide') wlEdit(e.id, { hidden: !e.hidden });
    else if (act === 'copy-th') { copyText(wlCopyText(e.title, e.notes)); wlCopied(b); }
    else if (act === 'copy-en') {
      // not translated yet: have it translated, then the button copies
      if (!wlEn(e)) { if (!wlTrBusy.has(e.id)) wlTranslate([e]); toast('กำลังให้ AI แปลรายการนี้ เสร็จแล้วกด EN อีกครั้ง'); return; }
      copyText(wlCopyText(wlEn(e), wlEnNotes(e) || e.notes)); wlCopied(b);
    }
    else if (act === 'edit') {
      wl.editing = e.id;
      renderWlDays();
      const i = $(`.wl-e[data-id="${e.id}"] ${b.classList.contains('wl-link') ? '.wl-in-link' : '.wl-in-title'}`);
      if (i) i.focus();
    } else if (act === 'cancel') { wl.editing = null; renderWlDays(); }
    else if (act === 'ungroup') { wl.editing = null; send({ t: 'worklog-ungroup', id: e.id }); }
    else if (act === 'save') {
      const title = $('.wl-in-title', card).value.trim(), en = $('.wl-in-en', card).value.trim();
      // the English only counts when changed here; a new Thai title leaves the old English behind (translate again)
      const day = $('.wl-in-day', card).value;
      wlEdit(e.id, { title, note: $('.wl-in-note', card).value, link: $('.wl-in-link', card).value.trim(), ...(en !== wlEn(e) ? { titleEn: en } : {}), ...(day && day !== e.day ? { day } : {}) });
      if (day && day !== e.day) wlMoved(e, day);
      wl.editing = null;
    } else if (act === 'delete') ask({ title: 'ลบรายการนี้?', text: e.title, ok: 'ลบ', danger: true }).then((y) => { if (y) { wl.editing = null; send({ t: 'worklog-delete', id: e.id }); } });
  });
  $('#wlDays').addEventListener('keydown', (ev) => {
    if (ev.key === 'Enter' && ev.target.matches('.wl-in-title, .wl-in-en, .wl-in-link, .wl-in-day')) { ev.preventDefault(); const s = ev.target.closest('.wl-e').querySelector('[data-act="save"]'); if (s) s.click(); }
    if (ev.key === 'Escape' && wl.editing) { ev.preventDefault(); ev.stopPropagation(); wl.editing = null; renderWlDays(); }
  });
  // tap a day: open that day alone (tap it again for the whole week)
  $('#wlWeek').addEventListener('click', (ev) => {
    const b = ev.target.closest('[data-day]');
    if (!b) return;
    wl.day = wl.day === b.dataset.day ? null : b.dataset.day;
    wl.view = wl.day ? 'day' : 'week';
    wl.editing = null;
    renderWorklog();
  });
  // move an entry to another day: drag its card onto a day of the week strip or another day's list
  // (further away: the date in the edit form)
  function wlMoved(e, day) { toast(`ย้าย “${e.title.length > 40 ? e.title.slice(0, 40) + '…' : e.title}” ไป${wlDayName(day)}แล้ว`, 'ok'); }
  const wlDrag = { id: null };
  const wlDropDay = (t) => { const z = t.closest('#wlWeek [data-day], .wl-day[id^="wl-"]'); return z ? { el: z, day: z.dataset.day || z.id.slice(3) } : null; };
  $('#wlDays').addEventListener('dragstart', (ev) => {
    const card = ev.target.closest && ev.target.closest('.wl-e[draggable="true"]');
    if (!card) return;
    wlDrag.id = card.dataset.id;
    ev.dataTransfer.effectAllowed = 'move';
    ev.dataTransfer.setData('text/plain', wlDrag.id);
    card.classList.add('dragging');
    $('#worklogDialog').classList.add('wl-dragging');
  });
  $('#wlDays').addEventListener('dragend', () => {
    wlDrag.id = null;
    $$('.wl-e.dragging, .wl-drop').forEach((x) => x.classList.remove('dragging', 'wl-drop'));
    $('#worklogDialog').classList.remove('wl-dragging');
  });
  for (const box of [$('#wlWeek'), $('#wlDays')]) {
    box.addEventListener('dragover', (ev) => {
      if (!wlDrag.id) return;
      const z = wlDropDay(ev.target), e = wl.entries.find((x) => x.id === wlDrag.id);
      $$('.wl-drop').forEach((x) => { if (!z || x !== z.el) x.classList.remove('wl-drop'); });
      if (!z || !e || z.day === e.day || z.day > wlDayKey(wlNow())) return;
      ev.preventDefault();
      ev.dataTransfer.dropEffect = 'move';
      z.el.classList.add('wl-drop');
    });
    box.addEventListener('drop', (ev) => {
      const z = wlDrag.id && wlDropDay(ev.target), e = z && wl.entries.find((x) => x.id === wlDrag.id);
      if (!e || z.day === e.day) return;
      ev.preventDefault();
      wlEdit(e.id, { day: z.day });
      wlMoved(e, z.day);
    });
  }
  // switch views keeping the place: the month of the week on show, the week of the day picked
  function wlGo(view, day) {
    const was = wl.view;
    wl.editing = null;
    if (view === 'cal') {
      const ref = wl.day || (was === 'week' ? wlDayKey(wlMonday(wl.week)) : null);
      if (ref) { const d = new Date(ref + 'T00:00'), n = wlNow(); wl.month = Math.min(0, (d.getFullYear() - n.getFullYear()) * 12 + d.getMonth() - n.getMonth()); }
      wl.view = 'cal'; wl.day = null;
      return loadWorklog();
    }
    if (was === 'cal') {
      const ref = day || (wl.month === 0 ? wlDayKey(wlNow()) : wlDayKey(wlMonthStart(wl.month)));   // a day picked (a cell, a bar) or this month
      wl.week = Math.min(0, wlWeekOf(ref));
      wl.view = view; wl.day = view === 'day' ? ref : null;
      return loadWorklog();
    }
    wl.view = view;
    wl.day = view === 'day' ? day || wl.day || wlPickDay() : null;
    renderWorklog();
  }
  $('#wlMode').addEventListener('click', (ev) => {
    const b = ev.target.closest('[data-mode]');
    if (b && b.dataset.mode !== wl.view) wlGo(b.dataset.mode);
  });
  function onWorklogEntry(msg) {
    const e = msg.entry;
    if (wl.search) { const k = wl.search.entries.findIndex((x) => x.id === e.id); if (k >= 0) { wl.search.entries[k] = e; if ($('#worklogDialog').open && !wl.editing) renderWlDays(); } }
    if (!wlNeedsTr(e) && wlTrBusy.delete(e.id)) wlTrStop();
    if (msg.created && msg.agentId) toast(`${agentName(msg.agentId)} ลง log work: ${e.title}`);
    const i = wl.entries.findIndex((x) => x.id === e.id);
    if (!$('#worklogDialog').open) return;
    if (e.day < wlDayKey(new Date(wl.from)) || e.day >= wlDayKey(new Date(wl.to))) {
      // moved to a day outside what is loaded: it leaves this view
      if (i >= 0) { wl.entries.splice(i, 1); if (!wl.editing) renderWorklog(); }
      return;
    }
    if (i >= 0) wl.entries[i] = e; else wl.entries.push(e);
    if (wl.editing && wl.editing !== e.id) { renderWlStats(); renderWlWeek(); renderWlExport(); renderWlTr(); return; }   // keep what is being typed
    renderWorklog();
  }
  function onWorklogRemove(id) {
    wl.entries = wl.entries.filter((x) => x.id !== id);
    if (wl.search) wl.search.entries = wl.search.entries.filter((x) => x.id !== id);
    if ($('#worklogDialog').open) renderWorklog();
  }
  // search box: as you type (a short pause), the whole log on the server
  let wlSearchT = 0;
  function wlClearSearch() { $('#wlSearch').value = ''; wl.search = null; }
  async function wlRunSearch() {
    const q = $('#wlSearch').value.trim();
    if (!q) { if (wl.search) { wl.search = null; renderWorklog(); } return; }
    const res = await requestDir({ t: 'worklog-search', q });
    if ($('#wlSearch').value.trim() !== q || !res) return;
    wl.search = { q, entries: res.entries || [], total: res.total || 0 };
    wl.editing = null;
    renderWlDays();
  }
  $('#wlSearch').addEventListener('input', () => { clearTimeout(wlSearchT); wlSearchT = setTimeout(wlRunSearch, 250); });
  $('#wlSearch').addEventListener('keydown', (ev) => { if (ev.key === 'Escape' && $('#wlSearch').value) { ev.preventDefault(); ev.stopPropagation(); wlClearSearch(); renderWorklog(); } });

  /* ---------- one piece of work over several days: AI proposes groups of what is on show, you tick; each day keeps its hours ---------- */
  const wlGrp = { busy: false, plan: null };
  async function wlGroup() {
    const its = wlInView().filter((e) => !e.hidden);
    if (its.length < 2) { toast('งานที่แสดงอยู่น้อยเกินไปที่จะรวม'); return; }
    wlGrp.busy = true; wlGrp.plan = null;
    renderWlGroups();
    const res = await requestDir({ t: 'worklog-group', ids: its.map((e) => e.id) });
    if (!wlGrp.busy) return;   // moved to another month meanwhile
    wlGrp.busy = false;
    if (!res || res.error) toast(`AI เช็คไม่สำเร็จ${res && res.error ? `: ${res.error}` : ''}`, 'error');
    else if (!res.groups.length) toast('ไม่เจองานที่เป็นเรื่องเดียวกัน');
    else wlGrp.plan = res.groups.map((g) => ({ ...g, on: true, skip: new Set() }));
    renderWlGroups();
  }
  function renderWlGroups() {
    const box = $('#wlGroups'), btn = $('#wlGroupBtn');
    btn.disabled = wlGrp.busy;
    btn.textContent = wlGrp.busy ? 'AI กำลังเช็ค…' : 'รวมเรื่องเดียวกัน';
    box.hidden = !wlGrp.busy && !wlGrp.plan;
    if (box.hidden) return;
    if (wlGrp.busy) { box.innerHTML = '<div class="wl-g-busy"><i></i>AI กำลังอ่านงานที่แสดงอยู่ หาเรื่องเดียวกันที่ทำหลายวัน…</div>'; return; }
    const byId = (id) => wl.entries.find((e) => e.id === id);
    const day = (d) => wlDayName(d, { weekday: 'short', day: 'numeric', month: 'short' });
    box.innerHTML = `<div class="wl-g-head"><b>น่าจะเป็นเรื่องเดียวกัน ${wlGrp.plan.length} เรื่อง</b><small>รวมทีละสัปดาห์ ติ๊กที่จะรวมและแก้ชื่อเรื่องได้ ทุกวันใช้ชื่อและลิงก์งานเดียวกัน แต่ชั่วโมงยังแยกรายวันเหมือนเดิม (วันเดียวกันรวมเป็นรายการเดียว) ในปฏิทินจะเป็นแถบยาวควบวัน</small></div>
      ${wlGrp.plan.map((g, i) => {
        const es = g.ids.map(byId).filter(Boolean).sort((a, b) => a.ts - b.ts);
        const days = new Set(es.map((e) => e.day)).size, mins = es.reduce((n, e) => n + (e.minutes || 0), 0);
        return `<section class="wl-g${g.on ? '' : ' off'}" data-g="${i}">
          <div class="wl-g-top"><input type="checkbox" class="switch" data-g-on aria-label="รวมเรื่องนี้" ${g.on ? 'checked' : ''}><input class="wl-g-title" data-g-title maxlength="140" value="${esc(g.title)}" aria-label="ชื่อเรื่อง"><small>สัปดาห์ ${g.week ? esc(wlDayName(g.week, { day: 'numeric', month: 'short' })) : ''} · ${days} วัน · ${es.length} รายการ${mins ? ` · ${wlDur(mins)}` : ''}</small></div>
          <ul>${es.map((e) => `<li class="${g.skip.has(e.id) ? 'off' : ''}"><label><input type="checkbox" data-g-id="${esc(e.id)}" ${g.skip.has(e.id) ? '' : 'checked'}><span class="wl-g-day">${esc(day(e.day))}</span><span class="wl-g-was">${esc(e.title)}</span>${e.minutes ? `<em>${wlDur(e.minutes)}</em>` : ''}${e.logged ? '<em class="on">ลงแล้ว</em>' : ''}</label></li>`).join('')}</ul>
        </section>`;
      }).join('')}
      <div class="wl-g-acts"><button type="button" class="btn small ghost" data-g-act="cancel">ไม่รวม</button><button type="button" class="btn small primary" data-g-act="apply">รวมเรื่องที่ติ๊กไว้</button></div>`;
  }
  $('#wlGroupBtn').addEventListener('click', wlGroup);
  $('#wlGroups').addEventListener('input', (ev) => {
    const sec = ev.target.closest('[data-g]');
    if (sec && ev.target.matches('[data-g-title]')) wlGrp.plan[+sec.dataset.g].title = ev.target.value;
  });
  $('#wlGroups').addEventListener('change', (ev) => {
    const sec = ev.target.closest('[data-g]');
    if (!sec) return;
    const g = wlGrp.plan[+sec.dataset.g];
    if (ev.target.matches('[data-g-on]')) g.on = ev.target.checked;
    else if (ev.target.dataset.gId) { if (ev.target.checked) g.skip.delete(ev.target.dataset.gId); else g.skip.add(ev.target.dataset.gId); }
    renderWlGroups();
  });
  $('#wlGroups').addEventListener('click', (ev) => {
    const b = ev.target.closest('[data-g-act]');
    if (!b) return;
    if (b.dataset.gAct === 'apply') {
      const groups = wlGrp.plan.filter((g) => g.on).map((g) => ({ title: g.title.trim(), ids: g.ids.filter((id) => !g.skip.has(id)) })).filter((g) => g.ids.length > 1 && g.title);
      if (!groups.length) { toast('ยังไม่ได้ติ๊กเรื่องไหน (เรื่องหนึ่งต้องมีอย่างน้อย 2 รายการ)'); return; }
      send({ t: 'worklog-group-apply', groups });
      toast(`รวมแล้ว ${groups.length} เรื่อง`, 'ok');
    }
    wlGrp.plan = null;
    renderWlGroups();
  });
  // how many days this piece of work took (of the days loaded)
  const wlTopicDays = (e) => (e.topic ? new Set(wl.entries.filter((x) => x.topic === e.topic && !x.hidden).map((x) => x.day)).size : 0);
  async function loadWorklog() {
    const start = wl.view === 'cal' ? wlGridStart() : wlMonday(wl.week);
    wl.from = start.getTime(); wl.to = start.getTime() + (wl.view === 'cal' ? 42 : 7) * DAY_MS;
    wl.editing = null;
    wlGrp.busy = false; wlGrp.plan = null; renderWlGroups();
    const want = wl.view;
    const res = await requestDir({ t: 'worklog-get', from: wl.from, to: wl.to });
    if (want !== wl.view) return;   // switched again while this was on its way
    wl.entries = res && res.entries ? res.entries : [];
    // moved to another week in day view: stay on the day picked if it is in that week, else a day of it
    if (wl.view === 'day' && !(wl.day && wl.day >= wlDayKey(new Date(wl.from)) && wl.day < wlDayKey(new Date(wl.to)))) wl.day = wlPickDay();
    renderWorklog();
  }
  function openWorklog() {
    let side = WL_SIDE;
    try { side = localStorage.getItem('ao.worklogSide') ?? WL_SIDE; } catch { /* ignore */ }
    $('#wlSide').value = side;
    wl.view = 'cal';
    wl.week = 0;
    wl.month = 0;
    wl.day = null;
    wl.entries = [];
    $('#wlAdd').hidden = true;
    wlClearSearch();
    renderWorklog();
    if (!$('#worklogDialog').open) $('#worklogDialog').showModal();
    loadWorklog();
  }
  $('#wlSide').addEventListener('input', () => { try { localStorage.setItem('ao.worklogSide', $('#wlSide').value.trim()); } catch { /* ignore */ } renderWlExport(); });
  const wlStep = (n) => { if (wl.view === 'cal') wl.month = n ? Math.min(0, wl.month + n) : 0; else wl.week = n ? Math.min(0, wl.week + n) : 0; loadWorklog(); };
  $('#wlPrev').addEventListener('click', () => wlStep(-1));
  $('#wlNext').addEventListener('click', () => wlStep(1));
  $('#wlThis').addEventListener('click', () => wlStep(0));
  $('#wlClose').addEventListener('click', () => $('#worklogDialog').close());
  $('#wlCopy').addEventListener('click', () => copyText($('#wlText').value));
  $('#wlMarkAll').addEventListener('click', () => wlMarkLogged(wlInView(), wl.day ? 'ทั้งวัน' : wl.view === 'cal' ? 'ทั้งเดือน' : 'ทั้งสัปดาห์'));
  $('#wlAddBtn').addEventListener('click', () => {
    const f = $('#wlAdd');
    f.hidden = !f.hidden;
    if (f.hidden) return;
    const mon = wlMonday(wl.week), ms = wlMonthStart(wl.month), me = wlMonthStart(wl.month + 1);
    f.day.min = wl.view === 'cal' ? wlDayKey(ms) : wlDayKey(mon);
    f.day.max = wl.view === 'cal' ? wlDayKey(new Date(me.getTime() - DAY_MS)) : wlDayKey(new Date(mon.getTime() + 6 * DAY_MS));
    f.day.value = wl.day || ((wl.view === 'cal' ? wl.month : wl.week) === 0 ? wlDayKey(wlNow()) : f.day.min);
    f.title.value = '';
    f.link.value = '';
    f.title.focus();
  });
  $('#wlAddCancel').addEventListener('click', () => { $('#wlAdd').hidden = true; });
  $('#wlAdd').addEventListener('submit', (ev) => {
    ev.preventDefault();
    const f = ev.target;
    if (send({ t: 'worklog-add', day: f.day.value, title: f.title.value, link: f.link.value.trim() })) f.hidden = true;
  });

  /* ================= code map: the project as a brain of linked parts (holo table in the planning room) ================= */

  const cm = { data: null, timer: null, loading: false, raf: 0, failed: false };
  // the "what changed" panel: open, the run in focus (taskId) and the parts it touched (node id -> files)
  const brGit = { open: false, data: null, busy: false, byNode: null, drag: null, msgs: {}, ai: null };   // msgs: commit message per repo root, ai: the repo the AI writes one for
  // panels redrawn often (agent updates, map reloads, AI steps): the same HTML again leaves the DOM alone, so lists are not rebuilt
  // under a scrolling hand, hover/aim stays, typed text survives
  const setHTML = (el, html) => { if (el.__html !== html) { el.__html = html; el.innerHTML = html; } };
  function keepHTML(el) {
    const d = Object.getOwnPropertyDescriptor(Element.prototype, 'innerHTML');
    Object.defineProperty(el, 'innerHTML', { configurable: true, get() { return d.get.call(this); }, set(v) { if (v !== this.__html) { this.__html = v; d.set.call(this, v); } } });
  }
  ['#cmSide', '#cmLive', '#cmLegend'].forEach((q) => keepHTML($(q)));
  const brChg = { open: false, focus: null, byNode: null, files: new Set(), diffs: new Map(), showDone: false, merge: null };
  async function loadCodemap(force) {
    if (cm.loading) return;
    cm.loading = true;
    $('#cmRefresh').classList.add('spin');
    // a server from before this feature answers with an error toast and never replies: give up after a while
    const res = await Promise.race([requestDir({ t: 'codemap-get', force: !!force }), new Promise((ok) => setTimeout(() => ok(null), 15000))]);
    cm.loading = false;
    $('#cmRefresh').classList.remove('spin');
    cm.failed = !res || !res.districts;
    if (cm.failed) { if ($('#codemapDialog').open && !cm.data) renderCodemap(); return; }
    cm.data = res;
    Office.setCodeMap(res);
    if ($('#codemapDialog').open) renderCodemap();
  }
  // edits come in bursts: refresh the map at most every 12 seconds
  function codemapSoon() { if (!cm.timer) cm.timer = setTimeout(() => { cm.timer = null; loadCodemap(); }, 12000); }
  setInterval(() => { if (!document.hidden) loadCodemap(); }, 180000);
  const CM_LANG = [
    [/\.(ts|tsx)$/i, '#4f8cff', 'TypeScript'], [/\.(js|jsx|mjs|cjs)$/i, '#f2c94c', 'JavaScript'], [/\.(cs|csproj|sln|razor|cshtml)$/i, '#a07bff', 'C#'],
    [/\.py$/i, '#4ec1a0', 'Python'], [/\.(java|kt|kts|gradle)$/i, '#f0874a', 'Java/Kotlin'], [/\.(go|rs|c|cpp|h|hpp)$/i, '#5ad1e8', 'Go/Rust/C'],
    [/\.sql$/i, '#ff6f86', 'SQL'], [/\.(css|scss|less|html?|vue|svelte)$/i, '#ff9bd2', 'หน้าเว็บ'], [/\.(json|ya?ml|xml|toml|ini|env|config|properties)$/i, '#9aa7bd', 'Config'],
    [/\.(md|txt|rst|docx?)$/i, '#d5dbe6', 'เอกสาร'], [/\.(ps1|sh|bat|cmd)$/i, '#7fe08a', 'Script'],
  ];
  const cmLang = (p) => (CM_LANG.find(([re]) => re.test(p)) || [null, '#6fd3ff', 'อื่นๆ']);
  const cmSize = (n) => (n >= 1048576 ? `${(n / 1048576).toFixed(1)} MB` : n >= 1024 ? `${Math.round(n / 1024)} KB` : `${n} B`);
  // working agents with a file open
  const cmFocus = () => [...state.agents.values()].filter((a) => a.status === 'working' && a.focus && a.focus.file).map((a) => ({ a, file: a.focus.file, edit: a.focus.edit }));
  // an agent update: only who is working where changed, so the side panel stays (it rebuilt the whole review list with its diffs before)
  function cmRenderSoon() { if (!cm.raf) cm.raf = requestAnimationFrame(() => { cm.raf = 0; renderCodemap(true); }); }

  /* ---- the brain: regions of the code (folders) as neurons, imports as nerves carrying pulses ---- */
  const BR_PKG = ['#5ad7ff', '#ff7ad9', '#ffc845', '#7dffa8', '#b18cff', '#ff9a5a'];
  const BR_GENERIC = /^(src|app|lib|modules|components|pages|shared|common|utils|services|api|web|server|core)$/i;
  const br = { sig: '', nodes: [], links: [], by: new Map(), pkgs: [], view: { x: 0, y: 0, k: 1 }, hover: null, sel: null, loop: 0, ptrs: new Map(), drag: null, imgs: new Map(), fit: true, search: null, sseq: 0, stimer: 0 };
  const brHash = (s) => { let h = 2166136261; for (const c of String(s)) h = Math.imul(h ^ c.charCodeAt(0), 16777619); return (h >>> 0) / 4294967296; };
  const brName = (id) => {
    const n = br.by.get(id), pkg = n && n.pkg && id.startsWith(n.pkg + '/') ? n.pkg : '';   // inside a system, its name is already on the lobe
    const p = (pkg ? id.slice(pkg.length + 1) : id || '').split('/').filter(Boolean);
    if (!p.length && pkg) return pkg.split('/').pop();
    if (!p.length) return '(ราก)';
    const last = p[p.length - 1];
    return BR_GENERIC.test(last) && p.length > 1 ? `${p[p.length - 2]}/${last}` : last;
  };
  // which region a file lives in: the deepest region folder that holds it
  function brNodeOf(file) {
    let best = null;
    for (const n of br.nodes) if ((n.id === '' || file === n.id || file.startsWith(n.id + '/')) && (!best || n.id.length > best.id.length)) best = n;
    return best;
  }
  function brLayout(b) {
    const sig = b.nodes.map((n) => n.id).join('|') + '#' + b.links.length;
    if (sig === br.sig) {   // same shape: keep the positions, take the new numbers
      for (const n of b.nodes) Object.assign(br.by.get(n.id), n, { r: 7 + Math.min(24, Math.sqrt(n.files) * 2.1) });
      br.links = b.links.map((l) => ({ ...l, A: br.by.get(l.a), B: br.by.get(l.b), seed: brHash(l.a + l.b) })).filter((l) => l.A && l.B);
      return;
    }
    br.sig = sig;
    const size = {};
    for (const n of b.nodes) size[n.pkg] = (size[n.pkg] || 0) + n.files;
    br.pkgs = Object.keys(size).sort((x, y) => size[y] - size[x]);
    const centre = (pkg) => {
      const i = br.pkgs.indexOf(pkg), n = br.pkgs.length;
      if (n === 1) return [0, 0];
      if (n === 2) return [i ? 260 : -260, 0];   // two systems = two hemispheres
      const a = (i / n) * Math.PI * 2 - Math.PI / 2;
      return [Math.cos(a) * 300, Math.sin(a) * 200];
    };
    br.nodes = b.nodes.map((n) => {
      const [cx, cy] = centre(n.pkg), h = brHash(n.id), h2 = brHash(n.id + '*');
      return { ...n, x: cx + (h - 0.5) * 220, y: cy + (h2 - 0.5) * 220, vx: 0, vy: 0, cx, cy, r: 7 + Math.min(24, Math.sqrt(n.files) * 2.1), col: BR_PKG[br.pkgs.indexOf(n.pkg) % BR_PKG.length], ph: h * 6.28 };
    });
    br.by = new Map(br.nodes.map((n) => [n.id, n]));
    br.links = b.links.map((l) => ({ ...l, A: br.by.get(l.a), B: br.by.get(l.b), seed: brHash(l.a + l.b) })).filter((l) => l.A && l.B);
    const N = br.nodes;
    for (let it = 0; it < 420; it++) {
      const cool = 1 - it / 420;
      for (let i = 0; i < N.length; i++) for (let j = i + 1; j < N.length; j++) {
        const a = N[i], c = N[j];
        let dx = c.x - a.x, dy = c.y - a.y, d2 = dx * dx + dy * dy;
        if (d2 < 1) { dx = 1; dy = 0; d2 = 1; }
        const d = Math.sqrt(d2), min = a.r + c.r + 34;
        const f = (2600 / d2 + (d < min ? (min - d) * 0.5 : 0)) / d;
        a.vx -= dx * f; a.vy -= dy * f; c.vx += dx * f; c.vy += dy * f;
      }
      for (const l of br.links) {
        const a = l.A, c = l.B, dx = c.x - a.x, dy = c.y - a.y, d = Math.hypot(dx, dy) || 1;
        const want = 70 + a.r + c.r, k = (l.api ? 0.0025 : 0.012) * Math.min(3, 1 + Math.log2(l.w)) * (d - want) / d;
        a.vx += dx * k; a.vy += dy * k; c.vx -= dx * k; c.vy -= dy * k;
      }
      for (const n of N) {
        n.vx += (n.cx - n.x) * 0.03; n.vy += (n.cy - n.y) * 0.022;
        n.x += Math.max(-40, Math.min(40, n.vx)) * cool; n.y += Math.max(-40, Math.min(40, n.vy)) * cool;
        n.vx *= 0.6; n.vy *= 0.6;
      }
    }
    br.fit = true;
  }
  function brFit() {
    const c = $('#cmBrain');
    if (!br.nodes.length || !c.clientWidth) return;
    const xs = br.nodes.flatMap((n) => [n.x - n.r - 40, n.x + n.r + 40]), ys = br.nodes.flatMap((n) => [n.y - n.r - 40, n.y + n.r + 50]);
    const w = Math.max(...xs) - Math.min(...xs), h = Math.max(...ys) - Math.min(...ys);
    const side = br.sel && !SMALL_MQ.matches ? 340 : 0;
    const k = Math.min((c.clientWidth - side - 40) / w, (c.clientHeight - 40) / h, 1.6);
    br.view = { k, x: (c.clientWidth - side) / 2 - ((Math.min(...xs) + Math.max(...xs)) / 2) * k, y: c.clientHeight / 2 - ((Math.min(...ys) + Math.max(...ys)) / 2) * k };
    br.fit = false;
  }
  function brCentre(n) {
    if (br.mode3d && br.h3) return br.h3.focus(n.id);
    const c = $('#cmBrain'), side = !SMALL_MQ.matches ? 340 : 0;
    const k = Math.max(br.view.k, 1);
    br.anim = { from: { ...br.view }, to: { k, x: (c.clientWidth - side) / 2 - n.x * k, y: (SMALL_MQ.matches ? c.clientHeight * 0.3 : c.clientHeight / 2) - n.y * k }, t0: performance.now() };
  }
  const brImg = (look) => {
    const u = avatarURL(look);
    if (!br.imgs.has(u)) { const im = new Image(); im.src = u; br.imgs.set(u, im); }
    return br.imgs.get(u);
  };
  const brCurve = (l) => {
    const a = l.A, c = l.B, mx = (a.x + c.x) / 2, my = (a.y + c.y) / 2, dx = c.x - a.x, dy = c.y - a.y;
    const bend = (l.seed - 0.5) * 0.5 + (l.api ? 0.25 : 0.12);
    return [mx - dy * bend, my + dx * bend];
  };
  const brAt = (a, q, c, u) => [(1 - u) * (1 - u) * a.x + 2 * (1 - u) * u * q[0] + u * u * c.x, (1 - u) * (1 - u) * a.y + 2 * (1 - u) * u * q[1] + u * u * c.y];
  function brState() {
    const focus = cmFocus(), hot = new Map(), recent = new Map();
    for (const f of focus) { const n = brNodeOf(f.file); if (n && !hot.has(n.id)) hot.set(n.id, f); }
    for (const r of (cm.data && cm.data.recent) || []) { const n = brNodeOf(r.file); if (n && !recent.has(n.id)) recent.set(n.id, r); }
    const q = (br.q || '').trim().toLowerCase();
    const match = brHits() ? new Set(brHits().keys()) : q ? new Set(br.nodes.filter((n) => n.id.toLowerCase().includes(q) || n.top.some((f) => f.p.toLowerCase().includes(q))).map((n) => n.id)) : null;
    const focusId = br.hover || br.sel;
    const near = focusId ? new Set([focusId, ...br.links.filter((l) => l.a === focusId || l.b === focusId).map((l) => (l.a === focusId ? l.b : l.a))]) : null;
    return { hot, recent, match, near, focusId };
  }
  function brDraw(now) {
    const cv = $('#cmBrain');
    if (!cv.isConnected || !$('#codemapDialog').open || br.mode3d) { br.loop = 0; return; }
    br.loop = requestAnimationFrame(brDraw);
    if (document.hidden) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1), W = cv.clientWidth, H = cv.clientHeight;
    if (cv.width !== Math.round(W * dpr) || cv.height !== Math.round(H * dpr)) { cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr); br.fit = br.fit || !br.moved; }
    if (br.fit) brFit();
    if (br.anim) {
      const u = Math.min(1, (now - br.anim.t0) / 600), e = 1 - (1 - u) ** 3, { from, to } = br.anim;
      br.view = { k: from.k + (to.k - from.k) * e, x: from.x + (to.x - from.x) * e, y: from.y + (to.y - from.y) * e };
      if (u >= 1) br.anim = null;
    }
    const c = cv.getContext('2d'), t = now / 1000, { k, x: ox, y: oy } = br.view;
    const S = brState();
    c.setTransform(dpr, 0, 0, dpr, 0, 0);
    c.clearRect(0, 0, W, H);
    c.setTransform(dpr * k, 0, 0, dpr * k, dpr * ox, dpr * oy);
    // lobes: a soft glow around each system's regions
    for (const pkg of br.pkgs) {
      const ns = br.nodes.filter((n) => n.pkg === pkg);
      if (!ns.length) continue;
      const mx = ns.reduce((s, n) => s + n.x, 0) / ns.length, my = ns.reduce((s, n) => s + n.y, 0) / ns.length;
      const rad = Math.max(120, ...ns.map((n) => Math.hypot(n.x - mx, n.y - my) + n.r + 50));
      const col = ns[0].col, g = c.createRadialGradient(mx, my, rad * 0.2, mx, my, rad);
      g.addColorStop(0, col + '1c'); g.addColorStop(0.7, col + '0c'); g.addColorStop(1, col + '00');
      c.fillStyle = g; c.beginPath(); c.ellipse(mx, my, rad * 1.08, rad * 0.92, 0, 0, Math.PI * 2); c.fill();
      if (br.pkgs.length > 1) {
        c.font = `500 ${13 / Math.max(0.6, k)}px Mitr, 'IBM Plex Sans Thai', sans-serif`; c.textAlign = 'center'; c.fillStyle = col + 'cc';
        // name on the outer side of the lobe, away from the other systems
        const all = br.nodes.reduce((a, x) => [a[0] + x.x / br.nodes.length, a[1] + x.y / br.nodes.length], [0, 0]);
        const dx = mx - all[0], dy = my - all[1], dl = Math.hypot(dx, dy) || 1;
        c.fillText(pkg.split('/').pop() || pkg, mx + (dx / dl) * rad * 0.95, my + (dy / dl) * rad * 0.85 + 5);
      }
    }
    // nerves
    for (const l of br.links) {
      const q = brCurve(l), a = l.A, b = l.B;
      const lit = S.near ? S.near.has(a.id) && S.near.has(b.id) && (l.a === S.focusId || l.b === S.focusId) : true;
      const hotL = S.hot.get(a.id) || S.hot.get(b.id);
      const dim = (S.near && !lit) || (S.match && !(S.match.has(a.id) || S.match.has(b.id)));
      c.lineWidth = (0.7 + Math.log2(1 + l.w) * 0.55) / Math.max(0.7, k * 0.9);
      if (l.api) c.setLineDash([7, 6]); else c.setLineDash([]);
      const g = c.createLinearGradient(a.x, a.y, b.x, b.y);
      const al = dim ? '12' : S.near ? 'e0' : hotL ? 'aa' : '4a';
      g.addColorStop(0, (l.api ? '#ffc845' : a.col) + al); g.addColorStop(1, (l.api ? '#ffc845' : b.col) + al);
      c.strokeStyle = g;
      c.beginPath(); c.moveTo(a.x, a.y); c.quadraticCurveTo(q[0], q[1], b.x, b.y); c.stroke();
      // signals run from the part that uses to the part being used
      if (dim) continue;
      const n = Math.min(4, 1 + Math.floor(Math.log2(l.w))), sp = hotL ? 0.55 : 0.18;
      c.setLineDash([]);
      for (let i = 0; i < n; i++) {
        const u = (t * sp + l.seed + i / n) % 1, [px, py] = brAt(a, q, b, u);
        const col = hotL ? hotL.a.look.shirt : l.api ? '#ffe08a' : '#e8fbff';
        c.fillStyle = col + (S.near && !lit ? '30' : 'ee');
        c.beginPath(); c.arc(px, py, (hotL ? 2.6 : 1.8) / Math.max(0.8, k), 0, Math.PI * 2); c.fill();
      }
    }
    c.setLineDash([]);
    brDrawAi(c, t, k, now);
    // neurons
    for (const n of br.nodes) {
      const h = S.hot.get(n.id), rc = S.recent.get(n.id), sel = br.sel === n.id;
      const dim = (S.near && !S.near.has(n.id)) || (S.match && !S.match.has(n.id));
      const breathe = 1 + Math.sin(t * 1.6 + n.ph) * 0.04, r = n.r * breathe, col = h ? h.a.look.shirt : n.col;
      c.globalAlpha = dim ? 0.18 : 1;
      const halo = c.createRadialGradient(n.x, n.y, r * 0.5, n.x, n.y, r * (h ? 3.2 : 2.3));
      halo.addColorStop(0, col + (h ? '88' : '44')); halo.addColorStop(1, col + '00');
      c.fillStyle = halo; c.beginPath(); c.arc(n.x, n.y, r * (h ? 3.2 : 2.3), 0, Math.PI * 2); c.fill();
      const core = c.createRadialGradient(n.x - r * 0.35, n.y - r * 0.4, r * 0.1, n.x, n.y, r);
      core.addColorStop(0, '#ffffff'); core.addColorStop(0.35, col); core.addColorStop(1, col + '55');
      c.fillStyle = core; c.beginPath(); c.arc(n.x, n.y, r, 0, Math.PI * 2); c.fill();
      c.lineWidth = (sel ? 3 : 1.2) / Math.max(0.7, k); c.strokeStyle = sel ? '#ffffff' : col; c.stroke();
      if (h) {   // an agent is in here: pulsing ring + face
        const pr = r + 6 + ((t * 1.2) % 1) * 16;
        c.strokeStyle = col + Math.round((1 - ((t * 1.2) % 1)) * 200).toString(16).padStart(2, '0'); c.lineWidth = 2 / Math.max(0.7, k);
        c.beginPath(); c.arc(n.x, n.y, pr, 0, Math.PI * 2); c.stroke();
        const im = brImg(h.a.look), s = 26 / Math.max(0.8, k);
        if (im.complete && im.naturalWidth) { c.save(); c.beginPath(); c.arc(n.x + r * 0.8, n.y - r * 0.8, s / 2, 0, Math.PI * 2); c.clip(); c.drawImage(im, n.x + r * 0.8 - s / 2, n.y - r * 0.8 - s / 2, s, s); c.restore(); }
      } else if (rc) {
        const who = state.agents.get(rc.agentId);
        c.setLineDash([3, 3]); c.strokeStyle = (who ? who.look.shirt : '#ffc845') + 'cc'; c.lineWidth = 1.5 / Math.max(0.7, k);
        c.beginPath(); c.arc(n.x, n.y, r + 4, 0, Math.PI * 2); c.stroke(); c.setLineDash([]);
      }
      if (S.match && S.match.has(n.id)) {
        const found = brHits() && brHits().get(n.id);
        if (found) {   // search hits: a gold halo that grows with the number of hits
          const gr = r + 6 + Math.min(18, Math.sqrt(found) * 3), g = c.createRadialGradient(n.x, n.y, r, n.x, n.y, gr);
          g.addColorStop(0, 'rgba(255,214,90,.55)'); g.addColorStop(1, 'rgba(255,214,90,0)');
          c.fillStyle = g; c.beginPath(); c.arc(n.x, n.y, gr, 0, Math.PI * 2); c.fill();
        }
        c.strokeStyle = found ? '#ffd65a' : '#ffffff'; c.lineWidth = 2 / k; c.beginPath(); c.arc(n.x, n.y, r + 3, 0, Math.PI * 2); c.stroke();
      }
      c.globalAlpha = 1;
    }
    // names (on top, readable at any zoom)
    c.setTransform(dpr, 0, 0, dpr, 0, 0);
    c.textAlign = 'center';
    for (const n of br.nodes) {
      const h = S.hot.get(n.id), rc = S.recent.get(n.id), show = k > 1.15 || n.r > 13 || br.nodes.length <= 14 || h || rc || br.sel === n.id || br.hover === n.id || (S.near && S.near.has(n.id)) || (S.match && S.match.has(n.id));
      if (!show || (S.near && !S.near.has(n.id)) || (S.match && !S.match.has(n.id))) continue;
      const sx = n.x * k + ox, sy = (n.y + n.r) * k + oy + 15;
      const hits = brHits() && brHits().get(n.id);
      const label = (rc && !h ? '• ' : '') + brName(n.id) + (h ? ` · ${h.a.name}` : '') + (hits ? ` · ${hits} ${brHitUnit()}` : '');
      c.font = `${br.sel === n.id || br.hover === n.id ? 600 : 500} 12px 'IBM Plex Sans Thai', sans-serif`;
      const w = c.measureText(label).width + 12;
      c.fillStyle = 'rgba(6,12,26,.72)'; c.beginPath(); c.roundRect(sx - w / 2, sy - 13, w, 18, 6); c.fill();
      c.fillStyle = h ? '#ffffff' : '#dbe9ff'; c.fillText(label, sx, sy);
    }
    brAiBadges(c, k, ox, oy);
  }
  function brHit(px, py) {
    const { k, x, y } = br.view, wx = (px - x) / k, wy = (py - y) / k;
    let best = null, bd = Infinity;
    for (const n of br.nodes) { const d = Math.hypot(n.x - wx, n.y - wy); if (d < n.r + 8 / k && d < bd) { best = n; bd = d; } }
    return best;
  }
  function brSelect(id, centre) {
    br.sel = id;
    renderBrainSide();
    const n = id && br.by.get(id);
    if (n && centre) brCentre(n);
  }
  function renderBrainSide() {
    const side = $('#cmSide'), n = br.sel && br.by.get(br.sel);
    $('#cmHist').classList.toggle('on', brHist.open && !n);
    $('#cmChg').classList.toggle('on', brChg.open && !n);
    $('#cmGit').classList.toggle('on', brGit.open && !n);
    side.classList.toggle('wide', !n && !!br.ai);   // room for the code viewer
    if (n || !br.ai) side.classList.remove('thinking');
    if (!n && brImp.open && brChg.open) return renderImpactSide();
    if (!n && brGit.open) return renderGitSide();
    if (!n && brChg.open) return renderChgSide();
    if (!n && brHist.open) return renderHistSide();
    if (!n && br.ai) return renderAiSide();
    if (!n && br.search) return renderSearchSide();
    side.hidden = !n;
    if (!n) return;
    const open = new Set([...side.querySelectorAll('details.br-link[open] .br-go')].map((x) => x.dataset.node + x.closest('details').dataset.dir));
    const keep = side.dataset.node === n.id ? side.scrollTop : 0;
    side.dataset.node = n.id;
    const recent = new Map(((cm.data && cm.data.recent) || []).map((r) => [r.file, r]));
    const workers = cmFocus().filter((f) => brNodeOf(f.file) === n);
    const out = br.links.filter((l) => l.a === n.id).sort((a, b) => b.w - a.w), inn = br.links.filter((l) => l.b === n.id).sort((a, b) => b.w - a.w);
    const short = (p) => p.split('/').pop();
    const linkRow = (l, other, dir) => `<details class="br-link" data-dir="${dir}"${open.has(other.id + dir) ? ' open' : ''}><summary><button type="button" class="br-go" data-node="${esc(other.id)}" style="--c:${other.col}"><i></i>${esc(brName(other.id))}</button><span class="br-w">${l.w}${l.api ? ' <em>API</em>' : ''}</span></summary>
      <ul>${l.samples.map(([a, b]) => `<li><code>${esc(short(a))}</code> ${dir} <code>${esc(short(b))}</code></li>`).join('')}${l.w > l.samples.length ? `<li class="more">และอีก ${l.w - l.samples.length} จุด</li>` : ''}</ul></details>`;
    const chg = ((cm.data && cm.data.changes) || []).filter((c) => c.files.some((f) => brNodeOf(f.file) === n));
    side.innerHTML = (brChg.open ? '<button type="button" class="br-back">← การเปลี่ยนแปลง</button>' : br.ai ? '<button type="button" class="br-back">← คำตอบ AI</button>' : br.search ? `<button type="button" class="br-back">← ผลค้นหา "${esc(br.search.q)}"</button>` : '') + `<div class="br-head"><span class="br-dot" style="--c:${n.col}"></span><div><h3>${esc(brName(n.id))}</h3><small>${esc(n.id || '(ราก)')}</small></div><button type="button" class="br-x" aria-label="ปิด">✕</button></div>
      <p class="br-meta">${n.files} ไฟล์ · ${cmSize(n.size)} · ใช้ส่วนอื่น ${out.length} · ถูกใช้โดย ${inn.length}</p>
      ${workers.map((f) => `<div class="br-work" style="--ag:${esc(f.a.look.shirt)}">${av(f.a.id, 'av sm') || ''}<b>${esc(f.a.name)}</b> ${f.edit ? 'กำลังแก้' : 'กำลังอ่าน'} <code>${esc(short(f.file))}</code></div>`).join('')}
      ${chg.length ? `<h4>แก้ล่าสุดในส่วนนี้ <small>3 วัน</small></h4><ul class="chg-mini">${chg.slice(0, 6).map((c) => `<li><button type="button" class="chg-go" data-chg-open="${esc(c.key)}" style="--ag:${esc(chgShirt(c))}"><b>${c.ticket ? `#${c.ticket.no} ` : ''}${esc(c.topic || 'ไม่มีหัวข้อ')}</b><small>${esc(c.agents.map(agentName).join(', '))} · ${esc(ago(c.ts))} · ${c.files.filter((f) => brNodeOf(f.file) === n).length} ไฟล์</small></button></li>`).join('')}</ul>` : ''}
      ${out.length ? `<h4>เรียกใช้ส่วนอื่น →</h4>${out.map((l) => linkRow(l, l.B, '→')).join('')}` : ''}
      ${inn.length ? `<h4>← ถูกใช้โดย</h4>${inn.map((l) => linkRow(l, l.A, '←')).join('')}` : ''}
      ${!out.length && !inn.length ? '<p class="br-none">ส่วนนี้ไม่ได้เชื่อมกับส่วนอื่น</p>' : ''}
      <h4>ไฟล์ <small>เรียงตามความเชื่อมโยง</small></h4>
      <ul class="br-files">${n.top.map((f) => { const rc = recent.get(f.p), who = rc && state.agents.get(rc.agentId); return `<li><button type="button" class="br-file" data-file="${esc(f.p)}" title="${esc(f.p)}${rc ? ' · กดดู diff' : ' · กดเพื่อคัดลอก path'}"><i style="background:${cmLang(f.p)[1]}"></i><span>${esc(short(f.p))}</span>${rc ? `<em style="--ag:${who ? esc(who.look.shirt) : '#ffc845'}">${esc(who ? who.name : '')} แก้</em>` : ''}<small>ใช้ ${f.out} · ถูกใช้ ${f.in}</small></button></li>`; }).join('')}</ul>
      ${n.files > n.top.length ? `<p class="br-none">และไฟล์อื่นอีก ${n.files - n.top.length} ไฟล์</p>` : ''}`;
    side.querySelectorAll('details.br-link').forEach((d) => d.querySelector('.br-go').addEventListener('click', (e) => { e.preventDefault(); brSelect(e.currentTarget.dataset.node, true); }));
    side.querySelector('.br-x').addEventListener('click', () => brSelect(null));
    if (side.querySelector('.br-back')) side.querySelector('.br-back').addEventListener('click', () => brSelect(null));
    side.scrollTop = keep;
  }
  function renderSearchSide() {
    const side = $('#cmSide'), S = br.search;
    side.hidden = false;
    side.dataset.node = '';
    const re = new RegExp(S.q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), /[A-Z]/.test(S.q) ? 'g' : 'gi');
    const mark = (t) => esc(t).replace(new RegExp(re.source.replace(/&/g, '&amp;').replace(/</g, '&lt;'), re.flags), (m) => `<mark>${m}</mark>`);
    const local = !state.client || state.client.local;
    const head = `<div class="br-head"><span class="br-dot" style="--c:#ffd65a"></span><div><h3>ค้นหา "${esc(S.q)}"</h3><small>${S.busy ? 'กำลังค้นในโค้ด…' : `${S.total} จุด ใน ${S.nfiles} ไฟล์${S.nfiles > S.files.length ? ` (แสดง ${S.files.length})` : ''}`}</small></div><button type="button" class="br-x" aria-label="ล้างการค้นหา">✕</button></div>`;
    const defs = S.files.flatMap((f) => f.hits.filter((h) => h.def).map((h) => ({ f, h })));
    const hitRow = (f, h) => `<li><button type="button" class="br-hit" data-file="${esc(f.p)}" data-line="${h.line}" title="${local ? 'เปิดแก้ในแอปที่บรรทัดนี้' : 'คัดลอกตำแหน่ง'}"><span class="ln">${h.def ? '★ ' : ''}L${h.line}</span><span class="fn">${h.fn ? esc(h.fn) : '<i>นอก function</i>'}</span><code>${mark(h.text)}</code></button></li>`;
    side.innerHTML = head + (S.busy && !S.files.length ? '' : !S.files.length ? `<div class="br-askcta"><span class="br-orb" style="--mc:#a58bff">${brModelIcon('sonnet')}</span><b>ไม่เจอ "${esc(S.q)}" ในโค้ด</b><small>ให้ AI อ่านโค้ดแล้วหาส่วนที่เกี่ยวข้องแทน ถามเป็นประโยคได้เลย ใช้เวลาราวครึ่งนาที</small><button type="button" class="cq-ask" data-askai="1">ให้ AI ช่วยค้น</button></div>`
      : (defs.length ? `<h4>★ ประกาศไว้ที่</h4><ul class="br-hits">${defs.map(({ f, h }) => hitRow(f, { ...h, fn: f.p.split('/').pop() + (h.fn ? ` · ${h.fn}` : '') })).join('')}</ul>` : '')
      + `<h4>ไฟล์ที่เกี่ยวข้อง</h4>` + S.files.map((f) => {
        const n = brNodeOf(f.p);
        return `<div class="br-sfile"><button type="button" class="br-go" data-node="${esc(n ? n.id : '')}" style="--c:${n ? n.col : '#8d9bb8'}"><i></i>${esc(f.p.split('/').pop())}</button><span class="br-w">${f.count}</span><small>${esc(f.p)}</small>
          <ul class="br-hits">${f.hits.filter((h) => !h.def).map((h) => hitRow(f, h)).join('')}${f.count > f.hits.length ? `<li class="more">และอีก ${f.count - f.hits.length} จุด</li>` : ''}</ul></div>`;
      }).join(''));
    side.querySelector('.br-x').addEventListener('click', () => { br.q = ''; brClearSearch(); });
  }
  function brClearSearch() { br.q = ''; br.search = null; br.sseq++; renderBrainSide(); }
  async function brSearch(q) {
    br.q = q;
    const my = ++br.sseq;
    br.sel = null;
    br.search = { q, busy: true, files: [], total: 0, nfiles: 0, byNode: new Map() };
    renderBrainSide();
    const res = await Promise.race([requestDir({ t: 'code-search', q }), new Promise((ok) => setTimeout(() => ok(null), 20000))]);
    if (my !== br.sseq) return;
    if (!res || !res.files) { br.search = { q, busy: false, files: [], total: 0, nfiles: 0, byNode: new Map() }; renderBrainSide(); toast('ค้นในโค้ดไม่สำเร็จ ถ้าเพิ่งอัปเดตแอป รอเซิร์ฟเวอร์เริ่มใหม่สักครู่', 'error'); return; }
    const byNode = new Map();
    for (const f of res.files) { const n = brNodeOf(f.p); if (n) byNode.set(n.id, (byNode.get(n.id) || 0) + f.count); }
    br.search = { ...res, busy: false, byNode };
    renderBrainSide();
  }
  /* ---- ask the brain: Claude reads the code and answers with places you can open ---- */
  const BR_MODELS = {
    haiku: { name: 'Haiku', col: '#4fe3c1' },
    sonnet: { name: 'Sonnet', col: '#a58bff' },
    opus: { name: 'Opus', col: '#ffc845' },
  };
  const brChgOn = () => brChg.open && !br.sel && brChg.byNode && brChg.byNode.size;
  const brGitOn = () => brGit.open && !br.sel && brGit.byNode && brGit.byNode.size;
  const brHitUnit = () => (brImpOn() || brChgOn() || brGitOn() ? 'ไฟล์' : 'จุด');
  const brHits = () => (brImpOn() ? brImp.byNode : brGitOn() ? brGit.byNode : brChgOn() ? brChg.byNode : br.ai && br.ai.byNode && br.ai.byNode.size ? br.ai.byNode : br.search && br.search.byNode && br.search.byNode.size ? br.search.byNode : null);
  // which system (api / web) and folder a file lives in, so long paths read at a glance
  function brWhere(file) {
    const n = brNodeOf(file), pkg = n ? n.pkg : file.split('/')[0];
    const inPkg = pkg && file.startsWith(pkg + '/') ? file.slice(pkg.length + 1) : file;
    const parts = inPkg.split('/'), name = parts.pop();
    const tag = /api|server|backend/i.test(pkg) ? 'API' : /web|front|client|ui|app/i.test(pkg) ? 'WEB' : (pkg.split('/').pop() || 'root').slice(0, 10);
    return { tag, pkg, col: n ? n.col : '#8d9bb8', dirs: parts.filter((p) => !/^(src|app)$/.test(p)), name, node: n };
  }
  function brAsk(q = br.q || '') {
    q = q.trim();
    br.q = q;
    if (q.length < 3) { toast('พิมพ์สิ่งที่อยากหาก่อน เช่น "หลัง gate in แล้วไปเรียก suggest ตัวไหน"', 'error'); $('#cmDevText').focus(); return; }
    if (br.ai && br.ai.busy) send({ t: 'brain-stop', id: br.ai.reqId });
    const model = 'sonnet', reqId = 'b' + Date.now().toString(36), topic = (br.ai && br.ai.topic) || '';
    clearTimeout(br.stimer);
    br.search = null; br.sel = null; brHist.open = false; brChg.open = false; brGit.open = false;
    br.ai = { q, model, reqId, topic, busy: true, steps: [], text: '', refs: [], byNode: new Map(), visited: new Map(), reading: null, path: [], open: new Set(), snips: new Map(), t0: Date.now() };
    if (!send({ t: 'brain-ask', q, model, reqId, topic })) { br.ai = null; return; }
    renderBrainSide();
  }
  function onBrainStep(msg) {
    const A = br.ai;
    if (!A || A.reqId !== msg.reqId) return;
    A.steps.push(msg.text);
    const n = msg.file && brNodeOf(msg.file);
    if (n) { A.reading = { id: n.id, t: performance.now() }; A.visited.set(n.id, (A.visited.get(n.id) || 0) + 1); }
    if (!br.sel) renderBrainSide();
  }
  function onBrainAnswer(msg) {
    const A = br.ai;
    if (!A || A.reqId !== msg.reqId) return;
    const byNode = new Map(), path = [];
    for (const r of msg.refs || []) {
      const n = brNodeOf(r.file);
      if (!n) continue;
      byNode.set(n.id, (byNode.get(n.id) || 0) + 1);
      if (path[path.length - 1] !== n.id) path.push(n.id);
    }
    Object.assign(A, { entryId: msg.entryId || null, topic: msg.topic || A.topic || '', busy: false, text: msg.text || '', refs: msg.refs || [], error: msg.error || '', cost: msg.cost || 0, byNode, path, reading: null, secs: Math.round((Date.now() - A.t0) / 1000) });
    if (msg.entryId) loadBrainHistory();
    if (A.refs.length) { A.open.add(0); brSnip(0); }
    if (!br.sel) renderBrainSide();
  }
  async function brSnip(i) {
    const A = br.ai, r = A && A.refs[i];
    if (!r || A.snips.has(i)) return;
    A.snips.set(i, null);
    const res = await requestDir({ t: 'code-snippet', file: r.file, from: r.from, to: r.to });
    if (br.ai !== A) return;
    A.snips.set(i, res && res.lines ? res : { error: true });
    if (!br.sel) renderBrainSide();
  }
  // open a reference card and bring it into view (from a [1] in the answer or a file name in it)
  function brGoRef(i) {
    const A = br.ai;
    if (!A || !A.refs[i]) return;
    A.open.add(i);
    A.flash = { i, until: Date.now() + 1200 };
    brSnip(i);
    renderBrainSide();
    const li = $(`#cmSide .br-step[data-i="${i}"]`);
    // jump straight there: a smooth scroll gets cut short when the code arrives and the panel redraws
    if (li) { const side = $('#cmSide'); side.scrollTop += li.getBoundingClientRect().top - side.getBoundingClientRect().top - 12; li.classList.add('flash'); }
    const n = brNodeOf(A.refs[i].file);
    if (n) A.focus = { id: n.id, t: performance.now() };
  }
  // the answer with its citations made clickable: [#2] becomes a chip, a file or function name in code jumps to its card
  function brAnswerHTML(A) {
    let h = md(A.text).replace(/\[#?(\d{1,2})\]/g, (all, d) => (A.refs[d - 1] ? `<button type="button" class="br-cite" data-go="${d - 1}" style="--sc:${brWhere(A.refs[d - 1].file).col}">${d}</button>` : all));
    h = h.replace(/<code>([^<]{2,120})<\/code>/g, (all, txt) => {
      const t = txt.replace(/&amp;/g, '&').toLowerCase(), base = t.split(':')[0].split('/').pop();
      let i = base.includes('.') ? A.refs.findIndex((r) => r.file.toLowerCase().endsWith('/' + base) || r.file.toLowerCase() === base) : -1;
      if (i < 0) i = A.refs.findIndex((r) => r.fn && (r.fn.toLowerCase() === t || r.fn.toLowerCase().split(/[\s.(]/).includes(t)));
      return i >= 0 ? `<code class="br-cref" data-go="${i}">${txt}</code>` : all;
    });
    return h;
  }
  const BR_KW = new Set('const let var function return if else for while do await async import from export default class new this super try catch finally throw true false null undefined interface type enum extends implements public private protected readonly static abstract def self None True False elif lambda pass raise with as switch case break continue of in typeof instanceof void yield get set namespace using func package struct'.split(' '));
  function brHl(line, file) {
    const py = /\.py$/i.test(file), re = py ? /(#.*$)|('(?:\\.|[^'\\])*'|"(?:\\.|[^"\\])*")|\b([A-Za-z_]\w*)\b(?=(\s*\()?)|\b(\d+(?:\.\d+)?)\b/g
      : /(\/\/.*$|\/\*.*?\*\/|<!--.*?-->)|('(?:\\.|[^'\\])*'|"(?:\\.|[^"\\])*"|`(?:\\.|[^`\\])*`)|\b([A-Za-z_$][\w$]*)\b(?=(\s*\()?)|\b(\d+(?:\.\d+)?)\b/g;
    let out = '', last = 0, m;
    while ((m = re.exec(line))) {
      out += esc(line.slice(last, m.index));
      const cls = m[1] ? 'c' : m[2] ? 's' : m[3] ? (BR_KW.has(m[3]) ? 'k' : m[4] !== undefined && m[4] !== '' ? 'f' : /^[A-Z]/.test(m[3]) ? 't' : 'v') : m[5] ? 'n' : '';
      out += cls ? `<b class="t${cls}">${esc(m[0])}</b>` : esc(m[0]);
      last = re.lastIndex;
      if (m[0] === '') re.lastIndex++;
    }
    return out + esc(line.slice(last));
  }
  const brCodeHTML = (sn) => `<pre data-code-file="${esc(sn.file || '')}"><code class="cl-wrap">${sn.lines.map((l, k) => { const ln = sn.start + k, on = ln >= sn.from && ln <= sn.to; return `<span class="cl${on ? ' on' : ''}"${ln === sn.from ? ' data-first="1"' : ''}><i>${ln}</i>${brHl(l, sn.file) || ' '}</span>`; }).join('')}</code></pre>`;
  // the big code viewer over the map
  async function brOpenCode(i) {
    const A = br.ai, r = A && A.refs[i];
    if (!r) return;
    const box = $('#cmCode'), w = brWhere(r.file), local = !state.client || state.client.local;
    box.hidden = false;
    box.style.setProperty('--sc', w.col);
    box.innerHTML = `<div class="cv-head"><span class="br-num">${i + 1}</span><div class="cv-t"><span class="br-loc"><span class="br-tag">${esc(w.tag)}</span>${w.dirs.map((d) => `<span class="br-dir">${esc(d)}</span>`).join('<i class="br-sep">›</i>')}</span><b class="br-fname">${esc(w.name)}<em>:${r.from}${r.to > r.from ? `–${r.to}` : ''}</em></b>${r.fn && r.fn !== '-' ? `<span class="br-fn">${esc(r.fn)}</span>` : ''}</div>
      <span class="spacer"></span><button type="button" class="btn small ghost" data-cv="prev" ${i ? '' : 'disabled'}>ก่อนหน้า</button><button type="button" class="btn small ghost" data-cv="next" ${i < A.refs.length - 1 ? '' : 'disabled'}>ถัดไป ›</button>${local ? '<button type="button" class="btn small" data-cv="open">แก้ในแอป</button>' : ''}<button type="button" class="br-x" data-cv="close" aria-label="ปิด">✕</button></div>
      ${r.note ? `<p class="cv-note">${esc(r.note)}</p>` : ''}<div class="cv-body"><div class="br-code loading">กำลังโหลดโค้ด…</div></div>`;
    box.dataset.i = String(i);
    const res = await requestDir({ t: 'code-snippet', file: r.file, from: r.from, to: r.to, ctx: 60 });
    if (box.hidden || box.dataset.i !== String(i)) return;
    box.querySelector('.cv-body').innerHTML = res && res.lines ? `<div class="br-code big">${brCodeHTML(res)}</div>` : '<div class="br-code loading">เปิดไฟล์นี้ไม่ได้</div>';
    const first = box.querySelector('[data-first]'), pre = box.querySelector('pre');
    if (first && pre) pre.scrollTop += first.getBoundingClientRect().top - pre.getBoundingClientRect().top - 90;
  }
  $('#cmCode').addEventListener('click', (e) => {
    const b = e.target.closest('[data-cv]');
    if (!b) return;
    const i = Number($('#cmCode').dataset.i);
    if (b.dataset.cv === 'close') $('#cmCode').hidden = true;
    else if (b.dataset.cv === 'prev') { brOpenCode(i - 1); brGoRef(i - 1); }
    else if (b.dataset.cv === 'next') { brOpenCode(i + 1); brGoRef(i + 1); }
    else if (b.dataset.cv === 'open' && br.ai) { const r = br.ai.refs[i]; edOpenFile(r.file, r.from); }
  });
  $('#codemapDialog').addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    if (!$('#cmCalBox').hidden) { e.preventDefault(); calClose(); } else if (voice.active && voice.via === 'hub') { e.preventDefault(); devStop(); renderDev(); } else if (dev.pick) { e.preventDefault(); dev.pick = false; renderDev(); } else if (!$('#cmHelpBox').hidden) { e.preventDefault(); showHandHelp(false); } else if (!$('#cmCode').hidden) { e.preventDefault(); $('#cmCode').hidden = true; }
  });
  function renderAiSide() {
    const side = $('#cmSide'), A = br.ai;
    side.hidden = false;
    side.classList.toggle('thinking', A.busy);
    const keep = side.dataset.node === 'ai:' + A.reqId ? side.scrollTop : 0;
    side.dataset.node = 'ai:' + A.reqId;
    const local = !state.client || state.client.local, M = BR_MODELS[A.model] || BR_MODELS.sonnet;
    const status = (A.busy ? `กำลังไล่อ่านโค้ด · ${A.visited.size} ส่วนที่ผ่าน` : A.error ? 'ค้นไม่สำเร็จ' : A.past ? `${A.refs.length} ตำแหน่ง · ถามเมื่อ ${ago(A.past)}` : `${A.refs.length} ตำแหน่ง · ${A.secs} วินาที${A.cost ? ` · $${A.cost.toFixed(3)}` : ''}`)
      + (A.topic ? ` · <span class="bn-tag" style="--tc:${topicCol(A.topic)}">${esc(A.topic)}</span>` : '');
    const steps = A.steps.slice(-7).map((s, i, arr) => `<li${A.busy && i === arr.length - 1 ? ' class="now"' : ''}>${esc(s)}</li>`).join('');
    const snip = (i) => {
      const sn = A.snips.get(i), r = A.refs[i];
      if (sn === undefined || sn === null) return '<div class="br-code loading">กำลังโหลดโค้ด…</div>';
      if (sn.error) return '<div class="br-code loading">เปิดไฟล์นี้ไม่ได้ (AI อาจให้ path ผิด)</div>';
      const n = brNodeOf(sn.file);
      return `<div class="br-code">${brCodeHTML(sn)}
        <div class="br-code-acts"><button type="button" class="btn small primary" data-big="${i}">⤢ ขยายดูเต็ม</button>${local ? `<button type="button" class="btn small" data-open="${i}">แก้</button>` : ''}<button type="button" class="btn small ghost" data-copy-ref="${i}">คัดลอก ${esc(r.file.split('/').pop())}:${r.from}</button>${n ? `<button type="button" class="btn small ghost" data-node-go="${esc(n.id)}">ดูบนแผนผัง</button>` : ''}</div></div>`;
    };
    // the route across systems, e.g. WEB → API
    const tags = [];
    for (const r of A.refs) { const w = brWhere(r.file); if (!tags.length || tags[tags.length - 1].tag !== w.tag) tags.push(w); }
    let flow = '';
    A.refs.forEach((r, i) => {
      const w = brWhere(r.file), prev = i && brWhere(A.refs[i - 1].file);
      if (prev && prev.tag !== w.tag) flow += `<li class="br-hop"><span style="--sc:${prev.col}">${esc(prev.tag)}</span>เรียกต่อไป<span style="--sc:${w.col}">${esc(w.tag)}</span></li>`;
      flow += `<li class="br-step${A.open.has(i) ? ' open' : ''}${A.flash && A.flash.i === i && Date.now() < A.flash.until ? ' flash' : ''}" data-i="${i}" style="--sc:${w.col}"><button type="button" class="br-ref" data-ref="${i}">
        <span class="br-num">${i + 1}</span>
        <span class="br-loc"><span class="br-tag">${esc(w.tag)}</span>${w.dirs.map((d) => `<span class="br-dir">${esc(d)}</span>`).join('<i class="br-sep">›</i>')}</span>
        <span class="br-fname">${esc(w.name)}<em>:${r.from}${r.to > r.from ? `–${r.to}` : ''}</em></span>
        ${r.fn && r.fn !== '-' ? `<span class="br-fn">${esc(r.fn)}</span>` : ''}${r.note ? `<span class="br-nt">${esc(r.note)}</span>` : ''}
      </button>${A.open.has(i) ? snip(i) : ''}</li>`;
    });
    // keep typing in the note box when the panel redraws
    const act = document.activeElement, actSel = act && side.contains(act) && (act.classList.contains('br-note') ? '.br-note' : act.classList.contains('br-topic') ? '.br-topic' : null), actPos = actSel ? [act.selectionStart, act.selectionEnd] : null;
    side.innerHTML = `<div class="br-head ai" style="--mc:${M.col}"><span class="br-orb">${brModelIcon('sonnet')}</span><div><h3>${esc(A.q)}</h3><small>${status}</small></div>${A.busy ? '<button type="button" class="btn small ghost" data-ai="stop">หยุด</button>' : ''}<button type="button" class="br-x" data-ai="clear" aria-label="ปิด">✕</button></div>`
      + (A.busy ? `<ul class="br-steps">${steps || '<li class="now">เริ่มอ่านโปรเจกต์</li>'}</ul>` : steps ? `<details class="br-steps-d"><summary>ดูขั้นตอนที่ AI ค้น (${A.steps.length})</summary><ul class="br-steps">${A.steps.map((s) => `<li>${esc(s)}</li>`).join('')}</ul></details>` : '')
      + (A.error ? `<p class="br-err">${esc(A.error)}</p>` : '')
      + (tags.length > 1 ? `<div class="br-route">${tags.map((w) => `<span style="--sc:${w.col}">${esc(w.tag)}</span>`).join('<i>→</i>')}</div>` : '')
      + (A.text ? `<div class="br-answer">${brAnswerHTML(A)}</div>` : '')
      + (A.entryId && !A.busy ? brNotesHTML(A) : '')
      + (A.refs.length ? `<h4>เส้นทางในโค้ด <small>กดแต่ละขั้นเพื่อดูโค้ด</small></h4><ol class="br-flow">${flow}</ol>` : '');
    side.scrollTop = keep;
    if (actSel) { const el = side.querySelector(actSel); if (el) { el.focus(); el.setSelectionRange(...actPos); } }
  }
  function brModelIcon(m) {
    if (m === 'haiku') return '<svg viewBox="0 0 24 24"><path d="M5 19c0-8.5 5.5-13.5 14-14-.5 8.5-5.5 14-14 14Zm0 0 7.5-7.5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>';
    if (m === 'opus') return '<svg viewBox="0 0 24 24"><path d="m4 17-1.2-9 5.2 4 4-7 4 7 5.2-4L20 17Zm0 3h16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>';
    return '<svg viewBox="0 0 24 24"><path d="m12 3 1.9 5.6L19.5 10.5l-5.6 1.9L12 18l-1.9-5.6L4.5 10.5l5.6-1.9Z" fill="currentColor"/><path d="m18.5 15.5.7 2 2 .7-2 .7-.7 2-.7-2-2-.7 2-.7Z" fill="currentColor"/></svg>';
  }
  // on the map: where the AI is reading right now, everywhere it has been, and the route of the answer
  function brDrawAi(c, t, k, now) {
    const A = br.ai;
    if (!A) return;
    for (const [id] of A.visited) {
      const n = br.by.get(id);
      if (!n || (A.byNode.size && !A.busy)) continue;
      c.strokeStyle = 'rgba(110,235,255,.5)'; c.lineWidth = 1.4 / k;
      c.beginPath(); c.arc(n.x, n.y, n.r + 5, 0, Math.PI * 2); c.stroke();
    }
    if (A.busy && A.reading) {
      const n = br.by.get(A.reading.id);
      if (n) for (let w = 0; w < 3; w++) {
        const ph = ((now - A.reading.t) / 1400 + w / 3) % 1;
        c.strokeStyle = `rgba(110,235,255,${0.8 * (1 - ph)})`; c.lineWidth = 2 / k;
        c.beginPath(); c.arc(n.x, n.y, n.r + 4 + ph * 46, 0, Math.PI * 2); c.stroke();
      }
    }
    if (A.path.length > 1) {   // the answer's route, drawn as a moving golden thread
      c.save();
      c.lineWidth = 3.2 / k; c.lineCap = 'round';
      c.setLineDash([10 / k, 8 / k]); c.lineDashOffset = -t * 40 / k;
      for (let i = 0; i < A.path.length - 1; i++) {
        const a = br.by.get(A.path[i]), b = br.by.get(A.path[i + 1]);
        if (!a || !b) continue;
        const mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2, dx = b.x - a.x, dy = b.y - a.y;
        const g = c.createLinearGradient(a.x, a.y, b.x, b.y);
        g.addColorStop(0, '#ffd65a'); g.addColorStop(1, '#ff7ad9');
        c.strokeStyle = g; c.shadowColor = '#ffcf6a'; c.shadowBlur = 10;
        c.beginPath(); c.moveTo(a.x, a.y); c.quadraticCurveTo(mx - dy * 0.18, my + dx * 0.18, b.x, b.y); c.stroke();
      }
      c.restore();
    }
    if (A.focus && now - A.focus.t < 1600) {
      const n = br.by.get(A.focus.id), ph = (now - A.focus.t) / 1600;
      if (n) { c.strokeStyle = `rgba(255,255,255,${1 - ph})`; c.lineWidth = 3 / k; c.beginPath(); c.arc(n.x, n.y, n.r + 6 + ph * 30, 0, Math.PI * 2); c.stroke(); }
    }
  }
  // step numbers next to the parts on the route
  function brAiBadges(c, k, ox, oy) {
    const A = br.ai;
    if (!A || !A.refs.length || A.busy) return;
    const first = new Map();
    A.refs.forEach((r, i) => { const n = brNodeOf(r.file); if (n && !first.has(n.id)) first.set(n.id, []); if (n) first.get(n.id).push(i + 1); });
    c.font = "700 11px 'IBM Plex Sans Thai', sans-serif"; c.textAlign = 'center'; c.textBaseline = 'middle';
    for (const [id, nums] of first) {
      const n = br.by.get(id);
      if (!n) continue;
      const sx = (n.x + n.r * 0.72) * k + ox + 5, sy = (n.y - n.r * 0.72) * k + oy - 5, R = 10;
      if (nums.length > 1) { c.fillStyle = 'rgba(255,214,90,.45)'; c.beginPath(); c.arc(sx + 4, sy - 3, R, 0, Math.PI * 2); c.fill(); }
      c.fillStyle = '#ffd65a'; c.shadowColor = 'rgba(255,200,80,.7)'; c.shadowBlur = 8;
      c.beginPath(); c.arc(sx, sy, R, 0, Math.PI * 2); c.fill();
      c.shadowBlur = 0; c.strokeStyle = '#0c1528'; c.lineWidth = 2; c.stroke();
      c.fillStyle = '#2a1d00'; c.fillText(String(nums[0]), sx, sy + 0.5);
    }
    c.textBaseline = 'alphabetic';
  }
  $('#cmSide').addEventListener('click', (ev) => {
    const A = br.ai;
    const act = ev.target.closest('[data-ai]');
    if (act && A) {
      if (A.busy) send({ t: 'brain-stop', id: A.reqId });
      if (act.dataset.ai === 'stop') { A.busy = false; A.error = 'หยุดแล้ว'; A.secs = Math.round((Date.now() - A.t0) / 1000); } else br.ai = null;
      renderBrainSide();
      return;
    }
    const cite = ev.target.closest('[data-go]');
    if (cite && A) { brGoRef(Number(cite.dataset.go)); return; }
    const ref = ev.target.closest('.br-ref');
    if (ref && A) { const i = Number(ref.dataset.ref); if (A.open.has(i)) A.open.delete(i); else { A.open.add(i); brSnip(i); const n = brNodeOf(A.refs[i].file); if (n) A.focus = { id: n.id, t: performance.now() }; } renderBrainSide(); return; }
    const big = ev.target.closest('[data-big]');
    if (big && A) { brOpenCode(Number(big.dataset.big)); return; }
    const op = ev.target.closest('[data-open]');
    if (op && A) { const r = A.refs[Number(op.dataset.open)]; edOpenFile(r.file, r.from); return; }
    const cp = ev.target.closest('[data-copy-ref]');
    if (cp && A) { const r = A.refs[Number(cp.dataset.copyRef)]; copyText(`${r.file}:${r.from}`); return; }
    const go = ev.target.closest('[data-node-go]');
    if (go && br.by.has(go.dataset.nodeGo)) brSelect(go.dataset.nodeGo, true);
  });
  /* ---- history of questions to the brain: topics and notes, reopen without asking again ---- */
  const brHist = { open: false, items: [], q: '', shut: new Set(), timer: 0 };
  const topicCol = (t) => `hsl(${pjHue(t || '-')} 75% 65%)`;
  async function loadBrainHistory() {
    const res = await requestDir({ t: 'brain-history' });
    if (res && res.items) brHist.items = res.items;
    if (brHist.open && !br.sel) renderBrainSide();
  }
  function openBrainHistory() {
    brHist.open = !brHist.open;
    brChg.open = false; brGit.open = false;
    br.sel = null;
    renderBrainSide();
    if (brHist.open) loadBrainHistory();
  }
  async function openBrainEntry(id) {
    const res = await requestDir({ t: 'brain-entry', id });
    const e = res && res.entry;
    if (!e) { toast('ไม่พบรายการนี้แล้ว', 'error'); return; }
    const byNode = new Map(), path = [];
    for (const r of e.refs || []) { const n = brNodeOf(r.file); if (!n) continue; byNode.set(n.id, (byNode.get(n.id) || 0) + 1); if (path[path.length - 1] !== n.id) path.push(n.id); }
    br.search = null; br.sel = null; brHist.open = false; brChg.open = false; brGit.open = false;
    br.ai = { q: e.q, model: e.model, reqId: e.id, entryId: e.id, topic: e.topic || '', note: e.note || '', busy: false, steps: [], text: e.text || '', refs: e.refs || [], cost: e.cost || 0, byNode, path, visited: new Map(), open: new Set(), snips: new Map(), t0: e.ts, secs: 0, past: e.ts };
    if (br.ai.refs.length) { br.ai.open.add(0); brSnip(0); }
    br.q = e.q;
    renderBrainSide();
  }
  function renderHistSide() {
    const side = $('#cmSide');
    side.hidden = false;
    side.classList.add('wide');
    side.classList.remove('thinking');
    const keep = side.dataset.node === 'hist' ? side.scrollTop : 0;
    side.dataset.node = 'hist';
    const q = brHist.q.trim().toLowerCase();
    const list = brHist.items.filter((e) => !q || `${e.q} ${e.topic} ${e.note} ${e.files.join(' ')}`.toLowerCase().includes(q));
    const groups = new Map();
    for (const e of list) { const k = e.topic || ''; if (!groups.has(k)) groups.set(k, []); groups.get(k).push(e); }
    const order = [...groups.keys()].sort((a, b) => (a === '') - (b === '') || groups.get(b)[0].ts - groups.get(a)[0].ts);
    const item = (e) => `<li><button type="button" class="bh-item" data-entry="${esc(e.id)}"><span class="bh-q">${esc(e.q)}</span>
      <span class="bh-meta">${esc(ago(e.ts))} · ${e.refs} ตำแหน่ง</span>
      ${e.note ? `<span class="bh-note">${esc(e.note)}</span>` : ''}</button></li>`;
    side.innerHTML = `<div class="br-head"><span class="br-orb hist">${ic('clock')}</span><div><h3>ประวัติที่ถาม AI</h3><small>${brHist.items.length} คำถาม · ${[...new Set(brHist.items.map((e) => e.topic).filter(Boolean))].length} เรื่อง</small></div><button type="button" class="br-x" data-hist="close" aria-label="ปิด">✕</button></div>
      <input type="search" class="bh-filter" placeholder="หาในประวัติ คำถาม เรื่อง โน้ต หรือชื่อไฟล์" value="${esc(brHist.q)}">
      ${!brHist.items.length ? '<p class="br-none">ยังไม่มีประวัติ ลองพิมพ์คำถามแล้วกด "ถาม AI" คำตอบจะถูกเก็บไว้ที่นี่</p>' : !list.length ? '<p class="br-none">ไม่เจอในประวัติ</p>' : ''}
      ${order.map((k) => `<section class="bh-group${brHist.shut.has(k) ? ' shut' : ''}" style="--tc:${k ? topicCol(k) : '#8d9bb8'}">
        <button type="button" class="bh-gh" data-topic="${esc(k)}"><i></i><b>${k ? esc(k) : 'ยังไม่ได้จัดเรื่อง'}</b><span>${groups.get(k).length}</span><em>▾</em></button>
        <ul>${groups.get(k).map(item).join('')}</ul></section>`).join('')}`;
    side.scrollTop = keep;
  }
  // topic and note under an answer; saved as you type
  function brNotesHTML(A) {
    const topics = [...new Set(brHist.items.map((e) => e.topic).filter(Boolean))];
    return `<div class="br-notes" style="--tc:${A.topic ? topicCol(A.topic) : '#8d9bb8'}">
      <div class="bn-row"><span class="bn-l">เรื่อง</span><input class="br-topic" list="brTopics" maxlength="60" placeholder="เช่น Gate In flow, ระบบ Suggest Location" value="${esc(A.topic || '')}"><datalist id="brTopics">${topics.map((t) => `<option value="${esc(t)}">`).join('')}</datalist></div>
      <textarea class="br-note" rows="2" maxlength="4000" placeholder="โน้ตของคุณ เช่น เกี่ยวกับ ticket ไหน ต้องแก้อะไรต่อ">${esc(A.note || '')}</textarea>
      <div class="bn-foot"><small class="bn-st">${A.saved ? 'บันทึกแล้ว' : 'เก็บในประวัติแล้ว ใส่เรื่องเพื่อจัดกลุ่มกับคำถามอื่น'}</small><button type="button" class="btn small ghost danger" data-hist="delete">ลบจากประวัติ</button></div></div>`;
  }
  function brSaveNote() {
    const A = br.ai;
    if (!A || !A.entryId) return;
    clearTimeout(brHist.timer);
    brHist.timer = setTimeout(async () => {
      await requestDir({ t: 'brain-entry-edit', id: A.entryId, patch: { topic: A.topic, note: A.note } });
      A.saved = true;
      const st = $('#cmSide .bn-st');
      if (st) st.textContent = 'บันทึกแล้ว';
      const it = brHist.items.find((e) => e.id === A.entryId);
      if (it) { it.topic = A.topic; it.note = A.note.slice(0, 140); }
    }, 600);
  }
  $('#cmHist').addEventListener('click', openBrainHistory);

  /* ---- review what changed lately, one card per topic (a ticket, or a chat's [[LOG]] title): its files with their diffs, approve or send back ---- */
  const chgShirt = (c) => { const a = state.agents.get(c.agents[0]); return a ? a.look.shirt : '#ffc845'; };
  const chgByKey = (k) => ((cm.data && cm.data.changes) || []).find((c) => c.key === k);
  // "seen" ticks are this browser's own: a file edited again after the tick counts as unseen
  const chgSeen = (() => { try { return JSON.parse(localStorage.getItem('ao.chgSeen') || '{}') || {}; } catch { return {}; } })();
  const isSeen = (c, f) => (chgSeen[`${c.key}|${f.file}`] || 0) >= f.ts;
  function markSeen(c, files, on) {
    for (const f of files) { if (on) chgSeen[`${c.key}|${f.file}`] = f.ts; else delete chgSeen[`${c.key}|${f.file}`]; }
    const old = Date.now() - 5 * 86400000;
    for (const k in chgSeen) if (chgSeen[k] < old) delete chgSeen[k];
    try { localStorage.setItem('ao.chgSeen', JSON.stringify(chgSeen)); } catch {}
  }
  const chgTicket = (c) => (c.ticket && state.tickets.get(c.ticket.id)) || null;
  const chgWaits = (c) => { const t = chgTicket(c); return t ? t.status === 'review' || t.status === 'blocked' || c.files.some((f) => !isSeen(c, f)) : c.files.some((f) => !isSeen(c, f)); };
  // the files git has staged / still changed (from the last git-status), or null before it loads
  const gitSets = () => {
    if (!brGit.data) return null;
    const staged = new Set(), changed = new Set();
    for (const r of brGit.data.repos) { r.staged.forEach((f) => staged.add(f.file)); r.changes.forEach((f) => changed.add(f.file)); }
    return { staged, changed };
  };
  function openChanges(focus) {
    brImp.open = false;
    brChg.open = focus !== undefined || !brChg.open;
    brGit.open = false;
    brChg.focus = focus || null;
    brHist.open = false;
    br.sel = null;
    renderBrainSide();
    if (brChg.open) loadGit();   // which of the topics' files are staged already
    if (brChg.open && focus) { const el = $(`#cmSide [data-chg="${CSS.escape(focus)}"]`); if (el) el.scrollIntoView({ block: 'nearest' }); }
  }
  // one file of a topic, inline: its hunks from every run of the topic, oldest first
  async function chgLoadDiff(c, f) {
    const id = `${c.key}|${f.file}|${f.ts}`;
    if (brChg.diffs.has(id)) return;
    brChg.diffs.set(id, null);
    const r = await requestDir({ t: 'diff-get', taskIds: f.taskIds });
    const sets = ((r && r.sets) || []).filter((s) => s.items.some((i) => i.rel === f.file));
    const many = sets.length > 1;
    brChg.diffs.set(id, sets.length ? sets.map((s) => {
      const run = c.runs.find((x) => x.taskId === s.taskId);
      const items = s.items.filter((i) => i.rel === f.file);
      return (many ? `<div class="chg-runh">${esc(run ? run.label : 'รอบงาน')} · ${esc(agentName(s.agentId))} · ${esc(ago(s.ts))}</div>` : '')
        + items.flatMap((i) => i.hunks).map((h) => hunkHTML(h, f.file)).join('') + (items.some((i) => i.truncated) ? '<p class="dlg-note">ยาวเกิน แสดงบางส่วน</p>' : '');
    }).join('') : '<p class="br-none">ไม่พบ diff ของไฟล์นี้แล้ว (อาจถูกย้อนไป)</p>');
    if (brChg.open && $('#cmSide').dataset.node === 'chg') renderChgSide();
  }
  function renderChgSide() {
    const side = $('#cmSide'), list = (cm.data && cm.data.changes) || [];
    if (brChg.focus && !list.some((c) => c.key === brChg.focus)) brChg.focus = null;
    // light up what the topic in focus touched, or everything that changed
    const byNode = new Map();
    for (const c of list) {
      if (brChg.focus && c.key !== brChg.focus) continue;
      for (const f of c.files) { const n = brNodeOf(f.file); if (n) byNode.set(n.id, (byNode.get(n.id) || 0) + 1); }
    }
    brChg.byNode = byNode;
    side.hidden = false;
    side.classList.add('wide');
    side.classList.remove('thinking');
    const keep = side.dataset.node === 'chg' ? side.scrollTop : 0;
    side.dataset.node = 'chg';
    const gs = gitSets();
    const fileRow = (c, f) => {
      const n = brNodeOf(f.file), dir = f.file.split('/').slice(0, -1).join('/'), seen = isSeen(c, f), open = brChg.files.has(`${c.key}|${f.file}`);
      const diff = open && brChg.diffs.get(`${c.key}|${f.file}|${f.ts}`);
      return `<li class="chg-fi${seen ? ' seen' : ''}${open ? ' open' : ''}">
        <div class="chg-frow"><button type="button" class="chg-tick" data-chg-seen="${esc(f.file)}" aria-pressed="${seen}" title="${seen ? 'ยกเลิกว่าดูแล้ว' : 'ติ๊กว่าดูแล้ว'}">✓</button>
        <button type="button" class="chg-file" data-chg-file="${esc(f.file)}" title="${esc(f.file)} · กดดู diff"><i style="background:${n ? n.col : '#8d9bb8'}"></i><span><b>${esc(f.file.split('/').pop())}</b>${dir ? `<small>${esc(dir)}</small>` : ''}</span>${gs && gs.staged.has(f.file) && !gs.changed.has(f.file) ? '<em class="tag git-ok" title="อยู่ใน Staged ของ git แล้ว">staged</em>' : ''}${f.shared ? '<em class="tag gray" title="ไฟล์นี้ถูกแก้ในเรื่องอื่นของรอบเดียวกันด้วย แยกรายบรรทัดไม่ได้">มีเรื่องอื่นด้วย</em>' : ''}<em><span class="plus">+${f.add}</span> <span class="minus">−${f.del}</span></em><s class="chg-chev">›</s></button></div>
        ${open ? `<div class="chg-diff">${diff || '<p class="br-none">กำลังโหลด diff…</p>'}${diff ? `<div class="chg-dacts"><button type="button" class="btn small" data-chg-next="${esc(f.file)}">${seen ? 'ปิด' : 'ดูแล้ว ไปไฟล์ถัดไป'}</button></div>` : ''}</div>` : ''}
      </li>`;
    };
    const card = (c) => {
      const on = brChg.focus === c.key, t = chgTicket(c), ask = c.ask && c.ask !== c.topic ? c.ask : '';
      const nSeen = c.files.filter((f) => isSeen(c, f)).length, all = c.files.length;
      const shown = on || c.files.length <= 6 ? c.files : c.files.slice(0, 5);
      const inGit = gs ? c.files.filter((f) => gs.staged.has(f.file) || gs.changed.has(f.file)) : [];
      const allStaged = inGit.length > 0 && inGit.every((f) => gs.staged.has(f.file) && !gs.changed.has(f.file));
      const st = t ? `<span class="chg-st st-${t.status}">${esc(STATUS[t.status] || t.status)}</span>` : '';
      const acts = t && (t.status === 'review' || t.status === 'blocked')
        ? `<button type="button" class="btn small primary" data-chg-act="approve">อนุมัติ</button><button type="button" class="btn small" data-chg-act="rework">ส่งกลับแก้</button>`
        : t ? '' : `<button type="button" class="btn small primary" data-chg-act="seenall"${nSeen === all ? ' disabled' : ''}>ตรวจแล้ว</button><button type="button" class="btn small" data-chg-act="rework">ขอให้แก้</button>`;
      return `<article class="chg${on ? ' on' : ''}${chgWaits(c) ? '' : ' ok'}" data-chg="${esc(c.key)}" style="--ag:${esc(chgShirt(c))}">
        <button type="button" class="chg-head" data-chg-focus="${esc(c.key)}" title="${on ? 'กดอีกครั้งเพื่อดูทุกเรื่อง' : 'ไฮไลต์ส่วนที่เรื่องนี้แก้บนแผนผัง'}">
          <h4 class="chg-topic">${c.ticket ? `<span class="tag">#${c.ticket.no}</span> ` : ''}${esc(c.topic || 'ไม่มีหัวข้อ')}</h4>
          <span class="chg-who">${c.agents.map((id) => av(id, 'av sm') || '').join('')}<small>${esc(c.agents.map(agentName).join(', '))} · ${esc(ago(c.ts))}${c.runs.length > 1 ? ` · ${c.runs.length} รอบ` : ''}${c.running ? ' · <em class="chg-run">กำลังทำ</em>' : ''}</small>${st}<span class="plus">+${c.add}</span><span class="minus">−${c.del}</span></span>
        </button>
        ${ask ? `<p class="chg-ask" title="${esc(ask)}">“${esc(ask)}”</p>` : ''}
        ${c.what ? `<p class="chg-what">${esc(c.what)}</p>` : ''}
        ${on && c.runs.length > 1 ? `<ol class="chg-runs">${c.runs.map((r) => `<li style="--ag:${esc((state.agents.get(r.agentId) || { look: { shirt: '#8d9bb8' } }).look.shirt)}"><b>${esc(r.label)}</b> · ${esc(agentName(r.agentId))} · ${esc(ago(r.ts))}${r.what ? `<small>${esc(r.what)}</small>` : ''}</li>`).join('')}</ol>` : ''}
        ${on && c.mixed.length ? `<p class="chg-mixed">ข้อความเดียวกันนี้มีเรื่อง ${c.mixed.map((m) => `“${esc(m)}”`).join(', ')} ด้วย</p>` : ''}
        <div class="chg-prog" title="ดูแล้ว ${nSeen} จาก ${all} ไฟล์"><i style="width:${all ? Math.round(nSeen / all * 100) : 0}%"></i></div><small class="chg-progt">ดูแล้ว ${nSeen}/${all} ไฟล์</small>
        <ul class="chg-files">${shown.map((f) => fileRow(c, f)).join('')}</ul>
        ${shown.length < c.files.length ? `<button type="button" class="linkbtn chg-more" data-chg-focus="${esc(c.key)}">และอีก ${c.files.length - shown.length} ไฟล์</button>` : ''}
        <div class="chg-acts"><button type="button" class="btn small imp-go" data-chg-act="impact" title="ดูก่อนอนุมัติ: ไฟล์ หน้าเว็บ API และเทสต์ที่เรื่องนี้กระทบ (สว่างบนแผนผัง)">ผลกระทบ</button><button type="button" class="btn small dv-go" data-chg-act="dev" title="สั่ง ${esc(agentName(t && t.assignee ? t.assignee : c.runs.length ? c.runs[0].agentId : c.agents[0]))} ทำต่อเรื่องนี้ พิมพ์หรือพูดที่แถบด้านล่าง">สั่งต่อ</button>${acts}<span class="chg-sp"></span>${list.length > 1 ? `<button type="button" class="btn small ghost${brChg.merge === c.key ? ' on' : ''}" data-chg-act="merge" title="เป็นเรื่องเดียวกับอีกการ์ด: รวมไว้ในการ์ดนั้น (Log work รวมให้ด้วย)">รวมกับ…</button>` : ''}${c.merged ? '<button type="button" class="btn small ghost" data-chg-act="unmerge" title="แยกเรื่องที่รวมเข้ามาในการ์ดนี้ออกเหมือนเดิม (ไม่รวม Log work ที่รวมไปแล้ว)">แยกที่รวมไว้</button>' : ''}${allStaged ? '<button type="button" class="btn small ghost git-on" data-chg-act="unstage" title="ทุกไฟล์ของเรื่องนี้อยู่ใน Staged แล้ว กดเพื่อเอากลับไปเป็น Changes">Staged · เอาออก</button>' : `<button type="button" class="btn small ghost" data-chg-act="stage" title="git add ทุกไฟล์ของเรื่องนี้ (ขึ้นใน Staged ของ VS Code)"${gs && !inGit.length ? ' disabled' : ''}>Stage</button>`}<button type="button" class="btn small ghost" data-chg-act="full" title="เปิด diff ทุกไฟล์ของเรื่องนี้ในหน้าต่างใหญ่">diff เต็ม</button><button type="button" class="btn small ghost danger" data-chg-act="revert"${c.running ? ' disabled' : ''} title="คืนไฟล์ของเรื่องนี้กลับเป็นแบบก่อนแก้">ย้อน</button></div>
        ${brChg.merge === c.key ? `<div class="chg-merge"><small>รวม “${esc(c.topic)}” เข้ากับเรื่อง</small>${list.filter((o) => o !== c).slice(0, 12).map((o) => `<button type="button" class="chg-into" data-chg-into="${esc(o.key)}" style="--ag:${esc(chgShirt(o))}"><b>${o.ticket ? `#${o.ticket.no} ` : ''}${esc(o.topic || 'ไม่มีหัวข้อ')}</b><small>${esc(o.agents.map(agentName).join(', '))} · ${esc(ago(o.ts))} · ${o.files.length} ไฟล์</small></button>`).join('')}</div>` : ''}
      </article>`;
    };
    const waits = list.filter(chgWaits), done = list.filter((c) => !chgWaits(c));
    const nFiles = new Set(list.flatMap((c) => c.files.map((f) => f.file))).size;
    const html = `<div class="br-head"><span class="br-orb chg">${ic('pencil')}</span><div><h3>ตรวจการเปลี่ยนแปลง 3 วัน</h3><small>${list.length} เรื่อง · ${nFiles} ไฟล์${waits.length ? ` · รอตรวจ ${waits.length} เรื่อง` : ''}</small></div><button type="button" class="br-x" data-chg-close aria-label="ปิด">✕</button></div>
      ${list.length ? `${waits.map(card).join('')}${done.length ? `<details class="chg-done"${brChg.showDone ? ' open' : ''}><summary>ตรวจแล้ว ${done.length} เรื่อง</summary>${done.map(card).join('')}</details>` : ''}${!waits.length ? '<p class="br-none">ตรวจครบทุกเรื่องแล้ว</p>' : ''}`
        : '<p class="br-none">ยังไม่มีการแก้ไฟล์ใน 3 วันที่ผ่านมา สั่งงานแล้วสิ่งที่พนักงานแก้จะขึ้นที่นี่ แยกตามเรื่อง</p>'}`;
    side.innerHTML = html;
    side.scrollTop = keep;
    $('#cmChgN').hidden = !waits.length;
    $('#cmChgN').textContent = waits.length > 99 ? '99+' : String(waits.length);
    const chip = $('#cmLive .cm-rc-n');
    if (chip) chip.textContent = `แก้ใน 3 วัน ${list.length} เรื่อง${waits.length ? ` · รอตรวจ ${waits.length}` : ''} ›`;
  }
  // a merge/unmerge answers with the whole code map, like codemap-get
  function chgSetMap(res) {
    if (!res || !res.districts) return;
    cm.data = res;
    Office.setCodeMap(res);
    if ($('#codemapDialog').open) renderCodemap();
  }
  async function chgMerge(c, into) {
    const dst = chgByKey(into);
    if (!dst || !await ask({ title: 'รวมเป็นเรื่องเดียวกัน?', text: `“${c.topic}”\nจะไปอยู่ในการ์ด “${dst.topic}”\nLog work ที่ชื่อเรื่องนี้ก็รวมให้ด้วย`, ok: 'รวมเลย' })) return;
    brChg.merge = null;
    // ticks follow the files into the card they joined
    for (const f of c.files) if (isSeen(c, f)) chgSeen[`${dst.key}|${f.file}`] = Math.max(chgSeen[`${dst.key}|${f.file}`] || 0, f.ts);
    markSeen(dst, [], true);
    if (brChg.focus === c.key) brChg.focus = dst.key;
    chgSetMap(await requestDir({ t: 'chg-merge', from: c.key, to: dst.key }));
    toast('รวมแล้ว', 'ok');
  }
  async function chgAct(c, act, btn) {
    const t = chgTicket(c), who = c.runs[0] ? c.runs[0].agentId : c.agents[0];
    if (act === 'dev') return devTopic(c);
    if (act === 'impact') return chgImpact(c);
    if (act === 'full') return openDiff({ taskIds: [...new Set(c.files.flatMap((f) => f.taskIds))] });
    if (act === 'seenall') { markSeen(c, c.files, true); return renderChgSide(); }
    if (act === 'stage' || act === 'unstage') return gitStage(c.files.map((f) => f.file), act === 'stage');
    if (act === 'merge') { brChg.merge = brChg.merge === c.key ? null : c.key; return renderChgSide(); }
    if (act === 'unmerge') return chgSetMap(await requestDir({ t: 'chg-unmerge', key: c.key }));
    if (act === 'approve') {
      if (!send({ t: 'ticket-approve', id: t.id })) return;
      markSeen(c, c.files, true);
      toast(`อนุมัติ #${t.no} แล้ว`, 'ok');
      renderChgSide();
      // the ticket's new status arrives a moment later
      setTimeout(() => { if (brChg.open && $('#cmSide').dataset.node === 'chg') renderChgSide(); }, 700);
      return;
    }
    if (act === 'rework') {
      const to = t ? t.assignee : who;
      const note = await ask({ title: t ? `ส่ง #${t.no} กลับไปแก้` : 'ขอให้แก้', text: `เรื่อง “${c.topic}”\nบอก ${agentName(to)} ว่าต้องแก้อะไร`, input: true, ok: 'ส่ง', placeholder: 'เช่น ปุ่มบันทึกยังไม่ตรวจค่าว่าง' });
      if (!note || !note.trim()) return;
      const ok = t ? send({ t: 'ticket-rework', id: t.id, text: note.trim() })
        : send({ t: 'task', agentId: to, text: `ตรวจเรื่อง “${c.topic}” แล้ว (${c.files.slice(0, 8).map((f) => f.file).join(', ')}) ขอให้แก้:\n${note.trim()}` });
      if (ok) toast(`ส่งให้ ${agentName(to)} แก้แล้ว`, 'ok');
      return;
    }
    if (act === 'revert') {
      const runs = c.runs.map((r) => r.taskId);
      const warn = c.mixed.length ? `\n\nรอบเดียวกันนี้มีเรื่อง ${c.mixed.map((m) => `“${m}”`).join(', ')} ด้วย ระบบย้อนได้ทั้งรอบ เรื่องนั้นจะถูกย้อนไปด้วย` : '';
      if (!await ask({ title: 'ย้อนการแก้เรื่องนี้?', text: `${c.files.length} ไฟล์ ${runs.length} รอบ จะกลับเป็นแบบก่อนแก้\nถ้าไฟล์ถูกแก้ต่อไปแล้ว ระบบจะไม่แตะไฟล์ในรอบนั้นเลย${warn}`, ok: 'ย้อนการแก้', danger: true })) return;
      btn.disabled = true;
      await requestDir({ t: 'diff-revert', taskIds: runs });
      loadCodemap();
    }
  }
  $('#cmChg').addEventListener('click', () => openChanges());
  $('#cmSide').addEventListener('click', (e) => {
    const b = e.target.closest('[data-chg-focus], [data-chg-close], [data-chg-open], [data-chg-file], [data-chg-seen], [data-chg-next], [data-chg-act], [data-chg-into]');
    if (!b) return;
    if (b.dataset.chgOpen) return openChanges(b.dataset.chgOpen);
    if (b.hasAttribute('data-chg-close')) { brChg.open = false; brGit.open = false; brChg.focus = null; renderBrainSide(); return; }
    const c = chgByKey(b.closest('[data-chg]') ? b.closest('[data-chg]').dataset.chg : b.dataset.chgFocus);
    if (!c) return;
    if (b.dataset.chgAct) return chgAct(c, b.dataset.chgAct, b);
    if (b.dataset.chgInto) return chgMerge(c, b.dataset.chgInto);
    const file = b.dataset.chgFile || b.dataset.chgSeen || b.dataset.chgNext, f = file && c.files.find((x) => x.file === file);
    if (b.dataset.chgFile && f) {
      const id = `${c.key}|${f.file}`;
      if (brChg.files.has(id)) brChg.files.delete(id); else { brChg.files.add(id); chgLoadDiff(c, f); }
      return renderChgSide();
    }
    if (b.dataset.chgSeen && f) { markSeen(c, [f], !isSeen(c, f)); return renderChgSide(); }
    if (b.dataset.chgNext && f) {
      // tick this one, fold it and open the next file still to look at
      markSeen(c, [f], true);
      brChg.files.delete(`${c.key}|${f.file}`);
      const next = c.files.find((x) => !isSeen(c, x));
      if (next) { brChg.files.add(`${c.key}|${next.file}`); if (!brChg.focus && c.files.indexOf(next) >= 5) brChg.focus = c.key; chgLoadDiff(c, next); }
      renderChgSide();
      const el = next && $(`#cmSide [data-chg="${CSS.escape(c.key)}"] [data-chg-file="${CSS.escape(next.file)}"]`);
      if (el) el.scrollIntoView({ block: 'start', behavior: 'smooth' });
      return;
    }
    brChg.focus = brChg.focus === c.key ? null : c.key;
    renderChgSide();
    const first = brChg.focus && [...brChg.byNode.keys()][0], n = first && br.by.get(first);
    if (n && brChg.byNode.size === 1) brCentre(n);
  });
  $('#cmSide').addEventListener('toggle', (e) => { if (e.target.classList && e.target.classList.contains('chg-done')) brChg.showDone = e.target.open; }, true);
  /* ---- impact before approving: from a review topic, what its changed files reach — who uses them, then who uses those (3 steps),
     web pages calling its API included — lit on the map, with the pages to try, the APIs, the tests, and a hand-off to QA ---- */
  const brImp = { open: false, c: null, data: null, busy: false, byNode: null, changed: new Set() };
  const brImpOn = () => brImp.open && brChg.open && !br.sel && !!brImp.data;
  const IMP_KIND = { page: 'หน้าที่ควรลองเปิดดู', api: 'API ที่เกี่ยวข้อง', test: 'เทสต์ที่ควรรัน' };
  async function chgImpact(c) {
    Object.assign(brImp, { open: true, c, data: null, busy: true, byNode: null, changed: new Set() });
    renderBrainSide();
    const res = await requestDir({ t: 'impact', files: c.files.map((f) => f.file) });
    if (brImp.c !== c) return;
    brImp.busy = false;
    if (!res || !res.hits) { brImp.open = false; toast('ดูผลกระทบไม่ได้ ถ้าเพิ่งอัปเดตแอป รอเซิร์ฟเวอร์เริ่มใหม่สักครู่', 'error'); renderBrainSide(); return; }
    brImp.data = res;
    const byNode = new Map();
    for (const h of res.hits) { const n = brNodeOf(h.file); if (n) byNode.set(n.id, (byNode.get(n.id) || 0) + 1); }
    for (const f of res.changed) { const n = brNodeOf(f.file); if (n) brImp.changed.add(n.id); }
    brImp.byNode = byNode;
    renderBrainSide();
    // fly to where the change is; the reached parts glow around it
    const first = [...brImp.changed][0], n = first && br.by.get(first);
    if (n) brCentre(n);
  }
  function renderImpactSide() {
    const side = $('#cmSide'), I = brImp, c = I.c, D = I.data;
    side.hidden = false;
    side.classList.add('wide');
    side.classList.remove('thinking');
    const keep = side.dataset.node === 'impact' ? side.scrollTop : 0;
    side.dataset.node = 'impact';
    const fileBtn = (h) => {
      // pages are often all index.vue: name them by their folder; the folder line keeps its last few steps (the start is the same for all)
      const parts = h.file.split('/'), base = parts.pop(), name = /^index\./.test(base) && parts.length ? `${parts[parts.length - 1]}/${base}` : base;
      const n = brNodeOf(h.file), dir = (parts.length > 3 ? '…/' : '') + parts.slice(-3).join('/');
      return `<li><button type="button" class="imp-file" data-file="${esc(h.file)}" data-imp-node="${esc(n ? n.id : '')}" title="${esc(h.file)}${h.via ? ` · ใช้ ${esc(h.via.split('/').pop())}` : ''}"><i style="background:${n ? n.col : '#8d9bb8'}"></i><span><b>${esc(name)}</b><small>${esc(dir)}</small></span>${h.api ? '<em class="imp-api">ผ่าน API</em>' : ''}${h.depth ? `<em class="imp-d">ชั้น ${h.depth}</em>` : ''}</button></li>`;
    };
    let body = '';
    if (!D) body = '<p class="br-none">กำลังไล่ดูว่าใครใช้ไฟล์ที่แก้บ้าง…</p>';
    else {
      const of = (k) => D.hits.filter((h) => h.kind === k);
      const changedApi = D.changed.filter((f) => f.kind === 'api' || f.kind === 'page').map((f) => ({ ...f, depth: 0 }));
      const pages = [...changedApi.filter((f) => f.kind === 'page'), ...of('page')], apis = [...changedApi.filter((f) => f.kind === 'api'), ...of('api')], tests = of('test');
      const code = D.hits.filter((h) => h.kind === 'code');
      const parts = new Set([...I.byNode.keys(), ...I.changed]).size;
      body = `<div class="imp-sum"><span><b>${D.changed.length}</b>ไฟล์ที่แก้</span><span><b>${D.total}</b>ไฟล์ที่ได้รับผล</span><span><b>${parts}</b>ส่วนของระบบ</span><span class="${pages.length ? 'warn' : ''}"><b>${pages.length}</b>หน้าที่ควรลอง</span><span class="${tests.length ? 'ok' : 'bad'}"><b>${tests.length}</b>เทสต์</span></div>
        ${D.untested.length ? `<div class="imp-warn">ไม่มีเทสต์ครอบคลุม ${D.untested.length} ไฟล์ที่แก้: ${D.untested.map((f) => `<code>${esc(f.split('/').pop())}</code>`).join(' ')}</div>` : ''}
        ${!D.total ? '<p class="br-none">ไม่พบไฟล์อื่นที่ import ไฟล์ที่แก้ (หรือเป็นไฟล์ที่ระบบอ่านความเชื่อมโยงไม่ได้ เช่น config, เอกสาร)</p>' : ''}
        ${[['page', pages], ['api', apis], ['test', tests]].filter(([, l]) => l.length).map(([k, l]) => `<h4>${IMP_KIND[k]} <small>${l.length}</small></h4><ul class="imp-list">${l.slice(0, 30).map(fileBtn).join('')}</ul>`).join('')}
        <h4>ไฟล์ที่แก้ <small>${D.changed.length}</small></h4><ul class="imp-list">${D.changed.map((f) => fileBtn({ ...f, depth: 0 })).join('')}</ul>
        ${[1, 2, 3].map((d) => { const l = code.filter((h) => h.depth === d); return l.length ? `<details class="imp-more"${d === 1 ? ' open' : ''}><summary>${d === 1 ? 'ใช้ไฟล์ที่แก้โดยตรง' : d === 2 ? 'ใช้ต่ออีกชั้น' : 'ชั้นที่ 3'} <small>${l.length}</small></summary><ul class="imp-list">${l.slice(0, 60).map(fileBtn).join('')}</ul></details>` : ''; }).join('')}`;
    }
    const t = chgTicket(c), qa = impQa(), acts = t && (t.status === 'review' || t.status === 'blocked')
      ? '<button type="button" class="btn small primary" data-imp-act="approve">อนุมัติ</button><button type="button" class="btn small" data-imp-act="rework">ส่งกลับแก้</button>'
      : t ? '' : '<button type="button" class="btn small primary" data-imp-act="seenall">ตรวจแล้ว</button><button type="button" class="btn small" data-imp-act="rework">ขอให้แก้</button>';
    side.innerHTML = `<div class="br-head"><span class="br-orb imp">${ic('globe')}</span><div><h3>ผลกระทบ: ${esc(c.topic || 'ไม่มีหัวข้อ')}</h3><small>ถ้าอนุมัติเรื่องนี้ ส่วนเหล่านี้จะได้รับผล · จุดแดงบนแผนผัง = ที่แก้ จุดทอง = ที่ได้รับผล</small></div><button type="button" class="br-x" data-imp-back aria-label="กลับ" title="กลับไปการ์ดตรวจ">←</button></div>
      ${body}
      ${D ? `<div class="imp-acts">${qa ? `<button type="button" class="btn small" data-imp-qa title="ส่งรายการนี้ให้ ${esc(qa.name)} ไล่ทดสอบ แล้วสรุปว่าอะไรผ่าน อะไรพัง">ให้ ${esc(qa.name)} ทดสอบส่วนที่กระทบ</button>` : ''}${acts}</div>` : ''}`;
    side.scrollTop = keep;
  }
  // the teammate who tests: a QA / tester by role, else the one the bar is set to
  const impQa = () => [...state.agents.values()].find((a) => /qa|test|ทดสอบ|ตรวจ/i.test(a.role || '')) || state.agents.get(devAgent()) || null;
  function impToQa() {
    const c = brImp.c, D = brImp.data, qa = impQa();
    if (!c || !D || !qa) return;
    const list = (k) => D.hits.filter((h) => h.kind === k).map((h) => h.file);
    const lines = [
      `ช่วยทดสอบผลกระทบของเรื่อง “${c.topic}”${c.ticket ? ` (งาน #${c.ticket.no})` : ''} ก่อนผมอนุมัติ`,
      `ไฟล์ที่แก้: ${D.changed.map((f) => f.file).join(', ')}`,
      list('page').length && `หน้าที่ควรลองเปิดดู: ${list('page').slice(0, 15).join(', ')}`,
      list('api').length && `API ที่เกี่ยวข้อง: ${list('api').slice(0, 15).join(', ')}`,
      list('test').length ? `เทสต์ที่ควรรัน: ${list('test').slice(0, 15).join(', ')}` : 'ยังไม่มีเทสต์ที่ครอบคลุมไฟล์เหล่านี้ ถ้าจำเป็นให้เสนอว่าควรมีเทสต์อะไร',
      D.hits.filter((h) => h.kind === 'code').length && `ไฟล์อื่นที่ใช้โค้ดนี้: ${D.hits.filter((h) => h.kind === 'code').slice(0, 15).map((h) => h.file).join(', ')}`,
      'ห้ามแก้โค้ด ให้ตรวจและสรุปว่าอะไรผ่าน อะไรน่าจะพัง พร้อมเหตุผล',
    ].filter(Boolean);
    if (!send({ t: 'task', agentId: qa.id, text: lines.join('\n'), topic: c.topic, topicKey: c.key })) return;
    devSetAgent(qa.id);
    dev.hide = false; dev.open = false;
    renderDev();
    toast(`ส่งให้ ${qa.name} ทดสอบแล้ว ดูความคืบหน้าที่แถบด้านล่าง`, 'ok');
  }
  $('#cmSide').addEventListener('click', (e) => {
    if ($('#cmSide').dataset.node !== 'impact') return;
    const b = e.target.closest('[data-imp-back], [data-imp-qa], [data-imp-act], [data-imp-node]');
    if (!b) return;
    if (b.hasAttribute('data-imp-back')) { brImp.open = false; return renderBrainSide(); }
    if (b.hasAttribute('data-imp-qa')) return impToQa();
    if (b.dataset.impAct) { const c = brImp.c; brImp.open = false; return chgAct(c, b.dataset.impAct, b); }
    // a file: show where it sits on the map (the panel stays)
    const n = b.dataset.impNode && br.by.get(b.dataset.impNode);
    if (n) brCentre(n);
  });
  /* ---- source control: the project's changed / staged files like VS Code's; stage by dragging (mouse or a fist in hand mode) or ＋/－ ---- */
  const GIT_ST = { M: 'แก้ไข', A: 'เพิ่มใหม่', D: 'ลบ', R: 'เปลี่ยนชื่อ', C: 'คัดลอก', T: 'เปลี่ยนชนิด', U: 'ไฟล์ใหม่ (untracked)', '!': 'ชนกัน (conflict)' };
  async function loadGit() {
    brGit.busy = true;
    if (brGit.open) renderBrainSide();
    const r = await requestDir({ t: 'git-status' });
    brGit.busy = false;
    if (r && r.repos) brGit.data = r;
    if (brGit.open || brChg.open) renderBrainSide();
  }
  function openGit() {
    brGit.open = !brGit.open;
    brChg.open = false; brHist.open = false; br.sel = null;
    renderBrainSide();
    if (brGit.open) loadGit();
  }
  async function gitStage(files, on) {
    if (!files.length) return;
    brGit.busy = true;
    if (brGit.open) renderBrainSide();
    const r = await requestDir({ t: 'git-stage', files, on });
    brGit.busy = false;
    if (r && r.repos) { brGit.data = r; toast(`${on ? 'Stage' : 'เอาออกจาก Stage'} ${files.length} ไฟล์แล้ว`, 'ok'); }
    if (brGit.open || brChg.open) renderBrainSide();
  }
  // "✨ AI เขียน": a commit message from what is staged in that repo (same language/style as its last commits)
  async function gitAiMsg(repo) {
    if (brGit.ai != null) return;
    brGit.ai = repo;
    if (brGit.open) renderBrainSide();
    const r = await requestDir({ t: 'git-commit-msg', repo });
    brGit.ai = null;
    if (r && r.text) brGit.msgs[repo] = r.text;
    if (!brGit.open) return;
    renderBrainSide();
    const ta = [...$$('#cmSide [data-git-msg]')].find((x) => x.dataset.gitMsg === repo);
    if (ta && r && r.text) { ta.focus(); ta.setSelectionRange(ta.value.length, ta.value.length); }
  }
  async function gitCommitRepo(repo) {
    const message = (brGit.msgs[repo] || '').trim();
    if (!message) { toast('ใส่ข้อความ commit ก่อน หรือกด "AI เขียน"', 'error'); return; }
    if (brGit.busy) return;
    brGit.busy = true;
    if (brGit.open) renderBrainSide();
    const r = await requestDir({ t: 'git-commit', repo, message });
    brGit.busy = false;
    if (r && r.repos) {
      brGit.data = r;
      delete brGit.msgs[repo];
      if (r.committed) toast(`Commit ${r.committed.hash} แล้ว: ${r.committed.subject}`, 'ok');
    }
    if (brGit.open || brChg.open) renderBrainSide();
  }
  // a row dropped on a zone: into "Staged" stages it, back into "Changes" unstages it
  function gitDrop(row, zone) {
    if (!row || !zone || !row.dataset.gitFile) return;
    const on = zone.dataset.drop === 'stage';
    if ((row.dataset.staged === '1') === on) return;
    gitStage([row.dataset.gitFile], on);
  }
  function renderGitSide() {
    const side = $('#cmSide'), d = brGit.data, repos = (d && d.repos) || [];
    const byNode = new Map();
    for (const r of repos) for (const f of [...r.staged, ...r.changes]) { const n = brNodeOf(f.file); if (n) byNode.set(n.id, (byNode.get(n.id) || 0) + 1); }
    brGit.byNode = byNode;
    side.hidden = false;
    side.classList.add('wide');
    side.classList.remove('thinking');
    const keep = side.dataset.node === 'git' ? side.scrollTop : 0;
    side.dataset.node = 'git';
    const row = (f, staged) => {
      const n = brNodeOf(f.file), name = f.file.split('/').pop(), dir = f.file.split('/').slice(0, -1).join('/');
      return `<li class="git-row" data-drag data-git-file="${esc(f.file)}" data-staged="${staged ? 1 : 0}" draggable="true" title="${esc(f.file)} · ${esc(GIT_ST[f.st] || f.st)} · ลากไปอีกช่อง หรือกำมือหยิบในโหมดมือ">
        <i class="git-dot" style="background:${n ? n.col : '#8d9bb8'}"></i><span class="git-name"><b>${esc(name)}</b>${dir ? `<small>${esc(dir)}</small>` : ''}</span>
        <em class="git-st st-${f.st === '!' ? 'x' : esc(f.st)}">${esc(f.st)}</em>
        <button type="button" class="git-one" data-git-one="${staged ? 'off' : 'on'}" title="${staged ? 'เอาออกจาก Stage' : 'Stage ไฟล์นี้'}">${staged ? '−' : '+'}</button></li>`;
    };
    // the changes not staged yet, grouped by the topics of the review (what each piece of work touched)
    const topics = (cm.data && cm.data.changes) || [];
    const changesHTML = (r) => {
      const left = new Map(r.changes.map((f) => [f.file, f]));
      let html = '';
      for (const c of topics) {
        const mine = c.files.map((x) => left.get(x.file)).filter(Boolean);
        if (!mine.length) continue;
        mine.forEach((f) => left.delete(f.file));
        html += `<li class="git-topic" style="--ag:${esc(chgShirt(c))}"><span>${c.ticket ? `#${c.ticket.no} ` : ''}${esc(c.topic || 'ไม่มีหัวข้อ')}</span><button type="button" class="btn small ghost" data-git-files="${esc(JSON.stringify(mine.map((f) => f.file)))}" title="Stage ทุกไฟล์ของเรื่องนี้">Stage ทั้งเรื่อง</button></li>${mine.map((f) => row(f, false)).join('')}`;
      }
      if (left.size) html += `${html ? '<li class="git-topic other"><span>ไฟล์อื่น</span></li>' : ''}${[...left.values()].map((f) => row(f, false)).join('')}`;
      return html;
    };
    const repoHTML = (r) => r.error ? `<p class="br-none">${esc(r.name)}: ${esc(r.error)}</p>` : `
      ${repos.length > 1 ? `<h4 class="git-repo">${esc(r.name)}${r.branch ? ` <small>⎇ ${esc(r.branch)}</small>` : ''}</h4>` : ''}
      <div class="git-commit">
        <textarea class="git-msg" rows="${(brGit.msgs[r.root] || '').includes('\n') ? 4 : 2}" data-git-msg="${esc(r.root)}" placeholder="ข้อความ commit${repos.length > 1 ? ` ของ ${esc(r.name)}` : ''} (Ctrl+Enter = commit)" aria-label="ข้อความ commit">${esc(brGit.msgs[r.root] || '')}</textarea>
        <div class="git-commit-row">
          <button type="button" class="btn small ghost" data-git-ai="${esc(r.root)}" ${!r.staged.length || brGit.ai != null ? 'disabled' : ''} title="${r.staged.length ? 'ให้ AI อ่านไฟล์ที่ stage แล้วเขียนข้อความ commit (Haiku)' : 'stage ไฟล์ก่อน'}">${brGit.ai === r.root ? '<em class="chg-run">AI กำลังเขียน…</em>' : 'AI เขียน'}</button>
          <button type="button" class="btn small primary" data-git-commit="${esc(r.root)}" ${!r.staged.length || brGit.busy ? 'disabled' : ''} title="${r.staged.length ? `commit ${r.staged.length} ไฟล์ที่ stage ไว้` : 'stage ไฟล์ก่อน'}">Commit${r.staged.length ? ` (${r.staged.length})` : ''}</button>
        </div>
      </div>
      <section class="git-zone" data-drop="stage" data-repo="${esc(r.root)}">
        <header><b>Staged Changes</b><span class="git-n">${r.staged.length}</span>${r.staged.length ? `<button type="button" class="btn small ghost" data-git-files="${esc(JSON.stringify(r.staged.map((f) => f.file)))}" data-git-off>เอาออกทั้งหมด</button>` : ''}</header>
        <ul>${r.staged.map((f) => row(f, true)).join('') || '<li class="git-empty">ลากไฟล์มาวางที่นี่เพื่อ stage</li>'}</ul>
      </section>
      <section class="git-zone" data-drop="unstage" data-repo="${esc(r.root)}">
        <header><b>Changes</b><span class="git-n">${r.changes.length}</span>${r.changes.length ? `<button type="button" class="btn small ghost" data-git-files="${esc(JSON.stringify(r.changes.map((f) => f.file)))}">Stage ทั้งหมด</button>` : ''}</header>
        <ul>${changesHTML(r) || '<li class="git-empty">ไม่มีไฟล์ที่ยังไม่ได้ stage</li>'}</ul>
      </section>
      ${r.more ? `<p class="br-none">และอีก ${r.more} ไฟล์ ดูต่อใน VS Code</p>` : ''}`;
    const nStaged = repos.reduce((n, r) => n + r.staged.length, 0), nChanges = repos.reduce((n, r) => n + r.changes.length, 0);
    side.innerHTML = `<div class="br-head"><span class="br-orb git">⎇</span><div><h3>Source Control</h3><small>${d ? `${repos.length === 1 && repos[0].branch ? `⎇ ${esc(repos[0].branch)} · ` : ''}staged ${nStaged} · changes ${nChanges}` : 'กำลังอ่านสถานะ git…'}${brGit.busy ? ' · <em class="chg-run">กำลังทำ…</em>' : ''}</small></div><button type="button" class="br-x" data-git-refresh aria-label="โหลดใหม่" title="โหลดสถานะใหม่">↻</button><button type="button" class="br-x" data-git-close aria-label="ปิด">✕</button></div>
      <p class="git-hint">ลากไฟล์ระหว่างสองช่อง หรือกด ＋ / − · โหมดมือ: ชี้ที่ไฟล์ แล้ว<b>กำมือ</b>หยิบ ลากไปอีกช่อง แบมือปล่อย · ผลขึ้นใน Source Control ของ VS Code ทันที</p>
      ${d ? (repos.length ? repos.map(repoHTML).join('') : '<p class="br-none">โฟลเดอร์โปรเจกต์นี้ไม่ได้อยู่ใน git repo</p>') : ''}`;
    side.scrollTop = keep;
  }
  $('#cmGit').addEventListener('click', openGit);
  $('#cmSide').addEventListener('click', (e) => {
    if (!brGit.open || $('#cmSide').dataset.node !== 'git') return;
    const b = e.target.closest('[data-git-close], [data-git-refresh], [data-git-one], [data-git-files], [data-git-ai], [data-git-commit], .git-name');
    if (!b) return;
    if (b.hasAttribute('data-git-close')) { brGit.open = false; renderBrainSide(); return; }
    if (b.hasAttribute('data-git-refresh')) return loadGit();
    if (b.hasAttribute('data-git-ai')) return gitAiMsg(b.dataset.gitAi);
    if (b.hasAttribute('data-git-commit')) return gitCommitRepo(b.dataset.gitCommit);
    if (b.dataset.gitFiles) return gitStage(JSON.parse(b.dataset.gitFiles), !b.hasAttribute('data-git-off'));
    const r = b.closest('[data-git-file]');
    if (b.dataset.gitOne) return gitStage([r.dataset.gitFile], b.dataset.gitOne === 'on');
    // the file name: open it in the app's editor, against the last commit (this computer only)
    if (r && (!state.client || state.client.local)) edOpenFile(r.dataset.gitFile, 0, true);
  });
  // dragging with the mouse
  $('#cmSide').addEventListener('dragstart', (e) => {
    const r = e.target.closest && e.target.closest('[data-git-file]');
    if (!r) return;
    brGit.drag = r;
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData('text/plain', r.dataset.gitFile);
    r.classList.add('hand-dragging');
  });
  $('#cmSide').addEventListener('dragend', () => { if (brGit.drag) brGit.drag.classList.remove('hand-dragging'); brGit.drag = null; $$('#cmSide .hand-drop').forEach((z) => z.classList.remove('hand-drop')); });
  $('#cmSide').addEventListener('dragover', (e) => {
    const z = brGit.drag && e.target.closest && e.target.closest('[data-drop]');
    $$('#cmSide .hand-drop').forEach((x) => { if (x !== z) x.classList.remove('hand-drop'); });
    if (!z) return;
    e.preventDefault();
    z.classList.add('hand-drop');
  });
  $('#cmSide').addEventListener('drop', (e) => {
    const z = e.target.closest && e.target.closest('[data-drop]');
    if (!z || !brGit.drag) return;
    e.preventDefault();
    gitDrop(brGit.drag, z);
  });
  $('#cmSide').addEventListener('keydown', (e) => {
    const t = e.target;
    if (!t.hasAttribute || !t.hasAttribute('data-git-msg') || e.key !== 'Enter' || !(e.ctrlKey || e.metaKey)) return;
    e.preventDefault();
    e.stopPropagation();
    gitCommitRepo(t.dataset.gitMsg);
  });
  $('#cmSide').addEventListener('input', (e) => {
    if (e.target.hasAttribute && e.target.hasAttribute('data-git-msg')) { brGit.msgs[e.target.dataset.gitMsg] = e.target.value; return; }
    if (e.target.classList.contains('bh-filter')) { brHist.q = e.target.value; const pos = e.target.selectionStart; renderHistSide(); const f = $('#cmSide .bh-filter'); f.focus(); f.setSelectionRange(pos, pos); return; }
    const A = br.ai;
    if (!A) return;
    if (e.target.classList.contains('br-topic')) { A.topic = e.target.value; e.target.closest('.br-notes').style.setProperty('--tc', A.topic ? topicCol(A.topic) : '#8d9bb8'); brSaveNote(); }
    if (e.target.classList.contains('br-note')) { A.note = e.target.value; brSaveNote(); }
  });
  $('#cmSide').addEventListener('click', async (e) => {
    const b = e.target.closest('[data-hist], [data-entry], .bh-gh');
    if (!b) return;
    if (b.dataset.entry) return openBrainEntry(b.dataset.entry);
    if (b.classList.contains('bh-gh')) { const k = b.dataset.topic; if (brHist.shut.has(k)) brHist.shut.delete(k); else brHist.shut.add(k); renderHistSide(); return; }
    if (b.dataset.hist === 'close') { brHist.open = false; renderBrainSide(); return; }
    if (b.dataset.hist === 'delete' && br.ai && br.ai.entryId && await ask({ title: 'ลบคำถามนี้จากประวัติ?', text: br.ai.q, ok: 'ลบ', danger: true })) {
      await requestDir({ t: 'brain-entry-delete', id: br.ai.entryId });
      brHist.items = brHist.items.filter((x) => x.id !== br.ai.entryId);
      br.ai = null;
      renderBrainSide();
    }
  });
  function renderCodemap(light) {
    const d = cm.data;
    const msg = $('#cmMsg');
    if (!d) { msg.hidden = false; msg.textContent = cm.failed ? 'สแกนโปรเจกต์ไม่สำเร็จ ถ้าเพิ่งอัปเดตแอป ให้ออกจากแอป (ตั้งค่า → เกี่ยวกับ → ออกจากแอป) แล้วเปิดใหม่' : 'กำลังสแกนโปรเจกต์…'; return; }
    const b = d.brain;
    $('#cmSub').innerHTML = `<span class="cs-proj">${esc(d.project)}</span>` + (b ? `<span><b>${b.stats.files.toLocaleString()}</b> ไฟล์</span><span><b>${b.stats.imports.toLocaleString()}</b> เส้นเชื่อม</span>${b.stats.api ? `<span class="api"><b>${b.stats.api}</b> API</span>` : ''}` : `<span><b>${d.total.files.toLocaleString()}</b> ไฟล์</span>`) + `<span class="cs-at">สแกน ${esc(ago(d.at))}</span>`;
    msg.hidden = !!(b && b.nodes.length && b.linked);
    msg.textContent = !b ? 'เซิร์ฟเวอร์ยังเป็นรุ่นเก่า รอสักครู่ให้เริ่มใหม่ แล้วกดสแกนใหม่' : !b.nodes.length ? 'ไม่พบไฟล์ในโปรเจกต์นี้' : 'ยังอ่านความเชื่อมโยงของภาษานี้ไม่ได้ (รองรับ TS/JS/Vue/Python/C#) จึงแสดงแค่โฟลเดอร์';
    if (b && !light) brLayout(b);
    if (br.sel && !br.by.has(br.sel)) br.sel = null;
    if (!light || br.sel) renderBrainSide();   // a part's panel lists who works in it
    const focus = cmFocus(), nChg = (d.changes || []).filter(chgWaits).length;
    $('#cmLive').innerHTML = (focus.length
      ? focus.map((f) => `<button type="button" class="cm-chip" data-file="${esc(f.file)}" style="--ag:${esc(f.a.look.shirt)}">${av(f.a.id, 'av sm') || ''}<b>${esc(f.a.name)}</b><span>${f.edit ? 'กำลังแก้' : 'กำลังอ่าน'}</span><code>${esc(f.file)}</code></button>`).join('')
      : '<span class="cm-idle">ยังไม่มีใครเปิดไฟล์ สั่งงานแล้วส่วนที่พนักงานกำลังทำจะสว่างตามสีเสื้อ</span>')
      + (d.changes && d.changes.length ? `<button type="button" class="cm-rc-n" data-chg-list>แก้ใน 3 วัน ${d.changes.length} เรื่อง${nChg ? ` · รอตรวจ ${nChg}` : ''} ›</button>` : '');
    $('#cmChgN').hidden = !nChg;
    $('#cmChgN').textContent = nChg > 99 ? '99+' : String(nChg);
    $('#cmLegend').innerHTML = (br.pkgs.length > 1 ? br.pkgs.map((p, i) => `<span><i style="background:${BR_PKG[i % BR_PKG.length]}"></i>${esc(p.split('/').pop() || p)}</span>`).join('') : '')
      + '<span class="cm-key"><i class="ln"></i>import / ใช้งานกัน (จุดวิ่งจากผู้ใช้ไปหาส่วนที่ถูกใช้)</span>'
      + (b && b.stats.api ? '<span class="cm-key"><i class="api"></i>หน้าเว็บเรียก API</span>' : '')
      + '<span class="cm-key"><i class="hot"></i>กำลังทำ</span><span class="cm-key"><i class="rc"></i>แก้ใน 3 วัน</span>'
      + '<span class="cm-hint">ลากเพื่อเลื่อน · ล้อเมาส์/จีบนิ้วเพื่อซูม · กดจุดเพื่อดูว่าเชื่อมกับอะไร</span>';
    if (br.mode3d) hub3d(); else if (!br.loop) br.loop = requestAnimationFrame(brDraw);
  }
  /* ---- the hub in 3D (three.js, loaded on first use); the side panel, search and AI stay the same ---- */
  try { br.mode3d = localStorage.getItem('ao.hub3d') !== '0'; } catch { br.mode3d = true; }
  let hub3dLoading = null;
  function hub3dData() {
    return { nodes: br.nodes.map((n) => ({ id: n.id, x: n.x, y: n.y, cx: n.cx, cy: n.cy, r: n.r, col: n.col, pkg: n.pkg, label: brName(n.id) })), links: br.links.map((l) => ({ a: l.a, b: l.b, w: l.w, api: l.api })) };
  }
  // read every frame by the 3D view: the panel's width comes from a ResizeObserver, not a forced layout per frame
  let sideW = 0;
  new ResizeObserver(([e]) => {
    sideW = e.contentRect.width ? e.target.offsetWidth : 0;
    $('#cmDev').style.setProperty('--dv-side', `${sideW ? sideW + 12 : 0}px`);   // the Dev bar stays left of the panel
  }).observe($('#cmSide'));
  const REDUCED_MQ = matchMedia('(prefers-reduced-motion: reduce)');
  function hub3dState() {
    const S = brState(), hot = new Map(), hotName = new Map(), recent = new Map(), steps = new Map();
    for (const [id, f] of S.hot) { hot.set(id, f.a.look.shirt); hotName.set(id, f.a.name); }
    if (brImpOn()) for (const id of brImp.changed) if (!hot.has(id)) { hot.set(id, '#ff6b81'); hotName.set(id, 'จุดที่แก้'); }   // impact: where the change is
    for (const [id, r] of S.recent) { const a = state.agents.get(r.agentId); recent.set(id, a ? a.look.shirt : '#ffc845'); }
    const A = br.ai;
    if (A && !A.busy) A.refs.forEach((r, i) => { const n = brNodeOf(r.file); if (n && !steps.has(n.id)) steps.set(n.id, i + 1); });
    return { side: sideW && !SMALL_MQ.matches ? sideW + 24 : 0, sel: br.sel, hover: br.hover, near: S.near, match: S.match, hot, hotName, recent, hits: brHits(), hitUnit: brHitUnit(), steps, reduced: REDUCED_MQ.matches,
      ai: A ? { busy: A.busy, reading: A.reading && A.reading.id, path: A.path } : null };
  }
  async function hub3d() {
    if (!br.mode3d || !br.nodes.length) return;
    $('#cmBrain').style.display = 'none';
    $('#cmBrain3d').hidden = false;
    if (!br.h3) {
      hub3dLoading = hub3dLoading || import('/hub3d.js').then((m) => {
        br.h3 = m.createHub3D($('#cmBrain3d'), {
          onHover: (id) => { br.hover = id; },
          onPick: (id) => brSelect(id, !!id),
        });
        br.h3.setState(hub3dState);
      }).catch((e) => { console.error(e); toast('เปิดแบบ 3D ไม่ได้ ใช้แบบ 2D แทน (ถ้าเพิ่งอัปเดต ให้ปิดแล้วเปิดแอปใหม่เพื่อติดตั้ง three.js)', 'error'); setHubMode(false); });
      await hub3dLoading;
      if (!br.h3) return;
    }
    br.h3.setData(hub3dData());
    if ($('#codemapDialog').open) br.h3.start();
  }
  function setHubMode(on) {
    br.mode3d = on;
    try { localStorage.setItem('ao.hub3d', on ? '1' : '0'); } catch { /* ignore */ }
    $('#cm3d').classList.toggle('on', on);
    $('#cm3d').querySelector('b').textContent = on ? '3D' : '2D';
    if (on) hub3d();
    else {
      if (br.h3) br.h3.stop();
      $('#cmBrain3d').hidden = true;
      $('#cmBrain').style.display = '';
      br.fit = true;
      if (!br.loop) br.loop = requestAnimationFrame(brDraw);
    }
  }
  $('#cm3d').addEventListener('click', () => { if (br.mode3d) setCamMode(false); setHubMode(!br.mode3d); });
  $('#codemapDialog').addEventListener('close', () => { setCamMode(false); if (br.h3) br.h3.stop(); devStop(); placePermits(); });
  // camera mode: your hands turn and open the 3D hub (MediaPipe on this computer)
  let hands = null, handsStarting = false;
  async function setCamMode(on) {
    if (!on) {
      if (hands) hands.stop();
      hands = null;
      $('#cmCalBox').hidden = true;
      $('#cmCam').hidden = true;
      $('#cmCamBtn').classList.remove('on');
      $('#cmHelpBox').classList.remove('cam-on');
      handGesture(null);
      $('#cmCam .cam-txt small').textContent = 'Active · Tracking hands';
      delete $('#cmCam .cam-pill').dataset.level;
      if ($('#codemapDialog').open) renderDev();
      return;
    }
    if (hands || handsStarting) return;
    handsStarting = true;
    try {
      if (!br.mode3d) setHubMode(true);
      await hub3d();
      if (!br.h3) throw new Error('3D ยังไม่พร้อม');
      $('#cmCam').hidden = false;
      $('#cmCamBtn').classList.add('on');
      const m = await import('/handctl.js');
      handMod = m;
      m.setCalibration(loadCal());   // fitted to your hand, if you calibrated on this computer
      hands = await m.startHands({
        video: $('#cmCamVideo'), canvas: $('#cmCamCanvas'), hub: br.h3, area: $('#codemapDialog'),
        onHover: (id) => { br.hover = id; },
        onPick: (id) => brSelect(id, true),
        onFit: () => { brSelect(null); br.h3.fit(); },
        onDrop: gitDrop,
        onGesture: handGesture,
        onTalk: pointTalk,
        onPoint: onHandPoint,
        // the line under "Gesture Control": what it sees, or a tip when the hand is hard to see (too far, dark, at the edge)
        onStatus: ({ text, level }) => { $('#cmCam .cam-txt small').textContent = text; $('#cmCam .cam-pill').dataset.level = level; },
        // two-finger scroll with nothing scrollable under the hand: the open code, else the side panel, else the Dev's answer
        scrollTarget: () => [$('#cmCode .cv-body pre'), $('#cmSide'), $('#cmDevFeed .dv-ans')].find((el) => el && el.offsetParent && el.scrollHeight > el.clientHeight + 2) || null,
      });
      $('#cmHelpBox').classList.add('cam-on');
      renderDev();
      let seen = false;
      try { seen = localStorage.getItem('ao.handHelp') === '1'; localStorage.setItem('ao.handHelp', '1'); } catch { /* private mode */ }
      if (!seen) showHandHelp(true);
    } catch (e) {
      console.error(e);
      const denied = e && (e.name === 'NotAllowedError' || e.name === 'SecurityError');
      toast(denied ? 'เบราว์เซอร์ไม่อนุญาตให้ใช้กล้อง กดไอคอนกล้องที่แถบที่อยู่เพื่ออนุญาต' : e && e.name === 'NotFoundError' ? 'ไม่พบกล้องในเครื่องนี้' : 'เปิดโหมดกล้องไม่ได้ (ถ้าเพิ่งอัปเดต ให้ปิดแล้วเปิดแอปใหม่เพื่อติดตั้งตัวตรวจจับมือ)', 'error');
      setCamMode(false);
    } finally { handsStarting = false; }
  }
  $('#cmCamBtn').addEventListener('click', () => setCamMode(!hands && !handsStarting));
  /* ---- hand mode guide: what each gesture does; with the camera on, the card of the gesture it sees lights up ---- */
  function showHandHelp(on) {
    $('#cmHelpBox').hidden = !on;
    $('#cmHelp').classList.toggle('on', on);
  }
  function handGesture(g) {
    $$('#cmHelpBox [data-g]').forEach((el) => el.classList.toggle('live', el.dataset.g === g));
    const live = $('#cmCalLive');   // the calibration's "try it" line
    if (live) live.textContent = GESTURE_NAME[g] || '—';
  }
  $('#cmHelp').addEventListener('click', () => showHandHelp($('#cmHelpBox').hidden));
  $('#cmHelpBox').addEventListener('click', (e) => {
    if (e.target === e.currentTarget || e.target.closest('[data-help-close]')) showHandHelp(false);
    else if (e.target.closest('[data-help-cam]')) setCamMode(true);
    else if (e.target.closest('[data-help-cal]')) calOpen();
  });
  $('#cmCam').addEventListener('click', (e) => {
    if (e.target.closest('[data-hand-help]')) showHandHelp($('#cmHelpBox').hidden);
    else if (e.target.closest('[data-hand-cal]')) { if ($('#cmCalBox').hidden) calOpen(); else calClose(); }
  });
  /* ---- Dev in the hub: type or say what you want without leaving it; on a review topic it goes on with that work (same card, same Log work entry) ---- */
  const dev = { agent: null, ctx: null, talk: false, pick: false, hide: false, open: false, noNode: null, raf: 0 };
  try { dev.agent = localStorage.getItem('ao.hubDev'); } catch { /* private mode */ }
  const devAgent = () => (state.agents.has(dev.agent) ? dev.agent : (standupHost() || {}).id || null);
  const devHub = () => $('#codemapDialog').open;
  const devSoon = () => { if (devHub() && !dev.raf) dev.raf = requestAnimationFrame(() => { dev.raf = 0; renderDev(); }); };
  // what the message is about: a review topic you chose, else the part of the system that is open
  function devCtx() {
    if (dev.ctx) return dev.ctx;
    if (br.sel && dev.noNode !== br.sel) return { kind: 'node', id: br.sel, label: brName(br.sel) };
    return null;
  }
  function devSetAgent(id) {
    dev.agent = id;
    try { localStorage.setItem('ao.hubDev', id); } catch { /* private mode */ }
  }
  // "go on with this": the one who did it gets the message with the topic and its files
  function devTopic(c) {
    dev.ctx = topicCtx(c);
    devSetAgent(topicOwner(c));
    dev.hide = false; dev.pick = false;
    renderDev();
    // in hand mode there is no keyboard: listen straight away
    if (hands && voiceOk) devListen(); else $('#cmDevText').focus();
  }
  function devSend(text, byVoice) {
    text = String(text || '').trim();
    const to = devAgent(), c = devCtx();
    if (!text || !to) return false;
    const msg = { t: 'task', agentId: to, text };
    if (c && c.kind === 'topic') {
      const files = c.files.slice(0, 8).join(', ') + (c.files.length > 8 ? ` และอีก ${c.files.length - 8} ไฟล์` : '');
      Object.assign(msg, { text: `ต่อเรื่อง “${c.topic}”${c.ticket ? ` (งาน #${c.ticket.no})` : ''}${files ? ` ที่แก้ไปแล้วใน ${files}` : ''}:\n${text}`, topic: c.topic, topicKey: c.key });
    } else if (c && c.kind === 'file') msg.text = `(ชี้ที่ไฟล์ ${c.file})\n${text}`;
    else if (c && c.kind === 'code') msg.text = `(ชี้ที่ ${c.file}${c.line ? ` บรรทัด ${c.line}` : ''}${c.text ? `: ${c.text}` : ''})\n${text}`;
    else if (c) msg.text = `(ตอนนี้ดูส่วน ${c.id} ของระบบอยู่)\n${text}`;
    const aloud = byVoice && (tts.on || dev.talk);
    if (aloud) msg.spoken = true;
    if (!send(msg)) return false;
    if (dev.ctx && dev.ctx.once) dev.ctx = null;   // what you pointed at goes with this one message only
    $('#cmDevText').value = '';
    dev.hide = false; dev.open = false;   // a new message: back to the one-line strip
    if (aloud) { replyWait.add(to); flowBegin(to, 'chat'); }
    renderDev();
    return true;
  }
  function devListen() {
    const to = devAgent();
    if (!to || voice.active || !devHub()) return;
    startVoice(to, 'hub');
    renderDev();
  }
  // what the mic heard (finishVoice hands hub speech over here)
  function devHeard(text, cancel) {
    if (!cancel && !text && dev.talk) { dev.talk = false; toast('ไม่ได้ยินเสียง ปิดคุยด้วยเสียงแล้ว'); }
    if (cancel) { dev.bubble = null; talkBubble(); renderDev(); return; }
    // pointed and spoke: always go (there is no keyboard in hand mode)
    if (text && (voice.autoSend || dev.talk || dev.bubble)) barSubmit(text, true).then((done) => { talkBubbleEnd(done || 'miss', text); renderDev(); });
    else {
      if (text) { $('#cmDevText').value = text; $('#cmDevText').focus(); }
      talkBubbleEnd('miss', text);
      renderDev();
    }
  }
  /* ---- one bar for both: find in the code, or tell a Dev. It guesses from the words; the label says which (tap it to switch) ---- */
  // a quick lookup of a name (plain text search, no tokens): "หา X", "X อยู่ไหน", or just the name
  const LOOKUP_RE = /^(?:ช่วย\s*)?(?:หา|ค้น|search|find)|อยู่ไหน|อยู่ที่ไหน|อยู่ตรงไหน|ไฟล์ไหน|ใช้ที่ไหน|เรียกจากไหน|ใครเรียก/i;
  const DO_RE = /^(?:ช่วย|ขอ|ลอง)?\s*(?:แก้|เพิ่ม|ลบ|เปลี่ยน|ทำให้|ปรับ|สร้าง|เขียน|ย้าย|รัน|เทสต์|fix|add|remove|delete|change|make|create|refactor|implement|update|rename|run|test)/i;
  const HOW_RE = /ทำงานยังไง|ทำงานอย่างไร|อธิบาย|ทำไม|flow|explain|how does|why/i;   // how-it-works questions: the AI reads the code
  const FILLER_RE = /ช่วย|ค้นหา|ค้น|หา|ไฟล์|ฟังก์ชัน|อยู่ที่ไหน|อยู่ตรงไหน|อยู่ไหน|ตรงไหน|ที่ไหน|ให้หน่อย|หน่อย|ครับ|ค่ะ|คะ|นะ/g;
  // a name at the start picks who gets it: "มะปราง แก้…", "ให้มะปรางแก้…", "@mp …"
  function namedAgent(text) {
    const t = text.replace(/^(?:ให้|บอก|สั่ง)\s*/, '').replace(/^@/, '');
    for (const a of state.agents.values()) for (const n of [a.name, a.id]) {
      if (n && t.toLowerCase().startsWith(n.toLowerCase())) return { id: a.id, rest: t.slice(n.length).replace(/^[\s,:]+/, '') };
    }
    return null;
  }
  // { mode: 'find', q: the code word to search, ask: a question only the AI can answer } or { mode: 'dev', to, text }
  function barIntent(text) {
    const raw = text.trim(), named = namedAgent(raw);
    if (named) return { mode: 'dev', to: named.id, text: named.rest || raw, named: true };
    // a Dev only for a clear "do this" (or a topic / something pointed at); anything else is finding, by the AI unless it is a quick lookup
    const mode = dev.force || (dev.ctx || DO_RE.test(raw) ? 'dev' : 'find');
    if (mode === 'dev') return { mode, to: devAgent(), text: raw };
    const words = raw.match(/[A-Za-z_$][\w$.\-/]{2,}/g) || [];
    const q = [...words].sort((a, b) => b.length - a.length)[0] || raw.replace(FILLER_RE, ' ').replace(/\s+/g, ' ').trim();
    // just a name, or "หา X" / "X อยู่ไหน": search the text right away; a question in a sentence: the AI reads the code and lays out the files
    // (Thai has no spaces between words: look at what is left once the code words and filler words are taken out)
    const rest = words.reduce((t, w) => t.replace(w, ''), raw).replace(FILLER_RE, '').replace(/[\s.,?!:'"`]/g, '');
    const lookup = words.length > 0 && !HOW_RE.test(raw) && (!rest || (LOOKUP_RE.test(raw) && rest.length <= 6));
    return { mode, q, ask: !lookup };
  }
  // send what the bar holds: 'sent' (to a Dev), 'found' (searched / asked the AI) or '' (nothing)
  async function barSubmit(text, byVoice) {
    const it = text.trim() ? barIntent(text) : null;
    dev.force = null;
    if (!it) return '';
    if (it.mode === 'dev') {
      if (it.to && it.to !== devAgent()) devSetAgent(it.to);
      return devSend(it.text, byVoice) ? 'sent' : '';
    }
    $('#cmDevText').value = '';
    clearTimeout(br.stimer);
    brChg.open = false; brGit.open = false; brHist.open = false;
    dev.hide = true;   // the last Dev answer would cover the map where the results light up
    renderDev();
    if (it.ask || it.q.length < 2) brAsk(text.trim());
    else {
      if (br.ai && !br.ai.busy) br.ai = null;
      await brSearch(it.q);
      const S = br.search;
      // said out loud: say what came back, then (talk mode) listen again
      const said = byVoice && tts.on && S && !S.busy ? speak(S.nfiles ? `เจอ ${it.q} ใน ${S.nfiles} ไฟล์` : `ไม่เจอ ${it.q} ในโค้ด`, null) : Promise.resolve();
      said.then(() => { if (dev.talk && devHub()) setTimeout(devListen, 250); });
    }
    barMode();
    return 'found';
  }
  // the label in the bar: what Enter (or a pause in speech) will do
  function barMode() {
    const v = $('#cmDevText').value.trim(), it = v ? barIntent(v) : null, b = $('#cmDevMode');
    const mode = it ? it.mode : dev.force || (dev.ctx ? 'dev' : 'auto'), a = it && it.named && state.agents.get(it.to);
    b.dataset.mode = mode;
    b.classList.toggle('forced', !!dev.force);
    b.textContent = mode === 'find' ? (it && it.ask ? 'ถาม AI' : 'หา') : mode === 'dev' ? (a ? `สั่ง ${a.name}` : 'สั่ง') : 'หา / สั่ง';
    b.title = (mode === 'auto' ? 'ดูจากคำที่พิมพ์/พูด: หา… อยู่ไหน = ค้นโค้ด · แก้/เพิ่ม/ลบ… = สั่ง Dev' : mode === 'find' ? (it && it.ask ? 'ถาม AI ให้ไล่อ่านโค้ด' : `ค้นในโค้ด${it ? `: ${it.q}` : ''} (Ctrl+Enter = ถาม AI)`) : 'ส่งให้ Dev ทำ') + ' · กดเพื่อสลับ';
  }
  // talk mode: after the reply is read out, listen again
  function devAfterReply(agentId) { if (dev.talk && devHub() && agentId === devAgent()) setTimeout(devListen, 250); }
  function devStop() {
    dev.talk = false;
    if (voice.active && voice.via === 'hub') stopVoice(true);
  }
  function devFeedHTML(a) {
    const log = state.logs[a.id] || [];
    let i = log.length - 1;
    while (i >= 0 && !(log[i].kind === 'task' && log[i].from === 'user')) i--;
    if (i < 0) return '';
    const after = log.slice(i + 1), last = [...after].reverse().find((e) => ['result', 'error', 'ask-q', 'plan-ready'].includes(e.kind));
    const busy = a.status === 'working', queued = !busy && a.queued > 0;
    const asked = String(log[i].text || '').replace(/^ต่อเรื่อง “[^”]*”[^\n]*\n/, '').replace(/^\((?:ตอนนี้ดูส่วน|ชี้ที่)[^\n]*\)\n/, '');
    let body = '';
    if (busy || queued) body = `<div class="dv-live"><span class="dv-dots"><i></i><i></i><i></i></span>${esc(queued ? 'รอคิว' : a.activityText || 'กำลังทำ…')}${busy ? '<button type="button" class="btn small ghost danger" data-dv-stop>หยุด</button>' : ''}</div>`;
    else if (!last) body = '<div class="dv-live">หยุดกลางคัน</div>';
    if (last && !busy && !queued) {
      body += last.kind === 'error' ? `<p class="dv-err">ทำไม่สำเร็จ: ${esc(last.text || '')}</p>`
        : last.kind === 'ask-q' ? `<div class="dv-ans"><b>ขอถามก่อน</b><ol>${(last.questions || []).map((q) => `<li>${esc(q)}</li>`).join('')}</ol></div><button type="button" class="btn small primary" data-dv-chat>ตอบในแชท</button>`
        : last.kind === 'plan-ready' ? '<p class="dv-ans">ส่งแผนมาแล้ว ดูและอนุมัติในแชท</p><button type="button" class="btn small primary" data-dv-chat>ดูแผน</button>'
        : `<div class="dv-ans">${md(String(last.text || '').replace(/\[\[[^\]]*\]\]/g, '').trim())}</div>`;
    }
    if (!dev.open) {
      // folded (the default): one line over the bar, so the answer never covers the map; tap it (or point and hold) to read it all
      const first = (s) => String(s || '').replace(/\[\[[^\]]*\]\]/g, '').replace(/```[\s\S]*?```/g, ' ').split('\n').map((l) => l.replace(/^[\s#>*\-•\d.)]+/, '').replace(/[*_`]/g, '').trim()).find(Boolean) || '';
      const [dvIc, line] = busy ? ['<span class="dv-dots"><i></i><i></i><i></i></span>', `${a.name} กำลังทำ · ${a.activityText || 'กำลังทำ…'}`]
        : queued ? [ic('clock'), `${a.name} รอคิว`]
        : !last ? [ic('dot'), `${a.name} หยุดกลางคัน`]
        : last.kind === 'error' ? [ic('alert'), `${a.name} ทำไม่สำเร็จ · ${first(last.text)}`]
        : last.kind === 'ask-q' ? [ic('help'), `${a.name} ขอถามก่อน · ${(last.questions || [])[0] || ''}`]
        : last.kind === 'plan-ready' ? [ic('clipboard'), `${a.name} ส่งแผนมาแล้ว`]
        : [ic('message'), `${a.name} ตอบแล้ว · ${first(last.text)}`];
      return `<button type="button" class="dv-strip" data-dv-open title="กดเพื่ออ่านเต็ม"><i class="dv-ic">${dvIc}</i><span>${esc(line)}</span><em>อ่าน ▴</em></button>${busy ? '<button type="button" class="dv-stopx" data-dv-stop title="หยุดงานนี้">หยุด</button>' : ''}<button type="button" class="br-x" data-dv-hide aria-label="ซ่อน">✕</button>`;
    }
    return `<header><span class="dv-q" title="${esc(asked)}">คุณ: ${esc(asked)}</span><button type="button" class="linkbtn" data-dv-chat>เปิดแชทเต็ม</button><button type="button" class="br-x" data-dv-fold aria-label="ย่อ" title="ย่อเป็นแถบ">▾</button></header>${body}`;
  }
  function renderDev() {
    const box = $('#cmDev'), id = devAgent(), a = id && state.agents.get(id), c = devCtx();
    box.classList.toggle('cam', !!hands);
    box.style.setProperty('--ag', a ? a.look.shirt : '#8d9bb8');
    setHTML($('#cmDevWho'), a ? `${av(a.id, 'av sm') || ''}<b>${esc(a.name)}</b>${a.status === 'working' ? '<i class="dv-busy" title="กำลังทำงาน"></i>' : ''}<i class="dv-caret">▾</i>` : '<b>เลือก Dev</b>');
    $('#cmDevCtx').hidden = !c;
    if (c) setHTML($('#cmDevCtx'), `<span>${{ topic: 'ต่อเรื่อง', file: 'ไฟล์', code: 'บรรทัด' }[c.kind] || 'ส่วน'}</span><b>${esc(c.kind === 'topic' ? (c.ticket ? `#${c.ticket.no} ` : '') + c.topic : c.label)}</b><button type="button" data-dv-ctx-x aria-label="เอาออก" title="${c.kind === 'topic' ? 'คุยใหม่ ไม่ต่อเรื่องนี้' : 'ไม่ต้องบอกส่วนนี้'}">✕</button>`);
    const name = a ? a.name : 'Dev', listening = voice.active && voice.via === 'hub';
    $('#cmDevText').placeholder = listening ? 'กำลังฟัง… พูดจบแล้วไปเอง' : c && c.kind === 'topic' ? `บอก ${name} ว่าจะแก้ต่อยังไง` : `หาในโค้ด หรือสั่ง ${name} · พิมพ์หรือกดไมค์พูด`;
    barMode();
    $('#cmDevMic').classList.toggle('on', listening);
    $('#cmDevTalk').classList.toggle('on', dev.talk);
    $('#cmDevMic').hidden = $('#cmDevTalk').hidden = !voiceOk;
    $('#cmDevPick').hidden = !dev.pick;
    if (dev.pick) setHTML($('#cmDevPick'), [...state.agents.values()].map((x) => `<button type="button" data-dv-agent="${esc(x.id)}" class="${x.id === id ? 'on' : ''}" style="--ag:${esc(x.look.shirt)}">${av(x.id, 'av sm') || ''}<span><b>${esc(x.name)}</b><small>${esc(x.role || '')}</small></span>${x.status === 'working' ? '<i class="dv-busy"></i>' : ''}</button>`).join(''));
    const feed = a && !dev.hide ? devFeedHTML(a) : '';
    $('#cmDevFeed').hidden = !feed;
    $('#cmDevFeed').classList.toggle('strip', !dev.open);
    setHTML($('#cmDevFeed'), feed);
  }
  $('#cmDev').addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.id === 'cmDevWho') { dev.pick = !dev.pick; return renderDev(); }
    if (b.dataset.dvAgent) { devSetAgent(b.dataset.dvAgent); dev.pick = false; dev.hide = false; return renderDev(); }
    if (b.hasAttribute('data-dv-ctx-x')) { if (dev.ctx) dev.ctx = null; else dev.noNode = br.sel; return renderDev(); }
    if (b.id === 'cmDevMic') {
      if (voice.active && voice.via === 'hub') stopVoice(false);
      // in hand mode, pressed right after resting on a file / part / line: talk about that
      else if (hands && aimed.last && performance.now() - aimed.last.t < 5000) { const A = aimed.last; aimed.last = null; pointTalk({ x: A.x, y: A.y, ctx: A.ctx }); }
      else devListen();
      return;
    }
    if (b.id === 'cmDevTalk') {
      dev.talk = !dev.talk;
      if (dev.talk) { toast(`คุยด้วยเสียงกับ ${agentName(devAgent())} พูดได้เลย หยุดพูดแล้วส่งเอง คำตอบจะอ่านออกเสียง`); devListen(); } else { stopSpeech(); devStop(); }
      return renderDev();
    }
    if (b.hasAttribute('data-dv-stop')) return send({ t: 'stop', agentId: devAgent() });
    if (b.hasAttribute('data-dv-hide')) { dev.hide = true; dev.open = false; return renderDev(); }
    if (b.hasAttribute('data-dv-open') || b.hasAttribute('data-dv-fold')) { dev.open = b.hasAttribute('data-dv-open'); return renderDev(); }
    if (b.hasAttribute('data-dv-chat')) { const id = devAgent(); $('#codemapDialog').close(); openChat(id); }
  });
  $('#cmDevForm').addEventListener('submit', (e) => { e.preventDefault(); barSubmit($('#cmDevText').value, false); });
  $('#cmDevMode').addEventListener('click', () => { dev.force = { null: 'find', find: 'dev', dev: null }[String(dev.force)]; barMode(); $('#cmDevText').focus(); });
  $('#cmDevText').addEventListener('input', () => {
    barMode();
    const v = $('#cmDevText').value.trim(), it = v && barIntent(v);
    clearTimeout(br.stimer);
    // finding: the results follow the typing, like the old search box did
    if (it && it.mode === 'find' && !it.ask && it.q.length >= 3) br.stimer = setTimeout(() => { if (br.ai && !br.ai.busy) br.ai = null; brChg.open = false; brGit.open = false; brSearch(it.q); }, 600);
  });
  $('#cmDevText').addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' || !(e.ctrlKey || e.metaKey)) return;
    e.preventDefault();   // Ctrl+Enter: ask the AI to read the code for this
    const v = $('#cmDevText').value.trim();
    if (!v) return;
    clearTimeout(br.stimer);
    brChg.open = false; brGit.open = false; brHist.open = false;
    $('#cmDevText').value = '';
    dev.force = null;
    brAsk(v);
    barMode();
  });
  /* ---- point & speak: point at something (hand: an L with the thumb spread out; mouse: hold V over it) and say what you want;
     the Dev gets what you pointed at along with it ---- */
  const topicCtx = (c) => ({ kind: 'topic', key: c.key, topic: c.topic || 'ไม่มีหัวข้อ', ticket: c.ticket, files: c.files.map((f) => f.file) });
  const topicOwner = (c) => { const t = chgTicket(c); return t && t.assignee ? t.assignee : c.runs.length ? c.runs[0].agentId : c.agents[0]; };
  // what is at a spot of the hub: a part of the 3D map, a line of code, a file, a review topic (once = only for the next message)
  function ctxAt(el, id) {
    if (id) return { kind: 'node', id, label: brName(id), once: true };
    if (!el) return null;
    const line = el.closest('.cl'), code = el.closest('[data-code-file]');
    if (line && code) {
      const n = line.querySelector('i'), ln = n ? Number(n.textContent) : null, file = code.dataset.codeFile;
      return { kind: 'code', file, line: ln, text: line.textContent.slice(n ? n.textContent.length : 0).trim().slice(0, 140), label: `${file.split('/').pop()}${ln ? `:${ln}` : ''}`, once: true };
    }
    const hitEl = el.closest('[data-file][data-line]');   // a search result line
    if (hitEl) return { kind: 'code', file: hitEl.dataset.file, line: Number(hitEl.dataset.line), text: '', label: `${hitEl.dataset.file.split('/').pop()}:${hitEl.dataset.line}`, once: true };
    const f = el.closest('[data-file], [data-git-file], [data-chg-file]');
    if (f) { const file = f.dataset.file || f.dataset.gitFile || f.dataset.chgFile; return { kind: 'file', file, label: file.split('/').pop(), once: true }; }
    const card = el.closest('[data-chg]'), c = card && ((cm.data && cm.data.changes) || []).find((x) => x.key === card.dataset.chg);
    if (c) return topicCtx(c);
    if (br.sel && el.closest('#cmSide')) return { kind: 'node', id: br.sel, label: brName(br.sel), once: true };
    return null;
  }
  // who should hear it: the one who did the topic, or who last edited the file; else whoever the bar is set to
  function ctxOwner(c) {
    if (!c) return null;
    if (c.kind === 'topic') { const t = ((cm.data && cm.data.changes) || []).find((x) => x.key === c.key); return t ? topicOwner(t) : null; }
    if (c.file) { const r = ((cm.data && cm.data.recent) || []).find((x) => x.file === c.file); return r ? r.agentId : null; }
    return null;
  }
  // hand mode: what the finger rested on lately (≥ 0.35 s), so "point at a file, then hold on the mic" talks about that file
  const aimed = { key: '', since: 0, ctx: null, last: null };
  function onHandPoint({ x, y, el, id }) {
    if (el && el.closest('#cmDev')) return;   // on its way to the mic
    const c = ctxAt(el, id), key = c ? `${c.kind}|${c.key || c.id || c.file}|${c.line || ''}` : '', now = performance.now();
    if (key !== aimed.key) Object.assign(aimed, { key, since: now, ctx: c });
    else if (c && now - aimed.since >= 350) aimed.last = { ctx: c, t: now, x, y };
  }
  function pointTalk({ x, y, el, id, ctx }) {
    if (!voiceOk) { toast(SR ? 'ไมค์ใช้ได้เมื่อเปิดผ่าน https หรือ localhost เท่านั้น' : 'เบราว์เซอร์นี้ยังแปลงเสียงเป็นข้อความไม่ได้ ใช้ Chrome หรือ Edge', 'error'); return; }
    if (voice.active) return;
    let c = ctx || ctxAt(el, id);
    // a magnet like the cursor's: the file row or line right next to the finger counts
    for (const r of [12, 24]) for (let k = 0; !c && el && k < 8; k++) {
      const at = document.elementFromPoint(x + Math.cos(k * Math.PI / 4) * r, y + Math.sin(k * Math.PI / 4) * r);
      if (at && !$('#cmBrain3d').contains(at)) c = ctxAt(at, null);
    }
    if (c) { dev.ctx = c; const who = ctxOwner(c); if (who && state.agents.has(who)) devSetAgent(who); }
    dev.hide = false; dev.pick = false;
    const a = $('#codemapDialog').getBoundingClientRect();
    dev.bubble = { x: x - a.left, y: y - a.top, label: c ? c.label || c.topic : '', state: 'listen' };
    devListen();
    talkBubble();
  }
  // the bubble at the finger: who is listening, about what, what it heard so far
  function talkBubble() {
    let el = $('#cmTalk');
    const B = dev.bubble;
    if (!B) { if (el) el.remove(); return; }
    if (!el) { el = document.createElement('div'); el.id = 'cmTalk'; el.className = 'hand-talk'; $('#codemapDialog').appendChild(el); }
    const a = state.agents.get(devAgent()), dlg = $('#codemapDialog');
    el.style.setProperty('--ag', a ? a.look.shirt : '#8d9bb8');
    el.style.left = `${Math.min(dlg.clientWidth - 330, Math.max(10, B.x + 18))}px`;
    el.style.top = `${Math.min(dlg.clientHeight - 120, Math.max(10, B.y - 20))}px`;
    el.className = 'hand-talk ' + B.state;
    const heard = voiceText();
    el.innerHTML = `<header>${a ? av(a.id, 'av sm') || '' : ''}<b>${B.state === 'sent' ? `ส่งให้ ${esc(a ? a.name : '')} แล้ว` : B.state === 'found' ? 'ค้นในโค้ดให้แล้ว · ผลอยู่แผงขวา' : B.state === 'miss' ? 'ไม่ได้ยินเสียง' : `${esc(a ? a.name : '')} ฟังอยู่ · พูดได้เลย`}</b>${B.state === 'listen' ? '<i class="ht-wave"><i></i><i></i><i></i><i></i></i>' : B.state === 'sent' || B.state === 'found' ? '<i class="ht-ok">✓</i>' : ''}</header>
      ${B.label ? `<p class="ht-about">เรื่อง <code>${esc(B.label)}</code></p>` : ''}${heard || B.text ? `<p class="ht-text">“${esc(heard || B.text)}”</p>` : ''}`;
  }
  function talkBubbleEnd(state, text) {
    if (!dev.bubble) return;
    Object.assign(dev.bubble, { state, text });
    talkBubble();
    const B = dev.bubble;
    setTimeout(() => { if (dev.bubble === B) { dev.bubble = null; talkBubble(); } }, state === 'miss' ? 1300 : 1600);
  }
  // with a mouse: hold V over a part, a file or a line, say it, let go
  let hubMouse = null;
  $('#codemapDialog').addEventListener('pointermove', (e) => { hubMouse = { x: e.clientX, y: e.clientY }; }, { passive: true });
  // on the window: with the mouse over the map, focus is on the page, not inside the dialog
  window.addEventListener('keydown', (e) => {
    if (e.code !== 'KeyV' || !$('#codemapDialog').open || e.repeat || e.ctrlKey || e.metaKey || e.altKey || typingTarget(e) || !hubMouse || voice.active || !$('#cmCalBox').hidden) return;
    e.preventDefault();
    const el = document.elementFromPoint(hubMouse.x, hubMouse.y), in3d = !!el && (el === $('#cmBrain') || $('#cmBrain3d').contains(el));
    pointTalk({ x: hubMouse.x, y: hubMouse.y, el: in3d ? null : el, id: in3d ? br.hover : null });
  });
  window.addEventListener('keyup', (e) => { if (e.code === 'KeyV' && voice.active && voice.via === 'hub' && dev.bubble) stopVoice(false); });

  /* ---- fit hand mode to your hand: a few poses held for a moment, measured and saved on this computer (ao.handCal) ---- */
  let handMod = null;
  const CAL_STEPS = [
    { key: 'open', icon: '✋', title: 'แบมือ กางนิ้วให้สุด', hint: 'หันฝ่ามือเข้ากล้อง ค้างไว้นิ่งๆ', ms: 1500 },
    { key: 'fist', icon: '✊', title: 'กำมือ', hint: 'กำแน่นพอสบาย ค้างไว้นิ่งๆ', ms: 1500 },
    { key: 'pinch', icon: '🤏', title: 'จีบนิ้วโป้งกับนิ้วชี้ แล้วปล่อย', hint: 'ทำซ้ำช้าๆ 3–4 ครั้ง ให้ปลายนิ้วชนกันแล้วกางออก', ms: 3500 },
    { key: 'reach', icon: '☝️', title: 'ชี้นิ้ว แล้ววาดวงกว้างๆ', hint: 'วนไปให้ถึงขอบที่ชี้ได้สบาย ไม่ต้องเอื้อมสุดแขน · ขอบที่วาดถึง = ขอบจอ', ms: 4000 },
    { key: 'talk', icon: '🗣️', title: 'ชี้นิ้ว แล้วกางนิ้วโป้งออกเป็นตัว L', hint: 'ท่านี้ = ชี้แล้วพูด · กางแค่พอสบาย ค้างไว้นิ่งๆ ระบบจะจำว่าตัว L ของคุณต่างจากตอนชี้ปกติแค่ไหน', ms: 1500 },
  ];
  const GESTURE_NAME = { point: '☝️ Point', talk: '☝️🗣️ Point & Speak', pinch: '🤏 Pinch', zoom: '🤏🤏 Zoom', scroll: '✌️ Scroll', fist: '✊ Grab', open: '✋ Open palm', none: '—' };
  const cal = { i: 0, got: 0, data: null, last: null, at: 0, msg: '', done: null };
  const loadCal = () => { try { return JSON.parse(localStorage.getItem('ao.handCal') || 'null'); } catch { return null; } };
  async function calOpen() {
    showHandHelp(false);
    if (!hands) await setCamMode(true);
    if (!hands) return;
    showHandHelp(false);
    Object.assign(cal, { i: 0, got: 0, data: { open: [], fist: [], pinch: [], reach: [], point: [], talk: [] }, last: null, at: 0, msg: '', done: null });
    const box = $('#cmCalBox');
    box.hidden = false;
    box.innerHTML = `<div class="cal-card">
      <header><div><h3>Calibrate</h3><p>ปรับให้เข้ากับมือคุณ · ทำท่าตามทีละขั้น ระบบวัดมือคุณแล้วจำไว้ในเครื่องนี้</p></div><button type="button" class="br-x" data-cal-x aria-label="ปิด">✕</button></header>
      <div class="cal-main"><canvas class="hcal-view" id="cmCalView" width="320" height="240" aria-label="โครงมือที่กล้องเห็น"></canvas><div class="cal-step" id="cmCalStep"></div></div>
      <ol class="cal-dots" id="cmCalDots"></ol>
      <footer class="cal-foot" id="cmCalFoot"></footer></div>`;
    hands.pause(true);
    hands.preview($('#cmCalView'));
    hands.watch(calFrame);
    calRender();
  }
  function calClose() {
    $('#cmCalBox').hidden = true;
    if (hands) { hands.watch(null); hands.preview(null); hands.pause(false); }
  }
  function calRender() {
    const s = CAL_STEPS[cal.i], D = cal.done;
    $('#cmCalDots').innerHTML = CAL_STEPS.map((x, k) => `<li class="${k < cal.i || D ? 'ok' : k === cal.i ? 'on' : ''}">${x.icon}</li>`).join('') + `<li class="${D ? 'on' : ''}">✓</li>`;
    if (D) {
      $('#cmCalStep').innerHTML = `<div class="cal-ring done">✓</div><h4>จำมือคุณแล้ว</h4>
        <p>จีบติดเมื่อปลายนิ้วห่าง &lt; ${Math.round(D.pinch.on * 100)}% ของขนาดมือ · ชี้ได้ทั้งจอในกรอบ ${Math.round((D.reach.x1 - D.reach.x0) * 100)}×${Math.round((D.reach.y1 - D.reach.y0) * 100)}% ของภาพกล้อง${D.talk ? ` · ตัว L เมื่อโป้งกาง &gt; ${D.talk.on}°` : ''}</p>
        <p class="cal-try">ลองทำท่าดู กล้องเห็น: <b id="cmCalLive">—</b></p>`;
      $('#cmCalFoot').innerHTML = '<button type="button" class="btn small ghost" data-cal-again>วัดใหม่</button><button type="button" class="btn small ghost" data-cal-reset>ใช้ค่าเริ่มต้น</button><span class="spacer"></span><button type="button" class="btn small primary" data-cal-x>เสร็จ</button>';
      return;
    }
    const p = Math.min(1, cal.got / s.ms);
    $('#cmCalStep').innerHTML = `<div class="cal-ring" style="--p:${Math.round(p * 100)}">${s.icon}</div><h4>${cal.i + 1}. ${esc(s.title)}</h4><p>${esc(s.hint)}</p><p class="cal-msg">${esc(cal.msg)}</p>`;
    $('#cmCalFoot').innerHTML = `<button type="button" class="btn small ghost" data-cal-skip>ข้ามขั้นนี้</button>${loadCal() ? '<button type="button" class="btn small ghost" data-cal-reset>ใช้ค่าเริ่มต้น</button>' : ''}<span class="spacer"></span><small>ค้างท่าจนวงเต็ม แล้วไปขั้นถัดไปเอง</small>`;
  }
  // one camera frame of the main hand while calibrating: collect while the pose is right (and steady), then move on
  function calFrame(r, now) {
    if (cal.done) return;
    const s = CAL_STEPS[cal.i], dt = cal.at ? Math.min(100, now - cal.at) : 0, D = cal.data;
    cal.at = now;
    let msg = '';
    if (!r) msg = 'ยังไม่เห็นมือ ยกมือให้อยู่ในกล้อง';
    else {
      const mean = (o) => (o.index + o.middle + o.ring + o.pinky) / 4;
      const still = !cal.last || d2xy(cal.last, r.palm) < 0.012;
      cal.last = r.palm;
      if (s.key === 'open') {
        if (mean(r.bends) > 70) msg = 'กางนิ้วออกให้สุดอีกนิด';
        else if (!still) msg = 'ค้างไว้นิ่งๆ';
        else { D.open.push({ bends: r.bends, reachOut: r.reachOut, size: r.size }); cal.got += dt; }
      } else if (s.key === 'fist') {
        const open = D.open.length ? mean(D.open[D.open.length - 1].bends) : 30;
        if (mean(r.bends) < open + 50) msg = 'กำให้แน่นขึ้นอีกนิด';
        else if (!still) msg = 'ค้างไว้นิ่งๆ';
        else { D.fist.push({ bends: r.bends, reachOut: r.reachOut }); cal.got += dt; }
      } else if (s.key === 'pinch') { D.pinch.push(r.gap); cal.got += dt; }
      else if (s.key === 'reach') {
        if (!r.fingers.index) msg = 'ชูนิ้วชี้ค้างไว้ แล้ววน';
        else { D.reach.push(r.aim); if (!r.fingers.middle) D.point.push({ spread: r.spread, tdist: r.tdist }); cal.got += dt; }
      } else if (s.key === 'talk') {
        // compared with how the thumb sat while pointing in the step before
        const base = D.point.length ? D.point.reduce((n, p) => n + p.spread, 0) / D.point.length : 30;
        if (!r.fingers.index || r.fingers.middle) msg = 'ชูนิ้วชี้นิ้วเดียว แล้วกางนิ้วโป้งออก';
        else if (r.spread < base + 12) msg = 'กางนิ้วโป้งออกอีกนิด';
        else if (!still) msg = 'ค้างไว้นิ่งๆ';
        else { D.talk.push({ spread: r.spread, tdist: r.tdist }); cal.got += dt; }
      }
    }
    cal.msg = msg;
    if (cal.got >= s.ms) {
      // check the step made sense before moving on
      const q = (arr, k) => { const a = [...arr].sort((x, y) => x - y); return a[Math.min(a.length - 1, Math.floor(k * a.length))]; };
      if (s.key === 'pinch' && !(q(D.pinch, 0.9) - q(D.pinch, 0.1) > 0.35)) { D.pinch = []; cal.got = 0; cal.msg = 'ยังไม่เห็นจีบชัดๆ ลองให้ปลายนิ้วชนกันแล้วกางออกกว้างๆ'; return calRender(); }
      if (s.key === 'reach' && !(q(D.reach.map((p) => p.x), 0.95) - q(D.reach.map((p) => p.x), 0.05) > 0.18 && q(D.reach.map((p) => p.y), 0.95) - q(D.reach.map((p) => p.y), 0.05) > 0.14)) { D.reach = []; cal.got = 0; cal.msg = 'วาดวงให้กว้างขึ้นอีก'; return calRender(); }
      cal.i++; cal.got = 0; cal.last = null; cal.msg = '';
      chime('done');
      if (cal.i >= CAL_STEPS.length) return calFinish();
    }
    calRender();
  }
  const d2xy = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
  // from what was measured to thresholds: a skipped step keeps the default for its part
  function calBuild(D) {
    const avg = (arr, f) => arr.reduce((n, x) => n + f(x), 0) / arr.length;
    const q = (arr, k) => { const a = [...arr].sort((x, y) => x - y); return a[Math.min(a.length - 1, Math.floor(k * a.length))]; };
    const out = { v: 1, at: Date.now(), fingers: {}, thumb: { on: 1.12, off: 0.95 }, pinch: { on: 0.34, off: 0.5 }, reach: { x0: 0.08, x1: 0.92, y0: 0.08, y1: 0.92 }, size: 0 };
    for (const n of ['index', 'middle', 'ring', 'pinky']) {
      if (!D.open.length || !D.fist.length) { out.fingers[n] = { on: 45, off: 80 }; continue; }
      // straight from a quarter of the way between your open and your fist bend, curled from a bit under half
      const o = avg(D.open, (x) => x.bends[n]), span = Math.max(40, avg(D.fist, (x) => x.bends[n]) - o);
      out.fingers[n] = { on: Math.round(o + span * 0.25), off: Math.round(o + span * 0.45) };
    }
    if (D.open.length && D.fist.length) {
      const to = avg(D.open, (x) => x.reachOut), tf = avg(D.fist, (x) => x.reachOut);
      if (to - tf > 0.1) out.thumb = { on: +(tf + (to - tf) * 0.6).toFixed(3), off: +(tf + (to - tf) * 0.35).toFixed(3) };
      out.size = +avg(D.open, (x) => x.size).toFixed(4);
    }
    if (D.pinch.length > 10) {
      const lo = q(D.pinch, 0.1), hi = q(D.pinch, 0.9), on = Math.min(0.5, Math.max(0.15, lo + (hi - lo) * 0.3));
      out.pinch = { on: +on.toFixed(3), off: +Math.min(0.8, Math.max(on + 0.08, lo + (hi - lo) * 0.5)).toFixed(3) };
    }
    // your L against your plain point: the line between them, nearer the point side so a lazy L still counts
    if (D.point.length > 10 && D.talk.length > 10) {
      const pS = q(D.point.map((p) => p.spread), 0.8), lS = q(D.talk.map((p) => p.spread), 0.2), pD = q(D.point.map((p) => p.tdist), 0.8), lD = q(D.talk.map((p) => p.tdist), 0.2);
      if (lS - pS > 6) {
        const near = lD - pD > 0.05;   // the thumb tip distance only helps when it differs too
        out.talk = { on: Math.round(pS + (lS - pS) * 0.5), off: Math.round(pS + (lS - pS) * 0.25), don: +(near ? pD + (lD - pD) * 0.5 : 0.2).toFixed(3), doff: +(near ? pD + (lD - pD) * 0.25 : 0.15).toFixed(3) };
      }
    }
    if (D.reach.length > 10) {
      const xs = D.reach.map((p) => p.x), ys = D.reach.map((p) => p.y);
      out.reach = { x0: +q(xs, 0.05).toFixed(3), x1: +q(xs, 0.95).toFixed(3), y0: +q(ys, 0.05).toFixed(3), y1: +q(ys, 0.95).toFixed(3) };
    }
    return out;
  }
  function calFinish() {
    const c = calBuild(cal.data);
    try { localStorage.setItem('ao.handCal', JSON.stringify(c)); } catch { /* private mode: this session only */ }
    if (handMod) handMod.setCalibration(c);
    cal.done = c;
    hands.pause(false);   // try the gestures with the new fit (the card's buttons work by pointing too)
    calRender();
  }
  $('#cmCalBox').addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (e.target === e.currentTarget || (b && b.hasAttribute('data-cal-x'))) return calClose();
    if (!b) return;
    if (b.hasAttribute('data-cal-skip')) { cal.i++; cal.got = 0; cal.msg = ''; if (cal.i >= CAL_STEPS.length) calFinish(); else calRender(); }
    else if (b.hasAttribute('data-cal-again')) calOpen();
    else if (b.hasAttribute('data-cal-reset')) {
      try { localStorage.removeItem('ao.handCal'); } catch { /* ignore */ }
      if (handMod) handMod.setCalibration(null);
      toast('กลับไปใช้ค่าเริ่มต้นแล้ว', 'ok');
      calClose();
    }
  });
  $('#cm3d').classList.toggle('on', br.mode3d);
  $('#cm3d').querySelector('b').textContent = br.mode3d ? '3D' : '2D';
  function openCodemap() {
    if (!$('#codemapDialog').open) {
      $('#codemapDialog').showModal();
      // showModal focuses the search box: keys (V to point & speak) should reach the page until you click it
      if (document.activeElement && document.activeElement.blur) document.activeElement.blur();
    }
    // permission requests show inside the hub too (it covers the office)
    $('#codemapDialog .cm-stage').appendChild($('#permits'));
    renderDev();
    br.fit = true; br.moved = false;
    loadBrainHistory();
    renderCodemap();
    loadCodemap();
  }
  // pan / zoom / pick
  const brCanvas = $('#cmBrain');
  brCanvas.addEventListener('pointerdown', (e) => {
    brCanvas.setPointerCapture(e.pointerId);
    br.ptrs.set(e.pointerId, { x: e.offsetX, y: e.offsetY });
    br.drag = { x: e.offsetX, y: e.offsetY, vx: br.view.x, vy: br.view.y, moved: false, pinch: br.ptrs.size === 2 ? null : undefined };
    br.anim = null;
  });
  brCanvas.addEventListener('pointermove', (e) => {
    const p = br.ptrs.get(e.pointerId);
    if (!p) { const n = brHit(e.offsetX, e.offsetY); br.hover = n ? n.id : null; brCanvas.style.cursor = n ? 'pointer' : 'grab'; return; }
    p.x = e.offsetX; p.y = e.offsetY;
    if (br.ptrs.size === 2) {   // pinch
      const [a, b] = [...br.ptrs.values()], d = Math.hypot(a.x - b.x, a.y - b.y), mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
      if (!br.drag.pinch) br.drag.pinch = { d, k: br.view.k, mx, my, x: br.view.x, y: br.view.y };
      const P = br.drag.pinch, k = Math.max(0.25, Math.min(4, P.k * d / P.d));
      br.view = { k, x: mx - (P.mx - P.x) * (k / P.k), y: my - (P.my - P.y) * (k / P.k) };
      br.drag.moved = br.moved = true;
      return;
    }
    const dx = e.offsetX - br.drag.x, dy = e.offsetY - br.drag.y;
    if (Math.abs(dx) + Math.abs(dy) > 4) br.drag.moved = br.moved = true;
    if (br.drag.moved) { br.view.x = br.drag.vx + dx; br.view.y = br.drag.vy + dy; brCanvas.style.cursor = 'grabbing'; }
  });
  const brUp = (e) => {
    if (!br.ptrs.has(e.pointerId)) return;
    br.ptrs.delete(e.pointerId);
    if (br.ptrs.size) return;
    if (!br.drag.moved) { const n = brHit(e.offsetX, e.offsetY); brSelect(n ? n.id : null, !!n && e.pointerType !== 'mouse'); }
    br.drag = null;
    brCanvas.style.cursor = 'grab';
  };
  brCanvas.addEventListener('pointerup', brUp);
  brCanvas.addEventListener('pointercancel', brUp);
  brCanvas.addEventListener('pointerleave', () => { if (!br.ptrs.size) br.hover = null; });
  brCanvas.addEventListener('wheel', (e) => {
    e.preventDefault();
    const k = Math.max(0.25, Math.min(4, br.view.k * Math.exp(-e.deltaY * 0.0015)));
    br.view = { k, x: e.offsetX - (e.offsetX - br.view.x) * (k / br.view.k), y: e.offsetY - (e.offsetY - br.view.y) * (k / br.view.k) };
    br.moved = true; br.anim = null;
  }, { passive: false });
  $('#cmSide').addEventListener('click', (ev) => {
    const b = ev.target.closest('.br-file');
    if (!b) return;
    const rc = cm.data && (cm.data.recent || []).find((r) => r.file === b.dataset.file);
    if (rc && rc.taskId) openDiff({ taskId: rc.taskId, file: rc.file }); else copyText(b.dataset.file);
  });
  $('#cmLive').addEventListener('click', (ev) => {
    if (ev.target.closest('[data-chg-list]')) { brChg.open = false; brGit.open = false; openChanges(); return; }
    const b = ev.target.closest('.cm-chip');
    const n = b && brNodeOf(b.dataset.file);
    if (n) brSelect(n.id, true);
  });
  $('#cmSide').addEventListener('click', (ev) => {
    if (ev.target.closest('[data-askai]')) { brAsk(); return; }
    const hit = ev.target.closest('.br-hit');
    if (hit) {
      const local = !state.client || state.client.local;
      if (local) edOpenFile(hit.dataset.file, Number(hit.dataset.line)); else copyText(`${hit.dataset.file}:${hit.dataset.line}`);
      return;
    }
    const go = ev.target.closest('.br-sfile .br-go');
    if (go && go.dataset.node !== '' && br.by.has(go.dataset.node)) brSelect(go.dataset.node, true);
  });
  $('#cmFit').addEventListener('click', () => { if (br.mode3d && br.h3) return br.h3.fit(); br.anim = null; br.fit = true; br.moved = false; });
  $('#cmRefresh').addEventListener('click', () => loadCodemap(true));
  $('#cmClose').addEventListener('click', () => $('#codemapDialog').close());

  /* ================= Hermes' shop: Claude Code plugins (install, uninstall, switch on and off) ================= */

  const SHOP_CATS = { development: 'พัฒนาโปรแกรม', productivity: 'งานทั่วไป', database: 'ฐานข้อมูล', monitoring: 'มอนิเตอร์', security: 'ความปลอดภัย', design: 'ออกแบบ', deployment: 'Deploy', automation: 'อัตโนมัติ', testing: 'ทดสอบ', learning: 'เรียนรู้', math: 'คณิต', location: 'แผนที่', migration: 'ย้ายระบบ' };
  const SHOP_PART = { Skills: 'Skill', Agents: 'Agent', Hooks: 'Hook', 'MCP servers': 'MCP', 'LSP servers': 'LSP', Commands: 'คำสั่ง' };
  const shopS = { tab: 'all', cat: '', q: '', sort: 'pop', items: [], total: 0, sel: null, details: new Map(), installed: [], busy: null, seq: 0, project: '' };
  const kFmt = (n) => (n >= 1e6 ? `${(n / 1e6).toFixed(1)}M` : n >= 1e3 ? `${Math.round(n / 1e3)}k` : String(n || 0));
  const tokFmt = (n) => (n >= 1000 ? `~${(n / 1000).toFixed(1)}k` : `~${n}`);
  async function loadShop(force, more) {
    const my = ++shopS.seq;
    if (!more) $('#shopList').innerHTML = '<div class="shop-empty">กำลังโหลดรายการจาก marketplace…</div>';
    const res = await requestDir({ t: 'plugins-get', force: !!force, tab: shopS.tab, cat: shopS.cat, q: shopS.q, sort: shopS.sort, offset: more ? shopS.items.length : 0, limit: 60 });
    if (my !== shopS.seq || !res) { if (!res && !more) $('#shopList').innerHTML = '<div class="shop-empty">โหลดรายการไม่สำเร็จ ถ้าเพิ่งอัปเดตแอป ให้ออกจากแอปแล้วเปิดใหม่</div>'; return; }
    shopS.items = more ? [...shopS.items, ...res.items] : res.items;
    shopS.total = res.total; shopS.installed = res.installed || []; shopS.project = res.project || '';
    shopS.error = res.error;
    if (!more) shopS.cats = res.cats || {};
    renderShop();
    shopBudget();
  }
  // what the plugins switched on add to every run of every agent
  async function shopBudget() {
    const on = shopS.installed.filter((p) => p.enabled && p.scope !== 'synced');
    let sum = 0, known = 0;
    for (const p of on) { const d = await shopDetailsOf(p.id); if (d && !d.external) { sum += d.alwaysOn; known++; } }
    $('#shopBudget').innerHTML = `<span>เปิดใช้อยู่ <b>${on.length}</b> ตัว</span><span>ทุกงานของพนักงานอ่านเพิ่ม <b>${tokFmt(sum)} token</b>${known < on.length ? ' (บางตัวคำนวณไม่ได้)' : ''}</span><span class="sb-note">ปิดแล้วไม่โหลดเลย ไม่กิน token · มีผลกับงานรอบถัดไป</span>`;
  }
  async function shopDetailsOf(id) {
    if (shopS.details.has(id)) return shopS.details.get(id);
    const r = await requestDir({ t: 'plugin-details', id });
    const d = r ? r.details || null : null;
    shopS.details.set(id, d);
    return d;
  }
  function shopCard(x) {
    const st = x.inst ? (x.inst.enabled ? '<span class="sh-st on">✓ ใช้งานอยู่</span>' : '<span class="sh-st off">ติดตั้งแล้ว · ปิดอยู่</span>') : '';
    const official = x.author === 'Anthropic' ? '<span class="sh-badge">Anthropic</span>' : '';
    return `<button type="button" class="shop-card${shopS.sel === x.id ? ' sel' : ''}${x.inst ? ' inst' : ''}" data-id="${esc(x.id)}">
      <div class="sh-top"><b>${esc(x.name)}</b>${official}<span class="spacer"></span>${st}</div>
      <p>${esc(x.desc || 'ไม่มีคำอธิบาย')}</p>
      <div class="sh-foot">${x.category ? `<span class="sh-cat">${esc(SHOP_CATS[x.category] || x.category)}</span>` : ''}${x.author && x.author !== 'Anthropic' ? `<span>โดย ${esc(x.author)}</span>` : ''}<span class="spacer"></span>${x.installs ? `<span>${ic('download')} ${kFmt(x.installs)}</span>` : ''}</div>
    </button>`;
  }
  function renderShop() {
    const inst = shopS.installed;
    $('#shopSub').textContent = `plugin และ skill ของ Claude Code · ติดตั้งแล้ว ${new Set(inst.map((p) => p.id)).size} ตัว`;
    $$('#shopTab [data-tab]').forEach((b) => b.setAttribute('aria-selected', String(b.dataset.tab === shopS.tab)));
    const cats = Object.entries(shopS.cats || {}).sort((a, b) => b[1] - a[1]);
    $('#shopCats').innerHTML = [['', 'ทุกหมวด'], ...cats.map(([k]) => [k, SHOP_CATS[k] || k])].map(([k, n]) => `<button type="button" class="chip${shopS.cat === k ? ' on' : ''}" data-cat="${esc(k)}">${esc(n)}</button>`).join('');
    const list = $('#shopList');
    if (shopS.error && !shopS.items.length) { list.innerHTML = `<div class="shop-empty">อ่านรายการ plugin ไม่ได้<br><small>${esc(shopS.error)}</small></div>`; return; }
    list.innerHTML = shopS.items.length
      ? shopS.items.map(shopCard).join('') + (shopS.items.length < shopS.total ? `<button type="button" class="btn small shop-more" id="shopMore">ดูเพิ่ม (${shopS.total - shopS.items.length})</button>` : '')
      : `<div class="shop-empty">${shopS.tab === 'installed' ? 'ยังไม่ได้ติดตั้ง plugin' : 'ไม่พบ plugin ที่ค้นหา'}</div>`;
    renderShopDetail();
  }
  async function renderShopDetail() {
    const box = $('#shopDetail');
    const x = shopS.items.find((i) => i.id === shopS.sel);
    $('.shop-body').classList.toggle('show-detail', !!x);
    if (!x) { box.innerHTML = '<div class="shop-hint"><div>' + ic('plug') + '</div><b>เลือก plugin เพื่อดูรายละเอียด</b><p>ดูได้ว่าในนั้นมี skill, agent, MCP อะไร และติดแล้วพนักงานต้องอ่านเพิ่มกี่ token ทุกงาน</p></div>'; return; }
    const local = !state.client || state.client.local !== false;
    const inst = x.inst, busy = shopS.busy === x.id;
    const scopeName = (p) => (p.scope === 'user' ? 'ทุกโปรเจกต์' : p.scope === 'local' || p.scope === 'project' ? `เฉพาะโปรเจกต์${p.projectPath ? ` (${p.projectPath.split(/[\\/]/).pop()})` : ''}` : 'ซิงก์จากบัญชี claude.ai');
    const acts = !local ? '<p class="field-note">ติดตั้งหรือเปลี่ยน plugin ได้จากคอมเครื่องนี้เท่านั้น</p>'
      : inst && inst.scope === 'synced' ? '<p class="field-note">plugin นี้ซิงก์มาจากบัญชี claude.ai จัดการที่นั่น</p>'
      : inst ? `<label class="set-row sh-toggle"><span class="sr-text"><b>เปิดใช้งาน</b><small>ติดตั้งแบบ${esc(scopeName(inst))}</small></span><input type="checkbox" class="switch" id="shOn" ${inst.enabled ? 'checked' : ''} ${busy ? 'disabled' : ''}></label>
        <button type="button" class="btn small ghost danger" id="shUninstall" ${busy ? 'disabled' : ''}>ถอนการติดตั้ง</button>`
      : `<label class="sh-scope">ติดตั้งให้<select id="shScope"><option value="user">ทุกโปรเจกต์</option><option value="local">เฉพาะโปรเจกต์ ${esc(shopS.project)}</option></select></label>
        <button type="button" class="btn primary" id="shInstall" ${busy ? 'disabled' : ''}>${busy ? 'กำลังติดตั้ง…' : 'ติดตั้ง'}</button>
        <p class="sh-warn">plugin รันโค้ดบนเครื่องคุณได้ ติดตั้งเฉพาะตัวที่เชื่อถือ${x.author === 'Anthropic' ? '' : ' (ตัวนี้ไม่ได้ทำโดย Anthropic)'}</p>`;
    box.innerHTML = `<button type="button" class="btn small ghost sh-back" id="shBack">‹ กลับ</button>
      <h3>${esc(x.name)}</h3>
      <div class="sh-meta">${x.author ? `<span>โดย ${esc(x.author)}</span>` : ''}<span>${esc(x.marketplace)}</span>${x.installs ? `<span>${ic('download')} ${kFmt(x.installs)} ครั้ง</span>` : ''}${x.category ? `<span>${esc(SHOP_CATS[x.category] || x.category)}</span>` : ''}</div>
      <p class="sh-desc">${esc(x.desc || '')}</p>
      ${x.homepage ? `<a class="sh-link" href="${esc(x.homepage)}" target="_blank" rel="noopener">เปิดหน้าเว็บของ plugin ↗</a>` : ''}
      <div class="sh-cost" id="shCost"><span class="sh-load">กำลังคำนวณ token…</span></div>
      <div class="sh-acts">${acts}</div>`;
    $('#shBack').addEventListener('click', () => { shopS.sel = null; renderShop(); });
    if ($('#shInstall')) $('#shInstall').addEventListener('click', () => shopDo(x, 'install', $('#shScope').value));
    if ($('#shOn')) $('#shOn').addEventListener('change', (e) => shopDo(x, e.target.checked ? 'enable' : 'disable', inst.scope));
    if ($('#shUninstall')) $('#shUninstall').addEventListener('click', async () => { if (await ask({ title: `ถอน ${x.name}?`, text: 'ถ้าแค่ไม่อยากให้กิน token ใช้ปิดแทนก็ได้ เปิดกลับได้ทันที', ok: 'ถอนการติดตั้ง', danger: true })) shopDo(x, 'uninstall', inst.scope); });
    const d = await shopDetailsOf(x.id);
    if (shopS.sel !== x.id || !$('#shCost')) return;
    $('#shCost').innerHTML = d && !d.external
      ? `<div class="sh-tok"><b>${tokFmt(d.alwaysOn)} token</b><span>เพิ่มทุกงานของพนักงานแต่ละคน${inst && !inst.enabled ? ' (ตอนนี้ปิดอยู่ จึงไม่กิน)' : ''}</span></div>
        <ul class="sh-parts">${d.parts.filter((p) => p.count).map((p) => `<li><span>${esc(SHOP_PART[p.kind] || p.kind)} ${p.count}</span><small>${esc(p.names)}</small></li>`).join('') || '<li><small>ไม่มีส่วนประกอบ</small></li>'}</ul>
        ${d.parts.some((p) => /MCP/.test(p.kind) && p.count) ? '<p class="sh-warn">ตัวเลขนี้ยังไม่รวมเครื่องมือของ MCP ซึ่งคิด token ตอนทำงานจริง</p>' : ''}
        ${d.perComponent.some((c) => c.onInvoke) ? `<p class="field-note">ตอนเรียกใช้จริงจะอ่านเพิ่มครั้งละ ${d.perComponent.filter((c) => c.onInvoke).map((c) => `${esc(c.name)} ${tokFmt(c.onInvoke)}`).join(', ')}</p>` : ''}`
      : d && d.external ? '<p class="field-note">plugin นี้มาจาก marketplace ภายนอก จะรู้จำนวน token หลังติดตั้ง</p>' : '<p class="field-note">คำนวณ token ไม่ได้ ลองกดโหลดรายการใหม่</p>';
  }
  async function shopDo(x, action, scope, accept) {
    shopS.busy = x.id;
    renderShopDetail();
    const label = { install: 'ติดตั้ง', uninstall: 'ถอน', enable: 'เปิด', disable: 'ปิด' }[action];
    const r = await requestDir({ t: 'plugin-action', id: x.id, action, scope, accept });
    shopS.busy = null;
    if (r && r.confirm) {
      const yes = await ask({ title: 'ยืนยันคำสั่งติดตั้ง', text: `${r.message}\n\n${r.confirm.command}`, ok: 'รันคำสั่งและติดตั้ง', danger: true });
      if (yes) return shopDo(x, action, scope, r.confirm.sha256);
      renderShopDetail();
      return;
    }
    if (r) toast(r.ok ? `${label} ${x.name} แล้ว · มีผลกับงานรอบถัดไป` : `${label} ${x.name} ไม่สำเร็จ: ${r.message || ''}`, r.ok ? 'ok' : 'error');
    shopS.details.delete(x.id);
    await loadShop(false);
  }
  function openShop() {
    if (!$('#shopDialog').open) $('#shopDialog').showModal();
    shopS.sel = null;
    loadShop(false);
  }
  $('#shopList').addEventListener('click', (e) => {
    if (e.target.closest('#shopMore')) { loadShop(false, true); return; }
    const b = e.target.closest('.shop-card');
    if (!b) return;
    shopS.sel = b.dataset.id;
    $$('.shop-card', $('#shopList')).forEach((c) => c.classList.toggle('sel', c === b));
    renderShopDetail();
  });
  $('#shopCats').addEventListener('click', (e) => { const b = e.target.closest('[data-cat]'); if (!b) return; shopS.cat = b.dataset.cat; shopS.sel = null; loadShop(false); });
  $('#shopTab').addEventListener('click', (e) => { const b = e.target.closest('[data-tab]'); if (!b) return; shopS.tab = b.dataset.tab; shopS.sel = null; loadShop(false); });
  let shopQT = 0;
  $('#shopSearch').addEventListener('input', () => { clearTimeout(shopQT); shopQT = setTimeout(() => { shopS.q = $('#shopSearch').value.trim(); shopS.sel = null; loadShop(false); }, 250); });
  $('#shopSort').addEventListener('change', () => { shopS.sort = $('#shopSort').value; loadShop(false); });
  $('#shopRefresh').addEventListener('click', () => { shopS.details.clear(); loadShop(true); });
  $('#shopClose').addEventListener('click', () => $('#shopDialog').close());

  /* ================= workspace rail: point someone at another repo or folder, the team stays on the project ================= */
  const wsState = { open: null, info: new Map() };   // open: '' = the project, else a folder's path; info: path → git line
  const wsKey = (p) => String(p || '').toLowerCase();
  const wsList = () => (state.config && state.config.workspaces) || [];
  const wsProject = () => ((state.config && state.config.projects) || []).find((p) => p.id === state.config.activeProject) || { id: '', name: 'โปรเจกต์' };
  const wsHere = (key) => [...state.agents.values()].filter((a) => (key ? a.ws && wsKey(a.ws.path) === wsKey(key) : !a.ws));
  function renderWsRail() {
    const rail = $('#wsRail');
    if (!rail || !state.config) return;
    const p = wsProject();
    const items = [{ key: '', name: p.name, mono: pjMono(p.name), hue: pjHue(p.id), home: true }, ...wsList().map((w) => ({ key: w.path, ...w }))];
    const local = !state.client || state.client.local;
    // the project on top, then the side work: who is there (faces), who works (a pulse), the name slides out on hover
    const html = '<span class="wr-lab">หลัก</span>' + items.map((it, i) => {
      const here = wsHere(it.key), busy = here.some((a) => a.status === 'working');
      const tip = `${it.home ? `${it.name} (โปรเจกต์หลักที่ทีมอยู่)` : `${it.name} · ${it.key}`}${here.length ? ` · ${here.length} คน` : ''}${i < 9 ? ` · Alt+${i + 1}` : ''}`;
      const faces = !it.home && here.length ? `<span class="wr-faces">${here.slice(0, 2).map((a) => `<img src="${avatarURL(a.look)}" alt="" style="border-color:${esc(a.look.shirt)}">`).join('')}${here.length > 2 ? `<b>+${here.length - 2}</b>` : ''}</span>` : '';
      const sub = it.home ? 'โปรเจกต์หลัก' : here.length ? `${here.map((a) => a.name).slice(0, 3).join(', ')}${busy ? ' · กำลังทำ' : ''}` : 'ยังไม่มีใครทำ';
      return `${i === 1 ? '<i class="wr-sep" aria-hidden="true"></i><span class="wr-lab">งานเสริม</span>' : ''}<button type="button" class="wr-item${it.home ? ' home' : ''}${wsState.open === it.key ? ' open' : ''}${busy ? ' working' : ''}" data-ws="${esc(it.key)}" style="--ph:${it.hue}" aria-label="${esc(tip)}">${esc(it.mono)}${faces}${busy ? '<span class="wr-busy" aria-hidden="true"></span>' : ''}<span class="wr-tip" aria-hidden="true"><b>${esc(it.name)}</b><small>${esc(sub)}</small>${i < 9 ? `<kbd>Alt ${i + 1}</kbd>` : ''}</span></button>`;
    }).join('') + (local ? `${items.length === 1 ? '<i class="wr-sep" aria-hidden="true"></i>' : ''}<button type="button" class="wr-add" data-ws-add aria-label="ชี้ repo หรือโฟลเดอร์ให้ทีมไปทำ">＋<span class="wr-tip" aria-hidden="true"><b>เพิ่มงานเสริม</b><small>ชี้ repo หรือโฟลเดอร์ ทีมไม่ต้องย้ายโปรเจกต์</small></span></button>` : '');
    if (rail.dataset.html !== html) { rail.innerHTML = html; rail.dataset.html = html; placeWsRail(); }
    if (wsState.open !== null) renderWsCard();
    if ($('#editorDialog').open) try { edRootRender(); } catch { /* the editor block has not run yet */ }
  }
  /* the rail sits in the free band of the left edge: under the clock and quota row, above the minimap (centred in the
     middle of the screen it went over the quota row on a short window, 9 Dec 2026). No room for the column = a row under
     the quota row. On the phone (a row by its own CSS) it goes right under the clock and chips, which wrap to two lines on a
     narrow screen with the quota chip (it sat at a fixed 42px over the second line); what opens under it follows (--below-rail). */
  function placeWsRail() {
    const rail = $('#wsRail'), stage = rail && rail.offsetParent;
    if (!stage) return;
    rail.classList.remove('wr-row');
    rail.style.top = ''; rail.style.transform = '';
    const sr = stage.getBoundingClientRect(), hud = $('.hud-tl').getBoundingClientRect();
    const under = () => stage.style.setProperty('--below-rail', `${Math.round(rail.getBoundingClientRect().bottom - sr.top + 8)}px`);
    if (getComputedStyle(rail).flexDirection !== 'column') {
      if (hud.height) rail.style.top = `${Math.round(hud.bottom - sr.top + 6)}px`;
      return under();
    }
    const mini = document.querySelector('.stage canvas.minimap'), bl = $('.hud-bl');
    const low = [mini, bl].map((e) => e && e.offsetParent ? e.getBoundingClientRect().top : Infinity).reduce((a, b) => Math.min(a, b), sr.bottom);
    const top = hud.bottom - sr.top + 12, bottom = low - sr.top - 12, h = rail.offsetHeight;
    if (h <= bottom - top) {
      // as near the middle as the band lets it
      rail.style.top = `${Math.round(Math.max(top, Math.min(bottom - h, (sr.height - h) / 2)))}px`;
      rail.style.transform = 'none';
    } else {
      rail.classList.add('wr-row');
      rail.style.top = `${Math.round(top - 4)}px`;
      rail.style.transform = 'none';
    }
    under();
  }
  {
    let railT = 0;
    const again = () => { cancelAnimationFrame(railT); railT = requestAnimationFrame(placeWsRail); };
    addEventListener('resize', again);
    if (window.ResizeObserver) { const ro = new ResizeObserver(again); for (const s of ['.hud-tl', '.hud-bl', '.stage']) { const e = $(s); if (e) ro.observe(e); } }
    setTimeout(again, 1500);   // the minimap appears after the office is drawn
  }
  function wsGitLine(key) {
    if (!wsState.info.has(wsKey(key))) return 'กำลังดู git…';
    const g = wsState.info.get(wsKey(key));
    if (!g) return 'ไม่ใช่ git repo';
    return `${g.branch || 'ไม่มี branch'}${g.ahead ? ` ↑${g.ahead}` : ''}${g.behind ? ` ↓${g.behind}` : ''} · ${g.changes ? `ค้าง ${g.changes} ไฟล์` : 'ไม่มีไฟล์ค้าง'}`;
  }
  function renderWsCard() {
    const card = $('#wsCard'), key = wsState.open;
    const btn = key !== null && $(`#wsRail [data-ws="${CSS.escape(key)}"]`);
    if (!btn) { card.hidden = true; wsState.open = null; return; }
    const home = key === '', p = wsProject(), w = home ? null : wsList().find((x) => wsKey(x.path) === wsKey(key));
    const here = wsHere(key), others = [...state.agents.values()].filter((a) => !here.includes(a));
    const name = home ? p.name : w.name, where = home ? state.config.workspace : w.path;
    const html = `<div class="wc-head"><span class="wc-mono">${esc(home ? pjMono(p.name) : w.mono)}</span><span class="wc-t"><b>${esc(name)}</b><span class="wc-path" title="${esc(where)}">${esc(where)}</span></span><button type="button" class="wc-x" data-wc="close" aria-label="ปิด">✕</button></div>
      <div class="wc-git">${esc(wsGitLine(key))}</div>
      <div class="wc-sec">${home ? 'ทำงานในโปรเจกต์' : 'ทำงานที่นี่'} · ${here.length} คน</div>
      <ul class="wc-people">${here.map((a) => `<li style="--ag:${esc(a.look.shirt)}"><img src="${avatarURL(a.look)}" alt=""><span class="wc-who"><b>${esc(a.name)}</b><small data-s="${statusKey(a)}">${esc(a.status === 'working' ? a.activityText || 'กำลังทำงาน' : statusText(a))}</small></span><button type="button" data-wc="chat" data-id="${esc(a.id)}">แชท</button>${home ? '' : `<button type="button" class="ghost" data-wc="home" data-id="${esc(a.id)}" title="ให้กลับมาทำที่ ${esc(p.name)}">กลับ</button>`}</li>`).join('') || `<li class="wc-empty">${home ? 'ทุกคนออกไปทำที่อื่นอยู่' : 'ยังไม่มีใครทำที่นี่ เลือกคนด้านล่างได้เลย'}</li>`}</ul>
      ${others.length ? `<div class="wc-sec">${home ? 'เรียกกลับมาทำที่โปรเจกต์' : 'ส่งคนมาทำที่นี่'}</div><div class="wc-pick">${others.map((a) => `<button type="button" data-wc="send" data-id="${esc(a.id)}" title="ตอนนี้ทำที่ ${esc(a.ws ? a.ws.name : p.name)}" style="--ag:${esc(a.look.shirt)}"><img src="${avatarURL(a.look)}" alt="">${esc(a.name)}</button>`).join('')}</div>` : ''}
      <div class="wc-note">${home ? 'ticket และประชุมทำที่โปรเจกต์เสมอ' : 'แชทกับคนที่อยู่ที่นี่ทำในโฟลเดอร์นี้ ไม่แตะโปรเจกต์ · ticket ยังทำที่โปรเจกต์'}</div>
      <div class="wc-foot"><button type="button" class="ghost" data-wc="code">ดูโค้ดที่นี่</button>${home ? '' : '<button type="button" class="ghost danger" data-wc="remove">เอาออกจากแถบ</button>'}</div>`;
    card.style.setProperty('--ph', home ? pjHue(p.id) : w.hue);
    if (card.dataset.html !== html) { card.innerHTML = html; card.dataset.html = html; }
    card.hidden = false;
    const r = btn.getBoundingClientRect(), sr = $('.stage').getBoundingClientRect();
    const row = $('#wsRail').classList.contains('wr-row');   // the rail as a row: the card opens under it, not beside the button
    card.style.left = row ? '14px' : '';
    card.style.top = row ? `${Math.round($('#wsRail').getBoundingClientRect().bottom - sr.top + 8)}px`
      : `${Math.round(Math.max(8, Math.min(r.top - sr.top - 10, sr.height - card.offsetHeight - 8)))}px`;
  }
  async function wsLoadInfo() {
    const res = await requestDir({ t: 'ws-list' });
    if (!res || !res.list) return;
    wsState.info.set('', res.home || null);
    for (const w of res.list) wsState.info.set(wsKey(w.path), w.git || null);
    if (wsState.open !== null) renderWsCard();
  }
  function wsClose() { wsState.open = null; $('#wsCard').hidden = true; renderWsRail(); }
  function wsOpen(key) {
    if (wsState.open === key) return wsClose();
    wsState.open = key;
    renderWsRail();
    wsLoadInfo();
  }
  async function wsAdd(agentId) {
    const dir = await pickFolder(state.config.workspace);
    if (!dir) return;
    const res = await requestDir({ t: 'ws-add', path: dir, agentId });
    if (res && res.added) { toast(`เพิ่ม ${res.added} ในแถบแล้ว เลือกคนไปทำได้เลย`, 'ok'); wsOpen(res.added); }
  }
  $('#wsRail').addEventListener('click', (e) => {
    if (e.target.closest('[data-ws-add]')) return wsAdd();
    const b = e.target.closest('[data-ws]');
    if (b) wsOpen(b.dataset.ws);
  });
  $('#wsCard').addEventListener('click', async (e) => {
    const b = e.target.closest('[data-wc]');
    if (!b) return;
    const act = b.dataset.wc, key = wsState.open;
    if (act === 'close') return wsClose();
    if (act === 'code') { wsClose(); return openEditor(key || ''); }
    if (act === 'chat') return openChat(b.dataset.id, 'phone');
    if (act === 'home') return send({ t: 'ws-assign', agentId: b.dataset.id, path: null });
    if (act === 'send') return send({ t: 'ws-assign', agentId: b.dataset.id, path: key || null });
    if (act === 'remove') {
      const w = wsList().find((x) => wsKey(x.path) === wsKey(key));
      if (w && await ask({ title: `เอา ${w.name} ออกจากแถบ?`, text: 'คนที่ทำอยู่ที่นี่จะกลับไปทำที่โปรเจกต์ ไฟล์ในโฟลเดอร์ไม่ถูกลบ', ok: 'เอาออก', danger: true })) { send({ t: 'ws-remove', path: w.path }); wsClose(); }
    }
  });
  $('#chatWs').addEventListener('click', async () => {
    const a = state.agents.get(state.chatWith);
    if (a && a.ws && await ask({ title: `ให้ ${a.name} กลับมาทำที่ ${wsProject().name}?`, text: `ตอนนี้แชทกับ ${a.name} ทำในโฟลเดอร์ ${a.ws.path}`, ok: 'กลับโปรเจกต์' })) send({ t: 'ws-assign', agentId: a.id, path: null });
  });
  // the path, not closest(): a click on the rail redraws it, so the button is gone from the page by the time this runs
  document.addEventListener('click', (e) => { if (wsState.open !== null && !e.composedPath().some((el) => el.id === 'wsCard' || el.id === 'wsRail' || el.tagName === 'DIALOG')) wsClose(); });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && wsState.open !== null && !document.querySelector('dialog[open]')) { wsClose(); return; }
    if (!e.altKey || e.ctrlKey || e.metaKey || e.shiftKey || !/^Digit[1-9]$/.test(e.code) || document.querySelector('dialog[open]')) return;
    const b = $$('#wsRail [data-ws]')[Number(e.code.slice(5)) - 1];
    if (b) { e.preventDefault(); wsOpen(b.dataset.ws); }
  });

  /* ================= code editor (Dock → แก้โค้ด): Monaco, the editor inside VS Code, so files open and save in the app ================= */
  // tabs keep their Monaco models while the dialog is closed, so unsaved edits stay until the page reloads
  const ed = { tabs: [], cur: null, tab: 'files', open: new Set(), dirs: new Map(), git: null, index: null, mon: null, editor: null, diff: null, saving: false, qo: { sel: 0, list: [] }, ext: new Map(), why: lsGetSafe('ao.edWhy') !== '0', pane: 'files', sel: null, deco: [], root: '' };
  function lsGetSafe(k) { try { return localStorage.getItem(k); } catch { return null; } }
  // a phone (or a narrow window): one pane at a time, switched from the bar at the bottom
  const ED_SMALL = window.matchMedia('(max-width: 820px)');
  const ED_LANG = { vue: 'html', svelte: 'html', cjs: 'javascript', mjs: 'javascript', cts: 'typescript', mts: 'typescript', cshtml: 'razor', env: 'ini' };
  const ED_COL = { js: '#f0d64a', mjs: '#f0d64a', cjs: '#f0d64a', ts: '#4a9ff0', tsx: '#4a9ff0', jsx: '#5ad7ff', vue: '#41b883', json: '#c9a24a', css: '#a48bff', scss: '#e06aa0', html: '#e8743b', md: '#8d9bb8', cs: '#9b6ce0', py: '#5a8fd0', sql: '#e0a72e', yml: '#c45656', yaml: '#c45656' };
  const edBase = (f) => f.split('/').pop();
  const edDirty = (t) => t.model.getAlternativeVersionId() !== t.savedVer;
  const edLocal = () => !state.client || state.client.local;
  let edLoading = null;
  function edMonaco() {
    if (ed.mon) return Promise.resolve(ed.mon);
    if (!edLoading) {
      edLoading = new Promise((resolve, reject) => {
        const s = document.createElement('script');
        s.src = '/vendor/monaco/vs/loader.js';
        s.onload = () => {
          window.require.config({ paths: { vs: location.origin + '/vendor/monaco/vs' } });   // absolute: the language workers resolve it from a blob
          window.require(['vs/editor/editor.main'], () => { ed.mon = window.monaco; edSetup(); resolve(ed.mon); }, reject);
        };
        s.onerror = reject;
        document.head.appendChild(s);
      }).catch((e) => { edLoading = null; throw e; });
    }
    return edLoading;
  }
  function edSetup() {
    const M = ed.mon;
    M.editor.defineTheme('ao', { base: 'vs-dark', inherit: true, rules: [], colors: {
      'editor.background': '#0e182c', 'editorGutter.background': '#0e182c', 'minimap.background': '#0c1528', 'editor.lineHighlightBackground': '#16233f',
      'editorLineNumber.foreground': '#4a5878', 'editorLineNumber.activeForeground': '#ffc845', 'editorCursor.foreground': '#ffc845', 'editor.selectionBackground': '#2f4a7a',
      'diffEditor.insertedTextBackground': '#2ec4b62a', 'diffEditor.removedTextBackground': '#ff47572a', 'diffEditor.insertedLineBackground': '#2ec4b614', 'diffEditor.removedLineBackground': '#ff475714' } });
    const opts = { theme: 'ao', automaticLayout: true, fontFamily: '"IBM Plex Mono", Consolas, monospace', fontSize: 13.5, smoothScrolling: true, scrollBeyondLastLine: false, renderWhitespace: 'selection', readOnly: !edLocal(), lineDecorationsWidth: 14, ...edFit() };
    ed.editor = M.editor.create($('#edHost'), { ...opts, model: null });
    ed.diff = M.editor.createDiffEditor($('#edDiffHost'), { ...opts, originalEditable: false, renderSideBySide: !ED_SMALL.matches, useInlineViewWhenSpaceIsLimited: true });
    ED_SMALL.addEventListener('change', () => { ed.editor.updateOptions(edFit()); ed.diff.updateOptions({ ...edFit(), renderSideBySide: !ED_SMALL.matches }); edPane(ed.pane); });
    ed.deco = [ed.editor.createDecorationsCollection(), ed.diff.getModifiedEditor().createDecorationsCollection()];
    for (const e of [ed.editor, ed.diff.getModifiedEditor()]) {
      // the coloured bar beside the line numbers = lines an AI reply wrote: click it to see which one
      e.onMouseDown((ev) => {
        if (ev.target.type !== M.editor.MouseTargetType.GUTTER_LINE_DECORATIONS || !ev.target.position) return;
        const st = edStoryAt(ev.target.position.lineNumber);
        if (st) { edWhyPick(st, false); if (ED_SMALL.matches) edPane('why'); else edWhyShow(true); }
      });
      e.onDidChangeCursorPosition(() => edPeek());
      e.addCommand(M.KeyMod.CtrlCmd | M.KeyCode.KeyS, () => edSave());
      e.addCommand(M.KeyMod.CtrlCmd | M.KeyCode.KeyP, () => edQuick(true));
      e.onDidChangeCursorPosition(edStatus);
    }
  }
  // root: '' = the project, a workspace path = that side-work folder, undefined = where it was
  async function openEditor(root) {
    const d = $('#editorDialog');
    if (!d.open) d.showModal();
    if (ed.root && !wsList().some((w) => edSameRoot(w.path, ed.root))) root = '';   // that folder left the rail
    if (root !== undefined) edSetRoot(root, true);
    edRootRender();
    edSide(ed.tab);
    edWhyShow(ed.why);
    edPane(ed.cur ? ed.pane : 'files');
    if (!ed.dirs.has('')) edLoadDir('');
    try { await edMonaco(); } catch { toast('โหลดตัวแก้โค้ดไม่ได้ ลองรัน npm install แล้วเปิดแอปใหม่', 'error'); return false; }
    // files an agent changed while the dialog was closed
    for (const t of ed.tabs) edExternal(t.file, t.root);
    edRenderTabs();
    if (!ed.cur) $('#edEmpty').hidden = false;
    return true;
  }
  // from search results, the hub's code viewer, Source Control …: open the file at a line (diff = against the last commit)
  async function edOpenFile(file, line = 0, diff = false, root = '') {
    if (!(await openEditor())) return;
    let t = edTabOf(file, root);
    if (!t) {
      const r = await requestDir({ t: 'file-read', file, root });
      if (!r || r.text == null) return;
      t = edTabOf(r.file, root) || edAddTab(r, root);
    }
    await edShow(t, diff || t.diff);
    edReveal(file);
    if (line > 0) { const e = edActive(); e.revealLineInCenter(line); e.setPosition({ lineNumber: line, column: 1 }); }
  }
  function edAddTab(r, root = '') {
    const M = ed.mon, ext = (r.file.split('.').pop() || '').toLowerCase();
    // a side-work file gets its own address, so the same path in the project and in a folder are two models
    const uri = M.Uri.parse('file:///' + (root ? '@' + encodeURIComponent(root.toLowerCase()) + '/' : '') + r.file.split('/').map(encodeURIComponent).join('/'));
    const old = M.editor.getModel(uri);
    if (old) old.dispose();
    const model = M.editor.createModel(r.text, ED_LANG[ext], uri);
    const t = { file: r.file, root, model, mtime: r.mtime, savedVer: model.getAlternativeVersionId(), diff: false, base: null, view: null, stale: false, story: null, storyAt: 0, placeT: 0 };
    model.onDidChangeContent(() => { edMarks(); clearTimeout(t.placeT); t.placeT = setTimeout(() => { if (t.story) { edPlace(t); if (t === ed.cur) edWhyRender(); } }, 500); });
    ed.tabs.push(t);
    return t;
  }
  const edActive = () => (ed.cur && ed.cur.diff ? ed.diff.getModifiedEditor() : ed.editor);
  async function edShow(t, diff = t.diff) {
    if (ed.cur && !ed.cur.diff && ed.editor.getModel() === ed.cur.model) ed.cur.view = ed.editor.saveViewState();
    if (diff && !t.base) {
      const r = await requestDir({ t: 'file-base', file: t.file, root: t.root });
      if (!r) return;
      if (r.text == null) { toast('ไฟล์นี้ไม่ได้อยู่ใน git เลยเทียบกับ commit ไม่ได้', 'error'); diff = false; }
      else t.base = ed.mon.editor.createModel(r.text, t.model.getLanguageId());
    }
    t.diff = !!diff;
    ed.cur = t;
    if (!edSameRoot(t.root, ed.root)) edSetRoot(t.root);   // the explorer follows the file you look at
    $('#edHost').hidden = t.diff;
    $('#edDiffHost').hidden = !t.diff;
    $('#edEmpty').hidden = true;
    if (t.diff) ed.diff.setModel({ original: t.base, modified: t.model });
    else { ed.editor.setModel(t.model); if (t.view) ed.editor.restoreViewState(t.view); }
    if (!ED_SMALL.matches) edActive().focus();
    edRenderTabs();
    edRenderTree();
    edStatus();
    edPane('code');
    if (!t.story || Date.now() - t.storyAt > 15000) edLoadStory(t); else edWhyRender();
  }
  async function edCloseTab(t) {
    if (edDirty(t) && !(await ask({ title: `ปิด ${edBase(t.file)} โดยไม่บันทึก?`, text: 'สิ่งที่แก้ไว้จะหายไป', ok: 'ปิดเลย', danger: true }))) return;
    const i = ed.tabs.indexOf(t);
    if (i < 0) return;
    ed.tabs.splice(i, 1);
    if (ed.editor.getModel() === t.model) ed.editor.setModel(null);
    const dm = ed.diff.getModel();
    if (dm && dm.modified === t.model) ed.diff.setModel(null);
    t.model.dispose();
    if (t.base) t.base.dispose();
    if (ed.cur === t) {
      ed.cur = null;
      const n = ed.tabs[Math.min(i, ed.tabs.length - 1)];
      if (n) edShow(n);
      else { $('#edHost').hidden = false; $('#edDiffHost').hidden = true; $('#edEmpty').hidden = false; edRenderTree(); edStatus(); edWhyRender(); }
    }
    edRenderTabs();
  }
  async function edSave(force = false) {
    const t = ed.cur;
    if (!t || ed.saving || (!edDirty(t) && !force)) return;
    if (!edLocal()) { toast('บันทึกไฟล์ได้จากคอมเครื่องนี้เท่านั้น', 'error'); return; }
    ed.saving = true;
    const ver = t.model.getAlternativeVersionId();
    const r = await requestDir({ t: 'file-save', file: t.file, root: t.root, text: t.model.getValue(), mtime: t.mtime, force });
    ed.saving = false;
    if (!r) return;
    if (r.conflict) {
      const yes = await ask({ title: 'ไฟล์ถูกแก้หลังจากคุณเปิด', text: `${r.file} ถูกแก้ (อาจเป็นพนักงาน) หลังจากคุณเปิดไว้ ถ้าบันทึกทับ สิ่งที่เขาแก้จะหายไป กด "เทียบกับ commit" เพื่อดูก่อนก็ได้`, ok: 'บันทึกทับ', danger: true });
      if (yes) edSave(true);
      return;
    }
    if (r.saved) {
      t.mtime = r.mtime;
      t.savedVer = ver;
      t.stale = false;
      edMarks();
      toast(`บันทึก ${edBase(t.file)} แล้ว`, 'ok');
      if (ed.tab === 'changes') edLoadGit();
    }
  }
  // someone else saved the file (an agent's edit, or another window): take theirs when you have nothing unsaved
  function edExternal(file, root = '') {
    if (!edTabOf(file, root)) return;
    const k = String(root).toLowerCase() + '|' + file;
    clearTimeout(ed.ext.get(k));
    ed.ext.set(k, setTimeout(async () => {
      ed.ext.delete(k);
      const t = edTabOf(file, root);
      if (!t || ed.saving) return;
      const r = await requestDir({ t: 'file-read', file, root });
      if (!r || r.text == null || Math.abs(r.mtime - t.mtime) <= 1 || !ed.tabs.includes(t)) return;
      if (edDirty(t)) { t.stale = true; edMarks(); return; }
      if (r.text !== t.model.getValue()) t.model.pushEditOperations([], [{ range: t.model.getFullModelRange(), text: r.text }], () => null);   // keeps undo
      t.mtime = r.mtime;
      t.savedVer = t.model.getAlternativeVersionId();
      t.stale = false;
      edMarks();
      edLoadStory(t);
    }, 400));
  }
  function edMarks() {
    edRenderTabs();
    edStatus();
  }
  function edRenderTabs() {
    $('#edTabs').innerHTML = ed.tabs.map((t, i) => `<div class="ed-t${t === ed.cur ? ' cur' : ''}${edDirty(t) ? ' dirty' : ''}${t.stale ? ' stale' : ''}" role="tab" data-t="${i}" title="${esc(t.file)}${t.stale ? ' · ไฟล์บนเครื่องถูกแก้ด้วย' : ''}">${t.root ? edBadge(t.root) : ''}<i class="ed-fi" style="--fc:${ED_COL[(t.file.split('.').pop() || '').toLowerCase()] || '#6d7d9c'}"></i><span>${esc(edBase(t.file))}</span>${t.diff ? '<em>⇆</em>' : ''}<button type="button" class="ed-x" data-x="${i}" aria-label="ปิด">${edDirty(t) ? '●' : '×'}</button></div>`).join('');
    const t = ed.cur;
    $('#edSave').disabled = !t || !edDirty(t) || !edLocal();
    $('#edSave').hidden = !edLocal();   // the phone over the network only reads
    $('#edDiff').disabled = !t;
    $('#edDiff').classList.toggle('on', !!(t && t.diff));
  }
  function edStatus() {
    const t = ed.cur, el = $('#edStatus');
    if (!t) { el.innerHTML = `<span>${ed.tabs.length ? `${ed.tabs.length} ไฟล์เปิดอยู่` : 'ยังไม่ได้เปิดไฟล์'}</span>`; return; }
    const p = edActive().getPosition() || { lineNumber: 1, column: 1 };
    const state2 = !edLocal() ? '<b class="ro">อ่านอย่างเดียว (บันทึกได้จากคอมเครื่องนี้)</b>' : t.stale ? '<b class="warn">ไฟล์บนเครื่องถูกแก้ด้วย · บันทึกแล้วจะถามก่อน</b>' : edDirty(t) ? '<b class="warn">ยังไม่ได้บันทึก</b>' : '<b class="ok">บันทึกแล้ว</b>';
    el.innerHTML = `<span class="ed-path">${t.root ? esc(edWhere(t.root).name) + ' › ' : ''}${esc(t.file)}</span>${t.diff ? '<span>⇆ เทียบกับ commit ล่าสุด (ซ้าย = commit, ขวา = ตอนนี้)</span>' : ''}<span class="spacer"></span>${state2}<span>บรรทัด ${p.lineNumber} คอลัมน์ ${p.column}</span><span>${esc(t.model.getLanguageId())}</span><span>${t.model.getEOL() === '\r\n' ? 'CRLF' : 'LF'}</span>`;
  }

  /* where a change came from: the editor asks the server which agent reply wrote this file (changesets + the task's
     question and [[LOG]]), finds those lines in today's text and marks them beside the line numbers. Nothing goes into the file */
  const ED_HUE = ['#ffc845', '#5ad7ff', '#b28bff', '#2ec4b6', '#ff8a5c', '#ff7ad9'];
  function edFit() {
    const sm = ED_SMALL.matches;
    return { fontSize: sm ? 12.5 : 13.5, wordWrap: sm ? 'on' : 'off', minimap: { enabled: !sm }, lineNumbersMinChars: sm ? 3 : 5, folding: !sm, glyphMargin: false, scrollbar: { verticalScrollbarSize: sm ? 6 : 14, horizontalScrollbarSize: sm ? 6 : 12 } };
  }
  async function edLoadStory(t) {
    t.storyAt = Date.now();
    const r = await requestDir({ t: 'file-story', file: t.file, root: t.root });
    if (!r || !ed.tabs.includes(t)) return;
    t.story = r.list || [];
    edPlace(t);
    if (t === ed.cur) edWhyRender();
  }
  // each reply's added lines, found again in the text as it is now; the newest reply owns a line both wrote
  function edPlace(t) {
    const lines = t.model.getLinesContent().map((x) => x.replace(/\s+$/, '')), taken = new Uint8Array(lines.length + 1), agents = [];
    for (const st of t.story) {
      if (!agents.includes(st.agentId)) agents.push(st.agentId);
      st.hue = agents.indexOf(st.agentId) % ED_HUE.length;
      st.ranges = [];
      if (st.reverted) continue;
      for (const b of st.blocks) {
        const want = b.lines.map((x) => x.replace(/\s+$/, '')), meaty = want.join('').trim().length >= 6;
        const fits = (at) => { if (at < 0 || at + want.length > lines.length) return false; for (let k = 0; k < want.length; k++) if (lines[at + k] !== want[k]) return false; return true; };
        let at = -1;
        // near where the patch said, then (for lines with enough text to be sure) anywhere
        if (b.at > 0) for (let d = 0, far = meaty ? 400 : 25; d <= far && at < 0; d++) { if (fits(b.at - 1 - d)) at = b.at - 1 - d; else if (d && fits(b.at - 1 + d)) at = b.at - 1 + d; }
        if (at < 0 && meaty) for (let k = 0; k < lines.length && at < 0; k++) if (lines[k] === want[0] && fits(k)) at = k;
        if (at < 0) continue;
        let from = 0;
        for (let k = at; k <= at + want.length; k++) {
          const free = k < at + want.length && !taken[k];
          if (free) { taken[k] = 1; if (!from) from = k + 1; }
          else if (from) { st.ranges.push({ from, to: k }); from = 0; }
        }
      }
      st.ranges.sort((a, b) => a.from - b.from);
      // touching blocks (a line removed between two added ones) are one spot
      st.ranges = st.ranges.reduce((out, r) => { const p = out[out.length - 1]; if (p && r.from <= p.to + 1) p.to = Math.max(p.to, r.to); else out.push({ ...r }); return out; }, []);
    }
    edDeco();
  }
  const mdEsc = (x) => String(x || '').replace(/[\\`*_{}[\]()#+\-.!|<>~]/g, '\\$&');
  function edDeco() {
    const t = ed.cur;
    if (!ed.mon || !ed.deco.length) return;
    const M = ed.mon, list = [];
    for (const st of (t && t.story) || []) for (const r of st.ranges || []) {
      const sel = st === ed.sel;
      list.push({ range: new M.Range(r.from, 1, r.to, 1), options: {
        isWholeLine: true, linesDecorationsClassName: `ed-ai ed-ai${st.hue}${sel ? ' sel' : ''}`, className: sel ? 'ed-ai-line' : null,
        overviewRuler: { color: ED_HUE[st.hue], position: M.editor.OverviewRulerLane.Left },
        linesDecorationsTooltip: `${agentName(st.agentId)}: ${st.topic}`,
        hoverMessage: [{ value: `**${mdEsc(agentName(st.agentId))}** · ${mdEsc(ago(st.ts))} · ${mdEsc(st.topic)}` }, { value: mdEsc(st.what || 'ไม่มีคำอธิบาย') }],
      } });
    }
    const [main, diff] = ed.deco;
    if (t && t.diff) { main.clear(); diff.set(list); } else { diff.clear(); main.set(list); }
  }
  function edStoryAt(line) {
    const t = ed.cur;
    return ((t && t.story) || []).find((st) => (st.ranges || []).some((r) => line >= r.from && line <= r.to)) || null;
  }
  function edWhyShow(on, quiet) {
    ed.why = on;
    try { localStorage.setItem('ao.edWhy', on ? '1' : '0'); } catch {}
    $('#editorDialog').classList.toggle('why-on', on);
    $('#edWhyBtn').setAttribute('aria-pressed', String(on));
    if (!quiet) edWhyRender();
    edPeek();
  }
  function edPane(p) {
    ed.pane = p;
    const d = $('#editorDialog');
    d.dataset.pane = ED_SMALL.matches ? p : '';
    $$('#edNav button').forEach((b) => b.setAttribute('aria-current', String(b.dataset.pane === p)));
    edPeek();
  }
  function edWhyRender() {
    const t = ed.cur, box = $('#edWhy'), list = (t && t.story) || [];
    const n = list.filter((st) => !st.reverted).length;
    for (const id of ['#edWhyN', '#edNavN']) { $(id).hidden = !n; $(id).textContent = n; }
    if (ed.sel && !list.includes(ed.sel)) ed.sel = null;
    let want = null;
    if (ed.want && t && t.story) { want = list.find((st) => ed.want.includes(st.taskId)) || null; ed.want = null; }
    const head = `<header class="ew-head"><div><b>ที่มาของการแก้</b><small>${t ? esc(edBase(t.file)) : 'ยังไม่ได้เปิดไฟล์'}</small></div><button type="button" class="ed-x" data-ew-close aria-label="ซ่อน">×</button></header>`;
    if (!t) { box.innerHTML = head + '<p class="ew-empty">เปิดไฟล์ก่อน แล้วจะเห็นว่าส่วนไหนมาจากคำตอบไหนของ AI</p>'; return; }
    if (!t.story) { box.innerHTML = head + '<p class="ew-empty">กำลังดูประวัติ…</p>'; return; }
    if (!list.length) { box.innerHTML = head + '<p class="ew-empty">ไฟล์นี้ยังไม่มีการแก้จากพนักงาน AI<br><small>(เก็บประวัติไว้ 80 รอบล่าสุดของโปรเจกต์)</small></p>'; return; }
    box.innerHTML = head + `<p class="ew-tip">แถบสีข้างเลขบรรทัด = บรรทัดที่ AI เขียน กดแถบหรือการ์ดเพื่อจับคู่กัน</p>` + list.map((st, i) => {
      const lines = st.ranges.reduce((k, r) => k + r.to - r.from + 1, 0), lost = !st.reverted && !st.ranges.length;
      const state2 = st.reverted ? '<span class="ew-tag off">↶ ย้อนไปแล้ว</span>' : st.running ? '<span class="ew-tag run">กำลังทำอยู่</span>' : lost ? '<span class="ew-tag off">ถูกแก้ต่อแล้ว</span>' : '';
      const where = st.ranges.length ? `${st.ranges.length > 1 ? `${st.ranges.length} จุด · ` : ''}บรรทัด ${st.ranges[0].from}${st.ranges[0].to > st.ranges[0].from ? '–' + st.ranges[0].to : ''}` : '';
      return `<article class="ew-card${st === ed.sel ? ' sel' : ''}${st.reverted || lost ? ' dim' : ''}" data-ew="${i}" style="--hue:${ED_HUE[st.hue]}">
        <div class="ew-h">${av(st.agentId, 'av')}<div class="ew-who"><b>${esc(agentName(st.agentId))}</b><small>${esc(ago(st.ts))}${st.label ? ' · ' + esc(st.label) : ''}</small></div><span class="ew-n"><span class="plus">+${st.add}</span> <span class="minus">−${st.del}</span></span></div>
        <div class="ew-topic">${st.ticket ? `<i>#${st.ticket.no}</i> ` : ''}${esc(st.topic || 'ไม่มีชื่อเรื่อง')}${state2}</div>
        ${st.ask ? `<p class="ew-ask"><i>สั่งว่า</i>${esc(st.ask)}</p>` : ''}
        <p class="ew-what"><i>AI ทำ</i>${esc(st.what || (st.running ? 'ยังตอบไม่เสร็จ' : 'ไม่มีคำอธิบาย'))}</p>
        ${st.reply && st.reply !== st.what ? `<details class="ew-more"><summary>คำตอบเต็มของ AI</summary><div class="ew-reply">${md(st.reply)}</div></details>` : ''}
        <div class="ew-act">${where ? `<button type="button" class="btn small" data-ew-go>${where}${lines ? ` <small>(${lines} บรรทัด)</small>` : ''}</button>` : ''}<button type="button" class="btn small ghost" data-ew-src>${st.chat ? 'เปิดในแชท' : st.ticket ? 'เปิดงาน' : 'เปิดแชท'}</button><button type="button" class="btn small ghost" data-ew-diff>diff รอบนี้</button></div>
      </article>`;
    }).join('');
    edDeco();
    edPeek();
    if (want) { edWhyPick(want, !!want.ranges.length); if (ED_SMALL.matches) edPane('code'); }
  }
  // pick a card: its lines light up; go = jump to them (again = the next spot)
  function edWhyPick(st, go) {
    const again = ed.sel === st;
    ed.sel = st;
    $$('#edWhy .ew-card').forEach((c) => c.classList.toggle('sel', ed.cur.story[Number(c.dataset.ew)] === st));
    const card = $(`#edWhy .ew-card[data-ew="${ed.cur.story.indexOf(st)}"]`);
    if (card) card.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    edDeco();
    if (!go || !st.ranges.length) return;
    st.k = again ? ((st.k || 0) + 1) % st.ranges.length : 0;
    const r = st.ranges[st.k], e = edActive();
    if (ED_SMALL.matches) edPane('code');
    e.revealLinesInCenter(r.from, r.to);
    e.setSelection(new ed.mon.Selection(r.from, 1, r.from, 1));
    if (!ED_SMALL.matches) e.focus();
  }
  // the cursor sits on lines an AI wrote: a chip says which reply (on the phone, or with the panel hidden)
  function edPeek() {
    const el = $('#edPeek'), t = ed.cur, sm = ED_SMALL.matches;
    const pos = t && ed.editor ? edActive().getPosition() : null, st = pos ? edStoryAt(pos.lineNumber) : null;
    // the panel is open beside the code: the cards follow the cursor instead
    if (!sm && ed.why) { el.hidden = true; if (st && st !== ed.sel) edWhyPick(st, false); return; }
    if (!st || (sm && ed.pane !== 'code')) { el.hidden = true; return; }
    el.hidden = false;
    el.style.setProperty('--hue', ED_HUE[st.hue]);
    el.innerHTML = `${av(st.agentId, 'av')}<span><b>${esc(agentName(st.agentId))} · ${esc(st.topic)}</b><small>${esc(st.what || '')}</small></span><i>›</i>`;
    el.onclick = () => { edWhyPick(st, false); if (sm) edPane('why'); else edWhyShow(true); };
  }
  // the reply in its chat (scrolled to and flashed), or the ticket
  function edWhySource(st) {
    if (!st.chat && st.ticket && state.tickets.has(st.ticket.id)) { openTicketDialog(state.tickets.get(st.ticket.id)); return; }
    if (!state.agents.has(st.agentId)) { toast('พนักงานคนนี้ไม่อยู่ในทีมแล้ว', 'error'); return; }
    $('#editorDialog').close();
    openChat(st.agentId);
    setTimeout(() => {
      const li = $(`#thread li[data-task="${CSS.escape(st.taskId)}"]`);
      if (!li) { toast('ข้อความนั้นเก่าเกินที่แสดงในแชทแล้ว', ''); return; }
      chatStick.on = false;
      li.scrollIntoView({ block: 'center', behavior: 'smooth' });
      li.classList.add('flash');
      setTimeout(() => li.classList.remove('flash'), 2400);
    }, 120);
  }
  $('#edWhy').addEventListener('click', (e) => {
    if (e.target.closest('[data-ew-close]')) { if (ED_SMALL.matches) edPane('code'); else edWhyShow(false); return; }
    const c = e.target.closest('[data-ew]');
    if (!c || !ed.cur || e.target.closest('details')) return;
    const st = ed.cur.story[Number(c.dataset.ew)];
    if (!st) return;
    if (e.target.closest('[data-ew-src]')) edWhySource(st);
    else if (e.target.closest('[data-ew-diff]')) openDiff({ taskId: st.taskId });
    else edWhyPick(st, !!e.target.closest('[data-ew-go]') || ED_SMALL.matches === false);
  });
  $('#edWhyBtn').addEventListener('click', () => { if (ED_SMALL.matches) edPane(ed.pane === 'why' ? 'code' : 'why'); else edWhyShow(!ed.why); });
  $('#edNav').addEventListener('click', (e) => { const b = e.target.closest('[data-pane]'); if (b) edPane(b.dataset.pane); });

  /* where the editor works: the project, or a side-work folder from the workspace rail (who is there shows in the list) */
  const edSameRoot = (a, b) => String(a || '').toLowerCase() === String(b || '').toLowerCase();
  const edTabOf = (file, root) => ed.tabs.find((x) => x.file === file && edSameRoot(x.root, root));
  function edPlaces() {
    const p = wsProject();
    return [{ key: '', name: p.name, path: state.config ? state.config.workspace : '', mono: pjMono(p.name), hue: pjHue(p.id), home: true }, ...wsList().map((w) => ({ key: w.path, ...w }))];
  }
  const edWhere = (key) => edPlaces().find((x) => edSameRoot(x.key, key)) || { key, name: String(key).split(/[/]|[\\]/).pop(), mono: '?', hue: 210 };
  const edBadge = (key) => { const w = edWhere(key); return `<i class="ed-wsb" style="--ph:${w.hue}" title="${esc(w.name)}">${esc(w.mono)}</i>`; };
  function edSetRoot(key, quiet) {
    if (edSameRoot(key, ed.root)) return;
    ed.root = key || '';
    ed.dirs = new Map(); ed.open = new Set(); ed.git = null; ed.index = null;
    edLoadDir('');
    if (ed.tab === 'changes') edLoadGit(); else edRenderTree();
    if (!quiet) edRootRender();
  }
  function edRootRender() {
    const w = edWhere(ed.root), away = wsList().filter((x) => wsHere(x.path).length).length;
    const b = $('#edRoot');
    b.style.setProperty('--ph', w.hue);
    b.title = (w.home ? 'โปรเจกต์หลัก: ' : 'งานเสริม: ') + w.name + ' · กดเพื่อเลือกเปิดโค้ดที่อื่น';
    $('#edQuick span').textContent = w.home ? 'หาไฟล์ในโปรเจกต์' : 'หาไฟล์ใน ' + w.name;
    b.innerHTML = `<i class="ed-wsb">${esc(w.mono)}</i><span><small>${w.home ? 'โปรเจกต์หลัก' : 'งานเสริม'}</small><b>${esc(w.name)}</b></span>${w.home && away ? `<em title="มีคนทำงานเสริมอยู่ ${away} ที่">+${away}</em>` : ''}<i class="ed-caret2">▾</i>`;
    if (!$('#edRootPop').hidden) edRootPop(true);
  }
  function edRootPop(on) {
    const pop = $('#edRootPop');
    pop.hidden = !on;
    if (!on) return;
    pop.innerHTML = '<p class="erp-h">เปิดโค้ดที่ไหน</p>' + edPlaces().map((it, i) => {
      const here = wsHere(it.key), busy = here.some((a) => a.status === 'working'), cur = edSameRoot(it.key, ed.root);
      const who = here.length ? `${here.slice(0, 3).map((a) => `<img src="${avatarURL(a.look)}" alt="" title="${esc(a.name)}">`).join('')}<small>${esc(here.map((a) => a.name).slice(0, 3).join(', '))}${busy ? ' · กำลังทำ' : ''}</small>` : `<small>${it.home ? 'ทุกคนออกไปทำที่อื่น' : 'ยังไม่มีใครทำ'}</small>`;
      return `${i === 1 ? '<p class="erp-h">งานเสริม</p>' : ''}<button type="button" class="erp-it${cur ? ' cur' : ''}${busy ? ' busy' : ''}" data-root="${esc(it.key)}" style="--ph:${it.hue}"><i class="ed-wsb">${esc(it.mono)}</i><span class="erp-t"><b>${esc(it.name)}</b><span class="erp-who">${who}</span></span>${cur ? '<em>✓</em>' : ''}</button>`;
    }).join('') + (wsList().length ? '' : '<p class="erp-none">ยังไม่มีงานเสริม เพิ่มได้จากปุ่ม ＋ ที่แถบด้านซ้ายของออฟฟิศ</p>');
  }
  $('#edRoot').addEventListener('click', (e) => { e.stopPropagation(); edRootPop($('#edRootPop').hidden); });
  $('#edRootPop').addEventListener('click', (e) => {
    const b = e.target.closest('[data-root]');
    if (!b) return;
    edRootPop(false);
    edSetRoot(b.dataset.root);
    edPane('files');
  });
  $('#editorDialog').addEventListener('click', (e) => { if (!$('#edRootPop').hidden && !e.composedPath().some((el) => el.id === 'edRootPop' || el.id === 'edRoot')) edRootPop(false); });

  /* explorer: folders load when opened; the changes list is git status like VS Code's Source Control */
  async function edLoadDir(dir) {
    if (ed.dirs.get(dir) === 'loading') return;
    ed.dirs.set(dir, 'loading');
    const root = ed.root, r = await requestDir({ t: 'file-list', dir, root });
    if (!edSameRoot(root, ed.root)) return;   // switched place meanwhile
    if (r && r.items) ed.dirs.set(dir, r); else ed.dirs.delete(dir);
    edRenderTree();
  }
  function edReveal(file) {
    const parts = file.split('/');
    for (let i = 1; i < parts.length; i++) {
      const d = parts.slice(0, i).join('/');
      ed.open.add(d);
      if (!ed.dirs.has(d)) edLoadDir(d);
    }
    edRenderTree();
    requestAnimationFrame(() => { const row = $('#edTree .ed-row.cur'); if (row) row.scrollIntoView({ block: 'nearest' }); });
  }
  function edRenderTree() {
    const box = $('#edTree');
    if (ed.tab === 'changes') { edRenderChanges(); return; }
    const rows = [], cur = ed.cur && edSameRoot(ed.cur.root, ed.root) && ed.cur.file, dirty = new Set(ed.tabs.filter((t) => edDirty(t) && edSameRoot(t.root, ed.root)).map((t) => t.file));
    const walk = (dir, depth) => {
      const d = ed.dirs.get(dir);
      if (!d || d === 'loading') { rows.push(`<div class="ed-row ed-wait" style="--d:${depth}">กำลังโหลด…</div>`); return; }
      for (const it of d.items) {
        const p = dir ? `${dir}/${it.n}` : it.n;
        if (it.d) {
          const open = ed.open.has(p);
          rows.push(`<button type="button" class="ed-row dir${open ? ' open' : ''}" data-ed-dir="${esc(p)}" style="--d:${depth}"><i class="ed-caret">▸</i><span>${esc(it.n)}</span></button>`);
          if (open) walk(p, depth + 1);
        } else rows.push(`<button type="button" class="ed-row${p === cur ? ' cur' : ''}${dirty.has(p) ? ' dirty' : ''}" data-ed-file="${esc(p)}" style="--d:${depth}"><i class="ed-fi" style="--fc:${ED_COL[(it.n.split('.').pop() || '').toLowerCase()] || '#6d7d9c'}"></i><span>${esc(it.n)}</span></button>`);
      }
      if (d.more) rows.push(`<div class="ed-row ed-wait" style="--d:${depth}">… อีก ${d.more} รายการ</div>`);
    };
    walk('', 0);
    box.innerHTML = rows.join('');
  }
  async function edLoadGit() {
    const root = ed.root, [r, ai] = await Promise.all([requestDir({ t: 'git-status', root }), requestDir({ t: 'ai-files', root })]);
    if (!edSameRoot(root, ed.root)) return;
    if (r && r.repos) ed.git = r;
    ed.ai = (ai && ai.files) || [];
    ed.aiTopics = (ai && ai.topics) || [];
    ed.aiSeen = (ai && ai.reviewed) || {};
    if (ed.tab === 'changes') edRenderChanges();
  }
  const ED_ST = { M: ['แก้', '#ffc845'], A: ['ใหม่', '#2ec4b6'], U: ['ใหม่', '#2ec4b6'], D: ['ลบ', '#ff4757'], R: ['ย้าย', '#6cb8ff'], C: ['คัดลอก', '#6cb8ff'], '!': ['ชน', '#ff4757'] };
  function edChanges() {
    const seen = new Map();
    for (const repo of (ed.git && ed.git.repos) || []) {
      for (const f of repo.changes) if (!seen.has(f.file)) seen.set(f.file, { ...f, repo: repo.name });
      for (const f of repo.staged) if (!seen.has(f.file)) seen.set(f.file, { ...f, repo: repo.name, staged: true });
    }
    return [...seen.values()];
  }
  function edRenderChanges() {
    const box = $('#edTree');
    if (!ed.git) { box.innerHTML = '<div class="ed-row ed-wait">กำลังอ่าน git…</div>'; return; }
    if (!ed.git.repos.length) { edRenderAiFiles(); return; }
    const list = edChanges(), cur = ed.cur && edSameRoot(ed.cur.root, ed.root) && ed.cur.file;
    $('#edChgN').hidden = !list.length;
    $('#edChgN').textContent = list.length;
    const who = new Map();
    for (const a of state.agents.values()) if (a.lastChange && a.lastChange.file && edSameRoot(a.lastChange.ws, ed.root)) who.set(a.lastChange.file, a);
    box.innerHTML = list.length ? `<p class="ed-hint">ไฟล์ที่ต่างจาก commit ล่าสุด กดเพื่อเทียบและแก้ต่อ</p>` + list.map((f) => {
      const [label, col] = ED_ST[f.st] || [f.st, '#8d9bb8'], a = who.get(f.file), dir = f.file.split('/').slice(0, -1).join('/');
      return `<button type="button" class="ed-row chg${f.file === cur ? ' cur' : ''}" data-ed-chg="${esc(f.file)}"${f.st === 'D' ? ' disabled' : ''}><span class="ed-cn"><b>${esc(edBase(f.file))}</b><small>${esc(dir)}</small></span>${a ? `<i class="ed-who" style="--ag:${esc(a.look && a.look.shirt || '#6cb8ff')}" title="${esc(a.name)} แก้ล่าสุด">${esc(a.name.slice(0, 1))}</i>` : ''}${f.staged ? '<i class="ed-stg" title="staged แล้ว">S</i>' : ''}<i class="ed-st" style="--c:${col}" title="${esc(label)}">${esc(f.st === 'U' ? 'A' : f.st)}</i></button>`;
    }).join('') : '<p class="ed-hint">ไม่มีไฟล์ที่ต่างจาก commit ล่าสุด</p>';
  }
  // a folder without git: what the team changed there, from Deskside Office's own record of their edits,
  // per topic (the [[LOG]] of each run, like the hub's review) or per file; a topic can be marked as reviewed
  ed.aiBy = lsGetSafe('ao.edAiBy') || 'topic';
  ed.tpOpen = new Set();
  function edAiRow(f, taskIds) {
    const a = state.agents.get(f.agentId), dir = f.file.split('/').slice(0, -1).join('/'), cur = ed.cur && edSameRoot(ed.cur.root, ed.root) && ed.cur.file;
    const gone = f.gone != null ? f.gone : ((ed.ai || []).find((x) => x.file === f.file) || {}).gone;
    const created = f.created != null ? f.created : ((ed.ai || []).find((x) => x.file === f.file) || {}).created;
    const tag = gone ? ['D', '#ff4757', 'ลบแล้ว'] : created ? ['A', '#2ec4b6', 'สร้างใหม่'] : ['M', '#ffc845', 'แก้'];
    return `<button type="button" class="ed-row chg${f.file === cur ? ' cur' : ''}" data-ed-ai="${esc(f.file)}"${taskIds ? ` data-tasks="${esc(taskIds.join(','))}"` : ''}${gone ? ' disabled title="ไฟล์นี้ไม่อยู่แล้ว"' : ''}><span class="ed-cn"><b>${esc(edBase(f.file))}</b><small>${esc(dir)}${taskIds ? '' : `${dir ? ' · ' : ''}${esc(ago(f.ts))}${f.runs > 1 ? ` · ${f.runs} รอบ` : ''}`}</small></span>${!taskIds && a ? `<i class="ed-who" style="--ag:${esc(a.look && a.look.shirt || '#6cb8ff')}" title="${esc(a.name)} แก้ล่าสุด">${esc(a.name.slice(0, 1))}</i>` : ''}<span class="ed-ai-n"><span class="plus">+${f.add}</span> <span class="minus">−${f.del}</span></span><i class="ed-st" style="--c:${tag[1]}" title="${tag[2]}">${tag[0]}</i></button>`;
  }
  function edRenderAiFiles() {
    const box = $('#edTree'), files = ed.ai || [], topics = ed.aiTopics || [], seen = ed.aiSeen || {};
    const todo = topics.filter((g) => !seen[g.key]).length;
    $('#edChgN').hidden = !(ed.aiBy === 'topic' ? todo : files.length);
    $('#edChgN').textContent = ed.aiBy === 'topic' ? todo : files.length;
    const note = `<div class="ed-nogit"><b>โฟลเดอร์นี้ยังไม่มี git</b><span>รายการนี้มาจากประวัติที่ Deskside Office จดไว้ตอนพนักงานแก้ไฟล์ (ไม่ได้เทียบกับ commit)</span></div>`;
    const seg = `<div class="ed-aiv" role="tablist"><button type="button" data-aiv="topic" aria-selected="${ed.aiBy === 'topic'}">ตามเรื่อง${todo ? ` <i>${todo}</i>` : ''}</button><button type="button" data-aiv="file" aria-selected="${ed.aiBy === 'file'}">ตามไฟล์</button></div>`;
    if (ed.aiBy === 'file') {
      box.innerHTML = note + seg + (files.length ? files.map((f) => edAiRow(f)).join('') : '<p class="ed-hint">ยังไม่มีบันทึกว่าพนักงานแก้ไฟล์ในที่นี้</p>');
      return;
    }
    // the first unreviewed topic opens by itself once per place; after that only you open and close them
    const placeKey = String(ed.root).toLowerCase();
    if (ed.tpAuto !== placeKey && topics.length) { ed.tpAuto = placeKey; ed.tpOpen.clear(); const first = topics.find((g) => !seen[g.key]); if (first) ed.tpOpen.add(first.key); }
    box.innerHTML = note + seg + (topics.length ? topics.map((g, i) => {
      const done = !!seen[g.key], open = ed.tpOpen.has(g.key), ids = g.runs.map((r) => r.taskId);
      const faces = g.agents.map((id) => state.agents.get(id)).filter(Boolean).slice(0, 3).map((a) => `<img src="${avatarURL(a.look)}" alt="" title="${esc(a.name)}">`).join('');
      return `<section class="ed-tp${done ? ' done' : ''}${open ? ' open' : ''}" data-tp="${i}">
        <button type="button" class="ed-tp-h" data-tp-toggle aria-expanded="${open}"><i class="ed-caret">▸</i><span class="ed-tp-t"><b>${g.ticket ? `#${g.ticket.no} ` : ''}${esc(g.topic || 'ไม่มีชื่อเรื่อง')}</b><small><span class="ed-tp-av">${faces}</span>${esc(ago(g.ts))} · ${g.files.length} ไฟล์ · <span class="plus">+${g.add}</span> <span class="minus">−${g.del}</span>${g.runs.length > 1 ? ` · ${g.runs.length} รอบ` : ''}</small></span>${done ? '<em class="ed-tp-ok" title="ตรวจแล้ว">✓</em>' : g.running ? '<em class="ed-tp-run">กำลังทำ</em>' : ''}</button>
        ${open ? `<div class="ed-tp-b">${g.ask ? `<p class="ew-ask"><i>สั่งว่า</i>${esc(g.ask)}</p>` : ''}${g.what ? `<p class="ew-what" style="--hue:#ffc845"><i>AI ทำ</i>${esc(g.what)}</p>` : ''}${g.mixed && g.mixed.length ? `<p class="ed-tp-mix">รอบเดียวกันมีเรื่องอื่นด้วย: ${esc(g.mixed.join(', '))}</p>` : ''}
          <div class="ed-tp-files">${g.files.map((f) => edAiRow(f, f.taskIds || ids)).join('')}</div>
          <div class="ed-tp-act"><button type="button" class="btn small ghost" data-tp-diff="${esc(ids.join(','))}">diff ทั้งเรื่อง</button><button type="button" class="btn small${done ? ' ghost' : ' primary'}" data-tp-done>${done ? 'ยกเลิกตรวจแล้ว' : 'ตรวจแล้ว'}</button></div></div>` : ''}
      </section>`;
    }).join('') : '<p class="ed-hint">ยังไม่มีบันทึกว่าพนักงานแก้ไฟล์ในที่นี้</p>');
  }
  $('#edTree').addEventListener('click', async (e) => {
    const v = e.target.closest('[data-aiv]');
    if (v) { ed.aiBy = v.dataset.aiv; try { localStorage.setItem('ao.edAiBy', ed.aiBy); } catch {} edRenderAiFiles(); return; }
    const sec = e.target.closest('[data-tp]');
    if (!sec) return;
    const g = (ed.aiTopics || [])[Number(sec.dataset.tp)];
    if (!g) return;
    if (e.target.closest('[data-tp-toggle]')) { if (ed.tpOpen.has(g.key)) ed.tpOpen.delete(g.key); else ed.tpOpen.add(g.key); edRenderAiFiles(); return; }
    const d = e.target.closest('[data-tp-diff]');
    if (d) { openDiff({ taskIds: d.dataset.tpDiff.split(',') }); return; }
    if (e.target.closest('[data-tp-done]')) {
      const on = !(ed.aiSeen || {})[g.key], root = ed.root;
      const r = await requestDir({ t: 'ai-review', root, key: g.key, on });
      if (r && r.reviewed && edSameRoot(root, ed.root)) {
        ed.aiSeen = r.reviewed;
        if (on) { ed.tpOpen.delete(g.key); const next = ed.aiTopics.find((x) => !ed.aiSeen[x.key]); if (next) ed.tpOpen.add(next.key); }
        edRenderAiFiles();
      }
    }
  });
  function edSide(tab) {
    ed.tab = tab;
    $$('#edTab button').forEach((b) => b.setAttribute('aria-selected', String(b.dataset.tab === tab)));
    edRenderTree();
    if (tab === 'changes') edLoadGit();
  }

  /* quick open (Ctrl+P): every file of the project's scan, best match on the file name first */
  async function edQuick(on) {
    const box = $('#edQO');
    box.hidden = !on;
    if (!on) { edActive() && ed.cur && edActive().focus(); return; }
    $('#edQOIn').value = '';
    $('#edQOIn').focus();
    if (!ed.index || !edSameRoot(ed.index.root, ed.root) || Date.now() - ed.index.at > 60000) {
      const root = ed.root, r = await requestDir({ t: 'file-index', root });
      if (r && r.files && edSameRoot(root, ed.root)) ed.index = { at: Date.now(), root, files: r.files };
    }
    edQuickFilter();
  }
  function edQuickFilter() {
    const q = $('#edQOIn').value.trim().toLowerCase(), files = (ed.index && ed.index.files) || [];
    const score = (p) => {
      if (!q) return 1;
      const l = p.toLowerCase(), b = l.slice(l.lastIndexOf('/') + 1);
      if (b.startsWith(q)) return 400 - b.length;
      if (b.includes(q)) return 300 - b.indexOf(q);
      if (l.includes(q)) return 200 - l.length / 10;
      let i = 0;
      for (const ch of l) if (ch === q[i]) i++;
      return i === q.length ? 50 - l.length / 20 : -1;
    };
    const open = ed.tabs.filter((t) => edSameRoot(t.root, ed.root)).map((t) => t.file);
    ed.qo.list = (q ? files : [...open, ...files.filter((f) => !open.includes(f))]).map((p) => [p, score(p)]).filter((x) => x[1] >= 0).sort((a, b) => b[1] - a[1]).slice(0, 60).map((x) => x[0]);
    ed.qo.sel = 0;
    $('#edQOList').innerHTML = ed.qo.list.map((p, i) => `<li role="option" data-i="${i}" aria-selected="${i === 0}"><b>${esc(edBase(p))}</b><small>${esc(p.split('/').slice(0, -1).join('/'))}</small></li>`).join('') || `<li class="ed-qo-none">${files.length ? 'ไม่พบไฟล์' : 'กำลังโหลดรายการไฟล์…'}</li>`;
  }
  function edQuickPick(i) {
    const p = ed.qo.list[i];
    if (!p) return;
    $('#edQO').hidden = true;
    edOpenFile(p, 0, false, ed.root);
  }
  $('#edQOIn').addEventListener('input', edQuickFilter);
  $('#edQOIn').addEventListener('keydown', (e) => {
    const n = ed.qo.list.length;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      if (!n) return;
      ed.qo.sel = (ed.qo.sel + (e.key === 'ArrowDown' ? 1 : n - 1)) % n;
      $$('#edQOList li').forEach((li) => li.setAttribute('aria-selected', String(Number(li.dataset.i) === ed.qo.sel)));
      const li = $(`#edQOList li[data-i="${ed.qo.sel}"]`);
      if (li) li.scrollIntoView({ block: 'nearest' });
    } else if (e.key === 'Enter') { e.preventDefault(); edQuickPick(ed.qo.sel); }
    else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); edQuick(false); }
  });
  $('#edQOList').addEventListener('click', (e) => { const li = e.target.closest('li[data-i]'); if (li) edQuickPick(Number(li.dataset.i)); });
  $('#edQO').addEventListener('click', (e) => { if (e.target === $('#edQO')) edQuick(false); });
  $('#edQuick').addEventListener('click', () => edQuick(true));
  $('#edTab').addEventListener('click', (e) => { const b = e.target.closest('[data-tab]'); if (b) edSide(b.dataset.tab); });
  $('#edTree').addEventListener('click', (e) => {
    const d = e.target.closest('[data-ed-dir]'), f = e.target.closest('[data-ed-file]'), c = e.target.closest('[data-ed-chg]');
    if (d) {
      const p = d.dataset.edDir;
      if (ed.open.has(p)) ed.open.delete(p); else { ed.open.add(p); if (!ed.dirs.has(p)) edLoadDir(p); }
      edRenderTree();
    } else if (f) edOpenFile(f.dataset.edFile, 0, false, ed.root);
    else if (c) edOpenFile(c.dataset.edChg, 0, true, ed.root);
    else if (e.target.closest('[data-ed-ai]')) {
      const r = e.target.closest('[data-ed-ai]');
      ed.want = r.dataset.tasks ? r.dataset.tasks.split(',') : null;
      if (!ED_SMALL.matches && !ed.why) edWhyShow(true);
      edOpenFile(r.dataset.edAi, 0, false, ed.root);
    }
  });
  $('#edTabs').addEventListener('click', (e) => {
    const x = e.target.closest('[data-x]');
    if (x) { edCloseTab(ed.tabs[Number(x.dataset.x)]); return; }
    const t = e.target.closest('[data-t]');
    const tt = t && ed.tabs[Number(t.dataset.t)];
    if (tt && tt !== ed.cur) edShow(tt);
    else if (tt && !edSameRoot(tt.root, ed.root)) edSetRoot(tt.root);   // the open file's place, after looking elsewhere
  });
  $('#edTabs').addEventListener('auxclick', (e) => { const t = e.target.closest('[data-t]'); if (t && e.button === 1) { e.preventDefault(); edCloseTab(ed.tabs[Number(t.dataset.t)]); } });
  $('#edSave').addEventListener('click', () => edSave());
  $('#edDiff').addEventListener('click', () => { if (ed.cur) edShow(ed.cur, !ed.cur.diff); });
  $('#edClose').addEventListener('click', () => $('#editorDialog').close());
  // Esc belongs to the editor (find box, suggestions) while you type in it; elsewhere it closes the quick open, then the dialog
  $('#editorDialog').addEventListener('cancel', (e) => {
    if (!$('#edRootPop').hidden) { e.preventDefault(); edRootPop(false); }
    else if (!$('#edQO').hidden) { e.preventDefault(); edQuick(false); }
    else if (document.activeElement && document.activeElement.closest('.monaco-editor')) e.preventDefault();
  });
  $('#editorDialog').addEventListener('keydown', (e) => {
    if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
    if (e.code === 'KeyS') { e.preventDefault(); edSave(); }
    else if (e.code === 'KeyP') { e.preventDefault(); edQuick(true); }
  });
  window.addEventListener('beforeunload', (e) => { if (ed.tabs.some(edDirty)) { e.preventDefault(); e.returnValue = ''; } });
  // Ctrl+P in the office: straight to finding a file
  window.addEventListener('keydown', (e) => {
    if (e.code !== 'KeyP' || !(e.ctrlKey || e.metaKey) || e.altKey || e.shiftKey || document.querySelector('dialog[open]')) return;
    e.preventDefault();
    openEditor().then((ok) => { if (ok) edQuick(true); });
  });

  // the office light switch (the console in the boss room, or Ctrl+K): holds until 09:00 / 18:00 Thai time
  function lightsToast() {
    toast(Office.lightsOff ? 'ปิดไฟออฟฟิศแล้ว (จนถึงรอบเข้างาน/เลิกงานถัดไป)' : 'เปิดไฟออฟฟิศแล้ว (จนถึงรอบเข้างาน/เลิกงานถัดไป)', 'ok');
  }

  /* ================= command palette (Ctrl+K) ================= */

  const cmd = { shown: [], sel: 0 };
  // the tile colour behind a row's icon, by command or by group (the same colours as the dock)
  const CMD_TC = { 'งานใหม่': 'gold', 'เรียกประชุม': '#2f8f83', 'ถาดงานรอตรวจ': '#7b62d6', 'กล่องงานเข้า': '#7b62d6', 'คู่มือโปรเจกต์': '#3f7fd0', 'แก้โค้ด': '#3f7fd0', 'ศูนย์กลางระบบ': '#c4569b', 'ร้าน plugin': '#d07a3a', 'จัดห้อง': '#9a6b3f', 'ห้อง': '#2f8f83', 'งาน': '#3f7fd0', 'โปรเจกต์': '#d07a3a' };
  const CMD_GROUPS = ['พนักงาน', 'คำสั่ง', 'ห้อง', 'งาน', 'โปรเจกต์'];
  function cmdItems(all) {
    const L = [];
    const add = (group, icon, label, sub, run, words = '') => L.push({ group, icon, label, sub, run, words: `${label} ${sub} ${words}`.toLowerCase() });
    for (const a of state.agents.values()) add('พนักงาน', av(a.id, 'av sm') || ic('user'), `คุยกับ ${a.name}`, `${a.role || ''} · ${statusText(a)}`, () => openChat(a.id), `${a.id} ${roomName(a.room)}`);
    if (voiceOk && all) for (const a of state.agents.values()) add('พนักงาน', ic('phone'), `โทรหา ${a.name}`, 'พูดสั่งงาน รับงานแล้วไปทำเอง', () => startCall(a.id), `call phone โทร ${a.id}`);
    add('คำสั่ง', ic('plus'), 'งานใหม่', 'สร้าง ticket ให้พนักงาน', () => openTicketDialog(null), 'new ticket task');
    add('คำสั่ง', ic('calendar'), 'เรียกประชุม', 'ให้ทีมช่วยคิดและแตกงาน', () => openMeetingDialog(), 'meeting');
    add('คำสั่ง', ic('inbox'), 'ถาดงานรอตรวจ', 'งานรอตรวจ ติดปัญหา และแผนรออนุมัติ', () => openReview(), 'review inbox');
    add('คำสั่ง', ic('book'), 'คู่มือโปรเจกต์', 'แก้ CLAUDE.md', () => openGuide(), 'guide claude.md');
    if (Office.villageOn || Office.scene === 'village') add('คำสั่ง', ic('elevator'), Office.scene === 'village' ? 'กลับออฟฟิศ' : 'กลับบ้าน', Office.scene === 'village' ? 'ขึ้นลิฟต์ไปออฟฟิศ' : 'ลงลิฟต์ไปบ้านฝั่งตรงข้ามบริษัท', () => Office.goScene(Office.scene === 'village' ? 'office' : 'village'), 'home house village lift elevator บ้าน ลิฟต์');
    add('คำสั่ง', ic('sofa'), decorOn() ? 'เลิกจัดห้อง' : 'จัดห้อง', 'วาง ย้าย หมุน ต้นไม้ โคมไฟ ม้านั่ง ของแต่งในออฟฟิศเอง', () => toggleDecor(), 'decor furniture แต่งห้อง จัดห้อง ย้ายของ วางของ เฟอร์นิเจอร์');
    add('คำสั่ง', ic('gamepad'), 'เล่นเกม Bug Snake', 'ตู้เกมในเลานจ์ งูกินบั๊ก แข่งคะแนนกับทีม', () => openArcade(), 'arcade game เกม snake งู ตู้เกม เล่น');
    add('คำสั่ง', ic('camera'), 'โหมดถ่ายรูป', 'ซ่อนเมนูทั้งหมด เลือกกรอบและฟิลเตอร์ แล้วถ่ายออฟฟิศเป็นรูป', () => photoMode(true), 'photo camera screenshot ถ่ายรูป รูป กล้อง แคปจอ');
    add('คำสั่ง', ic('gamepad'), 'เล่นพูล', 'โต๊ะในห้องสนุ๊ก แข่งกับพนักงาน หรือสองคนจอเดียว', () => openPool(), 'pool snooker billiard พูล สนุ๊ก บิลเลียด เกม แข่ง');
    add('คำสั่ง', ic('sunset'), 'สรุปเลิกงาน', 'หัวหน้าทีมสรุปงานวันนี้ก่อนกลับบ้าน', () => { endStandup(); startWrap(true); }, 'wrap end of day สรุป เลิกงาน กลับบ้าน');
    if (all) {
      const now = Office.festival();
      add('คำสั่ง', ic('star'), 'ของแต่งเทศกาล: ตามวันที่', now ? `ตอนนี้: ${now.icon} ${now.name}` : 'วันนี้ไม่ใช่ช่วงเทศกาล', () => pickFestival(''), 'festival เทศกาล ของแต่ง auto');
      for (const f of Office.festivals()) add('คำสั่ง', f.icon, `ของแต่งเทศกาล: ${f.name}`, 'ลองดูออฟฟิศแต่งแบบนี้ (กลับเป็นตามวันที่ได้)', () => pickFestival(f.key), `festival เทศกาล ของแต่ง ${f.key}`);
      add('คำสั่ง', ic('ban'), 'ปิดของแต่งเทศกาล', 'ไม่แต่งตามเทศกาล', () => pickFestival('off'), 'festival เทศกาล off ปิด');
    }
    add('คำสั่ง', Office.viewMode === '3d' ? ic('map') : ic('cube'), Office.viewMode === '3d' ? 'มุมมอง 2.5D' : 'มุมมอง 3D', Office.viewMode === '3d' ? 'กลับเป็นภาพ isometric แบบเดิม' : 'กล้องลงมาเป็นภาพ 3D ของออฟฟิศเดิม หมุนได้ด้วยปุ่มกลางเมาส์หรือ Alt + ลาก', () => setView(Office.viewMode === '3d' ? '2.5d' : '3d'), 'view 3d 2.5d มุมมอง สามมิติ กล้อง camera');
    if (Office.viewMode === '3d') { const fo = Office.follow3d(); add('คำสั่ง', ic('video'), fo ? 'ปิดกล้องตามตัวมุมต่ำ (3D)' : 'เปิดกล้องตามตัวมุมต่ำ (3D)', fo ? 'เดินแล้วกล้องคงมุมเดิม' : 'เวลาเดิน กล้องลดต่ำลงมาตามตัวคุณ หยุดแล้วกลับมุมเดิม', () => { Office.follow3d(!fo); toast(fo ? 'ปิดกล้องตามตัวแล้ว' : 'เปิดกล้องตามตัวแล้ว'); }, 'camera follow กล้อง ตามตัว มุมต่ำ 3d'); }
    add('คำสั่ง', ic('bulb'), Office.lightsOff ? 'เปิดไฟออฟฟิศ' : 'ปิดไฟออฟฟิศ', 'เวลางาน 09:00–18:00 ไฟเปิดเอง นอกเวลาปิดเอง สวิตช์นี้ใช้ได้ถึงรอบถัดไป', () => { Office.toggleLights(); lightsToast(); }, 'light lights ไฟ เปิดไฟ ปิดไฟ สวิตช์ switch');
    if (!state.client || state.client.local) add('คำสั่ง', ic('folder'), 'ชี้ repo หรือโฟลเดอร์ให้ทีมไปทำ', 'เพิ่มในแถบด้านซ้าย แล้วเลือกคนไปทำ ทีมไม่ต้องย้ายโปรเจกต์', () => wsAdd(), 'workspace folder repo โฟลเดอร์ งานนอก ที่ทำงาน');
    for (const [look, icon, label, sub, words] of [['canopy', ic('tree'), 'ออฟฟิศแบบ The Canopy', 'ไม้ซีดาร์ พื้นเทอราซโซ วิวป่า', 'canopy ไม้ ต้นไม้'], ['waterline', ic('leaf'), 'ออฟฟิศแบบ Waterline', 'ไม้ซีด เหล็กดำ วิวทะเลสาบและภูเขา', 'waterline น้ำ ภูเขา'], ['foundry', ic('building'), 'ออฟฟิศแบบ The Foundry', 'อิฐ เหล็กแดง เมืองยามพลบค่ำ', 'foundry อิฐ โรงงาน'], ['lantern', ic('bulb'), 'ออฟฟิศแบบ The Lantern', 'ผนังหลายสี ทองเหลือง เมืองยามค่ำ', 'lantern กลางคืน'], ['classic', ic('building'), 'ออฟฟิศแบบเดิม', 'หินอ่อน ทะเลเมฆ และภาพวาดเดิม', 'classic เดิม หินอ่อน']]) if (Office.look !== look) add('คำสั่ง', icon, label, sub, () => send({ t: 'office-look', look }), `office look theme แบบออฟฟิศ ${words}`);
    if (Office.surround !== 'zen') add('คำสั่ง', ic('leaf'), 'รอบตึกแบบสวนญี่ปุ่น', 'กรวดคราด บ่อปลาคาร์ฟ ซากุระ โคมหิน', () => send({ t: 'office-surround', surround: 'zen' }), 'zen garden japanese สวนญี่ปุ่น ซากุระ รอบตึก');
    else add('คำสั่ง', ic('building'), 'รอบตึกแบบเดิม', 'ตึกสูงกลางเมือง', () => send({ t: 'office-surround', surround: '' }), 'tower city รอบตึก แบบเดิม');
    for (const [style, icon, label, sub, words] of [['film', ic('video'), 'ตัวละครแบบหนังแอนิเมชัน', 'หัวโตนิดๆ ตากลมมีเปลือกตา แสงนุ่ม', 'film pixar animation หนัง'], ['normal', ic('user'), 'ตัวละครแบบปกติ', 'สัดส่วนคน ชุดทำงานสบายๆ', 'normal'], ['chibi', ic('user'), 'ตัวละครแบบ Chibi', 'หัวโต ตาโต ตัวสั้น ทั้งออฟฟิศ', 'chibi หัวโต น่ารัก'], ['formal', ic('briefcase'), 'ตัวละครแบบทางการ', 'สัดส่วนคนจริง ชุดสูท เนคไทสีประจำตัว', 'formal suit สูท ทางการ คนจริง'], ['anime', ic('leaf'), 'ตัวละครแบบอนิเมะ', 'ตัวเพรียว ตาโตมีประกาย ลงเงาแบบการ์ตูน ตัวละครสัตว์มีหูสัตว์', 'anime อนิเมะ การ์ตูน ญี่ปุ่น manga']]) {
      if (Office.charStyle !== style) add('คำสั่ง', icon, label, sub, () => send({ t: 'char-style', style }), `character style ตัวละคร ${words}`);
    }
    add('คำสั่ง', Office.robot ? ic('user') : ic('bot'), Office.robot ? 'กลับร่างเป็นคน' : 'แปลงร่างเป็นหุ่นยนต์', Office.robot ? 'ทุกคนกลับเป็นคน' : 'ทุกคนในออฟฟิศกลายเป็นหุ่น ARC-7 ไฟสีประจำตัว', () => toggleRobot(), 'robot transform แปลงร่าง หุ่นยนต์ หุ่น คน human');
    add('คำสั่ง', ic('keyboard'), 'แก้โค้ด', 'เปิด แก้ และบันทึกไฟล์ในโปรเจกต์ เทียบกับ commit ล่าสุด', () => openEditor(), 'code editor edit file แก้ไฟล์ โค้ด vscode monaco');
    add('คำสั่ง', ic('news'), 'ข่าวเช้า', 'ข่าวเทคที่น่าสนใจ 3 เรื่องที่ AI หามาให้ทุกเช้า (บอร์ดในห้องข่าว)', () => openNews(), 'news ข่าว ข่าวเช้า tech เทค');
    add('คำสั่ง', ic('plug'), 'ร้าน plugin', 'ติดตั้ง ถอน เปิด/ปิด plugin และ skill ของ Claude Code', () => openShop(), 'shop store plugin skill marketplace ร้าน ติดตั้ง');
    add('คำสั่ง', ic('globe'), 'ศูนย์กลางระบบ', 'ส่วนต่างๆ ของโค้ดเชื่อมกันยังไง ค้นและถาม AI', () => openCodemap(), 'code map hub แผนที่โค้ด สมอง brain ai ค้นโค้ด');
    add('คำสั่ง', ic('star'), 'มีอะไรใหม่', 'Release note ของแต่ละเวอร์ชัน', () => openWhatsNew(), 'whats new release notes changelog version update อัปเดต เวอร์ชัน ใหม่');
    add('คำสั่ง', ic('clipboard'), 'กฎ AI และค่าใช้จ่าย', 'ส่วนไหนใช้ AI โมเดลอะไร แคชทำงานยังไง (บอร์ดในห้องหัวหน้า)', () => openAiRules(), 'ai rules cost cache model token โควตา ค่าใช้จ่าย กฎ แคช');
    add('คำสั่ง', ic('flask'), 'ผลเทสต์', 'ดูผลล่าสุดหรือรันใหม่', () => openCI(), 'ci test');
    add('คำสั่ง', ic('calendar'), 'ปฏิทินเต็ม', 'Outlook วัน/สัปดาห์/เดือน', () => openCalendarView(), 'calendar');
    add('คำสั่ง', ic('rewind'), 'ย้อนดูวันนี้', 'เล่นสิ่งที่เกิดขึ้นวันนี้ใหม่', () => startReplay(), 'replay');
    add('คำสั่ง', ic('target'), 'Follow Task', 'ตามไปที่โต๊ะ', () => followTask.toggle(), 'follow task ติดตามงาน จอ ไทม์ไลน์');
    add('คำสั่ง', ic('list'), 'Log work', 'งานที่พนักงานลงไว้ทุกวัน และข้อความสำหรับ /log-work', () => openWorklog(), 'log work timesheet ลงชั่วโมง');
    add('คำสั่ง', ic('inbox'), 'กล่องงานเข้า', 'งาน To-Do ที่ดึงมาจากเว็บงาน เลือกสร้างเป็นงานในระบบ', () => openInbox(), 'inbox sync import to-do todo ดึงงาน งานเข้า นำเข้า');
    add('คำสั่ง', ic('sun'), 'Standup', 'หัวหน้าทีมสรุปงานที่เสร็จ ค้าง และรอคุณ', () => { endStandup(); startStandup(true); }, 'standup summary สรุป');
    if (state.chatWith && voiceOk && talk.enabled) add('คำสั่ง', ic('headphones'), talk.on ? 'เลิกคุยด้วยเสียง' : `คุยด้วยเสียงกับ ${agentName(state.chatWith)}`, 'พูดแล้วพนักงานพูดตอบ', () => setTalk(!talk.on), 'voice talk speak');
    add('คำสั่ง', ic('folder'), 'เปลี่ยนโปรเจกต์', 'เลือกหรือเพิ่มโปรเจกต์', () => $('#projectBtn').click(), 'project');
    if (phoneMode()) add('คำสั่ง', $('#app').classList.contains('lap-here') ? ic('monitor') : ic('smartphone'), $('#app').classList.contains('lap-here') ? 'เปิด/พับโน้ตบุ๊ก' : 'เปิด/เก็บโทรศัพท์', 'กด P ก็ได้', () => toggleSide(!$('#app').classList.contains('side-hidden')), 'phone sidebar notebook laptop โน้ตบุ๊ก');
    for (const [tab, name] of [['team', 'ทีม'], ['tickets', 'งาน'], ['meetings', 'ประชุม'], ['calendar', 'ปฏิทิน'], ['feed', 'กิจกรรม']]) add('คำสั่ง', ic('layers'), `แท็บ${name}`, 'เปิดในโทรศัพท์', () => showTab(tab), tab);
    add('คำสั่ง', display.sfx ? ic('mute') : ic('bell'), display.sfx ? 'ปิดเสียงแจ้งเตือน' : 'เปิดเสียงแจ้งเตือน', 'ตอนงานเสร็จ ขออนุญาต ส่งแผน', () => {
      display.sfx = !display.sfx;
      try { localStorage.setItem('ao.sfx', display.sfx ? '1' : '0'); } catch { /* ignore */ }
      if (display.sfx) { wakeAudio(); setTimeout(() => chime('done'), 60); }
      toast(display.sfx ? 'เปิดเสียงแจ้งเตือนแล้ว' : 'ปิดเสียงแจ้งเตือนแล้ว');
    }, 'sound mute');
    add('คำสั่ง', ic('sliders'), 'ตั้งค่า', '', () => openSettings(), 'settings');
    add('คำสั่ง', ic('keyboard'), 'ตัวช่วยและปุ่มลัด', 'กด ? ก็ได้', () => openSettings('help'), 'help keys');
    for (const z of Office.zones()) add('ห้อง', zoneIcon(z), `เดินไป${z.name}`, '', () => Office.walkToZone(z.id), z.id);
    const tks = [...state.tickets.values()].filter((t) => all || t.status !== 'done').sort((a, b) => (a.status === 'done') - (b.status === 'done') || b.updatedAt - a.updatedAt);
    for (const t of tks.slice(0, 80)) add('งาน', ic('ticket'), `#${t.no} ${t.title}`, `${STATUS[t.status]} · ${agentName(t.assignee)}`, () => { state.ticketView = t.id; showTab('tickets'); }, String(t.no));
    add('คำสั่ง', ic('elevator'), 'ลิฟต์ · เลือกชั้น', 'หนึ่งชั้นต่อหนึ่งโปรเจกต์ ทีมย้ายตามไปทั้งทีม', () => openLift(), 'lift elevator floor ลิฟต์ ชั้น โปรเจกต์ project');
    state.config.projects.forEach((p, i) => { if (p.id !== state.config.activeProject) add('โปรเจกต์', ic('elevator'), `ขึ้นลิฟต์ไปชั้น ${i + 1} · ${p.name}`, p.workspace || '', () => liftTo(p), `สลับ switch ชั้น ${i + 1}`); });
    return L;
  }
  function cmdFilter() {
    const toks = $('#cmdInput').value.trim().toLowerCase().split(/\s+/).filter(Boolean);
    let list = cmdItems(toks.length > 0);
    if (toks.length) {
      const score = (it) => (it.label.toLowerCase().includes(toks[0]) ? 0 : 1);
      list = list.filter((it) => toks.every((t) => it.words.includes(t)))
        .sort((a, b) => CMD_GROUPS.indexOf(a.group) - CMD_GROUPS.indexOf(b.group) || score(a) - score(b));
    }
    cmd.shown = list.slice(0, 60);
    cmd.sel = 0;
    const ul = $('#cmdList');
    if (!cmd.shown.length) { ul.innerHTML = '<li class="cmdk-empty">ไม่พบ ลองพิมพ์ชื่อคน ห้อง เลขงาน หรือคำสั่ง</li>'; return; }
    let html = '', group = '';
    cmd.shown.forEach((it, i) => {
      if (it.group !== group) { group = it.group; html += `<li class="cmdk-g">${esc(group)}</li>`; }
      html += `<li class="cmdk-it" role="option" data-i="${i}" aria-selected="${i === 0}"><span class="ck-i${it.icon.includes('<img') ? '' : ` tile${CMD_TC[it.group === 'คำสั่ง' ? it.label : it.group] === 'gold' ? ' y' : ''}`}" style="--tc:${CMD_TC[it.group === 'คำสั่ง' ? it.label : it.group] || '#5f7398'}">${it.icon}</span><span class="ck-l">${esc(it.label)}</span>${it.sub ? `<span class="ck-s">${esc(it.sub)}</span>` : ''}</li>`;
    });
    ul.innerHTML = html;
  }
  function cmdSelect(i) {
    if (!cmd.shown.length) return;
    cmd.sel = (i + cmd.shown.length) % cmd.shown.length;
    $$('.cmdk-it', $('#cmdList')).forEach((li) => li.setAttribute('aria-selected', String(Number(li.dataset.i) === cmd.sel)));
    const li = $(`.cmdk-it[data-i="${cmd.sel}"]`);
    if (li) li.scrollIntoView({ block: 'nearest' });
  }
  function cmdRun(i) {
    const it = cmd.shown[i];
    if (!it) return;
    $('#cmdDialog').close();
    it.run();
  }
  function openCmd() {
    if (!state.config) return;
    $('#cmdInput').value = '';
    cmdFilter();
    $('#cmdDialog').showModal();
    $('#cmdInput').focus();
  }
  $('#cmdBtn').addEventListener('click', openCmd);
  $('#cmdInput').addEventListener('input', cmdFilter);
  $('#cmdInput').addEventListener('keydown', (e) => {
    if (e.isComposing) return;
    if (e.key === 'ArrowDown') { e.preventDefault(); cmdSelect(cmd.sel + 1); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); cmdSelect(cmd.sel - 1); }
    else if (e.key === 'Enter') { e.preventDefault(); cmdRun(cmd.sel); }
  });
  $('#cmdList').addEventListener('click', (e) => { const li = e.target.closest('.cmdk-it'); if (li) cmdRun(Number(li.dataset.i)); });
  $('#cmdList').addEventListener('pointermove', (e) => { const li = e.target.closest('.cmdk-it'); if (li && Number(li.dataset.i) !== cmd.sel) cmdSelect(Number(li.dataset.i)); });
  $('#cmdDialog').addEventListener('click', (e) => { if (e.target === $('#cmdDialog')) $('#cmdDialog').close(); });
  window.addEventListener('keydown', (e) => {
    if (e.code !== 'KeyK' || !(e.ctrlKey || e.metaKey) || e.altKey || e.shiftKey) return;
    e.preventDefault();
    if ($('#cmdDialog').open) $('#cmdDialog').close();
    else if (!document.querySelector('dialog[open]')) openCmd();
  });

  /* ================= the AI rules board (boss room) =================
     What uses AI, on which model, when it costs and what the cache does: a summary to come back to. Models and switches are
     read from the settings, the rest is how the app works (numbers are rough, measured in Nov 2026). */
  function openAiRules() {
    let d = $('#aiRulesDialog');
    if (!d) {
      d = document.createElement('dialog');
      d.id = 'aiRulesDialog';
      d.className = 'air';
      document.body.appendChild(d);
      d.addEventListener('click', (e) => { if (e.target === d || e.target.closest('[data-air-x]')) d.close(); });
    }
    const st = (state.config && state.config.settings) || {};
    const mf = st.modelFor || {};
    const M = (v, dflt) => { const x = v || dflt || ''; return x ? x.charAt(0).toUpperCase() + x.slice(1) : 'ตามที่ตั้งรายคน'; };
    const sw = (on, label) => `<span class="air-sw ${on !== false ? 'on' : ''}">${label}: ${on !== false ? 'เปิด' : 'ปิด'}</span>`;
    const BADGE = { ai: 'ใช้ AI', free: 'ฟรี', cache: 'แคช', auto: 'อัตโนมัติ', pay: 'จ่ายแยก', tip: 'เคล็ดลับ' };
    // one row = what happens · what it costs; topics group the parts that belong together
    const row = (k, text, price = '') => ({ k, text, price });
    const TOPICS = [
      { id: 'base', icon: ic('compass'), title: 'หลักคิด', sub: 'อ่านก่อน 1 นาที' },
      { id: 'talk', icon: ic('message'), title: 'คุยกับพนักงาน', sub: 'แชท · โทร · ชวนเพื่อน', items: [
        { icon: ic('message'), title: 'แชท', model: `โมเดล ${M(mf.chat)}`, color: '#7aa7ff', rows: [
          row('ai', 'ทุกข้อความที่ส่ง = 1 รอบ AI (อ่านบทสนทนาทั้งหมดซ้ำ)', 'ยิ่งยาวยิ่งแพง'),
          row('cache', 'คุยต่อภายใน ~1 ชม. บทสนทนาเดิมเป็นอ่านแคช', 'ถูกกว่าเขียนแคช 40 เท่า'),
          row('cache', 'เริ่มบทสนทนาใหม่: ต่อจาก "บทสนทนาตั้งต้น" ที่แคชไว้ร่วมกัน ไม่ต้องอ่านคู่มือโปรเจกต์ใหม่', 'ถูกลง ~4 เท่า'),
          row('auto', `เว้นเกิน 1 ชม. และยาว ≥ 40k token: เริ่มใหม่พร้อมสรุปสั้น แทนการเขียนแคชเก่าทั้งก้อน ${sw(st.coldReset, 'สวิตช์')}`),
          row('auto', st.nightReset && st.nightReset.on === false ? 'ล้างบทสนทนาตามเวลา: ปิดอยู่ (ตั้งค่า → งานอัตโนมัติ)' : `ช่วง ${(st.nightReset || {}).from || '18:00'}–${(st.nightReset || {}).until || '06:00'} ล้างบทสนทนาที่ไม่ได้ใช้ ≥ 1 ชม. (ตั้งค่า → ทั่วไป)`),
          row('auto', `ยาวเกิน 160k token: สรุปให้เองหลังตอบ (ค่าเริ่มต้นปิด เพราะงานต่อเนื่องมักต้องอ่านไฟล์เดิมซ้ำ) ${sw(st.autoCompact === true, 'สวิตช์')}`, 'อ่านแคช 1 รอบ'),
          row('auto', `โหมด Caveman: ตอบเฉพาะสาระ ไม่เกิน 5 บรรทัด รายละเอียดถามต่อได้ (ยกเว้นโทร คุยด้วยเสียง และแผน) ${sw(st.caveman, 'สวิตช์')}`),
          row('auto', (st.rulesEvery || 10) > 1 ? `กฎการตอบ/LOG/SEND (~1,800 ตัวอักษร) ส่งเต็มทุก ${st.rulesEvery || 10} ข้อความ ระหว่างนั้นส่งบรรทัดสั้น (ตั้งค่า → สิ่งที่ส่งให้ AI ทุกรอบ)` : 'กฎการตอบ/LOG/SEND (~1,800 ตัวอักษร) แนบเต็มทุกข้อความ (ตั้งค่า → สิ่งที่ส่งให้ AI ทุกรอบ)'),
          row('auto', `skill ในเครื่อง: ${{ auto: 'เปิดเมื่อจะใช้: บทสนทนามีแค่ชื่อ พนักงานเปิดคู่มือเองเมื่องานตรง หรือพิมพ์ /ชื่อ skill', all: 'โหลดทั้งหมดทุกรอบ ราว 14k token', off: 'ปิด' }[st.skills || 'auto']} · connector claude.ai: ${{ auto: 'เปิดเมื่อข้อความเอ่ยถึง Gmail, Drive ฯลฯ', all: 'เปิดทุกรอบ ราว 4k token', off: 'ปิด' }[st.connectors || 'auto']}`),
          row('tip', 'สั่งเองได้ตลอด: ⋯ → "สรุปแล้วเริ่มใหม่"')] },
        { icon: ic('phone'), title: 'โทรสั่งงาน', model: `โมเดล ${M(mf.chat)} (เดียวกับแชท)`, color: '#5fd6b4', rows: [
          row('ai', 'ทุกประโยคที่พูด = 1 รอบแชท ตอบสั้น 1–2 ประโยค', 'เท่าแชท'),
          row('cache', 'ใช้โมเดลและ effort เดียวกับแชท แคชเลยไม่หาย'),
          row('free', 'เสียงเรียก ทักทาย และวางสาย ไม่เรียก AI'),
          row('ai', 'งานที่รับในสายกลายเป็นแชทปกติของคนนั้น', 'เท่าแชท')] },
        { icon: ic('users'), title: 'ชวนเพื่อนเข้าแชท', model: 'โมเดลของเพื่อนแต่ละคน', color: '#9db8ff', rows: [
          row('ai', 'หลังเจ้าของแชทตอบ เพื่อนแต่ละคนตอบอีก 1 รอบ', '+1 รอบต่อคน'),
          row('tip', 'พิมพ์ @ชื่อเจ้าของแชท = คุยเฉพาะคนนั้น ไม่เรียกเพื่อน')] }] },
      { id: 'work', icon: ic('ticket'), title: 'งานและทีม', sub: 'งาน · ประชุม · ขออัปเดต', items: [
        { icon: ic('ticket'), title: 'งาน (ticket)', model: `ทำ ${M(mf.work)} · แผน ${M(mf.plan)} · งานย่อย/QA ${M(mf.sub)}`, color: '#ffc845', rows: [
          row('ai', `ถามก่อนทำ (เมื่อไม่ชัด) ${sw(st.askFirst, 'สวิตช์')}`, '1 รอบ'),
          row('ai', 'วางแผน (เมื่อเลือก "ขอดูแผนก่อน")', '1 รอบ'),
          row('ai', 'ลงมือทำ', 'รอบหลัก'),
          row('ai', `QA ตรวจจาก diff ไม่เกิน 2 รอบ ${sw(st.peerReview, 'สวิตช์')}`, '1–2 รอบ'),
          row('auto', `โหมดแยกทีละงานของ QA (โหมด ใน ⋯ ของแชท QA, ค่าเริ่มต้น ปกติ): ทุกงานทดสอบเริ่มบทสนทนาใหม่พร้อมข้อความล่าสุด ใช้ Sonnet effort medium ทดสอบผ่าน API ก่อน Chrome ข้อความที่มีหลายงาน (1. 2. / #1 #2 / ข้อ 1 / Task 1 / bullet) แยกเป็นงานละรอบให้เอง${[...state.agents.values()].some((a) => a.testMode && a.isQA) ? ' · เปิดอยู่' : ''}`, 'บทสนทนาสั้นทุกครั้ง'),
          row('ai', 'งานใหญ่ถูกแบ่ง: แต่ละคนทำส่วนของตัวเอง แล้วหัวหน้าทีมรวมงาน', 'รวมทุกคน'),
          row('tip', 'ประหยัด: ปิดสวิตช์ด้านบน หรือไม่ติ๊ก "QA ตรวจ" ตอนอนุมัติการแบ่งงาน')] },
        { icon: ic('calendar'), title: 'ประชุม & ขออัปเดต', model: `โมเดล ${M(mf.light, 'haiku')} · อ่านอย่างเดียว`, color: '#ff8fb1', rows: [
          row('ai', 'ประชุม: ทุกคนพูดคนละรอบ แล้วผู้ดำเนินการสรุปอีกรอบ', 'คนละ 1 รอบ'),
          row('ai', 'ขออัปเดตงาน: คนนั้นตอบ 1 รอบ', '1 รอบ'),
          row('auto', `effort ต่ำเมื่อเปิดประชุมแบบประหยัด ${sw(st.cheapMeetings, 'สวิตช์')}`)] }] },
      { id: 'web', icon: ic('inbox'), title: 'ดึงงานจากเว็บอื่น', sub: 'ส่วนเสริม Chrome · กล่องงานเข้า', items: [
        { icon: ic('split'), title: 'ส่วนเสริม Chrome', model: 'สอนเว็บ / AI อ่านหน้า: Sonnet', color: '#c48bff', rows: [
          row('free', 'ดึงงานตามสูตร (ปุ่มดึงงาน, ⟳ ในแอป, ดึงทุกเว็บ)'),
          row('auto', `ดึงอัตโนมัติทุกวัน ${esc(((state.inbox && state.inbox.auto) || {}).time || '08:30')} ทุกเว็บที่สอนแล้ว (ตามสูตร ไม่ใช้ AI)`),
          row('ai', 'สอนเว็บใหม่ ("🧠 สอน Deskside Office") อ่านหน้าครั้งเดียว', '~$0.005–0.04'),
          row('ai', 'ให้ AI ลองใหม่ / บอก AI = สอนอีกครั้ง', '~$0.005–0.04'),
          row('free', 'ลองดึงจริงหลังสอน เพื่อนับจำนวนงาน'),
          row('ai', 'ให้ AI อ่านหน้าทุกครั้ง (สวิตช์ต่อเว็บ) เมื่อหน้าเปลี่ยน', '~$0.01–0.03 / ครั้ง'),
          row('cache', 'หน้าเหมือนครั้งก่อน ใช้ผลเดิม ไม่เรียก AI'),
          row('free', 'คลิกขวาส่งเป็นงาน, แท็บทีม, ตอบคำขออนุญาต, ป้ายงานใหม่, เช็กทุก 1 นาที')] },
        { icon: ic('inbox'), title: 'กล่องงานเข้า', model: 'ไม่ใช้ AI', color: '#a78bfa', rows: [
          row('free', 'คัดทีละงาน: คำแนะนำคนรับมาจากงานเก่าและตำแหน่ง'),
          row('free', 'สร้างเป็นงาน, ลบออก, เช็กงานซ้ำ'),
          row('tip', 'เริ่มเสียเงินเมื่อพนักงานลงมือทำงานนั้น (ดูหัวข้องานและทีม)')] }] },
      { id: 'tools', icon: ic('wrench'), title: 'เครื่องมืออื่น', sub: 'ศูนย์กลางระบบ · Log work · ข่าว · เสียง', items: [
        { icon: ic('globe'), title: 'ศูนย์กลางระบบ', model: 'ถาม AI: Sonnet', color: '#c4569b', rows: [
          row('free', 'ค้นในโค้ด, ดูผลกระทบ, Source Control, แก้โค้ดในแอป'),
          row('ai', '"ถาม AI" (อ่านโค้ดอย่างเดียว)', '~$0.02–0.10 / คำถาม'),
          row('cache', 'คำตอบเก่าในประวัติ 🕘 เปิดดูซ้ำไม่เสียอีก')] },
        { icon: ic('list'), title: 'Log work', model: 'แปล / รวมเรื่อง: Haiku', color: '#7ee0a5', rows: [
          row('free', 'บันทึกงาน (มาจาก [[LOG]] ในคำตอบของพนักงาน)'),
          row('ai', 'แปลอังกฤษ / รวมเรื่องเดียวกัน', '~$0.01 / 40 รายการ'),
          row('cache', 'แปลแล้วเก็บไว้ ไม่แปลซ้ำจนกว่าข้อความไทยจะเปลี่ยน')] },
        { icon: ic('news'), title: 'ข่าวเช้า', model: 'Sonnet + ค้นเว็บ', color: '#ffa36b', rows: [
          row('auto', 'หาเองหลัง 08:30 วันละครั้ง', '~$0.2 / วัน'),
          row('ai', 'กด "หาข่าวใหม่"', '+1 รอบ')] },
        { icon: ic('volume'), title: 'เสียง', model: 'เบราว์เซอร์ / Edge / Azure', color: '#9fb4d8', rows: [
          row('free', 'ไมค์และเสียงพูดของเบราว์เซอร์'),
          row('free', 'เสียง Edge Natural ผ่านเซิร์ฟเวอร์ (ไม่ต้องใช้ key)'),
          row('pay', 'เสียง Azure คิดตามจำนวนตัวอักษร (ยอดเดือนนี้อยู่ในการ์ดเสียง)'),
          row('cache', 'บรรทัดที่เคยพูดเก็บไว้ 120 บรรทัด ไม่ขอใหม่')] }] },
    ];
    const cur = TOPICS.some((t) => t.id === d.dataset.topic) ? d.dataset.topic : 'base';
    const card = (o) => `<article class="air-card" style="--ac:${o.color}"><header><i>${o.icon}</i><b>${o.title}</b><span class="air-model">${o.model}</span></header>
      <ul class="air-rows">${o.rows.map((r) => `<li class="k-${r.k}"><span class="air-b">${BADGE[r.k]}</span><span class="air-t">${r.text}</span>${r.price ? `<span class="air-p">${r.price}</span>` : ''}</li>`).join('')}</ul></article>`;
    // a day of chat with one teammate, each message with its receipt (Opus API prices; % from the rate the app learned)
    const rate = state.quotaRate || 3;
    const PRICE = { read: 0.2, write: 8, out: 20 };   // $ per million tokens
    const LBL = { read: 'อ่านแคช', write: 'เขียนแคช', out: 'พิมพ์ตอบ' };
    const usd = (parts) => parts.reduce((s, [k, tok]) => s + (tok * PRICE[k]) / 1e6, 0);
    const money = (v) => (v < 0.01 ? '<$0.01' : '$' + v.toFixed(2));
    const pct = (v) => { const p = v * rate; return p < 0.1 ? '<0.1%' : '≈' + (p < 1 ? p.toFixed(1) : Math.round(p)) + '%'; };
    const ktok = (t) => (t >= 1000 ? Math.round(t / 1000) + 'k' : t);
    const receipt = (parts) => {
      const tot = usd(parts);
      return `<div class="air-rc"><div class="air-rbar">${parts.map(([k, tok]) => `<i class="b-${k}" style="flex:${Math.max(0.04, (tok * PRICE[k]) / 1e6 / tot)}"></i>`).join('')}</div>
        <div class="air-rl">${parts.map(([k, tok]) => `<span class="b-${k}"><i></i>${LBL[k]} ${ktok(tok)} <em>${money((tok * PRICE[k]) / 1e6)}</em></span>`).join('')}</div>
        <div class="air-rt">รวม <b>${money(tot)}</b> <span>${pct(tot)} ของโควตา 5 ชม.</span></div></div>`;
    };
    const CHAT = [
      { t: '09:00', me: 'สวัสดีครับ', bot: 'สวัสดีครับ มีอะไรให้ช่วยครับ', note: 'ข้อความแรกของวัน: สร้าง "บทสนทนาตั้งต้น" (อ่านคู่มือโปรเจกต์) แล้วเก็บแคชไว้ให้บทสนทนาใหม่ของวันนี้ใช้ต่อ', parts: [['write', 60000], ['out', 150]] },
      { t: '09:02', me: 'ช่วยแก้ปุ่มบันทึกหน้า report ให้หน่อย', bot: 'แก้แล้วครับ เทสต์ผ่าน', note: 'งานจริง AI ทำหลายรอบในข้อความเดียว (อ่านไฟล์ → แก้ → รันเทสต์) ทุกรอบอ่านบทสนทนาจากแคชซ้ำ ส่วนที่เพิ่มใหม่ (ไฟล์ ผลเทสต์) ถูกเขียนแคช', parts: [['read', 700000], ['write', 25000], ['out', 4000]] },
      { t: '09:15', me: 'ขอบคุณครับ', bot: 'ยินดีครับ', note: 'คุยต่อภายใน 1 ชม.: แทบทั้งหมดเป็นอ่านแคช', parts: [['read', 90000], ['write', 300], ['out', 100]] },
      { t: '14:00', me: 'สวัสดีครับ', bot: 'สวัสดีครับ เมื่อเช้าเราแก้ปุ่มบันทึกไป…', note: 'เว้นไป 5 ชม. แคชหมดแล้ว แอปเริ่มบทสนทนาใหม่พร้อมสรุปสั้น แทนการเขียนแคชบทสนทนาเดิมทั้งก้อน', parts: [['write', 62000], ['out', 150]],
        alt: { text: 'ถ้าคุยต่อบทสนทนาเดิม 90k: เขียนแคชใหม่ทั้งก้อน', v: usd([['write', 90000], ['out', 150]]) } },
    ];
    // the same day side by side: v1 = plain Claude Code (one session on and on), v2 = the app's cache rules
    const CMP = [
      { t: '09:00', me: 'สวัสดีครับ',
        v1: [[['write', 60000], ['out', 150]], 'อ่านคู่มือโปรเจกต์ แล้วเขียนแคช'],
        v2: [[['write', 60000], ['out', 150]], 'สร้างบทสนทนาตั้งต้น ใช้ซ้ำได้ทั้งวัน'] },
      { t: '09:02', me: 'ช่วยแก้ปุ่มบันทึกหน้า report',
        v1: [[['read', 700000], ['write', 25000], ['out', 4000]], 'คุยต่อในแคช'],
        v2: [[['read', 700000], ['write', 25000], ['out', 4000]], 'คุยต่อในแคช'] },
      { t: '10:00', me: 'เรื่องใหม่: ทำหน้า export Excel', sub: 'เริ่มบทสนทนาใหม่',
        v1: [[['write', 60000], ['out', 200]], 'บทสนทนาใหม่ต้องอ่านคู่มือโปรเจกต์และเขียนแคชใหม่ทั้งก้อน'],
        v2: [[['read', 60000], ['write', 1500], ['out', 200]], 'ต่อจากบทสนทนาตั้งต้นที่อยู่ในแคชแล้ว'] },
      { t: '10:20', me: 'ตรวจโค้ดที่แก้ให้หน่อย', sub: 'งานนี้ตั้งให้ใช้อีกโมเดล · บทสนทนายาว 150k',
        v1: [[['write', 150000], ['out', 800]], 'เปลี่ยนโมเดลกลางทาง = เขียนแคชใหม่ทั้งบทสนทนา'],
        v2: [[['read', 150000], ['write', 800], ['out', 800]], 'บทสนทนายาวเกิน 50k ใช้โมเดลเดิมต่อ อ่านแคช'] },
      { t: '15:00', me: 'สวัสดีครับ', sub: 'เว้นไป 4 ชม. แคชหมดแล้ว',
        v1: [[['write', 150000], ['out', 150]], 'คุยต่อบทสนทนาเดิม = เขียนแคช 150k ใหม่'],
        v2: [[['write', 62000], ['out', 150]], 'เริ่มใหม่พร้อมสรุปสั้น เขียนแคชแค่ส่วนตั้งต้น'] },
    ];
    const bar = (parts) => { const tot = usd(parts); return `<div class="air-rbar">${parts.map(([k, tok]) => `<i class="b-${k}" style="flex:${Math.max(0.04, (tok * PRICE[k]) / 1e6 / tot)}"></i>`).join('')}</div>`; };
    const side = (tag, [parts, why], other) => {
      const v = usd(parts), o = usd(other[0]), cheaper = v + 0.005 < o, same = Math.abs(v - o) < 0.005;
      return `<div class="air-vs-c ${tag}${cheaper ? ' win' : ''}"><div class="air-vs-top"><span class="air-vs-tag ${tag}">${tag}</span><b>${money(v)}</b><small>${pct(v)}</small>${same ? '<em class="eq">เท่ากัน</em>' : cheaper ? `<em class="save">ถูกกว่า ${money(o - v)}</em>` : ''}</div>${bar(parts)}<p>${why}</p></div>`;
    };
    const t1 = CMP.reduce((s, r) => s + usd(r.v1[0]), 0), t2 = CMP.reduce((s, r) => s + usd(r.v2[0]), 0);
    const vs = `<div class="air-vs-head"><div><span class="air-vs-tag v1">v1</span><b>Claude Code แบบปกติ</b><small>คุย session เดิมไปเรื่อยๆ ไม่มีกฎของแอป</small></div><div><span class="air-vs-tag v2">v2</span><b>Deskside Office</b><small>บทสนทนาตั้งต้น · ไม่เปลี่ยนโมเดลกลางทาง · เริ่มใหม่เมื่อแคชหมด</small></div></div>
      ${CMP.map((r) => `<div class="air-vs-row"><div class="air-vs-msg"><span class="air-time">${r.t}</span><span class="air-me">${esc(r.me)}</span>${r.sub ? `<small>${r.sub}</small>` : ''}</div>${side('v1', r.v1, r.v2)}${side('v2', r.v2, r.v1)}</div>`).join('')}
      <div class="air-vs-sum"><div><span class="air-vs-tag v1">v1</span> รวมทั้งวัน <b>${money(t1)}</b> <small>${pct(t1)}</small></div><div><span class="air-vs-tag v2">v2</span> รวมทั้งวัน <b>${money(t2)}</b> <small>${pct(t2)}</small></div><div class="air-vs-pct">ประหยัด <b>${Math.round((1 - t2 / t1) * 100)}%</b></div></div>`;
    const exMode = d.dataset.ex === 'vs' ? 'vs' : 'day';
    const example = `<section class="air-ex"><div class="air-ex-h"><h4>ตัวอย่าง: คุยกับพนักงานหนึ่งวัน ${exMode === 'vs' ? 'เทียบสองแบบ' : 'แต่ละข้อความคิดยังไง'}</h4>
      <div class="air-seg"><button type="button" data-air-ex="day"${exMode === 'day' ? ' class="on"' : ''}>ดูทีละข้อความ</button><button type="button" data-air-ex="vs"${exMode === 'vs' ? ' class="on"' : ''}>เทียบ v1 | v2</button></div></div>
      ${exMode === 'vs' ? vs : `<div class="air-chat">${CHAT.map((m) => `<div class="air-msg">
        <div class="air-time">${m.t}</div>
        <div class="air-me">${esc(m.me)}</div>
        <div class="air-bot">${esc(m.bot)}</div>
        <p class="air-why">${m.note}</p>${receipt(m.parts)}
        ${m.alt ? `<div class="air-alt">${m.alt.text} <b>${money(m.alt.v)}</b> <span>${pct(m.alt.v)}</span></div>` : ''}</div>`).join('')}</div>`}
      <p class="air-note">ราคาเทียบ API ของ Opus · % คิดที่ ~${rate.toFixed(1)}% ต่อ $1 ตามที่แอปวัดได้ (ค่าประมาณ) · ตัวเลขจริงของแต่ละข้อความดูได้ใต้คำตอบในแชท</p></section>`;
    // the main idea, starred: how one AI turn is paid for, and how the app keeps it cached the way the Claude Code CLI does
    const base = `<article class="air-star">
        <header><span class="air-starb">★ หลัก</span><b>คิดเงินยังไง และทำไมต้องแคช</b></header>
        <p>ทุกครั้งที่พนักงานตอบ AI ต้อง <b>อ่านทุกอย่างตั้งแต่ต้นใหม่</b> แล้วค่อยเขียนคำตอบ สิ่งที่อ่านแต่ละรอบเรียงแบบนี้:</p>
        <div class="air-stack">
          <span class="s1"><b>ระบบ + เครื่องมือ + คู่มือโปรเจกต์</b><small>~30–60k token เหมือนกันทุกรอบ</small></span>
          <span class="s2"><b>บทสนทนาเดิม</b><small>ยาวขึ้นทุกข้อความ</small></span>
          <span class="s3"><b>ข้อความใหม่</b><small>สั้น</small></span>
          <span class="s4"><b>คำตอบ</b><small>AI พิมพ์ออก</small></span>
        </div>
        <p><b>แคช</b> = Claude จำส่วนที่เพิ่งอ่านไว้ราว 1 ชม. ถ้ารอบถัดไปต้นข้อความเหมือนเดิมทุกตัวอักษร ครั้งแรกต้อง <b>เขียนแคช</b> รอบต่อๆ ไปส่วนนั้นเป็น <b>อ่านแคช ถูกกว่าเขียนแคช 40 เท่า</b></p>
        <table class="air-price"><tr><th>ราคาเทียบ API (Opus · ต่อ 1 ล้าน token)</th><td class="g">เขียนแคช <span class="r">$8</span> / อ่านแคช $0.20</td><td>AI พิมพ์ตอบ / เขียนโค้ด $20</td></tr></table>
        <p class="air-note">ส่วนที่ AI อ่านมักเยอะกว่าส่วนที่พิมพ์ออกหลายสิบเท่า แคชจึงช่วยประหยัดได้มากที่สุด</p>
        <p><b>Deskside Office จัดให้แคชโดนให้มากที่สุด แบบเดียวกับ Claude Code CLI</b></p>
        <ul class="air-how">
          <li><i>${ic('link')}</i><span><b>คุยต่อ session เดิม</b> พนักงานแต่ละคนใช้บทสนทนาเดิม (resume) ต้นข้อความจึงเหมือนเดิมทุกรอบ จ่ายเต็มแค่ส่วนที่เพิ่มมาใหม่</span></li>
          <li><i>${ic('leaf')}</i><span><b>บทสนทนาตั้งต้นที่แคชไว้ร่วมกัน</b> เริ่มบทสนทนาใหม่จะต่อจากบทสนทนาตั้งต้นที่เคยอ่านคู่มือโปรเจกต์ไว้แล้ว (fork) ไม่ต้องเขียนส่วนใหญ่ลงแคชใหม่ทุกครั้ง วัดได้ถูกลงราว 4 เท่า</span></li>
          <li><i>${ic('lock')}</i><span><b>ไม่เปลี่ยนโมเดลหรือ effort กลางทาง</b> แคชผูกกับโมเดล ถ้าเปลี่ยนต้องเขียนใหม่ทั้งบทสนทนา บทสนทนายาวเกิน 50k ระบบจึงใช้โมเดลเดิมต่อ และโทรศัพท์ใช้ค่าเดียวกับแชท</span></li>
          <li><i>${ic('timer')}</i><span><b>แคชหมดแล้วไม่ฝืน</b> คุยต่อหลังเว้นเกิน 1 ชม. ในบทสนทนายาว = ต้องเขียนลงแคชใหม่ทั้งก้อน (เคยเจอ "สวัสดีครับ" ประโยคเดียวในบทสนทนา 125k ใช้ไป $0.89) ระบบจึงเริ่มบทสนทนาใหม่พร้อมสรุปสั้นแทน และหลัง 18:00 ล้างบทสนทนาที่ไม่ได้ใช้</span></li>
        </ul>
        <p class="air-sum">สรุป: <b>คุยต่อเนื่องในชั่วโมงเดียวกันคุ้มที่สุด</b> · เว้นนานแล้วเรื่องใหม่ เริ่มบทสนทนาใหม่ดีกว่า · อย่าสลับโมเดลระหว่างคุย</p>
      </article>
      ${example}
      <div class="air-base">
        <div><i>${ic('coins')}</i><b>จ่ายจากโควตา Claude ของคุณ</b><span>ทุกอย่างที่ใช้ AI รันผ่าน Claude Code นับในโควตารอบ 5 ชม. ใต้คำตอบมี ≈% ให้ดู ส่วน $ คือราคาเทียบ API คิดจาก token จริง</span></div>
        <div><i>${ic('star')}</i><b>หลายอย่างไม่ใช้ AI</b><span>ค้นหา, standup, สรุปเลิกงาน, คัดงานเข้า, ดึงงานตามสูตร, ล็อกหน้าจอ, เกม</span></div>
      </div>
      <div class="air-legend"><b>ป้ายในแต่ละหัวข้อ</b>${Object.entries(BADGE).map(([k, t]) => `<span class="k-${k}"><span class="air-b">${t}</span></span>`).join('')}</div>`;
    const t = TOPICS.find((x) => x.id === cur);
    d.innerHTML = `<header class="air-h"><div><small>ห้องหัวหน้า · บอร์ดกฎ</small><h2>กฎการใช้ AI และค่าใช้จ่าย</h2></div><button type="button" class="icon-btn" data-air-x aria-label="ปิด">✕</button></header>
      <div class="air-body">
        <nav class="air-nav">${TOPICS.map((x) => `<button type="button" data-air-t="${x.id}"${x.id === cur ? ' class="on"' : ''}><i>${x.icon}</i><span><b>${x.title}</b><small>${x.sub}</small></span></button>`).join('')}</nav>
        <main class="air-main"><h3>${t.icon} ${t.title}</h3>${t.id === 'base' ? base : `<div class="air-grid">${t.items.map(card).join('')}</div>`}
          <footer class="air-f">ยอดจริงดูที่บอร์ดค่าใช้จ่ายข้างกัน · % โควตาเป็นค่าประมาณ · ราคา $ วัดไว้เมื่อ พ.ย. 2569</footer></main>
      </div>`;
    d.querySelectorAll('[data-air-t]').forEach((b) => { b.onclick = () => { d.dataset.topic = b.dataset.airT; openAiRules(); d.querySelector('.air-main').scrollTop = 0; }; });
    // the example's switch keeps the place on the page
    d.querySelectorAll('[data-air-ex]').forEach((b) => { b.onclick = () => { const y = d.querySelector('.air-main').scrollTop; d.dataset.ex = b.dataset.airEx; openAiRules(); d.querySelector('.air-main').scrollTop = y; }; });
    if (!d.open) d.showModal();
  }

  /* ================= screen lock =================
     The server decides (lib/lock.js): without a session this page gets only {t:'locked'} and nothing it sends is done.
     PIN (set once on this computer), a passkey (Windows Hello / Face ID), or "unlock from your phone"; every 5 hours again.
     Teammates keep working while it is locked. Ctrl+L locks now; it can also lock when Windows locks (IdleDetector). */
  const lk = { on: false, info: null, pin: '', first: '', mode: 'unlock', busy: false, exp: 0, timers: [], clockT: 0, pollT: 0, ask: null, lastType: 0, autoKey: false, idle: null };
  const b64u = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  const unb64u = (s) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4)), (c) => c.charCodeAt(0));
  const lockFetch = async (path, body) => {
    const r = await fetch(path, body === undefined ? { cache: 'no-store' } : { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) { const e = new Error(j.error || `HTTP ${r.status}`); e.wait = j.wait; e.left = j.left; throw e; }
    return j;
  };
  const passkeyOk = () => !!(window.PublicKeyCredential && navigator.credentials);
  const lsGet = (k) => { try { return localStorage.getItem(k); } catch { return null; } };
  const lsSet = (k, v) => { try { localStorage.setItem(k, v); } catch { /* storage blocked */ } };
  function lockEl() {
    let el = $('#lockScreen');
    if (el) return el;
    // a modal dialog: above every other dialog (the top layer) and everything behind it can't be clicked or focused
    el = document.createElement('dialog');
    el.id = 'lockScreen';
    el.className = 'lk';
    el.addEventListener('cancel', (e) => e.preventDefault());   // Esc doesn't close it
    el.innerHTML = `<div class="lk-aura"><i></i><i></i><i></i></div>
      <div class="lk-card">
        <div class="lk-clock"><b id="lkTime"></b><small id="lkDate"></small></div>
        <div class="lk-status" id="lkStatus"></div>
        <div class="lk-lockic"><svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><rect x="5" y="11" width="14" height="10" rx="2.5"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/></svg></div>
        <div class="lk-title" id="lkTitle"></div>
        <div class="lk-dots" id="lkDots"></div>
        <div class="lk-msg" id="lkMsg" aria-live="polite"></div>
        <div class="lk-pad" id="lkPad">${[1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => `<button type="button" data-k="${n}">${n}</button>`).join('')}<button type="button" data-k="ok" class="lk-fn" aria-label="ตกลง">✓</button><button type="button" data-k="0">0</button><button type="button" data-k="del" class="lk-fn" aria-label="ลบ">⌫</button></div>
        <div class="lk-alt">
          <button type="button" id="lkKey" hidden><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"><path d="M12 3a6 6 0 0 0-6 6v2M18 11V9a6 6 0 0 0-3-5.2M9 21c1-1.5 1.5-3.5 1.5-6v-2a1.5 1.5 0 0 1 3 0v2c0 2.6.6 4.6 1.6 6M6.5 18.5c.8-1.3 1-2.8 1-4.5v-1a4.5 4.5 0 0 1 9 0v1"/></svg><span>Windows Hello / Face ID</span></button>
          <button type="button" id="lkPhone" hidden><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"><rect x="7" y="2.5" width="10" height="19" rx="2.5"/><path d="M11 18.5h2"/></svg><span>ปลดล็อกด้วยมือถือ</span></button>
        </div>
        <small class="lk-hint" id="lkHint"></small>
      </div>`;
    document.body.appendChild(el);
    el.querySelector('#lkPad').addEventListener('click', (e) => { const b = e.target.closest('[data-k]'); if (b) lockKey(b.dataset.k); });
    el.querySelector('#lkKey').addEventListener('click', () => passkeyUnlock(true));
    el.querySelector('#lkPhone').addEventListener('click', phoneUnlock);
    return el;
  }
  function lockClock() {
    const d = new Date();
    $('#lkTime').textContent = d.toLocaleTimeString('th-TH', { hour: '2-digit', minute: '2-digit' });
    $('#lkDate').textContent = d.toLocaleDateString('th-TH', { weekday: 'long', day: 'numeric', month: 'long' });
  }
  function lockDraw() {
    const i = lk.info || {};
    const s = i.status || {};
    const chip = (n, ico, t) => `<span class="lk-chip${n ? ' on' : ''}"><i>${ico}</i><b>${n}</b>${t}</span>`;
    $('#lkStatus').innerHTML = i.set ? chip(s.working || 0, ic('sliders'), 'กำลังทำงาน') + chip(s.waiting || 0, ic('hand'), 'รอคุณ') + chip(s.queued || 0, ic('clock'), 'ในคิว') : '';
    const setup = lk.mode === 'setup', len = setup ? Math.max(4, lk.pin.length) : (i.len || 4);
    $('#lkTitle').textContent = lk.mode === 'nopin' ? 'ยังไม่ได้ตั้ง PIN' : setup ? (lk.first ? 'ใส่ PIN อีกครั้งเพื่อยืนยัน' : 'ตั้ง PIN 4–6 หลัก') : 'ใส่ PIN เพื่อปลดล็อก';
    $('#lkDots').innerHTML = lk.mode === 'nopin' ? '' : Array.from({ length: setup ? Math.min(6, Math.max(len, lk.pin.length)) : len }, (_, k) => `<i class="${k < lk.pin.length ? 'f' : ''}"></i>`).join('');
    $('#lkPad').hidden = lk.mode === 'nopin';
    $('#lkPad [data-k="ok"]').style.visibility = setup ? 'visible' : 'hidden';
    $('#lkKey').hidden = !(lk.mode === 'unlock' && i.passkeys && i.rpId && passkeyOk());
    $('#lkPhone').hidden = !(lk.mode === 'unlock' && i.phone);
    $('#lkHint').textContent = lk.mode === 'nopin' ? 'ตั้ง PIN ที่คอมที่เปิด Deskside Office ก่อน แล้วค่อยเข้าจากมือถือ'
      : setup ? 'PIN นี้ใช้ปลดล็อกทุกเครื่อง (คอมและมือถือ) ล็อกเองทุก 5 ชั่วโมง งานของพนักงานทำต่อตามปกติ'
        : i.local ? 'ลืม PIN: ลบไฟล์ data/lock.json บนคอมนี้ แล้วเปิดแอปใหม่' : 'งานของพนักงานยังทำต่อระหว่างล็อก';
  }
  function lockMsg(text, bad) {
    const m = $('#lkMsg');
    m.textContent = text || '';
    m.classList.toggle('bad', !!bad);
  }
  /* the lock's sounds (the "sounds" setting, synthesized like the chimes): a soft tap per key, a low double buzz when the PIN
     is wrong, and on unlock a whoosh that rises and fades out with a small chime (9 Dec 2026, asked for) */
  function lockSound(kind) {
    if (!display.sfx || document.hidden) return;
    try { sfx.ctx = sfx.ctx || new (window.AudioContext || window.webkitAudioContext)(); if (sfx.ctx.state === 'suspended') sfx.ctx.resume(); } catch { return; }
    const c = sfx.ctx, t = c.currentTime + 0.01;
    const tone = (type, f, f2, at, len, vol) => {
      const o = c.createOscillator(), g = c.createGain();
      o.type = type; o.frequency.setValueAtTime(f, t + at);
      if (f2) o.frequency.exponentialRampToValueAtTime(f2, t + at + len);
      g.gain.setValueAtTime(0.0001, t + at);
      g.gain.exponentialRampToValueAtTime(vol, t + at + 0.006);
      g.gain.exponentialRampToValueAtTime(0.0001, t + at + len);
      o.connect(g).connect(c.destination); o.start(t + at); o.stop(t + at + len + 0.02);
    };
    if (kind === 'key') return tone('triangle', 1250 + Math.random() * 90, 720, 0, 0.07, 0.07);
    if (kind === 'del') return tone('triangle', 820, 520, 0, 0.07, 0.06);
    if (kind === 'bad') { tone('square', 190, 150, 0, 0.12, 0.03); tone('square', 170, 130, 0.15, 0.16, 0.03); return; }
    if (kind !== 'open') return;
    // whoosh: noise through a band that sweeps up then settles, louder at first, faded out by 0.9 s
    const len = 0.6, buf = c.createBuffer(1, Math.ceil(c.sampleRate * len), c.sampleRate), d = buf.getChannelData(0);
    for (let k = 0; k < d.length; k++) d[k] = Math.random() * 2 - 1;
    const n = c.createBufferSource(), bp = c.createBiquadFilter(), g = c.createGain();
    n.buffer = buf;
    bp.type = 'bandpass'; bp.Q.value = 0.9;
    bp.frequency.setValueAtTime(260, t);
    bp.frequency.exponentialRampToValueAtTime(2600, t + 0.2);
    bp.frequency.exponentialRampToValueAtTime(1100, t + len);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.16, t + 0.08);
    g.gain.exponentialRampToValueAtTime(0.0001, t + len);
    n.connect(bp).connect(g).connect(c.destination); n.start(t); n.stop(t + len);
    tone('sine', 660, 0, 0.06, 0.6, 0.035);
    tone('sine', 990, 0, 0.12, 0.6, 0.025);
  }
  function lockShake() {
    lockSound('bad');
    const d = $('#lkDots');
    d.classList.remove('shake');
    void d.offsetWidth;
    d.classList.add('shake');
    if (navigator.vibrate) navigator.vibrate(120);
  }
  async function showLock(reason) {
    followTask.close();
    const el = lockEl();
    const was = lk.on;
    lk.on = true;
    lk.pin = '';
    lk.first = '';
    clearLockTimers();
    // cover the page at once (coming back to the phone must not show the office for a moment), then ask the server
    if (!was && !el.open) { lockDraw(); el.showModal(); el.classList.add('show'); }
    try { lk.info = await lockFetch('/api/lock'); } catch { lk.info = lk.info || {}; }
    if (lk.info.unlocked && reason !== 'manual') { unlocked(); return; }   // another window of this browser unlocked already
    lk.mode = !lk.info.set ? (lk.info.local ? 'setup' : 'nopin') : 'unlock';
    lockDraw();
    lockMsg(reason === 'expired' ? 'ครบ 5 ชั่วโมงแล้ว ใส่ PIN อีกครั้ง' : reason === 'pin' ? 'PIN ถูกเปลี่ยน ปลดล็อกด้วย PIN ใหม่' : '');
    lockClock();
    clearInterval(lk.clockT);
    lk.clockT = setInterval(lockClock, 1000);
    // another window of this browser may unlock (or the phone may say yes): look every few seconds, and keep the numbers fresh
    clearInterval(lk.pollT);
    lk.pollT = setInterval(async () => {
      try { const i = await lockFetch('/api/lock'); lk.info = { ...lk.info, ...i }; if (i.unlocked) unlocked(); else if (!lk.busy) { const p = lk.pin; lockDraw(); lk.pin = p; } } catch { /* server restarting */ }
    }, 8000);
    if (!was) {
      // stop what talks or listens, take the focus off whatever was being typed into, close the pocket phone's chat input
      try { if (typeof setTalk === 'function') setTalk(false); flowStop(); stopSpeech(); } catch { /* not started */ }
      if (document.activeElement && document.activeElement.blur) document.activeElement.blur();
      document.body.classList.add('locked');
      el.classList.remove('out');
      if (!el.open) el.showModal();
      requestAnimationFrame(() => requestAnimationFrame(() => el.classList.add('show')));
    }
    bootStep('key', '');
    // (Windows Hello waits for its button: popping up by itself was unwanted)
  }
  function unlocked() {
    if (!lk.on) return;
    lk.on = false;
    lk.autoKey = false;
    clearInterval(lk.clockT);
    clearInterval(lk.pollT);
    lk.ask = null;
    const el = lockEl();
    try { Office.smooth(1600); } catch { /* the office isn't up yet */ }   // the office shows through at its full frame rate
    lockSound('open');
    el.classList.remove('show');
    el.classList.add('out');
    document.body.classList.remove('locked');
    setTimeout(() => { if (!lk.on) { if (el.open) el.close(); el.classList.remove('out'); } }, 420);
    // connect again: this time the cookie is there, so the snapshot comes. After the whoosh when the office is already
    // behind it: taking in the snapshot during the animation made it stutter (9 Dec 2026)
    const again = () => {
      if (lk.on) return;
      state.retry = 0;
      state.reconnectNow = true;
      boot.since = Date.now();
      bootStep('link', '');
      if (state.ws) { try { state.ws.close(); } catch { /* closed */ } }
    };
    if (document.body.classList.contains('booting')) again(); else setTimeout(again, 380);
  }
  async function lockKey(k) {
    if (lk.busy || lk.mode === 'nopin') return;
    lockMsg('');
    const max = lk.mode === 'setup' ? 6 : (lk.info.len || 6);
    if (k === 'del') { if (lk.pin) lockSound('del'); lk.pin = lk.pin.slice(0, -1); }
    else if (k === 'ok') return lockSubmit();
    else if (/^\d$/.test(k) && lk.pin.length < max) { lockSound('key'); lk.pin += k; }
    lockDraw();
    if (lk.mode === 'unlock' && lk.pin.length === max) lockSubmit();
  }
  async function lockSubmit() {
    if (lk.busy) return;
    if (lk.mode === 'setup') {
      if (!/^\d{4,6}$/.test(lk.pin)) { lockMsg('PIN ต้องเป็นตัวเลข 4–6 หลัก', true); lockShake(); return; }
      if (!lk.first) { lk.first = lk.pin; lk.pin = ''; lockDraw(); return; }
      if (lk.first !== lk.pin) { lk.first = ''; lk.pin = ''; lockDraw(); lockMsg('PIN สองครั้งไม่ตรงกัน เริ่มตั้งใหม่', true); lockShake(); return; }
    }
    lk.busy = true;
    $('#lkDots').classList.add('wait');
    try {
      await lockFetch(lk.mode === 'setup' ? '/api/lock/setup' : '/api/lock/unlock', { pin: lk.pin });
      $('#lkDots').classList.add('ok');
      setTimeout(() => $('#lkDots').classList.remove('ok'), 800);
      await new Promise((r) => setTimeout(r, 90));   // the dots turn green for a moment, then it goes
      unlocked();
    } catch (e) {
      lk.pin = '';
      lockDraw();
      lockShake();
      lockMsg(e.message + (e.left && e.left < 5 && !e.wait ? ` (เหลืออีก ${e.left} ครั้งก่อนต้องรอ)` : ''), true);
    } finally { lk.busy = false; $('#lkDots').classList.remove('wait'); }
  }
  async function passkeyUnlock(byHand) {
    if (lk.busy || !lk.on) return;
    lk.busy = true;
    try {
      const o = await lockFetch('/api/lock/passkey/options', { kind: 'auth' });
      const cred = await navigator.credentials.get({ publicKey: { challenge: unb64u(o.challenge), rpId: o.rpId, allowCredentials: o.allow.map((id) => ({ type: 'public-key', id: unb64u(id) })), userVerification: 'required', timeout: 60000 } });
      await lockFetch('/api/lock/passkey/auth', { id: cred.id, clientDataJSON: b64u(cred.response.clientDataJSON), authenticatorData: b64u(cred.response.authenticatorData), signature: b64u(cred.response.signature) });
      lk.busy = false;
      unlocked();
    } catch (e) {
      lk.busy = false;
      if (byHand || e.name !== 'NotAllowedError') lockMsg(e.name === 'NotAllowedError' ? 'ยกเลิกแล้ว ใส่ PIN แทนได้' : e.message, e.name !== 'NotAllowedError');
    }
  }
  async function phoneUnlock() {
    if (lk.ask) return;
    try {
      const a = await lockFetch('/api/lock/ask', {});
      lk.ask = a;
      lockMsg('ส่งไปที่มือถือแล้ว กด "ปลดล็อก" ในแจ้งเตือน');
      const t0 = Date.now();
      const tick = async () => {
        if (!lk.on || lk.ask !== a) return;
        try {
          const r = await lockFetch(`/api/lock/ask?id=${encodeURIComponent(a.id)}&key=${encodeURIComponent(a.key)}`);
          if (r.ok || r.state === 'approved') return unlocked();
          if (r.state === 'denied') { lk.ask = null; return lockMsg('มือถือไม่อนุญาต', true); }
          if (r.state === 'expired' || r.state === 'gone' || Date.now() - t0 > 125000) { lk.ask = null; return lockMsg('หมดเวลา ลองใหม่ได้', true); }
        } catch { /* try again */ }
        setTimeout(tick, 2000);
      };
      setTimeout(tick, 2000);
    } catch (e) { lockMsg(e.message, true); }
  }
  function clearLockTimers() { for (const t of lk.timers) clearTimeout(t); lk.timers = []; }
  // the session's end: a heads-up 5 minutes before; still typing or talking in its last minute = a few more minutes (twice at most)
  function lockExp(exp, grace) {
    lk.exp = exp;
    clearLockTimers();
    const left = exp - Date.now();
    if (grace) toast('ยังพิมพ์หรือคุยอยู่ ขยายเวลาก่อนล็อกอีก 5 นาที');
    if (left > 5 * 60000) lk.timers.push(setTimeout(() => toast('Deskside Office จะล็อกใน 5 นาที (ครบ 5 ชั่วโมง) งานของพนักงานทำต่อตามปกติ'), left - 5 * 60000));
    if (left > 45000) {
      lk.timers.push(setTimeout(() => {
        const busy = Date.now() - lk.lastType < 60000 || (typeof talk !== 'undefined' && talk.on) || (typeof call !== 'undefined' && call.on) || (typeof speaking === 'function' && speaking());
        if (busy) send({ t: 'lock-grace' });
      }, left - 45000));
    }
  }
  async function lockNow() {
    if (lk.on) return;
    showLock('manual');
    try { await lockFetch('/api/lock/lock', {}); } catch { /* the server locks it on its next check anyway */ }
  }
  document.addEventListener('input', () => { lk.lastType = Date.now(); }, true);
  $('#lockBtn').addEventListener('click', () => lockNow());
  /* leaving the app (another app, the phone's screen off, the window minimised) for a while = locked when you come back.
     Minutes per device (ao.awayLock, '' = default: 5 on a touch screen, off on a computer, which has "lock with Windows") */
  // ao.awayLock: '0' off, 'now' as soon as you leave, '1' / '5' / '15' minutes
  const awayDefault = () => (matchMedia('(pointer: coarse)').matches ? '5' : '0');
  const awayVal = () => { const v = lsGet('ao.awayLock'); return v === null || v === '' ? awayDefault() : v; };
  let hiddenAt = 0;
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) { hiddenAt = Date.now(); return; }
    const v = awayVal(), ms = v === 'now' ? 0 : Number(v) * 60000;
    if (!lk.on && hiddenAt && v !== '0' && Date.now() - hiddenAt >= ms) lockNow();
    hiddenAt = 0;
  });
  // while locked the keyboard belongs to the keypad (and nothing reaches the office); Ctrl+L locks
  window.addEventListener('keydown', (e) => {
    if (lk.on) {
      e.stopImmediatePropagation();
      if (/^\d$/.test(e.key)) { e.preventDefault(); lockKey(e.key); } else if (e.key === 'Backspace') { e.preventDefault(); lockKey('del'); } else if (e.key === 'Enter') { e.preventDefault(); lockKey('ok'); } else if (e.key === 'Escape') { e.preventDefault(); lk.pin = ''; lockDraw(); } else if (e.key === 'Tab') e.preventDefault();
      return;
    }
    if ((e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && e.code === 'KeyL') { e.preventDefault(); e.stopImmediatePropagation(); lockNow(); }
  }, true);
  // lock with Windows (Win+L, sleep): the browser's idle detector says when the screen is locked (asks permission once)
  async function winLockStart() {
    if (lk.idle || !('IdleDetector' in window)) return false;
    try {
      const d = new IdleDetector();
      d.addEventListener('change', () => { if (d.screenState === 'locked') lockNow(); });
      const ctl = new AbortController();
      await d.start({ threshold: 60000, signal: ctl.signal });
      lk.idle = ctl;
      return true;
    } catch { return false; }
  }
  function winLockStop() { if (lk.idle) { lk.idle.abort(); lk.idle = null; } }
  if (lsGet('ao.winLock') === '1' && 'IdleDetector' in window) navigator.permissions.query({ name: 'idle-detection' }).then((p) => { if (p.state === 'granted') winLockStart(); }).catch(() => {});

  // settings → screen lock
  async function renderLockSet() {
    const box = $('#lockSet');
    if (!box) return;
    let i = {}, keys = [];
    try { i = await lockFetch('/api/lock'); keys = (await lockFetch('/api/lock/passkeys', {})).list; } catch (e) { box.innerHTML = `<p class="hint">${esc(e.message)}</p>`; return; }
    const until = i.exp ? new Date(i.exp).toLocaleTimeString('th-TH', { hour: '2-digit', minute: '2-digit' }) : '-';
    const canKey = !!i.rpId && passkeyOk();
    const idleOk = 'IdleDetector' in window && !matchMedia('(pointer: coarse)').matches;   // "lock with Windows": computers only
    const here = keys.filter((k) => k.rpId === i.rpId).length;
    const FP = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"><path d="M12 3a6 6 0 0 0-6 6v2M18 11V9a6 6 0 0 0-3-5.2M9 21c1-1.5 1.5-3.5 1.5-6v-2a1.5 1.5 0 0 1 3 0v2c0 2.6.6 4.6 1.6 6M6.5 18.5c.8-1.3 1-2.8 1-4.5v-1a4.5 4.5 0 0 1 9 0v1"/></svg>';
    const devIco = (k) => (/iPhone|Android/.test(k.name) ? ic('smartphone') : ic('monitor'));
    box.innerHTML = `
      <section class="lks-hero${here ? ' on' : ''}">
        <div class="lks-hero-ic">${FP}</div>
        <div class="lks-hero-tx">
          <span class="lks-pill">${here ? `✓ เครื่องนี้ใช้ได้แล้ว` : canKey ? 'ยังไม่ได้ลงทะเบียนเครื่องนี้' : 'ใช้ไม่ได้กับที่อยู่นี้'}</span>
          <h3>Windows Hello / Face ID</h3>
          <p>${canKey ? 'ปลดล็อกด้วยนิ้ว หน้า หรือ PIN ของเครื่อง แทนการพิมพ์ PIN ของแอป กดปุ่ม Windows Hello / Face ID ที่หน้าล็อก' : 'ใช้ได้เมื่อเปิดผ่าน localhost (คอม) หรือลิงก์ https ของ Tailscale (มือถือ) เบราว์เซอร์ไม่ให้ใช้กับที่อยู่แบบตัวเลข'}</p>
          ${canKey ? `<button type="button" class="btn primary lks-add" id="lksAdd">${FP}<span>${here ? 'ลงทะเบียนเพิ่ม' : 'ลงทะเบียนเครื่องนี้'}</span></button>` : ''}
        </div>
      </section>
      ${keys.length ? `<div class="set-card lks-card"><div class="lks-h"><b>เครื่องที่ลงทะเบียน</b><small>${keys.length} เครื่อง</small></div>
        <ul class="lks-keys">${keys.map((k) => `<li><span class="lks-dev">${devIco(k)}</span><span class="lks-kt"><b>${esc(k.name)}</b><small>${esc(k.rpId)} · ${k.used ? 'ใช้ล่าสุด ' + new Date(k.used).toLocaleString('th-TH', { dateStyle: 'short', timeStyle: 'short' }) : 'ยังไม่เคยใช้'}</small></span><button type="button" class="btn small ghost danger" data-lks-rm="${esc(k.id)}">ลบ</button></li>`).join('')}</ul></div>` : ''}
      <div class="set-card lks-card">
        <div class="lks-h"><b>ล็อกอัตโนมัติ</b></div>
        <div class="lks-row"><span class="lks-kt"><b>ล็อกทุก 5 ชั่วโมง</b><small>รอบนี้ล็อกเวลา ${until} · คอมและมือถือใช้ PIN เดียวกัน</small></span><button type="button" class="btn small" id="lksNow">ล็อกตอนนี้ <kbd>Ctrl+L</kbd></button></div>
        <div class="lks-row"><span class="lks-kt"><b>ล็อกเมื่อออกจากแอป</b><small>สลับไปแอปอื่น ปิดจอมือถือ หรือย่อหน้าต่าง นานเกินที่ตั้ง กลับมาต้องปลดล็อก (ตั้งแยกต่อเครื่อง)</small></span>
          <select id="lksAway" class="lks-sel">${[['0', 'ปิด'], ['now', 'ทันที'], ['1', '1 นาที'], ['5', '5 นาที'], ['15', '15 นาที']].map(([v, t]) => `<option value="${v}"${awayVal() === v ? ' selected' : ''}>${t}</option>`).join('')}</select></div>
        ${idleOk ? `<label class="lks-row"><span class="lks-kt"><b>ล็อกตาม Windows</b><small>ล็อกหน้าจอคอม (Win+L) หรือพักเครื่องแล้ว Deskside Office ล็อกด้วย</small></span><input type="checkbox" class="switch" id="lksWin"${lsGet('ao.winLock') === '1' ? ' checked' : ''}></label>` : ''}
      </div>
      <div class="set-card lks-card">
        <div class="lks-h"><b>เปลี่ยน PIN</b><small>ตัวเลข 4–6 หลัก</small></div>
        <div class="lks-pin">
          <label>PIN เดิม<input type="password" inputmode="numeric" maxlength="6" id="lksOld" autocomplete="off"></label>
          <label>PIN ใหม่<input type="password" inputmode="numeric" maxlength="6" id="lksNew" autocomplete="off"></label>
          <label>ใส่ PIN ใหม่อีกครั้ง<input type="password" inputmode="numeric" maxlength="6" id="lksNew2" autocomplete="off"></label>
        </div>
        <div class="lks-foot"><small>เปลี่ยนแล้วเครื่องอื่นต้องปลดล็อกใหม่${i.local ? ' · ลืม PIN: ลบไฟล์ data/lock.json บนคอมนี้แล้วเปิดแอปใหม่' : ''}</small><button type="button" class="btn small primary" id="lksPin">เปลี่ยน PIN</button></div>
      </div>`;
    $('#lksNow').onclick = () => { sdlg.close(); lockNow(); };
    $('#lksAway').onchange = (e) => { lsSet('ao.awayLock', e.target.value); toast(e.target.value === '0' ? 'ไม่ล็อกเมื่อออกจากแอป' : `ล็อกเมื่อออกจากแอป${e.target.value === 'now' ? 'ทันที' : ` ${e.target.value} นาที`}`); };
    if ($('#lksWin')) $('#lksWin').onchange = async (e) => {
      if (e.target.checked) {
        let ok = false;
        try { ok = (await IdleDetector.requestPermission()) === 'granted' && await winLockStart(); } catch { ok = false; }
        if (!ok) { e.target.checked = false; return toast('เบราว์เซอร์ไม่อนุญาตให้รู้ว่าหน้าจอล็อก', 'error'); }
        lsSet('ao.winLock', '1');
        toast('ล็อกตาม Windows แล้ว');
      } else { winLockStop(); lsSet('ao.winLock', '0'); }
    };
    if ($('#lksAdd')) $('#lksAdd').onclick = async () => {
      try {
        const o = await lockFetch('/api/lock/passkey/options', { kind: 'reg' });
        const cred = await navigator.credentials.create({ publicKey: {
          challenge: unb64u(o.challenge), rp: { id: o.rpId, name: 'Deskside Office' },
          user: { id: crypto.getRandomValues(new Uint8Array(16)), name: 'deskside-office', displayName: 'Deskside Office' },
          pubKeyCredParams: [{ type: 'public-key', alg: -7 }, { type: 'public-key', alg: -257 }, { type: 'public-key', alg: -8 }],
          authenticatorSelection: { userVerification: 'required', residentKey: 'preferred' }, excludeCredentials: o.allow.map((id) => ({ type: 'public-key', id: unb64u(id) })), timeout: 60000, attestation: 'none' } });
        const pub = cred.response.getPublicKey && cred.response.getPublicKey();
        if (!pub) throw new Error('เบราว์เซอร์นี้ส่งกุญแจออกมาไม่ได้ ลองอัปเดตเบราว์เซอร์');
        const name = /iPhone|iPad/.test(navigator.userAgent) ? 'iPhone' : /Android/.test(navigator.userAgent) ? 'Android' : 'คอมเครื่องนี้ (Windows Hello)';
        await lockFetch('/api/lock/passkey/register', { id: cred.id, pub: b64u(pub), alg: cred.response.getPublicKeyAlgorithm(), clientDataJSON: b64u(cred.response.clientDataJSON), name });
        toast('ลงทะเบียนแล้ว ครั้งหน้าปลดล็อกด้วยเครื่องนี้ได้เลย');
        renderLockSet();
      } catch (e) { if (e.name !== 'NotAllowedError') toast(e.message, 'error'); }
    };
    box.querySelectorAll('[data-lks-rm]').forEach((b) => { b.onclick = async () => {
      if (!(await ask({ title: 'ลบเครื่องนี้ออก?', text: 'ต้องลงทะเบียนใหม่ถ้าจะใช้ปลดล็อกอีก', ok: 'ลบ', danger: true }))) return;
      try { await lockFetch('/api/lock/passkey/remove', { id: b.dataset.lksRm }); renderLockSet(); } catch (e) { toast(e.message, 'error'); }
    }; });
    $('#lksPin').onclick = async () => {
      const o = $('#lksOld').value.trim(), n = $('#lksNew').value.trim(), n2 = $('#lksNew2').value.trim();
      if (!/^\d{4,6}$/.test(n)) return toast('PIN ใหม่ต้องเป็นตัวเลข 4–6 หลัก', 'error');
      if (n !== n2) return toast('PIN ใหม่สองช่องไม่ตรงกัน', 'error');
      try { await lockFetch('/api/lock/pin', { old: o, pin: n }); toast('เปลี่ยน PIN แล้ว เครื่องอื่นต้องปลดล็อกใหม่'); renderLockSet(); } catch (e) { toast(e.message, 'error'); }
    };
  }

  connect();
})();
