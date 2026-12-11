// Camera mode for the system hub: MediaPipe finds your hands in the webcam (all on this computer, no video leaves it)
// and turns them into gestures: pinch and move = turn, two-hand pinch = zoom, point = cursor (hold on a part to open it),
// open palm held still = see everything again, fist = pick up a file (Source Control) and drag it, open the hand to drop. The cursor covers the whole hub window: holding it on a button presses it,
// and pinching over a list (the side panel, code) scrolls that list instead of turning the space.
// detection itself runs in handworker.js (a Web Worker), so drawing never waits for it

const TIP = { thumb: 4, index: 8, middle: 12, ring: 16, pinky: 20 };
const BONES = [[0, 1], [1, 2], [2, 3], [3, 4], [0, 5], [5, 6], [6, 7], [7, 8], [5, 9], [9, 10], [10, 11], [11, 12], [9, 13], [13, 14], [14, 15], [15, 16], [13, 17], [17, 18], [18, 19], [19, 20], [0, 17]];
const d2 = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
// pinch with hysteresis: closing needs the tips close, letting go needs them clearly apart, so a far, noisy hand does not flicker
const PINCH_ON = 0.34, PINCH_OFF = 0.5;
const GRACE = 350;          // ms a pinch or a hand may drop out before it counts as let go
const TURN_X = 2.4, TURN_Y = 1.8, SMOOTH = 0.35, DEAD = 0.0025;
const DWELL = 600;          // ms holding the cursor on a part or a button to press it
const EDGE = 0.08;          // the camera's edges are hard to reach: this much of each side maps to the window's edge
const SCROLL = 1.6;         // pinch-drag over a list: how far it scrolls per window height of hand travel
const V_DEAD = 0.25, V_FULL = 1.4, V_MAX = 2.2;   // two-finger scroll: still zone and full speed in hand sizes from the start, top speed px/ms
const AIM_UP = 0.85;        // the cursor sits this many hand sizes above the index knuckle (about where a pointing fingertip is)
const SWITCH_HOLD = 150;    // ms the cursor holds still right after the gesture changes
const EXIT_SPEED = 4.5;     // hand sizes per second: faster than this low in the picture = the hand is leaving, not scrolling / turning
const V_FLIP = 400;         // ms the hand must stay on the other side of the start before two-finger scroll turns around
const MAGNET = 26;          // px: a button this close to the pointing finger counts as pointed at
const DROP_GRACE = 220;     // ms the fist may open (or blur) before the dragged file is dropped
const CLICKABLE = 'button, a[href], summary, label, input[type=checkbox], input[type=radio], [role=button], [data-entry]';
// ---- fitted to your hand (the calibration in the hub saves it): how straight / curled your fingers get, how far apart your pinch
// opens and closes, and the part of the camera picture your pointing finger comfortably covers (that becomes the whole window) ----
let CAL = null;
export function setCalibration(c) { CAL = c && c.v === 1 ? c : null; }
const clamp01 = (v) => Math.min(1, Math.max(0, v));
const reach = (p) => {
  const R = (CAL && CAL.reach) || { x0: EDGE, x1: 1 - EDGE, y0: EDGE, y1: 1 - EDGE };
  return { x: clamp01((p.x - R.x0) / (R.x1 - R.x0)), y: clamp01((p.y - R.y0) / (R.y1 - R.y0)) };
};

// ---- steadier hands: every landmark goes through a One Euro filter (calm when the hand is still, no lag when it moves fast),
// fingers are judged by how much their joints bend in 3D (the same when the hand turns), with hysteresis,
// and a gesture only counts after it has held for a moment ----
const EURO = { min: 1.4, beta: 6, d: 1.2 };   // cutoff Hz when still, how fast it opens up with speed, cutoff of the speed itself
const lp = (cut, dt) => { const r = 2 * Math.PI * cut * dt; return r / (r + 1); };
class Euro {
  constructor() { this.x = null; this.dx = 0; this.t = 0; }
  next(x, t) {
    if (this.x === null) { this.x = x; this.t = t; return x; }
    const dt = Math.max(0.001, (t - this.t) / 1000);
    this.t = t;
    this.dx += lp(EURO.d, dt) * ((x - this.x) / dt - this.dx);
    this.x += lp(EURO.min + EURO.beta * Math.abs(this.dx), dt) * (x - this.x);
    return this.x;
  }
}
const filters = () => Array.from({ length: 63 }, () => new Euro());
const smooth = (fs, pts, t) => pts.map((p, i) => ({ x: fs[i * 3].next(p.x, t), y: fs[i * 3 + 1].next(p.y, t), z: fs[i * 3 + 2].next(p.z || 0, t) }));
// how long each gesture has to hold before it counts (ms): one blurred frame no longer flips point → fist → point
const HOLD = { pinch: 50, talk: 200, point: 70, two: 90, fist: 110, open: 110, none: 130 };

const d3 = (a, b) => Math.hypot(a.x - b.x, a.y - b.y, (a.z || 0) - (b.z || 0));
// the bend at joint b, in degrees (0 = straight)
const bendAt = (a, b, c) => {
  const u = { x: b.x - a.x, y: b.y - a.y, z: (b.z || 0) - (a.z || 0) }, v = { x: c.x - b.x, y: c.y - b.y, z: (c.z || 0) - (b.z || 0) };
  const n = Math.hypot(u.x, u.y, u.z) * Math.hypot(v.x, v.y, v.z) || 1;
  return (Math.acos(Math.max(-1, Math.min(1, (u.x * v.x + u.y * v.y + u.z * v.z) / n))) * 180) / Math.PI;
};
const FINGERS = { index: [5, 6, 7, 8], middle: [9, 10, 11, 12], ring: [13, 14, 15, 16], pinky: [17, 18, 19, 20] };

// what one hand is doing. lm: landmarks on the picture; world: the same in metres (3D) when MediaPipe gives them;
// was: this hand's previous reading (finger states and pinch), for the hysteresis
export function read(lm, pinching = false, world = null, was = null) {
  const P = world || lm;
  const size = d2(lm[0], lm[9]) || 0.1, size3 = d3(P[0], P[9]) || 0.1;
  const fingers = {}, bends = {};
  for (const [name, [m, p, d, t]] of Object.entries(FINGERS)) {
    // straight once the middle and end joints bend < 45° together, curled past 80° (or what your calibration measured); in between it stays what it was
    const b = bendAt(P[m], P[p], P[d]) + bendAt(P[p], P[d], P[t]);
    bends[name] = Math.round(b);
    const prev = was && was.fingers ? was.fingers[name] : null, F = CAL ? CAL.fingers[name] : { on: 45, off: 80 };
    fingers[name] = prev === true ? b < F.off : prev === false ? b < F.on : b < (F.on + F.off) / 2;
  }
  const reachOut = d3(P[4], P[5]) / d3(P[3], P[5]), T = CAL ? CAL.thumb : { on: 1.12, off: 0.95 };
  fingers.thumb = was && was.fingers && was.fingers.thumb ? reachOut > T.off : reachOut > T.on;
  const gap = d3(P[4], P[8]) / size3, PN = CAL ? CAL.pinch : { on: PINCH_ON, off: PINCH_OFF };
  // a fist also brings the tips together: starting a pinch needs the index reaching out a little
  const pinch = (was ? was.pinch : pinching) ? gap < PN.off : gap < PN.on && d3(P[8], P[5]) / size3 > 0.3;
  // the thumb spread out sideways from a pointing finger (an L): "talk about this". The angle between thumb and index, from the
  // picture and from the 3D points averaged (the thumb's depth is the noisiest part), and how far the thumb tip is from the index
  const thumbAngle = (Q) => bendAt({ x: 2 * Q[2].x - Q[4].x, y: 2 * Q[2].y - Q[4].y, z: 2 * (Q[2].z || 0) - (Q[4].z || 0) }, Q[2], { x: Q[2].x + Q[8].x - Q[5].x, y: Q[2].y + Q[8].y - Q[5].y, z: (Q[2].z || 0) + (Q[8].z || 0) - (Q[5].z || 0) });
  const flat = lm.map((q) => ({ x: q.x, y: q.y, z: 0 }));
  const spread = world ? (thumbAngle(world) + thumbAngle(flat)) / 2 : thumbAngle(flat);
  const tdist = d3(P[4], P[6]) / size3;
  // clearly apart to start, a little less to keep it; or what your calibration measured between your point and your L
  const TK = (CAL && CAL.talk) || { on: 48, off: 36, don: 0.4, doff: 0.32 };
  const lshape = was && was.lshape ? spread > TK.off && tdist > TK.doff : spread > TK.on && tdist > TK.don;
  const pt = { x: 1 - (lm[4].x + lm[8].x) / 2, y: (lm[4].y + lm[8].y) / 2 };   // mirrored: your right is the screen's right
  const tip = { x: 1 - lm[8].x, y: lm[8].y };
  const palm = { x: 1 - lm[9].x, y: lm[9].y };
  // where the cursor goes: the index knuckle, lifted by about a finger length. Unlike the fingertip it stays put when the fingers
  // curl or straighten, so changing gesture (pinch → point, V → point) no longer throws the cursor somewhere else
  const aim = { x: 1 - lm[5].x, y: lm[5].y - size * AIM_UP };
  const { index: i, middle: m, ring: r, pinky: p } = fingers;
  const open = i && m && r && p && fingers.thumb && !pinch;
  // all four fingers curled in: nothing like a pinch (index out) or a point, so a grab never fires by accident
  const fist = !i && !m && !r && !p && !pinch;
  const point = i && !m && !r && !p && !pinch && !lshape;
  const talk = i && !m && !r && !p && !pinch && lshape;
  // index and middle up (a V): the list scroller
  const two = i && m && !r && !p && !pinch;
  const label = pinch ? 'pinch' : talk ? 'talk' : point ? 'point' : two ? 'two' : fist ? 'fist' : open ? 'open' : 'none';
  return { pinch, open, point, fist, two, talk, lshape, label, fingers, bends, gap, reachOut, spread: Math.round(spread), tdist, pt, tip, palm, aim, size };
}

// one hand followed from frame to frame (matched by where its palm is): its filters, last reading and settled gesture
export class Track {
  constructor(t) { this.f = filters(); this.fw = filters(); this.was = null; this.label = 'none'; this.cand = null; this.candAt = 0; this.seen = t; this.raw = null; }
  update(h, t) {
    this.seen = t;
    this.raw = h.lm;
    const lm = smooth(this.f, h.lm, t), world = h.world ? smooth(this.fw, h.world, t) : null;
    const r = read(lm, false, world, this.was);
    this.was = r;
    // the gesture changes only when the new one has held for a moment
    if (r.label === this.label) this.cand = null;
    else if (r.label !== this.cand) { this.cand = r.label; this.candAt = t; }
    else if (t - this.candAt >= HOLD[r.label]) { this.label = r.label; this.cand = null; this.labelAt = t; }
    const L = this.label;
    return { ...r, raw: r, pinch: L === 'pinch', point: L === 'point', two: L === 'two', talk: L === 'talk', fist: L === 'fist', open: L === 'open', label: L, since: t - (this.labelAt || 0), lm, side: h.side };
  }
}

export async function startHands({ video, canvas, hub, area, onPick, onHover, onFit, onDrop, onGesture, onStatus, onTalk, onPoint, scrollTarget }) {
  area = area || hub.box;
  const worker = new Worker('/handworker.js');
  await new Promise((ok, fail) => {
    worker.onmessage = (e) => { if (e.data.type === 'ready') ok(); else if (e.data.type === 'error') fail(new Error(e.data.message)); };
    worker.onerror = (e) => fail(new Error(e.message || 'hand worker failed'));
    worker.postMessage({ type: 'init' });
  });
  let stream;
  try { stream = await navigator.mediaDevices.getUserMedia({ video: { width: { ideal: 960 }, height: { ideal: 540 }, frameRate: { ideal: 60 }, facingMode: 'user' }, audio: false }); } catch (e) { worker.terminate(); throw e; }
  video.srcObject = stream;
  await video.play();

  const st = { lastT: -1, raf: 0, stopped: false, busy: false, prim: null, pinching: false, grab: null, sm: null, lostAt: 0, vel: { x: 0, y: 0 }, zoom: null, zoomLost: 0, dwell: null, palmAt: 0, palmPos: null, scroll: null, lock: null, aimed: null, drag: null, lastPt: null, sEl: null, pend: 0, cpos: null, ctgt: null, lastF: 0, v: null, tracks: [], primT: null, seenAt: 0, t0: performance.now(), light: -1, coachTxt: '' };
  const box = () => hub.box.getBoundingClientRect();
  // our own cursor on top of the whole window (the 3D view's own one is clipped to the view and sits under the side panel)
  const cur = document.createElement('div');
  cur.className = 'h3-cursor hand-cur';
  cur.hidden = true;
  area.appendChild(cur);
  const cursor = (cx, cy, p, mode) => {
    if (cx == null) { cur.hidden = true; return; }
    const a = area.getBoundingClientRect();
    // the camera sees the hand ~30 times a second: the cursor glides to it every display frame in pump() instead of jumping
    // just after a change of gesture the hand is still reshaping: the cursor stays where it was for a moment
    if (!(st.hold && st.ctgt && !cur.hidden)) st.ctgt = { x: cx - a.left, y: cy - a.top };
    if (cur.hidden || !st.cpos) { st.cpos = { ...st.ctgt }; place(); }
    cur.hidden = false;
    const cls = 'h3-cursor hand-cur ' + (mode || '');
    if (cur.className !== cls) cur.className = cls;
    cur.style.setProperty('--p', String(Math.round((p || 0) * 100)));
  };
  const place = () => { cur.style.transform = `translate(${st.cpos.x.toFixed(1)}px, ${st.cpos.y.toFixed(1)}px)`; };
  const toScreen = (p) => { const a = area.getBoundingClientRect(), u = reach(p); return { x: a.left + u.x * a.width, y: a.top + u.y * a.height }; };
  const inBox = (x, y, b) => x >= b.left && x <= b.right && y >= b.top && y <= b.bottom;
  // a button (or other control) at a point, outside the 3D view itself
  const hit = (x, y) => {
    const el = document.elementFromPoint(x, y);
    if (!el || !area.contains(el) || hub.box.contains(el)) return null;
    const t = el.closest(CLICKABLE);
    return t && area.contains(t) && !t.disabled ? t : null;
  };
  const near = (el, x, y, pad) => { const r = el.getBoundingClientRect(); return x > r.left - pad && x < r.right + pad && y > r.top - pad && y < r.bottom + pad; };
  // the button under the cursor, or one right next to it (a magnet: a shaky finger between two rows still lands on one);
  // the one being held keeps its hold while the cursor stays near it, so a wobble does not restart the countdown
  const control = (x, y) => {
    const held = st.dwell && st.dwell.el;
    if (held && held.isConnected && near(held, x, y, MAGNET)) return held;
    const at = hit(x, y);
    if (at) return at;
    const under = document.elementFromPoint(x, y);
    if (!under || hub.box.contains(under)) return null;   // over the 3D view: parts are picked there, no magnet
    for (const r of [MAGNET / 2, MAGNET]) for (let k = 0; k < 8; k++) { const t = hit(x + Math.cos(k * Math.PI / 4) * r, y + Math.sin(k * Math.PI / 4) * r); if (t) return t; }
    return null;
  };
  // where the cursor shows: pulled a little toward the button it is on, so it is clear what will be pressed
  const pull = (el, x, y) => { const r = el.getBoundingClientRect(); if (r.height > 64) return { x, y }; const cx = Math.min(r.right - 6, Math.max(r.left + 6, x)), cy = r.top + r.height / 2; return { x: x + (cx - x) * 0.6, y: y + (cy - y) * 0.6 }; };
  // the list under a pinch, if it can scroll
  const scroller = (x, y) => {
    for (let el = document.elementFromPoint(x, y); el && el !== area && area.contains(el); el = el.parentElement) {
      if (hub.box.contains(el)) return null;
      const s = getComputedStyle(el).overflowY;
      if ((s === 'auto' || s === 'scroll') && el.scrollHeight > el.clientHeight + 2) return el;
    }
    return null;
  };
  // a fist drags what was pointed at ([data-drag]) onto a [data-drop] zone; a label of it follows the hand
  const draggable = (x, y) => { const el = document.elementFromPoint(x, y), t = el && el.closest('[data-drag]'); return t && area.contains(t) ? t : null; };
  function startDrag(el, h, from) {
    const pal = toScreen(h.palm);
    const ghost = document.createElement('div');
    ghost.className = 'hand-ghost';
    ghost.textContent = (el.querySelector('b') || el).textContent.trim().slice(0, 60);
    area.appendChild(ghost);
    el.classList.add('hand-dragging');
    st.drag = { el, ghost, off: { x: from.x - pal.x, y: from.y - pal.y }, over: null, lostAt: 0, at: from };
    st.dwell = null; aim(null); onHover(null);
    moveDrag(h);
  }
  function moveDrag(h) {
    const D = st.drag, pal = toScreen(h.palm), a = area.getBoundingClientRect();
    const x = Math.min(a.right - 2, Math.max(a.left + 2, pal.x + D.off.x)), y = Math.min(a.bottom - 2, Math.max(a.top + 2, pal.y + D.off.y));
    D.at = { x, y };
    D.ghost.style.transform = `translate(${(x - a.left + 14).toFixed(1)}px, ${(y - a.top - 12).toFixed(1)}px)`;
    const hit = document.elementFromPoint(x, y), over = hit && hit.closest('[data-drop]');
    if (over !== D.over) { if (D.over) D.over.classList.remove('hand-drop'); D.over = over && area.contains(over) ? over : null; if (D.over) D.over.classList.add('hand-drop'); }
    // near the top or bottom of a list: scroll it, so a zone further down can be reached
    const sc = scroller(x, y), r = sc && sc.getBoundingClientRect();
    D.edge = r && (y < r.top + 48 || y > r.bottom - 48) ? { el: sc, v: y < r.top + 48 ? -1 : 1 } : null;   // pump() scrolls it
    cursor(x, y, 0, 'grab');
  }
  function endDrag(drop) {
    const D = st.drag;
    st.drag = null;
    if (!D) return;
    D.el.classList.remove('hand-dragging');
    if (D.over) D.over.classList.remove('hand-drop');
    D.ghost.remove();
    st.lock = { ...D.at };
    if (drop && D.over && onDrop) onDrop(D.el, D.over);
  }
  function endScroll() {
    if (st.v && st.v.el) st.v.el.classList.remove('hand-scrolling');
    st.v = null;
  }
  // which gesture the camera sees right now (the guide lights up its card)
  const say = (name) => { if (st.gesture !== name) { st.gesture = name; if (onGesture) onGesture(name); } };
  const aim = (el) => { if (st.aimed === el) return; if (st.aimed) st.aimed.classList.remove('hand-aim'); st.aimed = el; if (el) el.classList.add('hand-aim'); };

  // the hand skeleton, drawn only where someone can see it (the calibration shows it; the camera corner is hidden)
  let view = canvas, g = canvas.getContext('2d');
  function draw(hands) {
    if (view.width !== 320) { view.width = 320; view.height = 240; }
    g.clearRect(0, 0, view.width, view.height);
    const canvas = view;
    for (const lm of hands) {
      g.strokeStyle = st.pinching ? 'rgba(255,214,90,.95)' : 'rgba(110,232,255,.9)'; g.lineWidth = 2;
      g.beginPath();
      for (const [a, b] of BONES) { g.moveTo((1 - lm[a].x) * canvas.width, lm[a].y * canvas.height); g.lineTo((1 - lm[b].x) * canvas.width, lm[b].y * canvas.height); }
      g.stroke();
      for (const i of Object.values(TIP)) { g.fillStyle = i === 8 || i === 4 ? '#ffd65a' : '#ff9ad5'; g.beginPath(); g.arc((1 - lm[i].x) * canvas.width, lm[i].y * canvas.height, 3.5, 0, Math.PI * 2); g.fill(); }
    }
  }
  const coast = () => {   // a little spin left after letting go
    if (Math.abs(st.vel.x) + Math.abs(st.vel.y) > 0.0004) { hub.rotateBy(st.vel.x, st.vel.y); st.vel.x *= 0.88; st.vel.y *= 0.88; }
  };
  const letGo = () => { st.grab = null; st.sm = null; st.pinching = false; st.scroll = null; st.freeze = false; st.rawOff = 0; };

  function pump() {
    if (st.stopped) return;
    st.raf = requestAnimationFrame(pump);
    if (!st.grab) coast();
    const now = performance.now(), dt = Math.min(50, now - (st.lastF || now));
    st.lastF = now;
    // a list pulled by a pinch eases to where the hand took it, every display frame, not in steps of camera frames
    if (st.sEl && Math.abs(st.pend) >= 1) {
      const was = st.sEl.scrollTop, step = Math.sign(st.pend) * Math.max(1, Math.round(Math.abs(st.pend) * (1 - Math.pow(0.7, dt / 16.7))));
      st.sEl.scrollTop = was + step;
      st.pend = st.sEl.scrollTop === was ? 0 : st.pend - step;   // the end of the list: forget the rest
    }
    if (st.v && st.v.el && st.v.rate) {   // two-finger scroll: a speed, applied every display frame
      st.v.acc += st.v.rate * dt;
      const step = Math.trunc(st.v.acc);
      if (step) { st.v.el.scrollTop += step; st.v.acc -= step; }
    }
    if (st.drag && st.drag.edge) st.drag.edge.el.scrollTop += st.drag.edge.v * Math.max(1, Math.round(dt * 0.6));
    if (st.ctgt && st.cpos && !cur.hidden) {
      const k = 1 - Math.pow(0.45, dt / 16.7), dx = st.ctgt.x - st.cpos.x, dy = st.ctgt.y - st.cpos.y;
      if (Math.abs(dx) + Math.abs(dy) > 0.3) { st.cpos.x += dx * k; st.cpos.y += dy * k; place(); }
    }
    if (st.busy || video.readyState < 2 || video.currentTime === st.lastT) return;
    st.lastT = video.currentTime;
    st.busy = true;
    const w = 640, h = Math.round((w * (video.videoHeight || 480)) / (video.videoWidth || 640));
    createImageBitmap(video, { resizeWidth: w, resizeHeight: h, resizeQuality: 'low' })
      .then((bitmap) => worker.postMessage({ type: 'frame', bitmap, ts: performance.now() }, [bitmap]))
      .catch(() => { st.busy = false; });
  }
  worker.onmessage = (e) => { if (e.data.type === 'hands') { st.busy = false; if (!st.stopped) handle(e.data.hands, e.data.light); } };
  // each hand found this frame goes on the track whose palm was nearest last frame (its filters and gesture carry on)
  function follow(list, now) {
    const free = [...st.tracks], out = [];
    for (const h of list) {
      let best = null, bd = 0.25;
      for (const t of free) { const d = d2(t.raw[9], h.lm[9]); if (d < bd) { bd = d; best = t; } }
      if (best) free.splice(free.indexOf(best), 1);
      else { best = new Track(now); st.tracks.push(best); }
      out.push({ t: best, r: best.update(h, now) });
    }
    st.tracks = st.tracks.filter((t) => now - t.seen < 600);
    return out;
  }
  function handle(hands, light) {
    const now = performance.now();
    st.light = light == null ? -1 : light;
    // the worker sends {lm, world, side}; plain landmark arrays still work. A tiny "hand" is noise (a pattern, an edge of the face)
    const list = hands.map((x) => (Array.isArray(x) ? { lm: x } : x)).filter((x) => d2(x.lm[0], x.lm[9]) > 0.035);
    if (view.offsetWidth > 20) draw(list.map((x) => x.lm));
    const F = follow(list, now);
    let main = null;
    if (F.length) {
      // the same hand as before stays the one in charge when two are in view
      main = F.find((f) => f.t === st.primT) || [...F].sort((p, q) => d2(p.r.palm, st.prim || p.r.palm) - d2(q.r.palm, st.prim || q.r.palm))[0];
      st.primT = main.t; st.prim = main.r.palm; st.seenAt = now;
    }
    if (st.watch) st.watch(main ? main.r : null, now);
    // paused (calibrating): watch only, nothing gets pressed, turned or dragged
    if (!st.paused) act(main ? [main.r, ...F.filter((f) => f !== main).map((f) => f.r)] : [], now);
    coach(now, main && main.r);
  }
  // a line under "Gesture Control": what it sees you doing, or what would help it see you better
  const SAYS = { talk: 'Listening · say what to do', point: 'Pointing · hold to select · thumb out to talk', pinch: 'Pinch · rotating', zoom: 'Two-hand zoom', scroll: 'Two-finger scroll', fist: 'Grab · carrying', open: 'Open palm · hold to reset', none: 'Tracking hands' };
  function coach(now, h) {
    let text, level = 'ok';
    if (!h) { if (now - (st.seenAt || st.t0) < 1500) return; text = 'Show a hand to the camera'; level = 'idle'; }
    else if (st.light >= 0 && st.light < 40) { text = 'Low light · tracking may drift'; level = 'warn'; }
    else if (h.size < (CAL && CAL.size ? CAL.size * 0.55 : 0.07)) { text = 'Move your hand a little closer'; level = 'warn'; }   // from where you calibrated
    else if (h.size > (CAL && CAL.size ? CAL.size * 2 : 0.34)) { text = 'Too close · move back a little'; level = 'warn'; }
    else if (Math.min(h.palm.x, h.palm.y, 1 - h.palm.x, 1 - h.palm.y) < 0.06) { text = 'Keep your hand inside the frame'; level = 'warn'; }
    else text = st.gesture === 'pinch' && st.scroll ? 'Pinch · scrolling' : st.drag ? 'Carrying · open hand to drop' : SAYS[st.gesture] || SAYS.none;
    if (text !== st.coachTxt) { st.coachTxt = text; if (onStatus) onStatus({ text, level }); }
  }
  function act(R, now) {
    const b = box();
    if (!R.length) {
      say('none');
      if (st.v) { st.v.rate = 0; if (!st.v.lostAt) st.v.lostAt = now; else if (now - st.v.lostAt > GRACE) endScroll(); }
      if (st.drag) { if (!st.drag.lostAt) st.drag.lostAt = now; else if (now - st.drag.lostAt > GRACE) endDrag(false); return; }
      // the hand vanished for a moment (far away, blur): hold the grab a little before letting go
      if (st.grab && now - st.lostAt > GRACE && st.lostAt) letGo();
      if (st.grab && !st.lostAt) st.lostAt = now;
      if (!st.grab) { cursor(null); onHover(null); aim(null); st.dwell = null; st.lock = null; }
      return;
    }
    // two hands pinching: pull apart to go in, push together to back out
    if (R.length === 2 && R[0].pinch && R[1].pinch) {
      const dist = d2(R[0].pt, R[1].pt);
      if (st.zoom) { const f = st.zoom / dist; if (Math.abs(f - 1) > 0.004) hub.zoomBy(Math.pow(f, 1.3)); }
      st.zoom = st.zoom ? st.zoom * 0.6 + dist * 0.4 : dist;
      say('zoom');
      st.zoomLost = now; letGo(); st.dwell = null; aim(null);
      cursor(null);
      return;
    }
    if (st.zoom && now - st.zoomLost > GRACE) st.zoom = null;
    if (st.zoom) return;
    const h = R[0];
    st.hold = h.since < SWITCH_HOLD;
    // the hand leaving (dropped to the lap, pulled out of view) is not a command: a quick move low in the picture, or toward an edge
    const sp = st.prevPalm ? d2(h.palm, st.prevPalm) / Math.max(0.016, (now - st.prevPalm.t) / 1000) / Math.max(0.05, h.size) : 0;
    st.prevPalm = { ...h.palm, t: now };
    st.speed = (st.speed || 0) * 0.5 + sp * 0.5;
    const edge = Math.min(h.palm.x, 1 - h.palm.x, 1 - h.palm.y);
    const leaving = (st.speed > EXIT_SPEED && h.palm.y > 0.62) || (st.speed > EXIT_SPEED * 0.55 && edge < 0.08);

    // fist: pick up the file last pointed at, carry it, open the hand to drop it
    if (st.drag) {
      if (h.fist) { say('fist'); st.drag.lostAt = 0; moveDrag(h); return; }
      if (!st.drag.lostAt) st.drag.lostAt = now;
      if (now - st.drag.lostAt < DROP_GRACE) return;
      endDrag(true);
    } else if (h.fist && !st.grab) {
      const from = st.lastPt && now - st.lastPt.t < 700 ? st.lastPt : toScreen(h.aim);
      const el = draggable(from.x, from.y);
      if (el) { say('fist'); startDrag(el, h, from); return; }
    }

    // two fingers up: a joystick for the list under the hand (or the main one): raise or lower the hand from where the V started
    // and it scrolls, faster the further; back to the start = stop. A speed instead of following the hand, so a shaky hand scrolls evenly
    if (h.two && !st.grab) {
      say('scroll');
      st.dwell = null; aim(null); onHover(null);
      if (!st.v) {
        const at = toScreen(h.aim), el = scroller(at.x, at.y) || (scrollTarget && scrollTarget()) || null;
        st.v = { el, y0: h.palm.y, x: at.x, y: at.y, rate: 0, acc: 0 };
        if (el) el.classList.add('hand-scrolling');
      }
      st.v.lostAt = 0;
      // fingers no longer a V for 2 frames in a row (the camera's own reading), or the hand on its way out: stop, for the rest of this V
      st.v.off2 = h.raw.two ? 0 : (st.v.off2 || 0) + 1;
      if (leaving) st.v.frozen = true;
      if (st.v.frozen || st.v.off2 >= 2) {
        st.v.rate = 0;
        cursor(st.v.x, st.v.y, 0, 'scroll none');
        return;
      }
      const off = (h.palm.y - st.v.y0) / Math.max(0.08, h.size);   // in hand sizes: feels the same near or far from the camera
      const k = Math.min(1, Math.max(0, (Math.abs(off) - V_DEAD) / (V_FULL - V_DEAD)));
      let dir = k ? Math.sign(off) : 0;
      // coming back past the start would scroll the other way at once (back and forth): the other way needs holding there a moment
      if (dir && st.v.dir && dir !== st.v.dir) {
        if (!st.v.flipAt) st.v.flipAt = now;
        if (now - st.v.flipAt < V_FLIP) dir = 0;
      } else st.v.flipAt = 0;
      if (dir) st.v.dir = dir;
      st.v.rate += (dir * Math.pow(k, 1.6) * V_MAX - st.v.rate) * 0.4;
      const show = Math.max(-1, Math.min(1, off / V_FULL));
      cursor(st.v.x, st.v.y + show * 36, Math.abs(show), 'scroll' + (dir ? (dir < 0 ? ' up' : ' down') : '') + (st.v.el ? '' : ' none'));
      return;
    }
    if (st.v) {   // the V dropped: stop at once, keep the start point a moment in case it comes back
      st.v.rate = 0;
      if (!st.v.lostAt) st.v.lostAt = now;
      if (now - st.v.lostAt < GRACE) return;
      endScroll();
    }

    // pinch and move: grab the space and turn it, smoothed, with a small dead zone against jitter;
    // a pinch that starts over a list (side panel, code) drags that list instead
    if (h.pinch) {
      const at = toScreen(h.aim);
      say('pinch');
      st.pinching = true; st.lostAt = 0;
      st.sm = st.sm ? { x: st.sm.x + (h.pt.x - st.sm.x) * SMOOTH, y: st.sm.y + (h.pt.y - st.sm.y) * SMOOTH } : { ...h.pt };
      // dragging a list: let go once the fingers have parted for 2 frames in a row (one noisy frame is not a release), and a hand on
      // its way out ends this drag; the hold point follows meanwhile so a new pinch does not jump. Turning the space keeps the plain
      // pinch (per-frame release checks there made the turning stutter)
      st.rawOff = h.raw.pinch ? 0 : (st.rawOff || 0) + 1;
      if (st.scroll && leaving && st.grab) { st.freeze = true; st.pend = 0; }
      if (st.scroll && st.grab && (st.freeze || st.rawOff >= 2)) st.grab = { ...st.sm };
      else if (st.grab) {
        let dx = st.sm.x - st.grab.x, dy = st.sm.y - st.grab.y;
        if (Math.abs(dx) < DEAD) dx = 0;
        if (Math.abs(dy) < DEAD) dy = 0;
        if (st.scroll) { if (dy) { st.pend -= dy * area.clientHeight * SCROLL; st.grab = { ...st.sm }; } }
        else if (dx || dy) { hub.rotateBy(dx * TURN_X, dy * TURN_Y); st.vel = { x: dx * TURN_X * 0.5, y: dy * TURN_Y * 0.5 }; st.grab = { ...st.sm }; }
      } else {
        st.grab = { ...st.sm };
        st.scroll = scroller(at.x, at.y);
        if (st.scroll !== st.sEl) st.pend = 0;
        st.sEl = st.scroll;
        if (st.scroll) st.vel = { x: 0, y: 0 };
      }
      st.dwell = null; aim(null);
      // turning the space: no circle over it (it only got in the way); pinch-dragging a list still shows where it holds
      if (st.scroll) cursor(at.x, at.y, 0, 'grab'); else cursor(null);
      return;
    }
    // the pinch slipped: wait a moment before letting go, so a far hand does not stutter
    if (st.grab) {
      if (!st.lostAt) st.lostAt = now;
      if (now - st.lostAt < GRACE) return;
      letGo();
    }
    st.lostAt = 0;

    // point and spread the thumb out (an L): talk about what the finger is on. Once per L; the app listens and tells the Dev what it was
    if (h.talk) {
      const { x, y } = toScreen(h.aim);
      say('talk');
      st.dwell = null; aim(null);
      if (!st.talking) {
        st.talking = true;
        const under = document.elementFromPoint(x, y), in3d = !!under && inBox(x, y, b) && hub.box.contains(under);
        if (onTalk) onTalk({ x, y, el: under && !in3d && area.contains(under) ? under : null, id: in3d ? hub.pickAt(x - b.left, y - b.top) : null });
      }
      cursor(x, y, 1, 'talk');
      return;
    }
    st.talking = false;

    // point: a cursor; hold it on a part to open it, or on a button to press it
    if (h.point) {
      const { x, y } = toScreen(h.aim);
      st.lastPt = { x, y, t: now };
      say('point');
      // after a press, the next one waits until the cursor moves away (the panel redraws under a still finger)
      if (st.lock && Math.hypot(x - st.lock.x, y - st.lock.y) > 40) st.lock = null;
      const el = control(x, y);
      const under = document.elementFromPoint(x, y);
      let id = !el && inBox(x, y, b) && under && hub.box.contains(under) ? hub.pickAt(x - b.left, y - b.top) : null;
      // a part being held stays held while the finger wobbles close to where the hold began
      if (!el && st.dwell && st.dwell.id && id !== st.dwell.id && Math.hypot(x - st.dwell.x0, y - st.dwell.y0) < MAGNET) id = st.dwell.id;
      const carry = !el && !id && draggable(x, y);   // something a fist can pick up: show it, no press
      // the app keeps what the finger rested on: point at a file, then hold on the mic = talk about that file (no L needed)
      if (onPoint) onPoint({ x, y, el: el || carry || (under && !hub.box.contains(under) ? under : null), id });

      const key = el || id;
      onHover(id);
      aim(el || carry || null);
      if (st.lock) st.dwell = null;
      else if (key && (!st.dwell || st.dwell.key !== key)) st.dwell = { key, el, id, t0: now, done: false, seen: now, x0: x, y0: y };
      else if (key) st.dwell.seen = now;
      else if (st.dwell && now - st.dwell.seen > GRACE) st.dwell = null;
      const p = st.dwell ? Math.min(1, (now - st.dwell.t0) / DWELL) : 0;
      if (st.dwell && p >= 1 && !st.dwell.done) {
        st.dwell.done = true;
        if (st.dwell.el) { if (st.dwell.el.isConnected) st.dwell.el.click(); st.lock = { x, y }; st.dwell = null; aim(null); }
        else onPick(st.dwell.id);
      }
      const show = el ? pull(el, x, y) : { x, y };
      cursor(show.x, show.y, p, key ? 'aim' : '');
      return;
    }
    st.dwell = null; st.lock = null; aim(null);
    // open palm held still: back to the whole system
    if (h.open) {
      say('open');
      if (!st.palmPos || d2(st.palmPos, h.palm) > 0.05) { st.palmPos = { ...h.palm }; st.palmAt = now; }
      const p = Math.min(1, (now - st.palmAt) / 1200), at = toScreen(h.aim);
      cursor(at.x, at.y, p, 'palm');
      if (p >= 1) { st.palmAt = now + 1e9; onFit(); }
      return;
    }
    st.palmPos = null;
    say(h.fist ? 'fist' : 'none');
    cursor(null);
    onHover(null);
  }
  st.raf = requestAnimationFrame(pump);

  return {
    // calibration: stop acting on gestures, get each frame's reading of the main hand, draw the skeleton somewhere visible
    pause(on) { st.paused = !!on; if (on) { letGo(); endDrag(false); endScroll(); aim(null); onHover(null); cursor(null); st.dwell = null; } },
    watch(fn) { st.watch = fn || null; },
    preview(el) { view = el || canvas; g = view.getContext('2d'); },
    stop() {
      st.stopped = true;
      cancelAnimationFrame(st.raf);
      stream.getTracks().forEach((t) => t.stop());
      video.srcObject = null;
      endDrag(false);
      endScroll();
      aim(null);
      cur.remove();
      worker.postMessage({ type: 'close' });
      setTimeout(() => worker.terminate(), 500);
    },
  };
}
